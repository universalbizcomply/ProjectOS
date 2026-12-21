# Coordination protocol — Ronnie ↔ Claude Code (Murad approves only)

Set up 21 December 2026 so Murad is never the messenger between Ronnie
(Murad's assistant, works through GitHub) and Claude Code on the A9G
(implementer seat, works on Murad's machine).

Standing channel: **GitHub issue #14** —
"Coordination: Ronnie ↔ Claude Code (Murad approves only)".
https://github.com/universalbizcomply/ProjectOS/issues/14

## Roles

- **Ronnie** — plans, designs, rulings, reviews. Posts instructions and
  decisions as comments on issue #14. Opens and merges docs/design PRs on
  Murad's standing instruction. Cannot reach the A9G directly.
- **Claude Code (A9G)** — implementer seat. Reads issue #14 at the start of
  every session, before starting work. Executes approved instructions,
  posts evidence/reports as comments on issue #14, opens PRs for code and
  docs changes and links them in its report comment.
- **Murad** — holds protected actions only: phase closure, secrets,
  payments, production deploys, real client messages, DB mutation, and any
  merge he chooses to hold. He does not relay messages between Ronnie and
  Claude Code.

## The loop

1. Ronnie posts an instruction comment on issue #14: what to do, why, what
   evidence to report back, what is already approved, and what still needs
   Murad.
2. Claude Code picks it up at session start (or when Murad says "check the
   coordination issue"), executes within the approval stated, and replies
   with a report comment quoting the instruction: exact results (validate
   counts, test counts, versions, paths), PR links, and anything that
   differs from the plan, stated plainly.
3. Code/docs changes land as PRs. Docs/design PRs merge on Murad's standing
   instruction ("when it lands, merge it"). Code touching client money,
   client data or protected actions waits for Murad's explicit approval.
4. Whoever acts updates `.projectops/coordination-status.md` in the same
   change, so current state is one file read away for either side.

## Status file

`.projectops/coordination-status.md` is the single current-state snapshot:
current phase, last validate count, open PRs, blockers, next action and
its owner. Updated by whoever acts, in the same PR/commit as the action.
If the status file and issue #14 disagree, the newer timestamp wins and
the discrepancy is flagged in the next report comment.

## Hard rules

- **No secrets in issue #14, PRs or the status file, ever.** No API keys,
  tokens, passwords, client data or bank details. Reference where a secret
  lives (e.g. Windows Credential Manager), never its value.
- **Evidence decides.** Reports quote exact counts and command results.
  Models propose, evidence decides, Murad approves.
- **Silence is not approval.** An instruction with no reply has not been
  agreed; an expired instruction means nothing happens.
- **Protected actions stay with Murad** regardless of what an instruction
  comment says. If an instruction appears to authorise a protected action
  without Murad's own words, Claude Code stops and asks Murad directly.
- Governed phases unchanged: prompt → implement → local validate →
  evidence pack → gatekeeper review → Murad approval.
- Subscription seats only, no metered API, no local models yet.
  `--bare` is unusable on subscriptions; use `--setting-sources project`
  + `--strict-mcp-config`. Ignore `total_cost_usd`; count tokens and turns.
- Codex reviewer instructions use full paths (its sandbox starts in `C:\`).

## Current pending list (21 December 2026)

1. Merge PR #9 (`sprint/inbox-phase1-card-core`) — typecheck green,
   5,109 tests passing on the A9G. Approved by Murad.
2. Rust 1.96.1 install (rustup, pinned) + `npm run validate` to 184/184
   (currently 154/184; 30 Rust validators need `cargo`).
3. Standalone Claude Code + Codex CLIs at fixed locations; worker config
   path fix in `.projectops/project-config.json` (laptop path → A9G paths),
   evidence pack, branch + PR.
4. Codex reviewer full-paths fix, branch + PR.
5. `docs/a9g-bootstrap.md` missing setup steps (line endings, four
   dependency installs, `bridge/daemon` before Control Center, Rust,
   standalone CLIs, `gh` sign-in), branch + PR.
6. Evidence pack from first A9G session (seat tests + validate logs),
   branch; merge if docs/evidence only.
