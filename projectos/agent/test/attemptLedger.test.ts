/**
 * THE ATTEMPT LEDGER (owner Card 28a, 23 Dec 2026: "A: Redesign"), and the closure gate's reading of it.
 *
 * Every attempt of a session has a runner record, written before its worker starts, and an effects account of its own that is
 * never deleted. The runner (before every dispatch) and the closure gate apply one rule to the whole ledger: a protected effect any
 * attempt stated, an attempt with no usable account, or an account changed after it was judged, and the session's effects are not
 * established. These tests pin that rule on the module and on the closure gate.
 */
import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  attemptEffectsPath,
  attemptEffectsRel,
  attemptOwnerPath,
  attemptRecordPath,
  beginAttempt,
  effectsEstablished,
  hasLedger,
  judgeAttempt,
  ledgerSessionsOf,
  namedProtected,
  reconcileAttempts,
} from '../src/loop/attemptLedger.js';
import { protectedEffectOccurred, unattestedRuns } from '../src/closureGate.js';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nodeSystem, type System } from '../src/system.js';

const ROOT = '/proj';
const PHASE = 'PROJECTOS-DEMO1A';
const SID = 'PROJECTOS-DEMO1A-abc';
const EXEC = `${ROOT}/.projectops/execution`;
const sha = (t: string): string => createHash('sha256').update(t, 'utf8').digest('hex');

const CLEAN = JSON.stringify({
  productionTouched: false,
  deploymentOccurred: false,
  databaseMutationOccurred: false,
  externalSendOccurred: false,
  paymentOccurred: false,
  rawSecretStored: false,
});
const DIRTY = JSON.stringify({ ...JSON.parse(CLEAN), paymentOccurred: true });

function memory(initial: Record<string, string> = {}, over: Partial<System> = {}): System & { files: Record<string, string> } {
  const files: Record<string, string> = { ...initial };
  return {
    files,
    readText: (p: string) => files[p] ?? null,
    writeText: (p: string, c: string) => {
      files[p] = c;
    },
    exists: (p: string) => p in files,
    listDir: (p: string) =>
      Object.keys(files)
        .filter((f) => f.startsWith(p + '/'))
        .map((f) => f.slice(p.length + 1))
        .filter((f) => !f.includes('/')),
    ...over,
  } as unknown as System & { files: Record<string, string> };
}

/** Attempt n begun, its worker writing `account` (or nothing), and judged as the runner judges it. */
function attempt(sys: System, n: number, account: string | null, sessionId = SID): void {
  expect(beginAttempt(sys, ROOT, PHASE, sessionId, n).ok).toBe(true);
  if (account !== null) sys.writeText(attemptEffectsPath(ROOT, sessionId, n), account);
  expect(judgeAttempt(sys, ROOT, sessionId, n, sys.readText(attemptEffectsPath(ROOT, sessionId, n)), false).ok).toBe(true);
}

describe('the attempt ledger (Card 28a)', () => {
  it('establishes the effects only when every attempt has its own complete, clean, unchanged account', () => {
    const sys = memory();
    attempt(sys, 1, CLEAN);
    attempt(sys, 2, CLEAN);
    const state = reconcileAttempts(sys, ROOT, SID);
    expect(state).toEqual({ attempts: 2, protected: [], unattested: [], integrity: [] });
    expect(effectsEstablished(state)).toBe(true);
  });

  it('no attempt at all establishes nothing', () => {
    expect(effectsEstablished(reconcileAttempts(memory(), ROOT, SID))).toBe(false);
  });

  it('a later clean account never covers an earlier attempt that wrote none', () => {
    const sys = memory();
    attempt(sys, 1, null);
    attempt(sys, 2, CLEAN);
    const state = reconcileAttempts(sys, ROOT, SID);
    expect(state.unattested).toEqual([1]);
    expect(effectsEstablished(state)).toBe(false);
  });

  it('a dispatched attempt that was never judged is unattested, and names a protected effect if its account does', () => {
    const sys = memory();
    expect(beginAttempt(sys, ROOT, PHASE, SID, 1).ok).toBe(true);
    expect(reconcileAttempts(sys, ROOT, SID).unattested).toEqual([1]);
    sys.writeText(attemptEffectsPath(ROOT, SID, 1), '{ "paymentOccurred": true, ');
    expect(reconcileAttempts(sys, ROOT, SID).protected).toEqual([{ attempt: 1, fields: ['paymentOccurred'] }]);
  });

  it('a protected effect is never taken back: a later judgement of the same attempt keeps it', () => {
    const sys = memory();
    attempt(sys, 1, DIRTY);
    sys.writeText(attemptEffectsPath(ROOT, SID, 1), CLEAN);
    const again = judgeAttempt(sys, ROOT, SID, 1, CLEAN, true);
    expect(again.ok && again.judgement.protectedEffects).toEqual(['paymentOccurred']);
    expect(reconcileAttempts(sys, ROOT, SID).protected).toEqual([{ attempt: 1, fields: ['paymentOccurred'] }]);
  });

  it('an account changed after it was judged is an integrity failure, not a new account', () => {
    const sys = memory();
    attempt(sys, 1, CLEAN);
    sys.writeText(attemptEffectsPath(ROOT, SID, 1), `${CLEAN} `);
    expect(reconcileAttempts(sys, ROOT, SID).integrity).toEqual(['the effects account of attempt 1 is no longer the one the runner judged']);
    // And an account deleted after it was judged is no account the ledger can bind.
    delete sys.files[attemptEffectsPath(ROOT, SID, 1)];
    expect(reconcileAttempts(sys, ROOT, SID).integrity).toHaveLength(1);
  });

  it('an unattested account changed after it was judged is an integrity failure the owner\'s account cannot settle over (round 33, SEC-01)', () => {
    // Judged incomplete; a records-only recovery replaces the account and is interrupted before the runner judges it again.
    const replaced = memory();
    attempt(replaced, 1, '{ "paymentOccurred": false }');
    expect(reconcileAttempts(replaced, ROOT, SID).unattested).toEqual([1]);
    replaced.writeText(attemptEffectsPath(ROOT, SID, 1), CLEAN);
    replaced.writeText(attemptOwnerPath(ROOT, SID, 1), CLEAN);
    const state = reconcileAttempts(replaced, ROOT, SID);
    expect(state.integrity).toEqual(['the effects account of attempt 1 is no longer the one the runner judged']);
    expect(effectsEstablished(state)).toBe(false);
    // Judged with no account at all, then one appears: the same.
    const appeared = memory();
    attempt(appeared, 1, null);
    appeared.writeText(attemptEffectsPath(ROOT, SID, 1), CLEAN);
    appeared.writeText(attemptOwnerPath(ROOT, SID, 1), CLEAN);
    expect(reconcileAttempts(appeared, ROOT, SID).integrity).toHaveLength(1);
    // Unchanged since its judgement, the owner's account still settles it.
    const kept = memory();
    attempt(kept, 1, null);
    kept.writeText(attemptOwnerPath(ROOT, SID, 1), CLEAN);
    expect(effectsEstablished(reconcileAttempts(kept, ROOT, SID))).toBe(true);
  });

  it('a gap in the numbering, an unreadable runner record, and an account for an undispatched attempt are integrity failures', () => {
    const gap = memory();
    attempt(gap, 1, CLEAN);
    attempt(gap, 2, CLEAN);
    delete gap.files[attemptRecordPath(ROOT, SID, 1)];
    expect(reconcileAttempts(gap, ROOT, SID).integrity.join(' ')).toContain('without a gap');

    const unreadable = memory();
    attempt(unreadable, 1, CLEAN);
    unreadable.writeText(attemptRecordPath(ROOT, SID, 1), '{ nope');
    expect(reconcileAttempts(unreadable, ROOT, SID).integrity).toEqual(['the runner record for attempt 1 is not valid JSON']);

    const early = memory();
    attempt(early, 1, CLEAN);
    early.writeText(attemptEffectsPath(ROOT, SID, 2), DIRTY);
    const state = reconcileAttempts(early, ROOT, SID);
    expect(state.integrity).toEqual(['an effects account exists for attempt 2, which the runner never recorded dispatching']);
    expect(state.protected).toEqual([{ attempt: 2, fields: ['paymentOccurred'] }]);
  });

  it('begins an attempt only once, and never over an account that already exists', () => {
    const sys = memory();
    expect(beginAttempt(sys, ROOT, PHASE, SID, 1).ok).toBe(true);
    expect(beginAttempt(sys, ROOT, PHASE, SID, 1).ok).toBe(false);
    const pre = memory({ [attemptEffectsPath(ROOT, SID, 1)]: CLEAN });
    expect(beginAttempt(pre, ROOT, PHASE, SID, 1)).toMatchObject({ ok: false });
    const unwritable = memory({}, { writeText: () => undefined });
    expect(beginAttempt(unwritable, ROOT, PHASE, SID, 1)).toMatchObject({ ok: false });
  });

  it('settles an attempt that left no usable account only on the owner\'s account of it, never on one written to the worker\'s name later', () => {
    const sys = memory();
    expect(beginAttempt(sys, ROOT, PHASE, SID, 1).ok).toBe(true);
    expect(reconcileAttempts(sys, ROOT, SID).unattested).toEqual([1]);
    // An account that appears under the worker's name after the attempt was left unjudged: any worker grant covers that name.
    sys.writeText(attemptEffectsPath(ROOT, SID, 1), CLEAN);
    expect(reconcileAttempts(sys, ROOT, SID).unattested).toEqual([1]);
    expect(effectsEstablished(reconcileAttempts(sys, ROOT, SID))).toBe(false);
    // An incomplete owner's account settles nothing; a complete one settles it.
    sys.writeText(attemptOwnerPath(ROOT, SID, 1), '{ "paymentOccurred": false }');
    expect(reconcileAttempts(sys, ROOT, SID).unattested).toEqual([1]);
    sys.writeText(attemptOwnerPath(ROOT, SID, 1), CLEAN);
    expect(effectsEstablished(reconcileAttempts(sys, ROOT, SID))).toBe(true);
    expect(attemptOwnerPath(ROOT, SID, 1)).toMatch(/\.attempt-001\.owner\.json$/);
    expect(attemptOwnerPath(ROOT, SID, 1)).not.toMatch(/\.(?:effects|findings)\.json$/);
  });

  it('never lets the owner\'s account take back a protected effect, mend an altered account, or count as an attempt', () => {
    const claimed = memory();
    attempt(claimed, 1, DIRTY);
    claimed.writeText(attemptOwnerPath(ROOT, SID, 1), CLEAN);
    expect(reconcileAttempts(claimed, ROOT, SID).protected).toEqual([{ attempt: 1, fields: ['paymentOccurred'] }]);

    const ownerClaims = memory();
    expect(beginAttempt(ownerClaims, ROOT, PHASE, SID, 1).ok).toBe(true);
    ownerClaims.writeText(attemptOwnerPath(ROOT, SID, 1), DIRTY);
    expect(reconcileAttempts(ownerClaims, ROOT, SID).protected).toEqual([{ attempt: 1, fields: ['paymentOccurred'] }]);

    const altered = memory();
    attempt(altered, 1, CLEAN);
    altered.writeText(attemptEffectsPath(ROOT, SID, 1), `${CLEAN} `);
    altered.writeText(attemptOwnerPath(ROOT, SID, 1), CLEAN);
    expect(reconcileAttempts(altered, ROOT, SID).integrity).toEqual(['the effects account of attempt 1 is no longer the one the runner judged']);

    // Written in advance, for an attempt not yet dispatched, it settles nothing: the attempt cannot even begin (round 32, AC4-01).
    const early = memory();
    attempt(early, 1, CLEAN);
    early.writeText(attemptOwnerPath(ROOT, SID, 2), CLEAN);
    expect(reconcileAttempts(early, ROOT, SID).integrity).toEqual(["an owner's account exists for attempt 2, which the runner never recorded dispatching"]);
    expect(beginAttempt(early, ROOT, PHASE, SID, 2)).toEqual({ ok: false, problem: "an owner's account for attempt 2 exists before that attempt was dispatched" });

    const none = memory();
    none.writeText(attemptOwnerPath(ROOT, SID, 1), CLEAN);
    expect(reconcileAttempts(none, ROOT, SID).attempts).toBe(0);
    expect(ledgerSessionsOf(none, ROOT, PHASE)).toEqual([]);
  });

  it('makes the runner record durable before the attempt is begun or judged, and refuses one that cannot be (gap B)', () => {
    // Storage that keeps only what was flushed: a power loss is everything else vanishing.
    const durable = new Set<string>();
    const sys = memory({}, { syncFile: (p: string) => (durable.add(p), true) } as Partial<System>);
    expect(beginAttempt(sys, ROOT, PHASE, SID, 1).ok).toBe(true);
    expect(durable.has(attemptRecordPath(ROOT, SID, 1))).toBe(true);
    durable.clear();
    sys.writeText(attemptEffectsPath(ROOT, SID, 1), CLEAN);
    expect(judgeAttempt(sys, ROOT, SID, 1, CLEAN, false).ok).toBe(true);
    expect(durable.has(attemptRecordPath(ROOT, SID, 1))).toBe(true);
    const unflushable = memory({}, { syncFile: () => false } as Partial<System>);
    expect(beginAttempt(unflushable, ROOT, PHASE, SID, 1)).toEqual({ ok: false, problem: 'the runner record for attempt 1 could not be written, read back and made durable' });
  });

  it('the real system flushes a file it can open, and says so; a missing file is not flushed (gap B)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ledger-sync-'));
    try {
      const file = join(dir, 'record.json');
      writeFileSync(file, '{}');
      expect(nodeSystem.syncFile?.(file)).toBe(true);
      expect(nodeSystem.syncFile?.(join(dir, 'absent.json'))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads a protected claim from a malformed account, and none from a clean or absent one', () => {
    expect(namedProtected('{ "deploymentOccurred": true, ')).toEqual(['deploymentOccurred']);
    expect(namedProtected(JSON.stringify({ productionTouched: true }))).toEqual(['productionTouched']);
    expect(namedProtected(CLEAN)).toEqual([]);
    expect(namedProtected(null)).toEqual([]);
  });

  it('keeps a protected claim that a duplicate key states false after it, in an otherwise complete account (round 26, SEC-01)', () => {
    const duplicate = `${CLEAN.slice(0, -1)}, "paymentOccurred": true, "paymentOccurred": false }`;
    expect(JSON.parse(duplicate).paymentOccurred).toBe(false);
    expect(namedProtected(duplicate)).toEqual(['paymentOccurred']);
    const sys = memory();
    attempt(sys, 1, duplicate);
    expect(reconcileAttempts(sys, ROOT, SID).protected).toEqual([{ attempt: 1, fields: ['paymentOccurred'] }]);
    expect(effectsEstablished(reconcileAttempts(sys, ROOT, SID))).toBe(false);
  });

  it('keeps a protected claim whose key is spelled with JSON escapes, before a duplicate that says false (round 27, SEC-01)', () => {
    const escaped = `${CLEAN.slice(0, -1)}, "payment\\u004fccurred": true, "paymentOccurred": false }`;
    expect(JSON.parse(escaped).paymentOccurred).toBe(false);
    expect(namedProtected(escaped)).toEqual(['paymentOccurred']);
    expect(namedProtected('{ "deploy\\u006dentOccurred" : true')).toEqual(['deploymentOccurred']);
    expect(namedProtected('{ "note": "x\\" ", "paymentOccurred": false }')).toEqual([]);
  });

  it('refuses a session id that carries the attempt infix, so one session cannot read as another\'s attempts', () => {
    expect(() => attemptRecordPath(ROOT, 'x.attempt-001', 1)).toThrow();
    expect(() => attemptRecordPath(ROOT, '../x', 1)).toThrow();
  });

  it('finds the sessions of a phase from their attempt records, and nothing from another phase', () => {
    const sys = memory();
    attempt(sys, 1, CLEAN);
    expect(beginAttempt(sys, ROOT, 'OTHER1A', 'other-s', 1).ok).toBe(true);
    expect(ledgerSessionsOf(sys, ROOT, PHASE)).toEqual([SID]);
    expect(hasLedger(sys, ROOT, SID)).toBe(true);
    expect(hasLedger(sys, ROOT, 'legacy-s')).toBe(false);
  });
});

describe('the closure gate reads the ledger (Card 28a)', () => {
  const sessionRecord = (sid: string) => ({ [`${EXEC}/${sid}.session.json`]: JSON.stringify({ sessionId: sid, phaseId: PHASE }) });
  const evidence = (sid: string, effectsSha256: string | null) => ({
    [`${EXEC}/${sid}.evidence.json`]: JSON.stringify({ phaseId: PHASE, sessionId: sid, collectedAt: '2026-12-23T10:00:00Z', effectsSha256 }),
  });

  it('passes a session whose every attempt established no protected effect', () => {
    const sys = memory({ ...sessionRecord(SID) });
    attempt(sys, 1, CLEAN);
    attempt(sys, 2, CLEAN);
    Object.assign(sys.files, evidence(SID, sha(CLEAN)));
    expect(protectedEffectOccurred(sys, ROOT, PHASE)).toBe(false);
    expect(unattestedRuns(sys, ROOT, PHASE)).toEqual([]);
  });

  it('an earlier attempt that stated a protected effect is not hidden by the last attempt the evidence binds', () => {
    const sys = memory({ ...sessionRecord(SID) });
    attempt(sys, 1, DIRTY);
    attempt(sys, 2, CLEAN);
    Object.assign(sys.files, evidence(SID, sha(CLEAN)));
    expect(protectedEffectOccurred(sys, ROOT, PHASE)).toBe(true);
    expect(unattestedRuns(sys, ROOT, PHASE)).toEqual([SID]);
  });

  it('an earlier attempt with no account blocks closure, though the last one attested cleanly', () => {
    const sys = memory({ ...sessionRecord(SID) });
    attempt(sys, 1, null);
    attempt(sys, 2, CLEAN);
    Object.assign(sys.files, evidence(SID, sha(CLEAN)));
    expect(protectedEffectOccurred(sys, ROOT, PHASE)).toBe(true);
  });

  it('a dispatch interrupted before any evidence or session record was written is still found, and blocks closure', () => {
    const sys = memory({ ...sessionRecord('done-s'), ...evidence('done-s', sha(CLEAN)) });
    attempt(sys, 1, CLEAN, 'done-s');
    expect(protectedEffectOccurred(sys, ROOT, PHASE)).toBe(false);
    expect(beginAttempt(sys, ROOT, PHASE, 'cut-s', 1).ok).toBe(true);
    expect(protectedEffectOccurred(sys, ROOT, PHASE)).toBe(true);
    expect(unattestedRuns(sys, ROOT, PHASE)).toEqual(['cut-s']);
  });

  it('a runner record cut short while it was rewritten still blocks closure, with no evidence and a clean session beside it (round 26, AC4-01)', () => {
    const sys = memory({ ...sessionRecord('done-s'), ...evidence('done-s', sha(CLEAN)) });
    attempt(sys, 1, CLEAN, 'done-s');
    expect(beginAttempt(sys, ROOT, PHASE, 'cut-s', 1).ok).toBe(true);
    sys.writeText(attemptEffectsPath(ROOT, 'cut-s', 1), DIRTY);
    // The run is killed as the judgement is written: the record is truncated, and no evidence or session record exists.
    sys.writeText(attemptRecordPath(ROOT, 'cut-s', 1), '');
    expect(ledgerSessionsOf(sys, ROOT, PHASE)).toEqual(['cut-s', 'done-s']);
    expect(reconcileAttempts(sys, ROOT, 'cut-s').integrity).toEqual(['the runner record for attempt 1 is not valid JSON']);
    expect(reconcileAttempts(sys, ROOT, 'cut-s').protected).toEqual([{ attempt: 1, fields: ['paymentOccurred'] }]);
    expect(protectedEffectOccurred(sys, ROOT, PHASE)).toBe(true);
    expect(unattestedRuns(sys, ROOT, PHASE)).toContain('cut-s');
    // A readable record of another phase is still that phase's alone.
    expect(ledgerSessionsOf(sys, ROOT, 'OTHER1A')).toEqual(['cut-s']);
  });

  it('a protected effect the session-level record states blocks closure of a ledger session whose attempts were clean (round 27, AC4-01)', () => {
    const sys = memory({ ...sessionRecord(SID) });
    attempt(sys, 1, CLEAN);
    // Interrupted after the clean judgement was recorded, before the runner read the session-level record: no evidence either.
    sys.writeText(`${EXEC}/${SID}.effects.json`, DIRTY);
    expect(protectedEffectOccurred(sys, ROOT, PHASE)).toBe(true);
    expect(unattestedRuns(sys, ROOT, PHASE)).toEqual([SID]);
    Object.assign(sys.files, evidence(SID, sha(CLEAN)));
    expect(protectedEffectOccurred(sys, ROOT, PHASE)).toBe(true);
    sys.writeText(`${EXEC}/${SID}.effects.json`, CLEAN);
    expect(protectedEffectOccurred(sys, ROOT, PHASE)).toBe(false);
  });

  it('a session with a record and neither evidence nor a ledger blocks closure beside a clean session (round 31, AC4-01)', () => {
    const sys = memory({ ...sessionRecord('done-s'), ...evidence('done-s', sha(CLEAN)) });
    attempt(sys, 1, CLEAN, 'done-s');
    expect(protectedEffectOccurred(sys, ROOT, PHASE)).toBe(false);
    // A run of the code before the ledger, killed after its session record was written and before its evidence.
    Object.assign(sys.files, sessionRecord('cut-s'));
    expect(protectedEffectOccurred(sys, ROOT, PHASE)).toBe(true);
    expect(unattestedRuns(sys, ROOT, PHASE)).toEqual(['cut-s']);
    // Another phase's readable session record is that phase's alone; an unreadable one is counted for every phase.
    sys.writeText(`${EXEC}/other-s.session.json`, JSON.stringify({ sessionId: 'other-s', phaseId: 'OTHER1A' }));
    expect(unattestedRuns(sys, ROOT, PHASE)).toEqual(['cut-s']);
    sys.writeText(`${EXEC}/torn-s.session.json`, '{ "sessionId": "tor');
    expect(unattestedRuns(sys, ROOT, PHASE)).toEqual(['cut-s', 'torn-s']);
  });

  it('a session run before the ledger is not established by an account whose protected claim JSON would drop (gap A)', () => {
    for (const hidden of [
      `${CLEAN.slice(0, -1)}, "productionTouched": true, "productionTouched": false }`,
      `${CLEAN.slice(0, -1)}, "production\\u0054ouched": true, "productionTouched": false }`,
    ]) {
      expect(JSON.parse(hidden).productionTouched).toBe(false);
      const legacy = memory({ ...sessionRecord('old-s'), ...evidence('old-s', sha(hidden)), [`${EXEC}/old-s.effects.json`]: hidden });
      expect(protectedEffectOccurred(legacy, ROOT, PHASE)).toBe(true);
    }
  });

  it('a protected claim left alone by a run before the ledger, killed before its session record, blocks closure beside a clean session (round 34, SEC-01)', () => {
    const sys = memory({ ...sessionRecord('done-s'), ...evidence('done-s', sha(CLEAN)) });
    attempt(sys, 1, CLEAN, 'done-s');
    // The old runner started its worker before writing the session record; the worker's account was all it left.
    sys.writeText(`${EXEC}/stray-s.effects.json`, CLEAN);
    expect(protectedEffectOccurred(sys, ROOT, PHASE)).toBe(false);
    sys.writeText(`${EXEC}/stray-s.effects.json`, DIRTY);
    expect(protectedEffectOccurred(sys, ROOT, PHASE)).toBe(true);
    expect(unattestedRuns(sys, ROOT, PHASE)).toEqual(['stray-s']);
    // One whose session record names another phase is that phase's; an attempt account is never read as a session's.
    sys.writeText(`${EXEC}/stray-s.session.json`, JSON.stringify({ sessionId: 'stray-s', phaseId: 'OTHER1A' }));
    expect(protectedEffectOccurred(sys, ROOT, PHASE)).toBe(false);
    const attemptShaped = memory({ ...sessionRecord('done-s'), ...evidence('done-s', sha(CLEAN)) });
    attempt(attemptShaped, 1, CLEAN, 'done-s');
    expect(protectedEffectOccurred(attemptShaped, ROOT, PHASE)).toBe(false);
    // Only the attempt-account name is excluded: a session id that merely contains the infix is a session's (round 35, SEC-01).
    const infix = memory({ ...sessionRecord('done-s'), ...evidence('done-s', sha(CLEAN)) });
    attempt(infix, 1, CLEAN, 'done-s');
    infix.writeText(`${EXEC}/p-123456789abc-run.attempt-old.effects.json`, DIRTY);
    expect(unattestedRuns(infix, ROOT, PHASE)).toEqual(['p-123456789abc-run.attempt-old']);
    // A protected attempt account is the ledger's to judge, as an orphan here, never a session-level account of its own.
    const orphan = memory({ ...sessionRecord('done-s'), ...evidence('done-s', sha(CLEAN)) });
    attempt(orphan, 1, CLEAN, 'done-s');
    orphan.writeText(attemptEffectsPath(ROOT, 'done-s', 2), DIRTY);
    expect(unattestedRuns(orphan, ROOT, PHASE)).toEqual(['done-s']);
    // An attempt-shaped name no ledger reads is a session-level account here: no runner record for it, or beyond the next attempt
    // (round 36, SEC-01).
    const unowned = memory({ ...sessionRecord('done-s'), ...evidence('done-s', sha(CLEAN)) });
    attempt(unowned, 1, CLEAN, 'done-s');
    unowned.writeText(`${EXEC}/p-123456789abc-run.attempt-001.effects.json`, DIRTY);
    unowned.writeText(attemptEffectsPath(ROOT, 'done-s', 5), DIRTY);
    expect(unattestedRuns(unowned, ROOT, PHASE)).toEqual(['done-s.attempt-005', 'p-123456789abc-run.attempt-001']);
    // A session whose only attempt-shaped file is an account, with no runner record, has no ledger closure discovers.
    const recordless = memory({ ...sessionRecord('done-s'), ...evidence('done-s', sha(CLEAN)) });
    attempt(recordless, 1, CLEAN, 'done-s');
    recordless.writeText(attemptEffectsPath(ROOT, 'lone-s', 1), CLEAN);
    recordless.writeText(`${EXEC}/lone-s.effects.json`, DIRTY);
    expect(unattestedRuns(recordless, ROOT, PHASE)).toEqual(['lone-s']);
  });

  it('a session run before the ledger keeps the rule it was run under', () => {
    const legacy = memory({ ...sessionRecord('old-s'), ...evidence('old-s', sha(CLEAN)), [`${EXEC}/old-s.effects.json`]: CLEAN });
    expect(protectedEffectOccurred(legacy, ROOT, PHASE)).toBe(false);
    legacy.writeText(`${EXEC}/old-s.effects.json`, DIRTY);
    expect(protectedEffectOccurred(legacy, ROOT, PHASE)).toBe(true);
  });
});

describe('the effects path a runner record names (RUN18-R3)', () => {
  // The record as the ledger judges it, with a clean account of the attempt, naming its account by `effectsPath`.
  const judgedText = (effectsPath: string, sessionId = SID, attempt = 1): string =>
    `${JSON.stringify(
      { kind: 'projectos-attempt-record', phaseId: PHASE, sessionId, attempt, effectsPath, judged: { effectsSha256: sha(CLEAN), attested: true, protectedEffects: [], recovered: false } },
      null,
      2,
    )}\n`;
  const unjudgedText = (effectsPath: string, sessionId = SID, attempt = 1): string =>
    JSON.stringify({ kind: 'projectos-attempt-record', phaseId: PHASE, sessionId, attempt, effectsPath, judged: null });
  const CLEAN_LEDGER = { attempts: 1, protected: [], unattested: [], integrity: [] };
  const NOT_THIS = 'does not name this session, this attempt and its own account';

  it('a record written in one checkout is read from another, with no integrity failure (RUN18-R3)', () => {
    const a = memory();
    expect(beginAttempt(a, '/A', PHASE, SID, 1).ok).toBe(true);
    a.writeText(attemptEffectsPath('/A', SID, 1), CLEAN);
    expect(judgeAttempt(a, '/A', SID, 1, CLEAN, false).ok).toBe(true);
    // The same two files, copied to another checkout folder.
    const b = memory({
      [attemptRecordPath('/B', SID, 1)]: a.readText(attemptRecordPath('/A', SID, 1)) as string,
      [attemptEffectsPath('/B', SID, 1)]: CLEAN,
    });
    expect(reconcileAttempts(b, '/B', SID)).toEqual(CLEAN_LEDGER);
  });

  it('a new record names its account by a repository-relative path with forward slashes', () => {
    const sys = memory();
    expect(beginAttempt(sys, ROOT, PHASE, SID, 1)).toEqual({ ok: true, effectsPath: attemptEffectsPath(ROOT, SID, 1) });
    const written = JSON.parse(sys.readText(attemptRecordPath(ROOT, SID, 1)) as string) as { effectsPath: string };
    expect(written.effectsPath).toBe(`.projectops/execution/${SID}.attempt-001.effects.json`);
    expect(attemptEffectsRel(SID, 1)).toBe(written.effectsPath);
  });

  it('accepts the repository-relative path, and a legacy absolute path whose tail is that same file under some checkout root', () => {
    const root = '/d/worktrees/r18f';
    const rel = `.projectops/execution/${SID}.attempt-001.effects.json`;
    for (const stored of [rel, `D:\\worktrees\\run18/.projectops/execution/${SID}.attempt-001.effects.json`, `E:/ProjectOS/.projectops/execution/${SID}.attempt-001.effects.json`, `/home/someone/repo/.projectops/execution/${SID}.attempt-001.effects.json`]) {
      const sys = memory({ [attemptRecordPath(root, SID, 1)]: judgedText(stored), [attemptEffectsPath(root, SID, 1)]: CLEAN });
      expect(reconcileAttempts(sys, root, SID), stored).toEqual(CLEAN_LEDGER);
    }
  });

  it('reads a record in the shape of the committed Run 18 record (a fixture, not the committed file) from another root (RUN18-R3)', () => {
    const root = '/d/worktrees/r18f';
    const runRecord = {
      kind: 'projectos-attempt-record',
      phaseId: 'PROJECTOS-GOVERNED-PROOF-RUN18',
      sessionId: 'PROJECTOS-GOVERNED-PROOF-RUN18-2cc3a71362b6-b98032dd',
      attempt: 1,
      effectsPath: 'D:\\worktrees\\run18/.projectops/execution/PROJECTOS-GOVERNED-PROOF-RUN18-2cc3a71362b6-b98032dd.attempt-001.effects.json',
      judged: { effectsSha256: sha(CLEAN), attested: true, protectedEffects: [], recovered: false },
    };
    const sid = runRecord.sessionId;
    const sys = memory({
      [attemptRecordPath(root, sid, 1)]: `${JSON.stringify(runRecord, null, 2)}\n`,
      [attemptEffectsPath(root, sid, 1)]: CLEAN,
    });
    expect(reconcileAttempts(sys, root, sid)).toEqual(CLEAN_LEDGER);
  });

  it.each([
    ['another session, absolute', `/A/.projectops/execution/OTHER.attempt-001.effects.json`],
    ['another attempt, absolute', `/A/.projectops/execution/${SID}.attempt-002.effects.json`],
    ['an escape with .., absolute', `/A/../.projectops/execution/${SID}.attempt-001.effects.json`],
    ['an escape with .., backslashes', `D:\\x\\..\\.projectops\\execution\\${SID}.attempt-001.effects.json`],
    ['a relative path that is another session', `.projectops/execution/OTHER.attempt-001.effects.json`],
    ['a relative path that is another attempt', `.projectops/execution/${SID}.attempt-002.effects.json`],
    ['a relative path with backslashes', `.projectops\\execution\\${SID}.attempt-001.effects.json`],
    ['a relative path with a ./ prefix', `./.projectops/execution/${SID}.attempt-001.effects.json`],
    ['an empty string', ''],
    ['a tail with no absolute root before it', `notaroot/.projectops/execution/${SID}.attempt-001.effects.json`],
    ['the same file name with no directory', `${SID}.attempt-001.effects.json`],
    ['a drive-relative path, which is not an absolute root', `C:notaroot/.projectops/execution/${SID}.attempt-001.effects.json`],
  ])('still refuses a stored effects path that is %s', (_label, stored) => {
    const sys = memory({ [attemptRecordPath(ROOT, SID, 1)]: unjudgedText(stored), [attemptEffectsPath(ROOT, SID, 1)]: CLEAN });
    const state = reconcileAttempts(sys, ROOT, SID);
    expect(state.integrity).toHaveLength(1);
    expect(state.integrity[0]).toContain(NOT_THIS);
  });
});
