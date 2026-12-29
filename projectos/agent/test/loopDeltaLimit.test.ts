/**
 * LOOP-R1: one finding-length limit for the reviewer and the delta review, and the reviewer is told which records the loop writes.
 *
 * S1  two real Run 14 summaries (462 and 585 characters) get a delta review, through the real gate;
 * S2  over the per-summary limit, over the count, or over the total-size bound: refused as before, nothing asked, nothing cut;
 * S3  the reviewer command at the worst case the gate allows is under the derived budget, measured from the real builders;
 * S4  the earlier findings reach the delta reviewer byte for byte;
 * S5  the bookkeeping paragraph is in every instruction variant and names the constants' values;
 * S6  nothing else changes: each variant equals main's output with the paragraph removed (hashes pinned from main's build).
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { REVIEW_COMMAND_NOT_FIT, reviewCommandFits, reviewCommandLength, runIndependentReview, DELTA_EARLIER_NOT_WHOLE, type IndependentReviewResult } from '../src/loop/independentReview.js';
import {
  EARLIER_FINDINGS_SHOWN,
  EARLIER_TOTAL_MAX,
  REVIEW_COMMAND_MAX,
  REVIEW_SUMMARY_MAX,
  SECTION_INSTRUCTION_MAX,
  windowsCommandLineLength,
  deltaEarlierFits,
  earlierArgvLength,
  loopRecordsNote,
  reviewInstruction,
  sectionReviewInstruction,
  verdictMarker,
  windowsArgvLength,
  type ReviewSection,
  type SectionPath,
} from '../src/loop/reviewRoles.js';
import { EXECUTION_DIR_REL } from '../src/loop/session.js';
import { WORK_RECORD_REL } from '../src/loop/workRecord.js';
import { GATEKEEPER_DECISIONS_REL, GATEKEEPER_LEDGER_LOCK_REL, GATEKEEPER_LEDGER_REL, GATEKEEPER_THREAD_REL } from '../src/loop/gatekeeperConfig.js';
import { GATEKEEPER_INTERACTIVE_REL } from '../src/loop/gatekeeperHandoff.js';
import { CODEX_CLI, codexCliAdapter } from '../src/loop/adapters/codexCli.js';
import { BUILT_IN_ADAPTERS, CLAUDE_CODE_CLI, claudeCodeCliAdapter } from '../src/loop/adapters/claudeCodeCli.js';
import type { ReviewFinding } from '../src/loop/outcome.js';
import type { WorkerBrief } from '../src/loop/brief.js';
import type { AuthorisedWorker, WorkerAdapter, WorkerOutcome } from '../src/loop/workers.js';
import type { ExecResult, System } from '../src/system.js';

const ROOT = 'C:/dev/candidate';
/** The Codex reviewer seat, and the Claude reviewer seat with the arguments this repository's committed configuration gives it. */
const S3_WORKER: AuthorisedWorker = { workerId: 'rev', kind: CODEX_CLI, command: 'C:/tools/codex/codex.exe', args: [], timeoutMs: 1000 };
const CLAUDE_WORKER: AuthorisedWorker = { workerId: 'rev', kind: CLAUDE_CODE_CLI, command: 'C:/Users/someone/.local/bin/claude.exe', args: ['--allowedTools', 'Read,Grep,Glob', '--setting-sources', 'project', '--model', 'sonnet'], timeoutMs: 1000 };
const CODEX_SEAT = { adapter: codexCliAdapter, worker: S3_WORKER };
const CLAUDE_SEAT = { adapter: claudeCodeCliAdapter, worker: CLAUDE_WORKER };
/** A seat that starts no process: no `reviewArgv`, so nothing is measured for it. */
const DOUBLE_SEAT = { adapter: { kind: 'k' } as unknown as WorkerAdapter, worker: { workerId: 'rev', kind: 'k', command: '/bin/w', args: [], timeoutMs: 1000 } as AuthorisedWorker };
/** The reference checkout for the pinned command lengths: long on purpose (114 characters), as the measurements were taken. */
const LONG_ROOT = `D:/worktrees/${'d'.repeat(60)}/${'e'.repeat(40)}`;
const HEAD = 'a'.repeat(40);
const SESSION = 'PROJECTOS-DEMO-PHASE1A-3e057cd17b03-ae26b4a8';
const NONCE = 'ab'.repeat(16);
const REVIEW = 'ECC SECURITY review';
const DIR = EXECUTION_DIR_REL;

/** Platform limit for a Windows process command line (CreateProcess lpCommandLine), the terminating null included. */
const PLATFORM_LIMIT = 32_767;

/**
 * Run 14's two real finding summaries, copied verbatim from `reviewer.json` (`findings[0].summary`, `findings[1].summary`) in
 * D:\worktrees\run14\.projectops\execution\PROJECTOS-GOVERNED-PROOF-RUN14-0c423dbf1c38-b6719f56.reviewer.json (read only).
 */
const RUN14_F01 =
  'The base diff confirms that .projectops/current-state-4b5829f49e1940df-7ce28124a932.json changes acceptedPhaseCount from 0 to 57, completionPercentage from 0 to 96.6, and completedPhases and activePhase. This shared plan record is outside the directories permitted by phase.acceptanceCriteria[2] in .projectops/execution/PROJECTOS-GOVERNED-PROOF-RUN14-0c423dbf1c38-b6719f56.brief.json. Exclude the change from the candidate or obtain an explicit scope amendment.';
const RUN14_F02 =
  'The base diff also shows .projectops/work.v1.json changing state from BLOCKED to VALIDATING, clearing lastStopCode and lastStopDetail, and changing ownerRequired from true to false. This path is absent from the supplied candidate list but appears in changedFiles in .projectops/execution/PROJECTOS-GOVERNED-PROOF-RUN14-0c423dbf1c38-b6719f56.evidence.json. It falls outside the permitted directories in phase.acceptanceCriteria[2] of .projectops/execution/PROJECTOS-GOVERNED-PROOF-RUN14-0c423dbf1c38-b6719f56.brief.json. Reconcile the working-tree and candidate scope before acceptance.';

const finding = (id: string, severity: ReviewFinding['severity'], summary: string): ReviewFinding => ({ id: `reviewer:${id}`, severity, category: 'scope', summary, resolved: false });
const RUN14: readonly ReviewFinding[] = [finding('F01', 'MEDIUM', RUN14_F01), finding('F02', 'MEDIUM', RUN14_F02)];

/** Twelve findings whose summaries are `n` characters each, except the last, which is `last` characters. */
const twelve = (n: number, last: number = n): ReviewFinding[] =>
  Array.from({ length: 12 }, (_v, i) => finding(`X${i + 1}`, 'LOW', 'x'.repeat(i === 11 ? last : n)));
/**
 * Twelve findings, every summary within the reviewer limit, whose command-line cost (`earlierArgvLength`) is exactly `target`.
 * The first eleven are full-length plain text; the last is plain text and quote marks, and a quote mark costs four characters on
 * the command line (its JSON escape, with the backslash doubled), a plain one costs one, so any total is reachable.
 */
function withTotal(target: number): ReviewFinding[] {
  const head = Array.from({ length: EARLIER_FINDINGS_SHOWN - 1 }, (_v, i) => finding(`H${i + 1}`, 'LOW', 'x'.repeat(REVIEW_SUMMARY_MAX)));
  const extra = target - earlierArgvLength([...head, finding('T', 'LOW', '')]);
  const summary = '"'.repeat(Math.floor(extra / 4)) + 'x'.repeat(extra % 4);
  const list = [...head, finding('T', 'LOW', summary)];
  if (earlierArgvLength(list) !== target || summary.length > REVIEW_SUMMARY_MAX) throw new Error(`no list of ${target} command-line characters within the limits`);
  return list;
}

/** Windows' quoting of one argument, as the C runtime reads it back (the rule Node's spawn applies on Windows). */
function winQuote(arg: string): string {
  if (arg.length > 0 && !/[ \t\n\v"]/.test(arg)) return arg;
  let out = '"';
  let backslashes = 0;
  for (const ch of arg) {
    if (ch === '\\') backslashes += 1;
    else if (ch === '"') {
      out += '\\'.repeat(backslashes * 2 + 1) + '"';
      backslashes = 0;
    } else {
      out += '\\'.repeat(backslashes) + ch;
      backslashes = 0;
    }
  }
  return out + '\\'.repeat(backslashes * 2) + '"';
}

const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
const body = (bytes: number): string => `${'x'.repeat(63)}\n`.repeat(Math.floor(bytes / 64)) + 'y'.repeat(bytes % 64);

/** What the reviewer is made to say: a verdict line for the nonce its instruction carries. */
type Said = { verdict?: string; reviews?: unknown; findings?: unknown; dispositions?: unknown };
const nonceOf = (instruction: string): string => (/PROJECTOS-REVIEW ([0-9a-f]{32})/.exec(instruction) as RegExpExecArray)[1] as string;
const completed = (result: string): WorkerOutcome => ({
  kind: 'completed', exitCode: 0, stderr: '', providerRef: null,
  stdout: JSON.stringify({ type: 'result', num_turns: 3, permission_denials: [], result }),
});
const say = (instruction: string, said: Said = {}): WorkerOutcome =>
  completed(`Read it.\n${verdictMarker(nonceOf(instruction))}${JSON.stringify({ verdict: 'APPROVE', reviews: [REVIEW], findings: [], ...said })}`);
const answerBoth = (instruction: string): WorkerOutcome =>
  say(instruction, { dispositions: [{ id: 'E1', status: 'RESOLVED', reason: 'checked the corrected file' }, { id: 'E2', status: 'RESOLVED', reason: 'checked the corrected file' }] });

/**
 * A single-session review world, as the sectioned-review tests build one: a candidate with one changed file, the real
 * `runIndependentReview`, and an adapter that records every instruction it is given.
 */
type Seat = { readonly adapter: WorkerAdapter; readonly worker: AuthorisedWorker };
function world(earlier: readonly ReviewFinding[], delta: boolean, candidate: readonly string[] = ['src/a.ts'], seat: Seat = CODEX_SEAT, bytesOf: (name: string) => number = (name) => (name === 'src/a.ts' ? 2000 : 100)) {
  const brief = {
    repository: { root: ROOT, head: HEAD },
    phase: { phaseId: 'PROJECTOS-DEMO-PHASE1A' },
    records: { briefPath: `${ROOT}/${DIR}/${SESSION}.brief.json` },
  } as unknown as WorkerBrief;
  const files: Record<string, string> = {
    [brief.records.briefPath]: `${JSON.stringify(brief, null, 2)}\n`,
    ...Object.fromEntries(candidate.map((name) => [`${ROOT}/${name}`, body(bytesOf(name))])),
  };
  const instructions: string[] = [];
  const git = (args: readonly string[]): ExecResult => {
    const key = args.join(' ');
    if (key.includes('rev-parse HEAD')) return { code: 0, stdout: `${HEAD}\n`, stderr: '' };
    if (key.includes('status --porcelain')) return { code: 0, stdout: candidate.map((name) => ` M ${name}\0`).join(''), stderr: '' };
    if (key.includes('hash-object')) {
      const paths = args.slice(args.indexOf('--') + 1);
      return { code: 0, stdout: paths.map((_p, i) => i.toString(16).padStart(40, '0')).join('\n'), stderr: '' };
    }
    if (key.includes('ls-files')) return { code: 0, stdout: args.slice(args.indexOf('--') + 1).map((p) => `100644 ${'c'.repeat(40)} 0\t${p}\0`).join(''), stderr: '' };
    return { code: 1, stdout: '', stderr: `unexpected: ${key}` };
  };
  const clock = '2026-12-24T01:00:00Z';
  const sys: System = {
    cwd: () => ROOT,
    now: () => clock,
    readText: (path) => files[path] ?? null,
    writeText: (path, text) => { files[path] = text; },
    exists: () => true,
    listDir: () => [],
    renameFile: () => false,
    createExclusive: () => true,
    removeFile: () => true,
    exec: (cmd, args) => (cmd === 'git' ? git(args) : { code: 1, stdout: '', stderr: 'not git' }),
  };
  // The seat's REAL adapter measures the command (`reviewArgv` is its own); only the start of the process is replaced, by a
  // recorder. A seat whose adapter has no `reviewArgv` (DOUBLE_SEAT) starts no process and is not measured.
  const adapter = {
    ...seat.adapter,
    review: (_s: System, _w: AuthorisedWorker, _b: WorkerBrief, instruction: string) => {
      instructions.push(instruction);
      return answerBoth(instruction);
    },
  } as unknown as WorkerAdapter;
  const w = (workerId: string): AuthorisedWorker => (workerId === 'rev' ? seat.worker : { workerId, kind: 'k', command: '/bin/w', args: [], timeoutMs: 1000 });
  const run = (): IndependentReviewResult => runIndependentReview(sys, ROOT, {
    sessionId: SESSION, brief, implementer: w('impl'), reviewer: { worker: w('rev'), adapter }, outstanding: [REVIEW], now: clock, nonce: NONCE,
    earlierFindings: earlier,
    ...(delta ? { deltaReview: true } : {}),
    haltCheck: () => null,
  });
  return { run, instructions };
}

/** The single-session delta answer a real Run 14 correction would get: both earlier findings resolved. */
const REFUSED = [DELTA_EARLIER_NOT_WHOLE];

describe('S1: the two real Run 14 summaries (462 and 585 characters) get a delta review, through the real gate', () => {
  it('the fixture is Run 14, verbatim: 462 and 585 characters', () => {
    expect(RUN14_F01.length).toBe(462);
    expect(RUN14_F02.length).toBe(585);
  });

  it('a delta review is asked, and the earlier findings are not refused', () => {
    const w = world(RUN14, true);
    const result = w.run();
    expect(w.instructions).toHaveLength(1);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.record.verdict).toBe('APPROVE');
  });

  it('the gate accepts the Run 14 list, and a summary the reviewer may write at its own limit', () => {
    expect(deltaEarlierFits(RUN14)).toBe(true);
    expect(deltaEarlierFits([finding('L', 'LOW', 'z'.repeat(REVIEW_SUMMARY_MAX))])).toBe(true);
  });
});

describe('S2: over the per-summary limit, the count, or the total-size bound is refused as before, nothing asked, nothing cut', () => {
  it('one summary one character over the reviewer limit is refused: no review asked, the finding is not cut', () => {
    const over = [finding('O', 'HIGH', 'o'.repeat(REVIEW_SUMMARY_MAX + 1))];
    const w = world(over, true);
    const result = w.run();
    expect(result).toEqual({ ok: false, problems: REFUSED });
    expect(w.instructions).toHaveLength(0);
    expect(over[0]?.summary.length).toBe(REVIEW_SUMMARY_MAX + 1);
  });

  it('thirteen findings are refused: no review asked, no finding dropped', () => {
    const many = Array.from({ length: EARLIER_FINDINGS_SHOWN + 1 }, (_v, i) => finding(`M${i}`, 'LOW', 'short'));
    const w = world(many, true);
    expect(w.run()).toEqual({ ok: false, problems: REFUSED });
    expect(w.instructions).toHaveLength(0);
    expect(many).toHaveLength(EARLIER_FINDINGS_SHOWN + 1);
  });

  it('twelve findings within every per-summary and count bound, but over the total, are refused: no review asked, nothing cut', () => {
    // Each summary is at the reviewer's limit and made of quote marks, which the JSON the reviewer is given doubles: over the bound.
    const escaped = Array.from({ length: EARLIER_FINDINGS_SHOWN }, (_v, i) => finding(`Q${i}`, 'HIGH', '"'.repeat(REVIEW_SUMMARY_MAX)));
    expect(escaped.every((f) => f.summary.length <= REVIEW_SUMMARY_MAX)).toBe(true);
    expect(earlierArgvLength(escaped)).toBeGreaterThan(EARLIER_TOTAL_MAX);
    const w = world(escaped, true);
    expect(w.run()).toEqual({ ok: false, problems: REFUSED });
    expect(w.instructions).toHaveLength(0);
    expect(escaped.every((f) => f.summary.length === REVIEW_SUMMARY_MAX)).toBe(true);
  });

  it('the total-size bound is exact on the command line: a list of exactly EARLIER_TOTAL_MAX characters is admitted, one more is refused', () => {
    const atBound = withTotal(EARLIER_TOTAL_MAX);
    expect(earlierArgvLength(atBound)).toBe(EARLIER_TOTAL_MAX);
    expect(deltaEarlierFits(atBound)).toBe(true);
    const over = withTotal(EARLIER_TOTAL_MAX + 1);
    expect(earlierArgvLength(over)).toBe(EARLIER_TOTAL_MAX + 1);
    expect(deltaEarlierFits(over)).toBe(false);
  });

  it('the twelve findings a reviewer may write at its own limit, in plain text, fit whole (the bound never bites inside the reviewer limits)', () => {
    expect(earlierArgvLength(twelve(REVIEW_SUMMARY_MAX))).toBeLessThanOrEqual(EARLIER_TOTAL_MAX);
    expect(deltaEarlierFits(twelve(REVIEW_SUMMARY_MAX))).toBe(true);
  });
});

/** The Windows command line the real Codex seat would start for this instruction: the executable, the real builders' argv, quoted. */
function codexCommandLine(instruction: string, root: string, worker: AuthorisedWorker = S3_WORKER): number {
  const length = reviewCommandLength(codexCliAdapter, worker, root, instruction);
  if (length === null) throw new Error('the real builder refused the instruction');
  return length;
}

describe('S3: the reviewer command at the worst case the gate allows is under the derived bound', () => {
  // The derivation is in reviewRoles.ts (REVIEW_COMMAND_MAX, EARLIER_TOTAL_MAX). Measured here, through the real builders and the
  // real Codex argv with the executable included, on a long checkout path (114 characters).
  const S3_ROOT = LONG_ROOT;
  const s3Brief = `${S3_ROOT}/${DIR}/${'S'.repeat(64)}.brief.json`;
  const subject = { sessionId: SESSION, phaseId: 'PROJECTOS-DEMO-PHASE1A', baseHead: 'a'.repeat(40), candidateDigest: 'b'.repeat(64), implementerWorkerId: 'impl' };
  const reviews = ['ECC SECURITY review', 'ECC CODE review', 'Claude self-review'];
  const S3_NONCE = 'c'.repeat(32);

  it('the bound is 32,766 less 1,024 of headroom, and the fixed cost of one empty earlier finding is 7,914', () => {
    expect(PLATFORM_LIMIT - 1).toBe(32_766);
    expect(REVIEW_COMMAND_MAX).toBe(31_742);
    const oneEmpty = [finding('E', 'LOW', '')];
    const fixed = codexCommandLine(reviewInstruction(s3Brief, subject, [], reviews, S3_NONCE, oneEmpty, { changed: [] }), S3_ROOT);
    expect(fixed).toBe(7_914);
    expect(fixed - earlierArgvLength(oneEmpty) + EARLIER_TOTAL_MAX).toBeLessThanOrEqual(REVIEW_COMMAND_MAX);
  });

  it('the surround of the instruction, for the reference checkout, is 1,623 characters (measured)', () => {
    const instruction = reviewInstruction(s3Brief, subject, [], reviews, S3_NONCE, [finding('E', 'LOW', '')], { changed: [] });
    expect(codexCommandLine(instruction, S3_ROOT) - windowsArgvLength(instruction)).toBe(1_623);
  });

  it('the worst delta review the earlier bound allows (twelve findings, the list at the bound, no changed paths) is under the bound, measured', () => {
    const worst = withTotal(EARLIER_TOTAL_MAX);
    expect(deltaEarlierFits(worst)).toBe(true);
    const length = codexCommandLine(reviewInstruction(s3Brief, subject, [], reviews, S3_NONCE, worst, { changed: [] }), S3_ROOT);
    expect(length).toBe(23_832);
    expect(length).toBeLessThanOrEqual(REVIEW_COMMAND_MAX);
  });

  it('the reviewer\'s own plain-text maximum (twelve findings of 1,200 characters) is under the bound too', () => {
    const plain = twelve(REVIEW_SUMMARY_MAX);
    expect(earlierArgvLength(plain)).toBe(15_391);
    const length = codexCommandLine(reviewInstruction(s3Brief, subject, [], reviews, S3_NONCE, plain, { changed: [] }), S3_ROOT);
    expect(length).toBeLessThanOrEqual(REVIEW_COMMAND_MAX);
  });
});

/**
 * A delta-review instruction: the candidate's 100 paths of 200 plain characters, and `n` changed paths (1 to 40) whose LAST one is
 * `pad`; the others are 200 plain characters. A plain character costs one command-line character and a quote mark four (its escape,
 * with the backslash doubled), so any total is reachable with a pad of at most 200.
 */
const paddedDelta = (n: number, pad: string, earlier: readonly ReviewFinding[] = [], candidates = 100): string => {
  const candidate = Array.from({ length: candidates }, () => 'q'.repeat(200));
  const changed = Array.from({ length: n }, (_v, i) => (i === n - 1 ? pad : 'q'.repeat(200)));
  return reviewInstruction(`${ROOT}/${DIR}/${SESSION}.brief.json`, { sessionId: SESSION, phaseId: 'P', baseHead: HEAD, candidateDigest: 'b'.repeat(64), implementerWorkerId: 'impl' }, candidate, ['ECC SECURITY review'], NONCE, earlier, { changed });
};
/** An instruction whose command is exactly `target` characters: `make(n, pad)` with n changed paths, the last one padded to fit. */
function commandOfTarget(target: number, make: (n: number, pad: string) => string, worker: AuthorisedWorker, root: string): string {
  for (let n = 40; n >= 1; n -= 1) {
    const base = codexCommandLine(make(n, ''), root, worker);
    const d = target - base;
    if (d < 0) continue;
    const pad = 'p'.repeat(d % 4) + '"'.repeat(Math.floor(d / 4));
    if (pad.length > 200) continue;
    const text = make(n, pad);
    if (codexCommandLine(text, root, worker) === target) return text;
  }
  throw new Error(`no instruction whose command is ${target} characters`);
}

describe('LOOP-R1 repair: the whole review command is measured before a reviewer is asked', () => {
  const brief = `${ROOT}/${DIR}/${SESSION}.brief.json`;
  const subject = { sessionId: SESSION, phaseId: 'PROJECTOS-DEMO-PHASE1A', baseHead: HEAD, candidateDigest: 'b'.repeat(64), implementerWorkerId: 'impl' };
  const reviews = ['ECC SECURITY review'];
  const twelveLong = Array.from({ length: EARLIER_FINDINGS_SHOWN }, (_v, i) => finding(`L${i + 1}`, 'HIGH', 'x'.repeat(REVIEW_SUMMARY_MAX)));
  const names = (n: number, len: number): string[] => Array.from({ length: n }, (_v, i) => (`src/${String(i).padStart(3, '0')}/`).padEnd(len, 'n'));

  it('the reproduction (40 changed paths of 140 characters in both lists, twelve findings of 1,200) is over the bound, measured', () => {
    const text = reviewInstruction(`${LONG_ROOT}/${DIR}/${SESSION}.brief.json`, subject, names(40, 140), ['ECC SECURITY review', 'ECC CODE review', 'Claude self-review'], NONCE, twelveLong, { changed: names(40, 140) });
    expect(codexCommandLine(text, LONG_ROOT)).toBe(34_972);
    expect(reviewCommandFits(codexCliAdapter, S3_WORKER, LONG_ROOT, text)).toBe(false);
  });

  it('a review of that size is refused with zero reviewer calls, nothing cut, and the stop text is the fixed one', () => {
    const w = world(twelveLong, true, names(100, 140));
    const result = w.run();
    expect(result).toEqual({ ok: false, problems: [REVIEW_COMMAND_NOT_FIT] });
    expect(w.instructions).toHaveLength(0);
    expect(twelveLong.every((f) => f.summary.length === REVIEW_SUMMARY_MAX)).toBe(true);
  });

  it('a full review at today\'s path caps (100 paths of 200 characters) fits and is dispatched', () => {
    const w = world([], false, names(100, 200));
    const result = w.run();
    expect(result.ok).toBe(true);
    expect(w.instructions).toHaveLength(1);
    expect(codexCommandLine(w.instructions[0] ?? '', ROOT)).toBeLessThanOrEqual(REVIEW_COMMAND_MAX);
  });

  it('a full review at the caps with twelve earlier findings (display cut, not a delta) also fits and is dispatched', () => {
    const earlier = Array.from({ length: EARLIER_FINDINGS_SHOWN }, (_v, i) => finding(`D${i + 1}`, 'MEDIUM', 'y'.repeat(585)));
    const w = world(earlier, false, names(100, 200));
    expect(w.run().ok).toBe(true);
    expect(w.instructions).toHaveLength(1);
  });

  it('a sectioned instruction under the raw 24,000 check can still be too long on the command line (five findings of 1,200 quote marks: 19,554 raw, 32,843 on the command line), and is refused', () => {
    const section = { key: 'files-1', kind: 'files' as const, paths: [{ path: 'src/a.ts', state: 'present' as const, bytes: 1, lines: 1 }] };
    const quotes = Array.from({ length: 5 }, (_v, i) => finding(`Q${i + 1}`, 'HIGH', '"'.repeat(REVIEW_SUMMARY_MAX)));
    const text = sectionReviewInstruction(`${ROOT}/${DIR}/${SESSION}.brief.json`, { sessionId: SESSION, phaseId: 'P', baseHead: HEAD, candidateDigest: 'b'.repeat(64), implementerWorkerId: 'impl' }, section, { index: 1, total: 2 }, section.paths, ['ECC SECURITY review'], NONCE, quotes, { changed: [] });
    expect(text.length).toBeLessThanOrEqual(SECTION_INSTRUCTION_MAX);
    expect(reviewCommandFits(codexCliAdapter, S3_WORKER, ROOT, text)).toBe(false);
  });

  it('the bound is exact through the real builders and real Codex argv: a command of exactly REVIEW_COMMAND_MAX is admitted, one more is refused', () => {
    const atBound = commandOfTarget(REVIEW_COMMAND_MAX, (n, pad) => paddedDelta(n, pad), S3_WORKER, ROOT);
    expect(codexCommandLine(atBound, ROOT)).toBe(REVIEW_COMMAND_MAX);
    expect(reviewCommandFits(codexCliAdapter, S3_WORKER, ROOT, atBound)).toBe(true);
    const over = commandOfTarget(REVIEW_COMMAND_MAX + 1, (n, pad) => paddedDelta(n, pad), S3_WORKER, ROOT);
    expect(codexCommandLine(over, ROOT)).toBe(REVIEW_COMMAND_MAX + 1);
    expect(reviewCommandFits(codexCliAdapter, S3_WORKER, ROOT, over)).toBe(false);
  });

  it('the worst command the two gates together admit is under the platform limit', () => {
    const worstEarlier = withTotal(EARLIER_TOTAL_MAX);
    const worst = commandOfTarget(REVIEW_COMMAND_MAX, (n, pad) => paddedDelta(n, pad, worstEarlier, 0), S3_WORKER, ROOT);
    expect(deltaEarlierFits(worstEarlier)).toBe(true);
    expect(reviewCommandFits(codexCliAdapter, S3_WORKER, ROOT, worst)).toBe(true);
    expect(codexCommandLine(worst, ROOT)).toBeLessThan(PLATFORM_LIMIT);
  });
});

describe('LOOP-R3: the command-line measures are exact for what they count', () => {
  it('two backslashes before a quote mark take six, and two trailing backslashes take five (inside a quoted argument)', () => {
    expect(windowsArgvLength('\\\\"')).toBe(6);
    expect(windowsArgvLength('a\\\\')).toBe(5);
    expect(windowsArgvLength('a\\')).toBe(3);
  });

  it('a whole command: a standalone argument takes its two outer quotes when it holds a space, a quote or is empty', () => {
    expect(windowsCommandLineLength(['abc'])).toBe(3);
    expect(windowsCommandLineLength(['a b'])).toBe(5);
    expect(windowsCommandLineLength([''])).toBe(2);
    expect(windowsCommandLineLength(['a', 'b'])).toBe(3);
    const oracle = (args: readonly string[]): number => args.map(winQuote).join(' ').length;
    for (const args of [['C:/x y/codex.exe', 'exec', 'a "b" \\c\\', 'd\\"e'], ['one', 'two three'], ['\\\\']]) {
      expect(windowsCommandLineLength(args)).toBe(oracle(args));
    }
  });
});

describe('S4: the earlier findings reach the delta reviewer byte for byte', () => {
  const subject = { sessionId: SESSION, phaseId: 'PROJECTOS-DEMO-PHASE1A', baseHead: 'a'.repeat(40), candidateDigest: 'b'.repeat(64), implementerWorkerId: 'impl' };
  const briefPath = `${ROOT}/${DIR}/${SESSION}.brief.json`;

  it('the JSON the reviewer is given is exactly the earlier list, with each summary whole', () => {
    const instruction = reviewInstruction(briefPath, subject, ['src/a.ts'], ['ECC SECURITY review'], NONCE, RUN14, { changed: ['src/a.ts'] });
    const expected = JSON.stringify([
      { handle: 'E1', was: 'reviewer:F01', severity: 'MEDIUM', summary: RUN14_F01 },
      { handle: 'E2', was: 'reviewer:F02', severity: 'MEDIUM', summary: RUN14_F02 },
    ]);
    expect(instruction).toContain(expected);
    expect(instruction).toContain(RUN14_F01);
    expect(instruction).toContain(RUN14_F02);
  });

  it('a long summary near the reviewer limit is not truncated in the instruction', () => {
    const long = finding('L', 'HIGH', `${'m'.repeat(1000)}END`);
    const instruction = reviewInstruction(briefPath, subject, [], ['ECC SECURITY review'], NONCE, [long], { changed: [] });
    expect(instruction).toContain(`${'m'.repeat(1000)}END`);
  });
});

describe('S5: the bookkeeping paragraph is in every instruction variant and names the constants', () => {
  const subject = { sessionId: SESSION, phaseId: 'PROJECTOS-DEMO-PHASE1A', baseHead: 'a'.repeat(40), candidateDigest: 'b'.repeat(64), implementerWorkerId: 'impl' };
  const briefPath = `${ROOT}/${DIR}/${SESSION}.brief.json`;
  const section: ReviewSection = { key: 'files-1', kind: 'files', paths: [{ path: 'src/a.ts', state: 'present', bytes: 10, lines: 2 }] as SectionPath[] };
  const integration: ReviewSection = { key: 'integration', kind: 'integration', paths: [] };
  const everything: SectionPath[] = [...section.paths, { path: 'src/b.ts', state: 'deleted', bytes: 0, lines: 0 }];

  it('the paragraph is labelled and names the path values of the constants it is built from', () => {
    const note = loopRecordsNote();
    expect(note.startsWith('Loop bookkeeping, for information:')).toBe(true);
    expect(EXECUTION_DIR_REL).toBe('.projectops/execution');
    expect(WORK_RECORD_REL).toBe('.projectops/work.v1.json');
    expect(GATEKEEPER_LEDGER_REL).toBe('.projectops/gatekeeper-ledger.json');
    expect(GATEKEEPER_LEDGER_LOCK_REL).toBe('.projectops/gatekeeper-ledger.lock');
    expect(GATEKEEPER_THREAD_REL).toBe('.projectops/gatekeeper-thread.json');
    expect(GATEKEEPER_DECISIONS_REL).toBe('.projectops/gatekeeper-decisions');
    expect(GATEKEEPER_INTERACTIVE_REL).toBe('.projectops/gatekeeper-interactive');
    for (const value of [EXECUTION_DIR_REL, '.projectops/phases/', WORK_RECORD_REL, GATEKEEPER_LEDGER_REL, GATEKEEPER_LEDGER_LOCK_REL, GATEKEEPER_THREAD_REL, GATEKEEPER_DECISIONS_REL, GATEKEEPER_INTERACTIVE_REL]) {
      expect(note).toContain(value);
    }
    // R2: the current-state file is the one the plan declares, never a fixed name; the gatekeeper's own records are named as such.
    expect(note).toContain('planMemory.currentStatePath');
    expect(note).not.toContain('current-state-<id>');
    expect(note).toContain("the gatekeeper's own record files under");
    expect(note).toContain('as they apply');
    expect(note).toContain('part of the candidate on purpose');
    expect(note).toContain("judge the loop's records as the loop's bookkeeping");
  });

  it('the paragraph does not tell the reviewer to approve, ignore, skip or exclude them', () => {
    expect(loopRecordsNote()).not.toMatch(/approve|ignore|skip|exclude/i);
  });

  it('it is in the full, the no-earlier, the delta, the no-baseline and the sectioned variants', () => {
    const note = loopRecordsNote();
    const variants = [
      reviewInstruction(briefPath, subject, ['src/a.ts'], ['ECC SECURITY review'], NONCE),
      reviewInstruction(briefPath, subject, ['src/a.ts'], ['ECC SECURITY review'], NONCE, RUN14, { changed: ['src/a.ts'] }),
      reviewInstruction(briefPath, subject, ['src/a.ts'], ['ECC SECURITY review'], NONCE, RUN14, { changed: null }),
      sectionReviewInstruction(briefPath, subject, section, { index: 1, total: 2 }, everything, ['ECC SECURITY review'], NONCE),
      sectionReviewInstruction(briefPath, subject, integration, { index: 2, total: 2 }, everything, ['ECC SECURITY review'], NONCE),
    ];
    for (const v of variants) expect(v.split(note)).toHaveLength(2);
  });
});

describe('S6: nothing else changes; each variant is main\'s output with the paragraph removed (hashes pinned from main)', () => {
  const brief = 'C:/dev/candidate/.projectops/execution/SESS-1.brief.json';
  const subject = { sessionId: SESSION, phaseId: 'PROJECTOS-DEMO-PHASE1A', baseHead: 'a'.repeat(40), candidateDigest: 'd'.repeat(64), implementerWorkerId: 'impl' };
  const reviews = ['ECC SECURITY review'];
  const nonce = 'ab'.repeat(16);
  const paths = ['src/a.ts', 'src/b.ts', '.projectops/execution/SESS-1.reviewer.json'];
  const sec: ReviewSection = { key: 'files-1', kind: 'files', paths: [{ path: 'src/a.ts', state: 'present', bytes: 10, lines: 2 }] };
  const integ: ReviewSection = { key: 'integration', kind: 'integration', paths: [] };
  const all: SectionPath[] = [...sec.paths, { path: 'src/b.ts', state: 'deleted', bytes: 0, lines: 0 }];
  const f = (id: string, severity: ReviewFinding['severity'], summary: string): ReviewFinding => ({ id: `reviewer:${id}`, severity, category: 'scope', summary, resolved: false });
  const earlier3 = [f('F1', 'HIGH', 'x'.repeat(585)), f('F2', 'MEDIUM', 'short one'), f('F3', 'LOW', `${'y'.repeat(300)}TAIL`)];
  const real2 = [f('F01', 'MEDIUM', 'R'.repeat(462)), f('F02', 'MEDIUM', 'S'.repeat(585))];

  const cases: Readonly<Record<string, () => string>> = {
    fullNoEarlier: () => reviewInstruction(brief, subject, paths, reviews, nonce),
    fullEarlierDisplayCut: () => reviewInstruction(brief, subject, paths, reviews, nonce, earlier3),
    deltaReal2: () => reviewInstruction(brief, subject, paths, reviews, nonce, real2, { changed: ['src/a.ts'] }),
    deltaNoBaseline: () => reviewInstruction(brief, subject, paths, reviews, nonce, real2, { changed: null }),
    deltaNoEarlier: () => reviewInstruction(brief, subject, paths, reviews, nonce, [], { changed: ['src/a.ts'] }),
    sectionedFiles: () => sectionReviewInstruction(brief, subject, sec, { index: 1, total: 2 }, all, reviews, nonce),
    sectionedIntegration: () => sectionReviewInstruction(brief, subject, integ, { index: 2, total: 2 }, all, reviews, nonce),
    sectionedDeltaEarlier: () => sectionReviewInstruction(brief, subject, sec, { index: 1, total: 2 }, all, reviews, nonce, real2, { changed: ['src/b.ts'] }),
  };
  /** SHA-256 of main's instruction text (built from main's source, before this change), for the same inputs. */
  const MAIN: Readonly<Record<string, string>> = {
    fullNoEarlier: '0c7e74a5e56afc34a66095a5dab6bd93bbbc395d3c79734ece6921b50e12f689',
    fullEarlierDisplayCut: '320703920426c0a579cb1e7a11ce87c8ef605a7b5784c2010e7c7c95cb34c773',
    deltaReal2: '28c2a4affa2d0da59ae55c1a9d52b3409e88da9e7f200a954acf5453d5113a60',
    deltaNoBaseline: 'e26d82b61f68ba557d3723b3e034a5585df575fdab5af2f6b47f857db08f9d3c',
    deltaNoEarlier: 'ecfa0745a27f45381b7b9c2262efe74c26517a640a56c5cb710de5cac1069659',
    sectionedFiles: '629de8d02e48c9328b9e79bb666e73f1a8c3948b8071439816795451e0459398',
    sectionedIntegration: 'ca57c9161ced6e0b372e6a26b6bc44839329a561ffa003b598389a0cd0714627',
    sectionedDeltaEarlier: 'e102e85d816d86acb0dcaef040807a6e11405aad00a6f2e8a148cc45e3555725',
  };

  for (const [name, build] of Object.entries(cases)) {
    it(`${name}: equal to main once the paragraph is removed`, () => {
      const text = build();
      expect(text.split(loopRecordsNote())).toHaveLength(2);
      expect(sha(text.split(loopRecordsNote()).join(''))).toBe(MAIN[name]);
    });
  }

  it('the stop text is what the delta gate says, with the numbers the gate now uses', () => {
    expect(DELTA_EARLIER_NOT_WHOLE).toContain(`at most ${EARLIER_FINDINGS_SHOWN}`);
    expect(DELTA_EARLIER_NOT_WHOLE).toContain(`each summary within ${REVIEW_SUMMARY_MAX} characters`);
    expect(DELTA_EARLIER_NOT_WHOLE).toContain(`${EARLIER_TOTAL_MAX} characters in all`);
  });
});

describe('LOOP-R1: the command-line measure counts what the operating system counts', () => {
  it('counts a character outside the basic plane as two, a quote mark as two, and doubles the backslashes before a quote mark', () => {
    expect(windowsArgvLength('abc')).toBe(3);
    expect(windowsArgvLength('\u{1F600}')).toBe(2);
    expect(windowsArgvLength('"')).toBe(2);
    expect(windowsArgvLength('\\"')).toBe(4);
    expect(windowsArgvLength('a\\b')).toBe(3);
    expect(windowsArgvLength('a\\')).toBe(3);
  });
});

describe('LOOP-R1 design change: the command that is measured is the command each built-in reviewer adapter starts', () => {
  const subject = { sessionId: SESSION, phaseId: 'PROJECTOS-DEMO-PHASE1A', baseHead: HEAD, candidateDigest: 'b'.repeat(64), implementerWorkerId: 'impl' };
  const twelveLong = Array.from({ length: EARLIER_FINDINGS_SHOWN }, (_v, i) => finding(`L${i + 1}`, 'HIGH', 'x'.repeat(REVIEW_SUMMARY_MAX)));
  const names = (n: number, len: number): string[] => Array.from({ length: n }, (_v, i) => (`src/${String(i).padStart(3, '0')}/`).padEnd(len, 'n'));
  const brief = { repository: { root: ROOT, head: HEAD }, phase: { phaseId: 'PROJECTOS-DEMO-PHASE1A' }, records: { briefPath: `${ROOT}/${DIR}/${SESSION}.brief.json` } } as unknown as WorkerBrief;

  it('every built-in adapter that can review says what it starts', () => {
    const reviewers = Object.values(BUILT_IN_ADAPTERS).filter((a) => a.review !== undefined);
    expect(reviewers.map((a) => a.kind).sort()).toEqual([CLAUDE_CODE_CLI, CODEX_CLI].sort());
    expect(reviewers.every((a) => a.reviewArgv !== undefined)).toBe(true);
  });

  for (const [name, seat] of [['Codex', CODEX_SEAT], ['Claude', CLAUDE_SEAT]] as const) {
    it(`the ${name} adapter starts its process with exactly the arguments it reports`, () => {
      const started: { cmd: string; args: readonly string[] }[] = [];
      const files: Record<string, string> = {};
      const sys: System = {
        cwd: () => ROOT, now: () => '2026-12-24T01:00:00Z', readText: (path) => files[path] ?? null, writeText: (path, text) => { files[path] = text; },
        exists: () => true, listDir: () => [], renameFile: () => false, createExclusive: () => true, removeFile: () => true,
        exec: (cmd, args) => {
          if (cmd === seat.worker.command) started.push({ cmd, args: [...args] });
          return { code: 1, stdout: '', stderr: 'not started in a test' };
        },
      };
      const instruction = reviewInstruction(brief.records.briefPath, subject, ['src/a.ts'], ['ECC SECURITY review'], NONCE, [], undefined);
      seat.adapter.review?.(sys, seat.worker, brief, instruction, { nonce: NONCE });
      const reported = seat.adapter.reviewArgv?.(seat.worker, ROOT, instruction);
      expect(reported?.ok).toBe(true);
      expect(started).toHaveLength(1);
      expect(started[0]?.args).toEqual(reported?.ok === true ? reported.argv : null);
      expect(started[0]?.args.some((a) => a.includes(instruction))).toBe(true);
    });
  }

  it('the Claude seat with the committed arguments is measured, not waved through: the reproduction is over the bound and refused with no reviewer started', () => {
    const text = reviewInstruction(`${LONG_ROOT}/${DIR}/${SESSION}.brief.json`, subject, names(40, 140), ['ECC SECURITY review', 'ECC CODE review', 'Claude self-review'], NONCE, twelveLong, { changed: names(40, 140) });
    const length = reviewCommandLength(claudeCodeCliAdapter, CLAUDE_WORKER, LONG_ROOT, text);
    expect(length).not.toBeNull();
    expect(length ?? 0).toBeGreaterThan(PLATFORM_LIMIT);
    expect(reviewCommandFits(claudeCodeCliAdapter, CLAUDE_WORKER, LONG_ROOT, text)).toBe(false);
    const w = world(twelveLong, true, names(100, 140), CLAUDE_SEAT);
    expect(w.run()).toEqual({ ok: false, problems: [REVIEW_COMMAND_NOT_FIT] });
    expect(w.instructions).toHaveLength(0);
  });

  it('a Claude seat review that fits is dispatched', () => {
    const w = world([], false, names(100, 200), CLAUDE_SEAT);
    expect(w.run().ok).toBe(true);
    expect(w.instructions).toHaveLength(1);
    expect(reviewCommandLength(claudeCodeCliAdapter, CLAUDE_WORKER, ROOT, w.instructions[0] ?? '')).toBeLessThanOrEqual(REVIEW_COMMAND_MAX);
  });

  it('an adapter that reports no arguments starts no process here and is not measured (a test double only)', () => {
    expect(reviewCommandLength(DOUBLE_SEAT.adapter, DOUBLE_SEAT.worker, ROOT, 'x'.repeat(40_000))).toBeNull();
  });

  it('a Codex seat whose own builder refuses the arguments is left to the adapter, which refuses from the same function', () => {
    const bad: AuthorisedWorker = { ...S3_WORKER, args: ['--allowedTools', 'Read'] };
    expect(codexCliAdapter.reviewArgv?.(bad, ROOT, 'review this').ok).toBe(false);
    expect(reviewCommandLength(codexCliAdapter, bad, ROOT, 'review this')).toBeNull();
  });

  for (const [name, seat] of [['Codex', CODEX_SEAT], ['Claude', CLAUDE_SEAT]] as const) {
    it(`a sectioned review whose section command is too long is refused at the dispatch, with no reviewer started (${name} seat)`, () => {
      const quotes = Array.from({ length: 5 }, (_v, i) => finding(`Q${i + 1}`, 'HIGH', '"'.repeat(REVIEW_SUMMARY_MAX)));
      const w = world(quotes, true, ['src/a.ts', 'src/b.ts'], seat, () => 90 * 1024);
      const result = w.run();
      expect(result.ok).toBe(false);
      expect(result.ok === false ? result.problems : []).toEqual([REVIEW_COMMAND_NOT_FIT]);
      expect(w.instructions).toHaveLength(0);
    });
  }
});
