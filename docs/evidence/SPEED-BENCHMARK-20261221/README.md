# Evidence: speed benchmark fix (A9G, 21 December 2026)

Murad approved this fix on issue #14 ("approve the speed benchmark fix"). The Instruction 4 rules apply:
- a Codex gatekeeper review is recorded end to end;
- the merge is held for Murad's approval card;
- no target is weakened unless the reason is recorded.

**Result: no target was changed. The warm-up now finishes, but data-only and targeted cannot meet their targets with today's suite.** The numbers are below, and that decision is Murad's.

## The failure

On main `8dd2b541`, `node projectos/speed/benchmark.cjs` exited 1, with 4 of its 5 standards not proven ([`raw/before-benchmark-main-8dd2b541.log`](raw/before-benchmark-main-8dd2b541.log)).
- The warm-up hit its limit (`Warm-up: 900080ms`), so standard 1 reported `suite-cache-not-established`.
- The data-only and targeted samples ended in `ETIMEDOUT`.
- A second run kept the first run's 142 cache entries and hit the same limit (`Warm-up: 900077ms`, [`raw/before-benchmark-run2-STOPPED.log`](raw/before-benchmark-run2-STOPPED.log)).

## Root cause

**1. 41 of the 184 validators declared no inputs, so the cache could never answer for them.** `projectos/speed/input-map.cjs` was written when the suite had 141 modules, and every validator added since was missing from it. The cache treats a missing declaration as "coverage none, always run". That rule is correct, because it fails toward running. But it meant every cached run (the warm-up, a data-only sample, a targeted sample) re-ran all 41.

The 184 validators were timed on the A9G in one process, the way the cached runner runs them ([`raw/per-validator-timing-before.json`](raw/per-validator-timing-before.json), harness [`raw/time-validators.cjs`](raw/time-validators.cjs)):

| Set | Validators | Time |
|---|---|---|
| Whole sweep | 184 | **2,084,028 ms** (34.7 min) |
| Undeclared, always re-run | 41 | **1,262,665 ms** (21.0 min) |
| Declared, cacheable | 143 | 821,363 ms |

The 41 always-run validators take longer than the 900,000 ms bound on their own, so no cached run could finish inside it. The heaviest are:

| Validator | Time (ms) |
|---|---|
| `val-projectos-port-context1a` | 267,595 |
| `port-mcp1a` | 194,525 |
| `port-research1a` | 169,422 |
| `memory-provenance1a` | 109,607 |
| `memory-stores1a` | 84,821 |
| `port-skills1a` | 77,473 |
| `skills-adopt1a` | 56,502 |
| `tenant-rls1a` | 56,049 |

**2. The warm-up shared the 900,000 ms sample bound.** This second defect made the first one fatal. The warm-up is explicitly not a measurement: its only job is to write the suite entry, and it could not finish a full cold sweep inside that bound.

Neither defect is specific to the A9G. When the benchmark last passed every standard, the suite had 141 modules ([`docs/speed/readiness-remediation.md`](../../speed/readiness-remediation.md): data-only 4,081 ms, targeted 52,246 ms).

## The change

### 1. `projectos/speed/benchmark.cjs`: the warm-up gets its own bound

`WARM_UP_BOUND_MS = 7,200,000` (2 hours) applies to the warm-up only. `SAMPLE_BOUND_MS` keeps 900,000 ms for every timed sample. **No target in `TARGETS` changed, and the scorer is unchanged.**

### 2. `projectos/speed/input-map.cjs`: 11 of the 41 declared, 30 always run

**The rule:** a validator is declared only when five things hold:
- every read it makes was traced in its own process;
- it starts no process that reads the repository;
- its verdict does not depend on the clock;
- every path it probes or follows lies inside its declaration;
- caching it saves at least a second.

**How each declaration was built.** Each declared list is the union of two sets:
- the repository roots the trace saw it read ([`raw/trace-validator-reads.cjs`](raw/trace-validator-reads.cjs); per-validator result in [`raw/trace-roots-41.json`](raw/trace-roots-41.json));
- the roots its source names.

`.projectops` is declared only where the trace saw a real read (boot-continue1a and provider-roles1a). Elsewhere a source mention of `.projectops` is a fixture path, a mutation string or a pinned line.

**30 stay undeclared, so the cache always runs them.** That is the correct outcome for a validator whose answer does not depend on file content alone:

| Reason | Validators |
|---|---|
| Reads git's index or ignore state | port-credit1a, port-search1a, port-providers1a, port-mcp1a, port-research1a, memory-stores1a, memory-provenance1a, context-manager1a, resume1a |
| Asks git to resolve an abbreviated commit | skills-adopt1a |
| Does its work in a child process the trace cannot see | port-agents1a, port-computer1a, tenant-rls1a |
| Its traced run did not pass, so its reads are not fully known | tenant-credentials1a |
| Probes paths that must not exist | validate-speed-validation-cache |
| Asserts an elapsed-time limit, so machine load can change its verdict | port-skills1a, memory-exit-proof1a |
| Takes under a second, so a cache hit saves nothing worth the risk (1,777 ms together). These include watchdog-core1a, which follows paths named in a config file, and v2-closure-evidence, which requires a former report to be absent | host-store-custody-10i, host-review-path1b, boot-continue1a, watchdog-core1a, host-state-activation-wiring-10h, validate-v2-closure-evidence, validate-wsl2-provider, kernel-role-review1a, kernel-cost-cap1a, kernel-platform-stop1a, kernel-followup1a, memory-owner-commands1a, proposal-door-wiring1a |

**The 11 declared:** port-context1a, port-routines1a, connector-contract1a, port-memory1a, provider-roles1a, tenant-csp1a, port-approvals1a, worker-codex-implementer1a, tenant-principal1a, stage4-exit-proof1a and tenant-contract1a. Each takes at least 1 s, and none loads `child_process`. Every path they probe for existence lies inside their declaration.

Together these 30 cost **900,784 ms** per cached run, against 1,262,665 ms before ([`raw/projection-after.json`](raw/projection-after.json)).

### 3. `projectos/speed/validation-cache.cjs`: directory digests leave out nothing a validator can read

The independent review found these gaps one round at a time. Each one could have let a cached pass replay after a change the uncached runner would reject.

**Links**
- Any symbolic link or junction, at any depth under a declared path, means no coverage, so the validator runs. Links used to be silently skipped.
- The same applies to any path component from the repository root down to the declared input.
- Links are checked before any exclusion, so a link cannot hide behind an excluded name.

**Directories**
- Directories are entries in the digest, so an empty directory appearing changes the key.
- An unreadable directory gives no digest, so the validator runs. It used to hash like an empty one.

**What is excluded.** Excluded directories still count in the digest as present; only their contents are not read.
- The four package install directories (`projectos/agent`, `projectos/bridge/daemon`, `projectos/control-center` and `projectos/core`, each with its `node_modules`), matched by path. Any other `node_modules` is hashed, because several validators walk source and evidence trees without skipping one.
- The repository's own `.git` and the cache's own directory, both matched by path. A nested `.git` is hashed.
- A file with an excluded name is hashed like any other file.
- **`target` is no longer excluded.** Validators scan any package's `src`, including one under a directory called `target`, and no marker file proves a tree holds only build output. The Cargo build directory (`projectos/host/service-host/target`) is 596 files, 235 MB. Hashing `projectos` with it included takes about 3.0 s, against 1–2 s without it. A Rust rebuild now misses the cache, which errs toward running.

**Environment.** Validators run inside the runner's own process. So the environment fingerprint now also records:
- `process.features.typescript`, because some validators refuse to pass without type stripping;
- `process.execArgv`, as JSON so argument boundaries are kept;
- `NODE_OPTIONS`;
- the system temporary directory, because validators using `lib/scratch.cjs` make their scratch trees there.

**Paths and entries**
- Only the platform separator is rewritten in digest paths. A literal backslash in a POSIX file name stays part of the name.
- Each input digest is prefixed with its type (`dir:` or `file:`), so a file holding a directory's serialised digest input does not key like that directory.
- A special entry (a FIFO, socket or device) means no coverage. It has no fixed content to hash, yet a validator may read it.
- A name that does not round-trip through UTF-8 means no coverage, since it could alias another directory.
- A tree of only empty directories gives no digest, so its validators run.

The directory rules were tested on scratch trees ([`raw/compare-digests.cjs`](raw/compare-digests.cjs), output in [`raw/digest-rules.log`](raw/digest-rules.log)). A change inside each of these changes the digest:
- a plain `target/src`;
- a Cargo-marked `target/src`;
- a nested `.git`.

A change inside `projectos/core/node_modules` still does not change it; that is a known limit, listed below. Hashing `projectos` on the real worktree takes 1,434 ms.

The after-fix benchmark below was run on the final code commit, from a cold cache.

### 4. `projectos/validators/validate-speed-validation-cache.cjs`: a parser fix

This is the one validator changed. It now strips `//` line comments before splitting the two MODULES arrays.
- **The defect:** a name after a comment line was glued to the comment's text, and a comma inside a comment split it again. validate-all parsed to 255 entries, not 184.
- **Why nobody noticed:** the registry-sync check passed only because both arrays were garbled the same way.
- **Why it had to change:** the new declarations read as "unknown validator" (35 errors).
- **After the fix:** both arrays parse to the same 184 names, and the validator reports 0 errors. No check was removed or loosened, and no validator pins this file.

### Not changed

- `validate-all.cjs`, the uncached authority.
- Every other validator.
- Every pinned line in `cached-runner.cjs`, including its MODULES list.
- The targets and the scorer.

## After the fix

Run on head `54909727` from a cold cache, 21 Dec 22:30 to 22 Dec 00:25 ([`raw/after-benchmark-54909727.log`](raw/after-benchmark-54909727.log)). `benchmark.cjs` exited 1, with 3 of the 5 standards not proven. **Another session was running `validate-all` and `vitest` on this machine throughout, so the timed samples carry that load.**

**The warm-up now finishes:** 1,639,388 ms, inside its own 7,200,000 ms bound. On main it was killed at 900,080 ms. So the root-cause defect is fixed.

| Standard | Target | After (median of 3) | Before, on main `8dd2b541` | Result |
|---|---|---|---|---|
| warmUnchanged | 2,000 ms | **96 ms** (104, 96, 94) | not measured: `suite-cache-not-established` | **MET** |
| dataOnly | 5,000 ms | 858,713 ms (892,263, 858,713, 815,234); 78 validators run | not measured: `ETIMEDOUT` | MISSED |
| targetedSource | 60,000 ms | not measured: every sample hit the 900,000 ms bound; 121 validators run | not measured: `ETIMEDOUT` | not proven |
| doctor | 10,000 ms | **437 ms** (501, 437, 333) | 416 ms | **MET** |
| gatekeeperReplay | 2,000 ms, zero spend | 5,020 ms (15,839, 4,787, 5,020); provider ledger unchanged | 2,246 ms | MISSED |

Notes on the results:
- **data-only and targeted** behave as the projection said: they are slower than their targets by two orders of magnitude, because of the always-run validators (see "What still needs Murad").
- **One validator failed under load.** `val-projectos-port-skills1a` failed inside the cached runs: the suite entry records `passed: false`, and the data-only samples exited 1. It is one of the clock-bound validators kept always-run. Run alone afterwards on the same head, it passes (exit 0, 106 s, 21 rules, 448 mutations killed). Its elapsed-time budget is not met under concurrent load. That is the verdict-depends-on-the-clock behaviour this change refuses to cache.
- **gatekeeperReplay** was 2,246 ms on main without the concurrent load, and this change does not touch it. Both runs miss the 2,000 ms target.
- **Other checks on this PR:**
  - `speedBenchmarkScorer.test.ts`: 52/52 passed.
  - The 29 validators that reference `projectos/speed`: 29/29 passed on `c0ba7001` ([`raw/speed-validators-c0ba7001.log`](raw/speed-validators-c0ba7001.log)). Later commits change only `validation-cache.cjs`, which only `validate-speed-validation-cache` and `validate-all` reference.
  - `validate-speed-validation-cache` passes on every revision.
  - The digest-rule test passes all 6 of its checks.
  - The full `npm run validate` is run on the PR head by the parent seat.

## What still needs Murad

1. **data-only (5,000 ms) and targetedSource (60,000 ms) cannot be met with today's suite, on any machine that runs these validators at this speed.** The 30 always-run validators alone take about 900 s per cached run. The projection ([`raw/projection-after.json`](raw/projection-after.json)) is:

   | Standard | Validators run | Projected time |
   |---|---|---|
   | data-only | 66 | 1,220,096 ms |
   | targeted | 115 | 1,283,040 ms |

   Both are over the 900,000 ms sample bound, so those samples time out. Most of the always-run time is three mutation-heavy port validators that ask git for tracked files: port-mcp, port-research and memory-provenance. **No target was changed.** Options for a decision card:
   - (a) make the heavy validators faster, for example by running mutation suites only when their own sources change;
   - (b) give these validators a git-index-aware key (hash `git ls-files -s` output), so they can be cached soundly;
   - (c) re-scope the two surfaces or targets to today's suite, with Murad's approval and the reason recorded;
   - (d) take the benchmark out of the per-phase governed checks until (a) or (b) lands.
2. **gatekeeperReplay** measured 2,246 ms against its 2,000 ms target on main before this change, and this change does not touch it. See the after results.
3. **A validator was changed despite "don't change other validators' logic".** `validate-speed-validation-cache.cjs` now strips comments before parsing. Without that, the registry check reads 255 garbled names. No check was weakened.
4. **Known cache limits that predate this change**, recorded rather than fixed:
   - The contents of the four package install directories are not hashed, so a dependency change is keyed only through each package's manifest and lockfile. A validator that loads `projectos/core/node_modules/typescript` (port-approvals, port-routines) depends on that.
   - 21 validators declared before this change call git, so they share the git-index limit.
   - The 143 declarations made before this change were not re-audited against the new rule. One was found wrong afterwards, by the validator tiering review (PR #33): `validate-ci-workflow-template` walks the whole repository for a `.github/workflows` directory, but was declared only on the schema, template, example and source roots. It is now undeclared, so the cache always runs it (fail toward running). The results above were measured before this fix; it adds one fast validator to every cached run.
   - `validate-all.cjs` stays uncached and is the authority.

## Codex gatekeeper review

The reviewer was `codex-reviewer` (standalone Codex 0.179.0, subscription seat). It was resolved from the committed `.projectops/project-config.json` through `resolveReviewer` and driven through the adapter's own `reviewInstruction` → `codexReviewPrompt` → `codexReviewArgv` → `parseReviewerVerdict` ([`raw/review-diff.mjs`](raw/review-diff.mjs)).

Each round reviewed the whole uncommitted diff against main `150db4cd`, in a separate read-only checkout. Every record is sanitised: identifiers are removed and local paths masked (`raw/codex-review-N-VERDICT.json`).

| Round | Verdict | Findings | Fixed in |
|---|---|---|---|
| 1 | REJECT | git-index validators made cacheable; whole-repository list follows links | `bb037e3f` |
| 2 | REJECT | ten validators undeclared against the brief; directory hashes skipped links | `4fe3b718` |
| 3 | REJECT | empty directories not hashed; a link target does not cover its contents; cache directory excluded by name | `b3232d65` |
| 4 | REJECT | skills-adopt resolves an abbreviated commit; unreadable directories hashed as empty | `7cffe56d` |
| 5 | REJECT | port-agents and port-computer work in untraced children | `d438abf9` |
| 6 | REJECT | validate-speed-validation-cache probes absent paths; links in intermediate path components | `441b2b62` |
| 7 | REJECT | files named `target` skipped; exclusions checked before links | `8b96816f` |
| 8 | REJECT | `target` contents unread under scanned trees; POSIX backslash folding | `acd88a00` |
| 9 | REJECT | nested `.git` contents unread | `acd88a00` |
| 10 | REJECT | type-stripping flag not in the fingerprint; Cargo markers can be planted | `acd88a00` |
| 11 | REJECT | clock-bound validators declared; `node_modules` unread inside evidence trees | `8faffd06` |
| 12 | REJECT | watchdog-core follows config-named paths; v2-closure-evidence requires an absent file | `89ade8f4` |
| 13 | REJECT | file and directory inputs could share a key | `c0ba7001` |
| 14 | REJECT | special entries (FIFOs) hashed without content | `ebea614e` |
| 15 | REJECT | a tree of only empty directories got a key; names that do not round-trip through UTF-8 could alias | `9420d6d3` |
| 16 | REJECT | the temp directory is not fingerprinted; `execArgv` joined with spaces | `61ce69bf` |

Every finding was a real gap, and each was fixed by failing toward running: the validator is undeclared, or the tree gives no coverage. None was fixed by weakening a check.

**The review did not converge to APPROVE within 16 rounds.** The findings moved from real declaration errors (rounds 1–5, 11–12) to ever narrower edges of the directory digest and the environment fingerprint (POSIX byte names, FIFOs, temp-directory moves). The fixes for round 16 (`61ce69bf`) have not themselves been reviewed. Whether to run more rounds, or to accept the cache's stated limits, is part of Murad's approval card. Until then, `validate-all.cjs` (uncached) stays the authority for every merge.
