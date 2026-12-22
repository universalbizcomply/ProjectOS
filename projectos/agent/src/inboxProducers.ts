/**
 * The internal producers wired to their real sources (docs/decision-inbox-design.md §4, §10 Phase 3).
 *
 * OBSERVE AND RECORD, NOTHING MORE. Every function here READS a record that already exists on disk (a check
 * evidence record) or a seat output the owner hands in, turns what it finds into a card through the core
 * producers, and writes that card through the inbox store. None of them runs a check, a validator, an
 * adapter or a seat, and none of them changes what the loop decides. The loop is not touched in this phase:
 * the seam is the `projectos inbox observe` command, which the owner (or a script) runs after a run.
 *
 * PASS IS SILENCE. A check that passed writes nothing: no card, no lock, no store read beyond the record.
 *
 * WHAT IS NEVER COPIED. A check's output and a seat's text are never written to a card. A check record is read
 * for its `id`, `passed` and `timedOut` fields only; a seat's text is classified into a closed value. Evidence
 * references are written relative to the checkout, so a card never carries a local absolute path.
 */
import { inbox as core, type ModelCallRefusal } from '@projectos/core';
import type { System } from './system.js';
import { join } from './context.js';
import { raiseCard, type RaiseOutcome } from './inboxStore.js';

/** The name every producer in this file writes as. Fixed; never taken from a record. */
export const CHECK_PRODUCER = 'projectos-checks';
export const SEAT_PRODUCER = 'projectos-seats';

/** Where a card came from and where it goes: this checkout's tenant and project, and a fresh card id. */
export interface ProducerScope {
  readonly tenantId: string;
  readonly project: string;
  readonly newId: (nowIso: string) => string;
}

/** One line of what a producer did, for the owner's terminal. `passed` and `none` write nothing. */
export interface Observation {
  readonly outcome: 'raised' | 'same' | 'replaced' | 'refused' | 'passed' | 'none';
  readonly cardId: string | null;
  readonly line: string;
}

export type ObserveResult = { readonly ok: true; readonly observations: readonly Observation[] } | { readonly ok: false; readonly error: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A path inside this checkout, relative and slash-separated, or null when it is outside the checkout. */
export function checkoutRelativeRef(root: string, path: string): string | null {
  const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const r = norm(root);
  const p = norm(path);
  const absolute = /^([A-Za-z]:\/|\/)/.test(p);
  if (!absolute) return p.startsWith('../') || p === '..' || p.includes('/../') ? null : p.replace(/^\.\//, '');
  if (p.toLowerCase().startsWith(`${r.toLowerCase()}/`)) return p.slice(r.length + 1);
  return null;
}

/** The evidence path as the owner gave it, joined to the checkout when it is relative. */
function fullPath(root: string, path: string): string {
  return /^([A-Za-z]:[\\/]|\/)/.test(path) ? path : join(root, path);
}

function raiseOne(
  sys: System,
  root: string,
  scope: ProducerScope,
  nowIso: string,
  draft: (ctx: core.ProducerContext) => { ok: true; value: core.CreateCardInput } | { ok: false; error: string },
  by: string,
  label: string,
): Observation {
  const ctx: core.ProducerContext = { id: scope.newId(nowIso), tenantId: scope.tenantId, project: scope.project, employee: by, createdAt: nowIso };
  const made = draft(ctx);
  if (!made.ok) return { outcome: 'refused', cardId: null, line: `REFUSED ${label}: ${made.error}` };
  const written: { ok: true; value: RaiseOutcome } | { ok: false; error: string } = raiseCard(sys, root, made.value, `producer:${by}`);
  if (!written.ok) return { outcome: 'refused', cardId: null, line: `REFUSED ${label}: ${written.error}` };
  const v = written.value;
  if (v.deduplicated) return { outcome: 'same', cardId: v.card.id, line: `SAME AS ${v.card.id}: already waiting, nothing new added (${label})` };
  if (v.voided.length > 0) return { outcome: 'replaced', cardId: v.card.id, line: `REPLACED ${v.voided.join(', ')} with ${v.card.id}: ${v.card.what} (${label})` };
  return { outcome: 'raised', cardId: v.card.id, line: `RAISED ${v.card.id}: ${v.card.what} (${label})` };
}

/**
 * Read one check evidence record and raise a card for every check that did not pass. A missing record, or one
 * that cannot be read, raises the missing-evidence card. A record with every check passed raises nothing.
 */
export function observeEvidence(sys: System, root: string, scope: ProducerScope, evidencePath: string): ObserveResult {
  const ref = checkoutRelativeRef(root, evidencePath);
  if (ref === null) return { ok: false, error: 'the evidence record must be inside this checkout; a path outside it is not read' };
  const nowIso = sys.now();
  const text = sys.readText(fullPath(root, evidencePath));
  if (text === null) {
    const o = raiseOne(sys, root, scope, nowIso, (ctx) => core.createEvidenceMissingCard(ctx, { phaseId: refPhase(ref), reason: 'missing', evidenceRef: ref }), CHECK_PRODUCER, `missing record ${ref}`);
    return { ok: true, observations: [o] };
  }
  let record: unknown;
  try {
    record = JSON.parse(text);
  } catch {
    record = null;
  }
  const phase = isObj(record) && typeof record['phaseId'] === 'string' ? record['phaseId'] : null;
  const checks = isObj(record) && Array.isArray(record['checks']) ? record['checks'] : null;
  const readable = phase !== null && checks !== null && checks.every((c) => isObj(c) && typeof c['id'] === 'string');
  if (!readable) {
    const phaseId = phase !== null && /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(phase) ? phase : 'unknown-phase';
    const o = raiseOne(sys, root, scope, nowIso, (ctx) => core.createEvidenceMissingCard(ctx, { phaseId, reason: 'unreadable', evidenceRef: ref }), CHECK_PRODUCER, `unreadable record ${ref}`);
    return { ok: true, observations: [o] };
  }
  const observations: Observation[] = [];
  for (const c of checks as Record<string, unknown>[]) {
    const checkId = c['id'] as string;
    if (c['passed'] === true) {
      continue; // pass is silence
    }
    const outcome: core.CheckOutcome = c['timedOut'] === true ? 'timed-out' : 'failed';
    observations.push(
      raiseOne(
        sys,
        root,
        scope,
        nowIso,
        (ctx) => core.createCheckFailureCard(ctx, { phaseId: phase as string, checkId, outcome, evidenceRef: ref }),
        CHECK_PRODUCER,
        `phase ${phase as string}, check ${checkId}`,
      ),
    );
  }
  if (observations.length === 0) observations.push({ outcome: 'passed', cardId: null, line: `NO CARD: every check in ${ref} passed` });
  return { ok: true, observations };
}

/** The phase id of a reference, for a missing record: the file name before its first dot, when it is plain. */
function refPhase(ref: string): string {
  const base = ref.split('/').pop() ?? '';
  const head = base.split('.')[0] ?? '';
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(head) ? head : 'unknown-phase';
}

/**
 * A seat's output, as the owner hands it in. Only a signed-out or usage-cap reading raises a card; any other
 * output raises nothing in this phase. The text is classified and then dropped.
 */
export function observeSeatOutput(sys: System, root: string, scope: ProducerScope, seat: string, outputText: string): ObserveResult {
  const failure = core.seatFailureOfOutput(outputText);
  if (failure === null) return { ok: true, observations: [{ outcome: 'none', cardId: null, line: `NO CARD: ${seat} shows no sign-in or usage-cap failure` }] };
  return seatFailureResult(sys, root, scope, seat, failure);
}

/** The broker's own refusal record: each route that failed for a sign-in or usage-cap reason raises its card. */
export function observeSeatRefusal(sys: System, root: string, scope: ProducerScope, seat: string, refusal: ModelCallRefusal): ObserveResult {
  const failures = refusal.failures ?? [];
  const reasons = failures.map((f) => core.seatFailureOfReason(f.reason)).filter((f): f is core.SeatFailure => f !== null);
  const unique = [...new Set(reasons)];
  if (unique.length === 0) return { ok: true, observations: [{ outcome: 'none', cardId: null, line: `NO CARD: no ${seat} route failed for sign-in or usage-cap reasons` }] };
  const observations: Observation[] = [];
  for (const failure of unique) {
    const r = seatFailureResult(sys, root, scope, seat, failure);
    if (!r.ok) return r;
    observations.push(...r.observations);
  }
  return { ok: true, observations };
}

function seatFailureResult(sys: System, root: string, scope: ProducerScope, seat: string, failure: core.SeatFailure): ObserveResult {
  const nowIso = sys.now();
  const o = raiseOne(
    sys,
    root,
    scope,
    nowIso,
    (ctx) => core.createSeatFailureCard(ctx, seat as core.SeatId, failure),
    SEAT_PRODUCER,
    `seat ${seat}, ${failure}`,
  );
  return { ok: true, observations: [o] };
}
