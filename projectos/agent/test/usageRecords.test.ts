/**
 * Usage records at the adapter seam (smart-harness Phase 2). Fakes only: no CLI is run and no model is called.
 *
 * What is proven: a parsed Codex, Claude and Antigravity result writes exactly one record with the right numbers;
 * no prompt or response text, thread id or path is ever written; a failed write changes nothing the caller sees and
 * reports a warning; a call that never started writes nothing; and a review's record is read by the baseline script
 * (the Phase 2 exit criterion).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codexCliAdapter, CODEX_CLI } from '../src/loop/adapters/codexCli.js';
import { claudeCodeCliAdapter, CLAUDE_CODE_CLI } from '../src/loop/adapters/claudeCodeCli.js';
import { antigravityCliAdapter, ANTIGRAVITY_CLI } from '../src/loop/adapters/antigravityCli.js';
import { codexUsageFacts, claudeUsageFacts, antigravityUsageFacts, USAGE_RECORD_SCHEMA } from '../src/usage/record.js';
import type { AuthorisedWorker } from '../src/loop/workers.js';
import type { WorkerBrief } from '../src/loop/brief.js';
import type { ExecOptions, ExecResult, System } from '../src/system.js';
import { nodeSystem } from '../src/system.js';
import { nodeInstallationStateDir } from '../src/nodeRuntimeRoot.js';
import { usageRootOf } from '../src/usage/location.js';

const ROOT = 'C:/dev/candidate';
const DAY = '2026-12-22';
// Records live under the installation state (the suite's per-run home), keyed no-tenant__<project>. See usage/location.ts.
const STATE = nodeInstallationStateDir() as string;
const PROJECT_DIR = join(STATE, 'usage', 'no-tenant__proj-x');
const RECORDS = join(PROJECT_DIR, `${DAY}.jsonl`);
const PROMPT_MARKER = 'PROMPT-SECRET-MARKER-7f3a';
const RESPONSE_MARKER = 'RESPONSE-SECRET-MARKER-9c1e';
const THREAD_ID = 'thread-0c9d41';
const BRIEF_ID = 'brief-abc123';
const CODEX = 'C:/tools/codex/codex.exe';
const CLAUDE = 'C:/tools/claude/claude.exe';
const AGY = 'C:/tools/antigravity/agy.exe';

const jsonl = (events: readonly unknown[]): string => events.map((e) => JSON.stringify(e)).join('\n');

const CODEX_STREAM = jsonl([
  { type: 'thread.started', thread_id: THREAD_ID },
  { type: 'turn.started' },
  { type: 'item.completed', item: { id: 'm1', type: 'agent_message', text: `${RESPONSE_MARKER} finding list` } },
  { type: 'turn.completed', usage: { input_tokens: 248778, cached_input_tokens: 214934, cache_write_input_tokens: 0, output_tokens: 1387, reasoning_output_tokens: 7 } },
]);

// The shape a Claude `--output-format json` run reports (from the committed A9G bootstrap record).
const CLAUDE_JSON = JSON.stringify({
  type: 'result',
  is_error: false,
  num_turns: 1,
  result: `${RESPONSE_MARKER} done`,
  session_id: THREAD_ID,
  usage: { input_tokens: 2, output_tokens: 9, cache_creation_input_tokens: 34029, cache_read_input_tokens: 17750 },
});

// The shape an Antigravity print-mode run reports (from the committed A9G bootstrap record).
const AGY_JSON = JSON.stringify({
  status: 'SUCCESS',
  response: `${RESPONSE_MARKER} answer\n`,
  conversation_id: THREAD_ID,
  num_turns: 1,
  usage: { input_tokens: 12554, output_tokens: 30, thinking_tokens: 25, cache_read_tokens: 0, total_tokens: 12584 },
});

const codexWorker = (): AuthorisedWorker => ({ workerId: 'codex-reviewer', kind: CODEX_CLI, command: CODEX, args: [], timeoutMs: 600_000 });
const claudeWorker = (): AuthorisedWorker => ({ workerId: 'claude-local', kind: CLAUDE_CODE_CLI, command: CLAUDE, args: [], timeoutMs: 600_000 });
const agyWorker = (): AuthorisedWorker => ({ workerId: 'antigravity-seat', kind: ANTIGRAVITY_CLI, command: AGY, args: [], timeoutMs: 600_000 });

const BRIEF = {
  projectId: 'proj-x',
  repository: { root: ROOT, head: 'a'.repeat(40) },
  phase: { phaseId: 'PH-42' },
  briefId: BRIEF_ID,
  records: { briefPath: `${ROOT}/.projectops/briefs/b.json`, contextPath: undefined },
} as unknown as WorkerBrief;

/** An in-memory System. Every append lands in `files`. `now` advances from a start to an end, so wall time is known. */
function memorySystem(reply: { readonly stdout: string; readonly code?: number; readonly failure?: 'timeout' | 'not-started' | 'output-overflow' }, opts: { readonly append?: boolean; readonly appendOk?: boolean } = {}) {
  const files = new Map<string, string>();
  const spawns: { cmd: string; args: readonly string[]; options: ExecOptions | undefined }[] = [];
  let tick = 0;
  const sys: System = {
    cwd: () => ROOT,
    now: () => (tick++ === 0 ? '2026-12-22T10:00:00.000Z' : '2026-12-22T10:00:01.500Z'),
    readText: (p) => files.get(p) ?? null,
    writeText: (p, c) => {
      files.set(p, c);
    },
    exists: (p) => files.has(p),
    listDir: (d) => [...files.keys()].filter((k) => k.startsWith(`${d}/`)).map((k) => k.slice(d.length + 1)).filter((n) => !n.includes('/')),
    renameFile: () => false,
    createExclusive: () => false,
    removeFile: () => false,
    exec: (cmd, args, options): ExecResult => {
      spawns.push({ cmd, args, options });
      return { code: reply.code ?? 0, stdout: reply.stdout, stderr: '', ...(reply.failure === undefined ? {} : { failure: reply.failure }) } as ExecResult;
    },
  };
  if (opts.append !== false) {
    sys.appendText = (p, c) => {
      if (opts.appendOk === false) return false;
      files.set(p, (files.get(p) ?? '') + c);
      return true;
    };
  }
  return { sys, files, spawns };
}

const recordLines = (files: Map<string, string>): string[] => (files.get(RECORDS) ?? '').split('\n').filter((l) => l.trim() !== '');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('one record per model call, with the right numbers', () => {
  it('a parsed Codex review writes exactly one record with the stream counts', () => {
    const { sys, files } = memorySystem({ stdout: CODEX_STREAM });
    codexCliAdapter.review?.(sys, codexWorker(), BRIEF, 'review this');
    const lines = recordLines(files);
    expect(lines).toHaveLength(1);
    const rec = JSON.parse(lines[0] as string) as Record<string, unknown>;
    expect(rec).toMatchObject({
      schema: USAGE_RECORD_SCHEMA,
      ts: '2026-12-22T10:00:00.000Z',
      projectKey: 'no-tenant__proj-x',
      phaseId: 'PH-42',
      sessionId: BRIEF_ID,
      role: 'reviewer',
      workerId: 'codex-reviewer',
      kind: CODEX_CLI,
      costClass: 'subscription',
      inputTokens: 248778,
      cachedInputTokens: 214934,
      outputTokens: 1387,
      thinkingTokens: 7,
      turns: 1,
      wallMs: 1500,
      exit: 0,
      ok: true,
      round: null,
    });
  });

  it('a parsed Claude implementer result writes one record; input adds the cache write and read', () => {
    const { sys, files } = memorySystem({ stdout: CLAUDE_JSON });
    claudeCodeCliAdapter.start(sys, claudeWorker(), BRIEF, `${ROOT}/.projectops/briefs/b.json`);
    const lines = recordLines(files);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] as string)).toMatchObject({
      phaseId: 'PH-42',
      sessionId: BRIEF_ID,
      role: 'implementer',
      kind: CLAUDE_CODE_CLI,
      inputTokens: 2 + 34029 + 17750,
      cachedInputTokens: 17750,
      outputTokens: 9,
      thinkingTokens: null,
      turns: 1,
      ok: true,
    });
  });

  it('a parsed Antigravity research run writes one record, with no phase and no session', () => {
    const { sys, files } = memorySystem({ stdout: AGY_JSON });
    antigravityCliAdapter.research?.(sys, agyWorker(), { jobId: 'j1', prompt: 'Q?', cwd: 'D:/scratch/empty' });
    // A research job has no project: its records go to the no-project folder.
    const researchFile = join(STATE, 'usage', 'no-tenant__no-project', `${DAY}.jsonl`);
    const lines = (files.get(researchFile) ?? '').split('\n').filter((l) => l.trim() !== '');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] as string)).toMatchObject({
      projectKey: 'no-tenant__no-project',
      phaseId: null,
      sessionId: null,
      role: 'researcher',
      kind: ANTIGRAVITY_CLI,
      inputTokens: 12554,
      cachedInputTokens: 0,
      outputTokens: 30,
      thinkingTokens: 25,
      turns: 1,
      ok: true,
    });
  });

  it('a result whose CLI reported no usage writes nulls, never guessed counts', () => {
    const { sys, files } = memorySystem({ stdout: jsonl([{ type: 'turn.started' }, { type: 'turn.completed' }]) });
    codexCliAdapter.review?.(sys, codexWorker(), BRIEF, 'review this');
    const rec = JSON.parse(recordLines(files)[0] as string) as Record<string, unknown>;
    expect(rec['inputTokens']).toBeNull();
    expect(rec['cachedInputTokens']).toBeNull();
    expect(rec['outputTokens']).toBeNull();
    expect(rec['turns']).toBe(1);
  });

  it('a call that never started is no model call and writes nothing', () => {
    const { sys, files } = memorySystem({ stdout: '', code: -1, failure: 'not-started' });
    codexCliAdapter.review?.(sys, codexWorker(), BRIEF, 'review this');
    expect(recordLines(files)).toHaveLength(0);
  });

  it('a timed-out call is still a model call, recorded with a null exit and ok false', () => {
    const { sys, files } = memorySystem({ stdout: '', code: 1, failure: 'timeout' });
    codexCliAdapter.review?.(sys, codexWorker(), BRIEF, 'review this');
    const rec = JSON.parse(recordLines(files)[0] as string) as Record<string, unknown>;
    expect(rec).toMatchObject({ exit: null, ok: false });
  });
});

describe('what is never written', () => {
  it('no prompt text, response text, thread id or local path appears in a record', () => {
    const { sys, files } = memorySystem({ stdout: CODEX_STREAM });
    codexCliAdapter.review?.(sys, codexWorker(), BRIEF, `${PROMPT_MARKER} instruction`);
    const text = files.get(RECORDS) ?? '';
    expect(text).not.toContain(PROMPT_MARKER);
    expect(text).not.toContain(RESPONSE_MARKER);
    expect(text).not.toContain(THREAD_ID);
    expect(text).not.toContain('C:/');
    expect(text).not.toContain(STATE);
    expect(text).not.toContain('independent');
  });

  it('the record has exactly the approved fields and no others', () => {
    const { sys, files } = memorySystem({ stdout: CLAUDE_JSON });
    claudeCodeCliAdapter.start(sys, claudeWorker(), BRIEF, `${ROOT}/.projectops/briefs/b.json`);
    const keys = Object.keys(JSON.parse(recordLines(files)[0] as string) as object).sort();
    expect(keys).toEqual(
      [
        'ts', 'projectKey', 'phaseId', 'sessionId', 'role', 'workerId', 'kind', 'costClass', 'inputTokens', 'cachedInputTokens',
        'outputTokens', 'thinkingTokens', 'turns', 'wallMs', 'exit', 'ok', 'round', 'schema',
      ].sort(),
    );
  });
});

describe('a failed write never changes the call', () => {
  it('the outcome is the same whether the write succeeds, fails, or the System cannot append', () => {
    const plain = memorySystem({ stdout: CODEX_STREAM }, { append: false });
    const failing = memorySystem({ stdout: CODEX_STREAM }, { appendOk: false });
    const good = memorySystem({ stdout: CODEX_STREAM });
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    const a = codexCliAdapter.review?.(plain.sys, codexWorker(), BRIEF, 'review this');
    const b = codexCliAdapter.review?.(failing.sys, codexWorker(), BRIEF, 'review this');
    const c = codexCliAdapter.review?.(good.sys, codexWorker(), BRIEF, 'review this');
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    expect(a?.kind).toBe('completed');
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]?.[0])).toMatch(/^usage record not written: /);
  });

  it('a throwing write does not throw out of the adapter', () => {
    const { sys } = memorySystem({ stdout: CLAUDE_JSON });
    sys.appendText = () => {
      throw new Error(`EACCES ${ROOT}/secret`);
    };
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    const out = claudeCodeCliAdapter.start(sys, claudeWorker(), BRIEF, `${ROOT}/.projectops/briefs/b.json`);
    expect(out.kind).toBe('completed');
    const message = String(warn.mock.calls[0]?.[0]);
    expect(message).toBe('usage record not written: the record could not be built or written');
    expect(message).not.toContain('secret');
  });
});

describe('usage parsers read only what the CLI reported', () => {
  it('Codex sums every completed turn, and a missing count in any turn is null', () => {
    const two = jsonl([
      { type: 'turn.started' }, { type: 'turn.completed', usage: { input_tokens: 10, cached_input_tokens: 4, output_tokens: 2, reasoning_output_tokens: 1 } },
      { type: 'turn.started' }, { type: 'turn.completed', usage: { input_tokens: 5, cached_input_tokens: 1, output_tokens: 3 } },
    ]);
    expect(codexUsageFacts(two)).toEqual({ inputTokens: 15, cachedInputTokens: 5, outputTokens: 5, thinkingTokens: null, turns: 2 });
  });

  it('Claude and Antigravity read nothing from text that is not their JSON', () => {
    expect(claudeUsageFacts('not json').inputTokens).toBeNull();
    expect(antigravityUsageFacts('[1,2]').outputTokens).toBeNull();
  });
});

describe('the baseline script reads a record a real review writes (Phase 2 exit criterion)', () => {
  it('a review writes a record to a folder on disk, and the baseline script reads it', () => {
    const base = memorySystem({ stdout: CODEX_STREAM });
    // Real disk for the append (the suite's installation home, not the checkout); the rest of the System is the fake.
    const sys: System = { ...base.sys, appendText: nodeSystem.appendText as NonNullable<System['appendText']> };
    codexCliAdapter.review?.(sys, codexWorker(), BRIEF, 'review this');
    const usageDir = usageRootOf() as string;
    expect(usageDir).toBe(join(STATE, 'usage'));
    expect(readdirSync(join(usageDir, 'no-tenant__proj-x'))).toEqual([`${DAY}.jsonl`]);
    expect(readFileSync(RECORDS, 'utf8')).toContain('"projectKey":"no-tenant__proj-x"');

    const script = fileURLToPath(new URL('../../scripts/usage-baseline.mjs', import.meta.url));
    const outFile = join(STATE, 'baseline-e2e.json');
    execFileSync(process.execPath, [script, '--usage', usageDir, '--out', outFile], { encoding: 'utf8' });
    const doc = JSON.parse(readFileSync(outFile, 'utf8')) as {
      liveRecords: { files: number; read: number; skipped: number; withNullCounts: number; reviewerRecords: number };
      records: { seat: string; category: string; input: number; cached: number; output: number; turns: number; phase: string }[];
    };
    expect(doc.liveRecords).toEqual({ files: 1, read: 1, skipped: 0, withNullCounts: 0, reviewerRecords: 1 });
    const rec = doc.records.find((r) => r.phase === 'PH-42');
    expect(rec).toMatchObject({ seat: 'codex', category: 'governed', input: 248778, cached: 214934, output: 1387, turns: 1 });
    // Nothing from the record's text reached the baseline output either.
    expect(JSON.stringify(doc)).not.toContain(RESPONSE_MARKER);
  });
});
