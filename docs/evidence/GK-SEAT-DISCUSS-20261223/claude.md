# Claude seat (implementer): position on the seat gatekeeper

Q1. The straw man holds, with one big hole. The runner is started by the owner's account and runs code the implementer wrote, so a "seat decision" is only as trustworthy as:
- the reviewed runner code;
- the transcript it keeps.

That is the same footing as today's relay: whoever can write `GKREQ-*.decision.json` on disk can forge it. So the design must be explicit:
- the governed worker can never reach the seat channel or its records (no grant);
- every seat decision carries a transcript an owner can replay and compare.

Q2. A hybrid of (a) and (b):
- **Stopping is always safe.** DO_NOT_PROCEED or AWAITING_OWNER from any one seat stands immediately.
- **Continuing needs agreement.** Any verdict that lets work continue (AMENDMENT_REQUIRED, or APPROVED_TO_PROCEED where the stop already allows it) needs two distinct-vendor seats to agree. They agree on the verdict, and the correction paths are the intersection of what both name.
- **Both seats run in parallel**, so the wait is the slower of the two (minutes), not their sum.
- **On disagreement, or when a seat is unavailable**, the question goes to the owner's interactive relay, with both answers attached. It never goes to the metered route.

Q3. Record these, the runner writing them before and after:
- request digest;
- seat id and the CLI version;
- the argv digest;
- a 16-byte nonce;
- the raw stdout transcript (sha256 plus the file itself);
- the CLI's own session/thread id;
- start and end times;
- the parsed answer line.

Provenance gets a new kind, `SeatGatekeeperDecision`. The decision file is built by the runner only from the nonce line. Closure re-reads the transcript and re-derives the decision; any mismatch is integrity, and closure is blocked.

Q4. Bounds:
- Evidence is quoted as data inside fenced blocks, and the nonce appears only in the runner's frame. The evidence text cannot know the nonce, so it cannot forge an answer line.
- The verdict ceiling is the stop's existing `applicableVerdicts`, minus every owner-gated verdict.
- Correction paths must be a subset of the phase's approved write paths, not just canonical.
- A single seat can never let work continue; that is what the two-seat rule is for.

Q5. Muse/Ronnie should wait as a decider until either of two things exists:
- a verified headless Muse entry point; or
- a Ronnie identity separate from the owner's GitHub account, with signed decisions (for example a signed commit of the decision file, by a key the owner commits to the delegation file).

Until then Ronnie stays an advisor. As a participant in discussions, Ronnie can be read from #14 as data.

Q6. Invariants:
- **S1.** Only the runner writes seat decisions. No worker grant covers the seat records.
- **S2.** Every seat decision passes the same checks as the interactive route: `checkGatekeeperDecision`, GKDEC id, repeated keys, consumed once, `authoriseCorrection`.
- **S3.** No owner-only action can ever be granted.
- **S4.** Continuing needs two distinct seats to agree; any stop verdict stands.
- **S5.** A seat that is unavailable, rate-capped, slow or malformed goes to the owner relay, never to the metered route or to the implementer.
- **S6.** The transcript is bound by digest and re-checked at closure.
- **S7.** The nonce is fresh for each dispatch. An answer line without the nonce, or a second answer line, refuses.
- **S8.** The delegation file is committed and owner-changed only. It names the seats allowed to decide.
- **S9.** The next run's brief carries the last gatekeeper instruction, as data.

Stopping rule: the same as AGREEMENT.md. A finding blocks only if it gives:
- the invariant (S1–S9);
- a pilot actor;
- the on-disk state;
- the wrong outcome, with a failing reproduction.

Q7. Where it is harder than it looks:
- the interactive path's validation order (provenance-field refusal before the check);
- `consumedDecisionIds: []` in `run.ts:210`;
- the contract validator's import allowlist (no child_process in contract modules), so seat dispatch must be a port supplied by the agent layer;
- `closure-delegation.json` names a single `delegatedTo`;
- `codexCli.ts` start/rejoin refuse, so a gatekeeper argv is a new third shape beside review.
