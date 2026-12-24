# ProjectOS — Architecture Blueprint
### Full plan update, 21 December 2026
*AI employees that run companies, with humans holding money and exceptions. Ultimate product: the AI phone.*

Rule: ProjectOS core and identity are Murad's own. Borrow patterns/code only where the licence allows selling closed-source; keep copyright notices. AGPL/GPL = ideas only, never code.

**Adoption map (22 Dec 2026):** every system, competitor and own piece discussed, with status, licence, phase and gap, is in [docs/adoption-map.md](adoption-map.md).

---

## 1. Vision and endgame

ProjectOS is a set of **AI employees** that run a company with minimal human involvement. The human holds money, exceptions and anything irreversible. That is the product — governance, not full autonomy.

**Ultimate idea (Murad, 21 Dec 2026): the AI phone.** "Powered by Android but an AI phone. Actual phone where people can use it day to day and run their business from that phone rather than relying on a device elsewhere." The phone is the operations floor: AI employees, decision inbox, voice and channels live in the handset. This is ProjectOS Phone from Murad's V4 sketch (§3) as the endgame the other domains feed into.

Path: (1) RBT Systems pilot proves business-from-phone first (Murad's decision 21 Dec 2026, below); (2) ProjectOS Phone software/launcher on any Android handset — decision inbox, voice, employees; (3) dedicated device only after software proof (custom launcher/ROM on commodity hardware before any bespoke hardware). The JD Testing Galaxy S23+ deployment becomes a later client deployment of the proven phone, not the prototype. Honest note: selling a phone means hardware, carriers, support and returns; selling the AI-phone experience on phones people already own is the reachable version. A branded device is a later, funded decision.

**The test project is RBT Systems itself** (Murad's decision, 21 Dec 2026): "Skip JD Testing for now because JD Testing has got its built-in AI there so for now I'm using that built-in AI to use that system. So the test project will be my own company RBT system." JD Testing is **not** the pilot; it runs on its own built-in AI, stays in portfolio/monitoring scope, and returns later as a client deployment (including its Galaxy S23+ phone) once proven on RBT.

**RBT Systems pilot** — acquiring projects, running projects, health checks/monitoring, maintenance, marketing across PolyGo, OPSoft, FirmFlow, SportsLocal and future projects, run from the **A9G computer**, owner involved only in money and approvals. Proving it on his own company first is also the honest sales sequence: proof on RBT, then clients.

## 2. Project scope

### In scope (the system being built)
- **Governance core** (built): phases, validators, evidence packs, approvals, spend/usage caps, credential/secret broker, audit, kill switch.
- **Company layer**: AI-employee org chart, per-employee budgets, decision inbox + daily batch, portfolio view across all projects.
- **Worker fleet on subscription seats** via the provider broker with multi-model routing (§5). No metered API; no local models yet.
- **Channels**: email, official WhatsApp Business Cloud API, Android device agent on a dedicated number (RBT first; JD Testing S23+ later), voice later (ProjectOS Phone).
- **Operating loops** (§7): new-client intake, running-system incidents, constant monitoring, marketing for RBT, marketing agency add-on for signed-up businesses.
- **Local CI on the A9G**; GitHub is code host + PR review only.
- **Decision inbox** exactly to Murad's spec (§6), phone-first.

### Out of scope (explicitly not now)
- Full autonomy / auto-approval of money, price promises, contracts, irreversible actions — never.
- Ollama/local models — deferred by Murad 21 Dec; broker keeps a slot.
- Metered API as a working path — retired; disabled fallback only, Murad-enabled, auto-expiring.
- Grok inside ProjectOS — Tom Taylor's side; connects via PolyGo API. Murad is facilitator.
- Dedicated AI-phone hardware, carriers, bespoke device — after software proof.
- Self-serve SaaS packaging — done-for-you setup + retainer first; rules-encoding is the moat.
- Client #2 data on the A9G before D4 tenant isolation closes — hard gate.
- Cold outreach at scale without campaign approval — burns domains/numbers (§7.5).

### Scope per phase
See execution plan: Phase 0 foundations → Phase 1 RBT shadow mode → Phase 2 RBT supervised autonomy → Phase 3 RBT full operations (monitoring, intake, incident, marketing workstreams) → Phase 4 package/sell + marketing agency tier + JD Testing as client deployment → AI-phone software, then device decision.

## 3. Murad's V4.0 target architecture (sketch shared 21 Dec 2026)

"From Personal Productivity to Autonomous Business Operations. One Platform · Four Product Domains · Secure · Scalable · AI-Native."
Image: `~/workspace/user/files/54447909-078A-4149-ABF8-18D69FA74B96-photo-595B5C47-843E-4EF5-A527-D06A0E0850BF.jpg`

- **Users & Environments:** Individual User, Business Owner, Development Team, End Customers, AI Employees.
- **Four Product Domains:** Personal (life/productivity/devices), Develop (autonomous software delivery: plan, build, test, deploy), Business (operations, employees, customers), Phone (voice & mobile: calls, conversations, devices) — Phone is the endgame (§1).
- **Access Layer:** Web Portal, Desktop App (Win/macOS/Linux), Mobile Apps (Android & iOS), Voice Interface (phone/VoIP/in-app), API & Integrations.
- **Core Platform Services:** Intelligence & Orchestration (Intent Interpreter, Planning Engine, Task & Workflow Engine, Agent Coordinator, Provider Broker "select best AI model", Skills & Learning, Context Manager, Result Synthesiser) + Governance & Security (Identity & Access, Policy Engine, Approval Workflows human-in-the-loop, Secret Broker, Audit & Compliance, Cost Control, Isolation & Sandboxing, Emergency Stop).
- **Execution Layer:** AI Worker Runtime, Isolated Computers, Tool & API Gateway, Code Execution (repos + CI/CD), Voice & Telephony, Device Bridge (mobile/desktop control — RBT handset first, JD Testing S23+ as later client deployment).
- **Data & Memory:** Structured DB (PostgreSQL), Vector & Search Index, Object Storage, Memory Store, Audit Ledger (immutable), Backup & Recovery.
- **External:** Business Systems (CRM/accounting/booking/marketing/support), Development Platforms (GitHub etc.), Communication Services, Telephony Providers, Device Ecosystem, Other APIs.
- **Cross-cutting:** Multi-Tenancy, Privacy & Compliance (GDPR), Monitoring & Observability, Billing & Subscriptions, Scalability, Reliability, Extensibility, Internationalisation, Security by Design.

The sketch is the V4 target; the current sprint builds the Business + Develop pilot slice first, proven on RBT Systems (JD Testing skipped as pilot, Murad 21 Dec 2026). Everything decided 21 Dec was already in the sketch: Provider Broker, Approval Workflows, Secret Broker, Cost Control, Emergency Stop (kill switch), Device Bridge, ProjectOS Phone.

## 4. How it runs on the A9G (Murad's question, 21 Dec 2026)

Murad's current manual loop — ChatGPT produces markdown, he copies it into Claude Code in VS Code per project — is what ProjectOS replaces. His worry, stated plainly: without a project inside ChatGPT/Claude/Gemini, would it hallucinate? The answer is structural:

**One project, one folder, one source of truth.** The project lives in its local folder + git on the A9G. No model holds its own copy of the project. The broker hands each seat only the slice it needs for its job. There is no separate ChatGPT project to drift, and nothing for a model to hallucinate *from* — and what it produces is checked before it ships (§4.3). **Models propose, evidence decides, Murad approves.**

### 4.1 The conductor and the seats
- **Conductor:** the Rust host service (already built) runs in the background on Windows. ProjectOS does not drive VS Code on screen like a person; it starts programs directly and talks to them through their command lines, headless.
- **Claude Code seat (builder):** started as a background process pointed at the project's local folder, working in its **own git worktree** (private copy) so it never touches main files. Changes return as a branch + evidence pack. VS Code is where Murad looks; opening the folder shows the work live.
- **ChatGPT/Codex seat (gatekeeper):** gets the evidence pack — plan, diff, validator results — and returns an independent verdict. It needs no project of its own; it reviews the same truth.
- **Gemini seat (research/long-context):** gets the question and the relevant files/documents, returns findings. It visits the project; it never holds it.
- **Coordination:** provider broker + phase engine. A job splits into phases; each phase routes to the best seat (§5); seats work in isolation; results are validated locally, synthesised, and anything client-facing or money-related becomes a decision-inbox card.

### 4.2 Subscriptions, visibility
- Seats are the CLIs **already signed in to Murad's subscription accounts** on the A9G. Headless changes nothing about billing: work draws on subscription allowance, not a metered API invoice. The broker counts usage, queues near caps, reroutes to another seat. No API key in the working path (design merged PR #6).
- Headless ≠ invisible. Three windows whenever Murad wants them: **Control Center** (live phase status — who, which seat, how far), **decision inbox** (every card needing a call), **evidence packs** (exactly what changed, file by file). Plus VS Code on the folder any time. He chooses when to look; the system doesn't need him watching.

### 4.3 Testing itself — "done" is proven, not claimed
A phase is never done because a model says so:
1. **Validators** (~161–184 built) check the work against governed rules.
2. **Local CI on the A9G** (Murad's decision, PR #6): typecheck, tests, full lane before merge; evidence JSON in ProjectOS state; missing-evidence card detects `--no-verify` bypass.
3. **Reality Checker** role blocks shipping without proof.
4. **Independent gatekeeper** (ChatGPT/Codex seat) reviews the evidence pack — the builder never marks its own homework.
5. Only then does a card reach Murad saying "ready"; protected actions still wait for his approval.

A model can still be wrong. It cannot be wrong *and* ship.

## 5. Provider broker — Perplexity-style multi-model routing

Murad, 21 Dec: Perplexity combines frontier AIs (ChatGPT/OpenAI, Claude, Gemini) and uses whichever skills a job needs — "Can I have this on this one?" Yes: this is the broker's routing brain, already in his V4 sketch ("Provider Broker — select best AI model").

- Routes each phase/task to the best seat: coding → Claude Code, review/second opinion → ChatGPT/Codex, research/long documents → Gemini seat, future providers plug in as new seats, no redesign.
- **Fan-out + synthesis:** hard jobs go to 2–3 models at once; the Result Synthesiser merges the best parts and flags disagreements.
- **Fallback:** seat at rate cap → queue or reroute; work slows, never breaks.
- **Subscription seats first**, always; API only as disabled, Murad-enabled, auto-expiring fallback.
- Routing rules are **governed config**: changes go through approval; every routing decision is recorded in evidence (which model did the work, and why).
- Extends the existing `modelBroker` skeleton in the repo (verified 21 Dec) — do not build a second broker. Design: `docs/provider-broker-design.md` (PR #6, merged).

### 5.1 Team working: the AIs plan together, then work at the same time (Murad, 22 Dec 2026)

Murad, 22 Dec, in the implementer session: *"say I've given a project to you, and then, combinedly, you, Claude, ChatGPT, Google Gemini, need to discuss between yourself and see who's best doing it, which part, and work simultaneously on the project, kind of like perplexity. I think, and at the same time have governance in place."*

**What this adds to §5.** §5 routes each task to one seat and fans hard jobs out for a merged answer. This goes further: the seats share a whole project.
1. **Planning round.** Claude, ChatGPT/Codex and Gemini each read the project and propose how to split it, and which seat suits each part and why. A synthesiser merges the proposals into one work plan and lists every disagreement, so none is resolved silently.
2. **Governed approval of the split.** The work plan is a plan draft like any other. Murad approves it, or the gatekeeper does where his rules allow. A split nobody approved runs nothing.
3. **Parts run at the same time.** Each part is its own governed phase, with its own folder, write grant, checks and independent review. The reviewer is always a different provider from the one that did the work. Parts that touch the same files are not run together.
4. **Integration.** One step brings the parts together and runs the full checks on the combined result. Closure stays Murad's.
5. **Everything is recorded:** who proposed what, why each seat got its part, and how long and how much seat usage each part took.

**Where it stands (22 Dec 2026).**
- Today a project runs one worker per phase, one phase after another.
- Parallel work so far happens only when the implementer starts agents by hand.
- §5's fan-out and synthesis are designed but not built.
- There is no planning round.

**Why it matters for speed.** Parallel parts are the biggest speed lever the product has (see the loop-speed phase recorded on issue #14).

**Order.** This is a design phase after the demo and the loop-speed phase. It is carded before the build and before the merge, and it is subscription seats only.

**Approved shape (Murad, 22 Dec, 16:29 GMT, issue #14 comment `7958843841`).** There are six steps: a visible, time-boxed brainstorm room; a spec card in the decision inbox; a plan with routing; test-first work with a fresh subagent per task and cross-model review; systematic debugging; and verification before completion. Gates are proportional to risk. Superpowers (MIT) supplies patterns only. The full text is in [docs/adoption-map.md](adoption-map.md), entries 35 to 37.

**Reference catalogues (22 Dec 2026, reference only).** awesome-llm-apps and n8n-workflows are recorded as reference-only in [docs/adoption-map.md](adoption-map.md), entries 38 and 39. No code is taken, each template is carded before use, and any metered-API template is re-targeted to subscription seats.

### 5.2 Standing rule: brainstorm first, agree acceptance, work by expertise (Murad, 23 Dec 2026)

Murad, 23 Dec 2026 (07:40 voice call, relayed on issue #14 in comment `7984200215`): stop blind fix-review rounds. This came after 32 review rounds on one phase, each finding one more edge.

**The rule, for every governed phase that is not template work:**
1. **Discuss first.** Claude, Codex and Gemini each read the phase brief, the history and the code. Each answers the same questions independently: root cause, acceptance criteria, stopping rule, gaps and design critique.
2. **Agree a contract.** A synthesiser merges the answers into one draft: the design, numbered acceptance invariants with a regression test each, and an explicit stopping rule. Each seat replies AGREE or gives precise amendments. The agreed contract is recorded where Murad can see it (issue #14 now; the forum and the decision inbox later).
3. **Work to the contract.** A finding outside the contract is classified:
   - **Blocking:** it names all four of the invariant it breaks, the actor and capability within the pilot threat model, the state left on disk, and the wrong outcome, with a failing reproduction.
   - **Follow-up:** everything else. It is logged and carded to Murad.

   A new requirement needs Murad's scope decision.
4. **Split by expertise.**
   - Claude: implementation, integration, wiring.
   - Codex: adversarial and security review, tests, design critique, acceptance criteria.
   - Gemini: research, long-context review, alternatives and prior art.

   **Parts that can safely run in parallel do so.** Nothing waits behind one blocked part.
5. **Cross-review, never author-only.** A seat never reviews its own work. The reviewer applies the agreed stopping rule, another seat cross-checks the review, and the seats exchange feedback.
6. **Systematic debugging.** A failure is reproduced, isolated and evidenced before it is fixed. The fix comes with a regression test that fails without it. There is no guess-and-patch retrying.
7. **Verification before completion.** A part is done only when its checks pass. Those are the project's own configured check commands, not a narrower local substitute. The evidence is recorded with exact counts.
8. **Keep moving.** The discussion does not stop the project. A blocked part is logged with evidence while other parts continue. Murad gets one plain-English decision card, and only for a genuine decision. Gates stay proportional: full gates for money, client-facing, production, secrets and client data, and light, fast gates for internal work. Speed is a product requirement.

**First use.** `PROJECTOS-LOOP-CORRECTION-PATH1A`, 23 Dec 2026: an 11-invariant contract. Codex and Gemini replied AGREE, and three gaps the seats found were fixed. The agreement is recorded on issue #14 (comment `7984663349`).

**Replacement of the serial loop (Murad, 24 Dec 2026, issue #14 comment `8030989562`).** On Card 69 the team drifted back into the old cycle: the contract was agreed with one seat only, and 13 serial review rounds followed, each ending in a card asking Murad for more rounds. Murad's instruction: "replace the old loop. And then work." The three seats agreed the following on 24 Dec 2026 (Codex AGREE, Gemini AGREE). It is the standing operating rule and tightens steps 2, 3 and 5 above.

1. **One contract post per phase** on issue #14 (the interim board until the forum is built). It holds: scope and non-goals; the threat model and accepted residual risks; the invariants, each with its test or evidence; the frozen candidate identity (fingerprint, base commit and per-file hashes); the complete known-findings list; owners; the stopping rule; the usage budget.
2. **One parallel review.** Codex (security, code, tests) and Gemini (long-context coverage: every invariant has a test that fails without it, and the brief matches the code) review the same frozen candidate at the same time.
3. **One joint triage.** A finding blocks only with all five parts: the agreed invariant or threat breached; the in-scope actor and precondition; the concrete disk or Git state; the wrong outcome; a failing reproduction. Everything else goes to the follow-up register with an owner. The other reviewing seat cross-checks each classification, and the author never classifies findings on its own work. If the reviewing seats disagree, each writes one paragraph and Ronnie decides (Murad if it changes scope). The register is frozen after triage.
4. **One fix batch.** Every blocking finding is fixed together, each with a test that fails first.
5. **One delta verification.** The seat that raised a finding verifies it. It may block only on its own reproduction still failing, or on a regression introduced by the fix itself. Anything else it notices goes to the follow-up register. If that item is safety-critical, the project leader brings Murad a hold card for it; it does not reopen review of the phase.
6. **Two end states.** APPROVED: every invariant's test passes on the project's own check commands on the recorded identity, every blocking finding is verified closed, and none is open. BLOCKED: a blocker remains after the single delta verification. The phase stops, and only Murad's explicit decision authorises more scope or another verification budget. Nobody starts another review cycle silently, and blocked work is never approved.
7. **Identity changes.** A changed fingerprint is recorded with the identified delta and gets proportionate verification of that delta. It does not restart the parallel review.
8. **Roles.** Project leader, implementer and reporter: Claude. Security and code review, adversarial tests: Codex. Long-context coverage, research and cross-check of classification: Gemini. Acceptance, stopping rule and loop-killer: Ronnie (the Shadow CEO function). Interactive gatekeeper on governed runs: ChatGPT, never the reviewer. Merges, closure, protected actions and scope: Murad. Seat agreement never authorises a protected action.
9. **Budget and reporting.** Per phase: one joint session, one parallel review, one delta verification. Reports on issue #14 are done, in flight and blocked, with exact counts and seat usage.

**The binding route for every substantial piece of work (Murad, 24 Dec 2026, issue #14 comment `8031720035`).** It contains the nine points above and adds to them. There is no alternative workflow.

1. **Check and reconcile first.** Before anything else, inspect the repository, branches and worktrees, open and merged pull requests, issue #14, decision cards, records, tests and evidence. Record what is complete, in flight, blocked and remaining. Completed work is not repeated, overwritten, discarded or reviewed again as if new. Conflicts between records are resolved from the underlying evidence, and remaining uncertainty is stated plainly.
2. **Discussion first.** Before substantive coding or review, the seats record the objective, scope, non-goals, threat model, accepted residual risks, invariants, evidence required, owners, dependencies and stopping rule.
3. **One accountable lead.** The project leader owns the plan, integration and final result. The discussion is timeboxed: one round of answers and one confirmation. If the seats still differ, the leader decides, records the dissent, and work starts. Unanimity is not required.
4. **Parallel by expertise, critic during the work.** One lead coordinates seats that share findings directly and check each other while the work is happening. For code, the critic reads the work in progress; review is not a separate serial stage afterwards.
5. **Structured execution.** A durable task graph ([docs/team/task-graph.md](team/task-graph.md)) with a specification, dependencies, owner and status per task; an isolated worktree per writer; read-only reviewers; issue #14 as the coordinator inbox; decision gates; one owner integrating and testing. Subscription seats only.
6. **One structured feedback route.** Every finding is recorded once in [docs/team/findings-register.md](team/findings-register.md) with severity, the invariant or contract rule it breaks, evidence or reproduction, impact, owner, proposed fix and status. A reviewer returns its complete list in one pass against a frozen snapshot. Anything outside the agreed contract is a logged follow-up unless it breaks an agreed invariant with a concrete reproduction.
7. **Automatic loop breaker.** After two failed review cycles on the same piece of work, coding stops. The seats identify the root cause together and choose one route: cut scope, accept a documented residual risk, change the design, or bring Murad one genuine owner decision. There is no third blind round.
8. **Measure the cost of disagreement.** Each report carries elapsed time, review cycles, subscription usage and time spent waiting for Murad. Rising numbers are a process failure, and the process is corrected.
9. **Protect Murad's time.** He is brought only genuine owner decisions, blockers, merge cards and material progress. Money, protected actions, external sends and merges stay held for his approval.

No substantial work starts until the state is reconciled and the contract is recorded. No review starts without the structured route. No disagreement is settled by another open-ended round. An exception is recorded as a proposed amendment with its reason; a protected exception still needs Murad's decision.

**Second use.** Card 69 stage 1 (sectioned independent review) and the demo path, 24 Dec 2026. The contract, the seat replies and the frozen follow-up register are on issue #14.

**The forum.** No forum code is needed to operate this. Issue #14 carries the contract post, the seat replies, the register, the delta verdicts and the decision cards until `docs/forum-design.md` is built.

**Relation to §5.1.** §5.1 is the product feature: the seats plan a client project together. §5.2 is how the team builds ProjectOS today, by hand. This is the `TEAM-BUILD-DESIGN` flow in practice, in use from 23 Dec 2026 rather than waiting for that phase. It becomes part of that phase's brainstorm room and spec card (adoption map entry 36). The Shadow CEO addition (issue #14, comment `7984267195`) will enforce this rule across projects. It is designed after the demo, together with the hybrid chief of staff.

## 6. Decision inbox (Murad's spec, 21 Dec 2026)

Simple language, easy to read, user-friendly. Only actions: **Approve / Not approve / Give feedback** (voice or text).
Each card, plain English, no jargon: **What** (one sentence), **Why** (one sentence), **Cost/risk/reversible** (one line), **the exact thing being approved, shown in full**.
Rules: money always separate cards, never bundled; irreversible flagged in plain red words "This cannot be undone"; daily batch sorted money → client-facing → internal, ~5 minutes, or "Nothing needs you today"; silence/expiry = nothing happens; approval binds to the exact payload shown (changed payload voids the card); plain-English validator blocks jargon cards before they reach the owner; feedback returns to the employee as its next governed task; phone-first UI (designed to become the AI-phone inbox).
Design: `docs/decision-inbox-design.md` (PR #7, merged). Defaults awaiting Murad's ruling (batch 18:00, £500 second-confirmation, 24h client-card expiry) don't block build Phase 1.

## 7. Operating loops — how the company actually runs

These five loops are the Business domain in practice. Same pattern throughout: template-or-approval for every outbound message, money always protected, evidence for every action, Murad at the gates — not in the middle.

### 7.1 New-client intake (Murad's scenario, 21 Dec)
1. **Client reaches out** (WhatsApp/email): template acknowledgement instantly (approved once, no card needed). Structured discovery follows — one or two questions at a time, not a 40-question form: what are you building, who uses it, what does success look like, deadline, budget range. Answers filed to the client record. Price promises/timelines are never answered by the employee — they become cards.
2. **Confidence gate:** the system never "feels 100% confident" on its own say-so. It writes a plain-English spec — pages/features in scope, explicitly out of scope — and **the client confirms or corrects it. That sign-off is the confidence. No client sign-off, no build.** Anti-hallucination gate at the front door, matching validators at the back.
3. **End-to-end plan:** from the signed spec, a full phase plan (phases, acceptance tests, evidence requirements, builder/reviewer seats). One card to Murad: plan, price, timeline. Nothing client-facing goes out before his approve — especially money.
4. **Enablements from standard stack:** database, frontend, hosting, Android/iOS chosen from Murad's **standard-stack defaults recorded as governed config** (e.g. Postgres/Supabase, usual frontend/hosting, Android-first with iOS from the same codebase where it fits). The system picks the standard unless the spec forces a deviation. Any deviation — new paid service, new platform, app-store accounts, anything costing money or locking in — is a card. App-store submissions, hosting spend, domain purchases: money and identity, always Murad's.
   *Open item: Murad to confirm the actual standard-stack defaults; until then the employee proposes per project and every choice is a card.*
5. "Without me" = without Murad in the loop, not without him in control. Three gates: spec sign-off (client's), plan-and-price (Murad's), spend (Murad's). Everything between runs itself.

### 7.2 Running-system incidents (PolyGo/Tom scenario, 21 Dec)
1. **Report lands** with the project's employee (PolyGo API — where Tom's Grok connects — or email; same inbox). Template acknowledgement with reference, instantly.
2. **Triage against rules:** known issue/known fix, data problem, bug, or feature request dressed as a bug. Checks logs and the records mentioned; known patterns follow the runbook.
3. **Reproduce before fix**, in isolation, evidence captured. Can't reproduce → specific questions back to the reporter (card if beyond template). No guessing at fixes.
4. **Fix as a governed phase:** builder seat in its worktree, validators, local CI, gatekeeper review. Inside granted autonomy (small, reversible, no money, no client data touched) → deploys under the rules; template resolution message with what changed; evidence filed.
5. **Escalation cards only when a line is crossed:** payments/fees touched, production deploy beyond granted scope, commercial question, repeat failure (same issue third time — card names the pattern). Everything else appears in the daily batch: "PolyGo: 1 issue, fixed and deployed, evidence filed."
   Contrast with today: Tom emails → sits in Murad's inbox → Murad reads, replies, fixes, replies. The loop removes him from the middle.

### 7.3 Constant monitoring of every project (Murad, 21 Dec)
Applies to OPSoft, PolyGo, JD Testing, FirmFlow, SportsLocal and every future project built/run by the system. Seed already exists: the watchdog.
- **Per-project vital signs:** joining/building a project registers what "healthy" means — up, orders flowing, database growth normal, tickets printing, messages answered. Checks run minutes apart (critical) to hourly (rest). JD Testing's current alerts (CRITICAL infra_db_size, ERRORs, possible £0.22 referral shortfall, firing 20–21 Dec into an inbox) are the live example of monitoring without an acting system.
- **Three layers:** (1) uptime/errors — responds, error rates normal, no crash loops; (2) **business signals** — OPSoft orders/hour look like a normal day, PolyGo contracts actually sending, JD Testing reminders went out (a system can be "up" and still broken: the till that accepts orders but doesn't print tickets); (3) **synthetic end-to-end checks** — the system periodically does what a user does (test order, test message, booking flow) and verifies the whole chain.
- **Response ladder:** known pattern + known fix → act and log. Unknown/risky → gather evidence first (logs, recent changes/deploys), then a card with diagnosis done. Repeat failures escalate as pattern cards. **Silence is a signal:** checks stopping reporting is itself an alert — a dead monitor looks exactly like a healthy system.
- **Murad's view:** one portfolio screen, every project green/amber/red with the one line that matters; daily batch summarises; only red arrives immediately, with evidence attached.

### 7.4 Marketing for RBT Systems (Murad, 21 Dec)
A marketing employee per product, under the same governance.
- **Does well:** content (AI Engineering page is the live prototype — daily posts, reels, comment drafts for approval); case studies from real work (OPSoft till fix, PolyGo feature shipped → drafted story); lead research (takeaways for OPSoft, venues/promoters for PolyGo, clubs for SportsLocal — list built, enriched, scored); follow-ups so no enquiry goes cold; plain-number weekly reporting.
- **Outreach guardrails:** cold outreach at scale burns Murad's name, domains and numbers (spam complaints, blacklisting, WhatsApp bans). Rule: system drafts personalised outreach; Murad approves **campaign + list as one card** (exact wording, exact recipients); sends in small batches; stops instantly on complaints/unsubscribes; every reply routes to a human-approved conversation. Warm outreach (past contacts, referrals, content engagers) runs freer under approved templates.
- **Honest limit:** marketing amplifies proof, it doesn't manufacture reputation. The proof is RBT's own operations running through the system and Kakoli/Boithok Khana trading on OPSoft daily (~400 orders/month). The system's job: turn proof into a steady drumbeat, handle every response within minutes. Spend always Murad's.

### 7.5 Marketing agency add-on for signed-up businesses (Murad, 21 Dec — extra revenue)
Businesses that sign up (OPSoft, PolyGo, JD Testing, AI phone) trust RBT with operations and also need customers; most small businesses market badly or overpay an agency. Offer marketing as a paid add-on: "We run your till, we can also run your marketing."
- Same employees/governance pointed at client growth: posts, offers, review replies, campaigns, follow-ups, plain-number reporting. Marginal cost near zero (employee and templates already exist); value to the client real; honest lock-in — operations and customers through one system doesn't churn.
- **Client's name, client's gate:** client approves campaigns through **their own decision inbox** (same plain cards, their phone); per-client spend caps; nothing sends in their name without their tap or their approved template. The inbox is the selling point: "Nothing ever goes out in your name that you haven't seen."
- **Pricing shape:** base subscription + marketing tier on top; performance element only later, once proof exists.
- **First case study:** Dhaka Fusion and Kakoli marketing run by the system, numbers shown to every prospect.
- Sequencing honesty: this is a Phase 4 revenue tier, sold after pilot proof — not a sprint item. Building it before RBT pilot proof exists would sell a promise.

### 7.6 Commercial model — RBT-managed or bring-your-own (Murad, 21 Dec 2026)
Clients get **both** options; it is entirely their choice:
- **(a) RBT-managed:** the client pays RBT Systems **one subscription** for the employees and never sees the model providers. RBT manages model capacity behind the provider broker (§5), with **per-client usage caps** so one busy client cannot eat another's allowance; model cost is costed into the client's price with margin. The client buys employees, not tokens.
- **(b) Bring-your-own:** the client chooses and pays for **their own API subscriptions/keys**, plugged into the broker as **their seats**. Same employees, same governance, same caps and evidence — only who pays the provider changes.
- **How employees link to a client system** (e.g. JD Testing): through the client's own APIs plus the phone device agent (S23+ for JD Testing); the employee connects to the client system, it does not live inside it. The client owner holds money approvals through **their own decision inbox** (§6) — plain cards on their phone.
- **Licensing honesty:** Murad's personal subscription seats are for running RBT itself on the A9G. Client work at scale uses **properly licensed capacity** under either option — RBT-procured under (a), client-procured under (b). The broker is what makes the two options interchangeable without redesign.

### 7.7 Commercial path — done-for-you proof first (Murad, 21 Dec 2026)
Sequence, each rung funding the next:
1. **RBT proof** — ProjectOS runs RBT Systems visibly (inbox, monitoring, incident flow, marketing), Murad only at the gates.
2. **Paid pilots** — 5–10 clients Murad sets up personally (JD Testing first when ready, OPSoft restaurants, PolyGo-style operators). Each pays, each teaches where the system breaks, each renewal is evidence. Clients choose RBT-managed or bring-your-own subscriptions (§7.6).
3. **Productise the repeated parts** — the product is extracted from what repeatedly worked in pilots, not designed for strangers in advance.
4. **AI phone experience** — ProjectOS Phone software/launcher on any Android, distilled from businesses already running on the system.
5. **Dedicated device only if earned** — hardware decision after software proof and funding exist.
Straight-to-product is rejected: it builds onboarding/billing/support for hundreds of strangers before one business renews, with the one-person bottleneck intact and no proof. Done-for-you revenue funds the build without investors.

### 7.8 Fast-track + entry pricing (Murad, 21 Dec 2026)
**Why fast:** Dec 2026 the giants shipped always-on business agents (ChatGPT dots, Claude Duet, Gemini agent) — connected, proactive, approval-gated. They sell a per-employee assistant the owner must set up and supervise; ProjectOS sells governed, done-for-you, trade-specific operations (phone, rules, plain-English money approvals, monitoring, marketing). That window is open now and narrows yearly. Defence is speed to proof + trade depth.
**How fast:** parallel streams, not sequential phases — (A) A9G bootstrap/seat verification/restore, (B) decision inbox Phases 2–4 after PR #9 A9G tests, (C) RBT top-10 rules, (D) monitoring v1, (E) Android shadow skeleton — converging on **Murad's daily decision batch, the critical path**. Cut/defer: no new sprint scope; intake/marketing loops after shadow proof; agency tier after Phase 2; AI-phone software after paid pilots; device last. Milestones: pilot-ready slice in sprint week → RBT shadow (≥90% acceptance gate) → supervised autonomy → first paid pilot on shadow proof. Detail: execution plan §6.1.
**Entry pricing:** **£149–£249/month starter** (one employee, one channel, owner approvals; setup small/waived for first pilots vs case study). Murad's read: JD Testing's owner flinches at £299–£1,499; people want it cheaper. Sell outcomes/responsibility, never AI/models (else compared to £20 seats; sell the job done, compared to hiring staff). Tiers rise with proof and renewals.

### 7.9 UI workstream — one codebase, three shells (Murad, 21 Dec 2026)
Murad wants a really good, user-friendly desktop app, Android app and iOS app. **One codebase, three shells:** Control Center is already Tauri + React; Tauri 2 builds desktop, Android and iOS from the same React UI. One design, one screen set, native apps everywhere, no drift.
**Spec:** home = decision inbox (§6) in plain English — "3 decisions. 1 payment of £240. About 2 minutes.", What / Why / Cost, **Approve / Not approve / Feedback** only; progress view (done / in flight / next / waiting on you per project, green/amber/red); employees view (who, on what, done today, evidence one tap away); kill switch always visible; money separate, never bundled; irreversible in plain red words ("This cannot be undone"); phone-first, big touch targets, offline queueing with hash/expiry checks. Desktop = operations floor; phone = approval remote and AI-phone seed (§1).
**Sequencing:** (1) clickable prototype now (desktop/Android/iOS views, design truth + sales demo); (2) desktop Control Center inbox wired this week after decision inbox Phase 2 store/API; (3) Android shell on an RBT handset after shadow proof; (4) iOS last (Apple signing/TestFlight friction). Building three native UIs before the inbox backend exists is rejected. Detail: execution plan §6.2.

### 7.10 Research Center — idea pipeline with stage gates (Murad, 21 Dec 2026)
Murad: ProjectOS needs its own research center for projects like Quantum AI, Agent-to-Agent identification/passport and Agent-to-Agent contract. Design: research employees run a scored pipeline over a 26-project portfolio (full list in execution plan §6.3) — problem proof → feasibility → prototype → Murad decision card — with at most a few active threads, in spare seat capacity only. **Guardrail: research never dilutes the RBT proof sprint or shadow gate**; breadth is Murad's known bottleneck risk, so the Research Center exists to *sequence* ideas, not multiply them. Nearest-to-core first because they strengthen the governance moat: Agent Passport (agent identity/permissions/security), Agent-to-Agent Contract Exchange (authorised AI-to-AI transactions), AI Compliance Flight Recorder (audit trails/testing/oversight), AI Marketing Autopilot/Super44 (marketing/SEO/GEO/social, feeds §7.5 agency tier). Portfolio also spans Product DNA Passport, Quantum Readiness Scanner, Reality Proof Network, GridFlex Exchange, RepairOS Network, OrbitGuard, WaterLoss Intelligence, Experiment Memory Cloud, Compute Waste Exchange, Material Substitute Engine, Device Vulnerability Command, NatureLedger, PackRule Engine, Zero-Knowledge Eligibility API, Battery Second-Life Intelligence, TrustWallet Integration Hub, DeadStock Rescue, PayFair Intelligence, ForestProof, Building Memory Vault, AccessProof, and AI Recruitment Marketplace (Bangladesh → US; formal addition unconfirmed). Research outputs land as evidence packs + plain-English decision cards (§6); promotion to build is always Murad's tap.
**Operating method — the harness:** decoded from the Boris Cherny (creator of Claude Code) image Murad shared 21 Dec 2026 — seven layers: Plan / Context / Tools and hooks / Permissions / Verification / Feedback / Completion. Plan before edit with checks written first; minimal context per step; deterministic rules as hooks/scripts, not prompts; permissions before running, ask before publishing/sending/spending; verification by real signals with pass/fail/unresolved evidence; feedback written back into durable rules (CLAUDE.md); completion checklist tied to observable evidence, honest partial status. Adopted as the working method for Research Center and all employees — it is the same shape as ProjectOS governed phases, stated as a harness. Pattern adopted, original implementation.

## 8. Layer-by-layer sources (what we take from where)

**Correction (22 Dec 2026):** Hermes Agent and OpenClaw are **ported as code**, not "pattern only": ADR-S1 and ADR-S2 (both amended to ADOPT on 29 Oct 2026), with 82 provenance header blocks in 78 files, listed in `docs/legal/PORTED_FILES.tsv`. See [docs/adoption-map.md](adoption-map.md).

### 8.1 Core governance — ProjectOS itself (built, keep)
Kernel (@projectos/core), agent CLI, validators, phase model, credential broker, usage caps, Tauri Control Center, Rust host service, watchdog. The moat. Nothing external replaces it.

### 8.2 Company layer — Paperclip (MIT)
Take: org-chart model, per-agent budgets, approval gates, heartbeat/scheduled work, goal hierarchy. Build ours: decision inbox (§6), daily batch, portfolio roll-up + monitoring screen (§7.3). Reference design, not the product — identity and governance depth are Murad's.

### 8.3 Channel layer — OpenClaw (MIT)
Ported as code under ADR-S2 (see the section 8 correction above). Take: multi-channel gateway pattern (WhatsApp/Telegram/Slack/email behind one interface), session routing, skills/plugins shape. Build ours: official WhatsApp Business Cloud API primary; Android app as device agent/fallback on a **dedicated number, never a client's main number** (JD Testing S23+ is a later client deployment, not the pilot); email adapter. Hard rule: unofficial WhatsApp automation = ban risk.

### 8.4 Worker fleet — Orca (MIT) + Ruflo patterns (MIT, core only)
Orca: coordinator + parallel workers on subscriptions, git worktree isolation, fleet status. Ruflo (formerly Claude Flow, ~84k★): swarm coordination, shared vector memory, MCP surface. Cautions: solo maintainer, extreme churn, unverified claims — test guardrails, don't trust them; commercial layer around MIT core — core only. Build ours: provider broker (§5) inside governance; every worker action a governed phase with evidence.

### 8.5 Employee runtime — Hermes Agent, Nous Research (MIT, verified 21 Dec)
Self-improving agent harness: persistent memory, self-written skills, messaging gateway, multi-agent spawning, bring-any-model. Ported as code under ADR-S1 (see the section 8 correction above), under ProjectOS governance. Licence: MIT on the port pin `d3e5868` (LICENSE checked 22 Dec 2026). Upstream main added a "Third-Party Credentials and Fork Notice" on 8 Dec 2026 (commit `62e3b827e`): forks need their own Google Cloud OAuth client and must not reuse Nous Research's client ID. Not in the port pin. Caution: self-learned skills pass validators + approval before touching client work; use own credentials.

### 8.6 Employee roles — Agency Agents (MIT) + OpenCompany templates
Agency Agents (~170k+★, 232+ role definitions, 16 departments): role catalogue as starting templates, divisions constitution + consistency checks, **Reality Checker** as governed gatekeeper role (§4.3). Hire selectively — instruction files, not processes; token cost real. OpenCompany: `zeenie-ai/OpenCompany` is MIT and usable (role templates); `tinyhumansai/opencompany` is GPL-3.0, ideas only, never code. RBT role packs: PolyGo assistant, OPSoft support, FirmFlow builder, SportsLocal improver, marketing per product (§7.4–7.5), intake/discovery (§7.1), incident/monitoring (§7.2–7.3).

### 8.7 Engineering skills — ECC (MIT, formerly Everything Claude Code)
~319k★, 72 agents, ~328 skills, hooks, rules, AgentShield scanner. Take selectively: planner/architect/reviewer/build-fixer skills, hook patterns, config scanning as a validator. Official channels only (mirrors may carry malware); full install bloats context.

### 8.8 Memory — Hindsight pattern (MIT)
Per-tenant employee memory (clients, rules, past decisions) inside ProjectOS state. D4 isolation before client #2.

### 8.9 UX standard — Muse/Ronnie patterns (not code)
Proactive triage, one decision at a time, approval cards with exact content, memory discipline, scheduled checks, honest-gap reporting. The standard for inbox and daily batch.

### 8.10 Local models — deferred; Grok — nothing
No Ollama yet (Murad, 21 Dec); broker slot reserved. Odysseus (AGPL) ideas only, never code. Grok is Tom's, via PolyGo API; no slot, no dependency.

## 9. Decisions locked 21 Dec 2026
- AI phone is the ultimate product; software before hardware (§1).
- Subscription seats only; metered API retired to disabled fallback (§4–5).
- No local models yet (§8.10).
- CI runs locally on the A9G, not GitHub Actions (§4.3).
- Decision inbox spec (§6); plain English enforced.
- Multi-model routing in the provider broker (§5).
- Step-zero answers: FirmFlow = accounting software in build; SportsLocal = built sports-management app needing significant improvement (repo name CricLocal); OPSoft fully built on the A9G (`opsoft-ios-lab` is not canonical; tenant rebind is a gated action); Grok = Tom's via PolyGo API; all projects in GitHub, A9G Drive linked (terabytes).
- Sprint Days 1–3 merged on Day 1: PR #5 (README truth + registry), PR #6 (provider broker + local CI design), PR #7 (decision inbox design).
- **Commercial model (Murad, 21 Dec 2026):** clients choose RBT-managed (one subscription to RBT, brokered capacity, per-client caps) **or** bring-your-own API subscriptions/keys as their broker seats (§7.6). Entirely the client's choice.
- **Commercial path (Murad, 21 Dec 2026):** done-for-you proof first — RBT proof → paid pilots (5–10 personally set up) → productise repeated parts → AI phone experience → dedicated device only if earned (§7.7). Each rung funds the next.
- **Fast-track (Murad, 21 Dec 2026):** giants' always-on agents (dots/Duet/Gemini) make the governed done-for-you window time-limited; parallel streams A–E, daily decision batch as critical path, cut/defer list enforced, first paid pilot triggered by shadow proof (§7.8, execution plan §6.1).
- **Entry pricing (Murad, 21 Dec 2026):** £149–£249/month starter; sell outcomes/responsibility not AI; tiers rise with proof (§7.8).
- **UI workstream (Murad, 21 Dec 2026):** really good user-friendly desktop + Android + iOS apps, one Tauri 2/React codebase, three shells; home = plain-English decision inbox, progress and employees views, kill switch, money separate, offline queue. Sequencing: clickable prototype now → desktop inbox wired this week after inbox Phase 2 store/API → Android shell after shadow proof → iOS last (§7.9, execution plan §6.2).
- **Research Center (Murad, 21 Dec 2026):** ProjectOS gets its own research center running a scored, stage-gated pipeline over a 26-project portfolio (Quantum AI, Agent Passport, Agent-to-Agent Contract Exchange, AI Compliance Flight Recorder, AI Marketing Autopilot/Super44 nearest-to-core; full list execution plan §6.3). Max a few active threads, spare capacity only, never diluting RBT proof sprint; promotion to build via Murad decision card. Operating method = the 7-layer harness (Plan/Context/Tools+hooks/Permissions/Verification/Feedback/Completion, decoded from Boris Cherny image Murad shared), aligned with governed phases (§7.10).
- **JD Testing skipped as pilot (Murad, 21 Dec 2026):** it runs on its own built-in AI for now. Test project = RBT Systems itself. JD Testing stays in portfolio/monitoring scope and as a future client; its S23+ phone is a later client deployment, and the AI-phone path proves on RBT first.

## 10. Licence summary
MIT (Paperclip, OpenClaw, Orca, Ruflo core, Hermes, Agency Agents, ECC, Hindsight): use code/patterns, modify, sell closed, keep notices. AGPL (Odysseus): ideas only. OpenCompany: `zeenie-ai/OpenCompany` MIT, usable; `tinyhumansai/opencompany` GPL-3.0, ideas only, never code. Agent Reach: `Panniantong/Agent-Reach`, MIT per GitHub API, identity to be confirmed by Murad. Atlas: Apache-2.0 per the repo's LICENSE, decode only, nothing adopted. Hermes: MIT, plus the upstream fork notice in section 8.5. Full map: [docs/adoption-map.md](adoption-map.md).

## Decision 21 Dec 2026: pilot is RBT Systems, not JD Testing
Murad: "Skip JD testing for now because JD testing has got its built-in AI there so for now I'm using that built-in AI to use that system. So the test project will be my own company RBT system."
JD Testing runs on its built-in AI for now; ProjectOS proves itself running RBT Systems (PolyGo, OPSoft, FirmFlow, SportsLocal) on the A9G. JD Testing stays in portfolio/monitoring scope and as a later client; AI-phone path proves on RBT first.
