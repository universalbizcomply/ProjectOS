/**
 * THE REVIEW-ONLY ENTRY: WHAT IT STANDS ON (REVIEW-ONLY-ENTRY, three-seat contract of 24 Dec 2026, issue #14).
 *
 * `run --execute --review-only` asks the independent reviewer about the candidate an EXISTING session left, without
 * dispatching the worker. It may do so only for a candidate the runner itself already took through its checks. This file
 * establishes that, from records, before anything is written or asked.
 *
 * THE PROOF IS THE RECORDED GATE REQUEST. The session's evidence file names no candidate content (since contract 3 it names
 * the checked candidate's digest, path count and attempt, and still no entry), so it cannot be the proof on its own. The interactive gate request the runner wrote for that session can: it names the phase, the subject commit, the
 * checks that passed, and every candidate entry with its blob, all under a request digest that the gatekeeper's recorded
 * decision names. The entry is allowed only when
 *   - the request and its decision are present, each a plain file, each read as one meaning (no repeated key), and consistent
 *     with each other and with their own digests;
 *   - the request stopped on an outstanding review and names no failing check, and the decision refused to proceed;
 *   - HEAD is the request's subject commit;
 *   - the candidate in the checkout NOW has exactly the digest the request recorded, which is also the digest the caller
 *     named on the command line. Equality of the whole digest: every path, state, mode and blob. Nothing is excepted. A
 *     request recorded before contract 3 lists every entry and nothing is taken from today's checkout to fill a gap; one
 *     that carries the checked candidate may list only the beginning of a larger candidate, and then the checkout's own
 *     complete entries, which that same digest vouches for, are read, and the work among them must be the checked candidate;
 *   - the session's evidence (bound by that digest, being one of the entries) records every expected check as passed, and
 *     still names the findings and effects records as they are;
 *   - the attempt ledger holds together, with no protected effect and no attempt left without an account.
 *
 * THE EARLIER FINDINGS are the ones in the session's reviewer record, when there is one: the record of the review this
 * session last obtained. It too is one of the candidate's entries, so the same digest vouches for it. They are handed to the
 * new review whole, for an explicit disposition each.
 *
 * NOTHING HERE WRITES. Every refusal is a list of plain sentences; the caller refuses the run with them.
 */
import { createHash } from 'node:crypto';
import { gatekeeperRequestDigest, type CandidateEntry, type GatekeeperRequest } from '@projectos/core';
import type { System } from '../system.js';
import type { WorkerBrief } from './brief.js';
import { candidateDigest, computeCandidateIdentity } from './candidateIdentity.js';
import { reviewedDigest } from './independentReview.js';
import { completeEarlierReview, historicalRecordAttestable } from './reviewRoles.js';
import { GATEKEEPER_INTERACTIVE_REL, repeatedKeyIn } from './gatekeeperHandoff.js';
import { evidenceDigest } from './gatekeeperTurn.js';
import { attemptEffectsPath, namedProtected, reconcileAttempts } from './attemptLedger.js';
import type { ReviewFinding } from './outcome.js';
import * as store from './session.js';
import type { CheckResult, ExecutionEvidence } from './verification.js';

/** What the caller names: the recorded gate request, and the candidate digest it expects to find there and in the checkout. */
export interface ReviewOnlyRequest {
  readonly requestId: string;
  readonly candidateDigest: string;
}

/** What a review-only pass stands on, read from records and verified. */
export interface ReviewOnlyGround {
  /** The session's evidence as recorded. The pass adds the new reviewer record's digest to it and changes nothing else. */
  readonly evidence: ExecutionEvidence;
  readonly checks: readonly CheckResult[];
  readonly findingsText: string | null;
  readonly effectsText: string | null;
  /** The findings of the review the session last obtained, to be answered one by one. Empty when there was none. */
  readonly earlierFindings: readonly ReviewFinding[];
  readonly earlierFromSections: boolean;
  /** The SHA-256 of the earlier reviewer record's text as it stands in the checkout, or null when there is none (contract 11). */
  readonly earlierRecordSha256: string | null;
  /** Whether that record is complete (GC11-02): every review it asked for performed, and a sectioned record with its sections. Only a complete record anchors a delta. */
  readonly earlierComplete: boolean;
  /** CARD 101 (C11D-01): the earlier record is a complete historical sectioned record (see `historicalRecordAttestable`). */
  readonly earlierHistorical: boolean;
  readonly candidateDigest: string;
  /** The recorded candidate as a review names it (`reviewedDigest`): the review is held to this, at every dispatch. */
  readonly reviewedCandidateDigest: string;
  /** The checked candidate the request carried (contract 3), proven against the checkout; null on a request recorded before it existed. */
  readonly checkedCandidate: { readonly digest: string; readonly pathCount: number; readonly attempt: number } | null;
}

export type ReviewOnlyGroundResult =
  | { readonly ok: true; readonly ground: ReviewOnlyGround }
  | { readonly ok: false; readonly problems: readonly string[] };

const REQUEST_ID = /^GKREQ-[0-9a-f]{24}$/;
const DIGEST = /^sha256:[0-9a-f]{64}$/;

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const rel = (root: string, path: string): string => path.replace(/\\/g, '/').replace(`${root.replace(/\\/g, '/').replace(/\/+$/, '')}/`, '');

/** One record: a plain file inside the repository, valid JSON, an object, and no key named twice in any object. */
function readRecord(sys: System, root: string, path: string, what: string): { readonly ok: true; readonly value: Record<string, unknown>; readonly text: string } | { readonly ok: false; readonly problem: string } {
  if (sys.regularFileWithin !== undefined && !sys.regularFileWithin(root, path)) {
    return { ok: false, problem: `${what} is not a plain file inside the repository (it is absent, a link, or a file with a second name)` };
  }
  const read = sys.readText(path);
  // A byte order mark is how some Windows editors save UTF-8, and the gate reads a decision past one; so does this.
  const text = read === null ? null : read.replace(/^\uFEFF/, '');
  if (text === null) return { ok: false, problem: `${what} is not there to read` };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, problem: `${what} is not valid JSON` };
  }
  if (!isObject(parsed)) return { ok: false, problem: `${what} is not a JSON object` };
  const twice = repeatedKeyIn(text);
  if (twice !== null) return { ok: false, problem: `${what} names ${JSON.stringify(twice.slice(0, 40))} twice in one object, so it has no single meaning` };
  return { ok: true, value: parsed, text };
}

const strings = (v: unknown): readonly string[] | null => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as readonly string[]) : null);
const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && new Set(a).size === a.length && a.every((x) => b.includes(x));

/** Is this a checked candidate as the loop records one: a digest, a whole path count and a whole attempt number, and nothing else? */
function wellFormedChecked(value: unknown): value is { digest: string; pathCount: number; attempt: number } {
  if (!isObject(value)) return false;
  const keys = Object.keys(value).sort().join(',');
  return (
    keys === 'attempt,digest,pathCount' &&
    typeof value['digest'] === 'string' &&
    /^sha256:[0-9a-f]{64}$/.test(value['digest']) &&
    Number.isInteger(value['pathCount']) &&
    (value['pathCount'] as number) >= 0 &&
    Number.isInteger(value['attempt']) &&
    (value['attempt'] as number) >= 1
  );
}

export function reviewOnlyGround(
  sys: System,
  root: string,
  input: {
    readonly request: ReviewOnlyRequest;
    readonly sessionId: string;
    readonly projectId: string;
    readonly phaseId: string;
    /** The checkout's HEAD now. */
    readonly head: string;
    /** The session's brief, as it is on disk and already shown to be the loop's own. */
    readonly brief: WorkerBrief;
    /** The exact paths the loop itself writes between an attempt's checks and its gate; the checked candidate is the work without them. */
    readonly lifecyclePaths: ReadonlySet<string>;
    /** The checks this phase and project require, by id. */
    readonly expectedCheckIds: readonly string[];
  },
): ReviewOnlyGroundResult {
  const no = (...problems: string[]): ReviewOnlyGroundResult => ({ ok: false, problems });
  const { requestId } = input.request;
  if (!REQUEST_ID.test(requestId)) return no(`'${requestId.slice(0, 60)}' is not a gate request id (GKREQ- and 24 hex characters)`);
  if (!DIGEST.test(input.request.candidateDigest)) return no('the candidate digest named is not `sha256:` and 64 hex characters');

  // 1. The request and its decision, each as one meaning.
  const dir = `${root}/${GATEKEEPER_INTERACTIVE_REL}`;
  const requestRead = readRecord(sys, root, `${dir}/${requestId}.request.json`, `the gate request ${requestId}`);
  if (!requestRead.ok) return no(requestRead.problem);
  const decisionRead = readRecord(sys, root, `${dir}/${requestId}.decision.json`, `the gatekeeper's decision on ${requestId}`);
  if (!decisionRead.ok) return no(decisionRead.problem);
  const handoff = requestRead.value;
  const decision = decisionRead.value;

  // 2. The request holds together: its own id, its own digest, and the evidence it shows.
  const request = handoff['request'];
  const evidenceText = handoff['evidenceText'];
  if (handoff['handoffKind'] !== 'interactive-gatekeeper-request' || !isObject(request) || typeof evidenceText !== 'string') {
    return no(`the gate request ${requestId} is not an interactive gate request with its evidence`);
  }
  const requestDigest = handoff['requestDigest'];
  const shown = strings(request['evidenceDigests']);
  let derived: string;
  try {
    derived = gatekeeperRequestDigest(request as unknown as GatekeeperRequest);
  } catch {
    return no(`the gate request ${requestId} cannot be digested, so it cannot be shown to be the one that was decided`);
  }
  if (handoff['requestId'] !== requestId || request['requestId'] !== requestId || typeof requestDigest !== 'string' || derived !== requestDigest) {
    return no(`the gate request ${requestId} does not match its own id and digest; it was changed after it was written`);
  }
  if (shown === null || shown.length !== 1 || shown[0] !== evidenceDigest(evidenceText)) {
    return no(`the evidence in the gate request ${requestId} is not the evidence its digest names`);
  }
  for (const [field, expected] of [['projectId', input.projectId], ['phaseId', input.phaseId], ['subjectCommit', input.head]] as const) {
    if (request[field] !== expected) return no(`the gate request ${requestId} is about ${field} '${String(request[field]).slice(0, 80)}', and this run is about '${expected}'`);
  }
  const stop = handoff['stop'];
  if (!isObject(stop) || stop['code'] !== 'REVIEW_OUTSTANDING') {
    return no(`the gate request ${requestId} was not asked because an independent review was outstanding, so it is not one a review-only pass can answer`);
  }

  // 3. The decision is the refusal of that request, and nothing else.
  for (const [field, expected] of [['decisionId', `GKDEC-${requestId}`], ['requestDigest', requestDigest], ['projectId', input.projectId], ['phaseId', input.phaseId], ['subjectCommit', input.head]] as const) {
    if (decision[field] !== expected) return no(`the gatekeeper's decision on ${requestId} does not name this request (${field} differs)`);
  }
  if (decision['decision'] !== 'DO_NOT_PROCEED') {
    return no(`the gatekeeper's decision on ${requestId} is '${String(decision['decision']).slice(0, 40)}', not DO_NOT_PROCEED; a review-only pass follows a refusal for an outstanding review and never an approval`);
  }

  // 4. What the evidence says was checked, and the candidate it was checked on.
  let evidence: unknown;
  try {
    evidence = JSON.parse(evidenceText);
  } catch {
    return no(`the evidence in the gate request ${requestId} is not valid JSON`);
  }
  if (!isObject(evidence) || repeatedKeyIn(evidenceText) !== null) return no(`the evidence in the gate request ${requestId} has no single meaning`);
  const failure = evidence['currentFailure'];
  // THE STOP THE DIGEST COVERS IS THE ONE THAT COUNTS (critic pass, C3). The handoff's own `stop` is beside the request and
  // under no digest; the one inside the evidence is under the digest the decision names. Both must say the review was outstanding.
  const boundStop = isObject(failure) ? failure['stop'] : null;
  if (!isObject(boundStop) || boundStop['code'] !== 'REVIEW_OUTSTANDING') {
    return no(`the evidence in the gate request ${requestId} is not of a stop for an outstanding independent review, so the refusal it drew is not one a review-only pass can answer`);
  }
  const passing = isObject(failure) ? strings(failure['passingChecks']) : null;
  const failing = isObject(failure) ? strings(failure['failingChecks']) : null;
  if (!isObject(failure) || passing === null || failing === null || failure['phaseId'] !== input.phaseId) {
    return no(`the evidence in the gate request ${requestId} does not say which checks passed for this phase`);
  }
  if (failing.length > 0) return no(`the gate request ${requestId} records failing checks (${failing.join(', ').slice(0, 200)}); a review-only pass is for a candidate whose checks all passed`);
  const recorded = evidence['candidate'];
  const entries = isObject(recorded) && Array.isArray(recorded['entries']) ? (recorded['entries'] as readonly unknown[]) : null;
  if (!isObject(recorded) || recorded['available'] !== true || entries === null || typeof recorded['digest'] !== 'string') {
    return no(`the gate request ${requestId} names no candidate, so there is nothing to hold the checkout to`);
  }
  // THE CHECKED CANDIDATE, WHEN THE REQUEST CARRIES ONE (contract 3). Only its ABSENCE selects the rule every earlier request
  // was recorded under, which stays exactly as it was. Present, it must be whole and well formed; anything else refuses.
  const bound = Object.prototype.hasOwnProperty.call(evidence, 'checkedCandidate');
  const checkedField = bound ? evidence['checkedCandidate'] : null;
  if (bound && !wellFormedChecked(checkedField)) {
    return no(`the gate request ${requestId} carries a checked candidate that is not a digest, a path count and an attempt; nothing is taken from it`);
  }
  const checked = bound ? (checkedField as { digest: string; pathCount: number; attempt: number }) : null;
  const pathCount = recorded['pathCount'];
  // With the binding, the listed entries may be a preview of a larger candidate: the full digest and the full count decide,
  // and step 5 proves both against the checkout's own complete entries. Without it every entry must be listed, as before.
  const preview = checked !== null && typeof pathCount === 'number' && Number.isInteger(pathCount) && pathCount > entries.length;
  if (!entries.every((e) => isObject(e) && typeof e['path'] === 'string') || (!preview && (pathCount !== entries.length || candidateDigest(entries as readonly CandidateEntry[]) !== recorded['digest']))) {
    return no(`the candidate entries in the gate request ${requestId} are not the ones its candidate digest names`);
  }
  if (recorded['digest'] !== input.request.candidateDigest) {
    return no(`the gate request ${requestId} recorded candidate ${recorded['digest']}, and the digest named for this pass is ${input.request.candidateDigest}`);
  }
  let paths = (entries as readonly Record<string, unknown>[]).map((e) => e['path'] as string);
  // A context file the brief names is not asked for: the loop retires it when the attempt ends, so a checked candidate holds
  // none, and one that reappeared would be a path the recorded candidate does not have, which step 5 refuses.
  const sessionRecords = [input.brief.records.briefPath, store.evidencePath(root, input.sessionId), store.findingsPath(root, input.sessionId)].map((p) => rel(root, p));
  const absent = preview ? [] : sessionRecords.filter((p) => !paths.includes(p));
  if (absent.length > 0) return no(`the candidate the gate request ${requestId} recorded does not hold session '${input.sessionId}' (no ${absent.join(', ')}), so the request is not about this session`);

  // 5. The checkout now is that candidate, whole.
  const now = computeCandidateIdentity(sys, root);
  if (!now.ok) return no('the candidate in the checkout could not be named now', ...now.problems);
  if (now.identity.digest !== recorded['digest']) {
    return no(
      `the candidate in the checkout is ${now.identity.digest}, and the gate request ${requestId} recorded ${recorded['digest']}: something changed after the checks ran. ` +
        'A review-only pass reviews the candidate that was checked and no other; nothing is reviewed',
    );
  }

  // 5b. With the binding: the checkout's own complete entries stand for the recorded candidate (their digest is the recorded
  // one), so membership and everything after is read from them. A preview must be their beginning and the count the full
  // one; and the work in the checkout, without the loop's own lifecycle records, must be the checked candidate.
  let whole: readonly CandidateEntry[] = entries as readonly CandidateEntry[];
  if (checked !== null) {
    whole = now.identity.entries;
    if (whole.length !== pathCount || candidateDigest(whole.slice(0, entries.length)) !== candidateDigest(entries as readonly CandidateEntry[])) {
      return no(`the candidate entries listed in the gate request ${requestId} are not the beginning of the candidate its digest names`);
    }
    paths = whole.map((e) => e.path);
    const missingRecords = sessionRecords.filter((p) => !paths.includes(p));
    if (missingRecords.length > 0) return no(`the candidate the gate request ${requestId} recorded does not hold session '${input.sessionId}' (no ${missingRecords.join(', ')}), so the request is not about this session`);
    const work = whole.filter((e) => !input.lifecyclePaths.has(e.path));
    if (candidateDigest(work) !== checked.digest || work.length !== checked.pathCount) {
      return no(`the candidate the gate request ${requestId} recorded is not the one it says the checks ran on, so the recorded checks are not this candidate's`);
    }
  }

  // 6. The session's evidence: one of the candidate's entries, so the digest above vouches for its bytes.
  const evidenceRead = readRecord(sys, root, store.evidencePath(root, input.sessionId), `the evidence of session '${input.sessionId}'`);
  if (!evidenceRead.ok) return no(evidenceRead.problem);
  const sessionEvidence = evidenceRead.value as unknown as ExecutionEvidence;
  if (sessionEvidence.sessionId !== input.sessionId || sessionEvidence.phaseId !== input.phaseId || sessionEvidence.baseHead !== input.head || sessionEvidence.briefId !== input.brief.briefId) {
    return no(`the evidence of session '${input.sessionId}' is not about this session, phase, brief and commit`);
  }
  const ownChecked: unknown = (sessionEvidence as unknown as Record<string, unknown>)['checkedCandidate'];
  if (checked !== null && (!wellFormedChecked(ownChecked) || ownChecked.digest !== checked.digest || ownChecked.pathCount !== checked.pathCount || ownChecked.attempt !== checked.attempt)) {
    return no(`the evidence of session '${input.sessionId}' does not record the checked candidate the gate request ${requestId} carries`);
  }
  const checks = Array.isArray(sessionEvidence.checks) ? sessionEvidence.checks : null;
  if (checks === null || !checks.every((c) => isObject(c) && typeof c.id === 'string' && typeof c.passed === 'boolean')) {
    return no(`the evidence of session '${input.sessionId}' records no readable checks`);
  }
  const notPassed = checks.filter((c) => c.passed !== true || c.timedOut === true || c.exitCode !== 0).map((c) => c.id);
  if (notPassed.length > 0) return no(`the evidence of session '${input.sessionId}' records checks that did not pass: ${notPassed.join(', ').slice(0, 200)}`);
  const ids = checks.map((c) => c.id);
  if (!sameSet(ids, passing)) return no(`the checks in the evidence of session '${input.sessionId}' (${ids.join(', ').slice(0, 200)}) are not the ones the gate request ${requestId} says passed (${passing.join(', ').slice(0, 200)})`);
  const missing = input.expectedCheckIds.filter((id) => !ids.includes(id));
  if (missing.length > 0) return no(`the evidence of session '${input.sessionId}' records no result for required check(s): ${missing.join(', ')}`);
  const findingsText = sys.readText(store.findingsPath(root, input.sessionId));
  const effectsText = sys.readText(input.brief.records.effectsPath);
  if (findingsText === null || sessionEvidence.findingsSha256 !== sha256(findingsText)) return no("the worker's findings record is not the one the session's evidence was collected on");
  if (effectsText === null || sessionEvidence.effectsSha256 !== sha256(effectsText)) return no("the worker's effects account is not the one the session's evidence was collected on");

  // 7. The attempt ledger, by the rule the runner applies before any dispatch and the closure gate applies again.
  const ledger = reconcileAttempts(sys, root, input.sessionId);
  const legacy = namedProtected(sys.readText(store.effectsPath(root, input.sessionId)));
  if (ledger.attempts < 1) return no(`session '${input.sessionId}' has no recorded attempt, so there is no checked work to review`);
  if (ledger.protected.length > 0 || legacy.length > 0) return no(`session '${input.sessionId}' records a protected effect; the owner reviews it and no review is asked for`);
  if (ledger.integrity.length > 0) return no(`the attempt ledger of session '${input.sessionId}' does not hold together: ${ledger.integrity.join('; ')}`);
  if (ledger.unattested.length > 0) return no(`session '${input.sessionId}' has attempt(s) with no usable account (${ledger.unattested.join(', ')})`);
  if (input.brief.records.effectsPath !== attemptEffectsPath(root, input.sessionId, ledger.attempts)) {
    return no(`the brief of session '${input.sessionId}' does not name the account of its last attempt (${ledger.attempts})`);
  }

  if (checked !== null && checked.attempt !== ledger.attempts) return no(`the checked candidate in the gate request ${requestId} is of attempt ${checked.attempt}, and the session's last attempt is ${ledger.attempts}`);

  // 8. The review this session last obtained, if any: its findings are answered one by one by the new review.
  const reviewerFile = store.reviewerPath(root, input.sessionId);
  const reviewerText = sys.readText(reviewerFile);
  let earlierFindings: readonly ReviewFinding[] = [];
  let earlierFromSections = false;
  let earlierRecordSha256: string | null = null;
  let earlierComplete = false;
  let earlierHistorical = false;
  if (reviewerText === null && paths.includes(rel(root, reviewerFile))) {
    return no(`the gate request ${requestId} recorded a reviewer record for session '${input.sessionId}' and none can be read now, so the findings it held cannot be carried`);
  }
  if (reviewerText !== null) {
    if (!paths.includes(rel(root, reviewerFile))) return no(`session '${input.sessionId}' has a reviewer record the gate request ${requestId} did not record, so its findings cannot be vouched for`);
    const earlier = store.parseReviewerRecord(reviewerText, reviewerFile);
    if (!earlier.ok) return no(`the reviewer record of session '${input.sessionId}' cannot be read, so the findings it holds cannot be carried: ${earlier.problem}`);
    if (earlier.value.sessionId !== input.sessionId || earlier.value.phaseId !== input.phaseId) return no(`the reviewer record of session '${input.sessionId}' is about another session or phase`);
    earlierFindings = earlier.value.findings;
    earlierFromSections = earlier.value.sections !== undefined;
    earlierRecordSha256 = sha256(reviewerText);
    earlierComplete = completeEarlierReview(earlier.value);
    earlierHistorical = historicalRecordAttestable(earlier.value);
  }

  // 9. NAMED AGAIN, AFTER EVERYTHING WAS READ (critic pass, C4). The records above were read one by one after the candidate was
  // named in step 5; a file that changed or went in between was read as it then was. The candidate is named once more, and
  // only if it is still the recorded one is anything that was read believed.
  const after = computeCandidateIdentity(sys, root);
  if (!after.ok || after.identity.digest !== recorded['digest']) {
    return no(`the candidate changed while the records of session '${input.sessionId}' were being read; nothing that was read is relied on and nothing is reviewed`);
  }

  return { ok: true, ground: { evidence: sessionEvidence, checks, findingsText, effectsText, earlierFindings, earlierFromSections, earlierRecordSha256, earlierComplete, earlierHistorical, candidateDigest: now.identity.digest, reviewedCandidateDigest: reviewedDigest(whole, input.sessionId), checkedCandidate: checked } };
}
