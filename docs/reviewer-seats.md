# Reviewer seats

Status: contract 10A (branch `a9g/c10a-seats`). This adds the shared machinery for more than one independent reviewer seat. It adds no
new seat, and it does not change `.projectops/project-config.json` or `.projectops/provider-roles.json`. With today's single reviewer,
behaviour is the same as before, apart from the corrected provider comparison and the extra fields on reviewer records.

## Why

On 25 December the Codex reviewer seat reached its subscription usage limit, and there was no substitute. No single seat should be a
point of failure. The seat is still the only thing that decides what the independent reviewer is; this document covers how a second
seat is chosen, kept, and recorded.

## What the loop does

1. **The seat list.** `execution.reviewerWorkerIds` may name an ordered list of authorised workers, primary first. When it is absent,
   the list is the single `execution.reviewerWorkerId`, exactly as before. When both are given, `reviewerWorkerId` must be the first
   entry. The loader refuses an empty or malformed list, an unknown worker, a repeated worker, the default implementer, an entry whose
   adapter cannot review, and, for a list longer than one, an entry whose kind is not in the provider table below.
2. **Provider identity.** A closed table in code maps each adapter kind to the provider that serves it:

   | Adapter kind | Provider |
   | --- | --- |
   | `claude-code-cli` | anthropic |
   | `codex-cli` | openai |
   | `codex-implementer-cli` | openai |
   | `antigravity-cli` | google |

   Any other kind has no provider. In a list longer than one, a seat on the implementer's own provider is passed over, so a Codex
   implementer is never reviewed by a Codex seat in a multi-seat list. A single configured seat keeps its old rule: it is recorded as
   not provider-distinct and is not refused.
3. **Selection (O5).** Before a review starts, the loop uses the first seat that is eligible and not marked limited. The seat that
   reviews is then pinned to the candidate (see below).
4. **Substitution (O5).** The loop moves to the next seat in one case only: the seat returned a typed usage-limit outcome before it
   produced any answer. Rejection, an ordinary failure, a timeout, a tool denial, a malformed answer and any unclear outcome never move
   a review. A substitution marks the seat, moves the pin, records the move with its reason, and tries the next seat. Each seat is tried
   at most once per call. When every seat is unavailable, the loop stops and names each seat and why.
5. **Limit marks (O7).** A mark is a small file per worker id, outside the checkout, written only from that typed outcome. It records
   when the mark was made, when it expires, and why. Expiry is the provider's stated reset time, capped at 24 hours, or 60 minutes when
   there is no usable reset time. A mark is expired once its expiry has passed, and also when the clock has gone back past the time it
   was made. Writes are atomic (a temporary file renamed over the name). A corrupt or unreadable mark is treated as no mark, with a loud
   warning, so a damaged file never moves a review. Skipping a seat never extends its mark.
6. **The seat pin (O6).** The first time a seat is asked about a candidate, the loop writes the choice to a pin file outside the
   checkout, named by session id, and created exclusively. The pin records the candidate digest, the base commit, the seat, whether
   that seat has answered, and any moves. A later pass for the same session and candidate, whether a restart, a retry, a resume, a
   review-only pass, a limit expiry or a reordered list, uses the same seat. A seat that has answered never moves. A pin that cannot be
   read or is malformed stops the review for the owner; it is never replaced.
7. **Correction rounds.** A changed candidate is a new obligation, and the loop may choose a seat afresh. The record then names the
   previous round's seat if it differs, so the gatekeeper can see the change.
8. **Records (O8).** Every reviewer record names the reviewer's worker id and kind, both providers, `providerDistinct`, the gatekeeper's
   provider overlap, and, where they happened, the moves and the previous round's seat. The run log names the seat and the overlap.
   Records written before this change still parse.

Every new dispatch honours the platform stop, checked before the substitute is asked. The existing one same-seat repeat after a lost
answer stays on the same seat, through the pin.

## The gatekeeper overlap (O4)

Card 92a ruled that the rule "the gatekeeper's provider must differ from the reviewer's provider" (Card 43) binds only automatic
gatekeeper seats. Today's gatekeeper is interactive: ChatGPT, through the owner. It therefore excludes no reviewer. The overlap is still
visible. The configured decider (`transport.decidedBy`) is mapped through a closed table (`ChatGPT` maps to openai). The reviewer record
then says whether the gatekeeper shares the reviewer's provider: `true`, `false`, or `unknown` when either side cannot be mapped. An
unmapped gatekeeper is never refused in interactive mode.

`automaticGatekeeperExcludes` in `reviewerSeats.ts` is the one place an automatic mode would enforce the exclusion. It fails closed. No
automatic mode exists, so nothing calls it to refuse a seat today.

## Card history

- Card 90b (a browser chat reviewer) was withdrawn by Card 92b. It is not a reviewer seat and is not on the list.

## Qualification checklist for a new reviewer seat

A new reviewer seat must pass all ten points before an owner enablement card is raised. The card is the owner's decision; nothing in the
loop enables a seat on its own.

1. Terms and flat billing are checked for the seat's provider, and the seat uses a subscription, never an API key or a metered route.
2. The seat's adapter kind is in the closed provider table, with the correct provider.
3. The seat writes nothing inside the checkout and nothing outside ProjectOS's own state folders.
4. The seat reaches no network beyond its own provider, loopback included.
5. The seat's tool use and denials are visible in its output, so a denied attempt is never silent.
6. Answer integrity is unchanged: the nonce, the verdict marker and the denial checks apply to this seat exactly as to the others.
7. A usage limit is classified only from the provider's own structured failure channel, and candidate text, command output and
   assistant messages cannot produce one. A known-bad fixture (text that says "usage limit reached") is rejected, and a known-good
   fixture is handled.
8. The CLI version is pinned, and the seat is re-qualified whenever that version changes.
9. The adapter's classification has a test for each claim it makes.
10. The owner's enablement card records the qualification.

## Clearing a limit mark

The mark for a worker is the file `reviewer-limits/<workerId>.json` in ProjectOS's installation-state folder. The owner clears a mark by
deleting that file. This is the smallest thing that works, so no command is added for it. Pin files (`reviewer-seats/<sessionId>.json`)
are never deleted to make a review run. Delete one only when the session is abandoned, and say so in the run log.

## Honest limits

- **No seat classifies a usage limit yet.** The typed outcome exists, and the loop handles it. The Codex adapter does not produce it:
  its `turn.failed` frames carry only a message string, and no captured usage-limit frame is in the fixtures, so no format has been
  guessed. This is an open item: a real captured limit message from the owner is needed before the classification is written.
- The state files are tamperable by the owner's own account. That is accepted in the threat model.
- A clock that has gone back treats a mark as expired, as the rule above says. That is deliberate: a mark whose time cannot be trusted
  does not hold a seat out.
