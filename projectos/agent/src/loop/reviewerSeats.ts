/**
 * REVIEWER SEATS (contract 10A). The shared machinery that lets an independent review move from one reviewer seat to the next
 * when a seat's subscription is exhausted, without ever letting the choice of seat decide the verdict.
 *
 * WHAT IS HERE, AND WHAT IS NOT. This module holds the closed provider table, the loader for an ordered reviewer list, the
 * per-seat limit marks, the pin that keeps one candidate's review on one seat, and the gatekeeper overlap rule. It adds no seat
 * and reads no provider-roles file: the loop is forbidden to read `provider-roles.json` (PR-12), so the table is in code.
 *
 * THE THREAT MODEL, IN ONE PARAGRAPH. One trusted owner and host. Candidate content and model answers are untrusted. What is
 * protected: verdict shopping by moving between seats (across restarts, passes and correction rounds), a forged or stuck limit
 * mark, a wrong provider identity, and the loss of an earlier rejection. A provider or the host being compromised is out of
 * scope. The state files here are tamperable by the owner's own account, which is accepted.
 *
 * AN UNREADABLE LIMIT MARK NEVER MOVES A REVIEW (O7). A corrupt mark is read as "this seat is available", with a warning, so a
 * damaged file cannot push a review away from a seat. An unreadable PIN is the opposite case: it stops the review for the owner,
 * because a pin that cannot be read is the one thing that could otherwise be silently reselected (O6).
 */
import { randomBytes } from 'node:crypto';
import type { System } from '../system.js';
import { nodeInstallationStateDir } from '../nodeRuntimeRoot.js';
import { defaultPlatformStopStateDir } from './platformStop.js';
import type { GovernedContext } from '../governedContext.js';
import { readCommittedJson } from '../planApproval.js';
import { outsideCheckout } from './reviewCheckpoints.js';
import { GATEKEEPER_CONFIG_REL } from './gatekeeperConfig.js';
import { roleBindingProblems } from './reviewRoles.js';
import { CLAUDE_CODE_CLI } from './adapters/claudeCodeCli.js';
import { CODEX_CLI } from './adapters/codexCli.js';
import { CODEX_IMPLEMENTER } from './adapters/codexImplementer.js';
import { ANTIGRAVITY_CLI } from './adapters/antigravityCli.js';
import { authorisedWorkers, type AdapterRegistry, type AuthorisedWorker, type WorkerAdapter } from './workers.js';

// ---------------------------------------------------------------------------------------------------------------------------
// O2. PROVIDER IDENTITY. A closed table: adapter kind to the provider that serves it. A kind not in it has no provider.
// ---------------------------------------------------------------------------------------------------------------------------

const PROVIDER_OF_KIND: ReadonlyMap<string, string> = new Map([
  [CLAUDE_CODE_CLI, 'anthropic'],
  [CODEX_CLI, 'openai'],
  [CODEX_IMPLEMENTER, 'openai'],
  [ANTIGRAVITY_CLI, 'google'],
]);

/** The canonical provider of an adapter kind, or null when the kind is not in the closed table. */
export function canonicalProvider(kind: string): string | null {
  return PROVIDER_OF_KIND.get(kind) ?? null;
}

/**
 * How a kind is compared for "same provider". A kind in the table compares by its provider; one outside it compares by its own
 * kind name, so two unknown kinds are different only when their names are. (In a reviewer LIST longer than one, an unknown kind is
 * refused at load time, so this fallback reaches only the single-seat case that behaves exactly as it always has.)
 */
export function providerKey(kind: string): string {
  return canonicalProvider(kind) ?? kind;
}

/**
 * The gatekeeper's decider, as the committed config names it (`transport.decidedBy`), mapped to a provider. Only the interactive
 * ChatGPT gatekeeper is known today (Card 92a): it is served by openai. Any other name has no provider here.
 */
const GATEKEEPER_PROVIDER: ReadonlyMap<string, string> = new Map([['ChatGPT', 'openai']]);

export function gatekeeperProviderOf(decidedBy: string | null | undefined): string | null {
  if (typeof decidedBy !== 'string') return null;
  return GATEKEEPER_PROVIDER.get(decidedBy.trim()) ?? null;
}

/**
 * Does the gatekeeper share the reviewer's provider? Recorded on every reviewer record and in the run log (O4), never a refusal in
 * interactive mode. `'unknown'` when either side cannot be mapped, so an unmapped gatekeeper is not read as "no overlap".
 */
export function gatekeeperOverlap(reviewerProvider: string | null, gatekeeperProvider: string | null): boolean | 'unknown' {
  if (reviewerProvider === null || gatekeeperProvider === null) return 'unknown';
  return reviewerProvider === gatekeeperProvider;
}

/**
 * THE ONE PLACE AN AUTOMATIC GATEKEEPER WOULD ENFORCE EXCLUSION (O4, Card 92a). Card 43's rule, that the gatekeeper's provider must
 * differ from the reviewer's, binds only AUTOMATIC gatekeeper seats. No automatic gatekeeper exists today, so this is never true for
 * the configured gatekeeper and nothing refuses a seat on its account. When an automatic mode is added, it is asked here. Fails closed:
 * an automatic gatekeeper whose provider or the reviewer's cannot be established excludes the reviewer.
 */
export function automaticGatekeeperExcludes(
  reviewerProvider: string | null,
  gatekeeper: { readonly automatic: boolean; readonly provider: string | null },
): boolean {
  if (!gatekeeper.automatic) return false;
  return reviewerProvider === null || gatekeeper.provider === null || reviewerProvider === gatekeeper.provider;
}

// ---------------------------------------------------------------------------------------------------------------------------
// O3. THE SEAT LIST. The ordered reviewer seats, primary first. Malformed lists are refused by `readWorkers`; this adds the
// checks that need the adapter registry.
// ---------------------------------------------------------------------------------------------------------------------------

export interface ReviewerSeat {
  readonly worker: AuthorisedWorker;
  readonly adapter: WorkerAdapter;
}

export type ReviewerSeats =
  | { readonly ok: true; readonly seats: readonly ReviewerSeat[] }
  | { readonly ok: false; readonly problems: readonly string[] };

/**
 * The configured reviewer seats, in order. With no `reviewerWorkerIds` declared this is exactly the single seat `resolveReviewer`
 * always gave (or none), so today's configuration reads the same. With a declared list every entry must have an adapter that can
 * review, and for a list longer than one every entry must map to a known provider. Never throws.
 */
export function resolveReviewerSeats(context: GovernedContext, registry: AdapterRegistry): ReviewerSeats {
  const loaded = authorisedWorkers(context);
  if (!loaded.ok) {
    // An invalid configuration reads as no seat, as it always has, unless it declares a list: a malformed list is refused, not skipped.
    const execution = (context.config as unknown as Record<string, unknown>)['execution'];
    const declaresList = execution !== null && typeof execution === 'object' && (execution as Record<string, unknown>)['reviewerWorkerIds'] !== undefined;
    return declaresList ? { ok: false, problems: loaded.problems } : { ok: true, seats: [] };
  }
  if (loaded.reviewerWorkerIds.length === 0) {
    // The single seat, as `resolveReviewer` has always given it: a seat whose adapter is missing is no seat at all.
    if (loaded.reviewerWorkerId === null) return { ok: true, seats: [] };
    const worker = loaded.workers.find((w) => w.workerId === loaded.reviewerWorkerId);
    const adapter = worker === undefined ? undefined : registry[worker.kind];
    return worker === undefined || adapter === undefined ? { ok: true, seats: [] } : { ok: true, seats: [{ worker, adapter }] };
  }
  const ids = loaded.reviewerWorkerIds;
  const problems: string[] = [];
  const seats: ReviewerSeat[] = [];
  for (const id of ids) {
    const worker = loaded.workers.find((w) => w.workerId === id);
    if (worker === undefined) continue; // refused by the loader already; named there
    const adapter = registry[worker.kind];
    if (adapter === undefined) {
      problems.push(`reviewer '${id}' is of kind '${worker.kind}', for which no adapter is built in`);
      continue;
    }
    if (adapter.review === undefined) {
      problems.push(`reviewer '${id}' is of kind '${worker.kind}', whose adapter cannot run a review`);
      continue;
    }
    if (ids.length > 1 && canonicalProvider(worker.kind) === null) {
      problems.push(`reviewer '${id}' is of kind '${worker.kind}', which is not in the closed provider table; a reviewer list longer than one names known providers only`);
      continue;
    }
    seats.push({ worker, adapter });
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, seats };
}

/**
 * Why a seat may not review this implementer's work, or null when it may. In a list longer than one, a seat on the implementer's own
 * provider is not eligible: the second seat exists so that the reviewer is not the same provider as the implementer. A single configured
 * seat keeps its old rule, which records a same-provider reviewer and does not refuse it (reviewRoles.ts).
 */
export function seatIneligibility(seat: ReviewerSeat, implementer: AuthorisedWorker, listLongerThanOne: boolean): string | null {
  const binding = roleBindingProblems(implementer, seat.worker);
  if (binding.length > 0) return binding.join('; ');
  if (seat.adapter.review === undefined) return `its adapter (kind '${seat.worker.kind}') cannot run a review`;
  // FAILS CLOSED (R7): in a list longer than one, a kind outside the closed table has no provider, and "no provider" is never
  // "a different provider". The implementer's kind is held to the same rule.
  if (listLongerThanOne && canonicalProvider(implementer.kind) === null) {
    return `the implementer's kind ('${implementer.kind}') is not in the closed provider table, so whether the seat is on another provider cannot be established`;
  }
  if (listLongerThanOne && canonicalProvider(seat.worker.kind) === null) {
    return `its kind ('${seat.worker.kind}') is not in the closed provider table, so whether it is on another provider cannot be established`;
  }
  if (listLongerThanOne && providerKey(seat.worker.kind) === providerKey(implementer.kind)) {
    return `it is on the same provider as the implementer ('${implementer.kind}'), and a seat list longer than one reviews from a different provider`;
  }
  if (automaticGatekeeperExcludes(canonicalProvider(seat.worker.kind), { automatic: false, provider: null })) {
    return 'the automatic gatekeeper is on the same provider';
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------------
// O7. LIMIT MARKS. A small state file per worker id, outside the checkout. Written only from a typed usage-limit outcome.
// ---------------------------------------------------------------------------------------------------------------------------

/** When the provider states no usable reset time, a limit is assumed to last this long. */
export const LIMIT_DEFAULT_MS = 60 * 60 * 1000;
/** The longest any mark may last, whatever the provider states. */
export const LIMIT_MAX_MS = 24 * 60 * 60 * 1000;

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/;

export interface LimitMark {
  readonly schemaVersion: '1';
  readonly workerId: string;
  readonly markedAt: string;
  readonly expiresAt: string;
  readonly reason: string;
}

/**
 * The milliseconds of a CANONICAL timestamp, or null (C1b): the text must be exactly what `Date.toISOString` writes for the instant it
 * parses to. An impossible date (`2026-02-30`) parses by rolling into March, so its canonical form differs and it is refused, and a
 * time without its milliseconds is refused too. One rule for marks and pins alike.
 */
export function isoTime(text: unknown): number | null {
  if (typeof text !== 'string') return null;
  const ms = Date.parse(text);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString() === text ? ms : null;
}

/**
 * The canonical form of a time a caller hands in, for writing (C1b). Text that does not parse is returned unchanged, so the
 * validator refuses it on the way back in rather than a made-up time being written.
 */
export function canonicalIso(text: string): string {
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : text;
}

/**
 * When a mark made at `now` expires: the provider's stated reset time clamped to LIMIT_MAX_MS, or LIMIT_DEFAULT_MS when the reset time
 * is absent, unparseable, or not in the future. Null when `now` is not a usable time, so no mark is written with a made-up expiry (R8).
 */
export function expiryFor(now: string, resetAt: string | null): string | null {
  const nowMs = isoTime(now);
  if (nowMs === null) return null;
  const resetMs = resetAt === null ? null : isoTime(resetAt);
  if (resetMs !== null && resetMs > nowMs) return new Date(Math.min(resetMs, nowMs + LIMIT_MAX_MS)).toISOString();
  return new Date(nowMs + LIMIT_DEFAULT_MS).toISOString();
}

export function limitMarkPath(dir: string, workerId: string): string | null {
  return SAFE_NAME.test(workerId) ? `${dir}/${workerId}.json` : null;
}

/**
 * Whether a seat is limited now. A mark is EXPIRED when now is at or past its expiry, or when now is BEFORE its marking (a clock that
 * has gone back), and an expired mark does not limit the seat. A mark that cannot be read or does not hold what a mark holds is
 * treated as NOT limiting the seat, and the warning says so (O7). Skipping a seat never changes a mark, so it cannot extend one.
 */
export function seatLimit(
  sys: System,
  dir: string | null,
  workerId: string,
  now: string,
): { readonly limited: true; readonly until: string; readonly reason: string } | { readonly limited: false; readonly warning?: string } {
  if (dir === null) return { limited: false };
  const path = limitMarkPath(dir, workerId);
  if (path === null) return { limited: false, warning: `the limit mark name for '${workerId}' is not a safe file name; the seat is treated as available` };
  const text = sys.readText(path);
  if (text === null) {
    return sys.exists(path)
      ? { limited: false, warning: `the limit mark for '${workerId}' is there and cannot be read; the seat is treated as available` }
      : { limited: false };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { limited: false, warning: `the limit mark for '${workerId}' is not valid JSON; the seat is treated as available` };
  }
  const m = parsed as Partial<LimitMark> | null;
  // A mark must hold what one made here holds: a marking time and an expiry, in order, no longer than a day apart (R8). Anything
  // else is malformed, and a malformed mark does not limit the seat (O7).
  const markedMs = m === null || typeof m !== 'object' ? null : isoTime(m.markedAt);
  const expiresMs = m === null || typeof m !== 'object' ? null : isoTime(m.expiresAt);
  const ok =
    m !== null &&
    typeof m === 'object' &&
    m.schemaVersion === '1' &&
    m.workerId === workerId &&
    typeof m.reason === 'string' &&
    markedMs !== null &&
    expiresMs !== null &&
    expiresMs > markedMs &&
    expiresMs - markedMs <= LIMIT_MAX_MS;
  if (!ok) return { limited: false, warning: `the limit mark for '${workerId}' does not hold what a mark holds; the seat is treated as available` };
  const nowMs = isoTime(now);
  // A clock that cannot be read cannot clear a mark, so the seat is not moved to on its account (fails closed).
  if (nowMs === null) return { limited: true, until: m.expiresAt as string, reason: 'the clock gives no usable time' };
  if (nowMs >= (expiresMs as number) || nowMs < (markedMs as number)) return { limited: false };
  return { limited: true, until: m.expiresAt as string, reason: m.reason as string };
}

/**
 * Write a mark, atomically, only where the placement rules allow it. The placement is judged inside the trusted state folder `dir`,
 * which is outside the checkout (`outsideCheckout`), not from the checkout (R1).
 */
export function writeLimitMark(sys: System, root: string, dir: string, mark: LimitMark): boolean {
  const path = limitMarkPath(dir, mark.workerId);
  if (path === null || !outsideCheckout(root, dir)) return false;
  return writeAtomic(sys, dir, path, `${JSON.stringify(mark, null, 2)}\n`);
}

// ---------------------------------------------------------------------------------------------------------------------------
// O6. THE SEAT PIN. Once a review obligation has a seat, the same session and candidate keep that seat.
// ---------------------------------------------------------------------------------------------------------------------------

export interface SeatMove {
  readonly from: string;
  readonly to: string;
  readonly reason: string;
  readonly at: string;
}

/** A seat passed over at selection time (ineligible, or already limited), with why. Kept apart from moves (O8). */
export interface SeatSkip {
  readonly workerId: string;
  readonly reason: string;
  readonly at: string;
}

export interface SeatPinRound {
  readonly candidateDigest: string;
  readonly baseHead: string;
  /** The brief the review was given, as the loop wrote it (SectionBinding holds the same digest). */
  readonly briefSha256: string;
  /** The seat this candidate's review is on now. Changes only through a recorded move (O5(b)). */
  workerId: string;
  readonly selectedAt: string;
  /** The seat of the previous round of this session, when there was one (a correction round on new bytes). */
  readonly previousWorkerId: string | null;
  /** True once this seat has given an answer to this candidate's review. A seat that has answered never moves. */
  answered: boolean;
  /**
   * DISPATCHES BEGUN ON THE CURRENT SEAT (R2). Written, with `pending`, BEFORE each dispatch, so a dispatch that was made is on disk
   * before it can answer. Reset to zero when the review moves to another seat. A limit moves the review only when this is one: the
   * dispatch that was limited was the first one this seat was given for this candidate.
   */
  dispatches: number;
  /** True from the write before a dispatch until its outcome is recorded. Found true at the start of a pass, it counts as answered. */
  pending: boolean;
  /** Seats passed over when this round was chosen, with why. Logged again on each resumed pass (O8). */
  readonly skips: SeatSkip[];
  readonly moves: SeatMove[];
  /**
   * True for a round an earlier review of this session began before any pin existed (C2b): its seat is the primary one, and a
   * limit on it never moves the review to another seat. Absent or false otherwise.
   */
  readonly noSubstitution?: boolean;
}

export interface SeatPin {
  readonly schemaVersion: '1';
  readonly sessionId: string;
  readonly rounds: SeatPinRound[];
}

export type SeatPinRead = { readonly kind: 'none' } | { readonly kind: 'ok'; readonly pin: SeatPin } | { readonly kind: 'bad'; readonly why: string };

export function seatPinPath(dir: string, sessionId: string): string | null {
  return SAFE_NAME.test(sessionId) ? `${dir}/${sessionId}.json` : null;
}

/**
 * The session's pin, or why it cannot be used. A file that is there and is not a whole pin is `bad`, and the caller stops for the owner:
 * it is never treated as absent, since "absent" would let a seat be picked afresh.
 */
export function readSeatPin(sys: System, dir: string, sessionId: string): SeatPinRead {
  const path = seatPinPath(dir, sessionId);
  if (path === null) return { kind: 'bad', why: 'the session id is not a safe file name' };
  const text = sys.readText(path);
  if (text === null) return sys.exists(path) ? { kind: 'bad', why: 'the file is there and cannot be read' } : { kind: 'none' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { kind: 'bad', why: 'it is not valid JSON' };
  }
  const p = parsed as Partial<SeatPin> | null;
  if (p === null || typeof p !== 'object' || p.schemaVersion !== '1' || p.sessionId !== sessionId || !Array.isArray(p.rounds)) {
    return { kind: 'bad', why: 'it does not hold a seat pin for this session' };
  }
  // A pin with no round holds no decision, and is not a pin this loop could have written (R8): it is malformed, never empty.
  if (p.rounds.length === 0) return { kind: 'bad', why: 'it holds no round' };
  for (const r of p.rounds as Partial<SeatPinRound>[]) {
    if (!wholeRound(r)) return { kind: 'bad', why: 'one of its rounds is not a whole round' };
  }
  return { kind: 'ok', pin: p as SeatPin };
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const wholeAt = (v: unknown): boolean => isoTime(v) !== null;

function wholeRound(r: Partial<SeatPinRound> | null): boolean {
  if (r === null || typeof r !== 'object') return false;
  const skipsOk = Array.isArray(r.skips) && r.skips.every((k) => k !== null && typeof k === 'object' && isText(k.workerId) && typeof k.reason === 'string' && wholeAt(k.at));
  const movesOk = Array.isArray(r.moves) && r.moves.every((m) => m !== null && typeof m === 'object' && isText(m.from) && isText(m.to) && typeof m.reason === 'string' && wholeAt(m.at));
  return (
    isText(r.candidateDigest) &&
    isText(r.baseHead) &&
    isText(r.briefSha256) &&
    isText(r.workerId) &&
    wholeAt(r.selectedAt) &&
    (r.previousWorkerId === null || isText(r.previousWorkerId)) &&
    (r.noSubstitution === undefined || typeof r.noSubstitution === 'boolean') &&
    typeof r.answered === 'boolean' &&
    typeof r.pending === 'boolean' &&
    Number.isSafeInteger(r.dispatches) &&
    (r.dispatches as number) >= 0 &&
    skipsOk &&
    movesOk
  );
}

/**
 * Write a session's pin. The first write creates the file EXCLUSIVELY (so two passes cannot both believe they chose the first seat);
 * later writes replace it atomically. Returns false when the placement rules refuse, or the write fails.
 */
export function writeSeatPin(sys: System, root: string, dir: string, pin: SeatPin, create: boolean): boolean {
  const path = seatPinPath(dir, pin.sessionId);
  if (path === null || !outsideCheckout(root, dir)) return false;
  const text = `${JSON.stringify(pin, null, 2)}\n`;
  if (create) {
    // The first write creates the file exclusively: a pin that already exists is never replaced by this path (R13).
    if (sys.plainFilePlaceWithin !== undefined && !sys.plainFilePlaceWithin(dir, path)) return false;
    try {
      return sys.createExclusive(path, text);
    } catch {
      return false;
    }
  }
  return writeAtomic(sys, dir, path, text);
}

/**
 * Replace `path` with `text` through a temporary file in the same folder. The placement is judged inside `dir`, the trusted folder
 * (R1): a first write into a folder that does not exist yet passes, since the check starts at the folder and asks only about the
 * file. A failed rename removes the temporary file, so no stray copy of a pin or a mark is left behind.
 */
function writeAtomic(sys: System, dir: string, path: string, text: string): boolean {
  if (sys.plainFilePlaceWithin !== undefined && !sys.plainFilePlaceWithin(dir, path)) return false;
  const temp = `${path}.${randomBytes(6).toString('hex')}.tmp`;
  if (sys.plainFilePlaceWithin !== undefined && !sys.plainFilePlaceWithin(dir, temp)) return false;
  let renamed = false;
  try {
    sys.writeText(temp, text);
    renamed = sys.renameFile(temp, path);
  } catch {
    renamed = false;
  }
  if (!renamed) sys.removeFile(temp);
  return renamed;
}

// ---------------------------------------------------------------------------------------------------------------------------
// O4 (continued). The gatekeeper's decider as the committed config names it, or null when it cannot be read.
// ---------------------------------------------------------------------------------------------------------------------------

export function usableSeatStateDir(root: string, dir: string | null | undefined): string | null {
  return dir === undefined || dir === null || !outsideCheckout(root, dir) ? null : dir;
}

/**
 * The gatekeeper's decider for the overlap record (O4, R10). Read from the COMMITTED `.projectops/gatekeeper.json` only, with no
 * validation of the paid route: the overlap needs the name and nothing else. When the working copy names a different decider, or one
 * of the two cannot be read, the decider is unknown (null), so the overlap is recorded as unknown and the working copy is not trusted.
 */
export function committedGatekeeperDecider(sys: System, root: string): { readonly decidedBy: string | null; readonly note: string | null } {
  const decidedOf = (config: Record<string, unknown> | null): string | null => {
    const transport = config === null ? undefined : config['transport'];
    const named = transport !== null && typeof transport === 'object' ? (transport as Record<string, unknown>)['decidedBy'] : undefined;
    return typeof named === 'string' && named.trim() !== '' ? named.trim() : null;
  };
  const committed = decidedOf(readCommittedJson(sys, root, GATEKEEPER_CONFIG_REL));
  const workingText = sys.readText(`${root}/${GATEKEEPER_CONFIG_REL}`);
  let working: Record<string, unknown> | null = null;
  if (workingText !== null) {
    try {
      const parsed = JSON.parse(workingText) as unknown;
      working = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
    } catch {
      working = null;
    }
  }
  const fromWorking = decidedOf(working);
  if (committed === fromWorking) return { decidedBy: committed, note: null };
  return {
    decidedBy: null,
    note: `the gatekeeper's decider differs between the working copy of ${GATEKEEPER_CONFIG_REL} and the committed one (or one of them cannot be read); the committed value is not trusted here, and the gatekeeper overlap is recorded as unknown`,
  };
}

/** The subfolders of ProjectOS's installation state that hold seat pins and limit marks. */
export function seatStateFolders(base: string): { readonly pins: string; readonly limits: string } {
  return { pins: `${base}/reviewer-seats`, limits: `${base}/reviewer-limits` };
}

/**
 * The review baseline of one session (contract 11, B): the candidate its last complete review recorded, and the digest of that
 * review's record. It lives in ProjectOS's state folder outside the checkout, like the seat pins, and is written only by the loop.
 */
export function reviewBaselinePath(dir: string, sessionId: string): string | null {
  return SAFE_NAME.test(sessionId) ? `${dir}/review-baselines/${sessionId}.json` : null;
}

/** Write a session's baseline, replacing any earlier one. False when the placement rules refuse or the write fails. */
export function writeReviewBaseline(sys: System, root: string, dir: string, sessionId: string, text: string): boolean {
  const path = reviewBaselinePath(dir, sessionId);
  if (path === null || !outsideCheckout(root, dir)) return false;
  return writeAtomic(sys, `${dir}/review-baselines`, path, text);
}

/** The baseline text of one session as it stands, or null when there is none or it cannot be read. */
export function readReviewBaseline(sys: System, dir: string, sessionId: string): string | null {
  const path = reviewBaselinePath(dir, sessionId);
  return path === null ? null : sys.readText(path);
}

/**
 * CARD 101 (C11D-02): what the session's baseline is, as far as the trusted state can tell. A file that exists and cannot be read is
 * NOT absent. Only `absent` lets an attestation be written or used beside it; `unreadable` refuses both.
 */
export type ReviewBaselineState = { readonly kind: 'absent' } | { readonly kind: 'present'; readonly text: string } | { readonly kind: 'unreadable' };

export function readReviewBaselineState(sys: System, dir: string, sessionId: string): ReviewBaselineState {
  const path = reviewBaselinePath(dir, sessionId);
  if (path === null) return { kind: 'unreadable' };
  const text = sys.readText(path);
  if (text !== null) return { kind: 'present', text };
  return sys.exists(path) ? { kind: 'unreadable' } : { kind: 'absent' };
}

/** What an owner attestation says, fixed: it vouches for one earlier record and for nothing about the candidate (contract 11, C, Card 99). */
export const ATTESTATION_STATEMENT = 'the owner attests that the earlier reviewer record with this digest is the last complete review of this session; no candidate baseline exists for it';

/** One owner attestation as it is read back whole. */
export interface ReviewAttestation {
  readonly schemaVersion: '1';
  readonly sessionId: string;
  readonly recordSha256: string;
  readonly statement: string;
  readonly attestedAt: string;
}

export function reviewAttestationPath(dir: string, sessionId: string): string | null {
  return SAFE_NAME.test(sessionId) ? `${dir}/review-attestations/${sessionId}.json` : null;
}

/**
 * The attestation of one session, read back whole or not at all, and read as strictly as a baseline: the file must be exactly the
 * bytes `writeReviewAttestation` writes for the fields it holds. That refuses an unknown key, a duplicate key (`JSON.parse` would keep
 * the last one), a field of the wrong type, a digest that is not 64 lowercase hex, and an `attestedAt` that is not a real time.
 */
export function readReviewAttestation(sys: System, dir: string, sessionId: string): ReviewAttestation | null {
  const path = reviewAttestationPath(dir, sessionId);
  const text = path === null ? null : sys.readText(path);
  if (text === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const a = parsed as Record<string, unknown>;
  if (a['schemaVersion'] !== '1' || a['sessionId'] !== sessionId || a['statement'] !== ATTESTATION_STATEMENT) return null;
  if (typeof a['recordSha256'] !== 'string' || !/^[0-9a-f]{64}$/.test(a['recordSha256'])) return null;
  if (typeof a['attestedAt'] !== 'string' || isoTime(a['attestedAt']) === null) return null;
  const attestation = { schemaVersion: '1' as const, sessionId, recordSha256: a['recordSha256'], statement: ATTESTATION_STATEMENT, attestedAt: a['attestedAt'] };
  if (text !== attestationText(attestation)) return null;
  return attestation;
}

/** The bytes of an attestation: the one shape the writer writes and the reader accepts. */
function attestationText(a: { readonly schemaVersion: '1'; readonly sessionId: string; readonly recordSha256: string; readonly statement: string; readonly attestedAt: string }): string {
  return `${JSON.stringify({ schemaVersion: a.schemaVersion, sessionId: a.sessionId, recordSha256: a.recordSha256, statement: a.statement, attestedAt: a.attestedAt }, null, 2)}\n`;
}

/**
 * The folder the trusted state of the review is kept in: the installation's own folder, unless the caller names one. The loop and the
 * owner's command both resolve it here, so the command can never write where the loop does not read.
 *
 * CROSS-CHECKED WHEN NOT NAMED (OS-1a). The installation folder comes from the environment (LOCALAPPDATA and friends), which any parent
 * process can redirect. The folder returned is the one the emergency stop's check verified against the account profile folder
 * (`defaultPlatformStopStateDir`). When they disagree, or the profile is unavailable, this returns null (see `reviewStateUnverifiable`),
 * and it never falls back to the unchecked folder. A name the caller gives (a test's override, or an explicit null) is returned as given.
 */
export function reviewStateDirOf(named: string | null | undefined): string | null {
  if (named !== undefined) return named;
  return defaultPlatformStopStateDir();
}

/**
 * UNVERIFIABLE, NOT ABSENT (OS-1a, P1). True when this host does name a state folder (the environment gives one) but the account profile
 * folder disagrees with it or cannot be read, so the folder cannot be verified. That is the case that must stop a run. It is NOT the case
 * "this host gives no state folder at all" (null from `nodeInstallationStateDir`), which keeps its accepted legacy behaviour (C10A-RA).
 * A folder the caller names is never unverifiable.
 */
export function reviewStateUnverifiable(named: string | null | undefined): boolean {
  return named === undefined && nodeInstallationStateDir() !== null && defaultPlatformStopStateDir() === null;
}

/**
 * Write the owner's attestation of one earlier record. Refused, and nothing is written, when the state folder is not usable, the
 * digest is not 64 lowercase hex characters, a candidate baseline already exists for the session, or an attestation already exists
 * (none is ever overwritten). Called only by the owner's command: the loop and the workers never call it.
 */
export function writeReviewAttestation(
  sys: System,
  root: string,
  dir: string,
  sessionId: string,
  recordSha256: string,
  attestedAt: string,
): { readonly ok: true; readonly path: string; readonly text: string } | { readonly ok: false; readonly problem: string } {
  if (!outsideCheckout(root, dir)) return { ok: false, problem: 'the state folder is not usable (it must be an absolute folder outside the repository)' };
  const path = reviewAttestationPath(dir, sessionId);
  if (path === null) return { ok: false, problem: 'the session id does not make a safe file name' };
  if (!/^[0-9a-f]{64}$/.test(recordSha256)) return { ok: false, problem: 'the record digest is not 64 lowercase hexadecimal characters' };
  const baseline = readReviewBaselineState(sys, dir, sessionId);
  if (baseline.kind === 'present') return { ok: false, problem: 'a candidate baseline already exists for this session, so no attestation is written' };
  if (baseline.kind === 'unreadable') return { ok: false, problem: 'a candidate baseline for this session is there, or cannot be told apart from absent, and it cannot be read, so no attestation is written' };
  if (sys.exists(path)) return { ok: false, problem: 'an attestation already exists for this session; it is not overwritten' };
  const text = attestationText({ schemaVersion: '1', sessionId, recordSha256, statement: ATTESTATION_STATEMENT, attestedAt });
  // ONE EXCLUSIVE CREATE: the filesystem refuses a second attestation, so two owner runs cannot both write one (the pre-check above
  // only gives the clearer words).
  if (!sys.createExclusive(path, text)) return { ok: false, problem: 'the attestation could not be written, or an attestation already exists for this session; none is overwritten' };
  return { ok: true, path, text };
}
