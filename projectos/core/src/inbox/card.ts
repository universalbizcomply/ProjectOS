/**
 * Decision card core: types, payload-hash binding, states, expiry.
 *
 * Phase 1 of the decision inbox (docs/decision-inbox-design.md §10.1):
 * a card can be created, validated, decided and expired in tests, and a
 * jargon card is refused. No UI, no producers beyond this core API.
 *
 * Principles enforced here:
 * - The card is the contract: approval binds to the exact payload hash shown.
 *   A changed payload voids the card; the executor check refuses mismatches.
 * - Plain English is enforced at creation (see plainEnglish.ts).
 * - Money cards are always individual: a money card carries exactly one
 *   payment, and bulk approval of money is refused by the core.
 * - Silence is not approval: an expired card does nothing and cannot be
 *   decided or executed.
 * - Irreversible cards carry the plain banner text and need a second
 *   confirmation, as do money cards above the threshold.
 *
 * Pure transforms only, matching core conventions: nothing here performs
 * the underlying action or touches I/O. Persistence is Phase 2.
 */
import { createHash } from 'node:crypto';
import type { Result } from '../types.js';
import { ok, err } from '../types.js';
import { checkPlainEnglish } from './plainEnglish.js';

export type CardCategory = 'money' | 'client' | 'internal';

export type CardState =
  | 'waiting'
  | 'approved'
  | 'done'
  | 'failed'
  | 'rejected'
  | 'returned'
  | 'expired'
  | 'void';

export type CardRisk = 'low' | 'medium' | 'high';

export type PayloadType = 'message' | 'payment' | 'change' | 'action';

/** The exact thing being approved, shown in full on the card. */
export interface ExactPayload {
  readonly type: PayloadType;
  /** e.g. 'whatsapp' | 'email' for messages; free-form for other types. */
  readonly channel?: string;
  readonly recipientDisplay?: string;
  /** Exact message text, exactly as it will be sent. */
  readonly body?: string;
  /** Exact amount for payments, in pence. */
  readonly amountPence?: number;
  /** Who gets paid, for payments. */
  readonly payeeDisplay?: string;
  /** Exact change/action summary in plain English. */
  readonly summary?: string;
  /** Extra exact fields the executor needs; part of the hash. */
  readonly details?: Readonly<Record<string, string | number | boolean>>;
}

export interface CardCost {
  readonly amountPence: number;
  readonly display: string;
}

export interface CardSourceRef {
  readonly phaseId?: string;
  readonly ruleId?: string;
  readonly evidenceRefs: readonly string[];
}

export type DecisionAction = 'approve' | 'not-approve' | 'feedback';

export interface CardDecision {
  readonly action: DecisionAction;
  readonly by: string;
  readonly at: string;
  readonly feedbackText: string | null;
  readonly feedbackAudioRef: string | null;
  /** Must equal the card payloadHash; checked again at execute time. */
  readonly payloadHashApproved: string;
}

export interface DecisionCard {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly tenantId: string;
  readonly project: string;
  readonly employee: string;
  readonly category: CardCategory;
  readonly kind: string;
  readonly what: string;
  readonly why: string;
  readonly cost: CardCost;
  readonly risk: CardRisk;
  readonly reversible: boolean;
  readonly exactPayload: ExactPayload;
  readonly payloadHash: string;
  readonly sourceRef: CardSourceRef;
  readonly state: CardState;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly supersedes: string | null;
  readonly decision: CardDecision | null;
}

/** Plain banner for irreversible cards. Words, not just colour. */
export const IRREVERSIBLE_BANNER = 'This cannot be undone.';

/** Default money second-confirmation threshold: £500 (design §12.2). */
export const DEFAULT_MONEY_CONFIRM_THRESHOLD_PENCE = 50_000;

/** Expiry defaults by category (design §3.1). */
export const EXPIRY_HOURS: Readonly<Record<CardCategory, number>> = {
  money: 7 * 24,
  client: 24,
  internal: 7 * 24,
};

/** Deterministic JSON: sorted keys, so the hash binds to content, not order. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
    .join(',')}}`;
}

/** Hash of the exact payload; approval binds to this. */
export function hashPayload(payload: ExactPayload): string {
  const digest = createHash('sha256').update(canonicalJson(payload), 'utf8').digest('hex');
  return `sha256:${digest}`;
}

export interface CreateCardInput {
  readonly id: string;
  readonly tenantId: string;
  readonly project: string;
  readonly employee: string;
  readonly category: CardCategory;
  readonly kind: string;
  readonly what: string;
  readonly why: string;
  readonly cost: CardCost;
  readonly risk: CardRisk;
  readonly reversible: boolean;
  readonly exactPayload: ExactPayload;
  readonly sourceRef: CardSourceRef;
  readonly createdAt: string;
  /** Override expiry; defaults by category. */
  readonly expiresAt?: string;
  readonly supersedes?: string | null;
}

function validatePayload(input: CreateCardInput): string | null {
  const p = input.exactPayload;
  if (input.category === 'money') {
    if (p.type !== 'payment') {
      return 'A money card must carry exactly one payment';
    }
    // A SAFE INTEGER ONLY (Codex review round 4, F2): past 2^53 two different amounts read as the same number.
    if (p.amountPence === undefined || !Number.isSafeInteger(p.amountPence) || p.amountPence <= 0) {
      return 'A money card must show an exact amount in pence, above zero';
    }
    if (input.cost.amountPence !== p.amountPence) {
      return 'The cost shown must equal the exact payment amount';
    }
    if (!p.payeeDisplay || p.payeeDisplay.trim().length === 0) {
      return 'A money card must show who gets paid';
    }
  }
  if (p.type === 'payment' && input.category !== 'money') {
    return 'A payment must be a money card, never bundled into another category';
  }
  if (p.type === 'message' && (!p.body || p.body.trim().length === 0)) {
    return 'A message card must show the exact message text in full';
  }
  if ((p.type === 'change' || p.type === 'action') && (!p.summary || p.summary.trim().length === 0)) {
    return 'A change or action card must show exactly what will happen';
  }
  // A DETAIL NUMBER IS A WHOLE NUMBER (Codex review round 8, F3): a decimal is stored as a binary fraction,
  // so two different decimals can read as one number and share a fingerprint. A decimal is written as text.
  for (const [key, value] of Object.entries(p.details ?? {})) {
    if (typeof value === 'number' && !Number.isSafeInteger(value)) {
      return `The detail ${JSON.stringify(key.slice(0, 40))} must be a whole number; write a decimal as text`;
    }
  }
  return null;
}

/**
 * Create a waiting card. Refuses jargon, malformed money cards, and any
 * card whose shown cost does not match the exact payload.
 */
export function createCard(input: CreateCardInput): Result<DecisionCard> {
  const violations = checkPlainEnglish({ what: input.what, why: input.why });
  if (violations.length > 0) {
    return err(violations.map((v) => v.message).join('; '));
  }
  const payloadProblem = validatePayload(input);
  if (payloadProblem !== null) {
    return err(payloadProblem);
  }
  const created = utcInstantMs(input.createdAt);
  if (created === null) {
    return err(`createdAt is not a valid time: ${shownTime(input.createdAt)}; write it in UTC, like 2026-12-21T09:00:00Z`);
  }
  const expiresAt =
    input.expiresAt ??
    new Date(created + EXPIRY_HOURS[input.category] * 3_600_000).toISOString();
  const expires = utcInstantMs(expiresAt);
  if (expires === null) {
    return err(`expiresAt is not a valid time: ${shownTime(expiresAt)}; write it in UTC, like 2026-12-21T09:00:00Z`);
  }
  if (expires <= created) {
    return err('A card must expire after it is created');
  }
  return ok({
    schemaVersion: 1,
    id: input.id,
    tenantId: input.tenantId,
    project: input.project,
    employee: input.employee,
    category: input.category,
    kind: input.kind,
    what: input.what,
    why: input.why,
    cost: input.cost,
    risk: input.risk,
    reversible: input.reversible,
    exactPayload: input.exactPayload,
    payloadHash: hashPayload(input.exactPayload),
    sourceRef: input.sourceRef,
    state: 'waiting',
    createdAt: input.createdAt,
    expiresAt,
    supersedes: input.supersedes ?? null,
    decision: null,
  });
}

/**
 * ONE INSTANT, ONE WAY OF WRITING IT (Codex review round 7, F1 and F2). A card's times are exact UTC instants,
 * `YYYY-MM-DDTHH:MM:SS[.sss]Z`, and nothing else: a time with no zone means a different moment on another
 * machine, and the looser forms `Date.parse` accepts can carry text (even terminal control sequences) that
 * would then be shown to the owner. A calendar date that does not exist (30 February) is refused too.
 */
const UTC_INSTANT = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d{1,3})?Z$/;

export function utcInstantMs(text: string): number | null {
  const m = typeof text === 'string' ? UTC_INSTANT.exec(text) : null;
  if (m === null) return null;
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString().slice(0, 19) === m[1] ? ms : null;
}

/** A refused time is quoted, short and escaped in the error, never echoed raw. */
const shownTime = (text: string): string => JSON.stringify(String(text).slice(0, 40));

/** A card's expiry as it is shown: the exact UTC instant, or plain words when it cannot be read. Never the raw text. */
export function expiryShown(card: DecisionCard): string {
  const ms = utcInstantMs(card.expiresAt);
  return ms === null ? 'an unreadable time' : new Date(ms).toISOString();
}

/** A card whose expiry cannot be read counts as expired: it fails closed, never open. */
export function isExpired(card: DecisionCard, nowIso: string): boolean {
  const expires = utcInstantMs(card.expiresAt);
  const now = Date.parse(nowIso);
  return expires === null || Number.isNaN(now) || now >= expires;
}

/** Expire a waiting card. Nothing happens; silence is not approval. */
export function expireCard(card: DecisionCard, nowIso: string): Result<DecisionCard> {
  if (card.state !== 'waiting') {
    return err(`Card ${card.id} is ${card.state}, not waiting; it cannot expire`);
  }
  if (!isExpired(card, nowIso)) {
    return err(`Card ${card.id} has not reached its expiry time`);
  }
  return ok({ ...card, state: 'expired' });
}

/**
 * An approval lapses at the card's expiry if it was not carried out by then (design §8: an approval for a
 * card that has since expired does not execute). The card becomes `expired`; its decision is kept, so the
 * record still shows it was approved, and when.
 */
export function lapseApproval(card: DecisionCard, nowIso: string): Result<DecisionCard> {
  if (card.state !== 'approved' || card.decision === null) {
    return err(`Card ${card.id} is ${card.state}; only an approved card's approval can lapse`);
  }
  if (!isExpired(card, nowIso)) {
    return err(`Card ${card.id} has not reached its expiry time`);
  }
  return ok({ ...card, state: 'expired' });
}

/** Void a card whose payload changed after creation. Never decidable. */
export function voidCard(card: DecisionCard): Result<DecisionCard> {
  if (card.state !== 'waiting' && card.state !== 'approved') {
    return err(`Card ${card.id} is ${card.state}; only waiting or approved cards can be voided`);
  }
  return ok({ ...card, state: 'void' });
}

export interface DecideCardOptions {
  readonly feedbackText?: string | null;
  readonly feedbackAudioRef?: string | null;
  /** Second confirmation tap, required for irreversible / large money. */
  readonly secondConfirmation?: boolean;
  readonly moneyConfirmThresholdPence?: number;
}

/** Whether approving this card needs the second confirmation tap. */
export function needsSecondConfirmation(
  card: DecisionCard,
  thresholdPence: number = DEFAULT_MONEY_CONFIRM_THRESHOLD_PENCE,
): boolean {
  if (!card.reversible) return true;
  return card.category === 'money' && card.cost.amountPence > thresholdPence;
}

/**
 * Decide a waiting card: approve, not approve, or give feedback.
 * Expired cards cannot be decided. Approval records the payload hash
 * approved, binding the decision to exactly what was shown.
 */
export function decideCard(
  card: DecisionCard,
  action: DecisionAction,
  by: string,
  atIso: string,
  opts: DecideCardOptions = {},
): Result<DecisionCard> {
  if (card.state !== 'waiting') {
    return err(`Card ${card.id} is ${card.state}; only waiting cards can be decided`);
  }
  if (isExpired(card, atIso)) {
    return err(`Card ${card.id} has expired; nothing was done`);
  }
  if (action === 'feedback' && !opts.feedbackText && !opts.feedbackAudioRef) {
    return err('Feedback needs words, spoken or typed');
  }
  if (
    action === 'approve' &&
    needsSecondConfirmation(card, opts.moneyConfirmThresholdPence) &&
    opts.secondConfirmation !== true
  ) {
    return err(
      card.category === 'money'
        ? `Approving this payment needs a second confirmation of the amount`
        : `Approving this needs a second confirmation: ${IRREVERSIBLE_BANNER}`,
    );
  }
  const decision: CardDecision = {
    action,
    by,
    at: atIso,
    feedbackText: opts.feedbackText ?? null,
    feedbackAudioRef: opts.feedbackAudioRef ?? null,
    payloadHashApproved: card.payloadHash,
  };
  const state: CardState =
    action === 'approve' ? 'approved' : action === 'not-approve' ? 'rejected' : 'returned';
  return ok({ ...card, state, decision });
}

/**
 * Executor gate: the mechanical guarantee behind "approve exactly what
 * you saw". Refuses unless the card is approved, unexpired at decision
 * time, and the payload about to execute hashes to the approved hash.
 * On mismatch the caller must void the card and notify the owner plainly.
 */
export function checkExecutable(
  card: DecisionCard,
  payloadAboutToExecute: ExactPayload,
): Result<DecisionCard> {
  if (card.state !== 'approved' || card.decision === null) {
    return err(`Card ${card.id} is ${card.state}; only approved cards can be carried out`);
  }
  const actual = hashPayload(payloadAboutToExecute);
  if (actual !== card.decision.payloadHashApproved || actual !== card.payloadHash) {
    return err(
      `Card ${card.id} changed after approval; refusing to carry it out. ` +
        'The card must be voided and a new card issued.',
    );
  }
  return ok(card);
}

/** Record execution outcome. Failure raises a new card (producer's job). */
export function recordExecution(card: DecisionCard, succeeded: boolean): Result<DecisionCard> {
  if (card.state !== 'approved') {
    return err(`Card ${card.id} is ${card.state}; only approved cards record an outcome`);
  }
  return ok({ ...card, state: succeeded ? 'done' : 'failed' });
}

/**
 * Money separation, enforced in core: no bulk decision may include a
 * money card, and no decision may cover more than one card if any of
 * them is money. The UI offers no such path; this is the backstop.
 */
export function checkBulkDecision(cards: readonly DecisionCard[]): Result<readonly DecisionCard[]> {
  if (cards.length > 1 && cards.some((c) => c.category === 'money')) {
    return err('Money cards are always decided one at a time, never in a batch');
  }
  return ok(cards);
}
