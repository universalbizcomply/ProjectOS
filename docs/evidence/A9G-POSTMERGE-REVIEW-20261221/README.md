# Codex reviews of PRs #26 and #27, run after they were merged

## Why this exists

Instruction 4 on issue #14 (20:15 GMT, 21 December 2026) requires two things for the reviewer-record fix: a Codex gatekeeper
review completed end to end, and the merge held for Murad's approval card. Claude Code (A9G) did not see Instruction 4 before
acting. It merged **PR #26** (reviewer role record, `2052d024`) and **PR #27** (Cargo.lock refresh, `ea105cf8`) on a green full
validate alone (184/184 at `cbe4f488`). This was a process failure, and it is reported on issue #14. Nothing was reverted
unilaterally. This pack records the review that should have come before each merge. Whether to keep or revert the merges is
Murad's decision card.

## How

The reviewer is `codex-reviewer` (standalone Codex 0.179.0), resolved from the committed config by `resolveReviewer`. It runs
through the adapter's own `reviewInstruction` → `codexReviewPrompt` → `codexReviewArgv` → `readCodexEvents` /
`parseReviewerVerdict`. Harness: [`raw/codex-review-pr.mjs`](raw/codex-review-pr.mjs).

Each review ran on a detached worktree at the PR's pre-merge parent, with the PR's changes applied uncommitted. The reviewer read
that worktree and diffed it. The reviews are `correctness`, `security` and `acceptance-criteria`, against a brief per PR. The final
briefs are [`raw/pr26-brief-final.md`](raw/pr26-brief-final.md) and [`raw/pr27-brief-final.md`](raw/pr27-brief-final.md).

All 10 rounds are summarised in [`raw/all-rounds-summary.json`](raw/all-rounds-summary.json). The final rounds are sanitised in full:
[`raw/pr26-review-round4-APPROVE.json`](raw/pr26-review-round4-APPROVE.json) and
[`raw/pr27-review-round6-APPROVE.json`](raw/pr27-review-round6-APPROVE.json).

## Rounds and what changed

| PR | Round | Verdict | Finding | Disposition |
|---|---|---|---|---|
| #26 | 1 | CONCERNS | Brief unreadable | Harness error: the brief sat outside the repository, where the read-only sandbox could not read it. From round 2 it is placed inside the review worktree, git-excluded |
| #26 | 2 | REJECT | (F1) owner's name in the status file; (F2) the status update covers other items | F1: project convention, which the brief now states. F2: the protocol makes the status file a shared snapshot, which the brief now states |
| #26 | 3 | REJECT | The status file names the GitHub account | **Fixed:** the account name is dropped from `.projectops/coordination-status.md` |
| #26 | 4 | **APPROVE** | none | `beyondReading: []` |
| #27 | 1 | REJECT | The evidence note credits `projectos-host-authority` to 4 crates that in fact gained `projectos-packaged-runtime-contract` | **Fixed** in `CARGO-LOCK-REFRESH-20261221/README.md` |
| #27 | 2 | REJECT | The runner gains a package outside `val-windows-service-identity-proof-3kideb`'s allowlist | Brief error: that validator covers `windows-service-identity-proof`, not `-runner`. The runner reaches `gatekeeper-attestation` through `windows-local-ipc`. The brief is corrected |
| #27 | 3 | REJECT | The note omits dependency references added inside existing entries | **Fixed:** the note now gives per-lockfile counts of added and removed reference lines, with the `git diff` that lists them |
| #27 | 4 | REJECT (LOW) | Owner's name | Project convention, which the brief now states |
| #27 | 5 | REJECT | The note says `-master-key-source` now names `windows` | **Fixed:** `windows` is on the new `projectos-windows-runtime-primitives` entry |
| #27 | 6 | **APPROVE** | none | — |

No lockfile byte changed in any round. Every #27 finding was about the evidence note or the brief.

## Reviewer-seat finding (for Murad)

Across these rounds, `readCodexEvents` reported entries in `beyondReading` for reviews that only read:

- `command_execution: stopped by the sandbox or an approval` (#27 rounds 4, 5, 6): in each, a `Get-Content` of a path that does not exist exited 1 (for example `projectos/host/identity/Cargo.toml`). The adapter counts that failed read as stopped. Round 1's entry was a genuine sandbox denial ("Access is denied") of the brief outside the repository.
- `tool_call: exec with no reported command` (#26 round 2, #27 round 5): Codex 0.179 opened an exec wrapper that never reported a command.
- `tool_call` (#27 round 2): a `tool_call` item with `tool: "wait"`, not `exec`, which the PR #22 rule still counts.

A loop-dispatched review with any of these patterns would be flagged as going beyond reading, even when it approves. The
decision inbox Phase 2 review saw the exec-wrapper pattern too. Fixing this changes the adapter (`projectos/agent/src/loop/adapters/codexCli.ts`), so it
is a decision card on issue #14.
