# ProjectOS — Execution Plan
### AI employees that run companies, with humans holding money and exceptions
*Prepared 21 December 2026; full plan update same day (architecture, scope, operating loops, marketing). Honest version — no sugarcoating.*
*Companion: `docs/architecture-blueprint.md` (vision, scope, A9G runtime, broker, inbox, operating loops, sources).*

---

## 1. The vision, restated precisely

ProjectOS is a set of **AI employees** that run a company with minimal human involvement. **Ultimate product: the AI phone** — an Android-powered phone people use day to day and run their whole business from, instead of relying on a device elsewhere (Murad, 21 Dec 2026). Path: JD Testing S23+ prototype → ProjectOS Phone software/launcher on any Android → dedicated device only after software proof. Software first; hardware is where margins and years go to die.

Two pilots:
1. **JD Testing (client pilot).** Client communication, rescheduling and routine operations automatic under company rules. Owner involved **only in money matters and approvals**. Runs from a **Samsung Galaxy S23+** — WhatsApp/texting on the phone, custom Android app controls it, JD Testing APIs link to the employees. This is the AI phone in prototype.
2. **RBT Systems (own-company pilot).** Whole tech company run by ProjectOS: acquiring projects, running projects, health checks/monitoring, maintenance, marketing across PolyGo, JD Testing, FirmFlow, SportsLocal, OPSoft and future projects. Runs on the **A9G computer**, the operations floor.

Murad's V4 sketch (four domains — Personal, Develop, Business, Phone) is the target architecture; this plan builds the Business + Develop pilot slice first, Phone as destination. Full detail in the blueprint.

## 2. Project scope

**In scope:** governance core (built); company layer (org chart, budgets, decision inbox, daily batch, portfolio/monitoring view); worker fleet on subscription seats via provider broker with multi-model routing; channels (email, WhatsApp Business Cloud API, S23+ device agent on dedicated number); five operating loops — new-client intake, running-system incidents, constant monitoring, RBT marketing, marketing agency add-on for signed-up businesses; local CI on the A9G; phone-first decision inbox.

**Out of scope (explicit):** full autonomy or auto-approved money/price/contracts/irreversible actions (never); Ollama/local models (deferred, broker slot kept); metered API working path (disabled fallback only); Grok inside ProjectOS (Tom's, via PolyGo API); dedicated phone hardware before software proof; self-serve SaaS before done-for-you proof; client #2 data on the A9G before D4 isolation; unapproved cold outreach at scale.

**Per phase:** §5. Sprint scope: §6 — honest about what fits the week.

## 3. The honest truth (read this before building anything)

### 3.1 "Autonomously" is the word that breaks it
AI employees can run the routine ~80%. They cannot run a company autonomously with today's models — anyone's. Failure mode is confident wrong action against a real client at 2am. Every serious platform still ships approval gates; that is scar tissue, not cowardice. **The version that works:** employees execute; a human holds money, exceptions, irreversible. Sell the governance, not the autonomy. The anti-hallucination structure (blueprint §4): one project/one folder/git truth, seats get slices, validators + local CI + Reality Checker + independent gatekeeper check everything, client sign-off gates intake, Murad approves protected actions. Models propose, evidence decides, Murad approves.

### 3.2 The phone is a single point of failure
WhatsApp ban risk (unofficial automation; never the client's main number), hardware risk, one-device throughput ceiling. Mitigation before pilot: official WhatsApp Business Cloud API primary where viable; phone as fallback/human-feel channel; dedicated number; written ban-recovery plan; spare device imaged.

### 3.3 What is actually built is better than the pitch
Verified from repo (16–21 Dec 2026): V2 merged/closed July 2026; main at plan v1.45; Stage 4 exit proof closed 19 Nov 2026. TypeScript kernel, agent CLI, Tauri 2 Control Center, Rust Windows host (40 crates), ~161–184 validators, watchdog, VS Code extension, credential broker, existing `modelBroker` skeleton and approval machinery. Exit proofs: zero-owner-act closure under delegation, tenant boundary with DB assertions, kill-and-resume, provider swap. Sprint Days 1–3 merged 21 Dec: PR #5 README/registry truth, PR #6 provider broker + local CI design, PR #7 decision inbox design.
Gaps: no company layer yet; Stage 5 business pilot not started; D4 isolation open (workers run as owner's Windows user — procedural, not physical); Control Center Supabase RLS allows every signed-in user read/write all rows; OPSoft tenant rebind gated; Claude Code/Codex CLI headless shapes to verify on the A9G.

### 3.4 The real bottleneck is Murad's approval queue
Fix is batching, not autonomy: decision inbox (plain-English Approve / Not approve / Feedback, money separate, daily batch ~5 min), fixed daily slot, delegation scopes widening as metrics earn it. Measure decisions queued + owner minutes from baseline.

### 3.5 Marketing honesty
Marketing amplifies proof; it doesn't manufacture reputation. Cold outreach at scale burns name/domains/numbers. Campaigns approved as one card, small batches, stop on complaints. The marketing agency tier (§5 Phase 4) is real extra revenue at near-zero marginal cost — after proof, not before.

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
        Channels ────────┘  email · WhatsApp Business API · S23+ device agent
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

### Phase 1 — JD Testing pilot, shadow mode (weeks 3–6)
- [ ] Encode top JD Testing rules (comms templates, rescheduling, escalation) machine-checkable; unencodable = exception path.
- [ ] Android app on S23+: reads WhatsApp/SMS, sends only authorised drafts, logs everything. Dedicated number.
- [ ] WhatsApp Business Cloud API assessed in parallel; migrate primary if viable.
- [ ] Shadow mode: AI drafts, owner approves each; measure acceptance + edit distance. Target ≥90% unedited before auto-send.
- [ ] Monitoring v1 for JD Testing: vital signs + business signals; current CRITICAL/ERROR alerts triaged by the system, not an inbox.
**Exit proof:** 2 consecutive weeks ≥90% draft acceptance, zero unapproved sends, full evidence log.

### Phase 2 — JD Testing, supervised autonomy (weeks 7–10)
- [ ] Auto-send per rule (highest-volume, lowest-risk first), never globally.
- [ ] Exception detector: anger, money, complaints, off-script → human with draft attached.
- [ ] Daily digest: actions, exceptions, money awaiting approval, usage.
- [ ] Ban/failure drill: phone loss + number ban simulated; recovery within one business day.
**Exit proof:** 4 weeks, zero client-harming incidents, owner routine-ops time −70% vs baseline.

### Phase 3 — RBT Systems on the A9G (weeks 8–14, overlapping) — four workstreams
**3a Monitoring (all projects):** per-project vital signs for OPSoft, PolyGo, JD Testing, FirmFlow, SportsLocal; three layers (uptime/errors, business signals, synthetic end-to-end); silence-is-a-signal; known-fix ladder vs evidence+card; portfolio green/amber/red screen; repeat-failure pattern cards. JD Testing alerts and Kakoli till-print failures are the test cases.
**3b Incident loop:** report → template ack → triage vs rules → reproduce with evidence → governed fix phase → deploy within granted autonomy → template resolution; escalation cards for money/prod-beyond-scope/commercial/repeat. PolyGo/Tom is the reference flow.
**3c Intake loop:** template ack → structured discovery → plain-English spec → **client sign-off gate** → end-to-end phase plan → Murad card (plan/price/timeline) → standard-stack enablements, deviations as cards.
**3d Marketing for RBT:** marketing employee per product; content (AI Engineering prototype), case studies from real work, lead research, follow-ups, weekly plain-number reporting; outreach only as approved campaign+list cards, small batches, stop on complaints; warm before cold.
**Cross-cutting:** decision inbox + daily batch live for Murad; maintenance as governed phases (Claude builds, ChatGPT reviews, Murad holds protected); **D4 isolation hard gate — no client #2 data until closed.**
**Exit proof:** one full week RBT routine ops (monitoring, incident triage, intake drafting, marketing drafts, maintenance) run through ProjectOS with Murad touching only the daily batch.

### Phase 4 — Package, sell, marketing agency tier (months 4–6+, only after Phase 2 proof)
- [ ] Done-for-you product: setup + rules encoding + retainer. Not self-serve SaaS.
- [ ] Pricing anchored on owner hours returned + incidents avoided, evidenced from JD Testing.
- [ ] **Marketing agency add-on** for signed-up businesses: base + marketing tier; client approves via their own decision inbox; per-client spend caps; Dhaka Fusion/Kakoli as first case study; performance element only after proof.
- [ ] Case study with client permission; second client only after D4 + incident playbook.
- [ ] ProjectOS Phone software/launcher (inbox, voice, employees on any Android) as the AI-phone product step; dedicated-device decision only with software proof + funding.
**Reality check:** selling is 6–12 months away if the pilot proves out. Anyone promising faster is selling the pitch.

## 6. Seven-day sprint — 21 to 28 December 2026 (status updated 21 Dec)

**Honest scope:** one week finishes a pilot-ready vertical slice, not the vision. Murad pulls work forward; Days 1–3 designs merged on Day 1. What fits the week: foundations, inbox build start, JD Testing rules, Android skeleton, shadow loop, monitoring v1 for one project. What does **not** fit: supervised autonomy, full monitoring across five projects, intake/marketing loops live, marketing agency tier, AI-phone software. Those are Phases 1–4; pretending otherwise breaks by Thursday.

| Day | Focus | Done when | Status |
|---|---|---|---|
| Mon 21 Dec | Truth pass, registry, broker + local CI design, decision inbox design, full plan update | PRs merged | **Done: PR #5, #6, #7 merged; this update PR open** |
| Tue 22 Dec | Local CI runner + hooks; verify seat CLI shapes on A9G; RLS decision | Green local CI evidence on main | Next |
| Wed 23 Dec | Decision inbox build (card core → store/CLI → internal producers) | Murad clears real cards from one screen | Design merged |
| Thu 24 Dec | JD Testing top-10 rules + escalation triggers; dedicated-number plan | Rules reviewed by Murad | — |
| Fri 25 Dec | Android app skeleton S23+ (shadow: read, draft, log) | Draft in inbox from real test message | — |
| Sat 26 Dec | Shadow loop end-to-end + metrics; monitoring v1 vital signs for JD Testing | One full loop with evidence | — |
| Sun 27 Dec | Hardening: kill-switch test, phone-offline drill, usage digest; go/no-go | Demo runs; decision recorded | — |
| Mon 28 Dec | Buffer only. No new scope. | — | — |

**Sprint rules:** no new scope after Monday (parking lot instead — intake/marketing/agency designs live in blueprint §7, build later); Murad's daily decision batch is the critical path; Christmas week front-loads decisions, back-loads build; every day ends with evidence.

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
1. Merge this full-plan update PR (Murad's call).
2. Local CI runner + seat CLI verification on the A9G (sprint Tue).
3. Decision inbox build Phase 1 (card core).
4. JD Testing top-10 rules; dedicated-number agreement with client; Cloud API assessment.
5. Murad: standard-stack defaults; inbox defaults ruling (batch time, £500 threshold, expiry); OPSoft tenant rebind through gate.
6. Baseline log starts now: approval/routine-ops minutes daily.
7. A9G backup: scheduled DB dumps + one tested restore before shadow goes live.

---
*Bottom line: AI employees with a human holding money and exceptions, proven on JD Testing and RBT, sold as governance, delivered ultimately as the AI phone. Marketing — RBT's own and the agency tier for clients — amplifies that proof. It does not replace it.*
