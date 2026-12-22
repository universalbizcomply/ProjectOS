# Validator tiering, option B: evidence

Status: built and measured on branch `a9g/validator-tiering-b`. Not pushed. No PR.

Speed goal: not met. A docs-only change takes about 16 minutes, and an agent source change takes about 20 minutes. The goal was seconds to a few minutes. The cause and the next step are below.

## What changed

- `projectos/validators/tiers.json` is the durable tier data. It has one entry for each of the 185 registered validators. Each entry has a tier, a short description, read paths where needed, the measured time, and where the paths came from.
- Tiers:
  - `critical-fast`: 60 validators from the proposal, each under 5 seconds. Plus the new self-check. They always run.
  - `critical-heavy`: 32 validators from the proposal, each 5 seconds or more. They run only when a changed file is inside one of their read paths.
  - `affected`: 86 validators. They run only when a changed file is inside one of their read paths.
  - `full-only`: 6 validators. They run only in the full suite.
- `projectos/validators/change-validation.cjs` is the runner. It is run with `npm run validate:change`.
  - It collects changed files: committed since the base, staged, unstaged, and untracked.
  - By default, the base is the merge-base with `origin/main`. `--base <ref>` overrides it.
  - It prints one line per validator, with the reason it ran: `always`, `touched: <file>`, or `full fallback`.
  - It then runs the selected validators in one process, using `validate-all.cjs --only=...`.
  - It prints the totals and the wall-clock time. It exits non-zero on any failure.
- `projectos/validators/validate-all.cjs` has a new `--only=<names>` option for partial runs. With no option, the behaviour is the same as before. A partial run cannot record evidence. An empty or unknown list fails.
- `npm run validate` is unchanged. It is the full suite and it stays the authority.
- `npm run validate:nightly` is a new alias of the full suite.
- `projectos/validators/val-projectos-validate-change1a.cjs` is a new self-check, registered in the suite. It checks:
  - every registered validator is in exactly one tier;
  - a docs-only change selects the fast set plus validators that read docs;
  - an empty change runs only the fast set;
  - a file under no read path falls back to the full suite;
  - a registry name missing from `tiers.json` falls back to the full suite.
- `projectos/speed/cached-runner.cjs` has the new name added to its module mirror. The mirror check requires this. The cache semantics are unchanged.
- `.projectops/project-config.json`: the `speed-benchmark` entry is removed from `execution.checks`. Nothing else in that file changed.

## Measured times

All three timed runs were made on the same clean tree with `--base HEAD`. Each change was a real working-tree change:

| Case | Change | Validators run | Result | Wall clock |
|---|---|---|---|---|
| (c) No change | none | 61 (61 always) | PASS | 31.2 s |
| (a) Docs only | one new file under `docs/` | 78 (61 always, 9 critical-heavy, 8 affected) | PASS | 958.5 s (16.0 min) |
| (b) Agent source | one comment line in `projectos/agent/src/loop/verification.ts`, reverted after the run | 128 (61 always, 12 critical-heavy, 55 affected) | PASS | 1208.4 s (20.1 min) |
| Full suite (`npm run validate`) | whole tree, before the merge | 185 | 184 PASS, 1 FAIL (environmental, see below) | 1820 s (30.3 min) |
| Full suite, after merging main | whole tree | 185 | 184 PASS, 1 FAIL (same environmental failure) | 2589 s (43.2 min), on a busy machine |

Notes on the times:

- Each case ran once. The machine was shared with other validation work, so the times are rough.
- The timed runs were made before the merge of main. The merge did not change the validator registry: it still has 185 entries, all in `tiers.json`.

## Fail-safe rules

The full suite runs, and the reason is printed, when any of these holds:

1. The registry and `tiers.json` disagree. This covers a registered validator missing from the tiers, a tier entry that is not registered, a duplicate, an unknown tier name, or a bad path field.
2. A changed file is inside no read path of any `critical-heavy` or `affected` validator.
3. The base ref cannot be found. The runner then exits with an error and asks for `--base`. It does not silently pick a different base.

Two points about these rules:

- A changed file under no read path is only possible for a deep path that no validator names. Root-level files are covered by the `.` entries described below.
- The self-check tests rule 2 with a fixture, and with the real tiers using a deep unmapped path. Both fall back to the full suite.

## How read paths were read

- Heavy validators: the speed cache declaration (`projectos/speed/input-map.cjs`) where one exists. Otherwise, the one-time trace roots in `docs/evidence/VALIDATOR-TIERING-20261222/undeclared-trace-roots.json`.
- Affected validators: the paths already in the evidence `tiers.json`.
- A path `.` means files directly in the repository root. This is an inference. The trace records a read of a top-level file as `.`, and a read inside a folder as that folder. If that inference is wrong, a root-level change could skip a validator. The self-check covers the root-level case as a fixed rule.

## What still runs only in the nightly or full suite

- The 6 `full-only` validators, every time the full suite runs:
  - `validate-desktop-e2e`
  - `validate-wsl2-provider`
  - `validate-v2-closure-evidence`
  - `val-projectoshost-build-provenance1a`
  - `val-projectos-packaged-runtime-contract1a`
  - `val-projectos-release-workspace-freshness1a`
- Any heavy or affected validator whose read paths do not match the change.

## The 32 heavy validators (approved by the owner)

These are the 32 critical validators that took 5 seconds or more in the measurement. They no longer run on every change. They run when a change touches one of their read paths, and always in the full suite. Owner approval for this is in the decision card, "Option B ... the owner explicitly approves changing 'every change' for those 32".

Most of the 32 have wide read paths. Examples:

- 18 `val-cd-b4-*` validators read `projectos/host`. A docs-only change does not touch that folder, so they do not run for docs.
- The other 14 heavy validators have wide paths. Eight name `.` (root files). Others name `docs`, or broad `projectos` folders, or `projectos/agent/src` and `projectos/core/src` together with `projectos/credentials`. Several of these run on docs changes.

## Why the speed goal is not met

- The wide read paths described above.
- The root-file interpretation of `.`. Several heavy validators name `.`. A docs-only change touches some of them, because the docs folder is not the root.
- The timings in the table come from a shared machine.

The next step is option C in the proposal: narrow those read paths, and cache them, one validator at a time. Each narrowing needs proof that no read is missed. It is not done here.

## Item 5: `validate:change` as a governed check

Decision: not added to `execution.checks`.

Reason: the loop runs each configured check as a bare command with arguments (`configuredChecks()` in `projectos/agent/src/loop/verification.ts`). The phase base commit is in the brief, but the configured checks do not receive it. A check that uses the merge-base with `origin/main` would give a different base for each phase, so it is not deterministic.

What would be needed: the loop passes the phase base commit to configured checks, for example as an extra argument or an environment variable. Then `change-validation.cjs` must accept that base, and the config entry names it. This is a loop change, so it belongs in its own phase.

## Card 5: project-config.json and materialPlanInputs

- The active plan (`planMemory.planPath` in the config) does not list `.projectops/project-config.json` in its `staleness.materialPlanInputs`. Its inputs are the plan digest, the current-state file, and `docs/projectos-finish-phases.json`. So removing the entry does not stale the active plan.
- An older plan file, `.projectops/plan.json`, does list `project-config.json` as a material input. That plan is not the one named in `planMemory`. The owner should know this.

## Test and validator results

- Core vitest, on the merged tree: 119 files, 5149 tests, all pass.
- Agent vitest, on the merged tree: 149 files, 5033 tests. 5020 pass, 11 skipped, 2 fail. Three files fail:
  - `tenantSidecar.test.ts` fails in setup. It needs control-center dependencies, so this is environmental.
  - `degradedMode.test.ts` and `tenantReviewRound.test.ts` each fail one test. Both tests expect a temp path on the `C:` drive. This worktree sets `TEMP` to a different drive, as the brief requires. Both failures reproduce when run alone. These are environmental. Their source was not changed by this branch.
  - `pinnedValidators.test.ts` passed in the merged run. It also passed when run alone earlier.
- Full suite: 185 registered, 184 PASS, 1 FAIL. The failure is `validate-desktop-e2e`. It needs a production Control Centre bundle in `projectos/control-center/dist/assets`. Building that bundle in this worktree also fails, because the `@projectos/bridge-daemon` package has no built type output. This is environmental and not caused by the change.

## Limits, plainly

- The speed goal is not met. A docs-only change takes about 16 minutes. An agent source change takes about 20 minutes.
- The 32 heavy validators run on change only when their paths match. Their paths are wide, so most changes still select many of them.
- The `.` reading is an inference from the trace format. It is not proven.
- Each timing was measured once, on a shared machine.
- The branch is not pushed, and no PR is open.
