# Evidence: Codex 0.179 exec wrapper is neutral (approved by Murad, 21 Dec 2026)

Approval: Murad, in session, 21 December 2026: "approve the Codex tool_call fix". This follows the blocker
reported in [04-codex-reviewer-full-paths.md](04-codex-reviewer-full-paths.md). Stacked on the item 4 PR.

## Finding

From codex-cli 0.179, every shell command arrives wrapped. `{ id, type: "tool_call", tool: "exec" }` starts,
the `command_execution` item(s) follow, then the wrapper completes. All 8 wrapper pairs recorded across the
four 0.179 runs have exactly that shape, with no other field. 0.165, which the adapter was proven on, had no
wrapper. `readCodexEvents` counted the wrapper as beyond reading, so **every review that ran a command was a
denial and the loop refused it**.

## Change (`projectos/agent/src/loop/adapters/codexCli.ts`)

The wrapper is neutral **only** in this exact shape:
- `type` is `tool_call`, `tool` is exactly `exec`, `id` is a string, and there is no field other than
  `id`, `type` and `tool` (`isExecWrapper`);
- it accounts for at least one reported `command_execution`. Each reported command, counted once by its id,
  accounts for one open wrapper (the newest still uncovered).

Everything else is a denial:
- an exec wrapper that wrapped no reported command, completed without a start, or is still open at the end
  with nothing reported: `tool_call: exec with no reported command`, because something ran unseen;
- two wrappers around one reported command leave one unaccounted for;
- any other tool, an unnamed tool, or exec with arguments or a payload: `tool_call`, unchanged from before.

Unchanged: every wrapped `command_execution` is judged exactly as before (paths outside the checkout, network
or decode, declined, sandbox refusals). A wrapper is never a read. The credential-shaped reply rule is unchanged.
The pinned argv and context lines are unchanged.

## Tests (`projectos/agent/test/codexCliAdapter.test.ts`)

13 new tests in one block, covering the recorded shape, two sequential wrappers, the full `review()` path with
no denials and a parsed verdict, and each refusal above. Also, a wrapped `Get-ChildItem ..` is still a denial.
Adapter file: **154/154 passed** (141 before).

## Live proof

The same harness as item 4 ([`raw/live-codex-review.mjs`](raw/live-codex-review.mjs)), run against this
branch's build with standalone codex 0.179.0.
Result ([`raw/live-adapter-review-exec-wrapper-neutral.json`](raw/live-adapter-review-exec-wrapper-neutral.json)):
exit 0, **3 reads inside the checkout, `beyondReading: []`**, verdict `APPROVE` parsed. With item 4's full-path
prompt and this change, a Codex gatekeeper review completes on this machine.
