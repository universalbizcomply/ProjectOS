# Evidence pack: decision inbox Phase 3 (internal producers), 22 December 2026

Phase 3 of `docs/decision-inbox-design.md` (§10, "Producers, internal first"). Internal producers now raise cards:
a failed or broken check, a missing or unreadable check record, and a seat that is signed out or at its usage cap.

**Exit criterion (§10):** a deliberately broken validator and a signed-out seat each produce one plain-English card,
once, deduplicated. Both are tested. The broken validator runs through the loop's own runner on a real checkout.

**Scope held.** No loop behaviour changed. No file under `projectos/validators/` changed. No `.projectops/` config,
`provider-roles.json` or validator pin changed. No model call, no seat run, no network call beyond `npm ci`.

## What changed

- **Producers in core.** Pure functions turn three situations into card drafts. The owner-facing words are fixed
  templates. Each summary passes the plain-English check. Tool output is never copied into a card. A seat's text is
  read once and reduced to one of two closed values.
- **Store.** `raiseCard` writes under the tenant's single lock. An identical waiting card is returned and nothing is
  written. A changed card of the same issue is voided first, then one new card is issued.
- **Observers in the agent.** They read a check record that a run already wrote, or a seat output the owner hands in.
  They raise cards through the store. They run nothing.
- **Command.** `projectos inbox observe --evidence <record.json>` and
  `projectos inbox observe --seat <claude-code|codex> --output <file>`.
- **Stop rule.** `observe` writes, so it is refused under a platform stop, like the other writes.

## Files

| File | Change | Lines (added / removed) |
|---|---|---|
| `projectos/core/src/inbox/producers.ts` | new: producers, templates, seat classifier | +218 |
| `projectos/core/src/inbox/index.ts` | exports the producers | +2 / -1 |
| `projectos/core/test/inbox/producers.test.ts` | new: 13 tests | +141 |
| `projectos/agent/src/inboxStore.ts` | `raiseCard`, issue key, void-then-issue | +57 |
| `projectos/agent/src/inboxProducers.ts` | new: observers for check records and seat output | +173 |
| `projectos/agent/src/commands/inbox.ts` | `observe` sub-command, usage, header | +48 / -3 |
| `projectos/agent/src/cli.ts` | help line names `observe` | +1 / -1 |
| `projectos/agent/test/inboxProducers.test.ts` | new: 21 tests, one on a real checkout | +418 |
| `projectos/agent/test/inboxCommand.test.ts` | Phase 2 help and stop expectations name `observe` | +2 / -2 |
| `projectos/agent/test/platformStop.test.ts` | two `observe` rows added to the refused list | +2 |
| `docs/evidence/INBOX-PHASE3-20261222/README.md` | this file | new |

Totals for the code change: 10 files, 1,059 insertions and 7 deletions, before this file.

## Tests

Full suites, run after the last code change:

| Suite | Result |
|---|---|
| core (`npm test`) | 119 of 119 test files passed. 5,143 of 5,143 tests passed. About 8 s. |
| agent (`npm test`) | 143 test files passed. 1 test file failed (see below). 4,875 tests passed, 10 skipped. About 253 s. |
| agent (`npm run typecheck:all`) | passed, no errors (source and tests) |
| core (`npm run typecheck`, `npm run build`) | passed |

The one failing agent file is `test/tenantSidecar.test.ts`. It fails in its setup, before any test runs. The setup
builds `projectos/control-center`, and that package has no installed dependencies in this worktree. The file does not
touch the inbox. I did not install the control-center packages, because this phase asked for `npm ci` in core and
agent only. The fix is to run `npm ci` in `projectos/control-center` and rerun that file.

The known flake, `pinnedValidators.test.ts`, did not fail in either full agent run. The first full run overlapped
with the targeted validator runs below, which were started while it was still going. The second full run ran alone.

Targeted runs, after the last change: `inboxCommand`, `inboxProducers` and `platformStop`, 3 files, 227 tests, all passed.

## Validators

Targeted only. The full `npm run validate` was not run.

Chosen by grep: every validator in `projectos/validators/` whose source mentions `inbox`, except `validate-all.cjs`
(the full run), plus `validate-no-secrets.cjs`. Each was run as `node projectos/validators/<name>.cjs`.

| Validator | Exit | Wall clock | Result |
|---|---|---|---|
| `validate-no-secrets.cjs` | 0 | 0.3 s | PASS |
| `val-projectos-file-inbox-inert1a.cjs` | 0 | 0.1 s | PASS |
| `plan-discovery-engine.cjs` | 0 | 0.1 s | no output: this is a library module with no self-run, so it only proves that it loads |
| `val-cd-b4-control-centre-window-observation-bridge1a.cjs` | 0 | 5.9 s | PASS |
| `val-cd-b4-sealed-expected-window-facts1a.cjs` | 0 | 16.7 s | PASS |
| `val-projectos-host-review-path1a.cjs` | 0 | 0.2 s | PASS |
| `val-projectos-port-computer1a.cjs` | 0 | 30.6 s | PASS (345 scenarios; 306 behaviour and 120 text mutations killed) |

### Full validate, and the fix it found

The full `npm run validate` on `b6aa6c12` gave **182 of 184 PASS, 2 FAIL**. Core tests passed (119 files, 5,143), and agent tests passed (144 files, 4,885). The grep above had missed both failing validators, because neither mentions `inbox`:

- `val-projectos-port-providers1a`, rule PP-24: an importer outside the model broker module.
- `val-projectos-provider-roles1a`, rule PR-8: the model broker imported outside its allowed files.

Both had the same cause. `producers.ts` imported the broker's `FailoverReason` type from `../modelBroker/cooldown.js`. The fix is in the new code, not the validators: the import is gone, and `seatFailureOfReason` now takes the reason as a plain string and matches the broker's names as text. No validator was changed. After the fix, both validators pass (17 s and 8 s), and the inbox tests pass (core 52, agent 227). The second full validate is reported on the PR.

**Lesson for targeted runs:** picking validators by a word in their source misses boundary validators that guard what a file imports. A change that adds an import must also run the import-boundary validators.

## Design choices

1. **Observe, do not hook.** The loop is not touched. A producer reads a record a run already wrote. The owner, or a
   script, runs `projectos inbox observe` after a run. Wiring into the loop would change its behaviour, so it is left
   for a later decision.
2. **The issue is kind, project, phase and rule.** Re-raising an issue with the same payload and the same source
   leaves the waiting card. A changed payload, or a changed source (such as a new run's record), voids the waiting
   card and issues one new card.
3. **Void first, then issue.** If a failure falls between the two steps, no waiting card is left for that issue, and
   the next raise issues it again. The other order could leave two waiting cards for one decision.
4. **Templates only.** Card wording is fixed text. The check id and the tool text are never in the wording. The check
   id goes into the source reference. A check id that is not a plain token is refused.
5. **Evidence references are relative.** A record path inside the checkout is stored relative to it. A path outside
   the checkout is refused and not read. No local absolute path reaches a card.
6. **Two named seats.** `claude-code` and `codex`, the two seat kinds the provider configuration names. No other seat
   raises a card.
7. **Two seat failures.** A sign-in failure and a usage-cap failure. The broker's own reason codes map to them:
   `authentication`, and `rate_limit` or `upstream_rate_limit`. Other failures raise nothing in this phase.
8. **Pass is silence.** A passing check writes nothing: no lock, no card, no store write.

## Limits, stated plainly

- **Not automatic.** A broken validator raises a card only when someone runs `projectos inbox observe` on its record.
  Nothing runs it on each check.
- **Sign-in detection is a guess.** The seat classifier matches common wording such as "not logged in" and "usage
  limit". I could not check this against real signed-out output from the seats, because no seat was run. A real
  message may read differently, and then no card is raised. This needs one real check on a machine where a seat is
  signed out. It can also be wrong the other way: the pattern matches a bare `401` or the word "unauthorized" anywhere in
  the output, so an unrelated message can raise a false "signed out" card. That card is low risk, since it asks only for
  a sign-in, but it should be narrowed after the real check.
- **A later pass does not clear a card.** A passing run writes nothing, so an older failure card stays waiting until
  it is decided or expires. This follows the "pass is silence" rule, and it means the owner may see a stale card.
- **Missing evidence is only detected for a named record.** The producer detects a record that is missing or
  unreadable at the path it is given. It does not detect a push that ran without checks. That detector is part of
  the local CI design and is not built here.
- **The broker seam is a function only.** `observeSeatRefusal` exists and is tested. The loop does not call it.
- **Each new run is a new card.** A new run writes a new record, so its failure voids the old card and issues one
  new one. The owner still sees one waiting card per issue.
- **Not checked here.** The Control Center screen (Phase 4). The plain-English rules as a separate validator, which
  the design puts in a later phase. Behaviour on a second machine.
- **Some validators were not run.** Every validator outside the grep set, and the full `npm run validate`. The owner
  runs the full validation.
