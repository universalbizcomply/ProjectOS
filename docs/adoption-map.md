# ProjectOS adoption map

**As of:** 22 December 2026. **Base:** `main` at `3e908276`.
**Why this exists:** Murad's complaint on issue #14 was that "we discussed a lot yesterday and hasn't been recorded or fully adopted". This page records every system, competitor and piece of ProjectOS's own design that was discussed, so that nothing lives only in chat.

**Sources of this page**
- Murad's instruction: issue #14, comment `7952216583`, 22 Dec 2026, 13:12 GMT.
- Cross-check the instruction answers: comment `7951787180` (earlier on 22 Dec).
- Connector catalogue instruction: comment `7952865417`, 13:32 GMT.
- Discussion forum instruction: comment `7953108632`, 13:40 GMT.
- Catalogue instruction (entries 38 and 39): issue #14, 22 Dec 2026, 18:10 GMT.
- Repo files and line numbers, cited inline. "GitHub API" means the repo's `license.spdx_id` and metadata read through `gh api` on 22 Dec 2026. That is the repo's declared licence, not a byte check of its LICENSE file.

**Status key:** `adopted` = in use or built on. `ported` = code copied or adapted into `projectos/` with a provenance header. `planned` = a design exists and a phase is named, not yet built. `deferred` = not now, with a reason. `rejected` = not used, with a reason. `reference-only` = a catalogue read for ideas. No code is taken, and each template is carded before any of its code is used.

**Phase names** follow the repo. `PORT-*1A` are the port phase records in `docs/finish/`. Two new design phases, `CONNECT-DESIGN` and `FORUM-DESIGN`, are proposed here. They are not yet in the plan's numbered phases, and `docs/execution-plan.md` gets one line each (see the commit that adds this file).

---

## Summary table

| # | Item | Group | Status | Licence (source) | Phase or stage | Open gap? |
|---|---|---|---|---|---|---|
| 1 | Paperclip | Systems | deferred | MIT (GitHub API) | none, decision needed | yes |
| 2 | Hermes Agent (Nous Research) | Systems | ported | MIT on the port pin; upstream main adds a Google OAuth notice (GitHub API and LICENSE, 22 Dec) | PORT-* phases | yes |
| 3 | OpenClaw | Systems | ported | MIT (LICENSE at root; GitHub API) | PORT-COMPUTER1A, SEARCH1A, AGENTS1A, MCP1A | yes |
| 4 | Orca | Systems | deferred | MIT (GitHub API) | none | yes |
| 5 | Atlas / Atlas Bots | Systems | deferred | Apache-2.0 (GitHub API and repo LICENSE) | none; decode only | yes |
| 6 | Agency Agents | Systems | adopted | MIT (GitHub API) | agent workforce evidence | yes |
| 7 | ECC | Systems | adopted | MIT (GitHub API) | reviewer roles across phases | yes |
| 8 | Ruflo | Systems | deferred | MIT (GitHub API) | none | yes |
| 9 | Hindsight | Systems | deferred | MIT (blueprint; GitHub API) | none; gated by D4 tenant isolation | yes |
| 10 | Odysseus | Systems | rejected (code) | AGPL per blueprint, unverified upstream | n/a, ideas only | yes |
| 11 | Agent Reach | Systems | deferred | MIT (GitHub API), identity unconfirmed | none, decision needed | yes |
| 12 | OpenCompany, zeenie-ai | Systems | deferred | MIT (GitHub API) | none | yes |
| 13 | OpenCompany, tinyhumansai | Systems | rejected (code) | GPL-3.0 (GitHub API) | n/a, ideas only | no |
| 14 | Competitor: Vector Agents | Competitors | n/a (positioning) | n/a | n/a | n/a (identity unconfirmed) |
| 15 | Competitor: Sentra | Competitors | n/a (positioning) | n/a | n/a | n/a (two companies share the name) |
| 16 | Competitor: Sintra | Competitors | n/a (positioning) | n/a | n/a | n/a |
| 17 | Competitor: Marblism | Competitors | n/a (positioning) | n/a | n/a | n/a |
| 18 | Competitor: Lindy / Viktor | Competitors | n/a (positioning) | n/a | n/a | n/a |
| 19 | Competitor: Artisan (Ava) | Competitors | n/a (positioning) | n/a | n/a | n/a |
| 20 | Competitor: Gemini agent (Google) | Competitors | n/a (positioning) | n/a | n/a | n/a (availability conflicts) |
| 21 | Competitor: Claude Duet (Anthropic) | Competitors | n/a (positioning) | n/a | n/a | n/a (availability conflicts) |
| 22 | Competitor: ChatGPT dots (OpenAI) | Competitors | n/a (positioning) | n/a | n/a | n/a (model name unverified) |
| 23 | ProjectOS governance core | Murad's own | adopted (own build) | own work | built, Phase 0 | no |
| 24 | Decision inbox | Murad's own | adopted (own build) | own work | inbox phases 1-3 merged; executor in demo | yes (executor) |
| 25 | Provider broker (subscription seats only) | Murad's own | adopted (own build) | own work | PORT-PROVIDERS1A, broker phase | yes (local code) |
| 26 | Tiered validators, proportional gates | Murad's own | planned | own design | validator runner, in progress | yes |
| 27 | Smart harness | Murad's own | planned | own design | smart-harness stage, in progress | yes |
| 28 | Speed as a product requirement | Murad's own | planned | own requirement | speed-benchmark stage | yes |
| 29 | Research Center | Murad's own | planned | own design | sprint section 6.3, spare capacity only | yes |
| 30 | Marketing agency add-on | Murad's own | deferred | own design | after Phase 2 proof | no |
| 31 | AI phone (the ultimate product) | Murad's own | deferred | own design | after paid pilots | no |
| 32 | Boris Cherny 7-layer harness | Design reference | adopted (reference only) | Murad's image; not code | Research Center method | no |
| 33 | Connector catalogue | New, Murad 22 Dec | planned | design phase | CONNECT-DESIGN, after demo | yes |
| 34 | Discussion forum | New, Murad 22 Dec | planned | design phase | FORUM-DESIGN, after demo | yes |
| 35 | Superpowers (obra/superpowers) | Systems | planned (patterns only) | MIT (GitHub API) | TEAM-BUILD-DESIGN; plugin trial later, carded | yes |
| 36 | Team build workflow | New, Murad 22 Dec | planned | design phase | TEAM-BUILD-DESIGN, after demo and LOOP-SPEED | yes |
| 37 | Loop speed | New, Murad 22 Dec | planned | design phase | LOOP-SPEED, next after the demo | yes |
| 38 | awesome-llm-apps (Shubhamsaboo) | Catalogue, 22 Dec | reference-only | Apache-2.0 (owner's note, not checked) | none; each template carded before use | yes |
| 39 | n8n-workflows (Zie619) | Catalogue, 22 Dec | reference-only | MIT collection (owner's note, not checked) | none; each template carded before use | yes |

**Counts:** 39 entries. 14 systems (incl. both OpenCompanys and Superpowers). 9 competitor rows (positioning only, not adoption). 10 of Murad's own pieces (incl. the Boris harness). 4 new design phases. 2 reference-only catalogues (Part E). Every system row has a phase or an explicit deferred or rejected reason. Details: section "Counts" at the end.

---

## Part A. The systems

### 1. Paperclip
- **Status:** deferred.
- **Reason:** Reference design only (org chart, per-agent budgets, approval gates, heartbeat work). Blueprint says it is a reference, "not the product" (`docs/architecture-blueprint.md` line 182-183). Nothing in `projectos/` names it, and the company-layer features are built as ProjectOS's own decision inbox and portfolio view (blueprint section 6 line 99, section 7.3 line 126).
- **Licence:** MIT. Source: GitHub API for `paperclipai/paperclip` (read 22 Dec 2026). Blueprint section 8.2 line 182 says the same.
- **Phase:** none. Deferred until Murad decides whether an org-chart or budget phase exists (question 3).
- **Gap versus blueprint:** no phase or ADR. Named in the blueprint only (cross-check gap 5).
- **Provenance:** blueprint section 8.2 (line 182); cross-check comment `7951787180`, row 1.

### 2. Hermes Agent (Nous Research)
- **Status:** ported (code). Decision: ADR-S1, amended to ADOPT on 29 Oct 2026. The amendment is superseded by the record of 1 Nov 2026 (PROJECTOS-PORT-FOUNDATION1A).
- **Reason:** Its memory, skills, context, providers, research, MCP and approvals modules were ported into `projectos/` with provenance headers. The register lists 39 rows naming `hermes-agent` (`docs/legal/PORTED_FILES.tsv`). Murad's direction, quoted in ADR-S1 line 3: "clone the code then adopt to our project".
- **Licence:**
  - The LICENSE at the port pin `d3e586881eacb132595edcbe4c170be8381e40c5` is plain MIT, "Copyright (c) 2025 Nous Research", 21 lines. Read via GitHub API, 22 Dec 2026. The port map names this pin at `docs/recon/V4_Port_Map.md` line 22.
  - The LICENSE at `ef75bc708867e3884cb40a91363be6dc6fddc034`, the pin in `docs/legal/THIRD_PARTY_NOTICES.draft.md` line 34, is the same plain MIT text. Also 21 lines, read 22 Dec 2026.
  - **Upstream main** LICENSE (GitHub API, read 22 Dec 2026): 32 lines. It adds a section titled "Third-Party Credentials and Fork Notice" after the MIT text. The added text says open-source forks and redistributions need their own Google Cloud OAuth client and must not reuse Nous Research's Google Cloud OAuth Client ID. It also says the MIT grant "does not grant permission to reuse Nous Research's registered client credentials". The section was added in upstream commit `62e3b827e`, dated 8 Dec 2026 ("docs(google): add M2 fork OAuth notice and monthly allowance Gemini guide"). The GitHub API licence field for `NousResearch/hermes-agent` (repo default branch, read 22 Dec 2026) reads `NOASSERTION`. I did not read that field for the two pins.
  - Checked in ProjectOS: `git grep` for `client_id`, `clientId` or `oauth` in the same files as `google` or `gemini`, outside `projectos/validators/`, finds no match. This is a grep, not an audit of every ported file.
- **Phase:** PORT-* phase records: `docs/finish/PROJECTOS-PORT-MEMORY1A.md`, `SKILLS1A`, `CONTEXT1A`, `AGENTS1A`, `PROVIDERS1A`, `RESEARCH1A`, `MCP1A`, `ROUTINES1A`, `APPROVALS1A`. Which file sits in which phase is not mapped here.
- **Gap versus blueprint:**
  - Blueprint section 8.5 (lines 191-192) says "Take: employee runtime pattern". That understates a code port. Corrected in the blueprint in this commit.
  - Blueprint section 8.5 names "licence OAuth-reuse clause" without saying what it is or that it is only on upstream main.
  - `THIRD_PARTY_NOTICES.draft.md` pins `ef75bc7` (line 34), while the 39 register rows pin `d3e5868`. The notices omit the upstream clause.
  - The self-written skill queue is not wired at runtime (cross-check, 36 files).
- **Provenance:** ADR-S1 lines 3 and 10; port map line 22; blueprint sections 8 and 8.5 (lines 190-192); cross-check comment `7951787180`, row 2; register rows with `hermes-agent`.

### 3. OpenClaw
- **Status:** ported (code). Decision: ADR-S2, amended to ADOPT on 29 Oct 2026, with the same superseding record as Hermes (ADR-S2 lines 3 and 10).
- **Reason:** Its exec policy, process-tree, search, routing, MCP session and model-broker modules were ported. The register lists 30 rows naming `openclaw`. The WhatsApp and iMessage extensions are refused by rule. Source: `docs/legal/porting-convention.md` section 3, check P9, and `docs/adr/ADR-P1-port-ownership-and-credit.md` line 236 on the per-file record.
- **Licence:** MIT. LICENSE at the repo root: "Copyright (c) 2026 OpenClaw Foundation" (`docs/legal/vendor-provenance.md` line 135). GitHub API for `openclaw/openclaw` also reads MIT (read 22 Dec 2026).
  - Pins: the port pin `c5b56f2505c4f6a5803125d2923e2934c5f750af` (port map line 23). The notices pin `bde3017359edf796459ad4d5e3753ac6b84a49bf` (`THIRD_PARTY_NOTICES.draft.md` line 66).
  - Pi / pi-mono credit is mandatory on every OpenClaw-derived file (`docs/legal/porting-convention.md` section 1.1).
- **Phase:** PORT-COMPUTER1A, PORT-SEARCH1A, PORT-AGENTS1A, PORT-MCP1A (`docs/finish/`). Channels: no phase.
- **Gap versus blueprint:**
  - Blueprint section 8.3 (line 186) says "Take: multi-channel gateway pattern". Corrected in the blueprint in this commit.
  - No WhatsApp or channel phase exists. The official WhatsApp Cloud API is primary per blueprint line 186.
  - Cross-check said the Cloud API assessment is "plan item 89". I could not find it: `git grep -i "cloud api"` in `docs/` finds only blueprint line 27 and `execution-plan.md` lines 20 and 32. Not verified.
- **Provenance:** ADR-S2 lines 3 and 10; port map line 23; blueprint section 8.3 (line 185-186); cross-check comment `7951787180`, row 3.

### 4. Orca
- **Status:** deferred.
- **Reason:** Pattern only: coordinator, parallel workers, git worktree isolation, fleet status (blueprint section 8.4, line 188). No ADR, no port row, no code in `projectos/`. Parallel worker fleets fall under the worker-fleet design, which is not yet a phase.
- **Licence:** MIT. Source: GitHub API for `stablyai/orca` (read 22 Dec 2026).
- **Phase:** none. Deferred until a worker-fleet phase exists (question 3).
- **Gap versus blueprint:** named in blueprint lines 188-189 and 227 only. No ADR or phase (cross-check gap 5).
- **Provenance:** blueprint section 8.4 (line 188-189); cross-check comment `7951787180`, row 4.

### 5. Atlas / Atlas Bots
- **Status:** deferred. Research only. Nothing adopted.
- **Reason:** The decode (`docs/research/atlas-decode-20261222.md`, merged in PR #34 at 08:32 UTC on 22 Dec 2026, titled "Atlas decode research (held for Murad's card)") looks at 9 patterns. Six are "adapt", three are "reject", none "adopt" (decode, Patterns table). The decode also says Atlas (tryatlas.cc) is a control layer for coding-agent teams, not the personal-assistant bot platform from the issue #14 video. Its `bots.tryatlas.cc` page showed only interface labels (decode line 7 and open question 2).
- **Licence:** Apache-2.0. Source: GitHub API for `tryatlas/atlas` (read 22 Dec 2026), and the repo's LICENSE as recorded in the decode (line 40). The tryatlas.cc footer says "All rights reserved. 2026". The decode says the repo licence governs the code. Not legal advice.
- **Phase:** none. The "adapt" ideas are candidates for Murad's cards: a hash reference from the work record to the worker transcript, a read-only query over `.projectops/`, and per-phase cost on the inbox card (decode, rows 1-3).
- **Gap versus blueprint:** not in the blueprint or the plan (cross-check, gap 5). Atlas Bots features in the video, micro-gigs, bot-to-bot and a master summary, were not found in any public source (decode rows 7-8).
- **Provenance:** cross-check comment `7951787180`, row 5; decode (PR #34); issue #14 comment `7952865417` (Atlas Bots video).

### 6. Agency Agents
- **Status:** adopted (role catalogue in use).
- **Reason:** Used as a source for the agent workforce acquire step: `docs/speed/agent-workforce1a-evidence.md` line 111 runs `workforce acquire --source ...\agency-agents`. The "Reality Checker" role is named as the governed gatekeeper (blueprint section 4.3, line 82, and section 8.6, line 195).
- **Licence:** MIT. Source: GitHub API for `msitarzewski/agency-agents` (read 22 Dec 2026).
- **Phase:** agent workforce evidence (`docs/speed/agent-workforce1a-evidence.md`). No PORT-* id, because Agency Agents is not in the register.
- **Gap versus blueprint:**
  - The blueprint says "hire selectively" (line 195). Which roles are in use is not recorded anywhere.
  - Not a `Ported-From` source, so no register rows. That is correct if the roles are used as templates, but it should be stated.
  - Cross-check said "in use as named reviewer roles". I verified the acquire step, not each named reviewer role.
- **Provenance:** blueprint section 8.6 (line 194-195); cross-check comment `7951787180`, row 6.

### 7. ECC (formerly Everything Claude Code)
- **Status:** adopted (used as independent reviewer roles).
- **Reason:** Review rounds are recorded as "ECC SECURITY" and "ECC CODE" in `docs/06_Plan.md` lines 104, 111 and 116. The demo requires an ECC SECURITY review (cross-check).
- **Licence:** MIT. Source: GitHub API for `affaan-m/ECC` (the repo was renamed from `affaan-m/everything-claude-code`; read 22 Dec 2026).
- **Phase:** reviewer roles across the phases cited in `docs/06_Plan.md`. No single phase.
- **Gap versus blueprint:**
  - No provenance entry in `docs/legal/`. Zero ECC rows in `docs/legal/PORTED_FILES.tsv`, because nothing is ported from ECC.
  - AgentShield, the config scanner in blueprint section 8.7 (line 198), is not built.
  - Blueprint line 198 gives about 319k stars. The GitHub API read on 22 Dec 2026 shows 326,623. Stars are not a claim this page relies on.
- **Provenance:** blueprint section 8.7 (line 197-198); `docs/06_Plan.md` lines 104, 111, 116; cross-check comment `7951787180`, row 7.

### 8. Ruflo
- **Status:** deferred.
- **Reason:** Core only, with cautions (blueprint section 8.4, line 189): solo maintainer, extreme churn, unverified claims, commercial layer around the MIT core. No code, no ADR.
- **Licence:** MIT. Source: GitHub API for `ruvnet/ruflo` (read 22 Dec 2026).
- **Phase:** none. Shared vector memory overlaps the Hermes memory port, so a decision is needed (question 3).
- **Gap versus blueprint:** the cautions live in the blueprint only. Named in lines 188-189 and 227.
- **Provenance:** blueprint section 8.4 (line 188-189); cross-check comment `7951787180`, row 8.

### 9. Hindsight
- **Status:** deferred.
- **Reason:** Per-tenant employee memory is wanted, but only after tenant isolation: blueprint line 201 says "D4 isolation before client #2". The memory in use today comes from the Hermes port (cross-check, row 10). Tenant isolation is designed in `docs/adr/ADR-T1-tenant-boundary.md`.
- **Licence:** MIT, per blueprint section 8.8 (line 200) and section 10 (line 227). GitHub API: the repo cited as `vectorize-io/hindsight` now reads `hindsightai/hindsight`, MIT (read 22 Dec 2026).
- **Phase:** none. The gate is D4 isolation (ADR-T1).
- **Gap versus blueprint:** no phase or ADR for Hindsight itself. The repo name in the blueprint is out of date.
- **Provenance:** blueprint section 8.8 (line 200-201); cross-check comment `7951787180`, row 10.

### 10. Odysseus (ideas only)
- **Status:** rejected (code). Ideas only.
- **Reason:** AGPL. The rule is "AGPL/GPL = ideas only, never code" (blueprint line 5) and "Odysseus (AGPL) ideas only, never code" (line 207).
- **Licence:** AGPL per the blueprint (lines 207, 227). Not verified against a LICENSE file. GitHub API found `p0rkm4th/Odysseus-revamp`, which describes itself as "revamp of PewdiePie's Odysseus agent harness" and reads no SPDX licence. The upstream project was not identified.
- **Phase:** not applicable. Rejected for code.
- **Gap versus blueprint:** which Odysseus is meant, and its licence, are open (question 2).
- **Provenance:** blueprint section 8.10 (line 207); cross-check comment `7951787180`, row 11.

### 11. Agent Reach
- **Status:** deferred.
- **Reason:** Not in the repo. A tool that lets an agent read and search the web and social platforms would feed the Research Center (blueprint section 7.10) and the connector catalogue. No design exists yet.
- **Licence:** The best match by name is `Panniantong/Agent-Reach`, MIT per GitHub API (read 22 Dec 2026, 122,890 stars). Its description reads: "Give your AI agent eyes to see the entire internet. Read & search Twitter, Reddit, YouTube". The cross-check called it "likely, unconfirmed". Identity not confirmed by Murad.
- **Phase:** none. Decision needed: whether it is in scope (question 1).
- **Gap versus blueprint:** absent from the blueprint and the plan (cross-check gap 5). `git grep` for "Agent Reach" finds no match in the repo.
- **Provenance:** cross-check comment `7951787180`, row 12; issue #14 comment `7952216583`, which lists it among the 12.

### 12. OpenCompany (zeenie-ai/OpenCompany)
- **Status:** deferred.
- **Reason:** Role templates ("self-improving AI employees") are a starting point for the employee roles in blueprint section 8.6. Murad confirmed this repo is usable (comment `7952216583`: "zeenie-ai/OpenCompany, MIT, usable").
- **Licence:** MIT. Source: GitHub API for `zeenie-ai/OpenCompany` (read 22 Dec 2026, 1,141 stars, last pushed 19 Dec 2026).
- **Phase:** none. Deferred until the employee-role templates are a phase.
- **Gap versus blueprint:** the blueprint still says "verify licence before code" (lines 194 and 227). This page records MIT, from the GitHub API. The LICENSE file was not byte-checked.
- **Provenance:** issue #14 comment `7952216583`; cross-check comment `7951787180`, row 9.

### 13. OpenCompany (tinyhumansai/opencompany)
- **Status:** rejected (code). Ideas only.
- **Reason:** GPL-3.0. Murad: "ideas only, never code" (comment `7952216583`).
- **Licence:** GPL-3.0. Source: GitHub API for `tinyhumansai/opencompany` (read 22 Dec 2026, 364 stars, last pushed 9 Oct 2026).
- **Phase:** not applicable.
- **Gap versus blueprint:** none beyond the rule itself.
- **Provenance:** issue #14 comment `7952216583`.

---

### 35. Superpowers (obra/superpowers)
- **Status:** planned, patterns only. The plugin is not installed into ProjectOS's governed sessions.
- **Reason:** Murad approved Ronnie's recommendation (issue #14, comment `7958843841`, 22 Dec 2026, 16:29 GMT).
  - Take four patterns into the team build workflow (entry 36) and its skills:
    - verification before completion,
    - systematic debugging,
    - dispatching parallel agents,
    - a fresh subagent per task (upstream skill `subagent-driven-development`).
  - Do **not** install the plugin into the ProjectOS Claude session mid-demo. Its mandatory test-first and review steps would fight ProjectOS's own gates and slow small work.
  - Trial the real plugin later on a non-governed Software Factory job. Measure speed and tokens against plain Claude Code, then card Murad before any install.
- **Licence:** MIT. Source: GitHub API for `obra/superpowers`, read 22 Dec 2026 (342,215 stars; pushed 18 Dec 2026).
- **What upstream has:** 15 skills under `skills/`: brainstorming, diagnosing-superpowers, dispatching-parallel-agents, executing-plans, finishing-a-development-branch, receiving-code-review, requesting-code-review, subagent-driven-development, systematic-debugging, test-driven-development, using-git-worktrees, using-superpowers, verification-before-completion, writing-plans, writing-skills.
- **Phase:** `TEAM-BUILD-DESIGN` (entry 36). The plugin trial is a separate carded step.
- **Gap versus blueprint:** none of it is adopted yet. No code is ported, so there are no rows in `docs/legal/PORTED_FILES.tsv`. If text or code is ever copied, it needs the MIT notice and a provenance row.
- **Provenance:** comment `7958843841`.

## Part B. Competitors (positioning only, not adoption)

Each line says what the competitor is and how ProjectOS differs. Nothing here is a plan to adopt. Facts come from the web check on 22 Dec 2026 and are tagged "vendor claim" where they come from the vendor's own pages. Where a search turned up no clear answer, the row says so.

### 14. Vector Agents
- **What it is:** A "Digital Worker Platform" selling AI "digital workers" for sales, finance, HR and support. Founded 2024 (search summary, vendor claim). Source: https://www.voiceaispace.com/tool/vector-agents.
- **Identity:** several unrelated "Vector" products exist. This row assumes the Sri Lanka-linked company, which is not confirmed.
- **How ProjectOS differs:** ProjectOS holds money and external sends behind decision cards, and sells done-for-you governance. Not yet compared in depth.
- **Provenance:** web check on 22 Dec 2026; issue #14 comment `7952216583` (list of competitors).

### 15. Sentra
- **What it is:** Two unrelated companies. Sentra (sentra.io) sells data security for AI agents (vendor claim: source https://sentra.io/product). Sentra (sentra.app) sells an organisation memory layer for AI teammates (source https://www.sentra.app/). A third, Sentra by Dodo Payments, is a billing agent.
- **How ProjectOS differs:** ProjectOS is a company-operations governance layer. Sentra (sentra.io) is data security, and Sentra (sentra.app) is memory. Not the same market.
- **Provenance:** web check on 22 Dec 2026; comment `7952216583`.

### 16. Sintra
- **What it is:** A subscription with twelve pre-built "AI Employees", each with a fixed business role, and a shared memory layer. Plans from about $15.60 a month (vendor page and secondary sources disagree on figures). Source: https://sintra.ai/?r=0 and https://www.alphr.com/sintra-ai-gives-ai-employees-to-help-run-business/.
- **How ProjectOS differs:** ProjectOS has approval gates for money and sends, and per-client profile isolation. Sintra's public material does not describe a comparable approval layer. Sintra's material is mostly vendor claims.
- **Provenance:** web check on 22 Dec 2026; comment `7952216583`.

### 17. Marblism
- **What it is:** Named AI employees (for example, an executive assistant, social media manager and receptionist) for small businesses. Vendor claims 40,000 customers. Prices from about $24 to $49 a month, with sources in conflict. Source: https://www.marblism.com/agents.
- **How ProjectOS differs:** Named roles are similar. ProjectOS adds money and send approval cards and a done-for-you service trade. Not yet compared in depth.
- **Provenance:** web check on 22 Dec 2026; comment `7952216583`.

### 18. Lindy / Viktor
- **What it is:** AI "coworkers" that run inside Slack or Microsoft Teams, and several comparisons call them rivals. Lindy bills per active user, and Viktor bills by team credit pool. Both comparison pages come from the vendors' own blogs, so treat their claims with caution. Sources: https://www.lindy.ai/blog/lindy-vs-viktor and https://viktor.com/blog/viktor-vs-lindy.
- **How ProjectOS differs:** ProjectOS runs company operations with a decision inbox, separate money cards and per-profile connector isolation. Lindy and Viktor are chat-first assistants. Not yet compared in depth.
- **Provenance:** web check on 22 Dec 2026; comment `7952216583`.

### 19. Artisan (Ava)
- **What it is:** Ava, an AI sales development agent for B2B outbound. It sources leads, writes and sends email, handles replies and books meetings. Vendor claims. Source: https://artisan.co/ava-sales-rep/.
- **How ProjectOS differs:** Ava is one sales function. ProjectOS covers operations across a company, with governance. Different scope.
- **Provenance:** web check on 22 Dec 2026; comment `7952216583`.

### 20. Gemini agent (Google)
- **What it is:** Google's "single, universal agent for work" for Gemini Enterprise and Workspace. It picks models per job, drawing on Gemini and Claude families (per 9to5Google). Availability is in conflict: private preview per 9to5Google, rolling out per Google. Source: https://9to5google.com/2026/10/08/gemini-agent/.
- **How ProjectOS differs:** ProjectOS keeps money and exceptions with the owner, and runs on the owner's subscription seats through the broker. The Gemini agent runs in Google's cloud.
- **Provenance:** web check on 22 Dec 2026; blueprint line 164; execution plan line 45.

### 21. Claude Duet (Anthropic)
- **What it is:** A proactive work agent in research preview since October 2026. It monitors connected business apps and works in the background. Anthropic says it shows its proposed action before sending messages, making payments, signing or deleting. Availability is in conflict across sources. Source: https://venturebeat.com/ai/anthropics-answer-to-muse-is-here-claude-duet-a-mobile-and-desktop-ai-agent-that-takes-actions-proactively.
- **How ProjectOS differs:** Both gate actions. ProjectOS adds per-profile isolation, a company layer, and a done-for-you trade, and holds money with a decision card that is never bulk-approved. Duet has no published enterprise data terms yet (per the same search).
- **Provenance:** web check on 22 Dec 2026; blueprint line 164; execution plan line 45.

### 22. ChatGPT dots (OpenAI)
- **What it is:** Always-on agents inside ChatGPT, announced 29 Sep 2026, for Pro and Business Premium subscribers. Each agent has its own cloud computer and browser and can reach over 4,000 apps. Some sources name the model "GPT-6 Astra", which is unverified. Source: https://openai.com/index/introducing-dots/.
- **How ProjectOS differs:** dots is a personal and team assistant. ProjectOS is company governance across client profiles, with money and sends held by the owner.
- **Provenance:** web check on 22 Dec 2026; blueprint line 164; execution plan line 45; issue #14 comment `7952216583`.

---

## Part C. Murad's own pieces

### 23. ProjectOS governance core
- **Status:** adopted (own build).
- **Reason:** Murad's own design. "The moat. Nothing external replaces it" (blueprint section 8.1, line 180). Identity and governance depth are not built on any other company's product (blueprint line 5).
- **Licence:** own work. Not a third-party licence.
- **Phase:** built; Phase 0 foundations (`docs/execution-plan.md` section 5, line 72). Execution plan line 20 says "governance core (built)".
- **Gap versus blueprint:** none recorded.
- **Provenance:** blueprint sections 1 and 8.1 (lines 9-13 and 179-180); issue #14 comment `7952216583`.

### 24. Decision inbox
- **Status:** adopted (own build).
- **Reason:** The plain-English, three-button approval surface (blueprint section 6, line 99; `docs/decision-inbox-design.md`). Binds approval to the exact payload hash (design section 3.2), keeps money cards separate (3.3), and treats silence as not approval (section 2, principle 4).
- **Licence:** own work.
- **Phase:** decision inbox phases 1-3 merged (merge of PR #37, `a9g/inbox-phase3`, in the git log of main). The demo builds the first executor.
- **Gap versus blueprint:** the first executor is not built yet, and the demo run is the test.
- **Provenance:** blueprint section 6 (line 99); `docs/decision-inbox-design.md`; merge commit `e01f9c8e` on main.

### 25. Provider broker (subscription seats only)
- **Status:** adopted (own build).
- **Reason:** Multi-model routing across subscription seats, with no metered API route (blueprint section 5, line 88; section 9, line 210). Cross-check says the metered gatekeeper route is forbidden and enforced by PR #38 (merged 11:44 on 22 Dec). Not re-verified here.
- **Licence:** own work.
- **Phase:** PORT-PROVIDERS1A (`docs/finish/`) and the broker phase.
- **Gap versus blueprint:**
  - Blueprint section 8.10 (line 206) and `docs/provider-broker-design.md` line 7 say there is no local or Ollama tier yet.
  - The code does have one: `projectos/agent/src/modelBroker/localModels.ts` (`detectLocalModels`, Ollama API) is exported from `index.ts` line 9 and exercised by `projectos/agent/test/modelBroker.test.ts` (lines 93-112). Nothing outside the tests calls it.
  - Question 4: keep it unwired, or remove it?
- **Provenance:** blueprint sections 5 and 8.10; `docs/provider-broker-design.md`; code paths above; cross-check comment `7951787180`.

### 26. Tiered validators, proportional gates
- **Status:** planned.
- **Reason:** Proportional gates by phase. Option B was approved, and the speed benchmark came out of per-phase checks in PR #41 (cross-check). Design: `docs/validator-tiering-proposal.md`.
- **Licence:** own design.
- **Phase:** validator runner, in progress (cross-check says still being finished).
- **Gap versus blueprint:** not in the blueprint or the plan, only in the design doc and cards (cross-check gap 4).
- **Provenance:** `docs/validator-tiering-proposal.md`; cross-check comment `7951787180`.

### 27. Smart harness
- **Status:** planned.
- **Reason:** Context slicing, caching, and cost and usage records per call. Targets approved (Card 8, cross-check). Usage records merged in PR #40 (cross-check). Design: `docs/smart-harness-design.md`. The CONNECT-DESIGN catalogue also requires per-connector slicing (comment `7952865417`).
- **Licence:** own design.
- **Phase:** smart-harness stage, in progress.
- **Gap versus blueprint:** not in the blueprint or the plan, only in the design doc (cross-check gap 4).
- **Provenance:** `docs/smart-harness-design.md`; cross-check comment `7951787180`; comment `7952865417`.

### 28. Speed as a product requirement
- **Status:** planned (requirement).
- **Reason:** Speed is a product requirement with approved targets (Card 5, cross-check). The benchmark is not yet green on the A9G (cross-check).
- **Licence:** own requirement.
- **Phase:** speed-benchmark stage. Evidence lives in `docs/speed/`.
- **Gap versus blueprint:** targets are not in the blueprint (cross-check gap 4). The benchmark is not green.
- **Provenance:** `docs/speed/` (directory); cross-check comment `7951787180`.

### 29. Research Center
- **Status:** planned.
- **Reason:** A scored, stage-gated idea pipeline over a 26-project portfolio, with spare capacity only and never diluting the RBT proof sprint (blueprint section 7.10, lines 173-175; execution plan section 6.3, lines 168-201). The operating method is the 7-layer harness (row 32).
- **Licence:** own design.
- **Phase:** sprint section 6.3, spare capacity only. Promotion to build is a decision card.
- **Gap versus blueprint:** the research list is in the plan (section 6.3) only. The research output in `docs/research/` (for example the Atlas decode) is a first case.
- **Provenance:** blueprint section 7.10 (line 173); execution plan section 6.3 (line 168); issue #14 comment `7952216583`.

### 30. Marketing agency add-on
- **Status:** deferred.
- **Reason:** Marketing agency tier for signed-up businesses. Gated on Phase 2 proof (blueprint section 7.5, line 139; section 5 Phase 4, lines 109-113; execution plan cut list, line 149: "marketing agency tier after Phase 2").
- **Licence:** own design.
- **Phase:** Phase 4, after Phase 2 proof.
- **Gap versus blueprint:** none.
- **Provenance:** blueprint section 7.5 (line 139); execution plan line 109-113 and 149; issue #14 comment `7952216583`.

### 31. AI phone (the ultimate product)
- **Status:** deferred.
- **Reason:** The ultimate product: "an AI phone where people can use it day to day" (blueprint line 13). Software before hardware (blueprint section 9, line 210). Software comes after paid pilots (execution plan cut list, line 149: "AI-phone software after paid pilots"; blueprint section 7.7, step 4, line 159).
- **Licence:** own design.
- **Phase:** after paid pilots.
- **Gap versus blueprint:** none.
- **Provenance:** blueprint lines 3, 13 and 159; execution plan line 149; issue #14 comment `7952216583`.

### 32. Boris Cherny 7-layer harness (design reference)
- **Status:** adopted (reference only; not code).
- **Reason:** The operating method for the Research Center: Plan, Context, Tools and hooks, Permissions, Verification, Feedback, Completion. Decoded from an image Murad shared on 21 Dec 2026 (blueprint line 175; execution plan line 201).
- **Licence:** not applicable. A design reference from a shared image, not copied code or text.
- **Phase:** the Research Center method (section 7.10).
- **Gap versus blueprint:** none.
- **Provenance:** blueprint section 7.10 (line 175); execution plan line 201.

---

## Part D. New design phases (recorded 22 Dec 2026, after the demo run)

Both are design phases. Each needs a design doc and a card to Murad before build and before merge. Protected actions, money, external sends and subscription-seats-only rules stay as they are.

### 33. Connector catalogue (`CONNECT-DESIGN`)
- **Status:** planned.
- **Reason:** Murad: "Yes please with vast possible library" (comment `7952865417`, 13:32 GMT). The breadth is the Atlas Bots video list plus RBT additions (WhatsApp Business via the official Cloud API first, Facebook, Instagram, OrderYOYO, Just Eat, Deliveroo, SumUp, QuickBooks, Slack), and entries where a real API or MCP route exists.
- **Existing base:** `docs/finish/PROJECTOS-CONNECTOR-CONTRACT1A.md` (registry parse, release gate, receipt check). `docs/finish/PROJECTOS-PORT-MCP1A.md` line 17 says it is built on.
- **Licence:** not one licence. Each catalogue entry records its own terms and status: official API, MCP server, partner-gated, or no usable API.
- **Phase:** `CONNECT-DESIGN`. Deliverable: design doc, registry schema (name, category, auth type, scopes, MCP or API route, availability, risk tier), phased build order (suggested first wave: Gmail, Google Calendar, Google Drive, GitHub, Stripe, to be confirmed), and per-wave acceptance tests. Card before build and before merge.
- **Gap versus blueprint:** not in the blueprint. The execution plan gets a line in this commit.
- **Provenance:** issue #14 comment `7952865417` (22 Dec 2026, 13:32 GMT).

### 34. Discussion forum (`FORUM-DESIGN`)
- **Status:** planned.
- **Reason:** "My agents and me will need a discussion place like reddit" (comment `7953108632`, 13:40 GMT). Threads and replies where Murad and AI employees post, propose, debate and vote. Proposals can be promoted to decision-inbox cards. The forum never authorises protected actions, money or external sends.
- **Existing base:** none. `git grep -i forum -- docs` finds no match before this page.
- **Licence:** not applicable (own design).
- **Phase:** `FORUM-DESIGN`. Deliverable: design doc and phased build plan. Spaces: Research Center, Software Factory, OPSoft, RBT Systems general, plus per-project spaces. Card before build and before merge.
- **Gap versus blueprint:** not in the blueprint. The execution plan gets a line in this commit.
- **Provenance:** issue #14 comment `7953108632` (22 Dec 2026, 13:40 GMT).

### 36. Team build workflow (`TEAM-BUILD-DESIGN`)
- **Status:** planned.
- **Reason:** Murad's broker vision (blueprint §5.1; comment `7958843841`, 16:29 GMT): a project is given; Claude, ChatGPT/Codex and Gemini discuss among themselves who is best for which part, then work at the same time, like Perplexity, with governance in place. **The brainstorm must be visible to Murad.** Approved integration, in order:
  1. **Brainstorm room**, a forum thread (entry 34). Each model posts its approach, its risks, the part it would take, and the cost and time. The models challenge each other in one time-boxed round, a cheap first pass. Murad can watch and vote.
  2. **Spec card.** A synthesiser merges the debate into a spec, acceptance tests and out-of-scope items. It goes to the decision inbox as Approve / Not approve / Feedback. No approved spec, no build.
  3. **Plan and routing.** Bite-size tasks, the best seat for each task, and parallel worktrees where tasks are independent. Routing and cost are recorded.
  4. **Test-first, a fresh subagent per task.** Each subagent gets only the context slice it needs and a write grant for its own files only. Review is cross-model: an author never reviews its own work.
  5. **Systematic debugging.** Reproduce, isolate, gather evidence, fix, add a regression test. No guess-and-patch retries.
  6. **Verification before completion.** Checks pass, the evidence pack is complete, LOW findings are listed on the closure card, MEDIUM and above are fixed, and Murad closes. Nothing is done without proof.
- **Governance and speed:**
  - Small and internal work gets light, fast gates. Money, client-facing and production work gets the full gates.
  - The brainstorm is time-boxed.
  - Template jobs skip the brainstorm.
- **Existing base:**
  - Blueprint §5 (routing, fan-out and synthesis, designed, not built) and §5.1 (team working, PR #51).
  - The forum design (`docs/forum-design.md`) and the decision inbox.
  - Card 20b (LOW findings listed at closure) is being built in the loop correction fix.
- **Phase:** `TEAM-BUILD-DESIGN`, after the demo and `LOOP-SPEED`. Card before build and before merge.
- **Provenance:** comments `7958843841` and the 16:00 GMT team-working note on issue #14.
- **Standing rule now in use (23 Dec 2026, comment `7984200215`).** Before more fix-review rounds on a phase, the three seats discuss, agree the design, numbered acceptance invariants and an explicit stopping rule, then split work by expertise with cross-review. A finding outside the contract blocks only with a four-part counterexample and a failing reproduction; anything else is a follow-up. Full text: blueprint §5.2.
- **Serial loop replaced (24 Dec 2026, comment `8030989562`).** Status: adopted, in use by hand on issue #14. Licence: none, the team's own process. Phase: Card 69 stage 1 and the demo path now; `TEAM-BUILD-DESIGN` and the forum later. Per phase there is one contract post, one parallel review by Codex and Gemini, one joint triage against a five-part blocking bar, one fix batch and one delta verification, ending APPROVED or BLOCKED. BLOCKED needs Murad's decision; nobody starts another review cycle. Full text: blueprint §5.2.

### 37. Loop speed (`LOOP-SPEED`)
- **Status:** planned. Murad said "yes" at about 15:53 GMT to carding it once the demo finishes.
- **Reason:** speed is a product requirement. Murad: "if I am using it and I find it slow, imagine people are paying for it and they find it slow, then why would they pay for it?" Governance stays proportional.
- **Scope, measured in today's runs:**
  1. Retries carry the phase's write grant. This item is now being built early, as Card 20a, because it blocked the demo.
  2. The loop's checks run only the tests a change affects, following `validate:change`. Today the whole agent suite, about 5,000 tests and about 11 minutes, runs on every round.
  3. Fail fast when the worker writes nothing.
  4. Per-stage timing on every run, and targets for a small governed change.
- **Phase:** `LOOP-SPEED`. Design first; card before build and before merge.
- **Provenance:** issue #14 notes of 22 Dec 2026 (about 15:53 and 15:56 GMT); comment `7958843841`.

## Part E. Reference-only catalogues (recorded 22 Dec 2026)

Two public template catalogues. Both are recorded at the owner's instruction on issue #14 (22 Dec 2026, 18:10 GMT): "add two catalogues to adoption map, reference-only, card before build/merge. Do not derail demo/Card 20."

- Both are **reference-only**. Nothing is installed, cloned, downloaded or imported. Build on client demand only.
- Each template is carded to the owner before any of its code is used.
- Neither catalogue is a system. Neither has a phase.

**Rule for every template (Murad, 22 Dec 2026, issue #14).** Any template written for a metered API is re-targeted to subscription seats: Claude Code, Codex or Gemini, run headless through the provider broker. Usage is counted, work queues on caps, and context is cached and sliced (entries 25 and 27). The metered API is never used. Governance is proportional, and speed is a product requirement (entries 28 and 37).

### 38. awesome-llm-apps (Shubhamsaboo)
- **Status:** reference-only. No code is taken.
- **Reason:** A catalogue of about 100 agent, RAG and skills templates. Recorded for its patterns. The rest is catalogue, built on client demand only.
- **Licence and stars:** Apache-2.0, about 149k stars. Owner's note on issue #14; not checked against the repo.
- **Relevant patterns, and the nearest ProjectOS concept** (only concepts found in the repo docs):
  - **Mixture of Agents:** fan-out and synthesis through the broker (blueprint section 5, designed, not built), entry 25, and the team build workflow (entry 36).
  - **Scope Creep Detector:** phase write grants and write-scope checks (blueprint section 5.1, items 3 and 4; `docs/06_Plan.md` line 239), and delegation scopes widening as metrics earn it (`docs/execution-plan.md` line 39). No detector compares a change with the approved spec.
  - **Commit Archaeologist:** no current ProjectOS counterpart.
  - **Dependency Doctor:** no current ProjectOS counterpart.
  - **Self-Improving Agent Skills:** the self-written skills in the Hermes port (entry 2; blueprint section 8.5). The skill queue is not wired at runtime (entry 2). Self-learned skills pass validators and approval before they touch client work.
  - **Insurance Claim Live Agent Team (voice intake):** the new-client intake loop (blueprint section 7.1; execution plan, Phase 3, workstream 3c). Voice is later (blueprint section 2), and the AI phone is deferred (entry 31). No insurance-claims counterpart.
  - **Always-on briefing or proactive agent:** the daily batch (blueprint section 6) and proactive triage (blueprint section 8.9). The always-on competitors are positioning only (entries 21 and 22).
  - **RAG with citations, knowledge graph, multimodal:** per-tenant memory is the nearest (blueprint section 8.8; entry 9, deferred until D4 isolation). Citations, knowledge graph and multimodal retrieval: no current ProjectOS counterpart.
  - **Project Graveyard:** no current ProjectOS counterpart.
  - **ExcaliFlow:** no current ProjectOS counterpart. The brainstorm room (entry 36) is a forum thread, not a diagram canvas.
  - **Open Capture:** no current ProjectOS counterpart. The owner's note gives no description of it.
- **Gap versus blueprint:** none of the patterns is in the blueprint, except the pointer in section 5.1 added in this commit. Nothing has a phase.
- **Provenance:** issue #14, 22 Dec 2026, 18:10 GMT.

### 39. n8n-workflows (Zie619)
- **Status:** reference-only. Never imported blindly.
- **Identity:** the best match, not certain. It was identified from a video Murad saved. The strong-match ID is not confirmed.
- **Reason:** A catalogue of automation ideas only: marketing, lead generation, and Gmail, Slack and CRM glue. Nothing is imported. Credentials, sends and money go through decision cards (blueprint section 6; the decision inbox, entry 24).
- **Licence:** "MIT collection", per the owner's note, not checked against the repo. **Original-author rights are unclear.** Settle them before any file is used.
- **Claimed and observed (per owner's review):**
  - The collection claims 4,343 workflows and 365 integrations.
  - Per owner's review, the repo holds about 2,061 JSON files.
  - Many AI nodes are replaced by No-Op placeholders.
  - The collection has been stale since November 2025.
- **Rule:** never imported blindly. Each workflow is carded before use. Any credential, send or payment step is held by a decision card.
- **Nearest ProjectOS concept:** the intake loop (blueprint section 7.1) and the marketing loop (blueprint section 7.4). The decision inbox (entry 24) holds sends and money.
- **Gap versus blueprint:** none of it is in the blueprint, except the pointer in section 5.1 added in this commit. Nothing has a phase.
- **Provenance:** issue #14, 22 Dec 2026, 18:10 GMT.

---

## Counts

- **Entries:** 39. That is 14 systems (both OpenCompanys and Superpowers included), 9 competitor rows, 10 of Murad's own pieces (the Boris harness included), 4 new design phases (connector catalogue, forum, team build workflow, loop speed), and 2 reference-only catalogues (entries 38 and 39, Part E). The 9 competitor rows are positioning only and carry no phase by design. The catalogues are not counted as systems, and they carry no phase.
- **Phase or stage:** all 14 systems have one or an explicit deferred or rejected reason. Phase or stage for the 4 adopted or ported systems (Hermes, OpenClaw, Agency Agents, ECC). Murad's 8 built, planned or reference pieces have a stage. The 2 new design phases have a phase ID. The 2 deferred own pieces (marketing agency add-on, AI phone) are deferred after Phase 2 proof.
- **Deferred or rejected systems:** 9. Deferred (7): Paperclip, Orca, Atlas, Ruflo, Hindsight, Agent Reach, OpenCompany zeenie-ai. Rejected (2): Odysseus, OpenCompany tinyhumansai.
- **Open gaps:** of the 30 non-competitor rows (14 systems, 10 own pieces, 4 new design phases, 2 catalogues), 25 have an open gap. Both catalogues have one (no phase, cards not yet raised). The rows without one are OpenCompany tinyhumansai (rule only), the Boris method, the governance core, the marketing agency add-on and the AI phone. Competitor rows are not compared in depth, so they carry "n/a" in the summary table.

---

## Open questions for Murad

1. Is Agent Reach (`Panniantong/Agent-Reach`, MIT per GitHub API) the one you meant? Should it be in scope for the Research Center or the connectors?
2. Which Odysseus? The upstream project and its licence are not confirmed. Only "AGPL" is recorded, from the blueprint.
3. Paperclip, Orca, Ruflo, Hindsight: keep deferred, or give each a phase? Ruflo's shared vector memory overlaps the Hermes memory port.
4. The provider broker has a local-model detector that nothing calls (`localModels.ts`). Keep it unwired, or remove it? Blueprint section 8.10 says there is no local tier.
5. Hermes: do you accept the upstream Google OAuth notice as binding on ProjectOS? It is not in the port pin. Should `THIRD_PARTY_NOTICES` quote it, and should the notices pin move from `ef75bc7` to the port pin `d3e5868`?
6. Headers use `Port-Strategy` values `ADAPT`, `ADAPTED` and `TRANSLATED` in 36 of 82 blocks. The porting convention allows only `DIRECT` and `TRANSLATE`. Fix the convention or the headers?
7. Connector catalogue: confirm the first wave (Gmail, Calendar, Drive, GitHub, Stripe), and the phase ID `CONNECT-DESIGN`.
8. Forum: confirm the phase ID `FORUM-DESIGN` and the space list.
9. Atlas Bots: is there a personal-assistant product behind `bots.tryatlas.cc`? The decode found only interface labels.
10. Cloud API assessment ("plan item 89" in the cross-check): it is not in the repo. Does it exist somewhere else?
11. Competitors: which should get full research? Vector Agents and the two Sentras need identity checks first.
