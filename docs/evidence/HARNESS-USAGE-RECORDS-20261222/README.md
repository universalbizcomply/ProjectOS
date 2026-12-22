# Harness usage records (Phase 2)

Card 8, approved 22 Dec 2026. Design points 6 and 7 of `docs/smart-harness-design.md`.

## What changed

Every model call that a ProjectOS adapter makes now writes one usage record. The record is one JSON line. It holds token counts, turns, wall time and the exit state. It never holds prompt text, response text, thread ids, credentials or local paths.

- The adapters are Claude (start, review, rejoin), Codex review, the Codex implementer, and Antigravity research. Each wraps its CLI call. The outcome is unchanged.
- A new command, `projectos usage summary`, prints tokens and turns per phase and role. It checks each phase against the Card 8 targets. It is read-only and makes no model call.
- `projectos/scripts/usage-baseline.mjs --usage <dir>` reads the records. This is the Phase 2 exit criterion. A review writes a record, and the baseline reads it.

## Where the records live

Records are not in the repository. They sit with the other installation state, outside every governed checkout:

```
<installation state>/usage/<project key>/YYYY-MM-DD.jsonl
```

- The installation state folder is the existing resolver's `ProjectOS/installation-state`. It reads LOCALAPPDATA, then XDG_STATE_HOME, then HOME. The test suite points these at a per-run folder, so tests are isolated.
- The project key is the tenant id and the project id joined by `__`, for example `no-tenant__<project>`. A value that is not a plain identifier is replaced by a short hash. No raw path is used.
- A call with no project, such as research, goes to `no-project`.

Records stay out of the checkout on purpose. A record written during a run would change the tree that the reviewer and the write-scope backstop judge.

## Record format

Schema `projectos.usage-record/1`. Fields:

`schema`, `ts`, `projectKey`, `phaseId`, `sessionId`, `role` (implementer, reviewer or researcher), `workerId`, `kind`, `costClass` (always `subscription` for these seats), `inputTokens`, `cachedInputTokens`, `outputTokens`, `thinkingTokens`, `turns`, `wallMs`, `exit`, `ok`, `round`.

- A count the CLI did not report is `null`. Nothing is guessed.
- `sessionId` is the loop's brief id. It is ProjectOS's own id, never a provider id.
- `round` is `null` from the adapter, because the adapter does not know the review round.
- Input follows the baseline's convention. Claude's input includes its cache write and read. Codex's input includes its cached input. Antigravity's input is taken as reported.

## Summary and the Card 8 check

Targets per governed PR, where a phase stands in for a PR:

- total input, all seats: at most 1,000,000;
- total uncached input, all seats: at most 150,000;
- reviewer turns: at most 6.

Each phase gets MET or OVER. A third word, INCOMPLETE, is used when a count is null. A sum with missing counts is only a lower bound. It can prove OVER, but it can never prove MET.

Sample output, built from the test fixture (six reviewer calls, each with 100 input, 80 cached, 10 output and 1 turn):

| Role | Calls | Input | Cached | Uncached | Output | Turns | Cost |
|---|---:|---:|---:|---:|---:|---:|---|
| reviewer | 6 | 600 | 480 | 120 | 60 | 6 | subscription (no metered cost) |
| **total** | 6 | 600 | 480 | 120 | 60 | 6 | |

Check: input MET (600 / 1,000,000); uncached MET (120 / 150,000); reviewer turns MET (6 / 6). **MET**

## Results

Run in the worktree on branch `a9g/usage-records`, with `TEMP` and `TMP` set to the D: drive.

- Typecheck (`typecheck:all`): exit 0.
- Core suite (`projectos/core`): 119 files, 5,149 tests, all passed. Core source was not changed by this work.
- Agent suite (`projectos/agent`): 147 files. 4,981 tests passed, 2 failed, 11 skipped (4,994 total). The failures are `degradedMode` (drive-relative path) and `tenantReviewRound` (8.3 short name). Both also fail on the untouched base. `tenantSidecar` fails in setup, as the brief says, because there are no control-center dependencies.
- New tests: `usageRecords.test.ts` (13) and `usageSummary.test.ts` (18), 31 in total, all passed. They cover one record per Codex, Claude and Antigravity call, the exact numbers, no prompt or response text, a failed write that changes nothing, a never-started call that writes nothing, the MET and OVER logic, the filters, and the baseline reading a record that a real review wrote.
- `pinnedValidators.test.ts` run alone: 11 of 11 passed.
- Validators: 31 run. 30 exit 0. `validate-desktop-e2e` fails because the Control Centre production bundle is not built in this fresh worktree. That is environmental.

## Validator amendments

- `val-projectos-worker-codex-implementer1a.cjs`: two mutation anchors (`adapter-reads-the-disk` and `codex-adapter-builds-its-own-findings-sentence`) matched the old `import type { System }` line. The anchor now reads `import type { ExecResult, System }`. The mutations and their checks are unchanged. 223 named mutations still killed.
- The WI-22 pin (`return withCleanupNote(outcome, cleanup);`) is kept verbatim. The record is written in a `finally` around it.

## Limits

- `round` is always null from the adapter.
- A metered record is marked "not priced here". No rate card reaches the adapter records. Every adapter seat is subscription-only in the committed registry.
- The project key reads the tenant registry from the working tree, not from committed bytes. The key is a folder label, not a gate.
- Live calls: none. Every test uses fakes or recorded output.
- `validate-desktop-e2e` was not made to pass. It needs a built Control Centre.
- Usage is stored locally only, as Card 8 asks. Nothing is pushed.
