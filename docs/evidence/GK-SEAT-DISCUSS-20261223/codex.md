## 1. Is the straw man sound?

**Directionally yes. The biggest hole is confusing a read-only reviewer with an isolated decision-maker.**

The Codex adapter explicitly acknowledges that its sandbox permits reads outside the checkout and that loopback is reachable (`projectos/agent/src/loop/adapters/codexCli.ts:22,422`). Gemini’s plan-mode probe establishes considerably less (`projectos/agent/src/loop/adapters/antigravityCli.ts:18–27`).

A hostile evidence file could steer a seat into reading unrelated information or invoking local services before transcript inspection rejects the answer. Retrospective rejection cannot undo that exposure.

For the pilot, give each seat a runner-built, bounded evidence packet in an isolated working directory, with no repository-controlled configuration, shell, plugins or external tools. Require demonstrated enforcement for each adapter. A seat that cannot meet that boundary remains advisory.

## 2. Multi-provider policy

Recommend **(c), with (b) for higher-authority decisions**.

| Situation | Policy |
|---|---|
| Bounded correction within an existing grant | One delegated, independent seat |
| Acceptance of residual LOW findings | Two independent seats, once separately authorised |
| Protected or owner-only decision | Owner directly |
| Explicit refusal or disagreement | Stop and refer to owner |
| Unavailable primary | Pre-authorised equivalent secondary, for single-seat decisions only |
| Malformed, suspicious or interrupted response | Owner relay |

Dispatch required pairs concurrently. Require agreement on the actionable decision, including correction scope, wherever applicable. Never combine permissions from different answers.

Allow fallback only on objectively established unavailability before a substantive answer. Never seek another opinion to overturn a refusal.

This removes the routine 66-minute human dependency without making every correction dependent on two subscriptions.

## 3. Provenance and independence

**A shared operating-system account cannot provide cryptographic proof of seat authorship through a nonce and transcript hash alone.** Under the stated threat model, runner-observed provenance is defensible because the runner and machine account are trusted.

Require the runner to:

- End the implementer session before dispatch and prevent concurrent worker access to decision storage.
- Resolve an owner-approved executable and adapter, verify subscription authentication, and exclude metered credentials and configuration.
- Generate a fresh unpredictable nonce and capture the child process’s stdout directly. Accept exactly one matching final assistant response. Never accept a worker-supplied file or marker echoed in tool output.
- Recompute candidate and evidence digests before dispatch and after completion.

Reuse `projectos/agent/src/loop/independentReview.ts:154–175,191–215`.

Record the request and decision IDs, request digest, subject commit, candidate and evidence digests, stop, nonce, seat, adapter and executable version/hash, runner revision, committed delegation and policy digests, timestamps, exit status, transcript digest, canonical decision digest and consumption status.

Keep raw transcripts and provider session identifiers in protected local storage. Publish only sanitised records and opaque correlations. A later reader can verify binding and consistency. Independent proof against a malicious machine account would require a separate trust boundary or provider attestation.

## 4. Prompt injection and verdict ceiling

**Pilot ceiling: `AMENDMENT_REQUIRED`, `DO_NOT_PROCEED`, `AWAITING_OWNER`.** Disable `APPROVED_TO_PROCEED` initially.

Evidence is untrusted data. Use a fixed runner-owned instruction, structured evidence sections, size limits, allowlisted evidence sources and an explicit decision schema. Reject duplicate keys, unknown fields, claimed provenance, extra verdicts, incomplete streams and unexpected tool activity.

Prompt instructions alone cannot guarantee immunity. Bound the consequences mechanically:

- Intersect seat permissions with the committed delegation, applicable stop verdicts and existing correction maximum.
- Require exact permissible paths through `authoriseCorrection` (`projectos/agent/src/loop/correctionBoundary.ts:276`).
- Preserve correction budgets and require fresh verification and independent review.
- Never let model text expand an execution grant.

A future approval capability could cover only the already-defined LOW-only exception with passing checks (`projectos/agent/src/loop/gatekeeperRouting.ts:75–85,185–190`), subject to separate owner approval and dual agreement.

## 5. Muse/Ronnie

Reserve `muse` as a disabled adapter kind. Include Ronnie immediately as **advisory research** through issue #14, with comments treated as untrusted evidence.

The shared GitHub identity cannot distinguish Ronnie, Claude and Murad. A nonce posted publicly would establish no authorship either.

Activation requires a verified supported headless subscription interface, direct runner capture, enforceable isolation, bounded execution, independent identity and explicit delegation. Do not repurpose the Chrome native-messaging host or automate desktop interactions as an authority channel.

## 6. Acceptance criteria and review stopping rule

1. **Subscription only.** Tests establish that missing authentication, quotas and provider failures cannot reach metered transports or local models.
2. **Independent origin.** Worker-written decisions, forged stdout markers, executable substitution and worker-controlled configuration are refused or inaccessible.
3. **Strict binding.** Wrong nonce, stale subject, changed evidence, duplicate keys, additional verdicts and provenance claims fail closed.
4. **Authority ceiling.** Every owner-only action remains unreachable, including production, client messages, database mutations and real backup copying. Commit/push require their existing separate authority.
5. **Bounded correction.** Invalid paths reject the entire amendment. Retry limits survive restarts.
6. **Single use.** Interrupt after dispatch, after response capture, after evidence persistence, after consumption and before worker launch. Restart must never apply a decision twice or silently grant a fresh correction budget.
7. **Provider failures.** Exercise timeout, rate cap, malformed output, disagreement and unavailable secondary. Each reaches its specified safe outcome.
8. **Privacy.** Public records contain no secrets, account identifiers or raw transcripts.
9. **Continuity.** A fresh brief carries the previous validated instruction as bounded, attributed data tied to the same subject and decision. It grants no authority.
10. **Live proof.** Demonstrate one successful bounded correction and one fail-closed owner relay per enabled adapter. Measure dispatch-to-decision latency.

**Stopping rule:** maximum three review rounds. Require all invariants passing and zero unresolved HIGH/MEDIUM findings. Subsequent rounds examine fixes, regressions and concrete new failures within the pilot threat model. Record LOW residuals for owner disposition. If the cap is reached with blockers, stop for owner review. No automatic approval.

## 7. Existing implementation traps

- **Binary routing.** `projectos/core/src/gatekeeperMode.ts:44–48,87–88` and `projectos/agent/src/loop/runner.ts:1233–1234` assume two modes. Adding `seat` without exhaustive dispatch risks entering unattended processing or claiming Host attestation.
- **Delegation coupling.** `.projectops/authority/closure-delegation.json:7–12` combines ChatGPT’s review, closure and technical scopes. `projectos/agent/src/loop/gatekeeperConfig.ts:329–331` resolves one string. Introduce separately scoped seat authority so Gemini cannot inherit closure or source-control powers.
- **Evidence loses actionable fields.** `projectos/agent/src/loop/gatekeeperConfig.ts:150–174` omits `nextClaudeInstruction` and `correctionPaths`. Persist both validated fields and bind them to the evidence digest.
- **Crash recovery.** `projectos/agent/src/loop/interactiveGatekeeper.ts:236–262` records, consumes, then applies. Exclusive consumption (`gatekeeperHandoff.ts:299–302`) prevents duplicate spending but does not establish whether execution started. Add durable execution state and reconcile ambiguous interruptions with the owner.
- **Role separation is weaker than provider separation.** `projectos/agent/src/loop/reviewRoles.ts:23–25` permits same-provider review. Dual-seat agreement must explicitly require distinct providers.

**Recommendation:** approve the design direction for consideration, beginning with a bounded Codex correction pilot, Gemini qualification and disabled Muse support. This review authorises no implementation or delegation change.
