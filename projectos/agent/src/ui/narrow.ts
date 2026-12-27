/**
 * THE PAGE'S ONLY WAY TO READ. Every file and every `git` call the decision-inbox page makes goes through the System
 * returned here, which wraps the real one (UI-1 items B, C, G):
 *
 *   * CONTAINMENT. A file is read only if it is a plain file inside the checkout: no link, no junction and no hard
 *     link (`regularFileWithin`, the codebase's own check). A folder is listed only if every folder on the way is a
 *     real folder (`plainFilePlaceWithin`). Anything else reads as absent, or throws, so the store reports it
 *     unavailable. A path outside the checkout is never read.
 *   * GIT, NARROWED. Only read subcommands run (`diff`, `log`, `ls-tree`, `hash-object` without `-w`, `rev-parse`,
 *     `symbolic-ref`). Every one runs with the codebase's hardened environment (`isolatedGit`: no system or global
 *     configuration, no hooks, no replacement objects, no lazy fetch, no terminal prompt, no optional index locks),
 *     with `core.fsmonitor` off, no credential helper, no external diff and no textconv. Every repository filter
 *     driver is overridden to a no-op on the command line, because a clean filter runs during `diff` and
 *     `hash-object` even with fsmonitor off (measured on this codebase's git). The store's line-ending rules are kept.
 *   * BOUNDED. Each git run has a timeout and an output bound.
 *
 * WHY NO CHANGE TO THE STORE. `inboxStore` is not modified: its history check runs the same git calls it always did,
 * and this wrapper adds only flags and overrides. The decision path (the owner-only decide seam and the rest of the
 * store writes) keeps its own
 * git calls and is NOT narrowed here; that gap is reported, not fixed in this slice.
 */
import { isAbsolute, join, relative } from 'node:path';
import type { ExecResult, System } from '../system.js';

export const GIT_TIMEOUT_MS = 8000;
export const GIT_OUTPUT_BYTES = 4 * 1024 * 1024;
const MAX_FILTER_DRIVERS = 32;

/** The read-only subcommands the page may run. Anything else is refused, and nothing is forwarded. */
const READ_ONLY_GIT = new Set(['diff', 'log', 'ls-tree', 'hash-object', 'rev-parse', 'symbolic-ref', 'show']);
/** Subcommands that could render a repository's own text conversion or external program; these switch it off. */
const NO_EXTERNAL_PROGRAM = new Set(['diff', 'log', 'show']);
const WRITE_FLAGS = new Set(['-w', '--stdin', '--stdin-paths', '--literally']);

export interface NarrowStats {
  /** git processes this wrapper started, filter discovery included. */
  readonly gitRuns: () => number;
  /** Refusals, each a short reason: a write, an unknown subcommand, an escape from the checkout. */
  readonly refusals: () => readonly string[];
}

export interface NarrowedSystem {
  readonly sys: System;
  readonly stats: NarrowStats;
}

const refusedGit = (why: string): ExecResult => ({ code: 126, stdout: '', stderr: `REFUSED by the page: ${why}` });

/** True when `path` is strictly inside `root` (not the root itself, and no `..` on the way out). */
export function insideRoot(root: string, path: string): boolean {
  const named = relative(root, path);
  if (named === '' || isAbsolute(named)) return false;
  return !named.split(/[\\/]/).includes('..');
}

/** The filter drivers the checkout's own configuration names. Reading configuration runs no program. */
function filterDrivers(sys: System, root: string): string[] | null {
  const r = sys.exec('git', ['-C', root, 'config', '--name-only', '--get-regexp', '^filter\\.'], {
    isolatedGit: {},
    timeoutMs: GIT_TIMEOUT_MS,
    maxOutputBytes: GIT_OUTPUT_BYTES,
  });
  // `git config --get-regexp` answers 1 with nothing on stderr when no key matches: that is "no drivers".
  if (r.code !== 0 && !(r.code === 1 && r.stderr.trim() === '')) return null;
  const names = new Set<string>();
  for (const line of r.stdout.split('\n')) {
    const m = /^filter\.(.+)\.(clean|smudge|process|required)$/.exec(line.trim());
    if (m !== null && m[1] !== undefined) names.add(m[1]);
  }
  return names.size > MAX_FILTER_DRIVERS ? null : [...names];
}

/**
 * The narrowed System for one checkout. `root` is the only repository a git call may name; a call naming another is
 * refused. The filter-driver list is read once per narrowed System, so a burst of reads costs one discovery.
 */
export function uiSystem(sys: System, root: string): NarrowedSystem {
  let runs = 0;
  const refusals: string[] = [];
  let drivers: string[] | null | undefined;
  const refuse = (why: string): ExecResult => {
    refusals.push(why);
    return refusedGit(why);
  };

  const narrowed: System = {
    ...sys,
    cwd: () => root,
    readText(path) {
      if (!insideRoot(root, path)) return null;
      if (sys.regularFileWithin === undefined || !sys.regularFileWithin(root, path)) return null;
      return sys.readText(path);
    },
    listDir(path) {
      if (!insideRoot(root, path)) throw new Error('UNREADABLE: a folder outside the checkout is not listed');
      if (sys.nothingAt?.(path) === true) return [];
      if (sys.plainFilePlaceWithin === undefined || sys.plainFilePlaceWithin(root, join(path, '.not-a-record')) !== true) {
        throw new Error('UNREADABLE: a folder on the way is a link, a junction or not a folder');
      }
      return sys.listDir(path);
    },
    exec: (cmd, args): ExecResult => {
      if (cmd !== 'git') return refuse('only git is run from the page');
      // One leading flag is allowed: --no-replace-objects, which only ever makes git read the objects it names.
      const lead = args[0] === '--no-replace-objects' ? ['--no-replace-objects'] : [];
      const at = lead.length;
      if (args[at] !== '-C' || args[at + 1] !== root) return refuse('a git call must name this checkout and no other');
      const sub = args[at + 2];
      if (typeof sub !== 'string' || !READ_ONLY_GIT.has(sub)) return refuse(`git ${String(sub)} is not a read the page makes`);
      if (sub === 'hash-object' && args.some((a) => WRITE_FLAGS.has(a))) return refuse('hash-object may not write objects');
      if (drivers === undefined) drivers = filterDrivers(sys, root);
      if (drivers === null) return refuse('the repository filter settings could not be read');
      runs += 1;
      const overrides = drivers.flatMap((d) => [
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
        '-c',
        'core.fsmonitor=false',
        '-c',
        'core.untrackedCache=false',
        '-c',
        'credential.helper=',
        ...overrides,
        ...lead,
        '-C',
        root,
        sub,
        ...(NO_EXTERNAL_PROGRAM.has(sub) ? ['--no-ext-diff', '--no-textconv'] : []),
        ...args.slice(at + 3),
      ];
      return sys.exec('git', argv, { isolatedGit: {}, timeoutMs: GIT_TIMEOUT_MS, maxOutputBytes: GIT_OUTPUT_BYTES });
    },
  };

  return {
    sys: narrowed,
    stats: { gitRuns: () => runs + (drivers === undefined ? 0 : 1), refusals: () => [...refusals] },
  };
}
