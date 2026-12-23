# Cross-review round 3: Gemini seat

VERDICT: CONCERNS *(Advisory cross-review round 3 from the Gemini seat; authorises nothing.)*

All four Round 2 findings from [review-r2-gemini.md](docs/evidence/GK-SEAT-DISCUSS-20261223/review-r2-gemini.md) are fixed in [seat-gatekeeper-design.md](docs/seat-gatekeeper-design.md) v3. One concrete new failure remains where v3's post-`consumed` owner-relay fallback and live consumption ordering collide with the existing exclusive `GKDEC-<requestId>.json` writer.

## Round 2 findings status

1. **[HIGH] §4.9 recovery candidate re-check & terminal states:** **FIXED** — §4.9 re-verifies `candidateDigest`, `checkGatekeeperDecision`, and `authoriseCorrection` before consuming on `answered`, adds terminal states (`applied`, `stopped`, `relayed`), and §4.6 builds fallback requests from the saved packet.
2. **[MEDIUM] `.projectops/gatekeeper-seat/` consumed files in checkout:** **FIXED** — §4.9 moves both the dispatch journal and seat consumed files into the installation state directory, preventing candidate-identity, clean-tree G4-13, and resume conflicts.
3. **[MEDIUM] `qualifying` shadow collision with `GKDEC-<requestId>.json`:** **FIXED** — §4.2 and S11 restrict shadow records strictly to the installation state directory, never `.projectops/gatekeeper-decisions/`.
4. **[LOW] Citation offsets, `system.ts` host primitives, and empty `--cd` folder:** **FIXED** — citations to [gatekeeperConfig.ts](projectos/agent/src/loop/gatekeeperConfig.ts#L509-L535) and [closure.ts](projectos/agent/src/commands/closure.ts#L1047-L1548) are accurate, SEATGK1A adds stdin and process-tree kill to [system.ts](projectos/agent/src/system.ts#L38-L115), and §4.4 separates the packet from the empty `--cd` folder.

---

## Concrete new failures in v3

### 1. Post-`consumed` owner-relay fallback and pre-`authoriseCorrection` consumption collide with exclusive `GKDEC-<requestId>.json`
- **Severity:** MEDIUM
- **Invariant:** S7, S8, S13
- **Failure:**
  - *Actor:* A real interruption (crash after `consumed`, before writing the next `AttemptRecord`), or a hostile seat returning `AMENDMENT_REQUIRED` with a disallowed `correctionPaths` entry.
  - *State:* §4.5 orders single-use consumption *before* `authoriseCorrection` (mirroring [interactiveGatekeeper.ts](projectos/agent/src/loop/interactiveGatekeeper.ts#L236-L262) + [runner.ts](projectos/agent/src/loop/runner.ts#L1857-L1885), unlike §4.9's `answered` recovery which runs `authoriseCorrection` first), and §4.8/§4.9 follow the record-then-consume sequence that writes `.projectops/gatekeeper-decisions/GKDEC-<requestId>.json` (`SeatGatekeeperDecision`) before `consumed`. When recovery sees `consumed` + `AMENDMENT_REQUIRED` with no citing `AttemptRecord`, §4.9 falls back to the owner relay built from the saved packet (§4.6), which re-derives the exact same `requestId` ([gatekeeperTurn.ts](projectos/agent/src/loop/gatekeeperTurn.ts#L360-L411)).
  - *Wrong outcome:* When the owner submits their interactive fallback decision, `recordGatekeeperDecisionEvidence` ([gatekeeperConfig.ts](projectos/agent/src/loop/gatekeeperConfig.ts#L132-L182)) hits `createExclusive` `'conflict'` against the seat's existing `GKDEC-<requestId>.json` (`SeatGatekeeperDecision` vs `InteractiveGatekeeperDecision`), causing [interactiveGatekeeper.ts](projectos/agent/src/loop/interactiveGatekeeper.ts#L236-L250) to refuse the owner's real decision and deadlock the fallback relay (and any `consumedDecisionIds` entry for `GKDEC-<requestId>` also trips replay refusal in `checkGatekeeperDecision`).
- **Fix:**
  1. In live seat dispatch (§4.5), run `authoriseCorrection` (for `AMENDMENT_REQUIRED`) *before* consuming, matching §4.9's `answered` recovery.
  2. Defer writing public `.projectops/gatekeeper-decisions/GKDEC-<requestId>.json` until the terminal transition (`applied` or `stopped`) after the attempt or stop record exists — or derive a distinct fallback `requestId` (binding the superseded seat `requestId`) whenever relaying after `consumed`.

