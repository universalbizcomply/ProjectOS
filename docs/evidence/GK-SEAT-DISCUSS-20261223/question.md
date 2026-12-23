# Discussion: a gatekeeper on subscription seats (ChatGPT, Gemini, Muse) — design question, no code yet

You are one seat in a three-seat discussion (Claude = implementer, Codex/ChatGPT = reviewer, Gemini = research/long-context). This is the "discuss first" step of blueprint §5.2. Read the code named below; do not edit anything.

## The problem (measured)
Demo run 5 stopped CORRECTION_EXHAUSTED at 10:14 GMT and waited 66 minutes for the owner (Murad) to carry the GKREQ request file to ChatGPT by hand and save the decision file (`projectos/agent/src/loop/interactiveGatekeeper.ts`, `gatekeeperHandoff.ts`). The implementer (Claude) may not relay it: a decision that passed through the implementer cannot be proven independent. The metered route (`transports/openaiResponses.ts`, installation-broker) is forbidden: subscription seats only, no metered API. `core/src/gatekeeperTransport.ts` already declares a `codex-cli` transport kind that nothing implements. `docs/provider-broker-design.md` §7 planned "gatekeeper review dispatches to the codex seat"; never built.

## Owner's instruction (Card 37, 23 Dec 2026)
"Design it now where it's not just chatgpt but other providers like Gemini too", and also "add cli for muse/ronnie". Ronnie is the owner's assistant, running on Meta's Muse, and works through GitHub issue #14. On the A9G, Muse is installed as a desktop app (Facebook.Muse 6.36.100.0); the only command alias found is a Chrome native-messaging host; no headless `muse` CLI is on PATH (unverified whether one exists). Note: Ronnie, Murad and Claude all post to #14 as the same GitHub account.

## What already exists that a design should reuse
- The interactive decision check: `checkGatekeeperDecision` (`core/src/gatekeeperDecision.ts`), the GKDEC id rule, repeated-key refusal, provenance-field refusal, `decidedBy` from committed `.projectops/authority/closure-delegation.json` (delegatedTo "ChatGPT"), single-use consumed file, `authoriseCorrection` for correctionPaths, owner-only floor (`core/src/ownerOnlyActions.ts`), `STOP_ROUTES` (`gatekeeperRouting.ts`).
- The subscription Codex reviewer: `adapters/codexCli.ts` (`codexReviewArgv`: exec, read-only sandbox, --ephemeral, --ignore-user-config, JSONL events), `independentReview.ts` (nonce, candidate digest before/after, record sha256), `reviewRoles.ts` (role separation).
- Antigravity/Gemini: `adapters/antigravityCli.ts` (`-p`, `--output-format json`, `--mode plan`), research worker only today.
- Provenance kinds: `core/src/gatekeeperMode.ts` GATEKEEPER_PROVENANCES.

## Hard constraints (owner's, not negotiable)
1. Subscription seats only; no metered API; no local models.
2. The implementer never writes, carries or edits a gatekeeper decision.
3. Owner-only actions stay owner-only under every design: phase closure, secrets, payments, production deploys, real client messages, DB mutation, commit/push unless separately delegated, the real backup copy.
4. No silent fallback to the metered route or to the implementer. Fail closed to the owner's interactive relay.
5. Public repo: no account identifiers or secrets in records.

## Pilot threat model (for findings)
The configured implementer worker within its grant; a real interruption at a named point; a seat that is unavailable, rate-capped, slow, or returns malformed/hostile text (prompt injection from the evidence it reads). The owner's own machine account and the reviewed runner code are trusted.

## Draft shape (Claude's straw man — attack it)
- A new route `seat` in committed `.projectops/gatekeeper.json`: the RUNNER (reviewed code, not the worker) dispatches the same GatekeeperRequest + evidence to a committed, ordered list of gatekeeper seats: `codex` (ChatGPT subscription via Codex CLI, read-only sandbox) and `gemini` (Antigravity CLI, plan mode); `muse` reserved until a headless CLI is verified.
- The seat is asked to answer with one nonce-tagged line `PROJECTOS-GATE <nonce> {decision json}`; the runner builds the decision file itself from that line, stamps provenance `SeatGatekeeperDecision {seat, threadId/sessionId, transcriptSha256, requestDigest}`, saves the raw transcript as evidence, then runs the SAME `checkGatekeeperDecision` + consumed-file + authoriseCorrection path as the interactive route.
- Delegation: `closure-delegation.json` (owner-committed) names which seats may decide; changing it is an owner card.
- Multi-provider policy (open question): (a) primary with fallback on unavailability only; (b) two-seat agreement required for any verdict that lets work continue (APPROVED_TO_PROCEED, AMENDMENT_REQUIRED with correctionPaths), disagreement or one seat unavailable → owner relay; (c) per-stop routing.
- Gatekeeper seats get no write and no shell beyond their read-only sandbox; their transcript is checked like the reviewer's (no command leaving the checkout, no denial).
- Also: a fresh run's brief should carry the previous gatekeeper's `nextClaudeInstruction` as data (run 6 started blind to it).

## Questions — answer each, briefly and concretely
Q1. Is the straw man sound? What is the single biggest hole?
Q2. Multi-provider policy: which of (a)/(b)/(c) or another, and why — weighing speed (the product requirement) against independence. What happens on disagreement?
Q3. How can a seat decision be proven to have come from the seat and not from the implementer, given the implementer's account launches the runner? What exactly must be recorded so a later reader can check it?
Q4. Prompt injection: the seat reads evidence the implementer produced. What bounds keep a hostile evidence text from steering the verdict, and what is the verdict ceiling (e.g. can a seat ever grant APPROVED_TO_PROCEED, or only AMENDMENT_REQUIRED / DO_NOT_PROCEED / AWAITING_OWNER)?
Q5. Muse/Ronnie: with no verified headless CLI and a shared GitHub account, what is a safe way to include Ronnie as a seat (or should it wait)?
Q6. Proposed acceptance criteria (invariants) and a stopping rule for review rounds on this phase — list them numbered.
Q7. Anything in the existing code that makes this harder than it looks (name file:line).
