/**
 * THE CURRENT RUN, from the work record (UI-1c). The page shows what `.projectops/work.v1.json` says the run last recorded,
 * through closed vocabularies only, labelled as the last recorded checkpoint and not confirmed against git.
 *
 *   * The record is read through the page's narrowed System (narrow.ts), after its file state is checked: a regular file,
 *     one name, no bigger than the state limit. Absent, refused, over the allowance, malformed, or of another project each
 *     get their own plain message. The reader's own problem text is never shown (it can carry file text).
 *   * Every field the page shows is checked at run time as unknown data. Stop codes are looked up in a table, never
 *     echoed. The phase id passes the phase-id validator and the single-line path. The checkpoint time passes the strict
 *     UTC validator. The attempt is a non-negative safe integer or not shown.
 *   * NOTHING ELSE IS SHOWN: no stop detail, candidate action, session id, gate decision or other free text (C6). A new
 *     field needs its own contract.
 *   * It reads nothing else, writes nothing, and decides nothing. It does not touch the state-file status: the page shows
 *     both, each on its own row.
 */
import { inbox as core } from '@projectos/core';
import type { LoopStopCode } from '../loop/outcome.js';
import { readWorkRecord, workRecordPath, type WorkRecord } from '../loop/workRecord.js';
import { isSafePhaseId } from '../phaseStore.js';
import type { Budget, GatherLimits, NarrowedSystem } from './narrow.js';
import { inertPlain } from './text.js';

/** The constant line on every run row: what the page can and cannot say about the record (C7, F3). */
export const RUN_PROVENANCE = 'Last recorded checkpoint, from the project work file. What is happening right now is not verified. It is not confirmed against git.';
/**
 * The caveat for a run row with no record, or a record that could not be read. It does not say "last recorded checkpoint", because
 * no checkpoint exists to show; it keeps the two caveat sentences, so every run row still carries the not-verified facts.
 */
export const RUN_PROVENANCE_NO_RECORD = 'What is happening right now is not verified. It is not confirmed against git.';
/** The owner line, shown only when the record says the owner is needed (C5, F3). */
export const OWNER_NEEDED = 'The record says the owner is needed.';
/** The stop phrase for an unknown code, or a code the table does not hold. The code itself is never shown (C3, F2, F5). */
export const UNNAMED_STOP = 'a stop this page does not name';
/** The stop phrase for a BLOCKED record that carries no code (C3). */
export const NO_CODE_STOP = 'stopped, no code recorded';
/** The phase shown when the record's phase id is not one this page can name (F2). */
export const UNNAMED_PHASE = 'a phase this page cannot name';
/** The longest phase id the page shows. A longer one is not named (F2). */
export const PHASE_SHOWN_MAX = 128;

/** The fixed reasons a run is not shown. Each is a constant; none carries file text (F1). */
export const RUN_REASONS = {
  notAFile: 'the work record is not a regular file, so it is not read',
  linked: 'the work record is a link, a junction or has another name, so it is not read',
  oversized: 'the work record is larger than this page reads',
  malformed: 'the work record is malformed or of another version',
  unreadable: 'the work record could not be read',
  otherProject: 'the work record names another project',
  badField: 'the work record holds a value this page cannot read',
} as const;

/** One phrase per stop code (F5). Exhaustive over `LoopStopCode`, so a new code is a compile error until it has a phrase. */
export const STOP_PHRASES: Readonly<Record<LoopStopCode, string>> = {
  UNRESOLVED_CRITICAL_OR_HIGH: 'critical or high-risk findings remain unresolved',
  PROTECTED_EFFECT: 'a protected effect was reported',
  EFFECTS_NOT_ATTESTED: 'required effects were not attested',
  OWNER_GATE: 'an owner decision was required',
  SCOPE_DECISION: 'a scope or safety condition stopped continuation',
  CORRECTION_EXHAUSTED: 'correction stopped with unresolved work or findings',
  WORKER_REFUSED: 'the worker attempt did not complete successfully',
  WORKER_TIMED_OUT: 'the worker exceeded its time allowance',
  DOCTOR_PREFLIGHT_FAILED: 'the machine was not ready for autonomous work',
  REVIEW_OUTSTANDING: 'a required review was not established',
  CONTINUATION_READY: 'technical continuation was ready for a decision or remained outstanding',
};

/**
 * The plain phrase for a stop code. Only an OWN key of the table is looked up, so `constructor` or `__proto__` from the file
 * is not a phrase (F2). Anything else is the fixed unnamed phrase, never the code text.
 */
export function stopPhraseOf(code: string): string {
  return Object.prototype.hasOwnProperty.call(STOP_PHRASES, code) ? STOP_PHRASES[code as LoopStopCode] : UNNAMED_STOP;
}

export type RunKey = 'in-flight' | 'waiting' | 'approved' | 'blocked' | 'finished' | 'unknown';

/** Work states that are still moving. Shown as "in flight (last recorded)" (C2, F3). */
const IN_FLIGHT: ReadonlySet<string> = new Set(['QUEUED', 'PLANNING', 'RESUMING', 'EXECUTING', 'WAITING_AI', 'VALIDATING', 'CORRECTION_REQUIRED']);
/** States for which the last recorded stop is shown. The writer does not clear a stale code on later progress (F3). */
const STOP_SHOWN: ReadonlySet<string> = new Set(['BLOCKED', 'WAITING_OWNER', 'AWAITING_GATE', 'CORRECTION_REQUIRED']);

/**
 * The closed mapping from a work state to the run's status (C2, F4). "Done" and "failed" are not producible from this
 * record, and no state here maps to them. An unrecognised state is unknown, never a guess.
 */
export function runStatusOf(state: string): { readonly key: RunKey; readonly label: string } {
  if (IN_FLIGHT.has(state)) return { key: 'in-flight', label: 'In flight (last recorded)' };
  switch (state) {
    case 'AWAITING_GATE':
      return { key: 'waiting', label: 'Waiting for a gate decision (last recorded)' };
    case 'WAITING_OWNER':
      return { key: 'waiting', label: 'Waiting for the owner (last recorded)' };
    case 'GATE_APPROVED':
      return { key: 'approved', label: 'Approved by the gate (last recorded). Approval is not yet action.' };
    case 'BLOCKED':
      return { key: 'blocked', label: 'Blocked (last recorded)' };
    case 'COMPLETE':
      return { key: 'finished', label: 'Run finished; closure is tracked separately (not confirmed done)' };
    default:
      return { key: 'unknown', label: 'Not recorded' };
  }
}

/** One run, as the page may show it. Every field is one of the closed forms above, or a checked value. */
export interface RunRecord {
  readonly key: RunKey;
  readonly label: string;
  /** The phase id, or UNNAMED_PHASE. */
  readonly phase: string;
  /** The attempt, a non-negative safe integer, or null (not shown). */
  readonly attempt: number | null;
  /** The record's checkpoint time, strictly valid, or null (not shown). It is a checkpoint, never a "waiting since". */
  readonly checkpoint: string | null;
  /** The stop phrase, shown only in the states of STOP_SHOWN; null otherwise. */
  readonly stop: string | null;
  /** True only when the record says the owner is needed (C5). */
  readonly ownerNeeded: boolean;
}

export type RunOutcome =
  | { readonly kind: 'recorded'; readonly run: RunRecord }
  | { readonly kind: 'absent' }
  | { readonly kind: 'unavailable'; readonly reason: string };

const unavailable = (reason: string): RunOutcome => ({ kind: 'unavailable', reason });

/**
 * The run row's fields, from a record that `readWorkRecord` has accepted. The checks here are the ones the reader does not make:
 * the stop code's type, the attempt, the time and the phase id. A stop code that is neither null nor text makes the record
 * unreadable, not a guess (F2).
 */
export function recordedRunOf(r: WorkRecord): RunOutcome {
  const code: unknown = r.lastStopCode;
  if (code !== null && typeof code !== 'string') return unavailable(RUN_REASONS.badField);
  const status = runStatusOf(r.state);
  const phase =
    typeof r.phaseId === 'string' && isSafePhaseId(r.phaseId) && r.phaseId.length <= PHASE_SHOWN_MAX
      ? inertPlain(r.phaseId).slice(0, PHASE_SHOWN_MAX)
      : UNNAMED_PHASE;
  const attempt = typeof r.attempt === 'number' && Number.isSafeInteger(r.attempt) && r.attempt >= 0 ? r.attempt : null;
  const checkpoint = typeof r.updatedAt === 'string' && core.utcInstantMs(r.updatedAt) !== null ? r.updatedAt : null;
  let stop: string | null = null;
  if (STOP_SHOWN.has(r.state)) {
    if (typeof code === 'string') stop = stopPhraseOf(code);
    else if (r.state === 'BLOCKED') stop = NO_CODE_STOP;
  }
  return {
    kind: 'recorded',
    run: { key: status.key, label: status.label, phase, attempt, checkpoint, stop, ownerNeeded: r.ownerRequired === true },
  };
}

/**
 * The current run of this checkout's project, or why it is not shown. It reads ONLY the work record, through the narrowed
 * System, and never throws. A spent allowance is named as spent, never as "no record" (F6, F7).
 */
export function runOf(nar: NarrowedSystem, root: string, project: string, budget: Budget, limits: Pick<GatherLimits, 'stateBytes'>): RunOutcome {
  // Checked before any claim of absence: a spent allowance is not reported as "not recorded".
  const before = budget.spentReason();
  if (before !== null) return unavailable(before);

  const st = nar.fileState(workRecordPath(root));
  if (st.kind === 'nothing') return { kind: 'absent' };
  if (st.kind !== 'file') return unavailable(RUN_REASONS.notAFile);
  if (st.links !== 1) return unavailable(RUN_REASONS.linked);
  if (st.size > limits.stateBytes) return unavailable(RUN_REASONS.oversized);

  let read: ReturnType<typeof readWorkRecord>;
  try {
    read = readWorkRecord(nar.sys, root);
  } catch {
    return unavailable(RUN_REASONS.unreadable);
  }
  // The deadline is checked after the read, so a read that crossed the allowance is not shown as whole (F6, F8).
  budget.checkTime();
  const after = budget.spentReason();
  if (after !== null) return unavailable(after);
  if (!read.ok) return unavailable(RUN_REASONS.malformed);
  if (read.value === null) return unavailable(RUN_REASONS.unreadable);
  if (read.value.projectId !== project) return unavailable(RUN_REASONS.otherProject);
  return recordedRunOf(read.value);
}
