/**
 * RUN16-R3: the loop's own spend mark on an owner receipt is not a change to the reviewed candidate; anything else is.
 *
 * Real git and the real spender throughout: the defect was in how three real pieces met (the reviewed digest, the spend that
 * edits a committed file, and the seal), and a stand-in for any of them would prove the stand-in.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { nodeSystem, resolveBoundGit } from '../src/system.js';
import { computeCandidateIdentity } from '../src/loop/candidateIdentity.js';
import { candidateStillReviewed, reviewedDigest } from '../src/loop/independentReview.js';
import { entryIsOnlyTheSpendMark, markOwnerReceiptConsumed } from '../src/loop/ownerGateReceipts.js';
import type { ReviewerRecord } from '../src/loop/session.js';

const GIT = resolveBoundGit(process.env) as string;
const PHASE = 'RECEIPT-SEAL-PHASE1A';
const SESSION = `${PHASE}-000000000000-aaaaaaaa`;
const AT = '2026-12-30T15:00:00.000Z';

const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): string {
  return execFileSync(GIT, ['-C', root, ...args], { encoding: 'utf8', stdio: 'pipe' });
}

const rel = (gate: string, phase = PHASE): string => `.projectops/gates/${phase}.${gate}.json`;

function receiptBody(gate: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return { schemaVersion: '1.0.0', decisionId: `${PHASE}-${gate}-DECISION`, phaseId: PHASE, gateName: gate, ownerChoice: 'APPROVE', decidedBy: 'Murad', scope: 'owner-gate-only', ...over };
}

/** A checkout as a resumed run finds it: receipts committed at HEAD, the product uncommitted. */
function world(gates: readonly string[] = ['commit', 'push'], over: Record<string, unknown> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'projectos-receiptseal-'));
  made.push(root);
  git(root, 'init', '--quiet', '--initial-branch=work');
  git(root, 'config', 'user.email', 'e2e@example.invalid');
  git(root, 'config', 'user.name', 'ProjectOS E2E');
  git(root, 'config', 'core.autocrlf', 'false');
  mkdirSync(join(root, '.projectops', 'gates'), { recursive: true });
  writeFileSync(join(root, 'base.txt'), 'base\n');
  for (const g of gates) writeFileSync(join(root, rel(g)), `${JSON.stringify(receiptBody(g, over), null, 2)}\n`);
  git(root, 'add', '--all');
  git(root, 'commit', '--quiet', '-m', 'base and owner decisions');
  writeFileSync(join(root, 'product.txt'), 'the work under review\n');
  return root;
}

/** The record a review of the checkout as it stands would carry. */
function reviewNow(root: string): ReviewerRecord {
  const id = computeCandidateIdentity(nodeSystem, root);
  if (!id.ok) throw new Error('the candidate could not be named');
  return { sessionId: SESSION, phaseId: PHASE, candidateDigest: reviewedDigest(id.identity.entries, SESSION) } as unknown as ReviewerRecord;
}

function spend(root: string, gate: string): void {
  const said = markOwnerReceiptConsumed(nodeSystem, root, PHASE, gate, AT);
  if (!said.ok) throw new Error(`the spend did not hold: ${said.detail}`);
}

function entry(root: string, path: string) {
  const id = computeCandidateIdentity(nodeSystem, root);
  if (!id.ok) throw new Error('the candidate could not be named');
  const e = id.identity.entries.find((x) => x.path === path);
  if (e === undefined) throw new Error(`${path} is not in the candidate`);
  return e;
}

describe('RUN16-R3: the seal after an owner receipt is spent', () => {
  it('reproduces the defect: with no spent gate named, the spend alone breaks the seal', () => {
    const root = world();
    const record = reviewNow(root);
    expect(candidateStillReviewed(nodeSystem, root, record)).toBe(true);
    spend(root, 'commit');
    spend(root, 'push');
    expect(candidateStillReviewed(nodeSystem, root, record)).toBe(false);
  });

  it('holds when the only change since the review is the spend mark on the gates this pass spent', () => {
    const root = world();
    const record = reviewNow(root);
    spend(root, 'commit');
    spend(root, 'push');
    expect(candidateStillReviewed(nodeSystem, root, record, ['commit', 'push'])).toBe(true);
  });

  it('a spent receipt of a gate that is NOT named still breaks the seal', () => {
    const root = world();
    const record = reviewNow(root);
    spend(root, 'commit');
    spend(root, 'push');
    expect(candidateStillReviewed(nodeSystem, root, record, ['commit'])).toBe(false);
  });

  it('a product change after the review still breaks the seal, spent receipts or not', () => {
    const root = world();
    const record = reviewNow(root);
    spend(root, 'commit');
    spend(root, 'push');
    writeFileSync(join(root, 'product.txt'), 'the work, changed after the review\n');
    expect(candidateStillReviewed(nodeSystem, root, record, ['commit', 'push'])).toBe(false);
  });

  it('a new file after the review still breaks the seal', () => {
    const root = world();
    const record = reviewNow(root);
    spend(root, 'commit');
    spend(root, 'push');
    writeFileSync(join(root, 'late.txt'), 'added after the review\n');
    expect(candidateStillReviewed(nodeSystem, root, record, ['commit', 'push'])).toBe(false);
  });

  it('a review obtained AFTER the spend covers the spent receipts and still seals', () => {
    const root = world();
    spend(root, 'commit');
    spend(root, 'push');
    const record = reviewNow(root);
    expect(candidateStillReviewed(nodeSystem, root, record, ['commit', 'push'])).toBe(true);
    writeFileSync(join(root, rel('commit')), `${JSON.stringify({ ...receiptBody('commit'), consumedAt: AT, note: 'edited' }, null, 2)}\n`);
    expect(candidateStillReviewed(nodeSystem, root, record, ['commit', 'push'])).toBe(false);
  });
});

describe('RUN16-R3: what counts as "only the spend mark"', () => {
  const changed = (root: string, body: Record<string, unknown> | string): void => {
    writeFileSync(join(root, rel('commit')), typeof body === 'string' ? body : `${JSON.stringify(body, null, 2)}\n`);
  };
  const only = (root: string, gate = 'commit', path = rel('commit')): boolean =>
    entryIsOnlyTheSpendMark(nodeSystem, root, PHASE, gate, entry(root, path));

  it('the real spender\'s output is exactly it', () => {
    const root = world();
    spend(root, 'commit');
    expect(only(root)).toBe(true);
    expect(JSON.parse(readFileSync(join(root, rel('commit')), 'utf8'))).toEqual({ ...receiptBody('commit'), consumedAt: AT });
  });

  it('another field changed beside the mark is not', () => {
    const root = world();
    changed(root, { ...receiptBody('commit'), ownerChoice: 'REFUSE', consumedAt: AT });
    expect(only(root)).toBe(false);
  });

  it('a field added beside the mark is not', () => {
    const root = world();
    changed(root, { ...receiptBody('commit'), consumedAt: AT, extra: true });
    expect(only(root)).toBe(false);
  });

  it('a field removed beside the mark is not', () => {
    const root = world();
    const { scope: _scope, ...rest } = receiptBody('commit');
    changed(root, { ...rest, consumedAt: AT });
    expect(only(root)).toBe(false);
  });

  it('the same content in another serialisation is not: the bytes are the spender\'s or it is a change', () => {
    const root = world();
    changed(root, JSON.stringify({ ...receiptBody('commit'), consumedAt: AT }));
    expect(only(root)).toBe(false);
    changed(root, `${JSON.stringify({ consumedAt: AT, ...receiptBody('commit') }, null, 2)}\n`);
    expect(only(root)).toBe(false);
  });

  it('a mark that is not a non-empty string is not', () => {
    const root = world();
    for (const bad of [true, 1, '', '   ', null]) {
      changed(root, { ...receiptBody('commit'), consumedAt: bad });
      expect(only(root)).toBe(false);
    }
  });

  it('an edit with no mark at all is not', () => {
    const root = world();
    changed(root, { ...receiptBody('commit'), note: 'edited' });
    expect(only(root)).toBe(false);
  });

  it('a receipt that was ALREADY spent when it was committed is not', () => {
    const root = world(['commit'], { consumedAt: '2026-01-01T00:00:00.000Z' });
    changed(root, { ...receiptBody('commit'), consumedAt: AT });
    expect(only(root)).toBe(false);
  });

  it('a deleted receipt is not', () => {
    const root = world();
    rmSync(join(root, rel('commit')));
    expect(only(root)).toBe(false);
  });

  it('an entry is judged only as the receipt of the gate asked about', () => {
    const root = world();
    spend(root, 'commit');
    expect(only(root, 'push', rel('commit'))).toBe(false);
    expect(entryIsOnlyTheSpendMark(nodeSystem, root, 'ANOTHER-PHASE1A', 'commit', entry(root, rel('commit')))).toBe(false);
    expect(entryIsOnlyTheSpendMark(nodeSystem, root, PHASE, '../commit', entry(root, rel('commit')))).toBe(false);
  });

  it('a COPY of the spent receipt at another path is not it: the bytes are right and the path is not', () => {
    const root = world();
    const record = reviewNow(root);
    spend(root, 'commit');
    spend(root, 'push');
    writeFileSync(join(root, 'copy.json'), readFileSync(join(root, rel('commit'))));
    expect(entryIsOnlyTheSpendMark(nodeSystem, root, PHASE, 'commit', entry(root, 'copy.json'))).toBe(false);
    expect(candidateStillReviewed(nodeSystem, root, record, ['commit', 'push'])).toBe(false);
  });

  it('a file that is not a receipt is never it', () => {
    const root = world();
    expect(entryIsOnlyTheSpendMark(nodeSystem, root, PHASE, 'commit', entry(root, 'product.txt'))).toBe(false);
  });

  it('a receipt that was never committed is not', () => {
    const root = world(['push']);
    changed(root, { ...receiptBody('commit'), consumedAt: AT });
    expect(only(root)).toBe(false);
  });
});
