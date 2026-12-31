/**
 * REVIEW EVIDENCE (a record for humans, outside the checkout).
 *
 * Every review pass, normal and review-only, leaves one write-once record of what the reviewer produced before
 * the pass ended: the refused commands as the adapter screened them, the denials counted, the verdict and findings of every
 * section that finished, and, when the review was not obtained, the problems and the discarded section. It is written once,
 * after the review returns, from data the review returned in memory.
 *
 * What this never does (the invariants, each with a test):
 *   - NOTHING IN THE LOOP READS IT BACK. No section reuse, no credit, no verdict, no retry, no closure input. It is evidence
 *     for a person, and the only code that touches the folder is the writer here.
 *   - IT IS NEVER THE REVIEW. Its snapshot of a verdict is marked `authority: 'evidence-only'`; the loop's own record is the
 *     only thing a review is credited with.
 *   - A WRITE THAT FAILS CHANGES NOTHING. It never throws, and its only effect is the one log line it returns.
 *   - NOTHING IS OVERWRITTEN. The file is created exclusively; a name that is already taken is left as it is.
 *   - NO LINK IS FOLLOWED. The folder and its parent must be real folders (or absent) and the file must not exist; a link
 *     anywhere on the way is refused.
 *   - IT LIVES OUTSIDE THE CHECKOUT, in ProjectOS's state folder, so it is not part of the candidate under review.
 */
import type { System } from '../system.js';
import { usableSeatStateDir } from './reviewerSeats.js';

export const REVIEW_EVIDENCE_SCHEMA = '1';

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/;

/** A finding as the loop holds it in memory: the fields a person reads to judge a rejection. */
export interface EvidenceFinding {
  readonly id: string;
  readonly severity: string;
  readonly category: string;
  readonly summary: string;
}

/** A section that finished with a verdict, as the loop holds it. `source` says whether this pass obtained it or kept it from an earlier pass. */
export interface EvidenceSection {
  readonly key: string;
  readonly kind: string;
  readonly paths: readonly { readonly path: string; readonly state: string; readonly bytes: number; readonly lines: number }[];
  readonly verdict: string;
  readonly source: 'live' | 'kept';
  readonly reviewsPerformed: readonly string[];
  readonly findings: readonly EvidenceFinding[];
}

/**
 * What one review pass returns for the evidence record. Plain data. `authority` is fixed: this is never a review result, and
 * nothing that reads a review result reads this.
 */
export interface ReviewEvidenceData {
  readonly authority: 'evidence-only';
  readonly sessionId: string;
  readonly outcome: 'obtained' | 'not-obtained';
  /** The problems the review ended with (empty when it was obtained). The discarded section, if any, is named in them. */
  readonly problems: readonly string[];
  /** Per denied attempt: how many denials the reviewer reported and the names of the tools, as the loop shows them. */
  readonly denials: readonly { readonly count: number; readonly denied: readonly string[] }[];
  /** The refused commands, as the adapter screened them (`refusedCommandDiagnostic`), with the adapter's cap. */
  readonly refusedCommands: readonly { readonly rule: string; readonly command: string }[];
  readonly sections: readonly EvidenceSection[];
}

/** The folder of one session's evidence, and the file of one pass in it. Null when a name is not safe for a file name. */
export function reviewEvidenceFolder(stateDir: string, sessionId: string): string | null {
  return SAFE_NAME.test(sessionId) ? `${stateDir}/review-evidence/${sessionId}` : null;
}

/**
 * Write one pass's evidence, once. Returns the ONE line for the run log: where it went, or why it did not. Never throws, and
 * the caller's outcome never depends on it.
 *
 * `stateDir` is the trusted state folder (`reviewStateDirOf(contextStateDir)`); null means none is configured. `key` names
 * the pass's file and is unique per pass; a name that is already taken is refused, never replaced.
 */
export function writeReviewEvidence(
  sys: System,
  root: string,
  stateDir: string | null | undefined,
  sessionId: string,
  key: string,
  data: ReviewEvidenceData,
  recordedAt: string,
): string {
  if (stateDir === null || stateDir === undefined) return '  review evidence not written: no state folder is configured for this run';
  const base = usableSeatStateDir(root, stateDir);
  if (base === null) return '  review evidence not written: the state folder is not usable outside the checkout';
  const folder = reviewEvidenceFolder(base, sessionId);
  if (folder === null || !SAFE_NAME.test(key)) return '  review evidence not written: its names do not make safe file names';
  const path = `${folder}/${key}.json`;
  const refuse = (why: string): string => `  review evidence not written: ${why}`;
  try {
    // Without the link check the write could land anywhere a link points. A system that cannot make the check gets no write.
    if (sys.statWithin === undefined) return refuse('this system cannot check that the place is plain, so nothing is written');
    const evidenceDir = `${base}/review-evidence`;
    for (const place of [evidenceDir, folder]) {
      const kind = sys.statWithin(base, place).kind;
      if (kind !== 'dir' && kind !== 'nothing') return refuse('a folder on the way is not a plain folder (a link, a file, or unreadable)');
    }
    if (sys.statWithin(base, path).kind !== 'nothing') return refuse('a record of that name is already there; it is not replaced');
    const text = `${JSON.stringify({ schemaVersion: REVIEW_EVIDENCE_SCHEMA, recordedAt, ...data }, null, 1)}\n`;
    // Exclusive: the file system decides, and a name taken between the check and the create is left exactly as it is.
    if (sys.createExclusiveChecked !== undefined) {
      const made = sys.createExclusiveChecked(path, text);
      if (made === 'exists') return refuse('a record of that name is already there; it is not replaced');
      if (made === 'partial') {
        sys.removeFile(path);
        return refuse('the record could not be completed and was removed');
      }
      if (made !== 'created') return refuse('the record could not be created');
    } else if (!sys.createExclusive(path, text)) {
      return refuse('the record could not be created (a file of that name may already be there)');
    }
    return `  review evidence written to ${folder}`;
  } catch {
    return refuse('the record could not be written');
  }
}
