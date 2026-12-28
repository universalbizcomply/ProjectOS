/**
 * Daily batch assembly and the fixed sort (docs/decision-inbox-design.md §5).
 *
 * Phase 2 of the decision inbox. Pure: the caller supplies the cards and the
 * time; nothing here reads or writes state.
 *
 * - Only `waiting` cards that have not reached their expiry are decidable,
 *   so only they enter a batch. Silence is not approval: an expired card is
 *   never shown as something to decide.
 * - The sort is fixed: money first (largest amount first), then client-facing
 *   (oldest first, because clients are waiting), then internal (oldest first).
 *   Irreversible cards are pinned to the top of their category.
 * - Tenant isolation (D4): a batch is for one tenant. A card of another tenant
 *   is never placed in it.
 * - The header is one plain line, and "Nothing needs you today." when empty.
 */
import type { CardCategory, DecisionCard } from './card.js';
import { expiryShown, isExpired } from './card.js';

const CATEGORY_ORDER: Readonly<Record<CardCategory, number>> = { money: 0, client: 1, internal: 2 };

/** About forty seconds a card: seven cards is "about 5 minutes", as the design's example. */
const SECONDS_PER_CARD = 40;

/** Pounds and pence, always two places: 24000 -> "£240.00". */
export function formatPounds(pence: number): string {
  const sign = pence < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(pence));
  const pounds = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, '0');
  return `${sign}£${pounds.toLocaleString('en-GB')}.${rest}`;
}

/** The category label shown on a card, in plain words (design §8). */
export function categoryLabel(category: CardCategory): string {
  switch (category) {
    case 'money':
      return 'Payment';
    case 'client':
      return 'Message to a client';
    default:
      return 'Internal';
  }
}

/** Waiting, not yet expired: the only cards the owner can decide. */
export function isDecidable(card: DecisionCard, nowIso: string): boolean {
  return card.state === 'waiting' && !isExpired(card, nowIso);
}

function compareCards(a: DecisionCard, b: DecisionCard): number {
  const byCategory = CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category];
  if (byCategory !== 0) return byCategory;
  // Irreversible cards are pinned to the top of their category.
  if (a.reversible !== b.reversible) return a.reversible ? 1 : -1;
  if (a.category === 'money') {
    const byAmount = b.cost.amountPence - a.cost.amountPence;
    if (byAmount !== 0) return byAmount;
  }
  const byAge = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  if (byAge !== 0) return byAge;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The fixed batch order. Returns a new array; the input is not changed. */
export function sortBatch(cards: readonly DecisionCard[]): readonly DecisionCard[] {
  return [...cards].sort(compareCards);
}

export interface InboxBatch {
  readonly tenantId: string;
  readonly assembledAt: string;
  readonly header: string;
  readonly cards: readonly DecisionCard[];
  readonly paymentCount: number;
  readonly moneyTotalPence: number;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * The minutes a batch of this many cards is estimated to take: about forty seconds a card, rounded up, never below one minute.
 * The one rule for the estimate: the batch header and the agent's page both use it.
 */
export function minutesForCards(count: number): number {
  return Math.max(1, Math.ceil((count * SECONDS_PER_CARD) / 60));
}

/** The one plain header line (design §5). */
export function batchHeader(cards: readonly DecisionCard[]): string {
  if (cards.length === 0) return 'Nothing needs you today.';
  const money = cards.filter((c) => c.category === 'money');
  const total = money.reduce((sum, c) => sum + c.cost.amountPence, 0);
  const minutes = minutesForCards(cards.length);
  const parts = [`${plural(cards.length, 'decision', 'decisions')}.`];
  if (money.length > 0) parts.push(`${plural(money.length, 'payment', 'payments')} totalling ${formatPounds(total)}.`);
  parts.push(`About ${plural(minutes, 'minute', 'minutes')}.`);
  return parts.join(' ');
}

/**
 * Assemble one tenant's batch: every decidable card of that tenant, in the
 * fixed order, with its header. Cards of any other tenant are left out.
 */
export function assembleBatch(cards: readonly DecisionCard[], tenantId: string, nowIso: string): InboxBatch {
  const decidable = sortBatch(cards.filter((c) => c.tenantId === tenantId && isDecidable(c, nowIso)));
  const money = decidable.filter((c) => c.category === 'money');
  return {
    tenantId,
    assembledAt: nowIso,
    header: batchHeader(decidable),
    cards: decidable,
    paymentCount: money.length,
    moneyTotalPence: money.reduce((sum, c) => sum + c.cost.amountPence, 0),
  };
}

/**
 * The expiry line shown on a card, in plain words. It says what happens if
 * the owner does nothing, which is always: nothing.
 */
export function expiryLine(card: DecisionCard, nowIso: string): string {
  // THE LINE FOLLOWS THE STATE (Codex review round 12, F3): a card that was decided, carried out or lapsed is
  // described as what it is; only a waiting card is described by its expiry.
  switch (card.state) {
    case 'done':
      return 'This was carried out.';
    case 'failed':
      return 'This was attempted and did not succeed. It is not tried again.';
    case 'rejected':
      return 'Not approved. Nothing was done.';
    case 'returned':
      return 'Sent back with feedback. Nothing was done.';
    case 'void':
      return 'Withdrawn: what it described changed. A new card must be issued.';
    case 'expired':
      return card.decision?.action === 'approve'
        ? 'The approval lapsed at its expiry before it was recorded as carried out. See its record.'
        : 'This has expired. Nothing was done.';
    case 'approved':
      return isExpired(card, nowIso)
        ? 'The approval has lapsed; it is not carried out.'
        : `Approved. It may be carried out until ${expiryShown(card)}.`;
    default:
      break;
  }
  if (isExpired(card, nowIso)) return 'This has expired. Nothing was done.';
  const left = Date.parse(card.expiresAt) - Date.parse(nowIso);
  const hours = Math.floor(left / 3_600_000);
  const when =
    hours < 1 ? 'within the hour' : hours < 24 ? `in about ${plural(hours, 'hour', 'hours')}` : `in about ${plural(Math.floor(hours / 24), 'day', 'days')}`;
  return `If you do nothing, this will not happen and will drop off ${when} (${expiryShown(card)}).`;
}
