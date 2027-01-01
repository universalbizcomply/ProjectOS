/**
 * `projectos rbt` — RBT Systems tools (PROJECTOS-RBT-BACKUP-CHECK1A).
 *
 *   projectos rbt backup-check --root <dir> [--root <dir> ...] --out <dir> [--card <file> --dest <dir>] [--max-folders N]
 *
 * READ-ONLY TOWARDS EVERY CHECKOUT IT LOOKS AT (see rbt/backupScan.ts). It writes exactly one new file,
 * `report.json`, into `--out`, and with `--card` one card input file for `projectos inbox create --file`.
 * `--out`, `--dest` and the `--card` file must lie outside the governed checkout and outside every
 * checkout found; an existing report or card file is never written over.
 *
 * WINDOWS ONLY (F12, pilot scope P2). Off Windows it refuses, after the platform-stop gate in cli.ts, with
 * a non-zero exit, before any supplied path is touched and before any git call. The platform is a
 * dependency, so a test can give either answer.
 *
 * EVERY PATH GIVEN IS UNTRUSTED. A network or device path is refused before any filesystem or git call
 * uses it, and every path is placed by `placeOf`, which checks each link's target before following it.
 *
 * AN UNEXPECTED STOP IS DISCLOSED (F10). The ledger exists from the start of the command; a throw after
 * anything was created is caught here, the command exits non-zero, and every item the ledger cannot show
 * the end of is named by path.
 *
 * It takes its own argument list rather than the shared flags, because `--root` may be given more than once.
 *
 * The report names client folders and stays on this machine. The card carries counts only.
 */
import { isProjectId } from '@projectos/core';
import { checkoutIdentityOf } from '../context/contextCheckout.js';
import type { ContextCheckoutIdentity, ContextCheckoutProblem } from '../context/contextPorts.js';
import type { CommandContext, CommandResult } from '../context.js';
import {
  BACKUP_LIMITS,
  IDENTITY_NOT_READ,
  MAX_SCAN_FOLDERS,
  MAX_SCAN_FOLDERS_CEILING,
  Ledger,
  MARKER_NOT_INSPECTED,
  REPORT_FILE,
  buildBackupCard,
  buildReport,
  countLines,
  findCheckouts,
  fixedGitSystem,
  isInsidePath,
  leftLine,
  localAbsoluteProblem,
  nodeBackupFiles,
  notReadEntry,
  parseReport,
  placeOf,
  reportText,
  samePath,
  scanCheckout,
  sha256OfText,
  usableIdentity,
  writeHeldText,
  type BackupFiles,
  type BackupLimits,
  type CheckoutEntry,
} from '../rbt/backupScan.js';
import type { System } from '../system.js';
import { dirname, join } from 'node:path';

export const RBT_USAGE: readonly string[] = [
  'Usage:',
  '  projectos rbt backup-check --root <dir> [--root <dir> ...] --out <dir> [--card <file> --dest <dir>] [--max-folders N]',
  '      Read the git checkouts under each root (read-only) and write report.json to --out.',
  '      With --card, also write the card input for `projectos inbox create --file`, naming --dest as the backup folder.',
  `      --max-folders N: folders the walk may visit, a whole number from 1 to ${MAX_SCAN_FOLDERS_CEILING} with no sign, space or leading zero (default ${MAX_SCAN_FOLDERS}).`,
  '      Every path is a full local path: a network share or a device is refused.',
];

/** The one platform both production commands run on (pilot scope P2). */
export const SUPPORTED_PLATFORM = 'win32';
/** The refusal off Windows (F12): no path is touched and git is not started. */
export const PLATFORM_REFUSAL = 'this command runs only on Windows, the one platform this pilot supports; nothing was read, written or started';

export interface RbtCommandDeps {
  readonly files: BackupFiles;
  readonly identity: (ctx: CommandContext) => ContextCheckoutIdentity | ContextCheckoutProblem | null;
  /** The limits backup-check and carry-out share. Production never passes any but BACKUP_LIMITS. */
  readonly limits: BackupLimits;
  /** The platform the command runs on (F12). Production passes `process.platform`. */
  readonly platform: string;
}

function nodeDeps(): RbtCommandDeps {
  return { files: nodeBackupFiles, identity: (ctx) => checkoutIdentityOf(fixedGitSystem(ctx.sys), ctx.root), limits: BACKUP_LIMITS, platform: process.platform };
}

/** A refusal. The reason is shown whole: no length limit shortens a path in it (S4). */
const refused = (reason: string, extra: readonly string[] = []): CommandResult => ({ code: 2, lines: [`REFUSED: ${reason}`, ...extra] });
const usage = (reason: string): CommandResult => ({ code: 1, lines: [`REFUSED: ${reason}`, ...RBT_USAGE] });
const oneLine = (error: unknown): string => (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').slice(0, 200);

interface BackupArgs {
  readonly roots: readonly string[];
  readonly out: string;
  readonly card: string | null;
  readonly dest: string | null;
  /** The folder limit the owner chose, or null for the contract's default (F75 slice 1). */
  readonly maxFolders: number | null;
}

const KNOWN = ['root', 'out', 'card', 'dest', 'max-folders'];
/** A strict positive decimal: no sign, no space, no leading zero. Checked before any value is used. */
const WHOLE_FOLDERS = /^[1-9][0-9]*$/;

/** `--root` may repeat; every other flag is given once, and every flag needs a value. */
function parseBackupArgs(argv: readonly string[]): { ok: true; args: BackupArgs } | { ok: false; problem: string } {
  const roots: string[] = [];
  const once: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i] as string;
    if (!a.startsWith('--')) return { ok: false, problem: `\`rbt backup-check\` takes no word ${JSON.stringify(a.slice(0, 40))}` };
    const key = a.slice(2);
    if (!KNOWN.includes(key)) return { ok: false, problem: `\`rbt backup-check\` has no --${key.slice(0, 40)}` };
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--') || value.trim() === '') {
      // F75A-04: a missing or flag-like --max-folders value is named for what it takes, not as a folder or file.
      if (key === 'max-folders') return { ok: false, problem: `--max-folders needs a whole number of folders from 1 to ${MAX_SCAN_FOLDERS_CEILING}` };
      return { ok: false, problem: `--${key} needs a folder or file` };
    }
    i += 1;
    if (key === 'root') roots.push(value);
    else if (once[key] !== undefined) return { ok: false, problem: `--${key} is given more than once` };
    else once[key] = value;
  }
  const out = once['out'];
  if (roots.length === 0 || out === undefined) return { ok: false, problem: '`rbt backup-check` needs at least one --root <dir> and --out <dir>' };
  const card = once['card'] ?? null;
  const dest = once['dest'] ?? null;
  if ((card === null) !== (dest === null)) return { ok: false, problem: '--card and --dest go together: the card names the folder the copies are written to' };
  const folders = once['max-folders'];
  let maxFolders: number | null = null;
  if (folders !== undefined) {
    if (!WHOLE_FOLDERS.test(folders)) return { ok: false, problem: `--max-folders takes a whole number of folders from 1 to ${MAX_SCAN_FOLDERS_CEILING}, with no sign, space or leading zero` };
    maxFolders = Number(folders);
    if (maxFolders > MAX_SCAN_FOLDERS_CEILING) return { ok: false, problem: `--max-folders is more than the ceiling of ${MAX_SCAN_FOLDERS_CEILING} folders` };
  }
  return { ok: true, args: { roots, out, card, dest, maxFolders } };
}

/**
 * Every path given, checked BEFORE any filesystem or git call uses it (criterion 11), by the one rule a
 * card's and a report's paths are checked by (`localAbsoluteProblem`): no network share, no device, a full
 * path, and on Windows one that starts with a drive letter. So a rooted path with no drive (`\x` or `/x`),
 * which Node calls absolute and would resolve against the current drive, is refused (reviewer ECC-02).
 */
function givenPathProblem(args: BackupArgs): string | null {
  const named: [string, string][] = [...args.roots.map((r): [string, string] => ['--root', r]), ['--out', args.out]];
  if (args.card !== null) named.push(['--card', args.card]);
  if (args.dest !== null) named.push(['--dest', args.dest]);
  for (const [flag, value] of named) {
    const bad = localAbsoluteProblem(value);
    if (bad !== null) return `${flag} is refused: ${bad}`;
  }
  return null;
}

/**
 * F10: THE COMMAND'S TOP LEVEL. The ledger exists before anything can be created; a throw from anywhere
 * below is caught here, the command exits non-zero, and the ledger is disclosed: every item it cannot show
 * the end of is named as left behind, and every item it published is named as written.
 */
function backupCheck(ctx: CommandContext, argv: readonly string[], deps: RbtCommandDeps): CommandResult {
  const ledger = new Ledger();
  try {
    return backupCheckIn(ctx, argv, deps, ledger);
  } catch (error) {
    const left = ledger.finalLeft().map(leftLine);
    const written = ledger.entries.filter((e) => e.outcome === 'published' && e.kind !== 'folder').map((e) => `  WRITTEN (${e.kind}): ${e.path}`);
    return {
      code: 2,
      lines: [`STOPPED: backup-check stopped on an unexpected error (${oneLine(error)})`, '  Do not use a file named below as left behind; look at each before running the check again.', ...written, ...left],
    };
  }
}

function backupCheckIn(ctx: CommandContext, argv: readonly string[], deps: RbtCommandDeps, ledger: Ledger): CommandResult {
  const parsed = parseBackupArgs(argv);
  if (!parsed.ok) return usage(parsed.problem);
  const a = parsed.args;
  const given = givenPathProblem(a);
  if (given !== null) return refused(`${given}; nothing was read`);
  const { files } = deps;
  // F75 SLICE 1: THE FOLDER LIMIT THE OWNER CHOSE (default: the contract's), recorded in the report as `limits.maxFolders`.
  const limits: BackupLimits = a.maxFolders === null ? deps.limits : { ...deps.limits, maxFolders: a.maxFolders };
  // THE REPORT CONTRACT'S ROOT LIMIT (S3), before anything is read.
  if (a.roots.length > limits.maxRoots) return refused(`more than ${limits.maxRoots} roots were named (maxRoots); nothing was read`);
  const governedPlace = placeOf(files, ctx.root);
  if (!governedPlace.ok) return refused(`the governed checkout cannot be placed (${governedPlace.problem})`);
  const governed = governedPlace.path;
  const outPlace = placeOf(files, a.out);
  if (!outPlace.ok) return refused(`--out is refused: ${outPlace.problem}`);
  const out = outPlace.path;
  // CHECKED BEFORE ANY CHECKOUT IS READ: an --out inside the governed checkout runs no git call at all.
  if (isInsidePath(governed, out)) return refused('--out lies inside the governed checkout; the report names client folders, so it is written outside it');
  const outKind = files.kindOf(out);
  if (outKind !== 'directory' && outKind !== 'missing') return refused('--out is not a folder');
  const reportPath = join(out, REPORT_FILE);
  if (files.kindOf(reportPath) !== 'missing') return refused(`${REPORT_FILE} already exists in --out; a report is never written over`);
  const destPlace = a.dest === null ? null : placeOf(files, a.dest);
  if (destPlace !== null && !destPlace.ok) return refused(`--dest is refused: ${destPlace.problem}`);
  const dest: string | null = destPlace === null || !destPlace.ok ? null : destPlace.path;
  if (dest !== null && isInsidePath(governed, dest)) return refused('--dest lies inside the governed checkout');
  const cardPlace = a.card === null ? null : placeOf(files, a.card);
  if (cardPlace !== null && !cardPlace.ok) return refused(`--card is refused: ${cardPlace.problem}`);
  const cardPath: string | null = cardPlace === null || !cardPlace.ok ? null : cardPlace.path;
  // 8a: A CARD NAMED AS THE REPORT would be written over the report: refused before any checkout is read.
  if (cardPath !== null && samePath(cardPath, reportPath)) return refused('--card names the report file; the card needs a file of its own; nothing was read');
  if (cardPath !== null) {
    // THE CARD FILE BY THE SAME RULE AS THE REPORT (criterion 18): never inside the governed checkout,
    // however it is reached, including through a link that already exists.
    if (isInsidePath(governed, cardPath)) return refused('the --card file lies inside the governed checkout; it is written outside it, like the report');
    if (files.kindOf(cardPath) !== 'missing') return refused('the --card file already exists; a card file is never written over');
  }
  let project: string | null = null;
  if (cardPath !== null) {
    let answer: ContextCheckoutIdentity | ContextCheckoutProblem | null;
    try {
      answer = deps.identity(ctx);
    } catch {
      answer = null;
    }
    const named = (answer ?? {}) as Partial<ContextCheckoutIdentity>;
    if (!isProjectId(named.project)) return refused('a card names the project this checkout is governed as, and the installation could not say which it is; run `projectos tenant show`');
    project = named.project;
  }

  const roots: string[] = [];
  const rootKeys = new Set<string>();
  for (const r of a.roots) {
    const placed = placeOf(files, r);
    if (!placed.ok) return refused(`--root ${r} is refused: ${placed.problem}`);
    if (files.kindOf(placed.path) !== 'directory') return refused(`the root ${r} is not a folder`);
    // EVERY ROOT NAMED IS WALKED; only the same folder named twice is walked once. "The same folder" is
    // decided by its filesystem identity, never by a folded spelling, which can take two distinct folders
    // for one (reviewer ECC-01). A root whose identity is not usable is keyed by its exact text, so two
    // distinct roots are never merged; at worst one folder is walked twice, and the scan's identity rule
    // still reports each checkout once.
    const id = files.idOf(placed.path);
    const key = usableIdentity(id) ? `id:${id}` : `path:${placed.path}`;
    if (!rootKeys.has(key)) {
      rootKeys.add(key);
      roots.push(placed.path);
    }
  }
  const scan = findCheckouts(files, roots, limits);
  const found = scan.checkouts.map((c) => c.path);
  // THE REPORT AND THE COPIES NEVER LAND IN A CHECKOUT, so writing them never changes a checkout's files.
  if (found.some((c) => isInsidePath(c, out))) return refused('--out lies inside a checkout that is being read');
  if (dest !== null && found.some((c) => isInsidePath(c, dest) || isInsidePath(dest, c))) return refused('--dest lies inside a checkout that is being read, or holds one');
  if (cardPath !== null && found.some((c) => isInsidePath(c, cardPath))) return refused('the --card file lies inside a checkout that is being read');

  // A CHECKOUT WHOSE FOLDER IDENTITY IS NOT USABLE IS NOT READ (F06, W9): it cannot be told apart from
  // another spelling of itself, so it is counted as not read and the result says it is incomplete.
  // A CHECKOUT WHOSE `.git` COULD NOT BE LOOKED AT WHEN IT WAS FOUND IS NOT READ EITHER (reviewer ECC-03):
  // that failed inspection is the answer, and it is never asked again.
  const entries: CheckoutEntry[] = scan.checkouts.map((c) =>
    !c.identityUsable ? notReadEntry(c.path, IDENTITY_NOT_READ) : !c.markerInspected ? notReadEntry(c.path, MARKER_NOT_INSPECTED) : scanCheckout(ctx.sys, files, c.path),
  );
  const report = buildReport(ctx.sys.now(), roots, dest, entries, scan, limits);
  const text = reportText(report);
  // S3, THE ROUND-TRIP RULE: the exact text is checked against the one report contract carry-out reads by,
  // every limit included, BEFORE the report or a card is written. A report that would not meet it is not
  // written at all, and the limit is named.
  const contract = parseReport(text, limits);
  if (!contract.ok) return refused(`the report would not meet the report contract (${contract.problem}); name narrower roots. Nothing was written`);
  const outsideAll = (c: string): boolean => !isInsidePath(governed, c) && !found.some((f) => isInsidePath(f, c));
  // S4: EVERY FILE AND FOLDER THIS COMMAND CREATES is entered in the ledger, and every disclosure comes from it.
  const leftLines = (): readonly string[] => ledger.finalLeft().map(leftLine);
  const wroteReport = writeHeldText(files, ledger, reportPath, text, (c) => samePath(dirname(c), out) && outsideAll(c), 'report');
  if (wroteReport === 'exists') return refused(`${REPORT_FILE} appeared in --out meanwhile; a report is never written over`, leftLines());
  if (wroteReport === 'moved') return refused(`--out no longer resolves to the folder that was checked (a part of its path became a link), so ${REPORT_FILE} was not written`, leftLines());
  if (wroteReport !== 'written') return refused(`${REPORT_FILE} could not be written whole to --out; do not use it`, leftLines());
  const sha = sha256OfText(text);

  const t = report.totals;
  const lines = [
    `Read ${t.checkouts} checkout${t.checkouts === 1 ? '' : 's'}: ${t.readable} readable, ${t.unreadable} unreadable, ${t.partialClonesNotRead} partial clones not read, ${t.unsupportedNotRead} with an unsupported arrangement not read.`,
    `  folders that could not be listed: ${t.foldersNotListed}`,
    `  links not followed: ${t.linksNotFollowed}`,
    `  checkouts with commits on no remote: ${t.checkoutsWithCommitsOnNoRemote}`,
    `  commits on no remote: ${t.commitsOnNoRemote}`,
    `  ${countLines(0, t.changedFilesDetectedNotCopied)[1] ?? ''}`,
    '  This check only reads; it copied nothing.',
    `  ${report.statement}`,
    `  ${report.remoteTrackingStatement}`,
    ...(report.statusStatement === null ? [] : [`  ${report.statusStatement}`]),
    ...(report.incompleteStatement === null ? [] : [`  INCOMPLETE: ${report.incompleteStatement}`]),
    ...report.scanLimitsReached.map((l) => `  scan limit reached: ${l}`),
    `Report: ${reportPath}`,
    `Report sha256: ${sha}`,
  ];
  if (cardPath !== null && project !== null) {
    const card = buildBackupCard(report, reportPath, sha, project);
    if (!card.ok) return { code: 2, lines: [...lines, `REFUSED: the card was not written: ${card.problem}`, ...leftLines()] };
    const cardDir = dirname(cardPath);
    // CHECKED AGAIN ON THE HELD FILE: still outside the governed checkout and every checkout read.
    const wroteCard = writeHeldText(files, ledger, cardPath, `${JSON.stringify(card.card, null, 2)}\n`, (c) => samePath(dirname(c), cardDir) && outsideAll(c), 'card');
    if (wroteCard !== 'written') {
      return {
        code: 2,
        lines: [...lines, `REFUSED: the card file was not written (${wroteCard === 'exists' ? 'it appeared meanwhile' : wroteCard === 'moved' ? 'its place is inside the governed checkout or a checkout, or a part of its path became a link' : 'it could not be written whole'})`, ...leftLines()],
      };
    }
    lines.push(`Card: ${cardPath}`, '  Add it with `projectos inbox create --file <card>`, decide it in a terminal, then `projectos inbox carry-out --id <card>`.');
  }
  return { code: 0, lines: [...lines, ...leftLines()] };
}

/**
 * THE DEPENDENCIES ARE A PARAMETER, AND PRODUCTION NEVER PASSES ONE (the same rule as `inbox`).
 * `argv` is everything after `rbt`.
 */
export function rbt(ctx: CommandContext, argv: readonly string[], overrides: Partial<RbtCommandDeps> = {}): CommandResult {
  const sub = argv[0];
  if (sub !== 'backup-check') return usage(sub === undefined ? '`rbt` needs a command' : `there is no \`rbt ${sub.slice(0, 30)}\` command`);
  const deps: RbtCommandDeps = { ...nodeDeps(), ...overrides };
  // F12: OFF WINDOWS, REFUSED before any supplied path is touched and before any git call.
  if (deps.platform !== SUPPORTED_PLATFORM) return refused(PLATFORM_REFUSAL);
  return backupCheck(ctx, argv.slice(1), deps);
}
