/**
 * Decision inbox Phase 1 acceptance tests (docs/decision-inbox-design.md §11):
 * exactness, money separation, irreversible, expiry, plain English.
 * Sort, feedback loop, dedupe, audit, UI and kill switch are later phases.
 */
import { describe, expect, it } from 'vitest';
import {
  IRREVERSIBLE_BANNER,
  checkBulkDecision,
  checkExecutable,
  createCard,
  decideCard,
  expireCard,
  hashPayload,
  needsSecondConfirmation,
  recordExecution,
  voidCard,
  type CreateCardInput,
  type DecisionCard,
} from '../../src/inbox/card.js';

const NOW = '2026-12-21T09:14:00.000Z';
const LATER = '2026-12-21T18:02:11.000Z';

function messageInput(overrides: Partial<CreateCardInput> = {}): CreateCardInput {
  return {
    id: 'card_01TESTMESSAGE00000000001',
    tenantId: 'rbt',
    project: 'polygo',
    employee: 'polygo-assistant',
    category: 'client',
    kind: 'send-message',
    what: 'Send this reply to Tom about the Bentley booking.',
    why: 'Tom asked for the invoice details this morning.',
    cost: { amountPence: 0, display: '£0' },
    risk: 'low',
    reversible: true,
    exactPayload: {
      type: 'message',
      channel: 'email',
      recipientDisplay: 'Tom Taylor',
      body: 'Hi Tom, the Bentley invoice is attached.',
    },
    sourceRef: { ruleId: 'polygo-rule-1', evidenceRefs: [] },
    createdAt: NOW,
    ...overrides,
  };
}

function moneyInput(overrides: Partial<CreateCardInput> = {}): CreateCardInput {
  return {
    id: 'card_01TESTMONEY0000000000001',
    tenantId: 'rbt',
    project: 'opsoft',
    employee: 'opsoft-support',
    category: 'money',
    kind: 'payment',
    what: 'Pay the card reader supplier for December.',
    why: 'The monthly bill is due tomorrow.',
    cost: { amountPence: 24_000, display: '£240.00' },
    risk: 'medium',
    reversible: false,
    exactPayload: {
      type: 'payment',
      amountPence: 24_000,
      payeeDisplay: 'Card reader supplier',
    },
    sourceRef: { evidenceRefs: [] },
    createdAt: NOW,
    ...overrides,
  };
}

function mustCard(input: CreateCardInput): DecisionCard {
  const result = createCard(input);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

describe('card creation and plain English', () => {
  it('creates a waiting card with a payload hash and category expiry', () => {
    const card = mustCard(messageInput());
    expect(card.state).toBe('waiting');
    expect(card.payloadHash).toBe(hashPayload(card.exactPayload));
    // Client cards expire in 24 hours by default.
    expect(card.expiresAt).toBe('2026-12-22T09:14:00.000Z');
  });

  it('refuses a jargon card at creation', () => {
    for (const word of ['idempotent', 'webhook', 'payload']) {
      const result = createCard(
        messageInput({ what: `Send the ${word} update to Tom.` }),
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain(word);
    }
  });

  it('refuses empty or over-long card text', () => {
    expect(createCard(messageInput({ why: '  ' })).ok).toBe(false);
    expect(createCard(messageInput({ what: 'x'.repeat(241) })).ok).toBe(false);
  });

  it('requires the exact message text in full', () => {
    const result = createCard(
      messageInput({ exactPayload: { type: 'message', channel: 'email', body: ' ' } }),
    );
    expect(result.ok).toBe(false);
  });
});

describe('exactness: approval binds to what was shown', () => {
  it('approves, then refuses execution if the payload changed', () => {
    const card = mustCard(messageInput());
    const decided = decideCard(card, 'approve', 'murad', LATER);
    expect(decided.ok).toBe(true);
    if (!decided.ok) return;
    expect(decided.value.decision?.payloadHashApproved).toBe(card.payloadHash);

    const mutated = { ...card.exactPayload, body: 'Hi Tom, pay double.' };
    const check = checkExecutable(decided.value, mutated);
    expect(check.ok).toBe(false);

    const voided = voidCard(decided.value);
    expect(voided.ok && voided.value.state).toBe('void');
  });

  it('allows execution of the exact approved payload and records done', () => {
    const card = mustCard(messageInput());
    const decided = decideCard(card, 'approve', 'murad', LATER);
    if (!decided.ok) throw new Error(decided.error);
    expect(checkExecutable(decided.value, card.exactPayload).ok).toBe(true);
    const done = recordExecution(decided.value, true);
    expect(done.ok && done.value.state).toBe('done');
  });

  it('hash is independent of key order', () => {
    const a = hashPayload({ type: 'message', body: 'hi', channel: 'email' });
    const b = hashPayload({ channel: 'email', body: 'hi', type: 'message' });
    expect(a).toBe(b);
  });
});

describe('money separation', () => {
  it('a money card must carry exactly one payment with matching cost', () => {
    expect(
      createCard(moneyInput({ exactPayload: { type: 'message', body: 'hi' } })).ok,
    ).toBe(false);
    expect(
      createCard(moneyInput({ cost: { amountPence: 1, display: '£0.01' } })).ok,
    ).toBe(false);
    expect(
      createCard(
        moneyInput({
          exactPayload: { type: 'payment', amountPence: 24_000 },
        }),
      ).ok,
    ).toBe(false); // no payee shown
  });

  it('a payment cannot hide in another category', () => {
    const result = createCard(
      messageInput({
        category: 'internal',
        exactPayload: { type: 'payment', amountPence: 100, payeeDisplay: 'Someone' },
      }),
    );
    expect(result.ok).toBe(false);
  });

  it('no bulk decision may include a money card', () => {
    const money = mustCard(moneyInput());
    const client = mustCard(messageInput());
    expect(checkBulkDecision([money, client]).ok).toBe(false);
    expect(checkBulkDecision([money]).ok).toBe(true);
    expect(checkBulkDecision([client]).ok).toBe(true);
  });
});

describe('irreversible and second confirmation', () => {
  it('banner text is plain words', () => {
    expect(IRREVERSIBLE_BANNER).toBe('This cannot be undone.');
  });

  it('irreversible approval needs the second confirmation', () => {
    const card = mustCard(moneyInput()); // reversible: false
    expect(needsSecondConfirmation(card)).toBe(true);
    expect(decideCard(card, 'approve', 'murad', LATER).ok).toBe(false);
    expect(
      decideCard(card, 'approve', 'murad', LATER, { secondConfirmation: true }).ok,
    ).toBe(true);
  });

  it('large reversible money needs it too; small reversible does not', () => {
    const large = mustCard(
      moneyInput({
        reversible: true,
        cost: { amountPence: 75_000, display: '£750.00' },
        exactPayload: {
          type: 'payment',
          amountPence: 75_000,
          payeeDisplay: 'Card reader supplier',
        },
      }),
    );
    expect(needsSecondConfirmation(large)).toBe(true);
    const small = mustCard(moneyInput({ reversible: true }));
    expect(needsSecondConfirmation(small)).toBe(false);
  });
});

describe('expiry: silence is not approval', () => {
  it('an expired client card cannot be decided or executed; nothing sent', () => {
    const card = mustCard(messageInput());
    const afterExpiry = '2026-12-22T09:14:01.000Z';
    expect(decideCard(card, 'approve', 'murad', afterExpiry).ok).toBe(false);
    const expired = expireCard(card, afterExpiry);
    expect(expired.ok && expired.value.state).toBe('expired');
    if (!expired.ok) return;
    expect(decideCard(expired.value, 'approve', 'murad', afterExpiry).ok).toBe(false);
    expect(checkExecutable(expired.value, card.exactPayload).ok).toBe(false);
  });

  it('a card cannot expire before its time', () => {
    const card = mustCard(messageInput());
    expect(expireCard(card, LATER).ok).toBe(false);
  });

  it('money and internal cards get seven days by default', () => {
    expect(mustCard(moneyInput()).expiresAt).toBe('2026-12-28T09:14:00.000Z');
  });
});

describe('decisions', () => {
  it('not-approve rejects; feedback returns and needs words', () => {
    const card = mustCard(messageInput());
    const rejected = decideCard(card, 'not-approve', 'murad', LATER);
    expect(rejected.ok && rejected.value.state).toBe('rejected');
    expect(decideCard(card, 'feedback', 'murad', LATER).ok).toBe(false);
    const returned = decideCard(card, 'feedback', 'murad', LATER, {
      feedbackText: 'Offer Friday morning instead.',
    });
    expect(returned.ok && returned.value.state).toBe('returned');
    expect(returned.ok && returned.value.decision?.feedbackText).toContain('Friday');
  });

  it('a decided card cannot be decided again', () => {
    const card = mustCard(messageInput());
    const decided = decideCard(card, 'approve', 'murad', LATER);
    if (!decided.ok) throw new Error(decided.error);
    expect(decideCard(decided.value, 'approve', 'murad', LATER).ok).toBe(false);
  });
});
