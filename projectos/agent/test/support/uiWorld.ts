/**
 * Shared fixtures for the decision-inbox page (`projectos ui serve`).
 *
 * Cards are GENUINE inbox records: they go through the store's own creation path (`submitCard`, the same one
 * `inbox create` uses), into a real temporary git checkout, never a hand-made look-alike store (UI-1 item H).
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inbox as core } from '@projectos/core';
import { nodeSystem } from '../../src/system.js';
import { submitCard } from '../../src/inboxStore.js';

export const TENANT = 'owner-personal';
export const PROJECT = 'projectos';
/** The fixed "now" the tests read the page at. */
export const NOW = '2026-12-27T10:00:00Z';

export function git(root: string, args: readonly string[]): string {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/** A temporary checkout: a real git repository with one commit and nothing else. Caller removes it. */
export function makeCheckout(): string {
  const root = mkdtempSync(join(tmpdir(), 'ui1-checkout-'));
  git(root, ['init', '-q']);
  git(root, ['-c', 'user.name=test', '-c', 'user.email=test@test.invalid', 'commit', '-q', '--allow-empty', '-m', 'init']);
  return root;
}

export function removeCheckout(root: string): void {
  rmSync(root, { recursive: true, force: true });
}

export function commitInbox(root: string): void {
  git(root, ['add', '-A', '.projectops/inbox']);
  git(root, ['-c', 'user.name=test', '-c', 'user.email=test@test.invalid', 'commit', '-q', '--no-verify', '-m', 'inbox records']);
}

export interface CardSpec {
  readonly id: string;
  readonly what: string;
  readonly why?: string;
  readonly category: 'money' | 'client' | 'internal';
  readonly amountPence?: number;
  readonly reversible?: boolean;
  readonly createdAt: string;
  readonly expiresAt?: string;
  readonly body?: string;
}

/** Create one card through the store's own creation path. Throws if the store refuses it (a fixture bug). */
export function seedCard(root: string, spec: CardSpec): void {
  const money = spec.category === 'money';
  const amount = spec.amountPence ?? 0;
  const payload: core.ExactPayload = money
    ? { type: 'payment', amountPence: amount, payeeDisplay: 'Acme Supplies Ltd' }
    : spec.category === 'client'
      ? { type: 'message', channel: 'email', recipientDisplay: 'Sam Lee', body: spec.body ?? 'Hello Sam, the delivery is on Monday.' }
      : { type: 'change', summary: 'Update the project notes file' };
  const input: core.CreateCardInput = {
    id: spec.id,
    tenantId: TENANT,
    project: PROJECT,
    employee: 'fixture',
    category: spec.category,
    kind: money ? 'payment' : spec.category === 'client' ? 'client-message' : 'internal-change',
    what: spec.what,
    why: spec.why ?? 'It was asked for in the plan.',
    cost: { amountPence: money ? amount : 0, display: money ? core.formatPounds(amount) : 'no cost' },
    risk: 'low',
    reversible: spec.reversible ?? true,
    exactPayload: payload,
    sourceRef: { evidenceRefs: [] },
    createdAt: spec.createdAt,
    ...(spec.expiresAt === undefined ? {} : { expiresAt: spec.expiresAt }),
  };
  const made = submitCard(nodeSystem, root, input, 'ui-fixture');
  if (!made.ok) throw new Error(`fixture card ${spec.id} was refused by the store: ${made.error}`);
}

/** The standard three cards: a payment, an irreversible client message and a lapsed internal card. */
export const STANDARD_CARDS: readonly CardSpec[] = [
  { id: 'card_aaaaaa1', what: 'Pay the supplier invoice', category: 'money', amountPence: 24000, createdAt: '2026-12-27T08:00:00Z', expiresAt: '2027-01-10T00:00:00Z' },
  { id: 'card_bbbbbb2', what: 'Reply to a client about the delay', category: 'client', reversible: false, createdAt: '2026-12-27T09:00:00Z', expiresAt: '2027-01-10T00:00:00Z' },
  { id: 'card_cccccc3', what: 'Update the project notes', category: 'internal', createdAt: '2026-12-01T00:00:00Z', expiresAt: '2026-12-02T00:00:00Z' },
];
