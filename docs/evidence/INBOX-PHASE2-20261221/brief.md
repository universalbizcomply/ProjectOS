# Phase brief: decision inbox Phase 2 (store + CLI)

Instruction 3 on issue #14 (Ronnie, 21 December 2026), building `docs/decision-inbox-design.md` §10 phase 2 on top of the
Phase 1 card core (PR #9, `projectos/core/src/inbox/`).

## Scope

1. **Versioned, append-only store under `.projectops/inbox/`.** Tenant-scoped (D4). Nothing ever overwritten: a change of
   state is a new version of the card, and every event is an audit record.
2. **Batch assembly and the fixed sort** (design §5). Money first (largest amount first), then client (oldest first),
   then internal (oldest first). Irreversible cards are pinned to the top of their category. The header is one plain line,
   or "Nothing needs you today."
3. **`projectos inbox` CLI** to create, list, show and decide cards. Only the owner decides, at an interactive terminal,
   one card at a time.
4. **Payload-hash binding enforced at the execution check.** An approved card clears only for exactly the payload that
   was approved. A changed payload voids the card, records why, and is refused.
5. **Expiry states.** An expired card is never decidable and nothing happens. A sweep records it as `expired`.
6. **Append-only audit.** A numbered, hash-linked chain. Every read checks the chain, every card version against its
   record, and every payload against its fingerprint.
7. **Approval-machinery bridge.** Verify the internal APIs. The design places producers, including the phase engine's
   protected actions, in Phase 3, so this phase only exposes the seams (`check`, `record`) that a producer or executor will
   call.

## Acceptance criteria (design §10 phase 2 exit, §11)

- AC1: the owner can clear a seeded day's cards from the terminal. Seven cards in, each decided one at a time. Then the
  list says "Nothing needs you today." and the audit chain verifies.
- AC2: Sort. A shuffled batch always comes out money (largest first) → client (oldest first) → internal (oldest first).
- AC3: Money separation. There is no bulk decision path. As design §3.3–§3.4 says, a payment above the per-tenant
  threshold (default £500) needs a second confirmation that repeats its amount. An irreversible card needs a second
  confirmation in words. A card that is both is asked both. A reversible payment at or below the threshold needs only the
  owner's code. (Corrected after Codex review round 2: the first wording asked for the amount on every payment, which is
  not the design.)
- AC4: Exactness. A changed payload at the execution check is refused, and the card is voided and recorded.
- AC5: Expiry. An expired card cannot be decided or executed, and its expiry is in the audit record. This includes an
  approval that lapses at the card's expiry before it was carried out.
- AC6: Plain English. A jargon card is refused at entry and never reaches the owner.
- AC7: Dedupe. The same card raised 10 times gives exactly one waiting card.
- AC8: Tenant isolation. Another tenant can neither list nor open a card.
- AC9: Audit. A changed, removed or reordered record or version is detected, and nothing is decided from a store that
  fails its check. A rollback of committed records is detected against git, because inbox files are only ever added.
- AC10: Owner only. With no terminal, a wrong code, or a code for another action, version or card, nothing is decided and
  nothing is written.
- AC11: The emergency stop lets only `inbox`, `inbox list` and `inbox show` through.

## Out of scope (later phases)

Producers (Phase 3), the Control Center UI (Phase 4), the client-message and money executors (Phases 5–6), and the
feedback loop with superseding cards (Phase 7). A per-tenant setting for the money threshold is also out of scope. No tenant inbox setting
exists yet; the design default (£500, §3.3) applies to every tenant until Murad decides where that setting lives
(design §12: "defaults chosen, changeable by card"). This phase changes no existing validator, nothing in
`.projectops/project-config.json`, and nothing in `provider-roles.json`.
