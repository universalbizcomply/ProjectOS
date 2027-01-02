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
 *   * NO WRITES. `writeText`, `createExclusive`, `createExclusiveChecked`, `renameFile`, `removeFile`, `appendText` and `syncFile` are refused.
 *   * GIT, NARROWED. Only read subcommands run, each with the hardened environment of `isolatedGit` (no system or global
 *     configuration, no hooks, no replacement objects, no lazy fetch, no prompt), `--no-pager`, `core.pager=cat`,
 *     `core.fsmonitor` off, no credential helper, no signature checks (`log.showSignature` off, `gpg.*.program` blank,
 *     `--no-show-signature`), no external diff and no textconv, and every repository filter driver overridden to a no-op.
 *     Before any git read in a folder, that folder's OWN configuration is checked with `--local --no-includes`: a
 *     configuration that includes another file, or that sets `core.worktree`, is refused for the whole folder.
 *   * BOUNDED. Every git run has a timeout and an output bound, and a run that does not complete is a refusal. A `Budget`
 *     caps, for one gather: the git runs, the cumulative bytes read (about 16 MiB), and the elapsed time of every git run,
 *     file read and folder listing. A folder is listed to a bound and never enumerated whole. A read past the budget is
 *     refused, and the inbox is shown as unavailable, never as a partial list.
 *
 * The store (`inboxStore`) is NOT modified: it reads through this wrapper exactly as it reads the real System.
 */
import { dirname, isAbsolute, join, relative } from 'node:path';
import type { ExclusiveCreate, ExecResult, System, WithinStat } from '../system.js';
import { pathKey } from '../installation/tenantRegistry.js';

export const GIT_TIMEOUT_MS = 8000;
export const GIT_OUTPUT_BYTES = 4 * 1024 * 1024;
/** The largest file the page reads. Larger files are refused before any byte is read. */
export const MAX_READ_BYTES = 1024 * 1024;
/** The most entries one folder may hold before the listing is refused. */
export const MAX_LISTING = 2000;
/** The whole message of a listing refused for its size (the activity section matches this exact text, and no other). */
export const OVER_LISTING_MESSAGE = `UNREADABLE: the folder holds more than ${MAX_LISTING} entries`;
/** The most bytes one gather may read in all, across every file of every section (about 16 MiB). */
export const MAX_GATHER_READ_BYTES = 16 * 1024 * 1024;
const MAX_FILTER_DRIVERS = 32;

/** Limits for one gather. Each one is enforced, and a read past it is refused by name, never answered with less. */
export interface GatherLimits {
  /** git processes one gather may start, configuration checks included. */
  readonly gitProcesses: number;
  /** Wall-clock milliseconds one gather may take before its remaining reads and listings are refused. */
  readonly elapsedMs: number;
  /** Bytes one gather may read in all, every file of every section counted together. */
  readonly readBytes: number;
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
  readBytes: MAX_GATHER_READ_BYTES,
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

  private bytesRead = 0;

  /** The reason the time allowance is spent, or null. Shared by git runs, file reads and folder listings. */
  private overTime(): string | null {
    if (this.clock() - this.startedAt > this.limits.elapsedMs) {
      return `the page ran out of its time allowance for this refresh (${Math.round(this.limits.elapsedMs / 1000)} seconds)`;
    }
    return null;
  }

  /**
   * Records a refusal of the shared allowance and returns the reason. The FIRST reason is kept: once a refusal has happened,
   * every later refusal in this gather names that same reason (UI-1c F7).
   */
  private refuse(why: string): string {
    if (this.refusedFor === null) this.refusedFor = why;
    return this.refusedFor;
  }

  /**
   * Null when one more git run may start; otherwise the reason it may not. STICKY: once the allowance has refused anything in
   * this gather, every later git run is refused with the first reason (UI-1c F7, C10).
   */
  admit(): string | null {
    if (this.refusedFor !== null) return this.refusedFor;
    const time = this.overTime();
    if (time !== null) return this.refuse(time);
    if (this.runs >= this.limits.gitProcesses) {
      return this.refuse(`the page ran out of its allowance of ${this.limits.gitProcesses} git reads for this refresh`);
    }
    this.runs += 1;
    return null;
  }

  /**
   * Null when a file of `bytes` may be read; otherwise the reason it may not. The byte count is the file's size from its
   * entry, taken before any byte is read, and it is cumulative across the whole gather (UI-1 invariant 9). STICKY, as `admit`.
   */
  admitRead(bytes: number): string | null {
    if (this.refusedFor !== null) return this.refusedFor;
    const time = this.overTime();
    if (time !== null) return this.refuse(time);
    if (this.bytesRead + bytes > this.limits.readBytes) {
      return this.refuse(`the page ran out of its allowance of ${Math.round(this.limits.readBytes / (1024 * 1024))} MiB of reads for this refresh`);
    }
    this.bytesRead += bytes;
    return null;
  }

  /** Null when a folder may be listed in the time left; otherwise the reason it may not. STICKY, as `admit`. */
  admitList(): string | null {
    if (this.refusedFor !== null) return this.refusedFor;
    const time = this.overTime();
    return time === null ? null : this.refuse(time);
  }

  /**
   * The elapsed-time allowance, checked WITHOUT charging anything: after a section completes, and again before a git
   * subprocess starts (UI-1c C9, F6, F7). This is an admit-then-discard deadline: a read or a run that was admitted in time
   * is not interrupted, and the section it belonged to is marked unavailable when the clock is past the allowance by then.
   */
  checkTime(): string | null {
    if (this.refusedFor !== null) return this.refusedFor;
    const time = this.overTime();
    return time === null ? null : this.refuse(time);
  }

  /** The first reason the shared allowance refused something during this gather, or null. Refusals of single files are not here. */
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
/**
 * The only configuration reads the page makes. Each names the keys it may see, and nothing else. A repository that sets any
 * of these is refused for the whole folder: includes (followed by git), a worktree redirection, worktree-specific
 * configuration (`.git/config.worktree` is then read by every git command, and the page's `--local` read cannot see it),
 * and an attributes file (it can name filters). The page does not parse or neutralise them; it refuses.
 */
const REPO_CONFIG_KEYS = '^(include|includeif)\\.|^core\\.worktree$|^core\\.attributesfile$|^extensions\\.worktreeconfig$';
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

/**
 * Why this folder's git directory is not the plain layout the page reads, or null. Checked BEFORE any git run in the folder
 * (UI-1 item R2): `.git` must be a real folder, `.git/config` (when present) one regular file with one name, and no
 * `.git/config.worktree` may exist. A pointer file, a link, a junction or a shared name is refused by name. The page does
 * not follow a pointer, so a sibling whose `.git` names another repository is never read as that repository.
 */
export function gitShapeRefusal(sys: System, folder: string): string | null {
  const stat = sys.statWithin;
  if (stat === undefined) return 'the page cannot check the repository layout on this system, so the repository is not read';
  const within = (path: string): WithinStat => {
    try {
      return stat.call(sys, folder, path);
    } catch {
      return NO_STAT;
    }
  };
  const dotGit = within(join(folder, '.git'));
  if (dotGit.kind === 'nothing') return 'the folder has no .git folder, so it is not a repository the page reads';
  if (dotGit.kind !== 'dir') return 'its .git is a file, a link or a junction rather than a real folder, so the page does not follow it';
  const config = within(join(folder, '.git', 'config'));
  if (config.kind !== 'nothing' && (config.kind !== 'file' || config.links !== 1)) {
    return 'its .git/config is a link, a junction or has another name (a hard link), so the page does not read it';
  }
  if (within(join(folder, '.git', 'config.worktree')).kind !== 'nothing') {
    return 'it has a worktree configuration file (.git/config.worktree), so the page does not read it';
  }
  return null;
}

/** The refusal for the repository's own keys the page must not follow, named in plain words. */
function repoKeysVerdict(stdout: string): string {
  const reasons = new Set<string>();
  for (const raw of stdout.split('\n')) {
    const key = raw.trim().toLowerCase();
    if (key.startsWith('include')) reasons.add('includes another file');
    else if (key === 'core.worktree') reasons.add('sets its worktree');
    else if (key === 'core.attributesfile') reasons.add('sets an attributes file');
    else if (key === 'extensions.worktreeconfig') reasons.add('enables worktree-specific configuration');
  }
  const named = reasons.size === 0 ? 'could not be read' : [...reasons].join(', ');
  return `this repository's own configuration ${named}, so the page does not read it`;
}

/** Why git may not run in this folder at all, or null. Reads the folder's own configuration, once per gather. */
function verdictOf(sys: System, folder: string, budget: Budget): string | null {
  const cached = budget.verdicts.get(folder);
  if (cached !== undefined) return cached;
  let verdict: string | null;
  const shape = gitShapeRefusal(sys, folder);
  if (shape !== null) {
    verdict = shape;
  } else {
    const r = runGit(sys, budget, folder, 'config', CONFIG_READS[0] ?? [], []);
    if (r.stderr.startsWith('REFUSED by the page:')) verdict = r.stderr.slice('REFUSED by the page: '.length);
    // Exit 1 is "no matches" only for a run that completed with nothing on either stream (a failed run is refused above).
    else if (r.code === 1 && r.stdout === '' && r.stderr.trim() === '') verdict = null;
    else if (r.code === 0 && r.stdout.trim() === '') verdict = null;
    else if (r.code === 0) verdict = repoKeysVerdict(r.stdout);
    else verdict = 'the repository configuration could not be read, so the page does not read it';
  }
  budget.verdicts.set(folder, verdict);
  return verdict;
}

/** The filter drivers a folder's own configuration names, or null when they cannot be read. */
function driversOf(sys: System, folder: string, budget: Budget): readonly string[] | null {
  const cached = budget.drivers.get(folder);
  if (cached !== undefined) return cached;
  let drivers: string[] | null;
  if (gitShapeRefusal(sys, folder) !== null) {
    drivers = null;
  } else {
    const r = runGit(sys, budget, folder, 'config', CONFIG_READS[1] ?? [], []);
    drivers = parseDrivers(r);
  }
  budget.drivers.set(folder, drivers);
  return drivers;
}

/** The filter drivers named by a completed configuration read, or null when the read did not complete or cannot be judged. */
function parseDrivers(r: ExecResult): string[] | null {
  let drivers: string[] | null;
  if (r.stderr.startsWith('REFUSED by the page:')) drivers = null;
  else if (r.code === 1 && r.stdout === '' && r.stderr.trim() === '') drivers = [];
  else if (r.code !== 0) drivers = null;
  else {
    const names = new Set<string>();
    for (const line of r.stdout.split('\n')) {
      const m = /^filter\.(.+)\.(clean|smudge|process|required)$/.exec(line.trim());
      if (m !== null && m[1] !== undefined) names.add(m[1]);
    }
    drivers = names.size > MAX_FILTER_DRIVERS ? null : [...names];
  }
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
    // A scan the shared allowance refused says so (UI-1 item R5); the reason is the budget's, not a file's.
    if (named === null) return refusedGit(budget.spentReason() ?? 'the repository filter settings could not be read');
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
  // The deadline is checked again after the configuration scan above and before this run starts. Nothing is charged twice.
  const late = budget.checkTime();
  if (late !== null) return refusedGit(late);
  const r = sys.exec('git', argv, { isolatedGit: {}, timeoutMs: GIT_TIMEOUT_MS, maxOutputBytes: GIT_OUTPUT_BYTES });
  // A run that did not COMPLETE (a bound reached, output past its limit, or no process) is a refusal, never a result: its
  // exit code is not an answer, and the code 1 it carries must not read as "no matches" (UI-1 item R3, ChatGPT D03).
  if (r.failure !== undefined) {
    return refusedGit(`the git run did not finish (${FAILURE_WORDS[r.failure]}), so the page does not read it`);
  }
  return r;
}

const FAILURE_WORDS: Readonly<Record<NonNullable<ExecResult['failure']>, string>> = {
  timeout: 'it ran past its time limit',
  'output-overflow': 'its output was larger than the page reads',
  'not-started': 'it could not be started',
};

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
      // The size is charged from the entry BEFORE the read, against the whole gather's allowance (UI-1 item R4). A read past
      // the allowance returns null, and the gather then refuses the section it belonged to: nothing is shown as whole.
      if (budget.admitRead(st.size) !== null) return null;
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
      // The allowance is judged before an absent folder can answer "nothing here": an empty list is never given out of time.
      const spent = budget.admitList();
      if (spent !== null) throw new Error(`UNREADABLE: ${spent}`);
      const st = statIn(f, path);
      if (st.kind === 'nothing') return [];
      if (st.kind !== 'dir') throw new Error('UNREADABLE: a folder on the way is a link, a junction or not a folder');
      // Bounded: at most MAX_LISTING + 1 entries are read, so a huge folder is never enumerated whole (UI-1 item R4).
      if (sys.listDirBounded === undefined) throw new Error('UNREADABLE: this system cannot list a folder without reading all of it');
      const got = sys.listDirBounded(path, MAX_LISTING);
      if (got.kind === 'over') throw new Error(OVER_LISTING_MESSAGE);
      if (got.kind === 'failed') throw new Error('UNREADABLE: the folder could not be listed');
      return got.names;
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
    createExclusiveChecked: (): ExclusiveCreate => {
      refusals.push('the page writes nothing (createExclusiveChecked)');
      return 'failed';
    },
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

/** The only file name the note store creates: six digits and `.json`. */
const NOTE_FILE_NAME = /^\d{6}\.json$/;
/** One folder name on the way to a note: no separator, no `..`, no empty part (`.projectops` and a tenant id both pass). */
const SAFE_STEP = /^\.?[A-Za-z0-9][A-Za-z0-9_.-]*$/;

/**
 * How a note file create ended. `taken`: the name was held by something else before this call, and it was not touched.
 * `kept`: a file this call made is left, and this call could not remove it (the caller says so).
 */
export type NoteFileCreate = 'created' | 'taken' | 'failed' | 'kept' | 'unsafe';

/**
 * THE ONE NOTE WRITE (UI-2a M1, M4). The only capability in the agent that creates a note file, and the only code that
 * removes one. It is NOT on the page's System: `uiSystem` refuses every write. Only notes/noteStore.ts calls it.
 *
 *   * THE PATH IS FIXED: `root`, then the folders named in `segments`, then ONE new file `fileName` (six digits and .json).
 *   * EVERY STEP IS CHECKED FIRST: each folder on the way is a real folder, or is missing with every folder above it real
 *     (`statWithin`: a link or a junction on the way is `no`, even one that points inside the checkout). The file's own
 *     name must be free. Anything else is `unsafe`, and nothing is written.
 *   * A FAILED CREATE REMOVES ONLY THAT FILE, and only when this call made it (`createExclusiveChecked` says so: a name that
 *     was taken before is `taken` and is never touched). Nothing else in the folder is ever touched.
 *   * A CLEAN-UP THAT FAILS IS TRIED ONCE MORE (UI-2a F2). If the file is still there after both tries, the answer is `kept`,
 *     and the send names that file.
 *   * RESIDUAL, STATED: a torn file can remain after a killed process, or after a clean-up that failed twice. It is always
 *     named (every later read names it as not a valid note), never silent, and a torn file never parses, so it is never
 *     read as a note. A file that was written WHOLE and then failed only to close is a complete note, and is read as one.
 */
export function createNoteFileWithin(sys: System, root: string, segments: readonly string[], fileName: string, content: string): NoteFileCreate {
  if (!NOTE_FILE_NAME.test(fileName) || segments.some((s) => !SAFE_STEP.test(s))) return 'unsafe';
  if (sys.statWithin === undefined || sys.createExclusiveChecked === undefined || sys.removeFile === undefined) return 'unsafe';
  if (folderState(sys, root).kind !== 'dir') return 'unsafe';
  let at = root;
  for (const step of segments) {
    at = join(at, step);
    const kind = sys.statWithin(root, at).kind;
    if (kind !== 'dir' && kind !== 'nothing') return 'unsafe';
  }
  const file = join(at, fileName);
  if (sys.statWithin(root, file).kind !== 'nothing') return 'unsafe';
  const made = sys.createExclusiveChecked(file, content);
  // A name that something else took between the check above and this create is NOT ours: nothing at it is touched.
  if (made === 'created') return 'created';
  if (made === 'exists') return 'taken';
  if (made === 'failed') return 'failed';
  // 'partial': this call made the file and failed to finish it. Only that file is removed, and only as a plain single-name file.
  const left = sys.statWithin(root, file);
  if (left.kind === 'nothing') return 'failed';
  if (left.kind !== 'file' || left.links !== 1) return 'kept';
  // F2: the removal is tried once more when the first try leaves the file; still there after both, the answer is 'kept'.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    sys.removeFile(file);
    if (sys.statWithin(root, file).kind === 'nothing') return 'failed';
  }
  return 'kept';
}

