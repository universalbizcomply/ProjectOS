# Findings register

The one route for review feedback (blueprint §5.2, point 6). A finding is recorded here once and its row is updated; it is not raised again in another form.

**A finding blocks** only when it names the agreed invariant or contract rule it breaks, the in-scope actor and precondition, the concrete disk or Git state, the wrong outcome, and a failing reproduction. Anything else is a follow-up with an owner. Classification is cross-checked by a seat other than the author.

**Columns.** Severity: CRITICAL, HIGH, MEDIUM, LOW. Status: `open`, `fixed, awaiting verification`, `verified closed`, `follow-up`, `withdrawn`.

## Card 69 stage 1 (T1) — closed

27 findings over 13 serial rounds before this register existed; each is listed with its correction in the review brief summarised in the pull request and on issue #14. 26 were corrected and verified, 1 was withdrawn by the reviewer as out of scope. None is open. The follow-ups from the joint triage:

| Id | Severity | Rule or invariant | Evidence | Impact | Owner | Proposed fix | Status |
|---|---|---|---|---|---|---|---|
| T1-F1 | MEDIUM | inherited, outside the contract (A) | Codex consult, point A | A seal may not match the credited review's representation | Claude | Task F1 | follow-up |
| T1-F2 | HIGH | inherited, outside the contract (C) | Codex consult, point C | A withheld reply is asked again; a second answer could replace a hidden rejection | Claude | Task T2 | follow-up, in flight |
| T1-F3 | HIGH | inherited, outside the contract (D) | Codex consult, point D | Only the last message is read; duplicate property names accepted in one-session answers | Claude | Task T2 | follow-up, in flight |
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

## Review-only entry (T3)

Not started.
