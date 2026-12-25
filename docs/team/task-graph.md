# Task graph

The durable list of work in flight, kept by the project leader (blueprint §5.2, point 5). One row per task. A task is not started until its contract is recorded on issue #14. Status is one of: `planned`, `in flight`, `in review`, `blocked`, `done`.

Last reconciled: 24 Dec 2026, against main at `9043b13d` and issue #14 up to comment `8031757671`.

## Demo path (pilot-ready running slice)

| Id | Task | Contract | Depends on | Writer and worktree | Critic | Status |
|---|---|---|---|---|---|---|
| T1 | Sectioned independent review for large candidates (Card 69 stage 1) | #14 `8031225631` | none | Claude, `a9g/sectioned-review` | Codex, Gemini | done (PR #65) |
| T2 | Reviewer-answer integrity: a withheld or replaced answer is final; unique property names (inherited weaknesses C and D) | #14 `8031403094`, phase 1 | T1 | Claude, `a9g/reviewer-answer-integrity` | Codex (security, code), Gemini (coverage) | done (PR #67) |
| T3 | Review-only entry: review an existing session's candidate without dispatching the worker | #14 `8031403094`, phase 2 | T1 | Claude, `a9g/review-only-entry` | Codex (security, code), Gemini (coverage) | done (PR #68) |
| T4 | Bounded review-completion proposal to the gatekeeper and the owner | gatekeeper decision on run 13 | T2, T3 | Claude | Ronnie | done (#14 `8034203077`; Cards 78 and 80; gatekeeper authorisation #14 `8050914227`) |
| T5 | Review-only pass on run 13's unchanged candidate; fresh gatekeeper decision | T4 authorised by ChatGPT and Murad | T4 | runner | ChatGPT (gatekeeper) | run once: review not obtained (8 of 9 sections answered, the ninth voided by a path rule, so nothing was credited; #14 `8051704173`). A new pass waits for T7, a fresh gatekeeper decision and Murad's card |
| T7 | Kept sections: a review-only pass keeps each completed section outside the checkout, bound to the exact candidate, so a later pass of the same candidate asks only for what is missing; a refused reviewer command leaves a bounded local note | #14 `8051852046` (contract 4) | T3 | Claude, `a9g/kept-sections` | Codex (security, code), Gemini (coverage) | in review: loop breaker applied after two failed cycles, both seats chose a documented residual risk; merge card with Murad |
| T6 | Closure, backup check, decision inbox, report | owner | T5, T7 | Murad decides | none | planned |

## Follow-ups (not on the demo path)

These came out of triage and do not block a phase. Each is in [findings-register.md](findings-register.md).

| Id | Task | Owner | Status |
|---|---|---|---|
| F1 | A: seal consistency and credit representation | Claude; Codex verifies | planned |
| F2 | F: Git enumeration, renames, odd names, Git's own reads of linked files | Claude; Gemini coverage; Codex verifies | planned |
| F3 | Test hardening for Card 69 (four coverage gaps) | Claude; Codex | planned |
| F4 | Aggregate duration of sectioned reviews and large gatekeeper summaries | Gemini; Claude | planned |
| F5 | Candidate snapshots (Card 69 stage 2) | Claude | planned |
| F6 | Persist the checked candidate's digest in session evidence, and hold an ordinary run's gate request to it (the base case of T3-C1) | Claude; Codex verifies | in progress (contract 3, #14 `8051118896`, with F7 and F8; parked behind T7) |
| F7 | Test hardening for review-only entry (owner-gate receipt, positive command-line wiring, remaining refusal branches, fixture fidelity), the `NO_SESSION_NAMED` wording, and dispositions for single-session reviews of ordinary runs | Claude; Gemini coverage | planned |
| F8 | Review-only entry for candidates of more than 200 paths (fails closed today) | Claude | planned |
| F9 | Physical containment of the kept-sections folder: decide by the identity of a location (volume and file id of each existing ancestor), not by its name (C4-R1) | Claude; Codex verifies | planned |
| F10 | An authorised recovery route for kept sections: a mark left by a pass that died, a record left half written, and a session whose every section calls the same earlier finding out of scope (C4-F02) | Claude | planned |
| F11 | Kept sections, smaller items: a section that answers without a requested review is kept (C4-F01); bind a reviewer configuration revision if it becomes part of authorisation (C4-F04); tests that vary each binding field through the review itself and the remaining read branches (Gemini F-01, F-02, F-05); say apart a held mark from a folder that cannot be written | Claude; Gemini coverage | planned |
