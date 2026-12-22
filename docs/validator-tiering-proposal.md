# Validator tiering: proposal for the owner's decision card

**Status: PROPOSAL. Nothing is adopted.** This document changes no runner, no registry (`projectos/validators/validate-all.cjs`) and no validator. Tiering would change when a validator runs, never whether it exists. It takes effect only after the owner approves it on a decision card (issue #14).

Written for the owner. Technical terms are explained where they first appear.

Machine-readable form: `docs/evidence/VALIDATOR-TIERING-20261222/tiers.json`. Its coverage check: `docs/evidence/VALIDATOR-TIERING-20261222/check-tiers.mjs`.

## 1. The short version

- ProjectOS has **184 registered validators** (small programs that check one part of the system and fail if a rule breaks). Two more files exist but are deliberately retired (not run by the suite).
- Running all 184 took **34.7 minutes** in the only timing run we have (21 December, one process, see section 7).
- The proposal splits them into three tiers. **As drafted, the "critical, every change" tier alone takes 22.3 minutes.** That is far from the goal of seconds, so tiering by guard type is not enough on its own. Section 5 explains the problem and the options.
- 60 of the 92 critical validators take under 5 seconds each (about 30 seconds together). The other 32 take 21.8 minutes together. Most of that time is in a handful of validators with wide read paths.

**Decisions needed (for the card):**
1. Approve the three-tier idea and the critical list in section 3, or change it.
2. Choose how the 32 slow critical validators run (section 5, options A to C). Our recommendation is B now and C as follow-up.
3. Approve the six judgement calls in section 8, or move them.

## 2. The three tiers

- **Critical, every change** (`critical-always`): validators that guard money, secrets or credentials, client data, or approval gates (owner approvals, protected actions, phase closure). They run on every change.
- **Affected module** (`affected-module`): validators for one area of the code. They run when a change touches that area, using the paths each one reads.
- **Full suite only** (`full-only`): validators that only matter before a release, or that need a production build. They run in the full suite, nightly and before release.

Nightly and pre-release runs stay the **full suite of all 184**. Nothing is removed from it.

## 3. The proposed critical-always list (92 validators)

Each row says what the validator protects, and how long it took in the timing run. "(heavy)" marks the 32 that take 5 seconds or more. The category in bold is the kind of thing protected.

| # | Validator | What it protects | Measured time |
|---:|---|---|---:|
| 1 | `val-projectos-port-mcp1a` | **Money and approvals**: MCP connectors pinned, sampling off, owner elicitation, per-tool spend cap | 194.5 s (heavy) |
| 2 | `val-projectos-port-research1a` | **Money and security**: paid-search budget and SSRF guard on every fetch | 169.4 s (heavy) |
| 3 | `val-projectos-memory-provenance1a` | **Approval gates**: committed decisions outrank recollection; approved-memory deletion is owner-only and recorded | 109.6 s (heavy) |
| 4 | `val-cd-b4-production-ipc-provider1a` | **Protected actions**: production IPC verifier mints session authority only internally | 90.3 s (heavy) |
| 5 | `val-projectos-memory-stores1a` | **Approval gates**: one proposal door; worker cannot write memory or skills directly | 84.8 s (heavy) |
| 6 | `val-projectos-port-skills1a` | **Approval gates**: skills promote only after validation, independent review and hash pin | 77.5 s (heavy) |
| 7 | `val-projectos-skills-adopt1a` | **Approval gates**: skill promotion needs validator, independent review and hash pin | 56.5 s (heavy) |
| 8 | `val-projectos-tenant-rls1a` | **Client data**: tenant boundary enforced in the database | 56.0 s (heavy) |
| 9 | `val-projectos-port-computer1a` | **Protected actions**: exec grants bound to argv, default-deny action policy | 45.1 s (heavy) |
| 10 | `val-projectos-credential-router-adversarial1a` | **Secrets**: adversarial pass on the credential router | 41.3 s (heavy) |
| 11 | `val-cd-b4-effect-grant-integration1a` | **Protected actions**: a permit becomes a single-use effect grant only through the crate | 34.9 s (heavy) |
| 12 | `val-cd-b4-elevation-integration1a` | **Protected actions**: elevation is a validated, process-bound fact | 29.7 s (heavy) |
| 13 | `val-projectos-port-providers1a` | **Money**: model broker budget on every call, committed prices, loopback only | 26.8 s (heavy) |
| 14 | `val-cd-b4-owner-presence-integration1a` | **Approval gates**: owner presence is a validated fact, distinct from owner approval | 25.4 s (heavy) |
| 15 | `val-projectos-port-routines1a` | **Money**: routine floors, enabled-routine cap, unattended ceiling | 25.2 s (heavy) |
| 16 | `val-cd-b4-ipc-session-authority1a` | **Protected actions**: IPC session authority cannot be forged | 23.5 s (heavy) |
| 17 | `val-cd-b4-runtime-instance-authority1a` | **Protected actions**: runtime instance authority cannot be forged | 21.0 s (heavy) |
| 18 | `val-cd-b4-elevation-observation-engine1a` | **Protected actions**: elevation facts observed internally, mint no witness | 20.3 s (heavy) |
| 19 | `val-cd-b4-runtime-ipc-permit-integration1a` | **Approval gates**: runtime and IPC authority folded into the permit | 19.7 s (heavy) |
| 20 | `val-cd-b4-production-owner-presence-provider1a` | **Approval gates**: production owner presence returns only a verified fact | 18.1 s (heavy) |
| 21 | `val-cd-b4-provider-authority-seam1a` | **Approval gates**: cold-start provider authority is guarded | 17.4 s (heavy) |
| 22 | `val-cd-b4-production-trusted-clock1a` | **Approval gates**: security currentness uses only monotonic time | 15.2 s (heavy) |
| 23 | `val-cd-b4-production-runtime-provider1a` | **Approval gates**: production clock binding grant cannot be forged | 14.8 s (heavy) |
| 24 | `val-cd-b4-operation-phase-binding1a` | **Approval gates**: operation-bound phase identity | 14.8 s (heavy) |
| 25 | `val-cd-b4-sealed-expected-window-facts1a` | **Approval gates**: owner window facts reach the sink only through the lease | 12.8 s (heavy) |
| 26 | `val-cd-b4-owner-presence-capability-bridge1a` | **Approval gates**: owner presence bridge returns only a verified owner presence | 11.7 s (heavy) |
| 27 | `val-projectos-port-memory1a` | **Approval gates**: every memory write is a proposal the owner decides, scanned first | 11.4 s (heavy) |
| 28 | `val-cd-b4-repository-authority-integration1a` | **Approval gates**: fail-closed reducer requires a verified repository baseline | 10.8 s (heavy) |
| 29 | `val-cd-b4-protected-plan-store1a` | **Approval gates**: owner-approved plan record is the only plan authority | 10.5 s (heavy) |
| 30 | `val-projectos-tenant-credentials1a` | **Secrets and client data**: credential use bound to a kernel-issued run handle | 10.3 s (heavy) |
| 31 | `val-cd-b4-windows-user-verification-adapter1a` | **Approval gates**: Windows owner verification adapter fails closed | 6.0 s (heavy) |
| 32 | `val-cd-b4-control-centre-window-observation-bridge1a` | **Approval gates**: owner window observation is untrusted and cannot approve | 5.1 s (heavy) |
| 33 | `val-projectos-tenant-csp1a` | **Client data**: strict Control Centre content security policy | 4.6 s |
| 34 | `val-cd-b4-effect-witness-contract1a` | **Protected actions**: opaque effect witnesses and typed grants | 4.0 s |
| 35 | `val-projectos-credential-vault1a` | **Secrets**: credential vault and operation gate hold references only | 3.7 s |
| 36 | `val-projectos-port-approvals1a` | **Approval gates**: approval bound to run, tool and arguments; taint; receipts | 2.9 s |
| 37 | `val-projectos-session-router1a` | **Secrets**: credential session routing, profiles and environment projection | 2.5 s |
| 38 | `val-cd-b4-host-authority-acquisition1a` | **Approval gates**: host authority acquisition is corroborated, not asserted | 2.1 s |
| 39 | `val-projectos-tenant-principal1a` | **Client data**: tenant read from committed bytes and minted at real crossings | 2.0 s |
| 40 | `validate-secret-operation-broker` | **Secrets**: operations on secrets go through the broker only | 1.3 s |
| 41 | `val-projectos-tenant-contract1a` | **Client data**: tenant contract and action registries | 1.3 s |
| 42 | `val-cd-b4-host-authority-observer1a` | **Approval gates**: live host authority facts obtained internally | 1.3 s |
| 43 | `validate-secret-broker` | **Secrets**: local secret broker never stores or returns a raw secret | 1.1 s |
| 44 | `val-projectos-kernel-platform-stop1a` | **Approval gates**: platform-wide emergency stop | 467 ms |
| 45 | `val-projectos-proposal-door-wiring1a` | **Approval gates**: the loop calls the proposal door; proposals pend the owner | 388 ms |
| 46 | `val-projectoshost-ipc-operation-contract1a` | **Protected actions**: the protected-operation wire cannot carry authority it should not | 348 ms |
| 47 | `validate-reliability-hardening` | **Cross-cutting**: junk and oversized input at every governed entry point (launcher, bridge, brokers, approval queue) | 340 ms |
| 48 | `val-projectos-boot-continue1a` | **Phase closure**: safe continuation across approved phases only | 327 ms |
| 49 | `validate-no-secrets` | **Secrets**: no raw secret or key-shaped value anywhere in the project tree | 272 ms |
| 50 | `val-projectos-kernel-followup1a` | **Approval gates**: registry pin and Codex reviewer rules | 187 ms |
| 51 | `val-projectos-memory-owner-commands1a` | **Approval gates**: owner-confirmed memory decisions and deletion ledger | 157 ms |
| 52 | `val-projectos-kernel-role-review1a` | **Approval gates**: independent role-separated review | 118 ms |
| 53 | `validate-host-authority-windows-boundary` | **Approval gates**: synthetic Windows host authority token boundary | 98 ms |
| 54 | `val-projectoshost-ipc-kernel-peer-capture1a` | **Protected actions**: kernel peer identity captured per attempt | 69 ms |
| 55 | `val-projectos-work-record-not-authority1a` | **Approval gates**: a work checkpoint remembers and never permits | 60 ms |
| 56 | `validate-plan-discovery-import` | **Approval gates**: imported plans never become PLAN READY automatically; owner approval required | 59 ms |
| 57 | `val-projectos-live-gate-owner-floor1a` | **Approval gates**: owner-only actions stay owner-only at the live gate | 37 ms |
| 58 | `val-projectos-kernel-cost-cap1a` | **Money**: hard monthly, phase and daily spend caps | 37 ms |
| 59 | `val-projectoshost-ipc-peer-authentication1a` | **Protected actions**: IPC peer authentication (superseded in part; see header) | 25 ms |
| 60 | `val-projectos-gatekeeper-contract1a` | **Approval gates**: gatekeeper decisions, grounds and refusals | 24 ms |
| 61 | `val-projectos-gate-decision-evidence1a` | **Approval gates**: persisted gatekeeper decisions are evidence, not permits | 23 ms |
| 62 | `validate-projectos-recovery-plan-authority1a` | **Approval gates**: whose approval a PLAN READY record is | 22 ms |
| 63 | `val-projectos-technical-continuation1a` | **Protected actions**: automatic technical continuation needs four authorities and cannot run a command freely | 21 ms |
| 64 | `val-projectos-v3-active-phase-consistency1a` | **Phase closure**: durable execution memory cannot contradict the phase lifecycle | 15 ms |
| 65 | `validate-plan-ready-gate` | **Approval gates**: PLAN READY is computed from evidence and cannot be self-approved | 7 ms |
| 66 | `val-projectos-closure-transport1a` | **Phase closure**: a model's closure verdict cannot become authority | 7 ms |
| 67 | `val-projectos-trust-boundary1a` | **Approval gates**: the declared trust boundary is the one the code implements | 6 ms |
| 68 | `val-projectoshost-configured-owner-enrolment-record1a` | **Approval gates**: configured owner enrolment record | 4 ms |
| 69 | `val-projectos-provider-key-shapes1a` | **Secrets**: five secret detectors share one vocabulary | 4 ms |
| 70 | `validate-plan-no-secrets` | **Secrets**: no raw secret in plan memory, session or state records | 3 ms |
| 71 | `validate-session-launcher` | **Approval gates and secrets**: gated operations blocked, prohibited refused, secrets as references only | 3 ms |
| 72 | `val-host-authority-pipe-security-contract1a` | **Protected operations**: who may reach the host named pipe | 3 ms |
| 73 | `val-projectos-v3-owner-presence-confirmation-ux1a` | **Approval gates**: the owner confirmation surface is one universal, fail-closed surface | 3 ms |
| 74 | `val-projectos-v3-validation-evidence1a` | **Phase closure**: a closure gate can refuse when a required validator did not run | 3 ms |
| 75 | `validate-plan-status` | **Approval gates**: a plan cannot claim PLAN READY without passing the gate | 2 ms |
| 76 | `validate-plan-version` | **Approval gates**: an approved plan version cannot be approved by the implementer | 2 ms |
| 77 | `validate-desktop-bridge` | **Approval gates and secrets**: owner-gated side effects not dispatched; secrets redacted both ways | 2 ms |
| 78 | `validate-approval-queue` | **Approval gates**: owner approval queue; actions cannot run without the owner decision | 2 ms |
| 79 | `validate-forge-deploy` | **Secrets, client data and protected actions**: secret or service key reachable from the client, missing row-level security, production deploy refused, staging owner-gated | 2 ms |
| 80 | `val-cd-b4-plan-durable-store1a` | **Approval gates**: the durable approved-plan store adds no second storage authority | 2 ms |
| 81 | `validate-phase-manifest` | **Approval gates**: the phase manifest's forbidden actions and owner-approval list | 1 ms |
| 82 | `validate-evidence-pack` | **Phase closure**: the evidence pack schema that closure relies on | 1 ms |
| 83 | `validate-forbidden-actions` | **Protected actions**: the forbidden-action and production-deploy safety gates | 1 ms |
| 84 | `validate-review-agents` | **Approval gates**: required independent reviews and owner approval for external tools | 1 ms |
| 85 | `validate-staging-deploy-request` | **Protected actions**: a staging deploy needs an owner approval token | 1 ms |
| 86 | `validate-staging-deploy-output` | **Secrets**: secret scan of deploy templates and examples | 1 ms |
| 87 | `validate-proof-request` | **Protected actions**: staging proof needs owner approval; secrets not required | 1 ms |
| 88 | `validate-plan-staleness` | **Approval gates**: an approved plan goes stale when a recorded input changes | 1 ms |
| 89 | `validate-provider-context-guards` | **Approval gates, money and client data**: prohibited actions refused, owner-gated actions queued, provider context guarded | 1 ms |
| 90 | `validate-forge-integrations` | **Secrets**: integration playbooks keep keys server-side and carry names only, never values | 1 ms |
| 91 | `val-cd-b4-protected-plan-reducer-permit1a` | **Approval gates**: a plan-governed operation cannot hold a permit without an active approved plan | 1 ms |
| 92 | `validate-staging-deploy-guard` | **Protected actions**: production refused by default, staging deploy needs owner approval | 0 ms |

**Total measured time of the critical-always tier: 1,340.5 seconds (22.3 minutes).** Of this, 60 validators under 5 seconds total 29.9 seconds. The 32 heavy ones total 21.8 minutes.

## 4. How affected-module selection would work

1. Each affected-module validator has a list of paths (`paths` in tiers.json). These are the folders and files it reads. The lists come from the speed-cache declarations (the work on the speed branch, PR #32). For the 41 validators that have no declaration there, the lists come from a one-time trace of which folders each one read.
2. A change is a list of changed files. A validator is selected when any changed file is inside one of its paths, or one of its paths is inside a changed folder.
3. Critical-always validators run every time, whatever the change.
4. **If a change touches nothing mapped to any path, the full suite runs.** This is the safe default. The cost is that a change to a root file such as the readme costs the full 34.7 minutes.

What this would cost, computed from the path lists (estimates, not runs):

| Change | Selected validators | As drafted (critical + affected) | Option B (section 5) |
|---|---|---|---|
| Docs folder only (this document) | 8 affected | 28.2 min | about 16.3 min |
| Agent source (`projectos/agent/src`) | 55 affected | 28.2 min | about 20.6 min |
| Host Rust source (`projectos/host`) | 27 affected | 32.8 min | about 28.6 min |
| Forge source (`projectos/forge`) | 9 affected | 26.9 min | about 15.8 min |
| Workflow file (`.github/workflows`) | 1 affected | 22.3 min | about 0.5 min |
| Readme or other unmapped file | none, so full suite | 34.7 min | 34.7 min (full suite) |

The reason the numbers stay high is in section 6, risk 3. Read paths are often wide, so most changes pick up heavy validators.

## 5. The speed problem, and the options

The goal is that targeted validation takes seconds. Tiering by guard type does not reach that, for two reasons:
- The 32 heavy critical validators are heavy because they read wide parts of the tree (whole `docs` or `projectos` folders). Their results cannot be reused when a small change happens elsewhere.
- Most changes touch one of those wide paths, so the heavy validators get selected.

Options for the owner:

- **Option A. Adopt as drafted.** All 92 critical validators run every change. Floor: 22.3 minutes on every change, with no speed gain on the critical path. Not recommended.
- **Option B. Split critical.** The 60 fast critical validators (about 30 seconds) run every change. The 32 heavy ones run when a change touches their own paths, and always in the nightly full suite. This meets "every change" for the cheap guards and is honest that the heavy ones are slower. It still means that many changes run 15 to 29 minutes. **This changes the instruction "critical validators run on every change" for 32 validators, so it needs the owner's explicit approval.**
- **Option C. Narrow the heavy validators' read paths, then cache them.** The cache work (PR #32) is not merged, and its declarations have the gaps in section 6. Only after C does the seconds goal look reachable for most changes.

**Recommendation (for the owner to decide): B now, with C as the follow-up that makes B fast.** Neither B nor C alone meets "seconds" for every change, and we should say so on the card.

## 6. Risks, stated plainly

1. **A cross-cutting guard placed in the wrong tier.** An affected-module validator only runs when its paths change. A guard that depends on code outside its paths can be broken without its tier running. Two validators are critical for this reason: `validate-reliability-hardening` (junk input at every governed entry point) and `val-projectos-trust-boundary1a` (the declared trust boundary matches the code). Other borderline cases are in section 8.
2. **Under-declared read paths.** The cache declarations on PR #32 do not list everything a validator reads. Concrete case: `validate-ci-workflow-template` checks for a `.github/workflows` folder, but its declaration does not include that folder. A stale pass could replay after such a folder appears. This proposal adds that path in tiers.json. PR #32 now makes that validator always-run in the cache (commit `8b789ed2`), because it walks the whole repository. Three validators start child processes that the trace could not see into (`val-projectos-port-agents1a`, `val-projectos-port-computer1a`, `val-projectos-tenant-rls1a`), so their true read paths are not fully known.
3. **Wide read paths make the tiers slow.** For example, `val-projectos-port-context1a` (267 s) is declared on the whole `docs` and `projectos` folders, so almost any change selects it. Narrowing that path is the main speed lever.
4. **Full-suite fallback is expensive.** A change to a root file costs 34.7 minutes. This is safe, but it will be the common case for root-level edits unless the mapping grows.
5. **The timings are from one run.** See section 7. Treat every time here as approximate.
6. **The decision inbox has no validator of its own.** The inbox (Phase 2, PR #30) guards who may decide an item. Its checks live in unit tests (`projectos/core` and `projectos/agent` test folders) that are not part of the 184-validator suite. So the critical list does not directly protect the inbox. A validator for it should be added in a later phase. This proposal does not add one.
7. **Validators that were not measured in their current form.** `val-projectos-provider-roles1a` changed after the timing run, so its time is out of date.

## 7. Where the timings come from

- Source: one speed-benchmark run on 21 December, all 184 validators in one process in run order, on commit `8dd2b541`. The raw data is copied to `docs/evidence/VALIDATOR-TIERING-20261222/timing-source.json`.
- **All 184 validators have a measured time.** None is unknown. The full-validate logs carry no per-validator times, so they cannot cross-check these numbers.
- One validator (`val-projectos-provider-roles1a`) changed after the run and is marked for re-measurement.
- The single-process total is 34.7 minutes. The issue describes about 20 minutes. We could not reconcile the two from the evidence we have. This proposal uses the measured 34.7 minutes and flags the gap.
- Measured times are per validator in one process, so module loading is shared between them. That can make later validators look faster or slower than they would be alone.

## 8. Judgement calls the owner should check

- **Memory and skills as approval gates (critical).** `val-projectos-port-memory1a`, `val-projectos-memory-stores1a`, `val-projectos-memory-provenance1a`, `val-projectos-proposal-door-wiring1a`, `val-projectos-port-skills1a` and `val-projectos-skills-adopt1a` guard whether memory or skills change without the owner. Together they take 5.7 minutes. Moving them to affected-module would bring the critical total to about 16.7 minutes.
- **Windows host protected-operation chain (critical).** 28 `val-cd-b4-*` and `val-projectoshost-*` validators are critical. They guard whether a protected operation can proceed (permits, owner presence, elevation, IPC identity). Together they take 6.8 minutes. The installer, service and build-plumbing ones are affected-module.
- **Config that sets approval rules (critical).** `validate-phase-manifest`, `validate-review-agents`, `validate-forbidden-actions`, `validate-evidence-pack` and `validate-plan-discovery-import` decide which actions need approval and what closure requires. If changed, they would be expected to run.
- **Stage exit proofs (affected).** `val-projectos-stage4-exit-proof1a` and `val-projectos-memory-exit-proof1a` judge recorded evidence on spend and approvals. They are affected-module on their evidence folders. Moving them to critical would add about 6 seconds in total (1.4 s and 4.3 s), so the choice is about relevance, not speed.
- **Imported files (affected).** `val-projectos-file-inbox-inert1a` keeps imported owner files from being treated as instructions. It could be critical if client documents count as client data.
- **Full-suite only (6).** `validate-desktop-e2e`, `validate-wsl2-provider`, `validate-v2-closure-evidence`, `val-projectoshost-build-provenance1a`, `val-projectos-packaged-runtime-contract1a` and `val-projectos-release-workspace-freshness1a`. They are cheap (0.2 s together), so this tier is about relevance, not speed.
- **Retired validators.** `val-watchdog-conformance` and `validate-claude-worker` stay retired and unchanged, as the registry already says.

## 9. What this PR does and does not do

- Adds `docs/validator-tiering-proposal.md`, `docs/evidence/VALIDATOR-TIERING-20261222/tiers.json`, `check-tiers.mjs`, and two evidence copies (`timing-source.json` and `undeclared-trace-roots.json`).
- Does not change `validate-all.cjs`, any validator, any runner or any CI workflow.
- Does not run the full validate. The coverage check (`check-tiers.mjs`) passes: 184 registered, 184 entries, no missing, no extra, no duplicates.
- `validate-no-secrets.cjs` passes.
- Not merged. Awaiting the owner's card.
