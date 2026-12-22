# Connector catalogue — design

**Status:** design only, 22 December 2026. No runtime code, no connector is connected, and nothing is registered.
**Issue:** #14, Murad's instruction of 22 Dec 2026, 13:32 GMT: "Yes please with vast possible library."
**Owner gate:** Murad gets a decision card before any build starts and before this merges.
**Data:** `docs/connector-catalogue.json` (41 entries), schema `projectos/schemas/connector-catalogue.schema.json`.

---

## 1. Goals

1. Show, honestly, which outside products ProjectOS can connect to, and by which route: official MCP server, official API, partner-only, or nothing usable.
2. Let AI employees use those products on Murad's and clients' behalf, under rules Murad can read and switch off.
3. Make every read and write attributable: who (which employee), for whom (which profile), with which permission, and what evidence it left.
4. Keep money and external sends behind a human decision.
5. Extend the connector rules that already exist. Do not build a second connector system.

Not goals: connecting anything now; building a general automation platform; replacing the provider's own permission model; handling payment card data.

---

## 2. What already exists, and how this fits

Every point below was read in the repo at base `3e908276`.

| Piece | What it is today | How the catalogue uses it |
|---|---|---|
| Connector contract | `projectos/core/src/connectorContract.ts`. Defines what a connector must declare and what stops one that has not qualified. Rules CC-1 to CC-38 are run by `projectos/validators/val-projectos-connector-contract1a.cjs`, not just read. | A connector is admitted only through this contract. The catalogue adds no admission path. |
| Connector registry | `projectos/connectors/registry.json` is empty (owner decision D5: rules now, connectors later). Schema: `projectos/schemas/connector-registry.schema.json`. Each connector declares tenant, domain, scopes, a secret **reference** (never a value), data categories, idempotency mode, actions, and a dated release record. | When a catalogue entry is built, it becomes one registry entry per profile. The catalogue is the menu; the registry is the admission list. |
| Connector catalogue (new) | `docs/connector-catalogue.json` and its schema. Descriptive only. | Nothing reads it at run time. It feeds the registry when a build is approved. |
| Action registry | `projectos/security/action-registry.json`, `projectos/core/src/actionRegistry.ts`. A connector's actions must exist here. | Each write capability in section 4 maps to an action here. An action not in the registry is refused. |
| Credential vault | `projectos/credentials/vault.cjs`: the one chokepoint between the secret store (Windows Credential Manager, or an in-process store for validators) and ProjectOS. It enforces a kernel-minted requester, project binding, tenant binding, reach and expiry. `operation-gate.cjs`: the only path for high-risk credentials, with a permit, a receipted grant and argument hygiene. `reference.cjs`, `credential-metadata.cjs`, `credential-shapes.cjs`. | Tokens live only here. The connector reads a reference, the vault releases a value only to the operation gate, and the value goes to the child process environment, never to an agent's context. |
| Tenant registry | `projectos/security/tenant-registry.json`. Two tenants today: `owner-personal` (Murad's own projects, including ProjectOS and PolyGo) and `agency-business` (the SEO agency). Eleven projects. Changes are a protected action (`tenant-registry-change`) with a receipt. | Profiles map onto tenants. **RBT Systems is not a tenant yet.** Creating it is a separate, receipted change. |
| Decision inbox | `projectos/core/src/inbox/card.ts`. Categories `money`, `client`, `internal`. Fixed banner "This cannot be undone." Default £500 second-confirmation threshold (awaiting Murad's ruling). Payload hash: an approval binds to the exact payload shown. Expiry per category. | Every send and every money action produces a card. A changed payload voids the card. |
| Usage records | `projectos/agent/src/usage/record.ts`: one JSON line per model call, built from a fixed field list, never prompt or response text, a failed write never fails the call. | Connector calls get the same shape of record (section 10). |
| MCP connectors (unwired) | `projectos/core/src/mcpConnectors/` and `projectos/agent/src/mcpConnectors/`. Server allowlist pinned by hash, sampling off, elicitation to the owner queue, per-tool spend, tool output treated as data. Nothing imports it yet. | The MCP route in this design uses this module. |
| Owner-only floor | `projectos/core/src/ownerOnlyActions.ts`. Some actions are never delegable, others only under a proven delegation. | Production deploys (the file's own example) and the other absolute owner-only actions stay with Murad, whatever a card says. |
| Blueprint | §5 provider broker (subscription seats first); §6 decision inbox (plain English, approve / not approve / feedback only); §8.3 channel layer (WhatsApp Business Cloud API is primary; unofficial WhatsApp automation is refused). | This design keeps all three. |

**Naming.** The new schema is `connector-catalogue`, not `connector-registry`, so the two cannot be confused. The catalogue is the library; the registry is the admitted list.

---

## 3. The model in one picture

```
   catalogue entry (docs/connector-catalogue.json)      -- what could exist
            |
            |  owner connects once (OAuth or official key)  -- Murad's card / console
            v
   secret broker (vault)  <-- tokens only, referenced by name
            |
   connector registry entry, one per PROFILE               -- admitted under the contract
            |
   per-employee scope grant (read / write, default deny)   -- who may do what
            |
   gateway:  official MCP tool  OR  thin governed API adapter
            |        (same gate, same audit, same kill switch)
            |
   send or money? ----yes----> decision card or pre-approved template
            |no
            v
   provider call  -> audit line + usage record -> evidence
```

Every provider call, read or write, goes through the one gateway. There is no second route.

---

## 4. Connect once: OAuth, or the official key flow

**Rule.** Murad (or the client, for a client's own accounts) connects a product once, in the product's own consent screen. ProjectOS stores the result in the secret broker and keeps only a reference.

- **OAuth where it exists.** Examples: Gmail, Calendar, Drive, Docs, Sheets (Google OAuth 2.0 — https://developers.google.com/gmail/api); Notion (OAuth via the hosted MCP — https://developers.notion.com/docs/mcp); Linear (OAuth — https://linear.app/docs/mcp); Stripe's hosted MCP (OAuth, with refresh tokens that expire after 14 days — https://docs.stripe.com/mcp).
- **Official key flow where OAuth does not exist.** Examples: Stripe agent API keys for autonomous clients (https://docs.stripe.com/mcp); SumUp API keys from its dashboard (https://developer.sumup.com); Twilio API key SID and secret (https://www.twilio.com/docs/usage/api); SendGrid Bearer keys (https://www.twilio.com/docs/sendgrid/api-reference); Cloudflare scoped API tokens (https://developers.cloudflare.com/api/); Airtable personal access tokens (https://airtable.com/developers/web/api/introduction).
- **Partner keys.** Just Eat and Deliveroo issue keys only under a partner agreement (section 12, partner track; open decision 10).

**Hard rules.**

1. Credentials live only in the secret broker. Never in the repo, never in a catalogue file, never in a log, never in an agent's prompt or context. The connector registry holds a reference such as `ProjectOS/<tenant>/<env>/<connector>/<name>`, which the existing registry schema already enforces.
2. An agent never sees a token. The operation gate hands the value to the child process environment under one named variable, with a minimal environment. Token-shaped arguments are refused.
3. Refresh is the broker's job. An expired token produces a "reconnect" request to Murad, not a retry loop.
4. Scope at connection time is the least that works. Read-only scopes are requested first; write scopes are requested only when a write wave (section 12) is approved.
5. Stripe key cutover: from 11 January 2027 Stripe refuses full-access secret keys and non-agent restricted keys on its MCP server. New Stripe connections use an agent API key or OAuth from the start.

**Known limit (say it plainly).** The vault's own header says that any process running as the same Windows user can read the store directly. The vault stops accidents and our own routes, not a determined local process. See section 13, threat T-4, and open decision 11.

---

## 5. Per-employee scopes: read and write, default deny

**Model.** A **grant** is a record: employee, profile, connector, capability, direction (read or write), limits, expiry, and the card or rule that approved it. Only a capability named in a grant can run. A missing grant is a refusal.

- Capabilities use ProjectOS names, such as `mail:read`, `mail:draft`, `mail:send`, `refunds:create`. The build phase maps each one to the provider's own scope strings and checks them against the provider docs.
- **Read and write are separate grants.** A "read Gmail" grant never implies "send Gmail".
- **Default deny.** A new employee has no grants. A new connector has no grants. A new capability (added in a later wave) has no grants until someone approves it.
- **Limits per grant.** Examples: maximum items per call, maximum calls per day, allowed folders or channels, allowed amount ceiling for money (which then always needs a card anyway).
- **Expiry.** Every write grant has an expiry date. Read grants are reviewed monthly.
- **No self-granting.** An employee cannot create or widen its own grant. Grant changes are a governed change with a receipt, shown to Murad as a card.

**Example (wave 1 read-only):** the "Ops" employee holds `calendar:read` and `freebusy:read` on the `owner-personal` profile. It holds no write grant on any connector. Its `mail:send` request is refused before any provider call.

---

## 6. Profile isolation: personal, RBT Systems, each client

**Profiles.** A profile is a tenant plus a domain (the existing tenant registry already has this shape). The planned profiles:

- **Personal** (`owner-personal`): Murad's own accounts and projects.
- **RBT Systems**: the company. It needs its own tenant entry; this is a receipted tenant-registry change (open decision 7).
- **Each client**: its own tenant. The existing `agency-business` tenant is the SEO agency and stays separate from RBT.

**Isolation rules.**

1. **A connection belongs to one profile.** Its reference carries the tenant. The vault refuses a requester from another tenant (existing TENANT BINDING rule) and a plain string requester (existing kernel-requester rule).
2. **Invisible across profiles.** Listing connectors shows only the current profile's connections. A connection under one profile does not appear, and cannot be addressed, from another profile.
3. **Context does not cross.** Context slicing (section 10) and the usage and audit records are keyed by profile. Nothing from one profile enters another profile's prompt.
4. **Cache does not cross.** Cached provider data is keyed by profile and cannot be read from another.
5. **Client data stays with the client.** A client's card approvals are the client's own decision, not Murad's (open decision 8).
6. **Tests exist already for the principle.** ADR-T1 (`docs/adr/ADR-T1-tenant-boundary.md`) defines cross-tenant scenarios; the connector contract's CC-6 and CC-21 say a connector cannot read another tenant's secret or use another tenant's connector. This design adds the employee and profile dimension to those tests.

---

## 7. Full audit: employee, profile, scope used, evidence

Every call writes one audit line, allowed or refused. Fields:

- timestamp (UTC), request id;
- employee id; profile (tenant and domain);
- connector and catalogue name; route (mcp-official, mcp-community, api, and so on);
- capability and direction; **the grant id used** (or "none" for a refusal);
- outcome: allowed, refused (with a code from the fixed error vocabulary), or `outcome_unknown` (section 13, T-7);
- the card id and payload hash, when a card was involved;
- **evidence:** provider object ids (message id, event id, invoice id, payment id) and a content hash. Never the body text, never a token, never a personal address in clear text.

The audit lives under the installation state directory, the same place as usage records (`projectos/agent/src/usage/location.ts`), and is append-only in the same way. A failed audit write must not silently allow the call: the design choice is to refuse the call when the audit cannot be written for a write, and to report a warning for a read (open decision 6 asks Murad to confirm).

---

## 8. Sends and money stay card-approved

**What counts.**

- **External sends:** email, WhatsApp, SMS, a Slack post in a client channel, a Facebook or Instagram post or DM, a calendar invite to someone outside the profile, a HubSpot or SendGrid email to a contact, a Trello or Jira comment on a client board.
- **Money:** Stripe charges, refunds, payouts and payment links; QuickBooks and Xero bill payments and invoice sends; SumUp charges and refunds; Shopify refunds; Twilio and SendGrid sends where they cost money per send.
- **Production changes:** Vercel deploys and environment variables; Cloudflare DNS and Worker deploys; Supabase and Neon migrations; GitHub or GitLab pushes to protected branches; any cloud write.

**What may happen, and how.**

1. **A decision card** (the existing inbox): the exact payload is shown in full, plus what, why, cost or risk, and "This cannot be undone" where it applies. Approval binds to the payload hash; any change voids the card.
2. **A pre-approved template or rule**, inside a granted autonomy limit. Example: "reply to a named supplier with template T, up to two per week, no attachments." The template text is approved once; each send is still logged. Templates and limits are governed config and changes go through a card.
3. **Money is never bundled and never automatic** unless Murad sets a rule. Money cards are separate. Above the threshold (default £500, awaiting ruling) a second confirmation is needed. Money cards expire; silence does nothing.
4. **Provider-side confirmation is a second layer, not a replacement.** Stripe marks some actions "Human confirmation" and issues its own approval token (https://docs.stripe.com/mcp). ProjectOS still needs its own card.
5. **Production changes** are owner-only (`ownerOnlyActions.ts` floor). A card can approve a phase; it cannot make a machine deploy to production.

---

## 9. MCP first, then governed adapters

**Route rule.**

1. **`mcp-official`** where the vendor publishes and hosts an MCP server (GitHub, GitLab, Sentry, Supabase, Neon, Notion, Linear, Stripe, Zapier, Slack, the cloud vendors' read-only servers). Preferred, because the vendor maintains the tool set and auth.
2. **`api`**: a thin ProjectOS adapter over the official REST or GraphQL API, behind the same gate, grant, audit and kill switch. Used where no vendor MCP exists (most of the list).
3. **`mcp-community`**: allowed only for read-only, non-money, non-production work, and only after the allowlist pin. Never for money, production or database writes. Example: a community Google Workspace server is not used by default.
4. **`partner-gated`** and **`none`**: no build.

**Tool allowlist, not tool trust.** Official MCP servers expose broad tools. Stripe's `stripe_api_write` can call any POST, PATCH, PUT or DELETE in its supported list, and Zapier can run actions in any connected app (https://docs.stripe.com/mcp, https://zapier.com/mcp). ProjectOS therefore maps each **named tool** to one capability; a tool not in the map is denied. A generic write tool is never exposed to an employee directly.

**Output is data.** Tool and API output is treated as untrusted text: it cannot change instructions, and it passes the same threat screen as other stored text (`contextManager.ts`).

---

## 10. Smart harness: slicing, caching, usage per call

**Context slicing.** Fetch only the slice the task needs:

- Gmail: message metadata first (sender, subject, date); body only when the employee's task needs it, with a size cap.
- Drive: file metadata first; content only on request, with the 80-page PDF limit noted for any reader.
- Sheets: the named range, never the whole sheet.
- Stripe: list calls with a limit and a created-after filter.
- Calendar: a time window, not all events.

**Caching.** Read results are cached per profile, per connector and per capability, with a time limit chosen per connector. A webhook or a write invalidates the affected cache entries. Cache keys include the profile, so nothing is shared across profiles.

**Usage per call.** Each provider call writes one usage line, shaped like the model usage record: connector, capability, employee, profile, item count, bytes returned (not the bytes), latency, cache hit or miss, provider cost estimate where the provider charges per use (Twilio, SendGrid, Zapier tasks), and the rate-limit headers seen. Never bodies or tokens.

**Quotas.** Each connector has a per-profile call budget and respects the provider's limits. Examples from the sources: Trello allows 300 requests per 10 seconds per key (https://developer.atlassian.com/cloud/trello/guides/rest-api/api-introduction/); Shopify's REST Admin API is legacy and its rate allowance is per app per store (https://shopify.dev/docs/api/admin/rest/reference). On a 429, back off; do not retry in a loop.

---

## 11. Kill switch and disconnect, per connector per profile

**Suspend (instant).** One flag per connector per profile. The gate reads it on every call with no cache. When set, every call for that connector and profile is refused before any provider call. Suspension is audited. The global emergency stop (blueprint, "Emergency Stop") suspends everything.

**Disconnect (complete).**

1. Suspend.
2. Revoke at the provider where the provider offers it (Stripe: revoke in the Dashboard's OAuth sessions list, https://docs.stripe.com/mcp).
3. Delete the vault secret and mark the reference as removed in the connector registry entry.
4. Clear every grant for that connector and profile.
5. Audit each step.

**Proof.** A disconnect is not done until a test shows the stored secret no longer resolves and the provider rejects the old token (expected 401).

---

## 12. Phased build order

**Suggested first wave: Gmail, Calendar, Drive, GitHub, Stripe. Confirmed in principle, amended in four ways.**

| Connector | Wave 1 scope (confirmed) | Amendment and reason |
|---|---|---|
| Gmail | read and label-read; drafts create only | No sending in wave 1. Drafts are reviewed by the owner in Gmail; sending moves to wave 2 under a card. |
| Google Calendar | read events and free/busy | No invites in wave 1. Invites reach outsiders, so they are external sends (wave 2). |
| Google Drive | read and list metadata | Sharing is default-denied for the whole first year. Drive holds private client files; sharing is the most likely leak. |
| GitHub | read toolset of the official MCP server | No write. Reads cover repos, PRs and issues. |
| Stripe | read-only agent API key with read permissions only | Stripe is money. Read-first, as asked. Refunds and payment links wait for wave 3 under a card. The key must be restricted at creation, and the restriction is tested (W2.4, section 12). |

**Why these five are the right first wave.** They are the most used by the Atlas Bots video list, they are either official-MCP or official-API routes, and their read paths let the owner verify value before any write. They also exercise every shared control (OAuth, reference-only secrets, grants, audit, kill switch, the first-class MCP allowlist and the API adapter) without a single outside message or payment.

**Before wave 1 starts, one prerequisite and one caution.**

- Prerequisite: the foundation (gate, grant store, audit, kill switch, profile binding) must pass its tests with a fake provider, before any real connector runs.
- Caution: Gmail and Drive contain the most private data. Wave 1 for them runs on `owner-personal` only. RBT and client profiles come after the isolation tests pass in wave 2.

**Waves.**

- **Wave 0 — design (this branch).** Catalogue, schema, design. Gate: Murad's card.
- **Wave 1 — foundation, no live provider.** Grant store, audit writer, profile binding in the connector registry, suspend and disconnect, allowlist for MCP tools, adapter base class, fake provider for tests.
- **Wave 2 — first read-only connectors** (the five above, personal profile only).
- **Wave 3 — card-approved writes:** Gmail send, Calendar invites, GitHub comments on non-production issues, Stripe refunds and payment links (money cards), Slack posts in internal channels.
- **Wave 4 — messaging and money by route:** WhatsApp Business Cloud API (templates first), Facebook and Instagram (after app review), SumUp and QuickBooks (read, then bill and invoice writes under cards), Xero and Shopify (read), HubSpot and SendGrid (sends under templates), Twilio (sends under a spend cap).
- **Wave 5 — the rest of the library by route:** Notion, Linear, Sentry, Jira, Asana, Trello, Airtable, Google Sheets, Outlook, Salesforce (reads first).
- **Wave 6 — production and data, owner-gated:** Vercel, Cloudflare, Supabase and Neon writes, GitLab and GitHub protected-branch changes, AWS, Google Cloud and Azure read-only, PostgreSQL and MySQL via the operation gate only.
- **Partner track (no build until access exists):** Just Eat, Deliveroo, OrderYOYO.

### Acceptance tests, per wave

Each line is a statement a test can prove or refute. A failing statement blocks the wave.

**Wave 1 — foundation**

- W1.1 With no grant, a call for any employee, connector and capability is refused, and the fake provider is called zero times.
- W1.2 A connection created under profile A is absent from profile B's connector listing, and a call from profile B's requester for it is refused.
- W1.3 A refused call returns the fixed error code and no provider data.
- W1.4 After suspend, the next call for that connector and profile is refused in the same call, with no cached answer used.
- W1.5 After disconnect, the vault reference does not resolve, and a replayed old token is refused by the fake provider (expected 401).
- W1.6 Every allowed, refused and unknown call writes exactly one audit line with employee, profile, connector, capability, grant id and outcome.
- W1.7 A write capability with no card and no matching template makes zero provider calls and returns "needs decision".
- W1.8 An approved card whose payload changes before execution is refused and voided.
- W1.9 A write that times out records `outcome_unknown` and cannot be retried until a reconciliation clears it.
- W1.10 A list read sends the limit and field parameters defined for its capability (asserted on the outgoing request).
- W1.11 No serialised output of the gate, audit line, usage record or agent context contains a token-shaped string. Mutation: inject a token into a fake adapter error, and the test must fail.
- W1.12 A tool not in the allowlist for an official MCP server is refused, even when the server reports it.

**Wave 2 — first read-only connectors (personal profile)**

- W2.1 Each connector's route and availability are re-verified on the day of build, and the URL and date are recorded in the catalogue entry.
- W2.2 Gmail read returns metadata without body when the task does not ask for body (asserted on the request).
- W2.3 Drive has no capability that changes sharing or permissions. The grant schema refuses `sharing:change` for this connector in wave 2.
- W2.4 Stripe: a key created with read permissions only is refused for any write call by Stripe itself (tested in Stripe's test mode).
- W2.5 A 429 response produces back-off and a logged retry count, and no more than the configured retries.
- W2.6 An expired OAuth token produces one reconnect request to Murad, and zero retries.
- W2.7 A connector's usage line contains counts, bytes and latency, and contains no body or token.

**Wave 3 — card-approved writes**

- W3.1 Gmail send: with no approved card, zero send calls. After approval, exactly one send. A changed body after approval is refused.
- W3.2 Stripe refund: a refund above the second-confirmation threshold needs the second confirmation; a refund card whose amount differs from the approved one is refused.
- W3.3 Money cards never share a card with another action.
- W3.4 An irreversible card shows the banner "This cannot be undone." (asserted on the rendered text).
- W3.5 A card that expires unapproved produces no provider call.

**Wave 4 — messaging and money by route**

- W4.1 WhatsApp: a template send with a template outside the approved list is refused. Unofficial routes are refused by the route check.
- W4.2 Twilio and SendGrid: a send beyond the profile's spend cap is refused before the call.
- W4.3 QuickBooks and Xero: a bill payment cannot be created without a money card; sandbox company only in tests.
- W4.4 Facebook and Instagram: a post cannot be published without a card, and DMs follow the template rule.

**Wave 5 — rest of the library (reads first)**

- W5.1 Each new connector passes the same wave 1 foundation tests (W1.1 to W1.12) before its first read.
- W5.2 A connector whose route is `partner-gated` or `none` cannot be registered (the registry refuses it).

**Wave 6 — production and data**

- W6.1 A Vercel deploy or environment-variable change makes zero calls without an owner gate, whatever card exists.
- W6.2 A Cloudflare DNS write is refused without an owner gate.
- W6.3 A database migration runs only from a reviewed phase, through the operation gate, with a permit that names the exact migration.
- W6.4 AWS, Google Cloud and Azure connectors have no write capability registered, and the read-only role is verified by the provider's own denial of a write attempt.

---

## 13. Threat model

| # | Threat | What could happen | Control in this design | Residual risk |
|---|---|---|---|---|
| T-1 | **Prompt injection** in email, Slack, Docs or a web page | An instruction in content makes an employee send money or mail | Content is data (section 9); no send or money without a card; the card shows the exact payload | Medium. Relies on the card reader noticing. |
| T-2 | **Token leakage** to an agent or a log | A provider account is taken over | Tokens only in the vault; token-shaped strings refused in arguments; W1.11 scans output | Low, with the Windows caveat below |
| T-3 | **Over-broad tool** on an official MCP server | A generic write tool does something no capability covers | Tool allowlist; unmapped tools denied (W1.12) | Low if the allowlist is kept in step |
| T-4 | **Local process reads the store** | Any program running as the same Windows user reads the stored tokens | Not solved by the vault; the vault says so. Open decision 11. Mitigations to consider: separate Windows account for the broker; hardware-backed store; short-lived tokens | **High until decided** |
| T-5 | **Malicious or compromised community MCP server** | Tokens or data leave through the server | Community routes limited to read-only, non-money work; allowlist pinned by hash (`mcpConnectors`); no community route for money or production | Medium |
| T-6 | **Cross-profile leak** through context, cache or listing | Client A's data reaches client B | Profile keys on every store; invisible listing; W1.2 | Low if tested per profile |
| T-7 | **Duplicate action on timeout** | A payment or message goes out twice | `outcome_unknown`; no retry until reconciliation (W1.9); provider idempotency keys where offered | Medium: not every provider offers idempotency |
| T-8 | **Payload changed after approval** | The owner approves one thing, another runs | Approval bound to payload hash; change voids the card (W1.8) | Low |
| T-9 | **Forged inbound event** (webhook) | Fake "payment received" triggers actions | Verify provider signatures before acting; treat events as untrusted until verified | Medium until each webhook connector has a verifier |
| T-10 | **Cost blow-up** | Per-send or per-task charges run up | Per-profile spend caps; usage lines (section 10) | Medium |
| T-11 | **Scope creep** | A grant widens quietly | Grants are receipted; no self-granting; expiry; monthly review | Low |
| T-12 | **Vendor change** | A provider retires a key type or endpoint (Stripe full-access keys from 11 Jan 2027; Airtable legacy keys already ended; Shopify REST legacy; Linear SSE deprecated) | Route and auth re-verified at each wave (W2.1); catalogue `checkedDate` | Medium, ongoing |
| T-13 | **Partner terms** | A partner platform cancels access or restricts use | Partner-gated entries have no build; partner terms reviewed before any build | Low for now |
| T-14 | **Secrets in the repo** | A key is committed | Catalogue holds no secrets; `validate-no-secrets.cjs` runs on every change | Low |

---

## 14. Test of this design (what was checked)

- `docs/connector-catalogue.json` validates against `projectos/schemas/connector-catalogue.schema.json` by a hand-written checker in the session scratch folder, not committed. The checker enforces: required fields, no extra fields, enum values, https source URLs, ISO dates, unique capability names, unique entry names, and the route/availability rules in the schema's `allOf`. It rejects a deliberately broken copy (wrong route, http URL, missing field). Result: 41 entries, 0 errors.
- No JSON-schema library is in the repo, so the checker is hand-written. A committed validator is proposed for wave 1.
- `node projectos/validators/validate-no-secrets.cjs`: result in section 17 (run after writing).

---

## 15. Open decisions for Murad

1. **First wave.** Do you approve the five-connector first wave with the four amendments in section 12 (Gmail drafts only, no calendar invites, Drive without sharing, Stripe read-only)?
2. **Personal first.** Should Gmail and Drive stay on your personal profile only until the isolation tests pass? (Recommended: yes.)
3. **Money threshold.** Keep the £500 second-confirmation threshold and the 24-hour expiry for client cards, or change them?
4. **Automatic refunds.** Should any refund ever happen without a card, for example under a named rule such as "refund a failed delivery up to £X"? (Recommended: no, not in the first year.)
5. **Costs.** Connector APIs such as Google, Stripe and Shopify are free or quota-based, but Twilio, SendGrid and Zapier charge per use. Your blueprint says "subscription seats only, no metered API". Does that rule cover per-send provider costs, or only AI model calls? Are you willing to pay per-send costs within a cap?
6. **Audit detail.** Should the audit trail keep only ids and hashes (recommended), or also keep message bodies for evidence? Should a failed audit write block a write (recommended) or only warn?
7. **RBT Systems as a tenant.** Create RBT Systems as a new tenant, with a receipted registry change? Which domain should it sit in (business is the likely answer)?
8. **Client accounts.** Do clients connect their own accounts and approve their own cards, or do you approve on their behalf? (Recommended: their own accounts and their own cards.)
9. **Zapier.** Do you want Zapier at all? It can run actions across every app connected to it, which sits outside per-connector scopes. (Recommended: not until each underlying app is restricted, or never.)
10. **Partner platforms.** Shall RBT ask Just Eat, Deliveroo and OrderYOYO for partner access now, or wait for a client to need one? Who makes the approach?
11. **Token storage.** The Windows credential store can be read by any program running as your Windows user. Is that acceptable for now, or do you want a separate Windows account or stronger storage before the first live token?
12. **Pre-approved templates.** Who writes and approves the template list for WhatsApp, email and SMS? Which templates should exist at launch?
13. **Community servers.** Are community MCP servers allowed for read-only, non-money work, or should only vendor-published servers ever be used? (Recommended: vendor-published only.)
14. **Verification of unknowns.** Should OrderYOYO stay "unverified" until you tell us what your account offers, or should we ask the vendor directly?

---

## 16. Proposed phase entry (not added to the plan)

This is a JSON snippet in the shape of `docs/projectos-finish-phases.json`. It is **not** added to the plan file. Adding it is Murad's card.

```json
{
  "phaseId": "PROJECTOS-CONNECTOR-CATALOGUE1A",
  "title": "Connector catalogue: design, schema and registry data (design only)",
  "description": "Record the connector library as a design: 41 candidate products, each with its verified route (official MCP, official API, community MCP, partner-gated or unverified), read and write capabilities, risk tier and a dated source. Set the governed design for connecting, scoping, isolating, auditing, approving and disconnecting them. Propose the build waves and their acceptance tests. No connector is connected and no runtime code is written.",
  "scope": "Add docs/connector-catalogue-design.md, docs/connector-catalogue.json and projectos/schemas/connector-catalogue.schema.json. No existing file changes.",
  "writePaths": [
    "docs/connector-catalogue-design.md",
    "docs/connector-catalogue.json",
    "projectos/schemas/connector-catalogue.schema.json"
  ],
  "exclusions": [
    "No runtime code, no validator, no change to projectos/connectors/registry.json, projectos/security/, projectos/core/ or projectos/agent/.",
    "No connector connected, registered or called; no credential created, stored or read.",
    "No change to .projectops/, the plan file or any phase list.",
    "No push, no pull request, no post on GitHub until Murad's card approves."
  ],
  "dependsOn": ["PROJECTOS-CONNECTOR-CONTRACT1A", "PROJECTOS-PORT-MCP1A"],
  "acceptanceCriteria": [
    "docs/connector-catalogue.json contains exactly 41 entries: 13 from the Atlas Bots list, 9 RBT-relevant, and 19 proposed extras (AWS, Google Cloud and Azure are separate entries).",
    "Every entry validates against projectos/schemas/connector-catalogue.schema.json (checked by a scratch checker that is not committed; a committed validator is a wave 1 item).",
    "Every entry has an https sourceUrl and a checkedDate of 2026-12-22. An entry whose availability is unverified says why in its notes.",
    "The catalogue holds no secret, token, account id or personal address (validate-no-secrets passes).",
    "docs/connector-catalogue-design.md covers: goals; fit with the connector contract, vault, tenant registry, inbox, usage records and MCP module; connect-once; per-employee scopes; profile isolation; full audit; card-approved sends and money; MCP first; smart harness; kill switch and disconnect; threat model; open decisions in plain English; build waves with testable acceptance statements.",
    "The design proposes a first wave and states any amendment to it, with reasons.",
    "No file outside writePaths changes, and no file under .projectops/ changes.",
    "Murad's decision card is raised before any build phase starts and before this branch merges."
  ],
  "riskLevel": "medium",
  "autonomyLevel": "gated-execution",
  "requiredValidators": ["validate-no-secrets"],
  "requiredReviews": ["Claude self-review", "ECC SECURITY review"],
  "requiredBrowserProof": false,
  "requiredOwnerGates": ["design-approval", "build-start", "merge"]
}
```

Before the card is raised, check the `dependsOn` IDs against the plan file: they are taken from `docs/06_Plan.md` and were not matched to the phase list in `docs/projectos-finish-phases.json`.

---

## 17. Verification log

- Blueprint, execution plan, connector contract, registry schema, tenant registry, inbox card, usage record, credential vault and operation gate: read at base `3e908276`.
- Issue instruction: read in full via `gh api repos/universalbizcomply/ProjectOS/issues/comments/7952865417`.
- Availability: one name search per product, with the official page or repository recorded as `sourceUrl`. Stripe's page was read in full. Where a search returned only third-party pages, the entry says so.
- Not verified in this pass: vendor MCP status for Jira, Asana, Airtable, Salesforce, HubSpot, Cloudflare, Xero and Shopify (each recorded as `official-api`, with the MCP question left open); GitLab plan requirements; AWS hosted-server GA date; Zapier pricing; Just Eat and Deliveroo partner terms; OrderYOYO entirely.
