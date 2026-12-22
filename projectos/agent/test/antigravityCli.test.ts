/**
 * The Antigravity CLI research adapter and the routed research job. PROJECTOS-ANTIGRAVITY-ADAPTER1A.
 *
 * Fakes only: every spawn is recorded by a fake System and answered with a scripted result. Antigravity is never
 * run, no account is touched and no network is used. What is proven: the exact argv (plan mode, JSON output, a
 * bound), the closed list of configured arguments, that start and rejoin refuse, that the parsed answer carries
 * tokens and turns and never a conversation id, and that a job is routed through the committed researcher role
 * to the worker it names, and refused at each step that cannot hold.
 */
import { describe, it, expect } from 'vitest';
import type { ExecOptions, ExecResult, System } from '../src/system.js';
import type { AuthorisedWorker } from '../src/loop/workers.js';
import {
  ANTIGRAVITY_CLI,
  MAX_RESEARCH_PROMPT_CHARS,
  antigravityArgProblems,
  antigravityCliAdapter,
  parseAntigravityRun,
  researchArgv,
  researchPromptProblems,
} from '../src/loop/adapters/antigravityCli.js';
import { BUILT_IN_ADAPTERS } from '../src/loop/adapters/claudeCodeCli.js';
import { committedRead, kindCapabilities } from '../src/commands/roles.js';
import { routeResearchJob, snapshotOf, type ResearchRoutePorts, type SnapshotPort } from '../src/commands/research.js';
import type { GovernedContextResult } from '../src/governedContext.js';

const ROOT = '/governed';
const AGY = 'C:/Users/Murad/AppData/Local/agy/bin/agy.exe';
const CWD = 'C:/scratch/research-job';
const SHA = 'a'.repeat(40);

const WORKER: AuthorisedWorker = { workerId: 'antigravity-seat', kind: ANTIGRAVITY_CLI, command: AGY, args: [], timeoutMs: 600_000 };

/** A run answer in the shape the CLI writes (the conversation id is present, as it is live). */
const ANSWER = {
  conversation_id: 'conv-should-never-be-copied',
  status: 'SUCCESS',
  response: 'RESEARCH OK\n',
  duration_seconds: 3.2,
  num_turns: 1,
  usage: { input_tokens: 12554, output_tokens: 30, thinking_tokens: 25, cache_read_tokens: 0, total_tokens: 12584 },
};

function fakeSystem(reply: Partial<ExecResult> = {}) {
  const calls: { cmd: string; args: readonly string[]; options: ExecOptions | undefined }[] = [];
  const result: ExecResult = { code: 0, stdout: JSON.stringify(ANSWER), stderr: '', ...reply } as ExecResult;
  const sys: System = {
    cwd: () => ROOT,
    now: () => '2026-12-22T00:00:00Z',
    readText: () => null,
    writeText: () => undefined,
    exists: () => false,
    listDir: () => [],
    renameFile: () => true,
    createExclusive: () => true,
    removeFile: () => true,
    exec: (cmd, args, options) => {
      calls.push({ cmd, args, options });
      return result;
    },
  };
  return { sys, calls };
}

describe('the research adapter is a research kind and nothing else', () => {
  it('is built in under its kind name', () => {
    expect(BUILT_IN_ADAPTERS[ANTIGRAVITY_CLI]).toBe(antigravityCliAdapter);
  });

  it('refuses to be started as an implementer, before anything is spawned', () => {
    const { sys, calls } = fakeSystem();
    const out = antigravityCliAdapter.start(sys, WORKER, {} as never, 'brief.json');
    expect(out.kind).toBe('refused');
    expect(calls).toHaveLength(0);
  });

  it('refuses to be rejoined, before anything is spawned', () => {
    const { sys, calls } = fakeSystem();
    const out = antigravityCliAdapter.rejoin(sys, WORKER, {} as never, {} as never);
    expect(out.kind).toBe('refused');
    expect(calls).toHaveLength(0);
  });

  it('has no review step, so it cannot be the reviewer', () => {
    expect(antigravityCliAdapter.review).toBeUndefined();
  });

  it('is a research kind: canResearch only', () => {
    expect(kindCapabilities(ANTIGRAVITY_CLI)).toEqual({ canImplement: false, canReview: false, canResearch: true });
  });
});

describe('the configured arguments are a closed list', () => {
  it('permits an empty list, and --model and --effort with permitted values', () => {
    expect(antigravityArgProblems([])).toEqual([]);
    expect(antigravityArgProblems(['--model', 'gemini-4-hydrogen-medium', '--effort', 'low'])).toEqual([]);
    expect(antigravityArgProblems(['--model=gemini-4-hydrogen-medium'])).toEqual([]);
  });

  it.each([
    [['--dangerously-skip-permissions'], 'auto-approves'],
    [['--disable-slash-commands'], 'turns plan mode off'],
    [['--mode', 'auto'], 'set by this adapter'],
    [['--settings', 'x.json'], 'loads settings'],
    [['--add-dir', 'C:/elsewhere'], 'widens the workspace'],
    [['--continue'], 'resumes'],
    [['--resume', 'abc'], 'resumes'],
    [['--remote-agent'], 'remote agent'],
    [['--output-format', 'text'], 'set by this adapter'],
    [['--sandbox'], 'not part of the research run'],
    [['-p', 'something'], 'set by this adapter'],
  ])('refuses %j', (args, reason) => {
    const problems = antigravityArgProblems(args);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.join(' ')).toContain(reason);
  });

  it('refuses a credential-shaped argument and a value that is not permitted', () => {
    expect(antigravityArgProblems(['--model', 'my-token'])[0]).toContain('credential-shaped');
    expect(antigravityArgProblems(['--effort', 'extreme'])[0]).toContain('not permitted');
    expect(antigravityArgProblems(['--model=a b'])[0]).toContain('not permitted');
    expect(antigravityArgProblems(['--model'])[0]).toContain('no value');
    expect(antigravityArgProblems(['--frobnicate'])[0]).toContain('not an argument a research worker may be configured with');
  });
});

describe('the prompt is one bounded argument', () => {
  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['-rf', 'starts with "-"'],
    ['a\u0000b', 'NUL'],
    ['x'.repeat(MAX_RESEARCH_PROMPT_CHARS + 1), 'the most one run may carry'],
  ])('refuses the prompt %j', (prompt, reason) => {
    expect(researchPromptProblems(prompt).join(' ')).toContain(reason);
  });

  it('accepts a prompt at the bound', () => {
    expect(researchPromptProblems('x'.repeat(MAX_RESEARCH_PROMPT_CHARS))).toEqual([]);
  });
});

describe('the argv one research run uses', () => {
  it('is print mode, JSON, a bounded print timeout, and plan mode; no slash-command flag', () => {
    const built = researchArgv(WORKER, { jobId: 'j1', prompt: 'Summarise X.', cwd: CWD });
    expect(built).toEqual({
      ok: true,
      argv: ['-p', 'Summarise X.', '--output-format', 'json', '--print-timeout', '570s', '--mode', 'plan'],
    });
    if (built.ok) expect(built.argv).not.toContain('--disable-slash-commands');
  });

  it('puts the configured model before the fixed arguments', () => {
    const built = researchArgv({ ...WORKER, args: ['--model', 'gemini-4-hydrogen-medium'] }, { jobId: 'j1', prompt: 'Q?', cwd: CWD });
    expect(built.ok && built.argv.slice(0, 2)).toEqual(['--model', 'gemini-4-hydrogen-medium']);
  });

  it('refuses a job whose prompt is refused, with the reason', () => {
    const built = researchArgv(WORKER, { jobId: 'j1', prompt: '-x', cwd: CWD });
    expect(built.ok).toBe(false);
    expect(built.ok ? '' : built.problem).toContain('starts with "-" and would be read as a flag');
  });
});

describe('the answer is read into the fields a record needs, and nothing else', () => {
  it('reads the status, the response, the turns and the five token counts', () => {
    const parsed = parseAntigravityRun(JSON.stringify(ANSWER));
    expect(parsed).toEqual({
      ok: true,
      run: {
        status: 'SUCCESS',
        response: 'RESEARCH OK\n',
        turns: 1,
        tokens: { input: 12554, output: 30, thinking: 25, cacheRead: 0, total: 12584 },
      },
    });
  });

  it.each([
    ['not JSON', 'not json', 'not write one JSON answer'],
    ['an array', '[]', 'not a JSON object'],
    ['no status', JSON.stringify({ ...ANSWER, status: undefined }), 'no status'],
    ['no response', JSON.stringify({ ...ANSWER, response: 7 }), 'no response text'],
    ['a fractional turn count', JSON.stringify({ ...ANSWER, num_turns: 1.5 }), 'num_turns is not a whole count'],
    ['no usage', JSON.stringify({ ...ANSWER, usage: undefined }), 'no usage record'],
    ['a negative count', JSON.stringify({ ...ANSWER, usage: { ...ANSWER.usage, output_tokens: -1 } }), 'usage.output_tokens is not a whole count'],
    ['a string count', JSON.stringify({ ...ANSWER, usage: { ...ANSWER.usage, input_tokens: '12' } }), 'usage.input_tokens is not a whole count'],
  ])('refuses %s', (_name, text, reason) => {
    const parsed = parseAntigravityRun(text);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.problem).toContain(reason);
  });
});

describe('one research run, through the fake System', () => {
  it('spawns the worker command with the research argv, in the named directory, bounded and scrubbed', () => {
    const { sys, calls } = fakeSystem();
    const out = antigravityCliAdapter.research?.(sys, WORKER, { jobId: 'j1', prompt: 'Q?', cwd: CWD });
    expect(out).toEqual({
      kind: 'completed',
      status: 'SUCCESS',
      response: 'RESEARCH OK\n',
      turns: 1,
      tokens: { input: 12554, output: 30, thinking: 25, cacheRead: 0, total: 12584 },
    });
    expect(calls).toHaveLength(1);
    const call = calls[0] as (typeof calls)[number];
    expect(call.cmd).toBe(AGY);
    expect(call.args).toEqual(['-p', 'Q?', '--output-format', 'json', '--print-timeout', '570s', '--mode', 'plan']);
    expect(call.options).toMatchObject({ scrubCredentials: true, ensureSystemPath: true, cwd: CWD, timeoutMs: 600_000 });
    expect(call.options?.maxOutputBytes).toBe(16 * 1024 * 1024);
  });

  it('never returns the conversation id', () => {
    const { sys } = fakeSystem();
    const out = antigravityCliAdapter.research?.(sys, WORKER, { jobId: 'j1', prompt: 'Q?', cwd: CWD });
    expect(JSON.stringify(out)).not.toContain('conv-should-never-be-copied');
  });

  it('maps a run past its bound to timedOut, not to a completed or failed run', () => {
    const { sys } = fakeSystem({ code: -1, failure: 'timeout', stdout: '', stderr: '' } as Partial<ExecResult>);
    expect(antigravityCliAdapter.research?.(sys, WORKER, { jobId: 'j1', prompt: 'Q?', cwd: CWD })).toEqual({ kind: 'timedOut', afterMs: 600_000 });
  });

  it('maps an executable that could not start to refused, and says nothing ran', () => {
    const { sys } = fakeSystem({ code: -1, failure: 'not-started', stdout: '', stderr: 'ENOENT' } as Partial<ExecResult>);
    const out = antigravityCliAdapter.research?.(sys, WORKER, { jobId: 'j1', prompt: 'Q?', cwd: CWD });
    expect(out?.kind).toBe('refused');
    if (out?.kind === 'refused') expect(out.detail).toContain('nothing ran');
  });

  it('maps an output overflow to refused: the run ran, but its answer is not complete', () => {
    const { sys } = fakeSystem({ code: -1, failure: 'output-overflow', stdout: '', stderr: '' } as Partial<ExecResult>);
    const out = antigravityCliAdapter.research?.(sys, WORKER, { jobId: 'j1', prompt: 'Q?', cwd: CWD });
    expect(out?.kind).toBe('refused');
    if (out?.kind === 'refused') expect(out.detail).toContain('not complete');
  });

  it('maps a non-zero exit to failed, with the exit code', () => {
    const { sys } = fakeSystem({ code: 3, stdout: '', stderr: '' });
    expect(antigravityCliAdapter.research?.(sys, WORKER, { jobId: 'j1', prompt: 'Q?', cwd: CWD })).toEqual({
      kind: 'failed',
      detail: 'the research worker exited with code 3',
      exitCode: 3,
    });
  });

  it('maps a run that reports a status other than SUCCESS to failed', () => {
    const { sys } = fakeSystem({ stdout: JSON.stringify({ ...ANSWER, status: 'FAILED' }) });
    const out = antigravityCliAdapter.research?.(sys, WORKER, { jobId: 'j1', prompt: 'Q?', cwd: CWD });
    expect(out?.kind).toBe('failed');
  });

  it('spawns nothing for a worker with no bound, or a job with no directory', () => {
    const { sys, calls } = fakeSystem();
    expect(antigravityCliAdapter.research?.(sys, { ...WORKER, timeoutMs: 0 }, { jobId: 'j1', prompt: 'Q?', cwd: CWD })?.kind).toBe('refused');
    expect(antigravityCliAdapter.research?.(sys, WORKER, { jobId: 'j1', prompt: 'Q?', cwd: '' })?.kind).toBe('refused');
    expect(calls).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------------------------------------ *
 * Routing: the committed researcher role names the worker, and the worker's adapter runs the job.
 * ------------------------------------------------------------------------------------------------ */

const REGISTRY = JSON.stringify({
  schema: 1,
  roles: {
    implementer: { workerId: 'claude-local', capabilities: ['implement'], cost: { class: 'unmetered' }, notes: 'The local implementer.' },
    researcher: { workerId: 'antigravity-seat', capabilities: ['research'], cost: { class: 'unmetered' }, notes: 'The research seat.' },
  },
});

const KNOWN_SOURCES = {
  workers: [
    { workerId: 'claude-local', grants: [], canImplement: true, canReview: true, canResearch: false },
    { workerId: 'antigravity-seat', grants: [], canImplement: false, canReview: false, canResearch: true },
  ],
  gatekeeperTransportId: null,
  rateCards: {},
};

const WORKERS_OK: readonly AuthorisedWorker[] = [{ workerId: 'claude-local', kind: 'claude-code-cli', command: '/x/claude', args: [], timeoutMs: 600_000 }, WORKER];

/** A system where the job directory exists and is empty, with a spy on every committed read. */
function scratchSystem(reply: Partial<ExecResult> = {}, opts: { insideWorkTree?: boolean } = {}) {
  const made = fakeSystem(reply);
  const sys = {
    ...made.sys,
    exists: () => true,
    listDir: () => [],
    exec: (cmd: string, args: readonly string[], options?: ExecOptions): ExecResult => {
      // git's own answers are not spawns of the worker, so they are not recorded as calls.
      if (cmd === 'git' && args.includes('--show-toplevel')) {
        return { code: opts.insideWorkTree === true ? 0 : 128, stdout: opts.insideWorkTree === true ? '/governed\n' : '', stderr: '' } as ExecResult;
      }
      if (cmd === 'git' && args.includes('rev-parse') && args.includes('HEAD')) return { code: 0, stdout: `${SHA}\n`, stderr: '' } as ExecResult;
      return made.sys.exec(cmd, args, options);
    },
  } as System;
  return { calls: made.calls, sys };
}

/** A snapshot port answering one fixed snapshot, so routing is tested without a governed checkout. */
const snapshotWith = (workers: readonly AuthorisedWorker[] = WORKERS_OK, sources = KNOWN_SOURCES): SnapshotPort => () => ({
  ok: true,
  workers,
  sources: { ok: true, known: sources, lines: [] },
});

let committedReads = 0;
function ports(over: Partial<ResearchRoutePorts> = {}): ResearchRoutePorts {
  committedReads = 0;
  return {
    snapshot: snapshotWith(),
    committed: (path: string) => {
      committedReads += 1;
      return path === '.projectops/provider-roles.json' ? { text: REGISTRY, commit: SHA } : null;
    },
    ...over,
  };
}

const JOB = { jobId: 'job-1', prompt: 'Summarise the topic in three sentences.', cwd: CWD };

describe('a research job is routed through the committed researcher role', () => {
  it('runs the researcher worker from the snapshot and records its tokens and turns, with no conversation id', () => {
    const { sys, calls } = scratchSystem();
    const routed = routeResearchJob({ sys, root: ROOT }, JOB, ports());
    expect(routed.ok).toBe(true);
    if (!routed.ok) return;
    expect(routed.record).toMatchObject({
      schema: 1,
      jobId: 'job-1',
      role: 'researcher',
      workerId: 'antigravity-seat',
      kind: ANTIGRAVITY_CLI,
      promptChars: JOB.prompt.length,
      outcome: { kind: 'completed', turns: 1, tokens: { total: 12584 } },
    });
    expect(routed.record.promptSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(routed.record)).not.toContain('conv-should-never-be-copied');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.cmd).toBe(AGY);
    expect(calls[0]?.options?.cwd).toBe(CWD);
  });

  it('dispatches from the same worker list it verified: a command in the snapshot is the one spawned (review F1)', () => {
    const { sys, calls } = scratchSystem();
    const verified: readonly AuthorisedWorker[] = [{ ...WORKER, command: 'C:/verified/agy.exe' }];
    const routed = routeResearchJob({ sys, root: ROOT }, JOB, ports({ snapshot: snapshotWith(verified) }));
    expect(routed.ok).toBe(true);
    expect(calls[0]?.cmd).toBe('C:/verified/agy.exe');
  });

  it('judges the registry against the snapshot sources: a worker that cannot research is refused before any spawn', () => {
    const { sys, calls } = scratchSystem();
    const noResearch = { ...KNOWN_SOURCES, workers: KNOWN_SOURCES.workers.map((w) => (w.workerId === 'antigravity-seat' ? { ...w, canResearch: false } : w)) };
    const routed = routeResearchJob({ sys, root: ROOT }, JOB, ports({ snapshot: snapshotWith(WORKERS_OK, noResearch) }));
    expect(routed.ok).toBe(false);
    if (!routed.ok) expect(routed.lines.join(' ')).toContain('WORKER_CANNOT_RESEARCH');
    expect(calls).toHaveLength(0);
  });

  it('refuses an empty prompt with its reason, before any role is read or any worker spawned', () => {
    const { sys, calls } = scratchSystem();
    const routed = routeResearchJob({ sys, root: ROOT }, { ...JOB, prompt: '' }, ports());
    expect(routed.ok).toBe(false);
    if (!routed.ok) expect(routed.lines.join(' ')).toContain('RESEARCH_PROMPT');
    expect(calls).toHaveLength(0);
    expect(committedReads).toBe(0);
  });

  it.each([
    ['inside the repository', '/governed/out'],
    ['a UNC path', '//server/share/scratch'],
    ['drive-relative', 'C:scratch'],
    ['climbing with ..', 'C:/scratch/../elsewhere'],
    ['relative', 'scratch'],
  ])('refuses a scratch directory %s, reading no role and spawning nothing', (_name, cwd) => {
    const { sys, calls } = scratchSystem();
    const routed = routeResearchJob({ sys, root: ROOT }, { ...JOB, cwd }, ports());
    expect(routed.ok).toBe(false);
    if (!routed.ok) expect(routed.lines.join(' ')).toContain('REFUSED (CWD)');
    expect(calls).toHaveLength(0);
    expect(committedReads).toBe(0);
  });

  it('refuses a scratch directory that is missing, and one that is not empty', () => {
    const missing = { ...fakeSystem().sys, exists: () => false, listDir: () => [] } as System;
    const populated = { ...fakeSystem().sys, exists: () => true, listDir: () => ['left-over.txt'] } as System;
    const a = routeResearchJob({ sys: missing, root: ROOT }, JOB, ports());
    const b = routeResearchJob({ sys: populated, root: ROOT }, JOB, ports());
    expect(a.ok).toBe(false);
    expect(b.ok).toBe(false);
    if (!a.ok) expect(a.lines.join(' ')).toContain('does not exist');
    if (!b.ok) expect(b.lines.join(' ')).toContain('not empty');
  });

  it('refuses when the snapshot refuses, with its reasons, and reads no role', () => {
    const { sys, calls } = scratchSystem();
    const refused: SnapshotPort = () => ({ ok: false, lines: ['REFUSED (EXECUTION_NOT_COMMITTED):'] });
    const routed = routeResearchJob({ sys, root: ROOT }, JOB, ports({ snapshot: refused }));
    expect(routed.ok).toBe(false);
    if (!routed.ok) expect(routed.lines).toEqual(['REFUSED (EXECUTION_NOT_COMMITTED):']);
    expect(calls).toHaveLength(0);
    expect(committedReads).toBe(0);
  });

  it('refuses a registry that is not committed', () => {
    const { sys, calls } = scratchSystem();
    const routed = routeResearchJob({ sys, root: ROOT }, JOB, ports({ committed: () => null }));
    expect(routed.ok).toBe(false);
    if (!routed.ok) expect(routed.lines.join(' ')).toContain('NOT_COMMITTED');
    expect(calls).toHaveLength(0);
  });

  it('refuses when the committed registry names no researcher', () => {
    const { sys, calls } = scratchSystem();
    const noResearcher = JSON.stringify({ schema: 1, roles: { implementer: { workerId: 'claude-local', capabilities: ['implement'], cost: { class: 'unmetered' }, notes: 'The local implementer.' } } });
    const routed = routeResearchJob({ sys, root: ROOT }, JOB, ports({ committed: () => ({ text: noResearcher, commit: SHA }) }));
    expect(routed.ok).toBe(false);
    if (!routed.ok) expect(routed.lines.join(' ')).toContain('NO_RESEARCHER');
    expect(calls).toHaveLength(0);
  });

  it('refuses when the researcher is not in the verified worker list', () => {
    const { sys, calls } = scratchSystem();
    const routed = routeResearchJob({ sys, root: ROOT }, JOB, ports({ snapshot: snapshotWith([]) }));
    expect(routed.ok).toBe(false);
    if (!routed.ok) expect(routed.lines.join(' ')).toContain('NOT_AUTHORISED');
    expect(calls).toHaveLength(0);
  });

  it('refuses when the worker kind has no research step in the adapter table', () => {
    const { sys, calls } = scratchSystem();
    const routed = routeResearchJob({ sys, root: ROOT }, JOB, ports({ adapters: {} }));
    expect(routed.ok).toBe(false);
    if (!routed.ok) expect(routed.lines.join(' ')).toContain('KIND_CANNOT_RESEARCH');
    expect(calls).toHaveLength(0);
  });
});

describe('the production snapshot: committed execution block, one read (review F4, configuration drift)', () => {
  const EXECUTION = { workers: [{ workerId: 'antigravity-seat', kind: ANTIGRAVITY_CLI, command: AGY, args: [], timeoutMs: 600_000 }] };
  const gcWith = (execution: unknown) => ({ ok: true, context: { config: { execution } } }) as unknown as GovernedContextResult;

  it('refuses a working-tree execution block that differs from the committed one, before any spawn', () => {
    const { sys, calls } = scratchSystem({ stdout: JSON.stringify({ execution: { workers: [] } }) });
    const snap = snapshotOf({ sys, root: ROOT }, gcWith(EXECUTION), SHA);
    expect(snap.ok).toBe(false);
    if (!snap.ok) expect(snap.lines.join(' ')).toContain('EXECUTION_NOT_COMMITTED');
    expect(calls.filter((c) => c.cmd === AGY)).toHaveLength(0);
  });

  it('takes the workers from the same read when the committed block matches', () => {
    const { sys } = scratchSystem({ stdout: JSON.stringify({ execution: EXECUTION }) });
    const snap = snapshotOf({ sys, root: ROOT }, gcWith(EXECUTION), SHA);
    expect(snap.ok).toBe(true);
    if (snap.ok) expect(snap.workers.map((w) => w.workerId)).toEqual(['antigravity-seat']);
  });

  it('refuses a governed context that did not load', () => {
    const { sys } = scratchSystem();
    const snap = snapshotOf({ sys, root: ROOT }, { ok: false, code: 'NO_CONFIG', detail: 'No config' } as GovernedContextResult, SHA);
    expect(snap.ok).toBe(false);
  });
});

describe('the model value is an identifier, never an opaque token (review F3)', () => {
  it('refuses an opaque token given as --model', () => {
    expect(antigravityArgProblems(['--model', 'opaque-7f3k2'])[0]).toContain('not permitted');
    expect(antigravityArgProblems(['--model', 'gpt-5'])[0]).toContain('not permitted');
  });
});

describe('the scratch directory is outside every git work tree, after links and ".." resolve (review F1)', () => {
  it('refuses a directory git places inside a work tree, with the reason, before any spawn', () => {
    const { sys, calls } = scratchSystem({}, { insideWorkTree: true });
    const routed = routeResearchJob({ sys, root: ROOT }, JOB, ports());
    expect(routed.ok).toBe(false);
    if (!routed.ok) expect(routed.lines.join(' ')).toContain('inside a git work tree');
    expect(calls).toHaveLength(0);
    expect(committedReads).toBe(0);
  });

  it('accepts a directory git reports outside every repository', () => {
    const { sys } = scratchSystem({ code: 0, stdout: JSON.stringify({ response: 'ok', status: 'SUCCESS', num_turns: 1, usage: { input_tokens: 1, output_tokens: 1, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 2 } }) });
    const routed = routeResearchJob({ sys, root: ROOT }, JOB, ports());
    expect(routed.ok).toBe(true);
  });
});

describe('one HEAD commit pins the whole run (review F3)', () => {
  it('passes the single HEAD it resolved to the snapshot', () => {
    const seen: string[] = [];
    const { sys } = scratchSystem();
    const snapshot: SnapshotPort = (ctx, commit) => {
      seen.push(commit);
      return snapshotWith()(ctx, commit);
    };
    routeResearchJob({ sys, root: ROOT }, JOB, ports({ snapshot }));
    expect(seen).toEqual([SHA]);
  });

  it('refuses a repository with no HEAD commit, before any role is read', () => {
    const { sys, calls } = scratchSystem();
    const noHead = { ...sys, exec: (cmd: string, args: readonly string[], options?: ExecOptions) => (args.includes('HEAD') && args.includes('rev-parse') ? ({ code: 128, stdout: '', stderr: '' } as ExecResult) : sys.exec(cmd, args, options)) } as System;
    const routed = routeResearchJob({ sys: noHead, root: ROOT }, JOB, ports());
    expect(routed.ok).toBe(false);
    if (!routed.ok) expect(routed.lines.join(' ')).toContain('NO_HEAD');
    expect(committedReads).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('reads the registry at the pinned commit and never resolves HEAD again', () => {
    const { sys, calls } = scratchSystem({ stdout: 'registry text' });
    const read = committedRead(sys, ROOT, SHA)('.projectops/provider-roles.json');
    expect(read).toEqual({ text: 'registry text', commit: SHA });
    expect(calls).toHaveLength(1);
    expect(calls[0].args).toContain(`${SHA}:./.projectops/provider-roles.json`);
    expect(calls.some((c) => c.args.includes('rev-parse'))).toBe(false);
  });

  it('checks the committed execution block at the pinned commit', () => {
    const EXECUTION = { workers: [{ workerId: 'antigravity-seat', kind: ANTIGRAVITY_CLI, command: AGY, args: [], timeoutMs: 600_000 }] };
    const { sys, calls } = scratchSystem({ stdout: JSON.stringify({ execution: EXECUTION }) });
    const gc = { ok: true, context: { config: { execution: EXECUTION } } } as unknown as GovernedContextResult;
    snapshotOf({ sys, root: ROOT }, gc, SHA);
    const show = calls.find((c) => c.args.includes(`${SHA}:./.projectops/project-config.json`));
    expect(show).toBeDefined();
    // Replacement objects and the caller's git environment are not trusted for the execution block either (review F1, F2).
    expect(show?.args).toContain('--no-replace-objects');
    expect(show?.options?.isolatedGit).toBeDefined();
  });

  it('reads the registry exactly once on a routed run', () => {
    const { sys } = scratchSystem();
    routeResearchJob({ sys, root: ROOT }, JOB, ports());
    expect(committedReads).toBe(1);
  });
});

describe('the --model value is a closed list of identifiers, never an opaque token (review F2, F4)', () => {
  it.each(['gemini-opaque-7f3k2x', 'gemini-9-unlisted', 'gemini-4-hydrogen-ultra', 'gemini-4-hydrogen-medium-extra'])('refuses %s, which looks like an identifier but is not on the list', (value) => {
    const problems = antigravityArgProblems(['--model', value]);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems[0]).toContain('not permitted');
  });

  it('accepts a listed identifier', () => {
    expect(antigravityArgProblems(['--model', 'gemini-pro-orchestrator'])).toEqual([]);
  });
});
