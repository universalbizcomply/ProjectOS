/**
 * THE PAGE'S ONLY WAY TO READ. Every file, folder and `git` call the decision-inbox page makes goes through a System
 * returned by `uiSystem`, which wraps the real one. It is an EXPLICIT allow-list: a method the wrapper does not name is
 * not on it, so a System method added later is refused by default (UI-1 items B, C, G; invariants 5, 6, 9).
 *
 *   * ALLOWED FOLDERS. A `uiSystem` is built for a list of folders (the checkout, the installation, a registered
 *     project folder, the installation state folder). A path outside every one of them is refused: a read is `null`, a
 *     folder listing throws, a git call that names another folder is refused.
 *   * CONTAINMENT. A file is read only if it is ONE regular file with one name, reached through real folders only
 *     (`statWithin`), and no bigger than `MAX_READ_BYTES` (the size is checked from the entry before any byte is read).
 *     A folder is listed only if it is a real folder reached through real folders (`statWithin`, then `listDirStrict`),
 *     and a folder that cannot be listed THROWS. "Nothing there" is `[]` only when every folder above it was checked.
 *   * NO WRITES. `writeText`, `createExclusive`, `renameFile`, `removeFile`, `appendText` and `syncFile` are refused.
 *   * GIT, NARROWED. Only read subcommands run, each with the hardened environment of `isolatedGit` (no system or global
 *     configuration, no hooks, no replacement objects, no lazy fetch, no prompt), `--no-pager`, `core.pager=cat`,
 *     `core.fsmonitor` off, no credential helper, no signature checks (`log.showSignature` off, `gpg.*.program` blank,
 *     `--no-show-signature`), no external diff and no textconv, and every repository filter driver overridden to a no-op.
 *     Before any git read in a folder, that folder's OWN configuration is checked with `--local --no-includes`: a
 *     configuration that includes another file, or that sets `core.worktree`, is refused for the whole folder.
 *   * BOUNDED. Every git run has a timeout and an output bound; a `Budget` caps the git runs and the elapsed time of
 *     one gather. A read past the budget is refused, and the caller shows that section as unavailable.
 *
 * The store (`inboxStore`) is NOT modified: it reads through this wrapper exactly as it reads the real System.
 */
import { dirname, isAbsolute, join, relative } from 'node:path';
import type { ExecResult, System, WithinStat } from '../system.js';
import { pathKey } from '../installation/tenantRegistry.js';

export const GIT_TIMEOUT_MS = 8000;
export const GIT_OUTPUT_BYTES = 4 * 1024 * 1024;
/** The largest file the page reads. Larger files are refused before any byte is read. */
export const MAX_READ_BYTES = 1024 * 1024;
/** The most entries one folder may hold before the listing is refused. */
export const MAX_LISTING = 2000;
const MAX_FILTER_DRIVERS = 32;

/** Limits for one gather. Each one is enforced, and a read past it is refused by name, never answered with less. */
export interface GatherLimits {
  /** git processes one gather may start, configuration checks included. */
  readonly gitProcesses: number;
  /** Wall-clock milliseconds one gather may take before its remaining reads are refused. */
  readonly elapsedMs: number;
  /** Bytes of one state or approval file the page reads at all. */
  readonly stateBytes: number;
  /** Approval files the page reads from one folder; more than this and the folder is refused. */
  readonly approvalFiles: number;
  /** Pending approvals written out in full on the page. */
  readonly pendingShown: number;
  /** Decision cards written out in full on the page. */
  readonly cardsShown: number;
  /** Projects of this tenant written out on the page. */
  readonly ownProjects: number;
}

export const DEFAULT_LIMITS: GatherLimits = {
  gitProcesses: 80,
  elapsedMs: 20_000,
  stateBytes: 512 * 1024,
  approvalFiles: 500,
  pendingShown: 20,
  cardsShown: 50,
  ownProjects: 12,
};

/** One gather's spending. Shared by every narrowed System the gather builds, so the ceiling is for the whole gather. */
export class Budget {
  private runs = 0;
  private refusedFor: string | null = null;
  /** Per folder: the reason its configuration refuses git, or null when it is fine. Checked once per gather. */
  readonly verdicts = new Map<string, string | null>();
  /** Per folder: the filter drivers its configuration names, or null when they could not be read. */
  readonly drivers = new Map<string, readonly string[] | null>();

  constructor(
    readonly limits: GatherLimits = DEFAULT_LIMITS,
    private readonly clock: () => number = () => Date.now(),
    private readonly startedAt: number = clock(),
  ) {}

  /** Null when one more git run may start; otherwise the reason it may not. A refusal is remembered for the gather. */
  admit(): string | null {
    let why: string | null = null;
    if (this.clock() - this.startedAt > this.limits.elapsedMs) {
      why = `the page ran out of its time allowance for this refresh (${Math.round(this.limits.elapsedMs / 1000)} seconds)`;
    } else if (this.runs >= this.limits.gitProcesses) {
      why = `the page ran out of its allowance of ${this.limits.gitProcesses} git reads for this refresh`;
    }
    if (why !== null) this.refusedFor = why;
    else this.runs += 1;
    return why;
  }

  /** The reason some read was refused for lack of allowance during this gather, or null. */
  spentReason(): string | null {
    return this.refusedFor;
  }

  /** git processes started so far. */
  get gitRuns(): number {
    return this.runs;
  }
}

/** The read-only subcommands the page may run. Anything else is refused, and nothing is forwarded. */
const READ_ONLY_GIT = new Set(['config', 'diff', 'log', 'ls-tree', 'hash-object', 'rev-parse', 'symbolic-ref', 'show', 'worktree', 'remote']);
/** Subcommands that can render a repository's own text conversion or external program: these switch it off. */
const NO_EXTERNAL_PROGRAM = new Set(['diff', 'log', 'show']);
/** Subcommands that may run a clean or smudge filter, and so get the filter overrides. */
const FILTER_SUBS = new Set(['diff', 'log', 'show', 'hash-object']);
/** Subcommands that take `--no-show-signature`. */
const SIGNATURE_SUBS = new Set(['log', 'show']);
const WRITE_FLAGS = new Set(['-w', '--stdin', '--stdin-paths', '--literally']);
/** Options that would redirect a read elsewhere, write a file, or run a program. Refused wherever they appear. */
const REFUSED_OPTION = /^--(output|ext-diff|textconv|git-dir|work-tree|namespace|exec-path|config-env|super-prefix)/;
/** The only configuration reads the page makes. Each names the keys it may see, and nothing else. */
const REPO_CONFIG_KEYS = '^(include|includeif)\\.|^core\\.worktree$';
const CONFIG_READS: readonly (readonly string[])[] = [
  ['--local', '--no-includes', '--name-only', '--get-regexp', REPO_CONFIG_KEYS],
  ['--local', '--no-includes', '--name-only', '--get-regexp', '^filter\\.'],
];
const LEAD = '--no-replace-objects';

/** The options every git run carries, before the subcommand. Command-scope configuration outranks the repository's. */
const HARDENED_PREFIX: readonly string[] = [
  '--no-pager',
  '-c',
  'core.pager=cat',
  '-c',
  'core.fsmonitor=false',
  '-c',
  'core.untrackedCache=false',
  '-c',
  'credential.helper=',
  '-c',
  'core.askPass=',
  '-c',
  'log.showSignature=false',
  '-c',
  'gpg.program=',
  '-c',
  'gpg.openpgp.program=',
  '-c',
  'gpg.ssh.program=',
  '-c',
  'gpg.x509.program=',
];

const refusedGit = (why: string): ExecResult => ({ code: 126, stdout: '', stderr: `REFUSED by the page: ${why}` });

export interface NarrowStats {
  /** Refusals, each a short reason: a write, an unknown subcommand, an escape from the allowed folders, a budget. */
  readonly refusals: () => readonly string[];
}

export interface NarrowedSystem {
  readonly sys: System;
  readonly stats: NarrowStats;
  /** What is at `path` (`statWithin` from the allowed folder that holds it). `no` when no allowed folder holds it. */
  readonly fileState: (path: string) => WithinStat;
  /** Why git may not run in this allowed folder (its own configuration includes another file, or sets its worktree), or null. */
  readonly gitRefusal: (folder: string) => string | null;
}

/**
 * A read-only git run in one allowed folder: the only way a UI file asks git anything. The narrowed system's own exec
 * judges the arguments (folder, subcommand, configuration reads), so this adds no authority of its own.
 */
export function gitIn(nar: NarrowedSystem, folder: string, args: readonly string[]): ReturnType<System['exec']> {
  return nar.sys.exec('git', ['-C', folder, ...args]);
}

/** True when `path` is strictly inside `root` (not the root itself, and no `..` on the way out). */
export function insideRoot(root: string, path: string): boolean {
  const named = relative(root, path);
  if (named === '' || isAbsolute(named)) return false;
  return !named.split(/[\\/]/).includes('..');
}

const NO_STAT: WithinStat = { kind: 'no', size: 0, links: 0 };

/** The folder a path lies in, judged from the entry itself. Read-only; used by the page for presence checks. */
export function folderState(sys: System, path: string): WithinStat {
  if (sys.statWithin === undefined) return NO_STAT;
  try {
    return sys.statWithin(dirname(path), path);
  } catch {
    return NO_STAT;
  }
}

/** Why git may not run in this folder at all, or null. Reads the folder's own configuration, once per gather. */
function verdictOf(sys: System, folder: string, budget: Budget): string | null {
  const cached = budget.verdicts.get(folder);
  if (cached !== undefined) return cached;
  const r = runGit(sys, budget, folder, 'config', CONFIG_READS[0] ?? [], []);
  let verdict: string | null;
  if (r.stderr.startsWith('REFUSED by the page:')) verdict = r.stderr.slice('REFUSED by the page: '.length);
  else if (r.code === 1 && r.stderr.trim() === '') verdict = null;
  else if (r.code === 0 && r.stdout.trim() === '') verdict = null;
  else if (r.code === 0) {
    verdict = 'this repository\'s own configuration includes another file or sets its worktree, so the page does not read it';
  } else verdict = 'the repository configuration could not be read, so the page does not read it';
  budget.verdicts.set(folder, verdict);
  return verdict;
}

/** The filter drivers a folder's own configuration names, or null when they cannot be read. */
function driversOf(sys: System, folder: string, budget: Budget): readonly string[] | null {
  const cached = budget.drivers.get(folder);
  if (cached !== undefined) return cached;
  const r = runGit(sys, budget, folder, 'config', CONFIG_READS[1] ?? [], []);
  let drivers: string[] | null;
  if (r.stderr.startsWith('REFUSED by the page:')) drivers = null;
  else if (r.code === 1 && r.stderr.trim() === '') drivers = [];
  else if (r.code !== 0) drivers = null;
  else {
    const names = new Set<string>();
    for (const line of r.stdout.split('\n')) {
      const m = /^filter\.(.+)\.(clean|smudge|process|required)$/.exec(line.trim());
      if (m !== null && m[1] !== undefined) names.add(m[1]);
    }
    drivers = names.size > MAX_FILTER_DRIVERS ? null : [...names];
  }
  budget.drivers.set(folder, drivers);
  return drivers;
}

/**
 * One git run, after the checks: the budget is spent, the hardened options are added, and the run goes to the real
 * System. Only `runGit`'s callers reach this, so the folder, the subcommand and the arguments are already judged.
 */
function runGit(sys: System, budget: Budget, folder: string, sub: string, rest: readonly string[], lead: readonly string[]): ExecResult {
  const why = budget.admit();
  if (why !== null) return refusedGit(why);
  let drivers: readonly string[] = [];
  if (FILTER_SUBS.has(sub)) {
    const named = driversOf(sys, folder, budget);
    if (named === null) return refusedGit('the repository filter settings could not be read');
    drivers = named;
  }
  const driverOverrides = drivers.flatMap((d) => [
    '-c',
    `filter.${d}.clean=`,
    '-c',
    `filter.${d}.smudge=`,
    '-c',
    `filter.${d}.process=`,
    '-c',
    `filter.${d}.required=false`,
  ]);
  const argv = [
    ...HARDENED_PREFIX,
    ...driverOverrides,
    ...lead,
    '-C',
    folder,
    sub,
    ...(NO_EXTERNAL_PROGRAM.has(sub) ? ['--no-ext-diff', '--no-textconv'] : []),
    ...(SIGNATURE_SUBS.has(sub) ? ['--no-show-signature'] : []),
    ...rest,
  ];
  return sys.exec('git', argv, { isolatedGit: {}, timeoutMs: GIT_TIMEOUT_MS, maxOutputBytes: GIT_OUTPUT_BYTES });
}

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * The same folder, spelled as Windows spells it: a canonical real path and the folder the page was given may differ in
 * case or separators. Compared by the one path key the checkout alias check uses, never by a looser rule.
 */
const folderIn = (list: readonly string[], folder: string): boolean => list.some((f) => pathKey(f) === pathKey(folder));

/** Judge one git call: the folder must be allowed, the subcommand a read, and the arguments free of the refused forms. */
function judge(args: readonly string[], allowed: readonly string[]): { ok: true; folder: string; sub: string; rest: readonly string[]; lead: readonly string[] } | { ok: false; why: string } {
  const lead = args[0] === LEAD ? [LEAD] : [];
  const at = lead.length;
  if (args[at] !== '-C') return { ok: false, why: 'a git call must name a folder with -C first' };
  const folder = args[at + 1];
  if (typeof folder !== 'string' || !folderIn(allowed, folder)) return { ok: false, why: 'a git call must name one of the folders the page may read, and no other' };
  const sub = args[at + 2];
  if (typeof sub !== 'string' || !READ_ONLY_GIT.has(sub)) return { ok: false, why: `git ${String(sub)} is not a read the page makes` };
  const rest = args.slice(at + 3);
  if (rest.some((a) => REFUSED_OPTION.test(a))) return { ok: false, why: 'a git option that would write, redirect or run a program is refused' };
  if (sub === 'hash-object' && rest.some((a) => WRITE_FLAGS.has(a))) return { ok: false, why: 'hash-object may not write objects' };
  if (sub === 'worktree' && !same(rest, ['list', '--porcelain'])) return { ok: false, why: 'the page reads worktree lists only' };
  if (sub === 'remote' && !same(rest, ['get-url', 'origin'])) return { ok: false, why: 'the page reads the origin URL only' };
  if (sub === 'config' && !CONFIG_READS.some((form) => same(rest, form))) return { ok: false, why: 'the page reads only the configuration keys it needs' };
  return { ok: true, folder, sub, rest, lead };
}

/**
 * The narrowed System for the given folders. `allowed` is the complete list of folders this System may read or run git
 * in; the same Budget is shared across the gather. Nothing outside `allowed` is reachable.
 */
export function uiSystem(sys: System, allowed: readonly string[], budget: Budget = new Budget()): NarrowedSystem {
  const folders = [...allowed];
  const refusals: string[] = [];
  const refuse = (why: string): ExecResult => {
    refusals.push(why);
    return refusedGit(why);
  };
  const folderOf = (path: string): string | null => folders.find((f) => insideRoot(f, path)) ?? null;
  const statIn = (root: string, path: string): WithinStat => {
    if (!folderIn(folders, root) || !insideRoot(root, path) || sys.statWithin === undefined) return NO_STAT;
    try {
      return sys.statWithin(root, path);
    } catch {
      return NO_STAT;
    }
  };
  const fileState = (path: string): WithinStat => {
    const f = folderOf(path);
    return f === null ? NO_STAT : statIn(f, path);
  };
  const refuseWrite = (why: string) => (): never => {
    refusals.push(why);
    throw new Error(`REFUSED by the page: ${why}`);
  };
  const refuseWriteFlag = (why: string) => (): boolean => {
    refusals.push(why);
    return false;
  };

  const narrowed: System = {
    cwd: () => {
      const first = folders[0];
      if (first === undefined) throw new Error('REFUSED by the page: no folder is allowed');
      return first;
    },
    now: () => sys.now(),
    readText(path) {
      const f = folderOf(path);
      if (f === null) return null;
      const st = statIn(f, path);
      if (st.kind !== 'file' || st.links !== 1 || st.size > MAX_READ_BYTES) return null;
      return sys.readText(path);
    },
    exists(path) {
      const kind = fileState(path).kind;
      return kind === 'file' || kind === 'dir';
    },
    nothingAt(path) {
      return fileState(path).kind === 'nothing';
    },
    regularFileWithin(root, path) {
      const st = statIn(root, path);
      return st.kind === 'file' && st.links === 1;
    },
    plainFilePlaceWithin(root, path) {
      const st = statIn(root, path);
      return (st.kind === 'file' && st.links === 1) || st.kind === 'nothing';
    },
    statWithin(root, path) {
      return statIn(root, path);
    },
    listDir(path) {
      const f = folderOf(path);
      if (f === null) throw new Error('UNREADABLE: a folder outside the folders the page may read is not listed');
      const st = statIn(f, path);
      if (st.kind === 'nothing') return [];
      if (st.kind !== 'dir' || sys.listDirStrict === undefined) throw new Error('UNREADABLE: a folder on the way is a link, a junction or not a folder');
      const names = sys.listDirStrict(path);
      if (names === null) throw new Error('UNREADABLE: the folder could not be listed');
      if (names.length > MAX_LISTING) throw new Error(`UNREADABLE: the folder holds more than ${MAX_LISTING} entries`);
      return names;
    },
    exec(cmd, args): ExecResult {
      if (cmd !== 'git') return refuse('only git is run from the page');
      const j = judge(args, folders);
      if (!j.ok) return refuse(j.why);
      if (j.sub !== 'config') {
        const verdict = verdictOf(sys, j.folder, budget);
        if (verdict !== null) return refuse(verdict);
      }
      const r = runGit(sys, budget, j.folder, j.sub, j.rest, j.lead);
      if (r.stderr.startsWith('REFUSED by the page:')) refusals.push(r.stderr.slice('REFUSED by the page: '.length));
      return r;
    },
    writeText: refuseWrite('the page writes nothing (writeText)'),
    createExclusive: refuseWriteFlag('the page writes nothing (createExclusive)'),
    renameFile: refuseWriteFlag('the page writes nothing (renameFile)'),
    removeFile: refuseWriteFlag('the page writes nothing (removeFile)'),
    appendText: refuseWriteFlag('the page writes nothing (appendText)'),
    syncFile: refuseWriteFlag('the page writes nothing (syncFile)'),
  };

  const gitRefusal = (folder: string): string | null => (folderIn(folders, folder) ? verdictOf(sys, folder, budget) : 'the folder is not one the page may read');

  return {
    sys: narrowed,
    stats: { refusals: () => [...refusals] },
    fileState,
    gitRefusal,
  };
}
