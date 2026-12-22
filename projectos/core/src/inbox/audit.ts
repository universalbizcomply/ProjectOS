/**
 * The inbox audit chain (docs/decision-inbox-design.md §2.5, §7).
 *
 * Phase 2 of the decision inbox. Every card event (created, decided, expired,
 * voided, carried out) is one audit record. Records are numbered from 1 and
 * each carries the hash of the one before it, so a record that is removed,
 * changed or reordered breaks the chain and is reported, never silently
 * accepted. Pure: persistence is the agent's store.
 */
import { createHash } from 'node:crypto';
import type { Result } from '../types.js';
import { ok, err } from '../types.js';
import type { CardState, DecisionCard } from './card.js';
import { canonicalJson } from './card.js';

export type InboxAuditEvent =
  | 'created'
  | 'approved'
  | 'rejected'
  | 'returned'
  | 'expired'
  | 'void'
  | 'executed'
  | 'execution-failed';

export const INBOX_AUDIT_EVENTS: readonly InboxAuditEvent[] = [
  'created',
  'approved',
  'rejected',
  'returned',
  'expired',
  'void',
  'executed',
  'execution-failed',
];

/** The event a card version records, from the state it moved into. */
export function auditEventForState(state: CardState): InboxAuditEvent {
  switch (state) {
    case 'waiting':
      return 'created';
    case 'approved':
      return 'approved';
    case 'rejected':
      return 'rejected';
    case 'returned':
      return 'returned';
    case 'expired':
      return 'expired';
    case 'void':
      return 'void';
    case 'done':
      return 'executed';
    default:
      return 'execution-failed';
  }
}

export interface InboxAuditFields {
  readonly tenantId: string;
  readonly cardId: string;
  /** The card version this event wrote (1 for `created`). */
  readonly cardVersion: number;
  /** Hash of that card version, so the record names exactly what was written. */
  readonly cardHash: string;
  readonly event: InboxAuditEvent;
  readonly by: string;
  readonly at: string;
  readonly payloadHash: string;
  /** A short plain reason or receipt, or null. */
  readonly detail: string | null;
}

export interface InboxAuditRecord extends InboxAuditFields {
  readonly schemaVersion: 1;
  readonly seq: number;
  readonly prevHash: string | null;
  readonly hash: string;
}

function sha256(text: string): string {
  return `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;
}

/** Hash of one card version: binds the audit record to the exact bytes of the card's content. */
export function cardVersionHash(card: DecisionCard): string {
  return sha256(canonicalJson(card));
}

function recordHash(record: Omit<InboxAuditRecord, 'hash'>): string {
  return sha256(canonicalJson(record));
}

/** The next audit record after `prev` (or the first, when `prev` is null). */
export function nextAuditRecord(prev: InboxAuditRecord | null, fields: InboxAuditFields): InboxAuditRecord {
  const body: Omit<InboxAuditRecord, 'hash'> = {
    schemaVersion: 1,
    seq: prev === null ? 1 : prev.seq + 1,
    prevHash: prev === null ? null : prev.hash,
    ...fields,
  };
  return { ...body, hash: recordHash(body) };
}

/**
 * Check a whole chain, in order: numbered 1..n with no gap, each linked to
 * the one before, each hash recomputing, all for one tenant, every event
 * from the closed list. The first problem found is returned.
 */
export function verifyAuditChain(records: readonly InboxAuditRecord[], tenantId: string): Result<readonly InboxAuditRecord[]> {
  let prev: InboxAuditRecord | null = null;
  for (const [i, r] of records.entries()) {
    const at = `audit record ${i + 1}`;
    if (r.schemaVersion !== 1) return err(`${at} is not schema version 1`);
    if (r.seq !== i + 1) return err(`${at} is numbered ${String(r.seq)}; the chain has a gap or is out of order`);
    if (r.prevHash !== (prev === null ? null : prev.hash)) return err(`${at} does not link to the record before it`);
    if (r.tenantId !== tenantId) return err(`${at} belongs to another tenant`);
    if (!INBOX_AUDIT_EVENTS.includes(r.event)) return err(`${at} names an unknown event`);
    const { hash, ...body } = r;
    if (hash !== recordHash(body)) return err(`${at} was changed after it was written`);
    prev = r;
  }
  return ok(records);
}
