# Cross-review round 1: Codex (ChatGPT seat)

Verdict: REJECT

**REJECT.** The design has a sound verdict ceiling, but it does not yet establish safe isolation, public-record hygiene, or reliable interruption recovery.

- **HIGH — S10, isolation.** `docs/seat-gatekeeper-design.md` §4.4 assumes a separate working directory prevents outside reads. `projectos/agent/src/loop/adapters/codexCli.ts:382–385,421–424` explicitly documents heuristic detection and reachable loopback. Hostile evidence can induce an external read or local-service request before rejection. Require demonstrated isolation before any live dispatch, including shadow dispatches.
- **HIGH — S11, public records.** `docs/seat-gatekeeper-design.md` §§4.8–4.10 require publishing free-form instructions despite S11 limiting records to digests and metadata. `projectos/core/src/gatekeeperDecision.ts:332–334` checks instruction presence, not privacy. A hostile seat can embed an account identifier in an otherwise valid amendment. Keep actionable text in protected local storage and bind it by digest.
- **HIGH — S8, interruption recovery.** `docs/seat-gatekeeper-design.md` §4.9 writes states before their corresponding operations. An interruption after marking `consumed` but before exclusive consumption can cause recovery to apply an unspent decision. Require reconciliation against durable consumption evidence before application.
- **MEDIUM — S7/S13, operational viability.** `docs/seat-gatekeeper-design.md` §4.4 omits the Windows sandbox configuration that `projectos/agent/src/loop/adapters/codexCli.ts:62–68` identifies as necessary for reads with user configuration ignored. A healthy seat may consequently fail to read its packet and retain the routine owner-relay dependency.
- **LOW — factual citation.** `docs/seat-gatekeeper-design.md` §4.6 cites the wrong range for the interactive-only LOW restriction. The operative check is `projectos/agent/src/loop/runner.ts:2456–2464`.

I reviewed all five changed files against the brief and relevant source. The base commit matches. No files were changed and no repository code was executed.
