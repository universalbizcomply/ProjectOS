# Cross-review round 2: Gemini seat

VERDICT: CONCERNS *(Advisory cross-review round 2 from the Gemini seat; authorises nothing.)*

All eight Round 1 findings in [review-r1-gemini.md](docs/evidence/GK-SEAT-DISCUSS-20261223/review-r1-gemini.md) are addressed in [seat-gatekeeper-design.md](docs/seat-gatekeeper-design.md) v2, but the new §4.9 recovery design and shadow/consumed file placement introduce one HIGH and two MEDIUM regressions.

## Round 1 findings status

1. **[HIGH] Codex Windows dispatch & isolation (§4.4):** **FIXED** — packet moves to stdin (`exec -`), omitting `WINDOWS_SANDBOX` intentionally blocks commands, and A9G preventive isolation proof is required before even `qualifying` (S10).
2. **[HIGH] Exhaustive mode dispatch in `closure.ts` and `reconcile.ts` (§4.1):** **FIXED** — all six mode readers are named, `provenanceOfMode` is exhaustive, and closure/reconcile route to the interactive owner relay (S9).
3. **[HIGH] Interruption recovery & persistent correction budget (§4.9):** **FIXED** — adds a durable installation-state journal checked before worker launch (including fresh runs), durable correction count, `decisionId` in `AttemptRecord`, separate consumed path, and `delegatedTo` on fallback (new regressions below).
4. **[HIGH] Seat free text in public `GKDEC-*.json` (§4.8):** **FIXED** — `reason` and `nextClaudeInstruction` stay local, public records carry digests only, and a hygiene scan fails closed to owner relay (S11).
5. **[MEDIUM] Code ceiling for verdicts/stops (§4.3):** **FIXED** — `PHASE1_SEAT_VERDICTS` and `PHASE1_SEAT_STOPS` are immutable code constants that config may only narrow (S4).
6. **[MEDIUM] Validator conflict & digest anchor (§4.8, §4.10):** **FIXED** — digests are anchored in `evidence.json`, reads go through a narrowed `gatekeeperConfig.ts` export, and the validator updates in lockstep.
7. **[LOW] Factual `file:line` and path errors:** **FIXED** — path convention stated and Round 1 citations corrected (two new minor offsets below).
8. **[LOW] Multi-message scan, LOW-acceptance fallback, contract purity:** **FIXED** — §4.5 scans all `agent_message` items, §4.6 builds fallback as a real interactive request preserving LOW-only acceptance, and §4.1 enforces pure contract modules.

---

## New findings (Round 2)

### 1. [HIGH] §4.9 recovery omits candidate-digest re-verification on `answered` and lacks terminal states for stopped/relayed entries
- **Invariant:** S3, S7, S8.
- **Failure:** *Actor:* real interruption (crash after `answered`/`consumed`, or next run after `DO_NOT_PROCEED`/`AWAITING_OWNER`). *State:* §4.9 keys the journal per `(project, phase, subjectCommit)` with only four states (`asked`, `answered`, `consumed`, `applied`), where `applied` requires an attempt record citing `decisionId`. *Wrong outcome:* (a) On `answered` with no consumed file, recovery re-checks the transcript and applies the decision without re-checking live `computeCandidateIdentity` against the journal's `candidateDigest` or re-running `authoriseCorrection`, allowing a stale amendment to apply to uncommitted files changed after the crash (S3); (b) Valid `DO_NOT_PROCEED`/`AWAITING_OWNER` verdicts write `.consumed.json` with no next attempt record, and `asked`/`consumed` fallbacks hand off to owner relay with no terminal `stopped`/`relayed` state — so subsequent runs on the same `subjectCommit` repeatedly hit the unfinished journal entry before worker launch and loop back into owner relay.
- **Fix:** In `answered` recovery, require `computeCandidateIdentity === journal.candidateDigest` and `authoriseCorrection` before consuming/applying (mismatch discards to owner relay). Add terminal states (`stopped` for `DO_NOT_PROCEED`/`AWAITING_OWNER`; `relayed` recording the interactive fallback `requestId` once handed off), and specify building pre-worker fallback requests from the saved packet.

### 2. [MEDIUM] `.projectops/gatekeeper-seat/` consumed files break candidate identity and closure G4-13
- **Invariant:** S3, S8, S13.
- **Failure:** *Actor:* runner during any seat amendment or interruption recovery. *State:* §4.9 places seat `.consumed.json` files in `.projectops/gatekeeper-seat/` inside the checkout, which is neither excluded by `isAskingRecord()` ([candidateIdentity.ts](projectos/agent/src/loop/candidateIdentity.ts#L132-L145)) nor in [.gitignore](.gitignore). *Wrong outcome:* Creating `.consumed.json` mutates `computeCandidateIdentity` (tripping post-dispatch/continuation candidate checks) or leaves an untracked spend marker that pollutes commits or blocks closure under G4-13 (clean working tree).
- **Fix:** Store seat `.consumed.json` under `nodeInstallationStateDir()` beside the dispatch journal (matching degraded-mode spend records), or add `.projectops/gatekeeper-seat/` with a closed filename regex to `isAskingRecord()` and `.gitignore`.

### 3. [MEDIUM] `qualifying` (shadow) seat records can collide with interactive `GKDEC-<requestId>.json`
- **Invariant:** S7, S13.
- **Failure:** *Actor:* healthy seat in `qualifying` mode. *State:* §4.2 records the shadow answer while still running the owner relay for the same stop (`requestId`), and `recordGatekeeperDecisionEvidence` ([gatekeeperConfig.ts](projectos/agent/src/loop/gatekeeperConfig.ts#L132-L182)) uses `createExclusive` on `.projectops/gatekeeper-decisions/GKDEC-<requestId>.json`. *Wrong outcome:* If a shadow run writes to `.projectops/gatekeeper-decisions/GKDEC-<requestId>.json`, the owner's relayed decision for the same `requestId` hits `'conflict'` and is refused ([interactiveGatekeeper.ts](projectos/agent/src/loop/interactiveGatekeeper.ts#L242-L255)).
- **Fix:** State in §4.2/§4.8 that `qualifying` shadow records are written only under `nodeInstallationStateDir()`, never to `.projectops/gatekeeper-decisions/`.

### 4. [LOW] Minor citation offsets and host-primitive notes
- **Invariant:** Factual accuracy; S13.
- **Failure:** *Actor:* builder following v2 verbatim. *State:* (a) §4.1 cites `gatekeeperConfig.ts:390-530` for `loadGatekeeperConfig` (starts at [gatekeeperConfig.ts:512](projectos/agent/src/loop/gatekeeperConfig.ts#L512-L535)) and `commands/closure.ts:1126-1236` omits the `mode === 'unattended'` branch at [closure.ts:1106](projectos/agent/src/commands/closure.ts#L1106-L1125); (b) §4.4 assumes stdin delivery and process-tree kill, whereas `ExecOptions` ([system.ts](projectos/agent/src/system.ts#L38-L115)) has no `stdin` field and `spawnSync` does not kill child trees; (c) §4.4 writes the packet inside the `--cd` folder while calling it an "empty packet folder".
- **Fix:** Correct the two line ranges, note the `system.ts` stdin/tree-kill additions in SEATGK1A, and keep `--cd` an empty folder separate from the saved packet.

