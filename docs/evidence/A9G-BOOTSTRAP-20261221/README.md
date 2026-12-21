# Evidence pack: A9G bootstrap, 21 December 2026

The first session on the A9G (Stream A of the fast-track plan), executed by Claude Code (implementer seat)
under issue #14 Instruction 1. Murad approved each item there.

| # | Item | Evidence | Landed in |
|---|---|---|---|
| 1 | Merge PR #9 (decision inbox card core) | [01-first-session.md §4](01-first-session.md) | merged `18399cf3` |
| 2 | Rust 1.96.1 + `npm run validate` → 184/184 | [05-validate-184.md](05-validate-184.md) | this pack |
| 3 | Standalone Claude Code / Codex CLIs + worker config path | [03-worker-config-standalone-cli.md](03-worker-config-standalone-cli.md) | PR #16 |
| 4 | Codex reviewer full paths; `--bare`; `total_cost_usd` | [04-codex-reviewer-full-paths.md](04-codex-reviewer-full-paths.md) | its own PR |
| 5 | Bootstrap doc setup steps | `docs/a9g-bootstrap.md` | its own PR |
| 6 | First-session seat tests + validate logs | [01-first-session.md](01-first-session.md) | this pack |

`raw/` holds the records. They are sanitised for a public repository: session and thread ids, account e-mail,
org id and a `C:\` directory listing are removed. Validate and test logs are verbatim except for stripped
ANSI colour codes. The sanitiser kept every field the conclusions rest on (result, subtype, turns, tokens,
model, permission denials, command text, exit codes).

Every file was scanned before commit with the patterns from `projectos/validators/validate-no-secrets.cjs`,
plus e-mail, the org id and token-field names: zero hits.
