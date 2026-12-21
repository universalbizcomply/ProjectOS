# Evidence pack: A9G bootstrap, 21 December 2026

The first session on the A9G (Stream A of the fast-track plan), executed by Claude Code (implementer seat)
under issue #14 Instructions 1 and 2. Murad approved each item there.

| # | Item | Evidence | Landed in |
|---|---|---|---|
| 1 | Merge PR #9 (decision inbox card core) | [01-first-session.md §4](01-first-session.md) | merged `18399cf3` |
| 2 | Rust 1.96.1 + `npm run validate` → 184/184 | [05-validate-184.md](05-validate-184.md) | this pack |
| 3 | Standalone Claude Code / Codex CLIs + worker config path | [03-worker-config-standalone-cli.md](03-worker-config-standalone-cli.md) | PR #16, merged `84719ef2` |
| 4 | Codex reviewer full paths; `--bare`; `total_cost_usd` | [04-codex-reviewer-full-paths.md](04-codex-reviewer-full-paths.md) | PR #17, merged `aac7e7c6` |
| 5 | Bootstrap doc setup steps | `docs/a9g-bootstrap.md` | PR #18, merged `28d71533` |
| 6 | First-session seat tests + validate logs | [01-first-session.md](01-first-session.md) | this pack |
| I2-1 | Codex 0.179 exec `tool_call` wrapper (Murad approval, Instruction 2) | [06-codex-exec-tool-call.md](06-codex-exec-tool-call.md) | PR #22, merged `595ef8d2` |
| I2-2 | `skillLoad.test.ts` readonly sort (Murad approval, Instruction 2) | PR body | PR #19, merged `dae10852` |
| I2-3 | `codex-reviewer` worker becomes the reviewer (Murad approval, decision card) | [07-codex-reviewer-worker.md](07-codex-reviewer-worker.md) | this PR |

## Validate logs committed here

| Log | Tree | Result |
|---|---|---|
| [`raw/validate-run1-bare-clone-crlf.log`](raw/validate-run1-bare-clone-crlf.log) | main `a20992fb`, bare clone | 144/184 |
| [`raw/validate-run2-lf-deps-cc-build.log`](raw/validate-run2-lf-deps-cc-build.log) | main `a20992fb`, LF + deps | 154/184 |
| [`raw/validate-run3-rust-empty-crate-cache-STOPPED.log`](raw/validate-run3-rust-empty-crate-cache-STOPPED.log) | main, Rust, empty crate cache | stopped |
| [`raw/validate-run4-rust-crate-cache.log`](raw/validate-run4-rust-crate-cache.log) | main `18399cf3` | **184/184** |
| [`raw/validate-pr16-at-def5ace0.log`](raw/validate-pr16-at-def5ace0.log) | PR #16 head | **184/184** |
| [`raw/validate-pr17-at-cdef5734.log`](raw/validate-pr17-at-cdef5734.log) | PR #17 head | **184/184** |
| [`raw/validate-pr22-at-2a74d476.log`](raw/validate-pr22-at-2a74d476.log) | PR #22 head | **184/184** |

Agent tests: [`raw/pr17-agent-vitest.log`](raw/pr17-agent-vitest.log) (142 files, 4,691 passed, 1 skipped), [`raw/pr22-agent-vitest.log`](raw/pr22-agent-vitest.log) (142 files, 4,704 passed, 1 skipped). The final validate of main after every merge is in the completion report on issue #14.

`raw/` holds the records. They are sanitised for a public repository: session and thread ids, account e-mail,
org id and a `C:\` directory listing are removed. Validate and test logs are verbatim except for stripped
ANSI colour codes. The sanitiser kept every field the conclusions rest on (result, subtype, turns, tokens,
model, permission denials, command text, exit codes).

Every file was scanned before commit with the patterns from `projectos/validators/validate-no-secrets.cjs`,
plus e-mail, the org id and token-field names: zero hits.
