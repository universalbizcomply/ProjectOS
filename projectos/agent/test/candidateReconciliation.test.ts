/** RUN17-R1: the reconciliation a gate question states is arithmetic on the entries it lists, and it says so when it does not add up. */
import { describe, expect, it } from 'vitest';
import type { CandidateEntry } from '@projectos/core';
import { candidateDigest } from '../src/loop/candidateIdentity.js';
import { reconcileCandidate, type ReviewSeal } from '../src/loop/candidateReconciliation.js';

const SESSION = 'PHASE-000000000000-aaaaaaaa';
const EVIDENCE = `.projectops/execution/${SESSION}.evidence.json`;
const REVIEWER = `.projectops/execution/${SESSION}.reviewer.json`;
const PHASE_RECORD = '.projectops/phases/PHASE.json';
const entry = (path: string, blob: string): CandidateEntry => ({ path, state: 'present', blob: blob.repeat(40).slice(0, 40), mode: '100644' });
const WORK = [entry('.projectops/execution/other.json', 'a'), entry('docs/note.md', 'b'), entry('src/x.ts', 'c')];
const ALL = [...WORK, entry(EVIDENCE, 'd'), entry(REVIEWER, 'e'), entry(PHASE_RECORD, 'f')].sort((a, b) => (a.path < b.path ? -1 : 1));
const LIFECYCLE = new Set([EVIDENCE, REVIEWER, PHASE_RECORD, '.projectops/gates/PHASE.commit.json']);

const CHECKED = candidateDigest(WORK);
const ask = (over: Partial<Parameters<typeof reconcileCandidate>[0]> = {}) =>
  reconcileCandidate({ entries: ALL, listed: ALL.length, excludedPaths: LIFECYCLE, checkedDigest: CHECKED, reviewInQuestion: false, reviewSeal: null, ...over });
const SEAL: ReviewSeal = { reviewedCandidateDigest: `sha256:${'1'.repeat(64)}`, remainingDigest: CHECKED };

describe('RUN17-R1: reconcileCandidate', () => {
  it('names exactly the listed paths that are excluded, and the digest of the rest is the checked digest', () => {
    const r = ask();
    expect(r.excluded.paths.slice().sort()).toEqual([EVIDENCE, REVIEWER, PHASE_RECORD].sort());
    expect(r.remaining).toEqual({ pathCount: 3, digest: CHECKED });
    expect(r.checked).toEqual({ digest: CHECKED, matches: true });
    expect(r.manifest).toEqual({ complete: true, listed: ALL.length, total: ALL.length });
    expect(r.reviewed).toBeUndefined();
  });

  it('an excluded path that is not in the candidate is not claimed, and a file elsewhere under .projectops/ is compared', () => {
    const r = ask();
    expect(r.excluded.paths).not.toContain('.projectops/gates/PHASE.commit.json');
    expect(r.excluded.paths).not.toContain('.projectops/execution/other.json');
  });

  it('says no when the rest is not what was checked: one changed byte, one extra file, one missing file', () => {
    const changed = ALL.map((e) => (e.path === 'src/x.ts' ? entry('src/x.ts', '9') : e));
    const extra = [...ALL, entry('src/y.ts', '7')];
    const missing = ALL.filter((e) => e.path !== 'docs/note.md');
    for (const entries of [changed, extra, missing]) {
      const r = ask({ entries, listed: entries.length });
      expect(r.checked.matches).toBe(false);
      expect(r.remaining.digest).not.toBe(CHECKED);
    }
  });

  it('states the encoding a reader needs, and it is the one the digests are made with', () => {
    const r = ask();
    expect(r.digestEncoding).toContain('JSON.stringify(entries.map(e => [e.path, e.state, e.blob, e.mode]))');
    expect(r.remaining.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('claims no more than arithmetic: it says what it does not establish, and nothing about who wrote an excluded path', () => {
    const r = ask({ reviewInQuestion: true, reviewSeal: SEAL });
    expect(r.doesNotEstablish.join(' ')).toContain('who changed an excluded path');
    expect(r.doesNotEstablish.join(' ')).toContain('any authority to commit, push or continue');
    expect(r.doesNotEstablish.join(' ')).toContain('that any check passed or that the review approved');
    expect(r.excluded.basis).toContain('does not establish that the loop made the changes');
    expect(JSON.stringify(r)).not.toMatch(/the loop wrote|authorised governance|only the loop/i);
  });

  it('a question that lists fewer entries than the candidate has says so and does not say it can be redone from the question', () => {
    const many = [...ALL, ...Array.from({ length: 250 }, (_, n) => entry(`src/many/${String(n).padStart(3, '0')}.ts`, '5'))];
    const full = ask({ entries: many, listed: many.length, checkedDigest: candidateDigest(many.filter((e) => !LIFECYCLE.has(e.path))) });
    expect(full.manifest.complete).toBe(true);
    expect(full.what).toContain('can be redone from this question');
    const cut = ask({ entries: many, listed: 200, checkedDigest: candidateDigest(many.filter((e) => !LIFECYCLE.has(e.path))) });
    expect(cut.manifest).toMatchObject({ complete: false, listed: 200, total: many.length });
    expect(cut.manifest.note).toContain(`${many.length - 200} entr`);
    expect(cut.what).toContain('cannot be redone');
    expect(cut.what).not.toContain('can be redone from this question');
    // The arithmetic itself is still over every entry.
    expect(cut.remaining.pathCount).toBe(many.length - 3);
    expect(cut.checked.matches).toBe(true);
  });

  it('no review in the question: nothing is said about one, seal or no seal', () => {
    expect(ask({ reviewInQuestion: false, reviewSeal: SEAL }).reviewed).toBeUndefined();
  });

  it('a review in the question and no seal: says the relation is NOT established, and why; never a match', () => {
    const r = ask({ reviewInQuestion: true, reviewSeal: null });
    expect(r.reviewed).toEqual({ established: false, why: expect.stringContaining('No review seal was taken') });
  });

  it('a review and its seal: reports the digest the reviewer recorded and compares the seal with what this question carries', () => {
    const r = ask({ reviewInQuestion: true, reviewSeal: SEAL });
    expect(r.reviewed).toMatchObject({ established: true, reviewedCandidateDigest: SEAL.reviewedCandidateDigest, sealedRemainingDigest: CHECKED, matches: true });
  });

  it('a seal of other bytes is reported as not matching', () => {
    const other = candidateDigest(WORK.map((e) => (e.path === 'src/x.ts' ? entry('src/x.ts', '9') : e)));
    const r = ask({ reviewInQuestion: true, reviewSeal: { ...SEAL, remainingDigest: other } });
    expect(r.reviewed).toMatchObject({ established: true, sealedRemainingDigest: other, matches: false });
  });
});
