# Codex reviewer: reviews that only read were flagged as going beyond reading

Murad approved this on 21 December 2026 ("approve the reviewer fix"), on the decision card on issue #14 (card 3).

## The defect

`readCodexEvents` (`projectos/agent/src/loop/adapters/codexCli.ts`) reported `beyondReading` entries for Codex 0.179 reviews
that did nothing but read. A loop-dispatched review with any entry there is refused as possibly steered, even when it approves.
In the post-merge reviews of #26/#27 (`A9G-POSTMERGE-REVIEW-20261221`) and the decision inbox Phase 2 reviews, three shapes caused
this:

| Shape | What was in the event stream | Why it was flagged |
|---|---|---|
| Missing-file read | `Get-Content "a","b",…` where one path does not exist. PowerShell exits 1 with a `PathNotFound` error record, plus the text of the files it did read | `SANDBOX_REFUSAL` runs over the whole output. The files read contain words like "approval" and "is denied" (Cargo.toml descriptions), so a plain not-found looked like a sandbox stop |
| Empty exec wrapper | `{id, type:'tool_call', tool:'exec'}` starts and completes with no command inside it, after a wrapper that reported 2 or more commands | The PR #22 rule wanted one command inside each wrapper. Codex reports parallel calls' commands under the first wrapper. Across the Phase 2 rounds there were up to 20 commands for 6 wrappers |
| `wait` call | `{id, type:'tool_call', tool:'wait'}`, Codex waiting on a command it already reported | Any `tool_call` other than the bare exec wrapper counted |

## The change

Each shape is matched exactly. Everything else is judged as before.

1. **`onlyMissingFileReads`** excuses a failed command as neither a read nor a denial only if all three hold:
   - (a) it is ONE `Get-Content` invocation: flags, simple values and quoted paths only, with no `;`, `|`, `&`, `$`, backtick or parenthesis;
   - (b) the output has at least one PowerShell error record, and every `FullyQualifiedErrorId` is `PathNotFound`;
   - (c) every `Get-Content :` error header says `Cannot find path`.

   It runs after the path, fetch/decode and declined checks, and before `SANDBOX_REFUSAL`. File text can add error records but cannot remove one. A real access-denied record has its own id and header, so it fails (b) or (c) and is still a refusal.
2. **Global wrapper accounting.** A command reported while every open wrapper is already covered is a *surplus*. A started wrapper with no command of its own is settled when the stream ends: each surplus command accounts for one such wrapper. So no more wrappers are ever excused than commands reported. A completion with no start is still a denial, and so is a command reported with no wrapper open, which earns nothing.
3. **`isWaitCall`** makes exactly `{id: string, type: 'tool_call', tool: 'wait'}` neutral, never a read. Any extra field, and any other tool, still counts as `tool_call`.

The pinned lines are unchanged: `SANDBOX_REFUSAL`, the `GIT_CONFIG_WARNING_LINE` strip, the sandbox-refusal `if`, `NEUTRAL_ITEMS` and `isRead`.

## Proof

- **Replay of 24 recorded real Codex 0.179 streams**, judged by main `150db4cd` and by this branch
  ([`raw/replay-before-after.json`](raw/replay-before-after.json), harness [`raw/replay-table.mjs`](raw/replay-table.mjs)):
  **32 beyond-reading entries before, 5 after**. The 5 that remain are genuine. In #26 round 1 and #27 round 1 the brief sat outside
  the repository: Codex named a path outside it, and in #27 round 1 hit a real "Access is denied". Read counts are unchanged in every stream.
- **Unit tests** (`projectos/agent/test/codexCliAdapter.test.ts`): 19 new, and 173/173 pass in the file. Run against main's
  `codexCli.ts`, the 5 tests of the new behaviour fail. The tests guarding against over-loosening pass either way: a real refusal record,
  forged ids beside a refusal header, pipelines, second statements, variables, subexpressions, other cmdlets, no record at all,
  a read outside the checkout, a second empty wrapper, a command with no wrapper open, a completion with no start, and wait calls
  with arguments, payloads or status.
- **Validators that pin this adapter:** `val-projectos-kernel-followup1a` PASS (88 mutations killed),
  `val-projectos-worker-codex-implementer1a` PASS (223), `val-projectos-worker-lifecycle-bounded1a` PASS.
- `typecheck:all` exit 0. The full validate, the agent and core suites, and the Codex review of this PR are in the PR body.

## Limits, stated plainly

- These rules read event shapes Codex 0.179 emits today. A new version can change them again: see the "harsh reality" note on issue #14.
- The wrapper accounting cannot prove *which* command belongs to which wrapper. It proves that the count of wrappers excused never
  exceeds the count of commands reported. A wrapper that ran something unreported while a surplus command existed would be excused.
  The read-only sandbox still enforces read-only either way. The `beyondReading` list is a tripwire for steering, not the boundary.
