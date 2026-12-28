/**
 * Decision inbox Phase 2, core half (docs/decision-inbox-design.md §5, §7, §11):
 * the fixed batch sort, the plain header, tenant isolation of a batch, the
 * expiry line, and the append-only audit chain.
 */
import { describe, expect, it } from 'vitest';
import {
  assembleBatch,
  auditEventForState,
  batchHeader,
  cardVersionHash,
  categoryLabel,
  createCard,
  expiryLine,
  formatPounds,
  isDecidable,
  nextAuditRecord,
  sortBatch,
  verifyAuditChain,
  type CreateCardInput,
  type DecisionCard,
  type InboxAuditRecord,
} from '../../src/inbox/index.js';
import { inbox } from '../../src/index.js';

const T0 = Date.UTC(2026, 11, 21, 9, 0, 0);
const at = (minutes: number): string => new Date(T0 + minutes * 60_000).toISOString();

let n = 0;
function card(over: Partial<CreateCardInput> & { category: CreateCardInput['category'] }): DecisionCard {
  n += 1;
  const money = over.category === 'money';
  const amount = over.cost?.amountPence ?? (money ? 1000 : 0);
  const input: CreateCardInput = {
    id: `card_test${String(n).padStart(4, '0')}`,
    tenantId: 'rbt',
    project: 'jd-testing',
    employee: 'jd-testing-coordinator',
    kind: money ? 'payment' : 'send-message',
    what: money ? 'Pay the supplier for this week.' : 'Send this reply to a client about Thursday.',
    why: 'They asked this morning.',
    cost: { amountPence: amount, display: formatPounds(amount) },
    risk: 'low',
    reversible: true,
    exactPayload: money
      ? { type: 'payment', amountPence: amount, payeeDisplay: 'Supplier Ltd' }
      : { type: 'message', channel: 'email', body: `Hello, message ${n}.` },
    sourceRef: { evidenceRefs: [] },
    createdAt: at(0),
    ...over,
  };
  const made = createCard(input);
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

describe('formatPounds and labels', () => {
  it('shows pounds and pence, always two places', () => {
    expect(formatPounds(0)).toBe('£0.00');
    expect(formatPounds(5)).toBe('£0.05');
    expect(formatPounds(24000)).toBe('£240.00');
    expect(formatPounds(123456789)).toBe('£1,234,567.89');
  });
  it('names each category in plain words', () => {
    expect(categoryLabel('money')).toBe('Payment');
    expect(categoryLabel('client')).toBe('Message to a client');
    expect(categoryLabel('internal')).toBe('Internal');
  });
});

describe('the fixed batch sort (design §5, §11 Sort)', () => {
  it('puts money first (largest first), then client (oldest first), then internal (oldest first), every time', () => {
    const internalOld = card({ category: 'internal', createdAt: at(1) });
    const internalNew = card({ category: 'internal', createdAt: at(30) });
    const clientOld = card({ category: 'client', createdAt: at(2) });
    const clientNew = card({ category: 'client', createdAt: at(20) });
    const moneySmall = card({ category: 'money', cost: { amountPence: 500, display: '£5.00' }, exactPayload: { type: 'payment', amountPence: 500, payeeDisplay: 'A' } });
    const moneyLarge = card({ category: 'money', cost: { amountPence: 90000, display: '£900.00' }, exactPayload: { type: 'payment', amountPence: 90000, payeeDisplay: 'B' } });
    const want = [moneyLarge.id, moneySmall.id, clientOld.id, clientNew.id, internalOld.id, internalNew.id];
    const all = [internalNew, clientNew, moneySmall, internalOld, moneyLarge, clientOld];
    for (let shuffle = 0; shuffle < 12; shuffle += 1) {
      const order = [...all].sort((a, b) => ((a.id.charCodeAt(9) * (shuffle + 3)) % 7) - ((b.id.charCodeAt(9) * (shuffle + 3)) % 7));
      expect(sortBatch(order).map((c) => c.id)).toEqual(want);
    }
  });

  it('pins an irreversible card to the top of its category', () => {
    const older = card({ category: 'client', createdAt: at(1) });
    const irreversible = card({ category: 'client', createdAt: at(50), reversible: false });
    expect(sortBatch([older, irreversible]).map((c) => c.id)).toEqual([irreversible.id, older.id]);
  });

  it('does not change the array it was given', () => {
    const a = card({ category: 'internal' });
    const b = card({ category: 'money' });
    const input = [a, b];
    sortBatch(input);
    expect(input.map((c) => c.id)).toEqual([a.id, b.id]);
  });
});

describe('assembleBatch', () => {
  it('holds only decidable cards of the one tenant, with the money total in the header', () => {
    const pay1 = card({ category: 'money', cost: { amountPence: 15000, display: '£150.00' }, exactPayload: { type: 'payment', amountPence: 15000, payeeDisplay: 'A' } });
    const pay2 = card({ category: 'money', cost: { amountPence: 9000, display: '£90.00' }, exactPayload: { type: 'payment', amountPence: 9000, payeeDisplay: 'B' } });
    const client = card({ category: 'client' });
    const otherTenant = card({ category: 'client', tenantId: 'someone-else' });
    const expiring = card({ category: 'internal', expiresAt: at(5) });
    const decided: DecisionCard = { ...card({ category: 'internal' }), state: 'rejected' };
    const batch = assembleBatch([client, otherTenant, expiring, decided, pay2, pay1], 'rbt', at(10));
    expect(batch.cards.map((c) => c.id)).toEqual([pay1.id, pay2.id, client.id]);
    expect(batch.paymentCount).toBe(2);
    expect(batch.moneyTotalPence).toBe(24000);
    expect(batch.header).toBe('3 decisions. 2 payments totalling £240.00. About 2 minutes.');
    expect(batch.cards.some((c) => c.tenantId !== 'rbt')).toBe(false);
  });

  it('says "Nothing needs you today." when nothing is waiting', () => {
    expect(assembleBatch([], 'rbt', at(0)).header).toBe('Nothing needs you today.');
    expect(batchHeader([])).toBe('Nothing needs you today.');
  });

  it('estimates seven cards at about five minutes, as the design says', () => {
    const seven = Array.from({ length: 7 }, () => card({ category: 'internal' }));
    expect(batchHeader(seven)).toBe('7 decisions. About 5 minutes.');
  });

  it('minutesForCards is the one estimate: forty seconds a card, rounded up, never below one minute', () => {
    expect([0, 1, 2, 3, 7, 50, 51].map((n) => inbox.minutesForCards(n))).toEqual([1, 1, 2, 2, 5, 34, 34]);
    const three = Array.from({ length: 3 }, () => card({ category: 'internal' }));
    expect(batchHeader(three)).toContain(`About ${String(inbox.minutesForCards(3))} minutes.`);
  });

  it('treats a waiting card at its expiry time as not decidable', () => {
    const c = card({ category: 'internal', expiresAt: at(60) });
    expect(isDecidable(c, at(59))).toBe(true);
    expect(isDecidable(c, at(60))).toBe(false);
  });
});

describe('a malformed expiry fails closed (Codex review F5)', () => {
  it('is refused at creation, and a stored one reads as expired', () => {
    expect(() => card({ category: 'client', expiresAt: 'next tuesday' })).toThrow('expiresAt is not a valid time');
    const c = card({ category: 'client' });
    expect(isDecidable({ ...c, expiresAt: 'garbage' }, at(0))).toBe(false);
  });
});

describe('times are exact UTC instants (Codex review round 7, F1 and F2)', () => {
  it('accepts only YYYY-MM-DDTHH:MM:SS[.sss]Z, and refuses a zone-less time, an offset, a loose form and a date that does not exist', async () => {
    const { utcInstantMs } = await import('../../src/inbox/card.js');
    expect(utcInstantMs('2026-12-22T09:00:00Z')).toBe(Date.UTC(2026, 11, 22, 9, 0, 0));
    expect(utcInstantMs('2026-12-22T09:00:00.250Z')).toBe(Date.UTC(2026, 11, 22, 9, 0, 0, 250));
    for (const bad of ['2026-12-22T09:00:00', '2026-12-22T10:00:00+01:00', '2026-12-22', 'Tue Dec 22 2026 09:00:00 GMT (\u001b[2J)', '2026-02-30T09:00:00Z', ' 2026-12-22T09:00:00Z']) {
      expect(utcInstantMs(bad), bad).toBeNull();
    }
  });

  it('refuses a card whose expiry has no zone or carries control text, and never echoes it raw', () => {
    expect(() => card({ category: 'client', expiresAt: '2026-12-22T09:00:00' })).toThrow('write it in UTC');
    let message = '';
    try {
      card({ category: 'client', expiresAt: 'Tue Dec 22 2026 09:00:00 GMT (\u001b[2J)' });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('expiresAt is not a valid time');
    expect(message).not.toContain('\u001b');
  });

  it('reads a stored zone-less expiry as expired, and shows no raw expiry text', async () => {
    const { expiryShown } = await import('../../src/inbox/card.js');
    const c = card({ category: 'client' });
    const zoneless = { ...c, expiresAt: '2026-12-22T09:00:00' };
    expect(isDecidable(zoneless, at(0))).toBe(false);
    expect(expiryLine(zoneless, at(0))).toBe('This has expired. Nothing was done.');
    expect(expiryShown({ ...c, expiresAt: 'x (\u001b[2J)' })).toBe('an unreadable time');
    expect(expiryLine(c, at(0))).toContain(`(${c.expiresAt})`);
  });
});

describe('lapseApproval (Codex review round 2, F2)', () => {
  it('lapses only an approved card past its expiry, keeping the decision', async () => {
    const { decideCard, lapseApproval } = await import('../../src/inbox/card.js');
    const c = card({ category: 'client' });
    const approved = decideCard(c, 'approve', 'owner', at(1));
    if (!approved.ok) throw new Error(approved.error);
    expect(lapseApproval(approved.value, at(60)).ok).toBe(false);
    const lapsed = lapseApproval(approved.value, at(24 * 60));
    expect(lapsed.ok && lapsed.value.state).toBe('expired');
    expect(lapsed.ok && lapsed.value.decision?.action).toBe('approve');
    expect(lapseApproval(c, at(24 * 60)).ok).toBe(false);
  });
});

describe('expiryLine follows the state (Codex review round 12, F3)', () => {
  it('describes a decided, carried-out or lapsed card as what it is', () => {
    const c = card({ category: 'client' });
    const decision = { action: 'approve' as const, by: 'owner-terminal', at: at(0), feedbackText: null, feedbackAudioRef: null, payloadHashApproved: c.payloadHash };
    expect(expiryLine({ ...c, state: 'done', decision }, at(48 * 60))).toBe('This was carried out.');
    expect(expiryLine({ ...c, state: 'expired', decision }, at(48 * 60))).not.toContain('Nothing was done');
    expect(expiryLine({ ...c, state: 'rejected' }, at(0))).toBe('Not approved. Nothing was done.');
    expect(expiryLine({ ...c, state: 'approved', decision }, at(0))).toContain('Approved. It may be carried out until');
    expect(expiryLine({ ...c, state: 'approved', decision }, at(48 * 60))).toBe('The approval has lapsed; it is not carried out.');
  });
});

describe('expiryLine', () => {
  it('says plainly that doing nothing does nothing', () => {
    const c = card({ category: 'client' });
    expect(expiryLine(c, at(0))).toMatch(/^If you do nothing, this will not happen and will drop off in about 1 day/);
    expect(expiryLine(c, at(23 * 60 + 30))).toMatch(/within the hour/);
    expect(expiryLine(c, at(24 * 60))).toBe('This has expired. Nothing was done.');
  });
});

describe('the audit chain (design §7)', () => {
  function chain(length: number): InboxAuditRecord[] {
    const c = card({ category: 'internal' });
    const out: InboxAuditRecord[] = [];
    for (let i = 0; i < length; i += 1) {
      out.push(
        nextAuditRecord(out[out.length - 1] ?? null, {
          tenantId: 'rbt',
          cardId: c.id,
          cardVersion: i + 1,
          cardHash: cardVersionHash(c),
          event: i === 0 ? 'created' : 'rejected',
          by: 'test',
          at: at(i),
          payloadHash: c.payloadHash,
          detail: null,
        }),
      );
    }
    return out;
  }

  it('numbers records from 1 and links each to the one before', () => {
    const records = chain(3);
    expect(records.map((r) => r.seq)).toEqual([1, 2, 3]);
    expect(records[0]?.prevHash).toBeNull();
    expect(records[1]?.prevHash).toBe(records[0]?.hash);
    expect(verifyAuditChain(records, 'rbt').ok).toBe(true);
  });

  it('refuses a changed, removed, reordered or foreign record', () => {
    const records = chain(3);
    const changed = records.map((r, i) => (i === 1 ? { ...r, by: 'someone else' } : r));
    expect(verifyAuditChain(changed, 'rbt')).toEqual({ ok: false, error: 'audit record 2 was changed after it was written' });
    expect(verifyAuditChain([records[0]!, records[2]!], 'rbt').ok).toBe(false);
    expect(verifyAuditChain([records[1]!, records[0]!, records[2]!], 'rbt').ok).toBe(false);
    expect(verifyAuditChain(records, 'another').ok).toBe(false);
    const unknown = records.map((r, i) => (i === 2 ? { ...r, event: 'erased' as never } : r));
    expect(verifyAuditChain(unknown, 'rbt').ok).toBe(false);
  });

  it('binds a card version hash to the card content', () => {
    const c = card({ category: 'internal' });
    expect(cardVersionHash(c)).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(cardVersionHash({ ...c, state: 'rejected' })).not.toBe(cardVersionHash(c));
  });

  it('maps each state to its event', () => {
    expect(auditEventForState('waiting')).toBe('created');
    expect(auditEventForState('approved')).toBe('approved');
    expect(auditEventForState('rejected')).toBe('rejected');
    expect(auditEventForState('returned')).toBe('returned');
    expect(auditEventForState('expired')).toBe('expired');
    expect(auditEventForState('void')).toBe('void');
    expect(auditEventForState('done')).toBe('executed');
    expect(auditEventForState('failed')).toBe('execution-failed');
  });
});

describe('the core barrel', () => {
  it('exposes the inbox under its own name', () => {
    expect(typeof inbox.createCard).toBe('function');
    expect(typeof inbox.assembleBatch).toBe('function');
    expect(typeof inbox.verifyAuditChain).toBe('function');
  });
});
