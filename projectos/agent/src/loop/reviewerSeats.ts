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
import type { GovernedContext } from '../governedContext.js';
import { outsideCheckout } from './reviewCheckpoints.js';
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
 * When a mark made now expires. The provider's stated reset time, clamped to LIMIT_MAX_MS; or LIMIT_DEFAULT_MS when the reset time
 * is absent, unparseable, or not in the future.
 */
export function expiryFor(now: string, resetAt: string | null): string {
  const nowMs = Date.parse(now);
  const resetMs = resetAt === null ? Number.NaN : Date.parse(resetAt);
  if (Number.isFinite(resetMs) && resetMs > nowMs) return new Date(Math.min(resetMs, nowMs + LIMIT_MAX_MS)).toISOString();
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
  const ok =
    m !== null &&
    typeof m === 'object' &&
    m.schemaVersion === '1' &&
    m.workerId === workerId &&
    typeof m.markedAt === 'string' &&
    typeof m.expiresAt === 'string' &&
    typeof m.reason === 'string' &&
    Number.isFinite(Date.parse(m.markedAt)) &&
    Number.isFinite(Date.parse(m.expiresAt));
  if (!ok) return { limited: false, warning: `the limit mark for '${workerId}' does not hold what a mark holds; the seat is treated as available` };
  const nowMs = Date.parse(now);
  if (nowMs >= Date.parse(m.expiresAt as string) || nowMs < Date.parse(m.markedAt as string)) return { limited: false };
  return { limited: true, until: m.expiresAt as string, reason: m.reason as string };
}

/** Write a mark, atomically (a temporary file renamed over the name), only where the placement rules allow it. */
export function writeLimitMark(sys: System, root: string, dir: string, mark: LimitMark): boolean {
  const path = limitMarkPath(dir, mark.workerId);
  if (path === null || !outsideCheckout(root, dir)) return false;
  return writeAtomic(sys, root, path, `${JSON.stringify(mark, null, 2)}\n`);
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
  readonly moves: SeatMove[];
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
  for (const r of p.rounds as Partial<SeatPinRound>[]) {
    const shaped =
      r !== null &&
      typeof r === 'object' &&
      typeof r.candidateDigest === 'string' &&
      typeof r.baseHead === 'string' &&
      typeof r.briefSha256 === 'string' &&
      typeof r.workerId === 'string' &&
      typeof r.selectedAt === 'string' &&
      (r.previousWorkerId === null || typeof r.previousWorkerId === 'string') &&
      typeof r.answered === 'boolean' &&
      Array.isArray(r.moves);
    if (!shaped) return { kind: 'bad', why: 'one of its rounds is not a whole round' };
  }
  return { kind: 'ok', pin: p as SeatPin };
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
    if (sys.plainFilePlaceWithin !== undefined && !sys.plainFilePlaceWithin(root, path)) return false;
    try {
      return sys.createExclusive(path, text);
    } catch {
      return false;
    }
  }
  return writeAtomic(sys, root, path, text);
}

function writeAtomic(sys: System, root: string, path: string, text: string): boolean {
  if (sys.plainFilePlaceWithin !== undefined && !sys.plainFilePlaceWithin(root, path)) return false;
  const temp = `${path}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    sys.writeText(temp, text);
    return sys.renameFile(temp, path);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// O4 (continued). The gatekeeper's decider as the committed config names it, or null when it cannot be read.
// ---------------------------------------------------------------------------------------------------------------------------

export function usableSeatStateDir(root: string, dir: string | null | undefined): string | null {
  return dir === undefined || dir === null || !outsideCheckout(root, dir) ? null : dir;
}

/** The subfolders of ProjectOS's installation state that hold seat pins and limit marks. */
export function seatStateFolders(base: string): { readonly pins: string; readonly limits: string } {
  return { pins: `${base}/reviewer-seats`, limits: `${base}/reviewer-limits` };
}
