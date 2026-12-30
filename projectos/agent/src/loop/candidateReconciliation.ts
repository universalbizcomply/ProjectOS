/**
 * How the candidate named in a gate question relates to the candidate the checks ran on and the candidate the independent
 * review read, stated in the question itself (governed run 17, RUN17-R1).
 *
 * WHY. The question carried the candidate (every path), the checked candidate (a digest and a count) and nothing that related
 * them. The loop writes a few records of its own between the checks and the question, so the two always differ, and the loop
 * compares the rest before it asks. But a reader of the question saw only "12 paths" and "8 paths" with different digests and
 * was asked to trust that they reconcile. The gatekeeper refused, correctly: an approval would have rested on a comparison it
 * had not been shown.
 *
 * WHAT THIS IS, AND IS NOT. It is a statement computed from the SAME entries that are listed as the candidate, so a reader can
 * redo the arithmetic from the question alone: which listed paths are left out of each comparison, the digest of what remains,
 * and whether that digest is the recorded one. It decides nothing. The refusals that stop a question from being asked at all
 * (`checkedDrift`, `candidateStillReviewed`) are unchanged and remain the enforcement; this only shows their result.
 */
import type { CandidateEntry } from '@projectos/core';
import { candidateDigest } from './candidateIdentity.js';
import { ownRecordPaths, reviewedDigest } from './independentReview.js';

export interface CandidateReconciliation {
  readonly what: string;
  readonly checked: {
    readonly leftOut: readonly string[];
    readonly whyLeftOut: string;
    readonly remainingPathCount: number;
    readonly remainingDigest: string;
    readonly matchesCheckedCandidate: boolean;
  };
  readonly reviewed?: {
    readonly leftOut: readonly string[];
    readonly whyLeftOut: string;
    readonly remainingPathCount: number;
    readonly remainingDigest: string;
    readonly reviewedCandidateDigest: string;
    readonly matchesReviewedCandidate: boolean;
  };
}

export function reconcileCandidate(input: {
  /** The entries of the candidate as they are listed in this question. */
  readonly entries: readonly CandidateEntry[];
  /** The exact paths the loop leaves out of the checked candidate. */
  readonly lifecyclePaths: ReadonlySet<string>;
  readonly checkedDigest: string;
  readonly sessionId: string;
  /** The digest the independent review recorded, when one stands for this question. */
  readonly reviewedCandidateDigest?: string | null;
}): CandidateReconciliation {
  const leftOutOfChecked = input.entries.filter((e) => input.lifecyclePaths.has(e.path));
  const work = input.entries.filter((e) => !input.lifecyclePaths.has(e.path));
  const workDigest = candidateDigest(work);
  const out: CandidateReconciliation = {
    what:
      'How `candidate` above relates to `checkedCandidate` and to the independent review. Computed by the runtime from the ' +
      'entries of `candidate`; every path of `candidate` not named under leftOut is part of the comparison, with the blob id listed for it.',
    checked: {
      leftOut: leftOutOfChecked.map((e) => e.path),
      whyLeftOut:
        'Records the loop itself writes between the checks and this question, each named by exact path in the runtime: this ' +
        "session's evidence and reviewer records, the phase record, the plan's current-state files, and the receipts of this " +
        "phase's owner gates. No directory is left out; any other path under .projectops/ is compared like any other file.",
      remainingPathCount: work.length,
      remainingDigest: workDigest,
      matchesCheckedCandidate: workDigest === input.checkedDigest,
    },
  };
  const reviewedOn = input.reviewedCandidateDigest;
  if (typeof reviewedOn !== 'string' || reviewedOn === '') return out;
  const own = ownRecordPaths(input.sessionId);
  const leftOutOfReviewed = input.entries.filter((e) => own.has(e.path));
  const remainingDigest = reviewedDigest(input.entries, input.sessionId);
  return {
    ...out,
    reviewed: {
      leftOut: leftOutOfReviewed.map((e) => e.path),
      whyLeftOut: "The two records of this session the loop writes after the review: its evidence record and the reviewer's record.",
      remainingPathCount: input.entries.length - leftOutOfReviewed.length,
      remainingDigest,
      reviewedCandidateDigest: reviewedOn,
      matchesReviewedCandidate: remainingDigest === reviewedOn,
    },
  };
}
