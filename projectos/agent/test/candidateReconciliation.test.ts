/** RUN17-R1: the reconciliation a gate question states is arithmetic on the entries it lists, and it says so when it does not add up. */
import { describe, expect, it } from 'vitest';
import type { CandidateEntry } from '@projectos/core';
import { candidateDigest } from '../src/loop/candidateIdentity.js';
import { reviewedDigest } from '../src/loop/independentReview.js';
import { reconcileCandidate } from '../src/loop/candidateReconciliation.js';

const SESSION = 'PHASE-000000000000-aaaaaaaa';
const EVIDENCE = `.projectops/execution/${SESSION}.evidence.json`;
const REVIEWER = `.projectops/execution/${SESSION}.reviewer.json`;
const PHASE_RECORD = '.projectops/phases/PHASE.json';
const entry = (path: string, blob: string): CandidateEntry => ({ path, state: 'present', blob: blob.repeat(40).slice(0, 40), mode: '100644' });
const WORK = [entry('.projectops/execution/other.json', 'a'), entry('docs/note.md', 'b'), entry('src/x.ts', 'c')];
const ALL = [...WORK, entry(EVIDENCE, 'd'), entry(REVIEWER, 'e'), entry(PHASE_RECORD, 'f')].sort((a, b) => (a.path < b.path ? -1 : 1));
const LIFECYCLE = new Set([EVIDENCE, REVIEWER, PHASE_RECORD, '.projectops/gates/PHASE.commit.json']);

describe('RUN17-R1: reconcileCandidate', () => {
  it('names exactly the listed paths that are left out, and the digest of the rest is the checked digest', () => {
    const r = reconcileCandidate({ entries: ALL, lifecyclePaths: LIFECYCLE, checkedDigest: candidateDigest(WORK), sessionId: SESSION });
    expect(r.checked.leftOut.slice().sort()).toEqual([EVIDENCE, REVIEWER, PHASE_RECORD].sort());
    expect(r.checked).toMatchObject({ remainingPathCount: 3, remainingDigest: candidateDigest(WORK), matchesCheckedCandidate: true });
    expect(r.reviewed).toBeUndefined();
  });

  it('a lifecycle path that is not in the candidate is not claimed as left out', () => {
    const r = reconcileCandidate({ entries: ALL, lifecyclePaths: LIFECYCLE, checkedDigest: candidateDigest(WORK), sessionId: SESSION });
    expect(r.checked.leftOut).not.toContain('.projectops/gates/PHASE.commit.json');
  });

  it('says no when the rest is not what was checked: one changed byte, one extra file, one missing file', () => {
    const changed = ALL.map((e) => (e.path === 'src/x.ts' ? entry('src/x.ts', '9') : e));
    const extra = [...ALL, entry('src/y.ts', '7')];
    const missing = ALL.filter((e) => e.path !== 'docs/note.md');
    for (const entries of [changed, extra, missing]) {
      const r = reconcileCandidate({ entries, lifecyclePaths: LIFECYCLE, checkedDigest: candidateDigest(WORK), sessionId: SESSION });
      expect(r.checked.matchesCheckedCandidate).toBe(false);
      expect(r.checked.remainingDigest).not.toBe(candidateDigest(WORK));
    }
  });

  it('a file elsewhere under .projectops/ is compared, not left out', () => {
    const r = reconcileCandidate({ entries: ALL, lifecyclePaths: LIFECYCLE, checkedDigest: candidateDigest(WORK), sessionId: SESSION });
    expect(r.checked.leftOut).not.toContain('.projectops/execution/other.json');
  });

  it('with a review, leaves out only this session\'s two records and compares against the digest the review recorded', () => {
    const reviewedOn = reviewedDigest(ALL, SESSION);
    const r = reconcileCandidate({ entries: ALL, lifecyclePaths: LIFECYCLE, checkedDigest: candidateDigest(WORK), sessionId: SESSION, reviewedCandidateDigest: reviewedOn });
    expect(r.reviewed?.leftOut.slice().sort()).toEqual([EVIDENCE, REVIEWER].sort());
    expect(r.reviewed).toMatchObject({ remainingPathCount: 4, remainingDigest: reviewedOn, reviewedCandidateDigest: reviewedOn, matchesReviewedCandidate: true });
    // The phase record is part of what the review covered, though it is left out of the checked candidate.
    expect(r.reviewed?.leftOut).not.toContain(PHASE_RECORD);
  });

  it('says no when the review recorded another candidate', () => {
    const other = reviewedDigest(ALL.map((e) => (e.path === 'src/x.ts' ? entry('src/x.ts', '9') : e)), SESSION);
    const r = reconcileCandidate({ entries: ALL, lifecyclePaths: LIFECYCLE, checkedDigest: candidateDigest(WORK), sessionId: SESSION, reviewedCandidateDigest: other });
    expect(r.reviewed).toMatchObject({ reviewedCandidateDigest: other, matchesReviewedCandidate: false });
  });

  it('no review digest, or an empty one, states nothing about a review', () => {
    for (const d of [null, undefined, '']) {
      expect(reconcileCandidate({ entries: ALL, lifecyclePaths: LIFECYCLE, checkedDigest: candidateDigest(WORK), sessionId: SESSION, reviewedCandidateDigest: d }).reviewed).toBeUndefined();
    }
  });
});
