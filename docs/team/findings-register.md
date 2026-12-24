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

## Reviewer-answer integrity (T2)

No finding yet. The critic pass is recorded here when it returns.

## Review-only entry (T3)

Not started.
