# 07: Codex becomes the independent reviewer

Decision card on issue #14, approved by Murad on 21 December 2026: "approve adding the codex-reviewer worker".

## What changed

`.projectops/project-config.json`, `execution` block:

- New worker `codex-reviewer`: kind `codex-cli`, command `C:/Users/Murad/.local/share/codex/bin/codex.exe`
  (standalone Codex 0.179.0, ChatGPT subscription sign-in, no API key), `args: []`, `timeoutMs: 1200000`.
  This is the same shape as the Codex reviewer in the Stage 4 exit proof records.
- `reviewerWorkerId` goes from `claude-reviewer` to `codex-reviewer`. The builder (`claude-local`, Claude Code)
  is now reviewed by a different provider.
- `claude-reviewer` stays in `workers`, so it remains authorised as a fallback reviewer. `defaultWorkerId`
  stays `claude-local`, so the loop never picks a reviewer as the implementer.

The adapter adds the read-only flags on every review. The worker carries no args of its own. The flags are
`exec --sandbox read-only -c windows.sandbox="elevated" --json --color never --ignore-user-config --ignore-rules --ephemeral --cd <root>`.
Since PR #17 the prompt names every file by its full path. Since PR #22 an exec wrapper with no
reported command counts as a denial.

## What was not changed, and why

`.projectops/provider-roles.json` still names `claude-reviewer` as the `reviewer` role. The loop does not read it;
it reads `execution.reviewerWorkerId`. The file is a registry that `projectos roles` reports. Changing it to
`codex-reviewer` would break `val-projectos-provider-roles1a`. Its mutation `record-uses-one-worker-twice` is
anchored on the text `"workerId": "claude-reviewer"` in that file. A record without that text makes the
validator report "mutation no longer applies". Moving the anchor is a validator code change, so it goes to Murad
as a separate decision card.

## Proof

1. **The loop accepts the config.** This used the agent build of main `dae10852` with the new config.
   `authorisedWorkers` returns ok with no problems. The workers are `claude-local`, `claude-reviewer` and
   `codex-reviewer`, and `defaultWorkerId` is `claude-local`. `resolveReviewer(config, BUILT_IN_ADAPTERS)`
   resolves `codex-reviewer:codex-cli` with a review step. `resolveWorker` resolves `claude-local`.
   `roleBindingProblems(claude-local, codex-reviewer)` returns `[]`: the reviewer is not the implementer and
   holds no grants.
2. **A live review through the configured worker.** The harness
   [`raw/live-codex-review-config.mjs`](raw/live-codex-review-config.mjs) takes the worker from the config
   through `resolveReviewer`, so nothing is built by hand. It then runs `reviewInstruction` →
   `codexReviewPrompt` → `codexReviewArgv` → standalone Codex 0.179.0 → `readCodexEvents` and
   `parseReviewerVerdict`. The target is a scratch repo with one uncommitted change. Result
   ([`raw/live-configured-codex-reviewer.json`](raw/live-configured-codex-reviewer.json), sanitised):
   exit 0, 3 reads, `beyondReading: []`, turn completed, verdict `APPROVE` parsed.
3. **Tests and validators on the branch:** see the PR body for the agent vitest count and the full
   `npm run validate` result at the PR head.

Not yet proven: a full governed phase in which the loop itself dispatches this review. That happens on the
next real phase. The reviewer record will then carry `reviewerWorkerId: codex-reviewer` and
`providerDistinct: true`.

## Reverting

Set `execution.reviewerWorkerId` back to `claude-reviewer` and commit. The `codex-reviewer` entry can stay;
an authorised worker that is not the reviewer or the default is never started implicitly.
