/**
 * Usage records (smart-harness Phase 2, design point 6).
 *
 * ONE JSON LINE PER MODEL CALL, appended to `.projectops/usage/YYYY-MM-DD.jsonl` in the governed checkout. The
 * record is written at the seam where an adapter's CLI output is read for its usage, after the call has
 * returned and before the adapter's outcome is built. It changes nothing that is sent to a model, and nothing
 * the caller decides.
 *
 * WHERE. Records go under the installation state directory, not the governed checkout (see `location.ts`).
 *
 * WHAT IS NEVER WRITTEN: prompt text, response text, file contents, provider conversation or thread ids,
 * credentials, e-mail addresses, or local user paths. The record is built from a fixed list of fields
 * (`usageRecordOf`), so a new field cannot leak in by accident.
 *
 * NO GUESSING. A count the CLI did not report is null. A count that is not a whole number is null.
 *
 * A FAILED WRITE NEVER FAILS THE CALL. `observeCall` never throws; it reports a warning and returns.
 *
 * `sessionId` is the loop's brief id (ProjectOS's own, deterministic per phase and commit). It is never a
 * provider session or thread id. The adapter does not know the review round, so `round` is null there.
 */
import type { ExecResult, System } from '../system.js';
import { dayFileIn, usageTargetOf } from './location.js';

export const USAGE_RECORD_SCHEMA = 'projectos.usage-record/1';

export type UsageRole = 'implementer' | 'reviewer' | 'researcher';
/** Which CLI output shape the usage is read from. */
export type UsageFormat = 'claude-json' | 'codex-stream' | 'antigravity-json';

/** Token and turn counts one call reported. Each is null when the CLI did not report it. */
export interface UsageFacts {
  readonly inputTokens: number | null;
  readonly cachedInputTokens: number | null;
  readonly outputTokens: number | null;
  readonly thinkingTokens: number | null;
  readonly turns: number | null;
}

export const NO_USAGE: UsageFacts = { inputTokens: null, cachedInputTokens: null, outputTokens: null, thinkingTokens: null, turns: null };

/** A whole, non-negative count, or null. */
export function wholeCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function objectOf(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/**
 * Claude `--output-format json`: one object. `input_tokens` excludes the cache, so the input total adds the cache
 * write and the cache read (the convention `usage-baseline.mjs` states). If any part is absent the total is null.
 * Claude reports no thinking count, so it is null.
 */
export function claudeUsageFacts(stdout: string): UsageFacts {
  let row: Record<string, unknown> | null;
  try {
    row = objectOf(JSON.parse(stdout.trim()));
  } catch {
    return NO_USAGE;
  }
  if (row === null) return NO_USAGE;
  const u = objectOf(row['usage']) ?? {};
  const fresh = wholeCount(u['input_tokens']);
  const write = wholeCount(u['cache_creation_input_tokens']);
  const read = wholeCount(u['cache_read_input_tokens']);
  return {
    inputTokens: fresh === null || write === null || read === null ? null : fresh + write + read,
    cachedInputTokens: read,
    outputTokens: wholeCount(u['output_tokens']),
    thinkingTokens: null,
    turns: wholeCount(row['num_turns']),
  };
}

/** Antigravity `--output-format json`: one object, `usage` read the same way `parseAntigravityRun` reads it. */
export function antigravityUsageFacts(stdout: string): UsageFacts {
  let row: Record<string, unknown> | null;
  try {
    row = objectOf(JSON.parse(stdout.trim()));
  } catch {
    return NO_USAGE;
  }
  if (row === null) return NO_USAGE;
  const u = objectOf(row['usage']) ?? {};
  return {
    inputTokens: wholeCount(u['input_tokens']),
    cachedInputTokens: wholeCount(u['cache_read_tokens']),
    outputTokens: wholeCount(u['output_tokens']),
    thinkingTokens: wholeCount(u['thinking_tokens']),
    turns: wholeCount(row['num_turns']),
  };
}

/**
 * Codex `exec --json`: a JSONL stream. Turns are the `turn.started` events. The usage is summed over every
 * `turn.completed` in the stream; if any completed turn lacks a count, that count is null (a partial sum would be
 * a guess). Codex input includes the cached input, and reasoning tokens are reported separately.
 */
export function codexUsageFacts(stdout: string): UsageFacts {
  let turnsStarted = 0;
  let completed = 0;
  const sums: { input: number | null; cached: number | null; output: number | null; reasoning: number | null } = { input: 0, cached: 0, output: 0, reasoning: 0 };
  const add = (key: keyof typeof sums, value: number | null): void => {
    const acc = sums[key];
    sums[key] = acc === null || value === null ? null : acc + value;
  };
  for (const line of stdout.split(/\r?\n/)) {
    let ev: Record<string, unknown> | null;
    try {
      ev = objectOf(JSON.parse(line));
    } catch {
      continue;
    }
    if (ev === null) continue;
    if (ev['type'] === 'turn.started') turnsStarted += 1;
    else if (ev['type'] === 'turn.completed') {
      completed += 1;
      const u = objectOf(ev['usage']) ?? {};
      add('input', wholeCount(u['input_tokens']));
      add('cached', wholeCount(u['cached_input_tokens']));
      add('output', wholeCount(u['output_tokens']));
      add('reasoning', wholeCount(u['reasoning_output_tokens']));
    }
  }
  const turns = turnsStarted > 0 ? turnsStarted : null;
  if (completed === 0) return { ...NO_USAGE, turns };
  return { inputTokens: sums.input, cachedInputTokens: sums.cached, outputTokens: sums.output, thinkingTokens: sums.reasoning, turns };
}

export function usageFactsOf(format: UsageFormat, stdout: string): UsageFacts {
  if (format === 'claude-json') return claudeUsageFacts(stdout);
  if (format === 'codex-stream') return codexUsageFacts(stdout);
  return antigravityUsageFacts(stdout);
}

/** What one adapter call knows about itself. Facts come from the CLI output; the rest from the adapter. */
export interface UsageCall {
  readonly ts: string;
  readonly phaseId: string | null;
  readonly sessionId: string | null;
  readonly projectId: string | null;
  readonly role: UsageRole;
  readonly workerId: string;
  readonly kind: string;
  /** `subscription` for every seat the committed registry marks unmetered. A metered route is never written by an adapter. */
  readonly costClass: 'subscription' | 'metered';
  readonly facts: UsageFacts;
  readonly wallMs: number | null;
  readonly exit: number | null;
  readonly ok: boolean;
  readonly round: number | null;
  /** The folder key of the project (tenant and project ids, never a path). Set by the writer, not the adapter. */
  readonly projectKey: string;
}

/** The complete record. Built from this fixed list of fields only. */
export interface UsageRecord {
  readonly schema: typeof USAGE_RECORD_SCHEMA;
  readonly ts: string;
  readonly projectKey: string;
  readonly phaseId: string | null;
  readonly sessionId: string | null;
  readonly role: UsageRole;
  readonly workerId: string;
  readonly kind: string;
  readonly costClass: 'subscription' | 'metered';
  readonly inputTokens: number | null;
  readonly cachedInputTokens: number | null;
  readonly outputTokens: number | null;
  readonly thinkingTokens: number | null;
  readonly turns: number | null;
  readonly wallMs: number | null;
  readonly exit: number | null;
  readonly ok: boolean;
  readonly round: number | null;
}

export function usageRecordOf(call: UsageCall): UsageRecord {
  return {
    schema: USAGE_RECORD_SCHEMA,
    ts: call.ts,
    projectKey: call.projectKey,
    phaseId: call.phaseId,
    sessionId: call.sessionId,
    role: call.role,
    workerId: call.workerId,
    kind: call.kind,
    costClass: call.costClass,
    inputTokens: call.facts.inputTokens,
    cachedInputTokens: call.facts.cachedInputTokens,
    outputTokens: call.facts.outputTokens,
    thinkingTokens: call.facts.thinkingTokens,
    turns: call.facts.turns,
    wallMs: call.wallMs,
    exit: call.exit,
    ok: call.ok,
    round: call.round,
  };
}

/**
 * Append one record for one call. Never throws and never changes the caller's result. A failure becomes a warning
 * with a fixed reason (no path, no value) and returns false.
 */
export function observeCall(sys: System, target: { readonly dir: string; readonly projectKey: string } | null, call: Omit<UsageCall, 'projectKey'>): boolean {
  const refuse = (reason: string): false => {
    process.emitWarning(`usage record not written: ${reason}`, 'UsageRecordWarning');
    return false;
  };
  try {
    if (target === null) return refuse('no installation state location is known');
    if (typeof sys.appendText !== 'function') return refuse('this System cannot append');
    const line = `${JSON.stringify(usageRecordOf({ ...call, projectKey: target.projectKey }))}\n`;
    return sys.appendText(dayFileIn(target.dir, call.ts), line) ? true : refuse('the append did not complete');
  } catch {
    return refuse('the record could not be built or written');
  }
}

/** What `recordedExec` needs to know about one call. */
export interface CallMeta {
  readonly projectId: string | null;
  readonly phaseId: string | null;
  readonly sessionId: string | null;
  readonly role: UsageRole;
  readonly workerId: string;
  readonly kind: string;
  readonly format: UsageFormat;
}

/** The meta of a call made for a brief: the phase and the brief id, and the governed checkout the brief names. */
export function briefCallMeta(
  brief: { readonly projectId: string; readonly repository: { readonly root: string }; readonly phase: { readonly phaseId: string }; readonly briefId: string },
  worker: { readonly workerId: string; readonly kind: string },
  role: UsageRole,
  format: UsageFormat,
): CallMeta {
  // Read defensively: this runs before the call, and a brief missing a field must never break the call. A missing
  // field is recorded as null.
  const b = brief as Partial<{ projectId: string; repository: { root: string }; phase: { phaseId: string }; briefId: string }> | null | undefined;
  return {
    projectId: typeof b?.projectId === 'string' ? b.projectId : null,
    phaseId: typeof b?.phase?.phaseId === 'string' ? b.phase.phaseId : null,
    sessionId: typeof b?.briefId === 'string' ? b.briefId : null,
    role,
    workerId: worker.workerId,
    kind: worker.kind,
    format,
  };
}

/**
 * The meta of a research call. A research job names an empty scratch directory outside the governed checkout, so the
 * governed checkout is the one this CLI runs in, not the job's directory.
 */
export function researchCallMeta(worker: { readonly workerId: string; readonly kind: string }, format: UsageFormat): CallMeta {
  return { projectId: null, phaseId: null, sessionId: null, role: 'researcher', workerId: worker.workerId, kind: worker.kind, format };
}

/** The System clock, or null when it cannot be read. Never throws. */
export function safeNow(sys: System): string | null {
  try {
    const t = sys.now();
    return typeof t === 'string' ? t : null;
  } catch {
    return null;
  }
}

/**
 * Record one finished exec. Never throws and never changes `r`. `startedAt` is the clock reading taken before the call.
 */
export function recordExec(sys: System, meta: CallMeta, startedAt: string | null, r: ExecResult): void {
  try {
    if (startedAt === null) return refuseRecord('the call could not be timed');
    const endedAt = safeNow(sys);
    const from = Date.parse(startedAt);
    const to = endedAt === null ? Number.NaN : Date.parse(endedAt);
    observeCall(sys, usageTargetOf(sys, meta.projectId), {
      ts: startedAt,
      projectId: meta.projectId,
      phaseId: meta.phaseId,
      sessionId: meta.sessionId,
      role: meta.role,
      workerId: meta.workerId,
      kind: meta.kind,
      costClass: 'subscription',
      facts: usageFactsOf(meta.format, r.stdout),
      wallMs: Number.isFinite(from) && Number.isFinite(to) && to >= from ? to - from : null,
      exit: r.failure === undefined && r.code >= 0 ? r.code : null,
      ok: r.failure === undefined && r.code === 0,
      round: null,
    });
  } catch {
    refuseRecord('the call could not be read');
  }
}

function refuseRecord(reason: string): void {
  process.emitWarning(`usage record not written: ${reason}`, 'UsageRecordWarning');
}

/**
 * Run one adapter call and record its usage. The call's ExecResult is returned unchanged, so the caller's outcome is
 * exactly what it would have been without this. A call that never started writes nothing.
 */
export function recordedExec(sys: System, meta: CallMeta, exec: () => ExecResult): ExecResult {
  const startedAt = safeNow(sys);
  const r = exec();
  if (r.failure === 'not-started') return r;
  recordExec(sys, meta, startedAt, r);
  return r;
}

