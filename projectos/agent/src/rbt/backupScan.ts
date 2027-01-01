/**
 * The RBT backup check (PROJECTOS-RBT-BACKUP-CHECK1A): a READ-ONLY look at the git checkouts under some
 * folders, and the card that asks the owner whether their commits that are on no remote may be copied out.
 *
 * THE STRUCTURE (docs/rbt-backup-check-structure.md). Five pieces, each in one place in this module, and
 * each used by backup-check, by carry-out and by the restore check alike:
 *
 *   S1 `supportedCheckoutProblem`  ONE RULE decides whether a checkout is supported, before any git call
 *                                  whose behaviour depends on the checkout's own settings or object store.
 *                                  It works from an allow-list (`S1_ALLOWED_SETTINGS`) and refuses what it
 *                                  does not support; it never follows, resolves or validates what an
 *                                  unsupported arrangement points at.
 *   S2 `runGit`                    ONE FIXED GIT ENVIRONMENT for every git call: system and global settings
 *                                  suppressed, replacement objects, grafts and lazy fetches off, hooks and
 *                                  fsmonitor off, every protocol disallowed, `--no-optional-locks`, a time
 *                                  limit, a fixed argument list through the System seam, no shell.
 *   S3 `reportProblem`             ONE REPORT CONTRACT with every limit (`BACKUP_LIMITS`): backup-check
 *                                  validates the exact text it would write against it before it writes the
 *                                  report or a card, and carry-out validates what it reads against it.
 *   S4 `Ledger`                    ONE LEDGER of every file and folder a command creates, entered at the
 *                                  moment of creation; every left-behind disclosure and count comes from it.
 *   S5 `findCheckouts`             ONE WAY TO CLASSIFY A FOLDER: git metadata only by identity, nothing
 *                                  skipped by name, an inspection failure never taken as absence.
 *
 * WHAT IT COUNTS, PER CHECKOUT. The commits that are on no remote (one revision selection, `selectionOf`),
 * the changed or untracked files, the remotes and remote-tracking refs, and the time of the newest
 * remote-tracking commit. A checkout that is not read is recorded with its kind (unreadable, partial clone,
 * or unsupported arrangement) and reason, counted under its own count, and makes the result incomplete.
 *
 * UNTRUSTED INPUT. Every path given on the command line, and every path a card or a report carries, is
 * checked by `pathProblem` before any filesystem or git call uses it, and placed by `placeOf`, which checks
 * each existing link's target before following it. A `.git` pointer found in a scanned folder is checked by
 * `pathProblem` and is never followed.
 *
 * WHAT IS AND IS NOT COPIED. Bundles hold committed work only. The report, the card and the receipt keep
 * two separate counts — commits copied, and changed files detected, not copied — and none of them says or
 * implies that work that was never committed is kept anywhere.
 */
import { createHash } from 'node:crypto';
import {
  closeSync,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readlinkSync,
  readSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, parse as parsePath, resolve } from 'node:path';
import { inbox as core } from '@projectos/core';
import type { ExecResult, System } from '../system.js';

// ---------------------------------------------------------------------------
// S3, part 1: the limits both tools share (criterion 15)
// ---------------------------------------------------------------------------

/** Folders one backup-check visits at most, over all its roots. */
export const MAX_SCAN_FOLDERS = 200_000;
/**
 * The highest folder limit an owner may choose with `--max-folders` (F75 slice 1), and the highest a report may
 * declare as its `limits.maxFolders`. Well under the runtime's Map capacity (2^24): the walk keeps one entry per folder.
 */
export const MAX_SCAN_FOLDERS_CEILING = 2_000_000;
/** How deep below a root the walk goes; a root is depth 0. */
export const MAX_SCAN_DEPTH = 64;
/** Checkouts one report holds at most: backup-check stops at this many and carry-out refuses more. */
export const MAX_REPORT_CHECKOUTS = 10_000;
/** Bytes one report holds at most: backup-check writes none larger and carry-out reads none larger. */
export const MAX_REPORT_BYTES = 32 * 1024 * 1024;
/** Roots one report names at most. */
export const MAX_REPORT_ROOTS = 1_000;
/** Entries one report list (folders not listed, links not followed) holds at most. */
export const MAX_REPORT_LIST_ENTRIES = 200_000;
/** Characters one text in a report (a path, a reason) holds at most. */
export const MAX_REPORT_TEXT_LENGTH = 32_767;
/** Older stash entries one checkout entry names at most. */
export const MAX_REPORT_OLDER_STASH_ENTRIES = 10_000;

export interface BackupLimits {
  readonly maxFolders: number;
  readonly maxDepth: number;
  readonly maxCheckouts: number;
  readonly maxReportBytes: number;
  readonly maxRoots: number;
  readonly maxListEntries: number;
  readonly maxTextLength: number;
  readonly maxOlderStashEntries: number;
}

/** THE ONE SET OF LIMITS. backup-check and carry-out both take these, so no report one writes is refused by the other. */
export const BACKUP_LIMITS: BackupLimits = Object.freeze({
  maxFolders: MAX_SCAN_FOLDERS,
  maxDepth: MAX_SCAN_DEPTH,
  maxCheckouts: MAX_REPORT_CHECKOUTS,
  maxReportBytes: MAX_REPORT_BYTES,
  maxRoots: MAX_REPORT_ROOTS,
  maxListEntries: MAX_REPORT_LIST_ENTRIES,
  maxTextLength: MAX_REPORT_TEXT_LENGTH,
  maxOlderStashEntries: MAX_REPORT_OLDER_STASH_ENTRIES,
});

// ---------------------------------------------------------------------------
// S4: the one ledger of what a command created (criterion 17)
// ---------------------------------------------------------------------------

export type LeftKind = 'claim' | 'reservation' | 'report' | 'card' | 'receipt' | 'staging-folder' | 'scratch-folder' | 'holding-folder' | 'folder';

/** Something a command made and did not remove: shown by path in its output, which stays on this machine. */
export interface LeftBehind {
  readonly kind: LeftKind;
  readonly path: string;
  readonly detail: string;
}

/** The whole line, path included: NO length limit shortens it (S4). */
export const leftLine = (l: LeftBehind): string => `  LEFT BEHIND (${l.kind}): ${l.path} (${l.detail})`;

export type LedgerOutcome = 'open' | 'published' | 'removed' | 'left';

/** One item a command created, entered at the moment it was created, with its identity when it has one. */
export interface LedgerEntry {
  readonly kind: LeftKind;
  readonly path: string;
  /** A folder's identity (device and file id) when it was made; null when it has none or it could not be read. */
  readonly id: string | null;
  outcome: LedgerOutcome;
  detail: string;
}

const UNPROVEN = 'this command made it and could not show what became of it, so it was left';

/**
 * S4. EVERY FILE AND FOLDER A COMMAND CREATES IS ENTERED HERE WHEN IT IS CREATED, and each entry ends in
 * exactly one outcome: published, removed, or left behind. An entry whose outcome was never proven is left
 * behind. Every created-item, clean-up and left-behind disclosure and count comes from this ledger, as it
 * stands when each output is finalised, and from nothing else.
 */
export class Ledger {
  private readonly items: LedgerEntry[] = [];

  made(kind: LeftKind, path: string, id: string | null = null): LedgerEntry {
    const entry: LedgerEntry = { kind, path, id, outcome: 'open', detail: '' };
    this.items.push(entry);
    return entry;
  }

  /** Made, and left at once: something created whose identity, or whose removal, could not be shown. */
  madeAndLeft(kind: LeftKind, path: string, detail: string): LedgerEntry {
    const entry = this.made(kind, path, null);
    this.left(entry, detail);
    return entry;
  }

  published(entry: LedgerEntry): void {
    if (entry.outcome === 'open') entry.outcome = 'published';
  }

  removed(entry: LedgerEntry): void {
    entry.outcome = 'removed';
    entry.detail = '';
  }

  left(entry: LedgerEntry, detail: string): void {
    entry.outcome = 'left';
    entry.detail = detail;
  }

  get entries(): readonly LedgerEntry[] {
    return this.items;
  }

  /** The items DECIDED left behind so far. Open items (the claim while it is held) are not yet decided. */
  decidedLeft(): readonly LeftBehind[] {
    return this.items.filter((e) => e.outcome === 'left').map((e) => ({ kind: e.kind, path: e.path, detail: e.detail }));
  }

  /** Close the ledger: an item whose outcome was never proven is left behind. */
  closeOpen(): void {
    for (const e of this.items) if (e.outcome === 'open') this.left(e, UNPROVEN);
  }

  /** The final disclosure: every item left behind, after `closeOpen`. */
  finalLeft(): readonly LeftBehind[] {
    this.closeOpen();
    return this.decidedLeft();
  }
}

// ---------------------------------------------------------------------------
// The file operations the System seam does not carry
// ---------------------------------------------------------------------------

export type BoundedRead =
  | { readonly ok: true; readonly bytes: Buffer }
  | { readonly ok: false; readonly problem: 'missing' | 'not-a-file' | 'too-large' | 'unreadable' };

/** A folder this command made, with the identity it had when it was made. */
export interface MadeFolder {
  readonly path: string;
  readonly id: string;
}

/**
 * A new temporary folder, or why there is none. `unproven` names a folder that WAS made but whose identity
 * could not be read, so it cannot be shown to be this command's own: it is entered in the ledger as left.
 */
export type MadeTemp = { readonly ok: true; readonly folder: MadeFolder } | { readonly ok: false; readonly unproven: string | null };

/** What `makeDirs` made: see there. `ok` is false when the whole path could not be made a folder. */
export interface MadeDirs {
  readonly ok: boolean;
  readonly made: readonly MadeFolder[];
  readonly unproven: readonly string[];
}

/**
 * The private holding folder `discard` made beside a reservation (F09): its path, the identity it had when
 * made (null when that could not be read, so it cannot be shown to be this command's own), and whether it
 * was removed. Its whole life goes into the command's ledger, a successful removal included.
 */
export interface HoldingFolder {
  readonly path: string;
  readonly id: string | null;
  readonly removed: boolean;
}

/** What `discard` did: whether the reservation is gone, and the holding folder it made, if it made one. */
export interface Discarded {
  readonly gone: boolean;
  readonly holding: HoldingFolder | null;
}

/**
 * WHAT THIS MODULE NEEDS FROM THE DISK BEYOND `System`. Production passes `nodeBackupFiles`; a test may wrap
 * it to watch it or to make one step fail.
 */
export interface BackupFiles {
  /**
   * What is at this path, NOT following a link at the path itself: a link is never walked into. `missing`
   * only when the system says nothing is there; when the path could not be looked at (no permission, an
   * I/O failure), `uninspectable`, which is never taken as absence.
   */
  kindOf(path: string): 'directory' | 'file' | 'link' | 'missing' | 'other' | 'uninspectable';
  /** The identity (device and file id) of the real folder at this path (not a link), or null. */
  idOf(path: string): string | null;
  /** Where the link at this path points, as written in the link, or null. */
  linkTarget(path: string): string | null;
  /**
   * The path with every link and short name resolved, or null when that real name cannot be obtained. The
   * placement rules call it only on a part of a path that exists, so null there is a refusal (F03), never a
   * reason to carry on with the spelling as given.
   */
  realPath(path: string): string | null;
  /** The names in a folder, or null when it cannot be listed: a listing failure is never an empty folder. */
  listDir(path: string): readonly string[] | null;
  /** The bytes of a PLAIN FILE (not a link), refused above `maxBytes`. */
  readBounded(path: string, maxBytes: number): BoundedRead;
  /** The lowercase hex sha-256 of the file's bytes, or null when it cannot be read. */
  sha256Of(path: string): string | null;
  /** The file's size in bytes, or null when it cannot be read. */
  sizeOf(path: string): number | null;
  /** The first `n` bytes of the file as latin-1 text, or null when it cannot be read. */
  head(path: string, n: number): string | null;
  /** The folder new scratch and staging folders are made in, so it can be checked before they are made. */
  tempRoot(): string;
  /** A NEW, EMPTY folder under `tempRoot()` for the restore check. */
  makeScratchDir(): MadeTemp;
  /** A NEW, EMPTY, private folder under `tempRoot()` where git writes a bundle before it is placed. */
  makeStagingDir(): MadeTemp;
  /** Remove a folder this command made, and what it holds, ONLY while it is still that folder. `true` when gone. */
  removeMadeTree(folder: MadeFolder): boolean;
  /**
   * Make this folder and any parent that is missing. Every folder this call made is in the answer, whether
   * or not the whole path could be made: `made` (outermost first) with the identity each had when made, and
   * `unproven` for one that now stands but whose identity could not be read, so it is disclosed, not lost.
   */
  makeDirs(path: string): MadeDirs;
  /** Remove a folder this command made ONLY while it is still that folder and empty. `true` when gone. */
  removeMadeDir(folder: MadeFolder): boolean;
  /**
   * RESERVE A NAME AND HOLD IT: create the file only if nothing is there, and keep it open. What is then
   * written goes through this handle, to this file.
   */
  reserve(path: string): number | null;
  /** Is the file held open as `handle` the very file at `path` now (same device, same file id, a plain file)? */
  isHeldAt(handle: number, path: string): boolean;
  /** Copy every byte of `from` into the held file, flush it to disk, and say whether all of it went. */
  copyInto(handle: number, from: string): boolean;
  /** Write this text (UTF-8) into the held file, flush it to disk, and say whether all of it went. */
  writeInto(handle: number, text: string): boolean;
  /**
   * TAKE BACK AN EMPTY RESERVATION, AND NOTHING ELSE. Whatever stands at `path` is first moved, in one step,
   * into a new private folder beside it; only if what was moved is the very file held as `handle`, and still
   * empty, is it removed. Anything else is put back where it was without overwriting. Releases the handle.
   * The private folder is named in the answer whatever became of it, so the ledger records its whole life
   * (F09). A private folder whose identity cannot be read is not used and not removed.
   */
  discard(handle: number, path: string): Discarded;
  /** Close a held file. */
  release(handle: number): void;
}

const CHUNK = 1024 * 1024;

/**
 * The identity of a real folder (not a link), from its stat, or null. An identity that is not usable (a file id of
 * 0, which some filesystems give every folder) is no identity at all, as `usableIdentity` judges it (F06, W9).
 */
export function folderIdFromStat(s: { readonly dev: bigint; readonly ino: bigint; isDirectory(): boolean; isSymbolicLink(): boolean }): string | null {
  if (!s.isDirectory() || s.isSymbolicLink()) return null;
  const id = `${s.dev}:${s.ino}`;
  return usableIdentity(id) ? id : null;
}

/** The identity of a real folder (not a link) at this path, or null. */
function folderIdOf(path: string): string | null {
  try {
    return folderIdFromStat(lstatSync(path, { bigint: true }));
  } catch {
    return null;
  }
}

function madeTemp(prefix: string): MadeTemp {
  let path: string;
  try {
    path = mkdtempSync(join(tmpdir(), prefix));
  } catch {
    return { ok: false, unproven: null };
  }
  // MADE, BUT NOT SHOWN TO BE OURS: the path is kept, so the folder is disclosed rather than lost.
  const id = folderIdOf(path);
  return id === null ? { ok: false, unproven: path } : { ok: true, folder: { path, id } };
}

/** Only these say that nothing is at a path; any other failure to look is not absence. */
const ABSENT_CODES = new Set(['ENOENT', 'ENOTDIR']);
const isAbsent = (error: unknown): boolean => typeof error === 'object' && error !== null && ABSENT_CODES.has(String((error as { code?: unknown }).code));

/** Gone only when the system says nothing is there: a path that cannot be looked at is not shown removed. */
function isGone(path: string): boolean {
  try {
    lstatSync(path);
    return false;
  } catch (error) {
    return isAbsent(error);
  }
}

export const nodeBackupFiles: BackupFiles = {
  kindOf(path) {
    try {
      const s = lstatSync(path);
      return s.isSymbolicLink() ? 'link' : s.isDirectory() ? 'directory' : s.isFile() ? 'file' : 'other';
    } catch (error) {
      return isAbsent(error) ? 'missing' : 'uninspectable';
    }
  },
  idOf(path) {
    return folderIdOf(path);
  },
  linkTarget(path) {
    try {
      return readlinkSync(path);
    } catch {
      return null;
    }
  },
  realPath(path) {
    try {
      return realpathSync.native(path);
    } catch {
      return null;
    }
  },
  listDir(path) {
    try {
      return readdirSync(path);
    } catch {
      return null;
    }
  },
  readBounded(path, maxBytes) {
    try {
      const s = lstatSync(path);
      if (!s.isFile()) return { ok: false, problem: 'not-a-file' };
      if (s.size > maxBytes) return { ok: false, problem: 'too-large' };
    } catch (error) {
      return { ok: false, problem: isAbsent(error) ? 'missing' : 'unreadable' };
    }
    let fd: number;
    try {
      fd = openSync(path, 'r');
    } catch {
      return { ok: false, problem: 'unreadable' };
    }
    try {
      const f = fstatSync(fd);
      if (!f.isFile()) return { ok: false, problem: 'not-a-file' };
      if (f.size > maxBytes) return { ok: false, problem: 'too-large' };
      // READ NO MORE THAN ONE BYTE PAST THE LIMIT, whatever the size said: a file that grew is still refused.
      const parts: Buffer[] = [];
      let total = 0;
      const buf = Buffer.alloc(Math.min(CHUNK, maxBytes + 1));
      for (;;) {
        const want = Math.min(buf.length, maxBytes + 1 - total);
        if (want <= 0) break;
        const n = readSync(fd, buf, 0, want, null);
        if (n === 0) break;
        parts.push(Buffer.from(buf.subarray(0, n)));
        total += n;
      }
      if (total > maxBytes) return { ok: false, problem: 'too-large' };
      return { ok: true, bytes: Buffer.concat(parts, total) };
    } catch {
      return { ok: false, problem: 'unreadable' };
    } finally {
      closeSync(fd);
    }
  },
  sha256Of(path) {
    let fd: number;
    try {
      fd = openSync(path, 'r');
    } catch {
      return null;
    }
    try {
      const hash = createHash('sha256');
      const buf = Buffer.alloc(CHUNK);
      for (;;) {
        const n = readSync(fd, buf, 0, CHUNK, null);
        if (n === 0) break;
        hash.update(buf.subarray(0, n));
      }
      return hash.digest('hex');
    } catch {
      return null;
    } finally {
      closeSync(fd);
    }
  },
  sizeOf(path) {
    try {
      return statSync(path).size;
    } catch {
      return null;
    }
  },
  head(path, n) {
    let fd: number;
    try {
      fd = openSync(path, 'r');
    } catch {
      return null;
    }
    try {
      const buf = Buffer.alloc(n);
      const got = readSync(fd, buf, 0, n, 0);
      return buf.subarray(0, got).toString('latin1');
    } catch {
      return null;
    } finally {
      closeSync(fd);
    }
  },
  tempRoot() {
    return tmpdir();
  },
  makeScratchDir() {
    return madeTemp('projectos-rbt-restore-');
  },
  makeStagingDir() {
    return madeTemp('projectos-rbt-stage-');
  },
  removeMadeTree(folder) {
    // ONLY WHILE IT IS STILL THE FOLDER THIS COMMAND MADE: a link or another folder at the name is left alone.
    if (folderIdOf(folder.path) !== folder.id) return false;
    try {
      rmSync(folder.path, { recursive: true, force: true });
      return isGone(folder.path);
    } catch {
      return false;
    }
  },
  makeDirs(path) {
    const absolute = resolve(path);
    // THE MISSING FOLDERS ARE FOUND FIRST, by looking, never from what `mkdirSync` answers. A path that
    // cannot be looked at is not taken as missing: nothing is made over it.
    const missing: string[] = [];
    for (let cur = absolute; ; cur = dirname(cur)) {
      let there = true;
      try {
        lstatSync(cur);
      } catch (error) {
        if (!isAbsent(error)) return { ok: false, made: [], unproven: [] };
        there = false;
      }
      if (there) break;
      missing.push(cur);
      if (dirname(cur) === cur) break;
    }
    let whole = false;
    try {
      mkdirSync(absolute, { recursive: true });
      whole = statSync(absolute).isDirectory();
    } catch {
      whole = false;
    }
    // EVERY FOLDER THAT WAS MISSING AND NOW STANDS is this call's, made in full or only in part: each is
    // returned, with its identity, or as unproven when its identity cannot be read.
    const made: MadeFolder[] = [];
    const unproven: string[] = [];
    for (const d of missing.reverse()) {
      let stands = true;
      try {
        lstatSync(d);
      } catch (error) {
        stands = !isAbsent(error);
      }
      if (!stands) continue;
      const id = folderIdOf(d);
      if (id !== null) made.push({ path: d, id });
      else unproven.push(d);
    }
    return { ok: whole, made, unproven };
  },
  removeMadeDir(folder) {
    if (folderIdOf(folder.path) !== folder.id) return false;
    try {
      // rmdir removes an EMPTY folder only; a folder holding anything is refused by the system and kept.
      rmdirSync(folder.path);
      return isGone(folder.path);
    } catch {
      return false;
    }
  },
  reserve(path) {
    try {
      // 'wx': create, and fail if anything is there. A link at the name itself is "something there".
      return openSync(path, 'wx');
    } catch {
      return null;
    }
  },
  isHeldAt(handle, path) {
    return sameHeldFile(handle, path);
  },
  copyInto(handle, from) {
    let src: number;
    try {
      src = openSync(from, 'r');
    } catch {
      return false;
    }
    try {
      const buf = Buffer.alloc(CHUNK);
      let at = 0;
      for (;;) {
        const n = readSync(src, buf, 0, CHUNK, null);
        if (n === 0) break;
        let done = 0;
        while (done < n) {
          done += writeSync(handle, buf, done, n - done, at + done);
        }
        at += n;
      }
      fsyncSync(handle);
      return fstatSync(handle).size === statSync(from).size;
    } catch {
      return false;
    } finally {
      closeSync(src);
    }
  },
  writeInto(handle, text) {
    try {
      const bytes = Buffer.from(text, 'utf8');
      let done = 0;
      while (done < bytes.length) done += writeSync(handle, bytes, done, bytes.length - done, done);
      fsyncSync(handle);
      return fstatSync(handle).size === bytes.length;
    } catch {
      return false;
    }
  },
  discard(handle, path) {
    const closeHeld = (): void => {
      try {
        closeSync(handle);
      } catch {
        // already closed: nothing is held
      }
    };
    // A NEW PRIVATE FOLDER BESIDE THE NAME, so the move below is one rename on one volume.
    let priv: string;
    try {
      priv = mkdtempSync(join(dirname(path), '.projectops-unfilled-'));
    } catch {
      closeHeld();
      return { gone: false, holding: null };
    }
    // F09: THE HOLDING FOLDER IS NAMED IN EVERY ANSWER, with the identity it had when made. One whose identity
    // cannot be read cannot be shown to be ours: it is not used and not removed, and the reservation stays.
    const id = folderIdOf(priv);
    if (id === null) {
      closeHeld();
      return { gone: false, holding: { path: priv, id: null, removed: false } };
    }
    /** Remove the holding folder only while it is still the folder made, and say whether it is gone. */
    const removeHolding = (recursive: boolean): boolean => {
      if (folderIdOf(priv) !== id) return false;
      try {
        if (recursive) rmSync(priv, { recursive: true, force: true });
        else rmdirSync(priv);
      } catch {
        return false;
      }
      return isGone(priv);
    };
    const moved = join(priv, 'reservation');
    try {
      renameSync(path, moved);
    } catch {
      closeHeld();
      return { gone: false, holding: { path: priv, id, removed: removeHolding(false) } };
    }
    let ours = false;
    try {
      ours = sameHeldFile(handle, moved) && fstatSync(handle).size === 0;
    } catch {
      ours = false;
    }
    closeHeld();
    if (ours) {
      const removed = removeHolding(true);
      return { gone: removed, holding: { path: priv, id, removed } };
    }
    // NOT OURS: put back exactly where it was, never over anything that stands there now.
    try {
      linkSync(moved, path);
      unlinkSync(moved);
    } catch {
      // Left in the private folder, untouched: nothing of it is removed, and the folder is named.
      return { gone: false, holding: { path: priv, id, removed: false } };
    }
    return { gone: false, holding: { path: priv, id, removed: removeHolding(false) } };
  },
  release(handle) {
    try {
      closeSync(handle);
    } catch {
      // already closed: nothing is held
    }
  },
};

/**
 * Is the file held open as `handle` the very file at `path` now? BOTH SIDES ARE READ FROM AN OPEN HANDLE,
 * the same way: on Windows a stat by path and a stat by handle can be answered by different system calls,
 * whose volume and file ids need not be spelled alike.
 */
function sameHeldFile(handle: number, path: string): boolean {
  let fd: number | null = null;
  try {
    if (!lstatSync(path).isFile()) return false;
    fd = openSync(path, 'r');
    const held = fstatSync(handle, { bigint: true });
    const there = fstatSync(fd, { bigint: true });
    return held.isFile() && there.isFile() && held.dev === there.dev && held.ino === there.ino && lstatSync(path).isFile();
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // already closed
      }
    }
  }
}

// ---------------------------------------------------------------------------
// S4, part 2: creating and taking back, always through the ledger
// ---------------------------------------------------------------------------

/** Make a folder and its missing parents, entering every folder made in the ledger as it is made. */
export function makeDirsLedgered(files: BackupFiles, ledger: Ledger, path: string): { readonly ok: boolean; readonly made: readonly LedgerEntry[] } {
  const r = files.makeDirs(path);
  const made = r.made.map((d) => ledger.made('folder', d.path, d.id));
  for (const u of r.unproven) ledger.madeAndLeft('folder', u, 'a folder this command made could not be shown to be its own (its identity could not be read), so it was left');
  return { ok: r.ok, made };
}

/**
 * Remove the folders one call made, innermost first, each ONLY while it is still the folder that was made
 * (same identity, not a link) and empty. Each entry ends removed or left; an outer folder of one that was
 * left cannot be empty, so it is left too.
 */
export function takeBackDirs(files: BackupFiles, ledger: Ledger, made: readonly LedgerEntry[]): void {
  let blocked = false;
  for (const e of [...made].reverse()) {
    if (e.outcome === 'removed') continue;
    if (e.outcome === 'left') {
      blocked = true;
      continue;
    }
    if (!blocked && e.id !== null && files.removeMadeDir({ path: e.path, id: e.id })) ledger.removed(e);
    else {
      ledger.left(e, 'a folder this command made could not be shown empty and its own, so it was left');
      blocked = true;
    }
  }
}

/** The folders made hold what was published in them: they are published too. */
export function publishDirs(ledger: Ledger, made: readonly LedgerEntry[]): void {
  for (const e of made) ledger.published(e);
}

/** TAKE BACK OUR OWN EMPTY RESERVATION, AND NOTHING ELSE (see `BackupFiles.discard`), through the ledger. */
export function giveBackReservation(files: BackupFiles, ledger: Ledger, entry: LedgerEntry, handle: number, path: string, detailIfLeft: string): boolean {
  const d = files.discard(handle, path);
  // F09: THE HOLDING FOLDER'S WHOLE LIFE IS IN THE LEDGER: entered as made, then removed or left.
  if (d.holding !== null) {
    const holding = ledger.made('holding-folder', d.holding.path, d.holding.id);
    if (d.holding.removed) ledger.removed(holding);
    else if (d.holding.id === null) ledger.left(holding, 'a private folder this command made beside a reservation, to take it back, could not be shown to be its own (its identity could not be read), so it was not used and was left');
    else ledger.left(holding, 'a private folder this command made beside a reservation, to take it back, could not be removed, so it was left');
  }
  if (d.gone) ledger.removed(entry);
  else ledger.left(entry, detailIfLeft);
  return d.gone;
}

/**
 * TAKE BACK AN EMPTY RESERVATION THAT LANDED WHERE A LINK LED. Only if the held file is the file at the
 * place `path` resolves to now is it handed to `discard`. Releases the handle either way.
 */
export function takeBackStray(files: BackupFiles, ledger: Ledger, entry: LedgerEntry, handle: number, path: string): boolean {
  const detail = 'an empty reservation could not be shown to be this command’s own where its path led, so it was left';
  const landed = files.realPath(path);
  if (landed !== null && files.isHeldAt(handle, landed)) return giveBackReservation(files, ledger, entry, handle, landed, detail);
  files.release(handle);
  ledger.left(entry, detail);
  return false;
}

/** What became of a text file written through a held reservation. */
export type HeldWrite = 'written' | 'exists' | 'moved' | 'failed';

/**
 * WRITE A NEW TEXT FILE ONLY WHERE IT WAS ALLOWED TO GO. The place is checked BEFORE any folder on it is
 * made, again once its folders exist, and again on the held file once the name is reserved; only then are
 * the bytes written, through that handle. Every folder made and the file itself are entered in the ledger
 * when they are created, and each ends published, removed or left.
 */
export function writeHeldText(files: BackupFiles, ledger: Ledger, path: string, text: string, allowed: (canonical: string) => boolean, kind: LeftKind): HeldWrite {
  const before = placeOf(files, path);
  if (!before.ok || !samePath(before.path, path) || !allowed(before.path)) return 'moved';
  const dirs = makeDirsLedgered(files, ledger, dirname(path));
  if (!dirs.ok) {
    takeBackDirs(files, ledger, dirs.made);
    return 'failed';
  }
  const placed = placeOf(files, path);
  if (!placed.ok || !samePath(placed.path, path) || !allowed(placed.path)) {
    takeBackDirs(files, ledger, dirs.made);
    return 'moved';
  }
  const handle = files.reserve(path);
  if (handle === null) {
    const there = files.kindOf(path);
    takeBackDirs(files, ledger, dirs.made);
    return there === 'missing' ? 'failed' : 'exists';
  }
  const entry = ledger.made(kind, path);
  // F10: A THROW FROM HERE ON leaves the file and its folders open in the ledger, so the command's top level
  // discloses them as left behind; the handle is released whatever happens.
  let wrote = false;
  let handedBack = false;
  try {
    const now = placeOf(files, path);
    if (!files.isHeldAt(handle, path) || !now.ok || !samePath(now.path, path) || !allowed(now.path)) {
      // takeBackStray releases the handle itself.
      handedBack = true;
      takeBackStray(files, ledger, entry, handle, path);
      takeBackDirs(files, ledger, dirs.made);
      return 'moved';
    }
    wrote = files.writeInto(handle, text);
  } finally {
    if (!handedBack) files.release(handle);
  }
  if (wrote && files.sha256Of(path) === sha256OfText(text)) {
    ledger.published(entry);
    publishDirs(ledger, dirs.made);
    return 'written';
  }
  ledger.left(entry, 'a file this command reserved was not written whole; it was left, and must not be used');
  takeBackDirs(files, ledger, dirs.made);
  return 'failed';
}

// ---------------------------------------------------------------------------
// Paths (criterion 11)
// ---------------------------------------------------------------------------

/** The Windows device names, compared whole and ignoring letter case (see `namesWindowsDevice`). */
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3]|conin\$|conout\$|clock\$)$/i;

/**
 * DOES ONE PATH COMPONENT NAME A WINDOWS DEVICE? Each component is judged on its own (R10-01). The first
 * component loses a leading drive prefix such as `C:`. Then the text before the component's FIRST dot is
 * taken, its trailing spaces are removed, and that is compared, ignoring letter case, with the device names.
 * So `NUL .txt`, `con .log`, `COM1  .x`, `aux.`, `LPT1 ` and `C:NUL .txt` name devices; `nullable.txt`,
 * `console` and `auxiliary` do not.
 */
export function namesWindowsDevice(component: string, first: boolean): boolean {
  const name = first ? component.replace(/^[A-Za-z]:/, '') : component;
  const dot = name.indexOf('.');
  const stem = (dot === -1 ? name : name.slice(0, dot)).replace(/ +$/, '');
  return WINDOWS_DEVICE.test(stem);
}

/**
 * WHY A PATH IS NOT ONE THESE TOOLS USE, or null. Checked before any filesystem or git call uses it: a path
 * that starts with two slashes or backslashes (a network share, or a `\\.\` or `\\?\` device path), and a
 * path that names a device, are refused.
 */
export function pathProblem(p: string): string | null {
  if (typeof p !== 'string' || p === '') return 'it is empty';
  if (p.includes('\0')) return 'it holds a character no path may hold';
  if (/^[\\/]{2}/.test(p)) return 'it is a network or device path (it starts with two slashes or backslashes)';
  if (process.platform === 'win32') {
    const parts = p.split(/[\\/]/);
    for (const [i, part] of parts.entries()) {
      if (namesWindowsDevice(part, i === 0)) return 'it names a device';
    }
    if (p.replace(/^[A-Za-z]:/, '').includes(':')) return 'it names a device or a stream (a colon after its drive)';
  } else if (/^\/dev(?:\/|$)/.test(resolve(p))) {
    return 'it names a device';
  }
  return null;
}

/** A path from a card or a report must be a full local path: no network share, no device, no relative path. */
export function localAbsoluteProblem(p: unknown): string | null {
  if (typeof p !== 'string') return 'it is not text';
  const bad = pathProblem(p);
  if (bad !== null) return bad;
  if (!isAbsolute(p)) return 'it is not a full path';
  if (process.platform === 'win32' && !/^[A-Za-z]:[\\/]/.test(p)) return 'it does not start with a drive';
  return null;
}

export type Place = { readonly ok: true; readonly path: string } | { readonly ok: false; readonly problem: string };

const MAX_LINK_HOPS = 40;

/**
 * Why a path is refused when the real name of the part of it that exists cannot be obtained (F03). It says
 * "cannot be read", so the temporary-folder check reads it as "not confirmed", as R10-02 asks.
 */
export const UNRESOLVED_PREFIX = 'the real name of the part of it that exists cannot be read, so where it leads is not known';

/**
 * THE SEPARATORS OF A PATH ON THIS PLATFORM, and nothing else (SEC-01). On Windows both slashes separate
 * the parts of a path. On POSIX only `/` does: a backslash is an ordinary character of a file name, so a
 * name holding one is ONE part, looked at, and (if it is a link) checked and followed as one part, exactly
 * as the system opens it. Every split and every comparison of paths in these tools uses this.
 */
const SEPARATORS = process.platform === 'win32' ? /[\\/]+/ : /\/+/;

/** The parts of a path, split the way this platform opens it. */
const splitParts = (p: string): string[] => p.split(SEPARATORS).filter((x) => x !== '');

function partsOf(abs: string): { root: string; parts: string[] } {
  const root = parsePath(abs).root;
  return { root, parts: splitParts(abs.slice(root.length)) };
}

/**
 * THE REAL PLACE A PATH NAMES, whether or not it exists yet, WITHOUT ever following an unchecked link. The
 * path is walked one part at a time; at every link that already exists, the link's own target is checked
 * by `pathProblem` before it is followed, so a link to a network share or a device is refused before the
 * share or the device is touched. The part that exists is then resolved (short names, case) and the rest
 * appended. Two spellings of one folder give one answer.
 */
export function placeOf(files: BackupFiles, path: string): Place {
  const fail = (problem: string): Place => ({ ok: false, problem });
  const first = pathProblem(path);
  if (first !== null) return fail(first);
  if (!isAbsolute(path)) return fail('it is not a full path');
  const start = partsOf(resolve(path));
  let cur = start.root;
  let rest = [...start.parts];
  let hops = 0;
  let dotted = hasDotPart(path);
  while (rest.length > 0) {
    const name = rest[0] as string;
    const next = join(cur, name);
    const kind = files.kindOf(next);
    if (kind === 'missing') break;
    // A PART THAT CANNOT BE LOOKED AT may be a link: where the path leads is not known, so it is not used.
    if (kind === 'uninspectable') return fail('a part of it cannot be looked at, so where it leads is not known');
    rest = rest.slice(1);
    if (kind === 'link') {
      hops += 1;
      if (hops > MAX_LINK_HOPS) return fail('it goes through too many links');
      const target = files.linkTarget(next);
      if (target === null) return fail('a link on it cannot be read');
      const bad = pathProblem(target);
      if (bad !== null) return fail(`a link on it leads to a path these tools do not use (${bad})`);
      // T05 / P4: `C:sub` names a place relative to the current directory of drive C, so it is refused here as in `physicalPlaceOf`.
      if (process.platform === 'win32' && /^[A-Za-z]:(?![\\/])/.test(target)) return fail('a link on it leads to a drive-relative path, which this check does not read');
      if (hasDotPart(target)) dotted = true;
      const abs = resolve(cur, target);
      const bad2 = pathProblem(abs);
      if (bad2 !== null) return fail(`a link on it leads to a path these tools do not use (${bad2})`);
      const p = partsOf(abs);
      cur = p.root;
      rest = [...p.parts, ...rest];
      continue;
    }
    cur = next;
  }
  // F03: THE PART THAT EXISTS MUST RESOLVE. Its real name is required, and the missing rest is appended only
  // after it is known; the spelling as given is never used in its place.
  const real = files.realPath(cur);
  if (real === null) return fail(UNRESOLVED_PREFIX);
  const out = rest.length === 0 ? real : join(real, ...rest);
  const bad = pathProblem(out);
  if (bad !== null) return fail(bad);
  // A PATH WITH `.` OR `..` IN IT CAN BE READ TWO WAYS: by its letters (as Windows opens it, `x\link\..`
  // being `x`), or by following each link before stepping up (as a POSIX system opens it). Both readings
  // are checked; when they name different places, the path is refused.
  if (dotted) {
    const physical = physicalPlaceOf(files, path);
    if (!physical.ok) return fail(physical.problem);
    if (!samePath(physical.path, out)) return fail('it steps up ("..") out of a link, so it names two different places depending on how it is read');
  }
  return { ok: true, path: out };
}

const hasDotPart = (p: string): boolean => p.split(SEPARATORS).some((x) => x === '.' || x === '..');

/**
 * THE PLACE A PATH NAMES WHEN EACH LINK IS FOLLOWED BEFORE A `..` IS TAKEN, the way a POSIX system opens it.
 * Every link target is checked by `pathProblem` before it is followed, as in `placeOf`.
 */
function physicalPlaceOf(files: BackupFiles, path: string): Place {
  const fail = (problem: string): Place => ({ ok: false, problem });
  const start = partsOf(path);
  let cur = start.root;
  let rest = [...start.parts];
  let hops = 0;
  while (rest.length > 0) {
    const name = rest[0] as string;
    if (name === '.') {
      rest = rest.slice(1);
      continue;
    }
    if (name === '..') {
      rest = rest.slice(1);
      cur = dirname(cur);
      continue;
    }
    const next = join(cur, name);
    const kind = files.kindOf(next);
    if (kind === 'missing') break;
    if (kind === 'uninspectable') return fail('a part of it cannot be looked at, so where it leads is not known');
    rest = rest.slice(1);
    if (kind === 'link') {
      hops += 1;
      if (hops > MAX_LINK_HOPS) return fail('it goes through too many links');
      const target = files.linkTarget(next);
      if (target === null) return fail('a link on it cannot be read');
      const bad = pathProblem(target);
      if (bad !== null) return fail(`a link on it leads to a path these tools do not use (${bad})`);
      if (process.platform === 'win32' && /^[A-Za-z]:(?![\\/])/.test(target)) return fail('a link on it leads to a drive-relative path, which this check does not read');
      if (isAbsolute(target)) {
        // A ROOTED TARGET WITHOUT A DRIVE (`\x`) is on the drive of the folder that holds the link.
        const rooted = process.platform === 'win32' && /^[\\/](?![\\/])/.test(target) ? `${parsePath(cur).root.slice(0, 2)}${target}` : target;
        const p = partsOf(rooted);
        cur = p.root;
        rest = [...p.parts, ...rest];
      } else {
        rest = [...splitParts(target), ...rest];
      }
      continue;
    }
    cur = next;
  }
  // F03: as in `placeOf`, the existing part must resolve before the missing rest is appended.
  const real = files.realPath(cur);
  if (real === null) return fail(UNRESOLVED_PREFIX);
  const out = rest.length === 0 ? real : resolve(real, ...rest);
  const bad = pathProblem(out);
  if (bad !== null) return fail(bad);
  return { ok: true, path: out };
}

/**
 * A placed path as one key for CONTAINMENT, the platform's own way: on Windows both slashes are one
 * separator and letter case is folded, so a path is never judged outside a folder it lies in; on POSIX a
 * backslash stays the character it is (SEC-01), so two different names are never taken for one. This key
 * decides "inside" and "the same place" for refusals only. It never decides that two checkouts are one:
 * that is decided by identity (`checkoutKeyOf`, SEC-03).
 */
const compareKey = (p: string): string => {
  if (process.platform !== 'win32') return p.replace(/\/+$/, '');
  return foldCase(p.replace(/\\/g, '/').replace(/\/+$/, ''));
};

/**
 * LETTER CASE FOLDED ONE CHARACTER FOR ONE CHARACTER, as NTFS compares names (reviewer ECC-01). Each code
 * point is replaced by its upper case only when that is exactly one code point; a character whose case
 * mapping expands (`ß` to `SS`) or whose lower case expands (`İ`, U+0130, to `i` U+0069 with U+0307) stays
 * as it is. So two names NTFS keeps apart, such as U+0130 and U+0069 U+0307, never fold to one key, as
 * JavaScript's `toLowerCase` would make them.
 */
export function foldCase(s: string): string {
  let out = '';
  for (const ch of s) {
    const up = ch.toUpperCase();
    out += [...up].length === 1 ? up : ch;
  }
  return out;
}

/**
 * THE ONE RULE FOR A USABLE FOLDER IDENTITY (F06), used by the scan and by carry-out alike: present, and
 * not a file id of 0 (some filesystems give every folder 0, which would make every checkout one).
 */
export const usableIdentity = (id: string | null): id is string => id !== null && /^[0-9]+:[0-9]+$/.test(id) && !/:0+$/.test(id);

/**
 * THE KEY THAT SAYS TWO CHECKOUT PATHS ARE ONE CHECKOUT (SEC-03, F06): the folder's own filesystem identity
 * (device and file id) when it is usable. When it is not, the path text itself, with no case folded and no
 * backslash turned into a slash, so two distinct folders are never merged; and the checkout is then
 * recorded as not read (`IDENTITY_NOT_READ`), so the scan says it is incomplete.
 */
function checkoutKeyOf(files: BackupFiles, dir: string): { readonly key: string; readonly usable: boolean } {
  const id = files.idOf(dir);
  return usableIdentity(id) ? { key: `id:${id}`, usable: true } : { key: `path:${dir}`, usable: false };
}

/** Why a checkout whose folder identity is not usable is not read (F06, W9): it cannot be told apart from another spelling of itself. */
export const IDENTITY_NOT_READ: NotRead = Object.freeze({
  kind: 'unsupported',
  category: 'cannot-inspect',
  reason: 'not read: unsupported arrangement (cannot-inspect): its folder identity could not be read, so it cannot be told apart from another spelling of the same checkout',
});

/**
 * Why a checkout whose `.git` could not be looked at when the scan found it is not read (reviewer ECC-03).
 * The failed inspection is the answer: the checkout is not asked again, so a later look that succeeds
 * cannot make it readable, and the scan says it is incomplete.
 */
export const MARKER_NOT_INSPECTED: NotRead = Object.freeze({
  kind: 'unsupported',
  category: 'cannot-inspect',
  reason: 'not read: unsupported arrangement (cannot-inspect): its .git could not be looked at when the scan found it, so where its metadata is cannot be established',
});

/** Is `child` the same folder as `parent`, or beneath it? Both should already be placed. */
export function isInsidePath(parent: string, child: string): boolean {
  const a = compareKey(parent);
  const b = compareKey(child);
  return b === a || b.startsWith(`${a}/`);
}

/** One folder, however it is spelled: each is inside the other. Both should be placed. */
export const samePath = (a: string, b: string): boolean => isInsidePath(a, b) && isInsidePath(b, a);

// ---------------------------------------------------------------------------
// S2: one fixed git environment
// ---------------------------------------------------------------------------

/** A read of a checkout: well over what any status or count takes on a large client checkout. */
export const GIT_READ_TIMEOUT_MS = 120_000;
/** Writing or checking one bundle: a large history takes minutes, never hours. */
export const GIT_BUNDLE_TIMEOUT_MS = 30 * 60_000;
/** A status of a checkout with many untracked files is long; past this, the checkout is unreadable. */
const GIT_OUTPUT_BYTES = 64 * 1024 * 1024;

/** The null device: where hooks are looked for, so none can be found. */
const NULL_DEVICE = process.platform === 'win32' ? 'NUL' : '/dev/null';

/** The options every git call starts with: no optional lock (so no read rewrites an index), no replacement objects. */
export const GIT_FIXED_ARGS: readonly string[] = Object.freeze(['--no-optional-locks', '--no-replace-objects']);

/**
 * Git's standard transports, each disallowed by name on every call as well as by `protocol.allow=never`
 * (S2). `file` is among them; the restore check alone allows it back by a later command-scope setting.
 */
export const NAMED_PROTOCOLS: readonly string[] = Object.freeze(['file', 'git', 'ssh', 'http', 'https', 'ftp', 'ftps', 'ext', 'fd']);

/**
 * The command-scope settings every git call carries. Command scope outranks every settings file, and the
 * system and global settings are not read at all (`GIT_ISOLATION`), so nothing a checkout or a machine
 * holds can defeat them: no fsmonitor program, no hook, and NO protocol at all.
 *
 * `advice.graftFileDeprecated=false`: the System seam points git's graft file at the null device, so that
 * no graft is read. Git then writes a routine deprecation hint ("Support for <GIT_DIR>/info/grafts is
 * deprecated") on its error stream for every call that reads history. A critical read counts only with
 * nothing on that stream (F01), so the hint is switched off here. That keeps a real diagnostic meaningful.
 * Only that one advice message is switched off.
 */
export const GIT_BASE_CONFIG: readonly string[] = Object.freeze([
  'core.fsmonitor=false',
  `core.hooksPath=${NULL_DEVICE}`,
  'protocol.allow=never',
  ...NAMED_PROTOCOLS.map((name) => `protocol.${name}.allow=never`),
  'advice.graftFileDeprecated=false',
]);

/** The one protocol the restore check allows: the local file protocol, which reading a bundle file uses. */
export const LOCAL_FILE_PROTOCOL_ONLY: readonly string[] = Object.freeze(['protocol.file.allow=always']);

/**
 * THE SYSTEM SEAM'S FIXED GIT ISOLATION, on every call: system and global settings replaced by the null
 * device (so no inherited setting, filter driver, excludes file, include or protocol setting is read),
 * system attributes off, replacement objects and grafts off, lazy fetches of missing objects off.
 */
export const GIT_ISOLATION: { readonly indexFile?: string } = Object.freeze({});

/**
 * S2. EVERY GIT CALL THESE TOOLS MAKE, in one place: a fixed argument list through the System seam (which
 * never uses a shell), `GIT_FIXED_ARGS` first, `GIT_BASE_CONFIG` at command scope, `GIT_ISOLATION`, and a
 * time limit on every call. `config` is extra command-scope configuration, `-c key=value` pairs only.
 */
export function runGit(sys: System, args: readonly string[], timeoutMs: number, config: readonly string[] = []): ExecResult {
  const scoped: string[] = [];
  for (const pair of [...GIT_BASE_CONFIG, ...config]) scoped.push('-c', pair);
  return sys.exec('git', [...GIT_FIXED_ARGS, ...scoped, ...args], { timeoutMs, maxOutputBytes: GIT_OUTPUT_BYTES, isolatedGit: GIT_ISOLATION });
}

/**
 * S2 FOR A SYSTEM THAT OTHER CODE READS THROUGH (T10): `checkoutIdentityOf` (the identity chain) and the inbox
 * store's history checks make their git calls as `sys.exec('git', ...)` with no fixed arguments, configuration,
 * isolation or time limit. The System returned here sends each of those calls through `runGit`, the one S2
 * helper; every other call and every file read goes to the System it wraps unchanged.
 */
export function fixedGitSystem(sys: System): System {
  return {
    ...sys,
    exec: (cmd, args, options) => (cmd.toLowerCase().replace(/\.exe$/, '') === 'git' ? runGit(sys, args, GIT_READ_TIMEOUT_MS) : sys.exec(cmd, args, options)),
  };
}

/** Why a git call gave no usable answer, in words. */
export function gitProblem(what: string, r: ExecResult): string {
  if (r.failure === 'timeout') return `git did not finish ${what} in time`;
  if (r.failure === 'not-started') return `git could not be started for ${what}`;
  if (r.failure === 'output-overflow') return `git printed more than this check reads for ${what}`;
  const said = r.stderr.split(/\r?\n/).map((l) => l.trim()).find((l) => l !== '') ?? '';
  if (r.code === 0) return `git's answer about ${what} is not conclusive: it wrote a diagnostic${said === '' ? '' : ` (${said.slice(0, 160)})`}`;
  return `git could not answer ${what} (exit ${r.code}${said === '' ? '' : `: ${said.slice(0, 160)}`})`;
}

const SHA = /^[0-9a-f]{40,64}$/;
/**
 * A commit id as a supported checkout names one: S1 refuses every `extensions.*` key but extensions.worktreeConfig,
 * which does not change the object format, so the object format is SHA-1.
 */
const COMMIT_ID = /^[0-9a-f]{40}$/;

/**
 * F01: THE ONE RULE FOR A CRITICAL GIT READ — HEAD and stash identification, ref listing, revision counting
 * and fingerprinting, the newest commit, the changed-file listing and the bundle history comparison. Such an
 * answer is conclusive only when git finished, exited 0 and wrote NOTHING AT ALL on its error stream: git
 * can warn that it ignored a broken or unreadable ref, or an unreadable folder, and still exit 0. Anything
 * else makes the checkout "not read", or the operation failed.
 */
export const conclusive = (r: ExecResult): boolean => r.code === 0 && r.failure === undefined && r.stderr === '';
/**
 * The "absent" answer of a critical read (exit 1, as `rev-parse --verify -q` and `symbolic-ref -q` give it),
 * accepted only with nothing on the error stream (F01).
 */
export const conclusivelyAbsent = (r: ExecResult): boolean => r.code === 1 && r.failure === undefined && r.stderr === '';
/**
 * The calls judged by exit code alone, because git writes routine messages on its error stream for them:
 * bundle creation, the bare scratch repository's creation, bundle verification and the restore fetch.
 */
export const exitedCleanly = (r: ExecResult): boolean => r.code === 0 && r.failure === undefined;
const ok = conclusive;
const absent = conclusivelyAbsent;

// ---------------------------------------------------------------------------
// S1: one supported-checkout rule (criteria 11, 13 and 14)
// ---------------------------------------------------------------------------

export type UnsupportedCategory =
  | 'gitdir-pointer'
  | 'link'
  | 'layout'
  | 'include'
  | 'replace-ref'
  | 'excludes-or-attributes'
  | 'format'
  | 'setting-not-allowed'
  | 'unclassifiable-settings'
  | 'cannot-inspect';

/** Why a checkout was not read. `category` is set for an unsupported arrangement. */
export interface NotRead {
  readonly kind: 'unreadable' | 'partial-clone' | 'unsupported';
  readonly category: UnsupportedCategory | null;
  readonly reason: string;
}

const POINTER_BYTES = 4096;
const ALTERNATES_BYTES = 64 * 1024;
const PACKED_REFS_BYTES = 64 * 1024 * 1024;
const SETTINGS_BYTES = 1024 * 1024;

/** The git folder's own paths S1 inspects: none of them may be a link or a junction. */
export const S1_METADATA_PATHS: readonly string[] = Object.freeze([
  'config',
  'HEAD',
  'objects',
  'objects/info',
  'objects/info/alternates',
  'refs',
  'refs/replace',
  'packed-refs',
  'commondir',
  'shallow',
  'config.worktree',
]);

/** How git reads a value as a boolean: true, false, or null when git would refuse it. A key with no `=` is true. */
export function gitBool(v: string | null): boolean | null {
  if (v === null) return true;
  const s = v.toLowerCase();
  if (s === 'true' || s === 'yes' || s === 'on') return true;
  if (s === 'false' || s === 'no' || s === 'off' || s === '') return false;
  const m = /^[+-]?(?:0x([0-9a-f]+)|([0-9]+))[kmg]?$/i.exec(v);
  if (m === null) return null;
  return !/^0+$/.test((m[1] ?? m[2]) as string);
}

type ValueRule = 'any' | ((v: string | null) => boolean);
interface KeyRule {
  /** `none`: the key is written under its section alone; `required`: under a named subsection only. */
  readonly sub: 'none' | 'required';
  readonly value: ValueRule;
}

const anyNone: KeyRule = Object.freeze({ sub: 'none', value: 'any' });
const anySub: KeyRule = Object.freeze({ sub: 'required', value: 'any' });

/**
 * S1'S ALLOW-LIST: the individually named settings known to be harmless for the git calls these tools make,
 * with the subsection form each is written in and, where behaviour depends on it, the values allowed. Any
 * key not here makes the checkout unsupported. Keys that can run a program or move where git reads or
 * writes (`filter.*`, `diff.*`, `credential.*`, `lfs.*`, `core.fsmonitor`, `core.hooksPath`,
 * `core.sshCommand`, `core.worktree`, `url.*`, `protocol.*`, `include.*` …) are deliberately absent.
 */
export const S1_ALLOWED_SETTINGS: Readonly<Record<string, KeyRule>> = Object.freeze({
  // 1 is allowed with no extension at all, and with extensions.worktreeConfig (the one extension S1 reads).
  'core.repositoryformatversion': { sub: 'none', value: (v) => v === '0' || v === '1' },
  'core.bare': { sub: 'none', value: (v) => gitBool(v) === false },
  'core.filemode': anyNone,
  'core.autocrlf': anyNone,
  'core.eol': anyNone,
  'core.safecrlf': anyNone,
  'core.ignorecase': anyNone,
  'core.symlinks': anyNone,
  'core.logallrefupdates': anyNone,
  'core.fscache': anyNone,
  'core.longpaths': anyNone,
  'core.protectntfs': anyNone,
  'core.precomposeunicode': anyNone,
  'core.hidedotfiles': anyNone,
  'user.name': anyNone,
  'user.email': anyNone,
  'branch.remote': anySub,
  'branch.merge': anySub,
  'branch.rebase': anySub,
  // Written by common editors and by `git branch --edit-description`; git reads them for no call made here.
  'branch.description': anySub,
  'branch.vscode-merge-base': anySub,
  'remote.url': anySub,
  'remote.pushurl': anySub,
  'remote.fetch': anySub,
  'remote.tagopt': anySub,
  'remote.prune': anySub,
  // A remote that is NOT a promisor (a value git reads as false) changes nothing here.
  'remote.promisor': { sub: 'required', value: (v) => gitBool(v) === false },
  'pull.rebase': anyNone,
  'pull.ff': anyNone,
  'push.default': anyNone,
  'push.autosetupremote': anyNone,
  'fetch.prune': anyNone,
  'merge.ff': anyNone,
  'init.defaultbranch': anyNone,
  'commit.gpgsign': anyNone,
  'tag.gpgsign': anyNone,
  'gpg.format': anyNone,
});

/** One setting of a supported settings file: its section and key (lower case), its subsection (as written), its value. */
export interface SettingsLine {
  readonly section: string;
  readonly subsection: string | null;
  readonly key: string;
  /** Null for a key written with no `=` (git reads it as a boolean true). */
  readonly value: string | null;
}

/**
 * THE SETTINGS FILE, CLASSIFIED LINE BY LINE, OR NULL when any line cannot be classified with certainty.
 * Classified: blank and comment lines, `[section]` and `[section "subsection"]` headers without backslash
 * escapes (a comment may follow), `key`, `key = value` and `key = "value"` where the value holds no
 * backslash at all, with leading spaces and tabs, LF or CRLF line endings and a leading byte-order mark.
 * Refused: EVERY backslash escape, with no exception (`\\` and `\"` included, see `settingValueOf`),
 * unclosed, inner or partial quotes, continuation lines, an unquoted value holding a comment character,
 * control characters, the old `[section.name]` form, a key before any header, a key on a header's line,
 * and any other form.
 */
export function parseSupportedSettings(text: string): readonly SettingsLine[] | null {
  const src = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const out: SettingsLine[] = [];
  let section: string | null = null;
  let subsection: string | null = null;
  for (const raw of src.split('\n')) {
    const line0 = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u0008\u000a-\u001f\u007f]/.test(line0)) return null;
    const line = line0.replace(/^[ \t]+/, '');
    if (line === '' || line.startsWith('#') || line.startsWith(';')) continue;
    if (line.startsWith('[')) {
      const h = /^\[([A-Za-z0-9-]+)(?:[ \t]+"([^"\\]*)")?\][ \t]*(?:[#;].*)?$/.exec(line);
      if (h === null) return null;
      section = (h[1] as string).toLowerCase();
      subsection = h[2] ?? null;
      continue;
    }
    if (section === null) return null;
    const k = /^([A-Za-z][A-Za-z0-9-]*)[ \t]*(?:=(.*))?$/.exec(line);
    if (k === null) return null;
    let value: string | null = null;
    if (k[2] !== undefined) {
      value = settingValueOf(k[2].replace(/^[ \t]+|[ \t]+$/g, ''));
      if (value === null) return null;
    }
    out.push({ section, subsection, key: (k[1] as string).toLowerCase(), value });
  }
  return out;
}

/**
 * ONE VALUE, OR NULL when it is not in a form classified with certainty. A value is unquoted, or quoted
 * whole. S1 refuses EVERY backslash escape, with no exception (docs/rbt-backup-check-structure.md, SEC-04):
 * a value holding any backslash — `\\`, `\"`, any other escape, or a continuation at the end of a line —
 * is not classified, so the checkout is not read. So is an inner or unclosed quote, and an unquoted value
 * holding a comment character. A local Windows path that `git clone` recorded with backslashes is
 * therefore not read; the finish document says so.
 */
function settingValueOf(v: string): string | null {
  const quoted = v.startsWith('"');
  let out = '';
  let closed = !quoted;
  for (let i = quoted ? 1 : 0; i < v.length; i += 1) {
    const ch = v[i] as string;
    if (ch === '\\') return null;
    if (ch === '"') {
      if (!quoted || i !== v.length - 1) return null;
      closed = true;
      continue;
    }
    if (!quoted && (ch === '#' || ch === ';')) return null;
    out += ch;
  }
  if (!closed) return null;
  return quoted ? out : out.replace(/\t/g, ' ');
}

const isPartialCloneKey = (e: SettingsLine): boolean =>
  (e.section === 'extensions' && e.key === 'partialclone') || (e.section === 'remote' && e.subsection !== null && e.key === 'partialclonefilter');

/** The settings file S1 reads: the main `config`, or `config.worktree` in the git folder (read whenever present). */
export type SettingsFileName = 'config' | 'config.worktree';

/** The one extension S1 reads: `extensions.worktreeConfig`, in the main `config` only, with a git boolean. */
const extensionName = (e: SettingsLine): string => (e.subsection === null ? `extensions.${e.key}` : `extensions "${e.subsection}".${e.key}`);
/** A section as a reason names it: `include`, or `includeif "gitdir:x/"`. */
const sectionName = (e: SettingsLine): string => (e.subsection === null ? e.section : `${e.section} "${e.subsection}"`);

/**
 * THE VERDICT ON ONE SETTINGS FILE'S TEXT, or null when it is supported. Three passes over EVERY parsed line, so
 * the order of the lines never changes WHETHER a file is refused, and a refusal from an earlier pass always comes
 * before one from a later pass. Within pass 2 the first refused line gives the category, so two pass-2 refusals
 * of different categories in one file are reported by whichever line comes first:
 *   1. partial-clone keys (criterion 14), first, so a partial clone keeps its own category whatever else its
 *      settings hold (`core.repositoryformatversion` 1 with `extensions.partialclone` included);
 *   2. the format and include refusals (includes, excludes and attributes files, extensions, the format version,
 *      core.bare);
 *   3. the allow-list, which is also where core.worktree is refused.
 * `config.worktree` (the worktree-config mode) refuses every `extensions.*` key and `core.repositoryformatversion`
 * as well, and includes; it otherwise uses the same allow-list. The file is named in every reason.
 */
export function settingsVerdict(text: string, file: SettingsFileName = 'config'): NotRead | null {
  const unsupported = (category: UnsupportedCategory, reason: string): NotRead => ({ kind: 'unsupported', category, reason: `not read: unsupported arrangement (${category}): ${reason}` });
  const where = file === 'config' ? 'its settings file' : 'its config.worktree file';
  const worktreeMode = file === 'config.worktree';
  const lines = parseSupportedSettings(text);
  if (lines === null) return unsupported('unclassifiable-settings', `a line of ${where} is not in a form this check classifies with certainty`);
  const partial: NotRead = { kind: 'partial-clone', category: null, reason: 'it is a partial clone: reading it could need objects from its remote, so it was not read' };
  // ECC-F4-01: EVERY PARSED LINE IS LOOKED AT FOR A PARTIAL-CLONE KEY BEFORE ANY OTHER VERDICT. A promisor value
  // git does not read as yes or no is noted, and decides only when no line anywhere makes it a partial clone.
  let unclassifiablePromisor = false;
  for (const e of lines) {
    if (isPartialCloneKey(e)) return partial;
    if (e.section === 'remote' && e.subsection !== null && e.key === 'promisor') {
      const b = gitBool(e.value);
      if (b === true) return partial;
      if (b === null) unclassifiablePromisor = true;
    }
  }
  if (unclassifiablePromisor) return unsupported('unclassifiable-settings', `${where} gives a remote a promisor value git does not read as yes or no`);
  // THE FORMAT AND INCLUDE REFUSALS, over every line, before any allow-list verdict.
  for (const e of lines) {
    if (e.section === 'include' || e.section === 'includeif') return unsupported('include', `${where} includes another settings file through ${sectionName(e)}; nothing it names is read or followed`);
    if (e.section === 'core' && (e.key === 'excludesfile' || e.key === 'attributesfile')) return unsupported('excludes-or-attributes', `${where} sets core.${e.key}, which names ${e.key === 'excludesfile' ? 'an excludes file' : 'an attributes file'}`);
    if (e.section === 'extensions') {
      // ONLY extensions.worktreeConfig, with no subsection, a git boolean value, in the main config. Anything else is refused, even when false.
      const readable = !worktreeMode && e.key === 'worktreeconfig' && e.subsection === null && gitBool(e.value) !== null;
      if (!readable) return unsupported('format', `${where} sets ${extensionName(e)}; only extensions.worktreeConfig with a yes or no value, in the main settings file, is read`);
    }
    if (e.section === 'core' && e.key === 'repositoryformatversion') {
      if (worktreeMode) return unsupported('format', `${where} sets core.repositoryformatversion, which only the main settings file may hold`);
      if (e.value !== '0' && e.value !== '1') return unsupported('format', `${where} sets core.repositoryformatversion to a value other than 0 or 1`);
    }
    if (e.section === 'core' && e.key === 'bare' && gitBool(e.value) !== false) return unsupported('format', `${where} sets core.bare to a value git does not read as false`);
  }
  // THE ALLOW-LIST. The extensions were judged above; the allow-list holds none of them. core.worktree is refused here,
  // not in the pass above, so its category never depends on which other refusal a line order meets first.
  for (const e of lines) {
    if (e.section === 'extensions') continue;
    if (e.section === 'core' && e.key === 'worktree') return unsupported('setting-not-allowed', `${where} sets core.worktree, which names a work tree elsewhere and is not read`);
    const name = `${e.section}.${e.key}`;
    const rule = S1_ALLOWED_SETTINGS[name];
    if (rule === undefined) return unsupported('setting-not-allowed', `${where} sets ${name}, which is not on the list of settings these tools know to be harmless`);
    if ((rule.sub === 'none') !== (e.subsection === null)) return unsupported('setting-not-allowed', `${where} sets ${name} in a form that is not on the list`);
    if (rule.value !== 'any' && !rule.value(e.value)) return unsupported('setting-not-allowed', `${where} gives ${name} a value that is not on the list`);
  }
  return null;
}

function decodeUtf8(bytes: Buffer): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * S1. THE ONE RULE THAT DECIDES WHETHER A CHECKOUT IS SUPPORTED, called by the scan, by carry-out and by the
 * restore check before any git call whose behaviour depends on the checkout's own settings or object store.
 * It makes no git call. Supported: a non-bare checkout with an ordinary local `.git` folder, its own common
 * folder, the standard object store and ref layout, and a readable local settings file every key of which
 * is on `S1_ALLOWED_SETTINGS`. A `config.worktree` plain file in the git folder, when present, is read and
 * checked the same way on its own (worktree-config mode, see `settingsVerdict`), whether or not the extension
 * is on. Anything else is not read, with a reason category; nothing an unsupported arrangement points at is
 * followed, resolved or validated. A failed or inconclusive inspection is "not read", never absence.
 */
export function supportedCheckoutProblem(files: BackupFiles, dir: string): NotRead | null {
  const unsupported = (category: UnsupportedCategory, reason: string): NotRead => ({ kind: 'unsupported', category, reason: `not read: unsupported arrangement (${category}): ${reason}` });
  const marker = join(dir, '.git');
  const kind = files.kindOf(marker);
  if (kind === 'file') {
    // A gitdir POINTER is checked against criterion 11's network and device rule, and is NOT followed.
    const r = files.readBounded(marker, POINTER_BYTES);
    if (!r.ok) return unsupported('cannot-inspect', 'its .git is a file that cannot be read');
    const first = r.bytes.toString('utf8').split(/\r?\n/)[0] ?? '';
    const named = /^gitdir:[ \t]*(.*?)[ \t]*$/.exec(first)?.[1] ?? '';
    if (named !== '') {
      const bad = pathProblem(named);
      if (bad !== null) return unsupported('gitdir-pointer', `its .git file points to a path these tools do not use (${bad}); the pointer was not followed`);
    }
    return unsupported('gitdir-pointer', 'its .git is a file that points to a git folder elsewhere, as a linked worktree or a submodule has; the pointer was not followed');
  }
  if (kind === 'link') return unsupported('link', 'its .git is a link or a junction, which is not followed');
  if (kind === 'uninspectable') return unsupported('cannot-inspect', 'its .git cannot be looked at');
  if (kind !== 'directory') return unsupported('layout', 'its .git is neither a folder nor a file');

  const kinds = new Map<string, ReturnType<BackupFiles['kindOf']>>();
  for (const rel of S1_METADATA_PATHS) {
    const k = files.kindOf(join(marker, ...rel.split('/')));
    if (k === 'link') return unsupported('link', `its git folder's ${rel} is a link or a junction`);
    if (k === 'uninspectable') return unsupported('cannot-inspect', `its git folder's ${rel} cannot be looked at`);
    kinds.set(rel, k);
  }
  const at = (rel: string): ReturnType<BackupFiles['kindOf']> => kinds.get(rel) ?? 'uninspectable';
  if (at('config') !== 'file') return unsupported('layout', 'its git folder has no settings file that is a plain file');
  if (at('HEAD') !== 'file') return unsupported('layout', 'its git folder has no HEAD file');
  if (at('objects') !== 'directory' || at('refs') !== 'directory') return unsupported('layout', 'its git folder does not have the standard object store and ref layout');
  if (at('commondir') !== 'missing') return unsupported('layout', 'its git folder has a commondir entry, as a linked worktree has');
  if (at('shallow') !== 'missing') return unsupported('layout', 'its git folder has a shallow entry: it is a shallow clone');
  // config.worktree: missing is fine; a link or an uninspectable entry was refused above; a plain file is read below.
  const worktreeConfig = at('config.worktree');
  if (worktreeConfig !== 'missing' && worktreeConfig !== 'file') return unsupported('layout', 'its git folder has a config.worktree entry that is not a plain file');
  const alternates = at('objects/info/alternates');
  if (alternates === 'file') {
    const r = files.readBounded(join(marker, 'objects', 'info', 'alternates'), ALTERNATES_BYTES);
    if (!r.ok) return unsupported('cannot-inspect', 'its object alternates file cannot be read');
    // ANY BYTE AT ALL IS AN ENTRY (SEC-05): an alternates line is a path, and a path may be spaces alone, so
    // nothing is trimmed or judged blank. Only an empty file holds no entry.
    if (r.bytes.length > 0) return unsupported('layout', 'its object alternates file is not empty, so it may name another object folder; it was not followed');
  } else if (alternates !== 'missing') {
    return unsupported('layout', 'its object alternates entry is not a plain file');
  }
  const replace = at('refs/replace');
  if (replace === 'directory') {
    const names = files.listDir(join(marker, 'refs', 'replace'));
    if (names === null) return unsupported('cannot-inspect', 'its refs/replace folder cannot be listed');
    if (names.length > 0) return unsupported('replace-ref', 'it holds a replacement ref, which can change the history git reads');
  } else if (replace !== 'missing') {
    return unsupported('replace-ref', 'its refs/replace entry is not a folder');
  }
  const packed = at('packed-refs');
  if (packed === 'file') {
    const r = files.readBounded(join(marker, 'packed-refs'), PACKED_REFS_BYTES);
    if (!r.ok) return unsupported('cannot-inspect', 'its packed-refs file cannot be read');
    if (/^\^?[0-9a-f]{40,64}[ \t]+refs\/replace\//m.test(r.bytes.toString('latin1'))) return unsupported('replace-ref', 'its packed refs hold a replacement ref, which can change the history git reads');
  } else if (packed !== 'missing') {
    return unsupported('layout', 'its packed-refs entry is not a plain file');
  }
  const settings = files.readBounded(join(marker, 'config'), SETTINGS_BYTES);
  if (!settings.ok) return unsupported('cannot-inspect', `its settings file cannot be read (${settings.problem})`);
  const text = decodeUtf8(settings.bytes);
  if (text === null) return unsupported('unclassifiable-settings', 'its settings file is not valid UTF-8 text');
  const mainVerdict = settingsVerdict(text, 'config');
  // config.worktree is validated on its own, with the same byte bound and UTF-8 rule, and never merged with config.
  let worktreeVerdict: NotRead | null = null;
  if (worktreeConfig === 'file') {
    const wt = files.readBounded(join(marker, 'config.worktree'), SETTINGS_BYTES);
    if (!wt.ok) worktreeVerdict = unsupported('cannot-inspect', `its config.worktree file cannot be read (${wt.problem})`);
    else {
      const wtText = decodeUtf8(wt.bytes);
      worktreeVerdict = wtText === null ? unsupported('unclassifiable-settings', 'its config.worktree file is not valid UTF-8 text') : settingsVerdict(wtText, 'config.worktree');
    }
  }
  // PARTIAL-CLONE PRECEDENCE applies to both files before any other verdict; otherwise config's verdict, then config.worktree's.
  if (mainVerdict?.kind === 'partial-clone') return mainVerdict;
  if (worktreeVerdict?.kind === 'partial-clone') return worktreeVerdict;
  return mainVerdict ?? worktreeVerdict;
}

/**
 * The checks every checkout must pass before anything else is asked of it, in backup-check, in carry-out
 * and in the restore check: S1 first, with no git call; then git names this very folder (a call that reads
 * no object). A checkout that fails is not read.
 */
export function readableProblem(sys: System, files: BackupFiles, dir: string): NotRead | null {
  const s1 = supportedCheckoutProblem(files, dir);
  if (s1 !== null) return s1;
  const unreadable = (reason: string): NotRead => ({ kind: 'unreadable', category: null, reason });
  const top = runGit(sys, ['-C', dir, 'rev-parse', '--show-toplevel'], GIT_READ_TIMEOUT_MS);
  if (!ok(top)) return unreadable(gitProblem('which checkout this is', top));
  const answered = top.stdout.trim();
  if (answered === '') return unreadable('git named no checkout for this folder');
  // GIT ANSWERED FOR THIS FOLDER, NOT A PARENT.
  const a = placeOf(files, answered);
  const b = placeOf(files, dir);
  if (!a.ok || !b.ok || !samePath(a.path, b.path)) return unreadable('git answered for a different folder than this one');
  return null;
}

/** The checkout's remote names, or the reason they could not be read. */
export function remotesOf(sys: System, dir: string): { ok: true; names: readonly string[] } | { ok: false; problem: string } {
  const r = runGit(sys, ['-C', dir, 'remote'], GIT_READ_TIMEOUT_MS);
  if (!ok(r)) return { ok: false, problem: gitProblem('which remotes it has', r) };
  return { ok: true, names: r.stdout.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '') };
}

// ---------------------------------------------------------------------------
// The one revision selection (criterion 12)
// ---------------------------------------------------------------------------

export interface Selection {
  /** The revision arguments: the same for the count, the newest commit, the fingerprint, the bundle and the restore. */
  readonly args: readonly string[];
  readonly headDetached: boolean;
  readonly headUnborn: boolean;
  readonly stash: boolean;
}

/**
 * The selection's arguments, from what the checkout holds. `nonCommitTags` are the local tags (names under
 * `refs/tags/`) that name no commit: each is left out of `--tags` by an `--exclude` placed right before it,
 * so no bundle holds such a tag or the blob or tree it names (reviewer ECC-04).
 */
export function selectionArgs(headDetached: boolean, stash: boolean, nonCommitTags: readonly string[] = []): readonly string[] {
  return [...(headDetached ? ['HEAD'] : []), ...(stash ? ['refs/stash'] : []), '--branches', ...nonCommitTags.map((t) => `--exclude=${t}`), '--tags', '--not', '--remotes'];
}

/** At most this many tags that name no commit are left out by name; past it the checkout is not read. */
export const MAX_NON_COMMIT_TAGS = 256;
/** At most this many tags that name another tag are resolved one by one; past it the checkout is not read. */
export const MAX_TAG_CHAINS = 256;

/**
 * THE LOCAL TAGS THAT NAME NO COMMIT (reviewer ECC-04). Git lets a tag name a blob or a tree directly, or
 * through an annotated tag. `--tags` alone would hand such a tag, and the object it names, to the bundle,
 * though no commit count or fingerprint includes it, so the selection is "every local tag that names a
 * commit". Each tag is judged by what it names once FULLY peeled. `%(*objecttype)` dereferences ONE tag
 * level only, so an annotated tag that names another annotated tag reports `tag` there, whatever the chain
 * ends in. Each such chain is resolved to its final object (`cat-file -t <tag>^{}`), and only a chain that
 * ends in a blob or a tree is left out. A chain ending in a commit stays in the selection, so a commit
 * reachable only through it is counted, fingerprinted and copied (reviewer ECC-01, attempt 4). A name
 * holding a pattern character (which `--exclude` would read as a pattern) cannot be left out exactly, so the
 * checkout is then not read: never a broader or narrower selection than the one stated.
 */
function nonCommitTagsOf(sys: System, dir: string): { ok: true; names: readonly string[] } | { ok: false; problem: string } {
  const r = runGit(sys, ['-C', dir, 'for-each-ref', '--format=%(objecttype) %(*objecttype) %(refname)', 'refs/tags'], GIT_READ_TIMEOUT_MS);
  if (!ok(r)) return { ok: false, problem: gitProblem('which tags name a commit', r) };
  const names: string[] = [];
  let chains = 0;
  for (const line of r.stdout.split(/\r?\n/)) {
    if (line === '') continue;
    const m = /^([a-z]+) ([a-z]*) refs\/tags\/(.+)$/.exec(line);
    if (m === null) return { ok: false, problem: 'git listed a tag in a form this check cannot read' };
    const name = m[3] as string;
    let named = (m[2] as string) === '' ? (m[1] as string) : (m[2] as string);
    if (named === 'tag') {
      // A TAG OF A TAG: what the chain finally names, asked of git.
      chains += 1;
      if (chains > MAX_TAG_CHAINS) return { ok: false, problem: `more than ${MAX_TAG_CHAINS} tags name another tag, so what each finally names cannot all be asked` };
      const end = runGit(sys, ['-C', dir, 'cat-file', '-t', `refs/tags/${name}^{}`], GIT_READ_TIMEOUT_MS);
      if (!ok(end)) return { ok: false, problem: gitProblem('what a tag of a tag finally names', end) };
      named = end.stdout.trim();
      if (!['commit', 'tree', 'blob'].includes(named)) return { ok: false, problem: 'git named what a tag of a tag finally names with something that is not an object type' };
    }
    if (named === 'commit') continue;
    if (/[*?[\]\\]/.test(name)) return { ok: false, problem: 'a tag that names no commit has a name holding a pattern character, so it cannot be left out of the selection exactly' };
    names.push(name);
  }
  if (names.length > MAX_NON_COMMIT_TAGS) return { ok: false, problem: `more than ${MAX_NON_COMMIT_TAGS} tags name no commit, so they cannot all be left out of the selection` };
  return { ok: true, names };
}

/**
 * THE ONE REVISION SELECTION: every local branch, a detached HEAD, every local tag that names a commit (a
 * tag naming a blob or a tree is left out by name, ECC-04), and refs/stash (its newest entry), less
 * everything reachable from the remote-tracking refs — whatever the number of configured remotes. The
 * remote-tracking refs are the ones recorded on this machine: nothing is fetched.
 */
export function selectionOf(sys: System, dir: string): { ok: true; selection: Selection } | { ok: false; problem: string } {
  const sym = runGit(sys, ['-C', dir, 'symbolic-ref', '-q', 'HEAD'], GIT_READ_TIMEOUT_MS);
  if (!ok(sym) && !absent(sym)) return { ok: false, problem: gitProblem('whether HEAD is on a branch', sym) };
  const detached = absent(sym);
  const head = runGit(sys, ['-C', dir, 'rev-parse', '--verify', '-q', 'HEAD^{commit}'], GIT_READ_TIMEOUT_MS);
  if (!ok(head) && !absent(head)) return { ok: false, problem: gitProblem('which commit HEAD names', head) };
  if (ok(head) && !SHA.test(head.stdout.trim())) return { ok: false, problem: 'git named HEAD with something that is not a commit id' };
  if (detached && !ok(head)) return { ok: false, problem: 'HEAD is detached and names no commit' };
  // F01 / T13: "no stash" is confirmed only by a conclusive empty listing of refs/stash. `rev-parse -q` exits 1
  // with nothing on stderr for a stash ref that names a missing object too, so it cannot tell the two apart.
  // `%(objecttype)` makes git read the object: a missing object (exit 128) or a broken ref (a warning) is not
  // conclusive, and a listed ref must name a commit. R2-01: the pattern also lists refs/stash/* (a prefix followed
  // by a slash), so only the line whose refname is EXACTLY refs/stash is the stash. Ref names hold no spaces.
  const listed = runGit(sys, ['-C', dir, 'for-each-ref', '--format=%(refname) %(objecttype)', 'refs/stash'], GIT_READ_TIMEOUT_MS);
  if (!ok(listed)) return { ok: false, problem: gitProblem('whether it holds a stash', listed) };
  const stashLine = listed.stdout.split(/\r?\n/).find((l) => l.startsWith('refs/stash '));
  const stash = stashLine !== undefined;
  if (stashLine !== undefined && stashLine.slice('refs/stash '.length).trim() !== 'commit') return { ok: false, problem: 'refs/stash exists but does not name a commit' };
  const tags = nonCommitTagsOf(sys, dir);
  if (!tags.ok) return { ok: false, problem: tags.problem };
  return { ok: true, selection: { args: selectionArgs(detached, stash, tags.names), headDetached: detached, headUnborn: !ok(head), stash } };
}

/**
 * THE EXACT SET OF COMMITS A COPY WOULD HOLD, as one fingerprint: the sha-256 of the sorted commit ids
 * `rev-list` gives for the selection. The report records it; carry-out asks again before and after it
 * writes the bundle, and copies only when both answers are the one that was approved.
 */
export function revisionSetOf(sys: System, dir: string, args: readonly string[]): { ok: true; count: number; sha256: string } | { ok: false; problem: string } {
  const r = runGit(sys, ['-C', dir, 'rev-list', ...args], GIT_READ_TIMEOUT_MS);
  if (!ok(r)) return { ok: false, problem: gitProblem('which commits are on no remote', r) };
  const ids = r.stdout.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '');
  if (ids.some((id) => !SHA.test(id))) return { ok: false, problem: 'git listed something that is not a commit id among the commits on no remote' };
  const sorted = [...new Set(ids)].sort();
  return { ok: true, count: sorted.length, sha256: sha256OfText(sorted.join('\n')) };
}

/**
 * THE NEWEST COMMIT OF THE ONE SELECTION, as git names it now. backup-check records it; carry-out asks
 * again from the live selection and copies only when the answer is exactly the one approved, and the
 * restore check looks for THIS live answer, never for one a report supplied (SEC-02).
 */
export function newestCommitOf(sys: System, dir: string, args: readonly string[]): { ok: true; sha: string } | { ok: false; problem: string } {
  const r = runGit(sys, ['-C', dir, 'rev-list', '--max-count=1', ...args], GIT_READ_TIMEOUT_MS);
  const sha = r.stdout.trim();
  if (!ok(r)) return { ok: false, problem: gitProblem('which commit on no remote is the newest', r) };
  if (!COMMIT_ID.test(sha)) return { ok: false, problem: 'git named the newest commit on no remote with something that is not a commit id' };
  return { ok: true, sha };
}

/** How many older stash entries there are: they are not reachable from refs/stash, so no bundle holds them. */
function olderStashCountOf(sys: System, dir: string): { ok: true; count: number } | { ok: false; problem: string } {
  const r = runGit(sys, ['-C', dir, 'rev-list', '--walk-reflogs', 'refs/stash'], GIT_READ_TIMEOUT_MS);
  if (!ok(r)) return { ok: false, problem: gitProblem('which stash entries it holds', r) };
  const n = r.stdout.split(/\r?\n/).filter((l) => l.trim() !== '').length;
  return { ok: true, count: Math.max(0, n - 1) };
}

// ---------------------------------------------------------------------------
// S5: finding the checkouts, one way to classify a folder (criteria 13 and 15)
// ---------------------------------------------------------------------------

export interface FoundCheckout {
  readonly path: string;
  /** False when the folder's identity is not usable (`usableIdentity`): the checkout is then not read. */
  readonly identityUsable: boolean;
  /** False when its `.git` could not be looked at when the scan found it (ECC-03): the checkout is then not read. */
  readonly markerInspected: boolean;
}

export interface ScanOutcome {
  readonly checkouts: readonly FoundCheckout[];
  /** Folders whose listing failed, or whose entries could not be classified: never treated as empty. */
  readonly foldersNotListed: readonly string[];
  /** Links found by the walk: never followed, and named. */
  readonly linksNotFollowed: readonly string[];
  /** The limits that stopped the scan, by name and value; empty when none did. */
  readonly limitsReached: readonly string[];
}

/**
 * Every folder under each root (the root included) that holds a `.git` folder, file or link, at any depth
 * up to the depth limit. S5:
 *  - a folder is git metadata only when it IS the checkout's own git folder, by identity, never by a
 *    case-folded name: on a case-sensitive filesystem a `.GIT` folder is an ordinary folder and is walked;
 *  - no subtree is skipped by name (`node_modules` included), so an independent checkout nested anywhere
 *    is found, subject only to actual git metadata, disclosed failures and the scan limits;
 *  - a folder or entry whose inspection fails (anything other than "does not exist") is named with the
 *    folders not listed, never taken as absent.
 * A link is never followed (it is named instead). The same checkout reached twice is reported once. When a
 * limit stops the scan, it is named.
 */
export function findCheckouts(files: BackupFiles, roots: readonly string[], limits: BackupLimits): ScanOutcome {
  const found: FoundCheckout[] = [];
  const seen = new Set<string>();
  const unlisted: string[] = [];
  const links: string[] = [];
  const reached = new Set<string>();
  // T08 / R2-02: THE FOLDERS ALREADY WALKED, by identity, each at the SHALLOWEST depth it was reached at. Overlapping
  // roots (`X` and `X\sub`) reach one folder at different depths, and a root gives its folders an allowance of their own
  // depth. A folder is walked again only when it is reached SHALLOWER than before, to walk its children within that larger
  // allowance. Its first visit alone counts it toward maxFolders, and its checkout is recorded once by its own key, so nothing
  // is counted twice. A folder with no usable identity is not kept here: it is walked, and counted, each time it is reached.
  const shallowest = new Map<string, number>();
  // T08 / R3-01: WHAT COULD NOT BE LISTED OR FOLLOWED IS RECORDED ON EVERY VISIT, once each. It is keyed by the folder's
  // identity and the entry's listed name, never by which visit saw it, so a listing that fails only when the folder is
  // walked again is still named, and one that fails both times is named once.
  const disclosed = new Set<string>();
  // F75 SLICE 1: A LIST THAT REACHES maxListEntries STOPS THE WALK, named as a scan limit, at once. A list is never grown past
  // its limit, so the report is written whole and is INCOMPLETE (no card), instead of being refused at the end with nothing written.
  const listName = `maxListEntries (${limits.maxListEntries})`;
  let listFull = false;
  const disclose = (list: string[], kind: 'u' | 'l', key: string, path: string): void => {
    if (listFull || disclosed.has(`${kind}:${key}`)) return;
    disclosed.add(`${kind}:${key}`);
    list.push(path);
    if (unlisted.length >= limits.maxListEntries || links.length >= limits.maxListEntries) listFull = true;
  };
  const cutIds = new Set<string>();
  let cutUnusable = false;
  let walked = 0;
  scan: for (const root of roots) {
    const pending: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }];
    while (pending.length > 0) {
      const { dir, depth } = pending.pop() as { dir: string; depth: number };
      const folderId = files.idOf(dir);
      const known = usableIdentity(folderId) ? shallowest.get(folderId) : undefined;
      if (known !== undefined && known <= depth) continue;
      const first = known === undefined;
      const dirKey = usableIdentity(folderId) ? `id:${folderId}` : `path:${dir}`;
      if (first) {
        if (walked >= limits.maxFolders) {
          reached.add(`maxFolders (${limits.maxFolders})`);
          break scan;
        }
        walked += 1;
      }
      const marker = join(dir, '.git');
      const markerKind = files.kindOf(marker);
      // A `.git` THAT CANNOT BE LOOKED AT is not absence: the folder is recorded as a checkout, and S1 says
      // it is not read, so it is counted, never dropped.
      // THE SAME CHECKOUT REACHED TWICE (two roots over one folder) is told by its identity, never by a
      // case-folded or slash-folded spelling, so two distinct checkouts are never merged (SEC-03).
      const keyed = markerKind === 'missing' ? null : checkoutKeyOf(files, dir);
      if (keyed !== null && !seen.has(keyed.key)) {
        if (found.length >= limits.maxCheckouts) {
          reached.add(`maxCheckouts (${limits.maxCheckouts})`);
          break scan;
        }
        seen.add(keyed.key);
        // A CHECKOUT IS RECORDED AND STILL WALKED: a checkout inside it is its own checkout, never dropped.
        // One whose identity is not usable is recorded as not read (F06, W9), so the result says it is incomplete.
        // One whose `.git` could not be looked at is recorded as not read too, from THIS inspection: it is
        // never asked again and taken as readable when a later look succeeds (reviewer ECC-03).
        found.push({ path: dir, identityUsable: keyed.usable, markerInspected: markerKind !== 'uninspectable' });
      }
      // Kept as walked only now, past both limits: a folder the scan stopped at was never walked (so a depth cut of it still shows).
      if (usableIdentity(folderId)) shallowest.set(folderId, depth);
      // THE CHECKOUT'S OWN GIT FOLDER, BY IDENTITY (null when it is a folder whose identity cannot be read,
      // or a `.git` that could not be looked at, ECC-03: then no child named `.git` is walked, and every
      // other child is walked only when its own identity is usable). An identity that is not usable (F06's
      // one rule) is treated as none.
      const rawGitFolderId = markerKind === 'directory' ? files.idOf(marker) : markerKind === 'uninspectable' ? null : undefined;
      const gitFolderId = rawGitFolderId === undefined ? undefined : usableIdentity(rawGitFolderId) ? rawGitFolderId : null;
      const names = files.listDir(dir);
      if (names === null) {
        disclose(unlisted, 'u', dirKey, dir);
        if (listFull) {
          reached.add(listName);
          break scan;
        }
        continue;
      }
      const children: string[] = [];
      for (const name of [...names].sort()) {
        if (listFull) break;
        const child = join(dir, name);
        const kind = files.kindOf(child);
        if (kind === 'link') {
          disclose(links, 'l', `${dirKey}\0${name}`, child);
          continue;
        }
        // AN ENTRY THAT CANNOT BE LOOKED AT may be a folder holding checkouts: it is named with the folders
        // that could not be listed, and counted, so the result says it is incomplete.
        if (kind === 'uninspectable') {
          disclose(unlisted, 'u', `${dirKey}\0${name}`, child);
          continue;
        }
        if (kind !== 'directory') continue;
        if (gitFolderId !== undefined) {
          const id = files.idOf(child);
          // A FOLDER THAT CANNOT BE TOLD APART FROM THE GIT FOLDER is not walked, and is named.
          if (!usableIdentity(id) || (gitFolderId === null && name.toLowerCase() === '.git')) {
            disclose(unlisted, 'u', `${dirKey}\0${name}`, child);
            continue;
          }
          if (id === gitFolderId) continue; // the checkout's own git metadata
        }
        if (depth + 1 > limits.maxDepth) {
          // R2-02: a child cut by the depth limit is named only when no root walks it within its own allowance (decided below).
          const cutId = files.idOf(child);
          if (usableIdentity(cutId)) cutIds.add(cutId);
          else cutUnusable = true;
          continue;
        }
        children.push(child);
      }
      if (listFull) {
        reached.add(listName);
        break scan;
      }
      for (let i = children.length - 1; i >= 0; i -= 1) pending.push({ dir: children[i] as string, depth: depth + 1 });
    }
  }
  // The depth limit stopped the scan only if a folder it cut was never walked: whichever order the roots came in, the same folders are walked.
  if (cutUnusable || [...cutIds].some((id) => !shallowest.has(id))) reached.add(`maxDepth (${limits.maxDepth})`);
  return { checkouts: found, foldersNotListed: unlisted, linksNotFollowed: links, limitsReached: [...reached] };
}

// ---------------------------------------------------------------------------
// Reading one checkout
// ---------------------------------------------------------------------------

export interface CheckoutEntry {
  readonly path: string;
  readonly readable: boolean;
  /** Why it was not read, by kind; null when it was read. */
  readonly notReadKind: NotRead['kind'] | null;
  /** The S1 reason category when it was not read as an unsupported arrangement; otherwise null. */
  readonly unsupportedCategory: UnsupportedCategory | null;
  /** True when it was not read because it is a partial clone. */
  readonly partialClone: boolean;
  /** Why it was not read; null when it was. */
  readonly unreadableReason: string | null;
  readonly remotes: number | null;
  /** How many remote-tracking refs it holds (the ones recorded locally; nothing is fetched). */
  readonly remoteTrackingRefs: number | null;
  readonly headDetached: boolean | null;
  readonly headUnborn: boolean | null;
  /** True when refs/stash (its newest entry) is part of the copy. */
  readonly stashCopied: boolean | null;
  /** Older stash entries, by name: not copied. */
  readonly olderStashEntriesNotCopied: readonly string[];
  readonly commitsOnNoRemote: number | null;
  /** The newest commit the copy of this checkout would hold; null when there is none. */
  readonly newestCommitOnNoRemote: string | null;
  /** The fingerprint of exactly those commits (see `revisionSetOf`); null when the checkout was not read. */
  readonly revisionSetSha256: string | null;
  /** When the newest remote-tracking commit was made (UTC); null when the checkout tracks none. */
  readonly newestRemoteTrackingCommitAt: string | null;
  readonly changedFiles: number | null;
  readonly untrackedFiles: number | null;
  readonly changedOrUntrackedFiles: number | null;
  /** True for every checkout read: its status was read with filter drivers and system and global settings off (W2). */
  readonly filtersSwitchedOff: boolean;
}

export function notReadEntry(path: string, why: NotRead): CheckoutEntry {
  return {
    path,
    readable: false,
    notReadKind: why.kind,
    unsupportedCategory: why.kind === 'unsupported' ? why.category : null,
    partialClone: why.kind === 'partial-clone',
    unreadableReason: why.reason,
    remotes: null,
    remoteTrackingRefs: null,
    headDetached: null,
    headUnborn: null,
    stashCopied: null,
    olderStashEntriesNotCopied: [],
    commitsOnNoRemote: null,
    newestCommitOnNoRemote: null,
    revisionSetSha256: null,
    newestRemoteTrackingCommitAt: null,
    changedFiles: null,
    untrackedFiles: null,
    changedOrUntrackedFiles: null,
    filtersSwitchedOff: false,
  };
}

/** Read one checkout. Any question git does not answer makes the whole checkout unreadable. */
export function scanCheckout(sys: System, files: BackupFiles, dir: string): CheckoutEntry {
  const unreadable = (reason: string): CheckoutEntry => notReadEntry(dir, { kind: 'unreadable', category: null, reason });
  const notRead = readableProblem(sys, files, dir);
  if (notRead !== null) return notReadEntry(dir, notRead);

  const remotes = remotesOf(sys, dir);
  if (!remotes.ok) return unreadable(remotes.problem);

  // FILTER DRIVERS ARE OFF FOR EVERY STATUS READ: the checkout's own settings may define none (S1), and
  // system and global settings are not read (S2). The count is git's status count under these fixed
  // settings, and can differ from the owner's usual git status (W2).
  const status = runGit(sys, ['-C', dir, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignore-submodules=all'], GIT_READ_TIMEOUT_MS);
  if (!ok(status)) return unreadable(gitProblem('which files changed', status));
  let changed = 0;
  let untracked = 0;
  for (const item of status.stdout.split('\0')) {
    if (item.length < 3) continue;
    if (item.startsWith('??')) untracked += 1;
    else changed += 1;
  }

  const sel = selectionOf(sys, dir);
  if (!sel.ok) return unreadable(sel.problem);
  const selection = sel.selection;
  const set = revisionSetOf(sys, dir, selection.args);
  if (!set.ok) return unreadable(set.problem);
  let newest: string | null = null;
  if (set.count > 0) {
    const n = newestCommitOf(sys, dir, selection.args);
    if (!n.ok) return unreadable(n.problem);
    newest = n.sha;
  }
  let older: readonly string[] = [];
  if (selection.stash) {
    const o = olderStashCountOf(sys, dir);
    if (!o.ok) return unreadable(o.problem);
    older = Array.from({ length: o.count }, (_, i) => `stash@{${i + 1}}`);
  }

  const tracking = runGit(sys, ['-C', dir, 'for-each-ref', '--sort=-committerdate', '--format=%(committerdate:iso-strict)', 'refs/remotes'], GIT_READ_TIMEOUT_MS);
  if (!ok(tracking)) return unreadable(gitProblem('when the newest remote-tracking commit was made', tracking));
  const trackingLines = tracking.stdout.split(/\r?\n/);
  if (trackingLines[trackingLines.length - 1] === '') trackingLines.pop();
  const when = trackingLines.map((l) => l.trim()).find((l) => l !== '') ?? '';
  let newestTracking: string | null = null;
  if (when !== '') {
    const ms = Date.parse(when);
    if (Number.isNaN(ms)) return unreadable('git gave a time for the newest remote-tracking commit that cannot be read');
    newestTracking = new Date(ms).toISOString();
  }

  return {
    path: dir,
    readable: true,
    notReadKind: null,
    unsupportedCategory: null,
    partialClone: false,
    unreadableReason: null,
    remotes: remotes.names.length,
    remoteTrackingRefs: trackingLines.length,
    headDetached: selection.headDetached,
    headUnborn: selection.headUnborn,
    stashCopied: selection.stash,
    olderStashEntriesNotCopied: older,
    commitsOnNoRemote: set.count,
    newestCommitOnNoRemote: newest,
    revisionSetSha256: set.sha256,
    newestRemoteTrackingCommitAt: newestTracking,
    changedFiles: changed,
    untrackedFiles: untracked,
    changedOrUntrackedFiles: changed + untracked,
    filtersSwitchedOff: true,
  };
}

// ---------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------

export const REPORT_SCHEMA = 'projectos-rbt-backup-check/4';
export const REPORT_FILE = 'report.json';

/** Said in the report, on the card and in the receipt, in the same words. */
export const COPY_STATEMENT =
  'Bundles hold committed work only. Changed or untracked files are counted here and are not copied: no bundle holds them, and this tool keeps no copy of them.';

/**
 * Said when any checkout was read (W2): what the changed-file count is, and that it is not copied. It never
 * calls the count an upper bound.
 */
export const STATUS_STATEMENT =
  'The changed-file count is git’s status count under this tool’s fixed settings: filter drivers are switched off, and system and global git settings are not read. It can differ from the owner’s usual git status. Changed and untracked files are counted only and are not copied.';

export const SELECTION_STATEMENT =
  'Commits on no remote are those reachable from every local branch, a detached HEAD, every local tag that names a commit and the newest stash entry, less everything reachable from the remote-tracking refs. Older stash entries are named here and are not copied.';

export const REMOTE_TRACKING_STATEMENT =
  'The remote-tracking refs are the ones recorded on this machine and may be out of date: nothing was fetched.';

export const WALK_STATEMENT =
  'The walk goes into every folder except the git folder of each checkout, told apart by identity and not by name (node_modules included), and does not follow links; the links it found are named.';

export const SUPPORTED_STATEMENT =
  'Only checkouts with none of the arrangements below are read. An ordinary checkout may turn on the per-working-copy settings extension (extensions.worktreeConfig). Its config.worktree file is read and checked whenever it is present, with or without the extension. A checkout with an arrangement this tool does not support (a linked worktree or submodule pointer, a link in its git folder, alternates, a shallow clone, an include, a replacement ref, or a setting not on its list) is named as not read, counted, and not copied.';

/**
 * The text reports written before the worktree-config extension was read carry (projectos-rbt-backup-check/4 is
 * unchanged). Those reports stay valid: their text was true of what the check read when they were written, and
 * carry-out accepts either text. A new report always writes SUPPORTED_STATEMENT.
 */
export const PREVIOUS_SUPPORTED_STATEMENT =
  'Only ordinary checkouts are read. A checkout with an arrangement this tool does not support (a linked worktree or submodule pointer, a link in its git folder, alternates, a shallow clone, an include, a replacement ref, or a setting not on its list) is named as not read, counted, and not copied.';

const ACCEPTED_SUPPORTED_STATEMENTS: readonly string[] = [SUPPORTED_STATEMENT, PREVIOUS_SUPPORTED_STATEMENT];

export interface ReportTotals {
  readonly checkouts: number;
  readonly readable: number;
  readonly unreadable: number;
  readonly partialClonesNotRead: number;
  readonly unsupportedNotRead: number;
  readonly foldersNotListed: number;
  readonly linksNotFollowed: number;
  readonly scanLimitsReached: number;
  readonly checkoutsWithCommitsOnNoRemote: number;
  readonly commitsOnNoRemote: number;
  readonly changedFilesDetectedNotCopied: number;
  readonly checkoutsWithFiltersSwitchedOff: number;
  /** False when anything was not listed, not read, or a scan limit stopped the scan. */
  readonly complete: boolean;
}

export interface BackupReport {
  readonly schemaVersion: typeof REPORT_SCHEMA;
  readonly createdAt: string;
  readonly roots: readonly string[];
  /** Where carry-out writes the bundles; null when no card was asked for. */
  readonly destination: string | null;
  readonly statement: string;
  readonly selectionStatement: string;
  readonly remoteTrackingStatement: string;
  readonly walkStatement: string;
  readonly supportedStatement: string;
  /** `STATUS_STATEMENT` when any checkout was read; null when none was. */
  readonly statusStatement: string | null;
  /** Null when the result is complete; otherwise what was not read, as counts. */
  readonly incompleteStatement: string | null;
  /** The two counts, as words, exactly as the card and the receipt show them. */
  readonly shown: readonly string[];
  readonly limits: BackupLimits;
  readonly scanLimitsReached: readonly string[];
  readonly foldersNotListed: readonly string[];
  readonly linksNotFollowed: readonly string[];
  readonly totals: ReportTotals;
  readonly checkouts: readonly CheckoutEntry[];
}

export function totalsOf(entries: readonly CheckoutEntry[], foldersNotListed: number, linksNotFollowed: number, scanLimitsReached: number): ReportTotals {
  const readable = entries.filter((e) => e.readable);
  const sum = (f: (e: CheckoutEntry) => number | null): number => readable.reduce((n, e) => n + (f(e) ?? 0), 0);
  const partial = entries.filter((e) => !e.readable && e.notReadKind === 'partial-clone').length;
  const unsupported = entries.filter((e) => !e.readable && e.notReadKind === 'unsupported').length;
  const unreadable = entries.length - readable.length - partial - unsupported;
  return {
    checkouts: entries.length,
    readable: readable.length,
    unreadable,
    partialClonesNotRead: partial,
    unsupportedNotRead: unsupported,
    foldersNotListed,
    linksNotFollowed,
    scanLimitsReached,
    checkoutsWithCommitsOnNoRemote: readable.filter((e) => (e.commitsOnNoRemote ?? 0) > 0).length,
    commitsOnNoRemote: sum((e) => e.commitsOnNoRemote),
    changedFilesDetectedNotCopied: sum((e) => e.changedOrUntrackedFiles),
    checkoutsWithFiltersSwitchedOff: readable.filter((e) => e.filtersSwitchedOff).length,
    complete: unreadable === 0 && partial === 0 && unsupported === 0 && foldersNotListed === 0 && scanLimitsReached === 0,
  };
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** What was not read, as counts only: said in the report, the receipt and (shorter) the card. Null when complete. */
export function incompleteStatementOf(t: ReportTotals): string | null {
  if (t.complete) return null;
  const parts = [
    `${plural(t.foldersNotListed, 'folder', 'folders')} could not be listed`,
    `${plural(t.unreadable, 'checkout', 'checkouts')} could not be read`,
    `${plural(t.partialClonesNotRead, 'partial clone was', 'partial clones were')} not read`,
    `${plural(t.unsupportedNotRead, 'checkout with an unsupported arrangement was', 'checkouts with an unsupported arrangement were')} not read`,
    `${plural(t.scanLimitsReached, 'scan limit', 'scan limits')} stopped the scan`,
  ];
  return `This result is incomplete: ${parts.join(', ')}. Nothing in what was not read is counted or copied.`;
}

/** The two separate counts AFTER the copy, in words, as the receipt shows them: only verified bundles count as copied. */
export function countLines(commitsCopied: number, changedNotCopied: number): readonly string[] {
  return [`commits copied: ${commitsCopied}`, `changed files detected, not copied: ${changedNotCopied}`];
}

/**
 * The two separate counts BEFORE any copy (W10): the commits selected for copying, and the changed files
 * detected, not copied. The card and the report say these; only the receipt says commits copied.
 */
export function selectedLines(commitsSelected: number, changedNotCopied: number): readonly string[] {
  return [`commits selected for copying: ${commitsSelected}`, `changed files detected, not copied: ${changedNotCopied}`];
}

/** The report's shown lines: generated from the totals alone, so the contract can generate them again (F05). */
export function reportShownLines(t: ReportTotals): readonly string[] {
  return [...selectedLines(t.commitsOnNoRemote, t.changedFilesDetectedNotCopied), 'this check only reads; it copied nothing'];
}

/** The status statement the report carries for these totals (W2): said when any checkout was read. */
export const statusStatementOf = (t: ReportTotals): string | null => (t.checkoutsWithFiltersSwitchedOff > 0 ? STATUS_STATEMENT : null);

/** The limits as the report records them: exactly these keys, so the contract can compare them whole (F05). */
export function limitsRecordOf(limits: BackupLimits): BackupLimits {
  return {
    maxFolders: limits.maxFolders,
    maxDepth: limits.maxDepth,
    maxCheckouts: limits.maxCheckouts,
    maxReportBytes: limits.maxReportBytes,
    maxRoots: limits.maxRoots,
    maxListEntries: limits.maxListEntries,
    maxTextLength: limits.maxTextLength,
    maxOlderStashEntries: limits.maxOlderStashEntries,
  };
}

export function buildReport(createdAt: string, roots: readonly string[], destination: string | null, entries: readonly CheckoutEntry[], scan: Omit<ScanOutcome, 'checkouts'>, limits: BackupLimits): BackupReport {
  const totals = totalsOf(entries, scan.foldersNotListed.length, scan.linksNotFollowed.length, scan.limitsReached.length);
  return {
    schemaVersion: REPORT_SCHEMA,
    createdAt,
    roots,
    destination,
    statement: COPY_STATEMENT,
    selectionStatement: SELECTION_STATEMENT,
    remoteTrackingStatement: REMOTE_TRACKING_STATEMENT,
    walkStatement: WALK_STATEMENT,
    supportedStatement: SUPPORTED_STATEMENT,
    statusStatement: statusStatementOf(totals),
    incompleteStatement: incompleteStatementOf(totals),
    shown: reportShownLines(totals),
    limits: limitsRecordOf(limits),
    scanLimitsReached: scan.limitsReached,
    foldersNotListed: scan.foldersNotListed,
    linksNotFollowed: scan.linksNotFollowed,
    totals,
    checkouts: entries,
  };
}

export const reportText = (report: BackupReport): string => `${JSON.stringify(report, null, 2)}\n`;
export const sha256OfText = (text: string): string => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
export const sha256OfBytes = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

// ---------------------------------------------------------------------------
// S3, part 2: the one report contract
// ---------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isCountOrNull = (v: unknown): boolean => v === null || isCount(v);
const isBoolOrNull = (v: unknown): boolean => v === null || typeof v === 'boolean';
const NOT_READ_KINDS = new Set(['unreadable', 'partial-clone', 'unsupported']);
const CATEGORIES = new Set<string>(['gitdir-pointer', 'link', 'layout', 'include', 'replace-ref', 'excludes-or-attributes', 'format', 'setting-not-allowed', 'unclassifiable-settings', 'cannot-inspect']);
/** Fixed small lists of the report: the limits that stopped a scan, and the shown lines. */
const MAX_FIXED_LIST = 16;

/** One checkout entry from a report, checked whole against the contract; the problem, or null. */
function entryProblem(e: unknown, at: string, limits: BackupLimits): string | null {
  const textOk = (v: unknown): v is string => typeof v === 'string' && v.length <= limits.maxTextLength;
  const textOrNull = (v: unknown): boolean => v === null || textOk(v);
  if (!isObj(e) || typeof e['readable'] !== 'boolean' || typeof e['partialClone'] !== 'boolean') return `${at} is not readable`;
  if (!textOk(e['path'])) return `${at} has no checkout path within ${limits.maxTextLength} characters (maxTextLength)`;
  const where = localAbsoluteProblem(e['path']);
  if (where !== null) return `${at} names a checkout path that is refused (${where})`;
  for (const k of ['remotes', 'remoteTrackingRefs', 'commitsOnNoRemote', 'changedFiles', 'untrackedFiles', 'changedOrUntrackedFiles']) {
    if (!isCountOrNull(e[k])) return `${at} has a ${k} that is not a count`;
  }
  for (const k of ['headDetached', 'headUnborn', 'stashCopied']) if (!isBoolOrNull(e[k])) return `${at} has a ${k} that is not yes or no`;
  for (const k of ['unreadableReason', 'newestRemoteTrackingCommitAt']) if (!textOrNull(e[k])) return `${at} has a ${k} that is not text within ${limits.maxTextLength} characters (maxTextLength)`;
  const older = e['olderStashEntriesNotCopied'];
  if (!Array.isArray(older)) return `${at} does not name its older stash entries`;
  if (older.length > limits.maxOlderStashEntries) return `${at} names more than ${limits.maxOlderStashEntries} older stash entries (maxOlderStashEntries)`;
  if (older.some((n, i) => n !== `stash@{${i + 1}}`)) return `${at} does not name its older stash entries`;
  const newest = e['newestCommitOnNoRemote'];
  if (!(newest === null || typeof newest === 'string')) return `${at} names a newest commit that is not a commit id`;
  if (typeof e['filtersSwitchedOff'] !== 'boolean') return `${at} does not say whether filters were switched off`;
  // NO FIELD BEYOND THE ONES THE SCAN WRITES: a record the scan could never produce is refused (F05).
  for (const k of Object.keys(e)) if (!ENTRY_KEYS.has(k)) return `${at} holds a field the scan never writes (${k.slice(0, 40)})`;
  const set = e['revisionSetSha256'];
  const kind = e['notReadKind'];
  const category = e['unsupportedCategory'];
  if (e['readable'] === true) {
    if (kind !== null || category !== null || e['partialClone'] !== false || e['unreadableReason'] !== null) return `${at} is both read and not read`;
    // F05: A READ ENTRY CARRIES EVERY COUNT AND EVERY ANSWER, as the scan writes them.
    for (const k of READ_COUNTS) if (!isCount(e[k])) return `${at} is readable but has no ${k} count`;
    for (const k of READ_ANSWERS) if (typeof e[k] !== 'boolean') return `${at} is readable but does not say ${k}`;
    if (e['changedOrUntrackedFiles'] !== (e['changedFiles'] as number) + (e['untrackedFiles'] as number)) return `${at} has a changed-file count that is not its tracked changes plus its untracked files`;
    if (e['headDetached'] === true && e['headUnborn'] === true) return `${at} has a HEAD that is both detached and unborn`;
    if (e['filtersSwitchedOff'] !== true) return `${at} was read but does not say its status was read with filters switched off, as this check always reads it`;
    if (e['stashCopied'] === false && older.length > 0) return `${at} names older stash entries but no stash`;
    if (!(typeof set === 'string' && /^[0-9a-f]{64}$/.test(set))) return `${at} does not carry the fingerprint of its commits on no remote`;
    const commits = e['commitsOnNoRemote'] as number;
    if (commits === 0) {
      // ZERO COMMITS GO WITH NO NEWEST COMMIT AND THE FINGERPRINT OF THE EMPTY SET.
      if (newest !== null) return `${at} has no commits on no remote but names a newest one`;
      if (set !== EMPTY_SET_SHA256) return `${at} has no commits on no remote but its fingerprint is not that of no commits`;
    } else {
      // A POSITIVE COUNT NEEDS A NEWEST COMMIT OF 40 LOWERCASE HEX CHARACTERS, and a set that is not empty.
      if (!(typeof newest === 'string' && COMMIT_ID.test(newest))) return `${at} has commits on no remote but names no newest one that is a commit id of 40 lowercase hex characters`;
      if (set === EMPTY_SET_SHA256) return `${at} has commits on no remote but its fingerprint is that of no commits`;
    }
    const when = e['newestRemoteTrackingCommitAt'];
    if (when !== null && !(typeof when === 'string' && ISO_TIME.test(when))) return `${at} gives a time for its newest remote-tracking commit that this check never writes`;
    if (when !== null && e['remoteTrackingRefs'] === 0) return `${at} gives a time for its newest remote-tracking commit but holds no remote-tracking ref`;
  } else {
    if (typeof kind !== 'string' || !NOT_READ_KINDS.has(kind)) return `${at} was not read and says no kind`;
    if (e['partialClone'] !== (kind === 'partial-clone')) return `${at} does not agree with itself about being a partial clone`;
    if (kind === 'unsupported' ? !(typeof category === 'string' && CATEGORIES.has(category)) : category !== null) return `${at} does not carry its reason category`;
    if (typeof e['unreadableReason'] !== 'string') return `${at} was not read and says no reason`;
    // F05: AN ENTRY NOT READ CARRIES THE EMPTY FIELDS, exactly as `notReadEntry` writes them.
    if (set !== null || newest !== null) return `${at} was not read but carries counts`;
    for (const k of [...READ_COUNTS, ...READ_ANSWERS, 'newestRemoteTrackingCommitAt']) if (e[k] !== null) return `${at} was not read but carries counts (${k})`;
    if (e['filtersSwitchedOff'] !== false) return `${at} was not read but says its status was read`;
    if (older.length > 0) return `${at} was not read but names stash entries`;
  }
  return null;
}

/** The fields of a checkout entry, exactly as `notReadEntry` and `scanCheckout` write them. */
const ENTRY_KEYS = new Set<string>([
  'path',
  'readable',
  'notReadKind',
  'unsupportedCategory',
  'partialClone',
  'unreadableReason',
  'remotes',
  'remoteTrackingRefs',
  'headDetached',
  'headUnborn',
  'stashCopied',
  'olderStashEntriesNotCopied',
  'commitsOnNoRemote',
  'newestCommitOnNoRemote',
  'revisionSetSha256',
  'newestRemoteTrackingCommitAt',
  'changedFiles',
  'untrackedFiles',
  'changedOrUntrackedFiles',
  'filtersSwitchedOff',
]);
/** The counts every read entry carries, and every entry not read carries as null. */
const READ_COUNTS = ['remotes', 'remoteTrackingRefs', 'commitsOnNoRemote', 'changedFiles', 'untrackedFiles', 'changedOrUntrackedFiles'] as const;
/** The yes-or-no answers every read entry carries, and every entry not read carries as null. */
const READ_ANSWERS = ['headDetached', 'headUnborn', 'stashCopied'] as const;
/** The fingerprint of no commits, as `revisionSetOf` gives it for an empty selection. */
export const EMPTY_SET_SHA256 = createHash('sha256').update('', 'utf8').digest('hex');
/** A time as the scan writes one: `Date.prototype.toISOString`. */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * S3. THE ONE REPORT CONTRACT. A report, as parsed JSON, checked whole against its shape and EVERY limit:
 * the number of checkouts, roots and list entries, the length of every text, the older stash entries per
 * checkout; every checkout and root path a full local path; every checkout once; the fixed statements in
 * this check's words; the totals what the entries add up to. backup-check runs it on the exact text it
 * would write, before it writes the report or a card; carry-out runs it on what it reads.
 */
export function reportProblem(raw: unknown, limits: BackupLimits): string | null {
  const textOk = (v: unknown): v is string => typeof v === 'string' && v.length <= limits.maxTextLength;
  const textList = (v: unknown, max: number): v is readonly string[] => Array.isArray(v) && v.length <= max && v.every(textOk);
  if (!isObj(raw) || raw['schemaVersion'] !== REPORT_SCHEMA) return 'the report is not a backup-check report';
  const list = raw['checkouts'];
  if (!Array.isArray(list)) return 'the report has no readable list of checkouts';
  if (list.length > limits.maxCheckouts) return `the report holds more than ${limits.maxCheckouts} checkouts (maxCheckouts)`;
  const keys = new Set<string>();
  for (const [i, e] of list.entries()) {
    const problem = entryProblem(e, `checkout ${i + 1} in the report`, limits);
    if (problem !== null) return problem;
    // NAMED TWICE means the very same text: a report is checked without the disk, so it never folds case
    // or slashes, which could take two distinct checkouts for one (SEC-03).
    const key = (e as { path: string }).path;
    if (keys.has(key)) return `checkout ${i + 1} in the report is named twice`;
    keys.add(key);
  }
  const entries = list as unknown as readonly CheckoutEntry[];
  for (const k of ['foldersNotListed', 'linksNotFollowed']) {
    if (!Array.isArray(raw[k])) return `the report has no readable ${k}`;
    if ((raw[k] as unknown[]).length > limits.maxListEntries) return `the report's ${k} holds more than ${limits.maxListEntries} entries (maxListEntries)`;
    if (!textList(raw[k], limits.maxListEntries)) return `the report's ${k} holds an entry that is not text within ${limits.maxTextLength} characters (maxTextLength)`;
  }
  if (!textList(raw['scanLimitsReached'], MAX_FIXED_LIST)) return 'the report has no readable scanLimitsReached';
  if (!textList(raw['shown'], MAX_FIXED_LIST)) return 'the report has no readable shown lines';
  const unlisted = raw['foldersNotListed'] as readonly string[];
  const links = raw['linksNotFollowed'] as readonly string[];
  const reached = raw['scanLimitsReached'] as readonly string[];
  const totals = totalsOf(entries, unlisted.length, links.length, reached.length);
  // F05: EVERY TOTAL A SAFE INTEGER, and each what the entries and lists add up to.
  for (const [k, v] of Object.entries(totals)) if (typeof v === 'number' && !Number.isSafeInteger(v)) return `the report total ${k} is not a safe integer`;
  if (core.canonicalJson(totals) !== core.canonicalJson(raw['totals'])) return 'the report totals are not what its checkouts and lists add up to';
  if (raw['incompleteStatement'] !== incompleteStatementOf(totals)) return 'the report does not say whether it is complete in the words this check uses';
  if (raw['statusStatement'] !== statusStatementOf(totals)) return 'the report does not say what its changed-file count is in the words this check uses';
  // F05: THE GENERATED COUNT STATEMENTS ARE THE ONES THE TOTALS GIVE.
  if (core.canonicalJson(raw['shown']) !== core.canonicalJson(reportShownLines(totals))) return 'the report’s shown counts are not the ones its totals give';
  // F05 / T14: EACH SCAN LIMIT NAMED IS EXACTLY ONE THE LIMITS GIVE (the declared limits are checked equal to these
  // below), and each is named once. The scan itself names each limit once, from a set.
  // F75 SLICE 1: THE ONE LIMIT AN OWNER CHOOSES is the report's own `limits.maxFolders`: a whole number from 1 to the ceiling.
  // The names built from it are that value's, so a scan limit naming any other maxFolders value is refused.
  const declared = raw['limits'];
  if (!isObj(declared)) return 'the report does not name its limits';
  const declaredFolders = declared['maxFolders'];
  if (typeof declaredFolders !== 'number' || !Number.isSafeInteger(declaredFolders) || declaredFolders < 1 || declaredFolders > MAX_SCAN_FOLDERS_CEILING) {
    return `the report's maxFolders is not a whole number from 1 to ${MAX_SCAN_FOLDERS_CEILING} (maxFolders)`;
  }
  const declaredLimitNames = new Set<string>([`maxFolders (${declaredFolders})`, `maxDepth (${limits.maxDepth})`, `maxCheckouts (${limits.maxCheckouts})`, `maxListEntries (${limits.maxListEntries})`]);
  if (reached.some((l) => !declaredLimitNames.has(l))) {
    if (reached.some((l) => !declaredLimitNames.has(l) && l.startsWith('maxFolders ('))) return `the report names a scan limit this check never names: a maxFolders that is not its own declared maxFolders (${declaredFolders})`;
    return 'the report names a scan limit this check never names';
  }
  if (new Set(reached).size !== reached.length) return 'the report names a scan limit twice';
  const listProblem = listLimitProblem(reached, unlisted.length, links.length, limits.maxListEntries);
  if (listProblem !== null) return listProblem;
  for (const k of Object.keys(raw)) if (!REPORT_KEYS.has(k)) return `the report holds a field the check never writes (${k.slice(0, 40)})`;
  const fixed: [string, string][] = [
    ['statement', COPY_STATEMENT],
    ['selectionStatement', SELECTION_STATEMENT],
    ['remoteTrackingStatement', REMOTE_TRACKING_STATEMENT],
    ['walkStatement', WALK_STATEMENT],
  ];
  for (const [k, words] of fixed) if (raw[k] !== words) return `the report's ${k} is not in the words this check uses`;
  const supported = raw['supportedStatement'];
  if (typeof supported !== 'string' || !ACCEPTED_SUPPORTED_STATEMENTS.includes(supported)) return "the report's supportedStatement is not in the words this check uses";
  const destination = raw['destination'];
  if (destination !== null) {
    if (!textOk(destination)) return `the report names a backup folder longer than ${limits.maxTextLength} characters (maxTextLength)`;
    const where = localAbsoluteProblem(destination);
    if (where !== null) return `the report names a backup folder that is refused (${where})`;
  }
  const roots = raw['roots'];
  if (!Array.isArray(roots)) return 'the report has no readable list of roots';
  if (roots.length > limits.maxRoots) return `the report names more than ${limits.maxRoots} roots (maxRoots)`;
  if (!textList(roots, limits.maxRoots)) return `the report has a root that is not text within ${limits.maxTextLength} characters (maxTextLength)`;
  if (roots.some((r) => localAbsoluteProblem(r) !== null)) return 'the report has a root that is not a full local path';
  // F75A-03: EACH CHECKOUT AND EACH ROOT IS A FOLDER THE WALK VISITED, and the walk counts each first visit against maxFolders,
  // so a report holding more than its declared maxFolders is one the scan can never write.
  // Every checkout is a folder the walk visited. Every root is one too, but only when the walk ran to its end: a scan
  // stopped by a limit names all the roots it was given, visited or not.
  if (list.length > declaredFolders || (reached.length === 0 && roots.length > declaredFolders)) return `the report holds more checkouts or roots than its maxFolders (${declaredFolders}) allows, and each is a folder the walk visited`;
  if (!textOk(raw['createdAt'])) return `the report has no time within ${limits.maxTextLength} characters (maxTextLength)`;
  // F05: THE DECLARED LIMITS ARE THE CONTRACT'S, every one of them and nothing else, with maxFolders the report's own
  // (checked above). Checked last, so a report past one limit is refused by that limit's name first.
  if (core.canonicalJson(declared) !== core.canonicalJson(limitsRecordOf({ ...limits, maxFolders: declaredFolders }))) return 'the report declares limits that are not the ones this check and carry-out share';
  return null;
}

/** The fields of a report, exactly as `buildReport` writes them. */
const REPORT_KEYS = new Set<string>([
  'schemaVersion',
  'createdAt',
  'roots',
  'destination',
  'statement',
  'selectionStatement',
  'remoteTrackingStatement',
  'walkStatement',
  'supportedStatement',
  'statusStatement',
  'incompleteStatement',
  'shown',
  'limits',
  'scanLimitsReached',
  'foldersNotListed',
  'linksNotFollowed',
  'totals',
  'checkouts',
]);

/**
 * F75A-01: A LIST AT THE LIMIT IS NAMED, AND ONLY THEN. The walk stops the moment a list reaches maxListEntries and names
 * `maxListEntries (n)`, so a report whose folders-not-listed or links-not-followed list has exactly that many entries must
 * name it, and a report that names it while neither list is at the limit is one the scan never writes.
 */
export function listLimitProblem(reached: readonly string[], unlisted: number, links: number, maxListEntries: number): string | null {
  const name = `maxListEntries (${maxListEntries})`;
  const atLimit = unlisted === maxListEntries || links === maxListEntries;
  if (atLimit && !reached.includes(name)) return `a list reached ${name} but the report does not name that scan limit`;
  if (!atLimit && reached.includes(name)) return `the report names ${name} though neither list reached it`;
  return null;
}

/**
 * A report read back from text: within the byte limit, JSON, and meeting the contract (`reportProblem`).
 * Anything else is not a report this check wrote, and nothing is carried out from it.
 */
export function parseReport(text: string, limits: BackupLimits = BACKUP_LIMITS): { ok: true; report: BackupReport } | { ok: false; problem: string } {
  if (Buffer.byteLength(text, 'utf8') > limits.maxReportBytes) return { ok: false, problem: `the report is larger than ${limits.maxReportBytes} bytes (maxReportBytes)` };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, problem: 'the report cannot be read' };
  }
  const problem = reportProblem(raw, limits);
  if (problem !== null) return { ok: false, problem };
  return { ok: true, report: raw as BackupReport };
}

// ---------------------------------------------------------------------------
// The card
// ---------------------------------------------------------------------------

export const BACKUP_CARD_KIND = 'backup-copy';
export const BACKUP_CARD_EMPLOYEE = 'rbt-backup-check';
export const BACKUP_PHASE_ID = 'PROJECTOS-RBT-BACKUP-CHECK1A';
export const BACKUP_RULE_ID = 'rbt-backup-copy';

/** Checkouts not read for any reason: unreadable, partial clones, unsupported arrangements. */
const notReadCount = (t: ReportTotals): number => t.unreadable + t.partialClonesNotRead + t.unsupportedNotRead;

/** The card's three owner-facing texts. Counts only: no folder, checkout or client name is ever in them. */
export function backupCardTexts(t: ReportTotals): { what: string; why: string; summary: string } {
  // BEFORE THE COPY (W10): the commits selected for copying, never "copied".
  const [selected, notCopied] = selectedLines(t.commitsOnNoRemote, t.changedFilesDetectedNotCopied) as [string, string];
  const incomplete = t.complete
    ? ''
    : ` This result is incomplete: ${plural(t.foldersNotListed, 'folder', 'folders')} could not be listed and ${plural(notReadCount(t), 'checkout', 'checkouts')} could not be read.`;
  return {
    what: `Copy the commits that are on no remote into the backup folder (${selected}; ${notCopied}).`,
    why: `${plural(t.checkoutsWithCommitsOnNoRemote, 'checkout holds', 'checkouts hold')} commits that are on no remote. Changed files are only counted and are not copied.${incomplete}`,
    summary: `Write a bundle file for each of the ${plural(t.checkoutsWithCommitsOnNoRemote, 'checkout', 'checkouts')} with commits on no remote into the backup folder and check each one. ${notCopied}.`,
  };
}

/** The exact payload the owner approves, built from the report alone, so the executor can build it again. */
export function buildBackupPayload(report: BackupReport, reportPath: string, reportSha256: string): core.ExactPayload {
  const t = report.totals;
  return {
    type: 'action',
    summary: backupCardTexts(t).summary,
    details: {
      reportPath,
      reportSha256,
      destination: report.destination ?? '',
      checkouts: t.checkouts,
      unreadableCheckouts: t.unreadable,
      partialClonesNotRead: t.partialClonesNotRead,
      unsupportedNotRead: t.unsupportedNotRead,
      foldersNotListed: t.foldersNotListed,
      complete: t.complete,
      checkoutsToCopy: t.checkoutsWithCommitsOnNoRemote,
      commitsOnNoRemote: t.commitsOnNoRemote,
      changedFilesDetectedNotCopied: t.changedFilesDetectedNotCopied,
    },
  };
}

/** The card input for `projectos inbox create --file`. Refuses rather than writes a card that would fail entry. */
export function buildBackupCard(report: BackupReport, reportPath: string, reportSha256: string, project: string): { ok: true; card: Record<string, unknown> } | { ok: false; problem: string } {
  if (report.destination === null) return { ok: false, problem: 'a card needs a backup folder (--dest)' };
  if (report.scanLimitsReached.length > 0) return { ok: false, problem: `a scan limit stopped the scan (${report.scanLimitsReached.join(', ')}), so the report is incomplete and no card is written; name narrower roots` };
  const listProblem = listLimitProblem(report.scanLimitsReached, report.foldersNotListed.length, report.linksNotFollowed.length, report.limits.maxListEntries);
  if (listProblem !== null) return { ok: false, problem: `${listProblem}; the report is incomplete, so no card is written` };
  const texts = backupCardTexts(report.totals);
  const violations = core.checkPlainEnglish({ what: texts.what, why: texts.why, summary: texts.summary });
  if (violations.length > 0) return { ok: false, problem: violations.map((v) => v.message).join('; ') };
  const payload = buildBackupPayload(report, reportPath, reportSha256);
  for (const [k, v] of Object.entries(payload.details ?? {})) {
    if (String(v).length > 200 || /[\r\n]/.test(String(v))) return { ok: false, problem: `the card detail ${k} would not fit on one line of 200 characters; use a shorter folder` };
  }
  return {
    ok: true,
    card: {
      project,
      employee: BACKUP_CARD_EMPLOYEE,
      category: 'internal',
      kind: BACKUP_CARD_KIND,
      what: texts.what,
      why: texts.why,
      cost: { amountPence: 0, display: '£0' },
      risk: 'low',
      reversible: true,
      exactPayload: payload,
      sourceRef: { phaseId: BACKUP_PHASE_ID, ruleId: BACKUP_RULE_ID, evidenceRefs: [`backup-check report sha256 ${reportSha256}`] },
    },
  };
}
