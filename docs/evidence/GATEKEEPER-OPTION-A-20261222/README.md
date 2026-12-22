# Gatekeeper Card 4, option A

Date: 22 December 2026. Branch: `a9g/gatekeeper-subscription`.

## The owner's approval

Murad, 22 Dec 2026 08:29 GMT, relayed on issue #14 comment 7943371226: "Tell him all approved", Card 4 option A.

The approved change, verbatim:

> Card 4 — Gatekeeper: Option A. Forbid the metered label, withdraw plan-authoring permission (authored drafting refuses), remove metered gatekeeper role, keep interactive ChatGPT-subscription relay.

## What changed and why

The metered gatekeeper is the paid API route. It names the transport `openai-primary` and the model `gpt-5.6-terra`. Option A takes it out of the live project in four places.

1. **Forbidden label.** `use-openai-gatekeeper-api` left `allowedActions` in `.projectops/project-config.json` and was added to `forbiddenActions`.
2. **Authored drafting refused.** The plan-authoring permission record was deleted from `.projectops/authority/plan-authoring-permission.json`. The code already refuses when that record is absent in committed `HEAD`. The trusted broker and the untrusted composer both check this.
3. **Metered gatekeeper role removed.** The `gatekeeper` role was removed from `.projectops/provider-roles.json`. The implementer, reviewer and researcher roles are unchanged.
4. **Interactive relay kept.** `.projectops/gatekeeper.json` still says `"mode": "interactive"`. Nothing in it changed. `closure-delegation.json` was not touched. `projectos/security/installation-project-allowlist.json` was not touched.

Round 1 added one trusted check in the broker. See the next section.

No plan, current-state, or approval record changed.

## Round 1 review: Codex REJECT, two findings

### GK-01 (HIGH, security): the label was only a word

The trusted broker checked the withdrawn permission only for plan-authoring. The gatekeeper branch still paid for a call from an existing committed receipt (`.projectops/gates/PROJECTOS-AUTONOMOUS-GATEKEEPER-LOOP1A.secrets-handling.json`, `ownerChoice: APPROVE`). It never read the label. So forbidding the label did nothing on the spending side.

Fix, in the trusted broker `projectos/security/gatekeeper-transport-broker.cjs`:

- `meteredRouteProblem(governedRoot)` reads the governed project's committed `.projectops/project-config.json` with the broker's own committed read.
- It is called from `firstFactor()`, after the installation allowlist and the tenant binding. So it runs for both kinds, gatekeeper and plan-authoring, before any spend reservation or credential use.
- It refuses when the record is absent, uncommitted, dirty, not JSON, or not a record.
- It refuses when `forbiddenActions` is present but is not a list. That is fail closed.
- It refuses when `forbiddenActions` contains `use-openai-gatekeeper-api`.
- It refuses when `allowedActions` does not contain `use-openai-gatekeeper-api`.
- The refusal text is: "this project's committed configuration does not allow the metered gatekeeper route (use-openai-gatekeeper-api), so no credential is used", followed by the specific reason in brackets.

Fixture changes. Fixtures that must reach the credential stage now commit a configuration that allows the label. The shared fixture is `projectos/agent/test/support/projectConfigFixture.ts`. These sites were updated:

| File | Sites updated |
|---|---|
| `projectos/agent/test/brokeredAuthoringBoundary.test.ts` | 1 |
| `projectos/agent/test/brokeredTransport.test.ts` | 4 |
| `projectos/agent/test/hostProviderRequestBroker.test.ts` | 1 |
| `projectos/agent/test/tenantCredentials.test.ts` | 1 |
| `projectos/agent/test/tenantCredentialsReview.test.ts` | 1 (positive world only) |

Two deliberate negative fixtures in `tenantCredentialsReview.test.ts` were not changed: the empty-allowlist case and the forge case. No assertion was changed or weakened.

Tests. `projectos/agent/test/meteredRouteBroker.test.ts` has 12 tests. They cover the five cases asked for:

1. The real repository configuration, with the label forbidden, refuses a gatekeeper request with a valid receipt. No spend row is written and the credential stage is not reached.
2. The same holds for a plan-authoring request with a committed permission.
3. The label in both lists refuses.
4. An absent, unreadable, dirty, non-record, or non-list `forbiddenActions` configuration refuses.
5. A label that is allowed and not forbidden proceeds past this check. Both kinds reach the credential stage.

A label that is not mentioned at all also refuses. The label must be allowed, not merely not forbidden.

Check that the tests bite: with the new check disabled in a temporary copy of the broker, 9 of the 12 tests fail. The 3 that still pass are the positive and control cases. The broker file was restored afterwards.

### GK-02 (MEDIUM, accuracy): what switching to `unattended` would take

Round 0 of this README said that switching `gatekeeper.json` to `unattended` restores brokered routing. That was too simple. The exact requirements, from `projectos/agent/src/commands/run.ts`:

1. `gatekeeper.json` must say `"mode": "unattended"`, committed, and the working copy must agree.
2. `gatekeeper.json` must also say `"route": "installation-broker"`, both in the committed copy and in the working copy. Without this, `brokerRouteOptedIn()` is false, and no broker is composed.
3. The project must not also have a committed Host review route. Having both is refused as `GATEKEEPER_ROUTE_AMBIGUOUS`.
4. The gatekeeper configuration must load: transport, rate cards and budget.

Without items 1 and 2, an unattended project has no route. The turn refuses before any spend is admitted, unless a Host route is configured.

Even with all four in place, the broker now refuses while the label is forbidden. This is true for both kinds of call. So nothing is paid until the owner commits the label as allowed and not forbidden. That commit is an owner decision.

## Round 2 review: GK-01 and GK-02 resolved, one finding left

Verdict. Codex round 2 found that GK-01 and GK-02 are resolved. It raised one new finding, GK-03.

### Confirmed resolved

- GK-01 (the broker never read the label). The broker now refuses both kinds when the committed label is forbidden or not allowed. See the round-1 section.
- GK-02 (README said too little about `unattended`). The README now lists the four requirements. It also says the broker refuses while the label is forbidden.

### Host route conclusion

The Host route needs a committed activation before it can be used. The coordinator reached this conclusion in round 2. This round did not re-read the Host code. The Host review client does not go through the broker, so the broker's label check does not cover it. This is still open item 3 under the owner decisions.

### GK-03 (MEDIUM, security): missing or malformed lists were accepted

The round-1 check tested `forbiddenActions` for the label only when it was an array. It did not test that the lists had a usable shape. So a missing `allowedActions`, an empty list, or a list with a non-string entry could pass the broker check.

The schema, `projectos/schemas/project-config.schema.json`, lines 35 and 36, says both lists are arrays of strings. `forbiddenActions` also has `minItems: 1`. There is no pattern or uniqueness rule for either list.

### The fix

In `meteredRouteProblem` in `projectos/security/gatekeeper-transport-broker.cjs`, before the label rules, each list must pass `listIsWellFormed`:

- it is an array,
- it has at least one entry,
- every entry is a non-empty string.

If either list fails, the broker refuses with the same refusal text and the reason `allowedActions is not a non-empty list of non-empty strings` or `forbiddenActions is not a non-empty list of non-empty strings`. The label rules run after this check and are unchanged.

Where this goes further than the schema: the schema does not require `allowedActions` to be non-empty, and it does not forbid an empty string entry. The broker is stricter on both points. This is deliberate. A broker that spends money should refuse when it cannot read the lists.

### Tests

In `projectos/agent/test/meteredRouteBroker.test.ts`, a new block has 13 tests (GK-03). For each of `allowedActions` and `forbiddenActions`, five bad shapes are tested. Each test runs both kinds, the gatekeeper and plan-authoring:

- an empty list,
- a value that is not an array,
- a non-string entry,
- an empty-string entry,
- a null entry.

Two more tests cover a missing `allowedActions` and a missing `forbiddenActions`. One control test shows that well-formed lists with the label allowed still pass the shape check. Each refusal test checks that no spend row was written. The shape tests also check that the credential stage was not reached.

The round-1 assertion for `forbiddenActions` that is not a list was updated to the new message text.

### Validator change

`projectos/validators/val-projectos-tenant-credentials1a.cjs` under TCR-17:

- New pin: `if (!listIsWellFormed(config[name])) {`. It guards the shape check.
- Named mutation: `broker-list-shape-unchecked`. It replaces the shape check with `if (false) {`. So a malformed list is no longer refused. TCR-17 is the only rule it must kill.
- Three round-1 pins and their matching mutations were rewritten to the new broker text. The rules they guard did not change. They still check the forbidden label, the allowed label, and the call.

The mutation count is now 283, up from 282.

## Why the registry role could go

The registry code in `projectos/core/src/modelBroker/roleRegistry.ts` reads only the roles that the file names. A gatekeeper role is optional. The validator `val-projectos-provider-roles1a.cjs` requires an implementer. It does not require a gatekeeper. The loop never reads the registry to choose a worker.

## The plan-fingerprint finding

The gatekeeper note said that `project-config.json` is "covered by the plan fingerprint". The code does not support that. The change does not make the active plan stale.

- The active plan is `.projectops/plan-a43ecf9d6851eead-fa61a005a5e6.json`, version 1.45. Its `staleness.materialPlanInputs` are `plan-digest`, `.projectops/current-state-01053932764c573b-68d21d6830c1.json`, and `docs/projectos-finish-phases.json`. `project-config.json` is not one of them.
- The active plan's `sourceDocuments` do not name `project-config.json`.
- The plan's `governance` block is carried forward from the approved plan. The code does this in `projectos/agent/src/planApproval.ts`, around lines 627 and 818. It does not read `allowedActions` or `forbiddenActions` from `project-config.json`.
- The plan digest covers the draft material, the repository, the project id and the planning corpus. None of these is `allowedActions` or `forbiddenActions`.
- The recorded fingerprints were checked before and after the change. Both file hashes match. The `project-config.json` hash changed, as expected, but it is not an input.
- The stored `stalenessStatus` is still `fresh`. Nothing in the repository recomputes it live.

The plan record already disagreed with `project-config.json` before this change. The plan's `allowedActions` never listed `use-openai-gatekeeper-api`. Its `forbiddenActions` list `use-openai-api`, not the gatekeeper label. The plan stayed fresh anyway.

Decision for the owner: correct the note in `.projectops/gatekeeper.json` and the comment in `projectos/agent/src/loop/gatekeeperConfig.ts`. Neither was changed here.

## Files changed

Line counts are from `git diff --numstat` against `f3d48cf8`. The evidence README line count is from `wc -l`.

| File | Change | Lines |
|---|---|---|
| `.projectops/project-config.json` | label moved from allowed to forbidden | 3 added, 3 removed |
| `.projectops/provider-roles.json` | gatekeeper role removed | 6 removed |
| `.projectops/authority/plan-authoring-permission.json` | deleted | 20 removed |
| `projectos/security/gatekeeper-transport-broker.cjs` | GK-01 check added to the first factor | 42 added, 1 removed |
| `projectos/validators/val-projectos-provider-roles1a.cjs` | three mutations amended | 3 added, 3 removed |
| `projectos/validators/val-projectos-tenant-credentials1a.cjs` | three pins and three mutations added | 7 added |
| `projectos/agent/test/brokeredAuthoringBoundary.test.ts` | one withdrawal test, one fixture config write | 11 added |
| `projectos/agent/test/brokeredTransport.test.ts` | four fixture config writes, one import | 5 added |
| `projectos/agent/test/hostProviderRequestBroker.test.ts` | fixture config write, one import | 2 added |
| `projectos/agent/test/tenantCredentials.test.ts` | fixture config write, one import | 2 added |
| `projectos/agent/test/tenantCredentialsReview.test.ts` | fixture config write, one import | 2 added |
| `projectos/agent/test/gatekeeperOptionA.test.ts` | new test file | 235 added |
| `projectos/agent/test/meteredRouteBroker.test.ts` | new test file (GK-01) | 257 added |
| `projectos/agent/test/support/projectConfigFixture.ts` | new shared fixture | 19 added |
| `docs/evidence/GATEKEEPER-OPTION-A-20261222/README.md` | this file | new, about 260 lines |

Totals against `f3d48cf8`, before this README commit: 15 files, 796 lines added, 33 removed.

## Commits

- `c5063769` removes the metered gatekeeper role and amends three validator mutations.
- `1567468e` forbids the label and withdraws the permission.
- `e9f9949c` adds the Option A tests.
- `c9e6b0d2` adds the first evidence README.
- `eb3c1f05` (round 1, GK-01) adds the trusted broker check, the fixture config writes, and `meteredRouteBroker.test.ts`.
- `6541b1fc` (round 1, GK-01) adds the validator pins and mutations.
- The round-1 evidence commit follows these two.

## Validator amendments

Two validators changed in total.

### `projectos/validators/val-projectos-provider-roles1a.cjs` (round 0)

Three named mutations used to edit text that only the removed gatekeeper role contained. Each now injects a gatekeeper role into the record in memory. Each still must fire only rule PR-10.

| Mutation | Rule | Before | After |
|---|---|---|---|
| `record-names-another-route` | PR-10 | replaced `"transportId": "openai-primary"` | injects a gatekeeper role naming `other-route` |
| `record-prices-an-unpriced-model` | PR-10 | replaced `"model": "gpt-5.6-terra"` | injects a metered gatekeeper naming `gpt-unpriced` |
| `record-gatekeeper-lacks-its-capability` | PR-10 | removed `gatekeeper-review` from the gatekeeper's capabilities | injects a gatekeeper without `gatekeeper-review` |

No check was removed. No mutation was removed or renamed. The self-test reports 144 mutations killed, each by its own rule alone.

### `projectos/validators/val-projectos-tenant-credentials1a.cjs` (round 1, GK-01)

Additions only. No existing pin or mutation changed.

Pins, rule TCR-17, whole-file text checks, added after the existing TCR-17 pin on `if (bound.problem !== undefined) return bound.problem;`:

1. `return meteredRouteProblem(governedRoot);` (the call inside the first factor).
2. `if (Array.isArray(config.forbiddenActions) && config.forbiddenActions.indexOf(METERED_LABEL) !== -1) {`
3. `if (!Array.isArray(config.allowedActions) || config.allowedActions.indexOf(METERED_LABEL) === -1) {`

Named mutations, each must fire TCR-17 alone:

1. `broker-metered-route-unchecked` replaces the call with `return null;`.
2. `broker-forbidden-label-allowed` disables the forbidden clause.
3. `broker-allowed-label-not-required` disables the allowed clause.

The mutation count is now 282, up from 279.

No change to `val-projectos-trust-boundary1a.cjs` or `val-projectos-closure-transport1a.cjs`. Both reference the broker. Both pass with the new check. Neither has a mutation list, so no mutation was added there.

### `projectos/validators/val-projectos-tenant-credentials1a.cjs` (round 2, GK-03)

One new pin and one new named mutation, described under Round 2 above. Three round-1 pins and their matching mutations were rewritten to the new broker text. The rules are unchanged.

## Test results

Final results on the round-1 code (commit `6541b1fc`):

| Check | Result | Time |
|---|---|---|
| `npm run typecheck:all` in `projectos/agent` | exit 0 | 16 s |
| `projectos/core`, `npm test` | 118 files passed. 5136 tests passed. | 14 s |
| `projectos/agent`, `npm test` | 145 files passed, 1 failed to load. 4955 tests passed, 10 skipped. | 375 s |

The one file that failed to load is `test/tenantSidecar.test.ts`. It is an environment problem, not a test failure. Its setup compiles `projectos/control-center`, which has no `node_modules`. The same failure happens on the baseline.

Counts. Baseline before any change: core 5136, agent 4929 passed with 10 skipped. Round 0 added 14 agent tests, giving 4943. Round 1 added 12 more, giving 4955. The 12 are the `meteredRouteBroker.test.ts` tests.

Targeted runs:

- The seven broker-related agent test files passed after the fixture updates: 264 tests.
- `test/meteredRouteBroker.test.ts`: 12 tests passed.
- With the GK-01 check disabled, 9 of those 12 fail.

Round 2 results, on the round-2 code (the GK-03 fix, its tests and its validator change):

| Check | Result | Time |
|---|---|---|
| `npm run typecheck:all` in `projectos/agent` | exit 0 | 9 s |
| Broker-related agent test files (8 files: `brokeredAuthoring`, `brokeredAuthoringBoundary`, `brokeredTransport`, `hostProviderRequestBroker`, `meteredRouteBroker`, `tenantCredentials`, `tenantCredentialsRecheck`, `tenantCredentialsReview`) | 8 files passed. 289 tests passed. | 222 s |
| `test/meteredRouteBroker.test.ts` alone | 25 tests passed (12 from round 1, 13 new for GK-03) | 47 s |
| `val-projectos-tenant-credentials1a.cjs` | PASS. 283 named mutations killed. | under 1 s |
| `val-projectos-trust-boundary1a.cjs` | exit 0 | under 1 s |
| `validate-no-secrets.cjs` | PASS | under 1 s |

The broker test files must run with `projectos/agent` as the working directory. Some fixtures read the broker file from a relative path. A first run from the repository root failed for that reason alone. It was rerun from the right directory, and the rerun is the result above.

Full core and agent suites were not run this round, as the coordinator asked. The owner runs the full validate.

## New tests

In `projectos/agent/test/gatekeeperOptionA.test.ts` (13 tests):

- A permission committed and then withdrawn is refused. The reason is plain. Only `git` is run.
- A working-tree copy of the withdrawn permission is still refused.
- The brokered author port makes no post and admits no spend when the withdrawn permission is its policy.
- A control fixture with the permission still committed is permitted. So the refusal comes from the withdrawal.
- The committed registry parses. It names no gatekeeper role. No role names `openai-primary`. No role is metered.
- `projectos roles` reports the gatekeeper as not assigned. It does not print the metered route.
- The committed config forbids the label and does not allow it. No label is both allowed and forbidden.
- `gatekeeper.json` is `interactive`. A committed copy still resolves to `interactive`.

In `projectos/agent/test/brokeredAuthoringBoundary.test.ts`:

- The trusted broker refuses a permission that was committed and then withdrawn. The refusal happens before any credential is reached.

In `projectos/agent/test/meteredRouteBroker.test.ts` (round 1, 12 tests): see GK-01 above.

## Validator runs

Round 1: each validator was run with `node` from the `projectos/validators` folder, on the round-1 code. Wall-clock times are from the run itself. The list is every validator whose source mentions `provider-roles`, `plan-authoring`, `allowedActions`, `forbiddenActions`, `gatekeeper`, `project-config`, `plan-staleness` or `fingerprint`. It also includes `val-projectos-port-providers1a.cjs`, `val-projectos-provider-roles1a.cjs` and `validate-no-secrets.cjs`. `validate-all.cjs` was excluded because the owner runs it.

No validator spawns a model CLI or reaches the network. The ones that spawn processes spawn only `git` or `node`.

| Validator | Exit | Wall clock |
|---|---|---|
| plan-discovery-engine.cjs | 0 | 0.1 s |
| plan-governance-engine.cjs | 0 | 0.1 s |
| val-cd-b4-effect-grant-integration1a.cjs | 0 | 42.6 s |
| val-cd-b4-elevation-integration1a.cjs | 0 | 41.1 s |
| val-cd-b4-operation-phase-binding1a.cjs | 0 | 24.5 s |
| val-cd-b4-owner-presence-integration1a.cjs | 0 | 29.5 s |
| val-cd-b4-protected-plan-reducer-permit1a.cjs | 0 | 0.1 s |
| val-cd-b4-record-file-acl-correction1a.cjs | 0 | 0.1 s |
| val-cd-b4-release-currentness1a.cjs | 0 | 0.3 s |
| val-cd-b4-repository-authority-integration1a.cjs | 0 | 21.9 s |
| val-projectos-agent-workforce1a.cjs | 0 | 0.1 s |
| val-projectos-boot-continue1a.cjs | 0 | 0.4 s |
| val-projectos-closure-transport1a.cjs | 0 | 0.1 s |
| val-projectos-context-manager1a.cjs | 0 | 1.8 s |
| val-projectos-credential-vault1a.cjs | 0 | 3.3 s |
| val-projectos-file-inbox-inert1a.cjs | 0 | 0.1 s |
| val-projectos-gate-decision-evidence1a.cjs | 0 | 0.1 s |
| val-projectos-gatekeeper-contract1a.cjs | 0 | 0.1 s |
| val-projectos-host-review-path1a.cjs | 0 | 0.2 s |
| val-projectos-kernel-cost-cap1a.cjs | 0 | 0.1 s |
| val-projectos-kernel-followup1a.cjs | 0 | 0.3 s |
| val-projectos-kernel-platform-stop1a.cjs | 0 | 0.6 s |
| val-projectos-kernel-role-review1a.cjs | 0 | 0.2 s |
| val-projectos-live-gate-owner-floor1a.cjs | 0 | 0.2 s |
| val-projectos-memory-exit-proof1a.cjs | 0 | 1.5 s |
| val-projectos-memory-provenance1a.cjs | 0 | 47.8 s |
| val-projectos-memory-stores1a.cjs | 0 | 50.5 s |
| val-projectos-port-context1a.cjs | 0 | 252.7 s |
| val-projectos-port-memory1a.cjs | 0 | 14.1 s |
| val-projectos-port-providers1a.cjs | 0 | 28.1 s |
| val-projectos-port-skills1a.cjs | 0 | 146.8 s |
| val-projectos-proposal-door-wiring1a.cjs | 0 | 1.3 s |
| val-projectos-provider-roles1a.cjs | 0 | 23.3 s |
| val-projectos-resume1a.cjs | 0 | 2.7 s |
| val-projectos-stage4-exit-proof1a.cjs | 0 | 4.7 s |
| val-projectos-technical-continuation1a.cjs | 0 | 0.4 s |
| val-projectos-tenant-contract1a.cjs | 0 | 3.7 s |
| val-projectos-tenant-credentials1a.cjs | 0 | 22.5 s |
| val-projectos-tenant-principal1a.cjs | 0 | 2.7 s |
| val-projectos-trust-boundary1a.cjs | 0 | 0.2 s |
| val-projectos-v3-active-phase-consistency1a.cjs | 0 | 0.3 s |
| val-projectos-v3-zero-relay-failure-matrix1a.cjs | 0 | 5.8 s |
| val-projectos-work-record-not-authority1a.cjs | 0 | 0.3 s |
| val-projectos-worker-codex-implementer1a.cjs | 0 | 4.0 s |
| val-projectos-worker-lifecycle-bounded1a.cjs | 0 | 0.3 s |
| val-projectoshost-ipc-kernel-peer-capture1a.cjs | 0 | 0.1 s |
| val-projectoshost-ipc-operation-contract1a.cjs | 0 | 0.6 s |
| val-projectoshost-ipc-peer-authentication1a.cjs | 0 | 0.1 s |
| val-projectoshost-ipc-peer-contract-reconciliation1a.cjs | 0 | 0.1 s |
| val-watchdog-conformance.cjs | 1 | 0.1 s |
| val-windows-local-ipc-capability-b3.cjs | 0 | 0.5 s |
| val-windows-service-identity-proof-3kideb.cjs | 0 | 0.4 s |
| validate-forbidden-actions.cjs | 0 | 0.2 s |
| validate-no-secrets.cjs | 0 | 1.8 s |
| validate-phase-manifest.cjs | 0 | 0.1 s |
| validate-plan-discovery-import.cjs | 0 | 0.2 s |
| validate-plan-staleness.cjs | 0 | 0.1 s |
| validate-project-config.cjs | 0 | 0.1 s |
| validate-project-plan.cjs | 0 | 2.3 s |
| validate-projectos-recovery-plan-authority1a.cjs | 0 | 0.2 s |
| validate-review-agents.cjs | 0 | 0.1 s |
| validate-secret-operation-broker.cjs | 0 | 2.7 s |
| validate-speed-validation-cache.cjs | 0 | 0.2 s |
| validate-v2-closure-evidence.cjs | 0 | 0.1 s |
| validate-v3.1-crosswalk.cjs | 0 | 0.1 s |
| validate-v3.2-ai-provider-independence.cjs | 0 | 0.1 s |
| validate-zero-relay-continuity.cjs | 0 | 0.1 s |

`val-watchdog-conformance.cjs` exits 1 by design. It needs `--target <product checkout>`. `validate-all.cjs` retires it for that reason, so the exit is expected and not a regression.

## Limits

- No command-level test runs `projectos plan draft --authored` in a governed fixture. The refusal is proven at three points: the permission check, the brokered author port, and the trusted broker. The composer calls the same permission check.
- The forbidden label is checked in the broker, not in the agent's own code. No agent code compares `allowedActions` with `forbiddenActions`. The broker check covers both kinds, but nothing stops someone editing the file except review.
- The registry does not refuse a metered gatekeeper role on its own. If someone re-adds the role with a committed route and a rate card, the registry accepts it. The protection is the committed record, the broker label check, and review.
- The Host review route is a separate path. It goes through the Host IPC client in `projectos/agent/src/loop/hostReviewClient.ts`, not through the broker. The broker's label check does not cover it. I did not verify from this repository which provider the Host dispatches to. This is an open item.
- The broker route can be reached again by the committed opt-in described under GK-02. It refuses while the label is forbidden.
- The interactive relay is proven by the committed-mode resolution and the existing interactive test files. There was no live ChatGPT relay run.
- No live run of `projectos roles` against the real repository. The test uses a fixture repository that holds the real bytes.
- No live run of the broker against the real repository and a real credential. Every broker test uses a fixture with no credential adapter.
- Other documents still describe the metered route, for example `.projectops/coordination-status.md`. They were not edited.
- The round-1 validator run covers the code commits `eb3c1f05` and `6541b1fc`. This README was written after that run. Its own commit was not validated.
- No model call was made. No CLI seat was used. No network was used beyond `npm ci`.

## Decisions for the owner

1. Commit the label as allowed and not forbidden, only if the metered route should be usable again. Today the broker refuses both kinds.
2. Decide whether `unattended` mode should stay possible at all, given Option A.
3. Decide whether the Host review route may dispatch to a metered provider. If it may, the broker's label check does not cover it, and a Host-side check is needed.
4. Add a fail-closed check that refuses any label listed in both `allowedActions` and `forbiddenActions` in agent code. This would need a new refusal and a named mutation.
5. Add a registry refusal for a metered gatekeeper role. This would also need a named mutation.
6. Correct the plan-fingerprint note in `.projectops/gatekeeper.json` and in `projectos/agent/src/loop/gatekeeperConfig.ts`.
7. Update the other documents that still describe the metered route.

## Codex review rounds and usage

Reviewer: `codex-reviewer`, Codex CLI on the owner's ChatGPT subscription seat (no metered cost). Each round reviewed the whole change in a separate read-only checkout. Sanitised records are in `raw/codex-review-round*.json`.

| Round | Base | Verdict | Findings | Read-only commands | Input tokens | Cached | Uncached | Output | Turns |
|---|---|---|---|---|---|---|---|---|---|
| 1 | `f3d48cf8` | REJECT | GK-01 HIGH (the broker did not enforce the label), GK-02 MEDIUM (an evidence sentence was wrong) | 42 | 288,260 | 259,790 | 28,470 | 1,919 | 1 |
| 2 | `f3d48cf8` | REJECT | GK-03 MEDIUM (malformed action lists were accepted) | 32 | 367,016 | 325,460 | 41,556 | 1,883 | 1 |
| 3 | `e01f9c8e` (main, after PR #37) | **APPROVE** | none | 17 | 329,840 | 294,895 | 34,945 | 1,841 | 1 |
| **Total** | | | | | **985,116** | **880,145** | **104,971** | **5,643** | **3** |

Against the approved per-PR targets (Card 8): input 985,116 against 1,000,000 is **met**; uncached 104,971 against 150,000 is **met**; reviewer turns 3 against 6 is **met**. Round 3 confirmed that GK-01, GK-02 and GK-03 are resolved, that the interactive relay is intact, and that the active plan does not go stale. It also noted that the Host provider's billing is outside what it could verify, and that no Host route is active in this configuration.
