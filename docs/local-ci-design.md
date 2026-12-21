# Local CI Design — checks run on the A9G, not GitHub Actions
*Sprint Day 2, pulled forward to 21 Dec 2026. Murad's decision, confirmed 21 Dec: "CI checks run LOCALLY on the A9G, not GitHub Actions — Absolutely."*
*Supersedes `day2-ci-workflow.yml` (GitHub Actions draft — do not install). Design only; no code changed by this document.*

## 1. Why local
- The A9G is the operations floor; ProjectOS state, evidence and the decision inbox live there. CI evidence belongs in the same audit trail as every other governed action, not in a third-party log.
- No GitHub Actions minutes, no cloud dependency, works offline, and the checks run against the exact Node/toolchain the system runs on.
- GitHub remains the code remote and PR surface. It is not the judge; ProjectOS is.

## 2. Verified commands (repo main `c9fbab1`, read 21 Dec 2026 — nothing invented)
Root `package.json` (no dependencies, no workspaces, Node `>=24.14.1 <25`):
- `npm run validate` → `node projectos/validators/validate-all.cjs`
- Granular validators, e.g. `validate:schemas`, `validate:secrets`, `validate:forbidden`, `validate:credentials`, `validate:ci`, `validate:watchdog`, `validate:packaging` (~20 `validate:*` scripts total)
- `npm run watchdog:test` → `node --test "projectos/watchdog/core/test/*.test.ts" "projectos/watchdog/sentinel/*.test.ts" "projectos/watchdog/test/*.test.cjs"`
- `npm run watchdog:typecheck` → `deno check …` (requires Deno on the A9G; optional lane, see §4)

`projectos/core` (`@projectos/core`, own lockfile): `npm run typecheck`, `npm test` (vitest), `npm run build`.
`projectos/agent` (`@projectos/agent`, own lockfile): `npm run typecheck:all`, `npm test` (vitest), `npm run build`.
Both pin Node `>=24.14.1 <25`. No root `test` script exists — CI must call the package scripts above, not assume one.

## 3. The local runner
One entry point, owned by ProjectOS, e.g. `projectos/scripts/local-ci.cjs` + root script `"ci:local"` (new script; name to confirm at build):
1. **Preflight:** Node version check against engines (`>=24.14.1 <25`); refuse with a plain-English message if wrong. Record `git rev-parse HEAD`, branch, dirty-tree status.
2. **Lanes, in order, fail-fast per lane but run all lanes:**
   - Lane A (fast, every commit): `npm run validate` at root.
   - Lane B (every push / PR-ready): core `npm ci && npm run typecheck && npm test`; agent `npm ci && npm run typecheck:all && npm test`; root `npm run watchdog:test`.
   - Lane C (nightly/manual): Lane B + `watchdog:typecheck` (if Deno present) + granular validators not covered by `validate-all` — *verify coverage of `validate-all.cjs` at build time; do not assume it runs every `validate:*`.*
   - Rust host / Tauri Control Center: **not covered** until their build commands are verified on the A9G. Named gap, not silently skipped.
3. **Capture:** each lane's exit code, duration, stdout/stderr tail (bounded), command list. No secrets in logs — `validate:secrets` already guards the tree; runner redacts environment values from captured output.
4. **Verdict:** `pass` only if every required lane exits 0. A skipped lane is recorded as skipped with reason, never as pass.

## 4. Triggers (git hooks, installed by ProjectOS)
- `pre-commit` hook → Lane A. Fast enough to never be bypassed out of irritation; if it grows slow, split it, don't skip it.
- `pre-push` hook → Lane B. Push is the PR-ready moment; red CI does not leave the machine.
- Scheduled (ProjectOS routine / Windows Task Scheduler on the A9G) → Lane C nightly, plus on-demand from the Control Center / decision inbox ("Run full checks").
- Hooks are installed by a ProjectOS setup command that writes `.git/hooks/pre-commit` and `pre-push` shims calling the runner; shims are thin, logic lives in the repo. `--no-verify` remains physically possible — so the runner also records *expected* runs: a push with no matching Lane B evidence record surfaces in the inbox (see §6). Governance by evidence, not by hoping hooks are never bypassed.

## 5. Evidence in ProjectOS state
Each run writes a versioned JSON record under `.projectops/ci/` (same state conventions as phases), e.g. `.projectops/ci/<timestamp>-<short-sha>.json`:
```json
{
  "schema": 1,
  "commit": "<full sha>",
  "branch": "sprint/day2-provider-broker-ci",
  "trigger": "pre-commit | pre-push | nightly | manual",
  "startedAt": "<iso>", "durationMs": 0,
  "node": "v24.x", "dirtyTree": false,
  "lanes": [
    { "name": "validators", "command": "npm run validate", "exitCode": 0, "durationMs": 0, "outputTail": "…" }
  ],
  "verdict": "pass | fail",
  "phaseId": "<linked phase or null>"
}
```
- Records are committed with the phase evidence or appended to the phase's evidence pack when the run belongs to a phase; nightly/manual runs stand alone.
- A validator (`validate-ci-output.cjs` already exists for the old CI-governance shapes — check fit before writing a new one) judges record shape; malformed evidence is a failure, not a shrug.
- Retention: keep all records (they are small); they are the audit trail that replaces Actions logs.

## 6. Decision inbox surfacing (plain English)
Cards follow the spec: What / Why / Cost-risk / Approve · Not approve · Feedback.
- **Pass:** no card. Silence means green. Weekly digest line only: "Checks ran 14 times this week, all passed."
- **Fail on pre-push:** push blocked locally; card only if Murad is not at the machine (agent-initiated push): "Checks failed on the ProjectOS branch, so nothing was pushed. The failing check is the secrets validator. Approve to see the details, or give feedback."
- **Nightly fail:** one card next morning, bundled with the daily batch, never a 3am alarm: "Last night's full checks failed on main. Nothing is broken for clients; it needs a fix before the next release. Approve to queue a fix task, or give feedback."
- **Missing evidence:** "Code was pushed without the full checks running. Approve to run them now, or give feedback." (This is the `--no-verify` detector.)
- **Runner itself broken** (Node wrong version, Deno missing for Lane C): information card, plain words, one fix instruction.

## 7. Relationship to the provider broker
- CI is a governed phase step: an AI employee's implementation phase cannot reach review until Lane A+B evidence for its commit exists and passes. The gatekeeper (Codex seat) reviews the diff *and* the CI record.
- Fix loops count against the phase dispatch ceiling (provider broker design §6): red CI → fix dispatch → re-run, each counted, ceiling stops the loop and asks Murad.

## 8. Exact repo changes (build order)
1. `projectos/scripts/local-ci.cjs` — runner (§3), no new dependencies (root has none; keep it that way).
2. Root `package.json`: add `"ci:local"`, `"ci:local:fast"`, `"ci:local:full"` scripts mapping to lanes.
3. Hook shims + installer command (`projectos/agent` command or script) writing `.git/hooks/pre-commit` / `pre-push`.
4. Evidence schema + validator wiring (§5); `.projectops/ci/` state folder.
5. Decision-inbox card templates for §6 (with the inbox build).
6. Docs: this file → `docs/local-ci-design.md`. Delete/never install `.github/workflows/ci.yml`; if a workflow file ever appears, that is drift to flag.
7. Verify on the A9G: Node version, Deno presence, `validate-all.cjs` coverage, lane timings (Lane A must stay commit-fast).

## 9. Honest limits
- Local CI proves the code on *this* machine with *this* toolchain. It does not prove a clean-machine build; `npm ci` from lockfiles in Lane B is the mitigation, and a periodic clean-clone run on the A9G is worth scheduling.
- Hooks can be bypassed; evidence-gap detection (§6) is the control, and it only works if pushes are reconciled against records — build that reconciliation, don't just log.
- One machine = one CI. If the A9G is down, checks don't run; that is the same single-point-of-failure already accepted for the operations floor, mitigated by GitHub + Drive backup, not by cloud CI.
