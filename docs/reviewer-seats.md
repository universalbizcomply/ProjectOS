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
   reviews is then pinned to the candidate (see below). A single seat is pinned too, whenever ProjectOS's state folder outside the
   checkout is usable; without one, a single seat reviews as it did before and the run log says no pin could be kept.
4. **Substitution (O5, R2, R3, R4).** The loop moves to the next seat in one case only: the seat returned a usage limit, and that
   limit came from the FIRST dispatch this seat was given for this candidate, with no answer in it. The pin records each dispatch as in
   flight before the seat is asked, so the loop can tell. A limit on a repeat, on a later section, or after an answer stops the review
   on that seat: it is marked, and no other seat is asked. Rejection, an ordinary failure, a timeout, a tool denial, a malformed answer,
   a refusal that says it answered, and any unclear outcome never move a review. Before a move, the candidate, base, brief and assigned
   files must be exactly those the review began with, checked before and after the platform-stop check; any drift stops the review. A
   substitution marks the seat, moves the pin, records the move and the seats passed over with their reasons, and asks the next seat.
   Each seat is tried at most once per review. When every seat is unavailable, the loop stops and names each seat and why.
   If the pin cannot be written, the review stops, and no seat is asked afterwards.
5. **Limit marks (O7).** A mark is a small file per worker id, outside the checkout, written only from that typed outcome. It records
   when the mark was made (the host's clock, read when the limit is observed), when it expires, and why. Expiry is the provider's stated
   reset time, capped at 24 hours, or 60 minutes when there is no usable reset time. A mark is expired once its expiry has passed, and
   also when the clock has gone back past the time it was made. A mark must hold a marking time and a later expiry no more than a day
   after it; any other mark is malformed. Writes are atomic (a temporary file renamed over the name, removed if the rename fails). A
   corrupt, malformed or unreadable mark is treated as no mark, with a loud warning, so a damaged file never moves a review. Skipping a
   seat never extends its mark. Availability is judged with the clock at each selection, not the clock at the start of the review.
6. **The seat pin (O6).** The first time a seat is asked about a candidate, the loop writes the choice to a pin file outside the
   checkout, named by session id, and created exclusively. The pin records the candidate digest, the base commit, the seat, whether
   that seat has answered, and any moves. A later pass for the same session and candidate, whether a restart, a retry, a resume, a
   review-only pass, a limit expiry or a reordered list, uses the same seat. A seat that has answered never moves, and an answer is
   recorded before anything can move: a refusal that says it answered counts, and so does a verdict that parsed and a kept
   answer. A pin is read first, always, so a configured list that changed cannot supersede an established review. The checkout never
   chooses a seat: a reviewer record or kept section in it is never read for a seat. When no pin exists for the session at all but the
   checkout holds a reviewer record or kept section for the session (an earlier review, begun before pins), the review is held to the
   primary seat, its round is marked `noSubstitution`, and a limit on it stops the review. A pin that cannot be read, has no round, or
   holds a malformed round or move stops the review for the owner; it is never replaced. Timestamps in marks and pins must be canonical
   (`YYYY-MM-DDTHH:mm:ss.sssZ`, the form `toISOString` writes), so an impossible date or a time without milliseconds is malformed.
   When the host gives a state folder that cannot be used (inside the checkout, or empty), the review stops, for one seat as for many.
   Only a host that gives no state folder at all keeps the single-seat legacy operation (residual C10A-RA below).
7. **Correction rounds.** A changed candidate is a new obligation, and the loop may choose a seat afresh. The record then names the
   previous round's seat if it differs, so the gatekeeper can see the change.
8. **Records (O8).** Every reviewer record names the reviewer's worker id and kind, both providers, `providerDistinct`, the gatekeeper's
   provider overlap, and, where they happened, the moves (`seatSubstitutions`), the seats passed over (`seatSkips`) and the previous
   round's seat. The run log names the seat and the overlap.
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

- **Only the Codex adapter classifies a usage limit (O1), and only an exact stream.** `codex-cli` reports one only when every
  non-empty stdout line is a JSON object and the lines are, in this order and with nothing else: one `thread.started` with a
  `thread_id`, one `turn.started`, one `error` whose message is the usage-limit text ("You've hit your usage limit", either apostrophe),
  and one `turn.failed` whose error message is that text. Any other line, any repeat or missing frame, or any item or completion
  frame is an ordinary failure. The classification is made whatever the exit code: a real limited run exits non-zero.
  The reset time is read from "try again at <Mon> <D><ordinal>, <YYYY> <h>:<mm> AM/PM" (for example "Mar 3rd, 2027 9:15 PM") as LOCAL
  time, since the CLI gives no zone; a text that
  does not parse gives no reset time. The 24-hour clamp and the 60-minute default apply either way. The message and its URLs are not
  stored. No other adapter classifies a limit yet; a limit from one of them is an ordinary failure until its own fixtures exist.
- **Ordinary sectioned reviews keep no durable sections.** Kept sections exist only for a review-only pass. In an ordinary sectioned review,
  "resume on the same seat" keeps the seat and the pin, but it does not keep the earlier sections' answers: those are asked again.
- **A dispatch that never resolves counts as answered.** The pin records a dispatch in flight before the seat is asked. If the process
  ends before the outcome is written, the next pass treats that seat as possibly answered: it does not move, and the review stays on
  the same seat.
- The state files are tamperable by the owner's own account. That is accepted in the threat model.
- **C10A-RA (accepted, Card 93, 26 Dec 2026).** A single-seat project whose host gives no ProjectOS state folder at all has no pin, as
  on main: a different single reviewer committed by the owner reviews. An unusable folder, an unreadable pin, or a failed pin write
  still stop the review.
- **C10A-RB (accepted, Card 93, 26 Dec 2026).** A review started before this machinery has no pin. It continues on the project's primary
  configured seat, and that round is not eligible for substitution.
- **C10A-RC (accepted, Card 94, 26 Dec 2026; ChatGPT chat dissents).** A review that already has a pin, on a host that later
  provides no state folder at all (for example the application-data location is missing or invalid), falls back to the single-seat
  mode of C10A-RA: with a committed configuration naming a different single reviewer, that reviewer is asked and the earlier pin is
  not seen. Both triggers are in what the threat model trusts (the host and the owner's committed configuration); no candidate
  content or model answer can cause either. Closing it fully means refusing every review on a host with no state folder.
- A clock that has gone back treats a mark as expired, as the rule above says. That is deliberate: a mark whose time cannot be trusted
  does not hold a seat out.
