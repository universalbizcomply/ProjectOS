# Coordination status

Last updated: 22 December 2026, by Claude Code (A9G), in the Codex reviewer read-events PR (#31), merging under Instruction 6.
Channel: https://github.com/universalbizcomply/ProjectOS/issues/14
Protocol: `docs/coordination-protocol.md`

## Current state

- PR #9 (decision inbox card core) **merged** as `18399cf3` by Claude Code on Murad's approval
  (issue #14 item 1); the four inbox files are on main.
- Rust 1.96.1 installed on the A9G (rustup, msvc, rustfmt + clippy); crate cache prefetched for all
  40 committed `Cargo.lock` workspaces (the Rust validators run cargo `--offline`).
- `npm run validate` on main `18399cf3`: **184/184 PASS, 0 FAIL** (run 4).
- Standalone seat CLIs at fixed paths, on subscription sign-in:
  - Claude Code 2.1.352 (stable): `C:\Users\Murad\.local\bin\claude.exe`
  - Codex 0.179.0: `C:\Users\Murad\.local\share\codex\bin\codex.exe`
- PR #16 **merged** (`84719ef2`): worker config names `C:/Users/Murad/.local/bin/claude.exe` (item 3);
  validated 184/184 at `def5ace0` before merge.
- PR #17 **merged** (`aac7e7c6`): Codex reviewer prompt names the checkout and asks for full paths (item 4);
  validated 184/184 at `cdef5734`.
- PR #22 **merged** (`595ef8d2`): Codex 0.179 exec `tool_call` wrapper neutral only around a reported command (Instruction 2,
  approved 1); validated 184/184 at `2a74d476`. Live: a Codex review through the adapter completes with
  no denials and a parsed verdict.
- PR #18 **merged** (`28d71533`): `docs/a9g-bootstrap.md` setup steps (item 5), docs only.
- PR #23 **merged** (`8751ec04`): evidence pack `docs/evidence/A9G-BOOTSTRAP-20261221/` (item 6), with committed validate logs: runs 1-4
  and the 184/184 runs at the heads of PRs #16, #17 and #22.
- PR #19 **merged** (`dae10852`): `skillLoad.test.ts` sorts a copy of a readonly list, so `typecheck:all` (governed check #2) passes.
- PR #24 **merged** (`8dd2b541`): Codex reviewer. `execution.reviewerWorkerId` is now `codex-reviewer` (kind `codex-cli`, standalone Codex 0.179.0, no args),
  so a different provider reviews the Claude builder. `claude-reviewer` stays authorised as the fallback.
  Murad approved the decision card: "approve adding the codex-reviewer worker".
- `gh` signed in on the A9G (repository owner account).
- Reviewer role record: `.projectops/provider-roles.json` names `codex-reviewer` as the reviewer (a different
  provider), matching `execution.reviewerWorkerId`; the PR-10 mutation anchor moved with it (Murad approval, 21 Dec).
- Rust lockfiles: the 11 `Cargo.lock` files that lagged their manifests are refreshed (no `cargo update`); all 40
  pass `cargo metadata --locked --offline` (Murad approval, 21 Dec).
- Gemini seat: Gemini CLI 0.74.1 is refused by Google for individual accounts (since 18 June 2026). Antigravity CLI 1.6.1
  at `C:\Users\Murad\AppData\Local\agy\bin\agy.exe` (Google AI Pro sign-in, no API key) answers headless. It is a seat,
  not a worker: there is no adapter yet (Murad approval, 21 Dec).
- **Final state, main `8dd2b541`** (after every merge):
  - `npm run validate`: **184/184 PASS, 0 FAIL**, 2 retired.
  - Governed checks (`execution.checks`): core tests 117 files, 5,109 passed; agent tests 142 files, 4,704 passed,
    1 skipped; agent `typecheck:all` exit 0; speed benchmark **FAILED** (exit 1): its warm-up
    validate run hits the 900000ms limit in `projectos/speed/benchmark.cjs` on this machine (twice), so 3 of 5
    standards are not measured; `doctor` met (416ms), `gatekeeperReplay` missed (2246ms vs 2000ms).
  - Logs: `docs/evidence/A9G-BOOTSTRAP-20261221/raw/` (`validate-final-main-at-8dd2b541.log`, `final-main-*.log`).

- PR #30 **merged** (`46cc4409`, 22 Dec): decision inbox Phase 2, the versioned store and `projectos inbox` (Instruction 6).
  Validated 184/184 at its head `61e05651`.
- PR #31 **merged** (`f87868a4`, 22 Dec): Codex reviews that only read are no longer flagged (Instruction 6). Validated
  184/184 at its head `2f8ad27c`, the same tree as the merge.

## Blockers

- Governed check `speed-benchmark` fails on the A9G (see Final state). Murad approved the fix on 21 Dec: PR #32
  (open, held). The warm-up now has its own bound and the cache answers for more of the suite, but data-only (5 s) and
  targeted (60 s) cannot be met with today's suite: the 30 always-run validators alone take about 900 s. No target was
  changed; options are in `docs/evidence/SPEED-BENCHMARK-20261221/` for a decision card.

## Next actions

1. Antigravity CLI adapter (Instruction 5): governed phase, subscription only, no metered API, evidence and Codex review,
   merge held for Murad's card. Owner: Claude Code (A9G).
2. Gatekeeper to the subscription `codex-reviewer` seat, forbidding `use-openai-gatekeeper-api` (Instruction 6): governed
   phase, merge held for Murad's card. Owner: Claude Code (A9G).
3. Speed benchmark fix, PR #32 (branch `a9g/speed-benchmark-fix`): after-fix benchmark recorded in its evidence pack; decision
   card to follow with proposed speed targets. Owner: Claude Code (A9G).
4. Decision inbox Phase 3 (producers, internal first).

## Protected actions awaiting Murad

- Decision inbox Phase 2: PR #30 merged 22 Dec (`46cc4409`) on Murad's approval, relayed as Instruction 6 on issue #14,
  knowing its final Codex verdict was REJECT with the round 15 fix not re-reviewed.
- PRs #26 and #27: Murad decided to keep them (22 Dec), after the Codex reviews done afterwards (#26 APPROVE, #27 APPROVE).
  PR #29 merged 21 Dec on Murad's own words to Claude Code in chat; the record is on PR #29, not on issue #14.
- Reviewer seat fix (PR #31): Codex reviews that only read are no longer flagged. Missing-file reads, empty exec wrappers
  covered by a surplus command, and bare `wait` calls are matched exactly. Replay of 24 real streams: 32 beyond-reading
  entries before, 4 after (all genuine: reads outside the repository). Merge approved by Murad (Instruction 6), as-is, final
  Codex verdict REJECT with the round 6 fix not re-reviewed.
- Speed benchmark fix PR #32: merge held for Murad's approval card (Instruction 4). Decision card also needed on the
  data-only and targeted standards (re-scope, speed up the heavy validators, or a git-index-aware key) and on
  `gatekeeperReplay` (2,246 ms against 2,000 ms on main). The fix also changes one validator's parser,
  `validate-speed-validation-cache.cjs` (comment stripping only).
- Gatekeeper to the subscription seat (Instruction 6): its own governed phase, merge held for Murad's card. Until it lands,
  no governed phase is dispatched through the metered `use-openai-gatekeeper-api` route.
- Antigravity adapter (Instruction 5, PROJECTOS-ANTIGRAVITY-ADAPTER1A): research worker for the Gemini seat plus the `researcher` role and `projectos research`; routed job proven at head 6fcb3fdc (1 turn, 13,512 tokens; 4 live seat calls); Codex rounds 1-3 REJECT and fixed, round 4 not run (Murad's proportionality instruction); PR held for Murad's card, not merged.
