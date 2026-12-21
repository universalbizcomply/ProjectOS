# Decision Inbox v1 — Design
### Sprint Day 3 (pulled forward to 21 December 2026) · Design only, no code in this PR

## 1. What this is, in plain English

The decision inbox is the one screen where Murad (or any business owner using
ProjectOS) says **Approve**, **Not approve**, or **Give feedback** — and nothing
else. AI employees do the work; anything that touches a client, moves money, or
cannot be undone stops and becomes a card in this inbox first. The owner clears
the day's cards in one short sitting, about five minutes.

This is Murad's spec from 21 December 2026, taken literally:

- Simple language, easy to read, user-friendly. No jargon on a card, ever.
- Only three actions: **Approve / Not approve / Give feedback** (feedback by
  voice or text).
- Every card shows, in plain English:
  - **What** — one sentence. ("Send this reply to a JD Testing client about
    rescheduling Thursday's test.")
  - **Why** — one sentence. ("Client asked to move; rule 4 says offer the next
    two slots.")
  - **Cost / risk / reversible** — one line. ("Cost: £0. Risk: low. Can be
    undone: yes.")
  - **The exact thing being approved, shown in full** — the actual message
    text, the actual amount, the actual change summary. Never a summary of it.
- **Money items are always separate cards, never bundled** into a batch that
  could be approved in one tap.
- Anything irreversible says so in plain red words: **"This cannot be undone."**
- The daily batch is sorted: **money first, then client-facing, then internal.**

Context this design must fit (all decided 21 December 2026):

- Governance core already exists: phase engine, validators, evidence packs,
  approval machinery, Tauri Control Center, model broker.
- Provider broker (subscription seats only, no metered API) and local CI on
  the A9G were designed and merged today (PR #6). Their failures must surface
  as cards here.
- The ultimate product is the **AI phone**: an Android phone the owner runs
  their business from. JD Testing's Galaxy S23+ is the first prototype. So the
  inbox is **phone-first** from v1, even though v1 ships inside the desktop
  Control Center.

## 2. Design principles

1. **The card is the contract.** Approving a card approves exactly what is
   shown on it — byte for byte. If the underlying thing changes after the card
   was created, the card is void and a new card is issued. No silent edits.
2. **Plain English is enforced, not hoped for.** Card text is generated from
   templates with a banned-jargon list, checked by a validator before the card
   can enter the inbox. A card that fails the plain-English check never
   reaches the owner; it goes back to the employee to rewrite.
3. **Three buttons, no more.** No snooze menus, no settings on the card, no
   "approve all". Money cards cannot be bulk-approved under any setting.
4. **Silence is not approval.** A card that expires does nothing. The safe
   default is always "not done".
5. **Every decision is evidence.** Approve, not-approve, feedback and expiry
   all write to the audit/evidence record with who, when, and the exact card
   content hash.
6. **Feedback is an instruction, not a comment.** Feedback goes back to the
   employee as its next task, and the revised result returns as a new card
   linked to the old one.

## 3. Card data model

A card is a versioned JSON record in ProjectOS state (`.projectops/inbox/`,
one file per card, append-only history — matching how `.projectops/` already
stores phases, evidence and gatekeeper decisions).

```jsonc
{
  "schemaVersion": 1,
  "id": "card_01J...",              // ULID, sortable by creation time
  "tenantId": "rbt",                // D4 isolation: cards never cross tenants
  "project": "jd-testing",          // polygo | jd-testing | opsoft | firmflow | sportslocal | projectos
  "employee": "jd-testing-coordinator",
  "category": "client",             // money | client | internal  (drives batch sort)
  "kind": "send-message",           // see §4 producer kinds
  "what": "Send this reply to a JD Testing client about rescheduling Thursday's test.",
  "why": "Client asked to move; rule 4 says offer the next two slots.",
  "cost": { "amountPence": 0, "display": "£0" },
  "risk": "low",                    // low | medium | high
  "reversible": true,
  "exactPayload": {                 // the exact thing approved, shown in full
    "type": "message",              // message | payment | change | action
    "channel": "whatsapp",
    "recipientDisplay": "JD Testing client (…4417)",
    "body": "Hi …, no problem moving Thursday's test…"
  },
  "payloadHash": "sha256:…",        // hash of exactPayload; approval binds to this
  "sourceRef": {                    // where this came from, for evidence
    "phaseId": "…", "ruleId": "jd-rule-4", "evidenceRefs": ["…"]
  },
  "state": "waiting",               // see §3.1
  "createdAt": "2026-12-21T09:14:00Z",
  "expiresAt": "2026-12-22T09:14:00Z",
  "supersedes": null,               // card id this replaces after feedback
  "decision": null                  // filled on decision, see §3.2
}
```

### 3.1 States

```
waiting ──approve──────► approved ──execute──► done
   │                        │
   │                        └──execute fails──► failed (new card raised)
   ├──not approve──────► rejected
   ├──feedback─────────► returned (employee revises → new card, supersedes this)
   ├──expiry───────────► expired (nothing happens; employee may re-raise)
   └──payload changed──► void (never decidable; new card issued)
```

- Only `waiting` cards are shown as decidable. Decided cards stay readable in
  history forever (audit), never editable.
- `approved` is not `done`: execution is a separate governed step, and its
  result (success or failure) is recorded against the card. A failed execution
  raises a new internal card in plain English ("The reply could not be sent.
  The phone is offline.") — it never retries silently against a client.
- Expiry defaults by category: money 7 days, client 24 hours (a stale reply is
  worse than no reply), internal 7 days. Expiry is shown on the card in plain
  words ("If you do nothing, this will not be sent and will drop off tomorrow
  morning.").

### 3.2 Decision record

```jsonc
"decision": {
  "action": "approve",              // approve | not-approve | feedback
  "by": "murad",
  "at": "2026-12-21T18:02:11Z",
  "feedbackText": null,             // transcript if voice, verbatim if text
  "feedbackAudioRef": null,         // evidence ref to the voice note, if any
  "payloadHashApproved": "sha256:…" // must equal card payloadHash, checked at execute
}
```

The executor refuses to run if `payloadHashApproved` does not match the
payload it is about to execute. This is the mechanical guarantee behind
"approve exactly what you saw".

### 3.3 Money cards

- `category: "money"` cards are always individual, always first in the batch,
  and the UI offers no bulk action that includes them.
- Amount is shown in pounds and pence, large, with who gets paid and why, and
  the running total of money approved today (so a day of small approvals
  cannot quietly become a large one).
- Any money card above a per-tenant threshold (config, default £500) requires
  a second confirmation tap that repeats the amount: "Approve paying £750.00?"
  Still plain English, still one decision — just impossible to fat-finger.
- Enabling the disabled metered-API fallback (provider broker design) is a
  money card with auto-expiry, as already designed there.

### 3.4 Irreversible cards

`reversible: false` renders the red banner **"This cannot be undone."** plus
one plain sentence of consequence ("Once sent, the client will have seen this
price."). Irreversible + money always gets the second confirmation.

## 4. Where cards come from (producers)

Every producer writes cards through one inbox API in core; no producer talks
to the UI directly. Each producer supplies `what/why/cost/risk/reversible/
exactPayload` from templates, and the plain-English validator (§2.2) gates
entry.

| Producer | Kind examples | Category | Notes |
|---|---|---|---|
| Phase engine (protected actions) | `phase-closure`, `deploy`, `db-change` | internal / money | Existing protected actions become cards instead of CLI prompts |
| Client-message drafts (shadow mode) | `send-message` | client | Template-or-approval rule: rule-templated sends log evidence, everything else is a card |
| Money | `payment`, `refund`, `price-promise`, `api-fallback-enable` | money | Always separate; §3.3 |
| Provider broker failures | `seat-logged-out`, `rate-cap`, `terms-change` | internal | Plain English: "Claude Code is signed out on the A9G. Work is paused, nothing is lost. Sign in to continue." |
| Local CI | `ci-failed`, `ci-evidence-missing` | internal | Pass = silence. Fail or missing evidence = card. Missing-evidence card is the `--no-verify` detector from the local CI design |
| Employee exceptions | `exception` | client / internal | Angry client, off-script request, anything not covered by a rule — draft attached where one exists |
| Skill learning (Hermes pattern) | `new-skill` | internal | A self-learned skill never touches client work until approved as a card |
| Routing-rule changes (broker) | `routing-change` | internal | Which model does what is governed config; changes are cards, decisions recorded in evidence |

Deduplication: a producer re-raising the same issue updates nothing silently —
it either finds its existing `waiting` card (same `sourceRef` + payload hash)
and leaves it, or voids it and issues a new one. The owner never sees two
cards for the same decision.

## 5. Daily batch assembly

- One batch per tenant per day, assembled at a configured local time (default
  18:00 Europe/London for RBT) from all `waiting` cards, plus anything that
  arrives later appears immediately below a "New since your batch" divider.
- Sort order, fixed: **money first** (largest amount first within money),
  **then client-facing** (oldest first — clients are waiting), **then
  internal** (oldest first). Irreversible cards are pinned to the top of their
  category with the red banner visible in the list, not only on opening.
- The batch header is one plain line: "7 decisions. 1 payment totalling
  £240.00. About 5 minutes." If there is nothing: "Nothing needs you today."
  That sentence is a feature — it is the product working.
- Urgent exceptions (angry client, money at risk, kill-switch events) bypass
  the batch and notify immediately, as a card, with the same three buttons.
  Urgency is a producer-declared flag with a validator-checked reason; it is
  audited, so employees cannot cry wolf without it showing in metrics.
- Metrics recorded per batch: cards by category, decisions, median time per
  card, feedback rate, expiry rate. These feed the sprint success metrics
  (owner minutes, decisions queued, draft acceptance).

## 6. Feedback loop

1. Owner taps **Give feedback**, speaks or types. Voice is transcribed; the
   audio and transcript are both kept as evidence.
2. Card moves to `returned`. The feedback becomes the employee's next governed
   task, with the original card and payload as context.
3. The employee revises and issues a **new card** with `supersedes` pointing
   at the returned one. The new card shows what changed in one plain line
   ("Changed: now offers Friday morning instead of Thursday.") above the full
   exact payload.
4. Feedback that is a standing instruction ("always offer mornings first")
   is detected as a candidate rule change and raised as its own internal card
   — rules change by approval, never by drift.
5. Rejection (`not-approve`) optionally takes a reason in the same feedback
   box; a rejection with no reason is complete and valid. The employee is
   told the outcome either way, so it does not re-raise the same card.

## 7. Audit and evidence

- Every card, decision, execution result and expiry appends to the existing
  evidence/audit store (`.projectops/evidence/`, audit ledger in the V4
  sketch). Records are append-only; a decided card cannot be edited, only
  superseded.
- The evidence record for an executed card contains: card id, payload hash,
  decision, executor, timestamps, and the execution receipt (message id,
  payment reference, commit SHA — whatever the channel returns).
- "Show me why this was sent" must be answerable in one lookup: message →
  card → rule/phase → approval → receipt. This is the governance product
  claim, made concrete.
- Tenant isolation (D4): cards, batches and evidence are per-tenant in storage
  and in every query. No client #2 data until D4 closes — unchanged hard gate.

## 8. Control Center UI spec (phone-first)

V1 ships in the existing Tauri Control Center (React/Vite), designed
phone-first so the same UI becomes the ProjectOS Phone inbox later:

- **Layout:** single column, one card at a time in batch mode with progress
  ("3 of 7"), list view for history. No sidebars, no tables, no hover-only
  actions. Works at 360px wide without horizontal scroll; desktop simply
  centres the same column.
- **Card anatomy, top to bottom:** category label in plain words ("Payment",
  "Message to a client", "Internal"), What (large), Why, cost/risk line,
  red "This cannot be undone." banner where applicable, the exact payload in
  a clearly bounded box (message text exactly as it will be sent), expiry
  line, then three large buttons: **Approve** (primary), **Not approve**,
  **Give feedback**. Minimum touch target 48px.
- **Feedback:** tapping Give feedback opens one box with a microphone button
  and a text field; Send feedback is the only action. No forms beyond that.
- **Plain English rules for UI copy:** short sentences, no acronyms without
  expansion, amounts always £x.xx, times always local and human ("tomorrow
  morning", with the exact time available). Reading age target: a tired owner
  at 11pm understands every card first time.
- **Accessibility:** WCAG 2.2 AA contrast, full keyboard operation (A =
  approve, N = not approve, F = feedback, with confirmation for money/
  irreversible), screen-reader labels on every control, respects
  reduced-motion and system font scaling, colour never the only signal (the
  irreversible banner is words, not just red).
- **Offline behaviour (phone future, designed now):** cards cache on device;
  decisions made offline queue and sync, but execution still checks payload
  hash and expiry server-side — an approval given offline for a card that has
  since expired or been voided does not execute, and the owner is told plainly.
- **Kill switch:** reachable from the inbox header in under a minute, per
  employee and per channel, as already required by the execution plan. It is
  the one control outside the three buttons, deliberately.

## 9. Exact repo change list

Verified against the repo on 21 December 2026 (main at PR #6 merge,
`c39f25b`). Existing pieces this design builds on, all confirmed present:

- `projectos/approval/approval-queue.cjs` — existing approval queue.
- `projectos/core/src/approval.ts`, `projectos/core/src/approvals/`
  (`toolApproval.ts`, `evidenceReceipt.ts`, `effectKey.ts`, `taint.ts`,
  `instant.ts`), `projectos/core/src/ownerGateReceipt.ts`,
  `projectos/core/src/ownerOnlyActions.ts`, `projectos/core/src/risk.ts`.
- `projectos/agent/src/approvalStore.ts`, `planApproval.ts`,
  `commands/approve.ts` — CLI approval path the inbox replaces for owners.
- `projectos/core/src/phase.ts`, `candidateEvidence.ts` — phase engine and
  evidence the producers hook into.
- `projectos/core/src/modelBroker/`, `projectos/agent/src/modelBroker/` —
  broker failure producers (per provider broker design, PR #6).
- `projectos/control-center/` — Tauri 2 + React/Vite app (`src/`, `src-tauri/`,
  `supabase/`, `test/`), where the inbox UI lands.
- `.projectops/` — versioned JSON state (`evidence/`, `phases/`,
  `gatekeeper-decisions/`), where `.projectops/inbox/` joins.
- `docs/provider-broker-design.md`, `docs/local-ci-design.md` — merged Day 2
  designs whose failure cards this inbox renders.

New / changed files for the build (each a governed phase, §10):

| File | Change |
|---|---|
| `projectos/core/src/inbox/card.ts` | Card types, states, payload hashing, expiry rules |
| `projectos/core/src/inbox/plainEnglish.ts` | Template rendering + banned-jargon validator for card text |
| `projectos/core/src/inbox/batch.ts` | Daily batch assembly and fixed sort (money → client → internal) |
| `projectos/core/src/inbox/index.ts` | Public inbox API producers call; dedupe/void rules |
| `projectos/agent/src/inboxStore.ts` | Append-only card persistence under `.projectops/inbox/`, tenant-scoped |
| `projectos/agent/src/commands/inbox.ts` | CLI parity: list/decide cards (owner fallback, scripting, tests) |
| `projectos/agent/src/approvalStore.ts` | Bridge: existing approval requests emit cards instead of CLI-only prompts |
| `projectos/control-center/src/inbox/` | Phone-first inbox UI (batch view, card, feedback, history, kill switch) |
| `projectos/validators/` | New validator: every protected action has a card; no card bypasses plain-English check |
| `docs/decision-inbox-design.md` | This document |

Explicitly not changed in v1: phase model, evidence format, broker internals,
channel adapters, Supabase schema (RLS risk remains its own tracked decision;
inbox state is local JSON first, consistent with local-first and local CI).

## 10. Build order — small governed phases

Each phase: prompt → implement → local CI validate → evidence pack → owner
review → closure. No phase merges without its acceptance tests (§11) green.

1. **Card core.** Types, hashing, states, plain-English validator, unit tests.
   No UI, no producers. Exit: a card can be created, validated, decided and
   expired in tests, and a jargon card is refused.
2. **Store + CLI.** Append-only persistence, batch assembly/sort, `inbox`
   CLI command. Exit: Murad can clear a seeded day's cards from the terminal.
3. **Producers, internal first.** Local CI failures/missing evidence and
   broker failures emit cards. Exit: a deliberately broken validator and a
   signed-out seat each produce one plain-English card, once, deduped.
4. **Control Center UI.** Phone-first batch/card/feedback/history, kill
   switch. Exit: Murad clears a real day's batch on a 360px-wide window in
   under five minutes, timed.
5. **Client-message producer (shadow mode).** JD Testing drafts become cards;
   approval executes the send with hash check and receipt. Exit: shadow loop
   message → card → approve → sent → evidence, end to end.
6. **Money producer.** Payments/refunds/API-fallback-enable as §3.3 cards,
   second confirmation, daily approved total. Exit: a test payment cannot be
   bulk-approved, fat-fingered, or executed with a changed amount.
7. **Feedback loop + rule-change cards.** Voice/text feedback to employee,
   superseding cards with change line, standing-instruction detection.
   Exit: feedback on a draft returns a revised card linked to the original.

## 11. Acceptance tests

- **Exactness:** approve a message card, mutate the payload before execution →
  executor refuses, card marked void, owner notified in plain English.
- **Money separation:** seed a batch with money + client + internal cards →
  no UI path approves more than one money card per decision; batch header
  total equals sum of money cards.
- **Irreversible:** irreversible card shows "This cannot be undone." in list
  and detail, and requires the second confirmation.
- **Sort:** shuffled seed batch renders money (largest first) → client
  (oldest first) → internal (oldest first), every time.
- **Expiry:** expired client card cannot be approved or executed; nothing was
  sent; expiry is in the evidence record.
- **Plain English:** a card containing banned jargon (e.g. "idempotent",
  "webhook", "payload") is refused at creation and returned to the producer.
- **Feedback:** feedback returns the card, employee revision supersedes it,
  change line present, original card and feedback preserved in history.
- **Dedupe:** producer raises the same failure 10 times → exactly one waiting
  card.
- **Audit lookup:** from an executed send receipt, one query returns card,
  rule, approval and payload hash.
- **Phone-first:** full batch cleared at 360px width, keyboard-only and
  screen-reader passes, touch targets ≥48px.
- **Kill switch:** employee/channel stopped from inbox header in under a
  minute; waiting cards from that employee are held, not executed.
- **Tenant isolation:** tenant A session cannot list, read or decide tenant B
  cards (test exists before any second tenant is onboarded).

## 12. Open questions for Murad (defaults chosen, changeable by card)

1. Batch time: default 18:00 daily. (Sprint spec says daily batch; time is
   his to set.)
2. Money second-confirmation threshold: default £500.
3. Client-card expiry: default 24 hours.
4. Voice feedback transcription: subscription seat vs on-device — decide at
   Phase 7; audio is kept as evidence either way.

None of these block Phase 1.
