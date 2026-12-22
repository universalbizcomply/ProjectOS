# ProjectOS — Execution Plan
### AI employees that run companies, with humans holding money and exceptions
*Prepared 21 December 2026; full plan update + fast-track acceleration same day (Murad: complete as fast as possible). Honest version — no sugarcoating.*
*Companion: `docs/architecture-blueprint.md` (vision, scope, A9G runtime, broker, inbox, operating loops, sources).*

---

## 1. The vision, restated precisely

ProjectOS is a set of **AI employees** that run a company with minimal human involvement. **Ultimate product: the AI phone** — an Android-powered phone people use day to day and run their whole business from, instead of relying on a device elsewhere (Murad, 21 Dec 2026). Path: prove business-from-phone on RBT Systems first → ProjectOS Phone software/launcher on any Android → dedicated device only after software proof. JD Testing's S23+ becomes a later client deployment. Software first; hardware is where margins and years go to die.

**The test project is RBT Systems itself** (Murad's decision, 21 Dec 2026): "Skip JD Testing for now because JD Testing has got its built-in AI there so for now I'm using that built-in AI to use that system. So the test project will be my own company RBT system." JD Testing is **not** the pilot; it runs on its own built-in AI, stays in portfolio/monitoring scope, and returns later as a client deployment (including its Galaxy S23+ phone) once the system is proven on RBT.

**RBT Systems pilot:** whole tech company run by ProjectOS — acquiring projects, running projects, health checks/monitoring, maintenance, marketing across PolyGo, OPSoft, FirmFlow, SportsLocal and future projects. Runs on the **A9G computer**, the operations floor; Murad involved only in money and approvals. Shadow-mode drafting and supervised autonomy are proven here, on his own operations, before any client is touched.

Murad's V4 sketch (four domains — Personal, Develop, Business, Phone) is the target architecture; this plan builds the Business + Develop pilot slice first, Phone as destination. Full detail in the blueprint.

## 2. Project scope

**In scope:** governance core (built); company layer (org chart, budgets, decision inbox, daily batch, portfolio/monitoring view); worker fleet on subscription seats via provider broker with multi-model routing; channels (email, WhatsApp Business Cloud API, Android device agent on dedicated number — RBT first, JD Testing S23+ later); five operating loops — new-client intake, running-system incidents, constant monitoring, RBT marketing, marketing agency add-on for signed-up businesses; local CI on the A9G; phone-first decision inbox.

**Out of scope (explicit):** full autonomy or auto-approved money/price/contracts/irreversible actions (never); Ollama/local models (deferred, broker slot kept); metered API working path (disabled fallback only); Grok inside ProjectOS (Tom's, via PolyGo API); dedicated phone hardware before software proof; self-serve SaaS before done-for-you proof; client #2 data on the A9G before D4 isolation; unapproved cold outreach at scale.

**Per phase:** §5. Sprint scope: §6 — honest about what fits the week.

## 3. The honest truth (read this before building anything)

### 3.1 "Autonomously" is the word that breaks it
AI employees can run the routine ~80%. They cannot run a company autonomously with today's models — anyone's. Failure mode is confident wrong action against a real client at 2am. Every serious platform still ships approval gates; that is scar tissue, not cowardice. **The version that works:** employees execute; a human holds money, exceptions, irreversible. Sell the governance, not the autonomy. The anti-hallucination structure (blueprint §4): one project/one folder/git truth, seats get slices, validators + local CI + Reality Checker + independent gatekeeper check everything, client sign-off gates intake, Murad approves protected actions. Models propose, evidence decides, Murad approves.

### 3.2 The phone is a single point of failure
WhatsApp ban risk (unofficial automation; never a client's main number), hardware risk, one-device throughput ceiling. Mitigation: official WhatsApp Business Cloud API primary where viable; phone as fallback/human-feel channel; dedicated number; written ban-recovery plan; spare device imaged. Proving on RBT first means these risks are taken on Murad's own operations before any client's (JD Testing included).

### 3.3 What is actually built is better than the pitch
Verified from repo (16–21 Dec 2026): V2 merged/closed July 2026; main at plan v1.45; Stage 4 exit proof closed 19 Nov 2026. TypeScript kernel, agent CLI, Tauri 2 Control Center, Rust Windows host (40 crates), ~161–184 validators, watchdog, VS Code extension, credential broker, existing `modelBroker` skeleton and approval machinery. Exit proofs: zero-owner-act closure under delegation, tenant boundary with DB assertions, kill-and-resume, provider swap. Sprint Days 1–3 merged 21 Dec: PR #5 README/registry truth, PR #6 provider broker + local CI design, PR #7 decision inbox design.
Gaps: no company layer yet; Stage 5 business pilot not started; D4 isolation open (workers run as owner's Windows user — procedural, not physical); Control Center Supabase RLS allows every signed-in user read/write all rows; OPSoft tenant rebind gated; Claude Code/Codex CLI headless shapes to verify on the A9G.

### 3.4 The real bottleneck is Murad's approval queue
Fix is batching, not autonomy: decision inbox (plain-English Approve / Not approve / Feedback, money separate, daily batch ~5 min), fixed daily slot, delegation scopes widening as metrics earn it. Measure decisions queued + owner minutes from baseline.

### 3.5 Marketing honesty
Marketing amplifies proof; it doesn't manufacture reputation. Cold outreach at scale burns name/domains/numbers. Campaigns approved as one card, small batches, stop on complaints. The marketing agency tier (§5 Phase 4) is real extra revenue at near-zero marginal cost — after proof, not before.

### 3.6 The competitive window is open now, not forever (Murad, 21 Dec 2026)
December 2026: the giants shipped always-on business agents — OpenAI's ChatGPT dots, Anthropic's Claude Duet, Google's Gemini agent — connected to email/calendar/tools, picking up work unprompted, asking approval before anything that matters. Generic autonomy is arriving. What they still sell is an assistant per employee that the owner must set up, rule-write and supervise; nobody at OpenAI configures a Manchester trade business end to end. **ProjectOS's window is governed, done-for-you, trade-specific autonomy** — his phone, his rules, plain-English money approvals, monitoring, marketing — and it narrows every year their agents improve. Defence: speed to proof + depth in specific trades (restaurants, bookings, testing) where encoded rules/templates beat generic intelligence. Hence the fast-track in §6.1: parallel workstreams, ruthless cuts, first paid pilot as early as proof honestly allows.

## 4. Architecture (summary; blueprint is authoritative)

```
        Murad ── decision inbox (Approve / Not approve / Feedback)
                         │  money · exceptions · irreversible
        Company layer ───┤  org chart · budgets · daily batch · portfolio
        Governance core ─┤  phases · validators · evidence · approvals · kill switch
        AI employees ────┤  per project + intake · incident · monitoring · marketing
        Provider broker ─┤  multi-model routing, subscription seats only
                         │  Claude Code builds · ChatGPT/Codex gatekeeps · Gemini researches
        A9G runtime ─────┤  Rust host conductor, headless seats, git worktrees, local CI
        Channels ────────┘  email · WhatsApp Business API · Android device agent
   One project · one folder · git source of truth · evidence for every action
```

**Non-negotiable rules**
1. Every outbound client message: approved template/rule with logged evidence, or human-approved before send. No third category.
2. Money, refunds, price promises, contract terms: always protected.
3. Every AI action writes evidence (input, rule, output, seat/model, cost/usage). Not logged = didn't happen.
4. Usage caps per employee/seat, enforced pre-dispatch; queue/reroute at caps.
5. Kill switch per employee and channel, reachable in under a minute.
6. No client sign-off on spec = no build (intake). Reproduce before fix (incidents). Silence from monitors = alert.

## 5. Execution plan by phase

### Phase 0 — Foundations (weeks 1–2; sprint front-loads this)
- [x] Step-zero answered 21 Dec: FirmFlow accounting software in build; SportsLocal built, needs significant improvement; OPSoft fully built on A9G; Grok = Tom's via PolyGo API.
- [x] README truth pass + project registry (PR #5 merged 21 Dec).
- [x] Provider broker (subscription seats, multi-model routing) + local CI design (PR #6 merged). CI is **local on the A9G**, not GitHub Actions (Murad's decision).
- [x] Decision inbox v1 design (PR #7 merged).
- [ ] Build: local CI runner + hooks; broker seat transports (verify Claude Code/Codex CLI headless flags/auth on the A9G first); decision inbox build Phases 1–7 per design.
- [ ] Baseline metrics: Murad approval/routine-ops minutes, decisions queued.
- [ ] Close or formally accept Supabase RLS risk before client data touches Control Center.
- [ ] OPSoft tenant-registry rebind via gated action (Murad applies through the gate).
- [ ] A9G backup gaps: unpushed-work discipline, scheduled DB dumps to Drive, one tested restore (GitHub + Drive already cover layers 1–2).
- [ ] Murad confirms standard-stack defaults for intake enablements (DB/frontend/hosting/Android/iOS); until then every stack choice is a card.
**Exit proof:** designs merged (done), local CI green with evidence, inbox v1 clearing real cards, baselines recorded, RLS decision documented.

### Phase 1 — RBT Systems pilot, shadow mode (weeks 3–6)
Test project = RBT itself (Murad, 21 Dec 2026). JD Testing skipped for now — its built-in AI runs it; monitored only.
- [ ] Encode top RBT rules machine-checkable: PolyGo/Tom comms + incident triage, OPSoft support replies, project-admin templates, escalation triggers; unencodable = exception path to Murad.
- [ ] Android device agent on an RBT handset (dedicated number): reads WhatsApp/SMS, sends only authorised drafts, logs everything — AI-phone prototype on RBT first.
- [ ] WhatsApp Business Cloud API assessed in parallel; migrate primary if viable.
- [ ] Shadow mode: AI drafts every reply/action, Murad approves each via inbox; measure acceptance + edit distance. Target ≥90% unedited before auto-send.
- [ ] Monitoring v1: vital signs + business signals for PolyGo/OPSoft/FirmFlow/SportsLocal (+ JD Testing alerts triaged, since its CRITICAL/ERROR reminders are the live test case — monitoring scope only, not pilot).
**Exit proof:** 2 consecutive weeks ≥90% draft acceptance, zero unapproved sends/actions, full evidence log.

### Phase 2 — RBT Systems, supervised autonomy (weeks 7–10)
- [ ] Auto-send/auto-act per rule (highest-volume, lowest-risk first), never globally.
- [ ] Exception detector: anger, money, complaints, off-script → Murad with draft attached.
- [ ] Daily digest: actions, exceptions, money awaiting approval, usage.
- [ ] Ban/failure drill: phone loss + number ban simulated on the RBT handset; recovery within one business day.
**Exit proof:** 4 weeks, zero harming incidents, Murad routine-ops time −70% vs baseline.

### Phase 3 — RBT full operations on the A9G (weeks 8–14, overlapping) — four workstreams
**3a Monitoring (all projects):** per-project vital signs for OPSoft, PolyGo, JD Testing, FirmFlow, SportsLocal; three layers (uptime/errors, business signals, synthetic end-to-end); silence-is-a-signal; known-fix ladder vs evidence+card; portfolio green/amber/red screen; repeat-failure pattern cards. JD Testing alerts and Kakoli till-print failures are the test cases.
**3b Incident loop:** report → template ack → triage vs rules → reproduce with evidence → governed fix phase → deploy within granted autonomy → template resolution; escalation cards for money/prod-beyond-scope/commercial/repeat. PolyGo/Tom is the reference flow.
**3c Intake loop:** template ack → structured discovery → plain-English spec → **client sign-off gate** → end-to-end phase plan → Murad card (plan/price/timeline) → standard-stack enablements, deviations as cards.
**3d Marketing for RBT:** marketing employee per product; content (AI Engineering prototype), case studies from real work, lead research, follow-ups, weekly plain-number reporting; outreach only as approved campaign+list cards, small batches, stop on complaints; warm before cold.
**Cross-cutting:** decision inbox + daily batch live for Murad; maintenance as governed phases (Claude builds, ChatGPT reviews, Murad holds protected); **D4 isolation hard gate — no client #2 data until closed.**
**Exit proof:** one full week RBT routine ops (monitoring, incident triage, intake drafting, marketing drafts, maintenance) run through ProjectOS with Murad touching only the daily batch.

### Phase 4 — Package, sell, marketing agency tier (months 4–6+, only after Phase 2 proof)
- [ ] **Commercial path — done-for-you proof first (Murad, 21 Dec 2026):** RBT proof → paid pilots (5–10 clients Murad sets up personally; JD Testing first when ready, OPSoft restaurants, PolyGo-style operators) → productise the repeated parts → AI phone experience → dedicated device only if earned. Each rung funds the next; no self-serve product build before proof and renewals exist. The product is extracted from what repeatedly worked in pilots, not guessed in advance.
- [ ] Done-for-you product: setup + rules encoding + retainer. Not self-serve SaaS.
- [ ] **Entry pricing (Murad, 21 Dec 2026): £149–£249/month starter** — one employee, one channel, owner approvals; setup fee small or waived for first pilots in exchange for case study/testimonial. Murad's market read: JD Testing's owner would flinch at £299–£1,499; people want the same solution cheaper. Sell **outcomes and responsibility** ("your bookings and client messages handled; you approve money on your phone"), never AI/models — mention models and the comparison is £20 seats; sell the job done and the comparison is hiring staff. Tiers rise with proof: monitoring, more employees/channels, marketing tier; £499+ is earned by renewals and evidence, not asked for up front. Pricing anchored on owner hours returned + incidents avoided, evidenced from the RBT pilot.
- [ ] **Marketing agency add-on** for signed-up businesses: base + marketing tier; client approves via their own decision inbox; per-client spend caps; Dhaka Fusion/Kakoli as first case study; performance element only after proof.
- [ ] **Commercial model — client chooses (Murad, 21 Dec 2026):** (a) **RBT-managed** — one subscription to RBT, model capacity brokered behind the provider broker with per-client caps, client never sees providers; or (b) **bring-your-own** — client picks and pays their own API subscriptions/keys, plugged into the broker as their seats. Employees link via client APIs + phone device agent; client owner approves money via their own decision inbox. Murad's personal seats run RBT only; client scale uses properly licensed capacity either way (blueprint §7.6).
- [ ] JD Testing onboarded as client deployment (incl. S23+ phone) once RBT proof exists; case study with permission; further clients only after D4 + incident playbook.
- [ ] ProjectOS Phone software/launcher (inbox, voice, employees on any Android) as the AI-phone product step; dedicated-device decision only with software proof + funding.
**Reality check:** selling is 6–12 months away if the pilot proves out. Anyone promising faster is selling the pitch.

### Planned design phases (22 Dec 2026, after the demo run; full map in docs/adoption-map.md)
- [ ] **CONNECT-DESIGN — connector catalogue (Murad, 22 Dec 2026, issue #14 comment 7952865417).** Design doc, registry schema, phased build order (first wave to confirm: Gmail, Calendar, Drive, GitHub, Stripe), per-wave acceptance tests. Card Murad before build and before merge.
- [ ] **FORUM-DESIGN — discussion forum (Murad, 22 Dec 2026, issue #14 comment 7953108632).** Threads and replies for Murad and AI employees; proposals promote to decision-inbox cards; never authorises protected actions. Design doc and phased plan. Card Murad before build and before merge.

## 6. Seven-day sprint — 21 to 28 December 2026 (status updated 21 Dec)

**Honest scope:** one week finishes a pilot-ready vertical slice, not the vision. Murad pulls work forward; Days 1–3 designs merged on Day 1. What fits the week: foundations, inbox build start, RBT top rules, Android skeleton, shadow loop, monitoring v1 for one project. (JD Testing skipped as pilot per Murad 21 Dec — RBT is the test project.) What does **not** fit: supervised autonomy, full monitoring across five projects, intake/marketing loops live, marketing agency tier, AI-phone software. Those are Phases 1–4; pretending otherwise breaks by Thursday.

| Day | Focus | Done when | Status |
|---|---|---|---|
| Mon 21 Dec | Truth pass, registry, broker + local CI design, decision inbox design, full plan update, A9G bootstrap, commercial model/path | PRs merged | **Done: 8 PRs merged (#5–#8, #10–#12 + this fast-track); PR #9 inbox Phase 1 open awaiting A9G tests** |
| Tue 22 Dec | Local CI runner + hooks; verify seat CLI shapes on A9G; RLS decision | Green local CI evidence on main | Next |
| Wed 23 Dec | Decision inbox build (card core → store/CLI → internal producers) | Murad clears real cards from one screen | Design merged |
| Thu 24 Dec | RBT top-10 rules (PolyGo/OPSoft comms, incident triage) + escalation triggers; dedicated-number plan | Rules reviewed by Murad | — |
| Fri 25 Dec | Android app skeleton on RBT handset (shadow: read, draft, log) | Draft in inbox from real test message | — |
| Sat 26 Dec | Shadow loop end-to-end + metrics; monitoring v1 vital signs for one RBT project (+ JD Testing alert triage) | One full loop with evidence | — |
| Sun 27 Dec | Hardening: kill-switch test, phone-offline drill, usage digest; go/no-go | Demo runs; decision recorded | — |
| Mon 28 Dec | Buffer only. No new scope. | — | — |

**Sprint rules:** no new scope after Monday (parking lot instead — intake/marketing/agency designs live in blueprint §7, build later); Murad's daily decision batch is the critical path; Christmas week front-loads decisions, back-loads build; every day ends with evidence.

### 6.1 Fast-track acceleration (Murad, 21 Dec 2026 — "complete as fast as we can")
Evidence for pace: 8 PRs merged on Day 1. Design velocity is proven; the constraint is now A9G verification and Murad's decision batch, not drafting. So workstreams run **in parallel, not sequentially** — each with its own branch/evidence, converging at the daily batch:

| Stream | Work | Converges when |
|---|---|---|
| A. A9G bootstrap | Fresh clone, `npm run validate`, Claude Code/Codex headless seat verification, OPSoft tested restore | Seat flags + restore proof reported |
| B. Decision inbox | PR #9 tests on A9G → merge if green → Phases 2–4 (store+CLI, internal producers, phone-first UI) | Murad clears real cards daily |
| C. RBT top-10 rules | PolyGo/OPSoft comms, incident triage, escalation triggers, machine-checkable | Rules approved in one batch |
| D. Monitoring v1 | Vital signs + business signals, one RBT project first, JD Testing alert triage as live case | Green/amber/red with evidence |
| E. Android skeleton | RBT handset, dedicated number: read, draft, log (shadow only) | Real test message → draft in inbox |

**Critical path = Murad's daily decision batch.** Streams produce cards; nothing waits on a meeting. If the batch slips a day, every stream slips a day — batch first, build second. Defaults still owed (inbox batch time/£500 threshold/expiry, standard-stack) are decided in the first batch, not debated per stream.

**Cut / defer list (protects speed):** no new scope in sprint week (parking lot); intake + marketing loops build only after shadow proof; marketing agency tier after Phase 2; AI-phone software after paid pilots; dedicated device last; local models deferred; self-serve SaaS rejected until renewals exist. Anything not on streams A–E or the cut list needs Murad's explicit card to enter.

**Aggressive but honest milestones:**
1. **Sprint week (21–28 Dec):** pilot-ready slice — A9G verified, inbox clearing real cards, top-10 rules approved, monitoring v1 live for one project, Android shadow draft end-to-end. Not supervised autonomy; not five-project monitoring.
2. **RBT shadow (weeks 3–6):** ≥90% draft acceptance, zero unapproved sends — the proof gate. No client touched before this.
3. **RBT supervised (weeks 7–10):** auto-act per rule, Murad routine-ops −70%. 
4. **First paid pilot:** immediately after shadow proof, at £149–£249/month starter (JD Testing first when ready, else OPSoft restaurant / PolyGo-style operator) — proof money first, price rises with renewals. Selling before shadow proof would burn the trust that is the product; waiting for perfection would waste the window. Shadow proof is the trigger, not a calendar date.

### 6.2 UI workstream — desktop, Android, iOS (Murad, 21 Dec 2026)
Murad wants a really good, user-friendly UI across desktop app, Android app and iOS app. **One codebase, three shells:** the Control Center is already Tauri + React; Tauri 2 builds desktop, Android and iOS from the same React UI — one design, one screen set, no platform drift, no separate Swift/Kotlin teams.

**UI spec:** home = decision inbox in plain English ("3 decisions. 1 payment of £240. About 2 minutes." — What / Why / Cost, then **Approve / Not approve / Feedback** only); progress view (done / in flight / next / waiting on you, per project, green/amber/red); employees view (who is working, on what, what they did today, evidence one tap away); kill switch always visible; money always separate cards, never bundled; irreversible flagged in plain red words ("This cannot be undone"); phone-first design, big touch targets, offline approval queueing with server-side hash/expiry checks. Desktop is the operations floor; phone is the approval remote — and later the AI-phone experience itself.

**Sequencing (prototype now, build in layers — never paint a dashboard with no engine):**
1. **Clickable prototype now** — desktop, Android and iOS views; locks design language before code commits to a shape; Murad judges feel on his phone; doubles as sales demo.
2. **Desktop Control Center inbox this week**, wired to real cards as soon as decision inbox Phase 2 (store + API) exists; desktop first because the Tauri app already exists and the A9G is where the system lives.
3. **Android shell next** — same React UI in Tauri mobile on an RBT handset, after shadow proof shows cards are trustworthy; the AI-phone seed.
4. **iOS last** — same codebase, but Apple signing/TestFlight/review friction; when Murad or a client needs it daily.

### 6.3 Research Center + research portfolio (Murad, 21 Dec 2026)
Murad: "ProjectOS needs its own research center, to work research projects like Quantum AI, Agent to Agent identification/passport project, Agent to Agent contract." The Research Center is ProjectOS's idea pipeline: research employees investigate, score and stage-gate future products so the portfolio grows by evidence, not by enthusiasm. **Honest guardrail:** it is a pipeline, not 26 simultaneous builds. Maximum a few active research threads at once; every project passes scoring + stage gates (problem proof → feasibility → prototype → Murad decision card) before build resources; **nothing here dilutes the RBT proof sprint** — research runs in spare seat capacity and after daily-batch decisions, never ahead of shadow proof.

**Nearest-to-core first** (they strengthen the governance product itself): **Agent Passport** (identity/permissions/security for AI agents), **Agent-to-Agent Contract Exchange** (authorised AI-to-AI commercial transactions), **AI Compliance Flight Recorder** (AI audit trails, testing, oversight), **AI Marketing Autopilot / Super44** (automated marketing, SEO, GEO, social — feeds the agency tier).

**Research portfolio (26, Murad 21 Dec 2026):**
1. AI Marketing Autopilot (Super44) — automated marketing, SEO, GEO and social media.
2. Agent Passport — identity, permissions and security for AI agents.
3. Product DNA Passport — product origin, material and lifecycle traceability.
4. Quantum Readiness Scanner — quantum-era cybersecurity preparation.
5. Reality Proof Network — verification of authentic images, videos and digital evidence.
6. Agent-to-Agent Contract Exchange — authorised AI-to-AI commercial transactions.
7. GridFlex Exchange — electricity optimisation and energy flexibility.
8. RepairOS Network — repair businesses, spare parts, warranties and repair services.
9. OrbitGuard — satellite tracking and collision-risk intelligence.
10. WaterLoss Intelligence — leak detection and water-cost reduction.
11. Experiment Memory Cloud — scientific research and experiment knowledge management.
12. Compute Waste Exchange — marketplace for unused GPU capacity.
13. Material Substitute Engine — engineering material alternatives.
14. AI Compliance Flight Recorder — AI audit trails, testing and oversight.
15. Device Vulnerability Command — cybersecurity monitoring for connected devices.
16. NatureLedger — biodiversity and environmental compliance.
17. PackRule Engine — packaging and recycling compliance.
18. Zero-Knowledge Eligibility API — privacy-preserving identity and eligibility verification.
19. Battery Second-Life Intelligence — battery reuse, refurbishment and recycling.
20. TrustWallet Integration Hub — digital identity wallet integration.
21. DeadStock Rescue — recovering value from unsold inventory.
22. PayFair Intelligence — salary transparency and pay equality.
23. ForestProof — deforestation-free supply-chain verification.
24. Building Memory Vault — permanent digital building safety records.
25. AccessProof — continuous digital accessibility testing.
26. AI Recruitment Marketplace — Uber Eats-style candidate marketplace, starting in Bangladesh, expanding to the US. (Discussed separately; formal addition as #26 unconfirmed — Murad to confirm.)

**Research operating method — the harness (decoded from Boris Cherny / Claude Code image shared by Murad, 21 Dec 2026):** seven layers — **Plan, Context, Tools and hooks, Permissions, Verification, Feedback, Completion**. Work inside a harness, not one long chat: plan mode before any edit (steps with one output and one check each, checks written before the work, plan saved and approved); load only the context each step needs; rules that must hold every time become hooks/scripts, never prompt instructions; permissions checked before running, ask before publishing/sending/spending; every step proves itself with real signals (tests, type checks, screenshots, actual output — pass/fail/unresolved with evidence visible); feedback loops corrections back into durable rules (CLAUDE.md) so the next session does not repeat the mistake; completion checklist written before execution, every item pointing to observable evidence, partial status reported honestly with exact steps left. This aligns directly with ProjectOS governed phases (prompt → implement → local validate → evidence pack → gatekeeper review → Murad approval) and is adopted as the Research Center's — and every employee's — working method. Original creation from the pattern; no copied branding or wording beyond the layer names.

## 7. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| WhatsApp number ban | Client loses channel | Dedicated number; Cloud API primary; recovery drill |
| Confident wrong message/fix | Trust/revenue damage | Template-or-approval; shadow mode; reproduce-before-fix; validators/CI/gatekeeper |
| Hallucinated project understanding | Wrong build | One folder/git truth; seat slices; client spec sign-off; evidence decides |
| Phone hardware failure | Ops stop | Spare imaged device; cloud fallback |
| Murad approval bottleneck | Everything queues | Inbox, daily batch, widening scopes with evidence |
| Tenant cross-access (D4) | Client data breach | Hard gate before client #2 |
| Subscription caps/terms change | Work stalls | Broker queue/reroute/fan-out; seat abstraction; disabled API fallback |
| Cold outreach burns name/domains | Reputation, blacklists, bans | Campaign+list approval card; small batches; stop on complaints; warm first |
| Marketing sold before proof | Promise without evidence | Agency tier gated on Phase 2 proof; restaurants as first case study |
| Monitor dies silently | False green | Silence-is-a-signal; synthetic checks; business signals |
| Scope creep into full autonomy/hardware | Incident, years lost | Sell governance; software before device |
| Giants close the gap (dots/Duet/Gemini agent) | Generic autonomy commoditised | Fast-track §6.1; trade-specific rules; done-for-you proof + renewals before window narrows |
| Price resistance (£20-seat comparison) | No pilots | £149–£249 entry; sell outcomes/responsibility not AI; tiers rise with proof |

## 8. Success metrics
1. Draft acceptance ≥90% before auto-send (per rule).
2. Owner hours/week routine ops −70% by Phase 2 exit.
3. Client-harming incidents: zero; one pauses auto-send for review.
4. Decisions queued + median approval latency; batch ≤ ~5 min/day.
5. Monitoring: mean time to detect, % incidents auto-resolved within autonomy, repeat-failure rate.
6. Intake: spec sign-off rate, plan-card approval rate, time enquiry→signed spec.
7. Marketing: enquiries, follow-up response time, campaign complaint rate (target zero), cost per enquiry; agency tier attach rate + client approval latency (Phase 4).
8. Usage per resolved interaction (subscription counts, not dollars).

## 9. Immediate next actions
1. A9G session (Stream A): fresh clone, validate, seat verification, PR #9 tests, OPSoft restore proof — unblocks Streams B–E.
2. Local CI runner + seat CLI verification on the A9G (sprint Tue).
3. Decision inbox build Phase 1 (card core).
4. RBT top-10 rules; dedicated number for RBT handset; Cloud API assessment. JD Testing: monitoring only for now (built-in AI runs it).
5. Murad: standard-stack defaults; inbox defaults ruling (batch time, £500 threshold, expiry); OPSoft tenant rebind through gate.
6. Baseline log starts now: approval/routine-ops minutes daily.
7. A9G backup: scheduled DB dumps + one tested restore before shadow goes live.

---
*Bottom line: AI employees with a human holding money and exceptions, proven on RBT Systems itself (JD Testing skipped as pilot, Murad 21 Dec 2026 — its built-in AI runs it for now), sold as governance, delivered ultimately as the AI phone. Marketing — RBT's own and the agency tier for clients — amplifies that proof. It does not replace it.*
