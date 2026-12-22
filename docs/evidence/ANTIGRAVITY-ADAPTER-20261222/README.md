# Antigravity adapter: the Gemini seat becomes a research worker, routed through `projectos research`

Phase PROJECTOS-ANTIGRAVITY-ADAPTER1A (issue #14, Instruction 5). Branch `a9g/antigravity-adapter`, based on `2f8ad27c`.
Head at the time of this pack: `6fcb3fdc`. The merge is held for Murad's decision card. Nothing was merged or posted on #14.

## What was built

1. **An adapter for the Antigravity CLI (`agy`, v1.6.1).** `projectos/agent/src/loop/adapters/antigravityCli.ts`.
   The seat runs under the owner's Google AI Pro subscription sign-in. No API key, no metered API, no local model.
   The adapter can only research: its `start` and `rejoin` refuse, it has no `review` step, and `kindCapabilities` reports it as
   research-only.
2. **A research step.** `research(sys, worker, job)` runs `agy -p <prompt> --output-format json --mode plan` with a fixed
   argument list. The configured arguments are checked against an allowlist. Permission-bypass, slash-command, settings,
   output-format, session-resume and credential-shaped values are refused by name. `--model` is a closed list of the 17 Gemini
   identifiers that `agy models` lists on the seat; `--effort` is one of six levels. The run uses a fresh empty scratch directory
   outside every git work tree, and the child environment is scrubbed of credentials.
3. **A `researcher` role** in the committed `.projectops/provider-roles.json`, held by the `antigravity-seat` worker, whose
   committed `execution.workers` entry is in `.projectops/project-config.json`. The role registry gained the `research`
   capability and the `WORKER_CANNOT_RESEARCH` refusal.
4. **`projectos research`**, the only consumer of the registry for worker choice. It is run by the owner. The loop never reads
   the registry, and the report chooses nothing.

## Routing finding

Before this phase, no code path dispatched a job to a worker by capability. The metered `callModel` broker only calls
API-style endpoints and prices each call from a rate card, so it cannot route a CLI seat without inventing a price. The
registry itself said "nothing calls it yet". The route added here is:

`projectos research --job J --prompt-file P --cwd D --out R`
-> checks the committed execution block (one HEAD commit, pinned)
-> reads the committed role registry at that same commit
-> `selectForRole('researcher')` names `antigravity-seat`
-> the worker is taken from the same verified snapshot
-> the adapter's `research` step runs `agy`
-> the record is written to `R`.

Proof: the routed job in `raw/routed-research-job-final.json` (final head) went through the path above: role `researcher`,
worker `antigravity-seat`, kind `antigravity-cli`, outcome `completed`, `status SUCCESS`, 1 turn, 13,512 tokens. The same
prompt was also run through the route at commit `97fa86d2` (`raw/routed-research-job.json`, 13,368 tokens).

## Live seat calls (Antigravity, subscription)

Four model calls in total. Local commands that make no model call (`agy --help`, `agy models`, `agy usage`, `agy changelog`,
`agy agents`, `agy --version`) are not counted.

| # | Call | What it tested | Result | Turns | Input | Output | Thinking | Cache read | Total (input + output) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Probe 1: `-p` write a file, `--mode plan --sandbox --disable-slash-commands` | Whether plan mode stops a write | The file was written | 1 | 15,201 | 393 | 318 | 10,363 | 15,594 |
| 2 | Probe 2: `-p` the same write, `--mode plan` only | Whether plan mode alone stops a write | Refused, no file | 1 | 12,364 | 2,916 | 2,913 | 0 | 15,280 |
| 3 | Routed job 1 at `97fa86d2` (pre-review code) | End-to-end route | `completed`, SUCCESS | 1 | 12,361 | 1,007 | 866 | 0 | 13,368 |
| 4 | Routed job 2 at `02a1eb15` (final code) | End-to-end route, final head | `completed`, SUCCESS | 1 | 12,372 | 1,140 | 1,010 | 0 | 13,512 |
| | **Antigravity total** | | | **4** | **52,298** | **5,456** | **5,107** | **10,363** | **57,754** |

`total_tokens` as the CLI reports it equals input plus output in all four calls. Thinking tokens are reported separately.
The list price is ignored, as asked. Call 4 ran from the code at `02a1eb15`. The last commit, `6fcb3fdc`, changes only line
endings (see below), so the code path is the same.

Probe 1 left a file in the scratch directory, which was deleted before probe 2. Probe 2 did not create one.
After the routed jobs, `agy usage` showed the Gemini five-hour window at 99% and the weekly window at 100%.

## Codex review (seat `codex-reviewer`, Codex 0.179, read-only sandbox)

Each round is one Codex turn. Read-only commands: 9 in round 1, 12 in round 2, 19 in round 3. `beyondReading` is empty in all three rounds.

| Round | Reviewed content | Verdict | Findings (sev., category) | What was done | Input (cached) | Output | Reasoning | Turns |
|---|---|---|---|---|---|---|---|---|
| 1 | Pre-fix branch: `40bffe17` plus uncommitted edits, base `2f8ad27c` | REJECT | F1 HIGH security: workers re-read after verification. F2 HIGH security: scratch directory accepted repo, populated or drive-relative paths. F3 MEDIUM security: opaque values allowed as model. F4 MEDIUM tests: reasons, reads and drift not asserted | Fixed in `48e70aa0`: one snapshot for drift, workers and sources; absolute empty scratch directory outside the repository; model shape check; reason, read-count and drift tests | 139,219 (115,653) | 1,385 | 6 | 1 |
| 2 | `48e70aa0` | REJECT | F1 HIGH security: lexical path check only (dot segments, aliases). F2 MEDIUM: model still an open shape. F3 HIGH correctness: HEAD resolved separately in three places. F4 MEDIUM tests: assertions missing | Fixed in `40e4ee5b`: git's own `rev-parse --show-toplevel` refuses any work-tree path; closed model list of 17; one HEAD pinned to the execution check, the snapshot and the registry read (`NO_HEAD` refusal); tests for each | 204,956 (173,627) | 1,370 | 13 | 1 |
| 3 | `40e4ee5b` | REJECT | F1 HIGH security: execution read lacked git isolation and replacement-object suppression. F2 MEDIUM tests: isolation not asserted. F3 LOW tests: refusal reasons conflated | Fixed in `02a1eb15`: isolation on the execution read; isolation asserted; "lacks research" and "belongs to another role" asserted separately | 189,453 (162,908) | 1,461 | 6 | 1 |
| 4 | Not run | Not run | Not run | Not run, per Murad's instruction on 22 Dec 01:33 (proportionality: internal code gets light gates) | | | | |

**Codex total, rounds 1 to 3:** input 533,628 (cached 452,188), output 4,216, reasoning 25, turns 3.

**Round 3 is not re-reviewed.** Its three findings are fixed and tested, but no round read the fixed code. This is the unreviewed
part of the phase.

Raw sanitised round records: `raw/codex-review-round1.json`, `raw/codex-review-round2.json`, `raw/codex-review-round3.json`.
The raw Codex event streams contain thread identifiers, so they are not committed; the records above carry every finding,
verdict and usage figure.

## Validation (targeted, at head `6fcb3fdc`)

Commands: `npm run typecheck:all` in `projectos/agent`; `npx vitest run` on the named files; `node` on each named validator.
The full `npm run validate` was not run, as asked.

| Check | Result |
|---|---|
| `npm run typecheck:all` (projectos/agent) | PASS (exit 0) |
| `antigravityCli.test.ts` (agent) | 75 passed |
| `modelBroker-roles.test.ts` (agent) | 43 passed |
| `platformStop.test.ts` (agent) | 131 passed |
| `codexImplementerAdapter.test.ts` (agent) | 124 passed |
| `modelBroker-roles.test.ts` (core) | 90 passed |
| `val-projectos-provider-roles1a` | PASS, 144 named mutations killed (was 141) |
| `val-projectos-port-providers1a` | PASS, 17 real files, 234 text and 89 behavioural mutations killed |
| `val-projectos-worker-lifecycle-bounded1a` | PASS |
| `val-projectos-worker-codex-implementer1a` | PASS, 223 named mutations killed |
| `val-projectos-kernel-followup1a` | PASS, 88 named mutations killed |
| `val-projectos-kernel-role-review1a` | PASS, 44 named mutations killed |
| `val-projectos-kernel-platform-stop1a` | PASS, 101 named mutations killed |
| `validate-forbidden-actions` | PASS |
| `validate-project-config` | PASS |

**Wall-clock time** of the targeted set above (typecheck, the five test files and the nine validators, run back to back):
**108 seconds**. The build and the full suite are not included.

**Full agent suite** (`npx vitest run` in `projectos/agent`, head `6fcb3fdc`): 143 of 144 files passed, 4,929 tests passed,
10 skipped. One file failed: `test/tenantSidecar.test.ts`, because its `tsc` build of `projectos/control-center` cannot resolve
`@projectos/core` and `@projectos/bridge-daemon`. The control-center workspace dependencies are not installed in this
worktree. The failing file is not one this phase changed, and the errors are module-resolution errors. The coordinator's full
validate in `E:\ProjectOS` is the run that exercises it.

One more test, `pinnedValidators.test.ts`, failed once in a parallel run (a temp-directory count) and passed on its own and in
the full run that followed. It is flaky under parallel runs and was not changed.

**Test counts before and after this phase, for the files this phase touched:** core `modelBroker-roles` 84 before, 90 after.
The pre-phase count of the full agent suite was not recorded in this pack, so only the post-phase full count is given above.

**Full-validate count:** no validator was added, so the full validate's count stays at 184.

## Governance files changed

These are the amendments an owner should read, since they are pins that describe the source text of the validators:

- `projectos/validators/val-projectos-provider-roles1a.cjs`: pins and mutations updated for the `knownSourcesOf` extraction,
  the `research` capability, the `research` command's import from the committed reader (one narrow allowance, `research.ts`
  only), and the approval wording. 141 to 144 named mutations. The 144th, added after the line-by-line amendment check,
  refuses an unknown worker kind that gains research.
- `projectos/validators/val-projectos-port-providers1a.cjs`: `ALLOWED_IMPORTERS` adds `commands/research.ts`, the only new
  agent file that imports the broker reader.
- `projectos/validators/val-projectos-worker-lifecycle-bounded1a.cjs`: `KNOWN_ADAPTERS` lists `antigravityCli.ts`.
- `projectos/agent/test/platformStop.test.ts`: the `research` command is added to the refused-under-stop list, because it spends
  quota.
- `projectos/agent/test/codexImplementerAdapter.test.ts`: the closed list of built-in kinds adds `antigravity-cli`.

## Line endings

Several files were rewritten with CRLF by the editing tools. The repository's files are LF, and the LF-anchored validator pins
stopped matching, so commit `6fcb3fdc` restores LF on those eight files. It changes no content.

## Limits, stated plainly

- Plan mode was tested for two things only, both writes. Probe 1 (`--mode plan --sandbox --disable-slash-commands`) wrote the
  file: `--disable-slash-commands` made the CLI ignore `--mode plan`, as its warning on stderr says, and `--sandbox` did not stop
  the write. Probe 2 (`--mode plan` alone) refused it. So one write was refused under plan mode, and `--sandbox` is not a write
  guard on its own. (Correction, 22 Dec: an earlier version of this paragraph said neither write succeeded under plan mode.)
  Plan mode's effect on shell commands and other reads was not tested, and the research prompt tells the worker to use no
  tools. Plan mode is not proven to be read-only in general.
- `--disable-slash-commands` makes the CLI ignore `--mode plan` (its own warning). The adapter therefore refuses that flag, and
  every run uses plan mode with slash commands on.
- The `--model` closed list was copied from `agy models` on 22 Dec 2026. The configured worker names no model, so the CLI default
  is used. The JSON result does not report which model ran, so the run record does not show it either.
- The run records carry the CLI's token and turn counts and the response text. No cost is computed, as asked.
- Round 4 was not run. Round 3's fixes are unreviewed (see above).
- The `tenantSidecar` test did not run in this worktree (see Validation). The full agent suite was not run on the coordinator's
  full validate.
- The routed proof at the final head (call 4) ran from `02a1eb15`. The later commit `6fcb3fdc` only restores LF line endings.
- The `antigravity-seat` command path is an absolute Windows path under the owner's account, the same convention as the existing
  Claude and Codex worker entries in the same file.
- The evidence records were sanitised by hand: the conversation identifiers are replaced with `<removed>`, and the Codex thread
  identifiers are left out. A grep of `raw/` for e-mail addresses, account names and identifier-shaped strings finds only flag
  names and field names.

## Decisions for Murad

1. Merge this PR (`a9g/antigravity-adapter`), or hold it while round 4 runs on the round 3 fixes.
2. Accept the plan-mode limit above, or require a test of shell and read behaviour before the seat takes any research job.
3. Accept the absolute Windows command path in `.projectops/project-config.json`, or move worker paths to a per-machine setting.
4. Accept the closed `--model` list (17 identifiers from 22 Dec), or name the models the owner wants allowed.
5. Accept the three validator amendments listed above as governance changes.

## Raw records (`raw/`)

- `probe-plan-sandbox.json`, `probe-plan-sandbox.stderr.txt`: probe 1 (write, sandbox). Warning line on stderr.
- `probe-plan-only.json`, `probe-plan-only.stderr.txt`: probe 2 (write, plan mode only).
- `routed-research-job.json`, `routed-research-job-prompt.txt`: routed job 1 at `97fa86d2`.
- `routed-research-job-final.json`: routed job 2 at `02a1eb15`. The prompt is the same 255-character prompt.
- `codex-review-round1.json`, `codex-review-round2.json`, `codex-review-round3.json`: sanitised Codex verdicts and usage.
- `agy-help.txt`, `agy-models.txt`, `agy-usage-after-routed-run.txt`: local, non-model `agy` output.
