/**
 * How the candidate named in a gate question relates to the candidate the checks ran on and to the candidate the independent
 * review was sealed on, stated in the question itself (governed run 17, RUN17-R1).
 *
 * WHY. The question carried the candidate (its paths), the checked candidate (a digest and a count) and nothing that related
 * them. A few named records always differ between the two, and the loop compares the rest before it asks, but a reader of the
 * question saw only "12 paths" and "8 paths" with different digests and was asked to trust that they reconcile. The
 * gatekeeper refused, correctly: an approval would have rested on a comparison it had not been shown.
 *
 * WHAT IT STATES, AND NO MORE (both first reads, GKREC1-C1 and Q5). Arithmetic on entries: which paths were excluded from the
 * comparison, by exact path; the count and digest of the rest; and whether that digest is the one recorded when the checks ran
 * and the one recorded when the review seal was taken. Exclusion is by PATH. Nothing here establishes who changed an excluded
 * path, when, or that the change was authorised, and the text says so. It is a statement and decides nothing: the refusals
 * that stop a question from being asked are in the runner (`checkedDrift`, and the review-seal comparison beside it).
 *
 * THE LIST SHOWN CAN BE A PREVIEW (GKREC1-C2). The candidate's entries are capped where they are shown, to bound a paid prompt;
 * the digest is always over every entry. So the statement says whether the listing is complete, and only then claims a reader
 * can redo the arithmetic from the question alone.
 */
import type { CandidateEntry } from '@projectos/core';
import { candidateDigest } from './candidateIdentity.js';

/** What the runner recorded when the review seal was taken: see `reviewSeal` in the runner. */
export interface ReviewSeal {
  /** The digest the independent review recorded for the candidate it read. */
  readonly reviewedCandidateDigest: string;
  /** The digest of that same sealed candidate's entries outside the excluded paths. */
  readonly remainingDigest: string;
}

export interface CandidateReconciliation {
  readonly what: string;
  readonly doesNotEstablish: readonly string[];
  readonly manifest: { readonly complete: boolean; readonly listed: number; readonly total: number; readonly note?: string };
  readonly digestEncoding: string;
  readonly excluded: { readonly paths: readonly string[]; readonly basis: string };
  readonly remaining: { readonly pathCount: number; readonly digest: string };
  readonly checked: { readonly digest: string; readonly matches: boolean };
  readonly reviewed?:
    | { readonly established: true; readonly reviewedCandidateDigest: string; readonly sealedRemainingDigest: string; readonly matches: boolean; readonly how: string }
    | { readonly established: false; readonly why: string };
}

export function reconcileCandidate(input: {
  /** EVERY entry of the candidate this question names, not only the ones it lists. */
  readonly entries: readonly CandidateEntry[];
  /** How many of them the question lists under `candidate.entries`. */
  readonly listed: number;
  /** The exact paths excluded from the comparison. */
  readonly excludedPaths: ReadonlySet<string>;
  readonly checkedDigest: string;
  /** Whether this question carries an independent review at all. */
  readonly reviewInQuestion: boolean;
  /** The seal taken for that review immediately before this question, or null when none was taken. */
  readonly reviewSeal: ReviewSeal | null;
}): CandidateReconciliation {
  const excluded = input.entries.filter((e) => input.excludedPaths.has(e.path));
  const remaining = input.entries.filter((e) => !input.excludedPaths.has(e.path));
  const remainingDigest = candidateDigest(remaining);
  const complete = input.listed >= input.entries.length;
  const base: CandidateReconciliation = {
    what: complete
      ? 'Arithmetic on the entries of `candidate` above. Every entry is listed there, so it can be redone from this question: ' +
        'remove the paths under excluded.paths, encode what is left as digestEncoding says, and compare.'
      : 'Arithmetic on EVERY entry of `candidate`, which is more than the question lists (see manifest). It cannot be redone ' +
        'from this question alone; the digests below cover all entries, as candidate.digest does.',
    doesNotEstablish: [
      'who changed an excluded path, when, or that the change was authorised: exclusion is by exact path only',
      'that any check passed or that the review approved: equal digests mean the same bytes and nothing else (see currentFailure and independentReview)',
      'that HEAD is unchanged',
      'that the reviewer read the excluded paths as they are now',
      'any authority to commit, push or continue',
    ],
    manifest: complete
      ? { complete: true, listed: input.listed, total: input.entries.length }
      : {
          complete: false,
          listed: input.listed,
          total: input.entries.length,
          note: `${input.entries.length - input.listed} entr(ies) are not listed under candidate.entries; excluded.paths may name paths among them`,
        },
    digestEncoding: "'sha256:' + hex SHA-256 of the UTF-8 text JSON.stringify(entries.map(e => [e.path, e.state, e.blob, e.mode])), entries in the order listed",
    excluded: {
      paths: excluded.map((e) => e.path),
      basis:
        "Exact path membership in the runtime's list for this run: this session's evidence and reviewer records, the phase " +
        "record, the plan's current-state files, and the receipt paths of every owner gate this phase requires. The loop " +
        'writes to these paths during a run; this statement does not establish that the loop made the changes found there.',
    },
    remaining: { pathCount: remaining.length, digest: remainingDigest },
    checked: { digest: input.checkedDigest, matches: remainingDigest === input.checkedDigest },
  };
  if (!input.reviewInQuestion) return base;
  if (input.reviewSeal === null) {
    return {
      ...base,
      reviewed: {
        established: false,
        why: 'No review seal was taken for this question, so the independent review reported above is not related to this candidate here.',
      },
    };
  }
  return {
    ...base,
    reviewed: {
      established: true,
      reviewedCandidateDigest: input.reviewSeal.reviewedCandidateDigest,
      sealedRemainingDigest: input.reviewSeal.remainingDigest,
      matches: remainingDigest === input.reviewSeal.remainingDigest,
      how:
        'Immediately before this question the whole candidate, less only this session\'s evidence and reviewer records, had ' +
        'the digest the review recorded (reviewedCandidateDigest). The entries of that sealed candidate outside the runtime\'s excluded-path list (see excluded.basis) ' +
        'had sealedRemainingDigest. matches says whether remaining.digest is that digest. The excluded paths may have changed ' +
        'since the seal and are not compared.',
    },
  };
}
