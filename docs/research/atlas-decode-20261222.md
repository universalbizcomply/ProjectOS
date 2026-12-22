# Atlas decode, 22 December 2026

Research only. Nothing here is adopted. Murad decides on a card afterwards.

## Summary

Atlas (tryatlas.cc) is not the personal-assistant bot platform described in issue #14. Its public pages describe a control layer for coding-agent teams: a desktop app and CLI that record agent sessions, link them to commits, share the record across a team, and show spend per commit. The `bots.tryatlas.cc` page has no readable content beyond interface labels. The founder interview and the claim that Atlas is free because of harness engineering could not be verified from any public source. Of the nine patterns, six are adapt and three are reject. None is adopt as a pattern. Several harness techniques are already in ProjectOS (deterministic validators, retry bounds, budget caps, cost ledger), and those are listed as adopt in the harness section. The strongest overlap is in the approval and evidence patterns, where ProjectOS is already further along than Atlas. The licence is Apache 2.0.

## Patterns

Sources are short labels; full URLs are in the sources list at the end.

| Pattern | What Atlas does (source) | ProjectOS today | Verdict | Reason | Smallest next step |
|---|---|---|---|---|---|
| 1. Timeline per line | Records prompts, tool calls and checkpoints per session, linked to the commits they produce; shows which teammate's agent changed which code (team/timeline) | `workRecord.ts` records the commit each completed step was established against. Session, brief and evidence files exist per run. No prompt or tool-call capture, no per-line browse | adapt | The commit link is already there. Prompt and tool capture would store client-adjacent text, so it needs a privacy rule first | Add a hash reference to the worker session transcript in the existing work record |
| 2. Knowledge base, evidence on lines, MCP | Knowledge base is marked "In progress"; notes are written on purpose and attached with `@`. Evidence on each line is not covered in the docs. Memory cites the session, not code lines (knowledge-base; context/memory) | Evidence packs under `docs/evidence/` quote exact counts. `projectos mcp` states what a bridge would expose but does not serve (`commands/mcp.ts`) | adapt | Evidence packs are stronger than Atlas's notes. Agent-facing read access is missing | Read-only query over `.projectops/` records, no write path |
| 3. Cost per PR or decision | ROI view shows cost per commit and per active hour; "Per merged PR: Not tracked yet" (team/roi) | `gatekeeperCostLedger.ts`: integer micro-USD, per phase, project and month, with a hard stop. Subscription seats are "unmetered" in `provider-roles.json`, so they record no cost | adapt | The ledger has a hard stop Atlas lacks. It does not yet tie cost to a PR or an inbox decision | Add per-phase cost to the inbox card's `cost` field, from the ledger |
| 4. Remote control from a phone | Browser viewer, one driver at a time, "Ask to drive", permission prompts stay on the desktop (agents/remote-control) | None | reject (steering) | Steering a live agent from a phone bypasses the three-button inbox and the protected-action rule. Atlas's own rule that prompts stay on the desktop is the right one | None now. A read-only watch view could be considered later |
| 5. Org agent ("Ask Atlas") | Answers from sessions it can read, "Atlas reads only what you can read yourself", sends only after an approval card with exact text; activity log (team/ask-atlas) | Inbox design binds approval to the exact payload hash (`decision-inbox-design.md` §3.2). No question-answering agent | adapt | The approval card that shows exact text is the pattern to take. Atlas runs on its own servers, and ProjectOS keeps client data local | Read-only "who changed what" answer from `.projectops/` records. It may draft a card and cannot send |
| 6. Merge scans and fix prompts | Scan after land, security scan, suggested fixes as prompts or PRs. Early access. Priced per scan (landing page) | 190 validators, independent Codex review before merge, post-merge review evidence pack (`A9G-POSTMERGE-REVIEW-20261221`) | adapt | Post-merge scanning exists as a manual pack. Auto-applied fixes would break the approval gate | A post-merge check that writes a finding card. Fix prompts go to the inbox, never applied directly |
| 7. Bot-to-bot and master-bot summary | Not found on tryatlas.cc or in docs. Searches returned unrelated products | Implementer, reviewer and gatekeeper roles are separate, across two providers (`provider-roles.json`) | reject for now | Cannot verify that Atlas does this. ProjectOS already separates roles, and a master summary is the inbox itself | None. Revisit only if a real design appears |
| 8. Micro-gigs for physical tasks | Not found in any public source | None | reject | Not verifiable. Out of scope for the software phase. Physical tasks sit with the owner or a named human | None |
| 9. Free tier and bring-your-own subscription | Community "Free": up to 3 members and bring-your-own AI subscription. Team $9.99 per seat per month. Enterprise by quote (landing page) | Subscription seats only, with no metered API by design (provider broker) | adapt the model, reject the price | Bring-your-own subscription matches ProjectOS. The price is Atlas's business choice. The claim that harness efficiency funds free use is unverified | None. Price is not ProjectOS's decision here |

## Harness-efficiency techniques

| Technique | What ProjectOS has | Verdict | Reason | Smallest next step |
|---|---|---|---|---|
| Context slicing and compression | `loop/brief.ts` builds each worker brief from the approved plan and repo only, with no free text. No compression | adapt | Slicing exists. Compression is not measured | Record brief size in each evidence pack |
| Cheap-model routing for chores | `roleRegistry.ts` names one worker per role. It does not choose by task cost | adapt | Routing needs per-task cost data first | Log cost per role for one month before routing |
| Deterministic checks before model calls | 190 validators; `validate-no-secrets.cjs` | adopt (already in place) | Keep | None |
| Caching | `openaiResponses.ts` reads cached input tokens and prices them separately | adopt (partly in place) | Cache pricing exists. Prompt-caching use is not confirmed | Check whether briefs are cache-friendly |
| Early stop, bounded retries | `RETRY_ATTEMPT_CEILING = 5` (`retry.ts`); `callModel.ts` refuses calls over the run cap | adopt (already in place) | Bounds are already set | None |
| Cost tracking | Gatekeeper ledger with hard stop | adopt (already in place) | Extend per row 3 | See row 3 |
| Measurement in evidence | Evidence packs quote counts | adopt (already in place) | Keep the habit | None |
| Free-tier viability | Not a ProjectOS goal. Atlas's claim is unverified | reject as a goal | Do not build a pricing story on an unverified claim | None |

## Licence

Atlas's `LICENSE` file is Apache License, Version 2.0, copyright "Copyright 2026 Adib Mohsin" (https://raw.githubusercontent.com/tryatlas/atlas/main/LICENSE; the repository is https://github.com/tryatlas/atlas, and its README says "Apache License 2.0"). The fetched text matched the Apache 2.0 heading; I did not byte-check it against the standard text.

Points to note, not legal advice:

- The tryatlas.cc footer reads "All rights reserved. 2026". That conflicts with the repository licence. The repository licence is the one that governs the code.
- Copying code would need the Apache notice kept and a `THIRD_PARTY_NOTICES` entry in the format that file already uses. Borrowing ideas does not need a notice.
- ProjectOS's identity and governance (approval gates, money rules, business operations) stay Murad's own.

## What Atlas lacks that ProjectOS has

- **Money approval.** Atlas bills AI spend to an organisation budget and has no approval gate on spend. Its approval cards cover messages and comments only (ask-atlas). ProjectOS separates money cards and never bulk-approves them (`decision-inbox-design.md` §3.3).
- **Evidence gate before merge.** Atlas's merge scans run after code lands and are early access. ProjectOS runs an independent review before merge.
- **Exact-payload binding.** ProjectOS checks the approved payload hash at execution. Atlas describes showing exact text but no hash check.
- **Business operations.** Atlas is for engineering teams. It has no client messages, payments or phone-first owner flow.
- **Silence is not approval.** ProjectOS's rule that silence is not approval (`decision-inbox-design.md` §2, principle 4) has no Atlas equivalent in the public docs.

## Open questions

1. Who is the source of the founder interview (21 December) and where is it? No public copy was found. The claims attributed to it are unverified.
2. `bots.tryatlas.cc` returned only interface labels. Is there a separate personal-assistant product, and where is it documented?
3. Are micro-gigs, bot-to-bot collaboration and a master-bot summary real features? None were found.
4. Does Atlas tie evidence to individual code lines? The docs say no for memory and do not cover it for the knowledge base.
5. Does Atlas's free tier work on a subscription seat, or only on Atlas's own AI credit? The pricing page does not say.
6. Should ProjectOS keep the cost ledger's hard stop when subscription seats record no cost?

## Sources

- https://tryatlas.cc (landing page; quoted via fetch)
- https://docs.tryatlas.cc/docs/team/timeline
- https://docs.tryatlas.cc/docs/context/knowledge-base
- https://docs.tryatlas.cc/docs/context/memory
- https://docs.tryatlas.cc/docs/team/roi
- https://docs.tryatlas.cc/docs/team/ask-atlas
- https://docs.tryatlas.cc/docs/agents/remote-control
- https://github.com/tryatlas/atlas (README)
- https://raw.githubusercontent.com/tryatlas/atlas/main/LICENSE
- https://docs.tryatlas.cc/blog/simulations (returned 404; merge-scan facts come from the landing page only)
