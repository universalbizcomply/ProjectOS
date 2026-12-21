# Evidence: standalone seat CLIs and worker config path (issue #14, item 3)

Date: 21 December 2026. Machine: A9G (Windows 11 Pro 26300). Seat: Claude Code (implementer).
Approval: Murad, issue #14 Instruction 1, item 3.

## What changed

`.projectops/project-config.json`, both `claude-code-cli` workers (`claude-local`, `claude-reviewer`):

| Field | Before (laptop) | After (A9G) |
|---|---|---|
| `command` | `C:/Users/murad/.local/bin/claude.exe` | `C:/Users/Murad/.local/bin/claude.exe` |

Args, grants, timeouts, reviewer binding and worker ids are unchanged. One dated sentence is added to
`claude-local.notes` recording why the command is a fixed standalone install.

The A9G profile folder is `C:\Users\Murad`. Windows paths are case-insensitive, so the laptop string
would also resolve here. The value now spells the real folder so the config states this machine's truth.

There is **no Codex worker in the committed config** (only the two Claude workers above), so there was no
Codex path to change. Adding one would change who reviews, which is a governance decision this item did
not grant; the standalone Codex path is recorded below and in `docs/a9g-bootstrap.md`.

## Standalone installs (fixed locations, not VS Code extension folders)

| CLI | Path | Version | How installed | Integrity |
|---|---|---|---|---|
| Claude Code | `C:\Users\Murad\.local\bin\claude.exe` | 2.1.352 (stable channel) | official `https://claude.ai/install.ps1 stable` (script read first; it verifies the binary's SHA-256 against the release manifest) | manifest SHA-256 check in the installer |
| Codex | `C:\Users\Murad\.local\share\codex\bin\codex.exe` | 0.179.0 (latest stable release, `rust-v0.179.0`) | GitHub release asset `codex-package-x86_64-pc-windows-msvc.tar.gz` extracted intact (keeps `codex-resources\codex-command-runner.exe` and `codex-windows-sandbox-setup.exe` beside it) | SHA-256 `8de841b1…c1cf16` matched the release digest; `codex.exe`, `codex-command-runner.exe`, `codex-windows-sandbox-setup.exe` Authenticode **Valid**, signer OpenAI OpCo, LLC |

Why not `npm install -g @openai/codex`: it installs a `.cmd` shim, which Node cannot spawn without a shell on
Windows; the adapters spawn `worker.command` directly.

Why not the VS Code extension binaries: `…\.vscode\extensions\anthropic.claude-code-<version>-win32-x64\…`
and `…\openai.chatgpt-<version>-win32-x64\…` change path on every extension update.

## Sign-in (subscription seats only)

- No `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` in the environment.
- `claude auth status` (standalone): `loggedIn: true`, `authMethod: claude.ai`, `subscriptionType: max`, `planTier: max_20x`.
- `codex login status` (standalone): `Logged in using ChatGPT`.

## Proof through the adapters' exact command lines

Both runs in a throwaway git repo containing `note.txt`, from a process with this session's
`CLAUDE*` variables removed (as the conductor would spawn it).

1. Claude reviewer — `claude.exe --allowedTools Read,Grep,Glob --setting-sources project --model sonnet --disallowedTools Bash,PowerShell,Write,Edit,MultiEdit,NotebookEdit,Task,Agent,WebFetch,WebSearch --strict-mcp-config --output-format json -p "<read note.txt>"`
   → exit 0, `subtype: success`, correct value, 2 turns, `claude-sonnet-5-5`, no permission denials.
   Record: [`raw/standalone-claude-reviewer-argv.json`](raw/standalone-claude-reviewer-argv.json).
2. Codex reviewer — `codex.exe exec --sandbox read-only -c windows.sandbox="elevated" --json --color never --ignore-user-config --ignore-rules --ephemeral --cd <repo> "<prompt>"`
   → exit 0, correct value, read by full path. Record: [`raw/standalone-codex-reviewer-argv-fullpath.json`](raw/standalone-codex-reviewer-argv-fullpath.json).
   The shell started in `C:\` (see item 4 evidence).

## Local validation

Recorded in the PR description: `npm run validate` on this branch, and `projectos/agent` vitest.
