# Coordination status

Last updated: 21 December 2026, by Ronnie (setup of issue #14).
Channel: https://github.com/universalbizcomply/ProjectOS/issues/14
Protocol: `docs/coordination-protocol.md`

## Current state

- Main at `a20992fb` (PR #13 merged). PRs #5–#8, #10–#13 merged today.
- PR #9 (`sprint/inbox-phase1-card-core`, decision inbox card core) open,
  approved by Murad to merge: typecheck green, 5,109 tests passing on A9G.
- A9G fresh clone done. `npm run validate`: **154/184** — all 30 failures
  are Rust Windows-host validators needing `cargo`; Rust not installed.
- Both seats work headless on subscriptions (Claude Code 2.1.353 Max 20x,
  Codex 0.179.0-alpha ChatGPT). No API keys in environment.
- `gh` not signed in on the A9G yet.

## Blockers

- Rust 1.96.1 not installed on A9G (30 validators blind).
- Worker config points at laptop path; CLIs only in VS Code extension
  folders on A9G.
- Codex reviewer sandbox starts in `C:\`; needs full-path instructions.

## Next actions

1. Merge PR #9 — owner: whoever has GitHub access first; confirm on
   issue #14.
2. Install Rust 1.96.1, re-validate to 184/184 — owner: Claude Code (A9G),
   approved by Murad.
3. Standalone CLIs + worker config path fix PR — owner: Claude Code (A9G).
4. Codex reviewer full-paths fix PR — owner: Claude Code (A9G).
5. Bootstrap doc setup-steps PR — owner: Claude Code (A9G).
6. First-session evidence pack branch — owner: Claude Code (A9G).

## Protected actions awaiting Murad

- None beyond the approvals already given on 21 December 2026.
