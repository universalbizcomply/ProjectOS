# Smart harness design

Status: proposal for Murad's decision card (issue #14, instruction on harness efficiency). Design and measurement only. This phase changes no runtime behaviour of the loop, the model broker or any validator. The baseline behind it is in `docs/evidence/SMART-HARNESS-20261222/`.

## Part 1: in plain English

**What the harness is.** Every time ProjectOS asks a model to do work (write code, review a change, decide something), it sends context and gets tokens back. The harness is the code that decides what to send, to whom, how often, and when to stop. Efficiency means getting the same governed result with fewer tokens and fewer model turns, and in less time.

**What we measured.** Without calling any model, we counted the tokens of every recorded run we could find: 59 model runs in total, about 9.7 million input tokens, of which 87% were served from the provider's cache. The bulk comes from the Codex reviewer. A governed PR cost between 0.57 million and 3.44 million input tokens, depending on how many review rounds it needed (4 to 16). Each review re-reads context many times, so the reviewer's bill is driven by the number of rounds and by the size of what it re-reads, not by the size of the change.

**What that means.**
- The cheapest win is fewer rounds. The two PRs that finished in 4 and 6 rounds used 0.57 and 0.96 million input tokens. The inbox Phase 2 PR (15 rounds) and the unmerged speed fix (16 rounds) used 3.4 and 3.4 million. A round budget with an owner card at the sixth round would have capped those numbers directly.
- The second win is smaller, cleaner input per round: give each reviewer a slice (the changed files, the acceptance criteria, the open findings from the last round) instead of letting it re-read the world.
- Cheap-model routing for small chores (summarising, extracting, classifying) is a design we can only size once chores are logged. Today they are not logged at all.
- The biggest hole in the data is us. The session that writes each PR, and any implementer run, leave no usage record. The Codex adapter parses the usage in its event stream and then discards it. Until that is fixed, every per-PR total here is a reviewer-only total.

**What Murad decides** (details in Part 6): the proposed per-PR and per-decision targets; the round budget; whether chores may use a zero-cost local model now; whether usage records are committed as sanitised summaries; and whether to start Phase 2 (instrumentation).

## Part 2: the baseline

Source: `docs/evidence/SMART-HARNESS-20261222/usage-baseline.json`, produced by `projectos/scripts/usage-baseline.mjs` (zero model and network calls). Tokens and turns only. No money is counted.

Totals across all 59 counted runs:

| | Input | Cached input | Output | Turns | Tool calls |
|---|---:|---:|---:|---:|---:|
| All recorded runs | 9,690,492 | 8,421,059 (cache-hit 86.9%) | 56,306 | 61 | 1,507 |

By seat:

| Seat | Runs | Input | Cached | Cache-hit | Output | Turns | Tool calls |
|---|---:|---:|---:|---:|---:|---:|---:|
| Codex reviewer (ChatGPT subscription seat) | 54 | 9,537,733 | 8,338,588 | 87.4% | 56,061 | 54 | 1,507 |
| Claude Code local seat (seat tests only) | 4 | 140,205 | 82,471 | 58.8% | 215 | 6 | 0 |
| Antigravity seat (seat test only) | 1 | 12,554 | 0 | 0% | 30 | 1 | 0 |

Claude's input includes cache-creation tokens (57,722), so its cache-hit ratio is lower by construction.

By PR or phase (reviewer seat unless noted):

| Series | Reviews (turns) | Input | Cached | Cache-hit | Uncached input | Median uncached per review | Output | Tool calls |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| PR #26 (provider roles) | 4 | 570,755 | 510,150 | 89.4% | 60,605 | 17,470 | 3,108 | 88 |
| PR #27 (cargo lock refresh) | 6 | 959,636 | 863,987 | 90.0% | 95,649 | 15,406 | 6,237 | 189 |
| PR #30 (decision inbox Phase 2) | 15 | 3,417,680 | 2,932,010 | 85.8% | 485,670 | 30,819 | 19,484 | 360 |
| PR #31 (Codex reviewer read events) | 6 | 878,718 | 738,127 | 84.0% | 140,591 | 24,751 | 6,813 | 156 |
| Speed benchmark fix (branch, unmerged, no PR number) | 16 | 3,442,727 | 3,068,913 | 89.1% | 373,814 | 23,167 | 19,169 | 690 |
| A9G bootstrap seat tests (no PR) | 12 runs | 420,976 | 307,872 | 73.1% | 113,104 | n/a | 1,495 | 24 |

All governed reviews together: 47 reviews, 9,269,516 input, 8,113,187 cached (87.5%), 54,811 output. Median input per review 188,044; mean 197,224; maximum 494,594.

Reading the table:
- Cache-hit is high (84% to 90%) on every series. The provider is already caching the repeated prefix. The cost is that the prefix is large and re-sent every round.
- Uncached input per review is small (15k to 31k median). Almost all the input is cached re-reading.
- Tool calls per review average about 32 (1,483 across 47 reviews). Each reviewer re-opens files it has read before.

### What the baseline can and cannot say

- Turns are reviewer turns, one per review. The number of model steps inside a turn is not recorded. Tool calls are a proxy for steps, and they are not the same thing: 32 calls per review at 188k input per review implies about 6k input per step, which is too small for a full brief plus files, so tool calls are not one model step each. This is a gap to close in Phase 2, not a number to rely on.
- The cache-hit ratio uses different conventions per provider (counting rules are in the `counting` block of the JSON). Claude's input total includes cache writes. Antigravity's input is assumed to include cache reads.
- Output is as recorded. For Codex, reasoning tokens are reported separately and assumed to be inside output.
- Tokens are not money. Claude records carry `total_cost_usd`; it is excluded on purpose, since subscription seats have no metered price in `.projectops/provider-roles.json`.
- Subscription quotas are not visible in any record. "Free tier viability" below is a token proxy, not a quota check.

## Part 3: the eight points, technical detail

For each point: what ProjectOS does today (file references), the gap, the design, the first concrete step, where it lives in the broker, and how it is measured. Paths are repo-relative.

### 1. Context slicing and compression

**Today.**
- The worker brief is capped at 16,000 characters (`MAX_BRIEF_CHARS` in `projectos/agent/src/loop/brief.ts`).
- Claude Code and Codex implementer seats can read a context file by pointer rather than inline (`CONTEXT_POINTABLE_KINDS`, `pointerInstruction` in `projectos/agent/src/loop/adapters/claudeCodeCli.ts`).
- A compaction account exists for brokered agents: a trigger ratio, a per-agent window and two strikes before automatic compaction stops (`projectos/core/src/context/accounting.ts`).
- The Codex reviewer prompt is built in `codexReviewPrompt` (`projectos/agent/src/loop/adapters/codexCli.ts`). The reviewer reads the repository itself, inside a read-only sandbox.

**Gap.** The reviewer gets the brief and then reads the changed files, the validators and the evidence folder for itself. Every read is another model step that re-sends the growing context. No round sees a slice. Each review is a new Codex thread (one `thread.started` per stream), so nothing carries round 1's findings forward except what the brief says. The cache hides most of the cost (84% to 90% hit), but the bill is still the number of steps times the prefix.

**Design.**
- Reviewer input = a slice manifest: the changed hunks with their file paths, the acceptance criteria for the phase, the names of files the reviewer may open, and nothing else by default.
- Round 2 onward adds a findings ledger: each finding from the previous rounds with its id, severity and status (fixed, disputed, open). The reviewer re-reviews only the open ones and the new diff. It does not get the full previous review text.
- Subagent or tool results are summarised before they enter the next step, and only the summary is kept (a compression step, which is a chore; see point 2).
- Never re-send tool definitions or whole files by default. A file enters the context only when the slice names it.

**First concrete step.** Record, per review, the list of files read and the bytes of brief sent (Phase 2 usage record, below). Then compare input per review on PR #30 (15 rounds) against the findings ledger in a dry run. No runtime change until that comparison exists.

**Where in the broker.** `buildWorkerBrief` in `projectos/agent/src/loop/brief.ts` (slice and ledger are built here, before dispatch). The role's route is chosen in `projectos/core/src/modelBroker/roleRegistry.ts`. The compaction account in `projectos/core/src/context/accounting.ts` is the existing mechanism for brokered (API) agents and does not apply to the subscription seats.

**Measured by.** Input tokens and files read per review, round by round, from the usage record. Target and comparison in point 8.

### 2. Cheap-seat routing for chores

**Today.**
- `projectos/core/src/modelBroker/roleRegistry.ts` names three roles: `implementer`, `reviewer`, `gatekeeper`. Each has one worker. There is no chore role.
- `.projectops/provider-roles.json` prices the implementer (`claude-local`) and reviewer (`codex-reviewer`) as `unmetered`, so no cost is recorded for them. The gatekeeper is `metered` on a committed rate card.
- `projectos/agent/src/modelBroker/localModels.ts` exists, so a local model path is already in the code base.
- The broker's `callModel` (`projectos/core/src/modelBroker/callModel.ts`) records cost and usage for metered calls into the gatekeeper cost ledger. Subscription calls record nothing.

**Gap.** Summarising, compressing, extracting and classifying run inside whichever seat is already open, so they are paid at judgement-seat rates or not recorded at all. There is no role for them, no route, and no cost record to justify one.

**Design.**
- Add a `chore` role with capabilities `summarise`, `compress`, `extract`, `classify`. It is never the reviewer or the gatekeeper.
- Routes, in order: (a) a local model (zero money cost, time cost measured); (b) a metered cheap model, only with Murad's card for that budget line; (c) never a subscription seat. Subscription seats stay for the owner's own running and for judgement.
- Routing is by a fixed table per chore type, not by a learned policy, until a month of chore usage exists.

**First concrete step.** Log chores as usage records with `role: chore` and no routing change. Decide the local-model trial after one month of data.

**Where in the broker.** `roleRegistry.ts` (new role and capabilities), `.projectops/provider-roles.json` (new route entry, `cost.class` metered or unmetered), `callModel.ts` (route selection).

**Measured by.** Chore calls, tokens and wall-clock per chore type, and the share of total tokens they represent. A chore route is only worth adding if its share is material.

### 3. Deterministic code and templates before model calls

**Today.**
- The validators are deterministic code: 184 validators run from `projectos/validators/validate-all.cjs`. `validate-no-secrets.cjs` is a regex scan with no model.
- The reviewer's "beyond reading" check (`beyondReading` in `codexCli.ts`) is already deterministic: it flags commands that leave the checkout.
- Briefs are built from a schema (`BRIEF_SCHEMA_VERSION`, `buildWorkerBrief`), not free text.

**Gap.** A review is spent on a candidate that a deterministic check could have rejected (a failing validator, a secret pattern, a file outside scope). Those rejections cost a full reviewer turn each. The baseline cannot yet count how many of the 47 governed reviews were rejections that code could have caught; the verdicts are in the rounds files and the count is a Phase 3 task.

**Design.**
- Run the deterministic gates first (scope check, secret scan, the phase's declared validators). Dispatch the model review only on a candidate that passes them.
- Keep briefs as fixed templates with slots. Only the slots vary; the template text is byte-stable, which also helps the cache (point 4).
- A gate failure is recorded as a usage record with `turns: 0` and a reason, so the saving is visible.

**First concrete step.** Count, from the committed round records, how many REJECT verdicts cited a file-scope, secret or validator issue. That tells us the size of the saving before anything is built.

**Where in the broker.** Before `codexReviewArgv` and `readCodexEvents` in `projectos/agent/src/loop/adapters/codexCli.ts`, in the loop runner (`projectos/agent/src/loop/runner.ts`).

**Measured by.** Reviewer turns avoided (gate failures), and the reviewer turns that still ended in a deterministic-class finding.

### 4. Caching of repeated context and results

**Today.**
- The provider caches prompt prefixes. Codex reports `cached_input_tokens` (87% of input on the reviewer seat). The broker prices cache reads separately (`projectos/core/src/modelBroker/pricingTiers.ts`, `committedPricing.ts`).
- A result cache exists for validators: `projectos/speed/validation-cache.cjs` keys on source hashes, declared inputs and environment, and it never caches model output. It fails toward running the validator.
- The review rounds already record `candidateDigest` (`docs/evidence/CODEX-REVIEWER-READ-EVENTS-20261221/raw/review-rounds.json`).

**Gap.** Nothing caches a model result keyed by candidate. A re-review of an unchanged candidate is a new paid turn. Prefix stability is not verified: the brief can change between rounds in ways that break the provider cache.

**Design.**
- Static prefix first and byte-stable: role instructions, acceptance criteria, tool and sandbox description. Variable parts last (the slice, the findings ledger).
- Result cache keyed by (candidate digest, reviewer prompt digest, reviewer version). A hit returns the stored verdict and costs zero turns. Any change to the candidate or the prompt is a miss. No cached verdict is ever used for an approval without the owner's card still being open.
- Retries reuse the stored request digest rather than re-sending a changed one.

**First concrete step.** Measure prefix stability: for each series, compare the first N bytes of consecutive briefs. This is a read-only check on the recorded briefs (`docs/evidence/*/raw/*brief*.md`), no runtime change.

**Where in the broker.** `buildWorkerBrief` (prefix ordering), `projectos/core/src/modelBroker/requestKey.ts` (the request key already exists; the result cache would key on it), and the loop's dispatch step.

**Measured by.** Cache-hit ratio per series (already in the baseline), and hits per series once the result cache exists.

### 5. Early stop, bounded retries and no looping

**Today.**
- The broker's retries are bounded: `RETRY_ATTEMPT_CEILING = 5` (`projectos/core/src/modelBroker/retry.ts`), with an exponential cooldown from 60 seconds to 4 hours (`projectos/core/src/modelBroker/cooldown.ts`).
- Correction attempts are counted (`attemptsRemaining` in `projectos/agent/src/loop/correctionBoundary.ts`).
- I found no cap on the number of reviewer rounds in `projectos/agent/src/loop/`. The baseline shows the result: 15 rounds on PR #30 and 16 on the speed fix.

**Gap.** Retries are bounded, review rounds are not. A review loop can run until the findings run out, which on the two long series meant 15 and 16 full reviews.

**Design.**
- Stop when the verdict is APPROVE, or when only nits remain (the nit rule is already the reviewer's convention).
- Round budget per governed PR: a soft stop at round 6 (the card asks Murad whether to continue, with the open findings listed), and a hard stop at round 8 unless Murad approves more on the card.
- Retry budget per review: unchanged (5 attempts, backoff). A repeated identical failure stops, it does not retry.

**First concrete step.** Add a `round` field and the open-finding count to the usage record. No stop rule until the record exists. The 6-round soft stop is a proposal (Part 4).

**Where in the broker.** The loop runner (`projectos/agent/src/loop/runner.ts`), before the next review is dispatched; the card is written by the existing decision inbox (`projectos/agent/src/commands/inbox.ts`).

**Measured by.** Rounds per PR, findings opened and closed per round, and reviews after round 6.

### 6. Cost tracking per decision and per PR

**Today.**
- The gatekeeper cost ledger (`projectos/core/src/gatekeeperCostLedger.ts`) stores integer micro-USD per request, phase, project and month, with a warning threshold and a hard stop. It is metered only.
- Subscription seats record nothing. The Codex adapter parses the reviewer's event stream (`readCodexEvents` in `codexCli.ts`), reads `turn.completed`, and does not keep the `usage` object. The Claude adapter (`projectos/agent/src/loop/adapters/claudeCodeCli.ts`) keeps no usage either.
- Usage was therefore only recoverable from raw event streams kept outside the repository. This is why the baseline has gaps (Part 4).

**Gap.** No per-PR or per-decision token record exists for any seat. The inbox card has no usage field. The Atlas research on branch `a9g/atlas-decode` (PR #34) makes the same point: ProjectOS's ledger does not yet tie cost to a PR or an inbox decision.

**Design.** One usage record per model call, appended to a per-phase file under `.projectops/usage/` (location to confirm in Phase 2, alongside `gatekeeper-ledger.json`). Format below. The inbox card's `cost` field shows the tokens and turns of the decision's series. Money is shown only for metered routes.

**Usage record format** (per call):

```json
{
  "schema": "projectos.usage/1",
  "requestHash": "sha256 of the request id, never the id",
  "seat": "codex-reviewer | claude-local | antigravity | gatekeeper | chore",
  "role": "implementer | reviewer | gatekeeper | chore",
  "phase": "phase label",
  "project": "project label",
  "pr": 30,
  "round": 3,
  "startedAt": "ISO-8601", "endedAt": "ISO-8601", "wallClockMs": 0,
  "tokens": { "input": 0, "cachedInput": 0, "cacheWrite": 0, "output": 0, "reasoning": 0 },
  "turns": 1,
  "toolCalls": 0,
  "outcome": "APPROVE | REJECT | CONCERNS | refused | error | timeout | gate-failed",
  "retry": 0
}
```

Fields are the ones the baseline script already reads, plus timing and outcome. `input` is the total input including cached and cache writes, with the convention stated per seat in the baseline's counting block.

**First concrete step.** Phase 2: `readCodexEvents` keeps the `usage` object from `turn.completed` and writes one usage record. The adapter's return shape is unchanged for callers.

**Where in the broker.** `projectos/agent/src/loop/adapters/codexCli.ts` and `claudeCodeCli.ts` (write the record), `projectos/core/src/modelBroker/callModel.ts` (metered calls already record through the ledger).

**Measured by.** Per decision and per PR totals computed from the records, not from the raw streams.

### 7. Measurement in every evidence pack

**Today.** Evidence packs carry verdicts and timings: the speed pack on branch `a9g/speed-benchmark-fix` reports per-validator milliseconds (a whole sweep of 184 validators at 2,084,028 ms, about 34.7 minutes). No pack carries a token table.

**Gap.** Tokens and turns by seat are not in any pack, and wall-clock per model round is not recorded (no timestamps in the streams or the committed records).

**Design.** Each evidence pack has a `usage.json` produced by the same script as this baseline, and a table in its README: tokens in, cached, out; turns; tool calls; wall-clock for validation and for each review. Exact counts, not estimates.

**First concrete step.** This phase's `usage-baseline.json` is the template. Its counting block states the conventions, so a new pack can reuse it.

**Where in the broker.** Not a runtime change: the script reads records. It lives in `projectos/scripts/`.

**Measured by.** The evidence pack itself: a pack without the usage table fails review under this design (a rule for Murad to confirm).

### 8. Free-tier viability: targets

**Today.** The reviewer runs on the owner's ChatGPT subscription seat, the implementer on the owner's Claude login, and the Antigravity seat on a Google AI Pro subscription. None of them have a metered price in `.projectops/provider-roles.json`, so there is no money target to measure against. The records show tokens only, and the subscription quota is not in any record.

**Proposal.** Targets are in tokens and turns, derived from the baseline. Money is out of scope for this phase.

- Per governed PR (all seats recorded; today only the reviewer seat is recorded, so this is a reviewer-seat target until point 6 lands):
  - at most 1.0 million input tokens in total;
  - at most 150,000 uncached input tokens (input minus cached);
  - at most 6 reviewer turns.
- Per decision (one owner card): the same numbers. One card is one governed PR series.
- Per review (secondary): median input at or below 250,000 (today 188,044); median uncached at or below 30,000 (today 15,000 to 31,000 by series).

**Where today's series stand against the proposal.**

| Series | Input ≤ 1.0M | Uncached ≤ 150k | Turns ≤ 6 |
|---|---|---|---|
| PR #26 | yes (571k) | yes (61k) | yes (4) |
| PR #27 | yes (960k) | yes (96k) | yes (6) |
| PR #31 | yes (879k) | yes (141k) | yes (6) |
| PR #30 | no (3.42M) | no (486k) | no (15) |
| Speed fix (unmerged) | no (3.44M) | no (374k) | no (16) |

Three of five series meet every target. The two that miss are the two that ran past 14 rounds. The targets therefore say nothing about per-review cost; they say the round count is the thing to control.

**Why these numbers.** The 1.0 million figure is the median governed PR total (960k, PR #27) rounded up. The 150,000 uncached figure sits above three of the five series. The 6-turn figure is the median round count. All three are proposals for Murad to accept or change.

## Part 4: limits, stated plainly

- Only the reviewer seat has records, and only for the runs whose streams survive (the JSON's `missing` block lists the rest). The session that writes each PR, the implementer runs and the chores are not counted at all. Per-PR totals here are reviewer totals.
- Turns are reviewer turns (one per review). Model steps inside a turn are not recorded. Tool calls are a proxy and do not map one to one onto steps.
- Five review series and one owner. This is a small sample. It does not show how review cost behaves on other projects.
- Raw event streams are not committed. The baseline script reads them from a local folder when one is given, and without it counts only the committed records (29 runs, 4.18 million input). The committed records hold only the final approval round for PR #26 and PR #27.
- The speed fix's 16 rounds are on an unmerged branch and have no PR number. It is labelled as such.
- Tokens are not money. Subscription quotas are not visible.
- Wall-clock per round is not recorded. Validation wall-clock is in the speed pack on its branch (34.7 minutes for the whole sweep), not in this baseline.
- Cache-hit ratios use each provider's convention. They are comparable within a seat, not across seats.
- Quality is not measured. Fewer rounds may miss findings. The design must show that the round budget does not let real defects through: the findings ledger and the owner card are the checks, and Phase 5 must test them against the 15- and 16-round series.
- Nothing here is adopted. Each phase changes runtime behaviour only after its own decision card.

## Part 5: implementation order after this phase

Each phase is a separate governed phase with its own card. None changes behaviour until its card is approved.

1. **Phase 1 (this PR):** design and baseline. No runtime change.
2. **Phase 2: instrument.** Adapters persist one usage record per call (point 6). Usage files under `.projectops/usage/`. Wall-clock and round numbers recorded. No change to what is sent to any model. Done when a new review writes a record that the baseline script reads.
3. **Phase 3: gates and cache measurement.** Deterministic gates before dispatch (point 3); prefix-stability check (point 4); count of gate-class rejections from the records. Measurement only if the card asks.
4. **Phase 4: slice and findings ledger.** Reviewer slice manifest and round 2+ findings ledger (point 1), behind a flag, with a dry run on PR #30's rounds before it is turned on.
5. **Phase 5: round budget and result cache.** Soft stop at round 6 and hard stop at round 8 with the owner card (point 5); result cache keyed on candidate digest (point 4). Tested against the 15- and 16-round series.
6. **Phase 6: chores.** `chore` role, local-model trial, and a metered route only with a card (point 2).
7. **Phase 7: evidence-pack rule.** Usage table required in every evidence pack (point 7), once Phases 2 and 3 have produced it on at least one real phase.

## Part 6: decisions for Murad

1. Accept or change the proposed targets in point 8 (1.0M input, 150k uncached, 6 turns per governed PR).
2. Accept the round budget: soft stop at round 6 with a card, hard stop at round 8 unless approved.
3. Chores: allow a zero-cost local model trial now (Phase 6), with any metered cheap route waiting for a card.
4. Usage records: keep them local under `.projectops/usage/`, committing only sanitised per-phase summaries, or commit the records too.
5. Start Phase 2 (instrumentation) after this card is approved.
6. Confirm that an evidence pack without the usage table fails review.
