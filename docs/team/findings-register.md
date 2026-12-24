# Findings register

The one route for review feedback (blueprint §5.2, point 6). A finding is recorded here once and its row is updated; it is not raised again in another form.

**A finding blocks** only when it names the agreed invariant or contract rule it breaks, the in-scope actor and precondition, the concrete disk or Git state, the wrong outcome, and a failing reproduction. Anything else is a follow-up with an owner. Classification is cross-checked by a seat other than the author.

**Columns.** Severity: CRITICAL, HIGH, MEDIUM, LOW. Status: `open`, `fixed, awaiting verification`, `verified closed`, `follow-up`, `withdrawn`.

## Card 69 stage 1 (T1) — closed

27 findings over 13 serial rounds before this register existed; each is listed with its correction in the review brief summarised in the pull request and on issue #14. 26 were corrected and verified, 1 was withdrawn by the reviewer as out of scope. None is open. The follow-ups from the joint triage:

| Id | Severity | Rule or invariant | Evidence | Impact | Owner | Proposed fix | Status |
|---|---|---|---|---|---|---|---|
| T1-F1 | MEDIUM | inherited, outside the contract (A) | Codex consult, point A | A seal may not match the credited review's representation | Claude | Task F1 | follow-up |
| T1-F2 | HIGH | inherited, outside the contract (C) | Codex consult, point C | A withheld reply is asked again; a second answer could replace a hidden rejection | Claude | Task T2 (PR #67) | verified closed |
| T1-F3 | HIGH | inherited, outside the contract (D) | Codex consult, point D | Only the last message is read; duplicate property names accepted in one-session answers | Claude | Task T2 (PR #67) | verified closed |
| T1-F4 | MEDIUM | inherited, outside the contract (F) | Codex round 11, withdrawn there | Git's own reads follow linked tracked files; renames and odd names | Claude | Task F2 | follow-up |
| T1-F5 | LOW | coverage, acceptance tests 1, 3 and 4 | Gemini coverage audit | Four behaviours not pinned by a test that fails without them | Claude | Task F3 | follow-up |
| T1-F6 | LOW | none (operational) | Codex joint session | Long sectioned reviews and large gatekeeper summaries | Gemini | Task F4 | follow-up |

## Reviewer-answer integrity (T2) — approved

One critic pass on fingerprint `53c780f8d5cb9e68` (Codex: BLOCKED, 1 blocking and 1 follow-up; Gemini: APPROVE, 3 follow-ups). One fix batch. One delta verification on fingerprint `6ad8ab2a7c540303` (Codex: APPROVE, all five verified closed). Review cycles failed: 0 of the 2 the loop breaker allows.

| Id | Severity | Rule or invariant | Evidence | Impact | Owner | Fix | Status |
|---|---|---|---|---|---|---|---|
| T2-C01 | HIGH | invariants 4 and 6 | A run that timed out having said nothing, after a command printed the dispatch's marker: the raw stream was handed on and the marker in it ended the one legitimate repeat | A review that never answered was not asked again | Claude | Whole command items are left out of a timeout's stream; lines cut short and the error stream are kept | verified closed |
| T2-C02 | LOW | invariant 6, test evidence | The silence test did not assert that the repeat had a fresh nonce | A claim in a test name that the test did not check | Claude | The fixture gives the repeat its own nonce and both routes assert it | verified closed |
| G-01 | LOW | none (adapter boundary) | A non-zero exit after a withheld message handed the raw stream on | The loop discarded it unread, so no wrong outcome; closed for safety | Claude | The adapter's refusal comes before the exit code is looked at | verified closed |
| G-02 | LOW | invariant 6, test evidence | Same gap as T2-C02, found independently | as T2-C02 | Claude | as T2-C02 | verified closed |
| G-03 | LOW | invariant 6, coverage | The one-denial repeat was tested only with a fake adapter | Coverage gap | Claude | A test with the real adapter on both routes | verified closed |

**Known cost, accepted in the contract:** a false alarm of the credential heuristic on any reviewer message, a progress note included, now ends that review with no repeat. In a sectioned review that loses the whole review.

## Review-only entry (T3) — approved

One critic pass on fingerprint `739e48e1a8979f40` (Codex: BLOCKED, 4 blocking and 3 follow-ups; Gemini: APPROVE, 7 non-blocking). One joint triage: all four of Codex's findings accepted as blocking. One fix batch. One delta verification on fingerprint `f78f3e81b58d3e74` (Codex: APPROVE, all four verified closed, no regression). Review cycles failed: 0 of the 2 the loop breaker allows.

| Id | Severity | Rule or invariant | Evidence | Impact | Owner | Fix | Status |
|---|---|---|---|---|---|---|---|
| T3-C1 | CRITICAL | invariants 2 and 6 | Source changed during section 1 with a rejecting gatekeeper: the pass published a request pairing the recorded checks with the changed bytes, and a later pass accepted it | Checks credited to bytes they never ran on | Claude | A review-only pass publishes a question only when the candidate captured into the gate evidence is exactly the one the recorded checks passed for; otherwise nothing is published and the run stops | verified closed |
| T3-C2 | HIGH | invariants 2 and 3 | A change written between the last review comparison and the gate evidence capture | As T3-C1, through a narrower window | Claude | The comparison is of the captured entries themselves, immediately before the question is published | verified closed |
| T3-C3 | HIGH | invariant 6 | The request's outer stop code is not under the request digest and could be rewritten | A request that was not an outstanding review could be entered | Claude | The stop code inside the digest-bound evidence must also be REVIEW_OUTSTANDING | verified closed |
| T3-C4 | HIGH | invariant 4 | The earlier reviewer record removed after the candidate was named | A single-session approval with no disposition of the earlier findings | Claude | Refused when the request recorded a reviewer record and none can be read; the candidate is named again after every record is read | verified closed |
| T3-G01 | MEDIUM | invariant 2 | The expected check list left out the phase's own copy of a granted validator | A recorded check set missing that check would have grounded | Claude | The phase copy checks are part of the expected set | verified closed |
| T3-G02 | LOW | invariant 6 | Records beginning with a byte order mark were refused though the gate reads them | A valid request refused | Claude | Records are read past the mark, as the gate does | verified closed |
| T3-G03 | LOW | invariant 1, coverage | No test that a pass selects no workforce | Coverage gap | Claude | Test added; the owner-gate receipt and a positive command-line wiring test are task F7 | verified closed in part; rest follow-up |
| T3-G04 | LOW | coverage | Refusal branches of the grounding step without a test | Coverage gap | Claude | 14 refusal tests added; the remaining branches are task F7 | verified closed in part; rest follow-up |
| T3-G05 | LOW | coverage | The test fixture builds its records by hand | A fixture could drift from what the loop writes | Claude | Task F7 | follow-up |
| T3-G06 | LOW | contract wording (A7) | The paper's description of when a pass comes round again was wrong | Documentation only | Claude | Wording corrected; a guard on a retry decision was not added because that decision cannot be reached, and a test shows it | verified closed |
| T3-G07 | HIGH | invariant 4 | Same gap as T3-C4, found independently | as T3-C4 | Claude | as T3-C4 | verified closed |
| T3-F2 | MEDIUM | none (limit, fails closed) | Gate evidence lists at most 200 paths, so a larger candidate cannot be entered | Review-only entry unavailable for large candidates | Claude | Task F8 | follow-up |
| T3-F6 | HIGH | outside the contract (non-goal) | An ordinary run whose source drifts between its checks and its gate still records the drifted bytes | The base case of T3-C1 for ordinary runs | Claude | Task F6 | follow-up |
| T3-F9 | LOW | none (wording) | The `NO_SESSION_NAMED` message mentions only `--resume` | Misleading hint | Claude | Task F7 | follow-up |
| T3-F10 | LOW | invariant 4, scope | Dispositions are required of a single-session review only on a review-only pass | Ordinary corrected runs keep the older rule | Claude | Task F7 | follow-up |

**Mutation check:** 50 of 52 single-line mutations of the new code were killed by the tests; the 2 survivors are a pair that cover each other and are killed when applied together.
