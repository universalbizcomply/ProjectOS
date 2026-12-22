/**
 * The Antigravity CLI adapter — a RESEARCH kind, and only that (PROJECTOS-ANTIGRAVITY-ADAPTER1A).
 *
 * WHY IT EXISTS. The project's Gemini seat is Google's Antigravity CLI (`agy`), signed in on the owner's
 * Google AI Pro subscription. Gemini CLI is refused by Google for individual accounts, so the seat has no other
 * route. This adapter lets the research role of the role registry name that seat, so a research or
 * long-context job can be routed to it. It runs `agy -p <prompt> --output-format json` once per job and reads
 * the single JSON answer. Nothing here parses a verdict, and no reply is written into the repository.
 *
 * NEVER AN IMPLEMENTER OR A REVIEWER. `start` and `rejoin` refuse before anything is spawned, and the kind has
 * no `review` step. A research worker has no write authority the loop could use: the loop reads only what a
 * run reports, and it reads only the research outcome.
 *
 * SUBSCRIPTION ONLY. The adapter starts the local CLI the owner signed in to, passes no key, token or credential
 * argument (a credential-shaped configured argument is refused), and the spawn scrubs credential-shaped
 * environment variables, as every worker spawn does. It calls no API and no Vertex endpoint.
 *
 * WHAT THE READ-ONLY MODE IS, AND WHAT IT IS NOT. Every run is given `--mode plan`. This was probed on the A9G
 * (version 1.6.1, subscription sign-in, 22 Dec 2026): a prompt asking the worker to create a file in its working
 * directory was REFUSED under `--mode plan` and the file was not created. The same prompt under
 * `--disable-slash-commands` with `--sandbox` was not refused: the CLI prints "--mode plan has no effect while
 * slash command expansion is disabled", so that flag is refused here. What was NOT tested is whether `--mode plan`
 * blocks shell commands or other reads; the claim is about file writes, on one probe, and nothing more. The
 * working directory is named by the caller and should be an empty scratch directory outside the repository.
 *
 * ARGUMENTS ARE A CLOSED LIST. `--model` and `--effort` only. Everything else, in particular the flags that
 * skip approvals, load settings from outside this config, widen the workspace, resume a conversation, or turn
 * plan mode off, is refused by name. `--mode` is set by this adapter and never by configuration.
 *
 * THE CONVERSATION ID IS NEVER COPIED. The CLI reports a `conversation_id` in its JSON. It identifies the
 * owner's account-side conversation, so the parser reads only the fields a research record needs.
 *
 * PRICE IS NOT RECORDED. The run reports token counts and turns. The seat is a subscription, so no cost is
 * computed here.
 */
import type { ExecResult, System } from '../../system.js';
import type { AuthorisedWorker, ResearchJob, ResearchOutcome, ResearchTokens, WorkerAdapter, WorkerOutcome, WorkerSession } from '../workers.js';
import type { WorkerBrief } from '../brief.js';

export const ANTIGRAVITY_CLI = 'antigravity-cli';

/** The most a run may print. The JSON answer is one object; a bound is still needed against a faulty child. */
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

/**
 * The longest prompt. On Windows the whole command line is limited to 32,767 characters and the prompt is one
 * argument of it, so a larger prompt cannot be passed on the command line. Long input therefore needs a route
 * this adapter does not yet have (see the evidence pack's limits); it is refused here, not truncated.
 */
export const MAX_RESEARCH_PROMPT_CHARS = 24_000;

/** The one mode every research run is given. Fixed here, never configured. */
const RESEARCH_MODE: readonly string[] = ['--mode', 'plan'];

/** Configured arguments that take a value, and what the value may be. */
const EFFORTS: readonly string[] = ['none', 'low', 'medium', 'high', 'xhigh', 'max'];
const GEMINI_MODELS: readonly string[] = [
  'gemini-4-neon-high', 'gemini-4-neon-xhigh', 'gemini-4-neon-medium', 'gemini-4-neon-low',
  'gemini-4-carbon-medium', 'gemini-4-carbon-high', 'gemini-4-carbon-low',
  'gemini-helium-high', 'gemini-helium-xhigh', 'gemini-helium-medium', 'gemini-helium-low',
  'gemini-4-hydrogen-high', 'gemini-4-hydrogen-xhigh', 'gemini-4-hydrogen-medium', 'gemini-4-hydrogen-low',
  'gemini-pro-orchestrator-neon', 'gemini-pro-orchestrator',
];
const VALUED: Readonly<Record<string, (value: string) => boolean>> = {
  // A closed list: the Gemini identifiers `agy models` lists on the seat. Anything else, an opaque or unlisted token included, is refused.
  '--model': (v) => GEMINI_MODELS.includes(v),
  '--effort': (v) => EFFORTS.includes(v),
};

/** Flags refused by name, so the reason is specific. The allowlist refuses them anyway. */
const FORBIDDEN_FLAGS: ReadonlyMap<string, string> = new Map([
  ['--dangerously-skip-permissions', 'auto-approves every tool request'],
  ['--disable-slash-commands', 'turns plan mode off: the CLI ignores --mode plan while slash commands are disabled'],
  ['--mode', 'is set by this adapter (plan) and never by configuration'],
  ['--settings', 'loads settings this config does not show'],
  ['--add-dir', 'widens the workspace the worker can reach'],
  ['--sandbox', 'is not part of the research run this adapter proves'],
  ['--continue', 'resumes an earlier conversation'],
  ['-c', 'resumes an earlier conversation'],
  ['--conversation', 'resumes an earlier conversation'],
  ['--resume', 'resumes an earlier conversation'],
  ['-r', 'resumes an earlier conversation'],
  ['--remote-agent', 'runs the conversation on a remote agent'],
  ['--remote-control', 'opens a remote connection'],
  ['--server', 'attaches to a shared server'],
  ['--hub', 'serves a web UI'],
  ['-i', 'starts an interactive session'],
  ['--prompt-interactive', 'starts an interactive session'],
  ['--json-schema', 'changes the answer format'],
  ['--input-format', 'changes how input is read'],
  ['--output-format', 'is set by this adapter (json) and never by configuration'],
  ['--print-timeout', 'is set by this adapter from the worker bound'],
  ['--print', 'is set by this adapter'],
  ['-p', 'is set by this adapter'],
  ['--prompt', 'is set by this adapter'],
]);

/** Anything that looks like a credential being handed to the worker. */
const CREDENTIAL_SHAPED = /(api[_-]?key|token|secret|password|passwd|bearer|credential|auth)/i;
const CREDENTIAL_ARGUMENT = 'a credential-shaped argument is configured; no key, token or credential is ever passed to the research worker';

/** Why these configured arguments may not be given to a research worker, or empty. */
export function antigravityArgProblems(args: readonly string[]): readonly string[] {
  const problems: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] as string;
    if (CREDENTIAL_SHAPED.test(arg)) {
      problems.push(CREDENTIAL_ARGUMENT);
      continue;
    }
    const flag = arg.split('=')[0] as string;
    const forbidden = FORBIDDEN_FLAGS.get(flag);
    if (forbidden !== undefined) {
      problems.push(`'${flag}' ${forbidden}; a research worker only answers a prompt`);
      continue;
    }
    const joined = Object.keys(VALUED).find((f) => arg.startsWith(`${f}=`));
    if (joined !== undefined) {
      problems.push(...valueProblems(joined, arg.slice(joined.length + 1)));
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(VALUED, arg)) {
      const value = args[i + 1];
      i += 1;
      if (value === undefined || value.startsWith('-')) problems.push(`'${arg}' is given with no value`);
      else problems.push(...valueProblems(arg, value));
      continue;
    }
    problems.push(`'${flag}' is not an argument a research worker may be configured with; permitted: ${Object.keys(VALUED).join(', ')}`);
  }
  return problems;
}

/** The VALUE of a permitted valued flag gets the same two tests as a flag: a credential-shaped value is refused, and so is one not on the list. */
function valueProblems(flag: string, value: string): readonly string[] {
  if (CREDENTIAL_SHAPED.test(value)) return [CREDENTIAL_ARGUMENT];
  return (VALUED[flag] as (v: string) => boolean)(value) ? [] : [`'${flag}' is given a value that is not permitted`];
}

/** Why this job's prompt may not be sent, or empty. A prompt is one argument: it may not start with '-' or be empty. */
export function researchPromptProblems(prompt: string): readonly string[] {
  if (typeof prompt !== 'string' || prompt.trim() === '') return ['the research prompt is empty'];
  if (prompt.startsWith('-')) return ['the research prompt starts with "-" and would be read as a flag'];
  if (prompt.includes('\u0000')) return ['the research prompt carries a NUL character'];
  if (prompt.length > MAX_RESEARCH_PROMPT_CHARS) {
    return [`the research prompt is ${prompt.length} characters; the most one run may carry is ${MAX_RESEARCH_PROMPT_CHARS}`];
  }
  return [];
}

/** The exact argv one research run uses, or why it may not run. The prompt is the value of `-p`. */
export function researchArgv(
  worker: AuthorisedWorker,
  job: ResearchJob,
): { readonly ok: true; readonly argv: readonly string[] } | { readonly ok: false; readonly problem: string } {
  const problems = [...antigravityArgProblems(worker.args), ...researchPromptProblems(job.prompt)];
  if (problems.length > 0) return { ok: false, problem: `the research worker '${worker.workerId}': ${problems.join('; ')}` };
  // The worker's own print timeout is set a little inside the bound this adapter enforces, so the CLI ends its
  // own run first and writes its answer, when it can.
  const seconds = Math.max(1, Math.floor(worker.timeoutMs / 1000) - 30);
  return {
    ok: true,
    argv: [...worker.args, '-p', job.prompt, '--output-format', 'json', '--print-timeout', `${seconds}s`, ...RESEARCH_MODE],
  };
}

export interface ParsedAntigravityRun {
  readonly status: string;
  readonly response: string;
  readonly turns: number;
  readonly tokens: ResearchTokens;
}

const COUNT_FIELDS = ['input_tokens', 'output_tokens', 'thinking_tokens', 'cache_read_tokens', 'total_tokens'] as const;

/**
 * The one JSON object a print-mode run writes, read into the fields a research record needs. Any other field
 * (the conversation id above all) is ignored and never copied. A value that is not a whole count is refused.
 */
export function parseAntigravityRun(stdout: string): { readonly ok: true; readonly run: ParsedAntigravityRun } | { readonly ok: false; readonly problem: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout.trim());
  } catch {
    return { ok: false, problem: 'the worker did not write one JSON answer' };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, problem: 'the worker answer is not a JSON object' };
  const row = parsed as Record<string, unknown>;
  if (typeof row['status'] !== 'string') return { ok: false, problem: 'the worker answer carries no status' };
  if (typeof row['response'] !== 'string') return { ok: false, problem: 'the worker answer carries no response text' };
  const turns = row['num_turns'];
  if (typeof turns !== 'number' || !Number.isSafeInteger(turns) || turns < 0) return { ok: false, problem: 'num_turns is not a whole count' };
  const usage = row['usage'];
  if (usage === null || typeof usage !== 'object' || Array.isArray(usage)) return { ok: false, problem: 'the worker answer carries no usage record' };
  const u = usage as Record<string, unknown>;
  for (const field of COUNT_FIELDS) {
    const value = u[field];
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return { ok: false, problem: `usage.${field} is not a whole count` };
  }
  return {
    ok: true,
    run: {
      status: row['status'],
      response: row['response'],
      turns,
      tokens: {
        input: u['input_tokens'] as number,
        output: u['output_tokens'] as number,
        thinking: u['thinking_tokens'] as number,
        cacheRead: u['cache_read_tokens'] as number,
        total: u['total_tokens'] as number,
      },
    },
  };
}

/** What actually happened to a research run. A killed or unstarted run is not a run that answered. */
function researchOutcomeFrom(r: ExecResult, timeoutMs: number): ResearchOutcome {
  if (r.failure === 'timeout') return { kind: 'timedOut', afterMs: timeoutMs };
  if (r.failure === 'output-overflow') {
    return { kind: 'refused', detail: 'the research worker produced more output than the runtime will hold, and was ended; its answer is not complete' };
  }
  if (r.failure === 'not-started') {
    return {
      kind: 'refused',
      detail: `the research worker executable could not be started${r.stderr.trim() === '' ? '' : `: ${r.stderr.trim().slice(0, 200)}`} — nothing ran`,
    };
  }
  if (r.code !== 0) {
    return { kind: 'failed', detail: `the research worker exited with code ${r.code}`, exitCode: r.code };
  }
  const parsed = parseAntigravityRun(r.stdout);
  if (!parsed.ok) return { kind: 'failed', detail: parsed.problem, exitCode: r.code };
  if (parsed.run.status !== 'SUCCESS') {
    return { kind: 'failed', detail: `the research worker reported status ${JSON.stringify(parsed.run.status.slice(0, 60))}`, exitCode: r.code };
  }
  return { kind: 'completed', status: 'SUCCESS', response: parsed.run.response, turns: parsed.run.turns, tokens: parsed.run.tokens };
}

/** Why this worker may not run a research job at all, or null: an attempt must be bounded. */
function boundProblem(worker: AuthorisedWorker): string | null {
  const ms = worker.timeoutMs;
  return typeof ms === 'number' && Number.isFinite(ms) && ms > 0
    ? null
    : 'this worker declares no attempt bound, and an attempt that cannot be ended is not one this runtime will start';
}

/** The refusal `start` gives. Exported so the kind-capability table can recognise a reviewer-only refusal by its text. */
export const ANTIGRAVITY_NOT_AN_IMPLEMENTER = 'a research worker is never started as an implementer: it answers research jobs only, and a run it starts would have no brief';
const NEVER_REJOINED = 'a research worker keeps no session to rejoin: each research job is a single run';

export const antigravityCliAdapter: WorkerAdapter = {
  kind: ANTIGRAVITY_CLI,

  start(_sys: System, _worker: AuthorisedWorker, _brief: WorkerBrief, _briefPath: string): WorkerOutcome {
    return { kind: 'refused', detail: ANTIGRAVITY_NOT_AN_IMPLEMENTER };
  },

  rejoin(_sys: System, _worker: AuthorisedWorker, _session: WorkerSession, _brief: WorkerBrief): WorkerOutcome {
    return { kind: 'refused', detail: NEVER_REJOINED };
  },

  research(sys: System, worker: AuthorisedWorker, job: ResearchJob): ResearchOutcome {
    const unbounded = boundProblem(worker);
    if (unbounded !== null) return { kind: 'refused', detail: unbounded };
    if (typeof job.cwd !== 'string' || job.cwd === '') return { kind: 'refused', detail: 'the research job names no working directory' };
    const built = researchArgv(worker, job);
    if (!built.ok) return { kind: 'refused', detail: built.problem };
    return researchOutcomeFrom(
      sys.exec(worker.command, built.argv, {
        // The worker inherits no credential-shaped variable, and runs in the directory the caller named.
        scrubCredentials: true,
        ensureSystemPath: true,
        cwd: job.cwd,
        timeoutMs: worker.timeoutMs,
        maxOutputBytes: MAX_OUTPUT_BYTES,
      }),
      worker.timeoutMs,
    );
  },
};
