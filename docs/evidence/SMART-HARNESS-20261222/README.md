# Smart harness: usage baseline (SMART-HARNESS-20261222)

Evidence for `docs/smart-harness-design.md`. The file `usage-baseline.json` is the sanitised output of `projectos/scripts/usage-baseline.mjs`. It holds counts and logical labels only: no ids, prompts, raw events or absolute local paths.

## What the script does

- Reads files only. It makes no model, network or provider call and reads no environment variables.
- Normalises each usage object to input (including cached and cache writes), cached input, cache write, output and reasoning tokens, plus turns and tool calls.
- Cache-hit ratio = cached / input, per the conventions in the output's `counting` block.
- Removes duplicates: a stream whose seat and token counts equal a committed record's is counted once, from the committed record. The skipped entries are listed in `duplicatesSkipped`.
- Output is deterministic. The same inputs give a byte-identical file (checked by running twice).

## Run it

```
node projectos/scripts/usage-baseline.mjs --streams <folder of raw streams> --out docs/evidence/SMART-HARNESS-20261222/usage-baseline.json
node projectos/scripts/usage-baseline.mjs --self-check
```

Without `--streams`, only the committed records are counted (29 runs, 4,184,320 input tokens). The committed file was produced with the raw-stream folder, which is not in the repository and is not committed.

## Self-check

`--self-check` runs assertions on in-memory fixtures: the three seat conventions (Codex, Claude, Antigravity), the stream parser (turn counts, tool calls, a malformed line), the rule that cached input may not exceed input, and the aggregation (sums, cache-hit ratio, median, and null ratio when input is 0). It exits non-zero on failure. Last run: `usage-baseline self-check: PASS`.

## Records counted

Committed (read from the repository):
- `docs/evidence/INBOX-PHASE2-20261221/raw/codex-review-round1.json` to `codex-review-round15.json` (PR #30, 15 reviews).
- `docs/evidence/A9G-POSTMERGE-REVIEW-20261221/raw/pr26-review-round4-APPROVE.json` and `pr27-review-round6-APPROVE.json` (the final approval rounds of PR #26 and PR #27).
- `docs/evidence/A9G-BOOTSTRAP-20261221/raw/`: 12 seat tests (Codex: `codex-reviewer-elevated-relative-path`, `codex-reviewer-without-elevated-mode`, `extension-codex-seat-plain`, `live-adapter-review-exec-wrapper-neutral`, `live-adapter-review-fullpath-prompt`, `live-configured-codex-reviewer`, `standalone-codex-reviewer-argv-fullpath`; Claude: `extension-claude-seat-plain`, `extension-claude-resume`, `extension-claude-reviewer-argv`, `standalone-claude-reviewer-argv`; Antigravity: `antigravity-seat-plain`).

Raw streams (from the local stream folder, by the names in the script's manifest):
- PR #26: `review-pr26.jsonl` (round 1) to `review-pr26-r4.jsonl`. Round 4 is a duplicate of the committed record and is skipped.
- PR #27: `review-pr27.jsonl` (round 1) to `review-pr27-r6.jsonl`. Round 6 is a duplicate and is skipped.
- PR #31 (codex reviewer read events): `review-cx-r1.jsonl` to `review-cx-r6.jsonl`.
- Speed benchmark fix (branch `a9g/speed-benchmark-fix`, unmerged, no PR number): `speed-review-1.jsonl` to `speed-review-16.jsonl`.
- PR #30 streams `inbox-review-1.jsonl` to `inbox-review-15.jsonl`: all 15 are duplicates of the committed rounds and are skipped.
- Unattributed experiments: six Codex streams and two Claude files. All eight are duplicates of committed seat tests and are skipped.

Result: 59 counted runs (governed reviews 47, seat tests 12), 25 duplicates skipped, no records without usage.

## Records missing

These are not in any input. The script lists them in the `missing` block.
- **Author-side tokens.** The Claude Code session that writes each PR is not recorded anywhere in the repository. Its tokens are not in the baseline.
- **Implementer seats.** No recorded implementer run with usage was found among the inputs.
- **Wall-clock per round.** No stream or committed record has timestamps.
- **Subscription quotas.** Not visible in any record.
- **Claude `total_cost_usd`.** Present in Claude records and excluded on purpose: this baseline counts tokens and turns only.
- **Raw streams in the committed run.** The committed file was produced with a local stream folder, which is not in the repository. Re-running without it gives the committed-only totals above.
- **Round records for the speed fix on the branch.** The `codex-review-N-REJECT.json` files on `a9g/speed-benchmark-fix` hold no usage; the usage is only in the raw streams.
- **Per-round records for PR #26 round 1 to 3 and PR #27 round 1 to 5 in the repository.** These exist only as raw streams.

## Headline numbers

All 59 runs: input 9,690,492; cached 8,421,059 (cache-hit 86.9%); output 56,306; turns 61; tool calls 1,507.

Per seat: Codex reviewer 54 runs, input 9,537,733, cache-hit 87.4%. Claude 4 runs, input 140,205 (including 57,722 cache writes). Antigravity 1 run, input 12,554.

Per series (reviews, input, cache-hit): PR #26 4, 570,755, 89.4%. PR #27 6, 959,636, 90.0%. PR #30 15, 3,417,680, 85.8%. PR #31 6, 878,718, 84.0%. Speed fix (unmerged) 16, 3,442,727, 89.1%. Bootstrap seat tests 12 runs, 420,976, 73.1%.

The full table, median uncached input per review, tool calls and the per-round records are in `usage-baseline.json`.
