# Cross-review round 1: Gemini seat

**VERDICT: CONCERNS** *(Advisory cross-review from the Gemini seat; authorises nothing.)*

The overall direction in [seat-gatekeeper-design.md](docs/seat-gatekeeper-design.md) aligns well with the three-seat discussion and reuses the right shared contracts, but a build following it verbatim would break on the A9G Windows host and leave concrete safety/interruption gaps.

---

### 1. [HIGH] Codex dispatch (§4.4) breaks on Windows A9G and overstates read-only isolation
- **Invariant:** S10, S13 (and §1 goal: removing the 66-minute owner-relay wait).
- **Concrete failure:** *Actor:* down/hostile seat or hostile evidence text on the A9G. *State:* `seat` mode spawns `codex-gatekeeper` with §4.4's exact argv (`exec --sandbox read-only --ephemeral --ignore-user-config --ignore-rules --json --cd <packet folder>`) and a prompt pointing to the packet file. *Wrong outcome:* (a) Without `WINDOWS_SANDBOX` (`-c windows.sandbox="elevated"`, [codexCli.ts](projectos/agent/src/loop/adapters/codexCli.ts#L62-L70)), `--ignore-user-config` causes Codex on Windows to reject every read (`blocked by policy`), failing 100% of dispatches back to the owner relay; (b) Even with `WINDOWS_SANDBOX`, Codex's shell starts in `C:\`, not `--cd` ([codexCli.ts](projectos/agent/src/loop/adapters/codexCli.ts#L72-L88)), so relative packet reads fail or trip `commandLeavesCheckout`; (c) §4.4 claims `--cd <packet folder>` prevents reading repo/home files, contradicting [codexCli.ts](projectos/agent/src/loop/adapters/codexCli.ts#L20-L31) and [codexCli.ts](projectos/agent/src/loop/adapters/codexCli.ts#L420-L423) (read-only blocks writes, not reads or loopback; path/network checks are post-hoc heuristics).
- **Fix:** Prefer passing the bounded packet on stdin (`codex exec -`, A9G-verified) and refusing *any* `command_execution`; otherwise require `WINDOWS_SANDBOX`, pass the full packet path, bind `commandLeavesCheckout` to `packetDir`, and state read/loopback isolation honestly as post-hoc heuristic detection.

### 2. [HIGH] Incomplete exhaustive mode dispatch in `closure.ts` and `reconcile.ts`
- **Invariant:** §2 Rule 3, S1, S4, S7, S9.
- **Concrete failure:** *Actor:* operator/loop running `closure request`, `closure resume`, or `reconcile` while `.projectops/gatekeeper.json` is committed with `"mode": "seat"`. *State:* [closure.ts](projectos/agent/src/commands/closure.ts#L1126-L1236) and [closure.ts](projectos/agent/src/commands/closure.ts#L1549-L1556) are omitted from §4.1's exhaustive dispatch list and check only `mode === 'unattended'`; [reconcile.ts](projectos/agent/src/commands/reconcile.ts#L181-L216) uses `if (gatekeeper.mode === 'interactive') ... else ...`; `provenanceOfMode` ([gatekeeperMode.ts](projectos/core/src/gatekeeperMode.ts#L85-L87)) is binary. *Wrong outcome:* `reconcile` routes `seat` into its unattended/metered `else` branch (where only `APPROVED_TO_PROCEED` discharges debt, [reconciliation.ts](projectos/agent/src/loop/reconciliation.ts#L85)), and `closure` silently treats `seat` as `interactive` with no explicit contract.
- **Fix:** Add `commands/closure.ts` to §4.1, explicitly route `closure` and `reconcile` to interactive owner relay (never a seat, never `unattended`) when `mode === 'seat'`, and make `provenanceOfMode` an exhaustive switch.

### 3. [HIGH] Interruption recovery (§4.9) cannot enforce single-use or persistent correction budgets
- **Invariant:** S5, S7, S8.
- **Concrete failure:** *Actor:* real interruption (crash/kill mid-dispatch or after `consumed`). *State:* `correctionsApplied` is an in-memory array ([runner.ts](projectos/agent/src/loop/runner.ts#L1007)), `attempts` is per-invocation ([runner.ts](projectos/agent/src/loop/runner.ts#L17-L20)), `AttemptRecord` ([attemptLedger.ts](projectos/agent/src/loop/attemptLedger.ts#L43-L50)) carries no `decisionId`/`requestId`, and non-ledger routes pass `consumedDecisionIds: []` ([run.ts](projectos/agent/src/commands/run.ts#L210)). *Wrong outcome:* (a) Restart resets `correctionsApplied`, granting a fresh correction budget; (b) At `consumed, not applied`, `attemptLedger.ts` cannot tell whether the latest attempt was pre-gate or the correction attempt; (c) A fresh run starts a new `sessionId`/worker before reaching the gate, deriving a new `requestId` and bypassing `asked -> owner relay`; (d) Reusing `.projectops/gatekeeper-interactive/<requestId>.consumed.json` collides with `nodeInteractivePort.publishRequest` ([gatekeeperHandoff.ts](projectos/agent/src/loop/gatekeeperHandoff.ts#L256-L286)) on fallback.
- **Fix:** Store an installation-state (`nodeInstallationStateDir()`) per-(project, phase, subjectCommit) seat dispatch journal (with `requestId`, state, `candidateDigest`, target attempt number, and durable correction count) checked *before* worker launch; bind `decisionId` in `AttemptRecord`; separate seat `.consumed` files from interactive handoffs; restore `closure-delegation.json`'s `delegatedTo` as `expectedDecider` on owner-relay fallback.

### 4. [HIGH] Unsanitised seat free text in committed `GKDEC-*.json` can leak user paths/account IDs
- **Invariant:** §2 Rule 5, S11.
- **Concrete failure:** *Actor:* hostile/confused seat or hostile evidence text. *State:* §4.4 gives the seat a packet path under `nodeInstallationStateDir()` (`C:/Users/<owner>/...`), and §4.8 commits `reason` and `nextClaudeInstruction` to `.projectops/gatekeeper-decisions/GKDEC-<id>.json`. §4.5 only checks `credentialShaped` and bidi/control chars. *Wrong outcome:* A seat echoing the packet path, username/email, or a provider thread/session ID in `reason` or `nextClaudeInstruction` leaks it into the public repository.
- **Fix:** Add a mandatory runtime hygiene gate in §4.5/§4.8 that rejects (failing closed to owner relay) any seat text containing local user paths, emails, or thread/session/conversation IDs before writing `GKDEC-*.json`.

### 5. [MEDIUM] `verdictCeiling` and `stops` in JSON (§4.3) are not pinned to an immutable code ceiling
- **Invariant:** S4, §4.6.
- **Concrete failure:** *Actor:* misconfigured delegation or hostile seat. *State:* §4.3 models `verdictCeiling` and `stops` as JSON fields in `closure-delegation.json` without specifying a hard-coded Phase 1 ceiling check. *Wrong outcome:* An exact build trusting the JSON arrays could allow a single seat to return `APPROVED_TO_PROCEED` on `UNRESOLVED_CRITICAL_OR_HIGH` or `CONTINUATION_READY`.
- **Fix:** Specify immutable code constants (`PHASE1_SEAT_VERDICTS`, `PHASE1_SEAT_STOPS`) and refuse any committed `gatekeeperSeatDelegation` naming values outside them (config may only narrow).

### 6. [MEDIUM] SEATGK0A (§4.10) and closure transcript check (§4.8) conflict with `val-projectos-gate-decision-evidence1a` and lack a digest anchor
- **Invariant:** S2, S12, §4.8.
- **Concrete failure:** *Actor:* builder implementing SEATGK0A/1A. *State:* [val-projectos-gate-decision-evidence1a.cjs](projectos/validators/val-projectos-gate-decision-evidence1a.cjs#L119-L125) forbids any module except `gatekeeperConfig.ts` from referencing `.projectops/gatekeeper-decisions`, and `recordGatekeeperDecisionEvidence` ([gatekeeperConfig.ts](projectos/agent/src/loop/gatekeeperConfig.ts#L132-L176)) writes no digest to any runner-owned ledger. *Wrong outcome:* Readers in `contextRun` or `closureGate` fail the validator, "bound by digest" (§4.10) has nothing to verify against, and closure (§4.8) has no authoritative list of which `GKDEC-*` records belonged to the run.
- **Fix:** Record accepted `(decisionId, evidenceSha256, transcriptSha256)` in the runner's `evidence.json` and installation audit log, expose a narrowed non-authority reader only from `gatekeeperConfig.ts`, and update `val-projectos-gate-decision-evidence1a` in lockstep.

### 7. [LOW] Factual `file:line` and path errors
- **Invariant:** Factual accuracy against cited code.
- **Concrete failure:** Repo paths omit `projectos/`; [gatekeeperDecision.ts](projectos/core/src/gatekeeperDecision.ts#L4-L8) (§1) is about prose vs structured records (implementer refusal is lines 187–189, 267–269); [gatekeeperConfig.ts](projectos/agent/src/loop/gatekeeperConfig.ts#L329-L331) (§4.3) is `ClosureCommitDelegationState` (not `delegatedTo`, lines 278, 283–286, 325); [gatekeeperDecision.ts](projectos/core/src/gatekeeperDecision.ts#L241-L246) (§4.3) checks `subjectCommit` (not `decidedBy`, lines 262–269); [closure.ts](projectos/agent/src/commands/closure.ts#L148-L154) reads the approved plan, not `closure-delegation.json`; minor offsets at `codexCli.ts:175` (argv at 185), `antigravityCli.ts:44` (const at 45), `gatekeeperRouting.ts:36` (bidi only; control-char strip at 316).
- **Fix:** Correct these citations before merge.

### 8. [LOW] Minor enforcement details for SEATGK1A
- **Invariant:** S3, S7, contract purity.
- **Concrete failure:** `readCodexEvents` ([codexCli.ts](projectos/agent/src/loop/adapters/codexCli.ts#L520-L523)) overwrites `lastMessage`, so rejecting a second `PROJECTOS-GATE` line (§4.5) must scan *all* `agent_message` items; [runner.ts](projectos/agent/src/loop/runner.ts#L2447-L2455) strips `acceptableLow` before `consultGatekeeper` when `mode !== 'interactive'`, affecting owner-relay fallback; any new gatekeeper contract module must stay pure (ports only) per [val-projectos-gatekeeper-contract1a.cjs](projectos/validators/val-projectos-gatekeeper-contract1a.cjs#L41-L58).
- **Fix:** Note all three in §4.5, §4.6, and §6.

