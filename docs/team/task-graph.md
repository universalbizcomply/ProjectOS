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
| T7 | Kept sections: a review-only pass keeps each completed section outside the checkout, bound to the exact candidate, so a later pass of the same candidate asks only for what is missing; a refused reviewer command leaves a bounded local note | #14 `8051852046` (contract 4) | T3 | Claude, `a9g/kept-sections` | Codex (security, code), Gemini (coverage) | done (PR #69; residual risk C4-R1 accepted, Card 81) |
| T6 | Closure, backup check, decision inbox, report | owner | T5, T7 | Murad decides | none | planned |

## Follow-ups (not on the demo path)

These came out of triage and do not block a phase. Each is in [findings-register.md](findings-register.md).

| Id | Task | Owner | Status |
|---|---|---|---|
| F1 | A: seal consistency and credit representation | Claude; Codex verifies | planned |
| F2 | Lossless names (contract 5, #14 `8066892974`): the candidate is named from Git's NUL-separated form, exactly, with literal path matching for modes and for the interactive commit. Not in it and still planned here: Git's own reads of linked files | Claude; Gemini coverage; Codex verifies | done (PR #71) |
| F3 | Test hardening for Card 69 (four coverage gaps) | Claude; Codex | planned |
| F4 | Aggregate duration of sectioned reviews and large gatekeeper summaries | Gemini; Claude | planned |
| F5 | Candidate snapshots (Card 69 stage 2) | Claude | planned |
| F6 | Persist the checked candidate's digest in session evidence, and hold an ordinary run's gate request to it (the base case of T3-C1) | Claude; Codex verifies | done (contract 3, PR #70, Card 83) |
| F7 | Test hardening for review-only entry and the `NO_SESSION_NAMED` wording | Claude; Gemini coverage | wording and most tests done in contract 3; what remains is F12. Dispositions for single-session reviews of ordinary runs (T3-F10) stay planned |
| F8 | Review-only entry for candidates of more than 200 paths | Claude | done with F6 (PR #70): grounding works at any size for requests that carry the checked candidate; the 100-path limit of a review stays and fails closed |
| F9 | Physical containment of the kept-sections folder: decide by the identity of a location (volume and file id of each existing ancestor), not by its name (C4-R1) | Claude; Codex verifies | planned |
| F10 | An authorised recovery route for kept sections: a mark left by a pass that died, a record left half written, and a session whose every section calls the same earlier finding out of scope (C4-F02) | Claude | planned |
| F11 | Kept sections, smaller items: a section that answers without a requested review is kept (C4-F01); bind a reviewer configuration revision if it becomes part of authorisation (C4-F04); tests that vary each binding field through the review itself and the remaining read branches (Gemini F-01, F-02, F-05); say apart a held mark from a folder that cannot be written | Claude; Gemini coverage | planned |
| F12 | Checked-candidate coverage left by contract 3: tests with two checks (FG-02); the large-candidate branches of grounding (FG-03 rest); fidelity of the live test world and the state-tail paths (FG-04); the remaining could-not-be-named branches (FG-05 rest); where the checked candidate is reset (FG-06, third item) | Claude; Gemini coverage | planned |
| F13 | Move the remaining status parsers to the NUL-separated form (evidence collection, closure, ignored-folder listing), prove evidence, re-check and commit end to end for names outside printable ASCII, then lift the commit-step refusal (C5-R1, C5-R2). Also: a strict decoding boundary so a real U+FFFD in a name is told apart from an undecodable one (C5-CODEX-06), and the real-Git cases for names Windows cannot hold, run off Windows (C5-GEMINI-F01) | Claude; Codex verifies | planned |
| F14 | Neutralise look-alike and direction-changing characters wherever a candidate path is displayed to a reviewer, a gatekeeper or an operator (C5-R3) | Claude; Gemini coverage | planned |
| F15 | The interactive commit step's rollback: keep what the owner had staged, check the reset's own result, and say truthfully when the index could not be restored (C5-CODEX-F01). Also from the second verification: report the commit id that was made, refuse a tree equal to the base, compare modes, and the missing test rows. To be done before `commit` is ever taken off the owner-only floor | Claude; Codex verifies | planned |
| F16 | Six validators that pin loop source text fail on main with stale pins (boot-continue 2, context-manager 7, kernel-followup 8, kernel-platform-stop 1, kernel-role-review 3, proposal-door-wiring 2). For each failing pin: confirm the property still holds in the code, then bring the pin up to date; report any property that does not hold as a finding. Until then, a merge check compares failure counts with main | Claude; Codex verifies | repaired (contract 6): all six pass; two failed review cycles, then a root-cause decision agreed by both seats; residuals C6-R1 and C6-R2; merged (PR #72) |
| F17 | Make each pinning validator check its mutation anchors even when one of its checks fails, so stale mutations cannot hide behind a red validator again (contract 6, deferred by both seats) | Claude; Gemini coverage | done (contract 7): all six validators check every anchor on a red tree, set a red rule's mutations aside without credit, and prove it in memory |
| F18 | Move the single-assignment guarantees for the candidate identities, the evidence and the checks back to the compiler or to a structural (syntax-tree) check, so a text count is not the protection (C6-R1); give boot-continue's self-test multi-edit mutations (C6-R2); pin the sectioned-review halt path and tighten the four PS-2 gaps contract 6 did not edit | Claude; Codex verifies | done in part (contract 7): the write counts, write sites, exit gaps and ordering of five rules are read from tokens by `projectos/validators/lib/source-scan.cjs`; boot-continue has multi-edit mutations; two failed review cycles, then a root-cause decision agreed by both seats; residual C7-R1. The halt path and the PS-2 gaps moved to F19; the compiler-enforced form moved to F20 |
| F19 | Pin the sectioned-review halt path (`haltCheck`, `reviewed.halted`); tighten the four brace-crossing PS-2 gaps (`runnerConsult`, `runnerDegraded`, `runnerContinuation`, `runnerReceipts`); replace context-manager's own comment stripper by the scanner's; move the remaining text-position ordering checks to code offsets (door-wiring DW-8; boot-continue ZT-2, ZT-3, MP-2b, MP-2c, BC-5); cache one lex per check | Claude; Codex verifies | planned |
| F20 | The durable form of "written exactly here": let the compiler enforce it (the four per-attempt values in the runner as `const` again, design O1), and/or read the source with the TypeScript parser in the validators if they may take that dependency. Needs a source change and Murad's card before any work | Claude proposes; Murad decides | not started (owner decision) |
