/**
 * PROJECTOS-RBT-BACKUP-CHECK1A, part 2: `projectos inbox carry-out`, the backup-copy executor, over real git.
 *
 * The whole path a card takes: the backup check writes the report and the card, `inbox create` adds it, the
 * owner approves it at a (scripted) terminal, and `carry-out` writes the bundles, checks each, writes the
 * receipt, proves one restores, and records the outcome. Around it: authorisation before any access to the
 * report path (criterion 10), network and device paths (11), the one selection (12), partial clones (14),
 * the shared limits at their boundaries (15), what the restore check claims (16), and clean-up that is
 * fail-closed and disclosed (17).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { CommandContext, CommandResult } from '../src/context.js';
import { inbox, type InboxCommandDeps } from '../src/commands/inbox.js';
import { PLATFORM_REFUSAL, rbt as rbtCommand, type RbtCommandDeps } from '../src/commands/rbt.js';
import { loadCardHistory, readAudit } from '../src/inboxStore.js';
import {
  MAX_BUNDLE_REFS,
  NOT_CONFIRMED_EMPTY_RESTORE,
  NO_PREREQUISITE_STATEMENT,
  PREREQUISITE_STATEMENT,
  RECEIPT_FILE,
  RESTORE_STATEMENT,
  REV_LIST_BATCH,
  TEMP_INSIDE_AVOIDED,
  TEMP_INSIDE_CHECKOUT,
  TEMP_REFUSED_PATH,
  TEMP_UNCONFIRMED,
  bundleHeaderOf,
  bundleNameFor,
  claimPathOf,
  commitsHeld,
  newestNotApproved,
  noLongerEmpty,
  temporaryFolderProblem,
} from '../src/inboxExecutor.js';
import type { OwnerTerminal } from '../src/memory/ownerTerminalVerifier.js';
import { nodeSystem, resolveBoundGit, type ExecOptions, type ExecResult, type System } from '../src/system.js';
import {
  BACKUP_CARD_EMPLOYEE,
  BACKUP_CARD_KIND,
  BACKUP_LIMITS,
  BACKUP_PHASE_ID,
  BACKUP_RULE_ID,
  EMPTY_SET_SHA256,
  GIT_BASE_CONFIG,
  GIT_FIXED_ARGS,
  GIT_ISOLATION,
  backupCardTexts,
  PREVIOUS_SUPPORTED_STATEMENT,
  buildBackupCard,
  buildBackupPayload,
  buildReport,
  isInsidePath,
  nodeBackupFiles,
  parseReport,
  reportText,
  sha256OfText,
  type BackupFiles,
  type BackupLimits,
  type BackupReport,
  type MadeFolder,
  type MadeTemp,
} from '../src/rbt/backupScan.js';

/**
 * THE COMMANDS AS ON THE SUPPORTED PLATFORM (F12). Production refuses off Windows; these tests exercise the
 * commands' behaviour there, so they say the platform is Windows unless a test gives another answer.
 */
const rbt = (ctx: CommandContext, argv: readonly string[], overrides: Partial<RbtCommandDeps> = {}) => rbtCommand(ctx, argv, { platform: 'win32', ...overrides });

const GIT = resolveBoundGit(process.env) as string;
const ID = ['-c', 'user.name=RBT Test', '-c', 'user.email=rbt-test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false'];
const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});
function tmp(prefix: string): string {
  const d = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  made.push(d);
  return d;
}
const g = (dir: string, ...args: string[]): string => execFileSync(GIT, ['-C', dir, ...ID, ...args], { encoding: 'utf8', stdio: 'pipe' });
const gitAt = (...args: string[]): string => execFileSync(GIT, [...ID, ...args], { encoding: 'utf8', stdio: 'pipe' });
function commitFile(dir: string, name: string, content: string, message: string): void {
  writeFileSync(join(dir, name), content);
  g(dir, 'add', '--', name);
  g(dir, 'commit', '-q', '-m', message);
}
const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');
/**
 * A LOCAL PATH AS A REMOTE URL WITH NO BACKSLASH. S1 refuses every backslash escape in a settings value
 * (SEC-04), and git writes a backslash in a value as `\\`; so the test checkouts record their remote with
 * forward slashes, as git itself spells a local path on Windows.
 */
const urlOf = (p: string): string => p.replace(/\\/g, '/');
/** `git clone`, then the remote's url set again with forward slashes, whatever spelling the clone kept. */
function cloneOf(origin: string, dir: string): void {
  gitAt('clone', '-q', urlOf(origin), dir);
  g(dir, 'remote', 'set-url', 'origin', urlOf(origin));
}

/** The words no report, card or receipt may use about work: protected, backed up, safe, secured. */
const CLAIMS_PROTECTION = /\b(?:protect(?:ed|s|ion)?|back(?:ed)?[ -]up|safe(?:ly|guard(?:ed|s)?)?|secured?)\b/i;
/** Words that would say a bundle alone brings back a lost checkout and its lost remotes. */
const CLAIMS_ALONE = /\b(?:fully recover|recovers? (?:everything|the checkout)|restores? on its own(?! and)|no remote (?:is )?needed)\b/i;

interface World {
  readonly base: string;
  readonly gov: string;
  readonly origin: string;
  readonly root: string;
  readonly ahead: string;
  readonly changed: string;
  readonly noRemote: string;
  readonly pushed: string;
  readonly out: string;
  readonly dest: string;
  readonly cardFile: string;
  readonly clock: { ms: number };
  readonly sys: System;
  readonly calls: { cmd: string; args: readonly string[]; options: ExecOptions | undefined }[];
  readonly scratch: string[];
  readonly files: BackupFiles;
  readonly ctx: CommandContext;
}

/** The governed checkout (a git repository, as the inbox store requires), five client checkouts, and the folders. */
function world(): World {
  const base = tmp('projectos-rbt-exec-');
  const gov = join(base, 'governed');
  gitAt('init', '-q', '-b', 'main', gov);
  commitFile(gov, 'README.md', 'governed\n', 'start');

  const origin = join(base, 'origin.git');
  gitAt('init', '--bare', '-q', '-b', 'main', origin);
  const seed = join(base, 'seed');
  gitAt('init', '-q', '-b', 'main', seed);
  commitFile(seed, 'readme.txt', 'first\n', 'first');
  g(seed, 'remote', 'add', 'origin', urlOf(origin));
  g(seed, 'push', '-q', 'origin', 'main');
  const root = join(base, 'clients');
  mkdirSync(root);
  const ahead = join(root, 'a-ahead');
  cloneOf(origin, ahead);
  commitFile(ahead, 'one.txt', 'one\n', 'one');
  commitFile(ahead, 'two.txt', 'two\n', 'two');
  const changed = join(root, 'b-changed');
  cloneOf(origin, changed);
  writeFileSync(join(changed, 'readme.txt'), 'first, edited\n');
  writeFileSync(join(changed, 'notes.txt'), 'never committed\n');
  const noRemote = join(root, 'c-noremote');
  gitAt('init', '-q', '-b', 'main', noRemote);
  commitFile(noRemote, 'local.txt', 'only here\n', 'local');
  const pushed = join(root, 'd-pushed');
  cloneOf(origin, pushed);
  commitFile(pushed, 'pushed.txt', 'pushed\n', 'pushed');
  g(pushed, 'push', '-q', 'origin', 'main');
  // A FOLDER GIT CANNOT READ: an ordinary-looking git folder (S1 supports it) whose HEAD git refuses.
  const unreadable = join(root, 'e-unreadable');
  mkdirSync(join(unreadable, '.git', 'objects', 'info'), { recursive: true });
  mkdirSync(join(unreadable, '.git', 'refs', 'heads'), { recursive: true });
  writeFileSync(join(unreadable, '.git', 'HEAD'), 'this is not a HEAD git can read\n');
  writeFileSync(join(unreadable, '.git', 'config'), '[core]\n\trepositoryformatversion = 0\n\tbare = false\n');

  const clock = { ms: Date.now() };
  const calls: World['calls'] = [];
  const sys: System = {
    ...nodeSystem,
    now: () => new Date(clock.ms).toISOString(),
    exec: (cmd, args, options) => {
      calls.push({ cmd, args: [...args], options });
      return nodeSystem.exec(cmd, args, options);
    },
  };
  const scratch: string[] = [];
  const files: BackupFiles = {
    ...nodeBackupFiles,
    makeScratchDir: () => {
      const d = nodeBackupFiles.makeScratchDir();
      if (d.ok) scratch.push(d.folder.path);
      return d;
    },
  };
  return {
    base,
    gov,
    origin,
    root,
    ahead,
    changed,
    noRemote,
    pushed,
    out: join(base, 'out'),
    dest: join(base, 'backups'),
    cardFile: join(base, 'card.json'),
    clock,
    sys,
    calls,
    scratch,
    files,
    ctx: { sys, root: gov } as CommandContext,
  };
}

const identity = () => ({ tenant: 'rbt', project: 'projectos' });

/** A terminal that retypes the code each prompt shows: the owner approving exactly what they were shown. */
function terminal(): OwnerTerminal {
  return { stdinIsTTY: true, stdoutIsTTY: true, ask: (prompt: string) => /Retype the code ([0-9a-f]{12}) exactly/.exec(prompt)?.[1] ?? null };
}
let ids = 0;
function deps(w: World, limits: BackupLimits = BACKUP_LIMITS): Partial<InboxCommandDeps> {
  return { identity, terminal, newId: () => `card_${String((ids += 1)).padStart(8, '0')}`, backupFiles: w.files, backupLimits: limits, platform: 'win32' };
}
const inboxRun = (w: World, sub: string, flags: Record<string, string>, extra: Partial<InboxCommandDeps> = {}): CommandResult => inbox(w.ctx, flags, [sub], { ...deps(w), ...extra });
const text = (r: CommandResult): string => r.lines.join('\n');

interface ScanOptions {
  readonly root?: string;
  readonly out?: string;
  readonly card?: string;
  readonly dest?: string;
  readonly limits?: BackupLimits;
}
/** The check, then the card added: the card's id. */
function scanned(w: World, o: ScanOptions = {}): string {
  const card = o.card ?? w.cardFile;
  const r = rbt(w.ctx, ['backup-check', '--root', o.root ?? w.root, '--out', o.out ?? w.out, '--card', card, '--dest', o.dest ?? w.dest], { identity, files: w.files, limits: o.limits ?? BACKUP_LIMITS });
  expect(r.code, text(r)).toBe(0);
  return created(w, card);
}
function created(w: World, file: string, extra: Partial<InboxCommandDeps> = {}): string {
  const r = inboxRun(w, 'create', { file }, extra);
  expect(r.code, text(r)).toBe(0);
  const id = /ADDED (card_[0-9a-z]+)/.exec(text(r))?.[1];
  if (id === undefined) throw new Error(text(r));
  return id;
}
function approve(w: World, id: string, extra: Partial<InboxCommandDeps> = {}): void {
  const r = inboxRun(w, 'decide', { id, action: 'approve' }, extra);
  expect(r.code, text(r)).toBe(0);
}
const stateOf = (w: World, id: string, tenant = 'rbt'): string => {
  const h = loadCardHistory(w.sys, w.gov, tenant, id);
  if (!h.ok) throw new Error(h.error);
  return h.value.current.state;
};
/** A report read back under the limits it declares (the contract refuses limits other than the reader's, F05). */
const readReport = (path: string): BackupReport => {
  const body = readFileSync(path, 'utf8');
  const parsed = parseReport(body, (JSON.parse(body) as { limits?: BackupLimits }).limits ?? BACKUP_LIMITS);
  if (!parsed.ok) throw new Error(parsed.problem);
  return parsed.report;
};
const receiptAt = (dest: string): Record<string, unknown> => JSON.parse(readFileSync(join(dest, RECEIPT_FILE), 'utf8')) as Record<string, unknown>;
const receiptOf = (w: World): Record<string, unknown> => receiptAt(w.dest);
const auditDetail = (w: World, id: string, event: string): string => {
  const audit = readAudit(w.sys, w.gov, 'rbt');
  if (!audit.ok) throw new Error(audit.error);
  return audit.value.find((a) => a.cardId === id && a.event === event)?.detail ?? '';
};

/**
 * Every path-like string any method of `target` is given, recorded in `seen`. The text of a file being
 * written (a card version or an audit record, which may quote a path as data) is not a path, so a string
 * that starts with `{` or holds a line break is not recorded.
 */
const pathLike = (s: string): boolean => !s.trimStart().startsWith('{') && !s.includes('\n');
function spied<T extends object>(target: T, seen: string[]): T {
  return new Proxy(target, {
    get(t, key, receiver) {
      const v = Reflect.get(t, key, receiver) as unknown;
      if (typeof v !== 'function') return v;
      return (...args: unknown[]): unknown => {
        for (const a of args) {
          if (typeof a === 'string' && pathLike(a)) seen.push(a);
          else if (Array.isArray(a)) for (const x of a) if (typeof x === 'string' && pathLike(x)) seen.push(x);
        }
        return (v as (...a: unknown[]) => unknown).apply(t, args);
      };
    },
  });
}
const norm = (s: string): string => s.replace(/\\/g, '/').toLowerCase();
const touched = (seen: readonly string[], marker: string): boolean => seen.some((s) => norm(s).includes(norm(marker)));

/** carry-out with every System and file call watched: the strings they were given. */
function watchedCarryOut(w: World, id: string, extra: Partial<InboxCommandDeps> = {}): { r: CommandResult; seen: string[] } {
  const seen: string[] = [];
  const ctx = { sys: spied(w.sys, seen), root: w.gov } as CommandContext;
  const r = inbox(ctx, { id }, ['carry-out'], { ...deps(w), backupFiles: spied(w.files, seen), ...extra });
  return { r, seen };
}

/** A card made from a report the test changed, written as its own report file and card file. */
function cardFrom(w: World, report: BackupReport, name: string, reportPathOverride?: string): string {
  const dir = join(w.base, `out-${name}`);
  mkdirSync(dir);
  const path = join(dir, 'report.json');
  const body = reportText(report);
  writeFileSync(path, body);
  const card = buildBackupCard(report, reportPathOverride ?? path, sha256OfText(body), 'projectos');
  if (!card.ok) throw new Error(card.problem);
  const file = join(w.base, `card-${name}.json`);
  writeFileSync(file, JSON.stringify(card.card));
  return file;
}

const T = 180_000;
const WIN = process.platform === 'win32';
const UNC = 'rbt-unc-server';
/** R10-01: device names with spaces before an extension, a trailing dot or space, or in a middle component (Windows). */
const DEVICE_PATHS = WIN ? [...['NUL .txt', 'con .log', 'COM1  .x', 'aux.', 'LPT1 '].map((d) => `C:\\${UNC}-dev\\${d}`), `C:\\${UNC}-dev\\NUL .txt\\inner`] : [];

describe('inbox carry-out: an approved backup-copy card', () => {
  it(
    'writes one checked bundle per checkout with commits on no remote, the receipt, proves one restores with the history it needs, and is recorded done',
    () => {
      const w = world();
      const checkouts = [w.ahead, w.changed, w.noRemote, w.pushed];
      const before = checkouts.map(snapshot);
      const id = scanned(w);
      approve(w, id);
      const mark = w.calls.length;
      const r = inboxRun(w, 'carry-out', { id });
      // EVERY GIT CALL MADE DURING THE CARRY-OUT, the store's history checks on the governed checkout included (T10).
      const carried = w.calls.slice(mark);
      expect(r.code, text(r)).toBe(0);
      expect(text(r)).toContain(`DONE ${id}`);
      expect(stateOf(w, id)).toBe('done');
      expect(existsSync(claimPathOf(w.gov, 'rbt', id))).toBe(false);

      const aheadFile = bundleNameFor(0, w.ahead);
      const noRemoteFile = bundleNameFor(2, w.noRemote);
      expect(readdirSync(w.dest).sort()).toEqual([aheadFile, noRemoteFile, RECEIPT_FILE].sort());
      g(w.ahead, 'bundle', 'verify', join(w.dest, aheadFile));
      g(w.noRemote, 'bundle', 'verify', join(w.dest, noRemoteFile));

      const receipt = receiptOf(w);
      const bundles = receipt['bundles'] as { file: string; sha256: string; commitsCopied: number; commitsSelected: number; fullyWritten: boolean; verified: boolean }[];
      expect(bundles.map((b) => b.file)).toEqual([aheadFile, noRemoteFile]);
      for (const b of bundles) {
        expect(b.sha256).toBe(sha(readFileSync(join(w.dest, b.file))));
        expect([b.fullyWritten, b.verified]).toEqual([true, true]);
      }
      expect(bundles.map((b) => b.commitsCopied)).toEqual([2, 1]);
      expect(bundles.map((b) => b.commitsSelected)).toEqual([2, 1]);
      // F07: the two readable checkouts with no commits on no remote were asked again and still have none.
      expect(receipt['counts']).toMatchObject({
        commitsCopied: 3,
        changedFilesDetectedNotCopied: 2,
        bundlesPlanned: 2,
        bundlesCreated: 2,
        bundlesFullyWritten: 2,
        bundlesVerified: 2,
        checkoutsFailed: 0,
        checkoutsConfirmedWithNoCommitsOnNoRemote: 2,
        checkoutsUnreadableAtCheck: 1,
        itemsLeftBehind: 0,
      });
      expect(receipt['failed']).toEqual([]);
      expect(receipt['leftBehind']).toEqual([]);
      // THE CHECK READ ONE FOLDER IT COULD NOT: the receipt says the result is incomplete.
      expect(receipt['complete']).toBe(false);
      expect(receipt['incompleteStatement']).toContain('1 checkout could not be read');
      expect((receipt['shown'] as string[]).slice(0, 2)).toEqual(['commits copied: 3', 'changed files detected, not copied: 2']);
      expect(receipt['restoreStatement']).toBe(RESTORE_STATEMENT);

      // THE RESTORE CHECK: the first bundle needed the remote-tracking history, which was supplied, and says so.
      const restore = receipt['restoreCheck'] as Record<string, unknown>;
      expect(restore).toMatchObject({
        attempted: true,
        passed: true,
        bundle: aheadFile,
        scratchRemoved: true,
        prerequisitesRequired: true,
        prerequisiteHistorySupplied: true,
        restoresOnlyWithThatHistory: true,
        statement: PREREQUISITE_STATEMENT,
        newestCommitOnNoRemote: g(w.ahead, 'rev-parse', 'HEAD').trim(),
      });
      expect(w.scratch.length).toBe(1);
      expect(existsSync(w.scratch[0] as string)).toBe(false);
      for (const c of [w.base, w.gov, w.root]) expect(isInsidePath(c, w.scratch[0] as string)).toBe(false);

      // READING NEVER WRITES, through the check AND the carry-out.
      expect(checkouts.map(snapshot)).toEqual(before);
      // S2: EVERY GIT CALL OF THE TWO TOOLS, the restore check's included, is the one fixed form: the fixed
      // options first, the fixed command-scope settings, the seam's isolation and a time limit; only the
      // restore check's fetches allow the local file protocol back, and nothing else.
      const ours = carried;
      expect(ours.length).toBeGreaterThan(10);
      expect(ours.some((c) => c.args.includes(w.gov))).toBe(true);
      for (const c of ours) {
        expect(c.cmd).toBe('git');
        expect(c.args.slice(0, GIT_FIXED_ARGS.length)).toEqual([...GIT_FIXED_ARGS]);
        // T10 (literal, not taken from the production constants): every override is on every call.
        for (const setting of ['core.fsmonitor=false', 'core.hooksPath=NUL', 'protocol.allow=never', 'protocol.file.allow=never', 'protocol.git.allow=never', 'protocol.ssh.allow=never', 'protocol.http.allow=never', 'protocol.https.allow=never', 'protocol.ftp.allow=never', 'protocol.ftps.allow=never', 'protocol.ext.allow=never', 'protocol.fd.allow=never']) {
          expect(c.args).toContain(setting);
        }
        expect(c.args.slice(GIT_FIXED_ARGS.length, GIT_FIXED_ARGS.length + 2 * GIT_BASE_CONFIG.length)).toEqual(GIT_BASE_CONFIG.flatMap((x) => ['-c', x]));
        expect(c.options?.isolatedGit).toEqual(GIT_ISOLATION);
        expect(c.options?.timeoutMs ?? 0).toBeGreaterThan(0);
        const allowed = c.args.filter((a) => /^protocol\..*allow=(?!never)/.test(a));
        expect(allowed).toEqual(c.args.includes('fetch') ? ['protocol.file.allow=always'] : []);
      }
      expect(ours.some((c) => c.args.includes('bundle') && c.args.includes('--branches') && c.args.includes('--tags') && c.args.includes('--not') && c.args.includes('--remotes'))).toBe(true);

      const done = auditDetail(w, id, 'executed');
      expect(done).toContain('commits copied: 3');
      expect(done).toContain('changed files detected, not copied: 2');
      expect(done).toContain('restore check: passed');
      expect(done).toContain('items left behind: 0');
      expect(done).toContain('result: incomplete');
      // COUNTS ONLY in the recorded outcome: no folder is named there.
      for (const p of [w.base, w.dest, w.root]) expect(norm(done)).not.toContain(norm(p));
      // ECC-F3-02, INT-01: COUNTS AND FIXED PHRASES ONLY (T20, S4): a fixed receipt status and no digest of any
      // kind; the receipt's digest is shown in the command's own output.
      expect(done).toContain('receipt: written');
      expect(done).not.toMatch(/[0-9a-f]{40,64}/i);
      expect(text(r)).toContain(`${RECEIPT_FILE} sha256: ${sha(readFileSync(join(w.dest, RECEIPT_FILE)))}`);

      const receiptText = readFileSync(join(w.dest, RECEIPT_FILE), 'utf8');
      for (const t of [receiptText, text(r)]) {
        expect(t).not.toMatch(CLAIMS_PROTECTION);
        expect(t).not.toMatch(CLAIMS_ALONE);
      }
    },
    T,
  );

  it(
    'when one bundle fails, the card is recorded failed with the counts and the other bundle is kept',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      renameSync(join(w.noRemote, '.git'), join(w.noRemote, '.git-moved-away'));
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code).toBe(2);
      expect(text(r)).toContain(`FAILED ${id}`);
      expect(stateOf(w, id)).toBe('failed');
      const aheadFile = bundleNameFor(0, w.ahead);
      expect(readdirSync(w.dest).sort()).toEqual([aheadFile, RECEIPT_FILE].sort());
      g(w.ahead, 'bundle', 'verify', join(w.dest, aheadFile));
      const receipt = receiptOf(w);
      expect(receipt['counts']).toMatchObject({ commitsCopied: 2, changedFilesDetectedNotCopied: 2, bundlesPlanned: 2, bundlesCreated: 1, bundlesFullyWritten: 1, bundlesVerified: 1, checkoutsFailed: 1 });
      expect((receipt['failed'] as { checkout: string }[]).map((f) => f.checkout)).toEqual([w.noRemote]);
      expect((receipt['restoreCheck'] as Record<string, unknown>)['passed']).toBe(true);
      const failed = auditDetail(w, id, 'execution-failed');
      expect(failed).toContain('commits copied: 2');
      expect(failed).toContain('changed files detected, not copied: 2');
      expect(failed).toContain('bundles written and checked: 1 of 2');
    },
    T,
  );

  it(
    'a checkout that gained a commit after the approval is not copied, the card is recorded failed, and the unchanged one is copied',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      commitFile(w.ahead, 'three.txt', 'three\n', 'three');
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code).toBe(2);
      expect(stateOf(w, id)).toBe('failed');
      expect(text(r)).toContain('not the ones in the approved report');
      const noRemoteFile = bundleNameFor(2, w.noRemote);
      expect(readdirSync(w.dest).sort()).toEqual([noRemoteFile, RECEIPT_FILE].sort());
      const receipt = receiptOf(w);
      expect(receipt['counts']).toMatchObject({ commitsCopied: 1, bundlesPlanned: 2, bundlesCreated: 1, bundlesFullyWritten: 1, bundlesVerified: 1, checkoutsFailed: 1 });
      expect((receipt['failed'] as { checkout: string }[]).map((f) => f.checkout)).toEqual([w.ahead]);
      expect(receipt['restoreCheck']).toMatchObject({ attempted: true, passed: true, bundle: noRemoteFile, prerequisitesRequired: false, prerequisiteHistorySupplied: false, statement: NO_PREREQUISITE_STATEMENT });
    },
    T,
  );

  it(
    'a backup folder whose path became a link after the approval is refused, and nothing is written where the link points',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const elsewhere = join(w.base, 'elsewhere');
      mkdirSync(elsewhere);
      symlinkSync(elsewhere, w.dest, 'junction');
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code).toBe(2);
      expect(text(r)).toContain('no longer resolves to the folder that was approved');
      expect(readdirSync(elsewhere)).toEqual([]);
      expect(stateOf(w, id)).toBe('approved');
    },
    T,
  );

  it(
    'a reservation that is not the file at the approved path gets no byte of the bundle, is left in place and named, and the card is recorded failed',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const aheadFile = bundleNameFor(0, w.ahead);
      const moved: BackupFiles = { ...w.files, isHeldAt: (handle, path) => (path.endsWith(aheadFile) ? false : w.files.isHeldAt(handle, path)) };
      const r = inboxRun(w, 'carry-out', { id }, { backupFiles: moved });
      expect(r.code).toBe(2);
      expect(stateOf(w, id)).toBe('failed');
      expect(text(r)).toContain('no longer resolves to the approved folder');
      expect(readFileSync(join(w.dest, aheadFile)).length).toBe(0);
      expect(text(r)).toContain(`LEFT BEHIND (reservation): ${join(w.dest, aheadFile)}`);
      const receipt = receiptOf(w);
      expect(receipt['counts']).toMatchObject({ bundlesPlanned: 2, bundlesVerified: 1, checkoutsFailed: 1, itemsLeftBehind: 1 });
      expect((receipt['leftBehind'] as { kind: string; path: string }[]).map((l) => [l.kind, l.path])).toEqual([['reservation', join(w.dest, aheadFile)]]);
      expect(auditDetail(w, id, 'execution-failed')).toContain('items left behind: 1');
    },
    T,
  );

  it(
    'copies a detached HEAD, a tag-only commit and the newest stash entry, each with the refs that hold them (criterion 12)',
    () => {
      const w = world();
      const root = join(w.base, 'selection');
      mkdirSync(root);
      const detached = join(root, 'a-detached');
      cloneOf(w.origin, detached);
      g(detached, 'checkout', '-q', '--detach');
      commitFile(detached, 'd.txt', 'd\n', 'on a detached head');
      const tagged = join(root, 'b-tagged');
      cloneOf(w.origin, tagged);
      commitFile(tagged, 't.txt', 't\n', 'kept only by a tag');
      g(tagged, 'tag', 'keep');
      g(tagged, 'reset', '-q', '--hard', 'HEAD~1');
      const stashed = join(root, 'c-stashed');
      cloneOf(w.origin, stashed);
      writeFileSync(join(stashed, 'readme.txt'), 'stashed\n');
      g(stashed, 'stash', '-q');
      const id = scanned(w, { root });
      approve(w, id);
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code, text(r)).toBe(0);
      const heads = (dir: string, i: number): string => g(dir, 'bundle', 'list-heads', join(w.dest, bundleNameFor(i, dir)));
      expect(heads(detached, 0)).toMatch(/ HEAD\s*$/m);
      expect(heads(tagged, 1)).toContain('refs/tags/keep');
      expect(heads(stashed, 2)).toContain('refs/stash');
      const receipt = receiptOf(w);
      expect(receipt['counts']).toMatchObject({ commitsCopied: 4, bundlesVerified: 3 });
      // THE DETACHED HEAD'S BUNDLE RESTORED: its HEAD was fetched and holds the newest commit.
      expect(receipt['restoreCheck']).toMatchObject({ passed: true, bundle: bundleNameFor(0, detached), prerequisitesRequired: true, prerequisiteHistorySupplied: true });
    },
    T,
  );

  it(
    'restores a copy that needs the remote-tracking history only with it, and one that needs none without it, whatever the remotes configured (criterion 16)',
    () => {
      const cases = [
        { name: 'needs-history', required: true },
        { name: 'no-remote', required: false },
        { name: 'refs-kept-remote-removed', required: true },
        { name: 'remote-without-refs', required: false },
      ] as const;
      for (const k of cases) {
        const w = world();
        const root = join(w.base, `solo-${k.name}`);
        mkdirSync(root);
        const dir = join(root, 'only');
        if (k.name === 'needs-history' || k.name === 'refs-kept-remote-removed') {
          cloneOf(w.origin, dir);
          commitFile(dir, 'x.txt', 'x\n', 'x');
          if (k.name === 'refs-kept-remote-removed') g(dir, 'config', '--remove-section', 'remote.origin');
        } else {
          gitAt('init', '-q', '-b', 'main', dir);
          commitFile(dir, 'x.txt', 'x\n', 'x');
          if (k.name === 'remote-without-refs') g(dir, 'remote', 'add', 'origin', urlOf(w.origin));
        }
        const out = join(w.base, `out-${k.name}`);
        const id = scanned(w, { root, out });
        const entry = readReport(join(out, 'report.json')).checkouts[0];
        expect([k.name, entry?.remotes, (entry?.remoteTrackingRefs ?? 0) > 0]).toEqual([k.name, k.name === 'remote-without-refs' || k.name === 'needs-history' ? 1 : 0, k.required]);
        approve(w, id);
        const callsBefore = w.calls.length;
        const r = inboxRun(w, 'carry-out', { id });
        expect([k.name, r.code], text(r)).toEqual([k.name, 0]);
        expect(receiptOf(w)['restoreCheck']).toMatchObject({
          passed: true,
          prerequisitesRequired: k.required,
          prerequisiteHistorySupplied: k.required,
          restoresOnlyWithThatHistory: k.required,
          statement: k.required ? PREREQUISITE_STATEMENT : NO_PREREQUISITE_STATEMENT,
        });
        // THE HISTORY BUNDLE is `bundle create <file> --remotes`; the copy itself also names `--not --remotes`.
        const history = w.calls.slice(callsBefore).filter((c) => c.args.includes('bundle') && c.args.includes('create') && c.args.includes('--remotes') && !c.args.includes('--not'));
        expect([k.name, history.length]).toEqual([k.name, k.required ? 1 : 0]);
      }
    },
    4 * T,
  );

  it(
    'a checkout that became a partial clone after the approval is not read: no bundle git call runs in it, and the card is recorded failed (criterion 14)',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      g(w.ahead, 'config', 'remote.origin.promisor', '1');
      const before = w.calls.length;
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code).toBe(2);
      expect(stateOf(w, id)).toBe('failed');
      expect(text(r)).toContain('partial clone');
      // S1 RUNS BEFORE ANY GIT CALL: none at all is made in that checkout.
      const inAhead = w.calls.slice(before).filter((c) => c.args.includes(w.ahead)).map((c) => c.args[c.args.indexOf(w.ahead) + 1]);
      expect(inAhead).toEqual([]);
      expect(existsSync(join(w.dest, bundleNameFor(0, w.ahead)))).toBe(false);
    },
    T,
  );

  it(
    'S1, ECC-01, ECC-02: a checkout that gained an include or a replacement ref after the approval is not read: no git call runs in it, and nothing it names is followed',
    () => {
      for (const change of ['include', 'replace'] as const) {
        const w = world();
        const id = scanned(w);
        approve(w, id);
        if (change === 'include') g(w.ahead, 'config', 'include.path', ` //${UNC}/share/extra.config `);
        else {
          const tip = g(w.ahead, 'rev-parse', 'HEAD').trim();
          const parent = g(w.ahead, 'rev-parse', 'HEAD~1').trim();
          mkdirSync(join(w.ahead, '.git', 'refs', 'replace'), { recursive: true });
          writeFileSync(join(w.ahead, '.git', 'refs', 'replace', tip), `${parent}\n`);
        }
        const before = w.calls.length;
        const { r, seen } = watchedCarryOut(w, id);
        expect([change, r.code]).toEqual([change, 2]);
        expect(stateOf(w, id)).toBe('failed');
        expect(text(r)).toContain(`unsupported arrangement (${change === 'include' ? 'include' : 'replace-ref'})`);
        const inAhead = w.calls.slice(before).filter((c) => c.args.includes(w.ahead));
        expect([change, inAhead]).toEqual([change, []]);
        expect(touched(seen, UNC)).toBe(false);
        expect(existsSync(join(w.dest, bundleNameFor(0, w.ahead)))).toBe(false);
      }
    },
    2 * T,
  );

  it('reads a bundle header: its tips, refs and prerequisites, and nothing that is not a whole header', () => {
    const a = 'a'.repeat(40);
    const b = 'b'.repeat(40);
    expect(bundleHeaderOf(`# v2 git bundle\n-${b} first\n${a} refs/heads/main\n${a} HEAD\n\nPACK`)).toEqual({ heads: [a], prerequisites: [b], refs: ['refs/heads/main', 'HEAD'] });
    expect(bundleHeaderOf(`# v3 git bundle\n@object-format=sha1\n${a} refs/heads/main\n\nPACK`)).toEqual({ heads: [a], prerequisites: [], refs: ['refs/heads/main'] });
    expect(bundleHeaderOf(`# v2 git bundle\n${a} refs/heads/main\n`)).toBeNull();
    expect(bundleHeaderOf(`# v2 git bundle\nnot-an-id refs/heads/main\n\n`)).toBeNull();
    expect(bundleHeaderOf('something else\n\n')).toBeNull();
    expect(bundleHeaderOf(null)).toBeNull();
  });

  it(
    'checks a bundle with more tips and prerequisites than one command line holds, in batches, with the same answer',
    () => {
      const w = world();
      const base = g(w.ahead, 'rev-parse', 'HEAD~2').trim();
      const tip = g(w.ahead, 'rev-parse', 'HEAD').trim();
      const single = commitsHeld(w.sys, w.ahead, [tip], [base]);
      if (!single.ok) throw new Error(single.problem);
      const many = commitsHeld(w.sys, w.ahead, Array.from({ length: MAX_BUNDLE_REFS }, () => tip), Array.from({ length: 2 * REV_LIST_BATCH + 1 }, () => base));
      if (!many.ok) throw new Error(many.problem);
      expect(many.sha256).toBe(single.sha256);
      const revLists = w.calls.filter((c) => c.args.includes('rev-list'));
      expect(revLists.length).toBeGreaterThan(2);
      for (const c of revLists) expect(c.args.filter((a) => /^[0-9a-f]{40,64}$/.test(a)).length).toBeLessThanOrEqual(REV_LIST_BATCH + 1);
    },
    T,
  );

  it('holds a reserved file by its handle: it is the file at its path, and not any other file', () => {
    const w = world();
    const a = join(w.base, 'held.bundle');
    const handle = nodeBackupFiles.reserve(a);
    if (handle === null) throw new Error('no reservation');
    try {
      expect(nodeBackupFiles.reserve(a)).toBeNull();
      expect(nodeBackupFiles.isHeldAt(handle, a)).toBe(true);
      writeFileSync(join(w.base, 'other.bundle'), 'x');
      expect(nodeBackupFiles.isHeldAt(handle, join(w.base, 'other.bundle'))).toBe(false);
      writeFileSync(join(w.base, 'source.bin'), Buffer.from([0, 1, 2, 255]));
      expect(nodeBackupFiles.copyInto(handle, join(w.base, 'source.bin'))).toBe(true);
    } finally {
      nodeBackupFiles.release(handle);
    }
    expect([...readFileSync(a)]).toEqual([0, 1, 2, 255]);
  }, T);

  it(
    'a bundle whose restored copy does not hold the newest commit on no remote records the card failed, and the scratch folder is still removed',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      // THE RESTORED COPY ANSWERS THAT IT HOLDS NOTHING: the containment query, through the seam, finds no ref.
      const sys: System = {
        ...w.sys,
        exec: (cmd, args, options) => {
          const r = w.sys.exec(cmd, args, options);
          return args.includes('--contains') ? { ...r, stdout: '' } : r;
        },
      };
      const r = inbox({ sys, root: w.gov } as CommandContext, { id }, ['carry-out'], deps(w));
      expect(r.code).toBe(2);
      expect(stateOf(w, id)).toBe('failed');
      const receipt = receiptOf(w);
      expect(receipt['restoreCheck']).toMatchObject({ attempted: true, passed: false, scratchRemoved: true, statement: null });
      expect((receipt['counts'] as Record<string, number>)['bundlesVerified']).toBe(2);
      expect(w.scratch.length).toBe(1);
      expect(existsSync(w.scratch[0] as string)).toBe(false);
    },
    T,
  );

  it(
    'SEC-02: a report that keeps the right count and fingerprint but names an older, published commit as the newest is not copied, and the restore check looks for the newest commit git names now',
    () => {
      const w = world();
      expect(rbt(w.ctx, ['backup-check', '--root', w.root, '--out', w.out, '--dest', w.dest, '--card', w.cardFile], { identity, files: w.files }).code).toBe(0);
      const real = readReport(join(w.out, 'report.json'));
      // `a-ahead` holds two commits on no remote; its first commit, `HEAD~2`, is on the remote. The report keeps
      // the count and the fingerprint, and puts that published commit in as the newest.
      const published = g(w.ahead, 'rev-parse', 'HEAD~2').trim();
      const aheadPath = real.checkouts.find((c) => c.path.endsWith('a-ahead'))?.path;
      expect(aheadPath).toBeDefined();
      const wrong: BackupReport = { ...real, checkouts: real.checkouts.map((c) => (c.path === aheadPath ? { ...c, newestCommitOnNoRemote: published } : c)) };
      const id = created(w, cardFrom(w, wrong, 'older-newest'));
      approve(w, id);
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code).toBe(2);
      expect(stateOf(w, id)).toBe('failed');
      const receipt = receiptOf(w);
      // THAT CHECKOUT IS NOT COPIED, with the fixed reason; the other one still is.
      expect((receipt['failed'] as { checkout: string; reason: string }[]).map((f) => [f.checkout, f.reason])).toEqual([[aheadPath, newestNotApproved]]);
      expect((receipt['bundles'] as { checkout: string }[]).map((b) => b.checkout)).not.toContain(aheadPath);
      expect(existsSync(join(w.dest, bundleNameFor(0, aheadPath as string)))).toBe(false);
      expect((receipt['counts'] as Record<string, number>)['bundlesVerified']).toBe(1);
      // THE RESTORE CHECK RAN ON THE BUNDLE THAT WAS WRITTEN, for the newest commit git names now in it.
      expect(receipt['restoreCheck']).toMatchObject({ attempted: true, passed: true, newestCommitOnNoRemote: g(w.noRemote, 'rev-parse', 'HEAD').trim() });
      expect((receipt['restoreCheck'] as { newestCommitOnNoRemote: string }).newestCommitOnNoRemote).not.toBe(published);
    },
    T,
  );

  it(
    'a scratch folder that cannot be listed is never taken as empty: the restore check fails (criterion 13)',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const files: BackupFiles = { ...w.files, listDir: (p) => (w.scratch.includes(p) ? null : w.files.listDir(p)) };
      const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
      expect(r.code).toBe(2);
      expect(stateOf(w, id)).toBe('failed');
      expect(receiptOf(w)['restoreCheck']).toMatchObject({ attempted: true, passed: false, scratchRemoved: true });
      expect(text(r)).toContain('could not be listed');
    },
    T,
  );
});

describe('inbox carry-out: clean-up is fail-closed and disclosed (criterion 17)', () => {
  it(
    'an empty reservation it cannot take back is named by path in the output and the receipt, and counted in the outcome',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const sys: System = {
        ...w.sys,
        exec: (cmd, args, options) =>
          args.includes('bundle') && args.includes('create') && args.includes(w.ahead) && args.includes('--not') ? { code: 1, stdout: '', stderr: 'injected failure' } : w.sys.exec(cmd, args, options),
      };
      const files: BackupFiles = {
        ...w.files,
        discard: (h) => {
          w.files.release(h);
          return { gone: false, holding: null };
        },
      };
      const r = inbox({ sys, root: w.gov } as CommandContext, { id }, ['carry-out'], { ...deps(w), backupFiles: files });
      expect(r.code).toBe(2);
      expect(stateOf(w, id)).toBe('failed');
      const path = join(w.dest, bundleNameFor(0, w.ahead));
      expect(text(r)).toContain(`LEFT BEHIND (reservation): ${path}`);
      expect(readFileSync(path).length).toBe(0);
      const receipt = receiptOf(w);
      expect((receipt['leftBehind'] as { kind: string; path: string }[]).map((l) => [l.kind, l.path])).toEqual([['reservation', path]]);
      expect((receipt['counts'] as Record<string, number>)['itemsLeftBehind']).toBe(1);
      const detail = auditDetail(w, id, 'execution-failed');
      expect(detail).toContain('items left behind: 1');
      expect(norm(detail)).not.toContain(norm(w.dest));
    },
    T,
  );

  it(
    'S4, ECC-05: a bundle copy that fails, hashed or not, leaves its reservation in the ledger: named in the output and the receipt, and counted',
    () => {
      for (const hashed of [true, false]) {
        const w = world();
        const id = scanned(w);
        approve(w, id);
        const path = join(w.dest, bundleNameFor(0, w.ahead));
        const files: BackupFiles = {
          ...w.files,
          copyInto: (h, from) => (from.endsWith(bundleNameFor(0, w.ahead)) ? false : w.files.copyInto(h, from)),
          sha256Of: (p) => (!hashed && p === path ? null : w.files.sha256Of(p)),
        };
        const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
        expect([hashed, r.code]).toEqual([hashed, 2]);
        expect(stateOf(w, id)).toBe('failed');
        expect(existsSync(path)).toBe(true);
        expect(text(r)).toContain(`LEFT BEHIND (reservation): ${path}`);
        const receipt = receiptOf(w);
        expect((receipt['leftBehind'] as { kind: string; path: string }[]).map((l) => [l.kind, l.path])).toEqual([['reservation', path]]);
        expect(receipt['counts']).toMatchObject({ bundlesPlanned: 2, bundlesVerified: 1, checkoutsFailed: 1, itemsLeftBehind: 1 });
        // NOTHING IN THE BACKUP FOLDER IS UNACCOUNTED FOR: the bundle file is listed as created, not fully
        // written, not verified and copying nothing (F08), hashed or not, and named as left behind.
        const bundles = receipt['bundles'] as { file: string; sha256: string | null; fullyWritten: boolean; verified: boolean; commitsCopied: number; commitsSelected: number }[];
        expect(bundles.filter((b) => b.file === bundleNameFor(0, w.ahead)).map((b) => [b.fullyWritten, b.verified, b.commitsCopied, b.commitsSelected, b.sha256 === null])).toEqual([[false, false, 0, 2, !hashed]]);
        expect(receipt['counts']).toMatchObject({ commitsCopied: 1, bundlesCreated: 2, bundlesFullyWritten: 1 });
        expect(auditDetail(w, id, 'execution-failed')).toContain('items left behind: 1');
      }
    },
    2 * T,
  );

  it(
    'S4, ECC-06: a left-behind path longer than 600 characters is shown whole in the command output and the receipt',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      // A STAGING FOLDER MADE BUT NOT SHOWN TO BE THIS COMMAND'S OWN, at a path far past any display limit.
      const long = join(tmpdir(), `projectos-rbt-stage-${'x'.repeat(700)}`);
      const files: BackupFiles = { ...w.files, makeStagingDir: () => ({ ok: false, unproven: long }) };
      const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
      expect(r.code).toBe(2);
      expect(long.length).toBeGreaterThan(700);
      const line = r.lines.find((l) => l.includes('LEFT BEHIND (staging-folder):'));
      expect(line).toBeDefined();
      expect(line).toContain(`LEFT BEHIND (staging-folder): ${long} (`);
      const receipt = receiptOf(w);
      expect((receipt['leftBehind'] as { kind: string; path: string }[]).filter((l) => l.kind === 'staging-folder').map((l) => l.path)).toEqual([long, long]);
      // The empty reservations were taken back: nothing else is left.
      expect(readdirSync(w.dest)).toEqual([RECEIPT_FILE]);
    },
    T,
  );

  it(
    'a staging folder it cannot remove is named by path in the output and the receipt, and counted in the outcome',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const stuck: string[] = [];
      const files: BackupFiles = {
        ...w.files,
        removeMadeTree: (f: MadeFolder) => {
          if (f.path.includes('projectos-rbt-stage-')) {
            stuck.push(f.path);
            return false;
          }
          return w.files.removeMadeTree(f);
        },
      };
      try {
        const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
        expect(stuck.length).toBe(2);
        for (const p of stuck) expect(text(r)).toContain(`LEFT BEHIND (staging-folder): ${p}`);
        const receipt = receiptOf(w);
        expect((receipt['leftBehind'] as { kind: string; path: string }[]).map((l) => [l.kind, l.path])).toEqual(stuck.map((p) => ['staging-folder', p]));
        expect((receipt['counts'] as Record<string, number>)['itemsLeftBehind']).toBe(2);
        expect(auditDetail(w, id, 'executed')).toContain('items left behind: 2');
      } finally {
        for (const p of stuck) rmSync(p, { recursive: true, force: true });
      }
    },
    T,
  );

  it(
    'a scratch folder it cannot remove is named by path, fails the restore check, and is counted in the outcome',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const stuck: string[] = [];
      const files: BackupFiles = {
        ...w.files,
        removeMadeTree: (f: MadeFolder) => {
          if (f.path.includes('projectos-rbt-restore-')) {
            stuck.push(f.path);
            return false;
          }
          return w.files.removeMadeTree(f);
        },
      };
      try {
        const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
        expect(r.code).toBe(2);
        expect(stateOf(w, id)).toBe('failed');
        expect(stuck.length).toBe(1);
        expect(text(r)).toContain(`LEFT BEHIND (scratch-folder): ${stuck[0]}`);
        const receipt = receiptOf(w);
        expect(receipt['restoreCheck']).toMatchObject({ passed: false, scratchRemoved: false });
        expect((receipt['leftBehind'] as { kind: string }[]).map((l) => l.kind)).toEqual(['scratch-folder']);
        expect(auditDetail(w, id, 'execution-failed')).toContain('items left behind: 1');
      } finally {
        for (const p of stuck) rmSync(p, { recursive: true, force: true });
      }
    },
    T,
  );

  it(
    'a claim it cannot release after the outcome is recorded is named by path in the output, and the command exits non-zero',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const claim = claimPathOf(w.gov, 'rbt', id);
      const sys: System = { ...w.sys, removeFile: (p) => (p === claim ? false : w.sys.removeFile(p)) };
      const r = inbox({ sys, root: w.gov } as CommandContext, { id }, ['carry-out'], deps(w));
      expect(r.code).toBe(2);
      expect(stateOf(w, id)).toBe('done');
      expect(text(r)).toContain(`DONE ${id}`);
      expect(text(r)).toContain(`LEFT BEHIND (claim): ${claim}`);
      expect(existsSync(claim)).toBe(true);
    },
    T,
  );

  it(
    'an unexpected error part way is disclosed: the claim is released, or named by path when it cannot be, and the command exits non-zero',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const claim = claimPathOf(w.gov, 'rbt', id);
      // THE ERROR COMES AFTER THE CLAIM IS HELD: the first bundle's reservation throws. (The claim is itself
      // a held reservation, SEC-06, so only a bundle's throws.)
      const throwing: BackupFiles = {
        ...w.files,
        reserve: (p) => {
          if (p.endsWith('.bundle')) throw new Error('injected read failure');
          return w.files.reserve(p);
        },
      };
      // The claim cannot be removed: it is named by path.
      const stuck: System = { ...w.sys, removeFile: (p) => (p === claim ? false : w.sys.removeFile(p)) };
      const first = inbox({ sys: stuck, root: w.gov } as CommandContext, { id }, ['carry-out'], { ...deps(w), backupFiles: throwing });
      expect(first.code).toBe(2);
      expect(text(first)).toContain(`STOPPED ${id}`);
      expect(text(first)).toContain('injected read failure');
      expect(text(first)).toContain(`LEFT BEHIND (claim): ${claim}`);
      expect(existsSync(claim)).toBe(true);
      rmSync(claim);
      // The claim can be removed: it is, and no LEFT BEHIND line is printed for it.
      const second = inbox({ sys: w.sys, root: w.gov } as CommandContext, { id }, ['carry-out'], { ...deps(w), backupFiles: throwing });
      expect(second.code).toBe(2);
      expect(text(second)).toContain(`STOPPED ${id}`);
      expect(text(second)).not.toContain('LEFT BEHIND (claim)');
      expect(existsSync(claim)).toBe(false);
    },
    T,
  );
});

describe('inbox carry-out: the limits backup-check and carry-out share, at their boundaries (criterion 15)', () => {
  it(
    'a report at exactly the checkout limit is written and carried out; one past it is incomplete and gets no card; carry-out refuses a report above its limit',
    () => {
      const w = world();
      const five: BackupLimits = { ...BACKUP_LIMITS, maxCheckouts: 5 };
      const four: BackupLimits = { ...BACKUP_LIMITS, maxCheckouts: 4 };
      const id = scanned(w, { limits: five });
      approve(w, id);
      const over = inboxRun(w, 'carry-out', { id }, { backupLimits: four });
      expect(over.code).toBe(2);
      expect(text(over)).toContain('more than 4 checkouts (maxCheckouts)');
      expect(existsSync(w.dest)).toBe(false);
      expect(stateOf(w, id)).toBe('approved');
      const atLimit = inboxRun(w, 'carry-out', { id }, { backupLimits: five });
      expect(atLimit.code, text(atLimit)).toBe(0);

      const out2 = join(w.base, 'out-four');
      const card2 = join(w.base, 'card-four.json');
      const r = rbt(w.ctx, ['backup-check', '--root', w.root, '--out', out2, '--card', card2, '--dest', join(w.base, 'dest-four')], { identity, files: w.files, limits: four });
      expect(r.code).toBe(2);
      expect(text(r)).toContain('maxCheckouts (4)');
      expect(existsSync(card2)).toBe(false);
      expect(readReport(join(out2, 'report.json')).totals).toMatchObject({ checkouts: 4, complete: false, scanLimitsReached: 1 });
    },
    T,
  );

  it(
    'a report of exactly the byte limit is written and carried out; one byte over is refused by both',
    () => {
      const w = world();
      const probe = join(w.base, 'out-probe');
      const big: BackupLimits = { ...BACKUP_LIMITS, maxReportBytes: 1_000_000 };
      expect(rbt(w.ctx, ['backup-check', '--root', w.root, '--out', probe, '--card', join(w.base, 'card-probe.json'), '--dest', w.dest], { identity, files: w.files, limits: big }).code).toBe(0);
      const size = readFileSync(join(probe, 'report.json')).length;
      // THE LIMIT IS WRITTEN INTO THE REPORT: choose one whose own digits make the report exactly that long.
      let exact = 0;
      for (let digits = 1; digits <= 8; digits += 1) {
        const candidate = size - String(big.maxReportBytes).length + digits;
        if (String(candidate).length === digits) exact = candidate;
      }
      expect(exact).toBeGreaterThan(0);
      const atLimit: BackupLimits = { ...BACKUP_LIMITS, maxReportBytes: exact };
      const under: BackupLimits = { ...BACKUP_LIMITS, maxReportBytes: exact - 1 };
      expect(String(exact - 1).length).toBe(String(exact).length);

      const tooBig = rbt(w.ctx, ['backup-check', '--root', w.root, '--out', join(w.base, 'out-under'), '--card', join(w.base, 'card-under.json'), '--dest', w.dest], { identity, files: w.files, limits: under });
      expect(tooBig.code).toBe(2);
      expect(text(tooBig)).toContain('maxReportBytes');
      expect(existsSync(join(w.base, 'out-under'))).toBe(false);

      const out = join(w.base, 'out-exact');
      const id = scanned(w, { out, card: join(w.base, 'card-exact.json'), limits: atLimit });
      expect(readFileSync(join(out, 'report.json')).length).toBe(exact);
      approve(w, id);
      const refusedBig = inboxRun(w, 'carry-out', { id }, { backupLimits: under });
      expect(refusedBig.code).toBe(2);
      expect(text(refusedBig)).toContain('maxReportBytes');
      expect(existsSync(w.dest)).toBe(false);
      const done = inboxRun(w, 'carry-out', { id }, { backupLimits: atLimit });
      expect(done.code, text(done)).toBe(0);
    },
    T,
  );
});

describe('inbox carry-out refuses, and writes nothing to the backup folder', () => {
  it(
    'a card of another kind',
    () => {
      const w = world();
      const file = join(w.base, 'message.json');
      writeFileSync(
        file,
        JSON.stringify({
          project: 'projectos',
          employee: 'projectos-steward',
          category: 'internal',
          kind: 'action',
          what: 'Restart the signed-out work seat.',
          why: 'Work is paused until it is signed in again.',
          cost: { amountPence: 0, display: '£0' },
          risk: 'low',
          reversible: true,
          exactPayload: { type: 'action', summary: 'Sign in the seat again.', details: { reportPath: join(w.base, 'arbitrary-kind', 'report.json'), reportSha256: 'y', destination: w.dest } },
          sourceRef: { evidenceRefs: ['seat-1'] },
        }),
      );
      const id = created(w, file);
      approve(w, id);
      const { r, seen } = watchedCarryOut(w, id);
      expect(r.code).toBe(2);
      expect(text(r)).toContain('backup-copy cards only');
      expect(existsSync(w.dest)).toBe(false);
      expect(stateOf(w, id)).toBe('approved');
      expect(touched(seen, 'arbitrary-kind')).toBe(false);
    },
    T,
  );

  it(
    'a card that is not approved, an expired card and a card of another tenant, each naming an arbitrary report path, cause no access to that path (criterion 10)',
    () => {
      const w = world();
      expect(rbt(w.ctx, ['backup-check', '--root', w.root, '--out', w.out, '--dest', w.dest, '--card', w.cardFile], { identity, files: w.files }).code).toBe(0);
      const real = readReport(join(w.out, 'report.json'));

      const waiting = created(w, cardFrom(w, real, 'waiting', join(w.base, 'arbitrary-waiting', 'report.json')));
      const notApproved = watchedCarryOut(w, waiting);
      expect(notApproved.r.code).toBe(2);
      expect(text(notApproved.r)).toContain('only approved cards can be carried out');
      expect(touched(notApproved.seen, 'arbitrary-waiting')).toBe(false);

      const expiring = created(w, cardFrom(w, real, 'expired', join(w.base, 'arbitrary-expired', 'report.json')));
      approve(w, expiring);
      w.clock.ms += 8 * 24 * 3_600_000;
      const expired = watchedCarryOut(w, expiring);
      expect(expired.r.code).toBe(2);
      expect(text(expired.r)).toContain('expired');
      expect(stateOf(w, expiring)).toBe('expired');
      expect(touched(expired.seen, 'arbitrary-expired')).toBe(false);
      w.clock.ms -= 8 * 24 * 3_600_000;

      const otherTenant = () => ({ tenant: 'rbt-other', project: 'projectos' });
      const theirs = created(w, cardFrom(w, real, 'tenant', join(w.base, 'arbitrary-tenant', 'report.json')), { identity: otherTenant });
      approve(w, theirs, { identity: otherTenant });
      const crossed = watchedCarryOut(w, theirs);
      expect(crossed.r.code).toBe(2);
      expect(touched(crossed.seen, 'arbitrary-tenant')).toBe(false);
      expect(stateOf(w, theirs, 'rbt-other')).toBe('approved');

      expect(existsSync(w.dest)).toBe(false);
    },
    T,
  );

  it(
    'a card whose report path or backup folder is a network or device path, or whose report names a checkout on one, is refused before that path is used (criterion 11)',
    () => {
      const w = world();
      expect(rbt(w.ctx, ['backup-check', '--root', w.root, '--out', w.out, '--dest', w.dest, '--card', w.cardFile], { identity, files: w.files }).code).toBe(0);
      const real = readReport(join(w.out, 'report.json'));
      const badReportPaths = [`\\\\${UNC}\\share\\report.json`, `//${UNC}/share/report.json`, WIN ? `C:\\${UNC}-dev\\NUL` : `/dev/${UNC}-dev`, ...DEVICE_PATHS.map((d) => `${d}\\report.json`)];
      badReportPaths.forEach((bad, i) => {
        const id = created(w, cardFrom(w, real, `report-${i}`, bad));
        approve(w, id);
        const { r, seen } = watchedCarryOut(w, id);
        expect([bad, r.code]).toEqual([bad, 2]);
        expect(text(r)).toContain('is refused');
        expect(touched(seen, UNC)).toBe(false);
      });

      const netDest = created(w, cardFrom(w, { ...real, destination: `\\\\${UNC}\\share\\backups` }, 'dest'));
      approve(w, netDest);
      const d = watchedCarryOut(w, netDest);
      expect(d.r.code).toBe(2);
      expect(text(d.r)).toContain('backup folder the card names is refused');
      expect(touched(d.seen, UNC)).toBe(false);

      const netCheckout = created(w, cardFrom(w, { ...real, checkouts: real.checkouts.map((c, i) => (i === 0 ? { ...c, path: `\\\\${UNC}\\share\\client` } : c)) }, 'checkout'));
      approve(w, netCheckout);
      const c = watchedCarryOut(w, netCheckout);
      expect(c.r.code).toBe(2);
      expect(text(c.r)).toContain('checkout path that is refused');
      expect(touched(c.seen, UNC)).toBe(false);

      // R10-01: A DEVICE NAME WITH SPACES BEFORE AN EXTENSION, OR A TRAILING DOT OR SPACE, as the backup folder
      // and as a checkout in the report, is refused the same way (Windows only: these names are its devices).
      DEVICE_PATHS.forEach((bad, i) => {
        const devDest = created(w, cardFrom(w, { ...real, destination: `${bad}\\backups` }, `dev-dest-${i}`));
        approve(w, devDest);
        const dd = watchedCarryOut(w, devDest);
        expect([bad, dd.r.code]).toEqual([bad, 2]);
        expect(text(dd.r)).toContain('backup folder the card names is refused');
        expect(touched(dd.seen, UNC)).toBe(false);

        const devCheckout = created(w, cardFrom(w, { ...real, checkouts: real.checkouts.map((x, j) => (j === 0 ? { ...x, path: `${bad}\\client` } : x)) }, `dev-checkout-${i}`));
        approve(w, devCheckout);
        const dc = watchedCarryOut(w, devCheckout);
        expect([bad, dc.r.code]).toEqual([bad, 2]);
        expect(text(dc.r)).toContain('checkout path that is refused');
        expect(touched(dc.seen, UNC)).toBe(false);
      });
      expect(existsSync(w.dest)).toBe(false);
    },
    T,
  );

  it(
    'a report path that is not a plain file',
    () => {
      const w = world();
      expect(rbt(w.ctx, ['backup-check', '--root', w.root, '--out', w.out, '--dest', w.dest, '--card', w.cardFile], { identity, files: w.files }).code).toBe(0);
      const id = created(w, cardFrom(w, readReport(join(w.out, 'report.json')), 'folder', w.out));
      approve(w, id);
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code).toBe(2);
      expect(text(r)).toContain('not a plain file');
      expect(existsSync(w.dest)).toBe(false);
    },
    T,
  );

  it(
    'a card that is not approved',
    () => {
      const w = world();
      const id = scanned(w);
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code).toBe(2);
      expect(text(r)).toContain('only approved cards can be carried out');
      expect(existsSync(w.dest)).toBe(false);
      expect(existsSync(claimPathOf(w.gov, 'rbt', id))).toBe(false);
    },
    T,
  );

  it(
    'an expired card',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      w.clock.ms += 8 * 24 * 3_600_000;
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code).toBe(2);
      expect(text(r)).toContain('expired');
      expect(existsSync(w.dest)).toBe(false);
      expect(stateOf(w, id)).toBe('expired');
    },
    T,
  );

  it(
    'a report whose sha-256 differs from the card',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      writeFileSync(join(w.out, 'report.json'), `${readFileSync(join(w.out, 'report.json'), 'utf8')}\n`);
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code).toBe(2);
      expect(text(r)).toContain('sha-256 differs');
      expect(existsSync(w.dest)).toBe(false);
      expect(stateOf(w, id)).toBe('approved');
      // NOTHING IS WRITTEN BEFORE THE REPORT IS VERIFIED, the claim included (criterion 10).
      expect(existsSync(claimPathOf(w.gov, 'rbt', id))).toBe(false);
    },
    T,
  );

  it(
    'a destination file that already exists, which is left exactly as it was',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      mkdirSync(w.dest);
      writeFileSync(join(w.dest, RECEIPT_FILE), 'an older receipt\n');
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code).toBe(2);
      expect(text(r)).toContain('already exists');
      expect(readdirSync(w.dest)).toEqual([RECEIPT_FILE]);
      expect(readFileSync(join(w.dest, RECEIPT_FILE), 'utf8')).toBe('an older receipt\n');
      expect(stateOf(w, id)).toBe('approved');

      rmSync(join(w.dest, RECEIPT_FILE));
      const bundle = bundleNameFor(0, w.ahead);
      writeFileSync(join(w.dest, bundle), 'something else\n');
      expect(inboxRun(w, 'carry-out', { id }).code).toBe(2);
      expect(readdirSync(w.dest)).toEqual([bundle]);
      expect(readFileSync(join(w.dest, bundle), 'utf8')).toBe('something else\n');
    },
    T,
  );

  it(
    'a card another carry-out holds: the second run is refused before anything is written and records nothing',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const claim = claimPathOf(w.gov, 'rbt', id);
      mkdirSync(join(claim, '..'), { recursive: true });
      writeFileSync(claim, 'held by another run\n');
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code).toBe(2);
      expect(text(r)).toContain('another carry-out');
      expect(existsSync(w.dest)).toBe(false);
      expect(stateOf(w, id)).toBe('approved');
      expect(readFileSync(claim, 'utf8')).toBe('held by another run\n');

      rmSync(claim);
      const again = inboxRun(w, 'carry-out', { id });
      expect(again.code, text(again)).toBe(0);
      expect(stateOf(w, id)).toBe('done');
      expect(existsSync(claim)).toBe(false);
    },
    T,
  );

  it(
    'SEC-06: the claim and every folder made for it are in the ledger as they are made; a failure part way is disclosed by path, never taken for another run',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const claim = claimPathOf(w.gov, 'rbt', id);
      const claimFolder = join(claim, '..');
      const carryOutFolder = join(claimFolder, '..');
      expect(existsSync(carryOutFolder)).toBe(false);

      // 1. THE CLAIM'S FOLDERS ARE MADE ONLY IN PART, and the folder made cannot be taken back: it is named.
      const partly: BackupFiles = {
        ...w.files,
        makeDirs: (p) => {
          if (norm(p) !== norm(claimFolder)) return w.files.makeDirs(p);
          const outer = w.files.makeDirs(carryOutFolder);
          return { ok: false, made: outer.made, unproven: outer.unproven };
        },
        removeMadeDir: () => false,
      };
      const first = inboxRun(w, 'carry-out', { id }, { backupFiles: partly });
      expect(first.code).toBe(2);
      expect(text(first)).toContain('could not be made');
      expect(text(first)).not.toContain('another carry-out');
      expect(text(first)).toContain(`LEFT BEHIND (folder): ${carryOutFolder}`);
      expect(existsSync(w.dest)).toBe(false);
      expect(stateOf(w, id)).toBe('approved');
      rmSync(carryOutFolder, { recursive: true, force: true });

      // 2. THE FOLDERS ARE MADE IN PART AND CAN BE TAKEN BACK: they are, and nothing is left.
      const partlyBack: BackupFiles = { ...partly, removeMadeDir: w.files.removeMadeDir };
      const second = inboxRun(w, 'carry-out', { id }, { backupFiles: partlyBack });
      expect(second.code).toBe(2);
      expect(text(second)).not.toContain('LEFT BEHIND');
      expect(existsSync(carryOutFolder)).toBe(false);

      // 3. THE CLAIM IS CREATED AND ITS TOKEN IS NOT WRITTEN WHOLE: the claim is named as left, by path, and
      // the run is refused for that reason, not as contention.
      const noToken: BackupFiles = { ...w.files, writeInto: (h, t) => (/^\S+ [0-9a-f]{32}\n$/.test(t) ? false : w.files.writeInto(h, t)) };
      const third = inboxRun(w, 'carry-out', { id }, { backupFiles: noToken });
      expect(third.code).toBe(2);
      expect(text(third)).toContain('could not be made');
      expect(text(third)).not.toContain('another carry-out');
      expect(text(third)).toContain(`LEFT BEHIND (claim): ${claim}`);
      expect(existsSync(claim)).toBe(true);
      expect(existsSync(w.dest)).toBe(false);
      expect(stateOf(w, id)).toBe('approved');

      // That claim now stands in the way, as any left claim does, until the owner removes it.
      const fourth = inboxRun(w, 'carry-out', { id });
      expect(fourth.code).toBe(2);
      expect(text(fourth)).toContain('another carry-out');
      rmSync(claim);
      const fifth = inboxRun(w, 'carry-out', { id });
      expect(fifth.code, text(fifth)).toBe(0);
      expect(stateOf(w, id)).toBe('done');
      expect(existsSync(claim)).toBe(false);
    },
    T,
  );

  it('carry-out needs --id', () => {
    const w = { ctx: { sys: nodeSystem, root: '/nowhere' } as CommandContext };
    const r = inbox(w.ctx, {}, ['carry-out'], { identity });
    expect(r.code).toBe(1);
    expect(text(r)).toContain('needs --id');
  });
});

describe('inbox carry-out: the temporary folder lies outside every checkout before any bundle is begun (R10-02, criterion 6)', () => {
  interface Asked {
    staging: number;
    scratch: number;
    bundleReservations: number;
  }
  /**
   * The world's files with the temporary folder at `temp`: staging and scratch folders are made there, and
   * every staging folder, scratch folder and bundle reservation asked for is counted.
   */
  function withTemp(w: World, temp: string, extra: Partial<BackupFiles> = {}): { files: BackupFiles; asked: Asked; madeIn: string[] } {
    const asked: Asked = { staging: 0, scratch: 0, bundleReservations: 0 };
    const madeIn: string[] = [];
    const inTemp = (prefix: string): MadeTemp => {
      let path: string;
      try {
        path = mkdtempSync(join(temp, prefix));
      } catch {
        return { ok: false, unproven: null };
      }
      madeIn.push(path);
      const id = w.files.idOf(path);
      return id === null ? { ok: false, unproven: path } : { ok: true, folder: { path, id } };
    };
    const files: BackupFiles = {
      ...w.files,
      tempRoot: () => temp,
      makeStagingDir: () => {
        asked.staging += 1;
        return inTemp('projectos-rbt-stage-');
      },
      makeScratchDir: () => {
        asked.scratch += 1;
        return inTemp('projectos-rbt-restore-');
      },
      reserve: (p) => {
        if (p.endsWith('.bundle')) asked.bundleReservations += 1;
        return w.files.reserve(p);
      },
      ...extra,
    };
    return { files, asked, madeIn };
  }

  /** A checkout outside the scanned root and outside the report: only the new check can find it. */
  function otherCheckout(w: World): string {
    const other = join(w.base, 'other');
    gitAt('init', '-q', '-b', 'main', other);
    return other;
  }

  const cases: { name: string; reason: string; setup: (w: World) => { temp: string; extra?: Partial<BackupFiles> } }[] = [
    {
      name: 'directly inside a checkout',
      reason: TEMP_INSIDE_CHECKOUT,
      setup: (w) => {
        const temp = join(otherCheckout(w), 'tmp');
        mkdirSync(temp);
        return { temp };
      },
    },
    {
      name: 'several folders below a checkout',
      reason: TEMP_INSIDE_CHECKOUT,
      setup: (w) => {
        const temp = join(otherCheckout(w), 'a', 'b', 'c', 'tmp');
        mkdirSync(temp, { recursive: true });
        return { temp };
      },
    },
    {
      name: 'below a folder holding a .git file',
      reason: TEMP_INSIDE_CHECKOUT,
      setup: (w) => {
        const wt = join(w.base, 'worktree');
        mkdirSync(join(wt, 'x', 'tmp'), { recursive: true });
        writeFileSync(join(wt, '.git'), 'gitdir: ../elsewhere/.git/worktrees/x\n');
        return { temp: join(wt, 'x', 'tmp') };
      },
    },
    {
      name: 'below a folder holding .GIT',
      reason: TEMP_INSIDE_CHECKOUT,
      setup: (w) => {
        const upper = join(w.base, 'upper');
        mkdirSync(join(upper, '.GIT'), { recursive: true });
        mkdirSync(join(upper, 'tmp'));
        return { temp: join(upper, 'tmp') };
      },
    },
    {
      name: 'below a folder holding a .git link that leads nowhere',
      reason: TEMP_INSIDE_CHECKOUT,
      setup: (w) => {
        const dangling = join(w.base, 'dangling');
        mkdirSync(join(dangling, 'tmp'), { recursive: true });
        try {
          symlinkSync(join(w.base, 'nowhere'), join(dangling, '.git'), 'junction');
          return { temp: join(dangling, 'tmp') };
        } catch {
          // WHERE NO LINK CAN BE MADE HERE, the listing the check reads shows one, through the files seam.
          return { temp: join(dangling, 'tmp'), extra: { listDir: (p) => (norm(p) === norm(dangling) ? ['.git', 'tmp'] : w.files.listDir(p)) } };
        }
      },
    },
    {
      name: 'reached through an existing link into a checkout',
      reason: TEMP_INSIDE_CHECKOUT,
      setup: (w) => {
        const deep = join(otherCheckout(w), 'deep');
        mkdirSync(deep);
        const link = join(w.base, 'link-in');
        symlinkSync(deep, link, 'junction');
        return { temp: link };
      },
    },
    {
      name: 'with a parent that cannot be inspected',
      reason: TEMP_UNCONFIRMED,
      setup: (w) => {
        const locked = join(w.base, 'locked');
        mkdirSync(join(locked, 'tmp'), { recursive: true });
        return { temp: join(locked, 'tmp'), extra: { listDir: (p) => (norm(p) === norm(locked) ? null : w.files.listDir(p)) } };
      },
    },
    {
      // F03: the real name of a temporary folder that exists cannot be read: where it leads is not known.
      name: 'whose real name cannot be read',
      reason: TEMP_UNCONFIRMED,
      setup: (w) => {
        const temp = join(w.base, 'unresolved-tmp');
        mkdirSync(temp);
        return { temp, extra: { realPath: (p) => (norm(p) === norm(temp) ? null : w.files.realPath(p)) } };
      },
    },
    {
      name: 'inside the backup folder (refused as before)',
      reason: TEMP_INSIDE_AVOIDED,
      setup: (w) => ({ temp: join(w.dest, 'tmp') }),
    },
    {
      name: 'on a network path (criterion 11)',
      reason: TEMP_REFUSED_PATH,
      setup: () => ({ temp: `\\\\${UNC}\\share\\tmp` }),
    },
  ];

  for (const c of cases) {
    it(
      `a temporary folder ${c.name}: no staging folder, scratch folder, bundle or reservation is made, the card is recorded failed, and the receipt gives the reason`,
      () => {
        const w = world();
        const id = scanned(w);
        approve(w, id);
        const { temp, extra } = c.setup(w);
        const { files, asked, madeIn } = withTemp(w, temp, extra);
        const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
        expect(r.code, text(r)).toBe(2);
        expect(text(r)).toContain(`FAILED ${id}`);
        expect(stateOf(w, id)).toBe('failed');
        expect(asked).toEqual({ staging: 0, scratch: 0, bundleReservations: 0 });
        expect(madeIn).toEqual([]);
        // ONLY THE RECEIPT IS WRITTEN, and it gives the actual reason as a fixed phrase, with no path.
        expect(readdirSync(w.dest)).toEqual([RECEIPT_FILE]);
        const receipt = receiptOf(w);
        expect(receipt['temporaryFolder']).toEqual({ needed: true, used: false, problem: c.reason });
        expect(receipt['restoreCheck']).toMatchObject({ attempted: false, passed: false, bundle: null, detail: `the restore check was not run: ${c.reason}` });
        expect(receipt['bundles']).toEqual([]);
        const failed = receipt['failed'] as { reason: string }[];
        expect(failed.length).toBe(2);
        for (const f of failed) expect(f.reason).toBe(`${c.reason}, so no bundle was written`);
        expect(receipt['counts']).toMatchObject({ bundlesPlanned: 2, bundlesCreated: 0, bundlesFullyWritten: 0, bundlesVerified: 0, checkoutsFailed: 2, itemsLeftBehind: 0 });
        // THE RECORDED OUTCOME: the same phrase, that the restore check was not run, and no path.
        const outcome = auditDetail(w, id, 'execution-failed');
        expect(outcome).toContain(`restore check: not run (${c.reason})`);
        for (const p of [w.base, w.dest, temp]) expect(norm(outcome)).not.toContain(norm(p));
        expect(existsSync(claimPathOf(w.gov, 'rbt', id))).toBe(false);
      },
      T,
    );
  }

  it(
    'a temporary folder with no checkout above it is used, and its staging and scratch folders are removed afterwards',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const temp = tmp('projectos-rbt-temp-ok-');
      const { files, asked, madeIn } = withTemp(w, temp);
      const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
      expect(r.code, text(r)).toBe(0);
      expect(stateOf(w, id)).toBe('done');
      expect(asked).toEqual({ staging: 2, scratch: 1, bundleReservations: 2 });
      expect(madeIn.length).toBe(3);
      for (const m of madeIn) expect(existsSync(m)).toBe(false);
      expect(readdirSync(temp)).toEqual([]);
      expect(receiptOf(w)['temporaryFolder']).toEqual({ needed: true, used: true, problem: null });
    },
    T,
  );

  it(
    'a card with no bundle to write needs no temporary folder, and is unchanged when that folder lies inside a checkout',
    () => {
      const w = world();
      const only = join(w.base, 'only-pushed');
      mkdirSync(only);
      cloneOf(w.origin, join(only, 'p'));
      const id = scanned(w, { root: only });
      approve(w, id);
      const temp = join(otherCheckout(w), 'tmp');
      mkdirSync(temp);
      const { files, asked } = withTemp(w, temp);
      const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
      expect(r.code, text(r)).toBe(0);
      expect(stateOf(w, id)).toBe('done');
      expect(asked).toEqual({ staging: 0, scratch: 0, bundleReservations: 0 });
      const receipt = receiptOf(w);
      expect(receipt['temporaryFolder']).toEqual({ needed: false, used: false, problem: null });
      expect(receipt['restoreCheck']).toMatchObject({ attempted: false, passed: true });
    },
    T,
  );

  it('the check itself: each parent up to the drive root is listed, and a .git entry of any letter case is found', () => {
    const base = tmp('projectos-rbt-temp-unit-');
    const deep = join(base, 'a', 'b');
    mkdirSync(deep, { recursive: true });
    expect(temporaryFolderProblem(nodeBackupFiles, deep, [])).toBeNull();
    const listed: string[] = [];
    const watching: BackupFiles = { ...nodeBackupFiles, listDir: (p) => (listed.push(p), nodeBackupFiles.listDir(p)) };
    expect(temporaryFolderProblem(watching, deep, [])).toBeNull();
    expect(listed.map(norm)).toContain(norm(deep));
    expect(listed.map(norm)).toContain(norm(base));
    expect(listed.length).toBeGreaterThanOrEqual(deep.split(/[\\/]+/).filter((x) => x !== '').length);
    const sawGit: BackupFiles = { ...nodeBackupFiles, listDir: (p) => (norm(p) === norm(join(base, 'a')) ? ['.Git', 'b'] : nodeBackupFiles.listDir(p)) };
    expect(temporaryFolderProblem(sawGit, deep, [])).toBe(TEMP_INSIDE_CHECKOUT);
    expect(temporaryFolderProblem(nodeBackupFiles, deep, [base])).toBe(TEMP_INSIDE_AVOIDED);
    expect(temporaryFolderProblem(nodeBackupFiles, join(base, 'missing'), [])).toBe(TEMP_UNCONFIRMED);
    expect(temporaryFolderProblem(nodeBackupFiles, 'relative', [])).toBe(TEMP_REFUSED_PATH);
  });
});

/** The world's System with git answered differently for the calls `answer` picks (null: git runs as usual). */
function withExec(w: World, answer: (args: readonly string[]) => ExecResult | null): CommandContext {
  const sys: System = { ...w.sys, exec: (cmd, args, options) => answer(args) ?? w.sys.exec(cmd, args, options) };
  return { sys, root: w.gov } as CommandContext;
}
const gitFailure = (stderr: string): ExecResult => ({ code: 128, stdout: '', stderr });
/** Every call to `target` with a text first argument: the method and that argument. */
function recorded<T extends object>(target: T, calls: { method: string; path: string }[]): T {
  return new Proxy(target, {
    get(t, key, receiver) {
      const v = Reflect.get(t, key, receiver) as unknown;
      if (typeof v !== 'function') return v;
      return (...args: unknown[]): unknown => {
        if (typeof args[0] === 'string') calls.push({ method: String(key), path: args[0] });
        return (v as (...a: unknown[]) => unknown).apply(t, args);
      };
    },
  });
}
/** Every call made on `target`, of any kind. */
function counted<T extends object>(target: T, n: { calls: number }): T {
  return new Proxy(target, {
    get(t, key, receiver) {
      const v = Reflect.get(t, key, receiver) as unknown;
      if (typeof v !== 'function') return v;
      return (...args: unknown[]): unknown => {
        n.calls += 1;
        return (v as (...a: unknown[]) => unknown).apply(t, args);
      };
    },
  });
}

describe('inbox carry-out: the frozen blocking findings of the pilot scope (F01–F12)', () => {
  /** A refusal before anything is written: exit 2, the backup folder never made, the card still approved. */
  function refusedUntouched(w: World, id: string, r: CommandResult, words: string): void {
    expect(r.code, text(r)).toBe(2);
    expect(text(r)).toContain('REFUSED');
    expect(text(r)).toContain(words);
    expect(existsSync(w.dest)).toBe(false);
    expect(stateOf(w, id)).toBe('approved');
    expect(existsSync(claimPathOf(w.gov, 'rbt', id))).toBe(false);
  }

  it(
    'F02, F03: every checkout the report lists is placed before anything is written, read or not, with commits or without',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      // index 3 is read with no commits on no remote; index 4 was not read. Neither is planned for a bundle.
      for (const [i, unplaced] of [
        [4, w.pushed],
        [5, join(w.root, 'e-unreadable')],
      ] as const) {
        const files: BackupFiles = { ...w.files, realPath: (p) => (norm(p) === norm(unplaced) ? null : w.files.realPath(p)) };
        const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
        refusedUntouched(w, id, r, `checkout ${i} in the report cannot be placed`);
        expect(text(r)).toContain('run the check again and decide a new card');
      }
      // A CHECKOUT WITH COMMITS ON NO REMOTE whose real name cannot be read is refused the same way (F03).
      const files: BackupFiles = { ...w.files, realPath: (p) => (norm(p) === norm(w.ahead) ? null : w.files.realPath(p)) };
      const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
      refusedUntouched(w, id, r, 'checkout 1 in the report cannot be placed');
      // And with nothing injected, the same card is carried out.
      expect(inboxRun(w, 'carry-out', { id }).code).toBe(0);
    },
    T,
  );

  it(
    'F02: a checkout the report lists that is no longer a folder is refused before anything is written',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      rmSync(w.pushed, { recursive: true, force: true });
      refusedUntouched(w, id, inboxRun(w, 'carry-out', { id }), 'checkout 4 in the report is no longer there');
    },
    T,
  );

  it(
    'F06: a checkout whose folder identity cannot be read, or two entries that are one folder, are refused',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const noId: BackupFiles = { ...w.files, idOf: (p) => (norm(p) === norm(w.changed) ? null : w.files.idOf(p)) };
      refusedUntouched(w, id, inboxRun(w, 'carry-out', { id }, { backupFiles: noId }), 'the folder identity of checkout 2 in the report could not be read');
      const zeroId: BackupFiles = { ...w.files, idOf: (p) => (norm(p) === norm(w.changed) ? '12:0' : w.files.idOf(p)) };
      refusedUntouched(w, id, inboxRun(w, 'carry-out', { id }, { backupFiles: zeroId }), 'the folder identity of checkout 2 in the report could not be read');

      // ONE FOLDER NAMED TWO WAYS: the entry for d-pushed is given b-changed's path in another letter case.
      // Windows opens both names as one folder (same identity); elsewhere the other spelling is not there.
      // Either way the carry-out is refused before anything is written.
      const real = readReport(join(w.out, 'report.json'));
      const twinPath = w.changed.replace('b-changed', 'B-CHANGED');
      const twin = created(w, cardFrom(w, { ...real, checkouts: real.checkouts.map((c, i) => (i === 3 ? { ...c, path: twinPath } : c)) }, 'twin'));
      approve(w, twin);
      const r = inboxRun(w, 'carry-out', { id: twin });
      refusedUntouched(w, twin, r, WIN ? 'checkouts 2 and 4 in the report are the same folder' : 'checkout 4 in the report');
    },
    T,
  );

  it(
    'F04: a backup folder whose path became a link is refused, and nothing is asked of the folder itself beyond what it is and where it leads',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const calls: { method: string; path: string }[] = [];
      const linked: BackupFiles = recorded(
        {
          ...w.files,
          kindOf: (p) => (norm(p) === norm(w.dest) ? 'link' : w.files.kindOf(p)),
          linkTarget: (p) => (norm(p) === norm(w.dest) ? `//${UNC}/share/backups` : w.files.linkTarget(p)),
        },
        calls,
      );
      refusedUntouched(w, id, inboxRun(w, 'carry-out', { id }, { backupFiles: linked }), 'the backup folder no longer resolves to the folder that was approved');
      const onDest = calls.filter((c) => norm(c.path) === norm(w.dest)).map((c) => c.method);
      expect(onDest.length).toBeGreaterThan(0);
      expect([...new Set(onDest)].sort()).toEqual(['kindOf', 'linkTarget']);
      expect(calls.filter((c) => norm(c.path).startsWith(`${norm(w.dest)}/`))).toEqual([]);
      expect(touched(calls.map((c) => c.path), UNC)).toBe(false);
    },
    T,
  );

  it(
    'F07: a readable checkout listed with no commits on no remote is asked again; one that has commits now fails, and the other bundles are kept',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      // A COMMIT MADE AFTER THE SCAN in a checkout the report lists with none on no remote.
      commitFile(w.pushed, 'later.txt', 'later\n', 'later');
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code, text(r)).toBe(2);
      expect(text(r)).toContain(`FAILED ${id}`);
      expect(stateOf(w, id)).toBe('failed');
      const receipt = receiptOf(w);
      expect(receipt['failed']).toEqual([{ checkout: w.pushed, reason: noLongerEmpty }]);
      // NO RESERVATION OR BUNDLE FOR IT; the approved bundles are written and checked as before.
      const aheadFile = bundleNameFor(0, w.ahead);
      const noRemoteFile = bundleNameFor(2, w.noRemote);
      expect(readdirSync(w.dest).sort()).toEqual([aheadFile, noRemoteFile, RECEIPT_FILE].sort());
      expect(receipt['counts']).toMatchObject({ bundlesPlanned: 2, bundlesVerified: 2, checkoutsFailed: 1, checkoutsConfirmedWithNoCommitsOnNoRemote: 1 });
    },
    T,
  );

  it(
    'F07: a report that says no commits on no remote where git names some (a false zero) fails that checkout, and makes no bundle for it',
    () => {
      const w = world();
      expect(rbt(w.ctx, ['backup-check', '--root', w.root, '--out', w.out, '--dest', w.dest, '--card', w.cardFile], { identity, files: w.files }).code).toBe(0);
      const real = readReport(join(w.out, 'report.json'));
      const entries = real.checkouts.map((c, i) => (i === 0 ? { ...c, commitsOnNoRemote: 0, newestCommitOnNoRemote: null, revisionSetSha256: EMPTY_SET_SHA256 } : c));
      const forged = buildReport(real.createdAt, real.roots, real.destination, entries, { foldersNotListed: real.foldersNotListed, linksNotFollowed: real.linksNotFollowed, limitsReached: real.scanLimitsReached }, BACKUP_LIMITS);
      expect(parseReport(reportText(forged), BACKUP_LIMITS).ok).toBe(true);
      const id = created(w, cardFrom(w, forged, 'false-zero'));
      approve(w, id);
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code, text(r)).toBe(2);
      expect(stateOf(w, id)).toBe('failed');
      const receipt = receiptOf(w);
      expect(receipt['failed']).toEqual([{ checkout: w.ahead, reason: noLongerEmpty }]);
      expect(readdirSync(w.dest).sort()).toEqual([bundleNameFor(2, w.noRemote), RECEIPT_FILE].sort());
      expect(receipt['counts']).toMatchObject({ bundlesPlanned: 1, bundlesCreated: 1, bundlesVerified: 1, commitsCopied: 1, checkoutsFailed: 1 });
    },
    T,
  );

  it(
    'F08: a fully written bundle that fails git bundle verify is listed as written, not verified, with its selected commits and none copied',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const aheadFile = bundleNameFor(0, w.ahead);
      const ctx = withExec(w, (args) => (args.includes('bundle') && args.includes('verify') && args.some((a) => a.endsWith(aheadFile)) ? gitFailure('error: injected verify failure\n') : null));
      const r = inbox(ctx, { id }, ['carry-out'], deps(w));
      expect(r.code, text(r)).toBe(2);
      expect(stateOf(w, id)).toBe('failed');
      const receipt = receiptOf(w);
      const bundles = receipt['bundles'] as { file: string; fullyWritten: boolean; verified: boolean; commitsSelected: number; commitsCopied: number }[];
      expect(bundles.find((b) => b.file === aheadFile)).toMatchObject({ fullyWritten: true, verified: false, commitsSelected: 2, commitsCopied: 0 });
      expect(receipt['counts']).toMatchObject({ commitsCopied: 1, bundlesCreated: 2, bundlesFullyWritten: 2, bundlesVerified: 1, checkoutsFailed: 1 });
      // ONLY A VERIFIED BUNDLE IS USED FOR THE RESTORE CHECK.
      expect(receipt['restoreCheck']).toMatchObject({ attempted: true, passed: true, bundle: bundleNameFor(2, w.noRemote) });
      expect(text(r)).toContain(`LEFT BEHIND (reservation): ${join(w.dest, aheadFile)}`);
    },
    T,
  );

  it(
    'F09: the private folder a reservation is taken back through is in the ledger: removed, and named in the receipt and the output',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const ctx = withExec(w, (args) => (args.includes('bundle') && args.includes('create') && args.includes(w.ahead) ? gitFailure('fatal: injected create failure\n') : null));
      const r = inbox(ctx, { id }, ['carry-out'], deps(w));
      expect(r.code, text(r)).toBe(2);
      const removed = receiptOf(w)['removed'] as { kind: string; path: string }[];
      const holding = removed.filter((x) => x.kind === 'holding-folder');
      expect(holding.length).toBe(1);
      expect(norm(holding[0]?.path ?? '')).toContain(norm(join(w.dest, '.projectops-unfilled-')));
      expect(existsSync(holding[0]?.path ?? '')).toBe(false);
      expect(text(r)).toContain('REMOVED (holding-folder): ');
      expect(readdirSync(w.dest).some((n) => n.startsWith('.projectops-unfilled-'))).toBe(false);
    },
    T,
  );

  it(
    'F09: a holding folder whose identity cannot be read is not used, and is named as left behind',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const holdingPath = join(w.dest, '.projectops-unfilled-stub');
      const files: BackupFiles = {
        ...w.files,
        discard: (h) => {
          w.files.release(h);
          return { gone: false, holding: { path: holdingPath, id: null, removed: false } };
        },
      };
      const ctx = withExec(w, (args) => (args.includes('bundle') && args.includes('create') && args.includes(w.ahead) ? gitFailure('fatal: injected create failure\n') : null));
      const r = inbox(ctx, { id }, ['carry-out'], { ...deps(w), backupFiles: files });
      expect(r.code, text(r)).toBe(2);
      expect(text(r)).toContain(`LEFT BEHIND (holding-folder): ${holdingPath}`);
      const left = receiptOf(w)['leftBehind'] as { kind: string; path: string }[];
      expect(left.map((l) => [l.kind, l.path])).toContainEqual(['holding-folder', holdingPath]);
    },
    T,
  );

  it(
    'F10: an unexpected error while the claim is written stops the command non-zero, and names the claim left behind',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const claimHandles = new Set<number>();
      const files: BackupFiles = {
        ...w.files,
        reserve: (p) => {
          const h = w.files.reserve(p);
          if (h !== null && p.endsWith('.claim')) claimHandles.add(h);
          return h;
        },
        writeInto: (h, t) => {
          if (claimHandles.has(h)) throw new Error('injected write failure');
          return w.files.writeInto(h, t);
        },
      };
      const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
      expect(r.code, text(r)).toBe(2);
      expect(text(r)).toContain(`STOPPED ${id}`);
      expect(text(r)).toContain('injected write failure');
      expect(text(r)).toContain('LEFT BEHIND (claim): ');
      expect(stateOf(w, id)).toBe('approved');
      expect(existsSync(w.dest)).toBe(false);
    },
    T,
  );

  it(
    'F10: a release of the claim that throws after the outcome is recorded hides nothing: DONE, the claim named, exit non-zero',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const claim = claimPathOf(w.gov, 'rbt', id);
      const sys: System = {
        ...w.sys,
        readText: (p) => {
          if (norm(p) === norm(claim)) throw new Error('injected read failure');
          return w.sys.readText(p);
        },
      };
      const r = inbox({ sys, root: w.gov } as CommandContext, { id }, ['carry-out'], deps(w));
      expect(r.code, text(r)).toBe(2);
      expect(text(r)).toContain(`DONE ${id}`);
      expect(text(r)).toContain(`LEFT BEHIND (claim): ${claim}`);
      expect(stateOf(w, id)).toBe('done');
      expect(existsSync(claim)).toBe(true);
    },
    T,
  );

  it('F12: off Windows, carry-out is refused before anything is read, written or started', () => {
    const w = world();
    const files = { calls: 0 };
    const system = { calls: 0 };
    const before = w.calls.length;
    const ctx = { sys: counted(w.sys, system), root: w.gov } as CommandContext;
    const r = inbox(ctx, { id: 'card_00000001' }, ['carry-out'], { ...deps(w), backupFiles: counted(w.files, files), platform: 'linux' });
    expect(r.code, text(r)).toBe(2);
    expect(text(r)).toContain(PLATFORM_REFUSAL);
    expect(files.calls).toBe(0);
    expect(system.calls).toBe(0);
    expect(w.calls.length).toBe(before);
    expect(existsSync(w.dest)).toBe(false);
  });
});

describe('inbox carry-out: the independent review findings', () => {
  it(
    'reviewer ECC-01 (attempt 4): a commit reachable only through a tag of a tag is copied, and its bundle restores it with the published history',
    () => {
      const w = world();
      commitFile(w.pushed, 'nested.txt', 'reachable through a tag of a tag only\n', 'nested');
      const nested = g(w.pushed, 'rev-parse', 'HEAD').trim();
      g(w.pushed, 'tag', '-a', '-m', 'inner', 'inner', nested);
      g(w.pushed, 'tag', '-a', '-m', 'outer', 'outer', 'inner');
      g(w.pushed, 'tag', '-d', 'inner');
      g(w.pushed, 'reset', '-q', '--hard', 'HEAD~1');

      const id = scanned(w);
      const entry = readReport(join(w.out, 'report.json')).checkouts[3];
      expect([entry?.commitsOnNoRemote, entry?.newestCommitOnNoRemote]).toEqual([1, nested]);
      approve(w, id);
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code, text(r)).toBe(0);
      expect(stateOf(w, id)).toBe('done');
      const file = bundleNameFor(3, w.pushed);
      const bundle = join(w.dest, file);
      const record = (receiptOf(w)['bundles'] as { file: string; verified: boolean; commitsCopied: number }[]).find((b) => b.file === file);
      expect(record).toMatchObject({ verified: true, commitsCopied: 1 });
      expect(g(w.pushed, 'bundle', 'list-heads', bundle)).toContain('refs/tags/outer');
      // RESTORED: the published history first (the bundle's prerequisite), then the bundle; the commit is there.
      const restored = join(w.base, 'restored.git');
      gitAt('init', '--bare', '-q', restored);
      g(restored, 'fetch', '-q', urlOf(w.origin), 'refs/heads/main:refs/heads/main');
      g(restored, 'fetch', '-q', bundle, 'refs/tags/outer:refs/tags/outer');
      expect(() => g(restored, 'cat-file', '-e', `${nested}^{commit}`)).not.toThrow();
    },
    T,
  );

  it(
    'reviewer ECC-04: a tag that names a blob is left out of the selection, so the bundle holds the branch commits and neither that tag nor its blob',
    () => {
      const w = world();
      // A BLOB NEVER COMMITTED, named by a lightweight tag and by an annotated tag, beside an unpublished
      // commit, in the checkout with no remote (its bundle needs no prerequisite, so it restores on its own).
      const loose = join(w.base, 'loose.txt');
      writeFileSync(loose, 'a blob that was never committed\n');
      const blob = g(w.noRemote, 'hash-object', '-w', loose).trim();
      g(w.noRemote, 'tag', 'blob-tag', blob);
      g(w.noRemote, 'tag', '-a', '-m', 'a note on a blob', 'blob-note', blob);
      const newest = g(w.noRemote, 'rev-parse', 'HEAD').trim();

      const id = scanned(w);
      expect(readReport(join(w.out, 'report.json')).checkouts[2]?.commitsOnNoRemote).toBe(1);
      approve(w, id);
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code, text(r)).toBe(0);
      const bundle = join(w.dest, bundleNameFor(2, w.noRemote));
      const heads = g(w.noRemote, 'bundle', 'list-heads', bundle);
      expect(heads).toContain('refs/heads/main');
      expect(heads).not.toContain('blob-tag');
      expect(heads).not.toContain('blob-note');
      // RESTORED INTO AN EMPTY REPOSITORY: the branch commit is there; the blob is not.
      const empty = join(w.base, 'empty.git');
      gitAt('init', '--bare', '-q', empty);
      g(empty, 'fetch', '-q', bundle, 'refs/*:refs/*');
      expect(() => g(empty, 'cat-file', '-e', newest)).not.toThrow();
      expect(() => g(empty, 'cat-file', '-e', blob)).toThrow();
      expect(g(empty, 'for-each-ref', '--format=%(refname)', 'refs/tags')).toBe('');
    },
    T,
  );

  it(
    'reviewer ECC-F3-01: the only readable checkout, listed with no commits on no remote, gets a commit after the scan: the receipt and the output say the selection changed, and claim no passed restore',
    () => {
      const w = world();
      const only = join(w.base, 'only-pushed');
      mkdirSync(only);
      const checkout = join(only, 'p');
      cloneOf(w.origin, checkout);
      const id = scanned(w, { root: only });
      approve(w, id);
      commitFile(checkout, 'later.txt', 'later\n', 'later');
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code, text(r)).toBe(2);
      expect(text(r)).toContain(`FAILED ${id}`);
      expect(stateOf(w, id)).toBe('failed');
      const receipt = receiptOf(w);
      expect((receipt['failed'] as { reason: string }[]).map((f) => f.reason)).toEqual([noLongerEmpty]);
      expect(receipt['counts']).toMatchObject({ bundlesPlanned: 0, checkoutsFailed: 1, checkoutsConfirmedWithNoCommitsOnNoRemote: 0 });
      // NO PASSED RESTORE, AND NO "NOTHING TO RESTORE": it is not known that there was nothing to restore.
      expect(receipt['restoreCheck']).toMatchObject({ attempted: false, passed: false, detail: NOT_CONFIRMED_EMPTY_RESTORE });
      expect(text(r)).toContain(`restore check: ${NOT_CONFIRMED_EMPTY_RESTORE}`);
      expect(text(r)).toContain(`not copied: ${noLongerEmpty}`);
      const failedDetail = auditDetail(w, id, 'execution-failed');
      expect(failedDetail).toContain('checkouts failed: 1');
      expect(failedDetail).toContain('restore check: not run');
      for (const t of [text(r), failedDetail, JSON.stringify(receipt)]) {
        expect(t).not.toContain('no checkout had commits on no remote');
        expect(t).not.toContain('restore check: not needed');
        expect(t).not.toContain('restore check: passed');
      }
    },
    T,
  );

  it(
    'reviewer ECC-F5-01: a bundle copied whole whose destination hash cannot be read, or differs, is not verified: failed, no commits copied for it, disclosed, and the other bundle kept',
    () => {
      for (const how of ['unhashable', 'different'] as const) {
        const w = world();
        const id = scanned(w);
        approve(w, id);
        const aheadFile = bundleNameFor(0, w.ahead);
        const noRemoteFile = bundleNameFor(2, w.noRemote);
        const path = join(w.dest, aheadFile);
        const files: BackupFiles = {
          ...w.files,
          // THE COPY ITSELF SUCCEEDS; only the hash of the copy in the backup folder is not the staged bundle's.
          sha256Of: (p) => (p === path ? (how === 'unhashable' ? null : 'f'.repeat(64)) : w.files.sha256Of(p)),
        };
        const callsBefore = w.calls.length;
        const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
        expect([how, r.code]).toEqual([how, 2]);
        expect(stateOf(w, id)).toBe('failed');
        expect(existsSync(path)).toBe(true);
        // THE HASH COMPARISON DECIDES: the copy is never handed to git bundle verify.
        const verifiedAhead = w.calls.slice(callsBefore).filter((c) => c.args.includes('bundle') && c.args.includes('verify') && c.args.some((a) => a.endsWith(aheadFile)));
        expect([how, verifiedAhead.length]).toEqual([how, 0]);
        const receipt = receiptOf(w);
        const bundles = receipt['bundles'] as { file: string; fullyWritten: boolean; verified: boolean; commitsCopied: number; commitsSelected: number }[];
        expect(bundles.find((b) => b.file === aheadFile)).toMatchObject({ fullyWritten: false, verified: false, commitsSelected: 2, commitsCopied: 0 });
        expect(bundles.find((b) => b.file === noRemoteFile)).toMatchObject({ fullyWritten: true, verified: true, commitsCopied: 1 });
        expect(existsSync(join(w.dest, noRemoteFile))).toBe(true);
        expect(receipt['counts']).toMatchObject({ commitsCopied: 1, bundlesVerified: 1, checkoutsFailed: 1, itemsLeftBehind: 1 });
        expect((receipt['failed'] as { checkout: string; reason: string }[]).map((f) => f.reason)).toEqual(['the bundle could not be written whole into the backup folder']);
        expect(text(r)).toContain(`LEFT BEHIND (reservation): ${path}`);
        expect(auditDetail(w, id, 'execution-failed')).toContain('commits copied: 1');
      }
    },
    2 * T,
  );

  it(
    'reviewer ECC-F5-02: a receipt that cannot be published after both bundles were verified fails the card, keeps the bundles, discloses the receipt path and releases the claim',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const receiptPath = join(w.dest, RECEIPT_FILE);
      const receiptHandles = new Set<number>();
      const files: BackupFiles = {
        ...w.files,
        reserve: (p) => {
          const h = w.files.reserve(p);
          if (h !== null && p === receiptPath) receiptHandles.add(h);
          return h;
        },
        writeInto: (h, t) => (receiptHandles.has(h) ? false : w.files.writeInto(h, t)),
      };
      const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
      expect(r.code, text(r)).toBe(2);
      expect(receiptHandles.size).toBe(1);
      expect(text(r)).toContain(`FAILED ${id}`);
      expect(stateOf(w, id)).toBe('failed');
      // THE VERIFIED BUNDLES STAY, and git still reads them.
      for (const [i, dir] of [[0, w.ahead], [2, w.noRemote]] as const) {
        const file = join(w.dest, bundleNameFor(i, dir));
        expect(existsSync(file)).toBe(true);
        g(dir, 'bundle', 'verify', file);
      }
      // THE RECEIPT FAILURE, in the recorded outcome and the command output, with the receipt path disclosed.
      const detail = auditDetail(w, id, 'execution-failed');
      expect(detail).toContain('receipt: NOT written');
      expect(detail).toContain('bundles written and checked: 2 of 2');
      // MEDIUM (S4/T17/W7): the left-behind count is the ledger's when the outcome is recorded, which is after the
      // failed receipt's own item was left, so it is 1 here, as the command output names it below.
      expect(detail).toContain('items left behind: 1');
      expect(norm(detail)).not.toContain(norm(w.dest));
      expect(text(r)).toContain('receipt: NOT written');
      expect(text(r)).toContain(`${RECEIPT_FILE} was NOT written: ${receiptPath}`);
      expect(text(r)).toContain(`LEFT BEHIND (receipt): ${receiptPath}`);
      // THE CLAIM IS RELEASED.
      expect(existsSync(claimPathOf(w.gov, 'rbt', id))).toBe(false);
    },
    T,
  );
});

describe('inbox carry-out: repairs from both seats\' first read (PR #116)', () => {
  /** A card made from a report written to the given file, so the report lies where the test puts it. */
  function cardAt(w: World, report: BackupReport, reportFile: string, name: string): string {
    const body = reportText(report);
    writeFileSync(reportFile, body);
    const card = buildBackupCard(report, reportFile, sha256OfText(body), 'projectos');
    if (!card.ok) throw new Error(card.problem);
    const file = join(w.base, `card-${name}.json`);
    writeFileSync(file, JSON.stringify(card.card));
    return created(w, file);
  }

  it(
    'MEDIUM (P4/P6, T06): a backup folder whose path runs through a regular file is refused before anything is written, and the card stays approved',
    () => {
      const w = world();
      const blocker = join(w.base, 'regular-file');
      const id = scanned(w, { dest: join(blocker, 'backups') });
      writeFileSync(blocker, 'a file, not a folder\n');
      approve(w, id);
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code, text(r)).toBe(2);
      expect(text(r)).toContain('REFUSED');
      expect(text(r)).toContain('a part of the backup folder path is not a folder');
      expect(text(r)).not.toContain('became a link');
      expect(stateOf(w, id)).toBe('approved');
      expect(existsSync(claimPathOf(w.gov, 'rbt', id))).toBe(false);
      expect(readFileSync(blocker, 'utf8')).toBe('a file, not a folder\n');
    },
    T,
  );

  it(
    'MEDIUM (P6, T17): a backup folder that cannot be created for a reason other than a link is reported as that, not as a moved folder',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const files: BackupFiles = { ...w.files, makeDirs: (p) => (norm(p) === norm(w.dest) ? { ok: false, made: [], unproven: [] } : w.files.makeDirs(p)) };
      const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
      expect(r.code, text(r)).toBe(2);
      expect(text(r)).toContain(`FAILED ${id}`);
      expect(text(r)).toContain('not copied: the backup folder could not be created');
      expect(text(r)).not.toContain('became a link');
      expect(stateOf(w, id)).toBe('failed');
    },
    T,
  );

  it(
    'MEDIUM (T06/P4): a report inside a checkout the report lists, or inside the governed checkout, is refused before anything is written',
    () => {
      const w = world();
      scanned(w);
      const real = readReport(join(w.out, 'report.json'));
      for (const [name, where] of [
        ['in-checkout', join(w.ahead, 'report.json')],
        ['in-governed', join(w.gov, 'report.json')],
      ] as const) {
        const id = cardAt(w, real, where, name);
        approve(w, id);
        const r = inboxRun(w, 'carry-out', { id });
        expect(r.code, `${name}: ${text(r)}`).toBe(2);
        expect(text(r)).toContain('the report lies inside a listed checkout or inside the governed checkout');
        expect(stateOf(w, id)).toBe('approved');
        expect(existsSync(w.dest)).toBe(false);
        expect(existsSync(claimPathOf(w.gov, 'rbt', id))).toBe(false);
      }
    },
    T,
  );

  it(
    'MEDIUM (T11): a listed checkout that is the governed checkout is refused before anything is written, and the card stays approved',
    () => {
      const w = world();
      scanned(w);
      const real = readReport(join(w.out, 'report.json'));
      const entries = real.checkouts.map((c, i) => (i === 0 ? { ...c, path: w.gov } : c));
      const forged = buildReport(real.createdAt, real.roots, real.destination, entries, { foldersNotListed: real.foldersNotListed, linksNotFollowed: real.linksNotFollowed, limitsReached: real.scanLimitsReached }, BACKUP_LIMITS);
      expect(parseReport(reportText(forged), BACKUP_LIMITS).ok).toBe(true);
      const id = created(w, cardFrom(w, forged, 'governed-listed'));
      approve(w, id);
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code, text(r)).toBe(2);
      expect(text(r)).toContain('checkout 1 in the report is or holds the governed checkout');
      expect(stateOf(w, id)).toBe('approved');
      expect(existsSync(w.dest)).toBe(false);
      expect(existsSync(claimPathOf(w.gov, 'rbt', id))).toBe(false);
    },
    T,
  );

  it(
    'PR116-B2-01 (T17/S4/W7): when the receipt publication itself made the backup folder and then throws, the recorded left-behind count agrees with the final disclosure',
    () => {
      for (const at of ['write', 'reserve'] as const) {
        const w = world();
        const only = join(w.base, 'only-pushed');
        mkdirSync(only);
        cloneOf(w.origin, join(only, 'p'));
        const id = scanned(w, { root: only });
        approve(w, id);
        // NO BUNDLE IS PLANNED, so nothing made the backup folder: the receipt publication makes it itself.
        expect(existsSync(w.dest)).toBe(false);
        const receiptPath = join(w.dest, RECEIPT_FILE);
        const receiptHandles = new Set<number>();
        const files: BackupFiles = {
          ...w.files,
          reserve: (p) => {
            if (p === receiptPath && at === 'reserve') throw new Error('injected receipt reservation failure');
            const h = w.files.reserve(p);
            if (h !== null && p === receiptPath) receiptHandles.add(h);
            return h;
          },
          writeInto: (h, t) => {
            if (receiptHandles.has(h)) throw new Error('injected receipt write failure');
            return w.files.writeInto(h, t);
          },
        };
        const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
        expect(r.code, text(r)).toBe(2);
        expect(stateOf(w, id)).toBe('failed');
        const disclosed = r.lines.filter((l) => l.includes('LEFT BEHIND (') && !l.includes('LEFT BEHIND (claim)'));
        expect([at, disclosed.some((l) => l.includes(w.dest) && !l.includes(RECEIPT_FILE))]).toEqual([at, true]);
        expect(disclosed.length).toBe(at === 'write' ? 2 : 1);
        expect(auditDetail(w, id, 'execution-failed')).toContain(`items left behind: ${disclosed.length};`);
        expect(existsSync(claimPathOf(w.gov, 'rbt', id))).toBe(false);
      }
    },
    T,
  );

  it(
    'PR116-B2-L1 (T10/S2): carry-out asks what the checkout is through the fixed git form, with no identity override',
    () => {
      const w = world();
      const calls: { cmd: string; args: string[]; options: ExecOptions | undefined }[] = [];
      const sys: System = {
        ...w.sys,
        exec: (cmd, args, options) => {
          calls.push({ cmd, args: [...args], options });
          return w.sys.exec(cmd, args, options);
        },
      };
      const { identity: _stubbed, ...production } = deps(w);
      void _stubbed;
      // A checkout that declares this project, so the production identity chain goes on to its git calls.
      const gov = join(w.base, 'gov-identity');
      mkdirSync(join(gov, '.projectops'), { recursive: true });
      writeFileSync(join(gov, '.projectops', 'project-config.json'), readFileSync(new URL('../../../.projectops/project-config.json', import.meta.url)));
      inbox({ sys, root: gov } as CommandContext, { id: 'card_00000000' }, ['carry-out'], production);
      const gits = calls.filter((c) => c.cmd === 'git' || c.cmd === 'git.exe');
      expect(gits.length).toBeGreaterThan(0);
      for (const c of gits) {
        expect(c.args.slice(0, GIT_FIXED_ARGS.length)).toEqual([...GIT_FIXED_ARGS]);
        for (const pair of GIT_BASE_CONFIG) expect(c.args).toContain(pair);
        expect(c.options?.isolatedGit).toEqual(GIT_ISOLATION);
        expect(c.options?.timeoutMs ?? 0).toBeGreaterThan(0);
      }
      // ANOTHER INBOX COMMAND IS UNCHANGED: it asks through the System it was given.
      calls.length = 0;
      inbox({ sys, root: gov } as CommandContext, {}, ['list'], production);
      expect(calls.filter((c) => c.cmd === 'git').some((c) => c.args[0] !== GIT_FIXED_ARGS[0])).toBe(true);
    },
    T,
  );

  it(
    'MEDIUM (T17/W7): a receipt publication that throws after both bundles were verified is recorded as a failed outcome, like a false return',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const receiptPath = join(w.dest, RECEIPT_FILE);
      const receiptHandles = new Set<number>();
      const files: BackupFiles = {
        ...w.files,
        reserve: (p) => {
          const h = w.files.reserve(p);
          if (h !== null && p === receiptPath) receiptHandles.add(h);
          return h;
        },
        writeInto: (h, t) => {
          if (receiptHandles.has(h)) throw new Error('injected receipt write failure');
          return w.files.writeInto(h, t);
        },
      };
      const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
      expect(r.code, text(r)).toBe(2);
      expect(text(r)).toContain(`FAILED ${id}`);
      expect(stateOf(w, id)).toBe('failed');
      const detail = auditDetail(w, id, 'execution-failed');
      expect(detail).toContain('receipt: NOT written');
      expect(detail).toContain('bundles written and checked: 2 of 2');
      expect(detail).toContain('items left behind: 1');
      expect(existsSync(claimPathOf(w.gov, 'rbt', id))).toBe(false);
    },
    T,
  );

  it(
    'MEDIUM (T18): with no bundle planned, a report whose only checkout was not read does not say that no checkout had commits on no remote',
    () => {
      const w = world();
      const only = join(w.base, 'only-unreadable');
      const bad = join(only, 'e-unreadable');
      mkdirSync(join(bad, '.git', 'objects', 'info'), { recursive: true });
      mkdirSync(join(bad, '.git', 'refs', 'heads'), { recursive: true });
      writeFileSync(join(bad, '.git', 'HEAD'), 'this is not a HEAD git can read\n');
      writeFileSync(join(bad, '.git', 'config'), '[core]\n\trepositoryformatversion = 0\n\tbare = false\n');
      const dest = join(w.base, 'dest-only');
      const id = scanned(w, { root: only, out: join(w.base, 'out-only'), dest });
      approve(w, id);
      const r = inboxRun(w, 'carry-out', { id });
      expect(text(r)).toContain('restore check: ');
      const restore = receiptAt(dest)['restoreCheck'] as Record<string, unknown>;
      const detail = String(restore['detail']);
      expect(detail).not.toContain('no checkout had commits on no remote');
      expect(detail).toContain('1 checkout was not read');
    },
    T,
  );

  it(
    'MEDIUM (T18/W5): the restore statements make no claim about what a remote holds, in the receipt or the output',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code, text(r)).toBe(0);
      const claims = /remotes? (?:hold|holds|still)|remote copies|on the remote/i;
      expect(String(receiptOf(w)['restoreStatement'])).toBe(RESTORE_STATEMENT);
      expect(RESTORE_STATEMENT).not.toMatch(claims);
      expect(RESTORE_STATEMENT).toContain('on this machine');
      expect(text(r)).not.toMatch(claims);
    },
    T,
  );

  it(
    'reviewer T19/F03: a report path whose existing part cannot be placed is refused before anything is created',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const reportFile = join(w.out, 'report.json');
      const files: BackupFiles = { ...w.files, realPath: (p) => (norm(p) === norm(reportFile) ? null : w.files.realPath(p)) };
      const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
      expect(r.code, text(r)).toBe(2);
      expect(text(r)).toContain('the report path the card names is refused');
      expect(existsSync(w.dest)).toBe(false);
      expect(stateOf(w, id)).toBe('approved');
      expect(existsSync(claimPathOf(w.gov, 'rbt', id))).toBe(false);
    },
    T,
  );

  it(
    'reviewer T19/F03: a backup folder whose existing prefix cannot be placed is refused before anything is created',
    () => {
      const w = world();
      const extra = join(w.base, 'extra');
      mkdirSync(extra);
      const dest = join(extra, 'backups');
      const id = scanned(w, { dest });
      approve(w, id);
      const files: BackupFiles = { ...w.files, realPath: (p) => (norm(p) === norm(extra) ? null : w.files.realPath(p)) };
      const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
      expect(r.code, text(r)).toBe(2);
      expect(text(r)).toContain('no longer resolves to the folder that was approved');
      expect(existsSync(dest)).toBe(false);
      expect(stateOf(w, id)).toBe('approved');
      expect(existsSync(claimPathOf(w.gov, 'rbt', id))).toBe(false);
    },
    T,
  );

  it(
    'LOW (T05): a backup folder whose parent became a junction after the approval is refused, and nothing is written where the junction points',
    () => {
      const w = world();
      const mid = join(w.base, 'mid');
      mkdirSync(mid);
      const id = scanned(w, { dest: join(mid, 'backups') });
      approve(w, id);
      const elsewhere = join(w.base, 'elsewhere');
      mkdirSync(elsewhere);
      rmSync(mid, { recursive: true, force: true });
      symlinkSync(elsewhere, mid, 'junction');
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code, text(r)).toBe(2);
      expect(text(r)).toContain('no longer resolves to the folder that was approved');
      expect(readdirSync(elsewhere)).toEqual([]);
      expect(stateOf(w, id)).toBe('approved');
    },
    T,
  );

  it(
    'LOW (T17): a scratch folder that cannot be made is reported, no folder is made, and the bundles and receipt still stand',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const files: BackupFiles = { ...w.files, makeScratchDir: () => ({ ok: false, unproven: null }) };
      const r = inboxRun(w, 'carry-out', { id }, { backupFiles: files });
      expect(r.code, text(r)).toBe(2);
      expect(text(r)).toContain('restore check: no scratch folder could be made');
      expect(stateOf(w, id)).toBe('failed');
      expect(w.scratch).toEqual([]);
      expect(existsSync(join(w.dest, RECEIPT_FILE))).toBe(true);
    },
    T,
  );

  it(
    'LOW (T17): a scratch repository that git cannot create is reported, its folder is removed, and the card is failed',
    () => {
      const w = world();
      const id = scanned(w);
      approve(w, id);
      const sys: System = {
        ...w.sys,
        exec: (cmd, args, options) => (args.includes('init') && args.includes('--bare') ? { code: 1, stdout: '', stderr: 'injected: init refused' } : w.sys.exec(cmd, args, options)),
      };
      const r = inbox({ sys, root: w.gov } as CommandContext, { id }, ['carry-out'], deps(w));
      expect(r.code, text(r)).toBe(2);
      expect(stateOf(w, id)).toBe('failed');
      const restore = receiptOf(w)['restoreCheck'] as Record<string, unknown>;
      expect(restore['passed']).toBe(false);
      expect(String(restore['detail'])).toContain('git could not answer an empty scratch repository');
      expect(w.scratch.length).toBe(1);
      expect(existsSync(w.scratch[0] as string)).toBe(false);
    },
    T,
  );
});

function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (abs: string, rel: string): void => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const r = rel === '' ? e.name : `${rel}/${e.name}`;
      const p = join(abs, e.name);
      if (e.name === '.git' && e.isDirectory()) {
        for (const k of ['index', 'HEAD', 'packed-refs', 'config']) if (existsSync(join(p, k))) out[`${r}/${k}`] = sha(readFileSync(join(p, k)));
        if (existsSync(join(p, 'refs'))) walk(join(p, 'refs'), `${r}/refs`);
        continue;
      }
      if (e.isDirectory()) walk(p, r);
      else out[r] = sha(readFileSync(p));
    }
  };
  walk(dir, '');
  return out;
}

describe('F75 repair: carry-out of a report with a non-default limit, and of stopped or edited reports', () => {
  /**
   * A backup-copy card for a report the check would refuse to put a card on, written exactly as the builder would
   * write it, but without the builder's refusals: the only way to test what carry-out itself refuses.
   */
  function uncheckedCard(w: World, report: BackupReport, reportPath: string, body: string, name: string): string {
    const sha = sha256OfText(body);
    const texts = backupCardTexts(report.totals);
    const card = {
      project: 'projectos',
      employee: BACKUP_CARD_EMPLOYEE,
      category: 'internal',
      kind: BACKUP_CARD_KIND,
      what: texts.what,
      why: texts.why,
      cost: { amountPence: 0, display: '£0' },
      risk: 'low',
      reversible: true,
      exactPayload: buildBackupPayload(report, reportPath, sha),
      sourceRef: { phaseId: BACKUP_PHASE_ID, ruleId: BACKUP_RULE_ID, evidenceRefs: [`backup-check report sha256 ${sha}`] },
    };
    const file = join(w.base, `card-${name}.json`);
    writeFileSync(file, JSON.stringify(card));
    return file;
  }
  /** Links the walk does not follow: three folders named link-n, each reported as a link. */
  function linkedFiles(w: World): BackupFiles {
    return { ...w.files, kindOf: (p) => (basename(p).startsWith('link-') ? 'link' : w.files.kindOf(p)) };
  }

  it('carry-out accepts a report written with --max-folders 1000 and carries it out', () => {
    const w = world();
    const r0 = rbt(w.ctx, ['backup-check', '--root', w.root, '--out', w.out, '--card', w.cardFile, '--dest', w.dest, '--max-folders', '1000'], { identity, files: w.files, limits: BACKUP_LIMITS });
    expect(r0.code, text(r0)).toBe(0);
    expect(readReport(join(w.out, 'report.json')).limits.maxFolders).toBe(1000);
    const id = created(w, w.cardFile);
    approve(w, id);
    const r = inboxRun(w, 'carry-out', { id });
    expect(r.code, text(r)).toBe(0);
    expect(text(r)).toContain(`DONE ${id}`);
  });

  it('carry-out refuses a report stopped at maxListEntries, and one stopped at a non-default maxFolders', () => {
    const w = world();
    for (const d of ['link-1', 'link-2', 'link-3']) mkdirSync(join(w.root, d));
    const limits2 = { ...BACKUP_LIMITS, maxListEntries: 2 };
    // A stopped run refuses its card (exit 2) and still writes the report; --dest goes with --card.
    const r0 = rbt(w.ctx, ['backup-check', '--root', w.root, '--out', w.out, '--card', join(w.base, 'unused-card.json'), '--dest', w.dest], { identity, files: linkedFiles(w), limits: limits2 });
    expect(r0.code, text(r0)).toBe(2);
    const reportPath = join(w.out, 'report.json');
    const listBody = readFileSync(reportPath, 'utf8');
    expect(readReport(reportPath).scanLimitsReached).toEqual(['maxListEntries (2)']);
    const id = created(w, uncheckedCard(w, readReport(reportPath), reportPath, listBody, 'list-stop'));
    approve(w, id);
    const r = inboxRun(w, 'carry-out', { id }, { backupLimits: limits2 });
    expect(r.code).not.toBe(0);
    expect(text(r)).toContain('a scan limit stopped the scan');
    expect(text(r)).not.toContain(`DONE ${id}`);

    const w2 = world();
    const r1 = rbt(w2.ctx, ['backup-check', '--root', w2.root, '--out', w2.out, '--card', join(w2.base, 'unused-card.json'), '--dest', w2.dest, '--max-folders', '2'], { identity, files: w2.files, limits: BACKUP_LIMITS });
    expect(r1.code, text(r1)).toBe(2);
    const folderPath = join(w2.out, 'report.json');
    const folderBody = readFileSync(folderPath, 'utf8');
    expect(readReport(folderPath).scanLimitsReached).toEqual(['maxFolders (2)']);
    const id2 = created(w2, uncheckedCard(w2, readReport(folderPath), folderPath, folderBody, 'folder-stop'));
    approve(w2, id2);
    const r2 = inboxRun(w2, 'carry-out', { id: id2 });
    expect(r2.code).not.toBe(0);
    expect(text(r2)).toContain('a scan limit stopped the scan');
  });

  it('carry-out refuses an edited report whose list at the limit lost its maxListEntries name', () => {
    const w = world();
    for (const d of ['link-1', 'link-2', 'link-3']) mkdirSync(join(w.root, d));
    const limits2 = { ...BACKUP_LIMITS, maxListEntries: 2 };
    // A stopped run refuses its card (exit 2) and still writes the report; --dest goes with --card.
    const r0 = rbt(w.ctx, ['backup-check', '--root', w.root, '--out', w.out, '--card', join(w.base, 'unused-card.json'), '--dest', w.dest], { identity, files: linkedFiles(w), limits: limits2 });
    expect(r0.code, text(r0)).toBe(2);
    const stopped = readReport(join(w.out, 'report.json'));
    // The stop's own lists, the name stripped, the totals and statements made to match: a report that claims to be complete.
    const stripped = buildReport(stopped.createdAt, stopped.roots, stopped.destination, stopped.checkouts, { foldersNotListed: stopped.foldersNotListed, linksNotFollowed: stopped.linksNotFollowed, limitsReached: [] }, limits2);
    const dir = join(w.base, 'out-stripped');
    mkdirSync(dir);
    const path = join(dir, 'report.json');
    const body = reportText(stripped);
    writeFileSync(path, body);
    expect(buildBackupCard(stripped, path, sha256OfText(body), 'projectos').ok).toBe(false);
    const id = created(w, uncheckedCard(w, stripped, path, body, 'stripped'));
    approve(w, id);
    const r = inboxRun(w, 'carry-out', { id }, { backupLimits: limits2 });
    expect(r.code).not.toBe(0);
    expect(text(r)).toContain('does not name that scan limit');
    expect(text(r)).not.toContain(`DONE ${id}`);
  });
});

/**
 * F75 SLICE 2 IN CARRY-OUT (F75B-01): the per-working-copy settings extension and config.worktree, through the
 * approved card, the bundle, the restore check and the receipt. Real git, as the other carry-out tests are.
 */
describe('inbox carry-out: the per-working-copy settings extension (F75 slice 2)', () => {
  it(
    'a checkout with format version 1, extensions.worktreeConfig and a plain allowed config.worktree is copied: bundle verified, restore check passed, card done',
    () => {
      const w = world();
      g(w.ahead, 'config', 'core.repositoryformatversion', '1');
      g(w.ahead, 'config', 'extensions.worktreeConfig', 'true');
      g(w.ahead, 'config', '--worktree', 'user.name', 'Worktree Person');
      const id = scanned(w);
      approve(w, id);
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code, text(r)).toBe(0);
      expect(text(r)).toContain(`DONE ${id}`);
      expect(stateOf(w, id)).toBe('done');
      const aheadFile = bundleNameFor(0, w.ahead);
      g(w.ahead, 'bundle', 'verify', join(w.dest, aheadFile));
      const bundles = receiptOf(w)['bundles'] as { file: string; verified: boolean; fullyWritten: boolean }[];
      expect(bundles.find((b) => b.file === aheadFile)).toMatchObject({ verified: true, fullyWritten: true });
      expect(auditDetail(w, id, 'executed')).toContain('restore check: passed');
    },
    T,
  );

  it(
    'a checkout that gains a forbidden config.worktree after the approval is not read: no git call runs in it, nothing is copied from it, and the card is failed',
    () => {
      const cases: [string, string][] = [
        ['[core]\n\tworktree = ..\n', 'setting-not-allowed'],
        ['[include]\n\tpath = local.cfg\n', 'include'],
      ];
      for (const [forbidden, category] of cases) {
        const w = world();
        g(w.ahead, 'config', 'core.repositoryformatversion', '1');
        g(w.ahead, 'config', 'extensions.worktreeConfig', 'true');
        const id = scanned(w);
        approve(w, id);
        writeFileSync(join(w.ahead, '.git', 'config.worktree'), forbidden);
        const before = w.calls.length;
        const { r } = watchedCarryOut(w, id);
        expect([forbidden, r.code]).toEqual([forbidden, 2]);
        expect(stateOf(w, id)).toBe('failed');
        expect([forbidden, text(r).includes(`unsupported arrangement (${category})`), text(r).includes('config.worktree')]).toEqual([forbidden, true, true]);
        const inAhead = w.calls.slice(before).filter((c) => c.args.includes(w.ahead));
        expect([forbidden, inAhead]).toEqual([forbidden, []]);
        expect(existsSync(join(w.dest, bundleNameFor(0, w.ahead)))).toBe(false);
      }
    },
    3 * T,
  );

  it(
    'carry-out accepts an approved card whose report carries the statement from before this slice (PREVIOUS_SUPPORTED_STATEMENT)',
    () => {
      const w = world();
      // --card and --dest go together: the card written here is not added to the inbox; the test builds its own card below.
      const checked = rbt(w.ctx, ['backup-check', '--root', w.root, '--out', w.out, '--card', join(w.base, 'unused-card.json'), '--dest', w.dest], { identity, files: w.files, limits: BACKUP_LIMITS });
      expect(checked.code, text(checked)).toBe(0);
      const report = readReport(join(w.out, 'report.json'));
      expect(report.supportedStatement).not.toBe(PREVIOUS_SUPPORTED_STATEMENT);
      const previous: BackupReport = { ...report, supportedStatement: PREVIOUS_SUPPORTED_STATEMENT };
      const id = created(w, cardFrom(w, previous, 'previous-statement'));
      approve(w, id);
      const r = inboxRun(w, 'carry-out', { id });
      expect(r.code, text(r)).toBe(0);
      expect(text(r)).toContain(`DONE ${id}`);
      expect(stateOf(w, id)).toBe('done');
    },
    T,
  );
});
