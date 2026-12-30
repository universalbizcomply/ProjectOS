/**
 * THE ATTEMPT LEDGER (owner Card 28a, 23 Dec 2026: "A: Redesign"). Every worker attempt's account of its own effects, kept.
 *
 * WHY IT EXISTS. Card 26 decided that every attempt attests its own effects. The first implementation kept one effects record per
 * session and set it aside before each attempt, then needed a snapshot, a marker and in-memory flags to remember what an attempt that
 * no longer had a record had said. Twenty-five review rounds found the gaps between those mechanisms: an interruption, a resume, an
 * exit between two of them. The independent reviewer's diagnosis (consultation, 23 Dec 2026) was that the history of attempts was
 * being kept in a file that represented only the latest one. This module keeps the history itself.
 *
 * THE SHAPE. For each attempt N of a session, two files beside the session's records:
 *  - `<session>.attempt-NNN.json`, the RUNNER's record: written before the worker starts, and again when its account is judged. The
 *    worker's grant covers only `*.findings.json` and `*.effects.json`, so it cannot write this one.
 *  - `<session>.attempt-NNN.effects.json`, the WORKER's account of what attempt N did. The brief names it for that attempt only. It is
 *    never deleted, so an earlier attempt's account can never stand in for a later one, and the runner binds its digest when it judges.
 *  - `<session>.attempt-NNN.owner.json`, written only by the OWNER, for an attempt that left no usable account (its run was
 *    interrupted, or its worker never wrote one): the owner's own account of that attempt, after reviewing it. Its name ends in neither
 *    `.findings.json` nor `.effects.json`, so no worker grant covers it. It can make such an attempt's account usable, and add a
 *    protected effect; it can never take a protected effect back or mend an account that changed after it was judged.
 *
 * THE RULE, the same for the runner before every dispatch and for the closure gate:
 *  - any protected effect stated as true by any attempt, however incomplete its record   → protected;
 *  - any attempt with no usable account (never judged, or judged without one), and none from the owner → unattested;
 *  - any judged account that no longer hashes to what was judged, or a ledger out of order → integrity failure;
 *  - at least one attempt, and every attempt usable and clean                              → effects established.
 */
import { createHash } from 'node:crypto';
import type { System } from '../system.js';
import { join, projectopsDir } from '../context.js';
import { attestationProblems, PROTECTED_EFFECT_FIELDS } from './outcome.js';

const RECORD_KIND = 'projectos-attempt-record';
const ATTEMPT_DIGITS = 3;

export interface AttemptJudgement {
  /** The sha256 of the account as the runner read it, or null when there was none. */
  readonly effectsSha256: string | null;
  /** Whether that account was a complete attestation. */
  readonly attested: boolean;
  /** Protected effects it, or any earlier judgement of this attempt, stated as true. Only ever grows. */
  readonly protectedEffects: readonly string[];
  /** Set when the account was obtained by the records-only recovery (Card 28b). */
  readonly recovered: boolean;
}

export interface AttemptRecord {
  readonly kind: typeof RECORD_KIND;
  readonly phaseId: string;
  readonly sessionId: string;
  readonly attempt: number;
  readonly effectsPath: string;
  readonly judged: AttemptJudgement | null;
}

export interface LedgerState {
  /** How many attempts the session has recorded. The next attempt is this plus one. */
  readonly attempts: number;
  readonly protected: readonly { readonly attempt: number; readonly fields: readonly string[] }[];
  readonly unattested: readonly number[];
  readonly integrity: readonly string[];
}

const executionDir = (root: string): string => join(projectopsDir(root), 'execution');
const pad = (n: number): string => String(n).padStart(ATTEMPT_DIGITS, '0');

function checkedSession(sessionId: string): string {
  // An id that itself carries the attempt infix could make one session's records read as another's attempts.
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(sessionId) || sessionId.includes('.attempt-')) {
    throw new Error(`attempt ledger: '${sessionId}' is not a session identifier the ledger can name records for`);
  }
  return sessionId;
}

export const attemptRecordPath = (root: string, sessionId: string, attempt: number): string =>
  join(executionDir(root), `${checkedSession(sessionId)}.attempt-${pad(attempt)}.json`);

export const attemptEffectsPath = (root: string, sessionId: string, attempt: number): string =>
  join(executionDir(root), `${checkedSession(sessionId)}.attempt-${pad(attempt)}.effects.json`);

/** The same account, as a path relative to the governed root: the form a worker's tool grant names. */
export const attemptEffectsRel = (sessionId: string, attempt: number): string =>
  `.projectops/execution/${checkedSession(sessionId)}.attempt-${pad(attempt)}.effects.json`;

/** The owner's account of attempt N, for an attempt that left none of its own. No worker grant covers this name. */
export const attemptOwnerPath = (root: string, sessionId: string, attempt: number): string =>
  join(executionDir(root), `${checkedSession(sessionId)}.attempt-${pad(attempt)}.owner.json`);

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * The protected effects a record states as true, HOWEVER MALFORMED THE RECORD AROUND THEM (structured review round 24). A record that
 * fails the attestation schema is no attestation, but a protected field it states as true is still a claim. The record is read as
 * JSON when it parses, AND by field name in its raw text either way (round 26, SEC-01): JSON keeps the last of two duplicate keys,
 * so a record stating a field true and then false would otherwise lose the claim. A formatting mistake can never hide one.
 */
export function namedProtected(text: string | null): readonly string[] {
  if (text === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  const rec = parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  const claimed = rawTrueKeys(text);
  return PROTECTED_EFFECT_FIELDS.filter((field) => rec[field] === true || claimed.has(field) || new RegExp(`"${field}"\\s*:\\s*true`).test(text));
}

/**
 * Every key the raw text gives the value `true`, with its JSON escapes decoded (round 27, SEC-01): a key spelled with `\\u` escapes
 * is the same key to a JSON reader, so it is the same claim here. Read anywhere in the text, so it can only add a claim.
 */
function rawTrueKeys(text: string): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const m of text.matchAll(/"((?:[^"\\]|\\.)*)"\s*:\s*true/g)) {
    const spelled = m[1] as string;
    try {
      keys.add(JSON.parse(`"${spelled}"`) as string);
    } catch {
      keys.add(spelled);
    }
  }
  return keys;
}

/** Whether a record's text is a complete attestation. */
function isAttestation(text: string | null): boolean {
  if (text === null) return false;
  try {
    return attestationProblems(JSON.parse(text)).length === 0;
  } catch {
    return false;
  }
}

/**
 * Whether a runner record's stored `effectsPath` names the account of this attempt. Exactly two forms are accepted (RUN18-R3):
 *  (a) the repository-relative path, equal to `expectedRel`;
 *  (b) a legacy absolute path, whose tail after backslashes are read as forward slashes is exactly `/<expectedRel>`, and whose leading
 *      portion is an absolute root (a drive letter followed by a slash or nothing, or a leading slash; `C:name` is drive-relative and refused): the same file under some checkout root.
 * A path with a `..` segment is refused whatever it names. Everything else (another session or attempt, an empty string, a relative
 * path that is not the expected one) is refused.
 */
function namesThisAccount(stored: unknown, expectedRel: string): boolean {
  if (typeof stored !== 'string') return false;
  if (stored === expectedRel) return true;
  const normal = stored.replace(/\\/g, '/');
  if (normal.split('/').includes('..')) return false;
  const tail = `/${expectedRel}`;
  if (!normal.endsWith(tail)) return false;
  return /^(?:[A-Za-z]:(?:\/|$)|\/)/.test(normal.slice(0, normal.length - tail.length));
}

function parseRecord(text: string | null, sessionId: string, attempt: number, effectsRel: string): AttemptRecord | string {
  if (text === null) return `attempt ${attempt} has no runner record`;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return `the runner record for attempt ${attempt} is not valid JSON`;
  }
  const r = v as Record<string, unknown> | null;
  if (r === null || typeof r !== 'object' || r['kind'] !== RECORD_KIND || typeof r['phaseId'] !== 'string' || r['sessionId'] !== sessionId || r['attempt'] !== attempt || !namesThisAccount(r['effectsPath'], effectsRel)) {
    return `the runner record for attempt ${attempt} does not name this session, this attempt and its own account`;
  }
  const j = r['judged'];
  if (j === null) return r as unknown as AttemptRecord;
  const jr = j as Record<string, unknown> | undefined;
  if (
    jr === undefined || typeof jr !== 'object' ||
    !(jr['effectsSha256'] === null || (typeof jr['effectsSha256'] === 'string' && /^[0-9a-f]{64}$/.test(jr['effectsSha256']))) ||
    typeof jr['attested'] !== 'boolean' || typeof jr['recovered'] !== 'boolean' ||
    !Array.isArray(jr['protectedEffects']) || !jr['protectedEffects'].every((f) => typeof f === 'string')
  ) {
    return `the runner record for attempt ${attempt} holds a judgement the ledger cannot read`;
  }
  return r as unknown as AttemptRecord;
}

/**
 * The attempt numbers recorded for a session, sorted: those the directory lists, and those found by asking for attempt 1, 2, ... in
 * turn, so a listing that misses a file cannot shorten the ledger.
 */
function recordedNumbers(sys: System, root: string, sessionId: string): readonly number[] {
  const prefix = `${checkedSession(sessionId)}.attempt-`;
  const numbers = new Set<number>();
  for (const name of sys.listDir(executionDir(root))) {
    if (!name.startsWith(prefix)) continue;
    const m = /^(\d{3,6})\.json$/.exec(name.slice(prefix.length));
    if (m !== null) numbers.add(Number(m[1]));
  }
  for (let n = 1; sys.exists(attemptRecordPath(root, sessionId, n)); n += 1) numbers.add(n);
  return [...numbers].sort((a, b) => a - b);
}

/** Whether a session keeps an attempt ledger (sessions run before Card 28 do not). */
export function hasLedger(sys: System, root: string, sessionId: string): boolean {
  return sys.exists(attemptRecordPath(root, sessionId, 1)) || sys.exists(attemptEffectsPath(root, sessionId, 1));
}

/**
 * The sessions whose attempt records name this phase, from the records themselves. A session the runner dispatched a worker for
 * has one even when the run was interrupted before any evidence or session record was written. A record that cannot be read as a
 * runner record of SOME phase (one cut short while it was rewritten, round 26 AC4-01) is counted for every phase: whose it was is
 * unknown, and the ledger rule then finds it unreadable, an integrity failure the owner resolves. Never throws.
 */
export function ledgerSessionsOf(sys: System, root: string, phaseId: string): readonly string[] {
  const found = new Set<string>();
  let names: readonly string[];
  try {
    names = sys.listDir(executionDir(root));
  } catch {
    return [];
  }
  for (const name of names) {
    const m = /^([A-Za-z0-9_.-]{1,64})\.attempt-(\d{3,6})\.json$/.exec(name);
    if (m === null || (m[1] as string).includes('.attempt-')) continue;
    let r: Record<string, unknown> | null = null;
    try {
      const v: unknown = JSON.parse(sys.readText(join(executionDir(root), name)) ?? '');
      if (v !== null && typeof v === 'object') r = v as Record<string, unknown>;
    } catch {
      r = null;
    }
    const anotherPhases = r !== null && r['kind'] === RECORD_KIND && typeof r['phaseId'] === 'string' && r['phaseId'] !== phaseId && r['sessionId'] === m[1];
    if (!anotherPhases) found.add(m[1] as string);
  }
  return [...found].sort();
}

/**
 * Write a runner record, read it back, and make it durable before anything relies on it (three-seat discussion, gap B): a record
 * that only the cache holds would vanish in a power loss, and with it the attempt it registers. A system that can flush must; one
 * that cannot flush (an in-memory test system has no `syncFile`) has nothing to lose.
 */
function writeVerified(sys: System, path: string, record: AttemptRecord): boolean {
  const text = `${JSON.stringify(record, null, 2)}\n`;
  try {
    sys.writeText(path, text);
  } catch {
    return false;
  }
  if (sys.readText(path) !== text) return false;
  return sys.syncFile === undefined || sys.syncFile(path);
}

/**
 * Record attempt N before its worker starts. Refused when attempt N already has a runner record or an account: either would be an
 * attempt the runner never dispatched, or one it dispatched and lost track of, and an account written before the worker ran cannot be
 * told apart from one it wrote.
 */
export function beginAttempt(sys: System, root: string, phaseId: string, sessionId: string, attempt: number): { readonly ok: true; readonly effectsPath: string } | { readonly ok: false; readonly problem: string } {
  const path = attemptRecordPath(root, sessionId, attempt);
  const effectsPath = attemptEffectsPath(root, sessionId, attempt);
  if (sys.exists(path)) return { ok: false, problem: `attempt ${attempt} already has a runner record` };
  if (sys.exists(effectsPath)) return { ok: false, problem: `an effects account for attempt ${attempt} exists before that attempt was dispatched` };
  // An owner's account written before the attempt ran would settle it with no review of what it did (structured review round 32).
  if (sys.exists(attemptOwnerPath(root, sessionId, attempt))) return { ok: false, problem: `an owner's account for attempt ${attempt} exists before that attempt was dispatched` };
  // The runner record names its account relative to the checkout, so the same records read from another checkout folder agree.
  const record: AttemptRecord = { kind: RECORD_KIND, phaseId, sessionId, attempt, effectsPath: attemptEffectsRel(sessionId, attempt), judged: null };
  if (!writeVerified(sys, path, record)) return { ok: false, problem: `the runner record for attempt ${attempt} could not be written, read back and made durable` };
  return { ok: true, effectsPath };
}

/**
 * Judge attempt N on the account text the runner read (`text`, null when there was none), and record it. Protected effects are the
 * union with any earlier judgement of the same attempt: a later account, recovered or not, can never take one back.
 */
export function judgeAttempt(
  sys: System,
  root: string,
  sessionId: string,
  attempt: number,
  text: string | null,
  recovered: boolean,
  attestable = true,
): { readonly ok: true; readonly judgement: AttemptJudgement } | { readonly ok: false; readonly problem: string } {
  const path = attemptRecordPath(root, sessionId, attempt);
  const current = parseRecord(sys.readText(path), sessionId, attempt, attemptEffectsRel(sessionId, attempt));
  if (typeof current === 'string') return { ok: false, problem: current };
  const earlier = current.judged?.protectedEffects ?? [];
  const judgement: AttemptJudgement = {
    effectsSha256: text === null ? null : sha256(text),
    attested: attestable && isAttestation(text),
    protectedEffects: [...new Set([...earlier, ...namedProtected(text)])],
    recovered,
  };
  if (!writeVerified(sys, path, { ...current, judged: judgement })) return { ok: false, problem: `the runner record for attempt ${attempt} could not be written, read back and made durable` };
  return { ok: true, judgement };
}

/** The ledger as it stands: what every recorded attempt of the session established. Never throws. */
export function reconcileAttempts(sys: System, root: string, sessionId: string): LedgerState {
  let numbers: readonly number[];
  try {
    numbers = recordedNumbers(sys, root, sessionId);
  } catch {
    return { attempts: 0, protected: [], unattested: [], integrity: ['the attempt records of this session could not be listed'] };
  }
  const integrity: string[] = [];
  const protectedList: { attempt: number; fields: readonly string[] }[] = [];
  const unattested: number[] = [];
  numbers.forEach((n, i) => {
    if (n !== i + 1) integrity.push(`the attempt records are not numbered 1 to ${numbers.length} without a gap (found ${n} at position ${i + 1})`);
  });
  // An account for an attempt the runner has not recorded was written before that attempt was dispatched: it is no attempt's.
  const next = (numbers[numbers.length - 1] ?? 0) + 1;
  if (sys.exists(attemptOwnerPath(root, sessionId, next))) {
    integrity.push(`an owner's account exists for attempt ${next}, which the runner never recorded dispatching`);
  }
  if (sys.exists(attemptEffectsPath(root, sessionId, next))) {
    integrity.push(`an effects account exists for attempt ${next}, which the runner never recorded dispatching`);
    const early = namedProtected(sys.readText(attemptEffectsPath(root, sessionId, next)));
    if (early.length > 0) protectedList.push({ attempt: next, fields: early });
  }
  for (const n of numbers) {
    const effectsPath = attemptEffectsPath(root, sessionId, n);
    const record = parseRecord(sys.readText(attemptRecordPath(root, sessionId, n)), sessionId, n, attemptEffectsRel(sessionId, n));
    const text = sys.readText(effectsPath);
    const ownerText = sys.readText(attemptOwnerPath(root, sessionId, n));
    const nowNamed = [...new Set([...namedProtected(text), ...namedProtected(ownerText)])];
    if (typeof record === 'string') {
      integrity.push(record);
      if (nowNamed.length > 0) protectedList.push({ attempt: n, fields: nowNamed });
      continue;
    }
    const fields = [...new Set([...(record.judged?.protectedEffects ?? []), ...nowNamed])];
    if (fields.length > 0) protectedList.push({ attempt: n, fields });
    // Once judged, the account is bound, attested or not (round 33, SEC-01): one changed after its judgement, even by a records-only
    // recovery interrupted before the runner judged it again, is no account the owner's can settle over.
    if (record.judged !== null && (text === null ? null : sha256(text)) !== record.judged.effectsSha256) {
      integrity.push(`the effects account of attempt ${n} is no longer the one the runner judged`);
    }
    if (record.judged === null || !record.judged.attested || record.judged.effectsSha256 === null) {
      // The attempt's own account is unusable. The owner's account of it, when complete, settles it; nothing else does.
      if (!isAttestation(ownerText)) unattested.push(n);
    }
  }
  return { attempts: numbers.length, protected: protectedList, unattested, integrity };
}

/** Whether the ledger establishes the session's effects: at least one attempt, and nothing protected, unattested or altered. */
export function effectsEstablished(state: LedgerState): boolean {
  return state.attempts > 0 && state.protected.length === 0 && state.unattested.length === 0 && state.integrity.length === 0;
}

/**
 * A SESSION DISPATCHED BEFORE THE LEDGER EXISTED, CARRIED INTO IT (structured review rounds 30 and 31). Such a session has a session
 * record (written only after a worker returns) and no attempt record. Its earlier attempts' only account is the session-level effects
 * record, and that record cannot say which attempt wrote it: a retry that wrote nothing leaves the first attempt's account in place.
 * So before this run dispatches anything, that history becomes attempt 1, its account copied from the session-level record (when
 * there is one) so any protected effect it names is kept, and it is judged NEVER ATTESTED, whatever that record says. The session
 * then waits for the owner, who reviews those attempts and settles them with the owner's account of attempt 1, as for any attempt
 * without an account of its own. Returns the problem met, or null. Never throws; anything it cannot do leaves the ledger in a state
 * the rule refuses.
 */
export function carryLegacyIntoLedger(sys: System, root: string, phaseId: string, sessionId: string, legacyText: string | null): string | null {
  const begun = beginAttempt(sys, root, phaseId, sessionId, 1);
  if (!begun.ok) return begun.problem;
  if (legacyText !== null) {
    try {
      sys.writeText(begun.effectsPath, legacyText);
    } catch {
      return 'the earlier account could not be carried into attempt 1';
    }
  }
  const judged = judgeAttempt(sys, root, sessionId, 1, sys.readText(begun.effectsPath), false, false);
  return judged.ok ? null : judged.problem;
}

/** A plain-English account of what the ledger found, for a stop detail. */
export function describeLedger(state: LedgerState): string {
  const parts: string[] = [];
  for (const p of state.protected) parts.push(`attempt ${p.attempt} recorded a protected effect (${p.fields.join(', ')})`);
  if (state.unattested.length > 0) parts.push(`attempt ${state.unattested.join(', ')} has no usable effects attestation`);
  parts.push(...state.integrity);
  return parts.join('; ');
}
