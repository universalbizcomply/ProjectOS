# Coordination status

Last updated: 22 December 2026, by Claude Code (A9G), in the decision inbox Phase 3 PR (#37), merging on Murad's approval of
Cards 4 to 10 (issue #14, comment 7943371226, 08:29 GMT: "Tell him all approved").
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

- PR #32 **merged** (`fc17c976`, 22 Dec): speed benchmark fix (Card 5). Validated 184/184 at `986288a8` before `8b789ed2`.
- PRs #34, #33 and #35 **merged** (`253713bf`, `a076cb75`, `f63f54d3`, 22 Dec): Atlas decode (reference only, Card 7),
  validator tiering proposal (Card 6), smart harness design and usage baseline (Card 8). Documents plus one standalone script.
- PR #36 **merged** (`35422aa6`, 22 Dec): Antigravity adapter (Card 9). Validated 184/184 at its head `f3d48cf8`, the same
  tree as the merge.
- PR #37 (decision inbox Phase 3, Card 10): merging on Murad's approval.

## Approved and still to build (Murad, 22 Dec 08:29 GMT)

- **Gatekeeper, Card 4 option A:** forbid the metered label, withdraw the plan-authoring permission, remove the metered
  gatekeeper role, keep the interactive relay. Its own governed phase, Codex review, card before merge. Until it lands, no
  governed phase is dispatched through the metered route.
- **Speed, Card 5:** keep the 2 s and 10 s targets (met); 5 s and 60 s stay goals not yet met; interim target under 1 minute
  for the fast critical checks; take the benchmark out of the per-phase governed checks until the follow-up lands.
- **Tiering, Card 6:** option B (60 fast critical validators every change; 32 heavy on touch and nightly), then option C.
- **Harness, Card 8:** targets 1.0M input, 150k uncached, 6 reviewer turns per governed PR; review rounds soft stop 6, hard
  stop 8; usage records local. No local-model trial.
- **Inbox, Card 10:** PR #37 merges as-is; wiring `observe` into the loop is the next inbox phase.

## Next actions

1. Gatekeeper phase (Card 4 option A). Owner: Claude Code (A9G).
2. Tiering option B runner and dropping the benchmark from per-phase checks (Cards 5 and 6).
3. Harness Phase 2: adapters record usage per call (Card 8).
4. Inbox: wire `observe` into the loop (Card 10).

## Protected actions awaiting Murad

- None open. Money, client-facing sends, production deploys, secrets and any merge not approved above stay with Murad.
  Subscription seats only; no metered dispatch.
