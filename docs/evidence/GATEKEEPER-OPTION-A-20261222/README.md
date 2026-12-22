# Gatekeeper Card 4, option A

Date: 22 December 2026. Branch: `a9g/gatekeeper-subscription`.

## The owner's approval

Murad, 22 Dec 2026 08:29 GMT, relayed on issue #14 comment 7943371226: "Tell him all approved", Card 4 option A.

The approved change, verbatim:

> Card 4 — Gatekeeper: Option A. Forbid the metered label, withdraw plan-authoring permission (authored drafting refuses), remove metered gatekeeper role, keep interactive ChatGPT-subscription relay.

## What changed and why

The metered gatekeeper is the paid API route. It names the transport `openai-primary` and the model `gpt-5.6-terra`. Option A takes it out of the live project in four places.

1. **Forbidden label.** `use-openai-gatekeeper-api` left `allowedActions` in `.projectops/project-config.json` and was added to `forbiddenActions`.
2. **Authored drafting refused.** The plan-authoring permission record was deleted from `.projectops/authority/plan-authoring-permission.json`. The code already refuses when that record is absent in committed `HEAD`. The trusted broker and the untrusted composer both check this. So no new refusal was written.
3. **Metered gatekeeper role removed.** The `gatekeeper` role was removed from `.projectops/provider-roles.json`. The implementer, reviewer and researcher roles are unchanged.
4. **Interactive relay kept.** `.projectops/gatekeeper.json` still says `"mode": "interactive"`. Nothing in it changed. `closure-delegation.json` was not touched. `projectos/security/installation-project-allowlist.json` was not touched.

No source code under `projectos/core/src` or `projectos/agent/src` changed. No plan, current-state, or approval record changed.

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

Line counts are from `git diff --numstat` against `f3d48cf8`, and from `wc -l` for new files.

| File | Change | Lines |
|---|---|---|
| `.projectops/project-config.json` | label moved from allowed to forbidden | 267 total, 3 added, 3 removed |
| `.projectops/provider-roles.json` | gatekeeper role removed | 29 to 23, 6 removed |
| `.projectops/authority/plan-authoring-permission.json` | deleted | 20 removed |
| `projectos/validators/val-projectos-provider-roles1a.cjs` | three mutations amended (see below) | 3 added, 3 removed |
| `projectos/agent/test/brokeredAuthoringBoundary.test.ts` | one test added | 9 added |
| `projectos/agent/test/gatekeeperOptionA.test.ts` | new test file | 235 added |
| `docs/evidence/GATEKEEPER-OPTION-A-20261222/README.md` | this file | new |

## Commits

- `c5063769` removes the metered gatekeeper role and amends three validator mutations.
- `1567468e` forbids the label and withdraws the permission.
- `e9f9949c` adds the tests.
- The evidence commit follows these three.

## Validator amendments

Only one validator changed: `projectos/validators/val-projectos-provider-roles1a.cjs`. Three named mutations used to edit text that only the removed gatekeeper role contained. Each now injects a gatekeeper role into the record in memory. Each still must fire only rule PR-10.

| Mutation | Rule | Before | After |
|---|---|---|---|
| `record-names-another-route` | PR-10 | replaced `"transportId": "openai-primary"` | injects a gatekeeper role naming `other-route` |
| `record-prices-an-unpriced-model` | PR-10 | replaced `"model": "gpt-5.6-terra"` | injects a metered gatekeeper naming `gpt-unpriced` |
| `record-gatekeeper-lacks-its-capability` | PR-10 | removed `gatekeeper-review` from the gatekeeper's capabilities | injects a gatekeeper without `gatekeeper-review` |

No check was removed. No mutation was removed or renamed. No mutation was added. The validator's self-test still reports all 144 mutations killed, each by its own rule alone.

## Test results

Full suites, run on the final code:

| Suite | Result | Time |
|---|---|---|
| `projectos/core`, `npm test` | 118 files passed. 5136 tests passed. | 9 s |
| `projectos/agent`, `npm test` | 144 files passed, 1 failed to load. 4943 tests passed, 10 skipped. | 418 s |

The one file that failed to load is `test/tenantSidecar.test.ts`. It is an environment problem, not a test failure. Its setup compiles `projectos/control-center`, which has no `node_modules`. The same failure happens on the baseline.

Baseline before any change: core 5136 passed. Agent 4929 passed, 10 skipped, the same one file failed to load. The agent count rose by 14. Those are the 13 tests in the new file and the one added to `brokeredAuthoringBoundary.test.ts`.

Targeted runs:

- `test/gatekeeperOptionA.test.ts` and `test/brokeredAuthoringBoundary.test.ts`: 35 tests, all passed, 35 s.
- `npm run typecheck:all` in `projectos/agent`: exit 0, 7 s.
- The pinned-validator test passed in the full run. It did not flake.

## New tests

In `projectos/agent/test/gatekeeperOptionA.test.ts`:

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

## Validator runs

Each validator was run with `node` from the `projectos/validators` folder. Wall-clock times are from the run itself. The list is every validator whose source mentions `provider-roles`, `plan-authoring`, `allowedActions`, `forbiddenActions`, `gatekeeper`, `project-config`, `plan-staleness` or `fingerprint`. It also includes `val-projectos-port-providers1a.cjs`, `val-projectos-provider-roles1a.cjs` and `validate-no-secrets.cjs`. `validate-all.cjs` was excluded because the owner runs it.

No validator spawns a model CLI or reaches the network. The ones that spawn processes spawn only `git` or `node`.

| Validator | Exit | Wall clock |
|---|---|---|
| plan-discovery-engine.cjs | 0 | 0.1 s |
| plan-governance-engine.cjs | 0 | 0.1 s |
| val-cd-b4-effect-grant-integration1a.cjs | 0 | 33.9 s |
| val-cd-b4-elevation-integration1a.cjs | 0 | 24.7 s |
| val-cd-b4-operation-phase-binding1a.cjs | 0 | 20.5 s |
| val-cd-b4-owner-presence-integration1a.cjs | 0 | 29.2 s |
| val-cd-b4-protected-plan-reducer-permit1a.cjs | 0 | 0.1 s |
| val-cd-b4-record-file-acl-correction1a.cjs | 0 | 0.1 s |
| val-cd-b4-release-currentness1a.cjs | 0 | 0.1 s |
| val-cd-b4-repository-authority-integration1a.cjs | 0 | 23.7 s |
| val-projectos-agent-workforce1a.cjs | 0 | 0.1 s |
| val-projectos-boot-continue1a.cjs | 0 | 0.5 s |
| val-projectos-closure-transport1a.cjs | 0 | 0.1 s |
| val-projectos-context-manager1a.cjs | 0 | 2.1 s |
| val-projectos-credential-vault1a.cjs | 0 | 3.1 s |
| val-projectos-file-inbox-inert1a.cjs | 0 | 0.1 s |
| val-projectos-gate-decision-evidence1a.cjs | 0 | 0.1 s |
| val-projectos-gatekeeper-contract1a.cjs | 0 | 0.1 s |
| val-projectos-host-review-path1a.cjs | 0 | 0.1 s |
| val-projectos-kernel-cost-cap1a.cjs | 0 | 0.1 s |
| val-projectos-kernel-followup1a.cjs | 0 | 0.3 s |
| val-projectos-kernel-platform-stop1a.cjs | 0 | 0.7 s |
| val-projectos-kernel-role-review1a.cjs | 0 | 0.3 s |
| val-projectos-live-gate-owner-floor1a.cjs | 0 | 0.1 s |
| val-projectos-memory-exit-proof1a.cjs | 0 | 1.7 s |
| val-projectos-memory-provenance1a.cjs | 0 | 49.2 s |
| val-projectos-memory-stores1a.cjs | 0 | 51.5 s |
| val-projectos-port-context1a.cjs | 0 | 234.7 s |
| val-projectos-port-memory1a.cjs | 0 | 10.1 s |
| val-projectos-port-providers1a.cjs | 0 | 19.4 s |
| val-projectos-port-skills1a.cjs | 0 | 41.4 s |
| val-projectos-proposal-door-wiring1a.cjs | 0 | 0.4 s |
| val-projectos-provider-roles1a.cjs | 0 | 8.4 s |
| val-projectos-resume1a.cjs | 0 | 0.9 s |
| val-projectos-stage4-exit-proof1a.cjs | 0 | 1.3 s |
| val-projectos-technical-continuation1a.cjs | 0 | 0.1 s |
| val-projectos-tenant-contract1a.cjs | 0 | 1.4 s |
| val-projectos-tenant-credentials1a.cjs | 0 | 8.3 s |
| val-projectos-tenant-principal1a.cjs | 0 | 1.2 s |
| val-projectos-trust-boundary1a.cjs | 0 | 0.1 s |
| val-projectos-v3-active-phase-consistency1a.cjs | 0 | 0.1 s |
| val-projectos-v3-zero-relay-failure-matrix1a.cjs | 0 | 2.4 s |
| val-projectos-work-record-not-authority1a.cjs | 0 | 0.1 s |
| val-projectos-worker-codex-implementer1a.cjs | 0 | 1.9 s |
| val-projectos-worker-lifecycle-bounded1a.cjs | 0 | 0.1 s |
| val-projectoshost-ipc-kernel-peer-capture1a.cjs | 0 | 0.1 s |
| val-projectoshost-ipc-operation-contract1a.cjs | 0 | 0.4 s |
| val-projectoshost-ipc-peer-authentication1a.cjs | 0 | 0.1 s |
| val-projectoshost-ipc-peer-contract-reconciliation1a.cjs | 0 | 0.1 s |
| val-watchdog-conformance.cjs | 1 | 0.1 s |
| val-windows-local-ipc-capability-b3.cjs | 0 | 0.2 s |
| val-windows-service-identity-proof-3kideb.cjs | 0 | 0.2 s |
| validate-forbidden-actions.cjs | 0 | 0.1 s |
| validate-no-secrets.cjs | 0 | 0.3 s |
| validate-phase-manifest.cjs | 0 | 0.1 s |
| validate-plan-discovery-import.cjs | 0 | 0.1 s |
| validate-plan-staleness.cjs | 0 | 0.1 s |
| validate-project-config.cjs | 0 | 0.1 s |
| validate-project-plan.cjs | 0 | 1.0 s |
| validate-projectos-recovery-plan-authority1a.cjs | 0 | 0.1 s |
| validate-review-agents.cjs | 0 | 0.1 s |
| validate-secret-operation-broker.cjs | 0 | 1.4 s |
| validate-speed-validation-cache.cjs | 0 | 0.1 s |
| validate-v2-closure-evidence.cjs | 0 | 0.1 s |
| validate-v3.1-crosswalk.cjs | 0 | 0.1 s |
| validate-v3.2-ai-provider-independence.cjs | 0 | 0.1 s |
| validate-zero-relay-continuity.cjs | 0 | 0.2 s |

`val-watchdog-conformance.cjs` exits 1 by design. It needs `--target <product checkout>`. `validate-all.cjs` retires it for that reason, so the exit is expected and not a regression.

## Limits

- No command-level test runs `projectos plan draft --authored` in a governed fixture. Building a full governed fixture was not practical here. The refusal is proven at three points: the permission check, the brokered author port, and the trusted broker. The composer calls the same permission check.
- The forbidden label has no runtime check. No code compares `allowedActions` with `forbiddenActions`. So "cannot be re-allowed silently" is only checked on the committed data, by a test. If someone edits the file, nothing in code stops it except review.
- The registry does not refuse a metered gatekeeper role on its own. If someone re-adds the role with a committed route and a rate card, the registry accepts it. The protection is the committed record and review.
- The metered route still exists in code. The committed gatekeeper mode is `interactive`. Changing the committed mode to `unattended` would bring the brokered metered route back. That change needs a committed owner decision. Option A does not remove that path.
- The interactive relay is proven by the committed-mode resolution and the existing interactive test files. There was no live ChatGPT relay run.
- No live run of `projectos roles` against the real repository. The test uses a fixture repository that holds the real bytes.
- Other documents still describe the metered route, for example `.projectops/coordination-status.md`. They were not edited.
- The evidence commit was made after the validator runs. The validators were not run again after that commit.
- No model call was made. No CLI seat was used. No network was used beyond `npm ci`.

## Decisions for the owner

1. Add a fail-closed check that refuses any label listed in both `allowedActions` and `forbiddenActions`. This would need a new refusal and a named mutation.
2. Add a registry refusal for a metered gatekeeper role. This would also need a named mutation.
3. Decide whether `unattended` mode should stay possible at all, given Option A.
4. Correct the plan-fingerprint note in `.projectops/gatekeeper.json` and in `projectos/agent/src/loop/gatekeeperConfig.ts`.
5. Update the other documents that still describe the metered route.
