/**
 * THE FIRST INBOX EXECUTOR (PROJECTOS-RBT-BACKUP-CHECK1A): it carries out one kind of card, `backup-copy`,
 * and refuses every other kind.
 *
 * AUTHORISATION COMES FIRST (criterion 10). Before the report path a card names is read, hashed, statted or
 * even placed, the STORED card is checked: its kind, its state (approved), its expiry and its tenant; and
 * the report path and backup folder it names must be full local paths (no network share, no device). Only
 * then is the report read, through a size-bounded read of a plain file, hashed from those same bytes, and
 * checked against the one report contract (S3). The exact payload is built again from the report and the
 * existing execution check runs before anything is written.
 *
 * EVERY CHECKOUT IN THE REPORT IS PLACED FIRST (F02, F06). Readable or not, with commits or without, each
 * listed checkout must still be there and be placed, with a usable folder identity, and no two entries may
 * be the same folder, before anything is created in the destination; otherwise the carry-out is refused
 * and asks for a new scan.
 *
 * WHAT IT WRITES. One git bundle per checkout with commits on no remote — the one revision selection of
 * `selectionOf` — each checkout passing the one supported-checkout rule (S1) again first, each name
 * reserved by an exclusive create before git fills it, each checked with `git bundle verify`; then
 * `receipt.json`, with one sha-256 per bundle, the counts, the checkouts that failed and what was left
 * behind. Every readable checkout the report lists with NO commits on no remote is asked again too (F07):
 * a live selection that is no longer empty is a failure, never a silent success. Then it proves one bundle
 * restores into a new, empty scratch folder outside every checkout, and removes only that scratch folder.
 * Every git call goes through the one fixed git environment (S2).
 *
 * THREE STATES OF A BUNDLE (F08): created in the backup folder, fully written, verified. Only a verified
 * bundle counts towards "commits copied".
 *
 * WHAT IT CLAIMS. Only what it proved: the receipt says whether the copy needed the history the source
 * checkout's remote-tracking refs hold, whether that history was supplied, and that such a copy restores
 * only together with it. No text says a bundle alone brings back a checkout whose source and remote
 * copies are both lost.
 *
 * WHAT IT CLEANS UP (S4). Every file and folder it creates — the claim, each reservation, each staging
 * folder, each holding folder, the scratch folder, the folders of the backup path, the receipt — is entered
 * in one ledger when it is created, and ends published, removed or left. It removes only what it can show
 * it made (a folder by its identity when made, a reservation by its held handle, the claim by the token
 * written into it). Every disclosure and count of what was left or removed comes from the ledger: the
 * receipt and the recorded outcome as it stands when the receipt is finalised, the command output as it
 * stands after the claim is released. An unexpected throw is caught at the top (F10): the command exits
 * non-zero, the claim release is attempted, and every unresolved item is named by path.
 *
 * Bundles hold committed work only: the receipt keeps "commits copied" and "changed files detected, not
 * copied" as two separate counts and never says that work which was never committed is kept anywhere.
 */
import { randomBytes } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { inbox as core } from '@projectos/core';
import type { System } from './system.js';
import { executionCheck, loadAllCards, loadCardHistory, recordStoredExecution, unreadablePayload } from './inboxStore.js';
import {
  BACKUP_CARD_KIND,
  BACKUP_LIMITS,
  COPY_STATEMENT,
  GIT_BUNDLE_TIMEOUT_MS,
  GIT_READ_TIMEOUT_MS,
  LOCAL_FILE_PROTOCOL_ONLY,
  Ledger,
  buildBackupPayload,
  conclusive,
  countLines,
  exitedCleanly,
  fixedGitSystem,
  gitProblem,
  giveBackReservation,
  isInsidePath,
  leftLine,
  localAbsoluteProblem,
  makeDirsLedgered,
  newestCommitOf,
  parseReport,
  placeOf,
  publishDirs,
  readableProblem,
  revisionSetOf,
  runGit,
  samePath,
  selectionOf,
  sha256OfBytes,
  sha256OfText,
  takeBackDirs,
  takeBackStray,
  usableIdentity,
  writeHeldText,
  type BackupFiles,
  type BackupLimits,
  type BackupReport,
  type CheckoutEntry,
  type LedgerEntry,
} from './rbt/backupScan.js';

type DecisionCard = core.DecisionCard;

export const RECEIPT_FILE = 'receipt.json';
export const RECEIPT_SCHEMA = 'projectos-rbt-backup-receipt/4';
export const EXECUTOR = 'executor:backup-copy';

/** The scratch repository's own maintenance, switched off: it exists for one check and is then removed. */
const SCRATCH_CONFIG = ['gc.auto=0', 'maintenance.auto=false', 'fetch.writeCommitGraph=false'];

/** Said in every receipt: what a restore check proves, and what it does not. */
export const RESTORE_STATEMENT =
  'The restore check reads one bundle back into an empty scratch repository. A bundle made against remote-tracking refs restores only together with the history those refs name, as recorded in the source checkout’s remote-tracking refs on this machine; if the source checkout and that recorded history are both lost, the bundles alone do not bring the checkout back.';
/** Said when the restored copy needed the source checkout's remote-tracking history. */
export const PREREQUISITE_STATEMENT =
  'This copy needed history it does not hold. That history was supplied from the source checkout’s remote-tracking refs, and the copy restores only together with it.';
/** Said when it did not. */
export const NO_PREREQUISITE_STATEMENT = 'This copy needed no history beyond its own to be read back in the restore check.';

export interface CarryOutResult {
  /** 0 done, 2 refused or failed (or the claim was left behind after the outcome was recorded). */
  readonly code: number;
  readonly lines: readonly string[];
}

/**
 * One bundle file this run CREATED in the backup folder (F08). Three states are kept apart: it was created
 * (it is listed here), it was `fullyWritten` (every byte copied and its hash matched what git wrote), and it
 * was `verified` (`git bundle verify` passed). `commitsSelected` is what it was meant to hold; only a
 * verified bundle has `commitsCopied` above zero.
 */
export interface BundleRecord {
  readonly checkout: string;
  readonly file: string;
  /** The sha-256 of the file in the backup folder; null when it could not be read back. */
  readonly sha256: string | null;
  readonly fullyWritten: boolean;
  readonly verified: boolean;
  readonly commitsSelected: number;
  readonly commitsCopied: number;
}

export interface FailedCheckout {
  readonly checkout: string;
  readonly reason: string;
}

export interface RestoreCheck {
  readonly attempted: boolean;
  readonly passed: boolean;
  readonly bundle: string | null;
  readonly newestCommitOnNoRemote: string | null;
  /** Whether the bundle names prerequisite commits it does not hold; null when not known. */
  readonly prerequisitesRequired: boolean | null;
  /** Whether history from the source checkout's remote-tracking refs was supplied to the scratch repository. */
  readonly prerequisiteHistorySupplied: boolean;
  /** True when the copy restores only together with that history. */
  readonly restoresOnlyWithThatHistory: boolean;
  readonly statement: string | null;
  readonly scratchRemoved: boolean;
  readonly detail: string;
}

/** A refusal: nothing was written. The reason is shown whole; no length limit shortens a path in it. */
const refused = (reason: string): CarryOutResult => ({ code: 2, lines: [`REFUSED: ${reason}`, '  Nothing was written to the backup folder.'] });

/** Said when a listed checkout cannot be established as the report describes it (F02, F06). */
const NEW_SCAN = 'run the check again and decide a new card';

/** A bundle's file name: its place in the report and a plain form of the folder name. Stays on this machine. */
export function bundleNameFor(index: number, checkoutPath: string): string {
  const plain = basename(checkoutPath).replace(/[^A-Za-z0-9._-]/g, '-').replace(/^[.-]+/, '').slice(0, 60);
  return `${String(index + 1).padStart(3, '0')}-${plain === '' ? 'checkout' : plain}.bundle`;
}

interface Planned {
  readonly entry: CheckoutEntry;
  readonly file: string;
  readonly path: string;
}

/** The checkouts that get a bundle, and the file each goes to. Only readable checkouts with commits on no remote. */
function plan(report: BackupReport, destination: string): readonly Planned[] {
  const out: Planned[] = [];
  report.checkouts.forEach((entry, i) => {
    if (!entry.readable || (entry.commitsOnNoRemote ?? 0) <= 0) return;
    const file = bundleNameFor(i, entry.path);
    out.push({ entry, file, path: join(destination, file) });
  });
  return out;
}

const BUNDLE_HEADER = /^# v[23] git bundle\r?\n/;
/** How much of a bundle is read to find the end of its header. */
const BUNDLE_HEADER_BYTES = 4 * 1024 * 1024;
/** Kept under the length of one command line on Windows (about 32,000 characters at 41 per id). */
export const MAX_BUNDLE_REFS = 600;

export interface BundleHeader {
  readonly heads: readonly string[];
  readonly prerequisites: readonly string[];
  /** The ref names the bundle carries, such as refs/heads/main, refs/stash or HEAD. */
  readonly refs: readonly string[];
}

/**
 * The tips, ref names and prerequisites a bundle's header names, or null when the text is not a whole
 * bundle header. After the signature line: `@capability` lines (v3), `-<id> comment` prerequisites,
 * `<id> <ref>` tips, then one empty line.
 */
export function bundleHeaderOf(text: string | null): BundleHeader | null {
  if (text === null || !BUNDLE_HEADER.test(text)) return null;
  const lines = text.split('\n');
  const heads = new Set<string>();
  const prerequisites = new Set<string>();
  const refs = new Set<string>();
  const body = lines.slice(1);
  for (const [i, raw] of body.entries()) {
    const line = raw.replace(/\r$/, '');
    // THE BLANK LINE MUST BE A WHOLE LINE: a header cut off before its blank line is not read as complete.
    if (line === '') return i === body.length - 1 || heads.size === 0 ? null : { heads: [...heads], prerequisites: [...prerequisites], refs: [...refs] };
    if (line.startsWith('@')) continue;
    const m = /^(-?)([0-9a-f]{40,64})(?: (.*))?$/.exec(line);
    if (m === null) return null;
    if (m[1] === '-') prerequisites.add(m[2] as string);
    else {
      heads.add(m[2] as string);
      if (m[3] !== undefined && m[3] !== '') refs.add(m[3]);
    }
  }
  return null;
}

/** The commit ids `rev-list` printed, one per line. */
const idsOf = (revList: string): readonly string[] => revList.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '');

/** The same fingerprint `revisionSetOf` takes: the sha-256 of the sorted, distinct commit ids. */
export function fingerprintOfIds(ids: Iterable<string>): string {
  return sha256OfText([...new Set(ids)].sort().join('\n'));
}

/** How many ids one batched `rev-list` call names: well under one Windows command line at 41 characters each. */
export const REV_LIST_BATCH = 300;

function reachableFrom(sys: System, dir: string, ids: readonly string[]): { ok: true; ids: Set<string> } | { ok: false; problem: string } {
  const out = new Set<string>();
  for (let i = 0; i < ids.length; i += REV_LIST_BATCH) {
    const r = runGit(sys, ['-C', dir, 'rev-list', ...ids.slice(i, i + REV_LIST_BATCH)], GIT_READ_TIMEOUT_MS);
    // F01: THE BUNDLE HISTORY COMPARISON IS A CRITICAL READ: any diagnostic makes it inconclusive.
    if (!conclusive(r)) return { ok: false, problem: gitProblem('which commits the bundle holds', r) };
    for (const id of idsOf(r.stdout)) out.add(id);
  }
  return { ok: true, ids: out };
}

/**
 * THE FINGERPRINT OF THE COMMITS A BUNDLE HOLDS: what its tips reach, less what its prerequisites reach.
 * Past MAX_BUNDLE_REFS, the two sets are listed in batches and the second is taken from the first here.
 */
export function commitsHeld(sys: System, dir: string, heads: readonly string[], prerequisites: readonly string[]): { ok: true; sha256: string } | { ok: false; problem: string } {
  if (heads.length + prerequisites.length <= MAX_BUNDLE_REFS) {
    const r = runGit(sys, ['-C', dir, 'rev-list', ...heads, ...(prerequisites.length === 0 ? [] : ['--not', ...prerequisites])], GIT_READ_TIMEOUT_MS);
    if (!conclusive(r)) return { ok: false, problem: gitProblem('which commits the bundle holds', r) };
    return { ok: true, sha256: fingerprintOfIds(idsOf(r.stdout)) };
  }
  const reached = reachableFrom(sys, dir, heads);
  if (!reached.ok) return reached;
  const excluded = reachableFrom(sys, dir, prerequisites);
  if (!excluded.ok) return excluded;
  return { ok: true, sha256: fingerprintOfIds([...reached.ids].filter((id) => !excluded.ids.has(id))) };
}

const changedSinceApproval = 'its commits on no remote are not the ones in the approved report (a commit was made, removed or rewritten since), so it was not copied; run the check again and decide a new card';
/** Fixed words (SEC-02): the report's newest commit is not the one git names now. */
export const newestNotApproved = 'the newest commit on no remote that git names now is not the one in the approved report, so it was not copied; run the check again and decide a new card';
/** Fixed words (F07): a checkout the report lists with no commits on no remote now has some, or other ones. */
export const noLongerEmpty = 'the report lists it with no commits on no remote, and git now names commits on no remote in it (one was made, or the report was not what git answers), so the approved selection is not what is there; run the check again and decide a new card';
/**
 * Fixed words (ECC-F3-01): no bundle was planned, but a checkout the report lists with no commits on no remote
 * now has some, or could not be asked again; so it is not known that there was nothing to restore.
 */
export const NOT_CONFIRMED_EMPTY_RESTORE = 'the restore check was not run: a checkout the report lists with no commits on no remote could not be confirmed to have none when asked again, so it is not known that there was nothing to restore';
const movedDestination = 'the backup folder no longer resolves to the approved folder (a part of its path became a link), so nothing more was written there';

/**
 * The approved backup folder places at exactly that path (no link anywhere on it), as a folder or not yet
 * made. F04: NOTHING IS ASKED OF THE DESTINATION ITSELF until its placement is established; when placement
 * fails, this returns at once.
 */
function destinationHolds(files: BackupFiles, destination: string): boolean {
  const placed = placeOf(files, destination);
  if (!placed.ok || !samePath(placed.path, destination)) return false;
  const kind = files.kindOf(destination);
  return kind === 'directory' || kind === 'missing';
}

/** Fixed words (T18): nothing to restore among the readable checkouts, with the checkouts not read counted, not described. */
function nothingToRestoreStatement(notRead: number): string {
  return `no readable checkout had commits on no remote, so there was nothing to restore from the readable checkouts; ${notRead} ${notRead === 1 ? 'checkout was' : 'checkouts were'} not read, and nothing is said about ${notRead === 1 ? 'it' : 'them'}`;
}
/** Fixed words: the approved backup folder could not be made where it is, and its place has not moved. */
const CREATE_FAILED = 'the backup folder could not be created';
/** The approved backup folder still places at exactly that path (whether or not it is made). */
function destinationStillPlaces(files: BackupFiles, destination: string): boolean {
  const placed = placeOf(files, destination);
  return placed.ok && samePath(placed.path, destination);
}

/**
 * THE FOLDER A MISSING BACKUP FOLDER WOULD BE MADE IN IS A FOLDER (P4, P6). The nearest part of its path that
 * exists is resolved (a link is followed to where it leads) and must be a folder; a file in that place means the
 * folder can never be made, so it is refused before any write. A folder that exists is not checked here.
 */
function parentsAreFolders(files: BackupFiles, destination: string): boolean {
  if (files.kindOf(destination) !== 'missing') return true;
  let cur = dirname(destination);
  for (let hops = 0; hops < 4096; hops += 1) {
    if (files.kindOf(cur) !== 'missing') {
      const placed = placeOf(files, cur);
      return placed.ok && files.kindOf(placed.path) === 'directory';
    }
    const up = dirname(cur);
    if (up === cur) return false;
    cur = up;
  }
  return false;
}

/** The approved backup folder is a real folder at exactly that path; placement first, as in `destinationHolds` (F04). */
function stillApproved(files: BackupFiles, destination: string): boolean {
  const placed = placeOf(files, destination);
  if (!placed.ok || !samePath(placed.path, destination)) return false;
  return files.kindOf(destination) === 'directory';
}

/** The fixed phrases, with no path, that say why the temporary folder was not used (R10-02). */
export const TEMP_INSIDE_CHECKOUT = 'the temporary folder lies inside a checkout';
export const TEMP_UNCONFIRMED = 'the temporary folder could not be confirmed to lie outside every checkout';
export const TEMP_REFUSED_PATH = 'the temporary folder was refused under criterion 11';
export const TEMP_INSIDE_AVOIDED = 'the temporary folder lies inside the governed checkout, the backup folder or a checkout in the report';

/** `placeOf` problems that mean "where it leads is not known", not "a path these tools do not use". */
const UNCONFIRMED_PLACE = /cannot be looked at|cannot be read|too many links|drive-relative|steps up/;

/**
 * IS THE TEMPORARY FOLDER ONE THE STAGING AND SCRATCH FOLDERS MAY BE MADE IN? Checked once, before anything
 * is reserved or created for a bundle (R10-02). Criterion 11 is applied to it, and the links and junctions
 * that already exist on it are resolved as for every other path. It must lie inside none of `avoid` (the
 * governed checkout, the backup folder, every checkout in the report). Then the resolved folder and EVERY
 * parent up to the drive root is listed: an entry named `.git` in any letter case (a file, a folder or a
 * link, whether or not the link leads anywhere) means it lies inside a checkout, and a folder that cannot
 * be listed means that is not known. Either way it is not used. Returns null when it may be used, or the
 * fixed phrase, with no path, that says why not.
 */
export function temporaryFolderProblem(files: BackupFiles, tempRoot: string, avoid: readonly string[]): string | null {
  if (localAbsoluteProblem(tempRoot) !== null) return TEMP_REFUSED_PATH;
  const placed = placeOf(files, tempRoot);
  if (!placed.ok) return UNCONFIRMED_PLACE.test(placed.problem) ? TEMP_UNCONFIRMED : TEMP_REFUSED_PATH;
  if (localAbsoluteProblem(placed.path) !== null) return TEMP_REFUSED_PATH;
  if (avoid.some((a) => isInsidePath(a, placed.path))) return TEMP_INSIDE_AVOIDED;
  let cur = placed.path;
  for (let hops = 0; hops < 4096; hops += 1) {
    const names = files.listDir(cur);
    if (names === null) return TEMP_UNCONFIRMED;
    if (names.some((n) => n.toLowerCase() === '.git')) return TEMP_INSIDE_CHECKOUT;
    const up = dirname(cur);
    if (up === cur) return null;
    cur = up;
  }
  return TEMP_UNCONFIRMED;
}

/** What every step after the execution check shares. */
interface Run {
  readonly sys: System;
  readonly files: BackupFiles;
  readonly destination: string;
  /** The governed checkout, the backup folder and every checkout in the report: no scratch or staging folder may lie in one. */
  readonly avoid: readonly string[];
  /** S4: everything this command creates. */
  readonly ledger: Ledger;
  /** The folders of the backup path this command made: published once something is published in them. */
  readonly destDirs: LedgerEntry[];
}

/**
 * What writing one bundle gave. `newest` is the newest commit of the selection AS GIT NAMES IT NOW, checked
 * to be exactly the approved one: the restore check looks for this, never for a value a report supplied.
 */
type BundleOutcome = { ok: true; record: BundleRecord; newest: string } | { ok: false; reason: string; kept: BundleRecord | null };

/**
 * F07: A READABLE CHECKOUT THE REPORT LISTS WITH NO COMMITS ON NO REMOTE IS ASKED AGAIN. Its live
 * selection must still be empty, with the fingerprint the report carries. Any other answer, or none, is
 * the reason it fails; null when it still matches. No reservation or bundle is made for it either way.
 */
function confirmNothingToCopy(run: Run, entry: CheckoutEntry): string | null {
  const { sys, files } = run;
  const dir = entry.path;
  const placedDir = placeOf(files, dir);
  if (!placedDir.ok || !samePath(placedDir.path, dir)) return `the checkout path no longer resolves to itself${placedDir.ok ? '' : ` (${placedDir.problem})`}, so its selection could not be checked again; ${NEW_SCAN}`;
  // S1 AGAIN, before any git call that depends on the checkout's settings or objects.
  const notRead = readableProblem(sys, files, dir);
  if (notRead !== null) return `${notRead.reason}; so its selection could not be checked again; ${NEW_SCAN}`;
  const sel = selectionOf(sys, dir);
  if (!sel.ok) return `${sel.problem}; so its selection could not be checked again; ${NEW_SCAN}`;
  const now = revisionSetOf(sys, dir, sel.selection.args);
  if (!now.ok) return `${now.problem}; so its selection could not be checked again; ${NEW_SCAN}`;
  if (now.count !== 0 || now.sha256 !== entry.revisionSetSha256) return noLongerEmpty;
  return null;
}

/** Write and check one bundle. The reservation is made first; one git did not fill is taken back. */
function writeBundle(run: Run, p: Planned): BundleOutcome {
  const { sys, files, destination, ledger } = run;
  const dir = p.entry.path;
  const fail = (reason: string): BundleOutcome => ({ ok: false, reason, kept: null });
  const placedDir = placeOf(files, dir);
  if (!placedDir.ok || !samePath(placedDir.path, dir)) return fail(`the checkout path no longer resolves to itself${placedDir.ok ? '' : ` (${placedDir.problem})`}`);
  // S1 AGAIN, before any git call that depends on the checkout's settings or objects.
  const notRead = readableProblem(sys, files, dir);
  if (notRead !== null) return fail(notRead.reason);
  // ONLY THE COMMITS THAT WERE APPROVED: the one selection, asked again now, must give the approved set.
  const sel = selectionOf(sys, dir);
  if (!sel.ok) return fail(sel.problem);
  const args = sel.selection.args;
  const before = revisionSetOf(sys, dir, args);
  if (!before.ok) return fail(before.problem);
  if (before.sha256 !== p.entry.revisionSetSha256 || before.count !== p.entry.commitsOnNoRemote) return fail(changedSinceApproval);
  if (before.count === 0) return fail('it has no commits on no remote any more, so there was nothing to copy');
  // THE NEWEST COMMIT TOO, ASKED AGAIN FROM THE SAME LIVE SELECTION (SEC-02). A report can carry the right
  // count and fingerprint with an older commit, even a published one, put in as the newest; the restore
  // check would then prove less than it says. The live answer must be exactly the approved one.
  const newestNow = newestCommitOf(sys, dir, args);
  if (!newestNow.ok) return fail(newestNow.problem);
  if (newestNow.sha !== p.entry.newestCommitOnNoRemote) return fail(newestNotApproved);

  // THE APPROVED FOLDER IS CHECKED BEFORE IT OR ITS PARENTS ARE MADE, and again once they exist.
  if (!destinationHolds(files, destination)) return fail(movedDestination);
  const dirs = makeDirsLedgered(files, ledger, destination);
  run.destDirs.push(...dirs.made);
  // PR #116 repair (P6): a folder that could not be made, where its place is still the approved one, is reported
  // as that; "a part of its path became a link" is said only when the place itself has moved.
  if (!dirs.ok) return fail(destinationStillPlaces(files, destination) ? CREATE_FAILED : movedDestination);
  if (!stillApproved(files, destination)) return fail(movedDestination);
  // THE NAME IS RESERVED BEFORE GIT WRITES, AND HELD: create-only, so a file that appeared since the first
  // check is never written over; every byte of the bundle then goes through this handle.
  const handle = files.reserve(p.path);
  if (handle === null) return fail(`the file ${p.file} already exists in the backup folder`);
  const reservation = ledger.made('reservation', p.path);
  const heldPlace = placeOf(files, p.path);
  if (!files.isHeldAt(handle, p.path) || !heldPlace.ok || !samePath(heldPlace.path, p.path) || !stillApproved(files, destination)) {
    takeBackStray(files, ledger, reservation, handle, p.path);
    return fail(movedDestination);
  }
  /** OUR OWN EMPTY RESERVATION IS TAKEN BACK, AND NOTHING ELSE (see `BackupFiles.discard`). */
  const giveBack = (reason: string): BundleOutcome => {
    giveBackReservation(files, ledger, reservation, handle, p.path, 'the empty reservation for a bundle that was not written could not be taken back');
    return fail(reason);
  };

  // GIT WRITES INTO A PRIVATE STAGING FOLDER, never into the backup folder itself. The temporary folder it
  // is made in passed `temporaryFolderProblem` before any bundle was begun.
  const madeStaging = files.makeStagingDir();
  if (!madeStaging.ok) {
    if (madeStaging.unproven !== null) ledger.madeAndLeft('staging-folder', madeStaging.unproven, 'a staging folder this command made could not be shown to be its own (its identity could not be read), so it was left');
    return giveBack('no staging folder could be made for the bundle');
  }
  const staging = madeStaging.folder;
  const stagingEntry = ledger.made('staging-folder', staging.path, staging.id);
  const done = <T>(value: T): T => {
    if (stagingEntry.outcome === 'open') {
      if (files.removeMadeTree(staging)) ledger.removed(stagingEntry);
      else ledger.left(stagingEntry, 'the staging folder this command made could not be removed');
    }
    return value;
  };
  const stagingPlace = placeOf(files, staging.path);
  if (!stagingPlace.ok || run.avoid.some((a) => isInsidePath(a, stagingPlace.path))) return done(giveBack('the staging folder lies inside a checkout or the backup folder'));
  const staged = join(staging.path, p.file);
  // BUNDLE CREATION IS JUDGED BY ITS EXIT CODE ALONE (F01): git writes routine messages on its error stream.
  const made = runGit(sys, ['-C', dir, 'bundle', 'create', staged, ...args], GIT_BUNDLE_TIMEOUT_MS);
  // AND STILL THOSE COMMITS once the bundle is written: a commit made while git wrote it is refused too.
  const after = revisionSetOf(sys, dir, args);
  const head = files.head(staged, 20);
  const filled = (files.sizeOf(staged) ?? 0) > 0 && head !== null && BUNDLE_HEADER.test(head);
  if (!exitedCleanly(made)) return done(giveBack(gitProblem('the bundle', made)));
  if (!filled) return done(giveBack('git wrote no bundle'));
  if (!after.ok) return done(giveBack(after.problem));
  if (after.sha256 !== before.sha256) return done(giveBack(changedSinceApproval));
  const newestAfter = newestCommitOf(sys, dir, args);
  if (!newestAfter.ok) return done(giveBack(newestAfter.problem));
  if (newestAfter.sha !== newestNow.sha) return done(giveBack(changedSinceApproval));
  // THE BUNDLE ITSELF HOLDS EXACTLY THE APPROVED COMMITS: its tips, less its prerequisites.
  const header = bundleHeaderOf(files.head(staged, BUNDLE_HEADER_BYTES));
  if (header === null) return done(giveBack('the bundle git wrote has a header this check cannot read'));
  const held = commitsHeld(sys, dir, header.heads, header.prerequisites);
  if (!held.ok) return done(giveBack(held.problem));
  if (held.sha256 !== before.sha256) return done(giveBack(changedSinceApproval));
  const stagedSha = files.sha256Of(staged);
  if (stagedSha === null) return done(giveBack('the bundle git wrote could not be read back'));

  // THE BYTES GO IN THROUGH THE HELD HANDLE. From here the file is CREATED in the backup folder (F08).
  let copied = false;
  try {
    copied = files.copyInto(handle, staged);
  } finally {
    files.release(handle);
    done(null);
  }
  const sha = files.sha256Of(p.path);
  if (!copied || sha !== stagedSha) {
    // A PART-WRITTEN FILE STAYS, AND IS IN THE LEDGER AS LEFT BEHIND, so nothing in the backup folder is
    // unaccounted for, whether or not it could be hashed (ECC-05). It is listed as created, NOT fully
    // written, NOT verified, and copied nothing (F08).
    ledger.left(reservation, 'a bundle file this command reserved was not written whole; it was left in the backup folder and must not be used');
    return {
      ok: false,
      reason: 'the bundle could not be written whole into the backup folder',
      kept: { checkout: dir, file: p.file, sha256: sha, fullyWritten: false, verified: false, commitsSelected: before.count, commitsCopied: 0 },
    };
  }
  // BUNDLE VERIFICATION IS JUDGED BY ITS EXIT CODE ALONE (F01): git reports "is okay" on its error stream.
  const verify = runGit(sys, ['-C', dir, 'bundle', 'verify', p.path], GIT_BUNDLE_TIMEOUT_MS);
  const verified = exitedCleanly(verify);
  // F08: ONLY A VERIFIED BUNDLE COUNTS TOWARDS COMMITS COPIED. A fully written bundle that failed
  // verification keeps its intended count as `commitsSelected`, and copied nothing.
  const record: BundleRecord = { checkout: dir, file: p.file, sha256: sha, fullyWritten: true, verified, commitsSelected: before.count, commitsCopied: verified ? before.count : 0 };
  if (!verified) {
    ledger.left(reservation, 'a bundle this command wrote did not pass git bundle verify; it was kept in the backup folder and must not be relied on');
    return { ok: false, reason: gitProblem('whether the bundle is complete', verify), kept: record };
  }
  ledger.published(reservation);
  return { ok: true, record, newest: newestNow.sha };
}

/**
 * PROVE ONE BUNDLE RESTORES, AND CLAIM ONLY THAT. The scratch folder is made an empty bare repository. When
 * the bundle names prerequisites, the history they need is supplied from the source checkout's
 * remote-tracking refs — whatever the number of configured remotes — as a temporary bundle written inside
 * the scratch folder and fetched first; when it names none, nothing is supplied. Then the copy is fetched
 * (local file protocol only), and the restored copy must hold the source's newest commit on no remote.
 * Only the scratch folder is removed afterwards, and only while it is still the folder that was made.
 */
function restoreCheck(run: Run, bundle: BundleRecord, bundlePath: string, newest: string | null): RestoreCheck {
  const { sys, files, ledger } = run;
  const base = { attempted: true, bundle: bundle.file, newestCommitOnNoRemote: newest };
  const plain = (detail: string): RestoreCheck => ({
    ...base,
    passed: false,
    prerequisitesRequired: null,
    prerequisiteHistorySupplied: false,
    restoresOnlyWithThatHistory: false,
    statement: null,
    scratchRemoved: true,
    detail,
  });
  if (newest === null) return plain('the report names no newest commit on no remote for this checkout');
  // S1 AGAIN, before the restore check asks git anything in the source checkout.
  const notRead = readableProblem(sys, files, bundle.checkout);
  if (notRead !== null) return plain(notRead.reason);
  const header = bundleHeaderOf(files.head(bundlePath, BUNDLE_HEADER_BYTES));
  if (header === null) return plain('the bundle has a header this check cannot read');
  const required = header.prerequisites.length > 0;
  const madeScratch = files.makeScratchDir();
  if (!madeScratch.ok) {
    if (madeScratch.unproven !== null) {
      ledger.madeAndLeft('scratch-folder', madeScratch.unproven, 'a scratch folder this command made could not be shown to be its own (its identity could not be read), so it was left');
      return { ...plain('a scratch folder was made but could not be shown to be this command’s own, so no restore was tried in it'), prerequisitesRequired: required, scratchRemoved: false };
    }
    return { ...plain('no scratch folder could be made'), prerequisitesRequired: required };
  }
  const scratch = madeScratch.folder;
  const scratchEntry = ledger.made('scratch-folder', scratch.path, scratch.id);
  let supplied = false;
  const finish = (passed: boolean, detail: string): RestoreCheck => {
    const removed = files.removeMadeTree(scratch);
    if (removed) ledger.removed(scratchEntry);
    else ledger.left(scratchEntry, 'the scratch folder this command made could not be removed');
    return {
      ...base,
      passed: passed && removed,
      prerequisitesRequired: required,
      prerequisiteHistorySupplied: supplied,
      restoresOnlyWithThatHistory: required,
      statement: passed ? (required ? PREREQUISITE_STATEMENT : NO_PREREQUISITE_STATEMENT) : null,
      scratchRemoved: removed,
      detail: removed ? detail : `${detail}; the scratch folder could not be removed`,
    };
  };
  const placed = placeOf(files, scratch.path);
  if (!placed.ok || run.avoid.some((a) => isInsidePath(a, placed.path))) return finish(false, 'the scratch folder is not outside every checkout');
  // A LISTING FAILURE IS NEVER AN EMPTY FOLDER.
  const listing = files.listDir(scratch.path);
  if (listing === null) return finish(false, 'the scratch folder could not be listed, so it is not known to be empty');
  if (listing.length !== 0) return finish(false, 'the scratch folder was not empty');
  const fetchConfig = [...SCRATCH_CONFIG, ...LOCAL_FILE_PROTOCOL_ONLY];
  // THE SCRATCH REPOSITORY'S CREATION, THE HISTORY BUNDLE AND THE TWO LOCAL FETCHES ARE JUDGED BY THEIR EXIT
  // CODE ALONE (F01): git writes routine messages on its error stream for them.
  const init = runGit(sys, ['init', '--bare', '-q', scratch.path], GIT_READ_TIMEOUT_MS, SCRATCH_CONFIG);
  if (!exitedCleanly(init)) return finish(false, gitProblem('an empty scratch repository', init));
  if (required) {
    const prior = join(scratch.path, 'projectos-remote-history.bundle');
    const made = runGit(sys, ['-C', bundle.checkout, 'bundle', 'create', prior, '--remotes'], GIT_BUNDLE_TIMEOUT_MS);
    if (!exitedCleanly(made)) return finish(false, `the copy needs history from the source checkout’s remote-tracking refs, and ${gitProblem('a bundle of that history', made)}`);
    const first = runGit(sys, ['-C', scratch.path, 'fetch', '-q', prior, '+refs/*:refs/projectos-remote-history/*'], GIT_BUNDLE_TIMEOUT_MS, fetchConfig);
    if (!exitedCleanly(first)) return finish(false, gitProblem('the remote-tracking history into the scratch folder', first));
    supplied = true;
  }
  const refspecs = ['+refs/*:refs/projectos-copy/*', ...(header.refs.includes('HEAD') ? ['+HEAD:refs/projectos-copy/HEAD'] : [])];
  const fetched = runGit(sys, ['-C', scratch.path, 'fetch', '-q', bundlePath, ...refspecs], GIT_BUNDLE_TIMEOUT_MS, fetchConfig);
  if (!exitedCleanly(fetched)) return finish(false, gitProblem('the copy into the scratch folder', fetched));
  // WHETHER THE RESTORED COPY HOLDS THE NEWEST COMMIT IS A CRITICAL READ (F01): any diagnostic fails it.
  const holds = runGit(sys, ['-C', scratch.path, 'for-each-ref', '--contains', newest, '--format=%(refname)', 'refs/projectos-copy'], GIT_READ_TIMEOUT_MS);
  if (!conclusive(holds)) return finish(false, `the restored copy does not hold the newest commit on no remote (${gitProblem('whether it is there', holds)})`);
  if (holds.stdout.trim() === '') return finish(false, 'the restored copy does not hold the newest commit on no remote');
  return finish(true, required ? 'the bundle restored into an empty scratch repository, together with the source checkout’s remote-tracking history, and holds the newest commit on no remote' : 'the bundle restored into an empty scratch repository on its own and holds the newest commit on no remote');
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** Where the claim of one card's carry-out is held: beside the inbox store, never inside it. */
export function claimPathOf(root: string, tenantId: string, cardId: string): string {
  return join(root, '.projectops', 'inbox-carry-out', tenantId, `${cardId}.claim`);
}

/** Release the claim only if it still holds this run's token; its ledger entry ends removed or left. */
function releaseClaim(sys: System, ledger: Ledger, entry: LedgerEntry, token: string): void {
  if (sys.readText(entry.path) !== token) {
    ledger.left(entry, 'it no longer holds what this run wrote, so it was not removed; look at it before running this card again');
    return;
  }
  if (sys.removeFile(entry.path)) ledger.removed(entry);
  else ledger.left(entry, 'the claim could not be removed; remove it once no carry-out of this card is running');
}

const oneLine = (error: unknown): string => (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').slice(0, 200);

/** F10: the claim release, attempted; a throw in it is entered in the ledger and hides nothing else. */
function releaseClaimSafely(sys: System, ledger: Ledger, entry: LedgerEntry, token: string): void {
  try {
    releaseClaim(sys, ledger, entry, token);
  } catch (error) {
    ledger.left(entry, `releasing the claim failed on an unexpected error (${oneLine(error)}); remove it once no carry-out of this card is running`);
  }
}

/** The final ledger, as the command output discloses it: every item left behind, then every item removed. */
function ledgerLines(ledger: Ledger): readonly string[] {
  const left = ledger.finalLeft().map(leftLine);
  const removed = ledger.entries.filter((e) => e.outcome === 'removed').map((e) => `  REMOVED (${e.kind}): ${e.path}`);
  return [...left, ...removed];
}

/**
 * Carry out one approved backup-copy card. `root` is the governed checkout; `tenantId` comes from the
 * installation registry, as for every inbox command.
 *
 * F10: THIS IS THE COMMAND'S TOP LEVEL. The ledger exists before anything is created. A throw from anywhere
 * below is caught here: the command exits non-zero, the release of a claim this run holds is attempted,
 * and every unresolved ledger item is disclosed by path; a failure in the release hides nothing else.
 */
export function carryOutBackupCopy(sys: System, files: BackupFiles, root: string, tenantId: string, cardId: string, limits: BackupLimits = BACKUP_LIMITS): CarryOutResult {
  const ledger = new Ledger();
  const claim: { token: string | null } = { token: null };
  try {
    return carryOutIn(sys, files, root, tenantId, cardId, limits, ledger, claim);
  } catch (error) {
    const held = ledger.entries.find((e) => e.kind === 'claim' && e.outcome === 'open');
    if (held !== undefined && claim.token !== null) releaseClaimSafely(sys, ledger, held, claim.token);
    return {
      code: 2,
      lines: [
        `STOPPED ${cardId}: carry-out stopped on an unexpected error (${oneLine(error)})`,
        '  its outcome may not have been recorded; look at the backup folder and the items named below before running this card again',
        ...ledgerLines(ledger),
      ],
    };
  }
}

function carryOutIn(sys: System, files: BackupFiles, root: string, tenantId: string, cardId: string, limits: BackupLimits, ledger: Ledger, claimHeld: { token: string | null }): CarryOutResult {
  // T10: the store's history checks on the governed checkout go through the one S2 helper too (its git calls only).
  const store = fixedGitSystem(sys);
  const whole = loadAllCards(store, root, tenantId);
  if (!whole.ok) return refused(whole.error);
  const h = loadCardHistory(store, root, tenantId, cardId);
  if (!h.ok) return refused(h.error);
  const card = h.value.current;

  // ---- AUTHORISATION, BEFORE ANY ACCESS TO THE REPORT PATH THE CARD NAMES (criterion 10). ----
  if (card.kind !== BACKUP_CARD_KIND) return refused(`card ${card.id} is a ${card.kind.slice(0, 40)} card; this carries out ${BACKUP_CARD_KIND} cards only`);
  if (card.tenantId !== tenantId) return refused(`card ${card.id} belongs to another tenant`);
  if (card.state !== 'approved') return refused(`card ${card.id} is ${card.state}; only approved cards can be carried out`);
  if (core.isExpired(card, sys.now())) {
    // The lapse is recorded by the existing check, which is given no payload: the report is never read.
    const lapsed = executionCheck(store, root, tenantId, card.id, unreadablePayload('the card expired before its report was read'), EXECUTOR, sys.now());
    return refused(lapsed.ok ? `card ${card.id} expired before it was carried out; nothing was done` : lapsed.error);
  }
  const details: Readonly<Record<string, string | number | boolean>> = card.exactPayload.details ?? {};
  const reportPath = details['reportPath'];
  const approvedSha = details['reportSha256'];
  const destinationNamed = details['destination'];
  if (!isText(reportPath) || !isText(approvedSha) || !isText(destinationNamed)) return refused(`card ${card.id} does not name a report, its sha-256 and a backup folder`);
  if (!/^[0-9a-f]{64}$/.test(approvedSha)) return refused(`card ${card.id} names a report sha-256 that is not one`);
  const badReport = localAbsoluteProblem(reportPath);
  if (badReport !== null) return refused(`the report path the card names is refused (${badReport}); it was not opened`);
  const badDest = localAbsoluteProblem(destinationNamed);
  if (badDest !== null) return refused(`the backup folder the card names is refused (${badDest})`);

  const governed = placeOf(files, root);
  if (!governed.ok) return refused(`the governed checkout cannot be placed (${governed.problem})`);

  // ---- THE REPORT, EVERY CHECKOUT IT LISTS, THE DESTINATION AND THE EXACT PAYLOAD ARE VERIFIED, AND
  // executionCheck PASSES, BEFORE ANYTHING IS WRITTEN — the claim included (criterion 10). ----
  let checked: { ok: true; verified: Verified } | { ok: false; result: CarryOutResult };
  try {
    checked = verifyForCarryOut(sys, files, root, governed.path, tenantId, card, reportPath, approvedSha, limits);
  } catch (error) {
    checked = { ok: false, result: { code: 2, lines: [`STOPPED ${card.id}: carry-out stopped on an unexpected error before anything was written (${oneLine(error)})`] } };
  }
  if (!checked.ok) return checked.result;
  const verified = checked.verified;

  // ONE CARRY-OUT OF A CARD AT A TIME. The claim's place is checked to lie inside the governed checkout
  // before it or any folder for it is made; the claim holds a token only this run knows.
  const claimPlace = placeOf(files, claimPathOf(root, tenantId, card.id));
  if (!claimPlace.ok || !isInsidePath(governed.path, claimPlace.path)) return refused('the folder for the carry-out claim does not lie inside the governed checkout');
  const claim = claimPlace.path;
  const token = `${sys.now()} ${randomBytes(16).toString('hex')}\n`;
  claimHeld.token = token;
  // S4: THE LEDGER STARTS WITH THE CLAIM AND THE FOLDERS MADE FOR IT (SEC-06). Every folder made for the
  // claim is entered as it is made, a partly made path included; the claim itself is an exclusive, HELD
  // reservation, entered the moment it exists and before its token is written. So a failure part way —
  // folders made and the claim not, or the claim made and its token not written whole — is disclosed by
  // path from the ledger, never taken for another run's claim and never lost. A throw part way (F10) is
  // caught at the top, which attempts the release and names every item.
  const held = writeHeldText(files, ledger, claim, token, (c) => isInsidePath(governed.path, c), 'claim');
  if (held !== 'written') {
    const left = ledgerLines(ledger);
    if (held === 'exists') {
      return { code: 2, lines: [...refused(`another carry-out of card ${card.id} is running, or one stopped part way; if none is running, look at the backup folder, then remove ${claim}`).lines, ...left] };
    }
    const why = held === 'moved' ? 'its place no longer lies inside the governed checkout' : 'it could not be created and written whole';
    return { code: 2, lines: [...refused(`the claim for card ${card.id} could not be made (${why}), so nothing was carried out`).lines, ...left] };
  }
  const claimEntry = ledger.entries.find((e) => e.kind === 'claim' && e.path === claim);
  if (claimEntry === undefined) {
    return { code: 2, lines: [...refused(`the claim for card ${card.id} is not in this run's ledger, so nothing was carried out`).lines, ...ledgerLines(ledger)] };
  }
  let result: CarryOutResult;
  try {
    result = carryOutClaimed(sys, files, root, governed.path, tenantId, card, approvedSha, verified, ledger);
  } catch (error) {
    // AN UNEXPECTED STOP IS DISCLOSED, NEVER THROWN PAST THE CLAIM: every item this run made and could not
    // show the end of is named from the ledger below, and the command exits non-zero.
    result = {
      code: 2,
      lines: [
        `STOPPED ${card.id}: carry-out stopped on an unexpected error (${oneLine(error)})`,
        '  its outcome may not have been recorded; look at the backup folder and the items named below before running this card again',
      ],
    };
  }
  // THE COMMAND OUTPUT REFLECTS THE FINAL LEDGER, AFTER THE CLAIM IS RELEASED. A claim not released after
  // the outcome was recorded is named here, and the command exits non-zero; a release that throws (F10) is
  // the same, and hides nothing else.
  releaseClaimSafely(sys, ledger, claimEntry, token);
  const lines = ledgerLines(ledger);
  return { code: claimEntry.outcome === 'left' ? 2 : result.code, lines: [...result.lines, ...lines] };
}

function readProblem(problem: 'missing' | 'not-a-file' | 'too-large' | 'unreadable', limits: BackupLimits): string {
  if (problem === 'too-large') return `the report is larger than ${limits.maxReportBytes} bytes (maxReportBytes), so it is not read`;
  if (problem === 'not-a-file') return 'the report path the card names is not a plain file';
  return 'the report the card names cannot be read';
}

/** What `verifyForCarryOut` established, for the write that follows once the claim is held. */
interface Verified {
  readonly report: BackupReport;
  readonly destination: string;
  /** Every checkout the report lists, placed (F02). */
  readonly checkouts: readonly string[];
  readonly planned: ReturnType<typeof plan>;
  readonly targets: readonly string[];
  readonly rebuilt: ReturnType<typeof buildBackupPayload>;
}

/**
 * EVERYTHING CHECKED BEFORE ANYTHING IS WRITTEN: the report read, matched to the approved sha-256 and
 * checked against the one report contract (S3); the destination, placed before anything is asked of it
 * (F04); every checkout the report lists, placed, still there, with a usable identity and named once (F02,
 * F06); the files the destination must not hold; the exact payload rebuilt and the existing executionCheck
 * passed. Nothing here writes; executionCheck writes only when it refuses (a lapse or a void is recorded).
 */
function verifyForCarryOut(sys: System, files: BackupFiles, root: string, governed: string, tenantId: string, card: DecisionCard, reportPath: string, approvedSha: string, limits: BackupLimits): { ok: true; verified: Verified } | { ok: false; result: CarryOutResult } {
  const no = (r: CarryOutResult): { ok: false; result: CarryOutResult } => ({ ok: false, result: r });
  // THE REPORT IS THE ONE THAT WAS APPROVED, BYTE FOR BYTE: placed without following an unchecked link,
  // read once through a size-bounded read of a plain file, and hashed and parsed from those same bytes.
  const placedReport = placeOf(files, reportPath);
  if (!placedReport.ok) return no(refused(`the report path the card names is refused (${placedReport.problem})`));
  if (!samePath(placedReport.path, reportPath)) return no(refused('the report path the card names no longer resolves to itself (a part of it is a link)'));
  const read = files.readBounded(reportPath, limits.maxReportBytes);
  if (!read.ok) return no(refused(readProblem(read.problem, limits)));
  if (sha256OfBytes(read.bytes) !== approvedSha) return no(refused('the report is not the one that was approved: its sha-256 differs from the card'));
  const parsed = parseReport(read.bytes.toString('utf8'), limits);
  if (!parsed.ok) return no(refused(parsed.problem));
  const report = parsed.report;
  if (report.scanLimitsReached.length > 0) return no(refused('a scan limit stopped the scan that wrote this report, so no copy is made from it'));
  if (report.destination === null) return no(refused('the report names no backup folder'));

  // WHERE THE COPIES GO. Exactly the approved folder (it must still place at itself, and nothing is asked
  // of the folder itself until it does, F04), outside the governed checkout.
  const destination = report.destination;
  if (!destinationHolds(files, destination)) return no(refused('the backup folder no longer resolves to the folder that was approved (a part of its path is a link), or is not a folder; nothing is written'));
  // P4/P6: a folder that is to be made must have a folder where it would be made, checked before anything is written.
  if (!parentsAreFolders(files, destination)) return no(refused('a part of the backup folder path is not a folder; nothing is written'));
  if (isInsidePath(governed, destination)) return no(refused('the backup folder lies inside the governed checkout'));

  // F02, F06: EVERY CHECKOUT THE REPORT LISTS — read or not, with commits or without — is placed, must still
  // be there as a folder, must have a usable folder identity, and must be a different folder from every
  // other entry, before anything is created. Any doubt refuses the carry-out and asks for a new scan; the
  // path text as written is never used in place of a placement.
  const checkouts: string[] = [];
  const seenIds = new Map<string, number>();
  for (const [i, c] of report.checkouts.entries()) {
    const at = `checkout ${i + 1} in the report`;
    const placed = placeOf(files, c.path);
    if (!placed.ok) return no(refused(`${at} cannot be placed (${placed.problem}); ${NEW_SCAN}`));
    // T11: a listed checkout that IS the governed checkout, or holds it, is refused: the claim and the inbox outcome are written inside the governed checkout.
    if (isInsidePath(placed.path, governed)) return no(refused(`${at} is or holds the governed checkout; nothing is written there`));
    const kind = files.kindOf(placed.path);
    if (kind !== 'directory') return no(refused(`${at} ${kind === 'missing' ? 'is no longer there' : 'cannot be looked at as a folder'}; ${NEW_SCAN}`));
    const id = files.idOf(placed.path);
    if (!usableIdentity(id)) return no(refused(`the folder identity of ${at} could not be read, so it cannot be told apart from the other entries; ${NEW_SCAN}`));
    const twin = seenIds.get(id);
    if (twin !== undefined) return no(refused(`checkouts ${twin + 1} and ${i + 1} in the report are the same folder, named two ways; ${NEW_SCAN}`));
    seenIds.set(id, i);
    checkouts.push(placed.path);
  }
  // T06 / P4: THE REPORT ITSELF lies outside the governed checkout and every listed checkout. An approved report is
  // not proof of where it was written, so this is checked here, before anything is created.
  if (isInsidePath(governed, placedReport.path) || checkouts.some((c) => isInsidePath(c, placedReport.path))) {
    return no(refused('the report lies inside a listed checkout or inside the governed checkout; it is read only from outside them'));
  }
  if (checkouts.some((c) => isInsidePath(c, destination) || isInsidePath(destination, c))) return no(refused('the backup folder lies inside a scanned checkout, or holds one'));
  const planned = plan(report, destination);
  const targets = [...planned.map((p) => p.path), join(destination, RECEIPT_FILE)];
  const standing = targets.find((t) => files.kindOf(t) !== 'missing');
  if (standing !== undefined) return no(refused(`the file ${basename(standing)} already exists in the backup folder; nothing is written over`));

  // THE EXACT PAYLOAD, BUILT AGAIN FROM THE REPORT, AND THE EXISTING EXECUTION CHECK.
  const rebuilt = buildBackupPayload(report, reportPath, approvedSha);
  const cleared = executionCheck(fixedGitSystem(sys), root, tenantId, card.id, rebuilt, EXECUTOR, sys.now());
  if (!cleared.ok) return no(refused(cleared.error));
  return { ok: true, verified: { report, destination, checkouts, planned, targets, rebuilt } };
}

function carryOutClaimed(sys: System, files: BackupFiles, root: string, governed: string, tenantId: string, card: DecisionCard, approvedSha: string, v: Verified, ledger: Ledger): CarryOutResult {
  const { report, destination, checkouts, planned, targets, rebuilt } = v;
  // ONCE THE CLAIM IS HELD, THE CARD AND THE DESTINATION ARE ASKED AGAIN: another run may have carried the
  // card out between the first check and the claim. The execution check writes nothing when it passes.
  const again = executionCheck(fixedGitSystem(sys), root, tenantId, card.id, rebuilt, EXECUTOR, sys.now());
  if (!again.ok) return refused(again.error);
  if (!destinationHolds(files, destination)) return refused('the backup folder no longer resolves to the folder that was approved (a part of its path is a link), or is not a folder; nothing is written');
  const standing = targets.find((t) => files.kindOf(t) !== 'missing');
  if (standing !== undefined) return refused(`the file ${basename(standing)} already exists in the backup folder; nothing is written over`);

  // ---- From here on, files are written, each entered in the ledger as it is created. ----
  const avoid = [governed, destination, ...checkouts];
  const run: Run = { sys, files, destination, avoid, ledger, destDirs: [] };
  // THE TEMPORARY FOLDER IS CHECKED ONCE, BEFORE ANYTHING IS RESERVED OR CREATED FOR A BUNDLE (R10-02). When
  // it may not be used, no staging folder, scratch folder, bundle or reservation is made, and the card is
  // recorded failed with the reason as a fixed phrase. A card with no bundle to write needs no temporary folder.
  const tempProblem = planned.length === 0 ? null : temporaryFolderProblem(files, files.tempRoot(), avoid);
  const bundles: BundleRecord[] = [];
  const failed: FailedCheckout[] = [];
  /** For each bundle written and checked: the newest commit git named NOW, the one the restore looks for (SEC-02). */
  const liveNewest = new Map<BundleRecord, string>();
  const plannedFor = new Map<CheckoutEntry, Planned>(planned.map((p) => [p.entry, p]));
  let confirmedEmpty = 0;
  /** Readable checkouts listed with no commits on no remote that could NOT be confirmed so when asked again (ECC-F3-01). */
  let notConfirmedEmpty = 0;
  for (const entry of report.checkouts) {
    if (!entry.readable) continue;
    const p = plannedFor.get(entry);
    if (p === undefined) {
      // F07: A READABLE CHECKOUT LISTED WITH NO COMMITS ON NO REMOTE IS ASKED AGAIN; no reservation or
      // bundle is made for it whatever the answer.
      const why = confirmNothingToCopy(run, entry);
      if (why === null) confirmedEmpty += 1;
      else {
        notConfirmedEmpty += 1;
        failed.push({ checkout: entry.path, reason: why });
      }
      continue;
    }
    if (tempProblem !== null) {
      failed.push({ checkout: p.entry.path, reason: `${tempProblem}, so no bundle was written` });
      continue;
    }
    const r = writeBundle(run, p);
    if (r.ok) {
      bundles.push(r.record);
      liveNewest.set(r.record, r.newest);
    } else {
      if (r.kept !== null) bundles.push(r.kept);
      failed.push({ checkout: p.entry.path, reason: r.reason });
    }
  }
  // THE FIRST FULLY WRITTEN AND VERIFIED BUNDLE (W1).
  const firstVerified = bundles.find((b) => b.fullyWritten && b.verified && liveNewest.has(b));
  let restore: RestoreCheck;
  if (tempProblem !== null) {
    restore = {
      attempted: false,
      passed: false,
      bundle: null,
      newestCommitOnNoRemote: null,
      prerequisitesRequired: null,
      prerequisiteHistorySupplied: false,
      restoresOnlyWithThatHistory: false,
      statement: null,
      scratchRemoved: true,
      detail: `the restore check was not run: ${tempProblem}`,
    };
  } else if (firstVerified !== undefined) {
    // THE NEWEST COMMIT GIT NAMED NOW, checked equal to the approved one before the bundle was written: never
    // a value taken from the report alone (SEC-02).
    restore = restoreCheck(run, firstVerified, join(destination, firstVerified.file), liveNewest.get(firstVerified) ?? null);
  } else {
    // ECC-F3-01: "NOTHING TO RESTORE" ONLY WHEN EVERY READABLE CHECKOUT WAS CONFIRMED TO HAVE NO COMMITS ON NO
    // REMOTE. One the report lists with none, which now has some or could not be asked again, means it is not
    // known that there was nothing to restore: the restore check is then not run, and not passed.
    const nothingToRestore = planned.length === 0 && notConfirmedEmpty === 0;
    // T18: the statement covers the readable checkouts only; the checkouts that were not read are counted, not described.
    const notReadBeforeRestore = report.totals.unreadable + report.totals.partialClonesNotRead + report.totals.unsupportedNotRead;
    restore = {
      attempted: false,
      passed: nothingToRestore,
      bundle: null,
      newestCommitOnNoRemote: null,
      prerequisitesRequired: null,
      prerequisiteHistorySupplied: false,
      restoresOnlyWithThatHistory: false,
      statement: null,
      scratchRemoved: true,
      detail: nothingToRestore
        ? notReadBeforeRestore === 0
          ? 'no checkout had commits on no remote, so there was nothing to restore'
          : nothingToRestoreStatement(notReadBeforeRestore)
        : planned.length === 0
          ? NOT_CONFIRMED_EMPTY_RESTORE
          : 'no bundle was fully written and verified, so no bundle was eligible for the restore check',
    };
  }

  // F08: ONLY VERIFIED BUNDLES COUNT AS COPIED.
  const commitsCopied = bundles.reduce((n, b) => n + (b.verified ? b.commitsCopied : 0), 0);
  const notCopied = report.totals.changedFilesDetectedNotCopied;
  const verifiedCount = bundles.filter((b) => b.verified).length;
  const fullyWrittenCount = bundles.filter((b) => b.fullyWritten).length;
  // THE RECEIPT REFLECTS THE LEDGER AS IT STANDS NOW, while the claim is still held: every item decided
  // left behind so far, by path, and every item removed. (Still open now: the claim, and the backup-path
  // folders that will hold the receipt.)
  const leftAtReceipt = ledger.decidedLeft();
  const removedAtReceipt = ledger.entries.filter((e) => e.outcome === 'removed').map((e) => ({ kind: e.kind, path: e.path }));
  const receipt = {
    schemaVersion: RECEIPT_SCHEMA,
    cardId: card.id,
    at: sys.now(),
    reportSha256: approvedSha,
    destination,
    statement: COPY_STATEMENT,
    restoreStatement: RESTORE_STATEMENT,
    statusStatement: report.statusStatement,
    complete: report.totals.complete,
    incompleteStatement: report.incompleteStatement,
    shown: [...countLines(commitsCopied, notCopied), ...(report.incompleteStatement === null ? [] : [report.incompleteStatement])],
    counts: {
      commitsCopied,
      changedFilesDetectedNotCopied: notCopied,
      bundlesPlanned: planned.length,
      bundlesCreated: bundles.length,
      bundlesFullyWritten: fullyWrittenCount,
      bundlesVerified: verifiedCount,
      checkoutsFailed: failed.length,
      checkoutsConfirmedWithNoCommitsOnNoRemote: confirmedEmpty,
      checkoutsUnreadableAtCheck: report.totals.unreadable,
      partialClonesNotReadAtCheck: report.totals.partialClonesNotRead,
      unsupportedNotReadAtCheck: report.totals.unsupportedNotRead,
      foldersNotListedAtCheck: report.totals.foldersNotListed,
      itemsLeftBehind: leftAtReceipt.length,
      itemsRemoved: removedAtReceipt.length,
    },
    bundles,
    failed,
    // WHETHER THE TEMPORARY FOLDER WAS USED, and if not, why: a fixed phrase with no path (R10-02).
    temporaryFolder: { needed: planned.length > 0, used: planned.length > 0 && tempProblem === null, problem: tempProblem },
    restoreCheck: restore,
    leftBehind: leftAtReceipt,
    removed: removedAtReceipt,
  };
  const receiptText = `${JSON.stringify(receipt, null, 2)}\n`;
  // THE CHECK AND THE WRITE ARE ONE HELD FILE: the name is reserved, the held file is checked to be in the
  // approved folder with no link on its path, and only then are the bytes written through it. The backup
  // folder may not exist yet (no bundle was written, so nothing made it): `destinationHolds` accepts it as
  // not yet made, checked before any folder on the path is made, and as a real folder at that very path
  // once `writeHeldText` has made it and on the held file.
  const receiptPath = join(destination, RECEIPT_FILE);
  // W7 (T17): A RECEIPT PUBLICATION THAT THROWS is a failure like a false return: the outcome is still recorded, as
  // failed, with the receipt not written. EVERY ITEM THE PUBLICATION MADE AND DID NOT SETTLE is left: the receipt's own
  // item, and any backup-path folder it made itself (when no bundle had made the folder first). Those folders are not
  // in `run.destDirs`, so nothing else would decide them before the count below (second read of PR #116).
  let receiptWritten = false;
  const openBeforeReceipt = new Set(ledger.entries.filter((e) => e.outcome === 'open'));
  try {
    receiptWritten = destinationHolds(files, destination) && writeHeldText(files, ledger, receiptPath, receiptText, (c) => samePath(dirname(c), destination) && destinationHolds(files, destination), 'receipt') === 'written';
  } catch {
    for (const e of ledger.entries) {
      if (e.outcome !== 'open' || openBeforeReceipt.has(e)) continue;
      ledger.left(e, e.kind === 'receipt' ? 'the receipt could not be published: an error was thrown while it was written' : 'it was made for the receipt, and an error was thrown before the receipt was published');
    }
  }
  // THE BACKUP-PATH FOLDERS THIS RUN MADE: published when they hold what was published; otherwise taken back.
  if (receiptWritten || ledger.entries.some((e) => e.kind === 'reservation' && e.outcome === 'published')) publishDirs(ledger, run.destDirs);
  else takeBackDirs(files, ledger, run.destDirs);

  const succeeded = receiptWritten && failed.length === 0 && verifiedCount === planned.length && restore.passed;
  const [copiedLine, notCopiedLine] = countLines(commitsCopied, notCopied) as [string, string];
  const notReadAtCheck = report.totals.unreadable + report.totals.partialClonesNotRead + report.totals.unsupportedNotRead;
  // COUNTS ONLY: the recorded outcome names no folder. It is cut at 500 characters, so the counts come first.
  // Its left-behind count is the ledger's AS IT STANDS NOW, after the receipt and the backup-path folders were settled
  // (W7, S4): the receipt's own item, if it was left, is in it; the claim, still held, is not yet decided.
  const leftAtOutcome = ledger.decidedLeft().length;
  const outcome =
    `${copiedLine}; ${notCopiedLine}; bundles written and checked: ${verifiedCount} of ${planned.length}; ` +
    `checkouts failed: ${failed.length}; restore check: ${restore.attempted ? (restore.passed ? 'passed' : 'failed') : restore.passed ? 'not needed' : tempProblem !== null ? `not run (${tempProblem})` : 'not run'}; ` +
    `result: ${report.totals.complete ? 'complete' : `incomplete (${notReadAtCheck} checkouts not read, ${report.totals.foldersNotListed} folders not listed)`}; ` +
    `items left behind: ${leftAtOutcome}; ` +
    // ECC-F3-02, INT-01: A FIXED STATUS, never the receipt's digest: the recorded outcome holds counts and
    // fixed phrases only (T20, S4). The digest is shown in this command's own output, below.
    `receipt: ${receiptWritten ? 'written' : 'NOT written'}`;
  const recorded = recordStoredExecution(fixedGitSystem(sys), root, tenantId, card.id, succeeded, outcome, EXECUTOR, sys.now());

  const lines = [
    `${succeeded ? 'DONE' : 'FAILED'} ${card.id}: ${outcome}.`,
    ...(receiptWritten ? [`  ${RECEIPT_FILE} sha256: ${sha256OfText(receiptText)}`] : [`  ${RECEIPT_FILE} was NOT written: ${receiptPath}`]),
    `  ${COPY_STATEMENT}`,
    ...(report.statusStatement === null ? [] : [`  ${report.statusStatement}`]),
    ...(report.incompleteStatement === null ? [] : [`  ${report.incompleteStatement}`]),
    ...failed.map((f) => `  not copied: ${f.reason}`),
    `  restore check: ${restore.detail}`,
    ...(restore.statement === null ? [] : [`  ${restore.statement}`]),
    `  ${RESTORE_STATEMENT}`,
    recorded.ok ? `  recorded as ${succeeded ? 'done' : 'failed'} on the card.` : `  RECORDING THE OUTCOME FAILED: ${recorded.error.slice(0, 300)}`,
    `  The bundles and ${RECEIPT_FILE} stay in the backup folder on this machine.`,
  ];
  return { code: succeeded && recorded.ok ? 0 : 2, lines };
}
