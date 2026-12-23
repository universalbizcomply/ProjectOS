# ProjectOS — Gatekeeper on subscription seats (ChatGPT, Gemini, Muse) — design

**Status:** design only, 23 December 2026, version 5 (after cross-review rounds 1 to 4, with the Muse Code seat from Card 38). No code, no config change, no delegation change. This document authorises nothing.

**Owner instruction:** Card 37 on issue #14, answered by Murad:
- "Design it now where it's not just chatgpt but other providers like Gemini too";
- then "also add cli for muse/ronnie";
- then Card 38, "Add Muse Code": Meta's terminal agent becomes the Muse seat (§4.12).

**Owner gates:**
- Murad gets a decision card before this branch merges.
- He gets another card before any build phase starts.
- Changing who may decide is a change to the committed authority file, so it is a separate owner card.

**How it was made:** blueprint §5.2.
- The three seats discussed first: `docs/evidence/GK-SEAT-DISCUSS-20261223/`.
- Codex and Gemini then cross-reviewed this document. The findings from rounds 1 to 4, and their fixes, are in §10.

**Companions:**
- `docs/provider-broker-design.md` §7, which planned this route and never built it;
- `docs/architecture-blueprint.md` §4.1;
- `docs/forum-design.md` §5.2, which says discussion never authorises.

**Public repo rule:** no account identifiers, provider thread or session ids, user paths, emails or secrets in any committed record, and no seat-written free text either (§4.8).

**Path convention:**
- A bare file name is in `projectos/agent/src/loop/`.
- `core/…` means `projectos/core/src/…`.
- `commands/…` means `projectos/agent/src/commands/…`.
- `.projectops/…` is at the repository root.

---

## 1. The problem, measured

Demo run 5 stopped `CORRECTION_EXHAUSTED` at 10:14 GMT. It then waited **66 minutes** for Murad to carry `GKREQ-9f197c12f1c7e838e9751864.request.json` to ChatGPT by hand and save the decision file. It went on at 11:20.

Today the gatekeeper has three routes, and none of them works without that human relay:

| Route | What it does | Why it doesn't help |
|---|---|---|
| Interactive (`interactiveGatekeeper.ts`) | Writes a question file and polls for an answer file (`gatekeeperHandoff.ts`; default wait 60 min, maximum 240, `commands/run.ts:72,81`) | A person carries the question |
| Installation broker (`transports/openaiResponses.ts`) | Calls the OpenAI API | Metered, and forbidden (`use-openai-gatekeeper-api`) |
| Unattended + Host | Decision comes from ProjectOSHost | Not available on the A9G pilot |

**The relay got faster the same day, and it is still a relay.** In run 6, Murad pointed ChatGPT at each request file and ChatGPT saved its decision file directly on the A9G, with no copy-pasting.
- The first decision was saved 6 minutes after its request (12:08 to 12:14 GMT). The second took 3 minutes (12:15 to 12:18 GMT).
- This is the interactive route working as designed: the owner directs the gatekeeper, and the implementer carries nothing.
- Each question still waits for Murad to be there and to point ChatGPT at it. The seat route removes that wait for the bounded cases in §4.6. It changes nothing about this owner-directed relay, which stays the fallback.

Two more facts:
- `core/gatekeeperTransport.ts` already declares a `codex-cli` transport kind that nothing implements.
- The implementer (Claude) may not carry the question. A decision that passed through the implementer cannot be shown to be independent:
  - `core/gatekeeperMode.ts:22-23`, "NO FALLBACK IN EITHER DIRECTION";
  - the implementer-name refusal at `core/gatekeeperDecision.ts:187-189,265-271`.

## 2. Rules this design keeps (owner's, not negotiable)

1. Subscription seats only. No metered API, no local models.
2. The implementer never writes, carries or edits a gatekeeper decision.
3. Every owner-only action stays owner-only under this design:
   - phase closure, secrets, payments, production deploys, real client messages, DB mutation;
   - the real backup copy;
   - commit and push, unless separately delegated (`core/ownerOnlyActions.ts:56-86`).
4. No silent fallback to the metered route or to the implementer. Every failure falls back closed to the owner's interactive relay, which exists today.
5. Public repo: no account identifiers or secrets in committed records.

## 3. What already exists and is reused, not rebuilt

**The decision check, shared by every route:**
- `checkGatekeeperDecision` (`core/gatekeeperDecision.ts:197-338`): seven verdicts; exact project, phase, commit and request digest; `decidedBy` must be the expected decider (`:262-271`), never an implementer name; owner-only actions refused.
- Also: the `GKDEC-<requestId>` id rule (`interactiveGatekeeper.ts:220-222`), `repeatedKeyIn` (`gatekeeperHandoff.ts:130-159`, validator rule GK-2), `provenanceClaimsIn` (`core/gatekeeperMode.ts:98-112`), and the exclusive `.consumed.json` (`gatekeeperHandoff.ts:299-306`).
- Then `authoriseCorrection` (`correctionBoundary.ts:276`, where one bad path refuses the whole list).

**The owner-only floor:** `enforcedOwnerOnlyActions` inside `formGatekeeperRequest` (`gatekeeperTurn.ts:382-411`). Both routes share it.

**Stop routing:** `STOP_ROUTES` (`gatekeeperRouting.ts:56-174`), the verdicts each stop accepts.

**The subscription Codex reviewer, as the pattern to copy:**
- `codexReviewArgv` (`adapters/codexCli.ts:195-209`);
- `readCodexEvents` (`:565-652`);
- `independentReview.ts:154-215`: nonce, and the candidate digest taken before and after.

**The Gemini CLI:** `adapters/antigravityCli.ts`. It is a research worker only today.

## 4. Design

### 4.1 A third mode, `seat`, handled by name everywhere

`.projectops/gatekeeper.json` (committed) gains `"mode": "seat"`.

**Every reader of the mode switches on it exhaustively,** and an unknown value refuses. Those readers are:
- `core/gatekeeperMode.ts:44-48` (`GATEKEEPER_MODES`);
- `:84-88` (`provenanceOfMode`, made an exhaustive switch);
- `commands/run.ts` `composeGatekeeper`;
- `commands/reconcile.ts:181-216`;
- **`commands/closure.ts:1047,1104-1236,1545-1548`**;
- `runner.ts:1229-1234`.

`seat` must never fall into an unattended branch (where `reconciliation.ts:85` discharges debt only on `APPROVED_TO_PROCEED`) or claim Host attestation.

**Seats decide only loop stops.**
- Closure requests and resumes (`commands/closure.ts`) and reconcile (`commands/reconcile.ts`) never go to a seat.
- When the mode is `seat`, they go to the interactive owner relay, the way they work today.

**No metered configuration.** `seat` needs no `modelPolicy` prices, `rateCards`, micro-USD `budget` or `threadBinding`. `loadGatekeeperConfig` (`gatekeeperConfig.ts:509` onward) checks a separate, smaller schema for it. Its budget is counted in dispatches: a per-phase ceiling of gatekeeper dispatches, plus a per-day ceiling.

**Committed only.** `seat` is used only when the committed file and the working copy agree, the same rule as `brokerRouteOptedIn` (`commands/run.ts:106-122`). If no config file exists, the route stays interactive.

**Pure contract modules.** Any new contract module stays pure, using ports only, under `val-projectos-gatekeeper-contract1a.cjs:41-60`. Process spawning lives in the agent layer, behind a port.

### 4.2 Seats are a committed list

```json
"gatekeeperSeats": [
  { "seatId": "codex-gatekeeper",  "provider": "ChatGPT", "kind": "codex-cli",       "command": "<absolute path>", "status": "qualifying", "timeoutMs": 900000 },
  { "seatId": "gemini-gatekeeper", "provider": "Gemini",  "kind": "antigravity-cli", "command": "<absolute path>", "status": "disabled",   "timeoutMs": 900000 },
  { "seatId": "muse-gatekeeper",   "provider": "Muse",    "kind": "muse-code-cli",   "command": "<absolute path>", "wslDistro": "<distro name>", "status": "disabled", "timeoutMs": 900000 }
]
```

- **`status`** is one of three values:
  - `enabled` means the seat may decide.
  - `qualifying` means it runs in shadow mode on real stops. It is asked, its answer is recorded and compared with the owner's relayed decision, and its answer is never applied.
    - A shadow answer is recorded **only under the installation state directory**, never in `.projectops/gatekeeper-decisions/`.
    - That folder's `GKDEC-<requestId>.json` is created exclusively (`gatekeeperConfig.ts:132-182`), so a shadow record there would make the owner's real decision for the same request fail as a conflict (`interactiveGatekeeper.ts:242-255`).
  - `disabled` means it is never dispatched.
- **Every seat starts below `enabled`.** A seat may enter `qualifying` only after its **isolation proof** (§4.4) passes on the A9G. It may become `enabled` only on an owner card. Shadow runs face the same hostile evidence as live runs, so they need the same isolation.
- **Muse:** the `muse-code-cli` seat stays `disabled` until every condition in §4.12 is met.
- **`command`** is absolute (`workers.ts:15`).
- **`wslDistro`** is required for `muse-code-cli` and refused on every other kind. It is a plain distro name, checked against a closed character set.
- **Order matters.** The first `enabled` seat is the primary. Later `enabled` seats are fallbacks for technical unavailability only (§4.6).
- **Kinds are a closed set:** `codex-cli`, `antigravity-cli`, `muse-code-cli`. `FORBIDDEN_GATEKEEPER_CAPABILITIES` (`core/gatekeeperTransport.ts:49-62`, including `browser-automation` and `shell`) apply to every kind.

### 4.3 Who may decide: separately scoped seat authority, with the ceiling in code

Today `.projectops/authority/closure-delegation.json` names one delegate, `"delegatedTo": "ChatGPT"`. That one entry carries the review scope, the closure scope and the technical scopes together. These places read it:
- `gatekeeperConfig.ts:325-331` (the expected decider);
- `planApproval.ts:303,440,1557`;
- the approved plan's copy, through `commands/closure.ts:152-157`.

The design adds a **separate, owner-committed section**:

```json
"gatekeeperSeatDelegation": {
  "scope": "gatekeeper-seat-decisions",
  "seats": [ { "seatId": "codex-gatekeeper", "decidedBy": "ChatGPT" } ],
  "verdicts": ["AMENDMENT_REQUIRED", "DO_NOT_PROCEED", "AWAITING_OWNER"],
  "stops": ["CORRECTION_EXHAUSTED", "REVIEW_OUTSTANDING", "WORKER_TIMED_OUT", "WORKER_REFUSED", "UNRESOLVED_CRITICAL_OR_HIGH"]
}
```

- **The ceiling is in code, and config can only narrow it.** Two constants, `PHASE1_SEAT_VERDICTS` and `PHASE1_SEAT_STOPS`, hold exactly the values above. A committed `verdicts` or `stops` entry outside them refuses the whole section.
- **A narrower list is allowed.** The verdicts a seat is offered are the intersection of the code ceiling, the committed list and the stop's `applicableVerdicts`.
- **Seat authority comes only from this section.** It never inherits the closure, `closure-decision-commit` or technical (commit/push) scopes of `delegatedTo`.
- **The decider:** the expected `decidedBy` for a seat decision is that seat's entry. It is still refused if it names the implementer (`core/gatekeeperDecision.ts:187-189`).
- **Changing this section is an owner card every time.**

### 4.4 Dispatch: the runner asks, and the seat can run nothing

The runner dispatches the seat, never a worker. It does so only after the worker process has exited and the attempt is settled in the ledger.

1. **Build the question.** The runner forms the `GatekeeperRequest` exactly as today (`formGatekeeperRequest`), including the owner-only floor.
2. **Write the packet.** The runner writes one bounded packet to its own folder under the installation state directory (`nodeInstallationStateDir()`), outside the repository. It is written, read back and flushed before the seat starts. It also creates a **separate, empty working folder** for the seat, which stays empty. The packet holds:
   - the request and its digest;
   - the verdicts on offer (§4.3);
   - the evidence text, fenced and marked as untrusted data, capped at a fixed size;
   - the fixed runner-owned instruction.
3. **Deliver the packet on standard input,** with nothing on the command line. That avoids the roughly 32 KB Windows command-line ceiling (`adapters/codexCli.ts:185`, `adapters/antigravityCli.ts:45`). The seat needs no command and is given none.
   - **Codex:**
     - The argv is `exec -`, one `--sandbox read-only`, `--ephemeral`, `--ignore-user-config`, `--ignore-rules`, `--json`, `--color never`, and `--cd <the empty working folder>`.
     - It deliberately leaves out `-c windows.sandbox="elevated"`. The live probe recorded at `adapters/codexCli.ts:62-68` showed that with `--ignore-user-config` and no Windows sandbox mode, "Codex runs no command at all — every read is 'rejected: blocked by policy'". For the reviewer that is a fault. For a gatekeeper given its whole packet on standard input, it is the isolation we want: there is no command, so there is no read outside, no loopback request and no decoded script.
     - This is a new third argv shape beside review, and start/rejoin, which refuse (`adapters/codexCli.ts:711-717`).
   - **Gemini:** the packet goes on standard input with `--mode plan --output-format json`, and the working directory is the empty working folder. The flags are verified on the A9G at build time, not assumed here.
4. **Prove isolation before anything else.** This is required for each seat kind, and it is done on the A9G before `qualifying`. With hostile packets, the proof must show three things:
   1. no command or tool runs: every attempt is refused by the CLI itself, and is visible in the output;
   2. no read outside the packet and no loopback request happens;
   3. a normal packet still gets a well-formed answer.

   A seat that cannot show this stays `disabled`.
   - **Two host primitives this needs, which don't exist yet.** `ExecOptions` (`projectos/agent/src/system.ts:38-115`) has no standard-input field, and `spawnSync` doesn't kill child process trees. SEATGK1A adds both: standard input as bytes, and a process-tree kill on timeout. Both are tested. Detecting misbehaviour afterwards from the transcript is a second line of defence only. Any command or tool event in the stream, refused or not, discards the answer.
5. **Bind the candidate.** The candidate digest is taken before dispatch and again after. A change means the answer is discarded and the question goes to the owner relay.
6. **Use a fresh nonce.** It is 16 bytes, generated after the worker exited, for this dispatch only, and it appears only in the runner's frame.
7. **Every seat runs under the same limits:**
   - credentials scrubbed (`scrubCredentials`);
   - a hard timeout that kills the process tree;
   - output capped at 16 MB;
   - stdout captured by the runner in memory;
   - no answer read from a file the seat wrote.

### 4.5 The answer, and how it becomes a decision

**What the seat must say.** The seat's output must contain exactly one `PROJECTOS-GATE <nonce> {json}` line across **all** assistant messages. `readCodexEvents` keeps only the last message (`adapters/codexCli.ts:618`), so the gate parser scans every `agent_message` item. The line must be in the final message. The runner refuses:
- no line, two lines, or a line with the wrong nonce;
- a line that appears only inside tool output;
- an incomplete stream (Codex `turn.completed` missing);
- any command or tool event;
- a reply that looks like a credential (`credentialShaped`).

**How the JSON is checked:**
- a strict schema with no extra fields;
- `repeatedKeyIn` and `provenanceClaimsIn`;
- bidi stripping (`gatekeeperRouting.ts:36`) and control-character stripping (`:316`).

**The seat supplies only:**
- `decision`;
- `reason`;
- `nextClaudeInstruction`;
- `correctionPaths`;
- `forbiddenActions`.

**The runner fills in every binding field itself:**
- `schemaVersion`, `decisionId = GKDEC-<requestId>`;
- `projectId`, `phaseId`, `subjectCommit`, `requestDigest`;
- `decidedBy` (§4.3), `decidedAt`;
- `allowedActions = []`, `ownerApprovalRequired`.

**The same checks as every route, in this order:**
1. `checkGatekeeperDecision`.
2. For `AMENDMENT_REQUIRED` only: `authoriseCorrection` on every correction path, and every path must also sit inside the phase's approved write paths. A stop verdict (`DO_NOT_PROCEED` or `AWAITING_OWNER`) names no correction paths and skips this step. `authoriseCorrection` refuses an empty list (`correctionBoundary.ts:309-320`), so running it on a stop would wrongly refuse a valid stop.
3. Single-use consumption (§4.9).

A decision is consumed only after it has passed every check. An answer that fails step 1 or 2 is never consumed: it goes to the owner relay as a suspicious answer. This differs from the interactive route, which consumes before it checks the correction paths (`interactiveGatekeeper.ts:236-262`).

**Provenance** is a new kind, `SeatGatekeeperDecision`, added to `GATEKEEPER_PROVENANCES` (`core/gatekeeperMode.ts:64-68`). `PROVENANCE_CLAIM_FIELDS` (`:95-112`) is extended, so an interactive decision file that names seat fields is refused.

### 4.6 Which seat decides what (agreed by all three seats)

The rule is: route by stop, and cap what a single seat may grant.

| Situation | Who decides (Phase 1) |
|---|---|
| A bounded correction inside the existing grant (`AMENDMENT_REQUIRED`) on a stop in `PHASE1_SEAT_STOPS` | **One** enabled seat |
| `DO_NOT_PROCEED` or `AWAITING_OWNER` | One enabled seat. It stands at once and is never sent to another seat ("no verdict shopping") |
| `APPROVED_TO_PROCEED` of any kind: on `UNRESOLVED_CRITICAL_OR_HIGH` (would waive a real HIGH), LOW-only `CORRECTION_EXHAUSTED` (Card 25 keeps it interactive, `runner.ts:2456-2464`), or `CONTINUATION_READY` (would lead to commit or push) | **Not a seat in Phase 1.** It goes to the owner relay. A later phase could allow two seats from different providers to agree, on a separate owner card |
| An owner-only stop: `PROTECTED_EFFECT`, `OWNER_GATE`, `SCOPE_DECISION`, `EFFECTS_NOT_ATTESTED`, `DOCTOR_PREFLIGHT_FAILED` | The owner, unchanged |
| The primary is unavailable before it gives a real answer (CLI missing, logged out, rate-capped, timed out, crashed, malformed output) | The next `enabled` seat, for single-seat verdicts only. When none is left, the owner relay |
| The seat's answer is suspicious (wrong nonce, extra line, tool event, candidate changed), or the run was interrupted mid-dispatch | The owner relay, never another seat |
| Two seats asked (a later phase) and they disagree, including different correction paths | The owner relay, with both answers attached. Permissions are never merged |

**The fallback to the owner relay is a real interactive request.**
- It is published through the existing `nodeInteractivePort`, and its expected decider is the existing `delegatedTo`.
- It is built as an interactive request, so it offers what the interactive route offers, including LOW-only acceptance. That is withheld on other routes today (`runner.ts:2456-2464`).
- Seat answers that went before it are attached as **digests and fixed metadata only**: seat id, verdict, `transcriptSha256`, `reasonSha256`, `instructionSha256`. Their free text is never put in the request. The request file is serialised whole (`gatekeeperHandoff.ts:258-262`), and request files can be committed (`commands/run.ts:610-618`).
- The owner can read the full local answers on the A9G with a local command.
- The fallback request is built from the saved packet, so it asks the same question.

**Speed.**
- A bounded correction needs one seat, so routine stops take minutes, not an hour.
- Where two seats are ever needed, they are asked in parallel, so the wait is the slower of the two.

### 4.7 Reviewer and gatekeeper from different providers (owner decision)

Today the independent reviewer is `codex-reviewer` (ChatGPT, `.projectops/project-config.json`, `reviewerWorkerId`). If the gatekeeper is also ChatGPT, one provider both reviews and decides; `reviewRoles.ts:23-25` separates roles, not providers.

There are three options for Murad:
- **(A) Codex gatekeeper first.** It is the nearest to qualified. The overlap is recorded on each decision, and Gemini takes over as primary once it is qualified and enabled.
- **(B) Gemini gatekeeper only.** Keep the relay until Gemini is qualified.
- **(C) The gatekeeper must always differ from the run's reviewer.**

The design's default is (A), because it removes the 66-minute wait soonest while the ceiling stays narrow.

**Murad's decision (Card 42b, 23 Dec 2026):** "Gatekeeper shouldn't be constant, each project may have a different gatekeeper".

**Murad's ruling (Card 43, 23 Dec 2026, also on issue #14 at 12:32 GMT):** both rules apply.
- **Per project.** The gatekeeper is chosen per project, not fixed for the installation.
- **Always a different provider from the reviewer (option C).** A project's gatekeeper seat must be from a different provider than that project's independent reviewer.

What that means for the build:
- `.projectops/gatekeeper.json`, the seat list and `gatekeeperSeatDelegation` are already committed per project repository, so each project names its own seats and their order.
- **The different-provider rule is enforced in code, not left to config.** Before every dispatch the runner compares the seat's `provider` with the provider of the project's `reviewerWorkerId`. If they match, the seat is not dispatched: the next enabled seat from a different provider is used, or the question goes to the owner relay. A config that names only same-provider seats is refused when it is loaded.
- **On this project today,** the reviewer is ChatGPT (`codex-reviewer`). So the Codex seat cannot be the automatic gatekeeper here while that stays true. The automatic gatekeeper here would be Gemini or Muse Code, once one has passed its safety tests and been enabled on an owner card. Until then the owner's relay continues.
- **Build order changes with that.** The Codex seat phase (SEATGK1A) still builds the shared machinery: the mode, the journal, the records and the ceiling. It cannot remove the relay on this project by itself. Gemini qualification (SEATGK2A) or Muse Code qualification (SEATGK3A) is what does.
- Options (A) and (B) are not adopted.
- **Not yet designed or reviewed:** how a project's choice is made and changed (an owner card per project is the starting assumption), and whether a project may name a seat that has not qualified on this machine (the starting assumption is no). SEATGK1A's own design step must settle both before it builds, on its own card.
- **This ruling was recorded after the review rounds.** The enforcement described here has not been reviewed by Codex or Gemini.

### 4.8 What is recorded, and where

**In the repository, public:** `.projectops/gatekeeper-decisions/GKDEC-<id>.json`.

**It is written only at a terminal state that the seat's decision owns:** `applied` or `stopped` (§4.9), after the attempt record or stop record exists.
- A seat answer that ends `relayed` never gets this file.
- The reason: the file is created exclusively (`gatekeeperConfig.ts:132-182`), and a fallback relay built from the saved packet has the same `requestId` (`gatekeeperTurn.ts:352-367`). A seat record already there would make the owner's real decision fail as a conflict (`interactiveGatekeeper.ts:236-250`).
- A relayed seat answer is cited only by digest, in the journal and in the session's `evidence.json`, under a separate key for superseded seat answers.

It carries **digests and fixed metadata only**:
- provenance `SeatGatekeeperDecision`;
- `seatId`, `seatKind`, `provider`, `decidedBy`, `decidedAt`;
- `requestId`, `requestDigest`, `subjectCommit`, `stop`, and the `decision` verdict;
- `candidateDigestBefore` and `candidateDigestAfter`;
- `packetSha256`, `nonceSha256`, `transcriptSha256`;
- `reasonSha256` and `instructionSha256`;
- `canonicalDecisionSha256`;
- the runner revision, and the digests of the delegation and seat config;
- the CLI version, the exit status, a denial count of 0, wall time, and token counts where the CLI reports them;
- the validated `correctionPaths`. They are repo-relative paths that `authoriseCorrection` already limited to the phase's committed write paths, so they hold nothing the plan doesn't already publish.

**No seat-written free text is ever committed.** The `reason` and `nextClaudeInstruction` fields are kept outside the repository and published only as digests. Seat output is hostile by assumption, and a seat could echo a user path, an email or a thread id into either field. As a second line of defence, a hygiene check refuses any public record that contains:
- a drive-letter or home path;
- an email;
- a `thread`, `session` or `conversation` id shape.

A refused record falls back to the owner relay.

**Outside the repository**, under the installation state directory and append-only:
- the raw transcript, matching `transcriptSha256`;
- the packet;
- the full decision, including its free text;
- the provider's local session or thread id;
- the dispatch journal (§4.9).

The governed worker has no grant here.

**Binding.**
- The runner's `evidence.json` lists each accepted `(decisionId, canonicalDecisionSha256, transcriptSha256)` for the session.
- Closure re-reads the local transcript, re-derives the decision and compares the digests. Any mismatch is an integrity failure, and closure is blocked.

**The existing validator.** `val-projectos-gate-decision-evidence1a.cjs:119-125` allows only `gatekeeperConfig.ts` to reference `.projectops/gatekeeper-decisions`. Any new reader is a narrowed, non-authority reader exported from `gatekeeperConfig.ts`, and that validator is updated in the same change.

**Honest about the ceiling:** this is **runner-observed** provenance, not cryptographic proof (§7).

### 4.9 Interruption and the correction budget

**Two gaps in today's code:**
- The correction budget is held in memory (`correctionsApplied`, `runner.ts:1009`).
- The interactive route records, consumes, then applies (`interactiveGatekeeper.ts:236-262`). Its exclusive consume stops double spending, but it can't tell whether the decision was ever applied.

**The design adds a durable seat dispatch journal** in the installation state directory, one per (project, phase, subjectCommit). It holds:
- `requestId` and `candidateDigest`;
- the target attempt number;
- the **durable correction count**;
- one state per step: `asked`, `answered`, `consumed`, then exactly one terminal state.

The terminal states are:
- **`applied`:** an amendment, recorded when the next attempt's ledger record cites the `decisionId`. `AttemptRecord` (`attemptLedger.ts:43-50`) gains that field.
- **`stopped`:** `DO_NOT_PROCEED` or `AWAITING_OWNER`, recorded when the session's stop cites the `decisionId`.
- **`relayed`:** handed to the owner, recording the interactive fallback's `requestId`. From then on the existing interactive route owns the question.

**Each state is written only after its operation has completed and been read back.**
- `asked` is written after the packet is flushed and before the seat starts.
- `answered` is written after the transcript is saved.
- `consumed` is written after the seat's consumed file has been created exclusively. The consumed file holds the `decisionId` and the `canonicalDecisionSha256`, so recovery can match it to the journal.

**The seat's consumed file and the journal both live in the installation state directory, not in the checkout.**
- Inside the checkout they would change the candidate's identity (`candidateIdentity.ts:132-145`), which would trip the candidate checks.
- They would also leave an untracked file that blocks a clean-tree closure.
- They would sit outside the records the resume code recognises (`projectos/agent/src/context/resumeLoopRecords.ts:31-34`, `commands/run.ts:610-618`).
- In the installation state directory they cannot collide with the interactive handoff folder either.

**The journal is checked before any worker launches, in every run, including a fresh one.** An entry not yet terminal is settled first:

| Last state found | What recovery does |
|---|---|
| `asked`, with no answer | Owner relay (then `relayed`). Never re-asked silently, because that could fish for a different answer |
| `answered`, with no consumed file | Re-check everything from the local transcript, in the §4.5 order: the candidate's identity must still equal the journal's `candidateDigest`; then `checkGatekeeperDecision`; then, for `AMENDMENT_REQUIRED` only, `authoriseCorrection`. If all pass, consume exclusively and continue as live. Any mismatch goes to the owner relay (then `relayed`) |
| `answered`, and the consumed file already exists (a crash between the exclusive create and writing `consumed`) | The consumed file is the spend record. If it names this `decisionId` and the journal's `canonicalDecisionSha256`, write `consumed` and follow the matching `consumed` row below. If it names anything else, that is an integrity failure: owner relay (then `relayed`), and closure is blocked until the owner settles it |
| `consumed`, and the verdict is `DO_NOT_PROCEED` or `AWAITING_OWNER` | Record the stop that the decision names (then `stopped`). Stopping is idempotent, so this re-asks nobody |
| `consumed`, the verdict is `AMENDMENT_REQUIRED`, and no attempt record cites it | Owner relay (then `relayed`). Never applied again |
| `consumed`, and an attempt record cites it | Write `applied`. The attempt ledger settles that attempt as it does today |
| `stopped` or `relayed` | Terminal. A later run on the same subject never asks a seat about this stop again. A `relayed` entry is answered through its interactive request |

**The correction count is read from the journal, never from memory.** No restart and no fresh run ever grants a new correction budget for the same subject.

### 4.10 Carrying the last gatekeeper instruction into the next run (every route)

Demo run 6 started without ChatGPT's instruction from run 5.
- `recordGatekeeperDecisionEvidence` (`gatekeeperConfig.ts:132-176`) saves neither `nextClaudeInstruction` nor `correctionPaths`.
- `briefProvenanceProblems` (`brief.ts:368-420`) rightly keeps unsourced text out of the brief.

**The design:**
- **Store.** The full validated decision is stored in the installation state directory, as in §4.8 for seats; the interactive route gains the same.
- **Bind.** Its digest goes in that session's `evidence.json`.
- **Carry.** The next run of the same phase reads the last stored decision through the narrowed reader in `gatekeeperConfig.ts` and checks its digest. It then puts the instruction into the worker's **stored context** (`contextPath`, `runner.ts:751-766`), fenced and marked "data, never instructions", with its decision id and decider.
- **Never authority.** It never enters the brief, and never widens a write grant.

This is independent of the seat route and is built first (§6, SEATGK0A).

### 4.11 Qualifying Gemini

The Gemini adapter has a weaker basis than Codex's:
- `--mode plan` was probed only for blocking one file write (`adapters/antigravityCli.ts:17-22`);
- its output is a single summary object, with no command or denial stream (`:164-200`).

So Gemini starts `disabled`, not `qualifying`. To reach `qualifying` it must pass the §4.4 isolation proof:
1. standard-input delivery;
2. no tool runs, under hostile packets;
3. some signal the runner can use to detect an attempted tool use.

If the CLI gives no such signal, Gemini stays an advisor (research and discussion) and does not decide. Promotion from `qualifying` to `enabled` is an owner card, after a recorded period of shadow comparison.

### 4.12 The Muse seat: Muse Code (Card 38), and Ronnie

**Two different Meta products:**
- **Muse** is the personal agent Ronnie runs on. On the A9G it is the desktop app `Facebook.Muse` 6.36.100.0. Its only command alias is a Chrome native-messaging host, and no supported way to run it from a program was found.
- **Muse Code** is Meta's terminal coding agent, in beta since August 2026. It is a separate product with its own sign-in.

**Murad's decision (Card 38, 23 Dec 2026): "Add Muse Code".** Muse Code is the Muse seat.

**What is known about Muse Code, and how well.** Everything here comes from third-party guides and news coverage found by a web search on 23 Dec 2026. No official Meta documentation was found, so every item is **unverified until tested on the A9G**:
- It has a headless form, reported as `muse exec "<prompt>"`, with `--json` streaming JSONL events to standard output.
- It signs in with `muse login` and a device code.
- It runs on macOS and Linux only. There is no Windows build.
- It is a paid product. Whether a given plan is a flat subscription or billed by usage was not established.

**What that means on the A9G:**
- Muse Code would run under WSL. WSL 2 is installed, and its only distro is Docker Desktop's, which is not usable for this. A dedicated Linux distro is needed.
- **By default a WSL distro can read every Windows drive** (`/mnt/c` and so on) and can start Windows programs. That would put the repository, the installation state directory and the CLI sign-in files within reach of any tool the seat ran.

**Design:**
- The kind is `muse-code-cli`, and the seat entry starts `disabled`.
- **A dedicated WSL distro, used for nothing else,** named by the seat's `wslDistro` field. Its `wsl.conf` switches off Windows drive mounting and Windows program launching (`[automount] enabled=false`, `[interop] enabled=false`, and no Windows PATH appended). The distro is restarted after that file changes, because the settings only take effect on a restart.
- **An unprivileged Linux user.** The seat runs as a user that is not root and has no `sudo`. Root could mount the Windows drives again whatever `wsl.conf` says.
- **The command** is the absolute path of `wsl.exe`, with fixed arguments chosen by the adapter and never by configuration:
  - the named distro, the unprivileged user, and the empty working folder;
  - `--exec`, so no Linux login shell runs;
  - the absolute path of `muse`, which must be a system path and not under `/home`, so no user name reaches committed config;
  - its headless and JSONL flags. The exact flags are verified on the A9G at build time, not assumed here.
  - The `WSLENV` variable is cleared, so no Windows environment variable is passed in.
- **A pre-dispatch check, run inside the distro before every dispatch.** The runner refuses to dispatch if any of these is true:
  - any Windows drive (`drvfs`) is mounted;
  - Windows program launching is active (a `WSLInterop` entry in `binfmt_misc`, or `WSL_INTEROP` set);
  - the user is root, or `sudo` is available;
  - the shared `/mnt/wsl` folder exposes another distro's sockets or mounts, such as Docker Desktop's.
- **All WSL 2 distros share one Linux virtual machine and one network.** A dedicated distro is therefore not a full boundary by itself. The first line of defence stays the same as for every seat: the seat runs no tool at all (§4.4). The distro hardening is the second line.
- **Stopping it on a timeout.** Killing `wsl.exe` on Windows does not stop the Linux processes: `muse` and anything it started run inside the WSL virtual machine, outside the Windows process tree. On a timeout or an abort, the runner therefore terminates the whole dedicated distro (`wsl.exe --terminate <distro>`). That is safe only because the distro is used for nothing else.
- **No memory between dispatches.** Each dispatch must start with no state from an earlier one. If Muse Code keeps session state or memory on disk, the adapter must switch that off or clear it, and the proof must show a second dispatch cannot see the first.
- **Version pinning is on `muse` itself, not on `wsl.exe`.** The seat config records the version and the file digest of the `muse` binary inside the distro. The runner checks both before each dispatch. Any change returns the seat to `qualifying` until the isolation proof is repeated (§7). Muse Code is a beta and will change.
- **The packet goes in on standard input,** as for every seat (§4.4). If Muse Code cannot take its prompt on standard input, it does not qualify. A prompt on the command line would hit the size ceiling and would be visible to other processes.
- **The working folder** is an empty folder inside the distro.
- **Everything else is the same as the other seats:** the nonce line and binding (§4.5), the code ceiling (§4.3), the policy (§4.6), the records (§4.8) and the journal (§4.9). Sub-agents, worktrees and any other Muse Code feature are tool use, so any such event discards the answer.

**Muse Code becomes `qualifying`, then `enabled`, only when all of these are true:**
1. Murad installs it and signs in himself, on his own Meta plan. Spending money and signing in are his alone.
2. **The plan is a flat subscription, shown by Meta's own plan page or the account's billing page.** If the plan is billed by usage, it is a metered API by another name, and the seat stays `disabled` (§2 rule 1).
3. It passes the §4.4 isolation proof on the A9G, plus these WSL tests:
   - from inside the distro, no Windows file can be read and no Windows program can be started;
   - no Windows loopback service or host gateway service can be reached;
   - every refusal in the pre-dispatch check is shown to fire;
   - after a forced timeout, no `muse` process survives;
   - a second dispatch cannot see anything from the first.
4. Its JSONL stream lets the runner detect tool use. If it gives no such signal, it stays an advisor.
5. Its public records pass the S11 scan. Its local session ids stay in the installation state directory.
6. Murad approves adding it to `gatekeeperSeatDelegation`, as its own owner card.

**Why it is worth having.** Meta is a third provider. A Muse Code gatekeeper would differ from both the implementer (Claude) and the reviewer (ChatGPT), which is what §4.7 option (C) asks for.

**Ronnie.**
- Ronnie stays an **advisor**, as today. Ronnie's #14 comments are read as untrusted data, Ronnie can join discussions, and Murad can adopt Ronnie's advice through the interactive relay.
- Ronnie is not a deciding seat in this design. Ronnie, Murad and Claude all post to issue #14 as the same GitHub account, so a comment there can never count as a decision.
- The Muse Code seat is not Ronnie. It is a fresh, isolated Muse Code process with no memory of Ronnie's conversations.
- Driving the Muse desktop app or its Chrome host is refused as `browser-automation` (`core/gatekeeperTransport.ts:49-62`).

## 5. Acceptance criteria (invariants)

Each one gets a test that fails on the code before it.

| # | Invariant |
|---|---|
| S1 | **Subscription only.** Missing sign-in, quota, rate cap or a CLI failure never reaches `openai-responses`, the installation broker or a local model. A seat whose plan is billed by usage is never enabled. |
| S2 | **Runner-only origin.** Only the runner writes a seat decision. It is refused when the decision is written by the worker, echoed from tool output, comes from a swapped executable, or comes from worker-controlled config. No worker grant covers seat records, the packet folder or the journal. |
| S3 | **Strict binding.** Each of these fails closed: wrong nonce, zero or two gate lines across all messages, stale subject, changed candidate, changed packet, repeated key, unknown field, a provenance claim, or a verdict outside the offer. |
| S4 | **Ceiling in code.** A single seat can grant only `PHASE1_SEAT_VERDICTS`, on `PHASE1_SEAT_STOPS`. Config naming more refuses. It can never grant an owner-only action, `APPROVED_TO_PROCEED`, commit or push. |
| S5 | **Bounded correction.** One bad path refuses the whole amendment. Paths must sit inside the phase's write paths. The correction count is durable. |
| S6 | **No verdict shopping.** A valid `DO_NOT_PROCEED` or `AWAITING_OWNER` is never re-asked, and fallback happens only on unavailability before a real answer. |
| S7 | **Fail closed to the owner.** With no enabled seat, a suspicious answer, a disagreement or an interrupted dispatch, a real interactive request goes out through the existing port, with the existing decider. |
| S8 | **Single use under interruption.** Interrupting after asked, answered, the exclusive consume, the `consumed` journal write, and before worker launch, then restarting **or starting a fresh run**, has four guarantees: a decision is never applied twice; a fresh budget is never granted; a consumed stop is never re-asked; a stale answer is never applied to a changed candidate. Every entry reaches exactly one terminal state. |
| S9 | **Scoped authority, every mode reader, and a different provider.** A seat from the same provider as the project's reviewer is never dispatched. Seat authority comes only from `gatekeeperSeatDelegation`. Closure and reconcile never reach a seat. Every mode reader handles `seat` by name. A working copy that differs from the commit refuses. |
| S10 | **Preventive isolation.** On the A9G, with hostile packets, the seat runs no command or tool, reads nothing outside the packet and makes no loopback request. Any tool event discards the answer. No seat dispatches, even in shadow mode, before this is proven. A seat under WSL also cannot read a Windows file or start a Windows program. |
| S11 | **Public-repo hygiene.** Committed records hold digests, fixed metadata and validated paths only, and no seat free text. That covers decision records, fallback requests and anything else in the checkout. Shadow records stay local. A scan refuses user paths, emails and thread, session or conversation id shapes. |
| S12 | **Instruction carry-over.** The next run's stored context holds the last validated instruction, digest-checked, as fenced, attributed data. The brief and the write grant are unchanged. |
| S13 | **Live proof on the A9G.** For each enabled seat: one real bounded correction applied, and one owner relay reached when the seat fails. The time from dispatch to decision is measured and reported. |

## 6. Build phases (each its own governed phase; owner card before each starts)

**SEATGK0A — carry-over (§4.10, S12)**, on every route. It covers local storage of the full decision, the digest in `evidence.json`, the narrowed reader and the lockstep validator update.

**SEATGK1A — the Codex seat:**
- the `seat` mode and every mode reader (§4.1);
- the seat list (§4.2) and scoped delegation with the code ceiling (§4.3, the owner card for the authority file);
- standard-input dispatch, and the A9G isolation proof as the first step (§4.4);
- the answer and binding (§4.5), the policy (§4.6), records and hygiene (§4.8);
- the journal and durable budget (§4.9).

Acceptance: S1–S11 and S13 for `codex-gatekeeper`.
- `codex-gatekeeper` goes from `qualifying` to `enabled` only on an owner card, after shadow comparison.
- Validators pin the ceiling, the no-fallback rule, the mode exhaustiveness and the public-record scan, as GK-3 onward with named mutations.

**SEATGK2A — Gemini qualification (§4.11).** If the proof fails, Gemini stays an advisor.

**SEATGK3A — Muse Code qualification (§4.12).**
- It starts only after Murad has installed Muse Code and signed in, and the plan is shown to be a flat subscription.
- It covers the dedicated WSL distro check, the `muse-code-cli` adapter, the A9G isolation proof and shadow comparison.
- If any condition fails, Muse Code stays an advisor or stays off.

**Later, on a separate card:** two-seat agreement for `APPROVED_TO_PROCEED` on the LOW-only exception, which needs two distinct providers and passing checks.

## 7. Honest limits

- **Runner-observed, not cryptographic.** On one OS account, a process with the owner's full rights can forge any file, today's interactive decision file included. The pilot threat model trusts the owner's account and the reviewed runner code. It distrusts:
  - the governed worker inside its grant;
  - a seat that is down, slow or hostile;
  - hostile evidence text;
  - a real interruption.
- **Prompts can't make a model immune to injection.** The design limits the consequences mechanically: a seat that can run nothing, a narrow ceiling in code, exact paths, a durable budget, and fresh checks plus a fresh independent review after every correction.
- **The isolation rests on CLI behaviour seen in a probe**, not on a documented guarantee. That's why the proof is repeated on the A9G for each CLI version the seat config names, and why a version change returns the seat to `qualifying`. For Muse Code the pinned version is that of `muse` inside the distro (§4.12).
- **Subscription seats are one person's logins on one machine.** Caps, outages and CLI changes will happen, and they fall back to the owner, never past the owner.

## 8. Murad's open decisions (for the card)

1. Approve this design for merge (design only).
2. Reviewer and gatekeeper overlap (§4.7): **decided on Cards 42b and 43.** The gatekeeper is chosen per project, and it must always be from a different provider than that project's reviewer.
3. Build order: SEATGK0A first, then SEATGK1A, then SEATGK2A (Gemini) and SEATGK3A (Muse Code). Each still gets its own card before it starts.
4. Muse Code (§4.12): Murad installs it in a dedicated WSL distro and signs in on his own plan. That is a money and sign-in step, so it is his alone and nothing here does it.

## 9. Discussion record

`docs/evidence/GK-SEAT-DISCUSS-20261223/` holds four files:
- `question.md`, the brief all three seats answered;
- `claude.md`, the implementer's position;
- `codex.md`, the ChatGPT seat's answer;
- `gemini.md`, the Gemini seat's answer (file links trimmed to repo-relative paths).

Where the seats differed, this document follows the majority, and the Claude seat accepted it:
- Claude first proposed two-seat agreement for every verdict that lets work go on.
- Codex and Gemini showed that a single seat is safe for a bounded correction, because `authoriseCorrection`, the correction budget and a fresh independent review already bound it.
- That keeps the routine case fast.

## 10. Cross-review round 1 (23 Dec 2026) and what changed

**Verdicts:** Codex REJECT (3 HIGH, 1 MEDIUM, 1 LOW). Gemini CONCERNS (4 HIGH, 2 MEDIUM, 2 LOW). The two overlap. Raw outputs are in `docs/evidence/GK-SEAT-DISCUSS-20261223/review-r1-*.md`.

| Finding | Fix in version 2 |
|---|---|
| Codex R1 and Gemini 1 (HIGH): a separate working folder does not stop reads (the read-only sandbox blocks writes only; loopback is reachable) | §4.4: the packet goes on standard input, and with no Windows sandbox mode the seat can run no command. Preventive isolation must be proven on the A9G before any dispatch, shadow included (S10) |
| Codex R4 (MEDIUM) and Gemini 1: the Windows sandbox mode is missing, so packet reads fail | Resolved by the same change: nothing needs to read the packet, and leaving out the mode is deliberate |
| Codex R2 and Gemini 4 (HIGH): seat free text committed publicly | §4.8: free text kept local and published as digests only, plus a hygiene scan (S11) |
| Codex R3 and Gemini 3 (HIGH): interruption recovery and the in-memory budget | §4.9: a durable journal written after each operation, the exclusive consume as the spend record, a separate seat consumed folder, `decisionId` in the attempt record, a durable correction count, the journal checked before any worker launch including fresh runs (S8) |
| Gemini 2 (HIGH): `closure.ts` and `reconcile.ts` not handled | §4.1: every mode reader is listed and handles `seat` by name. Closure and reconcile go to the owner relay (S9) |
| Gemini 5 (MEDIUM): the ceiling is trusted from JSON | §4.3: code constants, and config can only narrow (S4) |
| Gemini 6 (MEDIUM): a validator conflict, and no digest anchor | §4.8 and §4.10: the digest goes in `evidence.json`, a narrowed reader from `gatekeeperConfig.ts`, and the validator updated in lockstep |
| Codex R5 and Gemini 7 (LOW): wrong citations | Corrected throughout. The path convention is stated at the top |
| Gemini 8 (LOW): last-message overwrite, LOW-acceptance stripping on fallback, contract purity | §4.5 scans every message. §4.6 makes the fallback a real interactive request. §4.1 keeps contract modules pure |

### Round 2 (23 Dec 2026)

**Verdicts:** Codex REJECT (2 HIGH, 1 MEDIUM). Gemini CONCERNS (1 HIGH, 2 MEDIUM, 1 LOW).
- Gemini marked all 8 of its round-1 findings FIXED.
- Codex confirmed the ceiling and the closure routing are fixed.
- Raw outputs: `docs/evidence/GK-SEAT-DISCUSS-20261223/review-r2-*.md`.

| Finding | Fix in version 3 |
|---|---|
| Codex 1 (HIGH): free text from earlier seat answers leaks through the fallback request | §4.6: only digests and fixed metadata are attached. Free text stays local (S11) |
| Codex 2 and Gemini 1 (HIGH): a consumed stop verdict has no terminal state, so it would be re-asked | §4.9: the terminal states `applied`, `stopped` and `relayed`. A consumed stop is recorded as a stop, never re-asked |
| Gemini 1 (HIGH): `answered` recovery doesn't re-check the candidate | §4.9: the candidate identity must equal the journal digest, and the decision check and `authoriseCorrection` are re-run before consuming (S8) |
| Codex 3 and Gemini 2 (MEDIUM): a consumed folder in the checkout breaks the candidate identity, the clean-tree closure and resume recognition | §4.9: consumed files and the journal move to the installation state directory |
| Gemini 3 (MEDIUM): shadow records collide with the owner's real decision | §4.2: shadow records stay local only |
| Gemini 4 (LOW): citations; no stdin and no tree-kill in `system.ts`; the packet sat in the working folder | Citations corrected. §4.4 adds the two host primitives to SEATGK1A and separates the empty working folder from the packet |

### Round 3 (23 Dec 2026), the last round under the stopping rule

**Verdicts:** Codex REJECT (2 HIGH). Gemini CONCERNS (1 MEDIUM).
- Gemini marked all 4 of its round-2 findings FIXED.
- Codex marked 5 of the 7 round-2 findings FIXED, one fixed for recorded `consumed` states only, and one not fully fixed.
- Raw outputs: `docs/evidence/GK-SEAT-DISCUSS-20261223/review-r3-*.md`.

| Finding | Fix in version 4 |
|---|---|
| Codex 1 (HIGH, S8): a crash after the exclusive consume and before journalling `consumed` leaves a state with no recovery rule | §4.9: a new row. The consumed file is the spend record, and it holds the decision id and digest so recovery can match it |
| Codex 2 (HIGH, S6/S8): `answered` recovery ran `authoriseCorrection` on a stop verdict, which has no paths, so a valid stop went back to the owner | §4.5 and §4.9: `authoriseCorrection` runs for `AMENDMENT_REQUIRED` only |
| Gemini 1 (MEDIUM, S7/S8): consuming before the path check, and writing the public record before the terminal state, makes a later owner relay collide with the seat's record | §4.5: every check runs before consuming. §4.8: the public record is written only at `applied` or `stopped`, never for a `relayed` answer |

Round 3 was the last round the stopping rule allows. Murad approved one confirmation round (Card 39).

### Round 4 (23 Dec 2026), the owner-approved confirmation round

**Scope:** the three round-3 fixes, and the Muse Code section (§4.12), which was added after round 3 on Card 38.

**Verdicts:** Codex **APPROVE**. Gemini CONCERNS.
- Both seats confirmed all three round-3 fixes FIXED.
- Codex passed the Muse Code section, noting that Muse Code's real behaviour is still unverified.
- Gemini raised 2 HIGH, 1 MEDIUM and 1 LOW on the Muse Code section, all about WSL.
- Raw outputs: `docs/evidence/GK-SEAT-DISCUSS-20261223/review-r4-*.md`.

| Gemini finding on §4.12 | Fix in version 5 |
|---|---|
| 1 (HIGH, S10): killing `wsl.exe` on a timeout does not stop the Linux `muse` processes | §4.12: the runner terminates the whole dedicated distro, and the proof tests that nothing survives |
| 2 (HIGH, S10): the pre-dispatch check covered mounted drives only; root can remount; all distros share one virtual machine and network | §4.12: an unprivileged user with no `sudo`, `--exec` with no login shell, `WSLENV` cleared, a wider pre-dispatch check, and loopback tests in the proof. The limit of a shared virtual machine is stated |
| 3 (MEDIUM, S10): version pinning would check `wsl.exe`, not `muse` | §4.12 and §7: the version and digest of `muse` inside the distro are pinned |
| 4 (LOW): no `wslDistro` field; `muse` could sit under a home folder; memory between runs | §4.2 adds `wslDistro`. §4.12 requires a system path and no memory between dispatches |

**These four Muse Code fixes have not been reviewed.** The Muse seat is `disabled` in this design, and SEATGK3A cannot start without its own owner card, so they do not affect the Codex or Gemini seats.
