# Evidence: first A9G session (issue #14, item 6)

Date: 21 December 2026. Machine: A9G (Windows 11 Pro 26300, Node 24.21.0, npm 11.19.0, git 2.55.0).
Seat: Claude Code (implementer). Instruction: Stream A, A9G bootstrap (execution plan §6.1, `docs/a9g-bootstrap.md`).

All records in `raw/` are sanitised for a public repository: session/thread ids, account e-mail, org id
and a directory listing of `C:\` are removed. Validate logs and test logs are otherwise verbatim (ANSI colour
codes stripped).

## 1. Clone

Fresh `git clone` at `a20992fb` (PR #13 merge). The working folder was empty beforehand.

## 2. `npm run validate`: the four runs

| Run | State of the machine | Result | Log |
|---|---|---|---|
| 1 | Bare clone: system `core.autocrlf=true` (CRLF working tree), no sub-package `node_modules`, no Control Center build, no Rust | **144/184 PASS, 40 FAIL, 103 errors** | [`raw/validate-run1-bare-clone-crlf.log`](raw/validate-run1-bare-clone-crlf.log) |
| 2 | `core.autocrlf=false` (repo-local) + LF re-checkout; `npm ci` in core, agent, bridge/daemon, control-center; bridge/daemon and Control Center built | **154/184 PASS, 30 FAIL, 91 errors**; every failure a `val-cd-b4-*` Rust validator needing `cargo` | [`raw/validate-run2-lf-deps-cc-build.log`](raw/validate-run2-lf-deps-cc-build.log) |
| 3 | + Rust 1.96.1 (rustup, msvc) | **Stopped** partway: Rust validators still failed, `error: no matching package named 'sha2' found`. The validators run cargo `--offline` (37 call sites) against an empty crate cache | [`raw/validate-run3-rust-empty-crate-cache-STOPPED.log`](raw/validate-run3-rust-empty-crate-cache-STOPPED.log) |
| 4 | + `cargo fetch` for all 40 committed `Cargo.lock` workspaces (11 lockfiles lag their manifests; fetched without `--locked`, lockfiles restored to committed bytes) | see [`05-validate-184.md`](05-validate-184.md) | [`raw/validate-run4-rust-crate-cache.log`](raw/validate-run4-rust-crate-cache.log) |

`validate-all` exits 1 on any failure (`projectos/validators/validate-all.cjs:294`), so a red run cannot
read as green to local CI.

## 3. Seats headless on subscriptions (VS Code extension binaries, first pass)

No `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` in the environment. Claude Code `auth status`: `claude.ai`, Max
(`max_20x`). Codex `login status`: `Logged in using ChatGPT`. Spawned with this session's `CLAUDE*` variables
removed.

| Test | Result | Record |
|---|---|---|
| Claude 2.1.353, plain `-p --output-format json` | success, `SEAT_OK`, 1 turn, ~7.7 s | [`raw/extension-claude-seat-plain.json`](raw/extension-claude-seat-plain.json) |
| Claude, exact reviewer argv, read a repo file | success, correct value, 2 turns, sonnet, no denials | [`raw/extension-claude-reviewer-argv.json`](raw/extension-claude-reviewer-argv.json) |
| Claude, `--resume <session>` (rejoin shape) | success, same session, remembered the value | [`raw/extension-claude-resume.json`](raw/extension-claude-resume.json) |
| Codex 0.179.0-alpha.5.1, plain `exec --sandbox read-only --json` | `SEAT_OK`, ~6 s | [`raw/extension-codex-seat-plain.json`](raw/extension-codex-seat-plain.json) |
| Codex, exact reviewer argv (elevated) | correct value only after a failed relative read; shell in `C:\` | item 4 evidence |

Context cost seen: the plain Claude call with the owner's user settings loaded wrote ~34k cache tokens; the
reviewer argv with `--setting-sources project --strict-mcp-config` ~6k.

The seats were then moved to standalone installs (item 3 evidence).

## 4. PR #9 (decision inbox card core), before merge

Branch `sprint/inbox-phase1-card-core` at `f3ef154b`, in its own worktree.
- `projectos/core` typecheck: exit 0. [`raw/pr9-typecheck.log`](raw/pr9-typecheck.log)
- `projectos/core` vitest: **117 files, 5,109 tests passed** (main: 116 files, 5,091; +18 in `test/inbox/card.test.ts`). [`raw/pr9-vitest.log`](raw/pr9-vitest.log)

Merged by Claude Code on Murad's approval (issue #14 item 1) as `18399cf3`, pinned to the tested head
(`--match-head-commit f3ef154b…`). The four inbox files are on main.

## 5. Differences from the plan found this session

1. Line endings: the system `core.autocrlf=true` breaks hash-pinned validators. Fixed repo-locally.
2. Bootstrap steps missing from `docs/a9g-bootstrap.md`: the four installs, build order (core → agent,
   bridge/daemon → Control Center), Rust, crate prefetch, standalone CLIs, `gh`. Fixed by item 5's PR.
3. Worker config named the laptop path; CLIs were only in VS Code extension folders. Fixed by item 3's PR.
4. `--bare` is unusable on subscriptions; `total_cost_usd` is a list-price estimate. Recorded (item 4).
5. Codex reviewer shell starts in `C:\`. Fixed by item 4's PR.
6. **Open:** Codex 0.179 wraps every command in a `tool_call` (`exec`) item, which the adapter counts as a
   denial, so every Codex review that runs a command would be refused. Needs Murad (item 4 evidence).
7. **Open:** `projectos/agent` `typecheck:tests` fails on main: `test/skillLoad.test.ts(128,26): TS2339
   Property 'sort' does not exist on type 'readonly string[]'`. This is governed check #2 in
   `.projectops/project-config.json`. It's a test-only one-line fix, not on the approved list.
8. **Open:** 11 Rust workspaces have `Cargo.lock` files that lag their manifests.
9. Gemini: the Windows desktop app (Gemini 1.29.2) is installed. It has no headless prompt CLI, so there is no
   Gemini seat yet. A seat would need the separate Gemini CLI.
