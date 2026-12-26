/**
 * Contract 10A — reviewer seats. The independent review moves from one seat to the next only when a seat reports a usage limit before
 * it answered anything; a candidate keeps its seat once it has one; limit marks and pins are small state files outside the checkout.
 *
 * Each test drives `runIndependentReview` with fake seat adapters over an in-memory system, the way `sectionedReview.test.ts` does.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { runIndependentReview, type IndependentReviewInput, type IndependentReviewResult } from '../src/loop/independentReview.js';
import { authorisedWorkers, type AuthorisedWorker, type WorkerAdapter, type WorkerOutcome } from '../src/loop/workers.js';
import {
  LIMIT_DEFAULT_MS,
  LIMIT_MAX_MS,
  automaticGatekeeperExcludes,
  canonicalProvider,
  expiryFor,
  gatekeeperOverlap,
  gatekeeperProviderOf,
  providerKey,
  resolveReviewerSeats,
  seatLimit,
  type ReviewerSeat,
} from '../src/loop/reviewerSeats.js';
import { parseReviewerRecord } from '../src/loop/session.js';
import { verdictMarker } from '../src/loop/reviewRoles.js';
import type { WorkerBrief } from '../src/loop/brief.js';
import type { ReviewFinding } from '../src/loop/outcome.js';
import { codexCliAdapter, CODEX_CLI } from '../src/loop/adapters/codexCli.js';
import { CLAUDE_CODE_CLI } from '../src/loop/adapters/claudeCodeCli.js';
import { CODEX_IMPLEMENTER } from '../src/loop/adapters/codexImplementer.js';
import { ANTIGRAVITY_CLI } from '../src/loop/adapters/antigravityCli.js';
import type { ExecResult, System } from '../src/system.js';
import type { GovernedContext } from '../src/governedContext.js';

const ROOT = 'C:/dev/seatcand';
const HEAD = 'a'.repeat(40);
const SESSION = 'SEAT-FIXTURE-SESSION';
const STATE = '/seat-state';
const NOW = '2026-12-24T01:00:00Z';
const NONCE = 'cd'.repeat(16);
const REVIEW = 'ECC SECURITY review';
const DIR = '.projectops/execution';
const KB = 1024;
const ABS = (name: string): string => (process.platform === 'win32' ? `C:/tools/${name}.exe` : `/tools/${name}`);

const MARK = (id: string): string => `${STATE}/reviewer-limits/${id}.json`;
const PIN = `${STATE}/reviewer-seats/${SESSION}.json`;
const KEPT = `${STATE}/review-checkpoints`;

/** A file of exactly `bytes` bytes, in 64-byte lines. */
const body = (bytes: number): string => {
  const line = `${'x'.repeat(63)}\n`;
  return line.repeat(Math.floor(bytes / 64)) + 'y'.repeat(bytes % 64);
};
const nonceOf = (instruction: string): string => (/PROJECTOS-REVIEW ([0-9a-f]{32})/.exec(instruction) as RegExpExecArray)[1] as string;
const sectionOf = (instruction: string): string =>
  instruction.includes('YOUR SECTION IS INTEGRATION') ? 'integration' : ((/YOUR SECTION IS "([a-z]+-\d+)"/.exec(instruction) ?? [])[1] ?? 'single');
const completed = (result: string, extra: Record<string, unknown> = {}): WorkerOutcome => ({
  kind: 'completed',
  exitCode: 0,
  stderr: '',
  providerRef: null,
  stdout: JSON.stringify({ type: 'result', num_turns: 3, permission_denials: [], result, ...extra }),
});
type Said = { verdict?: string; reviews?: unknown; findings?: unknown };
const say = (instruction: string, said: Said = {}): WorkerOutcome =>
  completed(`Read it.\n${verdictMarker(nonceOf(instruction))}${JSON.stringify({ verdict: 'APPROVE', reviews: [REVIEW], findings: [], ...said })}`);
const finding = (id: string, severity: ReviewFinding['severity'] = 'MEDIUM') => ({ id, severity, category: 'c', summary: `summary of ${id}` });
const limit = (detail = 'usage limit reached', resetAt: string | null = null): WorkerOutcome => ({ kind: 'usageLimited', detail, resetAt });

interface Ctx {
  readonly seat: string;
  readonly instruction: string;
  readonly call: number;
  readonly section: string;
}
type Reply = (ctx: Ctx) => WorkerOutcome;

interface WorldOptions {
  readonly sizes?: Readonly<Record<string, number>>;
  readonly replies?: Readonly<Record<string, Reply>>;
  readonly halt?: () => readonly string[] | null;
  /** Files already on disk before the run: marks, pins, kept sections. */
  readonly files?: Readonly<Record<string, string>>;
  readonly keptSections?: boolean;
}

/** Seat ids, kinds and the fake adapters. Every dispatch is logged against the seat that received it. */
function world(opts: WorldOptions = {}) {
  const brief = {
    repository: { root: ROOT, head: HEAD },
    phase: { phaseId: 'PROJECTOS-SEAT-PHASE1A' },
    records: { briefPath: `${ROOT}/${DIR}/${SESSION}.brief.json` },
  } as unknown as WorkerBrief;
  const files: Record<string, string> = { ...(opts.files ?? {}), [brief.records.briefPath]: `${JSON.stringify(brief, null, 2)}\n` };
  const sizes = opts.sizes ?? { 'src/a.ts': 10 * KB };
  for (const [path, bytes] of Object.entries(sizes)) files[`${ROOT}/${path}`] = body(bytes);
  const dirty = Object.keys(sizes);
  const dispatches: string[] = [];
  let halts = 0;
  const git = (args: readonly string[]): ExecResult => {
    const key = args.join(' ');
    if (key.includes('rev-parse HEAD')) return { code: 0, stdout: `${HEAD}\n`, stderr: '' };
    if (key.includes('status --porcelain')) return { code: 0, stdout: dirty.map((path) => ` M ${path}\0`).join(''), stderr: '' };
    if (key.includes('hash-object')) {
      const paths = args.slice(args.indexOf('--') + 1);
      // The object id follows the content, so a changed file is a changed candidate.
      return { code: 0, stdout: paths.map((p) => createHash('sha1').update(files[`${ROOT}/${p.replace(/\\/g, '/')}`] ?? '').digest('hex')).join('\n'), stderr: '' };
    }
    if (key.includes('ls-files')) return { code: 0, stdout: args.slice(args.indexOf('--') + 1).map((p) => `100644 ${'c'.repeat(40)} 0\t${p}\0`).join(''), stderr: '' };
    return { code: 1, stdout: '', stderr: `unexpected: ${key}` };
  };
  const sys: System = {
    cwd: () => ROOT,
    now: () => NOW,
    readText: (path) => files[path] ?? null,
    writeText: (path, text) => {
      files[path] = text;
    },
    exists: (path) => files[path] !== undefined,
    listDir: () => [],
    renameFile: (from, to) => {
      const content = files[from];
      if (content === undefined) return false;
      files[to] = content;
      delete files[from];
      return true;
    },
    createExclusive: (path, text) => {
      if (files[path] !== undefined) return false;
      files[path] = text;
      return true;
    },
    removeFile: (path) => {
      delete files[path];
      return true;
    },
    exec: (cmd, args) => (cmd === 'git' ? git(args) : { code: 1, stdout: '', stderr: 'not git' }),
  };
  const seatOf = (workerId: string, kind: string, dispatchCall: () => number): ReviewerSeat => {
    const worker: AuthorisedWorker = { workerId, kind, command: ABS(workerId), args: [], timeoutMs: 1000 };
    const adapter = {
      kind,
      review: (_s: System, w: AuthorisedWorker, _b: WorkerBrief, instruction: string) => {
        dispatches.push(w.workerId);
        const reply = opts.replies?.[w.workerId] ?? ((c: Ctx) => say(c.instruction));
        return reply({ seat: w.workerId, instruction, call: dispatchCall(), section: sectionOf(instruction) });
      },
    } as unknown as WorkerAdapter;
    return { worker, adapter };
  };
  const A = (): ReviewerSeat => seatOf('seat-a', CLAUDE_CODE_CLI, () => dispatches.length);
  const B = (): ReviewerSeat => seatOf('seat-b', CODEX_CLI, () => dispatches.length);
  const implementer: AuthorisedWorker = { workerId: 'impl', kind: ANTIGRAVITY_CLI, command: ABS('impl'), args: [], timeoutMs: 1000 };
  const run = (seats: readonly ReviewerSeat[], overrides: Partial<IndependentReviewInput> = {}): IndependentReviewResult => {
    const input: IndependentReviewInput = {
      sessionId: SESSION,
      brief,
      implementer,
      reviewer: seats[0] ?? null,
      reviewerSeats: { ok: true, seats },
      seatStateDir: STATE,
      outstanding: [REVIEW],
      now: NOW,
      nonce: NONCE,
      haltCheck: () => {
        halts += 1;
        return opts.halt?.() ?? null;
      },
      ...(opts.keptSections === true ? { keptSections: { dir: KEPT } } : {}),
      ...overrides,
    };
    return runIndependentReview(sys, ROOT, input);
  };
  const recordOf = (r: IndependentReviewResult) => {
    if (!r.ok) throw new Error(`expected a credited review, got: ${r.problems.join(' | ')}`);
    return r.record;
  };
  return {
    files,
    dispatches,
    run,
    recordOf,
    seats: { A, B },
    halts: () => halts,
    /** Change a candidate's bytes (a correction round). */
    edit(path: string, content: string) {
      files[`${ROOT}/${path}`] = content;
    },
  };
}

const fileText = (w: ReturnType<typeof world>, path: string): unknown => JSON.parse(w.files[path] as string);

describe('contract 10A — the seat list loader (O3)', () => {
  const context = (execution: Record<string, unknown>): GovernedContext =>
    ({ config: { execution: { workers: [], ...execution } } }) as unknown as GovernedContext;
  const worker = (workerId: string, kind: string) => ({ workerId, kind, command: ABS(workerId), args: [] });
  const impl = worker('impl', ANTIGRAVITY_CLI);
  const registry = (extra: Record<string, WorkerAdapter> = {}) => ({
    [CLAUDE_CODE_CLI]: { kind: CLAUDE_CODE_CLI, review: () => ({ kind: 'refused', detail: 'x' }) } as unknown as WorkerAdapter,
    [CODEX_CLI]: { kind: CODEX_CLI, review: () => ({ kind: 'refused', detail: 'x' }) } as unknown as WorkerAdapter,
    [ANTIGRAVITY_CLI]: { kind: ANTIGRAVITY_CLI } as unknown as WorkerAdapter,
    ...extra,
  });
  const base = [impl, worker('seat-a', CLAUDE_CODE_CLI), worker('seat-b', CODEX_CLI)];
  const seatIds = (c: GovernedContext, reg = registry()): string[] => {
    const r = resolveReviewerSeats(c, reg);
    if (!r.ok) throw new Error(r.problems.join(' | '));
    return r.seats.map((s) => s.worker.workerId);
  };

  it('a config with no list reads exactly as it always did: one seat, the single reviewerWorkerId', () => {
    const c = context({ workers: base, defaultWorkerId: 'impl', reviewerWorkerId: 'seat-a' });
    expect(seatIds(c)).toEqual(['seat-a']);
    expect(authorisedWorkers(c)).toMatchObject({ ok: true, reviewerWorkerId: 'seat-a', reviewerWorkerIds: [] });
  });

  it('a declared list is read in order, its first entry being the primary', () => {
    const c = context({ workers: base, defaultWorkerId: 'impl', reviewerWorkerIds: ['seat-a', 'seat-b'] });
    expect(seatIds(c)).toEqual(['seat-a', 'seat-b']);
    expect(authorisedWorkers(c)).toMatchObject({ ok: true, reviewerWorkerId: 'seat-a' });
  });

  it('when both are given, reviewerWorkerId must be the first entry', () => {
    const c = context({ workers: base, defaultWorkerId: 'impl', reviewerWorkerId: 'seat-b', reviewerWorkerIds: ['seat-a', 'seat-b'] });
    const r = authorisedWorkers(c);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(' ')).toMatch(/must be the first entry/);
  });

  it.each([
    ['an empty list', []],
    ['a list that is not an array', 'seat-a'],
    ['a list holding something that is not a worker id', ['seat-a', 7]],
    ['a list naming a worker twice', ['seat-a', 'seat-a']],
    ['a list naming an unknown worker', ['seat-a', 'ghost']],
    ['a list naming the default implementer', ['impl']],
  ])('refuses %s', (_name, reviewerWorkerIds) => {
    const r = authorisedWorkers(context({ workers: base, defaultWorkerId: 'impl', reviewerWorkerIds }));
    expect(r.ok).toBe(false);
  });

  it('refuses a list entry whose adapter has no review (reading the list against the registry)', () => {
    const c = context({ workers: base, defaultWorkerId: 'impl', reviewerWorkerIds: ['seat-a', 'seat-b'] });
    const r = resolveReviewerSeats(c, registry({ [CODEX_CLI]: { kind: CODEX_CLI } as unknown as WorkerAdapter }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(' ')).toMatch(/seat-b.*cannot run a review/);
  });

  it('refuses a list longer than one that names a kind outside the provider table', () => {
    const odd = [impl, worker('seat-a', CLAUDE_CODE_CLI), worker('odd', 'mystery-cli')];
    const reg = registry({ 'mystery-cli': { kind: 'mystery-cli', review: () => ({ kind: 'refused', detail: 'x' }) } as unknown as WorkerAdapter });
    const r = resolveReviewerSeats(context({ workers: odd, defaultWorkerId: 'impl', reviewerWorkerIds: ['seat-a', 'odd'] }), reg);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(' ')).toMatch(/closed provider table/);
  });

  it('a single declared entry of an unknown kind is still read, as a single seat always was', () => {
    const odd = [impl, worker('odd', 'mystery-cli')];
    const reg = registry({ 'mystery-cli': { kind: 'mystery-cli', review: () => ({ kind: 'refused', detail: 'x' }) } as unknown as WorkerAdapter });
    expect(seatIds(context({ workers: odd, defaultWorkerId: 'impl', reviewerWorkerIds: ['odd'] }), reg)).toEqual(['odd']);
  });
});

describe('contract 10A — provider identity (O2)', () => {
  it('maps each real adapter kind to its provider, and an unknown kind to nothing', () => {
    expect(canonicalProvider(CLAUDE_CODE_CLI)).toBe('anthropic');
    expect(canonicalProvider(CODEX_CLI)).toBe('openai');
    expect(canonicalProvider(CODEX_IMPLEMENTER)).toBe('openai');
    expect(canonicalProvider(ANTIGRAVITY_CLI)).toBe('google');
    expect(canonicalProvider('mystery-cli')).toBeNull();
  });

  it('a Codex implementer and a Codex reviewer are NOT distinct providers, and the record says so', () => {
    const w = world({ replies: {} });
    const seat = { worker: { workerId: 'seat-b', kind: CODEX_CLI, command: ABS('b'), args: [], timeoutMs: 1000 }, adapter: w.seats.B().adapter };
    const r = w.run([seat], { implementer: { workerId: 'impl', kind: CODEX_IMPLEMENTER, command: ABS('i'), args: [], timeoutMs: 1000 } });
    const record = w.recordOf(r);
    expect(record.providerDistinct).toBe(false);
    expect(record.reviewerProvider).toBe('openai');
    expect(record.implementerProvider).toBe('openai');
  });

  it('a Claude implementer and a Codex reviewer are distinct, and both providers are recorded', () => {
    const w = world();
    const r = w.run([w.seats.B()], { implementer: { workerId: 'impl', kind: CLAUDE_CODE_CLI, command: ABS('i'), args: [], timeoutMs: 1000 } });
    const record = w.recordOf(r);
    expect(record.providerDistinct).toBe(true);
    expect(record.reviewerProvider).toBe('openai');
    expect(record.implementerProvider).toBe('anthropic');
  });

  it('the single-seat case records a same-provider reviewer and does not refuse it (reviewRoles.ts)', () => {
    const w = world();
    const r = w.run([w.seats.A()], { implementer: { workerId: 'impl', kind: CLAUDE_CODE_CLI, command: ABS('i'), args: [], timeoutMs: 1000 } });
    expect(w.recordOf(r).providerDistinct).toBe(false);
  });
});

describe('contract 10A — the gatekeeper overlap (O4)', () => {
  it('maps the interactive ChatGPT gatekeeper to openai, and nothing else', () => {
    expect(gatekeeperProviderOf('ChatGPT')).toBe('openai');
    expect(gatekeeperProviderOf(' ChatGPT ')).toBe('openai');
    expect(gatekeeperProviderOf('someone else')).toBeNull();
    expect(gatekeeperProviderOf(undefined)).toBeNull();
  });

  it('is true on an overlap, false on none, and unknown when either side cannot be mapped', () => {
    expect(gatekeeperOverlap('openai', 'openai')).toBe(true);
    expect(gatekeeperOverlap('anthropic', 'openai')).toBe(false);
    expect(gatekeeperOverlap(null, 'openai')).toBe('unknown');
    expect(gatekeeperOverlap('openai', null)).toBe('unknown');
  });

  it('the record and the review names the overlap; an unmapped gatekeeper is recorded as unknown, never refused', () => {
    const w = world();
    const overlap = w.recordOf(w.run([w.seats.B()], { gatekeeperDecidedBy: 'ChatGPT' }));
    expect(overlap.gatekeeperProviderOverlap).toBe(true);
    const other = w.recordOf(w.run([w.seats.A()], { gatekeeperDecidedBy: 'ChatGPT' }));
    expect(other.gatekeeperProviderOverlap).toBe(false);
    const unknown = w.recordOf(w.run([w.seats.A()], { gatekeeperDecidedBy: 'Some other decider' }));
    expect(unknown.gatekeeperProviderOverlap).toBe('unknown');
  });

  it('an AUTOMATIC gatekeeper excludes a reviewer on the same provider (the rule for when a mode exists)', () => {
    expect(automaticGatekeeperExcludes('openai', { automatic: true, provider: 'openai' })).toBe(true);
    expect(automaticGatekeeperExcludes('anthropic', { automatic: true, provider: 'openai' })).toBe(false);
    // Fails closed: an automatic gatekeeper whose provider cannot be established excludes the reviewer.
    expect(automaticGatekeeperExcludes('openai', { automatic: true, provider: null })).toBe(true);
  });

  it('the interactive gatekeeper excludes no reviewer, whatever the provider', () => {
    expect(automaticGatekeeperExcludes('openai', { automatic: false, provider: 'openai' })).toBe(false);
  });
});

describe('contract 10A — the limit marks (O7)', () => {
  const markOf = (workerId: string, markedAt: string, expiresAt: string) =>
    JSON.stringify({ schemaVersion: '1', workerId, markedAt, expiresAt, reason: 'usage limit reached' });

  it('the expiry is the provider-stated reset time, clamped to 24 hours; the default is 60 minutes when there is none usable', () => {
    expect(expiryFor(NOW, '2026-12-24T03:00:00Z')).toBe('2026-12-24T03:00:00.000Z');
    expect(expiryFor(NOW, '2026-12-27T01:00:00Z')).toBe(new Date(Date.parse(NOW) + LIMIT_MAX_MS).toISOString());
    expect(expiryFor(NOW, null)).toBe(new Date(Date.parse(NOW) + LIMIT_DEFAULT_MS).toISOString());
    expect(expiryFor(NOW, '2026-12-23T00:00:00Z')).toBe(new Date(Date.parse(NOW) + LIMIT_DEFAULT_MS).toISOString());
    expect(expiryFor(NOW, 'next tuesday, probably')).toBe(new Date(Date.parse(NOW) + LIMIT_DEFAULT_MS).toISOString());
  });

  it('a mark is expired at or after its expiry, and expired when the clock has gone back past its marking', () => {
    const dir = `${STATE}/reviewer-limits`;
    const read = (now: string) => {
      const files = { [MARK('seat-a')]: markOf('seat-a', NOW, '2026-12-24T01:30:00Z') };
      const sys = { readText: (p: string) => files[p] ?? null, exists: (p: string) => p in files } as unknown as System;
      return seatLimit(sys, dir, 'seat-a', now).limited;
    };
    expect(read('2026-12-24T01:10:00Z')).toBe(true);
    expect(read('2026-12-24T01:30:00Z')).toBe(false);
    expect(read('2026-12-24T01:45:00Z')).toBe(false);
    expect(read('2026-12-24T00:30:00Z')).toBe(false);
  });

  it('a corrupt mark never moves a review: the seat is treated as available, with a warning', () => {
    const w = world({ files: { [MARK('seat-a')]: '{not json' } });
    const r = w.run([w.seats.A()]);
    expect(w.recordOf(r).reviewerWorkerId).toBe('seat-a');
    expect(r.ok && r.log?.some((l) => /warning/.test(l) && /treated as available/.test(l))).toBe(true);
  });

  it('a mark of the wrong shape is also treated as available, with a warning', () => {
    const w = world({ files: { [MARK('seat-a')]: JSON.stringify({ schemaVersion: '1', workerId: 'someone-else' }) } });
    const r = w.run([w.seats.A()]);
    expect(w.recordOf(r).reviewerWorkerId).toBe('seat-a');
  });
});

describe('contract 10A — selection and substitution (O5)', () => {
  it('a primary already marked limited is passed over, and the second seat is selected, with the reason in the log', () => {
    const w = world({ files: { [MARK('seat-a')]: JSON.stringify({ schemaVersion: '1', workerId: 'seat-a', markedAt: NOW, expiresAt: '2026-12-24T02:00:00Z', reason: 'usage limit reached' }) } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(w.recordOf(r).reviewerWorkerId).toBe('seat-b');
    expect(w.dispatches).toEqual(['seat-b']);
    expect(r.ok && r.log?.some((l) => /reviewer seat passed over: 'seat-a'.*limited until 2026-12-24T02:00:00Z/.test(l))).toBe(true);
  });

  it('a typed limit before any answer marks the seat, moves to the next, and records the move with its reason', () => {
    const w = world({ replies: { 'seat-a': () => limit('usage limit reached') } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    const record = w.recordOf(r);
    expect(record.reviewerWorkerId).toBe('seat-b');
    expect(w.dispatches).toEqual(['seat-a', 'seat-b']);
    expect(record.seatSubstitutions).toHaveLength(1);
    expect(record.seatSubstitutions?.[0]).toMatchObject({ from: 'seat-a', to: 'seat-b' });
    expect(record.seatSubstitutions?.[0]?.reason).toMatch(/usage limit before answering/);
    expect(fileText(w, MARK('seat-a'))).toMatchObject({ workerId: 'seat-a', expiresAt: '2026-12-24T02:00:00.000Z' });
    expect(fileText(w, PIN)).toMatchObject({ rounds: [{ workerId: 'seat-b', answered: true, moves: [{ from: 'seat-a', to: 'seat-b' }] }] });
  });

  it('the move is bounded by the list: two seats that both report a limit stop with each seat named, and nothing further is asked', () => {
    const w = world({ replies: { 'seat-a': () => limit('a limit'), 'seat-b': () => limit('b limit') } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(' ')).toMatch(/'seat-a'.*'seat-b'|'seat-b'.*'seat-a'/);
    expect(w.dispatches).toEqual(['seat-a', 'seat-b']);
  });

  it('a single seat that reports a limit is marked and the review stops plainly, with no second seat to try', () => {
    const w = world({ replies: { 'seat-a': () => limit() } });
    const r = w.run([w.seats.A()]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(' ')).toMatch(/no reviewer seat is available/);
    expect(w.dispatches).toEqual(['seat-a']);
    expect(fileText(w, MARK('seat-a'))).toMatchObject({ workerId: 'seat-a' });
  });

  it('all seats limited before the review: a plain stop naming each seat and why, with nothing dispatched', () => {
    const mark = (id: string) => JSON.stringify({ schemaVersion: '1', workerId: id, markedAt: NOW, expiresAt: '2026-12-24T02:00:00Z', reason: 'usage limit reached' });
    const w = world({ files: { [MARK('seat-a')]: mark('seat-a'), [MARK('seat-b')]: mark('seat-b') } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.problems[0]).toMatch(/no reviewer seat is available/);
      expect(r.problems[0]).toMatch(/'seat-a' \(claude-code-cli\) is limited/);
      expect(r.problems[0]).toMatch(/'seat-b' \(codex-cli\) is limited/);
    }
    expect(w.dispatches).toEqual([]);
  });

  it('a platform stop engaged before a substitute is dispatched halts the review and the substitute is never asked', () => {
    const w = world({ replies: { 'seat-a': () => limit() }, halt: () => ['the emergency stop is engaged'] });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.halted).toEqual(['the emergency stop is engaged']);
    expect(w.dispatches).toEqual(['seat-a']);
  });

  it('a seat whose reviewer returned no answer at all moves nothing: a refusal, a failure, a timeout, a denial and a malformed answer are all final', () => {
    const cases: [string, WorkerOutcome][] = [
      ['a refusal', { kind: 'refused', detail: 'the reviewer refused' }],
      ['a failure', { kind: 'completed', exitCode: 2, stdout: '', stderr: 'boom', providerRef: null }],
      ['a timeout', { kind: 'timedOut', afterMs: 1000, stdout: '', stderr: '' }],
      ['a denial', completed('Read it.', { permission_denials: [{ tool_name: 'Bash' }], num_turns: 3 })],
      ['a malformed answer', completed('no marker here')],
    ];
    for (const [, outcome] of cases) {
      const w = world({ replies: { 'seat-a': () => outcome } });
      const r = w.run([w.seats.A(), w.seats.B()]);
      expect(r.ok).toBe(false);
      expect(w.dispatches).toEqual(['seat-a']);
      expect(w.files[MARK('seat-a')]).toBeUndefined();
    }
  });

  it('a REJECT is final: the second seat is never asked, and the rejection is what is credited', () => {
    const w = world({ replies: { 'seat-a': (c) => say(c.instruction, { verdict: 'REJECT', findings: [finding('F1', 'HIGH')] }) } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    const record = w.recordOf(r);
    expect(record.verdict).toBe('REJECT');
    expect(record.reviewerWorkerId).toBe('seat-a');
    expect(w.dispatches).toEqual(['seat-a']);
  });

  it('a timed-out first dispatch repeats on the same seat, as the one same-seat retry always did', () => {
    let asked = 0;
    const w = world({
      replies: { 'seat-a': (c) => (++asked === 1 ? { kind: 'timedOut', afterMs: 1000, stdout: '', stderr: '' } : say(c.instruction)) },
    });
    const first = w.run([w.seats.A(), w.seats.B()]);
    expect(!first.ok && first.retryable).toBe(true);
    if (first.ok) throw new Error('the first dispatch should not have credited');
    const repeat = w.run([w.seats.A(), w.seats.B()], {
      expectedCandidateDigest: first.candidateDigest as string,
      expectedAssignedDigest: first.assignedDigest as string,
    });
    expect(repeat.ok).toBe(true);
    expect(w.dispatches).toEqual(['seat-a', 'seat-a']);
  });
});

describe('contract 10A — the seat pin (O6)', () => {
  it('a seat that answered, then reports a limit on a later section: the review stops on the same seat, and a later pass does NOT select the second seat; the kept rejection is still seen', () => {
    const sizes = { 'src/a.ts': 90 * KB, 'src/b.ts': 120 * KB, 'src/c.ts': 60 * KB, [`${DIR}/old-a.json`]: 10 * KB, [`${DIR}/old-b.json`]: 20 * KB };
    let limiting = true;
    const replies = {
      'seat-a': (c: Ctx) => (c.section === 'files-1' && limiting ? limit('limit on section two') : c.section === 'records-1'
        ? say(c.instruction, { verdict: 'REJECT', findings: [finding('R1', 'HIGH')] })
        : say(c.instruction)),
    };
    const w = world({ sizes, replies, keptSections: true });
    const first = w.run([w.seats.A(), w.seats.B()], { keptSections: { dir: KEPT } });
    expect(first.ok).toBe(false);
    if (!first.ok) expect(first.problems.join(' ')).toMatch(/resumes on the same seat/);
    expect(w.dispatches).toEqual(['seat-a', 'seat-a']);
    expect(fileText(w, MARK('seat-a'))).toMatchObject({ workerId: 'seat-a' });
    expect(fileText(w, PIN)).toMatchObject({ rounds: [{ workerId: 'seat-a', answered: true, moves: [] }] });

    // A later pass, with the seat still limited: it stops, the second seat is not asked, and nothing is credited.
    const later = w.run([w.seats.A(), w.seats.B()], { keptSections: { dir: KEPT } });
    expect(later.ok).toBe(false);
    if (!later.ok) expect(later.problems.join(' ')).toMatch(/limited until .* resumes on the same seat/);
    expect(w.dispatches.filter((d) => d === 'seat-b')).toEqual([]);

    // The limit passes (the mark is cleared), and the pass resumes on the same seat: the kept rejection stands, and it is not asked again.
    delete w.files[MARK('seat-a')];
    limiting = false;
    const resumed = w.run([w.seats.A(), w.seats.B()], { keptSections: { dir: KEPT } });
    expect(w.dispatches.filter((d) => d === 'seat-b')).toEqual([]);
    const record = w.recordOf(resumed);
    expect(record.verdict).toBe('REJECT');
    expect(record.reviewerWorkerId).toBe('seat-a');
    expect(record.sections?.find((s) => s.key === 'records-1')?.verdict).toBe('REJECT');
  });

  it('a pin survives a reordered list: the same candidate keeps the seat it was pinned to', () => {
    const w = world();
    const first = w.recordOf(w.run([w.seats.A(), w.seats.B()]));
    expect(first.reviewerWorkerId).toBe('seat-a');
    const reordered = w.recordOf(w.run([w.seats.B(), w.seats.A()]));
    expect(reordered.reviewerWorkerId).toBe('seat-a');
    expect(w.dispatches).toEqual(['seat-a', 'seat-a']);
  });

  it('a pinned seat that is limited before it answered is not moved: the pin stays, and the review stops for a later pass', () => {
    // seat-a reports a limit, so the pin moves to seat-b; seat-b then gives no answer at all (a refusal), so it has answered nothing.
    const w = world({ replies: { 'seat-a': () => limit(), 'seat-b': () => ({ kind: 'refused', detail: 'not now' }) } });
    const first = w.run([w.seats.A(), w.seats.B()]);
    expect(first.ok).toBe(false);
    const pinned = fileText(w, PIN) as { rounds: { workerId: string; answered: boolean }[] };
    expect(pinned.rounds[0]).toMatchObject({ workerId: 'seat-b', answered: false });
    // seat-b is now limited by a mark from elsewhere, before it has answered this candidate.
    w.files[MARK('seat-b')] = JSON.stringify({ schemaVersion: '1', workerId: 'seat-b', markedAt: NOW, expiresAt: '2026-12-24T02:00:00Z', reason: 'limit' });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(' ')).toMatch(/pinned to is limited until .*the pin is not moved to another seat/);
    expect(w.dispatches).toEqual(['seat-a', 'seat-b']);
  });

  it('a candidate that changes (a correction round) selects afresh, and the record names the previous round\'s seat', () => {
    const w = world({ replies: { 'seat-a': (c) => say(c.instruction, { verdict: 'REJECT', findings: [finding('F1', 'HIGH')] }) } });
    const first = w.recordOf(w.run([w.seats.A(), w.seats.B()]));
    expect(first.verdict).toBe('REJECT');
    // The implementer changed the bytes; seat-a is now limited by a mark from another session.
    w.edit('src/a.ts', body(12 * KB));
    w.files[MARK('seat-a')] = JSON.stringify({ schemaVersion: '1', workerId: 'seat-a', markedAt: NOW, expiresAt: '2026-12-24T02:00:00Z', reason: 'limit' });
    const second = w.recordOf(w.run([w.seats.A(), w.seats.B()]));
    expect(second.candidateDigest).not.toBe(first.candidateDigest);
    expect(second.reviewerWorkerId).toBe('seat-b');
    expect(second.previousRoundReviewerWorkerId).toBe('seat-a');
  });

  it('a pin file that is malformed stops the review for the owner: no seat is chosen and nothing is asked', () => {
    const w = world({ files: { [PIN]: '{"schemaVersion":"1","sessionId":"other","rounds":[]}' } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(' ')).toMatch(/cannot be used.*owner must look at it/);
    expect(w.dispatches).toEqual([]);
  });

  it('a pin file that is not JSON stops the review, and is not replaced', () => {
    const w = world({ files: { [PIN]: '{broken' } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    expect(w.dispatches).toEqual([]);
    expect(w.files[PIN]).toBe('{broken');
  });

  it('a seat list longer than one without a state folder outside the checkout is refused, not guessed', () => {
    const w = world();
    const r = w.run([w.seats.A(), w.seats.B()], { seatStateDir: null });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(' ')).toMatch(/state folder outside the checkout/);
    expect(w.dispatches).toEqual([]);
  });

  it('in a list, a seat on the implementer\'s own provider is passed over, and the record names the seat that reviewed', () => {
    const w = world();
    const r = w.recordOf(w.run([w.seats.A()], { implementer: { workerId: 'impl', kind: CLAUDE_CODE_CLI, command: ABS('i'), args: [], timeoutMs: 1000 } }));
    expect(r.providerDistinct).toBe(false);
    const same = w.run([w.seats.A(), w.seats.B()], { implementer: { workerId: 'impl', kind: CLAUDE_CODE_CLI, command: ABS('i'), args: [], timeoutMs: 1000 } });
    expect(w.recordOf(same).reviewerWorkerId).toBe('seat-b');
  });
});

describe('contract 10A — the Codex classification (O1)', () => {
  const brief = { repository: { root: ROOT, head: HEAD }, records: { briefPath: `${ROOT}/x.json` } } as unknown as WorkerBrief;
  const codexWorker: AuthorisedWorker = { workerId: 'codex', kind: CODEX_CLI, command: ABS('codex'), args: [], timeoutMs: 1000 };
  const jsonl = (...events: unknown[]) => events.map((e) => JSON.stringify(e)).join('\n') + '\n';
  const codexSys = (stdout: string): System =>
    ({
      cwd: () => ROOT,
      now: () => NOW,
      readText: () => null,
      writeText: () => undefined,
      exists: () => false,
      listDir: () => [],
      renameFile: () => true,
      createExclusive: () => true,
      removeFile: () => true,
      exec: (): ExecResult => ({ code: 0, stdout, stderr: '' }),
    }) as unknown as System;

  it('a reply that says "usage limit reached" in the assistant text is never a limit: it is read as the reply it is', () => {
    const out = codexCliAdapter.review?.(
      codexSys(jsonl({ type: 'thread.started', thread_id: 't' }, { type: 'item.completed', item: { id: 'm', type: 'agent_message', text: 'usage limit reached' } }, { type: 'turn.completed' })),
      codexWorker,
      brief,
      'review it',
      { nonce: NONCE },
    );
    expect(out?.kind).not.toBe('usageLimited');
  });

  const LIMIT = 'You\u2019ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at Mar 3rd, 2027 9:15 PM.';
  const limitFrame = { type: 'turn.failed', error: { message: LIMIT } };
  const runOf = (stdout: string) => codexCliAdapter.review?.(codexSys(stdout), codexWorker, brief, 'review it', { nonce: NONCE });

  it('the exact four-line usage-limit stream is classified, with the reset time parsed as local time and no URL carried on', () => {
    const out = runOf(
      jsonl(
        { type: 'thread.started', thread_id: 't' },
        { type: 'turn.started' },
        { type: 'error', message: LIMIT },
        limitFrame,
      ),
    );
    expect(out?.kind).toBe('usageLimited');
    if (out?.kind !== 'usageLimited') return;
    expect(out.resetAt).toBe(new Date(2027, 2, 3, 21, 15).toISOString());
    expect(out.detail).not.toMatch(/https?:/);
  });

  it('the same limit text inside an agent_message that completed the turn is not a limit: it is read as the reply it is', () => {
    const out = runOf(
      jsonl({ type: 'thread.started', thread_id: 't' }, { type: 'item.completed', item: { id: 'm', type: 'agent_message', text: LIMIT } }, { type: 'turn.completed' }),
    );
    expect(out?.kind).not.toBe('usageLimited');
  });

  it('the limit text in turn.failed after a command_execution item is not a limit: the model acted, so the stream is not one', () => {
    const out = runOf(
      jsonl(
        { type: 'thread.started', thread_id: 't' },
        { type: 'item.started', item: { id: 'c', type: 'command_execution', command: 'ls', status: 'in_progress' } },
        { type: 'item.completed', item: { id: 'c', type: 'command_execution', command: 'ls', exit_code: 0, status: 'completed' } },
        limitFrame,
      ),
    );
    expect(out?.kind).not.toBe('usageLimited');
  });

  it('a turn.failed with a different message is an ordinary failure, not a limit', () => {
    const out = runOf(jsonl({ type: 'thread.started', thread_id: 't' }, { type: 'turn.failed', error: { message: 'the model could not be reached' } }));
    expect(out?.kind).toBe('refused');
    if (out?.kind === 'refused') expect(out.detail).toContain('the model could not be reached');
  });

  it('a usage-limit text whose reset time does not parse is still a limit, with no reset time', () => {
    const out = runOf(
      jsonl({ type: 'thread.started', thread_id: 't' }, { type: 'turn.failed', error: { message: 'You\u2019ve hit your usage limit. Try again later.' } }),
    );
    expect(out?.kind).toBe('usageLimited');
    if (out?.kind === 'usageLimited') expect(out.resetAt).toBeNull();
  });

  it('a usage-limit text with an apostrophe written as a plain quote is classified too', () => {
    const out = runOf(jsonl({ type: 'turn.failed', error: { message: "You've hit your usage limit." } }));
    expect(out?.kind).toBe('usageLimited');
  });

  it('a failure reading only "usage limit reached" is not the usage-limit text: it is refused, not limited', () => {
    const out = runOf(jsonl({ type: 'thread.started', thread_id: 't' }, { type: 'turn.failed', error: { message: 'usage limit reached' } }));
    expect(out?.kind).toBe('refused');
  });
});

describe('contract 10A — records (O8)', () => {
  it('a record written before contract 10A still parses, and a record with the new fields parses too', () => {
    const old = {
      schemaVersion: '1', sessionId: 's', phaseId: 'P', implementerWorkerId: 'impl', implementerKind: 'claude-code-cli',
      reviewerWorkerId: 'rev', reviewerKind: 'codex-cli', providerDistinct: true, baseHead: 'h', candidateDigest: 'd', nonce: NONCE,
      reviewsRequested: [REVIEW], reviewsPerformed: [REVIEW], verdict: 'APPROVE', findings: [], recordedAt: NOW,
    };
    expect(parseReviewerRecord(JSON.stringify(old), 'old.json').ok).toBe(true);
    const fresh = { ...old, reviewerProvider: 'openai', implementerProvider: 'anthropic', gatekeeperProviderOverlap: 'unknown', seatSubstitutions: [] };
    expect(parseReviewerRecord(JSON.stringify(fresh), 'new.json').ok).toBe(true);
  });

  it('the provider key compares by provider, and an unknown kind by its own name', () => {
    expect(providerKey(CODEX_IMPLEMENTER)).toBe(providerKey(CODEX_CLI));
    expect(providerKey('mystery-cli')).toBe('mystery-cli');
  });
});
