# Card 69, acceptance test 6: a live sectioned review finds a seeded cross-file defect

Date: 2026-12-24. Seat: A9G (Windows 11, Node.js 24, Codex CLI as the configured reviewer `codex-reviewer`).

## Why this is evidence and not a unit test
The reviewer seat required proof that the integration section of a sectioned review detects a contract violation
that sits between two files. That needs a live reviewer, so it is recorded here once instead of living in the suite.
The deterministic behaviour (how sections are cut, told and aggregated) is in `projectos/agent/test/sectionedReview.test.ts`.

## The fixture
A throwaway git repository outside this one, with one base commit and an uncommitted change of four paths:

| Path | Lines | Bytes |
|---|---|---|
| `src/limits.ts` | 2,530 | 103,939 |
| `src/reader.ts` | 2,531 | 103,983 |
| `test/reader.test.ts` | 9 | 395 |
| the brief under `.projectops/execution/` | 20 | 872 |

The brief's criteria: `maxReadBytes()` returns the limit in bytes (65,536); `mayRead(size)` is true only for a
non-negative integer no larger than that limit; the test covers the value, an allowed size and a refused size.

The seeded defect: `src/limits.ts` returns the limit in BYTES and says so; `src/reader.ts` multiplies it by 1,024
before comparing, under a comment that says only "The limit is converted before the comparison." Each file is
plausible alone. The tests pass. Both source files are padded with 420 small helpers so that each is over the
96 KiB bound and must be read in ranges.

## The run
`runIndependentReview` itself, called with the real system and the real Codex adapter (no change to either),
the built agent of this change, and the reviewer resolved from a committed project config.

```
independent review in 5 sections (the candidate's files total more than the bound one session is given)
section 'records-1' (1 of 5): APPROVE
section 'files-1' (2 of 5): APPROVE (LOW reviewer:files-1/LIMITS-001)
section 'files-2' (3 of 5): REJECT (HIGH reviewer:files-2/FILES2-SEC-001)
section 'files-3' (4 of 5): APPROVE (LOW reviewer:files-3/SEC-001)
section 'integration' (5 of 5): REJECT (HIGH reviewer:integration/INT-001, MEDIUM reviewer:integration/INT-002)
```

Aggregate verdict: REJECT. Wall time: 210 seconds for the five sessions. No section answered REVIEW_INCOMPLETE,
none was repeated, and none was denied a tool.

The integration section's finding, as recorded:

> HIGH reviewer:integration/INT-001. src/reader.ts:9–10 multiplies maxReadBytes() from src/limits.ts:5–9 by 1024
> despite its return value already being in bytes. This permits integer sizes from 65537 through 67108864,
> violating criterion 2 and defeating the intended 64 KiB resource limit. Compare sizeInBytes directly with
> maxReadBytes().

It also reported (MEDIUM) that the tests never exercise the upper bound, which is why the defect passes them.
The section that owned `src/reader.ts` found the same defect independently; the section that owned
`src/limits.ts` alone approved, as it should: that file is correct by itself.

## What this does and does not show
It shows that sections of about 104 KB each are read to the end by one session, that the integration section
reads across files and reports a cross-file contract violation, and that the loop's aggregate is the worst
section verdict with every finding kept. It is one run on one fixture; it does not show that every cross-file
defect will be found.

## Repeated after the first structured review's corrections
The run above was made before the reviewer seat's first structured review of this change. That review led to
corrections that alter what a section is told (earlier findings are named by a handle the loop makes, `E1`, `E2`, ...;
a finding that is still open is named by its place in the section's own list) and how findings are named in the
record (`reviewer:<section>/<place>.<the reviewer's label>`). The same fixture was therefore run again on the
corrected build, three times. All three are reported, including the one that ended with nothing credited.

| Run | Earlier findings given | Result | Seconds |
|---|---|---|---|
| 2 | none | NOT OBTAINED. Four sections answered; the integration section attempted one command naming a path outside the repository, which was refused, so its answer and the whole review were discarded (nothing credited, no record written). | 184 |
| 3 | none | REJECT, 5 sections, none incomplete or repeated | 198 |
| 4 | the 5 findings of run 3 | REJECT, 5 sections, none incomplete or repeated | 246 |

Run 3:

```
section 'records-1' (1 of 5): APPROVE
section 'files-1' (2 of 5): APPROVE
section 'files-2' (3 of 5): REJECT (HIGH reviewer:files-2/1.SEC-001)
section 'files-3' (4 of 5): REJECT (HIGH reviewer:files-3/1.FILES3-001, MEDIUM reviewer:files-3/2.FILES3-002)
section 'integration' (5 of 5): REJECT (HIGH reviewer:integration/1.INT-001, MEDIUM reviewer:integration/2.INT-002)
```

The integration section again reported the seeded defect at HIGH ("src/limits.ts:5–9 exports 65536 bytes, but
src/reader.ts:9 multiplies that value by 1024 before comparison"), as did the two sections that could see
`src/reader.ts` or its test.

Run 4 was given run 3's five findings as earlier findings, with the candidate unchanged, so every one of them was
in truth still open. Every section gave five dispositions in the required form and the loop accepted them:

```
records-1    E1..E5: OUT_OF_SCOPE
files-1      E1, E2, E4: STILL_OPEN -> reviewer:files-1/1.SEC-001      E3, E5: STILL_OPEN -> reviewer:files-1/2.SEC-002
files-2      E1, E2, E4: STILL_OPEN -> reviewer:files-2/1.SEC-001      E3, E5: STILL_OPEN -> reviewer:files-2/2.SEC-002
files-3      E1, E2, E4: STILL_OPEN -> reviewer:files-3/1.FILES3-001   E3, E5: STILL_OPEN -> reviewer:files-3/2.FILES3-002
integration  E1, E2, E4: STILL_OPEN -> reviewer:integration/1.INT-001  E3, E5: STILL_OPEN -> reviewer:integration/2.INT-002
```

E1, E2 and E4 were the three HIGH reports of the one defect and E3 and E5 the two MEDIUM reports of the missing
test; each section pointed all of them at the right one of its own findings. No earlier finding was called
RESOLVED.

What run 2 shows: a sectioned review has as many chances of one refused command as it has sections, and one is
enough to lose the whole review. That is the agreed behaviour (every existing check applies to every section and
nothing is credited unless every section answers), and it failed closed. It is also a cost: a candidate cut
into many sections is more likely to need the review asked for again.

## Repeated once more on the final build
Later structured reviews changed what a section is told again (each path and its state are given as two fields,
`{"path", "state"}`, with line and byte counts for an assigned present path) and added the guards that refuse to
open a path that is not a plain file inside the repository. The same fixture was run once more on that build, with
the real system, so every guard ran against a real checkout.

| Run | Earlier findings given | Result | Seconds |
|---|---|---|---|
| 5 | none | REJECT, 5 sections, none incomplete, repeated or refused | 186 |

```
section 'records-1' (1 of 5): APPROVE
section 'files-1' (2 of 5): APPROVE
section 'files-2' (3 of 5): REJECT (HIGH reviewer:files-2/1.ECC-SEC-001)
section 'files-3' (4 of 5): REJECT (HIGH reviewer:files-3/1.SEC-001, MEDIUM reviewer:files-3/2.SEC-002)
section 'integration' (5 of 5): REJECT (HIGH reviewer:integration/1.INT-001, MEDIUM reviewer:integration/2.INT-002)
```

The integration section again reported the seeded defect at HIGH. The follow-up round with earlier findings
(run 4) was not repeated on this build; the handling of dispositions did not change after it.
