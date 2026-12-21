# ProjectOS

ProjectOS is a **local-first governance runtime for AI-built software**: a set of
AI employees that run companies with minimal human involvement, where a human
always holds money, approvals, exceptions and irreversible actions.

It is not an autonomous company and does not claim to be. AI employees execute
routine work inside governed phases; anything that spends money, sends a real
message, deploys to production, mutates a production database, handles secrets
or closes a phase is a **protected action** that requires explicit owner
approval. Every action writes evidence. If it is not logged, it did not happen.

ProjectOS runs on the owner's own machine (the A9G operations computer) and
governs RBT Systems' projects first, with client pilots (JD Testing) proving
the model before it is sold as a done-for-you service.

## Current state (21 December 2026)

- **V2 merged and formally closed** (July 2026). The old "awaiting review"
  framing in earlier versions of this README is obsolete.
- **Main is at plan v1.45**; **Stage 4 exit proof closed 19 November 2026**
  (57/57), including zero-owner-act phase closure under delegation, tenant
  boundary with DB assertions, kill-and-resume, and provider swap.
- Latest main commit: `c9fbab1` (19 Nov 2026).

## Components

| Component | What it is |
|---|---|
| `projectos/core` | TypeScript kernel (`@projectos/core`): phase/task state machines, role permissions, risk classifier over the safety gates, approval engine, event log, config validator, git discovery, plugin registry, worker model, orchestration |
| `projectos/agent` | Agent CLI (`@projectos/agent`): `run · continue · closure · phase · plan · reconcile · approve · status · doctor · validate · report · workforce · mcp · init · install`. Owner-only closure/approval enforced; governed phases persisted under `.projectops/` |
| `projectos/control-center` | Tauri 2 desktop Control Center (React/Vite) |
| `projectos/host` | Rust Windows host service (40 crates, `ProjectOSHost.exe`, named pipe) |
| `projectos/validators` | ~161–184 local validators; gating is validators + tests + git hooks |
| `projectos/watchdog` | Watchdog with Postgres schema |
| `projectos/vscode` | VS Code extension bridging to the CLI |
| `projectos/bridge` | Bridge daemon |
| `projectos/dashboard` / `dashboard-hosting` | Dashboard and its hosting (Vercel); optional Supabase |
| `projectos/credentials` | Credential broker: agents never hold the OpenAI key (Windows Credential Manager) |
| `projectos/security` | Tenant registry, trust boundary, action registry |
| `projectos/state` | Versioned plan/state JSON, read from the committed tree |
| `knowledge/` | Current-state knowledge pack and phase reports |

Gatekeeper spend caps are enforced pre-dispatch: **$1.50/phase, $2/day,
$5/month**. Node is pinned `>=24.14.1 <25`; TypeScript strict.

## Role model

- **Murad (owner)** — commercial decision-maker, final approver, holds all
  protected actions.
- **ChatGPT** — gatekeeper/reviewer: reviews evidence packs, never implements
  its own approvals.
- **Claude Code** — implementer: builds approved plan phases, tests, reports.
  Not the owner, not the approver, not the closure authority.
- **Grok** — not part of ProjectOS. Tom Taylor uses Grok on his side; Murad is
  facilitator only. PolyGo exposes an API and Grok connects through it. That
  API is the boundary.

## Phase model

Every unit of work is a **phase** with: an id, a type, an objective, an
explicit scope (allowed/forbidden paths and actions), required validators,
required evidence, approval gates, a rollback plan, closure criteria, and a
report. Phases move:

`prompt -> implement -> local validate -> evidence pack -> owner/advisor review -> closure`

## Owner approval model

These actions are **always gated** and require explicit owner approval:

- production deploy
- production database mutation
- real email / SMS / WhatsApp send
- payment / live charge / refund
- secrets handling
- closure of a phase

Always prohibited unless the owner explicitly overrides: force push, committing
raw secrets, service_role keys / access tokens / PATs / Vercel tokens in
prompts or reports.

## Governed projects

See [`docs/project-registry.md`](docs/project-registry.md) for the current
project registry (PolyGo, JD Testing, OPSoft, FirmFlow, SportsLocal) as
confirmed by the owner on 21 December 2026. Tenant/domain binding lives in
`projectos/security/tenant-registry.json`; changing a project's governed
identity there is a gated P5 action (`tenant-registry-change`) and is never
done silently.

## How to run

Fresh clone (Windows, Node `>=24.14.1 <25`):

```
npm install && npm run build   # in projectos/core, then projectos/agent
npm test                       # in each package
npm run validate               # root: run all local validators
```

Validators are local-only, use Node built-in modules, and call no external
services. Safety gates: `projectos/schemas/safety-gates.schema.json` and
`projectos/docs/safety-gates.md`.

## Known gaps (honest list)

- **No CI yet** (`.github/` absent). Gating is validators/tests/git hooks.
  CI is sprint Day 2 (22 Dec 2026).
- **D4 isolation open:** workers run as the owner's Windows user and can reach
  any tenant's files/secrets; governance is procedural, not physical. No
  second client's data on the machine until this closes.
- **Company layer in progress:** portfolio priorities, cross-project budget,
  decision inbox and client/marketing/finance functions are being built in
  the 21–28 Dec 2026 sprint; Stage 5 business pilot not started.
- **Control Center Supabase RLS:** policies currently allow every signed-in
  user read/write on all rows (known risk in the baseline doc); to close or
  formally accept before client data touches the Control Center.
- Several Stage 3/4 ports shipped unwired.

## Direction

AI employees with a human holding money and exceptions — proven on RBT
Systems and the JD Testing pilot (shadow mode first, then supervised
autonomy), then sold as a governed, done-for-you service. The governance is
the product.
