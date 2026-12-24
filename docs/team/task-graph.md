# Task graph

The durable list of work in flight, kept by the project leader (blueprint §5.2, point 5). One row per task. A task is not started until its contract is recorded on issue #14. Status is one of: `planned`, `in flight`, `in review`, `blocked`, `done`.

Last reconciled: 24 Dec 2026, against main at `9043b13d` and issue #14 up to comment `8031757671`.

## Demo path (pilot-ready running slice)

| Id | Task | Contract | Depends on | Writer and worktree | Critic | Status |
|---|---|---|---|---|---|---|
| T1 | Sectioned independent review for large candidates (Card 69 stage 1) | #14 `8031225631` | none | Claude, `a9g/sectioned-review` | Codex, Gemini | done (PR #65) |
| T2 | Reviewer-answer integrity: a withheld or replaced answer is final; unique property names (inherited weaknesses C and D) | #14 `8031403094`, phase 1 | T1 | Claude, `a9g/reviewer-answer-integrity` | Codex (security, code), Gemini (coverage) | done (PR #67) |
| T3 | Review-only entry: review an existing session's candidate without dispatching the worker | #14 `8031403094`, phase 2 | T1 | Claude, `a9g/review-only-entry` | Codex (security, code), Gemini (coverage) | in review: approved by both critics, merge card with Murad |
| T4 | Bounded review-completion proposal to the gatekeeper and the owner | gatekeeper decision on run 13 | T2, T3 | Claude | Ronnie | planned |
| T5 | Review-only pass on run 13's unchanged candidate; fresh gatekeeper decision | T4 authorised by ChatGPT and Murad | T4 | runner | ChatGPT (gatekeeper) | planned |
| T6 | Closure, backup check, decision inbox, report | owner | T5 | Murad decides | none | planned |

## Follow-ups (not on the demo path)

These came out of triage and do not block a phase. Each is in [findings-register.md](findings-register.md).

| Id | Task | Owner | Status |
|---|---|---|---|
| F1 | A: seal consistency and credit representation | Claude; Codex verifies | planned |
| F2 | F: Git enumeration, renames, odd names, Git's own reads of linked files | Claude; Gemini coverage; Codex verifies | planned |
| F3 | Test hardening for Card 69 (four coverage gaps) | Claude; Codex | planned |
| F4 | Aggregate duration of sectioned reviews and large gatekeeper summaries | Gemini; Claude | planned |
| F5 | Candidate snapshots (Card 69 stage 2) | Claude | planned |
| F6 | Persist the checked candidate's digest in session evidence, and hold an ordinary run's gate request to it (the base case of T3-C1) | Claude; Codex verifies | planned |
| F7 | Test hardening for review-only entry (owner-gate receipt, positive command-line wiring, remaining refusal branches, fixture fidelity), the `NO_SESSION_NAMED` wording, and dispositions for single-session reviews of ordinary runs | Claude; Gemini coverage | planned |
| F8 | Review-only entry for candidates of more than 200 paths (fails closed today) | Claude | planned |
