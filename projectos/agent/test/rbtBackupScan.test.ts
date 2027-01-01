/**
 * PROJECTOS-RBT-BACKUP-CHECK1A, part 1: `projectos rbt backup-check`, over real git checkouts made here.
 *
 * Five checkouts under one root: two commits on no remote; changed files only; no remote; fully pushed;
 * and a folder git cannot read. The report must give exactly their counts, be written only under --out,
 * and reading them must change nothing in any of them: not the index bytes, not a ref, not a working file.
 * Around it: network and device paths refused before use (criterion 11), the one revision selection
 * (criterion 12), nothing silently incomplete (criterion 13), partial clones (criterion 14), the scan
 * limits (criterion 15) and the card file's place (criterion 18); and the structure of
 * docs/rbt-backup-check-structure.md: S1 (one supported-checkout rule, one test per category), S2 (one
 * fixed git environment), S3 (one report contract, each limit at and past its boundary), S4 (one ledger)
 * and S5 (one way to classify a folder), with a regression test for each of the six findings ECC-01..06.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inbox as core } from '@projectos/core';
import type { CommandContext } from '../src/context.js';
import { PLATFORM_REFUSAL, rbt as rbtCommand, type RbtCommandDeps } from '../src/commands/rbt.js';
import { nodeSystem, resolveBoundGit, type ExecOptions, type ExecResult, type System } from '../src/system.js';
import {
  BACKUP_LIMITS,
  COPY_STATEMENT,
  EMPTY_SET_SHA256,
  GIT_BASE_CONFIG,
  GIT_FIXED_ARGS,
  GIT_ISOLATION,
  GIT_READ_TIMEOUT_MS,
  IDENTITY_NOT_READ,
  Ledger,
  MARKER_NOT_INSPECTED,
  MAX_SCAN_FOLDERS_CEILING,
  REMOTE_TRACKING_STATEMENT,
  REPORT_FILE,
  S1_ALLOWED_SETTINGS,
  SELECTION_STATEMENT,
  STATUS_STATEMENT,
  PREVIOUS_SUPPORTED_STATEMENT,
  SUPPORTED_STATEMENT,
  UNRESOLVED_PREFIX,
  buildBackupCard,
  buildReport,
  conclusive,
  conclusivelyAbsent,
  giveBackReservation,
  usableIdentity,
  type CheckoutEntry,
  findCheckouts,
  folderIdFromStat,
  foldCase,
  gitBool,
  isInsidePath,
  localAbsoluteProblem,
  makeDirsLedgered,
  namesWindowsDevice,
  nodeBackupFiles,
  notReadEntry,
  parseReport,
  parseSupportedSettings,
  pathProblem,
  placeOf,
  reportProblem,
  reportText,
  runGit,
  samePath,
  sha256OfText,
  scanCheckout,
  selectionArgs,
  selectionOf,
  settingsVerdict,
  supportedCheckoutProblem,
  takeBackDirs,
  takeBackStray,
  writeHeldText,
  type BackupFiles,
  type BackupLimits,
  type BackupReport,
  type NotRead,
} from '../src/rbt/backupScan.js';

/**
 * THE COMMAND AS ON THE SUPPORTED PLATFORM (F12). Production refuses off Windows; these tests exercise the
 * command's behaviour there, so they say the platform is Windows unless a test gives another answer.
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

/** The settings `git init` writes on this platform, as an ordinary checkout has them. */
const PLAIN_CONFIG = '[core]\n\trepositoryformatversion = 0\n\tfilemode = false\n\tbare = false\n\tlogallrefupdates = true\n';

/**
 * A `.git` folder with the standard layout and the given settings, made by hand so a test can give it any
 * arrangement. Its HEAD names a branch; it holds no commit.
 */
function handRepo(dir: string, config: string = PLAIN_CONFIG, head = 'ref: refs/heads/main\n'): string {
  const git = join(dir, '.git');
  mkdirSync(join(git, 'objects', 'info'), { recursive: true });
  mkdirSync(join(git, 'refs', 'heads'), { recursive: true });
  writeFileSync(join(git, 'HEAD'), head);
  writeFileSync(join(git, 'config'), config);
  return git;
}

export interface Clients {
  readonly base: string;
  readonly origin: string;
  readonly root: string;
  readonly ahead: string;
  readonly changed: string;
  readonly noRemote: string;
  readonly pushed: string;
  readonly unreadable: string;
}

/** The five checkouts of the acceptance criteria, under `root`; the shared origin lives outside it. */
function clients(): Clients {
  const base = tmp('projectos-rbt-scan-');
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
  mkdirSync(unreadable);
  handRepo(unreadable, PLAIN_CONFIG, 'this is not a HEAD git can read\n');
  writeFileSync(join(unreadable, 'work.txt'), 'git cannot read this folder\n');

  return { base, origin, root, ahead, changed, noRemote, pushed, unreadable };
}

const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

/** The index bytes, HEAD, config, packed refs, every loose ref, and every working file, each by its sha-256. */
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

interface Call {
  readonly cmd: string;
  readonly args: readonly string[];
  readonly options: ExecOptions | undefined;
}
function watched(): { sys: System; calls: Call[] } {
  const calls: Call[] = [];
  const sys: System = {
    ...nodeSystem,
    exec: (cmd, args, options) => {
      calls.push({ cmd, args: [...args], options });
      return nodeSystem.exec(cmd, args, options);
    },
  };
  return { sys, calls };
}

/**
 * Every path-like string any method of `target` is given, recorded in `seen`: to prove a path was never
 * used. The text of a file being written is not a path, so a string that starts with `{` or holds a line
 * break is not recorded.
 */
const pathLike = (s: string): boolean => !s.trimStart().startsWith('{') && !s.includes('\n');
export function spied<T extends object>(target: T, seen: string[]): T {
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
export const touched = (seen: readonly string[], marker: string): boolean => seen.some((s) => norm(s).includes(norm(marker)));

const identity = () => ({ tenant: 'rbt', project: 'projectos' });
function check(sys: System, gov: string, argv: readonly string[], files: BackupFiles = nodeBackupFiles, limits: BackupLimits = BACKUP_LIMITS) {
  return rbt({ sys, root: gov } as CommandContext, ['backup-check', ...argv], { identity, files, limits });
}
/** A report read back under the limits it declares (the contract refuses limits other than the reader's, F05). */
const readReport = (out: string): BackupReport => {
  const text = readFileSync(join(out, 'report.json'), 'utf8');
  const declared = (JSON.parse(text) as { limits?: BackupLimits }).limits ?? BACKUP_LIMITS;
  const parsed = parseReport(text, declared);
  if (!parsed.ok) throw new Error(parsed.problem);
  return parsed.report;
};
const entryOf = (report: BackupReport, name: string) => {
  const e = report.checkouts.find((x) => x.path.endsWith(name));
  if (e === undefined) throw new Error(`no entry for ${name}`);
  return e;
};
/** The git subcommands asked in one folder, in order. */
const askedIn = (calls: readonly Call[], dir: string): string[] => calls.filter((x) => x.args.includes(dir)).map((x) => x.args[x.args.indexOf(dir) + 1] as string);

/** S2: every git call starts with the fixed options, carries the fixed command-scope settings, the isolation and a time limit. */
export function expectFixedGit(call: Call): void {
  expect(call.cmd).toBe('git');
  expect(call.args.slice(0, GIT_FIXED_ARGS.length)).toEqual([...GIT_FIXED_ARGS]);
  expect(call.args.slice(GIT_FIXED_ARGS.length, GIT_FIXED_ARGS.length + 2 * GIT_BASE_CONFIG.length)).toEqual(GIT_BASE_CONFIG.flatMap((c) => ['-c', c]));
  // FILES7-ECC-01: EACH REQUIRED OVERRIDE IS ASSERTED ON ITS OWN, written out here rather than taken from the
  // production constants, so removing one from GIT_BASE_CONFIG or GIT_FIXED_ARGS fails this check.
  expect(call.args.slice(0, 2)).toEqual(['--no-optional-locks', '--no-replace-objects']);
  for (const setting of REQUIRED_GIT_OVERRIDES) expect([setting, scopedSettingsOf(call.args).includes(setting)]).toEqual([setting, true]);
  // THE SEAM'S ISOLATION IS ASKED FOR on every call (its environment is the System seam's own, fixed in system.ts).
  expect(call.options?.isolatedGit).toBeDefined();
  expect(call.options?.isolatedGit).toEqual(GIT_ISOLATION);
  expect(call.options?.timeoutMs ?? 0).toBeGreaterThan(0);
}

/** The command-scope settings of one git call: every value that follows a `-c`. */
function scopedSettingsOf(args: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i + 1 < args.length; i += 1) if (args[i] === '-c') out.push(args[i + 1] as string);
  return out;
}

/**
 * S2, written out independently of the production constants: no fsmonitor program, hooks looked for on the
 * null device, no protocol at all, and every standard transport refused by name.
 */
const REQUIRED_GIT_OVERRIDES: readonly string[] = [
  'core.fsmonitor=false',
  `core.hooksPath=${process.platform === 'win32' ? 'NUL' : '/dev/null'}`,
  'protocol.allow=never',
  'protocol.file.allow=never',
  'protocol.git.allow=never',
  'protocol.ssh.allow=never',
  'protocol.http.allow=never',
  'protocol.https.allow=never',
  'protocol.ftp.allow=never',
  'protocol.ftps.allow=never',
  'protocol.ext.allow=never',
  'protocol.fd.allow=never',
];

/** The words no report, card or receipt may use about work: protected, backed up, safe, secured. */
export const CLAIMS_PROTECTION = /\b(?:protect(?:ed|s|ion)?|back(?:ed)?[ -]up|safe(?:ly|guard(?:ed|s)?)?|secured?)\b/i;
export const COMMITS_COPIED = /commits copied: \d+/i;
export const COMMITS_SELECTED = /commits selected for copying: \d+/i;
export const CHANGED_NOT_COPIED = /changed files detected, not copied: \d+/i;

const T = 120_000;
const WIN = process.platform === 'win32';
const UNC = 'rbt-unc-server';
/** Network and device paths, each carrying a marker that must reach no filesystem or git call. */
/**
 * R10-01: a device name followed by spaces before an extension, a trailing dot or space, and a device name in
 * a middle component, each in an otherwise valid full local path.
 */
const DEVICE_COMPONENTS = ['NUL .txt', 'con .log', 'COM1  .x', 'aux.', 'LPT1 '];
const DEVICE_PATHS = WIN ? [...DEVICE_COMPONENTS.map((d) => `C:\\${UNC}-dev\\${d}`), `C:\\${UNC}-dev\\NUL .txt\\inner\\x`] : [];
const BAD_PATHS = [`\\\\${UNC}\\share\\x`, `//${UNC}/share/x`, `\\\\.\\${UNC}-pipe`, `\\\\?\\C:\\${UNC}-long`, WIN ? `C:\\${UNC}-dev\\NUL` : `/dev/${UNC}-dev`, ...DEVICE_PATHS];

describe('rbt backup-check over real checkouts', () => {
  it(
    'reports the exact counts of each checkout and the totals, and writes report.json only under --out',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const out = join(c.base, 'out');
      const { sys } = watched();
      const before = snapshot(c.root);
      const r = check(sys, gov, ['--root', c.root, '--out', out]);
      expect(r.code, r.lines.join('\n')).toBe(0);
      expect(readdirSync(out)).toEqual(['report.json']);
      expect(snapshot(c.root)).toEqual(before);
      expect(readdirSync(gov)).toEqual([]);

      const report = readReport(out);
      expect(report.checkouts.map((e) => e.path)).toEqual([c.ahead, c.changed, c.noRemote, c.pushed, c.unreadable].map((p) => realpathSync.native(p)));

      const ahead = entryOf(report, 'a-ahead');
      expect([ahead.readable, ahead.remotes, ahead.commitsOnNoRemote, ahead.changedFiles, ahead.untrackedFiles, ahead.changedOrUntrackedFiles]).toEqual([true, 1, 2, 0, 0, 0]);
      expect(ahead.newestCommitOnNoRemote).toBe(g(c.ahead, 'rev-parse', 'HEAD').trim());
      expect(typeof ahead.newestRemoteTrackingCommitAt).toBe('string');
      expect(ahead.remoteTrackingRefs).toBeGreaterThan(0);
      expect([ahead.headDetached, ahead.headUnborn, ahead.stashCopied]).toEqual([false, false, false]);

      const changed = entryOf(report, 'b-changed');
      expect([changed.readable, changed.remotes, changed.commitsOnNoRemote, changed.changedFiles, changed.untrackedFiles, changed.changedOrUntrackedFiles]).toEqual([true, 1, 0, 1, 1, 2]);
      expect(changed.newestCommitOnNoRemote).toBeNull();

      const noRemote = entryOf(report, 'c-noremote');
      expect([noRemote.readable, noRemote.remotes, noRemote.remoteTrackingRefs, noRemote.commitsOnNoRemote, noRemote.changedOrUntrackedFiles]).toEqual([true, 0, 0, 1, 0]);
      expect(noRemote.newestRemoteTrackingCommitAt).toBeNull();
      expect(noRemote.newestCommitOnNoRemote).toBe(g(c.noRemote, 'rev-parse', 'HEAD').trim());

      const pushed = entryOf(report, 'd-pushed');
      expect([pushed.readable, pushed.remotes, pushed.commitsOnNoRemote, pushed.changedOrUntrackedFiles]).toEqual([true, 1, 0, 0]);
      expect(typeof pushed.newestRemoteTrackingCommitAt).toBe('string');

      const unreadable = entryOf(report, 'e-unreadable');
      expect([unreadable.readable, unreadable.partialClone, unreadable.notReadKind, unreadable.unsupportedCategory]).toEqual([false, false, 'unreadable', null]);
      expect(unreadable.unreadableReason).toMatch(/git/);
      expect([unreadable.remotes, unreadable.commitsOnNoRemote, unreadable.changedOrUntrackedFiles]).toEqual([null, null, null]);

      expect(report.totals).toMatchObject({
        checkouts: 5,
        readable: 4,
        unreadable: 1,
        partialClonesNotRead: 0,
        unsupportedNotRead: 0,
        foldersNotListed: 0,
        scanLimitsReached: 0,
        checkoutsWithCommitsOnNoRemote: 2,
        commitsOnNoRemote: 3,
        changedFilesDetectedNotCopied: 2,
        complete: false,
      });
      // ONE UNREADABLE FOLDER MAKES THE RESULT INCOMPLETE, and the report says so in counts.
      expect(report.incompleteStatement).toContain('1 checkout could not be read');
      expect(report.selectionStatement).toBe(SELECTION_STATEMENT);
      expect(report.remoteTrackingStatement).toBe(REMOTE_TRACKING_STATEMENT);
      expect(report.supportedStatement).toBe(SUPPORTED_STATEMENT);
      expect(report.limits).toEqual(BACKUP_LIMITS);
      // FILTER DRIVERS ARE OFF FOR EVERY STATUS READ (S2): said per checkout and in the totals, and the
      // report says what the count is without calling it an upper bound (W2).
      for (const e of report.checkouts.filter((x) => x.readable)) expect(e.filtersSwitchedOff).toBe(true);
      expect(report.totals).toMatchObject({ checkoutsWithFiltersSwitchedOff: 4 });
      expect(report.statusStatement).toBe(STATUS_STATEMENT);
      expect(readFileSync(join(out, 'report.json'), 'utf8')).not.toMatch(/upper[ -]?bound/i);

      const shown = r.lines.join('\n');
      expect(shown).toContain('commits on no remote: 3');
      expect(shown).toContain('changed files detected, not copied: 2');
      expect(shown).toContain('INCOMPLETE');
      expect(shown).toContain(`Report sha256: ${sha(readFileSync(join(out, 'report.json')))}`);
    },
    T,
  );

  it(
    'reading never writes, and every git call of the scan is the one fixed form: options, command-scope settings, isolation and a time limit (criterion 2, S2)',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const { sys, calls } = watched();
      const readable = [c.ahead, c.changed, c.noRemote, c.pushed];
      const before = readable.map(snapshot);
      expect(before.every((s) => s['.git/index'] !== undefined)).toBe(true);
      expect(check(sys, gov, ['--root', c.root, '--out', join(c.base, 'out')]).code).toBe(0);
      expect(readable.map(snapshot)).toEqual(before);
      expect(calls.length).toBeGreaterThan(10);
      for (const call of calls) {
        expectFixedGit(call);
        // NO CALL OF THE CHECK ALLOWS ANY PROTOCOL BACK.
        expect(call.args.some((a) => /^protocol\..*allow=(?!never)/.test(a))).toBe(false);
      }
      // THE ISOLATION THE SEAM APPLIES: system and global settings replaced, replacement objects and lazy fetches off.
      expect(GIT_ISOLATION).toEqual({});
    },
    T,
  );

  it(
    'S1, criterion 14: does not read a partial clone under any of its three settings or a numeric true, keeps the partial-clone category with format version 1, and records a failing settings read as not read; no git call is made for any of them',
    () => {
      const cases: { keys: [string, string][]; kind: 'partial-clone' | 'unsupported' | null; category?: string }[] = [
        { keys: [['extensions.partialclone', 'origin']], kind: 'partial-clone' },
        { keys: [['remote.origin.promisor', 'true']], kind: 'partial-clone' },
        { keys: [['remote.origin.promisor', '2']], kind: 'partial-clone' },
        { keys: [['remote.origin.promisor', '0x1']], kind: 'partial-clone' },
        { keys: [['remote.origin.partialclonefilter', 'blob:none']], kind: 'partial-clone' },
        // A REMOTE WHOSE NAME HOLDS SPACES: its quoted subsection is read whole.
        { keys: [['remote.my origin.promisor', 'true']], kind: 'partial-clone' },
        { keys: [['remote.my old origin.partialclonefilter', 'blob:none']], kind: 'partial-clone' },
        // FORMAT VERSION 1 WITH extensions.partialclone: still a partial clone, never "format".
        { keys: [['core.repositoryformatversion', '1'], ['extensions.partialclone', 'origin']], kind: 'partial-clone' },
        // A VALUE GIT CANNOT READ AS YES OR NO: not classified with certainty, so not read.
        { keys: [['remote.origin.promisor', 'maybe']], kind: 'unsupported', category: 'unclassifiable-settings' },
        // ECC-F4-01: AN UNCLASSIFIABLE PROMISOR VALUE BEFORE A DEFINITIVE extensions.partialclone: a partial clone.
        { keys: [['remote.origin.promisor', 'invalid'], ['extensions.partialclone', 'origin']], kind: 'partial-clone' },
        // A REMOTE THAT IS NOT A PROMISOR is on the allow-list: the checkout is read.
        { keys: [['remote.origin.promisor', '0']], kind: null },
      ];
      for (const k of cases) {
        const c = clients();
        const gov = tmp('projectos-rbt-gov-');
        for (const [key, value] of k.keys) g(c.ahead, 'config', key, value);
        const { sys, calls } = watched();
        const out = join(c.base, 'out');
        expect(check(sys, gov, ['--root', c.root, '--out', out]).code).toBe(0);
        const report = readReport(out);
        const e = entryOf(report, 'a-ahead');
        expect([k.keys, e.readable, e.notReadKind, e.partialClone]).toEqual([k.keys, k.kind === null, k.kind, k.kind === 'partial-clone']);
        const dir = realpathSync.native(c.ahead);
        if (k.kind !== null) {
          expect(e.revisionSetSha256).toBeNull();
          expect(e.unreadableReason).toContain(k.kind === 'partial-clone' ? 'partial clone' : 'unsupported arrangement');
          if (k.category !== undefined) expect(e.unsupportedCategory).toBe(k.category);
          // S1 RUNS BEFORE ANY GIT CALL: none is made for this checkout, so none can need a missing object.
          expect(askedIn(calls, dir)).toEqual([]);
          expect(report.totals.complete).toBe(false);
        }
        expect(report.totals.partialClonesNotRead).toBe(k.kind === 'partial-clone' ? 1 : 0);
        expect([k.keys, report.totals.unsupportedNotRead]).toEqual([k.keys, k.kind === 'unsupported' ? 1 : 0]);
      }

      // A SETTINGS READ THAT FAILS: not read, and no git call.
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const config = join(realpathSync.native(c.ahead), '.git', 'config');
      const files: BackupFiles = { ...nodeBackupFiles, readBounded: (p, n) => (p === config ? { ok: false, problem: 'unreadable' } : nodeBackupFiles.readBounded(p, n)) };
      const { sys, calls } = watched();
      const out = join(c.base, 'out');
      expect(check(sys, gov, ['--root', c.root, '--out', out], files).code).toBe(0);
      const e = entryOf(readReport(out), 'a-ahead');
      expect([e.readable, e.notReadKind, e.unsupportedCategory]).toEqual([false, 'unsupported', 'cannot-inspect']);
      expect(askedIn(calls, realpathSync.native(c.ahead))).toEqual([]);
    },
    13 * T,
  );

  it('reads a boolean as git does, and gives each partial-clone setting its own category (criterion 14)', () => {
    for (const t of [null, 'true', 'YES', 'on', '1', '2', '-1', '0x10', '1k', '010']) expect([t, gitBool(t)]).toEqual([t, true]);
    for (const f of ['false', 'No', 'off', '', '0', '0x0', '00', '0k']) expect([f, gitBool(f)]).toEqual([f, false]);
    for (const x of ['maybe', 'truthy', '1.5', 'x1']) expect([x, gitBool(x)]).toEqual([x, null]);
    expect(settingsVerdict('[extensions]\n\tpartialclone = origin\n')?.kind).toBe('partial-clone');
    expect(settingsVerdict('[remote "a b\tc"]\n\tpartialclonefilter = blob:none\n')?.kind).toBe('partial-clone');
    expect(settingsVerdict('[remote "origin"]\n\tpromisor\n')?.kind).toBe('partial-clone');
    expect(settingsVerdict('[remote "origin"]\n\tpromisor = false\n')).toBeNull();
    // A PARTIAL-CLONE KEY IS LOOKED FOR FIRST, even after a key that is not on the list.
    expect(settingsVerdict('[core]\n\trepositoryformatversion = 1\n[filter "x"]\n\tclean = run-me\n[extensions]\n\tpartialClone = origin\n')?.kind).toBe('partial-clone');
    // ECC-F4-01: AN UNCLASSIFIABLE PROMISOR VALUE decides nothing while a later line makes it a partial clone,
    // whichever partial-clone key that is; alone, it is still not classified with certainty.
    expect(settingsVerdict('[remote "origin"]\n\tpromisor = invalid\n[extensions]\n\tpartialclone = origin\n')).toMatchObject({ kind: 'partial-clone', category: null });
    expect(settingsVerdict('[remote "origin"]\n\tpromisor = invalid\n[remote "other"]\n\tpartialclonefilter = blob:none\n')?.kind).toBe('partial-clone');
    expect(settingsVerdict('[remote "origin"]\n\tpromisor = invalid\n[remote "other"]\n\tpromisor = true\n')?.kind).toBe('partial-clone');
    expect(settingsVerdict('[remote "origin"]\n\tpromisor = invalid\n')).toMatchObject({ kind: 'unsupported', category: 'unclassifiable-settings' });
  });

  // F01 / T13: a refs/stash that EXISTS but does not resolve to a commit is not "no stash". Real git, real refs.
  it('refuses a stash ref that names a missing object, instead of reading the checkout as having no stash (F01, T13)', () => {
    const c = clients();
    const dir = join(c.base, 'stash-missing-object');
    cloneOf(c.origin, dir);
    writeFileSync(join(dir, '.git', 'refs', 'stash'), `${'0'.repeat(39)}1\n`);
    expect(selectionOf(nodeSystem, dir).ok).toBe(false);
    const entry = scanCheckout(nodeSystem, nodeBackupFiles, dir);
    expect(entry.readable).toBe(false);
    // THE PACKED FORM of the same damage (the ref held in packed-refs, not as a loose file) is refused the same way.
    rmSync(join(dir, '.git', 'refs', 'stash'));
    appendFileSync(join(dir, '.git', 'packed-refs'), `${'0'.repeat(39)}2 refs/stash\n`);
    expect(selectionOf(nodeSystem, dir).ok).toBe(false);
  });

  it('refuses a stash ref whose text is corrupt, instead of reading the checkout as having no stash (F01, T13)', () => {
    const c = clients();
    const dir = join(c.base, 'stash-corrupt-text');
    cloneOf(c.origin, dir);
    writeFileSync(join(dir, '.git', 'refs', 'stash'), 'this is not a ref git can read\n');
    expect(selectionOf(nodeSystem, dir).ok).toBe(false);
    const entry = scanCheckout(nodeSystem, nodeBackupFiles, dir);
    expect(entry.readable).toBe(false);
  });

  // R2-01: `for-each-ref refs/stash` also lists refs/stash/* (a prefix followed by a slash). Only the EXACT ref refs/stash is the stash.
  it('R2-01: reads a checkout whose only ref under refs/stash is a valid archive ref: no stash, and the selection works', () => {
    const c = clients();
    const dir = join(c.base, 'stash-archive-only');
    cloneOf(c.origin, dir);
    const head = g(dir, 'rev-parse', 'HEAD').trim();
    g(dir, 'update-ref', 'refs/stash/archive', head);
    const sel = selectionOf(nodeSystem, dir);
    expect(sel.ok).toBe(true);
    if (!sel.ok) return;
    expect([sel.selection.stash, sel.selection.args.includes('refs/stash')]).toEqual([false, false]);
    const entry = scanCheckout(nodeSystem, nodeBackupFiles, dir);
    expect([entry.readable, entry.stashCopied]).toEqual([true, false]);
  });

  it('R2-01: with a real stash and a valid archive ref, the stash is handled as before and the archive ref does not stop the read', () => {
    const c = clients();
    const dir = join(c.base, 'stash-and-archive');
    cloneOf(c.origin, dir);
    writeFileSync(join(dir, 'readme.txt'), 'stashed\n');
    g(dir, 'stash', '-q');
    // git refuses refs/stash/archive as a loose ref beside refs/stash (a file and a folder of one name), so the archive ref is packed.
    appendFileSync(join(dir, '.git', 'packed-refs'), `${g(dir, 'rev-parse', 'HEAD').trim()} refs/stash/archive\n`);
    const sel = selectionOf(nodeSystem, dir);
    expect(sel.ok).toBe(true);
    if (!sel.ok) return;
    expect([sel.selection.stash, sel.selection.args.includes('refs/stash')]).toEqual([true, true]);
    const entry = scanCheckout(nodeSystem, nodeBackupFiles, dir);
    expect([entry.readable, entry.stashCopied]).toEqual([true, true]);
  });

  it('R2-01: refuses a refs/stash that names a non-commit (a tree), as before', () => {
    const c = clients();
    const dir = join(c.base, 'stash-tree');
    cloneOf(c.origin, dir);
    g(dir, 'update-ref', 'refs/stash', g(dir, 'rev-parse', 'HEAD^{tree}').trim());
    expect(selectionOf(nodeSystem, dir).ok).toBe(false);
    expect(scanCheckout(nodeSystem, nodeBackupFiles, dir).readable).toBe(false);
  });

  // R2-01 choice: a damaged ref UNDER refs/stash/ (not the stash itself) makes the ref listing inconclusive (git warns or
  // exits 128 on it), so the checkout is not read. The stash is not affected; the listing is (F01: ref listing is judged by its output).
  it('R2-01: a damaged ref under refs/stash/ makes the listing inconclusive, so the checkout is not read (F01, T13)', () => {
    const c = clients();
    const loose = join(c.base, 'stash-damaged-loose');
    cloneOf(c.origin, loose);
    mkdirSync(join(loose, '.git', 'refs', 'stash'), { recursive: true });
    writeFileSync(join(loose, '.git', 'refs', 'stash', 'bad'), 'this is not a ref git can read\n');
    expect(selectionOf(nodeSystem, loose).ok).toBe(false);
    expect(scanCheckout(nodeSystem, nodeBackupFiles, loose).readable).toBe(false);
    const missing = join(c.base, 'stash-damaged-archive');
    cloneOf(c.origin, missing);
    appendFileSync(join(missing, '.git', 'packed-refs'), `${'0'.repeat(39)}9 refs/stash/archive\n`);
    expect(selectionOf(nodeSystem, missing).ok).toBe(false);
    expect(scanCheckout(nodeSystem, nodeBackupFiles, missing).readable).toBe(false);
  });

  it(
    'counts a detached HEAD, a tag-only commit and the newest stash entry in checkouts that have remotes, names older stash entries, and reads an unborn HEAD (criterion 12)',
    () => {
      const c = clients();
      const root = join(c.base, 'selection');
      mkdirSync(root);
      const detached = join(root, 'a-detached');
      cloneOf(c.origin, detached);
      g(detached, 'checkout', '-q', '--detach');
      commitFile(detached, 'd.txt', 'd\n', 'on a detached head');
      const tagged = join(root, 'b-tagged');
      cloneOf(c.origin, tagged);
      commitFile(tagged, 't.txt', 't\n', 'kept only by a tag');
      g(tagged, 'tag', 'keep');
      g(tagged, 'reset', '-q', '--hard', 'HEAD~1');
      const stashed = join(root, 'c-stashed');
      cloneOf(c.origin, stashed);
      writeFileSync(join(stashed, 'readme.txt'), 'first stash\n');
      g(stashed, 'stash', '-q');
      writeFileSync(join(stashed, 'readme.txt'), 'second stash\n');
      g(stashed, 'stash', '-q');
      const unborn = join(root, 'd-unborn');
      gitAt('init', '-q', '-b', 'main', unborn);
      writeFileSync(join(unborn, 'new.txt'), 'new\n');

      const gov = tmp('projectos-rbt-gov-');
      const out = join(c.base, 'out');
      const r = check(watched().sys, gov, ['--root', root, '--out', out]);
      expect(r.code, r.lines.join('\n')).toBe(0);
      const report = readReport(out);

      const d = entryOf(report, 'a-detached');
      expect([d.readable, d.remotes, d.headDetached, d.commitsOnNoRemote]).toEqual([true, 1, true, 1]);
      expect(d.newestCommitOnNoRemote).toBe(g(detached, 'rev-parse', 'HEAD').trim());

      const t = entryOf(report, 'b-tagged');
      expect([t.readable, t.remotes, t.headDetached, t.commitsOnNoRemote]).toEqual([true, 1, false, 1]);
      expect(t.newestCommitOnNoRemote).toBe(g(tagged, 'rev-parse', 'keep^{commit}').trim());

      const s = entryOf(report, 'c-stashed');
      // THE NEWEST STASH ENTRY: its own commit and the index commit it records.
      expect([s.readable, s.remotes, s.stashCopied, s.commitsOnNoRemote, s.changedOrUntrackedFiles]).toEqual([true, 1, true, 2, 0]);
      expect(s.olderStashEntriesNotCopied).toEqual(['stash@{1}']);

      const u = entryOf(report, 'd-unborn');
      expect([u.readable, u.headUnborn, u.commitsOnNoRemote, u.untrackedFiles, u.newestCommitOnNoRemote]).toEqual([true, true, 0, 1, null]);

      expect(report.totals).toMatchObject({ checkouts: 4, readable: 4, commitsOnNoRemote: 4, complete: true });
      expect(report.incompleteStatement).toBeNull();
    },
    T,
  );

  it(
    'S5: finds a checkout at any depth up to the limit, including one inside node_modules, and walks a root named inside a checkout',
    () => {
      const c = clients();
      const deep = join(c.root, 'one', 'two', 'three', 'four', 'five', 'deep');
      mkdirSync(deep, { recursive: true });
      gitAt('init', '-q', '-b', 'main', deep);
      commitFile(deep, 'd.txt', 'd\n', 'd');
      const hidden = join(c.root, 'node_modules', 'kept');
      mkdirSync(hidden, { recursive: true });
      gitAt('init', '-q', '-b', 'main', hidden);
      commitFile(hidden, 'h.txt', 'h\n', 'h');
      const listed = findCheckouts(nodeBackupFiles, [c.root], BACKUP_LIMITS);
      expect(listed.checkouts.map((x) => x.path)).toContain(deep);
      // A CHECKOUT INSIDE node_modules IS NEVER SILENTLY LEFT OUT (criterion 15): no subtree is skipped by name.
      expect(listed.checkouts.map((x) => x.path)).toContain(hidden);
      expect(listed.limitsReached).toEqual([]);
      // AN ACTUAL GIT FOLDER IS NOT WALKED: nothing inside one is named a checkout or a folder not listed.
      expect(listed.checkouts.some((x) => norm(x.path).includes('/.git'))).toBe(false);
      expect(listed.foldersNotListed).toEqual([]);
      const gov = tmp('projectos-rbt-gov-');
      const out = join(c.base, 'out');
      expect(check(watched().sys, gov, ['--root', c.root, '--root', join(c.root, 'node_modules'), '--out', out]).code).toBe(0);
      const paths = readReport(out).checkouts.map((e) => e.path);
      expect(paths).toContain(realpathSync.native(deep));
      expect(paths).toContain(realpathSync.native(hidden));
      // EACH CHECKOUT ONCE, however many roots reach it.
      expect(new Set(paths).size).toBe(paths.length);
      expect(readReport(out).totals.checkouts).toBe(7);
      const twice = join(c.base, 'out-twice');
      expect(check(watched().sys, gov, ['--root', c.root, '--root', c.root, '--root', c.ahead, '--out', twice]).code).toBe(0);
      expect(readReport(twice).totals.checkouts).toBe(7);
      expect(readReport(twice).checkouts.map((e) => e.path)).toContain(realpathSync.native(hidden));
    },
    T,
  );

  it('S5, ECC-03: a folder named .GIT that is not the checkout’s own git folder is walked, and a checkout in it is found', () => {
    // THROUGH THE CLASSIFIER'S SEAM, since this platform's filesystem may fold case: `outer` holds its own
    // git folder `.git` and an ordinary folder named `.GIT` (a different folder) that holds a checkout.
    const base = tmp('projectos-rbt-dotgit-case-');
    const outer = join(base, 'outer');
    mkdirSync(outer);
    handRepo(outer);
    const elsewhere = join(base, 'elsewhere');
    const innerReal = join(elsewhere, 'inner');
    mkdirSync(innerReal, { recursive: true });
    handRepo(innerReal);
    const upper = join(outer, '.GIT');
    // CASE-SENSITIVE, as that filesystem is: `outer/.git` is not `outer/.GIT`.
    const mapped = (p: string): string => (p === upper || p.startsWith(`${upper}\\`) || p.startsWith(`${upper}/`) ? `${elsewhere}${p.slice(upper.length)}` : p);
    const files: BackupFiles = {
      ...nodeBackupFiles,
      kindOf: (p) => nodeBackupFiles.kindOf(mapped(p)),
      idOf: (p) => nodeBackupFiles.idOf(mapped(p)),
      listDir: (p) => (p === outer ? ['.git', '.GIT'] : nodeBackupFiles.listDir(mapped(p))),
    };
    const scan = findCheckouts(files, [outer], BACKUP_LIMITS);
    expect(scan.checkouts.map((x) => x.path)).toEqual([outer, join(upper, 'inner')]);
    expect(scan.foldersNotListed).toEqual([]);
    // The case-folded name alone never hides a subtree: the same `.GIT` with a different identity is walked;
    // a child whose identity cannot be read beside a git folder is named, not walked and not dropped.
    const noId: BackupFiles = { ...files, idOf: (p) => (p === upper ? null : files.idOf(p)) };
    const scan2 = findCheckouts(noId, [outer], BACKUP_LIMITS);
    expect(scan2.checkouts.map((x) => x.path)).toEqual([outer]);
    expect(scan2.foldersNotListed).toEqual([upper]);
  });

  it('SEC-03: two distinct checkouts whose paths differ only in letter case (a case-sensitive folder) are both found, told apart by identity', () => {
    // THROUGH THE CLASSIFIER'S SEAM, since this platform's filesystem may fold case: `p/Repo` and `p/repo`
    // are two different folders, each a checkout, as in a case-sensitive folder on Windows.
    const base = tmp('projectos-rbt-case-pair-');
    const parent = join(base, 'p');
    const upper = join(parent, 'Repo');
    mkdirSync(upper, { recursive: true });
    handRepo(upper);
    const otherReal = join(base, 'other-repo');
    mkdirSync(otherReal);
    handRepo(otherReal);
    const lower = join(parent, 'repo');
    const mapped = (p: string): string => (p === lower || p.startsWith(`${lower}\\`) || p.startsWith(`${lower}/`) ? `${otherReal}${p.slice(lower.length)}` : p);
    const files: BackupFiles = {
      ...nodeBackupFiles,
      kindOf: (p) => nodeBackupFiles.kindOf(mapped(p)),
      idOf: (p) => nodeBackupFiles.idOf(mapped(p)),
      listDir: (p) => (p === parent ? ['Repo', 'repo'] : nodeBackupFiles.listDir(mapped(p))),
    };
    const scan = findCheckouts(files, [parent], BACKUP_LIMITS);
    expect(scan.checkouts.map((x) => x.path)).toEqual([upper, lower]);
    expect(scan.foldersNotListed).toEqual([]);
    // THE SAME FOLDER REACHED TWICE IS STILL ONE: by its identity, through two roots.
    expect(findCheckouts(files, [parent, upper], BACKUP_LIMITS).checkouts.map((x) => x.path)).toEqual([upper, lower]);
    // A FILE ID OF 0 IS NO IDENTITY: two folders that both answer 0 are not merged.
    const zero: BackupFiles = { ...files, idOf: (p) => (p === upper || p === lower ? '7:0' : files.idOf(p)) };
    expect(findCheckouts(zero, [parent], BACKUP_LIMITS).checkouts.map((x) => x.path)).toEqual([upper, lower]);
  });

  it('SEC-03: the report contract names a checkout twice only for the very same text, never by folding case or slashes', () => {
    const at = (name: string): string => (WIN ? `C:\\rbt-sec03\\${name}` : `/rbt-sec03/${name}`);
    const entry = (path: string) => notReadEntry(path, { kind: 'unreadable', category: null, reason: 'not read in this test' });
    const scan = { foldersNotListed: [], linksNotFollowed: [], limitsReached: [] };
    const report = (paths: readonly string[]): unknown => JSON.parse(reportText(buildReport('2026-12-23T00:00:00.000Z', [at('')], null, paths.map(entry), scan, BACKUP_LIMITS)));
    expect(reportProblem(report([at('Repo'), at('repo')]), BACKUP_LIMITS)).toBeNull();
    expect(reportProblem(report([at('Repo'), at('Repo')]), BACKUP_LIMITS)).toContain('named twice');
  });

  it.skipIf(WIN)('SEC-01, SEC-03: on POSIX a backslash is part of a name: a link named `a\\b` is followed as one part, and `a\\b` and `a/b` are two checkouts', () => {
    const base = tmp('projectos-rbt-backslash-');
    // A LINK WHOSE NAME HOLDS A BACKSLASH: placing a path through it follows it, as the system opens it.
    const target = join(base, 'elsewhere');
    mkdirSync(target);
    symlinkSync(target, join(base, 'a\\b'));
    mkdirSync(join(base, 'a', 'b'), { recursive: true });
    const placed = placeOf(nodeBackupFiles, `${base}/a\\b/report.json`);
    expect(placed).toEqual({ ok: true, path: join(realpathSync.native(target), 'report.json') });
    expect(isInsidePath(`${base}/a\\b`, `${base}/a/b/x`)).toBe(false);
    expect(isInsidePath(`${base}/a/b`, `${base}/a\\b`)).toBe(false);
    // TWO CHECKOUTS, `c\d` and `c/d`, are both found.
    const root = join(base, 'root');
    const flat = join(root, 'c\\d');
    const nested = join(root, 'c', 'd');
    mkdirSync(flat, { recursive: true });
    mkdirSync(nested, { recursive: true });
    handRepo(flat);
    handRepo(nested);
    const found = findCheckouts(nodeBackupFiles, [root], BACKUP_LIMITS).checkouts.map((x) => x.path);
    expect(found).toContain(flat);
    expect(found).toContain(nested);
  });

  it('SEC-05: an empty alternates file holds no entry, and the checkout is supported', () => {
    const dir = join(tmp('projectos-rbt-alt-empty-'), 'repo');
    mkdirSync(dir);
    const git = handRepo(dir);
    writeFileSync(join(git, 'objects', 'info', 'alternates'), '');
    expect(supportedCheckoutProblem(nodeBackupFiles, dir)).toBeNull();
    writeFileSync(join(git, 'objects', 'info', 'alternates'), ' ');
    expect(supportedCheckoutProblem(nodeBackupFiles, dir)?.category).toBe('layout');
  });

  it(
    'a depth or folder limit that stops the scan is named, the report says it is incomplete, and no card is written (criterion 15)',
    () => {
      const c = clients();
      const deep = join(c.root, 'one', 'two', 'three', 'four', 'five', 'deep');
      mkdirSync(deep, { recursive: true });
      gitAt('init', '-q', '-b', 'main', deep);
      commitFile(deep, 'd.txt', 'd\n', 'd');
      const gov = tmp('projectos-rbt-gov-');
      const shallow: BackupLimits = { ...BACKUP_LIMITS, maxDepth: 3 };
      const out = join(c.base, 'out');
      const cardFile = join(c.base, 'card.json');
      const r = check(watched().sys, gov, ['--root', c.root, '--out', out, '--card', cardFile, '--dest', join(c.base, 'backups')], nodeBackupFiles, shallow);
      expect(r.code).toBe(2);
      expect(r.lines.join('\n')).toContain('maxDepth (3)');
      expect(r.lines.join('\n')).toContain('no card is written');
      expect(existsSync(cardFile)).toBe(false);
      const report = readReport(out);
      expect(report.scanLimitsReached).toEqual(['maxDepth (3)']);
      expect(report.limits.maxDepth).toBe(3);
      expect(report.totals.complete).toBe(false);
      expect(report.incompleteStatement).toContain('1 scan limit stopped the scan');
      expect(report.checkouts.map((e) => e.path)).not.toContain(realpathSync.native(deep));

      const few: BackupLimits = { ...BACKUP_LIMITS, maxFolders: 3 };
      const out2 = join(c.base, 'out2');
      const r2 = check(watched().sys, gov, ['--root', c.root, '--out', out2], nodeBackupFiles, few);
      expect(r2.code).toBe(0);
      expect(r2.lines.join('\n')).toContain('scan limit reached: maxFolders (3)');
      expect(readReport(out2).scanLimitsReached).toEqual(['maxFolders (3)']);
    },
    T,
  );

  it(
    'S5, criterion 13: a folder that cannot be listed is named, counted apart from an unreadable checkout, never taken as empty, and the card says the result is incomplete in counts only',
    () => {
      const c = clients();
      const hiddenParent = join(c.root, 'f-closed');
      const inner = join(hiddenParent, 'inside');
      mkdirSync(inner, { recursive: true });
      gitAt('init', '-q', '-b', 'main', inner);
      commitFile(inner, 'i.txt', 'i\n', 'i');
      const closed = realpathSync.native(hiddenParent);
      const files: BackupFiles = { ...nodeBackupFiles, listDir: (p) => (p === closed ? null : nodeBackupFiles.listDir(p)) };
      const gov = tmp('projectos-rbt-gov-');
      const out = join(c.base, 'out');
      const cardFile = join(c.base, 'card.json');
      const r = check(watched().sys, gov, ['--root', c.root, '--out', out, '--card', cardFile, '--dest', join(c.base, 'backups')], files);
      expect(r.code, r.lines.join('\n')).toBe(0);
      const report = readReport(out);
      expect(report.foldersNotListed).toEqual([closed]);
      expect(report.checkouts.map((e) => e.path)).not.toContain(realpathSync.native(inner));
      expect(report.totals).toMatchObject({ foldersNotListed: 1, unreadable: 1, complete: false });
      expect(report.incompleteStatement).toContain('1 folder could not be listed');
      expect(report.incompleteStatement).toContain('1 checkout could not be read');
      const card = JSON.parse(readFileSync(cardFile, 'utf8')) as Record<string, unknown>;
      const why = card['why'] as string;
      expect(why).toContain('This result is incomplete: 1 folder could not be listed and 1 checkout could not be read.');
      const payload = card['exactPayload'] as core.ExactPayload;
      expect(core.checkPlainEnglish({ what: card['what'] as string, why, summary: payload.summary as string })).toEqual([]);
      for (const name of ['f-closed', 'inside', 'e-unreadable', c.base]) expect(why).not.toContain(name);
      expect(payload.details).toMatchObject({ foldersNotListed: 1, complete: false });
    },
    T,
  );

  it('S5, criterion 13: an entry whose inspection fails is never taken as absent, and a .git that cannot be looked at is not read', { timeout: T }, () => {
    const c = clients();
    const hidden = join(c.root, 'f-hidden');
    mkdirSync(hidden);
    const marker = join(c.ahead, '.git');
    const files: BackupFiles = { ...nodeBackupFiles, kindOf: (p) => (p === hidden || p === marker ? 'uninspectable' : nodeBackupFiles.kindOf(p)) };
    const scan = findCheckouts(files, [c.root], BACKUP_LIMITS);
    // A child that could not be looked at is named with the folders not listed, never dropped.
    expect(scan.foldersNotListed).toContain(hidden);
    // A .git that could not be looked at is a checkout found, and S1 says it is not read.
    expect(scan.checkouts.map((x) => x.path)).toContain(c.ahead);
    expect(supportedCheckoutProblem(files, c.ahead)).toMatchObject({ kind: 'unsupported', category: 'cannot-inspect' });
    // A path with a part that cannot be looked at is not placed.
    expect(placeOf(files, join(hidden, 'x.json')).ok).toBe(false);
  });

  it(
    'refuses a network or device path for every flag before any filesystem or git call uses it (criterion 11)',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const good = { root: c.root, out: join(c.base, 'out'), card: join(c.base, 'card.json'), dest: join(c.base, 'backups') };
      for (const bad of BAD_PATHS) {
        for (const argv of [
          ['--root', bad, '--out', good.out],
          ['--root', good.root, '--out', bad],
          ['--root', good.root, '--out', good.out, '--card', bad, '--dest', good.dest],
          ['--root', good.root, '--out', good.out, '--card', good.card, '--dest', bad],
        ]) {
          const seen: string[] = [];
          const sys = spied(nodeSystem, seen);
          const files = spied(nodeBackupFiles, seen);
          const r = rbt({ sys, root: gov } as CommandContext, ['backup-check', ...argv], { identity, files });
          expect([bad, r.code]).toEqual([bad, 2]);
          expect(r.lines.join('\n')).toContain('is refused');
          expect(touched(seen, UNC)).toBe(false);
        }
      }
      expect(existsSync(good.out)).toBe(false);
    },
    T,
  );

  it('names a network share, a device and a stream as paths it does not use, and places a path without following a link to one', () => {
    for (const bad of BAD_PATHS) expect(pathProblem(bad)).not.toBeNull();
    expect(pathProblem('//server/share')).toContain('network');
    if (WIN) {
      expect(pathProblem('C:\\x\\con.txt')).toContain('device');
      expect(pathProblem('C:\\x\\file.txt:stream')).toContain('colon');
      expect(localAbsoluteProblem('\\x\\report.json')).toContain('drive');
    } else {
      expect(pathProblem('/dev/null')).toContain('device');
    }
    expect(pathProblem(join(tmpdir(), 'a', 'b'))).toBeNull();
    expect(localAbsoluteProblem('relative/report.json')).not.toBeNull();
    // A LINK THAT ALREADY EXISTS AND LEADS TO A SHARE is refused without the share being touched.
    const base = tmp('projectos-rbt-place-');
    const link = join(base, 'to-share');
    const seen: string[] = [];
    const files = spied<BackupFiles>({ ...nodeBackupFiles, kindOf: (p) => (p === link ? 'link' : nodeBackupFiles.kindOf(p)), linkTarget: (p) => (p === link ? `\\\\${UNC}\\share` : null) }, seen);
    const placed = placeOf(files, join(link, 'report.json'));
    expect(placed.ok).toBe(false);
    expect(touched(seen, UNC)).toBe(false);
    // An ordinary junction is followed to where it leads.
    const real = join(base, 'real');
    mkdirSync(real);
    symlinkSync(real, join(base, 'junction'), 'junction');
    expect(placeOf(nodeBackupFiles, join(base, 'junction', 'x.json'))).toEqual({ ok: true, path: join(real, 'x.json') });
  });

  // T05 / P4: an existing link whose target is drive-relative (`C:sub`) names a place relative to the current
  // directory of drive C, not the link's folder. Node rewrites such a target when it makes a link, so the link
  // is supplied through the injected seam (as the UNC link above is), and no file is touched.
  it('refuses an existing link whose target is drive-relative (C:sub) instead of resolving it against the current directory (T05, P4)', () => {
    const base = tmp('projectos-rbt-place-');
    const link = join(base, 'drive-relative');
    const seen: string[] = [];
    const files = spied<BackupFiles>({ ...nodeBackupFiles, kindOf: (p) => (p === link ? 'link' : nodeBackupFiles.kindOf(p)), linkTarget: (p) => (p === link ? 'C:sub' : null) }, seen);
    const placed = placeOf(files, join(link, 'report.json'));
    expect(placed.ok).toBe(false);
    if (WIN) expect(placed.ok ? '' : placed.problem).toContain('drive-relative');
  });

  // T10 / S2: `--card` takes the PRODUCTION identity chain (no `identity` override): its git calls against the
  // installation and the governed checkout must carry the fixed S2 arguments, command-scope configuration,
  // isolation and time limit, as every other git call of the command does.
  it('makes every git call of the production identity chain with the S2 fixed arguments, configuration, isolation and time limit (T10, S2)', () => {
    const c = clients();
    const gov = tmp('projectos-rbt-identity-');
    mkdirSync(join(gov, '.projectops'));
    copyFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '.projectops', 'project-config.json'), join(gov, '.projectops', 'project-config.json'));
    const { sys, calls } = watched();
    rbtCommand({ sys, root: gov } as CommandContext, ['backup-check', '--root', c.root, '--out', join(c.base, 'out-identity'), '--card', join(c.base, 'card-identity.json'), '--dest', join(c.base, 'dest-identity')], {
      platform: 'win32',
      files: nodeBackupFiles,
      limits: BACKUP_LIMITS,
    });
    const gits = calls.filter((x) => x.cmd === 'git');
    expect(gits.length).toBeGreaterThan(0);
    for (const x of gits) {
      expect(x.args.slice(0, GIT_FIXED_ARGS.length)).toEqual([...GIT_FIXED_ARGS]);
      for (const pair of GIT_BASE_CONFIG) expect(x.args).toContain(pair);
      expect(x.options?.timeoutMs).toBe(GIT_READ_TIMEOUT_MS);
      expect(x.options?.isolatedGit).toBeDefined();
    }
  });

  // T08 / T18: overlapping roots (`X` and `X\sub`) reach `X\sub` twice. Its unlisted folder and its link are named
  // once, and its folders count once against maxFolders.
  it('walks a folder reached through two overlapping roots once: its unlisted folder and link are named once, and it counts once against maxFolders (T08, T18)', () => {
    const base = tmp('projectos-rbt-overlap-');
    const x = join(base, 'x');
    const sub = join(x, 'sub');
    const closed = join(sub, 'closed');
    mkdirSync(closed, { recursive: true });
    const real = join(base, 'real');
    mkdirSync(real);
    symlinkSync(real, join(sub, 'junction'), 'junction');
    const files: BackupFiles = { ...nodeBackupFiles, listDir: (p) => (p === closed ? null : nodeBackupFiles.listDir(p)) };
    const once = findCheckouts(files, [x], BACKUP_LIMITS);
    const twice = findCheckouts(files, [x, sub], BACKUP_LIMITS);
    expect(once.foldersNotListed).toEqual([closed]);
    expect(once.linksNotFollowed).toEqual([join(sub, 'junction')]);
    expect(twice.foldersNotListed).toEqual([closed]);
    expect(twice.linksNotFollowed).toEqual([join(sub, 'junction')]);
    // x, sub and closed are three folders: a limit of three is reached only if sub is walked a second time.
    const atLimit = findCheckouts(files, [x, sub], { ...BACKUP_LIMITS, maxFolders: 3 });
    expect(atLimit.limitsReached).toEqual([]);
    expect(atLimit.foldersNotListed).toEqual([closed]);
  });

  // R2-02: a folder reached at a deeper level by one root is walked again when another root reaches it shallower, so the
  // checkout within the second root's allowance is found in BOTH orders, and no folder, link or checkout is counted twice.
  it('R2-02: finds a checkout within the allowance of the second of two overlapping roots, in both orders, counting each folder once (T08)', () => {
    const base = tmp('projectos-rbt-depth-');
    const x = join(base, 'x');
    const sub = join(x, 'sub');
    const closed = join(sub, 'closed');
    const repo = join(sub, 'repo');
    mkdirSync(closed, { recursive: true });
    mkdirSync(join(repo, '.git'), { recursive: true });
    const real = join(base, 'real');
    mkdirSync(real);
    const junction = join(sub, 'junction');
    symlinkSync(real, junction, 'junction');
    const files: BackupFiles = { ...nodeBackupFiles, listDir: (p) => (p === closed ? null : nodeBackupFiles.listDir(p)) };
    // x, sub, closed and repo are four folders: a limit of four is reached only if one of them is counted twice.
    const limits: BackupLimits = { ...BACKUP_LIMITS, maxDepth: 1, maxFolders: 4 };
    const xFirst = findCheckouts(files, [x, sub], limits);
    const subFirst = findCheckouts(files, [sub, x], limits);
    for (const r of [xFirst, subFirst]) {
      expect(r.checkouts.map((c) => c.path)).toEqual([repo]);
      expect(r.foldersNotListed).toEqual([closed]);
      expect(r.linksNotFollowed).toEqual([junction]);
      // NOTHING IS LEFT UNWALKED (sub's children are walked within sub's own allowance), so no limit is named, in either order.
      expect(r.limitsReached).toEqual([]);
    }
    // WHERE THE DEPTH CUT IS REAL, it is named: with root x alone, sub's children (depth 2 under x) are never walked.
    const alone = findCheckouts(files, [x], limits);
    expect([alone.checkouts.length, alone.limitsReached]).toEqual([0, ['maxDepth (1)']]);
    // A FOLDER WHOSE LISTING FAILS, reached by both roots, is named once in either order.
    const sublistFails: BackupFiles = { ...nodeBackupFiles, listDir: (p) => (p === sub ? null : nodeBackupFiles.listDir(p)) };
    for (const roots of [[x, sub], [sub, x]]) expect(findCheckouts(sublistFails, roots, limits).foldersNotListed).toEqual([sub]);
  });

  // R3-01: what a later, shallower visit of a folder finds is still told. A listing that succeeds when the folder is first
  // reached and fails when it is walked again is named (T08), and a folder the scan stopped at counts as never walked.
  it('R3-01: names a folder whose listing fails only on its second, shallower visit, and names maxDepth when the folder it cut was stopped at by maxFolders (T08)', () => {
    const base = tmp('projectos-rbt-revisit-');
    const x = join(base, 'x');
    const sub = join(x, 'sub');
    const repo = join(sub, 'repo');
    mkdirSync(join(repo, '.git'), { recursive: true });
    const limits: BackupLimits = { ...BACKUP_LIMITS, maxDepth: 1 };
    let listings = 0;
    const failsSecond: BackupFiles = { ...nodeBackupFiles, listDir: (p) => (p === sub && (listings += 1) > 1 ? null : nodeBackupFiles.listDir(p)) };
    const r = findCheckouts(failsSecond, [x, sub], limits);
    expect(listings).toBe(2);
    expect(r.checkouts).toEqual([]);
    expect(r.foldersNotListed).toEqual([sub]);
    // A link or an entry that cannot be looked at, seen only on the second visit, is named too, once.
    const real = join(base, 'real');
    mkdirSync(real);
    const junction = join(sub, 'junction');
    symlinkSync(real, junction, 'junction');
    let kinds = 0;
    const linkLater: BackupFiles = { ...nodeBackupFiles, kindOf: (p) => (p === junction && (kinds += 1) === 1 ? 'file' : nodeBackupFiles.kindOf(p)) };
    expect(findCheckouts(linkLater, [x, sub], limits).linksNotFollowed).toEqual([junction]);
    expect(findCheckouts(nodeBackupFiles, [x, sub], limits).linksNotFollowed).toEqual([junction]);
    // x and sub use the whole folder limit; repo, cut under x, is where the scan stops under sub: both limits are named.
    const stopped = findCheckouts(nodeBackupFiles, [x, sub], { ...limits, maxFolders: 2 });
    expect(stopped.checkouts).toEqual([]);
    expect([...stopped.limitsReached].sort()).toEqual(['maxDepth (1)', 'maxFolders (2)']);
  });

  it('R10-01: judges every path component on its own, so a device name with spaces before an extension, a trailing dot or a trailing space is refused', () => {
    // THE COMPONENT RULE, on every platform: the text before the first dot, trailing spaces removed, compared whole.
    for (const d of [...DEVICE_COMPONENTS, 'nul', 'Con', 'clock$', 'CONIN$ .x', 'com\u00b9 .y']) expect([d, namesWindowsDevice(d, false)]).toEqual([d, true]);
    for (const d of ['C:NUL', 'C:NUL .txt', 'c:con.log']) expect([d, namesWindowsDevice(d, true)]).toEqual([d, true]);
    for (const ok of ['nullable.txt', 'console', 'auxiliary', 'lpt10', 'com', 'x NUL', '.nul', 'C:NULL']) expect([ok, namesWindowsDevice(ok, true)]).toEqual([ok, false]);
    if (!WIN) return;
    // AS A COMPONENT OF AN OTHERWISE VALID FULL LOCAL PATH: last, or in the middle.
    for (const d of DEVICE_COMPONENTS) {
      expect([d, pathProblem(`C:\\x\\${d}`)]).toEqual([d, 'it names a device']);
      expect([d, pathProblem(`C:\\x\\${d}\\y\\z.json`)]).toEqual([d, 'it names a device']);
      expect([d, localAbsoluteProblem(`C:\\x\\${d}`)]).toEqual([d, 'it names a device']);
    }
    // WHERE THE PATH CHECK IS REACHED DIRECTLY, a drive-prefixed device name is refused as naming a device.
    expect(pathProblem('C:NUL')).toBe('it names a device');
    expect(pathProblem('C:NUL .txt')).toBe('it names a device');
    // ORDINARY NAMES THAT ONLY BEGIN WITH THOSE LETTERS are accepted as components.
    for (const ok of ['C:\\x\\nullable.txt', 'C:\\x\\console', 'C:\\x\\auxiliary\\', 'C:\\x\\auxiliary\\y.json']) expect([ok, pathProblem(ok)]).toEqual([ok, null]);
  });

  it('R10-01: a gitdir pointer that names a device through a spaced or drive-prefixed name is refused as naming a device, and not followed', () => {
    if (!WIN) return;
    const base = tmp('projectos-rbt-pointer-dev-');
    const pointers = [...DEVICE_COMPONENTS.map((d) => `C:\\${UNC}-dev\\${d}`), `C:\\${UNC}-dev\\NUL .txt\\inner`, 'C:NUL', 'C:NUL .txt'];
    pointers.forEach((target, i) => {
      const dir = join(base, `p${i}`);
      mkdirSync(dir);
      writeFileSync(join(dir, '.git'), `gitdir: ${target}\n`);
      const seen: string[] = [];
      const verdict = supportedCheckoutProblem(spied(nodeBackupFiles, seen), dir);
      expect([target, verdict?.kind, verdict?.category]).toEqual([target, 'unsupported', 'gitdir-pointer']);
      expect([target, verdict?.reason]).toEqual([target, expect.stringContaining('names a device')]);
      expect(touched(seen, `${UNC}-dev`)).toBe(false);
    });
  });

  it(
    'S1: records one checkout of every unsupported category as not read, with its category, counted, and with no git call made for it',
    () => {
      const c = clients();
      const root = join(c.base, 'arrangements');
      mkdirSync(root);
      const make = (name: string, config: string = PLAIN_CONFIG): { dir: string; git: string } => {
        const dir = join(root, name);
        mkdirSync(dir);
        return { dir, git: handRepo(dir, config) };
      };
      const expected: Record<string, string> = {};
      // gitdir-pointer: a pointer to a share is checked by the network rule and not followed; a local one is not followed either.
      const pointerNet = join(root, 'p-pointer-net');
      mkdirSync(pointerNet);
      writeFileSync(join(pointerNet, '.git'), `gitdir: //${UNC}/share/repo.git\n`);
      expected['p-pointer-net'] = 'gitdir-pointer';
      const pointerLocal = join(root, 'p-pointer-local');
      mkdirSync(pointerLocal);
      writeFileSync(join(pointerLocal, '.git'), 'gitdir: ../elsewhere/.git/worktrees/x\n');
      expected['p-pointer-local'] = 'gitdir-pointer';
      // link: the .git itself a junction, and a junction inside the git folder.
      const realGit = join(c.base, 'real-git');
      mkdirSync(realGit);
      handRepo(realGit);
      const dotgitLink = join(root, 'q-dotgit-link');
      mkdirSync(dotgitLink);
      symlinkSync(join(realGit, '.git'), join(dotgitLink, '.git'), 'junction');
      expected['q-dotgit-link'] = 'link';
      const refsLink = make('q-refs-link');
      rmSync(join(refsLink.git, 'refs'), { recursive: true });
      symlinkSync(join(realGit, '.git', 'refs'), join(refsLink.git, 'refs'), 'junction');
      expected['q-refs-link'] = 'link';
      // layout: commondir, shallow, config.worktree, alternates.
      writeFileSync(join(make('r-commondir').git, 'commondir'), '../..\n');
      expected['r-commondir'] = 'layout';
      writeFileSync(join(make('r-shallow').git, 'shallow'), `${'a'.repeat(40)}\n`);
      expected['r-shallow'] = 'layout';
      // F75 slice 2: a plain config.worktree is READ, so its own refused key (not a layout refusal) names it.
      writeFileSync(join(make('r-worktree-config').git, 'config.worktree'), '[core]\n\tsparsecheckout = true\n');
      expected['r-worktree-config'] = 'setting-not-allowed';
      writeFileSync(join(make('r-alternates').git, 'objects', 'info', 'alternates'), `\\\\${UNC}\\objects\n`);
      expected['r-alternates'] = 'layout';
      // SEC-05: an entry of spaces alone is still an entry (a path may be spaces), and so is a blank line.
      writeFileSync(join(make('r-alternates-spaces').git, 'objects', 'info', 'alternates'), '   \n');
      expected['r-alternates-spaces'] = 'layout';
      writeFileSync(join(make('r-alternates-blank').git, 'objects', 'info', 'alternates'), '\n');
      expected['r-alternates-blank'] = 'layout';
      // include (ECC-01: a quoted include path with spaces is never resolved; any include is refused).
      make('s-include', `${PLAIN_CONFIG}[include]\n\tpath = " //${UNC}/share/cfg "\n`);
      expected['s-include'] = 'include';
      make('s-includeif', `${PLAIN_CONFIG}[includeIf "gitdir:x/"]\n\tpath = local.config\n`);
      expected['s-includeif'] = 'include';
      // replace-ref (ECC-02): loose and packed.
      const loose = make('t-replace-loose');
      mkdirSync(join(loose.git, 'refs', 'replace'));
      writeFileSync(join(loose.git, 'refs', 'replace', 'a'.repeat(40)), `${'b'.repeat(40)}\n`);
      expected['t-replace-loose'] = 'replace-ref';
      writeFileSync(join(make('t-replace-packed').git, 'packed-refs'), `# pack-refs with: peeled fully-peeled sorted\n${'b'.repeat(40)} refs/replace/${'a'.repeat(40)}\n`);
      expected['t-replace-packed'] = 'replace-ref';
      // excludes-or-attributes.
      make('u-excludes', `${PLAIN_CONFIG}\texcludesFile = //${UNC}/share/ignore\n`);
      expected['u-excludes'] = 'excludes-or-attributes';
      make('u-attributes', `${PLAIN_CONFIG}\tattributesFile = attrs\n`);
      expected['u-attributes'] = 'excludes-or-attributes';
      // format.
      // F75 slice 2: version 1 with no extension is read; version 2 is refused.
      make('v-format-version', PLAIN_CONFIG.replace('repositoryformatversion = 0', 'repositoryformatversion = 2'));
      expected['v-format-version'] = 'format';
      make('v-bare', PLAIN_CONFIG.replace('bare = false', 'bare = true'));
      expected['v-bare'] = 'format';
      make('v-extension', `${PLAIN_CONFIG}[extensions]\n\tobjectformat = sha256\n`);
      expected['v-extension'] = 'format';
      // setting-not-allowed: keys that can run a program or move where git reads or writes.
      for (const [name, text] of [
        ['w-filter', '[filter "x"]\n\tclean = run-me\n'],
        ['w-fsmonitor', '[core]\n\tfsmonitor = run-me\n'],
        ['w-hookspath', '[core]\n\thooksPath = hooks\n'],
        ['w-protocol', '[protocol "https"]\n\tallow = always\n'],
        ['w-url', '[url "x"]\n\tinsteadOf = y\n'],
        ['w-credential', '[credential]\n\thelper = run-me\n'],
        ['w-core-worktree', '[core]\n\tworktree = ..\n'],
      ] as const) {
        make(name, `${PLAIN_CONFIG}${text}`);
        expected[name] = 'setting-not-allowed';
      }
      // unclassifiable-settings.
      for (const [name, text] of [
        ['x-escape', '[user]\n\tname = a\\tb\n'],
        ['x-continued', '[user]\n\tname = a \\\n b\n'],
        ['x-open-quote', '[user]\n\tname = "open\n'],
        ['x-control', '[user]\n\tname = a\u0001b\n'],
        ['x-old-header', '[remote.origin]\n\turl = x\n'],
      ] as const) {
        make(name, `${PLAIN_CONFIG}${text}`);
        expected[name] = 'unclassifiable-settings';
      }
      // cannot-inspect: through the seam, a HEAD that cannot be looked at.
      const closed = make('y-cannot-inspect');
      const closedHead = join(realpathSync.native(closed.dir), '.git', 'HEAD');
      const seen: string[] = [];
      const files = spied<BackupFiles>({ ...nodeBackupFiles, kindOf: (p) => (p === closedHead ? 'uninspectable' : nodeBackupFiles.kindOf(p)) }, seen);
      expected['y-cannot-inspect'] = 'cannot-inspect';

      const gov = tmp('projectos-rbt-gov-');
      const { sys, calls } = watched();
      const out = join(c.base, 'out');
      expect(check(spied(sys, seen), gov, ['--root', root, '--out', out], files).code).toBe(0);
      const report = readReport(out);
      expect(report.checkouts.length).toBe(Object.keys(expected).length);
      for (const [name, category] of Object.entries(expected)) {
        const e = entryOf(report, name);
        expect([name, e.readable, e.notReadKind, e.unsupportedCategory]).toEqual([name, false, 'unsupported', category]);
        expect(e.unreadableReason).toContain(`not read: unsupported arrangement (${category})`);
        // NO GIT CALL THAT DEPENDS ON SETTINGS OR OBJECTS — none at all — was made for it.
        expect([name, askedIn(calls, realpathSync.native(join(root, name)))]).toEqual([name, []]);
      }
      expect(entryOf(report, 'p-pointer-net').unreadableReason).toContain('network');
      expect(report.totals).toMatchObject({ unsupportedNotRead: Object.keys(expected).length, readable: 0, complete: false });
      expect(report.incompleteStatement).toContain(`${Object.keys(expected).length} checkouts with an unsupported arrangement were not read`);
      // NOTHING AN UNSUPPORTED ARRANGEMENT NAMES WAS FOLLOWED: no share was touched.
      expect(touched(seen, UNC)).toBe(false);
    },
    3 * T,
  );

  it('S1: accepts ordinary settings — git init and git clone forms, quoted subsections, tabs, CRLF, Windows-generated settings and branch tracking', () => {
    const windowsInit = '[core]\r\n\trepositoryformatversion = 0\r\n\tfilemode = false\r\n\tbare = false\r\n\tlogallrefupdates = true\r\n\tsymlinks = false\r\n\tignorecase = true\r\n';
    const cloned =
      `${PLAIN_CONFIG}[remote "origin"]\n\turl = https://example.invalid/client/repo.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n` +
      '[branch "main"]\n\tremote = origin\n\tmerge = refs/heads/main\n[branch "feature/a b"]\n\tremote = origin\n\tmerge = refs/heads/feature/a b\n\trebase = true\n';
    const extras = `\uFEFF# a comment\n; another\n${PLAIN_CONFIG}  longpaths = true\n[user]\n\tname = "Some One"\n\temail = someone@example.invalid ; a trailing comment is refused, see below\n`;
    expect(settingsVerdict(windowsInit)).toBeNull();
    expect(settingsVerdict(cloned)).toBeNull();
    expect(settingsVerdict(`${PLAIN_CONFIG}[pull]\n\trebase = false\n[push]\n\tautoSetupRemote = true\n[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n`)).toBeNull();
    // An unquoted value holding a comment character is not classified with certainty.
    expect(settingsVerdict(extras)?.category).toBe('unclassifiable-settings');
    expect(settingsVerdict(extras.replace(' ; a trailing comment is refused, see below', ''))).toBeNull();
    expect(parseSupportedSettings('[remote "a b"] # c\r\n\turl = "x # y"\r\n\tprune\n')).toEqual([
      { section: 'remote', subsection: 'a b', key: 'url', value: 'x # y' },
      { section: 'remote', subsection: 'a b', key: 'prune', value: null },
    ]);
    // A CLONE OF A LOCAL WINDOWS PATH spelt with forward slashes holds no backslash, and is accepted.
    const forwardClone = `${windowsInit}[remote "origin"]\r\n\turl = C:/Users/someone/origin.git\r\n\tfetch = +refs/heads/*:refs/remotes/origin/*\r\n[branch "main"]\r\n\tremote = origin\r\n\tmerge = refs/heads/main\r\n`;
    expect(settingsVerdict(forwardClone)).toBeNull();
    // SEC-04: S1 REFUSES EVERY BACKSLASH ESCAPE, with no exception (the structure file's grammar). A clone
    // whose url git recorded with escaped backslashes, `\\` or `\"` anywhere, any other escape, and a
    // trailing backslash (a continuation) are all unclassifiable, so the checkout is not read.
    const localClone = forwardClone.replace('C:/Users/someone/origin.git', 'C:\\\\Users\\\\someone\\\\origin.git');
    expect(settingsVerdict(localClone)?.category).toBe('unclassifiable-settings');
    for (const bad of [
      '[remote "o"]\n\turl = C:\\\\a\\\\b\n',
      '[remote "o"]\n\tpushurl = "x \\" y"\n',
      '[remote "o"]\n\turl = "C:\\\\a"\n',
      '[user]\n\tname = a\\nb\n',
      '[user]\n\tname = a\\tb\n',
      '[user]\n\tname = a\\\n',
      '[user]\n\tname = "a\\"\n',
      '[user]\n\tname = a\\x\n',
    ]) {
      expect([bad, parseSupportedSettings(bad)]).toEqual([bad, null]);
      expect([bad, settingsVerdict(`${PLAIN_CONFIG}${bad}`)?.category]).toEqual([bad, 'unclassifiable-settings']);
    }
    for (const bad of ['key = x\n','[core] bare = false\n', '[core\n', '[remote "a\\"b"]\n', '[user]\n\tname = "a" b\n', '[user]\n\tname = a"b"\n']) expect([bad, parseSupportedSettings(bad)]).toEqual([bad, null]);
    // THE ALLOW-LIST IS NAMED IN THE CODE and holds no key that can run a program or move where git reads or writes.
    for (const k of ['core.fsmonitor', 'core.hookspath', 'core.sshcommand', 'core.worktree', 'core.excludesfile', 'core.attributesfile']) expect(S1_ALLOWED_SETTINGS[k]).toBeUndefined();
    for (const k of Object.keys(S1_ALLOWED_SETTINGS)) expect(k).not.toMatch(/^(?:filter|diff|credential|lfs|url|protocol|include|includeif|extensions)\./);
  });

  it(
    'S1 accepts the real git init and git clone checkouts this test makes, so they are read',
    () => {
      const c = clients();
      for (const dir of [c.ahead, c.changed, c.noRemote, c.pushed]) expect([dir, supportedCheckoutProblem(nodeBackupFiles, dir)]).toEqual([dir, null]);
    },
    T,
  );

  it('refuses a path that steps up out of a link, because it names two places depending on how it is read (criterion 11)', () => {
    const base = tmp('projectos-rbt-dotdot-');
    const deep = join(base, 'deep', 'dir');
    mkdirSync(deep, { recursive: true });
    symlinkSync(deep, join(base, 'lnk'), 'junction');
    // By its letters `lnk\..\x` is `base\x`; with the link followed first it is `base\deep\x`.
    const placed = placeOf(nodeBackupFiles, `${base}/lnk/../x.json`);
    expect(placed.ok).toBe(false);
    if (!placed.ok) expect(placed.problem).toContain('two different places');
    // `..` with no link before it reads one way only, and is placed as before.
    expect(placeOf(nodeBackupFiles, `${base}/deep/dir/../x.json`)).toEqual({ ok: true, path: join(base, 'deep', 'x.json') });
  });

  it('S4: enters in the ledger a folder it made but could not show to be its own, and the folders it made before making the whole path failed', () => {
    const base = tmp('projectos-rbt-unproven-');
    const target = join(base, 'out', 'deeper', 'report.json');
    const partial = join(base, 'out');
    const files: BackupFiles = {
      ...nodeBackupFiles,
      makeDirs: () => {
        mkdirSync(partial);
        return { ok: false, made: [], unproven: [partial] };
      },
    };
    const ledger = new Ledger();
    expect(writeHeldText(files, ledger, target, 'x\n', () => true, 'report')).toBe('failed');
    expect(ledger.finalLeft().map((l) => [l.kind, l.path])).toEqual([['folder', partial]]);
    // nodeBackupFiles: a path that cannot be made a folder still answers what it made (here, nothing).
    writeFileSync(join(base, 'a-file'), 'x');
    expect(nodeBackupFiles.makeDirs(join(base, 'a-file', 'sub'))).toEqual({ ok: false, made: [], unproven: [] });
  });

  it('S4: writes a text file only through its held reservation, writes no byte when the held file is not at the path, and the ledger says what became of each item', () => {
    const base = tmp('projectos-rbt-held-');
    const out = join(base, 'out');
    const ledger = new Ledger();
    expect(writeHeldText(nodeBackupFiles, ledger, join(out, 'a.json'), 'one\n', () => true, 'report')).toBe('written');
    expect(readFileSync(join(out, 'a.json'), 'utf8')).toBe('one\n');
    expect(ledger.entries.map((e) => [e.kind, e.path, e.outcome])).toEqual([
      ['folder', out, 'published'],
      ['report', join(out, 'a.json'), 'published'],
    ]);
    expect(writeHeldText(nodeBackupFiles, ledger, join(out, 'a.json'), 'two\n', () => true, 'report')).toBe('exists');
    expect(readFileSync(join(out, 'a.json'), 'utf8')).toBe('one\n');
    expect(writeHeldText(nodeBackupFiles, ledger, join(out, 'b.json'), 'two\n', () => false, 'report')).toBe('moved');
    expect(existsSync(join(out, 'b.json'))).toBe(false);
    // AS IF THE HELD FILE WERE NOT AT THE PATH: no byte goes in, and the reservation it cannot show is its
    // own is left in place and in the ledger.
    const swapped: BackupFiles = { ...nodeBackupFiles, isHeldAt: (h, p) => (p.endsWith('c.json') ? false : nodeBackupFiles.isHeldAt(h, p)) };
    expect(writeHeldText(swapped, ledger, join(out, 'c.json'), 'client names\n', () => true, 'card')).toBe('moved');
    expect(readFileSync(join(out, 'c.json')).length).toBe(0);
    expect(ledger.finalLeft().map((l) => [l.kind, l.path])).toEqual([['card', join(out, 'c.json')]]);
    // A WRITE THAT FAILS leaves the file, in the ledger as left behind.
    const failing: BackupFiles = { ...nodeBackupFiles, writeInto: () => false };
    const ledger2 = new Ledger();
    expect(writeHeldText(failing, ledger2, join(out, 'd.json'), 'x\n', () => true, 'report')).toBe('failed');
    expect(ledger2.finalLeft().map((l) => [l.kind, l.path])).toEqual([['report', join(out, 'd.json')]]);
  });

  it('reads a report only as a plain file, and refuses one past the byte limit', () => {
    const base = tmp('projectos-rbt-bounded-');
    const file = join(base, 'r.json');
    writeFileSync(file, 'x'.repeat(100));
    const exact = nodeBackupFiles.readBounded(file, 100);
    expect(exact.ok && exact.bytes.length).toBe(100);
    expect(nodeBackupFiles.readBounded(file, 99)).toEqual({ ok: false, problem: 'too-large' });
    expect(nodeBackupFiles.readBounded(base, 1000)).toEqual({ ok: false, problem: 'not-a-file' });
    expect(nodeBackupFiles.readBounded(join(base, 'missing.json'), 1000)).toEqual({ ok: false, problem: 'missing' });
  });

  it('S4: takes back a stray empty reservation where a link led, and the empty folders it made, and nothing else', () => {
    const base = tmp('projectos-rbt-stray-');
    const real = join(base, 'real');
    mkdirSync(real);
    const link = join(base, 'link');
    symlinkSync(real, link, 'junction');
    const ledger = new Ledger();
    const stray = join(link, 'report.json');
    const h = nodeBackupFiles.reserve(stray);
    if (h === null) throw new Error('no reservation');
    const e1 = ledger.made('report', stray);
    expect(existsSync(join(real, 'report.json'))).toBe(true);
    expect(takeBackStray(nodeBackupFiles, ledger, e1, h, stray)).toBe(true);
    expect(e1.outcome).toBe('removed');
    expect(readdirSync(real)).toEqual([]);

    const h2 = nodeBackupFiles.reserve(join(real, 'mine.json'));
    if (h2 === null) throw new Error('no reservation');
    writeFileSync(join(real, 'theirs.json'), 'theirs\n');
    const e2 = ledger.made('report', join(real, 'mine.json'));
    expect(takeBackStray(nodeBackupFiles, ledger, e2, h2, join(link, 'theirs.json'))).toBe(false);
    expect(e2.outcome).toBe('left');
    expect(readFileSync(join(real, 'theirs.json'), 'utf8')).toBe('theirs\n');

    // FOLDERS THIS CALL MADE are entered outermost first, removed only while empty and still the folder made.
    const ledger2 = new Ledger();
    const dirs = makeDirsLedgered(nodeBackupFiles, ledger2, join(base, 'a', 'b', 'c'));
    expect(dirs.made.map((d) => d.path)).toEqual([join(base, 'a'), join(base, 'a', 'b'), join(base, 'a', 'b', 'c')]);
    expect(nodeBackupFiles.makeDirs(join(base, 'a', 'b', 'c'))).toEqual({ ok: true, made: [], unproven: [] });
    writeFileSync(join(base, 'a', 'kept.txt'), 'kept\n');
    takeBackDirs(nodeBackupFiles, ledger2, dirs.made);
    expect(existsSync(join(base, 'a', 'b'))).toBe(false);
    expect(readFileSync(join(base, 'a', 'kept.txt'), 'utf8')).toBe('kept\n');
    expect(ledger2.finalLeft().map((l) => [l.kind, l.path])).toEqual([['folder', join(base, 'a')]]);

    // A FOLDER PUT WHERE A MADE ONE WAS is not the folder made, and is never removed.
    const again = nodeBackupFiles.makeDirs(join(base, 'x')).made;
    rmSync(join(base, 'x'), { recursive: true });
    mkdirSync(join(base, 'x'));
    const first = again[0];
    if (first === undefined) throw new Error('no folder made');
    expect(nodeBackupFiles.removeMadeDir(first)).toBe(false);
    expect(existsSync(join(base, 'x'))).toBe(true);
  });

  it('takes back only its own empty reservation, and never a file put in its place', () => {
    const base = tmp('projectos-rbt-discard-');
    const mine = join(base, 'mine.bundle');
    const h1 = nodeBackupFiles.reserve(mine);
    if (h1 === null) throw new Error('no reservation');
    // F09: THE HOLDING FOLDER IS NAMED IN THE ANSWER whatever became of it: here made, with its identity, and removed.
    const d1 = nodeBackupFiles.discard(h1, mine);
    expect(d1.gone).toBe(true);
    expect(d1.holding?.removed).toBe(true);
    expect(usableIdentity(d1.holding?.id ?? null)).toBe(true);
    expect(d1.holding?.path.startsWith(join(base, '.projectops-unfilled-'))).toBe(true);
    expect(existsSync(d1.holding?.path ?? join(base, 'none'))).toBe(false);
    expect(existsSync(mine)).toBe(false);

    const theirs = join(base, 'theirs.bundle');
    const h2 = nodeBackupFiles.reserve(theirs);
    if (h2 === null) throw new Error('no reservation');
    const other = nodeBackupFiles.reserve(join(base, 'other'));
    if (other === null) throw new Error('no second file');
    nodeBackupFiles.release(other);
    writeFileSync(join(base, 'other'), 'not yours\n');
    const d2 = nodeBackupFiles.discard(h2, join(base, 'other'));
    expect([d2.gone, d2.holding?.removed]).toEqual([false, true]);
    expect(readFileSync(join(base, 'other'), 'utf8')).toBe('not yours\n');
    expect(readdirSync(base).filter((n) => n.startsWith('.projectops-unfilled-'))).toEqual([]);
  });

  it(
    'finds an independent checkout nested inside another checkout, and reads each on its own',
    () => {
      const c = clients();
      const inner = join(c.noRemote, 'vendor', 'inner');
      mkdirSync(inner, { recursive: true });
      gitAt('init', '-q', '-b', 'main', inner);
      commitFile(inner, 'i.txt', 'i\n', 'i');
      const listed = findCheckouts(nodeBackupFiles, [c.root], BACKUP_LIMITS).checkouts.map((x) => x.path);
      expect(listed).toContain(c.noRemote);
      expect(listed).toContain(inner);
      const gov = tmp('projectos-rbt-gov-');
      const out = join(c.base, 'out');
      expect(check(watched().sys, gov, ['--root', c.root, '--out', out]).code).toBe(0);
      const report = readReport(out);
      const e = report.checkouts.find((x) => x.path === realpathSync.native(inner));
      expect(e?.readable).toBe(true);
      expect(e?.remotes).toBe(0);
      expect(e?.commitsOnNoRemote).toBe(1);
      expect(report.totals.checkouts).toBe(6);
    },
    T,
  );

  it(
    'records the fingerprint of exactly the commits on no remote, and it moves when a commit is added',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const first = join(c.base, 'out1');
      expect(check(watched().sys, gov, ['--root', c.root, '--out', first]).code).toBe(0);
      const before = entryOf(readReport(first), 'a-ahead').revisionSetSha256;
      expect(before).toMatch(/^[0-9a-f]{64}$/);
      commitFile(c.ahead, 'three.txt', 'three\n', 'three');
      const second = join(c.base, 'out2');
      expect(check(watched().sys, gov, ['--root', c.root, '--out', second]).code).toBe(0);
      const after = entryOf(readReport(second), 'a-ahead');
      expect(after.commitsOnNoRemote).toBe(3);
      expect(after.revisionSetSha256).not.toBe(before);
    },
    T,
  );

  it(
    'refuses an --out inside the governed checkout before any git call, and writes nothing',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const { sys, calls } = watched();
      const r = check(sys, gov, ['--root', c.root, '--out', join(gov, 'reports')]);
      expect(r.code).toBe(2);
      expect(r.lines.join('\n')).toContain('inside the governed checkout');
      expect(calls).toEqual([]);
      expect(readdirSync(gov)).toEqual([]);
    },
    T,
  );

  it(
    'refuses a --card file inside the governed checkout, directly and through a link that already exists, before any git call, and again when the file is written (criterion 18)',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const dest = join(c.base, 'backups');
      const { sys, calls } = watched();
      const direct = check(sys, gov, ['--root', c.root, '--out', join(c.base, 'out1'), '--card', join(gov, 'card.json'), '--dest', dest]);
      expect(direct.code).toBe(2);
      expect(direct.lines.join('\n')).toContain('inside the governed checkout');
      const toGov = join(c.base, 'to-gov');
      symlinkSync(gov, toGov, 'junction');
      const linked = check(sys, gov, ['--root', c.root, '--out', join(c.base, 'out2'), '--card', join(toGov, 'card.json'), '--dest', dest]);
      expect(linked.code).toBe(2);
      expect(linked.lines.join('\n')).toContain('inside the governed checkout');
      expect(calls).toEqual([]);
      expect(readdirSync(gov)).toEqual([]);

      // THE FOLDER OF THE CARD BECOMES A LINK INTO THE GOVERNED CHECKOUT AS IT IS MADE: the held file's check refuses it.
      const later = join(c.base, 'later');
      const files: BackupFiles = {
        ...nodeBackupFiles,
        makeDirs: (p) => {
          if (p === later) {
            symlinkSync(gov, later, 'junction');
            return { ok: true, made: [], unproven: [] };
          }
          return nodeBackupFiles.makeDirs(p);
        },
      };
      const swapped = check(watched().sys, gov, ['--root', c.root, '--out', join(c.base, 'out3'), '--card', join(later, 'card.json'), '--dest', dest], files);
      expect(swapped.code).toBe(2);
      expect(swapped.lines.join('\n')).toContain('the card file was not written');
      expect(readdirSync(gov)).toEqual([]);
    },
    T,
  );

  it(
    'refuses an existing report.json, and an --out inside a checkout being read',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const out = join(c.base, 'out');
      mkdirSync(out);
      writeFileSync(join(out, 'report.json'), 'an older report\n');
      const { sys, calls } = watched();
      const r = check(sys, gov, ['--root', c.root, '--out', out]);
      expect(r.code).toBe(2);
      expect(r.lines.join('\n')).toContain('already exists');
      expect(readFileSync(join(out, 'report.json'), 'utf8')).toBe('an older report\n');
      expect(calls).toEqual([]);

      const before = snapshot(c.ahead);
      const inside = check(sys, gov, ['--root', c.root, '--out', join(c.ahead, 'reports')]);
      expect(inside.code).toBe(2);
      expect(inside.lines.join('\n')).toContain('inside a checkout');
      expect(snapshot(c.ahead)).toEqual(before);
      expect(existsSync(join(c.ahead, 'reports'))).toBe(false);
    },
    T,
  );

  it(
    'S4: names by path a reservation it could not take back, from the ledger, and writes no byte of the report into it (criterion 17)',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const out = join(c.base, 'out');
      const files: BackupFiles = {
        ...nodeBackupFiles,
        isHeldAt: (h, p) => (p.endsWith('report.json') ? false : nodeBackupFiles.isHeldAt(h, p)),
        discard: (h) => {
          nodeBackupFiles.release(h);
          return { gone: false, holding: null };
        },
      };
      const r = check(watched().sys, gov, ['--root', c.root, '--out', out], files);
      expect(r.code).toBe(2);
      expect(r.lines.join('\n')).toContain(`LEFT BEHIND (report): ${join(out, 'report.json')}`);
      expect(readFileSync(join(out, 'report.json')).length).toBe(0);
    },
    T,
  );

  it(
    'writes a card that passes the plain-English check, carries counts only, and keeps the two counts apart',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const out = join(c.base, 'out');
      const cardFile = join(c.base, 'card.json');
      const dest = join(c.base, 'backups');
      const r = check(watched().sys, gov, ['--root', c.root, '--out', out, '--card', cardFile, '--dest', dest]);
      expect(r.code, r.lines.join('\n')).toBe(0);
      expect(existsSync(dest)).toBe(false);
      const card = JSON.parse(readFileSync(cardFile, 'utf8')) as Record<string, unknown>;
      const payload = card['exactPayload'] as core.ExactPayload;
      expect(card['kind']).toBe('backup-copy');
      const what = card['what'] as string;
      const why = card['why'] as string;
      const summary = payload.summary as string;
      expect(core.checkPlainEnglish({ what, why, summary })).toEqual([]);
      const shown = [what, why, summary].join('\n');
      // BEFORE THE COPY THE CARD SHOWS THE COMMITS SELECTED FOR COPYING, never "copied" (W10, criterion 5).
      expect(what).toMatch(COMMITS_SELECTED);
      expect(what).toContain('commits selected for copying: 3');
      // 8c: THE TWO COUNTS, EACH ON ITS OWN in card.what, and what exactPayload.summary carries on its own.
      expect(what).toContain('changed files detected, not copied: 2');
      expect(what).not.toMatch(COMMITS_COPIED);
      expect(payload.summary).toContain('2 checkouts with commits on no remote');
      expect(payload.summary).toContain('changed files detected, not copied: 2');
      expect(payload.summary).not.toMatch(/commits selected for copying/);
      expect(shown).not.toMatch(COMMITS_COPIED);
      expect(shown).not.toMatch(/upper[ -]?bound/i);
      expect(shown).toMatch(CHANGED_NOT_COPIED);
      expect(shown).toContain('changed files detected, not copied: 2');
      expect(shown).not.toMatch(CLAIMS_PROTECTION);
      expect(why).toContain('This result is incomplete: 0 folders could not be listed and 1 checkout could not be read.');
      for (const name of ['a-ahead', 'b-changed', 'c-noremote', 'd-pushed', 'e-unreadable', 'clients', c.base]) expect(shown).not.toContain(name);
      const reportBytes = readFileSync(join(out, 'report.json'));
      expect(payload.details).toEqual({
        reportPath: join(out, 'report.json'),
        reportSha256: sha(reportBytes),
        destination: dest,
        checkouts: 5,
        unreadableCheckouts: 1,
        partialClonesNotRead: 0,
        unsupportedNotRead: 0,
        foldersNotListed: 0,
        complete: false,
        checkoutsToCopy: 2,
        commitsOnNoRemote: 3,
        changedFilesDetectedNotCopied: 2,
      });
    },
    T,
  );

  it(
    'the report keeps the two counts apart and never calls uncommitted work protected or backed up',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const out = join(c.base, 'out');
      expect(check(watched().sys, gov, ['--root', c.root, '--out', out]).code).toBe(0);
      const text = readFileSync(join(out, 'report.json'), 'utf8');
      const report = readReport(out);
      expect(report.statement).toBe(COPY_STATEMENT);
      // THE REPORT SHOWS THE COMMITS SELECTED FOR COPYING, and never "commits copied" (W10).
      expect(report.shown.join('\n')).toMatch(COMMITS_SELECTED);
      expect(report.shown).toContain('commits selected for copying: 3');
      expect(report.shown.join('\n')).not.toMatch(COMMITS_COPIED);
      expect(report.shown.join('\n')).toMatch(CHANGED_NOT_COPIED);
      expect(report.shown).toContain('changed files detected, not copied: 2');
      expect(text).not.toMatch(CLAIMS_PROTECTION);
      expect(text).not.toMatch(/upper[ -]?bound/i);
      for (const s of [COPY_STATEMENT, STATUS_STATEMENT, SELECTION_STATEMENT, REMOTE_TRACKING_STATEMENT, SUPPORTED_STATEMENT]) expect(s).not.toMatch(CLAIMS_PROTECTION);
    },
    T,
  );

  it('the honesty test itself catches the claims it exists to catch', () => {
    for (const bad of ['Your uncommitted work is protected.', 'Changed files are backed up.', 'all work is safe', 'files back up nightly', 'secured']) expect(bad).toMatch(CLAIMS_PROTECTION);
    expect('commits copied: 0').toMatch(COMMITS_COPIED);
    expect('changed files detected, not copied: 7').toMatch(CHANGED_NOT_COPIED);
  });

  it('refuses a --card without --dest, an unknown flag and no root, before reading anything', () => {
    const { sys, calls } = watched();
    for (const argv of [
      ['--root', '/r', '--out', '/o', '--card', '/c.json'],
      ['--root', '/r', '--out', '/o', '--force'],
      ['--out', '/o'],
      ['--root', '/r'],
      ['--root', '/r', '--out', '/o', '--out', '/p'],
    ]) {
      expect(check(sys, '/gov', argv).code).toBe(1);
    }
    expect(rbt({ sys, root: '/gov' } as CommandContext, ['scan']).code).toBe(1);
    expect(calls).toEqual([]);
  });

  it(
    'reads every --root given, and refuses a --card when the installation cannot say which project this is',
    () => {
      const c = clients();
      const other = tmp('projectos-rbt-other-');
      gitAt('init', '-q', '-b', 'main', join(other, 'z-extra'));
      commitFile(join(other, 'z-extra'), 'z.txt', 'z\n', 'z');
      const gov = tmp('projectos-rbt-gov-');
      const out = join(c.base, 'out');
      expect(check(watched().sys, gov, ['--root', c.root, '--root', other, '--out', out]).code).toBe(0);
      expect(readReport(out).totals.checkouts).toBe(6);
      expect(readReport(out).totals.commitsOnNoRemote).toBe(4);

      const noIdentity = rbt({ sys: watched().sys, root: gov } as CommandContext, ['backup-check', '--root', c.root, '--out', join(c.base, 'out2'), '--card', join(c.base, 'c.json'), '--dest', join(c.base, 'd')], {
        identity: () => ({ cause: 'not-registered' as const }),
      });
      expect(noIdentity.code).toBe(2);
      expect(existsSync(join(c.base, 'out2'))).toBe(false);
      expect(nodeBackupFiles.kindOf(join(c.base, 'c.json'))).toBe('missing');
    },
    T,
  );
});

/**
 * F75 SLICE 2: the per-working-copy settings extension (extensions.worktreeConfig) and config.worktree. S1 judges a
 * hand-made checkout with NO git call, so each case is cheap; the real-git cases are at the end.
 */
describe('F75 slice 2: extensions.worktreeConfig and config.worktree, judged by S1 with no git call', () => {
  const V1 = '[core]\n\trepositoryformatversion = 1\n\tfilemode = false\n\tbare = false\n';
  const WT = '[extensions]\n\tworktreeConfig = true\n';
  /** S1 on a hand-made checkout: its main settings, and an optional config.worktree. */
  function s1Of(config: string, worktree?: string | Buffer): NotRead | null {
    const dir = tmp('projectos-rbt-s1-');
    handRepo(dir, config);
    if (worktree !== undefined) writeFileSync(join(dir, '.git', 'config.worktree'), worktree);
    return supportedCheckoutProblem(nodeBackupFiles, dir);
  }
  const categoryOf = (config: string, worktree?: string | Buffer): string | null => s1Of(config, worktree)?.category ?? null;

  it('reads extensions.worktreeConfig when it has no subsection and a git boolean value, and with no config.worktree file', () => {
    for (const line of ['\tworktreeConfig\n', '\tworktreeConfig = true\n', '\tworktreeconfig = FALSE\n', '\tworktreeConfig = 0\n', '\tworktreeConfig = \n']) {
      expect([line, s1Of(`${V1}[extensions]\n${line}`)]).toEqual([line, null]);
    }
    expect(settingsVerdict(`${V1}${WT}`)).toBeNull();
  });

  it('refuses extensions.worktreeConfig with a subsection, or with a value git does not read as yes or no', () => {
    for (const bad of ['[extensions "x"]\n\tworktreeConfig = true\n', '[extensions]\n\tworktreeConfig = maybe\n', '[extensions]\n\tworktreeConfig = 0x\n']) {
      expect([bad, categoryOf(`${V1}${bad}`)]).toEqual([bad, 'format']);
    }
  });

  it('refuses every other extension, even one set to false, with or without worktreeConfig beside it', () => {
    for (const other of ['\tpreciousObjects = false\n', '\trelativeWorktrees = false\n', '\tobjectFormat = sha1\n', '\tworktreeConfig = true\n\tbogus = true\n', '\tnewkey = false\n']) {
      expect([other, categoryOf(`${V1}[extensions]\n${other}`)]).toEqual([other, 'format']);
    }
    expect([categoryOf(`${V1}[extensions]\n\tworktreeConfig = true\n\tpreciousObjects = false\n`)]).toEqual(['format']);
    expect(categoryOf(`${V1}[extensions "x"]\n\tworktreeConfig = false\n`)).toBe('format');
  });

  it('reads repositoryformatversion 1 with zero extensions, and with worktreeConfig; refuses 2 and any other value', () => {
    expect(s1Of(V1)).toBeNull();
    expect(s1Of(`${V1}${WT}`)).toBeNull();
    expect(s1Of(PLAIN_CONFIG)).toBeNull();
    expect(categoryOf(PLAIN_CONFIG.replace('repositoryformatversion = 0', 'repositoryformatversion = 2'))).toBe('format');
    expect(categoryOf(PLAIN_CONFIG.replace('repositoryformatversion = 0', 'repositoryformatversion = 01'))).toBe('format');
    // A SECOND VERSION LINE: both values are allowed, so the file is read; a second value of 2 is refused.
    expect(s1Of(`${PLAIN_CONFIG}[core]\n\trepositoryformatversion = 1\n`)).toBeNull();
    expect(categoryOf(`${V1}[core]\n\trepositoryformatversion = 2\n`)).toBe('format');
  });

  it('judges every line before the verdict: the version and the extension are right in either order, and a bad one is refused in either order', () => {
    const versionFirst = `${V1}${WT}`;
    const extensionFirst = '[extensions]\n\tworktreeConfig = true\n[core]\n\trepositoryformatversion = 1\n\tbare = false\n';
    expect([s1Of(versionFirst), s1Of(extensionFirst)]).toEqual([null, null]);
    // EACH GUARD ALONE: a bad version with a good extension, and a bad extension with a good version, are two cases.
    const badVersionFirst = `${V1.replace('= 1', '= 2')}${WT}`;
    const badVersionLast = '[extensions]\n\tworktreeConfig = true\n[core]\n\trepositoryformatversion = 2\n\tbare = false\n';
    const badExtensionFirst = '[extensions]\n\tpreciousObjects = true\n[core]\n\trepositoryformatversion = 1\n\tbare = false\n';
    expect([categoryOf(badVersionFirst), categoryOf(badVersionLast), categoryOf(badExtensionFirst)]).toEqual(['format', 'format', 'format']);
    // A FORMAT REFUSAL BEFORE AN ALLOW-LIST REFUSAL, either way round: the category does not depend on the line order.
    expect(categoryOf(`${PLAIN_CONFIG}[filter "x"]\n\tclean = run-me\n[core]\n\trepositoryformatversion = 2\n`)).toBe('format');
    expect(categoryOf(`${PLAIN_CONFIG}[core]\n\trepositoryformatversion = 2\n[filter "x"]\n\tclean = run-me\n`)).toBe('format');
    // F75B-03: core.worktree and a bad version, either way round, are both 'format': core.worktree is judged on the allow-list pass.
    const worktreeThenVersion = `${PLAIN_CONFIG}[core]\n\tworktree = ..\n\trepositoryformatversion = 2\n`;
    const versionThenWorktree = `${PLAIN_CONFIG}[core]\n\trepositoryformatversion = 2\n\tworktree = ..\n`;
    expect([categoryOf(worktreeThenVersion), categoryOf(versionThenWorktree)]).toEqual(['format', 'format']);
    expect(categoryOf(`${PLAIN_CONFIG}[core]\n\tworktree = ..\n`)).toBe('setting-not-allowed');
  });

  it('PR121-02: duplicate settings lines: a repeated extensions.worktreeConfig is read when every value is a git yes or no, and refused when one is not', () => {
    // Each line is a git boolean, so each is read; a contradictory pair is read too, because the extension only gates config.worktree.
    expect(s1Of(`${V1}[extensions]\n\tworktreeConfig = true\n\tworktreeConfig = true\n`)).toBeNull();
    expect(s1Of(`${V1}[extensions]\n\tworktreeConfig = true\n\tworktreeConfig = false\n`)).toBeNull();
    expect(s1Of(`${V1}[extensions]\n\tworktreeConfig = false\n[extensions]\n\tworktreeConfig = true\n`)).toBeNull();
    // A repeated worktreeConfig with a value git does not read as yes or no is refused, in either order.
    expect(categoryOf(`${V1}[extensions]\n\tworktreeConfig = true\n\tworktreeConfig = maybe\n`)).toBe('format');
    expect(categoryOf(`${V1}[extensions]\n\tworktreeConfig = maybe\n\tworktreeConfig = true\n`)).toBe('format');
    // The subsection form beside the plain one is refused, whichever comes first.
    expect(categoryOf(`${V1}[extensions "x"]\n\tworktreeConfig = true\n[extensions]\n\tworktreeConfig = true\n`)).toBe('format');
    expect(categoryOf(`${V1}[extensions]\n\tworktreeConfig = true\n[extensions "x"]\n\tworktreeConfig = true\n`)).toBe('format');
    // Two version lines that are both allowed are read; a version line that is not is refused beside an allowed one.
    expect(s1Of(`${PLAIN_CONFIG}[core]\n\trepositoryformatversion = 1\n`)).toBeNull();
    expect(categoryOf(`${PLAIN_CONFIG}[core]\n\trepositoryformatversion = 2\n\trepositoryformatversion = 1\n`)).toBe('format');
    // Contradictory core.bare, in either order, is refused: every bare line is judged, not only the first or the last.
    expect(categoryOf(`${V1}[core]\n\tbare = true\n`)).toBe('format');
    expect(categoryOf('[core]\n\trepositoryformatversion = 1\n\tbare = true\n\tbare = false\n')).toBe('format');
    expect(categoryOf('[core]\n\trepositoryformatversion = 1\n\tbare = false\n\tbare = true\n')).toBe('format');
  });

  it('reads config.worktree whenever it is a plain file, even with the extension off, and an allowed key is read', () => {
    expect(s1Of(PLAIN_CONFIG, '[user]\n\tname = Someone\n')).toBeNull();
    expect(s1Of(PLAIN_CONFIG, '')).toBeNull();
    expect(s1Of(V1, '[user]\n\temail = someone@example.invalid\n')).toBeNull();
  });

  it('refuses each thing config.worktree may not hold, and names the file and the key', () => {
    // Each row: the text, the LOWER-CASE name the reason must carry in its variable part (the key or section as
    // the code emits it, since keys are lower-cased by the parser), and the category.
    const cases: [string, string, string][] = [
      ['[core]\n\tworktree = ..\n', 'core.worktree', 'setting-not-allowed'],
      ['[include]\n\tpath = local.cfg\n', 'include', 'include'],
      ['[includeIf "gitdir:x/"]\n\tpath = local.cfg\n', 'includeif "gitdir:x/"', 'include'],
      ['[extensions]\n\tworktreeConfig = true\n', 'extensions.worktreeconfig', 'format'],
      ['[extensions]\n\tpreciousObjects = false\n', 'extensions.preciousobjects', 'format'],
      ['[core]\n\trepositoryformatversion = 0\n', 'core.repositoryformatversion', 'format'],
      ['[core]\n\trepositoryformatversion = 1\n', 'core.repositoryformatversion', 'format'],
      ['[core]\n\tsparsecheckout = true\n', 'core.sparsecheckout', 'setting-not-allowed'],
      ['[filter "x"]\n\tclean = run-me\n', 'filter.clean', 'setting-not-allowed'],
      ['[core]\n\tbare = true\n', 'core.bare', 'format'],
      ['[core]\n\texcludesFile = ignore\n', 'core.excludesfile', 'excludes-or-attributes'],
      ['[core]\n\tattributesFile = attrs\n', 'core.attributesfile', 'excludes-or-attributes'],
    ];
    for (const [text, named, category] of cases) {
      const v = s1Of(PLAIN_CONFIG, text);
      expect([named, v?.category, v?.kind]).toEqual([named, category, 'unsupported']);
      expect([named, v?.reason ?? '']).toEqual([named, expect.stringContaining('config.worktree')]);
      expect([named, v?.reason ?? '']).toEqual([named, expect.stringContaining(named)]);
    }
    // core.worktree's own reason, so that its explicit refusal is the one that answers.
    expect(s1Of(PLAIN_CONFIG, '[core]\n\tworktree = ..\n')?.reason).toContain('names a work tree elsewhere');
    // The same refusals in config.worktree when the extension is ON in config: still refused there.
    expect(s1Of(`${V1}${WT}`, '[extensions]\n\tworktreeConfig = true\n')?.reason).toContain('extensions.worktreeconfig');
    // G: an unclassifiable line, and an unclassifiable promisor value, in config.worktree are not read, and named as config.worktree.
    expect(s1Of(PLAIN_CONFIG, '[user]\n\tname = a\\tb\n')).toMatchObject({ kind: 'unsupported', category: 'unclassifiable-settings' });
    expect(s1Of(PLAIN_CONFIG, '[user]\n\tname = a\\tb\n')?.reason).toContain('config.worktree');
    expect(s1Of(PLAIN_CONFIG, '[remote "origin"]\n\tpromisor = invalid\n')).toMatchObject({ kind: 'unsupported', category: 'unclassifiable-settings' });
    expect(s1Of(PLAIN_CONFIG, '[remote "origin"]\n\tpromisor = invalid\n')?.reason).toContain('config.worktree');
    // G: an uninspectable config.worktree entry (through the seam): refused by the metadata paths, as cannot-inspect.
    const uninspect = tmp('projectos-rbt-s1-uninspect-');
    handRepo(uninspect, PLAIN_CONFIG);
    const uninspectPath = join(realpathSync.native(uninspect), '.git', 'config.worktree');
    const cannotLook: BackupFiles = { ...nodeBackupFiles, kindOf: (p) => (p === uninspectPath ? 'uninspectable' : nodeBackupFiles.kindOf(p)) };
    expect(supportedCheckoutProblem(cannotLook, uninspect)).toMatchObject({ kind: 'unsupported', category: 'cannot-inspect' });
    expect(supportedCheckoutProblem(cannotLook, uninspect)?.reason).toContain('config.worktree');
    expect(categoryOf(V1, '[core]\n\trepositoryformatversion = 1\n')).toBe('format');
  });

  it('config.worktree as a link, a folder, an unreadable file, an oversize file and invalid UTF-8', () => {
    // A LINK: refused by the metadata paths, which name config.worktree.
    const linked = tmp('projectos-rbt-s1-link-');
    handRepo(linked, PLAIN_CONFIG);
    const linkPath = join(realpathSync.native(linked), '.git', 'config.worktree');
    const asLink: BackupFiles = { ...nodeBackupFiles, kindOf: (p) => (p === linkPath ? 'link' : nodeBackupFiles.kindOf(p)) };
    expect(supportedCheckoutProblem(asLink, linked)).toMatchObject({ kind: 'unsupported', category: 'link' });
    expect(supportedCheckoutProblem(asLink, linked)?.reason).toContain('config.worktree');
    // A FOLDER: not a plain file, so a layout refusal.
    const folder = tmp('projectos-rbt-s1-folder-');
    handRepo(folder, PLAIN_CONFIG);
    mkdirSync(join(folder, '.git', 'config.worktree'));
    expect(supportedCheckoutProblem(nodeBackupFiles, folder)).toMatchObject({ category: 'layout' });
    // UNREADABLE through the seam: cannot-inspect, and the file is named.
    const unreadable = tmp('projectos-rbt-s1-unreadable-');
    handRepo(unreadable, PLAIN_CONFIG);
    writeFileSync(join(unreadable, '.git', 'config.worktree'), '[user]\n\tname = a\n');
    const unreadablePath = join(realpathSync.native(unreadable), '.git', 'config.worktree');
    const cannotRead: BackupFiles = { ...nodeBackupFiles, readBounded: (p, n) => (p === unreadablePath ? { ok: false, problem: 'unreadable' } : nodeBackupFiles.readBounded(p, n)) };
    expect(supportedCheckoutProblem(cannotRead, unreadable)).toMatchObject({ category: 'cannot-inspect' });
    expect(supportedCheckoutProblem(cannotRead, unreadable)?.reason).toContain('its config.worktree file cannot be read');
    // OVERSIZE: over the same byte bound as config (1 MiB), refused.
    expect(categoryOf(PLAIN_CONFIG, Buffer.alloc(1024 * 1024 + 1, 0x23))).toBe('cannot-inspect');
    // INVALID UTF-8: strict decoding, as for config.
    expect(categoryOf(PLAIN_CONFIG, Buffer.from([0x5b, 0x75, 0xff, 0xfe, 0x5d, 0x0a]))).toBe('unclassifiable-settings');
    expect(s1Of(PLAIN_CONFIG, Buffer.from([0x5b, 0x75, 0xff, 0xfe, 0x5d, 0x0a]))?.reason).toContain('config.worktree');
  });

  it('a partial-clone key inside config.worktree takes the partial-clone path, and a partial clone keeps its category over a refusal in either file', () => {
    expect(s1Of(PLAIN_CONFIG, '[extensions]\n\tpartialClone = origin\n')).toMatchObject({ kind: 'partial-clone', category: null });
    expect(s1Of(PLAIN_CONFIG, '[remote "origin"]\n\tpromisor = true\n')).toMatchObject({ kind: 'partial-clone', category: null });
    expect(s1Of(PLAIN_CONFIG, '[remote "origin"]\n\tpartialclonefilter = blob:none\n')?.kind).toBe('partial-clone');
    // config.worktree's partial clone wins over a refusal in config.
    expect(s1Of(`${PLAIN_CONFIG}[filter "x"]\n\tclean = run-me\n`, '[extensions]\n\tpartialClone = origin\n')?.kind).toBe('partial-clone');
    // config's partial clone wins over a refusal in config.worktree.
    expect(s1Of(`${PLAIN_CONFIG}[extensions]\n\tpartialClone = origin\n`, '[core]\n\tworktree = ..\n')?.kind).toBe('partial-clone');
  });

  it('PR121-02: a refused config and a refused config.worktree together: the settings file is named and its category is reported, whichever refusal the worktree file holds', () => {
    const mainFilter = `${PLAIN_CONFIG}[filter "x"]\n\tclean = run-me\n`;
    const v1 = s1Of(mainFilter, '[include]\n\tpath = local.cfg\n');
    expect([v1?.kind, v1?.category]).toEqual(['unsupported', 'setting-not-allowed']);
    expect(v1?.reason).toContain('its settings file');
    expect(v1?.reason).not.toContain('config.worktree');
    const v2 = s1Of(`${PLAIN_CONFIG}[include]\n\tpath = local.cfg\n`, '[extensions]\n\tworktreeConfig = true\n');
    expect([v2?.kind, v2?.category]).toEqual(['unsupported', 'include']);
    expect(v2?.reason).toContain('its settings file');
    // A partial clone in either file still wins over both refusals.
    expect(s1Of(`${mainFilter}[extensions]\n\tpartialClone = origin\n`, '[include]\n\tpath = local.cfg\n')?.kind).toBe('partial-clone');
    expect(s1Of(mainFilter, '[include]\n\tpath = local.cfg\n[extensions]\n\tpartialClone = origin\n')?.kind).toBe('partial-clone');
  });

  it('config and config.worktree are judged on their own: a refusal in config is named as config, whatever config.worktree holds', () => {
    const v = s1Of(`${PLAIN_CONFIG}[filter "x"]\n\tclean = run-me\n`, '[user]\n\tname = Someone\n');
    expect(v?.reason).toContain('its settings file');
    expect(v?.reason).not.toContain('config.worktree');
    // And a clean config does not make a refused config.worktree clean.
    expect(categoryOf(PLAIN_CONFIG, '[include]\n\tpath = x\n')).toBe('include');
  });

  it('a real checkout git wrote with the extension on and a per-working-copy setting is read by backup-check', () => {
    const c = clients();
    g(c.ahead, 'config', 'core.repositoryformatversion', '1');
    g(c.ahead, 'config', 'extensions.worktreeConfig', 'true');
    g(c.ahead, 'config', '--worktree', 'user.name', 'Worktree Person');
    expect(existsSync(join(realpathSync.native(c.ahead), '.git', 'config.worktree'))).toBe(true);
    const gov = tmp('projectos-rbt-gov-');
    const out = join(c.base, 'out');
    const { sys } = watched();
    expect(check(sys, gov, ['--root', c.root, '--out', out]).code).toBe(0);
    const report = readReport(out);
    expect(entryOf(report, 'a-ahead')).toMatchObject({ readable: true, notReadKind: null });
    expect(report.supportedStatement).toBe(SUPPORTED_STATEMENT);
  }, 3 * T);

  it('a main checkout with the extension on, beside a linked worktree whose admin folder holds a forbidden setting: main is read, the linked worktree stays a gitdir pointer, and no git call runs in it', () => {
    const c = clients();
    g(c.ahead, 'config', 'core.repositoryformatversion', '1');
    g(c.ahead, 'config', 'extensions.worktreeConfig', 'true');
    const linked = join(c.root, 'f-linked');
    g(c.ahead, 'worktree', 'add', '-q', '-b', 'linked-branch', linked);
    // THE LINKED WORKTREE'S ADMIN FOLDER: a forbidden setting in its own config.worktree. No check reads it (no pointer is followed).
    writeFileSync(join(realpathSync.native(c.ahead), '.git', 'worktrees', 'f-linked', 'config.worktree'), '[filter "x"]\n\tclean = run-me\n');
    const gov = tmp('projectos-rbt-gov-');
    const out = join(c.base, 'out');
    const { sys, calls } = watched();
    expect(check(sys, gov, ['--root', c.root, '--out', out]).code).toBe(0);
    const report = readReport(out);
    expect(entryOf(report, 'a-ahead')).toMatchObject({ readable: true, notReadKind: null });
    expect(entryOf(report, 'f-linked')).toMatchObject({ readable: false, notReadKind: 'unsupported', unsupportedCategory: 'gitdir-pointer' });
    expect(askedIn(calls, realpathSync.native(linked))).toEqual([]);
  }, 3 * T);

  it('a report written with the statement before this slice is still accepted; the statement this slice writes is in new reports', () => {
    const c = clients();
    const gov = tmp('projectos-rbt-gov-');
    const out = join(c.base, 'out');
    const { sys } = watched();
    expect(check(sys, gov, ['--root', c.root, '--out', out]).code).toBe(0);
    const raw = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')) as Record<string, unknown>;
    expect(raw['supportedStatement']).toBe(SUPPORTED_STATEMENT);
    raw['supportedStatement'] = PREVIOUS_SUPPORTED_STATEMENT;
    expect(reportProblem(raw, BACKUP_LIMITS)).toBeNull();
    raw['supportedStatement'] = 'Only ordinary checkouts are read, and nothing else.';
    expect(reportProblem(raw, BACKUP_LIMITS)).toContain('supportedStatement');
    expect(SUPPORTED_STATEMENT).not.toBe(PREVIOUS_SUPPORTED_STATEMENT);
  }, 3 * T);
});

describe('S3: one report contract — every limit round-trips at its boundary and is refused past it, before anything is written', () => {
  /** backup-check with --card under `limits`: its result, and whether it wrote the report or the card. */
  function attempt(c: Clients, gov: string, name: string, limits: BackupLimits, roots: readonly string[] = [c.root], files: BackupFiles = nodeBackupFiles) {
    const out = join(c.base, `out-${name}`);
    const card = join(c.base, `card-${name}.json`);
    const r = check(watched().sys, gov, [...roots.flatMap((x) => ['--root', x]), '--out', out, '--card', card, '--dest', join(c.base, 'backups')], files, limits);
    return { r, out, card, wrote: existsSync(out), carded: existsSync(card) };
  }
  /** A report written at a limit is one carry-out accepts under that same limit. */
  function roundTrips(out: string, limits: BackupLimits): void {
    const parsed = parseReport(readFileSync(join(out, 'report.json'), 'utf8'), limits);
    expect(parsed.ok, parsed.ok ? '' : parsed.problem).toBe(true);
  }

  it(
    'maxRoots, maxListEntries and maxOlderStashEntries (ECC-04)',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const second = join(c.base, 'second-root');
      mkdirSync(second);
      // maxRoots: two roots at a limit of 2 round-trip; at 1 they are refused before anything is read.
      const atRoots = attempt(c, gov, 'roots-at', { ...BACKUP_LIMITS, maxRoots: 2 }, [c.root, second]);
      expect(atRoots.r.code, atRoots.r.lines.join('\n')).toBe(0);
      roundTrips(atRoots.out, { ...BACKUP_LIMITS, maxRoots: 2 });
      const overRoots = attempt(c, gov, 'roots-over', { ...BACKUP_LIMITS, maxRoots: 1 }, [c.root, second]);
      expect([overRoots.r.code, overRoots.wrote, overRoots.carded]).toEqual([2, false, false]);
      expect(overRoots.r.lines.join('\n')).toContain('maxRoots');

      // maxListEntries: two links the walk does not follow.
      symlinkSync(c.ahead, join(c.root, 'z-link-1'), 'junction');
      symlinkSync(c.ahead, join(c.root, 'z-link-2'), 'junction');
      // F75 slice 1: a list that REACHES the limit stops the walk, named, so two links at a limit of 2 are a stop
      // (INCOMPLETE: the report is written, no card). Two links under a limit of 3 finish and round-trip.
      const atList = attempt(c, gov, 'list-at', { ...BACKUP_LIMITS, maxListEntries: 3 });
      expect(atList.r.code, atList.r.lines.join('\n')).toBe(0);
      roundTrips(atList.out, { ...BACKUP_LIMITS, maxListEntries: 3 });
      const overList = attempt(c, gov, 'list-over', { ...BACKUP_LIMITS, maxListEntries: 1 });
      expect([overList.r.code, overList.wrote, overList.carded]).toEqual([2, true, false]);
      expect(overList.r.lines.join('\n')).toContain('maxListEntries (1)');
      roundTrips(overList.out, { ...BACKUP_LIMITS, maxListEntries: 1 });

      // maxOlderStashEntries: three stash entries, so two older ones.
      for (const n of [1, 2, 3]) {
        writeFileSync(join(c.pushed, 'readme.txt'), `stash ${n}\n`);
        g(c.pushed, 'stash', '-q');
      }
      const atStash = attempt(c, gov, 'stash-at', { ...BACKUP_LIMITS, maxListEntries: 3, maxOlderStashEntries: 2 });
      expect(atStash.r.code, atStash.r.lines.join('\n')).toBe(0);
      expect(entryOf(readReport(atStash.out), 'd-pushed').olderStashEntriesNotCopied).toEqual(['stash@{1}', 'stash@{2}']);
      roundTrips(atStash.out, { ...BACKUP_LIMITS, maxListEntries: 3, maxOlderStashEntries: 2 });
      const overStash = attempt(c, gov, 'stash-over', { ...BACKUP_LIMITS, maxListEntries: 3, maxOlderStashEntries: 1 });
      expect([overStash.r.code, overStash.wrote, overStash.carded]).toEqual([2, false, false]);
      expect(overStash.r.lines.join('\n')).toContain('maxOlderStashEntries');
    },
    3 * T,
  );

  it(
    'maxTextLength: the longest text of the report at the limit round-trips; one character less is refused',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const clock = '2026-12-23T00:00:00.000Z';
      const sys: System = { ...watched().sys, now: () => clock };
      const run = (name: string, limits: BackupLimits) => {
        const out = join(c.base, `out-${name}`);
        const card = join(c.base, `card-${name}.json`);
        const r = rbt({ sys, root: gov } as CommandContext, ['backup-check', '--root', c.root, '--out', out, '--card', card, '--dest', join(c.base, 'backups')], { identity, files: nodeBackupFiles, limits });
        return { r, out, card };
      };
      const probe = run('probe', BACKUP_LIMITS);
      expect(probe.r.code, probe.r.lines.join('\n')).toBe(0);
      const report = readReport(probe.out);
      const texts = [
        report.createdAt,
        ...report.roots,
        report.destination ?? '',
        ...report.foldersNotListed,
        ...report.linksNotFollowed,
        ...report.scanLimitsReached,
        ...report.shown,
        ...report.checkouts.flatMap((e) => [e.path, e.unreadableReason ?? '', e.newestRemoteTrackingCommitAt ?? '']),
      ];
      const longest = Math.max(...texts.map((t) => t.length));
      const at = run('at', { ...BACKUP_LIMITS, maxTextLength: longest });
      expect(at.r.code, at.r.lines.join('\n')).toBe(0);
      roundTrips(at.out, { ...BACKUP_LIMITS, maxTextLength: longest });
      const over = run('over', { ...BACKUP_LIMITS, maxTextLength: longest - 1 });
      expect(over.r.code).toBe(2);
      expect(over.r.lines.join('\n')).toContain('maxTextLength');
      expect([existsSync(over.out), existsSync(over.card)]).toEqual([false, false]);
    },
    2 * T,
  );
});

describe('the independent review findings, on the backup check', () => {
  it('reviewer ECC-01: letter case is folded one character for one character, so names NTFS keeps apart never fold to one', () => {
    expect(foldCase('abc\u00df')).toBe('ABC\u00df');
    expect(foldCase('\u0130')).not.toBe(foldCase('i\u0307'));
    if (WIN) {
      expect(samePath('C:\\X\\a', 'c:/x/A')).toBe(true);
      expect(samePath('C:\\x\\\u0130', 'C:\\x\\i\u0307')).toBe(false);
      expect(isInsidePath('C:\\x\\\u0130', 'C:\\x\\i\u0307\\y')).toBe(false);
    }
  });

  it(
    'reviewer ECC-01: two distinct roots whose names one lower-casing would fold together are both walked, and both checkouts counted',
    () => {
      const base = tmp('projectos-rbt-ecc01-');
      const one = join(base, '\u0130');
      const two = join(base, 'i\u0307');
      mkdirSync(one);
      mkdirSync(two);
      // TWO DISTINCT FOLDERS, by identity.
      expect(nodeBackupFiles.idOf(one)).not.toBe(nodeBackupFiles.idOf(two));
      for (const root of [one, two]) {
        const repo = join(root, 'repo');
        gitAt('init', '-q', '-b', 'main', repo);
        commitFile(repo, 'work.txt', 'committed here only\n', 'work');
      }
      const gov = tmp('projectos-rbt-gov-');
      const out = join(base, 'out');
      const r = check(watched().sys, gov, ['--root', one, '--root', two, '--out', out]);
      expect(r.code, r.lines.join('\n')).toBe(0);
      const report = readReport(out);
      expect(report.roots.length).toBe(2);
      expect(report.checkouts.length).toBe(2);
      expect(report.totals).toMatchObject({ checkouts: 2, readable: 2, checkoutsWithCommitsOnNoRemote: 2, commitsOnNoRemote: 2, complete: true });
    },
    T,
  );

  it('reviewer ECC-02: a rooted path with no drive is refused for every flag before any file or git call (Windows)', () => {
    if (!WIN) return;
    const base = 'C:\\projectos-ecc02-never';
    const good: Record<string, string> = { root: `${base}\\root`, out: `${base}\\out`, card: `${base}\\card.json`, dest: `${base}\\backups` };
    for (const flag of ['root', 'out', 'card', 'dest']) {
      for (const bad of ['\\projectos-ecc02-reports', '/projectos-ecc02-reports']) {
        const files = { calls: 0 };
        const { sys, calls } = watched();
        const given = { ...good, [flag]: bad };
        const argv = ['--root', given['root'] as string, '--out', given['out'] as string, '--card', given['card'] as string, '--dest', given['dest'] as string];
        const r = check(sys, base, argv, counted(nodeBackupFiles, files));
        expect([flag, bad, r.code]).toEqual([flag, bad, 2]);
        expect(r.lines.join('\n')).toContain(`--${flag} is refused: it does not start with a drive`);
        expect([flag, bad, files.calls, calls.length]).toEqual([flag, bad, 0, 0]);
      }
    }
  });

  it(
    'reviewer ECC-03: a .git that could not be looked at when found is not read, even when a later look would succeed, and its metadata is not walked',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const out = join(c.base, 'out');
      const marker = join(c.ahead, '.git');
      let first = true;
      const listed: string[] = [];
      const files: BackupFiles = {
        ...nodeBackupFiles,
        kindOf: (p) => {
          if (p === marker && first) {
            first = false;
            return 'uninspectable';
          }
          return nodeBackupFiles.kindOf(p);
        },
        listDir: (p) => (listed.push(p), nodeBackupFiles.listDir(p)),
      };
      const { sys, calls } = watched();
      const r = check(sys, gov, ['--root', c.root, '--out', out], files);
      expect(r.code, r.lines.join('\n')).toBe(0);
      expect(first).toBe(false);
      const report = readReport(out);
      const ahead = entryOf(report, 'a-ahead');
      expect([ahead.readable, ahead.notReadKind, ahead.unsupportedCategory, ahead.unreadableReason]).toEqual([false, MARKER_NOT_INSPECTED.kind, MARKER_NOT_INSPECTED.category, MARKER_NOT_INSPECTED.reason]);
      expect(report.totals.complete).toBe(false);
      // NOT ASKED AGAIN: no git call in it. ITS METADATA IS NOT WALKED: nothing under its .git is listed.
      expect(askedIn(calls, c.ahead)).toEqual([]);
      expect(listed.filter((p) => norm(p) === norm(marker) || norm(p).startsWith(`${norm(marker)}/`))).toEqual([]);
      expect(report.foldersNotListed).toContain(marker);
      // THE OTHER CHECKOUTS ARE READ AS BEFORE.
      expect(entryOf(report, 'c-noremote').commitsOnNoRemote).toBe(1);
    },
    T,
  );

  it(
    'reviewer ECC-01 (attempt 4): a commit reachable only through a tag of a tag is counted and selected; a tag of a tag that ends in a blob is left out',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      // THE COMMIT: made, tagged by an inner annotated tag, that tag tagged by an outer one; the inner ref
      // deleted and the branch moved back to its published commit. Only the outer tag still reaches it.
      commitFile(c.pushed, 'nested.txt', 'reachable through a tag of a tag only\n', 'nested');
      const nested = g(c.pushed, 'rev-parse', 'HEAD').trim();
      g(c.pushed, 'tag', '-a', '-m', 'inner', 'inner', nested);
      g(c.pushed, 'tag', '-a', '-m', 'outer', 'outer', 'inner');
      g(c.pushed, 'tag', '-d', 'inner');
      g(c.pushed, 'reset', '-q', '--hard', 'HEAD~1');
      // THE SAME SHAPE ENDING IN A BLOB.
      const loose = join(c.base, 'loose.txt');
      writeFileSync(loose, 'never committed\n');
      const blob = g(c.pushed, 'hash-object', '-w', loose).trim();
      g(c.pushed, 'tag', '-a', '-m', 'blob inner', 'blob-inner', blob);
      g(c.pushed, 'tag', '-a', '-m', 'blob outer', 'blob-outer', 'blob-inner');
      g(c.pushed, 'tag', '-d', 'blob-inner');

      const out = join(c.base, 'out');
      const { sys, calls } = watched();
      const r = check(sys, gov, ['--root', c.root, '--out', out]);
      expect(r.code, r.lines.join('\n')).toBe(0);
      const report = readReport(out);
      const pushed = entryOf(report, 'd-pushed');
      expect([pushed.readable, pushed.commitsOnNoRemote, pushed.newestCommitOnNoRemote]).toEqual([true, 1, nested]);
      expect(report.totals.complete).toBe(false); // the folder git cannot read, as in every scan of these checkouts
      const revs = calls.filter((x) => x.args.includes(c.pushed) && x.args.includes('rev-list'));
      expect(revs.length).toBeGreaterThan(0);
      for (const x of revs) {
        expect(x.args).toContain('--exclude=blob-outer');
        expect(x.args).not.toContain('--exclude=outer');
      }
    },
    T,
  );

  it('reviewer ECC-04: the selection leaves out, by name, each tag that names no commit, right before --tags', () => {
    expect(selectionArgs(false, false)).toEqual(['--branches', '--tags', '--not', '--remotes']);
    expect(selectionArgs(true, true, ['blob-note', 'blob-tag'])).toEqual(['HEAD', 'refs/stash', '--branches', '--exclude=blob-note', '--exclude=blob-tag', '--tags', '--not', '--remotes']);
  });

  it(
    'reviewer ECC-04: a tag that names a blob adds nothing to the count, and every read of the selection leaves it out by name',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const loose = join(c.base, 'loose.txt');
      writeFileSync(loose, 'never committed\n');
      const blob = g(c.noRemote, 'hash-object', '-w', loose).trim();
      g(c.noRemote, 'tag', 'blob-tag', blob);
      const out = join(c.base, 'out');
      const { sys, calls } = watched();
      expect(check(sys, gov, ['--root', c.root, '--out', out]).code).toBe(0);
      expect(entryOf(readReport(out), 'c-noremote').commitsOnNoRemote).toBe(1);
      const revs = calls.filter((x) => x.args.includes(c.noRemote) && x.args.includes('rev-list'));
      expect(revs.length).toBeGreaterThan(0);
      for (const x of revs) expect(x.args).toContain('--exclude=blob-tag');
    },
    T,
  );
});

/** A System that runs git as usual, except that the calls `answer` picks get its answer instead. */
function answering(answer: (args: readonly string[], real: () => ExecResult) => ExecResult | null): { sys: System; calls: Call[] } {
  const w = watched();
  const sys: System = {
    ...w.sys,
    exec: (cmd, args, options) => {
      const real = (): ExecResult => w.sys.exec(cmd, args, options);
      return answer(args, real) ?? real();
    },
  };
  return { sys, calls: w.calls };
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

describe('the frozen blocking findings of the pilot scope (F01–F12), on the backup check', () => {
  it('F01: a critical read counts only with exit 0 and nothing on the error stream; "absent" only with exit 1 and nothing on it', () => {
    expect(conclusive({ code: 0, stdout: 'x', stderr: '' })).toBe(true);
    expect(conclusive({ code: 0, stdout: 'x', stderr: 'warning: ignoring broken ref refs/heads/x\n' })).toBe(false);
    expect(conclusive({ code: 1, stdout: '', stderr: '' })).toBe(false);
    expect(conclusive({ code: 0, stdout: '', stderr: '', failure: 'timeout' })).toBe(false);
    expect(conclusivelyAbsent({ code: 1, stdout: '', stderr: '' })).toBe(true);
    expect(conclusivelyAbsent({ code: 1, stdout: '', stderr: 'fatal: bad object\n' })).toBe(false);
    expect(conclusivelyAbsent({ code: 0, stdout: '', stderr: '' })).toBe(false);
  });

  it(
    'F01, S2: a read of an ordinary checkout writes nothing on the error stream under the fixed git environment (no graft-file hint)',
    () => {
      const c = clients();
      expect(GIT_BASE_CONFIG).toContain('advice.graftFileDeprecated=false');
      const { sys } = watched();
      for (const args of [
        ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignore-submodules=all'],
        ['rev-list', '--branches', '--tags', '--not', '--remotes'],
        ['for-each-ref', '--format=%(refname)', 'refs/remotes'],
      ]) {
        const r = runGit(sys, ['-C', c.ahead, ...args], 60_000);
        expect([args[0], r.code, r.stderr]).toEqual([args[0], 0, '']);
        expect(conclusive(r)).toBe(true);
      }
    },
    T,
  );

  const DIAGNOSTIC = 'warning: ignoring broken ref refs/heads/x\n';
  const cases: { name: string; pick: (args: readonly string[]) => boolean; absent?: boolean }[] = [
    { name: 'the count of commits on no remote (a broken branch)', pick: (a) => a.includes('rev-list') && !a.some((x) => x.startsWith('--max-count')) && !a.includes('--walk-reflogs') },
    { name: 'the newest commit on no remote (a broken tag)', pick: (a) => a.includes('rev-list') && a.includes('--max-count=1') },
    { name: 'the newest remote-tracking commit (a broken remote-tracking ref)', pick: (a) => a.includes('for-each-ref') && a.includes('refs/remotes') },
    { name: 'the status (a folder it could not read)', pick: (a) => a.includes('status') },
    { name: 'whether HEAD is on a branch, answered "absent" with a diagnostic', pick: (a) => a.includes('symbolic-ref'), absent: true },
  ];
  for (const k of cases) {
    it(
      `F01: a diagnostic on ${k.name} makes the checkout not read, never a count`,
      () => {
        const c = clients();
        const gov = tmp('projectos-rbt-gov-');
        const out = join(c.base, 'out');
        const { sys } = answering((args, real) => {
          if (!args.includes(c.ahead) || !k.pick(args)) return null;
          const r = real();
          return k.absent === true ? { code: 1, stdout: '', stderr: 'fatal: injected diagnostic\n' } : { ...r, stderr: `${r.stderr}${DIAGNOSTIC}` };
        });
        const r = check(sys, gov, ['--root', c.root, '--out', out]);
        expect(r.code, r.lines.join('\n')).toBe(0);
        const report = readReport(out);
        const ahead = entryOf(report, 'a-ahead');
        expect([ahead.readable, ahead.notReadKind, ahead.commitsOnNoRemote]).toEqual([false, 'unreadable', null]);
        expect(ahead.unreadableReason).toMatch(k.absent === true ? /could not answer/ : /not conclusive: it wrote a diagnostic/);
        expect(report.totals.complete).toBe(false);
        // THE OTHER CHECKOUTS ARE READ AS BEFORE.
        expect(entryOf(report, 'c-noremote').commitsOnNoRemote).toBe(1);
      },
      T,
    );
  }

  it(
    'F01: a real broken branch in a checkout is never read as a count',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const out = join(c.base, 'out');
      writeFileSync(join(c.ahead, '.git', 'refs', 'heads', 'broken'), `${'0123456789abcdef'.repeat(2)}01234567\n`);
      const r = check(watched().sys, gov, ['--root', c.root, '--out', out]);
      expect(r.code, r.lines.join('\n')).toBe(0);
      const report = readReport(out);
      expect(entryOf(report, 'a-ahead').readable).toBe(false);
      expect(report.totals.complete).toBe(false);
    },
    T,
  );

  it(
    'F03: an --out, --card or --dest whose existing part has no readable real name is refused before any git call, and nothing is made',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      for (const flag of ['--out', '--card', '--dest'] as const) {
        const parent = tmp(`projectos-rbt-f03-${flag.slice(2)}-`);
        const files: BackupFiles = { ...nodeBackupFiles, realPath: (p) => (norm(p) === norm(parent) ? null : nodeBackupFiles.realPath(p)) };
        const out = flag === '--out' ? join(parent, 'out') : join(c.base, `out-${flag.slice(2)}`);
        const card = flag === '--card' ? join(parent, 'card.json') : join(c.base, `card-${flag.slice(2)}.json`);
        const dest = flag === '--dest' ? join(parent, 'backups') : join(c.base, 'backups');
        const { sys, calls } = watched();
        const r = check(sys, gov, ['--root', c.root, '--out', out, '--card', card, '--dest', dest], files);
        expect([flag, r.code]).toEqual([flag, 2]);
        expect(r.lines.join('\n')).toContain(`${flag} is refused: ${UNRESOLVED_PREFIX}`);
        expect(calls).toEqual([]);
        expect(readdirSync(parent)).toEqual([]);
        expect([existsSync(out), existsSync(card)]).toEqual([false, false]);
      }
      // placeOf itself: the existing part must resolve; its spelling as given is never used instead.
      const base = tmp('projectos-rbt-f03-unit-');
      const blind: BackupFiles = { ...nodeBackupFiles, realPath: (p) => (norm(p) === norm(base) ? null : nodeBackupFiles.realPath(p)) };
      expect(placeOf(blind, join(base, 'missing', 'x'))).toEqual({ ok: false, problem: UNRESOLVED_PREFIX });
      expect(placeOf(nodeBackupFiles, join(base, 'missing', 'x')).ok).toBe(true);
    },
    T,
  );

  it('F06: one rule for a usable folder identity', () => {
    expect(usableIdentity('2345:6789')).toBe(true);
    for (const bad of [null, '', '12', '12:', ':12', '12:0', '12:000', 'a:1', '1:2:3', ' 1:2']) expect([bad, usableIdentity(bad)]).toEqual([bad, false]);
  });

  it(
    'F06: a checkout whose folder identity is not usable is recorded as not read, with no git call in it, and the result is incomplete',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const out = join(c.base, 'out');
      for (const [i, id] of [null, '7:0'].entries()) {
        const files: BackupFiles = { ...nodeBackupFiles, idOf: (p) => (norm(p) === norm(c.changed) ? id : nodeBackupFiles.idOf(p)) };
        const { sys, calls } = watched();
        const at = join(out, `case-${i}`);
        const r = check(sys, gov, ['--root', c.root, '--out', at], files);
        expect(r.code, r.lines.join('\n')).toBe(0);
        const report = readReport(at);
        const e = entryOf(report, 'b-changed');
        expect([e.readable, e.notReadKind, e.unsupportedCategory, e.unreadableReason]).toEqual([false, IDENTITY_NOT_READ.kind, IDENTITY_NOT_READ.category, IDENTITY_NOT_READ.reason]);
        expect(askedIn(calls, c.changed)).toEqual([]);
        expect(report.totals).toMatchObject({ unsupportedNotRead: 1, complete: false });
      }
    },
    T,
  );

  it(
    'F05: the report contract refuses every record the scan could never write, each by its own rule',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const out = join(c.base, 'out');
      const written = check(watched().sys, gov, ['--root', c.root, '--out', out, '--card', join(c.base, 'card.json'), '--dest', join(c.base, 'backups')]);
      expect(written.code, written.lines.join('\n')).toBe(0);
      const report = readReport(out);
      expect(parseReport(reportText(report), BACKUP_LIMITS).ok).toBe(true);
      // Entries: 0 a-ahead (2 commits), 1 b-changed (0 commits, changed files), 2 c-noremote, 3 d-pushed, 4 e-unreadable.
      type Raw = Record<string, unknown>;
      const entry = (r: Raw, i: number): Raw => (r['checkouts'] as Raw[])[i] as Raw;
      const field = (r: Raw, k: string): Raw => r[k] as Raw;
      const MAX = Number.MAX_SAFE_INTEGER;
      const mutations: { rule: string; words: RegExp; change: (r: Raw) => void }[] = [
        { rule: 'changed plus untracked', words: /tracked changes plus its untracked files/, change: (r) => { entry(r, 1)['changedOrUntrackedFiles'] = 3; } },
        {
          rule: 'a total that is not a safe integer',
          words: /not a safe integer/,
          change: (r) => {
            entry(r, 0)['commitsOnNoRemote'] = MAX;
            entry(r, 2)['commitsOnNoRemote'] = MAX;
          },
        },
        { rule: 'totals that are not the sums', words: /totals are not what/, change: (r) => { field(r, 'totals')['commitsOnNoRemote'] = 4; } },
        { rule: 'a read entry without a count', words: /readable but has no remotes count/, change: (r) => { entry(r, 0)['remotes'] = null; } },
        { rule: 'a read entry without an answer', words: /readable but does not say headDetached/, change: (r) => { entry(r, 0)['headDetached'] = null; } },
        { rule: 'an entry not read that carries a count', words: /not read but carries counts/, change: (r) => { entry(r, 4)['remotes'] = 0; } },
        { rule: 'zero commits with a newest one', words: /no commits on no remote but names a newest one/, change: (r) => { entry(r, 1)['newestCommitOnNoRemote'] = 'a'.repeat(40); } },
        { rule: 'zero commits with a fingerprint not of no commits', words: /fingerprint is not that of no commits/, change: (r) => { entry(r, 1)['revisionSetSha256'] = 'b'.repeat(64); } },
        { rule: 'commits with no lowercase 40-hex newest one', words: /40 lowercase hex/, change: (r) => { entry(r, 0)['newestCommitOnNoRemote'] = String(entry(r, 0)['newestCommitOnNoRemote']).toUpperCase(); } },
        { rule: 'commits with a newest id of another length', words: /40 lowercase hex/, change: (r) => { entry(r, 0)['newestCommitOnNoRemote'] = 'c'.repeat(64); } },
        { rule: 'commits with the fingerprint of no commits', words: /fingerprint is that of no commits/, change: (r) => { entry(r, 0)['revisionSetSha256'] = EMPTY_SET_SHA256; } },
        { rule: 'a read entry with filters not switched off', words: /does not say its status was read with filters switched off/, change: (r) => { entry(r, 0)['filtersSwitchedOff'] = false; } },
        { rule: 'an entry not read that says its status was read', words: /not read but says its status was read/, change: (r) => { entry(r, 4)['filtersSwitchedOff'] = true; } },
        { rule: 'a field the scan never writes, on an entry', words: /field the scan never writes/, change: (r) => { entry(r, 0)['note'] = 'x'; } },
        { rule: 'a field the check never writes, on the report', words: /field the check never writes/, change: (r) => { r['note'] = 'x'; } },
        { rule: 'a status statement in other words', words: /what its changed-file count is/, change: (r) => { r['statusStatement'] = `${STATUS_STATEMENT} (an upper bound)`; } },
        { rule: 'shown counts the totals do not give', words: /shown counts are not the ones/, change: (r) => { (r['shown'] as string[])[0] = 'commits selected for copying: 4'; } },
        { rule: 'declared limits other than the contract', words: /declares limits that are not/, change: (r) => { field(r, 'limits')['maxCheckouts'] = Number(field(r, 'limits')['maxCheckouts']) + 1; } },
      ];
      for (const m of mutations) {
        const raw = JSON.parse(reportText(report)) as Raw;
        m.change(raw);
        const parsed = parseReport(JSON.stringify(raw), BACKUP_LIMITS);
        expect([m.rule, parsed.ok]).toEqual([m.rule, false]);
        if (!parsed.ok) expect([m.rule, parsed.problem]).toEqual([m.rule, expect.stringMatching(m.words)]);
      }
      // A SCAN LIMIT IN A FORM THIS CHECK NEVER WRITES, in a report otherwise as buildReport writes it.
      const named = buildReport(report.createdAt, report.roots, report.destination, report.checkouts, { foldersNotListed: [], linksNotFollowed: [], limitsReached: ['maxEverything (1)'] }, BACKUP_LIMITS);
      expect(reportProblem(JSON.parse(reportText(named)), BACKUP_LIMITS)).toMatch(/scan limit this check never names/);
      // A HAND-BUILT READ ENTRY AS THE SCAN WRITES ONE is accepted; the same with no commits and a newest one is not.
      const plain: CheckoutEntry = { ...notReadEntry(join(c.base, 'hand'), IDENTITY_NOT_READ) };
      const handRead: CheckoutEntry = {
        ...plain,
        readable: true,
        notReadKind: null,
        unsupportedCategory: null,
        unreadableReason: null,
        remotes: 0,
        remoteTrackingRefs: 0,
        headDetached: false,
        headUnborn: false,
        stashCopied: false,
        commitsOnNoRemote: 0,
        revisionSetSha256: EMPTY_SET_SHA256,
        changedFiles: 0,
        untrackedFiles: 0,
        changedOrUntrackedFiles: 0,
        filtersSwitchedOff: true,
      };
      const handReport = buildReport(report.createdAt, report.roots, null, [handRead], { foldersNotListed: [], linksNotFollowed: [], limitsReached: [] }, BACKUP_LIMITS);
      expect(reportProblem(JSON.parse(reportText(handReport)), BACKUP_LIMITS)).toBeNull();
      const wrong = buildReport(report.createdAt, report.roots, null, [{ ...handRead, newestCommitOnNoRemote: 'd'.repeat(40) }], { foldersNotListed: [], linksNotFollowed: [], limitsReached: [] }, BACKUP_LIMITS);
      expect(reportProblem(JSON.parse(reportText(wrong)), BACKUP_LIMITS)).toMatch(/names a newest one/);
    },
    T,
  );

  // F05 / T03 / T14: each scan limit named is one the declared limits give, named once; and no checkout is both
  // detached and unborn. Built through buildReport, so the totals and statements agree with the names.
  it('F05: a scan limit must be exactly one the declared limits give, named once, and no checkout is both detached and unborn (T03, T14)', () => {
    const at = (name: string): string => (WIN ? `C:\\rbt-f05-limits\\${name}` : `/rbt-f05-limits/${name}`);
    const scanWith = (limitsReached: string[]) => ({ foldersNotListed: [], linksNotFollowed: [], limitsReached });
    const reportWith = (limitsReached: string[], entries: CheckoutEntry[] = [], limits: BackupLimits = BACKUP_LIMITS) =>
      JSON.parse(reportText(buildReport('2026-12-23T00:00:00.000Z', [at('')], null, entries, scanWith(limitsReached), limits)));
    expect(reportProblem(reportWith(['maxDepth (64)', 'maxFolders (200000)', 'maxCheckouts (10000)']), BACKUP_LIMITS)).toBeNull();
    // A NUMBER THE DECLARED LIMITS DO NOT GIVE: maxDepth is 64, so 63 is refused.
    expect(reportProblem(reportWith(['maxDepth (63)']), BACKUP_LIMITS)).toMatch(/scan limit this check never names/);
    expect(reportProblem(reportWith(['maxFolders (1)']), BACKUP_LIMITS)).toMatch(/scan limit this check never names/);
    // A DECLARED LIMIT DIFFERENT FROM THE CONTRACT'S: the name is judged by the limits this check shares, so 63 is refused there too.
    expect(reportProblem(reportWith(['maxDepth (63)'], [], { ...BACKUP_LIMITS, maxDepth: 63 }), BACKUP_LIMITS)).toMatch(/scan limit this check never names|declares limits/);
    // THE SAME LIMIT NAMED TWICE is refused.
    expect(reportProblem(reportWith(['maxDepth (64)', 'maxDepth (64)']), BACKUP_LIMITS)).toMatch(/names a scan limit twice/);
    // A CHECKOUT BOTH DETACHED AND UNBORN is refused; detached alone and unborn alone are accepted.
    const base: CheckoutEntry = {
      ...notReadEntry(at('hand'), IDENTITY_NOT_READ),
      readable: true,
      notReadKind: null,
      unsupportedCategory: null,
      unreadableReason: null,
      remotes: 0,
      remoteTrackingRefs: 0,
      headDetached: false,
      headUnborn: false,
      stashCopied: false,
      commitsOnNoRemote: 0,
      revisionSetSha256: EMPTY_SET_SHA256,
      changedFiles: 0,
      untrackedFiles: 0,
      changedOrUntrackedFiles: 0,
      filtersSwitchedOff: true,
    };
    expect(reportProblem(reportWith([], [{ ...base, headDetached: true }]), BACKUP_LIMITS)).toBeNull();
    expect(reportProblem(reportWith([], [{ ...base, headUnborn: true }]), BACKUP_LIMITS)).toBeNull();
    expect(reportProblem(reportWith([], [{ ...base, headDetached: true, headUnborn: true }]), BACKUP_LIMITS)).toMatch(/both detached and unborn/);
  });

  // S3 / T19: the checkout limit at its boundary. A scan of exactly maxCheckouts is complete; one checkout beyond
  // names the limit, writes an incomplete report that meets the contract, and refuses the card.
  it('S3: a scan of exactly maxCheckouts is complete, and one checkout beyond names the limit and refuses the card (S3, T19)', () => {
    const c = clients();
    const gov = tmp('projectos-rbt-gov-');
    const { sys } = watched();
    const atLimit = join(c.base, 'out-checkouts-at');
    const at = check(sys, gov, ['--root', c.root, '--out', atLimit], nodeBackupFiles, { ...BACKUP_LIMITS, maxCheckouts: 5 });
    expect(at.code, at.lines.join('\n')).toBe(0);
    const atReport = readReport(atLimit);
    expect([atReport.checkouts.length, atReport.scanLimitsReached]).toEqual([5, []]);
    const beyond = join(c.base, 'out-checkouts-beyond');
    const card = join(c.base, 'card-checkouts-beyond.json');
    const over = check(sys, gov, ['--root', c.root, '--out', beyond, '--card', card, '--dest', join(c.base, 'dest-checkouts-beyond')], nodeBackupFiles, {
      ...BACKUP_LIMITS,
      maxCheckouts: 4,
    });
    expect(over.code).toBe(2);
    expect(over.lines.join('\n')).toContain('REFUSED: the card was not written');
    expect(existsSync(card)).toBe(false);
    const beyondReport = readReport(beyond);
    expect([beyondReport.checkouts.length, beyondReport.scanLimitsReached]).toEqual([4, ['maxCheckouts (4)']]);
  });

  // 8b (LOW): a folder whose file id is 0 has no usable identity, as `usableIdentity` says; the stat-based identity is no identity.
  it('8b: a folder whose file id is 0 has no identity, as usableIdentity judges it (F06, W9)', () => {
    const folder = { dev: BigInt(7), ino: BigInt(0), isDirectory: () => true, isSymbolicLink: () => false };
    expect(folderIdFromStat(folder)).toBeNull();
    expect(folderIdFromStat({ ...folder, ino: BigInt(5) })).toBe('7:5');
    expect(folderIdFromStat({ ...folder, isDirectory: () => false })).toBeNull();
    expect(folderIdFromStat({ ...folder, isSymbolicLink: () => true })).toBeNull();
    expect(usableIdentity(folderIdFromStat(folder))).toBe(false);
  });

  // 8a (LOW): a --card that names the report file itself is refused before any checkout is read, so the report
  // is never written and then written over.
  it('8a: a --card that names the report file is refused before any checkout is read, and no report is written (criterion 18)', () => {
    const c = clients();
    const gov = tmp('projectos-rbt-gov-');
    const { sys, calls } = watched();
    const out = join(c.base, 'out-card-is-report');
    const r = check(sys, gov, ['--root', c.root, '--out', out, '--card', join(out, REPORT_FILE), '--dest', join(c.base, 'dest-card-is-report')]);
    expect(r.code).toBe(2);
    expect(r.lines.join('\n')).toContain('--card names the report file');
    expect(calls).toEqual([]);
    expect(existsSync(join(out, REPORT_FILE))).toBe(false);
  });

  // T06 (tests only): the card and the backup folder are kept out of every DISCOVERED checkout, directly and through
  // an existing junction; and a backup folder that holds a discovered checkout is refused. Nothing is written.
  it('T06: --card and --dest inside a discovered checkout (directly or through a junction) and a --dest holding one are refused (T06)', () => {
    const c = clients();
    const gov = tmp('projectos-rbt-gov-');
    const { sys } = watched();
    const junction = join(c.base, 'j-into-ahead');
    symlinkSync(c.ahead, junction, 'junction');
    const cases: { name: string; argv: string[]; words: string }[] = [
      { name: 'card inside a discovered checkout', argv: ['--card', join(c.ahead, 'card.json'), '--dest', join(c.base, 'dest-t06-a')], words: '--card file lies inside a checkout that is being read' },
      { name: 'card through a junction into a checkout', argv: ['--card', join(junction, 'card.json'), '--dest', join(c.base, 'dest-t06-b')], words: '--card file lies inside a checkout that is being read' },
      { name: 'dest inside a discovered checkout', argv: ['--card', join(c.base, 'card-t06-c.json'), '--dest', join(c.ahead, 'copies')], words: '--dest lies inside a checkout that is being read' },
      { name: 'dest through a junction into a checkout', argv: ['--card', join(c.base, 'card-t06-d.json'), '--dest', join(junction, 'copies')], words: '--dest lies inside a checkout that is being read' },
      { name: 'dest holding a discovered checkout', argv: ['--card', join(c.base, 'card-t06-e.json'), '--dest', c.root], words: '--dest lies inside a checkout that is being read, or holds one' },
    ];
    for (const k of cases) {
      const out = join(c.base, `out-${k.name.replace(/\W+/g, '-')}`);
      const r = check(sys, gov, ['--root', c.root, '--out', out, ...k.argv]);
      expect([k.name, r.code]).toEqual([k.name, 2]);
      expect([k.name, r.lines.join('\n')]).toEqual([k.name, expect.stringContaining(k.words)]);
      expect([k.name, existsSync(join(out, REPORT_FILE))]).toEqual([k.name, false]);
      expect([k.name, existsSync(k.argv[k.argv.indexOf('--card') + 1] as string)]).toEqual([k.name, false]);
    }
  });

  // S3 / T19: the report size limit at its boundary. A report of exactly maxReportBytes is published; one byte
  // beyond is refused by backup-check, before anything is written. The report declares its own limit, so its size
  // depends on the number it declares: the limit is iterated to the report's own size first.
  it('S3: a report of exactly maxReportBytes is published, and one byte beyond is refused before anything is written (S3, T19)', () => {
    const c = clients();
    const gov = tmp('projectos-rbt-gov-');
    const { sys } = watched();
    let limits: BackupLimits = BACKUP_LIMITS;
    let size = 0;
    let out = '';
    for (let i = 0; i < 6; i += 1) {
      out = join(c.base, `out-bytes-${i}`);
      const r = check(sys, gov, ['--root', c.root, '--out', out], nodeBackupFiles, limits);
      expect(r.code, r.lines.join('\n')).toBe(0);
      size = readFileSync(join(out, REPORT_FILE)).length;
      if (size === limits.maxReportBytes) break;
      limits = { ...limits, maxReportBytes: size };
    }
    expect(size).toBe(limits.maxReportBytes);
    expect(readReport(out).checkouts.length).toBe(5);
    const beyond = join(c.base, 'out-bytes-beyond');
    const refused = check(sys, gov, ['--root', c.root, '--out', beyond], nodeBackupFiles, { ...limits, maxReportBytes: size - 1 });
    expect(refused.code).toBe(2);
    expect(refused.lines.join('\n')).toContain('would not meet the report contract');
    expect(existsSync(join(beyond, REPORT_FILE))).toBe(false);
  });

  it(
    'F10: an unexpected error while the report is written stops the command non-zero and names it left behind',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const out = join(c.base, 'out');
      const held = new Set<number>();
      const files: BackupFiles = {
        ...nodeBackupFiles,
        reserve: (p) => {
          const h = nodeBackupFiles.reserve(p);
          if (h !== null && p.endsWith('report.json')) held.add(h);
          return h;
        },
        writeInto: (h, t) => {
          if (held.has(h)) throw new Error('injected write failure');
          return nodeBackupFiles.writeInto(h, t);
        },
      };
      const r = check(watched().sys, gov, ['--root', c.root, '--out', out], files);
      const text = r.lines.join('\n');
      expect(r.code, text).toBe(2);
      expect(text).toContain('STOPPED: backup-check stopped on an unexpected error (injected write failure)');
      expect(text).toContain(`LEFT BEHIND (report): ${join(out, 'report.json')}`);
      expect(text).not.toContain('WRITTEN (');
    },
    T,
  );

  it(
    'F10: an unexpected error while the card is written names the report as written and the card as left behind',
    () => {
      const c = clients();
      const gov = tmp('projectos-rbt-gov-');
      const out = join(c.base, 'out');
      const card = join(c.base, 'card.json');
      const held = new Set<number>();
      const files: BackupFiles = {
        ...nodeBackupFiles,
        reserve: (p) => {
          const h = nodeBackupFiles.reserve(p);
          if (h !== null && norm(p) === norm(card)) held.add(h);
          return h;
        },
        writeInto: (h, t) => {
          if (held.has(h)) throw new Error('injected write failure');
          return nodeBackupFiles.writeInto(h, t);
        },
      };
      const r = check(watched().sys, gov, ['--root', c.root, '--out', out, '--card', card, '--dest', join(c.base, 'backups')], files);
      const text = r.lines.join('\n');
      expect(r.code, text).toBe(2);
      expect(text).toContain('STOPPED: backup-check stopped on an unexpected error');
      expect(text).toContain(`WRITTEN (report): ${join(out, 'report.json')}`);
      expect(text).toContain(`LEFT BEHIND (card): ${card}`);
    },
    T,
  );

  it('F09: a holding folder whose identity cannot be read is entered in the ledger and left, and the reservation with it', () => {
    const base = tmp('projectos-rbt-f09-');
    const path = join(base, 'x.bundle');
    const ledger = new Ledger();
    const entry = ledger.made('reservation', path);
    const holding = join(base, '.projectops-unfilled-stub');
    const files: BackupFiles = { ...nodeBackupFiles, discard: () => ({ gone: false, holding: { path: holding, id: null, removed: false } }) };
    expect(giveBackReservation(files, ledger, entry, -1, path, 'left on purpose')).toBe(false);
    expect(ledger.finalLeft().map((l) => [l.kind, l.path])).toEqual([
      ['reservation', path],
      ['holding-folder', holding],
    ]);
    const removedFiles: BackupFiles = { ...nodeBackupFiles, discard: () => ({ gone: true, holding: { path: holding, id: '1:2', removed: true } }) };
    const ledger2 = new Ledger();
    const entry2 = ledger2.made('reservation', path);
    expect(giveBackReservation(removedFiles, ledger2, entry2, -1, path, 'unused')).toBe(true);
    expect(ledger2.entries.map((e) => [e.kind, e.outcome])).toEqual([
      ['reservation', 'removed'],
      ['holding-folder', 'removed'],
    ]);
  });

  it('F12: off Windows, backup-check is refused before any path is touched and before any git call', () => {
    const files = { calls: 0 };
    const system = { calls: 0 };
    const { sys, calls } = watched();
    const r = rbtCommand({ sys: counted(sys, system), root: 'C:\\never-touched' } as CommandContext, ['backup-check', '--root', 'C:\\never-touched\\root', '--out', 'C:\\never-touched\\out'], {
      identity,
      files: counted(nodeBackupFiles, files),
      limits: BACKUP_LIMITS,
      platform: 'linux',
    });
    expect(r.code).toBe(2);
    expect(r.lines.join('\n')).toContain(PLATFORM_REFUSAL);
    expect([files.calls, system.calls, calls.length]).toEqual([0, 0, 0]);
    // A command that does not exist is still a usage answer, on any platform.
    expect(rbtCommand({ sys, root: 'C:\\never-touched' } as CommandContext, ['nothing'], { platform: 'linux' }).code).toBe(1);
  });
});

describe('F75 slice 1: --max-folders, the list-entry stop, and a report that records its own folder limit', () => {
  /** A base folder holding `root` (one checkout with one commit, `repo`) and an `out` folder for the report. */
  function oneCheckout(): { base: string; root: string; repo: string } {
    const base = tmp('projectos-rbt-f75-');
    const root = join(base, 'root');
    mkdirSync(root);
    const repo = join(root, 'repo');
    gitAt('init', '-q', '-b', 'main', repo);
    commitFile(repo, 'a.txt', 'a\n', 'a');
    return { base, root, repo };
  }
  /** A root holding three empty folders: four folders with the root, so `--max-folders 3` stops at the fourth. */
  function fourFolders(): { base: string; root: string } {
    const base = tmp('projectos-rbt-f75-');
    const root = join(base, 'root');
    for (const d of ['d1', 'd2', 'd3']) mkdirSync(join(root, d), { recursive: true });
    return { base, root };
  }
  const govOf = (): string => tmp('projectos-rbt-gov-');

  it('the default is the contract 200,000, recorded in the report; the ceiling is 2,000,000', () => {
    expect([BACKUP_LIMITS.maxFolders, MAX_SCAN_FOLDERS_CEILING]).toEqual([200_000, 2_000_000]);
    const f = oneCheckout();
    const out = join(f.base, 'out');
    const r = check(watched().sys, govOf(), ['--root', f.root, '--out', out]);
    expect(r.code, r.lines.join('\n')).toBe(0);
    expect(readReport(out).limits).toEqual(BACKUP_LIMITS);
  });

  it('a chosen N is honoured, recorded as limits.maxFolders, and the report parses with the carry-out parser', () => {
    const f = oneCheckout();
    const out = join(f.base, 'out');
    const r = check(watched().sys, govOf(), ['--root', f.root, '--out', out, '--max-folders', '7']);
    expect(r.code, r.lines.join('\n')).toBe(0);
    expect(readReport(out).limits).toEqual({ ...BACKUP_LIMITS, maxFolders: 7 });
    // Carry-out reads with BACKUP_LIMITS (the default): a report with another maxFolders must still be accepted.
    const parsed = parseReport(readFileSync(join(out, 'report.json'), 'utf8'));
    expect(parsed.ok, parsed.ok ? '' : parsed.problem).toBe(true);
  });

  it('N folders are walked without a stop; N+1 folders stop at the named limit, write an INCOMPLETE report and no card', () => {
    const f = fourFolders();
    const atN = join(f.base, 'out-at');
    const r4 = check(watched().sys, govOf(), ['--root', f.root, '--out', atN, '--max-folders', '4']);
    expect(r4.code, r4.lines.join('\n')).toBe(0);
    expect(readReport(atN).scanLimitsReached).toEqual([]);

    const out = join(f.base, 'out');
    const card = join(f.base, 'card.json');
    const r = check(watched().sys, govOf(), ['--root', f.root, '--out', out, '--max-folders', '3', '--card', card, '--dest', join(f.base, 'backups')]);
    expect(r.code).toBe(2);
    expect(r.lines.join('\n')).toContain('scan limit reached: maxFolders (3)');
    expect(existsSync(card)).toBe(false);
    const report = readReport(out);
    expect([report.scanLimitsReached, report.totals.complete]).toEqual([['maxFolders (3)'], false]);
    expect(parseReport(readFileSync(join(out, 'report.json'), 'utf8'), BACKUP_LIMITS).ok).toBe(true);
  });

  it('the ceiling itself is accepted and recorded', () => {
    const f = oneCheckout();
    const out = join(f.base, 'out');
    const r = check(watched().sys, govOf(), ['--root', f.root, '--out', out, '--max-folders', String(MAX_SCAN_FOLDERS_CEILING)]);
    expect(r.code, r.lines.join('\n')).toBe(0);
    expect(readReport(out).limits.maxFolders).toBe(MAX_SCAN_FOLDERS_CEILING);
  });

  it('a malformed or over-ceiling --max-folders is refused before any filesystem or git call', () => {
    const bad = ['0', '-1', '+5', ' 5', '5 ', '05', '1.5', '1e3', '0x10', 'abc', `${MAX_SCAN_FOLDERS_CEILING + 1}`, '99999999999999999999999'];
    for (const v of bad) {
      const files = { calls: 0 };
      const system = { calls: 0 };
      const { sys, calls } = watched();
      const r = rbtCommand({ sys: counted(sys, system), root: 'C:\\never-touched' } as CommandContext, ['backup-check', '--root', 'C:\\never-touched\\root', '--out', 'C:\\never-touched\\out', '--max-folders', v], {
        identity,
        files: counted(nodeBackupFiles, files),
        limits: BACKUP_LIMITS,
        platform: 'win32',
      });
      expect([v, r.code, files.calls, system.calls, calls.length], v).toEqual([v, 1, 0, 0, 0]);
      expect(r.lines.join('\n')).toContain('--max-folders');
    }
  });

  it('a report naming a maxFolders other than its own limits.maxFolders is refused, and so is any out-of-range maxFolders', () => {
    const f = fourFolders();
    const out = join(f.base, 'out');
    expect(check(watched().sys, govOf(), ['--root', f.root, '--out', out, '--max-folders', '3']).code).toBe(0);
    const text = readFileSync(join(out, 'report.json'), 'utf8');
    const fresh = (): Record<string, any> => JSON.parse(text) as Record<string, any>;
    expect(reportProblem(fresh(), BACKUP_LIMITS)).toBeNull();

    const declaredFour = fresh();
    declaredFour['limits']['maxFolders'] = 4;
    expect(reportProblem(declaredFour, BACKUP_LIMITS)).toContain('not its own declared maxFolders (4)');

    const named = fresh();
    named['scanLimitsReached'] = ['maxFolders (300000)'];
    expect(reportProblem(named, BACKUP_LIMITS)).toContain('maxFolders');

    for (const v of [0, -3, 1.5, '3', MAX_SCAN_FOLDERS_CEILING + 1, Number.MAX_SAFE_INTEGER + 2]) {
      const bad = fresh();
      bad['limits']['maxFolders'] = v;
      expect([v, reportProblem(bad, BACKUP_LIMITS) === null], String(v)).toEqual([v, false]);
    }
    // The other seven limits stay the contract's: a report declaring a different maxDepth is refused.
    const depth = fresh();
    depth['limits']['maxDepth'] = 65;
    expect(reportProblem(depth, BACKUP_LIMITS)).toContain('declares limits that are not');
  });

  it('the range of the report-declared maxFolders is checked on its own: a complete report refuses each bad value and takes the ceiling', () => {
    // A run with no stop names no scan limit, so only the declared value's own range can refuse a changed report.
    const f = oneCheckout();
    const out = join(f.base, 'out');
    expect(check(watched().sys, govOf(), ['--root', f.root, '--out', out, '--max-folders', '7']).code).toBe(0);
    const text = readFileSync(join(out, 'report.json'), 'utf8');
    const withFolders = (v: unknown): Record<string, any> => {
      const raw = JSON.parse(text) as Record<string, any>;
      raw['limits']['maxFolders'] = v;
      return raw;
    };
    expect(reportProblem(withFolders(7), BACKUP_LIMITS)).toBeNull();
    expect(reportProblem(withFolders(MAX_SCAN_FOLDERS_CEILING), BACKUP_LIMITS)).toBeNull();
    for (const v of [0, -3, 1.5, '3', MAX_SCAN_FOLDERS_CEILING + 1, Number.MAX_SAFE_INTEGER + 2]) {
      expect([v, reportProblem(withFolders(v), BACKUP_LIMITS) === null], String(v)).toEqual([v, false]);
    }
  });

  it('a walk whose links reach maxListEntries stops at a named limit; unlisted folders count the same way', () => {
    const base = tmp('projectos-rbt-f75-');
    const root = join(base, 'root');
    for (const d of ['link-1', 'link-2', 'link-3']) mkdirSync(join(root, d), { recursive: true });
    const linked: BackupFiles = { ...nodeBackupFiles, kindOf: (p) => (basename(p).startsWith('link-') ? 'link' : nodeBackupFiles.kindOf(p)) };
    const run = (name: string, max: number, withCard: boolean) => {
      const out = join(base, `out-${name}`);
      const card = join(base, `card-${name}.json`);
      const argv = ['--root', root, '--out', out, ...(withCard ? ['--card', card, '--dest', join(base, 'backups')] : [])];
      return { r: check(watched().sys, govOf(), argv, linked, { ...BACKUP_LIMITS, maxListEntries: max }), out, card };
    };
    // Three links under a limit of 4 do not reach it: the walk finishes, complete for lists.
    const under = run('under', 4, false);
    expect(under.r.code, under.r.lines.join('\n')).toBe(0);
    expect([readReport(under.out).linksNotFollowed.length, readReport(under.out).scanLimitsReached]).toEqual([3, []]);
    // Three links under a limit of 3 REACH it: the walk stops, the report is written INCOMPLETE and no card is written.
    const reached = run('reached', 3, true);
    expect([reached.r.code, existsSync(reached.card)]).toEqual([2, false]);
    expect(reached.r.lines.join('\n')).toContain('scan limit reached: maxListEntries (3)');
    const atReached = readReport(reached.out);
    expect([atReached.scanLimitsReached, atReached.totals.complete]).toEqual([['maxListEntries (3)'], false]);
    // With a limit of 2 the list never holds more than 2 entries, and the report still meets the contract it declares.
    const two = run('two', 2, false);
    expect(readReport(two.out).linksNotFollowed.length).toBe(2);
    expect(readReport(two.out).scanLimitsReached).toEqual(['maxListEntries (2)']);

    // Unlisted folders (a listing that fails) reach the same limit the same way.
    const failing = join(base, 'failing');
    mkdirSync(failing);
    for (const d of ['bad-1', 'bad-2', 'bad-3']) mkdirSync(join(failing, d), { recursive: true });
    const unlistable: BackupFiles = { ...nodeBackupFiles, listDir: (p) => (basename(p).startsWith('bad-') ? null : nodeBackupFiles.listDir(p)) };
    const out = join(base, 'out-unlisted');
    const r = check(watched().sys, govOf(), ['--root', failing, '--out', out], unlistable, { ...BACKUP_LIMITS, maxListEntries: 2 });
    expect(r.code, r.lines.join('\n')).toBe(0);
    const report = readReport(out);
    expect([report.foldersNotListed.length, report.scanLimitsReached, report.totals.complete]).toEqual([2, ['maxListEntries (2)'], false]);
  });

  it('PR122-04: the links-not-followed list reaching maxListEntries stops the walk, names it, and no later root is walked', () => {
    const base = tmp('projectos-rbt-f75-');
    const first = join(base, 'first');
    const later = join(base, 'later');
    for (const d of ['link-1', 'link-2']) mkdirSync(join(first, d), { recursive: true });
    mkdirSync(join(later, 'visit-me'), { recursive: true });
    const visited: string[] = [];
    const linked: BackupFiles = {
      ...nodeBackupFiles,
      kindOf: (p) => (basename(p).startsWith('link-') ? 'link' : nodeBackupFiles.kindOf(p)),
      listDir: (p) => {
        visited.push(basename(p));
        return nodeBackupFiles.listDir(p);
      },
    };
    const out = join(base, 'out');
    const card = join(base, 'card.json');
    const r = check(watched().sys, govOf(), ['--root', first, '--root', later, '--out', out, '--card', card, '--dest', join(base, 'backups')], linked, { ...BACKUP_LIMITS, maxListEntries: 2 });
    expect(r.code).toBe(2);
    expect(r.lines.join('\n')).toContain('scan limit reached: maxListEntries (2)');
    expect(existsSync(card)).toBe(false);
    const report = readReport(out);
    expect([report.linksNotFollowed.length, report.scanLimitsReached, report.totals.complete]).toEqual([2, ['maxListEntries (2)'], false]);
    // The second root, and the folder under it, are never listed.
    expect(visited).not.toContain('later');
    expect(visited).not.toContain('visit-me');
  });
});

describe('F75 repair: the list-limit rule, the bounds, the parser and the walk', () => {
  function oneCheckout(): { base: string; root: string } {
    const base = tmp('projectos-rbt-f75r-');
    const root = join(base, 'root');
    mkdirSync(root);
    gitAt('init', '-q', '-b', 'main', join(root, 'repo'));
    commitFile(join(root, 'repo'), 'a.txt', 'a\n', 'a');
    return { base, root };
  }
  /** Three folders marked as links (never followed), so a limit of 2 stops the walk at the second. */
  function linkedFiles(): BackupFiles {
    return { ...nodeBackupFiles, kindOf: (p) => (basename(p).startsWith('link-') ? 'link' : nodeBackupFiles.kindOf(p)) };
  }
  const jsonOf = (text: string): Record<string, any> => JSON.parse(text) as Record<string, any>;

  it('F75A-01: a list at the limit must name maxListEntries, and the name may not appear when no list is at the limit', () => {
    const base = tmp('projectos-rbt-f75r-');
    const root = join(base, 'root');
    for (const d of ['link-1', 'link-2', 'link-3']) mkdirSync(join(root, d), { recursive: true });
    const out = join(base, 'out');
    const dest = join(base, 'backups');
    const limits2 = { ...BACKUP_LIMITS, maxListEntries: 2 };
    // A stopped run refuses its card (exit 2) and still writes the report; --dest goes with --card.
    expect(check(watched().sys, tmp('projectos-rbt-gov-'), ['--root', root, '--out', out, '--card', join(base, 'card.json'), '--dest', dest], linkedFiles(), limits2).code).toBe(2);
    const stopped = readReport(out);
    expect([stopped.linksNotFollowed.length, stopped.scanLimitsReached]).toEqual([2, ['maxListEntries (2)']]);

    // Direction A: the same lists, the name stripped, and the report claims to be complete.
    const stripped = buildReport(stopped.createdAt, stopped.roots, stopped.destination, stopped.checkouts, { foldersNotListed: stopped.foldersNotListed, linksNotFollowed: stopped.linksNotFollowed, limitsReached: [] }, limits2);
    expect(stripped.totals.complete).toBe(true);
    const strippedText = reportText(stripped);
    expect(reportProblem(jsonOf(strippedText), limits2)).toContain('does not name that scan limit');
    expect(parseReport(strippedText, limits2).ok).toBe(false);
    const card = buildBackupCard(stripped, join(out, 'report.json'), sha256OfText(strippedText), 'projectos');
    expect(card.ok).toBe(false);
    expect(card.ok ? '' : card.problem).toContain('maxListEntries (2)');

    // Direction B: the name added to a report whose lists are below the limit (two links, limit three).
    const limits3 = { ...BACKUP_LIMITS, maxListEntries: 3 };
    const below = buildReport(stopped.createdAt, stopped.roots, stopped.destination, stopped.checkouts, { foldersNotListed: [], linksNotFollowed: stopped.linksNotFollowed, limitsReached: ['maxListEntries (3)'] }, limits3);
    expect(reportProblem(jsonOf(reportText(below)), limits3)).toContain('though neither list reached it');

    // The writer's own output meets the rule: a list exactly at the limit names it, and the report parses.
    const atLimit = join(base, 'out-at');
    expect(check(watched().sys, tmp('projectos-rbt-gov-'), ['--root', root, '--out', atLimit], linkedFiles(), { ...BACKUP_LIMITS, maxListEntries: 2 }).code).toBe(0);
    expect(parseReport(readFileSync(join(atLimit, 'report.json'), 'utf8'), { ...BACKUP_LIMITS, maxListEntries: 2 }).ok).toBe(true);
  });

  it('F75A-02: a valid maxFolders name beside an invalid name is reported as an invalid name, not as a wrong maxFolders', () => {
    const base = tmp('projectos-rbt-f75r-');
    const root = join(base, 'root');
    mkdirSync(root);
    const limits = BACKUP_LIMITS;
    const report = buildReport(new Date(0).toISOString(), [root], null, [], { foldersNotListed: [], linksNotFollowed: [], limitsReached: [`maxFolders (${limits.maxFolders})`, 'maxDepth (63)'] }, limits);
    const problem = reportProblem(jsonOf(reportText(report)), limits);
    expect(problem).toContain('never names');
    expect(problem).not.toContain('not its own declared');
  });

  it('F75A-03: a report holding more checkouts than its maxFolders is refused; the number of roots is not bounded by it', () => {
    const base = tmp('projectos-rbt-f75r-');
    const root = join(base, 'root');
    mkdirSync(root);
    for (const name of ['repo-1', 'repo-2']) {
      gitAt('init', '-q', '-b', 'main', join(root, name));
      commitFile(join(root, name), 'a.txt', 'a\n', 'a');
    }
    const out = join(base, 'out');
    expect(check(watched().sys, tmp('projectos-rbt-gov-'), ['--root', root, '--out', out, '--max-folders', '3']).code).toBe(0);
    const text = readFileSync(join(out, 'report.json'), 'utf8');
    const withFolders = (v: number) => {
      const raw = jsonOf(text);
      raw['limits']['maxFolders'] = v;
      return raw;
    };
    expect(reportProblem(withFolders(3), BACKUP_LIMITS)).toBeNull();
    expect(reportProblem(withFolders(2), BACKUP_LIMITS)).toBeNull();
    expect(reportProblem(withFolders(1), BACKUP_LIMITS)).toContain('more checkouts than its maxFolders (1)');

    // Roots: two empty roots.
    const two = join(base, 'two');
    mkdirSync(join(two, 'r1'), { recursive: true });
    mkdirSync(join(two, 'r2'), { recursive: true });
    const outRoots = join(base, 'out-roots');
    expect(check(watched().sys, tmp('projectos-rbt-gov-'), ['--root', join(two, 'r1'), '--root', join(two, 'r2'), '--out', outRoots]).code).toBe(0);
    const rootsText = readFileSync(join(outRoots, 'report.json'), 'utf8');
    const raw = jsonOf(rootsText);
    raw['limits']['maxFolders'] = 1;
    // NO BOUND ON ROOTS: two roots can name one folder (an identity lookup that failed once), and a stopped scan names roots it never visited.
    expect(reportProblem(raw, BACKUP_LIMITS)).toBeNull();

    // THE WRITER'S OWN STOPPED SCAN IS NOT REFUSED: two roots under --max-folders 1 stop at the limit and still name both roots.
    const outStopped = join(base, 'out-stopped');
    expect(check(watched().sys, tmp('projectos-rbt-gov-'), ['--root', join(two, 'r1'), '--root', join(two, 'r2'), '--out', outStopped, '--max-folders', '1']).code).toBe(0);
    const stopped = jsonOf(readFileSync(join(outStopped, 'report.json'), 'utf8'));
    expect(stopped['roots']).toHaveLength(2);
    expect(stopped['scanLimitsReached']).toEqual(['maxFolders (1)']);
    expect(reportProblem(stopped, BACKUP_LIMITS)).toBeNull();
  });

  it('F75A-04 and F75A-06: the parser refuses each malformed --max-folders with its own message, before any filesystem or git call', () => {
    const cases: [string[], number, string][] = [
      [['--max-folders', '5', '--max-folders', '6'], 1, 'given more than once'],
      [['--max-folders'], 1, 'needs a whole number of folders'],
      [['--max-folders', ''], 1, 'needs a whole number of folders'],
      [['--max-folders', '   '], 1, 'needs a whole number of folders'],
      [['--max-folders', '--root', 'x'], 1, 'needs a whole number of folders'],
      [['--max-folders=5'], 1, 'has no --max-folders=5'],
      [['--max-folders', '+1'], 1, 'whole number'],
    ];
    for (const [flags, code, words] of cases) {
      const files = { calls: 0 };
      const system = { calls: 0 };
      const { sys, calls } = watched();
      const r = rbtCommand({ sys: counted(sys, system), root: 'C:\\never-touched' } as CommandContext, ['backup-check', '--root', 'C:\\never-touched\\root', '--out', 'C:\\never-touched\\out', ...flags], {
        identity,
        files: counted(nodeBackupFiles, files),
        limits: BACKUP_LIMITS,
        platform: 'win32',
      });
      expect([JSON.stringify(flags), r.code, files.calls, system.calls, calls.length], JSON.stringify(flags)).toEqual([JSON.stringify(flags), code, 0, 0, 0]);
      expect(r.lines.join('\n'), JSON.stringify(flags)).toContain(words);
      expect(r.lines.join('\n')).not.toContain('needs a folder or file');
    }
  });

  it('F75A-06: the lower boundary, --max-folders 1, is accepted and recorded; reportProblem takes limits.maxFolders 1', () => {
    const base = tmp('projectos-rbt-f75r-');
    const root = join(base, 'root');
    mkdirSync(root);
    const out = join(base, 'out');
    const r = check(watched().sys, tmp('projectos-rbt-gov-'), ['--root', root, '--out', out, '--max-folders', '1']);
    expect(r.code, r.lines.join('\n')).toBe(0);
    expect(readReport(out).limits.maxFolders).toBe(1);
    expect(reportProblem(jsonOf(readFileSync(join(out, 'report.json'), 'utf8')), BACKUP_LIMITS)).toBeNull();
  });

  it('F75A-06: the folders-not-listed triggers stop the walk at the limit: the remaining folders are not visited, the report is named, and no card is written', () => {
    const base = tmp('projectos-rbt-f75r-');
    const root = join(base, 'root');
    for (const d of ['bad-1', 'bad-2', 'bad-3', 'bad-4']) mkdirSync(join(root, d), { recursive: true });
    const visited: string[] = [];
    const unlistable: BackupFiles = {
      ...nodeBackupFiles,
      listDir: (p) => {
        visited.push(basename(p));
        return basename(p).startsWith('bad-') ? null : nodeBackupFiles.listDir(p);
      },
    };
    const out = join(base, 'out');
    const card = join(base, 'card.json');
    const r = check(watched().sys, tmp('projectos-rbt-gov-'), ['--root', root, '--out', out, '--card', card, '--dest', join(base, 'backups')], unlistable, { ...BACKUP_LIMITS, maxListEntries: 2 });
    expect(r.code).toBe(2);
    expect(visited).toEqual(['root', 'bad-1', 'bad-2']);
    expect(existsSync(card)).toBe(false);
    const report = readReport(out);
    expect([report.foldersNotListed.length, report.scanLimitsReached, report.totals.complete]).toEqual([2, ['maxListEntries (2)'], false]);
  });

  it('F75A-06: a folder kind the walk cannot inspect is a folder not listed, counted toward maxListEntries', () => {
    const base = tmp('projectos-rbt-f75r-');
    const root = join(base, 'root');
    for (const d of ['unk-1', 'unk-2']) mkdirSync(join(root, d), { recursive: true });
    const inspect: BackupFiles = { ...nodeBackupFiles, kindOf: (p) => (basename(p).startsWith('unk-') ? 'uninspectable' : nodeBackupFiles.kindOf(p)) };
    const out = join(base, 'out');
    const r = check(watched().sys, tmp('projectos-rbt-gov-'), ['--root', root, '--out', out], inspect, { ...BACKUP_LIMITS, maxListEntries: 2 });
    expect(r.code).toBe(0);
    const report = readReport(out);
    expect([report.foldersNotListed.length, report.scanLimitsReached]).toEqual([2, ['maxListEntries (2)']]);
  });

  it('addendum: a list at the limit stops the whole discovery, later roots included; the entry that filled the list is kept', () => {
    const base = tmp('projectos-rbt-f75r-');
    const root = join(base, 'root');
    const other = join(base, 'other');
    for (const d of ['bad-1', 'bad-2', 'bad-3']) mkdirSync(join(root, d), { recursive: true });
    mkdirSync(other);
    const visited: string[] = [];
    const unlistable: BackupFiles = {
      ...nodeBackupFiles,
      listDir: (p) => {
        visited.push(basename(p));
        return basename(p).startsWith('bad-') ? null : nodeBackupFiles.listDir(p);
      },
    };
    const out = join(base, 'out');
    const r = check(watched().sys, tmp('projectos-rbt-gov-'), ['--root', root, '--root', other, '--out', out], unlistable, { ...BACKUP_LIMITS, maxListEntries: 2 });
    expect(r.code, r.lines.join('\n')).toBe(0);
    // The second unlisted folder fills the list and is kept; the third and the second root are never reached.
    expect(visited).toEqual(['root', 'bad-1', 'bad-2']);
    const report = readReport(out);
    expect([report.foldersNotListed.length, report.scanLimitsReached]).toEqual([2, ['maxListEntries (2)']]);
  });

  it('addendum: an entry already disclosed does not use up the limit again (a folder reached by two roots is named once)', () => {
    const base = tmp('projectos-rbt-f75r-');
    const root = join(base, 'root');
    for (const d of ['bad-1', 'bad-2']) mkdirSync(join(root, d), { recursive: true });
    const unlistable: BackupFiles = { ...nodeBackupFiles, listDir: (p) => (basename(p).startsWith('bad-') ? null : nodeBackupFiles.listDir(p)) };
    const out = join(base, 'out');
    // The second root is bad-1 itself: the same folder, reached again, is named once and counts once.
    const r = check(watched().sys, tmp('projectos-rbt-gov-'), ['--root', root, '--root', join(root, 'bad-1'), '--out', out], unlistable, { ...BACKUP_LIMITS, maxListEntries: 3 });
    expect(r.code, r.lines.join('\n')).toBe(0);
    const report = readReport(out);
    expect([report.foldersNotListed.length, report.scanLimitsReached]).toEqual([2, []]);
  });

  it('addendum: a report written before the two-way rule (a list at maxListEntries, no name) is refused, and the owner reruns the check', () => {
    const base = tmp('projectos-rbt-f75r-');
    const root = join(base, 'root');
    for (const d of ['link-1', 'link-2']) mkdirSync(join(root, d), { recursive: true });
    const limits2 = { ...BACKUP_LIMITS, maxListEntries: 2 };
    const out = join(base, 'out');
    expect(check(watched().sys, tmp('projectos-rbt-gov-'), ['--root', root, '--out', out], linkedFiles(), limits2).code).toBe(0);
    const old = readReport(out);
    // The report as the previous writer wrote it: the two links, no scan limit named, complete.
    const before = buildReport(old.createdAt, old.roots, old.destination, old.checkouts, { foldersNotListed: old.foldersNotListed, linksNotFollowed: old.linksNotFollowed, limitsReached: [] }, limits2);
    const text = reportText(before);
    expect(parseReport(text, limits2).ok).toBe(false);
    expect(reportProblem(jsonOf(text), limits2)).toContain('does not name that scan limit');
  });

  it('F75A-06: reportProblem refuses a maxListEntries name with a wrong value, and a name that is not a number', () => {
    const base = tmp('projectos-rbt-f75r-');
    const root = join(base, 'root');
    for (const d of ['link-1', 'link-2', 'link-3']) mkdirSync(join(root, d), { recursive: true });
    const out = join(base, 'out');
    const limits2 = { ...BACKUP_LIMITS, maxListEntries: 2 };
    expect(check(watched().sys, tmp('projectos-rbt-gov-'), ['--root', root, '--out', out], linkedFiles(), limits2).code).toBe(0);
    for (const wrong of ['maxListEntries (3)', 'maxListEntries (x)']) {
      const raw = jsonOf(readFileSync(join(out, 'report.json'), 'utf8'));
      raw['scanLimitsReached'] = [wrong];
      expect(reportProblem(raw, limits2), wrong).not.toBeNull();
    }
  });
});
