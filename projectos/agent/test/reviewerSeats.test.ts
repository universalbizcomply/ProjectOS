/**
 * Contract 10A — reviewer seats. The independent review moves from one seat to the next only when a seat reports a usage limit before
 * it answered anything; a candidate keeps its seat once it has one; limit marks and pins are small state files outside the checkout.
 *
 * Each test drives `runIndependentReview` with fake seat adapters over an in-memory system, the way `sectionedReview.test.ts` does.
 */
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runIndependentReview, type IndependentReviewInput, type IndependentReviewResult } from '../src/loop/independentReview.js';
import { authorisedWorkers, type AuthorisedWorker, type WorkerAdapter, type WorkerOutcome } from '../src/loop/workers.js';
import {
  LIMIT_DEFAULT_MS,
  LIMIT_MAX_MS,
  automaticGatekeeperExcludes,
  canonicalProvider,
  committedGatekeeperDecider,
  expiryFor,
  gatekeeperOverlap,
  gatekeeperProviderOf,
  providerKey,
  readSeatPin,
  resolveReviewerSeats,
  seatIneligibility,
  seatLimit,
  writeLimitMark,
  writeSeatPin,
  type ReviewerSeat,
  type SeatPin,
} from '../src/loop/reviewerSeats.js';
import { parseReviewerRecord } from '../src/loop/session.js';
import { verdictMarker } from '../src/loop/reviewRoles.js';
import type { WorkerBrief } from '../src/loop/brief.js';
import type { ReviewFinding } from '../src/loop/outcome.js';
import { codexCliAdapter, CODEX_CLI } from '../src/loop/adapters/codexCli.js';
import { CLAUDE_CODE_CLI } from '../src/loop/adapters/claudeCodeCli.js';
import { CODEX_IMPLEMENTER } from '../src/loop/adapters/codexImplementer.js';
import { ANTIGRAVITY_CLI } from '../src/loop/adapters/antigravityCli.js';
import { nodeSystem, type ExecResult, type System } from '../src/system.js';
import type { GovernedContext } from '../src/governedContext.js';

const ROOT = 'C:/dev/seatcand';
const HEAD = 'a'.repeat(40);
const SESSION = 'SEAT-FIXTURE-SESSION';
const STATE = '/seat-state';
const NOW = '2026-12-24T01:00:00.000Z';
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
  /** Fail the rename onto the pin's name from this many renames on (the first rename is 1). For the pin-write failure tests. */
  readonly failPinRenameFrom?: number;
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
  // THE CLOCK: moves only when a test advances it (R9). Each seat call and each check reads it at the moment it is needed.
  let nowIso = NOW;
  let pinRenames = 0;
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
    now: () => nowIso,
    readText: (path) => files[path] ?? null,
    writeText: (path, text) => {
      files[path] = text;
    },
    exists: (path) => files[path] !== undefined,
    listDir: (folder) =>
      Object.keys(files)
        .filter((p) => p.startsWith(`${folder}/`) && !p.slice(folder.length + 1).includes('/'))
        .map((p) => p.slice(folder.length + 1)),
    // FAITHFUL TO THE PLATFORM (R1): a path is placed inside the root it is judged against, and nowhere else. The real check also refuses
    // a link on the way, which an in-memory fake does not have; the real file system is tested by the nodeSystem tests below.
    plainFilePlaceWithin: (placeRoot, path) => path.startsWith(`${placeRoot}/`) && !path.slice(placeRoot.length + 1).includes('..'),
    renameFile: (from, to) => {
      const content = files[from];
      if (content === undefined) return false;
      if (to === PIN) {
        pinRenames += 1;
        if (opts.failPinRenameFrom !== undefined && pinRenames >= opts.failPinRenameFrom) return false;
      }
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
  const seatOf = (workerId: string, kind: string, dispatchCall: () => number = () => dispatches.length): ReviewerSeat => {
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
    sys,
    run,
    recordOf,
    seats: { A, B },
    seatOf,
    halts: () => halts,
    /** Move the clock forward (R9). */
    advance(minutes: number) {
      nowIso = new Date(Date.parse(nowIso) + minutes * 60 * 1000).toISOString();
    },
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
    // Each run is its own candidate's first review: a pin made by one run would hold the seat for the next (R6).
    const once = (pick: 'A' | 'B', decider: string) => {
      const w = world();
      return w.recordOf(w.run([pick === 'A' ? w.seats.A() : w.seats.B()], { gatekeeperDecidedBy: decider }));
    };
    expect(once('B', 'ChatGPT').gatekeeperProviderOverlap).toBe(true);
    expect(once('A', 'ChatGPT').gatekeeperProviderOverlap).toBe(false);
    const unknown = once('A', 'Some other decider');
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
    expect(expiryFor(NOW, '2026-12-24T03:00:00.000Z')).toBe('2026-12-24T03:00:00.000Z');
    expect(expiryFor(NOW, '2026-12-27T01:00:00.000Z')).toBe(new Date(Date.parse(NOW) + LIMIT_MAX_MS).toISOString());
    expect(expiryFor(NOW, null)).toBe(new Date(Date.parse(NOW) + LIMIT_DEFAULT_MS).toISOString());
    expect(expiryFor(NOW, '2026-12-23T00:00:00.000Z')).toBe(new Date(Date.parse(NOW) + LIMIT_DEFAULT_MS).toISOString());
    expect(expiryFor(NOW, 'next tuesday, probably')).toBe(new Date(Date.parse(NOW) + LIMIT_DEFAULT_MS).toISOString());
  });

  it('a mark is expired at or after its expiry, and expired when the clock has gone back past its marking', () => {
    const dir = `${STATE}/reviewer-limits`;
    const read = (now: string) => {
      const files = { [MARK('seat-a')]: markOf('seat-a', NOW, '2026-12-24T01:30:00.000Z') };
      const sys = { readText: (p: string) => files[p] ?? null, exists: (p: string) => p in files } as unknown as System;
      return seatLimit(sys, dir, 'seat-a', now).limited;
    };
    expect(read('2026-12-24T01:10:00.000Z')).toBe(true);
    expect(read('2026-12-24T01:30:00.000Z')).toBe(false);
    expect(read('2026-12-24T01:45:00.000Z')).toBe(false);
    expect(read('2026-12-24T00:30:00.000Z')).toBe(false);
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
    const w = world({ files: { [MARK('seat-a')]: JSON.stringify({ schemaVersion: '1', workerId: 'seat-a', markedAt: NOW, expiresAt: '2026-12-24T02:00:00.000Z', reason: 'usage limit reached' }) } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(w.recordOf(r).reviewerWorkerId).toBe('seat-b');
    expect(w.dispatches).toEqual(['seat-b']);
    expect(r.ok && r.log?.some((l) => /reviewer seat passed over: 'seat-a'.*limited until 2026-12-24T02:00:00.000Z/.test(l))).toBe(true);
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
    const mark = (id: string) => JSON.stringify({ schemaVersion: '1', workerId: id, markedAt: NOW, expiresAt: '2026-12-24T02:00:00.000Z', reason: 'usage limit reached' });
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
    w.files[MARK('seat-b')] = JSON.stringify({ schemaVersion: '1', workerId: 'seat-b', markedAt: NOW, expiresAt: '2026-12-24T02:00:00.000Z', reason: 'limit' });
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
    w.files[MARK('seat-a')] = JSON.stringify({ schemaVersion: '1', workerId: 'seat-a', markedAt: NOW, expiresAt: '2026-12-24T02:00:00.000Z', reason: 'limit' });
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
    const sameImplementer = { workerId: 'impl', kind: CLAUDE_CODE_CLI, command: ABS('i'), args: [], timeoutMs: 1000 };
    const w = world();
    const r = w.recordOf(w.run([w.seats.A()], { implementer: sameImplementer }));
    expect(r.providerDistinct).toBe(false);
    // A fresh candidate in a two-seat list: the seat on the implementer's provider is passed over (a new run, so no pin from the first).
    const fresh = world();
    expect(fresh.recordOf(fresh.run([fresh.seats.A(), fresh.seats.B()], { implementer: sameImplementer })).reviewerWorkerId).toBe('seat-b');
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

  // C1a (allow-list): the limit is recognised ONLY for the exact four-frame stream, in order. Each counter-example below is a stream
  // that a deny-list would have passed; each must be read as an ordinary outcome, never as a usage limit.
  const GENUINE = [{ type: 'thread.started', thread_id: 't' }, { type: 'turn.started' }, { type: 'error', message: LIMIT }, limitFrame];
  const notLimited = (...events: unknown[]) => expect(runOf(jsonl(...events))?.kind).not.toBe('usageLimited');
  it('the genuine four frames with a non-zero exit are a usage limit (the exit check still refuses a clean exit only)', () => {
    const w = codexSys(jsonl(...GENUINE));
    const out = codexCliAdapter.review?.({ ...w, exec: (): ExecResult => ({ code: 1, stdout: jsonl(...GENUINE), stderr: '' }) } as unknown as System, codexWorker, brief, 'review it', { nonce: NONCE });
    expect(out?.kind).toBe('usageLimited');
  });
  it('a JSON object line with no type, added to the genuine stream, is not a limit (NOT usageLimited)', () => {
    notLimited(...GENUINE.slice(0, 2), { item: { type: 'agent_message', text: 'REJECT' } }, ...GENUINE.slice(2));
  });
  it('an empty object line is not a limit', () => notLimited({}, ...GENUINE));
  it('an unknown frame type is not a limit', () => notLimited(...GENUINE.slice(0, 1), { type: 'mystery' }, ...GENUINE.slice(1)));
  it('a thread.started with no thread_id is not a limit', () => notLimited({ type: 'thread.started' }, ...GENUINE.slice(1)));
  it('a thread.started with an empty thread_id is not a limit', () => notLimited({ type: 'thread.started', thread_id: '' }, ...GENUINE.slice(1)));
  it('a non-limit error with the limit turn.failed is not a limit', () => notLimited(GENUINE[0], GENUINE[1], { type: 'error', message: 'boom' }, limitFrame));
  it('two turn.failed frames carrying the limit are not a limit', () => notLimited(...GENUINE, limitFrame));
  it('two error frames carrying the limit are not a limit', () => notLimited(GENUINE[0], GENUINE[1], GENUINE[2], GENUINE[2], limitFrame));
  it('two thread.started frames are not a limit', () => notLimited(GENUINE[0], GENUINE[0], GENUINE[1], GENUINE[2], limitFrame));
  it('two turn.started frames are not a limit', () => notLimited(GENUINE[0], GENUINE[1], GENUINE[1], GENUINE[2], limitFrame));
  it('frames out of order are not a limit: turn.started before thread.started', () => notLimited(GENUINE[1], GENUINE[0], GENUINE[2], limitFrame));
  it('frames out of order are not a limit: turn.failed before the error', () => notLimited(GENUINE[0], GENUINE[1], limitFrame, GENUINE[2]));
  it('a missing error frame is not a limit', () => notLimited(GENUINE[0], GENUINE[1], limitFrame));
  it('a missing turn.started frame is not a limit', () => notLimited(GENUINE[0], GENUINE[2], limitFrame));
  it('an error frame with no string message is not a limit', () => notLimited(GENUINE[0], GENUINE[1], { type: 'error' }, limitFrame));
  it('a turn.failed with no error object is not a limit', () => notLimited(...GENUINE.slice(0, 3), { type: 'turn.failed' }));
  it('an item.updated frame in the stream is not a limit', () => notLimited(...GENUINE.slice(0, 2), { type: 'item.updated', item: { id: 'x', type: 'agent_message' } }, ...GENUINE.slice(2)));
  it('a turn.completed frame in the stream is not a limit', () => notLimited(...GENUINE.slice(0, 2), { type: 'turn.completed' }, ...GENUINE.slice(2)));
  it('a malformed line in the stream is not a limit', () => {
    notLimited(...GENUINE.slice(0, 2));
    expect(runOf(jsonl(...GENUINE.slice(0, 2)) + '{not json\n' + jsonl(...GENUINE.slice(2)))?.kind).not.toBe('usageLimited');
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
    const text = 'You\u2019ve hit your usage limit. Try again later.';
    const out = runOf(jsonl({ type: 'thread.started', thread_id: 't' }, { type: 'turn.started' }, { type: 'error', message: text }, { type: 'turn.failed', error: { message: text } }));
    expect(out?.kind).toBe('usageLimited');
    if (out?.kind === 'usageLimited') expect(out.resetAt).toBeNull();
  });

  it('a usage-limit text with an apostrophe written as a plain quote is classified too', () => {
    const text = "You've hit your usage limit.";
    const out = runOf(jsonl({ type: 'thread.started', thread_id: 't' }, { type: 'turn.started' }, { type: 'error', message: text }, { type: 'turn.failed', error: { message: text } }));
    expect(out?.kind).toBe('usageLimited');
  });

  it('a failure reading only "usage limit reached" is not the usage-limit text: it is refused, not limited', () => {
    const out = runOf(jsonl({ type: 'thread.started', thread_id: 't' }, { type: 'turn.failed', error: { message: 'usage limit reached' } }));
    expect(out?.kind).toBe('refused');
  });
});

// C1b: one canonical timestamp form for marks and pins: `new Date(Date.parse(t)).toISOString() === t`. An impossible date is not
// the date it rolls into, so it is malformed, and so is any time without its milliseconds.
describe('contract 10A — canonical timestamps (C1b)', () => {
  const dir = `${STATE}/reviewer-limits`;
  const markFiles = (markedAt: string, expiresAt: string) => ({
    [MARK('seat-a')]: JSON.stringify({ schemaVersion: '1', workerId: 'seat-a', markedAt, expiresAt, reason: 'usage limit reached' }),
  });
  const seatAt = (files: Record<string, string>, now: string) => {
    const sys = { readText: (p: string) => files[p] ?? null, exists: (p: string) => p in files } as unknown as System;
    return seatLimit(sys, dir, 'seat-a', now);
  };

  it('an impossible date in a mark is malformed: the seat is AVAILABLE, with the loud warning (not limited to March)', () => {
    const r = seatAt(markFiles('2026-02-30T10:00:00.000Z', '2026-02-30T11:00:00.000Z'), '2026-03-02T10:30:00.000Z');
    expect(r.limited).toBe(false);
    expect(r.limited === false ? r.warning : undefined).toMatch(/does not hold what a mark holds/);
  });

  it('a mark time with no milliseconds is not canonical, so the mark is malformed and the seat is available', () => {
    const r = seatAt(markFiles('2026-12-24T01:00:00Z', '2026-12-24T01:30:00Z'), '2026-12-24T01:10:00.000Z');
    expect(r.limited).toBe(false);
    expect(r.limited === false ? r.warning : undefined).toMatch(/does not hold what a mark holds/);
  });

  it('an impossible date in a pin selectedAt is malformed: the review stops for the owner, and no seat is asked', () => {
    const w = world({ files: { [PIN]: JSON.stringify(pinOf(SESSION, 'seat-a', { selectedAt: '2026-02-30T10:00:00.000Z' })) } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    expect(w.dispatches).toEqual([]);
  });

  it('an impossible date in a skip time of a pin is malformed: the review stops for the owner', () => {
    const skips = [{ workerId: 'seat-b', reason: 'limited', at: '2026-02-30T10:00:00.000Z' }];
    const w = world({ files: { [PIN]: JSON.stringify(pinOf(SESSION, 'seat-a', { skips })) } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    expect(w.dispatches).toEqual([]);
  });

  it('a pin time with no milliseconds is not canonical, so the review stops for the owner', () => {
    const w = world({ files: { [PIN]: JSON.stringify(pinOf(SESSION, 'seat-a', { selectedAt: '2026-12-24T01:00:00Z' })) } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    expect(w.dispatches).toEqual([]);
  });
});

// C2 (DR-01): seat identity comes ONLY from the pin in ProjectOS's state folder. The checkout is untrusted: a reviewer record or a kept
// section in it can make a review more restrictive (an earlier review, on the primary seat, with no substitution), never choose a seat.
describe('contract 10A — no seat identity from the checkout (C2, DR-01)', () => {
  const RECORD = `${ROOT}/.projectops/execution/${SESSION}.reviewer.json`;
  // The candidate's own digests and brief hash, taken from a probe run that is not part of any test below.
  const probe = () => {
    const p = world();
    p.recordOf(p.run([p.seats.A(), p.seats.B()]));
    return (fileText(p, PIN) as { rounds: { candidateDigest: string; baseHead: string; briefSha256: string }[] }).rounds[0] as {
      candidateDigest: string;
      baseHead: string;
      briefSha256: string;
    };
  };
  const fabricatedRecord = (round: { candidateDigest: string; baseHead: string }) =>
    JSON.stringify({ schemaVersion: '1', sessionId: SESSION, candidateDigest: round.candidateDigest, baseHead: round.baseHead, reviewerWorkerId: 'seat-b' });

  it('DR-01: a fabricated checkout reviewer record naming seat B does not choose B: the primary A is dispatched, B never, and the round forbids substitution', () => {
    const round = probe();
    const w = world({ files: { [RECORD]: fabricatedRecord(round) } });
    const r = w.recordOf(w.run([w.seats.A(), w.seats.B()]));
    expect(w.dispatches).toEqual(['seat-a']);
    expect(r.reviewerWorkerId).toBe('seat-a');
    expect(fileText(w, PIN)).toMatchObject({ rounds: [{ workerId: 'seat-a', noSubstitution: true }] });
  });

  it('DR-01: the same record, and a genuine usage limit from the primary: the review stops, and B is never asked', () => {
    const round = probe();
    const w = world({ files: { [RECORD]: fabricatedRecord(round) }, replies: { 'seat-a': () => limit('usage limit reached') } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    expect(w.dispatches).toEqual(['seat-a']);
  });

  it('DR-01: kept-section evidence in the checkout names no seat either: the primary is used, and the round forbids substitution', () => {
    const w = world({ files: { [`${KEPT}/${SESSION}/anything.json`]: '{"binding":"[]","reviewerWorkerId":"seat-b"}' }, keptSections: true });
    w.run([w.seats.A(), w.seats.B()], { keptSections: { dir: KEPT } });
    expect(w.dispatches[0]).toBe('seat-a');
    expect(w.dispatches).not.toContain('seat-b');
    expect(fileText(w, PIN)).toMatchObject({ rounds: [{ workerId: 'seat-a', noSubstitution: true }] });
  });

  it('C2d: an established pin naming seat B stays on B with two seats, and with a list that no longer names B the review stops: A is never chosen', () => {
    const round = probe();
    const pinned = JSON.stringify({ schemaVersion: '1', sessionId: SESSION, rounds: [{ ...round, workerId: 'seat-b', selectedAt: NOW, previousWorkerId: null, answered: false, dispatches: 0, pending: false, skips: [], moves: [] }] });
    const two = world({ files: { [PIN]: pinned } });
    two.run([two.seats.A(), two.seats.B()]);
    expect(two.dispatches[0]).toBe('seat-b');
    const one = world({ files: { [PIN]: pinned } });
    const r = one.run([one.seats.A()]);
    expect(r.ok).toBe(false);
    expect(one.dispatches).toEqual([]);
  });

  it('C2c: a state folder that is provided but unusable (inside the checkout) stops a single seat too: nothing is dispatched', () => {
    const w = world();
    const r = w.run([w.seats.A()], { seatStateDir: `${ROOT}/state` });
    expect(r.ok).toBe(false);
    expect(w.dispatches).toEqual([]);
  });

  it('C2c: no state folder at all (the platform gives none) and a single seat: the review runs as it did before pins', () => {
    const w = world();
    const r = w.recordOf(w.run([w.seats.A()], { seatStateDir: null }));
    expect(r.reviewerWorkerId).toBe('seat-a');
    expect(w.dispatches).toEqual(['seat-a']);
  });

  it('C2c: a pin write that fails for a single seat stops the review, and nothing falls back to the legacy path', () => {
    const w = world({ failPinRenameFrom: 1 });
    const r = w.run([w.seats.A()]);
    expect(r.ok).toBe(false);
  });
});

// C3 (R11, DR-02): one selection routine. Its notes and warnings reach the run log on every path, including a stop.
describe('contract 10A — one selection routine, and its log on every path (C3, R11, DR-02)', () => {
  it('R11: a seat passed over as limited and recorded in the pin is logged again when a resumed pass stops on the pinned seat', () => {
    const w = world({ files: { [MARK('seat-a')]: markJson('seat-a', '2026-12-24T02:00:00.000Z') }, replies: { 'seat-b': () => limit('b limit') } });
    const first = w.run([w.seats.A(), w.seats.B()]);
    expect(first.ok).toBe(false);
    expect(w.dispatches).toEqual(['seat-b']);
    const second = w.run([w.seats.A(), w.seats.B()]);
    expect(second.ok).toBe(false);
    expect(w.dispatches).toEqual(['seat-b']);
    expect(second.log?.join('\n') ?? '').toMatch(/passed over[^\n]*'seat-a'/);
  });

  it('DR-02: a seat whose mark is corrupt is not silently passed over: A is limited, B is dispatched, and the log carries the corruption warning', () => {
    const w = world({ files: { [MARK('seat-b')]: '{not json' }, replies: { 'seat-a': () => limit('a limit') } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(true);
    expect(w.dispatches).toEqual(['seat-a', 'seat-b']);
    expect(r.log?.join('\n') ?? '').toMatch(/is not valid JSON/);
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

// ---------------------------------------------------------------------------------------------------------------------------------
// Review fixes R1 to R13 (contract 10A, the second review). Each item has behaviour tests on the same fake world as above, and on the
// real file system for R1.
// ---------------------------------------------------------------------------------------------------------------------------------

const MARKS = `${STATE}/reviewer-limits`;
const BIG_SIZES = { [`${DIR}/old-a.json`]: 10 * KB, [`${DIR}/old-b.json`]: 20 * KB, 'src/a.ts': 90 * KB, 'src/b.ts': 120 * KB, 'src/c.ts': 60 * KB };
const pinOf = (sessionId: string, workerId: string, extra: Partial<SeatPin['rounds'][number]> = {}): SeatPin => ({
  schemaVersion: '1',
  sessionId,
  rounds: [
    { candidateDigest: 'd'.repeat(40), baseHead: 'h'.repeat(40), briefSha256: 'b'.repeat(64), workerId, selectedAt: NOW, previousWorkerId: null, answered: false, dispatches: 0, pending: false, skips: [], moves: [], ...extra },
  ],
});
const markJson = (workerId: string, expiresAt: string) => JSON.stringify({ schemaVersion: '1', workerId, markedAt: NOW, expiresAt, reason: 'r' });

describe('R1 — the pin and the limit marks on the real file system (nodeSystem)', () => {
  const scratch = () => {
    const base = mkdtempSync(join(tmpdir(), 'c10a-r1-'));
    return { checkout: join(base, 'checkout').replace(/\\/g, '/'), state: join(base, 'state').replace(/\\/g, '/'), done: () => rmSync(base, { recursive: true, force: true }) };
  };

  it('a pin is created exclusively, replaced atomically and read back, with the real placement check inside the state folder', () => {
    const d = scratch();
    try {
      const dir = `${d.state}/reviewer-seats`;
      expect(writeSeatPin(nodeSystem, d.checkout, dir, pinOf('S1', 'seat-a'), true)).toBe(true);
      expect(readSeatPin(nodeSystem, dir, 'S1')).toMatchObject({ kind: 'ok', pin: { rounds: [{ workerId: 'seat-a' }] } });
      expect(writeSeatPin(nodeSystem, d.checkout, dir, pinOf('S1', 'seat-a', { answered: true }), false)).toBe(true);
      expect(readSeatPin(nodeSystem, dir, 'S1')).toMatchObject({ kind: 'ok', pin: { rounds: [{ answered: true }] } });
      expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
    } finally {
      d.done();
    }
  });

  it('a limit mark is written and read back on the real file system, and a later mark replaces it', () => {
    const d = scratch();
    try {
      const dir = `${d.state}/reviewer-limits`;
      const mark = { schemaVersion: '1' as const, workerId: 'seat-a', markedAt: NOW, expiresAt: '2026-12-24T02:00:00.000Z', reason: 'usage limit reached' };
      expect(writeLimitMark(nodeSystem, d.checkout, dir, mark)).toBe(true);
      expect(seatLimit(nodeSystem, dir, 'seat-a', '2026-12-24T01:30:00.000Z')).toMatchObject({ limited: true, until: '2026-12-24T02:00:00.000Z' });
      expect(writeLimitMark(nodeSystem, d.checkout, dir, { ...mark, expiresAt: '2026-12-24T03:00:00.000Z' })).toBe(true);
      expect(seatLimit(nodeSystem, dir, 'seat-a', '2026-12-24T01:30:00.000Z')).toMatchObject({ limited: true, until: '2026-12-24T03:00:00.000Z' });
    } finally {
      d.done();
    }
  });

  it('a failed rename removes its temporary file and leaves the pin as it was', () => {
    const d = scratch();
    try {
      const dir = `${d.state}/reviewer-seats`;
      expect(writeSeatPin(nodeSystem, d.checkout, dir, pinOf('S2', 'seat-a'), true)).toBe(true);
      const failing: System = { ...nodeSystem, renameFile: () => false };
      expect(writeSeatPin(failing, d.checkout, dir, pinOf('S2', 'seat-b'), false)).toBe(false);
      expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
      expect(readSeatPin(nodeSystem, dir, 'S2')).toMatchObject({ kind: 'ok', pin: { rounds: [{ workerId: 'seat-a' }] } });
    } finally {
      d.done();
    }
  });

  it('a state folder inside the checkout is refused by the real system: nothing is written there', () => {
    const d = scratch();
    try {
      expect(writeSeatPin(nodeSystem, d.checkout, `${d.checkout}/state`, pinOf('S3', 'seat-a'), true)).toBe(false);
      expect(writeLimitMark(nodeSystem, d.checkout, `${d.checkout}/state`, { schemaVersion: '1', workerId: 'seat-a', markedAt: NOW, expiresAt: '2026-12-24T02:00:00.000Z', reason: 'r' })).toBe(false);
    } finally {
      d.done();
    }
  });

  it('the fake System places a path inside the folder it is judged against, and refuses one outside it, as the platform does', () => {
    const w = world();
    expect(w.sys.plainFilePlaceWithin?.(STATE, `${STATE}/reviewer-seats/x.json`)).toBe(true);
    expect(w.sys.plainFilePlaceWithin?.(ROOT, MARK('seat-a'))).toBe(false);
  });
});

describe('R2 — "answered" is recorded before anything can move', () => {
  it('a refusal that says an answer existed is an answer: the pin records it, and a later limit does not move the review', () => {
    let mode: 'answer' | 'limit' = 'answer';
    const w = world({ replies: { 'seat-a': () => (mode === 'answer' ? { kind: 'refused', detail: 'a verdict, then a time-out', answered: true } : limit()) } });
    const first = w.run([w.seats.A(), w.seats.B()]);
    expect(first.ok).toBe(false);
    expect(fileText(w, PIN)).toMatchObject({ rounds: [{ workerId: 'seat-a', answered: true, pending: false, dispatches: 1 }] });
    mode = 'limit';
    const later = w.run([w.seats.A(), w.seats.B()]);
    expect(later.ok).toBe(false);
    expect(w.dispatches).toEqual(['seat-a', 'seat-a']);
    expect(later.ok ? '' : later.problems.join(' ')).toMatch(/after it had answered this candidate/);
  });

  it('the dispatch is written in flight, on disk, BEFORE the seat is asked', () => {
    let w!: ReturnType<typeof world>;
    let pinAtDispatch: unknown = null;
    w = world({
      replies: {
        'seat-a': (c) => {
          pinAtDispatch = JSON.parse(w.files[PIN] as string);
          return say(c.instruction);
        },
      },
    });
    w.recordOf(w.run([w.seats.A(), w.seats.B()]));
    expect(pinAtDispatch).toMatchObject({ rounds: [{ workerId: 'seat-a', dispatches: 1, pending: true, answered: false }] });
    expect(fileText(w, PIN)).toMatchObject({ rounds: [{ dispatches: 1, pending: false, answered: true }] });
  });

  it('a pin write that fails after an answer stops the review: the answer is not credited, and no other seat is asked', () => {
    const w = world({ failPinRenameFrom: 1, replies: { 'seat-a': (c) => say(c.instruction) } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.problems.join(' ')).toMatch(/could not record that this reviewer answered/);
      expect(r.retryable).toBeUndefined();
    }
    expect(w.dispatches).toEqual(['seat-a']);
  });

  it('a pin write that fails when a limit would move the review stops it: the seat is marked and no other seat is asked', () => {
    const w = world({ failPinRenameFrom: 1, replies: { 'seat-a': () => limit() } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(' ')).toMatch(/could not be written to move the review/);
    expect(w.dispatches).toEqual(['seat-a']);
    expect(fileText(w, MARK('seat-a'))).toMatchObject({ workerId: 'seat-a' });
  });

  it('a dispatch in flight at the start of a later pass counts as possibly answered: a limit on it does not move the review', () => {
    const probe = world();
    probe.recordOf(probe.run([probe.seats.A(), probe.seats.B()]));
    const round = (fileText(probe, PIN) as SeatPin).rounds[0] as SeatPin['rounds'][number];
    // The state a process that died between a dispatch and its outcome would leave: seat-a, one dispatch, still pending.
    const seeded = JSON.stringify({ schemaVersion: '1', sessionId: SESSION, rounds: [{ ...round, answered: false, dispatches: 1, pending: true }] });
    const w = world({ files: { [PIN]: seeded }, replies: { 'seat-a': () => limit() } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    expect(w.dispatches).toEqual(['seat-a']);
    expect(r.ok ? '' : r.problems.join(' ')).toMatch(/after it had answered this candidate/);
  });

  it('the same in-flight pin, answered by its own seat on the next pass, is credited to that seat and not moved', () => {
    const probe = world();
    probe.recordOf(probe.run([probe.seats.A(), probe.seats.B()]));
    const round = (fileText(probe, PIN) as SeatPin).rounds[0] as SeatPin['rounds'][number];
    const seeded = JSON.stringify({ schemaVersion: '1', sessionId: SESSION, rounds: [{ ...round, answered: false, dispatches: 1, pending: true }] });
    const w = world({ files: { [PIN]: seeded } });
    const record = w.recordOf(w.run([w.seats.A(), w.seats.B()]));
    expect(record.reviewerWorkerId).toBe('seat-a');
    expect(w.dispatches).toEqual(['seat-a']);
  });
});

describe('R3 — no substitution on the repeat of a dispatch', () => {
  it('single session: a time-out, then a usage limit on the repeat, marks the seat and stops; no second seat is asked', () => {
    let asked = 0;
    const w = world({ replies: { 'seat-a': () => ((asked += 1) === 1 ? { kind: 'timedOut', afterMs: 1000, stdout: '', stderr: '' } : limit('usage limit reached')) } });
    const first = w.run([w.seats.A(), w.seats.B()]);
    if (first.ok || first.retryable !== true) throw new Error('the first dispatch should be retryable');
    const repeat = w.run([w.seats.A(), w.seats.B()], { expectedCandidateDigest: first.candidateDigest as string, expectedAssignedDigest: first.assignedDigest as string });
    expect(repeat.ok).toBe(false);
    expect(w.dispatches).toEqual(['seat-a', 'seat-a']);
    expect(fileText(w, MARK('seat-a'))).toMatchObject({ workerId: 'seat-a' });
    expect(repeat.ok ? '' : repeat.problems.join(' ')).toMatch(/not its first; the review is not moved/);
    expect(repeat).not.toHaveProperty('usageLimited');
  });

  it('sectioned: a time-out, then a usage limit on the second attempt of the same section, stops on that seat; no second seat is asked', () => {
    let asked = 0;
    const w = world({
      sizes: BIG_SIZES,
      replies: { 'seat-a': () => ((asked += 1) === 1 ? { kind: 'timedOut', afterMs: 1000, stdout: '', stderr: '' } : limit()) },
    });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    expect(w.dispatches).toEqual(['seat-a', 'seat-a']);
    expect(fileText(w, MARK('seat-a'))).toMatchObject({ workerId: 'seat-a' });
    expect(r.ok ? '' : r.problems.join(' ')).toMatch(/not its first; the review is not moved/);
  });
});

describe('R4 — a candidate that drifted is never moved on', () => {
  it('a file that changes during the platform-stop check, between a limit and the substitute, stops the review: no dispatch to the second seat', () => {
    let w!: ReturnType<typeof world>;
    w = world({
      replies: { 'seat-a': () => limit() },
      halt: () => {
        w.edit('src/a.ts', body(12 * KB));
        return null;
      },
    });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(' ')).toMatch(/candidate changed/);
    expect(w.dispatches).toEqual(['seat-a']);
    expect(fileText(w, PIN)).toMatchObject({ rounds: [{ workerId: 'seat-a', moves: [] }] });
  });

  it('a change to the candidate made by the limited seat itself also stops the review: nothing is moved on drifted bytes', () => {
    let w!: ReturnType<typeof world>;
    w = world({
      replies: {
        'seat-a': () => {
          w.edit('src/a.ts', body(12 * KB));
          return limit();
        },
      },
    });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    expect(w.dispatches).toEqual(['seat-a']);
  });
});

describe('R5 — a limit is classified only on a clean, whole stream', () => {
  const thread = { type: 'thread.started', thread_id: 't' };
  const limitText = 'You\u2019ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at Mar 3rd, 2027 9:15 PM.';
  const limitFrame = { type: 'turn.failed', error: { message: limitText } };
  const lines = (...events: unknown[]) => events.map((e) => JSON.stringify(e)).join('\n') + '\n';
  const codexSys = (stdout: string, code: number): System =>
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
      exec: (): ExecResult => ({ code, stdout, stderr: '' }),
    }) as unknown as System;
  const runWith = (stdout: string, code = 0) =>
    codexCliAdapter.review?.(
      codexSys(stdout, code),
      { workerId: 'codex', kind: CODEX_CLI, command: ABS('codex'), args: [], timeoutMs: 1000 },
      { repository: { root: ROOT, head: HEAD }, records: { briefPath: `${ROOT}/x.json` } } as unknown as WorkerBrief,
      'review it',
      { nonce: NONCE },
    );

  it('a stream with only item.updated frames before the limit is not a limit', () => {
    const out = runWith(lines(thread, { type: 'item.updated', item: { id: 'm', type: 'agent_message', text: 'working' } }, limitFrame));
    expect(out?.kind).not.toBe('usageLimited');
  });

  it('a stream with only an item.started frame before the limit is not a limit', () => {
    const out = runWith(lines(thread, { type: 'item.started', item: { id: 'c', type: 'command_execution', command: 'ls', status: 'in_progress' } }, limitFrame));
    expect(out?.kind).not.toBe('usageLimited');
  });

  it('a malformed or truncated line anywhere in the stream makes the limit an ordinary failure', () => {
    const out = runWith(lines(thread, limitFrame) + '{"type":"item.comp\n');
    expect(out?.kind).toBe('refused');
  });

  it('the genuine four-line stream with a NON-ZERO exit code is a usage limit, with the reset time parsed', () => {
    const out = runWith(lines(thread, { type: 'turn.started' }, { type: 'error', message: limitText }, limitFrame), 1);
    expect(out?.kind).toBe('usageLimited');
    if (out?.kind === 'usageLimited') expect(out.resetAt).toBe(new Date(2027, 2, 3, 21, 15).toISOString());
  });

  it('a limit frame followed by turn.completed, with no item at all, is not a limit', () => {
    const out = runWith(lines(thread, limitFrame, { type: 'turn.completed' }));
    expect(out?.kind).not.toBe('usageLimited');
  });

  it('a Codex run whose stream holds the answer twice is superseded: refused, and reported as answered', () => {
    const verdict = `${verdictMarker(NONCE)}${JSON.stringify({ verdict: 'APPROVE', reviews: [REVIEW], findings: [] })}`;
    const out = runWith(
      lines(thread, { type: 'item.completed', item: { id: 'a', type: 'agent_message', text: verdict } }, { type: 'item.completed', item: { id: 'b', type: 'agent_message', text: verdict } }, { type: 'turn.completed' }),
    );
    expect(out?.kind).toBe('refused');
    if (out?.kind === 'refused') expect(out.answered).toBe(true);
  });
});

describe('R6 — the pin is read first, always, and a single seat keeps one too', () => {
  it('a single seat with a usable state folder writes a pin, so a later list cannot be the first word on the candidate', () => {
    const w = world();
    w.recordOf(w.run([w.seats.A()]));
    expect(fileText(w, PIN)).toMatchObject({ rounds: [{ workerId: 'seat-a' }] });
  });

  it('a candidate answered by seat-a in a two-seat list cannot be reviewed by seat-b through a one-seat list', () => {
    const w = world();
    w.recordOf(w.run([w.seats.A(), w.seats.B()]));
    const r = w.run([w.seats.B()]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(' ')).toMatch(/'seat-a' .*no longer a configured reviewer/);
    expect(w.dispatches).toEqual(['seat-a']);
  });

  it('a single-seat review that became a two-seat list stays with its first seat', () => {
    const w = world();
    expect(w.recordOf(w.run([w.seats.A()])).reviewerWorkerId).toBe('seat-a');
    const r = w.recordOf(w.run([w.seats.B(), w.seats.A()]));
    expect(r.reviewerWorkerId).toBe('seat-a');
    expect(w.dispatches).toEqual(['seat-a', 'seat-a']);
  });

  it('C2b: with the pin gone, the checkout record of an earlier review holds the review to the primary seat: a limit on it stops, with no substitution', () => {
    let mode: 'say' | 'limit' = 'say';
    const w = world({ replies: { 'seat-a': (c) => (mode === 'say' ? say(c.instruction) : limit()) } });
    w.recordOf(w.run([w.seats.A(), w.seats.B()]));
    delete w.files[PIN];
    mode = 'limit';
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    expect(w.dispatches).toEqual(['seat-a', 'seat-a']);
    expect(r.ok ? '' : r.problems.join(' ')).toMatch(/held to its primary seat/);
    expect(fileText(w, PIN)).toMatchObject({ rounds: [{ workerId: 'seat-a', noSubstitution: true }] });
  });

  it('without a usable state folder a single seat still reviews, and the log says that no pin could be kept', () => {
    const w = world();
    const r = w.recordOf(w.run([w.seats.A()], { seatStateDir: null }));
    expect(r.reviewerWorkerId).toBe('seat-a');
    expect(Object.keys(w.files).filter((k) => k.includes('reviewer-seats'))).toEqual([]);
  });
});

describe('R7 — an unknown provider fails closed in a list longer than one', () => {
  it('an implementer kind outside the closed table makes a seat ineligible in a list longer than one, and not in a single seat', () => {
    const w = world();
    const mystery = { workerId: 'impl', kind: 'mystery-cli', command: ABS('m'), args: [], timeoutMs: 1000 };
    expect(seatIneligibility(w.seats.A(), mystery, true)).toMatch(/closed provider table/);
    expect(seatIneligibility(w.seats.A(), mystery, false) ?? '').not.toMatch(/closed provider table/);
  });

  it('a seat whose kind is outside the table is ineligible in a list longer than one', () => {
    const w = world();
    const odd = w.seatOf('seat-odd', 'mystery-cli');
    const implementer = { workerId: 'impl', kind: ANTIGRAVITY_CLI, command: ABS('i'), args: [], timeoutMs: 1000 };
    expect(seatIneligibility(odd, implementer, true)).toMatch(/closed provider table/);
  });

  it('a review with an unknown implementer kind in a two-seat list is refused, and no seat is asked', () => {
    const w = world();
    const r = w.run([w.seats.A(), w.seats.B()], { implementer: { workerId: 'impl', kind: 'mystery-cli', command: ABS('m'), args: [], timeoutMs: 1000 } });
    expect(r.ok).toBe(false);
    expect(w.dispatches).toEqual([]);
  });
});

describe('R8 — malformed state is judged semantically', () => {
  const markCase = (mark: Record<string, unknown>) => {
    const w = world({ files: { [MARK('seat-a')]: JSON.stringify({ schemaVersion: '1', workerId: 'seat-a', reason: 'usage limit reached', ...mark }) } });
    return seatLimit(w.sys, MARKS, 'seat-a', NOW);
  };

  it('a mark that lasts more than a day, ends before or when it began, or holds a time that is not ISO is malformed: the seat is available, with the warning', () => {
    const cases: Record<string, unknown>[] = [
      { markedAt: NOW, expiresAt: '2026-12-26T01:00:00.000Z' },
      { markedAt: NOW, expiresAt: '2026-12-24T00:00:00.000Z' },
      { markedAt: NOW, expiresAt: NOW },
      { markedAt: '2026/12/24 01:00', expiresAt: '2026-12-24T02:00:00.000Z' },
      { markedAt: NOW, expiresAt: 'tomorrow' },
    ];
    for (const c of cases) {
      const r = markCase(c);
      expect(r.limited).toBe(false);
      expect(r.limited ? '' : r.warning).toMatch(/does not hold what a mark holds/);
    }
  });

  it('a well-formed mark still limits the seat', () => {
    expect(markCase({ markedAt: NOW, expiresAt: '2026-12-24T02:00:00.000Z' })).toMatchObject({ limited: true });
  });

  it('an expiry is never made from a clock that is not a time', () => {
    expect(expiryFor('not a time', null)).toBeNull();
    expect(expiryFor(NOW, null)).toBe(new Date(Date.parse(NOW) + LIMIT_DEFAULT_MS).toISOString());
  });

  it('a pin with the right shape and no rounds is malformed: the review stops for the owner, and nothing is asked', () => {
    const w = world({ files: { [PIN]: JSON.stringify({ schemaVersion: '1', sessionId: SESSION, rounds: [] }) } });
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(' ')).toMatch(/cannot be used/);
    expect(w.dispatches).toEqual([]);
  });

  it('a pin whose move element is not a whole element is malformed', () => {
    const round = pinOf(SESSION, 'seat-a').rounds[0] as SeatPin['rounds'][number];
    const bad = JSON.stringify({ schemaVersion: '1', sessionId: SESSION, rounds: [{ ...round, moves: [{ from: 1 }] }] });
    const w = world({ files: { [PIN]: bad } });
    expect(readSeatPin(w.sys, `${STATE}/reviewer-seats`, SESSION)).toMatchObject({ kind: 'bad' });
  });
});

describe('R9 — the clock is read when it is needed', () => {
  it('a limit observed ninety minutes into a sectioned review is marked from that moment, and lasts an hour', () => {
    let first = true;
    const w = world({
      sizes: BIG_SIZES,
      replies: {
        'seat-a': (c) => {
          if (first) {
            first = false;
            w.advance(90);
            return limit();
          }
          return say(c.instruction);
        },
      },
    });
    const r = w.recordOf(w.run([w.seats.A(), w.seats.B()]));
    expect(r.reviewerWorkerId).toBe('seat-b');
    expect(fileText(w, MARK('seat-a'))).toMatchObject({ markedAt: '2026-12-24T02:30:00.000Z', expiresAt: '2026-12-24T03:30:00.000Z' });
    expect(seatLimit(w.sys, MARKS, 'seat-a', '2026-12-24T03:29:00.000Z').limited).toBe(true);
    expect(seatLimit(w.sys, MARKS, 'seat-a', '2026-12-24T03:31:00.000Z').limited).toBe(false);
  });
});

describe('R10 — the gatekeeper decider comes from the committed config', () => {
  const fakeConfig = (committed: unknown | null, working: unknown | null): System =>
    ({
      readText: (path: string) => (path.endsWith('.projectops/gatekeeper.json') && working !== null ? JSON.stringify(working) : null),
      exec: (_cmd: string, args: readonly string[]): ExecResult =>
        args.join(' ').includes('show HEAD:./.projectops/gatekeeper.json') && committed !== null
          ? { code: 0, stdout: JSON.stringify(committed), stderr: '' }
          : { code: 128, stdout: '', stderr: 'no such file' },
    }) as unknown as System;

  it('the decider is read from the committed file', () => {
    const r = committedGatekeeperDecider(fakeConfig({ transport: { decidedBy: 'ChatGPT' } }, { transport: { decidedBy: 'ChatGPT' } }), ROOT);
    expect(r).toEqual({ decidedBy: 'ChatGPT', note: null });
  });

  it('a working copy that disagrees with the committed file leaves the decider unknown, and says so', () => {
    const r = committedGatekeeperDecider(fakeConfig({ transport: { decidedBy: 'ChatGPT' } }, { transport: { decidedBy: 'Someone else' } }), ROOT);
    expect(r.decidedBy).toBeNull();
    expect(r.note).toMatch(/differs between the working copy/);
  });

  it('an uncommitted gatekeeper file is not trusted: the decider is unknown', () => {
    const r = committedGatekeeperDecider(fakeConfig(null, { transport: { decidedBy: 'ChatGPT' } }), ROOT);
    expect(r.decidedBy).toBeNull();
    expect(r.note).not.toBeNull();
  });

  it('a configuration with enabled:false and the ChatGPT decider still records an overlap with a Codex reviewer', () => {
    const r = committedGatekeeperDecider(fakeConfig({ enabled: false, transport: { decidedBy: 'ChatGPT' } }, { enabled: false, transport: { decidedBy: 'ChatGPT' } }), ROOT);
    expect(gatekeeperOverlap(canonicalProvider(CODEX_CLI), gatekeeperProviderOf(r.decidedBy))).toBe(true);
  });
});

describe('R11 — the skips and the substitutions are recorded and logged apart (O8)', () => {
  it('a seat passed over because it is already limited is recorded in the round, apart from the moves, and the record names it', () => {
    const w = world({ files: { [MARK('seat-a')]: markJson('seat-a', '2026-12-24T02:00:00.000Z') } });
    const record = w.recordOf(w.run([w.seats.A(), w.seats.B()]));
    expect(record.seatSkips).toEqual([expect.objectContaining({ workerId: 'seat-a', reason: expect.stringMatching(/limited until 2026-12-24T02:00:00.000Z/) })]);
    expect(record.seatSubstitutions).toBeUndefined();
  });

  it('a resumed pass logs the skips again, and a correction round whose seat differs logs the change explicitly', () => {
    const w = world({ replies: { 'seat-a': (c) => say(c.instruction, { verdict: 'REJECT', findings: [finding('F1', 'HIGH')] }) } });
    w.files[MARK('seat-a')] = markJson('seat-a', '2026-12-24T02:00:00.000Z');
    const first = w.recordOf(w.run([w.seats.A(), w.seats.B()]));
    expect(first.reviewerWorkerId).toBe('seat-b');
    const resumed = w.run([w.seats.A(), w.seats.B()]);
    expect(resumed.log?.some((l) => /recorded when this candidate's seat was chosen\): 'seat-a'/.test(l))).toBe(true);
    delete w.files[MARK('seat-a')];
    w.edit('src/a.ts', body(12 * KB));
    const corrected = w.run([w.seats.A(), w.seats.B()]);
    expect(corrected.log?.some((l) => /correction round on new bytes: its seat is 'seat-a'/.test(l))).toBe(true);
  });

  it('a limit after an answer is logged as after it had answered, not before', () => {
    let limiting = false;
    const w = world({
      sizes: BIG_SIZES,
      replies: { 'seat-a': (c) => (limiting && c.section === 'files-1' ? limit() : say(c.instruction)) },
    });
    limiting = true;
    const r = w.run([w.seats.A(), w.seats.B()]);
    expect(r.ok).toBe(false);
    expect(r.log?.some((l) => /reports a usage limit after it had answered this candidate/.test(l))).toBe(true);
    expect(r.log?.some((l) => /reports a usage limit before it answered/.test(l))).toBe(false);
  });

  it('moving from seat-a past an already limited seat-b to seat-c logs why seat-b was passed over, and the log stays in order', () => {
    const w = world({
      files: { [MARK('seat-b')]: markJson('seat-b', '2026-12-24T02:00:00.000Z') },
      replies: { 'seat-a': () => limit() },
    });
    const c = w.seatOf('seat-c', CODEX_IMPLEMENTER);
    const r = w.run([w.seats.A(), w.seats.B(), c]);
    expect(w.dispatches).toEqual(['seat-a', 'seat-c']);
    expect(r.ok).toBe(true);
    const text = (r.log ?? []).join('\n');
    expect(text).toMatch(/reviewer seat passed over: 'seat-b' \(codex-cli\) is limited until/);
    expect(text.indexOf('reports a usage limit before it answered')).toBeLessThan(text.indexOf("moved from 'seat-a' to 'seat-c'"));
  });
});

describe('R13 — the protections a test must keep', () => {
  it('a state folder inside the checkout: a seat list longer than one is refused; a single seat writes no mark inside the checkout', () => {
    const inside = `${ROOT}/state`;
    const multi = world();
    const refused = multi.run([multi.seats.A(), multi.seats.B()], { seatStateDir: inside });
    expect(refused.ok).toBe(false);
    expect(multi.dispatches).toEqual([]);
    const single = world({ replies: { 'seat-a': () => limit() } });
    single.run([single.seats.A()], { seatStateDir: inside });
    expect(Object.keys(single.files).filter((k) => k.startsWith(`${ROOT}/state`))).toEqual([]);
  });

  it('a seat skipped as limited has its mark file byte-identical afterwards: skipping never extends a mark', () => {
    const mark = markJson('seat-a', '2026-12-24T02:00:00.000Z');
    const w = world({ files: { [MARK('seat-a')]: mark } });
    w.run([w.seats.A(), w.seats.B()]);
    expect(w.files[MARK('seat-a')]).toBe(mark);
  });

  it('the exclusive create refuses to replace a pin that already exists', () => {
    const w = world({ files: { [PIN]: '{"kept":true}' } });
    expect(writeSeatPin(w.sys, ROOT, `${STATE}/reviewer-seats`, pinOf(SESSION, 'seat-b'), true)).toBe(false);
    expect(w.files[PIN]).toBe('{"kept":true}');
  });

  it('a platform stop engaged before a sectioned review is returned as halted, unchanged, and nothing is asked', () => {
    const w = world({ sizes: BIG_SIZES, halt: () => ['the emergency stop is engaged'] });
    const r = w.run([w.seats.A()]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.halted).toEqual(['the emergency stop is engaged']);
    expect(w.dispatches).toEqual([]);
  });
});
