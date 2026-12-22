/**
 * Producers, internal first (docs/decision-inbox-design.md §4, §10 Phase 3).
 *
 * Three producers raise internal cards:
 *   - a required check that did not pass (a failed or broken validator, or a check that ran past its time),
 *   - a phase whose check record is missing or unreadable (the missing-evidence case of local CI),
 *   - a seat that is signed out or at its usage cap.
 *
 * THE TEXT COMES FROM FIXED TEMPLATES. Every owner-facing word is a constant in this file. Tool output
 * (a check's output, a seat's stdout or stderr) is never copied into a card. It is read once, by
 * `seatFailureOfOutput`, which returns one of two closed values and nothing else. Identifiers from the
 * tooling (check ids, phase ids, seat ids) are accepted only when they match a strict pattern, and they go
 * into the card's source reference, never into its wording.
 *
 * Pure: each function returns a card draft (`CreateCardInput`) or a refusal. Writing it, deduplicating it
 * and voiding a changed one is the agent's store (`raiseCard` in inboxStore.ts). Nothing here changes what
 * a check, a validator, an adapter or the loop decides.
 */
import type { Result } from '../types.js';
import { ok, err } from '../types.js';
import type { CreateCardInput } from './card.js';
import { checkPlainEnglish } from './plainEnglish.js';

/** Who is raising the card, and when. The id is supplied by the caller (sortable, unique). */
export interface ProducerContext {
  readonly id: string;
  readonly tenantId: string;
  readonly project: string;
  /** The producer's name (a fixed name, not tool output). */
  readonly employee: string;
  /** A UTC instant, `YYYY-MM-DDTHH:MM:SS.sssZ`. */
  readonly createdAt: string;
}

/** A check that did not pass. `timed-out` is a check stopped at its bound (it has not passed). */
export const CHECK_OUTCOMES = ['failed', 'timed-out'] as const;
export type CheckOutcome = (typeof CHECK_OUTCOMES)[number];

/** The seats the inbox knows by name. A seat not in this list is refused. */
export const SEAT_NAMES = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
} as const;
export type SeatId = keyof typeof SEAT_NAMES;

/** The two seat failures a card is raised for. Anything else raises no card in this phase. */
export const SEAT_FAILURES = ['signed-out', 'rate-cap'] as const;
export type SeatFailure = (typeof SEAT_FAILURES)[number];

/** Ids from the tooling: a short plain token, nothing that could carry a sentence. */
const TOOL_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const PHASE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
/** An evidence reference: printable text, one line, bounded. Shown only in the card's source reference. */
const EVIDENCE_REF = /^[^\u0000-\u001f\u007f]{1,300}$/;

/** Whole-text outputs are read only this far. A seat's output is classified, never displayed. */
const OUTPUT_READ_LIMIT = 20_000;

const SIGNED_OUT_OUTPUT = /\b(not logged in|not signed in|please (log|sign) in|login required|not authenticated|unauthorized|401)\b/i;
const RATE_CAP_OUTPUT = /\b(rate limit(ed)?|usage limit|usage cap|too many requests|429)\b/i;

/**
 * Read a seat's output and say which failure it is, if any. The text is only tested; nothing from it is
 * returned. A failure this phase does not name returns null, and no card is raised.
 */
export function seatFailureOfOutput(text: string): SeatFailure | null {
  const head = typeof text === 'string' ? text.slice(0, OUTPUT_READ_LIMIT) : '';
  if (SIGNED_OUT_OUTPUT.test(head)) return 'signed-out';
  if (RATE_CAP_OUTPUT.test(head)) return 'rate-cap';
  return null;
}

/**
 * The broker's own failure reason, mapped to a seat failure. Only the named reasons raise a card. The reason is
 * taken as a plain string, not the broker's type: the inbox does not import the model broker (validators PP-24 and
 * PR-8 keep the broker behind its barrel), so the broker's reason names are matched here as text.
 */
export function seatFailureOfReason(reason: string): SeatFailure | null {
  if (reason === 'authentication') return 'signed-out';
  if (reason === 'rate_limit' || reason === 'upstream_rate_limit') return 'rate-cap';
  return null;
}

function contextProblem(ctx: ProducerContext): string | null {
  if (typeof ctx.employee !== 'string' || !TOOL_ID.test(ctx.employee)) return 'the producer name is not a plain id';
  if (typeof ctx.project !== 'string' || !TOOL_ID.test(ctx.project)) return 'the project is not a plain id';
  return null;
}

interface Draft {
  readonly kind: string;
  readonly what: string;
  readonly why: string;
  readonly summary: string;
  readonly risk: 'low' | 'medium';
  readonly details: Readonly<Record<string, string | number | boolean>>;
  readonly phaseId: string | undefined;
  readonly ruleId: string;
  readonly evidenceRefs: readonly string[];
}

/**
 * Build the card input from a template. The owner-facing words are checked here as well as by `createCard`:
 * the summary is shown in full, so it passes the same plain-English check as what and why.
 */
function draft(ctx: ProducerContext, d: Draft): Result<CreateCardInput> {
  const bad = contextProblem(ctx);
  if (bad !== null) return err(bad);
  const violations = checkPlainEnglish({ summary: d.summary });
  if (violations.length > 0) return err(violations.map((v) => v.message).join('; '));
  return ok({
    id: ctx.id,
    tenantId: ctx.tenantId,
    project: ctx.project,
    employee: ctx.employee,
    category: 'internal',
    kind: d.kind,
    what: d.what,
    why: d.why,
    cost: { amountPence: 0, display: '£0' },
    risk: d.risk,
    reversible: true,
    exactPayload: { type: 'action', summary: d.summary, details: d.details },
    sourceRef: {
      ...(d.phaseId === undefined ? {} : { phaseId: d.phaseId }),
      ruleId: d.ruleId,
      evidenceRefs: [...d.evidenceRefs],
    },
    createdAt: ctx.createdAt,
  });
}

export interface CheckFailureInput {
  /** The phase the check belongs to (a plain id). */
  readonly phaseId: string;
  /** The check's configured id (a plain id). Never shown; it goes into the source reference. */
  readonly checkId: string;
  readonly outcome: CheckOutcome;
  /** Where the record of the failed run lives (a reference, never its content). */
  readonly evidenceRef: string | null;
}

/** A required check did not pass: the card for a failed or broken validator, or a check stopped at its bound. */
export function createCheckFailureCard(ctx: ProducerContext, input: CheckFailureInput): Result<CreateCardInput> {
  if (!PHASE_ID.test(input.phaseId)) return err('the phase id is not a plain id');
  if (!TOOL_ID.test(input.checkId)) return err('the check id is not a plain id');
  if (!(CHECK_OUTCOMES as readonly string[]).includes(input.outcome)) return err('the check outcome is not one this inbox knows');
  if (input.evidenceRef !== null && !EVIDENCE_REF.test(input.evidenceRef)) return err('the evidence reference is not plain text');
  const why = input.outcome === 'timed-out' ? 'The check did not finish in its time, so it counts as not passed.' : 'The check ran and reported a failure.';
  return draft(ctx, {
    kind: 'ci-failed',
    what: 'A required check did not pass, so this phase cannot move on.',
    why,
    summary: 'This phase stays on hold until its checks pass.',
    risk: 'medium',
    details: { phase: input.phaseId, outcome: input.outcome },
    phaseId: input.phaseId,
    ruleId: `check:${input.checkId}`,
    evidenceRefs: input.evidenceRef === null ? [] : [input.evidenceRef],
  });
}

export interface EvidenceMissingInput {
  readonly phaseId: string;
  /** `missing`: no record was there. `unreadable`: a record was there but could not be read. */
  readonly reason: 'missing' | 'unreadable';
  /** Where the record was expected (a reference). */
  readonly evidenceRef: string | null;
}

/** A phase's check record is missing or unreadable, so nothing shows its checks ran. */
export function createEvidenceMissingCard(ctx: ProducerContext, input: EvidenceMissingInput): Result<CreateCardInput> {
  if (!PHASE_ID.test(input.phaseId)) return err('the phase id is not a plain id');
  if (input.reason !== 'missing' && input.reason !== 'unreadable') return err('the evidence reason is not one this inbox knows');
  if (input.evidenceRef !== null && !EVIDENCE_REF.test(input.evidenceRef)) return err('the evidence reference is not plain text');
  return draft(ctx, {
    kind: 'ci-evidence-missing',
    what:
      input.reason === 'missing'
        ? 'The check record for this phase is missing, so nothing shows the checks ran.'
        : 'The check record for this phase cannot be read, so nothing shows the checks ran.',
    why: 'Without a readable record, the phase cannot be judged.',
    summary: 'This phase stays on hold until a readable check record exists.',
    risk: 'medium',
    details: { phase: input.phaseId, record: input.reason },
    phaseId: input.phaseId,
    ruleId: `evidence:${input.reason}`,
    evidenceRefs: input.evidenceRef === null ? [] : [input.evidenceRef],
  });
}

/** A seat is signed out or at its usage cap. The owner's words come from these fixed templates only. */
export function createSeatFailureCard(ctx: ProducerContext, seat: SeatId, failure: SeatFailure): Result<CreateCardInput> {
  if (!Object.prototype.hasOwnProperty.call(SEAT_NAMES, seat)) return err('that seat is not one this inbox knows');
  if (!(SEAT_FAILURES as readonly string[]).includes(failure)) return err('the seat failure is not one this inbox knows');
  const name = SEAT_NAMES[seat];
  if (failure === 'signed-out') {
    return draft(ctx, {
      kind: 'seat-logged-out',
      what: `${name} is signed out, so its work is paused.`,
      why: 'Nothing is lost. Sign in to continue.',
      summary: 'Work on this seat stays paused until it is signed in again.',
      risk: 'low',
      details: { seat },
      phaseId: undefined,
      ruleId: `seat:${seat}:signed-out`,
      evidenceRefs: [],
    });
  }
  return draft(ctx, {
    kind: 'rate-cap',
    what: `${name} has reached its usage cap for now, so its work is paused.`,
    why: 'Nothing is lost. The work carries on once the cap resets.',
    summary: 'Work on this seat stays paused until its usage cap resets.',
    risk: 'low',
    details: { seat },
    phaseId: undefined,
    ruleId: `seat:${seat}:rate-cap`,
    evidenceRefs: [],
  });
}
