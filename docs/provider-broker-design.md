# Provider Broker Design — subscription seats, no metered API
*Sprint Day 2, pulled forward to 21 Dec 2026 at Murad's instruction. Design only; no code changed by this document.*

## 0. Decisions this design implements (Murad, 21 Dec 2026)
1. **Subscription models only.** ProjectOS stops talking to OpenAI via API. Work runs on Murad's subscription seats: **Claude Code** (in VS Code / CLI) implements, **ChatGPT/Codex subscription** reviews as gatekeeper.
2. **API path retired** — kept only as a disabled fallback Murad alone can enable (see §7).
3. **No Ollama/local tier yet.** The broker keeps a seat slot for it; nothing local is built now.
4. Every worker action stays a **governed phase** with evidence; the decision inbox is plain English: **Approve / Not approve / Feedback**.

## 1. What already exists in the repo (verified 21 Dec 2026, main `c9fbab1`)
This is not greenfield. The broker skeleton is already built and is API-shaped:
- `projectos/core/src/modelBroker/` — `callModel.ts`, `providerRegistry.ts` (frozen registry from committed records; credential-carrying records refused; xAI/Grok names refused), `transportTypes.ts` (transport is an injected port; `MODEL_APIS = ['openai-completions','openai-responses','anthropic-messages','ollama']`; four token buckets), `routeTypes.ts` (`RouteEntry {provider, model}`), `endpoints.ts` (loopback/custom endpoint rules), `fallback.ts`, `cooldown.ts`, `retry.ts`/`retryPolicy.ts`, `roleRegistry.ts`, `committedPricing.ts`, `pricingTiers.ts`, `requestKey.ts`.
- `projectos/agent/src/modelBroker/` — `committedConfig.ts` (registry + pricing loaded from committed bytes only), `localModels.ts`, `index.ts`.
- Gatekeeper: `projectos/core/src/gatekeeper*.ts` — bridge, cost ledger (integer micro-USD, dedupe by request id), decision, degraded mode, mode, model policy, thread, transport.
- Credentials: `projectos/credentials/` (vault, Windows credential store, operation gate) + root scripts `credentials`/`session`/`providers`/`operation` via `projectos/scripts/projectos-credential-router.cjs`.
- Root `package.json`: no dependencies, no workspaces; `validate` = `node projectos/validators/validate-all.cjs`, plus ~20 `validate:*` scripts and `watchdog:test`. Node pinned `>=24.14.1 <25`.
- `projectos/core` (`@projectos/core`) and `projectos/agent` (`@projectos/agent`): each has its own `package-lock.json`; scripts `build`/`typecheck`/`test` (vitest); agent also `typecheck:tests`, `typecheck:all`, `start`.

**Design consequence:** do not build a second broker. Extend `modelBroker` with a *seat* transport kind beside the existing API transport, and re-point the gatekeeper at a seat. Pricing machinery stays for the disabled fallback; it stops being the metering source of truth.

## 2. Concepts
- **Seat** — one subscription login the broker may dispatch to: `claude-code` (Claude Code CLI, Murad's subscription) and `codex` (Codex CLI on the ChatGPT subscription). A seat is a *process on the A9G*, not an endpoint: no base URL, no API key, no credential in ProjectOS. The CLI holds its own login; ProjectOS never sees a token.
- **Role → seat routing** (extends existing `roleRegistry.ts`): implementer roles → `claude-code`; gatekeeper/reviewer roles → `codex`. A role may list a fallback seat; it may never list the API unless Murad enables §7.
- **Dispatch** — one governed phase step sent to one seat, with an idempotency key (existing `requestKey.ts`), a worktree/folder scope, a prompt pack, and a hard timeout.

## 3. Broker interface (core, pure)
New file `projectos/core/src/modelBroker/seatTypes.ts`:
```ts
export const SEAT_KINDS = ['claude-code-cli', 'codex-cli'] as const; // 'ollama-local' reserved, not built
export type SeatKind = (typeof SEAT_KINDS)[number];

export interface SeatRecord {
  readonly name: string;            // 'claude-code' | 'codex'
  readonly kind: SeatKind;
  readonly roles: readonly string[]; // roles this seat may serve
  readonly maxConcurrent: number;    // start: 1 per seat
  readonly enabled: boolean;
}

export interface SeatDispatchRequest {
  readonly idempotencyKey: string;
  readonly seat: string;
  readonly role: string;
  readonly project: string;          // PolyGo | JD Testing | OPSoft | FirmFlow | SportsLocal | ProjectOS
  readonly phaseId: string;
  readonly promptPackPath: string;   // committed/file prompt, never inline secrets
  readonly workdir: string;          // isolated worktree for code work
  readonly timeoutMs: number;
}

export type SeatOutcome =
  | { readonly status: 'completed'; readonly outputPath: string; readonly usage: SeatUsage }
  | { readonly status: 'rate-capped'; readonly retryAfterMs: number | null; readonly detail: string }
  | { readonly status: 'seat-unavailable'; readonly detail: string }   // logged out, CLI missing, crashed
  | { readonly status: 'failed'; readonly detail: string };

export interface SeatUsage {           // counts, not dollars
  readonly dispatches: number;         // always 1 per dispatch; aggregated in the ledger
  readonly inputTokens: number | null; // null when the CLI does not report them
  readonly outputTokens: number | null;
  readonly wallMs: number;
}

/** The seat transport is a port, like ModelTransport: core opens no process; agent supplies it. */
export type SeatTransport = (req: SeatDispatchRequest) => Promise<SeatOutcome>;
```
Registry: extend `providerRegistry.ts` pattern — a frozen seat registry built from committed records (`createSeatRegistry`), refusing records that carry credential-like fields (reuse the existing refusal rules). Seats live in the same committed config load as providers (`committedConfig.ts` gains a `seatsPath`).

## 4. Seat transport (agent, impure)
New folder `projectos/agent/src/modelBroker/seats/`:
- `claudeCodeSeat.ts` — spawns the Claude Code CLI in headless/print mode in `workdir`, prompt from `promptPackPath`, captures stdout/stderr to the evidence folder, enforces `timeoutMs` (kill process tree on expiry).
- `codexSeat.ts` — same shape for the Codex CLI (non-interactive exec mode), read-only sandbox for gatekeeper reviews.
- `seatHealth.ts` — pre-dispatch probe: CLI present? logged in? (version/auth status command per CLI; exact flags verified on the A9G at build time, not assumed here.) Probe result cached for 5 minutes; a failed probe short-circuits dispatch to `seat-unavailable` without burning a queue slot.
- Output parsing is deliberately thin: the seat's job is to produce files/text in the evidence folder; validators judge them. Never parse free text for control decisions except the CLI's own structured result/usage fields when present.

## 5. Queue, backoff, rate caps
Subscriptions cap usage in windows; the broker treats a cap as *weather*, not failure.
- New `projectos/core/src/modelBroker/seatQueue.ts` (pure state machine) + agent-side runner: FIFO per seat, `maxConcurrent` from the seat record (start 1; raise only with evidence), priority lane for gatekeeper reviews so approvals never queue behind bulk implementation.
- On `rate-capped`: exponential backoff with jitter (base 5 min, ×2, cap 2 h), honouring CLI-reported retry-after when given; the phase stays *queued*, not failed. Reuse `cooldown.ts`/`retryPolicy.ts` shapes rather than inventing new ones.
- Daily batching is the pressure valve: bulk work dispatched in Murad's approval rhythm, not in a 2am loop. A per-seat daily dispatch budget (config, start conservative) stops runaway loops the way dollar caps used to.
- Queue state is versioned JSON under `.projectops/` like other state, so kill-and-resume (already an exit proof) covers queued dispatches; idempotency keys dedupe re-dispatch after restart.

## 6. Usage ledger replaces dollar metering
- `gatekeeperCostLedger.ts` keeps its shape (append-only, dedupe by request id, per-phase/per-project totals, warning threshold, hard stop) but the unit changes: **dispatches and tokens, not micro-USD**, for seat work. New `seatUsageLedger.ts` in core, or a `unit: 'dispatch' | 'micro-usd'` field on ledger entries — prefer the field; one ledger, one audit trail.
- Per-project roll-up (PolyGo, JD Testing, OPSoft, FirmFlow, SportsLocal, ProjectOS) feeds the decision inbox weekly line: "This week: 43 dispatches — JD Testing 18, PolyGo 12, ProjectOS 13. No API spend."
- Hard stops become: per-seat daily dispatch budget, per-phase dispatch ceiling (a phase that needs >N dispatches is looping — stop and ask), queue-age alarm (a dispatch queued >24 h surfaces in the inbox).

## 7. Gatekeeper via subscription; API fallback rules
- Gatekeeper review dispatches to the `codex` seat (`gatekeeperTransport.ts` gains a seat-backed transport; decision/evidence formats unchanged). Implementer and reviewer are different seats/vendors — the separation the API design had is preserved.
- The OpenAI API path (`openai-*` in `MODEL_APIS`, credential broker key) is **disabled by default in committed config**. Enabling it is a protected action: Murad approves a decision-inbox card that states why, for how long, and the dollar cap; the existing micro-USD ledger and caps ($1.50/phase, $2/day, $5/month) apply unchanged while enabled; it auto-disables at the approved expiry. No employee can enable it; no fallback chain may silently include it.
- `anthropic-messages` API likewise disabled; Claude work goes through the Claude Code seat.

## 8. Evidence pack — unchanged
Phase model untouched: prompt → implement → validate → evidence → review → closure. The evidence record gains three fields: `seat`, `dispatchId` (idempotency key), `usage` (counts). Validators that check evidence packs (`validate-evidence-pack.cjs`) get a schema addition, not a rewrite. If it is not logged, it did not happen — same rule, new pipe.

## 9. Failure modes → decision inbox (plain English)
Every failure surfaces as one card: What / Why / Cost-risk / Approve · Not approve · Feedback. Money cards never bundled; irreversible flagged "This cannot be undone."
| Failure | Detection | System behaviour | Inbox card (plain English) |
|---|---|---|---|
| Seat logged out | health probe / CLI auth error | queue pauses for that seat; other seat continues | "Claude Code is logged out on the A9G, so building work is paused. Log in again and press Approve to resume." |
| Rate cap hit | CLI cap message / usage limit | backoff + requeue; phase not failed | Only if queue age >4 h: "Work is waiting because the subscription limit was reached. It will restart by itself. Nothing for you to do." (information, no decision) |
| CLI missing/updated/broken | probe failure, spawn error | seat marked unavailable | "The Codex tool on the A9G is not responding, so reviews are paused. Approve to retry after checking it, or give feedback." |
| Dispatch timeout / crash | timeout kill, non-zero exit | one automatic retry, then stop | "A task ran too long and was stopped twice. Approve to try once more, or give feedback to change the task." |
| Phase dispatch ceiling | ledger count | phase halted | "One task has used 12 attempts without finishing. It looks stuck. Approve 3 more attempts, or give feedback." |
| Terms/pricing change by provider | manual (Murad/news) + probe behaviour change | broker abstraction: swap seat kind/provider in committed config | Card drafted by Ronnie/Murad; no automatic action. Design point: seats are config, so a provider change is a registry edit + one transport file, not a redesign. |
| API fallback requested | employee/system proposal | nothing runs until approved | "Something wants to use the paid OpenAI API. Cost cap £… for … days. Approve / Not approve." (money card, separate) |

## 10. Exact repo changes (build order)
**Core (`projectos/core/src/modelBroker/`)**
1. Add `seatTypes.ts` (§3), `seatRegistry.ts` (frozen, committed-record pattern from `providerRegistry.ts`), `seatQueue.ts` (pure queue/backoff state machine), `seatUsageLedger.ts` or ledger `unit` field (§6).
2. Extend `roleRegistry.ts`: roles route to seats first; API routes only when fallback enabled.
3. Extend `index.ts` exports. Tests beside existing core tests (`projectos/core/test/`), fake `SeatTransport` — no process, no network.
**Gatekeeper (`projectos/core/src/gatekeeper*.ts`)**
4. `gatekeeperTransport.ts`: seat-backed transport; `gatekeeperModelPolicy.ts`: default policy = seats only, API disabled; `gatekeeperCostLedger.ts`: unit field + dispatch ceilings.
**Agent (`projectos/agent/src/modelBroker/`)**
5. Add `seats/claudeCodeSeat.ts`, `seats/codexSeat.ts`, `seats/seatHealth.ts`, queue runner; extend `committedConfig.ts` with `seatsPath`; `localModels.ts` untouched (slot kept, nothing built).
**Config/state**
6. Committed seat registry JSON (schema 1, mirrors provider registry): two seats, `maxConcurrent: 1`, daily dispatch budgets. Queue/ledger state under `.projectops/`.
**Validators/evidence**
7. Evidence-pack schema: add `seat`, `dispatchId`, `usage`. New validator `validate-seat-registry.cjs` + root script `validate:seats`, wired into `validate-all.cjs`. (Script names verified against root `package.json` 21 Dec 2026.)
**Docs**
8. This file → `docs/provider-broker-design.md`; README broker section updated in the same PR as the code, not before.

## 11. Honest limits
- Subscription seats are **one person's login on one machine**. Concurrency is low, caps are real, and provider terms can change. This design makes that survivable (queue, backoff, abstraction), not invisible.
- CLI headless modes and auth-status probes must be verified on the A9G with Murad's actual installs before the transport is written against them; flags above are shapes, not verified commands.
- Token counts from CLIs may be absent or partial; the ledger records `null`, never a guess.
- Nothing here widens autonomy: seats execute governed phases; Murad holds money, exceptions, and the API-fallback switch.
