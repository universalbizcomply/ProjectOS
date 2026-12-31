/**
 * D11 — the loop dispatches the independent reviewer and writes its record. PROJECTOS-KERNEL-ROLE-REVIEW1A.
 *
 * WHO AUTHORS WHAT. The reviewer worker is started by the loop AFTER the implementer exited, with a
 * nonce the implementer never saw. Its reply is read from its stdout and nothing it writes to disk is
 * trusted. The record is written by THIS module, and the caller credits reviews from the returned
 * object — never from the file — so a record planted or edited on disk credits nothing.
 *
 * THE REVIEWER MAY NOT MOVE THE CANDIDATE. The candidate identity is computed before and after the
 * reviewer runs; any difference discards the review. The record is bound to the BEFORE identity, which
 * is the identity of the bytes the reviewer was asked about. (Writing the record itself changes the
 * working tree, because `.projectops/execution/` is not ignored, so the gatekeeper later seals a
 * candidate that INCLUDES the record — which is what it should be shown.)
 */
import { createHash, randomBytes } from 'node:crypto';
import type { System } from '../system.js';
import type { WorkerBrief } from './brief.js';
import { candidateDigest, computeCandidateIdentity, type CandidateGit } from './candidateIdentity.js';
import type { CandidateEntry } from '@projectos/core';
import {
  EARLIER_FINDINGS_SHOWN,
  EARLIER_SUMMARY_SHOWN,
  EARLIER_TOTAL_MAX,
  REVIEW_COMMAND_MAX,
  REVIEW_PATHS_SHOWN,
  REVIEW_SUMMARY_MAX,
  deltaEarlierFits,
  windowsCommandLineLength,
  SECTION_INSTRUCTION_MAX,
  aggregateVerdict,
  completeEarlierReview,
  deltaVerdict,
  FOLLOW_UP_REFUSED,
  earlierHandle,
  parseSectionDispositions,
  planReviewSections,
  sectionFindings,
  sectionFollowUps,
  sectionReviewInstruction,
  undisposedFindings,
  reviewDiagnosticsLine,
  inert,
  answered,
  parseReviewerVerdict,
  reviewerConfigPaths,
  reviewInstruction,
  reviewerRecordProblems,
  reviewerText,
  roleBindingProblems,
  workerReviewable,
  type DeltaReview,
  type FindingDisposition,
  type ReviewSubject,
  type ReviewVerdict,
  type ReviewerRecord,
  type SectionPath,
  type SectionRecord,
} from './reviewRoles.js';
import { reviewerPath, writeReviewerRecord } from './session.js';
import { CHECKOUT_LEAVE_RULES, credentialRule, redactVouchedDigests, refusedCommandDiagnostic, vouchedDigestSet } from './adapters/codexCli.js';
import { WITHHELD, writeReviewEvidence, type EvidenceSection, type ReviewEvidenceData } from './reviewEvidence.js';
import { KEPT_SECTION_SCHEMA, outsideCheckout, passLockPath, releasePassLock, takePassLock, keepSection, noteRefusedCommands, planSha256, readKeptSection, staleKeptAnswer, type SectionBinding } from './reviewCheckpoints.js';
import type { AuthorisedWorker, WorkerAdapter, WorkerOutcome } from './workers.js';
import type { ReviewFinding } from './outcome.js';
import {
  canonicalProvider,
  canonicalIso,
  expiryFor,
  gatekeeperOverlap,
  gatekeeperProviderOf,
  providerKey,
  readReviewAttestation,
  readReviewBaseline,
  readReviewBaselineState,
  readSeatPin,
  seatIneligibility,
  seatLimit,
  seatStateFolders,
  usableSeatStateDir,
  writeLimitMark,
  writeReviewBaseline,
  writeSeatPin,
  type ReviewerSeat,
  type ReviewerSeats,
  type SeatMove,
  type SeatPin,
  type SeatPinRound,
  type SeatSkip,
} from './reviewerSeats.js';

/** Refused in a single-session delta review whose earlier findings do not fit whole (GC11-03). Fixed words; nothing is asked. */
export const DELTA_EARLIER_NOT_WHOLE = `the earlier findings do not fit whole in one session (at most ${EARLIER_FINDINGS_SHOWN}, each summary within ${REVIEW_SUMMARY_MAX} characters, and ${EARLIER_TOTAL_MAX} characters in all), so this correction is not reviewed as a delta review; nothing is asked and no finding is cut`;
/**
 * Refused before any reviewer is asked when the whole review command would be too long for the operating system to start (LOOP-R1
 * repair): the candidate and changed path lists, the earlier findings and the wording all count, and the instruction is not cut.
 * Fixed words; the numbers are in `REVIEW_COMMAND_MAX` and `reviewCommandLength`, which measures the seat's own adapter's arguments.
 */
export const REVIEW_COMMAND_NOT_FIT = 'the review command for this candidate would be too long for the operating system to start, so the review is refused whole: nothing is asked and no path or finding is cut';
/** Refused when a kept answer of this candidate and section exists under another binding (GC11-06). For the owner. */
export const STALE_KEPT_ANSWER = 'an earlier answer for this candidate exists under a different review instruction, so this section is not asked for again; the owner must review or remove that kept record. Nothing is credited';
/** A log line when a complete review's baseline cannot be written (GC11-05). Non-fatal. */
export const BASELINE_NOT_WRITTEN = 'the review baseline could not be written; a later delta review names no changed paths';
/** Refused when a string the reviewer stored is credential-shaped and not a vouched digest, once decoded (GC11-01). */
export const STORED_STRING_WITHHELD = 'a string the reviewer wrote is credential-shaped and is not a vouched digest, so the reply is withheld';

/**
 * GC11-01: one string a review stores, judged AS DECODED. The raw reply was judged as written (the adapter, the marker and all),
 * but a JSON escape can write a digest or a credential that the raw text does not show. A vouched digest is stored as its token;
 * any other credential shape is null, which refuses the reply. The instruction exempts its own runs, as the raw check does.
 */
export function storedString(value: string, vouched: ReadonlySet<string>, instruction: string): string | null {
  if (credentialRule(value, instruction, vouched) !== null) return null;
  return redactVouchedDigests(value, vouched).text;
}

function judgeStoredFindings(list: readonly ReviewFinding[], vouched: ReadonlySet<string>, instruction: string): ReviewFinding[] | null {
  const out: ReviewFinding[] = [];
  for (const f of list) {
    const id = storedString(f.id, vouched, instruction);
    const category = storedString(f.category, vouched, instruction);
    const summary = storedString(f.summary, vouched, instruction);
    if (id === null || category === null || summary === null) return null;
    out.push({ ...f, id, category, summary });
  }
  return out;
}

/** The stored form of a parsed verdict's strings, or null when one is credential-shaped and not vouched (GC11-01). */
export function judgeStoredVerdict(
  parsed: { readonly reviews: readonly string[]; readonly findings: readonly ReviewFinding[]; readonly followUps?: readonly ReviewFinding[] },
  vouched: ReadonlySet<string>,
  instruction: string,
): { readonly reviews: string[]; readonly findings: ReviewFinding[]; readonly followUps: ReviewFinding[] } | null {
  const reviews = parsed.reviews.map((r) => storedString(r, vouched, instruction));
  const findings = judgeStoredFindings(parsed.findings, vouched, instruction);
  const followUps = judgeStoredFindings(parsed.followUps ?? [], vouched, instruction);
  if (reviews.some((r) => r === null) || findings === null || followUps === null) return null;
  return { reviews: reviews as string[], findings, followUps };
}

export interface IndependentReviewInput {
  readonly sessionId: string;
  readonly brief: WorkerBrief;
  readonly implementer: AuthorisedWorker;
  /** `resolveReviewer`'s answer; null when no reviewer is configured. Used when `reviewerSeats` is absent. */
  readonly reviewer: { readonly worker: AuthorisedWorker; readonly adapter: WorkerAdapter } | null;
  /**
   * The ordered reviewer seats, primary first (contract 10A, O3), or the reason the configured list cannot be used. Absent: the
   * single seat in `reviewer`, exactly as before.
   */
  readonly reviewerSeats?: ReviewerSeats;
  /**
   * ProjectOS's installation state, outside the checkout: where the seat pins and the limit marks are kept (O6, O7). Required
   * for a seat list longer than one; a single seat keeps nothing here. Null or absent when the platform gives no such place.
   */
  readonly seatStateDir?: string | null;
  /**
   * The gatekeeper's `transport.decidedBy` as the committed config names it, or null when it cannot be read. Absent means the
   * same as null: the overlap is recorded as unknown (O4). Never a refusal in interactive mode.
   */
  readonly gatekeeperDecidedBy?: string | null;
  /** The independent reviews still outstanding. Only these are requested. */
  readonly outstanding: readonly string[];
  readonly now: string;
  /** Injected so a test can pin the nonce; production uses 16 random bytes. */
  readonly nonce?: string;
  /** Findings of this run's earlier, rejected reviews, so the reviewer says what became of each. */
  readonly earlierFindings?: readonly ReviewFinding[];
  /**
   * Set when `earlierFindings` are those of a review made IN SECTIONS (Card 69). A single session is shown at most
   * EARLIER_FINDINGS_SHOWN of them, each cut to EARLIER_SUMMARY_SHOWN characters, and is not made to say what became of
   * each; that is the accepted standard after a single-session rejection, whose findings one session wrote. A sectioned
   * review can leave more, and longer, so a single session is refused when it could not be shown all of them whole.
   */
  readonly earlierFromSections?: boolean;
  /**
   * Set on the ONE repeat dispatch: the candidate digest the first dispatch reviewed. The repeat is refused unless the
   * candidate is still exactly that, so "the same candidate" is checked and not assumed.
   */
  readonly expectedCandidateDigest?: string;
  /**
   * Set with it (Card 69): the digest of EVERY changed entry the first dispatch was shown, this session's own evidence and
   * reviewer records included. Those two are left out of the candidate digest, yet they are shown to the reviewer and they
   * count toward the size that decides between one session and sections; the repeat is held to them as well.
   */
  readonly expectedAssignedDigest?: string;
  /**
   * REVIEW-ONLY PASSES (contract 2, invariant 3). The digest of the candidate the checks were recorded for, as a review names
   * one. Every dispatch of the pass, the first as well as a repeat, is refused unless the candidate is exactly that. It is
   * not a repeat's binding: the review is planned as a first review is.
   */
  readonly heldToCandidateDigest?: string;
  /**
   * Where the completed sections of a sectioned review are kept and read back (contract 4): a folder of ProjectOS's own,
   * OUTSIDE the checkout. Given by a review-only pass and by nothing else; without it nothing is kept and nothing is reused.
   */
  readonly keptSections?: { readonly dir: string };
  /**
   * REVIEW-ONLY PASSES (contract 2, invariant 4). The earlier findings must each be answered by an explicit disposition.
   * Only a sectioned review asks for those, so a review that would be ONE session is refused while there is an earlier
   * finding to answer: a session that is merely shown them has not said what became of each.
   */
  readonly dispositionsRequired?: boolean;
  /**
   * SECTIONED REVIEWS ONLY (Card 69). The caller's platform-stop check, asked before EVERY section session and before
   * every repeat of one: each is a worker dispatch like any other. It returns the refusal, or null to go on. A
   * single-session review does not call it; its caller checks before the dispatch and before the one repeat, as it always has.
   */
  readonly haltCheck?: () => readonly string[] | null;
  /**
   * VOUCHED DIGESTS (contract 11, A): SHA-256 values (64 lowercase hex) the loop computed from records it wrote for this review,
   * such as the digest of an earlier reviewer record it holds. They are added to the ones this review computes itself and handed
   * to the adapter, which may then pass a reply that carries one of them whole. Never read from the checkout.
   */
  readonly vouchedDigests?: readonly string[];
  /**
   * DELTA MODE (contract 11, B). Set ONLY by the loop, and only when it holds a COMPLETE earlier reviewer record: a record the loop wrote in
   * this run, or one a review-only pass found and the trusted state vouches for. A withheld, timed-out or incomplete review never sets it,
   * and nothing read from the checkout does. Takes effect only with earlier findings to answer.
   */
  readonly deltaReview?: boolean;
  /** The digest of the earlier reviewer record the loop holds (GC11-05): a baseline names changed paths only if it is that record's. */
  readonly earlierRecordSha256?: string | null;
  /** How the owner's attestation anchors this delta review (contract 11, C). Set by the loop, for a review-only pass only. */
  readonly deltaAnchor?: 'owner-attestation';
}

/**
 * The command this seat's adapter would start for this instruction, in command-line characters, the terminating null excluded:
 * the adapter's own `reviewArgv` (the function its `review` starts the process with), the executable and the Windows quoting.
 * Null when there is nothing to measure here: the adapter says it would refuse these arguments itself (its `review` then makes
 * that refusal, from the same function), or the adapter has no `reviewArgv` (allowed only outside the built-in adapters, for one
 * that starts no process; `loopDeltaLimit.test.ts` requires it of every built-in adapter that can review).
 */
export function reviewCommandLength(adapter: WorkerAdapter, worker: AuthorisedWorker, root: string, instruction: string): number | null {
  if (adapter.reviewArgv === undefined) return null;
  const built = adapter.reviewArgv(worker, root, instruction);
  return built.ok ? windowsCommandLineLength([worker.command, ...built.argv]) : null;
}

/** Does the whole review command fit (see `reviewCommandLength`)? */
export function reviewCommandFits(adapter: WorkerAdapter, worker: AuthorisedWorker, root: string, instruction: string): boolean {
  const length = reviewCommandLength(adapter, worker, root, instruction);
  return length === null || length <= REVIEW_COMMAND_MAX;
}

export type IndependentReviewResult =
  | { readonly ok: true; readonly record: ReviewerRecord; readonly recordSha256: string; /** Whether this record may anchor a delta review (GC11-02, `completeEarlierReview`). */ readonly anchor: boolean; /** Lines for the run log: a sectioned review's sections. */ readonly log?: readonly string[]; }
  | {
      readonly ok: false;
      readonly problems: readonly string[];
      /**
       * THE SEAT REPORTED A USAGE LIMIT BEFORE ANSWERING (O1, O5(b)). Set only from the adapter's typed `usageLimited` outcome, and
       * only when this seat had answered nothing in this review. The wrapper marks the seat and moves to the next; nothing else
       * ever sets this, and nothing is credited with it.
       */
      readonly usageLimited?: {
        readonly workerId: string;
        readonly candidateDigest: string;
        readonly detail: string;
        readonly resetAt: string | null;
        /** The pin's key for this review, besides the candidate: the base and the brief the loop wrote. */
        readonly baseHead: string;
        readonly briefSha256: string;
        /** False: the seat had answered this candidate, so nothing moves; the seat is still marked, and the review stops. */
        readonly moveable: boolean;
      };
      /** Lines for the run log: what a sectioned review did before it ended. */
      readonly log?: readonly string[];
      /** A sectioned review was stopped by `haltCheck` before a session: its refusal, for the caller to halt on. Nothing was credited. */
      readonly halted?: readonly string[];
      /**
       * THE REVIEWER GAVE NO ANSWER (Card 55), so the caller may ask ONCE more, of the same candidate, at no cost to the
       * correction budget. Set in exactly two cases, and decided in one place (`lost` below):
       *  - the reviewer ran out of time and its output carries no answer to this dispatch; or
       *  - it finished (exit 0, having read something, denied a tool at most once) and its output carries no answer.
       * "No answer" is `answered(...) === false`: this dispatch's marker appears nowhere in the raw output.
       *
       * ANY ANSWER IS FINAL. A verdict that was read, a malformed one, an over-long one, REVIEW_INCOMPLETE, a verdict given
       * beside a denied tool attempt: none is ever asked again, so an objection cannot be replaced by a later approval
       * whatever shape it took. Never set when the candidate changed, the reviewer was refused, exited non-zero, showed no
       * reading, or was denied more than once.
       */
      readonly retryable?: true;
      /** With `retryable`: the candidate this attempt was shown. The repeat dispatch must be handed it back. */
      readonly candidateDigest?: string;
      /** With `retryable`: the digest of every changed entry this attempt was shown. The repeat must be handed it back too. */
      readonly assignedDigest?: string;
    };

/** A field of the CLI's structured output, or undefined when the output is not structured. */
function structuredField(stdout: string, field: string): unknown {
  try {
    const parsed = JSON.parse(stdout.trim()) as unknown;
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>)[field] : undefined;
  } catch {
    return undefined;
  }
}

/** `num_turns`, or null when the CLI reported none — which is not evidence of reading anything. */
function reviewerTurns(stdout: string): number | null {
  const turns = structuredField(stdout, 'num_turns');
  return typeof turns === 'number' ? turns : null;
}

/** How many denial reasons a refusal names, and how long each may be. */
const DENIALS_SHOWN = 5;
const DENIAL_NAME_MAX = 120;

/**
 * The tool uses the CLI denied the reviewer, by name. A CLI that reports no list denied none. The names
 * are the adapter's own reasons or the CLI's tool names; they reach the stop detail, so each is made inert
 * and bounded, and one that is not a string is named as such.
 */
/**
 * ONE DENIAL NAME, SCREENED WHOLE AND THEN BOUNDED. The credential screen reads the full name before it is cut, so a
 * credential-shaped run that crosses the length bound is withheld whole, never written in part (second read of PR #117).
 */
function denialName(name: unknown): string {
  if (typeof name !== 'string') return 'an unnamed denial';
  return credentialRule(name) === null ? inert(name, DENIAL_NAME_MAX) : WITHHELD;
}

function reviewerDenialNames(stdout: string): readonly string[] {
  const denials = structuredField(stdout, 'permission_denials');
  if (!Array.isArray(denials)) return [];
  return denials.map((d) => {
    const name = d !== null && typeof d === 'object' ? (d as Record<string, unknown>)['tool_name'] : undefined;
    // The same sanitiser as the reviewer's own text: control, bidi, zero-width and tag characters (ECC SECURITY LOW).
    return denialName(name);
  });
}

/** How many tool uses the CLI denied the reviewer. A CLI that reports no list denied none. */
function reviewerDenials(stdout: string): number {
  return reviewerDenialNames(stdout).length;
}

/** The denial reasons as the refusal names them: the first few, and how many more there were. */
function deniedNames(names: readonly string[]): string {
  const more = names.length - DENIALS_SHOWN;
  return `${names.slice(0, DENIALS_SHOWN).join('; ')}${more > 0 ? `; and ${more} more` : ''}`;
}

/**
 * The digest of the reviewed bytes: the candidate WITHOUT the two records the loop writes after the
 * review (this session's evidence and reviewer record). Excluding them is what lets the same digest be
 * recomputed at the seal, after both exist (ECC CODE M1).
 */
export function reviewedDigest(entries: readonly CandidateEntry[], sessionId: string): string {
  return candidateDigest(entries.filter((e) => !ownRecordPaths(sessionId).has(e.path)));
}

/** The two records of this session the loop writes after a review: they are not part of the reviewed candidate. */
function ownRecordPaths(sessionId: string): ReadonlySet<string> {
  return new Set([`.projectops/execution/${sessionId}.evidence.json`, `.projectops/execution/${sessionId}.reviewer.json`]);
}

/**
 * THE REVIEW BASELINE (contract 11, B), as read back from the trusted state folder: the candidate a complete review recorded, and the
 * digest of that review's record. Believed only whole: the digest is the candidate's own, and every entry is well formed.
 */
export interface ReviewBaseline {
  readonly baseHead: string;
  readonly candidateDigest: string;
  readonly recordSha256: string;
  readonly entries: readonly CandidateEntry[];
}

/** A baseline's text, read back whole or not at all. `baseHead` null means the base is not checked (the anchor check). */
export function parseReviewBaseline(text: string | null, sessionId: string, baseHead: string | null): ReviewBaseline | null {
  if (text === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const b = parsed as Record<string, unknown>;
  if (b['schemaVersion'] !== '1' || b['sessionId'] !== sessionId) return null;
  if (typeof b['baseHead'] !== 'string' || typeof b['candidateDigest'] !== 'string' || typeof b['recordSha256'] !== 'string' || !Array.isArray(b['entries'])) return null;
  if (baseHead !== null && b['baseHead'] !== baseHead) return null;
  const entries: CandidateEntry[] = [];
  for (const e of b['entries'] as unknown[]) {
    if (e === null || typeof e !== 'object' || Array.isArray(e)) return null;
    const r = e as Record<string, unknown>;
    if (typeof r['path'] !== 'string' || (r['state'] !== 'present' && r['state'] !== 'deleted') || (r['blob'] !== null && typeof r['blob'] !== 'string') || typeof r['mode'] !== 'string') return null;
    entries.push({ path: r['path'], state: r['state'], blob: r['blob'] as string | null, mode: r['mode'] });
  }
  if (reviewedDigest(entries, sessionId) !== b['candidateDigest']) return null;
  return { baseHead: b['baseHead'], candidateDigest: b['candidateDigest'], recordSha256: b['recordSha256'], entries };
}

/** The paths whose entry differs between the baseline and the candidate now (added, removed or changed), sorted. */
export function changedSince(baseline: readonly CandidateEntry[], now: readonly CandidateEntry[], sessionId: string): readonly string[] {
  const own = ownRecordPaths(sessionId);
  const keyed = (entries: readonly CandidateEntry[]): Map<string, string> =>
    new Map(entries.filter((e) => !own.has(e.path)).map((e) => [e.path, JSON.stringify([e.state, e.blob, e.mode])]));
  const before = keyed(baseline);
  const after = keyed(now);
  return [...new Set([...before.keys(), ...after.keys()])].filter((p) => before.get(p) !== after.get(p)).sort();
}

/**
 * Does the trusted state folder vouch for the earlier reviewer record with this digest (contract 11, B)? A review-only pass reads that
 * record from the checkout, so it may start a delta review only when the trusted baseline names the same record. False whenever there is
 * no usable state folder, no baseline, no digest, or the baseline cannot be read whole.
 */
export function reviewAnchorKind(sys: System, root: string, dir: string | null | undefined, sessionId: string, recordSha256: string | null): 'baseline' | 'attestation' | null {
  const base = usableSeatStateDir(root, dir);
  if (base === null || recordSha256 === null) return null;
  // A BASELINE THAT EXISTS IS THE ONLY ANCHOR (F2): one of another record, or one that cannot be read, anchors nothing, and the owner's
  // attestation is not consulted beside it. Only a session with no baseline at all can be anchored by the attestation.
  // CARD 101 (C11D-02): a baseline that is there and cannot be read is not absent, so the attestation is not consulted beside it.
  const baselineState = readReviewBaselineState(sys, base, sessionId);
  if (baselineState.kind === 'unreadable') return null;
  if (baselineState.kind === 'present') {
    const baseline = parseReviewBaseline(baselineState.text, sessionId, null);
    return baseline !== null && baseline.recordSha256 === recordSha256 ? 'baseline' : null;
  }
  // THE OWNER'S ATTESTATION (contract 11, C): it anchors the same record and nothing more; no paths come from it.
  const attested = readReviewAttestation(sys, base, sessionId);
  return attested !== null && attested.recordSha256 === recordSha256 ? 'attestation' : null;
}

export function reviewBaselineAnchors(sys: System, root: string, dir: string | null | undefined, sessionId: string, recordSha256: string | null): boolean {
  return reviewAnchorKind(sys, root, dir, sessionId, recordSha256) !== null;
}

/** Are the bytes about to be sealed for the gatekeeper still the bytes the reviewer reviewed? */
export function candidateStillReviewed(sys: System, root: string, record: ReviewerRecord): boolean {
  return sealedReviewedEntries(sys, root, record) !== null;
}

/**
 * The same question, answered with the entries it was answered on (RUN17-R1): the candidate as it stands, when it is still the
 * one the reviewer read, or null. One look, so what is compared and what is returned are the same entries.
 */
export function sealedReviewedEntries(sys: System, root: string, record: ReviewerRecord): readonly CandidateEntry[] | null {
  const now = computeCandidateIdentity(sys, root);
  return now.ok && reviewedDigest(now.identity.entries, record.sessionId) === record.candidateDigest ? now.identity.entries : null;
}

/**
 * How many lines a text has, counted WITHOUT building a list of them (structured review, round 2, ECC-CODE-01): a file of
 * nothing but line breaks would otherwise cost one array entry per byte before the review could be refused or planned.
 * A last line with no line break after it counts; an empty text has none.
 */
export function countLines(text: string): number {
  let lines = 0;
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) lines += 1;
  return text === '' || text.endsWith('\n') ? lines : lines + 1;
}

/**
 * ONE INDEPENDENT REVIEW, WITH ITS SEATS (contract 10A).
 *
 * The review is asked of ONE seat: the one this candidate is pinned to, or else the first seat that is eligible and not marked limited
 * (O5, O6). It moves to another seat in exactly one case: the seat reported a usage limit, and the limit came back from the FIRST dispatch
 * this seat was given for this candidate, with nothing answered (O5(b), R2). The move is written to the pin before the next seat is asked,
 * after the candidate, base and brief are checked to be exactly those this review began with (R4). A substitution never starts a second
 * attempt on a seat that has already been asked, and a limit on a repeat or a later section stops the review on that seat (R3).
 *
 * Rejection, failure, timeout, denial and a malformed answer never reach this loop: they are final, exactly as before.
 * Every new dispatch honours the platform stop through `haltCheck`, and no move ever happens after a seat has answered.
 */
export function runIndependentReview(sys: System, root: string, input: IndependentReviewInput): IndependentReviewResult {
  const seatLog: string[] = [];
  const evidence: PassEvidence = { sectioned: false, refused: [], refusedDropped: 0, denials: [], sections: [] };
  const result = reviewOnce(sys, root, input, seatLog, evidence);
  // THE EVIDENCE RECORD (reviewEvidence.ts): written once, here, after the review has returned, from data this function holds. Its one line
  // goes to the run log. It is written when the pass was sectioned or saw a denial or a refused command; any other single-session pass writes
  // nothing (accepted limit). The data never leaves this function: the result below has exactly its usual shape, so no caller can read it.
  // With no state folder configured the record is skipped silently (its log is then exactly as it was): nothing is written and nothing is said.
  if (input.seatStateDir !== undefined && input.seatStateDir !== null && (evidence.sectioned || evidence.denials.length > 0 || evidence.refused.length > 0)) {
    const data: ReviewEvidenceData = {
      authority: 'evidence-only',
      sessionId: input.sessionId,
      outcome: result.ok ? 'obtained' : 'not-obtained',
      problems: result.ok ? [] : [...result.problems],
      denials: evidence.denials.map((d) => ({ count: d.count, denied: [...d.denied] })),
      refusedCommands: evidence.refused.map((c) => ({ ...c })),
      refusedCommandsDropped: evidence.refusedDropped,
      sections: evidence.sections.map((s) => ({ ...s, paths: s.paths.map((p) => ({ ...p })), reviewsPerformed: [...s.reviewsPerformed], findings: s.findings.map((f) => ({ ...f })) })),
    };
    seatLog.push(writeReviewEvidence(sys, root, input.seatStateDir, input.sessionId, randomBytes(16).toString('hex'), data, input.now));
  }
  // The usage-limit claim is the loop's own business and never reaches the caller. The log is the whole of what happened, in order.
  if (result.ok) return seatLog.length === 0 ? result : { ...result, log: [...seatLog] };
  const { usageLimited: _limit, ...rest } = result;
  return seatLog.length === 0 ? rest : { ...rest, log: [...seatLog] };
}

/** What one review pass saw on the way, for the evidence record. Filled in as the pass runs; read only once it has returned. */
interface PassEvidence {
  /** Set when the review was planned in sections. */
  sectioned: boolean;
  /** The first three refused commands of the pass, as screened. Later ones are counted in `refusedDropped`, not kept. */
  refused: { rule: string; command: string }[];
  refusedDropped: number;
  denials: { count: number; denied: string[] }[];
  sections: EvidenceSection[];
}

/** The refused commands the record keeps for one pass. */
const EVIDENCE_REFUSED_KEPT = 3;

/**
 * FOR THE EVIDENCE RECORD, ON EVERY OUTCOME (reviewEvidence.ts). Called once per dispatch, straight after the review returns and
 * before any decision, so a refusal, a time-out or a lost answer on an early path still leaves what was screened. Records only:
 * nothing in this function changes an outcome, and nothing reads what it records.
 */
function collectRefusalEvidence(evidence: PassEvidence, outcome: WorkerOutcome): void {
  const screened = outcome as { readonly refusedCommands?: unknown; readonly permissionDenials?: unknown };
  const refusedField: unknown = screened.refusedCommands;
  const refused = (Array.isArray(refusedField) ? refusedField : [])
    .filter((c): c is { rule: string; command: string } => typeof c === 'object' && c !== null && typeof (c as Record<string, unknown>)['rule'] === 'string' && typeof (c as Record<string, unknown>)['command'] === 'string');
  for (const c of refused) {
    if (evidence.refused.length < EVIDENCE_REFUSED_KEPT) evidence.refused.push({ rule: CHECKOUT_LEAVE_RULES.includes(c.rule) ? c.rule : 'other', command: refusedCommandDiagnostic(c.command) });
    else evidence.refusedDropped += 1;
  }
  const named: unknown = screened.permissionDenials;
  const names: readonly string[] = Array.isArray(named)
    ? named.map((n) => denialName(n))
    : outcome.kind === 'completed' || outcome.kind === 'timedOut' ? reviewerDenialNames(outcome.stdout) : [];
  if (names.length > 0) evidence.denials.push({ count: names.length, denied: names.slice(0, DENIALS_SHOWN) });
}

/** One finished section as the evidence record holds it: the fields the loop keeps for it in memory, copied out. */
function evidenceSectionOf(
  key: string,
  kind: string,
  paths: readonly SectionPath[],
  verdict: ReviewVerdict,
  source: 'live' | 'kept',
  reviewsPerformed: readonly string[],
  findings: readonly ReviewFinding[],
): EvidenceSection {
  return {
    key,
    kind,
    paths: paths.map((p) => ({ path: p.path, state: p.state, bytes: p.bytes, lines: p.lines })),
    verdict,
    source,
    reviewsPerformed: [...reviewsPerformed],
    findings: findings.map((f) => ({ id: f.id, severity: f.severity, category: f.category, summary: f.summary })),
  };
}

/** Moves a candidate's pin to the next seat. Only the durable state of the limited dispatch allows it (R2, R4); null is not returned. */
function moveSeatPin(
  sys: System,
  root: string,
  pins: string,
  sessionId: string,
  limited: { readonly workerId: string; readonly candidateDigest: string; readonly baseHead: string; readonly briefSha256: string },
  move: SeatMove,
  skipped: readonly SeatSkip[],
): { readonly error: string } | { readonly pin: SeatPin; readonly round: SeatPinRound } {
  const read = readSeatPin(sys, pins, sessionId);
  if (read.kind !== 'ok') return { error: 'the seat record cannot be read to move the review to another seat; no review is asked for' };
  const round = read.pin.rounds.find((r) => r.candidateDigest === limited.candidateDigest && r.baseHead === limited.baseHead && r.briefSha256 === limited.briefSha256);
  // THE LIMIT MUST COME BACK FROM THE DISPATCH THAT SET THE SEAT IN FLIGHT (R2): this seat, nothing answered, and exactly one dispatch begun on it, still pending.
  if (round === undefined || round.noSubstitution === true || round.workerId !== limited.workerId || round.answered || round.dispatches !== 1 || !round.pending) {
    return { error: `the seat record does not show that the only dispatch to '${limited.workerId}' for this candidate is the one that was limited, so the review is not moved; no review is asked for` };
  }
  round.workerId = move.to;
  round.dispatches = 0;
  round.pending = false;
  round.moves.push(move);
  round.skips.push(...skipped);
  return writeSeatPin(sys, root, pins, read.pin, false) ? { pin: read.pin, round } : { error: 'the seat record could not be written to move the review; no review is asked for' };
}

/**
 * Whether an earlier review of this session is in the checkout, by PRESENCE only (C2b). The checkout is untrusted, so no field of a
 * reviewer record or kept section is read and no seat is taken from either: their existence alone makes the review more restrictive
 * (the primary seat, no substitution). Null when neither exists.
 */
function earlierReviewEvidence(sys: System, root: string, input: IndependentReviewInput): string | null {
  if (sys.exists(reviewerPath(root, input.sessionId))) return "this session's reviewer record in the checkout";
  if (input.keptSections !== undefined && sys.listDir(`${input.keptSections.dir}/${input.sessionId}`).length > 0) {
    return 'kept sections of this session';
  }
  return null;
}

/**
 * THE ONE SELECTION OF A SEAT (C3a), used by the initial choice and by the in-place search for a substitute: the first seat in order,
 * not in `excluded`, that is eligible and not marked limited. Every seat passed over is named with why, and every warning a mark gives is
 * kept, whether or not a seat is found. Authorising a move of the pin is NOT here: that stays in `moveSeatPin` and the in-flight guards.
 */
function selectSeat(
  sys: System,
  input: IndependentReviewInput,
  seats: readonly ReviewerSeat[],
  limitsDir: string | null,
  excluded: ReadonlySet<string>,
  at: string,
): { readonly seat: ReviewerSeat | null; readonly skips: SeatSkip[]; readonly warnings: string[] } {
  const multi = seats.length > 1;
  const skips: SeatSkip[] = [];
  const warnings: string[] = [];
  for (const seat of seats) {
    const id = seat.worker.workerId;
    if (excluded.has(id)) continue;
    const kind = seat.worker.kind;
    const why = seatIneligibility(seat, input.implementer, multi);
    if (why !== null) {
      skips.push({ workerId: id, reason: `(${kind}) is not eligible: ${why}`, at });
      continue;
    }
    // THE CLOCK IS READ AT EACH SELECTION (R9).
    const lim = seatLimit(sys, limitsDir, id, sys.now());
    if (lim.limited === false && lim.warning !== undefined) warnings.push(`  warning: ${lim.warning}`);
    if (lim.limited) {
      skips.push({ workerId: id, reason: `(${kind}) is limited until ${lim.until} (${inert(lim.reason, 200)})`, at });
      continue;
    }
    return { seat, skips, warnings };
  }
  return { seat: null, skips, warnings };
}

/**
 * THE SEAT FOR THIS CANDIDATE (O5, O6): the pinned seat when this candidate has one; else, for an earlier review (C2b), the primary seat; else the first eligible
 * seat that is not marked limited. Read-only: nothing is written until the first dispatch. A stop names every seat and why.
 */
type SeatChoice =
  | { readonly kind: 'stop'; readonly problems: readonly string[]; readonly notes: readonly string[]; readonly warnings: readonly string[] }
  | {
      readonly kind: 'chosen';
      /** Lines for the run log: seats passed over, the skips a resumed pass repeats, a correction round's change of seat, and the no-pin note. */
      readonly notes: readonly string[];
      readonly seat: ReviewerSeat;
      /** The pin this review is recorded in. Null only for a single seat with no usable ProjectOS state folder. */
      readonly pin: { readonly dir: string; readonly state: SeatPin | null; readonly round: SeatPinRound; readonly previousWorkerId: string | null } | null;
      /** True when a dispatch to this seat may already have answered this candidate: it answered, or a dispatch was in flight at the start. */
      readonly answeredBefore: boolean;
      readonly warnings: readonly string[];
    };

function chooseSeat(sys: System, root: string, input: IndependentReviewInput, seats: readonly ReviewerSeat[], subject: ReviewSubject, briefSha256: string): SeatChoice {
  const multi = seats.length > 1;
  const warnings: string[] = [];
  const notes: string[] = [];
  const base = usableSeatStateDir(root, input.seatStateDir);
  const limitsDir = base === null ? null : seatStateFolders(base).limits;
  // THE CLOCK IS READ AT EACH SELECTION (R9): a mark is judged at the time it is judged, not at the time the review was started.
  const noteLimit = (seat: ReviewerSeat) => {
    const lim = seatLimit(sys, limitsDir, seat.worker.workerId, sys.now());
    if (lim.limited === false && lim.warning !== undefined) warnings.push(`  warning: ${lim.warning}`);
    return lim;
  };
  if (base === null) {
    // C2c: a folder the host PROVIDES but that cannot be used (inside the checkout, or empty) is a stop, for one seat as for many. Only a
    // host that provides no such place at all (null or absent) keeps the single-seat legacy operation, which is the accepted residual C10A-RA.
    if (input.seatStateDir !== undefined && input.seatStateDir !== null) {
      return { kind: 'stop', notes, warnings, problems: ['the ProjectOS state folder this review is given cannot be used (it is inside the checkout, or empty); no review is asked for, and the owner must look at the host setup'] };
    }
    if (multi) {
      return { kind: 'stop', notes, warnings, problems: ['a reviewer seat list longer than one keeps each review on one seat, in ProjectOS\'s state folder outside the checkout; none is available here, so no review is asked for'] };
    }
    // A single seat with no state folder keeps working as it did before pins, and says so (R6).
    const only = seats[0] as ReviewerSeat;
    const lim = noteLimit(only);
    if (lim.limited) {
      return { kind: 'stop', notes, warnings, problems: [`the reviewer '${only.worker.workerId}' is limited until ${lim.until} (${inert(lim.reason, 200)}); no review is asked for`] };
    }
    // The note is for a configured seat list (the production path). A review handed a bare reviewer keeps the log it always had.
    if (input.reviewerSeats !== undefined) {
      notes.push('  no ProjectOS state folder outside the checkout is usable, so no seat pin could be kept for this review; the review runs as it did before pins');
    }
    return { kind: 'chosen', seat: only, notes, pin: null, answeredBefore: false, warnings };
  }
  const pins = seatStateFolders(base).pins;
  const read = readSeatPin(sys, pins, subject.sessionId);
  if (read.kind === 'bad') {
    return {
      kind: 'stop', notes, warnings,
      problems: [`the seat record for this session cannot be used (${read.why}); it is not replaced and no seat is chosen, so no review is asked for. The owner must look at it`],
    };
  }
  const pin = read.kind === 'ok' ? read.pin : null;
  const previous = pin === null || pin.rounds.length === 0 ? null : (pin.rounds[pin.rounds.length - 1] as SeatPinRound).workerId;
  // READ FIRST, ALWAYS (R6): a pin for this candidate decides, whatever the list now holds. The checkout never chooses a seat (C2a): with no pin, only the earlier-review rule applies.
  let pinned = pin?.rounds.find((r) => r.candidateDigest === subject.candidateDigest && r.baseHead === subject.baseHead && r.briefSha256 === briefSha256);
  // AN EARLIER REVIEW (C2b): no pin exists for this session at all, yet the checkout shows that a review of it began before pins. Its
  // seat is the PRIMARY one (the first configured, which is `reviewerWorkerId`), and the round forbids substitution. Presence only.
  if (pinned === undefined && pin === null && base !== null) {
    const earlier = earlierReviewEvidence(sys, root, input);
    if (earlier !== null) {
      const primary = seats[0] as ReviewerSeat;
      pinned = {
        candidateDigest: subject.candidateDigest,
        baseHead: subject.baseHead,
        briefSha256,
        workerId: primary.worker.workerId,
        selectedAt: sys.now(),
        previousWorkerId: previous,
        answered: false,
        dispatches: 0,
        pending: false,
        skips: [],
        moves: [],
        noSubstitution: true,
      };
      notes.push(`  an earlier review of this session is in the checkout (${earlier}); this review is held to the primary seat '${primary.worker.workerId}', and no other seat is asked for it`);
    }
  }
  if (pinned !== undefined) {
    // A pinned candidate keeps its seat: a restart, retry, resume, review-only pass, limit expiry or a reordered list never moves it.
    // The skips of the round that chose this seat are logged again on every resumed pass (O8), and before every stop below (C3b).
    for (const k of pinned.skips) notes.push(`  reviewer seat passed over (recorded when this candidate's seat was chosen): '${k.workerId}' ${k.reason}`);
    const seat = seats.find((s) => s.worker.workerId === pinned.workerId);
    if (seat === undefined) {
      return { kind: 'stop', notes, warnings, problems: [`the seat '${pinned.workerId}' this review is pinned to is no longer a configured reviewer; the pin is not moved, so no review is asked for`] };
    }
    const why = seatIneligibility(seat, input.implementer, multi);
    if (why !== null) return { kind: 'stop', notes, warnings, problems: [`the seat '${pinned.workerId}' this review is pinned to may not review it now (${why}); the pin is not moved, so no review is asked for`] };
    // A DISPATCH IN FLIGHT AT THE START OF A PASS MAY HAVE ANSWERED (R2): it counts as answered, and the seat is not moved on account of it.
    const possiblyAnswered = pinned.answered || pinned.pending;
    const lim = noteLimit(seat);
    if (lim.limited) {
      return {
        kind: 'stop', notes, warnings,
        problems: [
          pinned.answered
            ? `the seat '${pinned.workerId}' this review is pinned to is limited until ${lim.until}, after it had answered this candidate; the review resumes on the same seat, and no other seat is asked`
            : possiblyAnswered
              ? `the seat '${pinned.workerId}' this review is pinned to is limited until ${lim.until}, and a dispatch to it that never resolved may have answered this candidate; the review resumes on the same seat, and no other seat is asked`
              : `the seat '${pinned.workerId}' this review is pinned to is limited until ${lim.until}; the pin is not moved to another seat (only a limit the seat reports before answering moves it), so no review is asked for`,
        ],
      };
    }
    return {
      kind: 'chosen',
      seat,
      notes,
      pin: { dir: pins, state: pin, round: pinned, previousWorkerId: pinned.previousWorkerId },
      answeredBefore: possiblyAnswered,
      warnings,
    };
  }
  // A CANDIDATE WITH NO PIN YET: the first seat that is eligible and not limited (O5(a)). A correction round on new bytes is a new
  // obligation and may select afresh; its record names the previous round's seat when that differs, and the change is logged.
  // THE SAME SELECTION AS THE IN-PLACE SEARCH (C3a). A correction round on new bytes is a new obligation and may select afresh.
  const found = selectSeat(sys, input, seats, limitsDir, new Set(), sys.now());
  warnings.push(...found.warnings);
  const skips = found.skips;
  const pick = found.seat;
  if (pick === null) {
    const report = skips.map((k) => `'${k.workerId}' ${k.reason}`).join('; ');
    return { kind: 'stop', notes, warnings, problems: [`no reviewer seat is available for this review: ${report || 'no seat is configured'}; no review is asked for`] };
  }
  for (const k of skips) notes.push(`  reviewer seat passed over: '${k.workerId}' ${k.reason}`);
  if (previous !== null && previous !== pick.worker.workerId) {
    notes.push(`  a correction round on new bytes: its seat is '${pick.worker.workerId}', and the previous round's seat was '${previous}'`);
  }
  const round: SeatPinRound = {
    candidateDigest: subject.candidateDigest,
    baseHead: subject.baseHead,
    briefSha256,
    workerId: pick.worker.workerId,
    selectedAt: sys.now(),
    previousWorkerId: previous,
    answered: false,
    dispatches: 0,
    pending: false,
    skips,
    moves: [],
  };
  return { kind: 'chosen', seat: pick, notes, pin: { dir: pins, state: pin, round, previousWorkerId: previous }, answeredBefore: false, warnings };
}

type ReviewFn = NonNullable<WorkerAdapter['review']>;

function reviewOnce(sys: System, root: string, input: IndependentReviewInput, seatLog: string[], evidence: PassEvidence): IndependentReviewResult {
  const requested = workerReviewable(input.outstanding);
  if (requested.length === 0) {
    return { ok: false, problems: ['no outstanding review is one a reviewer worker may give; the rest are the owner\'s or the gatekeeper\'s'] };
  }
  // THE SEATS (contract 10A). With no list, the one seat is refused exactly as it always was. A list longer than one is checked seat by
  // seat, after the candidate is named, because the eligible seat depends on the pin and the marks (`chooseSeat`).
  const seatsIn: ReviewerSeats = input.reviewerSeats ?? { ok: true, seats: input.reviewer === null ? [] : [input.reviewer] };
  if (!seatsIn.ok) return { ok: false, problems: seatsIn.problems };
  const seats = seatsIn.seats;
  if (seats.length === 0) return { ok: false, problems: roleBindingProblems(input.implementer, null) };
  if (seats.length === 1) {
    const only = seats[0] as ReviewerSeat;
    const binding = roleBindingProblems(input.implementer, only.worker);
    if (binding.length > 0) return { ok: false, problems: binding };
    if (only.adapter.review === undefined) {
      return { ok: false, problems: [`the reviewer '${only.worker.workerId}' is of kind '${only.worker.kind}', which cannot run a review`] };
    }
  }
  const baseHead = input.brief.repository.head;
  if (baseHead === null) return { ok: false, problems: ['the brief is not bound to a commit, so there is no base to review against'] };

  // THE BRIEF ON DISK MUST STILL BE THE ONE THE LOOP WROTE. The checks ran candidate code since, and the
  // reviewer reads its acceptance criteria from this file (ECC SECURITY N4). Same encoding as `writeBrief`.
  // AND IT IS NOT OPENED THROUGH A LINK (structured review round 7): a brief that is no longer a regular file inside the
  // repository is not the loop's, and is refused without being read.
  const briefIsTheLoops = (): boolean =>
    (sys.regularFileWithin?.(root, input.brief.records.briefPath) ?? true) && sys.readText(input.brief.records.briefPath) === `${JSON.stringify(input.brief, null, 2)}\n`;
  if (!briefIsTheLoops()) {
    return { ok: false, problems: ['the brief on disk is not the one the loop wrote for this run, so the reviewer would judge against other criteria'] };
  }
  // THE REVIEW IS OF THE WORKING TREE AGAINST THE BRIEF'S BASE (structured review round 10, SEC-01). The candidate is named
  // from `git status`, which is relative to HEAD. If HEAD has moved off the base (a local candidate commit on the unattended
  // Host route, or any other commit), the committed part of the work would never be shown, so the review is refused.
  const head = sys.exec('git', ['-C', root, 'rev-parse', 'HEAD']);
  if (head.code !== 0 || head.stdout.trim() !== baseHead) {
    return {
      ok: false,
      problems: [
        head.code !== 0
          ? 'HEAD could not be read, so whether the candidate includes committed work cannot be established'
          : `HEAD (${head.stdout.trim().slice(0, 12)}) is no longer the brief's base (${baseHead.slice(0, 12)}), so committed work would be hidden from the review`,
      ],
    };
  }
  // NAMED WITHOUT OPENING A LINK (structured review, round 7). `git hash-object` opens the path it is given and follows a
  // link, so a candidate that names one would have the link's target read by git. The candidate is therefore named, every
  // time in a review, through this runner: HOW the git question is asked (the seam `computeCandidateIdentity` has for that),
  // never which paths answer. It asks git everything as usual, except that it will not hand `hash-object` a path that is not
  // a regular file really inside the repository; it fails that one call instead, so the candidate is not named at all.
  const guardedGit: CandidateGit = (args) => {
    if (args[0] === 'hash-object' && sys.regularFileWithin !== undefined) {
      const regular = sys.regularFileWithin.bind(sys);
      // The paths follow `--`. Were it ever absent, every argument is taken for a path, and the call is refused.
      const unsafe = args.slice(args.indexOf('--') + 1).filter((p) => !regular(root, `${root}/${p}`));
      if (unsafe.length > 0) {
        return {
          code: 1,
          stdout: '',
          stderr: `${unsafe.length} changed path(s) are not regular files inside the repository (${unsafe.slice(0, 3).map((p) => inert(p, 200)).join(', ')}${unsafe.length > 3 ? ', ...' : ''}); a link or a path reached through one is not opened`,
        };
      }
    }
    return sys.exec('git', ['-C', root, ...args]);
  };
  //
  // AND A PATH CALLED DELETED IS REALLY GONE (round 8). The candidate's naming asks whether a path exists in a way that
  // follows links, so a link to a missing target is named as a deletion: never hashed, never measured, and free to point
  // somewhere else unnoticed. A deleted path at which something still sits is therefore not a deletion, and the candidate
  // is not named. Asked every time the candidate is named, so one that appears during the review is a change.
  const identify = (): ReturnType<typeof computeCandidateIdentity> => {
    const named = computeCandidateIdentity(sys, root, guardedGit);
    if (!named.ok || sys.nothingAt === undefined) return named;
    const nothingAt = sys.nothingAt.bind(sys);
    const lingering = named.identity.entries.filter((e) => e.state === 'deleted' && !nothingAt(`${root}/${e.path}`)).map((e) => e.path);
    return lingering.length === 0
      ? named
      : {
          ok: false,
          problems: [
            `${lingering.length} changed path(s) are named as deleted although something is still there (${lingering.slice(0, 3).map((p) => inert(p, 200)).join(', ')}${lingering.length > 3 ? ', ...' : ''}); a link to nothing is not a deletion, so the candidate is not named`,
          ],
        };
  };
  const before = identify();
  if (!before.ok) return { ok: false, problems: before.problems.map((p) => `the candidate could not be named: ${p}`) };
  const subject: ReviewSubject = {
    sessionId: input.sessionId,
    phaseId: input.brief.phase.phaseId,
    baseHead,
    candidateDigest: reviewedDigest(before.identity.entries, input.sessionId),
    implementerWorkerId: input.implementer.workerId,
  };
  if (input.heldToCandidateDigest !== undefined && input.heldToCandidateDigest !== subject.candidateDigest) {
    return { ok: false, problems: ['the candidate is not the one the recorded checks passed for; a review-only pass is of that candidate only, so no review is asked for'] };
  }
  if (input.expectedCandidateDigest !== undefined && input.expectedCandidateDigest !== subject.candidateDigest) {
    return { ok: false, problems: ['the candidate changed between the first review attempt and the repeat; the repeat is for the same candidate only, so no review is asked for'] };
  }
  // THE SEAT FOR THIS CANDIDATE (contract 10A, O5, O6, R2, R6). Chosen here, and recorded as a round BEFORE the first dispatch: a pin exists
  // exactly when a seat has been asked, and its dispatch is written in flight before the seat is asked.
  const seatBase = usableSeatStateDir(root, input.seatStateDir);
  const limitsDir = seatBase !== null ? seatStateFolders(seatBase).limits : null;
  const briefSha256 = createHash('sha256').update(sys.readText(input.brief.records.briefPath) ?? '', 'utf8').digest('hex');
  const choice = chooseSeat(sys, root, input, seats, subject, briefSha256);
  if (choice.kind === 'stop') {
    seatLog.push(...choice.warnings, ...choice.notes);
    return { ok: false, problems: choice.problems };
  }
  seatLog.push(...choice.warnings, ...choice.notes);
  const log = seatLog;
  // THE SEAT IN USE. A substitution changes these and nothing else: the candidate, the base, the brief and everything assigned stay exactly
  // those this review began with (R4). Every check below reads them from this one place.
  if (choice.seat.adapter.review === undefined) {
    return { ok: false, problems: [`the reviewer '${choice.seat.worker.workerId}' is of kind '${choice.seat.worker.kind}', which cannot run a review`] };
  }
  const reviewOf = (s: ReviewerSeat): ReviewFn => (s.adapter.review as ReviewFn).bind(s.adapter);
  let worker: AuthorisedWorker = choice.seat.worker;
  let seatAdapter: WorkerAdapter = choice.seat.adapter;
  let review: ReviewFn = reviewOf(choice.seat);
  const multi = seats.length > 1;
  let pinState: SeatPin | null = choice.pin?.state ?? null;
  const pinDir = choice.pin?.dir ?? null;
  let activeRound: SeatPinRound | null = choice.pin?.round ?? null;
  // A round not yet in its pin is written with the first dispatch (`beginDispatch`).
  let needsCommit = activeRound !== null && !(pinState?.rounds ?? []).includes(activeRound);
  let answeredSeat = choice.answeredBefore;
  let previousSeat: string | null = choice.pin?.previousWorkerId ?? null;
  // Whether the dispatch in hand is the FIRST this seat was given for this candidate (R2, R3): only then may a limit move the review.
  let dispatchFirst = false;
  if (multi) {
    seatLog.push(
      `  reviewer seat: '${worker.workerId}' (${worker.kind}, provider ${canonicalProvider(worker.kind) ?? 'unknown'}), ${needsCommit ? 'chosen for this candidate' : 'pinned to this candidate'}`,
    );
  }
  /** Writes the pin as it now stands, with a new round first when there is one. False when the write failed. */
  const persistPin = (): boolean => {
    if (pinDir === null || activeRound === null) return true;
    if (!needsCommit && pinState !== null) return writeSeatPin(sys, root, pinDir, pinState, false);
    const next: SeatPin =
      pinState === null
        ? { schemaVersion: '1', sessionId: subject.sessionId, rounds: [activeRound] }
        : { ...pinState, rounds: [...pinState.rounds, activeRound] };
    if (!writeSeatPin(sys, root, pinDir, next, pinState === null)) return false;
    pinState = next;
    needsCommit = false;
    return true;
  };
  /**
   * The first thing done for a dispatch: the round counts it and marks it in flight, ON DISK, before the seat is asked (R2). A seat that
   * was never asked cannot have answered, and a dispatch found in flight later may have.
   */
  const beginDispatch = (): string | null => {
    if (pinDir === null || activeRound === null) {
      dispatchFirst = true;
      return null;
    }
    dispatchFirst = activeRound.dispatches === 0;
    activeRound.dispatches += 1;
    activeRound.pending = true;
    return persistPin() ? null : 'the seat record for this candidate could not be written, so no reviewer is asked; nothing is credited';
  };
  /**
   * The outcome of a dispatch, recorded before anything else is believed: whether this seat answered, and that the dispatch is no longer in
   * flight. A seat that has answered never moves (O6). A message when the record could not be written; the review then stops.
   */
  const settle = (answeredNow: boolean): string | null => {
    if (answeredNow) answeredSeat = true;
    if (pinDir === null || activeRound === null) return null;
    activeRound.pending = false;
    // A possibly-answered state is never cleared by a later settle that did not answer (C3, Gemini follow-up).
    if (answeredNow || answeredSeat) activeRound.answered = true;
    if (persistPin()) return null;
    return answeredNow
      ? 'the seat record could not record that this reviewer answered, so the answer is not credited and the review is not moved'
      : 'the seat record could not record how a reviewer dispatch ended, so nothing is credited and no review is asked for';
  };
  const paths = before.identity.entries.map((e) => e.path);
  if (paths.length > REVIEW_PATHS_SHOWN) {
    return {
      ok: false,
      problems: [`the candidate changes ${paths.length} paths, more than the ${REVIEW_PATHS_SHOWN} one review is shown; a partly seen change is not reviewed`],
    };
  }
  const armed = reviewerConfigPaths(paths);
  if (armed.length > 0) {
    return {
      ok: false,
      problems: [`the candidate changes files the reviewer would load as its own configuration (${armed.join(', ')}); it is not reviewed in-loop`],
    };
  }

  // ONE READ OF EACH FILE, AND EVERYTHING FROM IT (structured review, round 4). Only now, after the candidate-wide refusals
  // above, is any changed file read; and each is read ONCE, so its size, its line count, whether it could be read, and the
  // name its text is held to all describe the same text. Nothing can be measured small and held large.
  //
  // WHAT A REVIEW IS HELD TO (`assigned`): every changed entry, this session's own evidence and reviewer records included
  // (the candidate digest leaves those two out, yet they are shown to the reviewer; round 2 and round 3), AND the text of each
  // file as it stands on disk (consultation after round 3, point E). The candidate's identity is git's: it names a file by
  // the blob git would store, and git's conversions (line endings, a clean filter) can give two working files one blob. A
  // reviewer reads the working files, and they are what is measured, so their text is named beside git's name for them.
  //
  // A present path that cannot be read as text counts as nothing for the size (Card 69), so a candidate at or under the
  // bound is reviewed exactly as it always was; in a sectioned review the same path is a refusal. Bytes that are not UTF-8
  // are read back as U+FFFD, three bytes each, so their length says nothing: such a file is one that could not be read.
  const measure = (entries: readonly CandidateEntry[]): { readonly assigned: string; readonly sized: readonly SectionPath[]; readonly unsized: readonly string[]; readonly notPlain: readonly string[]; readonly fileDigests: readonly string[] } => {
    const text = createHash('sha256');
    const unsized: string[] = [];
    const notPlain: string[] = [];
    // The SHA-256 of each file's text, as this loop computed it (contract 11, A): the vouched digests a reply may carry without withholding.
    const fileDigests: string[] = [];
    const sized: SectionPath[] = entries.map((e) => {
      // NOTHING IS READ THROUGH A LINK OR OUTSIDE THE REPOSITORY (rounds 6 and 7). `identify` has already refused a candidate
      // that names such a path, before git hashed it; the read here follows links too, so it asks again for itself and does
      // not open a path for which the answer is no.
      //
      // AND THAT NO IS A REFUSAL, NOT A FILE THAT COULD NOT BE READ (round 12; the agreed line: "a filesystem error
      // establishing those conditions is a refusal"). A path the guard will not pass is named in `notPlain`, and whoever
      // measured refuses on it: it is never counted as nothing toward the size, and never held as merely unreadable.
      const regular = e.state === 'deleted' || (sys.regularFileWithin?.(root, `${root}/${e.path}`) ?? true);
      if (!regular) notPlain.push(e.path);
      const read = e.state === 'deleted' || !regular ? null : sys.readText(`${root}/${e.path}`);
      const fileDigest = read === null ? null : createHash('sha256').update(read, 'utf8').digest('hex');
      if (fileDigest !== null) fileDigests.push(fileDigest);
      text.update(`${JSON.stringify(e.path)} ${fileDigest ?? '-'}\n`, 'utf8');
      if (e.state === 'deleted') return { path: e.path, state: 'deleted', bytes: 0, lines: 0 };
      const content = read === null || read.includes('\uFFFD') ? null : read;
      if (content === null) unsized.push(e.path);
      const body = content ?? '';
      return { path: e.path, state: 'present', bytes: Buffer.byteLength(body, 'utf8'), lines: countLines(body) };
    });
    return { assigned: createHash('sha256').update(`${candidateDigest(entries)}\n${text.digest('hex')}`, 'utf8').digest('hex'), sized, unsized, notPlain, fileDigests };
  };
  const { assigned, sized, unsized, notPlain, fileDigests } = measure(before.identity.entries);
  // VOUCHED DIGESTS (contract 11, A): every value here is one this loop computed for this review, from the candidate it measured or
  // from the records it wrote. The reviewer's reply may carry one of them whole without its reply being withheld. None is read out of text.
  const vouchedDigests: readonly string[] = [
    assigned,
    subject.candidateDigest.replace(/^sha256:/, ''),
    briefSha256,
    ...fileDigests,
    ...(input.vouchedDigests ?? []),
  ];
  if (notPlain.length > 0) {
    return {
      ok: false,
      problems: [`${notPlain.length} changed path(s) could not be shown to be regular files inside the repository when they were to be measured (${notPlain.slice(0, 3).map((p) => inert(p, 200)).join(', ')}${notPlain.length > 3 ? ', ...' : ''}); they are not opened and no review is asked for`],
    };
  }
  const vouchedSet = vouchedDigestSet(vouchedDigests);
  const repeat = input.expectedCandidateDigest !== undefined || input.expectedAssignedDigest !== undefined;
  if (input.expectedAssignedDigest !== undefined && input.expectedAssignedDigest !== assigned) {
    return { ok: false, problems: ["this session's own records changed between the first review attempt and the repeat; the repeat is of exactly what the first attempt was shown, so no review is asked for"] };
  }
  // THE BASE AND EVERYTHING ASSIGNED, BOTH, EVERY TIME (rounds 1 to 4). The digests name the changed entries and not the
  // commit they sit on, so a review is held to the brief's base as well. Asked before every section session and after every
  // session of either kind: no answer is accepted about anything but what was measured here.
  //
  // THE BRIEF AS WELL, WHETHER OR NOT IT IS A CHANGED PATH (round 5): the reviewer reads its acceptance criteria from that file,
  // so it is compared with what the loop wrote every time, exactly as it was before the review began.
  //
  // GIT'S NAMES FIRST, THE TEXT ONLY IF THEY AGREE (round 5): a candidate whose entries are no longer the ones measured has
  // changed, and none of its files is read to find that out; so a path added since, which the refusals above would have
  // kept from being read, is not read here either.
  const entriesAtStart = candidateDigest(before.identity.entries);
  const moved = (): string | null => {
    if (!briefIsTheLoops()) return 'the brief on disk is no longer the one the loop wrote';
    const at = sys.exec('git', ['-C', root, 'rev-parse', 'HEAD']);
    if (at.code !== 0 || at.stdout.trim() !== baseHead) return 'the base commit is no longer the one the brief names';
    const now = identify();
    if (!now.ok || candidateDigest(now.identity.entries) !== entriesAtStart) return 'the candidate changed';
    const again = measure(now.identity.entries);
    if (again.notPlain.length > 0) return 'a changed path can no longer be shown to be a regular file inside the repository';
    return again.assigned === assigned ? null : 'the candidate changed';
  };
  // KEPT SECTIONS LIVE OUTSIDE THE CHECKOUT, OR ARE NOT USED (contract 4, K7; critic finding G-01). A folder that is not an
  // absolute path, or that is the checkout or inside it, would put records among the candidate's own files and change
  // the candidate by reviewing it. Such a folder is not written to and not read from; the review runs as it always did.
  const keptDir = input.keptSections !== undefined && outsideCheckout(root, input.keptSections.dir) ? input.keptSections.dir : null;
  const earlier = input.earlierFindings ?? [];
  // DELTA MODE (contract 11, B): the loop's own word, and an earlier record with findings to answer. Nothing read from the checkout sets it.
  const delta = input.deltaReview === true && earlier.length > 0;
  // What a delta review is told about the paths: those changed since the candidate its earlier review recorded, from trusted state, or none.
  const deltaChanged = (): readonly string[] | null => {
    const base = usableSeatStateDir(root, input.seatStateDir);
    const baseline = base === null ? null : parseReviewBaseline(readReviewBaseline(sys, base, input.sessionId), input.sessionId, subject.baseHead);
    // GC11-05: a baseline names paths only when it is the record this review follows (the loop's own digest, passed in), never a stale one.
    const followed = input.earlierRecordSha256 ?? null;
    if (baseline === null || followed === null || baseline.recordSha256 !== followed) return null;
    return changedSince(baseline.entries, before.identity.entries, input.sessionId);
  };
  const deltaInstruction: DeltaReview | undefined = delta ? { changed: deltaChanged() } : undefined;

  /**
   * ONE REVIEW SESSION, AND EVERYTHING THAT IS CHECKED ABOUT ONE: the candidate unchanged after it, the outcome, the read
   * credit, the denials, the verdict line. A single-session review is one of these; a sectioned review is one per section,
   * each with its own nonce. `retryable` is offered per session, exactly as Card 55 set it.
   */
  type SessionResult =
    | { readonly ok: true; readonly verdict: ReviewVerdict; readonly reviews: readonly string[]; readonly findings: readonly ReviewFinding[]; readonly followUps: readonly ReviewFinding[]; readonly text: string; readonly counted: string | null }
    | {
        readonly ok: false;
        readonly problems: readonly string[];
        readonly retryable?: true;
        readonly candidateDigest?: string;
        readonly assignedDigest?: string;
        readonly counted: string | null;
        /** The seat reported a usage limit before it answered (contract 10A). Never retryable; the wrapper decides what follows. */
        readonly usageLimit?: { readonly workerId: string; readonly candidateDigest: string; readonly baseHead: string; readonly briefSha256: string; readonly detail: string; readonly resetAt: string | null };
      };
  const session = (instruction: string, nonce: string): SessionResult => {
    const outcome = review(sys, worker, input.brief, instruction, { nonce, vouchedDigests });
    collectRefusalEvidence(evidence, outcome);

    // THE ONE DECISION ABOUT ASKING AGAIN (Card 55). `lost()` is the repeat offer when NOTHING the reviewer wrote, on either
    // stream, carries an answer to this dispatch, and nothing otherwise. It names the candidate the attempt was about, so the
    // caller can hold the repeat to it. Both streams, always: an answer on the error stream is still an answer (RRO-08).
    const everything = outcome.kind === 'refused' || outcome.kind === 'usageLimited' ? '' : `${outcome.stdout}\n${outcome.stderr}`;
    // WHETHER THIS DISPATCH ANSWERED (R2): as the adapter reports it, or as the output shows it. A refusal that says an answer existed counts;
    // its content is not carried here. `lost()` and the seat record read this one fact.
    const answeredNow = outcome.kind === 'refused' ? outcome.answered === true : answered(everything, nonce);
    const lost = (): { readonly retryable?: true; readonly candidateDigest?: string; readonly assignedDigest?: string } =>
      answeredNow ? {} : { retryable: true as const, candidateDigest: subject.candidateDigest, assignedDigest: assigned };

    // WHAT THE ADAPTER COUNTED, for the person reading a refusal (Card 62). ONE channel in (`reviewDiagnostics`, beside the
    // outcome, whatever its kind) and ONE way out (`refuse`, which every refusal after the dispatch goes through). The line is
    // rebuilt from validated numbers. Nothing reads it: no decision below, and no decision about asking again.
    const counted = reviewDiagnosticsLine(outcome.reviewDiagnostics);
    const refuse = (problem: string, again: { readonly retryable?: true; readonly candidateDigest?: string; readonly assignedDigest?: string } = {}) =>
      ({ ok: false as const, problems: counted === null ? [problem] : [problem, counted], counted, ...again });

    const after = identify();
    if (!after.ok || reviewedDigest(after.identity.entries, input.sessionId) !== subject.candidateDigest) {
      return refuse(`the reviewer '${worker.workerId}' changed the candidate while reviewing it; its review is discarded`);
    }
    // A USAGE LIMIT IS THE ADAPTER'S TYPED CLAIM, AND IT CARRIES NO ANSWER (contract 10A, O1). It is not settled here: the seat loop checks
    // the durable state of this dispatch before it moves anything, and settles the dispatch itself (R2).
    if (outcome.kind === 'usageLimited') {
      return {
        ok: false,
        problems: [`the reviewer '${worker.workerId}' reports a usage limit: ${inert(outcome.detail, 300)}`],
        counted,
        usageLimit: { workerId: worker.workerId, candidateDigest: subject.candidateDigest, baseHead: subject.baseHead, briefSha256, detail: inert(outcome.detail, 300), resetAt: outcome.resetAt },
      };
    }
    // THE DISPATCH IS RESOLVED BEFORE ANYTHING IS BELIEVED (R2): an answer, or its absence, is written to the seat record first. A verdict that
    // parses is an answer too: its marker is in the output, so `answeredNow` already holds.
    const settled = settle(answeredNow);
    if (settled !== null) return refuse(settled);
    if (outcome.kind !== 'completed') {
      const why = outcome.kind === 'timedOut' ? `ran past its ${outcome.afterMs} ms bound` : `was refused: ${outcome.detail}`;
      // A time-out with no answer in what it had written is a lost review. One that had already answered is not: the answer is not
      // counted (the run did not finish) and not replaced. A refusal is the adapter's own judgement and is never asked again.
      return refuse(`the reviewer '${worker.workerId}' ${why}`, outcome.kind === 'timedOut' ? lost() : {});
    }
    if (outcome.exitCode !== 0) return refuse(`the reviewer '${worker.workerId}' exited ${outcome.exitCode}`);
    const turns = reviewerTurns(outcome.stdout);
    if (turns === null || turns < 2) {
      return refuse(`the reviewer '${worker.workerId}' did not show that it read anything, which is not a review`);
    }
    // DENIAL METADATA THAT CANNOT BE READ IS NOT "NO DENIALS" (structured review RRO-11). A CLI that reports no list denied
    // none; one that reports something other than a list has said something this loop cannot count, so the review is neither
    // credited nor asked for again.
    const denialField = structuredField(outcome.stdout, 'permission_denials');
    if (denialField !== undefined && !Array.isArray(denialField)) {
      return refuse(`the reviewer '${worker.workerId}' reported its denied tool attempts in a form that cannot be read, so whether it was steered cannot be established`);
    }
    const denials = reviewerDenials(outcome.stdout);
    if (denials > 0) {
      const denied = deniedNames(reviewerDenialNames(outcome.stdout));
      // FOR A PERSON, AFTERWARDS (contract 4, K8): what was refused, as the adapter screened it, in a local record outside the
      // checkout. Written and never read back; it changes nothing that follows.
      // WHICH RULE fired is from a closed list and is said in the refusal; anything not on the list is not repeated.
      const refusedField: unknown = outcome.refusedCommands;
      const refusedList = (Array.isArray(refusedField) ? refusedField : [])
        .filter((c): c is { rule: string; command: string } => typeof c === 'object' && c !== null && typeof (c as Record<string, unknown>)['rule'] === 'string' && typeof (c as Record<string, unknown>)['command'] === 'string')
        .slice(0, 3);
      const rules = [...new Set(refusedList.map((c) => c.rule).filter((r) => CHECKOUT_LEAVE_RULES.includes(r)))];
      if (keptDir !== null) {
        noteRefusedCommands(sys, keptDir, input.sessionId, {
          at: canonicalIso(input.now),
          nonce,
          denied: reviewerDenialNames(outcome.stdout).slice(0, 10).map((n) => inert(n, 120)),
          commands: refusedList.map((c) => `${CHECKOUT_LEAVE_RULES.includes(c.rule) ? c.rule : 'other'}: ${c.command.slice(0, 240)}`),
        });
      }
      // STILL DISCARDED, EVERY TIME: a review that reached for a denied tool may have been steered, so its verdict is never read.
      // ONE denied attempt with NO answer may be asked again; one that answered, whatever it said, may not (its answer is still
      // discarded). A reviewer denied twice or more in one review is never asked again.
      return refuse(
        `the reviewer '${worker.workerId}' attempted tools it was denied (${denied}), so it may have been steered by the candidate${rules.length === 0 ? '' : ` [command rule: ${rules.join(', ')}]`}`,
        denials === 1 ? lost() : {},
      );
    }
    const text = reviewerText(outcome.stdout);
    const parsed = parseReviewerVerdict(text, nonce, { delta });
    // Refusals name what they name, never a vouched digest the reviewer wrote (GC11-01).
    if (!parsed.ok) return refuse(redactVouchedDigests(parsed.problem, vouchedSet).text, lost());
    // EVERY STRING THE REVIEW STORES IS JUDGED AS DECODED (GC11-01): a JSON escape can write what the raw reply does not show.
    const judged = judgeStoredVerdict(parsed, vouchedSet, instruction);
    if (judged === null) return refuse(STORED_STRING_WITHHELD, lost());
    return { ok: true, verdict: parsed.verdict, reviews: judged.reviews, findings: judged.findings, followUps: judged.followUps, text, counted };
  };

  /** The ONE record of a review, single-session or sectioned, bound to the candidate named before the first dispatch. */
  const write = (
    nonce: string,
    verdict: ReviewVerdict,
    reviewsPerformed: readonly string[],
    findings: readonly ReviewFinding[],
    followUps: readonly ReviewFinding[],
    sections?: readonly SectionRecord[],
    sectionsPlanned?: number,
    log?: readonly string[],
  ): IndependentReviewResult => {
    const record: ReviewerRecord = {
      schemaVersion: '1',
      sessionId: subject.sessionId,
      phaseId: subject.phaseId,
      implementerWorkerId: input.implementer.workerId,
      implementerKind: input.implementer.kind,
      reviewerWorkerId: worker.workerId,
      reviewerKind: worker.kind,
      // THE PROVIDERS, compared by the closed table (contract 10A, O2): a Codex implementer and a Codex reviewer are the same provider.
      // A PROVIDER THAT CANNOT BE NAMED IS NOT A DIFFERENT ONE in a list longer than one (R7).
      providerDistinct:
        multi && (canonicalProvider(worker.kind) === null || canonicalProvider(input.implementer.kind) === null)
          ? false
          : providerKey(worker.kind) !== providerKey(input.implementer.kind),
      reviewerProvider: canonicalProvider(worker.kind),
      implementerProvider: canonicalProvider(input.implementer.kind),
      // THE GATEKEEPER'S OVERLAP (O4): recorded, never a refusal in interactive mode. Unknown when either side cannot be mapped.
      gatekeeperProviderOverlap: gatekeeperOverlap(
        canonicalProvider(worker.kind),
        input.gatekeeperDecidedBy === undefined ? null : gatekeeperProviderOf(input.gatekeeperDecidedBy),
      ),
      // THE SEAT HISTORY (O6, O8): a move made after a usage limit, and a change of seat from the previous round of this session.
      ...(activeRound !== null && activeRound.moves.length > 0 ? { seatSubstitutions: activeRound.moves.map((m) => ({ ...m })) } : {}),
      ...(previousSeat !== null && previousSeat !== worker.workerId ? { previousRoundReviewerWorkerId: previousSeat } : {}),
      // THE SKIPS OF THIS ROUND (R11): seats passed over at selection or on a move, kept apart from the moves above.
      ...(activeRound !== null && activeRound.skips.length > 0 ? { seatSkips: activeRound.skips.map((k) => ({ ...k })) } : {}),
      baseHead: subject.baseHead,
      candidateDigest: subject.candidateDigest,
      nonce,
      reviewsRequested: requested,
      reviewsPerformed,
      verdict,
      findings,
      recordedAt: input.now,
      ...(followUps.length > 0 ? { followUps } : {}),
      ...(delta ? { deltaReview: true as const } : {}),
      ...(delta && input.deltaAnchor === 'owner-attestation' ? { deltaAnchor: 'owner-attestation' as const } : {}),
      ...(sections !== undefined ? { sections, sectionsPlanned: sectionsPlanned ?? sections.length } : {}),
    };
    const problems = reviewerRecordProblems(record, subject, nonce);
    if (problems.length > 0) return { ok: false, problems, ...(log !== undefined ? { log } : {}) };
    // THE RECORD IS WRITTEN WHERE IT IS NAMED AND NOWHERE ELSE (structured review round 10). A write follows a link and
    // replaces every name a hard-linked file has, so the record's place is looked at for itself, immediately before the
    // write and whether or not that path is one of the candidate's: real folders down to it, and there either nothing or a
    // regular file with no other name. Otherwise nothing is written and nothing is credited.
    if (sys.plainFilePlaceWithin !== undefined && !sys.plainFilePlaceWithin(root, reviewerPath(root, input.sessionId))) {
      return { ok: false, problems: ["the reviewer record's place is not a plain file inside the repository (a link, a file with a second name, or a folder on the way that is one); no record is written and nothing is credited"], ...(log !== undefined ? { log } : {}) };
    }
    const written = writeReviewerRecord(sys, root, record);
    const recordSha256 = createHash('sha256').update(written, 'utf8').digest('hex');
    // THE BASELINE (contract 11, B): the candidate this complete review recorded, in trusted state, for a later delta review to name what changed.
    // Best effort. A missing baseline only means a later delta review names no paths; it relaxes nothing.
    // ONLY A COMPLETE REVIEW LEAVES ONE (GC11-02): the same predicate the runner uses to decide whether this record may anchor a delta.
    const anchor = completeEarlierReview(record);
    const stateBase = usableSeatStateDir(root, input.seatStateDir);
    if (anchor && stateBase !== null) {
      const baseline = {
        schemaVersion: '1',
        sessionId: subject.sessionId,
        baseHead: subject.baseHead,
        candidateDigest: subject.candidateDigest,
        recordSha256,
        entries: before.identity.entries.map((e) => ({ path: e.path, state: e.state, blob: e.blob, mode: e.mode })),
      };
      // A FAILED WRITE IS SAID, NOT FATAL (GC11-05): the old baseline stays, and the record check above keeps it from being used.
      // CARD 101 (C11D-05): the note goes on the SHARED seat log, which every result carries whole; a private copy was overwritten by it.
      if (!writeReviewBaseline(sys, root, stateBase, subject.sessionId, `${JSON.stringify(baseline, null, 2)}\n`)) seatLog.push(BASELINE_NOT_WRITTEN);
    }
    return { ok: true, record, recordSha256, anchor, ...(log !== undefined ? { log } : {}) };
  };

  /**
   * A usage limit as the seat loop sees it. It moves the review only when this seat answered nothing for this candidate AND this was the
   * first dispatch it was given for it (O5(b), R2, R3). The problem says which, so a stop is plain about why nothing moves.
   */
  const limitedResult = (u: NonNullable<Extract<SessionResult, { ok: false }>['usageLimit']>, problems: readonly string[]): IndependentReviewResult => {
    const moveable = !answeredSeat && dispatchFirst && activeRound?.noSubstitution !== true;
    const usageLimited = { workerId: u.workerId, candidateDigest: u.candidateDigest, baseHead: subject.baseHead, briefSha256, detail: u.detail, resetAt: u.resetAt, moveable };
    const why = answeredSeat
      ? `the reviewer '${u.workerId}' reports a usage limit (${u.detail}) after it had answered this candidate; the review resumes on the same seat, and no other seat is asked, so nothing is credited`
      : activeRound?.noSubstitution === true
        ? `the reviewer '${u.workerId}' reports a usage limit (${u.detail}); this review is an earlier review of the session, held to its primary seat, so it is not moved to another seat and nothing is credited`
      : !dispatchFirst
        ? `the reviewer '${u.workerId}' reports a usage limit (${u.detail}) on a later dispatch of this review, not its first; the review is not moved to another seat, so nothing is credited`
        : null;
    return { ok: false, problems: why === null ? problems : [why], usageLimited };
  };
  /**
   * THE SEAT LOOP (O5(b), R2 to R4). Runs `dispatch` on the seat in use. A limit that may move the review marks the seat; then the
   * candidate, base and brief must still be exactly those this review began with, the platform stop is asked, the candidate is checked
   * again, and only then is the pin moved (recorded, with the seats passed over) and `dispatch` run on the next eligible seat. Every other
   * result is final. Each move adds a seat that has been limited, so the loop makes at most one attempt per seat.
   */
  const runAttempts = (dispatch: () => IndependentReviewResult): IndependentReviewResult => {
    const tried = new Map<string, string>();
    let result = dispatch();
    for (;;) {
      if (result.ok || result.usageLimited === undefined) return result;
      const limited = result.usageLimited;
      const { usageLimited: _limit, ...stopped } = result;
      tried.set(limited.workerId, limited.detail);
      const observed = sys.now();
      const expires = expiryFor(observed, limited.resetAt);
      const mark = expires === null ? null : { schemaVersion: '1' as const, workerId: limited.workerId, markedAt: observed, expiresAt: expires, reason: limited.detail };
      const marked = mark !== null && limitsDir !== null && writeLimitMark(sys, root, limitsDir, mark);
      seatLog.push(
        `  reviewer '${limited.workerId}' reports a usage limit ${answeredSeat ? 'after it had answered this candidate' : 'before it answered'} (${inert(limited.detail, 300)}); ${
          marked && mark !== null ? `it is marked limited until ${mark.expiresAt}` : 'it could NOT be marked (no safe state folder, no usable clock, or the write failed), so it may be asked again: a warning'
        }`,
      );
      if (!limited.moveable) {
        const settled = settle(false);
        return settled === null ? stopped : { ok: false, problems: [settled] };
      }
      // THE NEXT SEAT: the same selection as the initial choice (C3a). Its skips and warnings are logged now, before any stop can return.
      const found = selectSeat(sys, input, seats, limitsDir, new Set(tried.keys()), observed);
      seatLog.push(...found.warnings);
      for (const k of found.skips) seatLog.push(`  reviewer seat passed over: '${k.workerId}' ${k.reason}`);
      const next = found.seat;
      if (next === null) {
        const report = seats.map((s) => {
          const id = s.worker.workerId;
          const t = tried.get(id);
          if (t !== undefined) return `'${id}' (${s.worker.kind}) reported a usage limit before answering (${inert(t, 200)})`;
          const p = found.skips.find((k) => k.workerId === id);
          return p !== undefined ? `'${id}' ${p.reason}` : `'${id}' (${s.worker.kind}) was not reached`;
        });
        const settled = settle(false);
        return { ok: false, problems: [settled ?? `no reviewer seat is available for this review: ${report.join('; ')}; no review is asked for`] };
      }
      const successor: ReviewerSeat = next;
      // THE LIMIT MUST BE THE DURABLE STATE OF THE DISPATCH THAT WAS LIMITED (R2): this seat, nothing answered, one dispatch in flight.
      const inFlight =
        pinDir !== null && activeRound !== null && activeRound.workerId === limited.workerId && activeRound.dispatches === 1 && activeRound.pending && !activeRound.answered;
      const stopNow = (problem: string): IndependentReviewResult => {
        const settled = settle(false);
        return { ok: false, problems: [settled ?? problem] };
      };
      if (pinDir === null || !inFlight) {
        return stopNow(`the seat record does not show that the only dispatch to '${limited.workerId}' for this candidate is the one that was limited, so the review is not moved; no review is asked for`);
      }
      // NOTHING MOVES UNLESS THE CANDIDATE, BASE, BRIEF AND ASSIGNED FILES ARE STILL THOSE THIS REVIEW BEGAN WITH (R4). Checked before the
      // platform stop is asked and again after it, since the stop check is a callback that may run anything.
      const beforeStop = moved();
      if (beforeStop !== null) {
        return stopNow(`${beforeStop} before the review was moved to '${successor.worker.workerId}'; the sections of one review are all of the same candidate on the same base, so nothing is credited and no other seat is asked`);
      }
      const haltedStop = input.haltCheck?.() ?? null;
      if (haltedStop !== null) {
        settle(false);
        return { ok: false, problems: [`the review was stopped before reviewer '${successor.worker.workerId}' was asked for; nothing is credited`], halted: haltedStop };
      }
      const afterStop = moved();
      if (afterStop !== null) {
        return stopNow(`${afterStop} while the platform stop was checked, before reviewer '${successor.worker.workerId}' was asked for; nothing is credited and no other seat is asked`);
      }
      const pinWrite = moveSeatPin(
        sys,
        root,
        pinDir,
        subject.sessionId,
        { workerId: limited.workerId, candidateDigest: limited.candidateDigest, baseHead: limited.baseHead, briefSha256: limited.briefSha256 },
        { from: limited.workerId, to: successor.worker.workerId, reason: `usage limit before answering: ${inert(limited.detail, 200)}`, at: observed },
        found.skips,
      );
      if ('error' in pinWrite) return { ok: false, problems: [pinWrite.error] };
      pinState = pinWrite.pin;
      activeRound = pinWrite.round;
      needsCommit = false;
      worker = successor.worker;
      seatAdapter = successor.adapter;
      review = reviewOf(successor);
      answeredSeat = false;
      seatLog.push(`  reviewer seat moved from '${limited.workerId}' to '${successor.worker.workerId}' for this candidate; the move is recorded`);
      result = dispatch();
    }
  };
  // HOW LARGE THE CANDIDATE IS decides whether the review is one session or sections (Card 69).
  const plan = planReviewSections(sized);

  if (plan.sectioned === false) {
    if (input.dispositionsRequired === true && earlier.length > 0) {
      return {
        ok: false,
        problems: [`the earlier review left ${earlier.length} finding(s) and this candidate is small enough for one session, which is shown them and is not made to say what became of each; a review-only pass needs each one answered, so no review is asked for`],
      };
    }
    if (input.earlierFromSections === true) {
      const cut = earlier.filter((f) => f.summary.length > EARLIER_SUMMARY_SHOWN).length;
      if (earlier.length > EARLIER_FINDINGS_SHOWN || cut > 0) {
        return {
          ok: false,
          problems: [`the earlier review was made in sections and left ${earlier.length} finding(s), ${cut} of them longer than the ${EARLIER_SUMMARY_SHOWN} characters one session is shown; the candidate is now small enough for one session, which is shown at most ${EARLIER_FINDINGS_SHOWN} and would not see them whole, so no review is asked for and no finding is dropped`],
        };
      }
    }
    // A DELTA REVIEW OF ONE SESSION IS SHOWN THE EARLIER FINDINGS WHOLE, OR NOT AT ALL (GC11-03): a delta that would judge truncated findings is refused.
    if (delta && !deltaEarlierFits(earlier)) {
      return { ok: false, problems: [DELTA_EARLIER_NOT_WHOLE] };
    }
    const dispatchSingle = (): IndependentReviewResult => {
      const nonce = input.nonce ?? randomBytes(16).toString('hex');
      const singleInstruction = reviewInstruction(input.brief.records.briefPath, subject, paths, requested, nonce, earlier, deltaInstruction);
      // NOTHING IS ASKED FOR A COMMAND THE OPERATING SYSTEM WILL NOT START (LOOP-R1 repair): refused before the dispatch begins.
      if (!reviewCommandFits(seatAdapter, worker, input.brief.repository.root, singleInstruction)) return { ok: false, problems: [REVIEW_COMMAND_NOT_FIT] };
      const begun = beginDispatch();
      if (begun !== null) return { ok: false, problems: [begun] };
      const one = session(singleInstruction, nonce);
      if (one.ok) {
        // AN ANSWER IS ACCEPTED ONLY ABOUT WHAT WAS MEASURED (round 4): the session's own check is of the sealed digest; this one
        // is of the base, the session's own two records and the text on disk as well, for a first attempt and a repeat alike.
        const after = moved();
        if (after !== null) return { ok: false, problems: [`${after} while it was being reviewed; the review is discarded and nothing is credited`, ...(one.counted === null ? [] : [one.counted])] };
        // THE VERDICT IS THE REVIEWER'S, EXCEPT IN A DELTA REVIEW, WHICH ANSWERS EACH EARLIER FINDING (GC11-03) by the same validation a
        // section's answer gets, and whose APPROVE or CONCERNS cannot stand beside a STILL_OPEN or a finding left in the findings (GC11-04).
        let verdict = one.verdict;
        if (delta) {
          const counted = one.counted === null ? [] : [one.counted];
          const disposed = parseSectionDispositions(one.text, nonce, earlier.length, one.findings.length);
          if (!disposed.ok) return { ok: false, problems: [disposed.problem, ...counted] };
          // A5: a reason is judged with the same instruction as a finding (the reviewer may quote what the instruction carries).
          if (disposed.dispositions.some((d) => storedString(d.reason, vouchedSet, singleInstruction) === null)) {
            return { ok: false, problems: [STORED_STRING_WITHHELD, ...counted] };
          }
          // A1: every earlier finding answered only as out of scope is not an answer, on this route as on the sectioned one.
          const undisposedHere = undisposedFindings(earlier.length, [disposed.dispositions.map((d) => ({ handle: earlierHandle(d.earlier), status: d.status }))]);
          if (undisposedHere.length > 0) {
            return { ok: false, problems: [`no answer said what became of ${undisposedHere.length} earlier finding(s): each called it out of its scope; the review is not complete, and nothing is credited`, ...counted] };
          }
          verdict = deltaVerdict(one.verdict, disposed.dispositions, one.findings);
        }
        return write(nonce, verdict, one.reviews, one.findings, one.followUps);
      }
      if (one.usageLimit !== undefined) return limitedResult(one.usageLimit, one.problems);
      const { counted: _counted, ...refused } = one;
      return refused;
    };
    return runAttempts(dispatchSingle);
  }
  if (plan.sectioned === 'refused') return { ok: false, problems: [plan.problem] };
  // A REPEAT IS OF A SINGLE SESSION, ALWAYS (round 3). Only a single-session attempt is ever offered again by the caller: a
  // sectioned review spends its repeats inside itself and its result is never retryable. So a repeat that would be cut into
  // sections is not the review that was first asked for, whatever made it so, and it is refused here before any section.
  if (repeat) {
    return { ok: false, problems: ['the repeat of a review that was one session would now be a review in sections; that is not the same review, so none is asked for'] };
  }
  if (unsized.length > 0) {
    return { ok: false, problems: [`the candidate is large enough to be reviewed in sections, and ${unsized.length} changed path(s) could not be read to be measured (${unsized.slice(0, 3).map((p) => inert(p, 200)).join(', ')}${unsized.length > 3 ? ', ...' : ''}); no section can be told to read them in full`] };
  }

  // A SECTIONED REVIEW. One logical review and one result: every section must end with a verdict on the candidate named
  // above, or nothing is credited and nothing is offered again (a section's own repeat was already spent here).
  const total = plan.sections.length;
  evidence.sectioned = true;
  log.push(`  independent review in ${total} sections (the candidate's files total more than the bound one session is given)`);
  const sectionNonce = (key: string, attempt: number): string =>
    input.nonce === undefined ? randomBytes(16).toString('hex') : createHash('sha256').update(`${input.nonce}:${key}:${attempt}`).digest('hex').slice(0, 32);
  // ONE PASS AT A TIME where sections are kept (delta verification): taken before anything is read or kept, released
  // however the review ends. A pass that finds another's mark does not run, and nothing is credited.
  if (keptDir !== null && !takePassLock(sys, keptDir, input.sessionId, input.now)) {
    return {
      ok: false,
      problems: [`another pass is at work on the kept sections of this session, or one ended without clearing its mark (${passLockPath(keptDir, input.sessionId) ?? 'no safe name'}); two passes are never run at once, so no review is asked for. If no pass is running, the owner removes that file`],
      log,
    };
  }
  const sectionedOnSeat = (): IndependentReviewResult => {
  const done: { readonly record: SectionRecord; readonly findings: readonly ReviewFinding[] }[] = [];
  // EVERY COMPLETED SECTION IS DURABLY KEPT (GC9-01): false once a section's answer could not be saved, so that answer exists only in
  // this pass. Then the record is written even under an engaged stop, so the answer is not lost (see the F21 check before the record).
  let allKept = true;
  // KEPT SECTIONS (contract 4). What a section of THIS review is bound to: the candidate and everything assigned, the base,
  // the brief, both workers, the reviews asked for, the whole plan, and the section's own instruction without its nonce
  // (which carries its paths, their sizes and every earlier finding). A kept section is used only under the same binding.
  const briefText = sys.readText(input.brief.records.briefPath) ?? '';
  const wholePlan = planSha256(plan.sections);
  const bindingOf = (section: (typeof plan.sections)[number], place: { readonly index: number; readonly total: number }): SectionBinding => ({
    schema: KEPT_SECTION_SCHEMA,
    sessionId: subject.sessionId,
    phaseId: subject.phaseId,
    baseHead: subject.baseHead,
    candidateDigest: subject.candidateDigest,
    assignedDigest: assigned,
    briefSha256: createHash('sha256').update(briefText, 'utf8').digest('hex'),
    implementerWorkerId: input.implementer.workerId,
    implementerKind: input.implementer.kind,
    reviewerWorkerId: worker.workerId,
    reviewerKind: worker.kind,
    reviewsRequested: requested,
    planSha256: wholePlan,
    sectionKey: section.key,
    sectionIndex: place.index,
    sectionTotal: place.total,
    instructionSha256: createHash('sha256')
      .update(sectionReviewInstruction(input.brief.records.briefPath, subject, section, place, sized, requested, '0'.repeat(32), earlier, deltaInstruction), 'utf8')
      .digest('hex'),
  });
  for (const [i, section] of plan.sections.entries()) {
    const place = { index: i + 1, total };
    const named = `section '${section.key}' (${place.index} of ${total})`;
    if (keptDir !== null) {
      // The candidate on its base, as before every section: a kept section is taken only for what is in the checkout now.
      const still = moved();
      if (still !== null) {
        return { ok: false, problems: [`${still} before ${named} was taken up; the sections of one review are all of the same candidate on the same base, so nothing is credited`], log };
      }
      const held = readKeptSection(sys, keptDir, bindingOf(section, place), section);
      // SOMETHING IS THERE AND CANNOT BE READ (critic finding C4-C02). It may be a kept rejection. Asking for the section
      // again could replace it with an approval, so the review is not continued; nothing is credited and nothing is asked.
      if (held.kind === 'unreadable') {
        return { ok: false, problems: [`a kept record for ${named} is there and could not be read; it may hold a rejection, so the section is not asked for again and the review is not continued. Nothing is credited`], log };
      }
      // AN EARLIER ANSWER OF THIS CANDIDATE UNDER ANOTHER BINDING (GC11-06): not asked for again, and not replaced; the owner decides.
      // CARD 101 (C11D-06): also when the current file is there but unusable, since the older answer is then the one on record.
      if (held.kind !== 'kept') {
        const older = staleKeptAnswer(sys, keptDir, bindingOf(section, place));
        if (older.kind === 'stale') return { ok: false, problems: [STALE_KEPT_ANSWER], log };
        if (older.kind === 'unclassified') {
          return { ok: false, problems: [`a kept record for ${named} is at ${older.path} and cannot be read or classified; it may hold a rejection, so the section is not asked for again and the review is not continued. The owner must recover that file. Nothing is credited`], log };
        }
      }
      if (held.kind === 'kept') {
        // A kept answer is an answer of this seat, whichever pass gave it (R6): it is recorded, so the seat does not move.
        const adopted = settle(true);
        if (adopted !== null) return { ok: false, problems: [adopted], log };
        done.push({ record: held.section.record, findings: held.section.findings });
        evidence.sections.push(evidenceSectionOf(held.section.record.key, held.section.record.kind, held.section.record.paths, held.section.record.verdict, 'kept', held.section.record.reviewsPerformed, held.section.findings));
        log.push(`  ${named}: ${held.section.record.verdict}${held.section.findings.length === 0 ? '' : ` (${held.section.findings.map((f) => `${f.severity} ${f.id}`).join(', ')})`} (kept from an earlier pass of this same candidate; not asked for again)`);
        continue;
      }
      if (held.kind === 'unusable') log.push(`  ${named}: a kept record was found and is not used (${held.why}); the section is asked for`);
    }
    let got: Extract<SessionResult, { ok: true }> | null = null;
    let nonce = '';
    // The instruction the accepted answer was given under: a disposition reason is judged with it, as a finding is (A5).
    let gotInstruction = '';
    for (let attempt = 1; attempt <= 2 && got === null; attempt += 1) {
      const halted = input.haltCheck?.() ?? null;
      if (halted !== null) return { ok: false, problems: [`the review was stopped before ${named} was asked for; nothing is credited`], halted, log };
      // THE SAME CANDIDATE ON THE SAME BASE, BEFORE EVERY SESSION AS WELL AS AFTER IT: no section is asked about anything else.
      const before = moved();
      if (before !== null) {
        return { ok: false, problems: [`${before} before ${named} was asked for; the sections of one review are all of the same candidate on the same base, so nothing is credited`], log };
      }
      nonce = sectionNonce(section.key, attempt);
      const instruction = sectionReviewInstruction(input.brief.records.briefPath, subject, section, place, sized, requested, nonce, earlier, deltaInstruction);
      if (instruction.length > SECTION_INSTRUCTION_MAX) {
        return { ok: false, problems: [`the instruction for ${named} is ${instruction.length} characters, over the ${SECTION_INSTRUCTION_MAX} one may be; it is refused, not cut short`], log };
      }
      // The same check as a single session's, on the command line it becomes (LOOP-R1 repair): an additional refusal, before the dispatch.
      if (!reviewCommandFits(seatAdapter, worker, input.brief.repository.root, instruction)) return { ok: false, problems: [REVIEW_COMMAND_NOT_FIT], log };
      const begun = beginDispatch();
      if (begun !== null) return { ok: false, problems: [begun], log };
      const one = session(instruction, nonce);
      const after = moved();
      // What the adapter counted for this dispatch stays with the refusal, once (consultation, point G). It decides nothing.
      if (after !== null) return { ok: false, problems: [`${after} while ${named} was being reviewed; its answer is discarded and nothing is credited`, ...(one.counted === null ? [] : [`${named}: ${one.counted}`])], log };
      if (one.ok) {
        got = one;
        gotInstruction = instruction;
      } else if (one.usageLimit !== undefined) {
        return limitedResult(one.usageLimit, one.problems.map((p) => `${named}: ${p}`));
      } else if (attempt === 1 && one.retryable === true) {
        // CARD 55, PER SECTION: one more, of the same candidate (the session checks that itself), only when no answer was given.
        for (const p of one.problems) log.push(`  ${named} not obtained (first attempt): ${p}`);
        log.push(`  asking for ${named} once more, of the same candidate; no correction is spent`);
      } else {
        return { ok: false, problems: one.problems.map((p) => `${named}: ${p}`), log };
      }
    }
    if (got === null) return { ok: false, problems: [`${named} was not obtained`], log };
    // A FINDING OF A SECTION SAYS WHAT IT FOUND (structured review round 13). The findings of a rejecting sectioned review
    // REPLACE the earlier ones in the runner, and a STILL_OPEN disposition hands an earlier objection on to one of them; so a
    // finding with no summary would carry an objection forward as nothing, for the implementer and for the next reviewer.
    // The verdict parser accepts a missing summary as empty (unchanged for a single session); a section is refused for it.
    // A FOLLOW-UP SAYS WHAT IT FOUND, as a finding does (contract 11, B): one with no summary cannot be read by the next reviewer or the owner.
    const blankUp = got.followUps.findIndex((f) => f.summary.trim() === '');
    if (blankUp !== -1) {
      return { ok: false, problems: [`${named}: follow-up ${blankUp + 1} of the section has no summary; it is not accepted`, ...(got.counted === null ? [] : [`${named}: ${got.counted}`])], log };
    }
    const blank = got.findings.findIndex((f) => f.summary.trim() === '');
    if (blank !== -1) {
      return { ok: false, problems: [`${named}: finding ${blank + 1} of the section has no summary; a finding that says nothing cannot be corrected or answered for, so the section is not accepted`, ...(got.counted === null ? [] : [`${named}: ${got.counted}`])], log };
    }
    const disposed = parseSectionDispositions(got.text, nonce, earlier.length, got.findings.length);
    if (!disposed.ok) return { ok: false, problems: [`${named}: ${disposed.problem}`, ...(got.counted === null ? [] : [`${named}: ${got.counted}`])], log };
    if (disposed.dispositions.some((d) => storedString(d.reason, vouchedSet, gotInstruction) === null)) {
      return { ok: false, problems: [`${named}: ${STORED_STRING_WITHHELD}`, ...(got.counted === null ? [] : [`${named}: ${got.counted}`])], log };
    }
    // GC11-04: in a delta review a section's APPROVE or CONCERNS cannot stand beside a STILL_OPEN or a finding left in its findings.
    const sectionVerdict: ReviewVerdict = delta ? deltaVerdict(got.verdict, disposed.dispositions, got.findings) : got.verdict;
    const renamed = sectionFindings(section.key, got.findings);
    const followUps = sectionFollowUps(section.key, got.followUps);
    // The loop writes both names: the earlier finding's own id beside its handle, and the id it gave the carrying finding.
    const dispositions: FindingDisposition[] = disposed.dispositions.map((d) => ({
      handle: earlierHandle(d.earlier),
      id: (earlier[d.earlier] as ReviewFinding).id,
      status: d.status,
      reason: storedString(d.reason, vouchedSet, gotInstruction) ?? '',
      ...(d.finding !== undefined ? { finding: (renamed[d.finding] as ReviewFinding).id } : {}),
    }));
    done.push({
      record: {
        key: section.key, kind: section.kind, paths: section.paths, nonce, verdict: sectionVerdict, reviewsPerformed: got.reviews, findingIds: renamed.map((f) => f.id), dispositions,
        ...(followUps.length > 0 ? { followUps } : {}),
      },
      findings: renamed,
    });
    // KEPT ONLY NOW (K1): the session answered with no denial, its verdict line was read, its findings and dispositions hold.
    if (keptDir !== null) {
      const kept = keepSection(sys, keptDir, bindingOf(section, place), done[done.length - 1] as (typeof done)[number], input.now);
      if (kept.kind === 'existing') {
        // A WHOLE KEPT RESULT WAS ALREADY THERE (critic findings C4-C01, C4-C02): another pass kept it first, or it could
        // not be read a moment ago. It stands, whatever it says, and the answer just given is not used (K4).
        done[done.length - 1] = { record: kept.section.record, findings: kept.section.findings };
        // The evidence records what GOVERNED: the kept section, not the live answer that was replaced.
        evidence.sections.push(evidenceSectionOf(kept.section.record.key, kept.section.record.kind, kept.section.record.paths, kept.section.record.verdict, 'kept', kept.section.record.reviewsPerformed, kept.section.findings));
        log.push(`  ${named}: ${kept.section.record.verdict}${kept.section.findings.length === 0 ? '' : ` (${kept.section.findings.map((f) => `${f.severity} ${f.id}`).join(', ')})`} (a kept result for this section was already there; it stands, and the answer just given is not used)`);
        continue;
      }
      if (kept.kind === 'not-kept') {
        log.push(`  ${named}: could not be kept for a later pass (${kept.why}); nothing else is affected`);
        allKept = false;
      }
    }
    evidence.sections.push(evidenceSectionOf(section.key, section.kind, section.paths, sectionVerdict, 'live', got.reviews, renamed));
    log.push(`  ${named}: ${sectionVerdict}${renamed.length === 0 ? '' : ` (${renamed.map((f) => `${f.severity} ${f.id}`).join(', ')})`}`);
  }
  // EVERY EARLIER FINDING MUST HAVE BEEN ANSWERED IN SUBSTANCE BY SOME SECTION. "Not in my section" from all of them is no answer.
  const undisposed = undisposedFindings(earlier.length, done.map((d) => d.record.dispositions));
  if (undisposed.length > 0) {
    const named = undisposed.map((u) => `${earlierHandle(u)} ${inert((earlier[u] as ReviewFinding).id, 120)}`).join(', ');
    return { ok: false, problems: [`no section said what became of ${undisposed.length} earlier finding(s) (${named}): each called it out of its scope; the review is not complete${keptDir === null ? '' : `. The kept sections of this session are in ${keptDir}/${input.sessionId}; while they stand, a later pass takes the same answers`}`], log };
  }
  const performed = requested.filter((r) => done.every((d) => d.record.reviewsPerformed.includes(r)));
  // THE STOP IS ASKED ONCE MORE BEFORE THE RECORD IS WRITTEN (F21). A section taken from a kept result was not asked about the stop,
  // and the stop may have engaged during the last live section, so no record is written under an engaged stop. The sections that
  // completed stay kept: a later pass that is allowed to run takes them again without a dispatch. The refusal applies only while
  // EVERY completed section is durably kept (`allKept`). If one could not be kept, its answer exists nowhere else, so the record is
  // written anyway and the log says so (GC9-01).
  if (keptDir !== null) {
    const halted = input.haltCheck?.() ?? null;
    if (halted !== null && allKept) return { ok: false, problems: ['the review was stopped before its record was written; nothing is credited'], halted, log };
    if (halted !== null) log.push('  the record is written although the stop is engaged, because a section could not be kept for a later pass');
  }
  return write(
    input.nonce ?? randomBytes(16).toString('hex'),
    aggregateVerdict(done.map((d) => d.record.verdict)),
    performed,
    done.flatMap((d) => d.findings),
    done.flatMap((d) => d.record.followUps ?? []),
    done.map((d) => d.record),
    total,
    log,
  );
  };
  // The sectioned review runs under the attempt loop, which is where a limit on a section's seat is handled (R3, R4).
  const sectioned = (): IndependentReviewResult => runAttempts(sectionedOnSeat);
  try {
    return sectioned();
  } finally {
    if (keptDir !== null) releasePassLock(sys, keptDir, input.sessionId);
  }
}
