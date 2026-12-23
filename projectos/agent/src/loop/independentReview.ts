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
import { candidateDigest, computeCandidateIdentity } from './candidateIdentity.js';
import type { CandidateEntry } from '@projectos/core';
import {
  REVIEW_PATHS_SHOWN,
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
  type ReviewSubject,
  type ReviewerRecord,
} from './reviewRoles.js';
import { writeReviewerRecord } from './session.js';
import type { AuthorisedWorker, WorkerAdapter } from './workers.js';
import type { ReviewFinding } from './outcome.js';

export interface IndependentReviewInput {
  readonly sessionId: string;
  readonly brief: WorkerBrief;
  readonly implementer: AuthorisedWorker;
  /** `resolveReviewer`'s answer; null when no reviewer is configured. */
  readonly reviewer: { readonly worker: AuthorisedWorker; readonly adapter: WorkerAdapter } | null;
  /** The independent reviews still outstanding. Only these are requested. */
  readonly outstanding: readonly string[];
  readonly now: string;
  /** Injected so a test can pin the nonce; production uses 16 random bytes. */
  readonly nonce?: string;
  /** Findings of this run's earlier, rejected reviews, so the reviewer says what became of each. */
  readonly earlierFindings?: readonly ReviewFinding[];
  /**
   * Set on the ONE repeat dispatch: the candidate digest the first dispatch reviewed. The repeat is refused unless the
   * candidate is still exactly that, so "the same candidate" is checked and not assumed.
   */
  readonly expectedCandidateDigest?: string;
}

export type IndependentReviewResult =
  | { readonly ok: true; readonly record: ReviewerRecord; readonly recordSha256: string }
  | {
      readonly ok: false;
      readonly problems: readonly string[];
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
function reviewerDenialNames(stdout: string): readonly string[] {
  const denials = structuredField(stdout, 'permission_denials');
  if (!Array.isArray(denials)) return [];
  return denials.map((d) => {
    const name = d !== null && typeof d === 'object' ? (d as Record<string, unknown>)['tool_name'] : undefined;
    // The same sanitiser as the reviewer's own text: control, bidi, zero-width and tag characters (ECC SECURITY LOW).
    return typeof name === 'string' ? inert(name, DENIAL_NAME_MAX) : 'an unnamed denial';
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
  const own = new Set([`.projectops/execution/${sessionId}.evidence.json`, `.projectops/execution/${sessionId}.reviewer.json`]);
  return candidateDigest(entries.filter((e) => !own.has(e.path)));
}

/** Are the bytes about to be sealed for the gatekeeper still the bytes the reviewer reviewed? */
export function candidateStillReviewed(sys: System, root: string, record: ReviewerRecord): boolean {
  const now = computeCandidateIdentity(sys, root);
  return now.ok && reviewedDigest(now.identity.entries, record.sessionId) === record.candidateDigest;
}

export function runIndependentReview(sys: System, root: string, input: IndependentReviewInput): IndependentReviewResult {
  const requested = workerReviewable(input.outstanding);
  if (requested.length === 0) {
    return { ok: false, problems: ['no outstanding review is one a reviewer worker may give; the rest are the owner\'s or the gatekeeper\'s'] };
  }
  const binding = roleBindingProblems(input.implementer, input.reviewer?.worker ?? null);
  if (binding.length > 0 || input.reviewer === null) return { ok: false, problems: binding };
  const { worker, adapter } = input.reviewer;
  if (adapter.review === undefined) {
    return { ok: false, problems: [`the reviewer '${worker.workerId}' is of kind '${worker.kind}', which cannot run a review`] };
  }
  const baseHead = input.brief.repository.head;
  if (baseHead === null) return { ok: false, problems: ['the brief is not bound to a commit, so there is no base to review against'] };

  // THE BRIEF ON DISK MUST STILL BE THE ONE THE LOOP WROTE. The checks ran candidate code since, and the
  // reviewer reads its acceptance criteria from this file (ECC SECURITY N4). Same encoding as `writeBrief`.
  if (sys.readText(input.brief.records.briefPath) !== `${JSON.stringify(input.brief, null, 2)}\n`) {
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
  const before = computeCandidateIdentity(sys, root);
  if (!before.ok) return { ok: false, problems: before.problems.map((p) => `the candidate could not be named: ${p}`) };
  const subject: ReviewSubject = {
    sessionId: input.sessionId,
    phaseId: input.brief.phase.phaseId,
    baseHead,
    candidateDigest: reviewedDigest(before.identity.entries, input.sessionId),
    implementerWorkerId: input.implementer.workerId,
  };
  if (input.expectedCandidateDigest !== undefined && input.expectedCandidateDigest !== subject.candidateDigest) {
    return { ok: false, problems: ['the candidate changed between the first review attempt and the repeat; the repeat is for the same candidate only, so no review is asked for'] };
  }
  const nonce = input.nonce ?? randomBytes(16).toString('hex');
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
  const outcome = adapter.review(sys, worker, input.brief, reviewInstruction(input.brief.records.briefPath, subject, paths, requested, nonce, input.earlierFindings ?? []));

  // THE ONE DECISION ABOUT ASKING AGAIN (Card 55). `lost()` is the repeat offer when NOTHING the reviewer wrote, on either
  // stream, carries an answer to this dispatch, and nothing otherwise. It names the candidate the attempt was about, so the
  // caller can hold the repeat to it. Both streams, always: an answer on the error stream is still an answer (RRO-08).
  const everything = outcome.kind === 'refused' ? '' : `${outcome.stdout}\n${outcome.stderr}`;
  const lost = (): { readonly retryable?: true; readonly candidateDigest?: string } =>
    answered(everything, nonce) ? {} : { retryable: true as const, candidateDigest: subject.candidateDigest };

  // WHAT THE ADAPTER COUNTED, for the person reading a refusal (Card 62). ONE channel in (`reviewDiagnostics`, beside the
  // outcome, whatever its kind) and ONE way out (`refuse`, which every refusal after the dispatch goes through). The line is
  // rebuilt from validated numbers. Nothing reads it: no decision below, and no decision about asking again.
  const counted = reviewDiagnosticsLine(outcome.reviewDiagnostics);
  const refuse = (problem: string, again: { readonly retryable?: true; readonly candidateDigest?: string } = {}) =>
    ({ ok: false as const, problems: counted === null ? [problem] : [problem, counted], ...again });

  const after = computeCandidateIdentity(sys, root);
  if (!after.ok || reviewedDigest(after.identity.entries, input.sessionId) !== subject.candidateDigest) {
    return refuse(`the reviewer '${worker.workerId}' changed the candidate while reviewing it; its review is discarded`);
  }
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
    // STILL DISCARDED, EVERY TIME: a review that reached for a denied tool may have been steered, so its verdict is never read.
    // ONE denied attempt with NO answer may be asked again; one that answered, whatever it said, may not (its answer is still
    // discarded). A reviewer denied twice or more in one review is never asked again.
    return refuse(
      `the reviewer '${worker.workerId}' attempted tools it was denied (${denied}), so it may have been steered by the candidate`,
      denials === 1 ? lost() : {},
    );
  }
  const parsed = parseReviewerVerdict(reviewerText(outcome.stdout), nonce);
  if (!parsed.ok) return refuse(parsed.problem, lost());

  const record: ReviewerRecord = {
    schemaVersion: '1',
    sessionId: subject.sessionId,
    phaseId: subject.phaseId,
    implementerWorkerId: input.implementer.workerId,
    implementerKind: input.implementer.kind,
    reviewerWorkerId: worker.workerId,
    reviewerKind: worker.kind,
    providerDistinct: worker.kind !== input.implementer.kind,
    baseHead: subject.baseHead,
    candidateDigest: subject.candidateDigest,
    nonce,
    reviewsRequested: requested,
    reviewsPerformed: parsed.reviews,
    verdict: parsed.verdict,
    findings: parsed.findings,
    recordedAt: input.now,
  };
  const problems = reviewerRecordProblems(record, subject, nonce);
  if (problems.length > 0) return { ok: false, problems };
  const written = writeReviewerRecord(sys, root, record);
  return { ok: true, record, recordSha256: createHash('sha256').update(written, 'utf8').digest('hex') };
}
