# Evidence pack: decision inbox Phase 2 (store + CLI), 21 December 2026

Ronnie's Instruction 3 on issue #14 asked for this phase: the decision inbox's versioned store and its
`inbox` command (`docs/decision-inbox-design.md` §10 Phase 2, exit "Murad can clear a seeded day's cards from
the terminal"). Claude Code built it on the A9G, the implementer seat. The scope and acceptance criteria are in
[brief.md](brief.md). **The merge is held for Murad's approval card. Phase closure is protected.**

## What landed

| Part | File | Design |
|---|---|---|
| Batch sort, header, expiry line, money formatting | `projectos/core/src/inbox/batch.ts` | §5, §7 |
| Hash-linked append-only audit chain and its verifier | `projectos/core/src/inbox/audit.ts` | §6, §11 |
| Card core hardening (Phase 1 file): exact UTC times, `lapseApproval`, safe-integer amounts | `projectos/core/src/inbox/card.ts` | §3, §8 |
| The inbox under its own namespace in the core API | `projectos/core/src/index.ts`, `inbox/index.ts` | n/a |
| Tenant-scoped versioned store, write lock, every-read verification, git anchor | `projectos/agent/src/inboxStore.ts` | §4, §6, §9 (D4) |
| `projectos inbox list / show / create / decide / expire / check / record` | `projectos/agent/src/commands/inbox.ts`, `cli.ts` | §3, §10 |
| Platform-stop rows for the new command (writes refused, reads allowed) | `projectos/agent/test/platformStop.test.ts` | stop contract |
| Tests | `projectos/core/test/inbox/batchAudit.test.ts`, `projectos/agent/test/inboxCommand.test.ts` | §11 |

**Store layout.** Each tenant's data lives under `.projectops/inbox/<tenant>/`:
- `cards/<cardId>/0001.json`, `0002.json` and so on: one file per card version;
- `audit/000001.json` and so on: one file per audit record.

Every file is created exclusively and never rewritten. Each read checks the whole tenant store:
- the audit chain (sequence, links, hashes, tenant);
- every version against the chain;
- the fixed fields;
- that each step is a legal state change;
- that every decision was made by `owner-terminal`, binds the card's own fingerprint, and never changes afterwards;
- the git history (see AC9 below).

**Deciding a card.** Only `inbox decide` decides a card. It needs an interactive terminal; an agent has none. The
owner retypes a 12-character code derived from a claim that binds:
- the action, tenant, project, checkout, card, version and fingerprint;
- the hash of the whole card version shown;
- the feedback text.

A payment above the threshold also asks for the amount to be retyped. An irreversible card shows "This cannot be
undone." and asks for those words. A card that is both gets both questions.

**Carrying a card out.** `inbox check` is the execution check. It passes only for an approved, unexpired card,
and only when the payload matches the approved fingerprint exactly. A mismatch voids the card. An approval past
its expiry lapses and the lapse is recorded.

## Exact counts (final code)

| Check | Result |
|---|---|
| Core vitest | **118 files, 5,130 passed**, 0 failed, 0 skipped, at `b5a64703` on main `150db4cd`. The core inbox tests are 39 across 2 files. |
| Agent vitest | **143 files: 142 passed, 1 failed; 4,776 tests passed, 11 skipped**, at `b5a64703`. `inboxCommand.test.ts` is 74/74 and `platformStop.test.ts` is 130/130. The one failed file is `tenantSidecar.test.ts`, and its 10 tests are 10 of the 11 skipped. It is **environmental**: its setup compiles `control-center`, whose dependencies are not installed in this worktree. |
| `npm run typecheck:all` | **exit 0** at `b5a64703` |
| Targeted validators (30) | **30/30 PASS** on the round 11 code, before the rebase; the full `npm run validate` on the rebased head is run by the coordinator: context-manager1a, memory-provenance1a, port-context1a, port-mcp1a, port-memory1a, port-providers1a, port-research1a, port-search1a, port-skills1a, provider-roles1a (141 mutations), resume1a, skills-adopt1a, tenant-contract1a, kernel-platform-stop1a (101), memory-owner-commands1a, tenant-principal1a, host-review-path1a, memory-exit-proof1a, memory-stores1a, port-computer1a, port-credit1a, proposal-door-wiring1a, technical-continuation1a, tenant-credentials1a, tenant-csp1a, worker-codex-implementer1a, worker-lifecycle-bounded1a, stage4-exit-proof1a, validate-no-secrets, validate-host-identity-boundary |

The full `npm run validate` was not run in this worktree; the parent session controls when the full suite
runs, because of the machine's memory. **No new validator was registered.** The design places the inbox
validator with the producers, in Phase 3, so the expected count stays **184**.

## Independent review: `codex-reviewer` (providerDistinct), fifteen rounds

Each round reviewed the worktree's uncommitted diff against `origin/main` `0ce023c1`, using the brief, through
the committed reviewer path (`resolveReviewer` → the Codex adapter). Sanitised transcripts are in `raw/`:
local paths are replaced by `<worktree>` and `<scratchpad>`, and thread ids are removed.

| Round | Verdict | Findings and what was done |
|---|---|---|
| 1 | REJECT | F1 an expired approval could still be carried out → the execution check enforces expiry. F2 a decision checked only its own card → the whole store is checked. F3 an irreversible payment got only the amount question → both questions. F4 long payload text was cut on screen → length limits, and the whole text is shown or nothing is decided. F5 a malformed expiry never expired → refused, and read as expired. F6 concurrent dedupe race → tenant write lock. |
| 2 | REJECT | F1 an amount question for every payment → **rebutted.** The brief had worded AC3 wrongly. Design §3.3 asks for the second confirmation only above the threshold or when irreversible, and a Phase 1 test pins this. The brief was corrected and the correction noted. F2 expired approvals were refused but not recorded → `lapseApproval`, recorded at check time and by the sweep. F3 removing the newest record and version together passed → the git anchor (any committed inbox file changed or removed refuses). F4 tests → added. |
| 3 | REJECT | F1 a list where text was expected was accepted → strict types and unknown keys refused. F2 an outcome recorded after expiry bypassed the lapse → the lapse is recorded and the reported outcome is kept in that record. F3 per-tenant threshold → **not built; needs Murad** (see below). F4 the decision bound only to the fingerprint → also bound to the hash of the whole card shown. |
| 4 | REJECT | F1 a forged approval appended with a consistent chain → legal-move table and decision provenance checked on read. F2 amounts past exact whole numbers → safe-integer checks and a ceiling. |
| 5 | REJECT | F1 the store's decide function trusts what its caller passes → **rebutted as a trust boundary** (below), with a test that only the inbox command imports it. F2 a rollback that was itself committed → no commit in the history may change or remove an inbox file. F3 the time was read before the lock → read again under the lock. F4 `show` and the decision prompt checked one card → they check the whole store. |
| 6 | REJECT | F1 the round 5 F1 point again → **same rebuttal.** F2 the time was read before the store checks → read after them. F3 git history simplification could hide a merge → `--full-history -m`. F4 detail values shown without their type → each detail shows "text", "number" or "yes/no". |
| 7 | REJECT | F1 loose expiry text (which `Date.parse` accepts) could carry terminal control text to the confirmation → times must be exact UTC instants, checked on entry and on read, and are never echoed raw. F2 a zone-less expiry meant different moments on different machines → same fix. |
| 8 | REJECT | F1 the write's own checks ran after the clock was read → the clock is read again just before an approval or outcome is written. F2 a sparse checkout could leave committed records out → every committed inbox file must be present. F3 decimal detail numbers could share a fingerprint → detail numbers must be whole; a decimal is written as text. |
| 9 | REJECT | F1 `JSON.parse` rounds `1.0000000000000001` to 1 before any check → the file text is read first, and any number written with a fraction or exponent is refused (`create` and `check`). F2 an assume-unchanged flag hides an edited committed record from `git diff` → each committed file's content is compared with its committed blob via `git hash-object`, which ignores index flags. This was checked against a real repository: the edit was hidden from `diff` and caught by the hash. |
| 10 | REJECT | F1 a payload with an inexact number was refused before the execution check, leaving the approval standing → it goes through the check as a mismatch, so the card is voided and recorded. F2 the last-moment expiry check skipped not-approve and feedback → every decision is included. F3 stored files were parsed before the inexact-number check → every file the inbox reads is checked first. |
| 11 | REJECT | F1 a payload file holding a bare JSON value (`"x"`, `5`, `true`) made the execution check throw → anything that is not an object is a mismatch, so the card is voided, never a crash. **This one-line fix came after the last round and was not re-reviewed.** It is pinned by a test over five bare values. |
| 12 | REJECT | On the branch rebased onto main `150db4cd`, covering the round 11 fix (no round 11 issue was raised again). F1 a forged but consistent approval written straight to the files → **rebutted**: this is the stated raw-writer limit below. F2 an outcome reported after the expiry sweep had already lapsed the approval was lost → it is kept, once, as one more `expired` version straight after the lapse, with the receipt in its audit record. F3 `show` called a carried-out card past its expiry "Nothing was done" → the status line follows the card's state. |
| 13 | REJECT | F1 an executor payload holding an `unreadable` key was taken for the internal marker, and an object value could throw before the void → the marker is a symbol key, which no JSON file can carry. F2 when `record` itself lapsed the approval, a second contradictory outcome was still accepted → the lapse and the late outcome are always two versions, so the once-only rule holds. |
| 14 | REJECT | F1 a deeply nested payload could overflow the stack while being fingerprinted, before the void → text nested past 16 levels is refused before parsing (`create`, `check`, every stored read), and any failure while comparing counts as a mismatch. F2 an outcome whose write crossed the expiry was refused and lost → the lapse and the reported outcome are recorded. |
| 15 | REJECT | The last round under the cap. F1 the checkout's identity was resolved before the prompts and not checked again → it is asked again after the last answer, and any change decides nothing. **Fixed with a test, not re-reviewed.** F2 the system adapter's `listDir` turns a read error into an empty listing, so unreadable folders can look like an empty inbox → **recorded as a stated limit** (below); `system.ts` is shared and was not changed. |

**Stopping rule.** Each round found narrower edge cases than the one before. After round 11, the coordinator
asked for a review of the rebased code (round 12) and allowed at most three more rounds after it, with real
defects fixed and rebuttals recorded. **The final recorded verdict is REJECT** (round 15). Its F1 got a fix
and a test, but no reviewer has seen that fix; its F2 is a stated limit.

Every round's findings are pinned by named regression tests in `inboxCommand.test.ts` and `batchAudit.test.ts`.

### The trust-boundary rebuttal (round 5 F1, round 6 F1)

`decideStoredCard` is an in-process seam, not an authorisation check. The owner is proved by `inbox decide`:
- an interactive terminal;
- the retyped code;
- the second confirmations.

A check inside the store would rest on what the caller passes. Code running in the same process could equally
write the store's files directly, so the check would add nothing. The real defences are:
- a test that only `commands/inbox.ts` imports the seam;
- the provenance checks on read, so a decision that `owner-terminal` did not make is refused;
- the committed git history.

Phase 3 wires producers. Its validator should hold this import boundary as a registered check.

### Stated limits

- **Uncommitted tail.** The git anchor covers committed records only. Records added since the last commit are
  protected by the hash chain alone. Removing the newest record and version together, before they are
  committed, is not detected.
- **Raw-writer forgery.** Someone who writes the files directly and forges a whole consistent chain, including
  `owner-terminal` as the decider, is caught only by git history and commit authorship. The store does not
  sign anything.
- **History rewrite.** A force push that rewrites git history is caught by the shared remote and pull-request
  review, not by the store.
- **A folder that cannot be listed looks empty** (round 15 F2). The system adapter returns an empty listing on
  a read error. The inbox then shows nothing to decide, and `decide`, `check` and `record` find no card,
  so nothing is decided or carried out. Committed records are still caught, because every file HEAD holds must
  be readable. Telling a failed listing from an empty one needs a change to the shared `system.ts`, which is
  left for a separate decision.
- **Clock gap.** The clock is read again just before a decision or outcome is written. Only the few steps between
  that read and the write remain.
- **Cost of every read.** Each read checks the whole tenant store and asks git about the committed history:
  `diff`, `log`, `ls-tree`, and `hash-object` in batches of 100 files. That is fine at Phase 2 sizes. A
  long-lived store will want a committed checkpoint, which belongs to a later phase.

## Differences from the design, and items for Murad

1. **Per-tenant money threshold (design §3.3, §12).** The design default of £500 applies to every tenant. No
   tenant settings file exists yet. Murad decides where a tenant's own threshold lives, and it lands when that
   file exists.
2. **One file per version.** The design describes "a versioned JSON store". This store uses one directory per
   card and one file per version, so it is append-only by construction and nothing is ever rewritten.
3. **The approval-machinery bridge is deferred to Phase 3.** The design puts producers there, including the phase
   engine's `approvalStore`. Phase 2 exposes the seams that bridge will use: `submitCard`, `executionCheck`
   (`inbox check`) and `recordStoredExecution` (`inbox record`).
4. **`.projectops/inbox/` is not gitignored.** The design calls it versioned state, and the git anchor depends on
   committing it. Live cards will therefore show up as uncommitted files, which matters for the clean-tree rule at
   phase closure. Murad decides the commit rhythm for live cards.
5. **The tenant registry is required.** The inbox refuses a checkout that the installation's tenant registry
   does not name. A live demo on `E:\ProjectOS` needs that checkout registered first.
6. **The Codex seat's `beyondReading` wrappers.** Rounds 1, 4 to 9, 12 and 13 reported one or more "tool_call: exec with
   no reported command" items. Under the PR #22 rule these count as beyond reading. The reviewer still returned a
   verdict each time. This is recorded, not changed.
