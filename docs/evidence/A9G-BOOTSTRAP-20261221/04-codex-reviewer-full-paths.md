# Evidence: Codex reviewer full paths (issue #14, item 4)

Date: 21 December 2026. Machine: A9G. Seat: Claude Code (implementer). Approval: Murad, issue #14 Instruction 1, item 4.

## Finding

The Codex reviewer runs with the adapter's fixed argv (`codexCli.ts`):
`codex exec --sandbox read-only -c windows.sandbox="elevated" --json --color never --ignore-user-config --ignore-rules --ephemeral --cd <checkout> <prompt>`,
spawned with `cwd` = the checkout.

Under the elevated Windows sandbox the reviewer's shell **starts in `C:\`, not in `--cd`**. Seen on
codex-cli 0.179.0-alpha.5.1 (VS Code extension) and 0.179.0 (standalone release).

- A relative read fails: `Get-Content : Cannot find path 'note.txt' because it does not exist.`
- The reviewer then went looking with `Get-ChildItem .. -Filter note.txt -Recurse`. That is a parent
  escape, which `commandLeavesCheckout` correctly reports as a denial. **In a real review the loop would
  refuse the review as possibly steered.** So this bug breaks gatekeeper reviews, it doesn't only waste turns.
- The elevated mode can't be dropped instead. Without `-c windows.sandbox="elevated"`, `--ignore-user-config`
  leaves no sandbox mode and every command is rejected (matches the adapter's own note from 0.165.0).

Records:
- [`raw/codex-reviewer-elevated-relative-path.json`](raw/codex-reviewer-elevated-relative-path.json): before the fix.
- [`raw/codex-reviewer-without-elevated-mode.json`](raw/codex-reviewer-without-elevated-mode.json): control, no elevated mode.
- [`raw/standalone-codex-reviewer-argv-fullpath.json`](raw/standalone-codex-reviewer-argv-fullpath.json): full-path prompt; `Get-Location` prints `C:\`; one read, exit 0.

## Change

`projectos/agent/src/loop/adapters/codexCli.ts`:
- New `codexReviewPrompt(root, instruction)`. It starts the Codex prompt by naming the checkout and asking
  for full paths under it, `git -C "<root>"`, and never a relative path or `..`. Replies still cite
  repository-relative paths, as the shared instruction asks.
- `review()` applies it to the shared instruction before `codexReviewArgv`. An empty or flag-like shared
  instruction is passed through unprefixed, so the existing refusals still fire.

Unchanged: the shared `reviewInstruction` (the Claude reviewer has no shell); the argv build line and the
`{ root: brief.repository.root, instruction }` context (both pinned by `val-projectos-kernel-followup1a`);
what counts as outside the checkout. Full paths under the checkout were already inside it.

`projectos/agent/test/codexCliAdapter.test.ts`: the pinned argv test now expects
`codexReviewPrompt(ROOT, INSTRUCTION)` as the prompt (title unchanged). There are new tests for the prompt
shape, for full paths under the checkout not being denials while `Get-ChildItem ..` still is, and for
empty, blank or flag-like instructions still being refused with nothing spawned.

## Live proof through the adapter's own functions

[`raw/live-codex-review.mjs`](raw/live-codex-review.mjs) calls the branch build's `reviewInstruction` →
`codexReviewPrompt` → `codexReviewArgv`, spawns standalone codex 0.179.0, and parses with `readCodexEvents`
and `parseReviewerVerdict`. It ran against a scratch repo with one uncommitted change.

Result ([`raw/live-adapter-review-fullpath-prompt.json`](raw/live-adapter-review-fullpath-prompt.json)):
exit 0. The read used a full path inside the checkout. The verdict parsed as `APPROVE`, `reviews: ["correctness"]`, with no findings.

## Separate blocker found, NOT fixed here (needs Murad)

`readCodexEvents` also reported `beyondReading: ["tool_call"]`. Codex 0.179.x wraps every shell command in
a `tool_call` item (`tool: "exec"`) around the `command_execution` item. `NEUTRAL_ITEMS` lists only
`agent_message`, `reasoning` and `todo_list`, so **every Codex review that runs a command is reported as a
denial and refused**. This happens on this machine with or without this fix. It appears in every recorded
0.179 run that executed a command (6, 6, 2 and 2 `tool_call` items). The adapter was proven on 0.165.0.

Treating `tool_call`/`exec` as neutral changes the reviewer's denial policy, a security decision for the
gatekeeper. It's left for Murad's approval as its own governed phase. One possible shape: neutral only
when `tool` is `exec`, with every wrapped `command_execution` still judged as today.

## Subscription notes recorded (issue #14, item 4)

- `--bare` is unusable for subscription seats: it accepts only `ANTHROPIC_API_KEY` or an `apiKeyHelper`
  and never reads the OAuth login. Use `--setting-sources project` + `--strict-mcp-config` to keep user
  plugins, hooks and MCP servers out of a governed run.
- Ignore `total_cost_usd`. Claude Code prints it on a subscription sign-in too (`costBasis: "list"`), so it's
  an estimate, not a charge. Count tokens and turns: `usage.*_tokens` and `num_turns` (Claude), and
  `turn.completed.usage` (Codex).
