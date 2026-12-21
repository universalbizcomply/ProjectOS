# Codex reviewer: reviews that only read were flagged as going beyond reading

Murad approved this on 21 December 2026 ("approve the reviewer fix"), on the decision card on issue #14 (card 3).

## The defect

`readCodexEvents` (`projectos/agent/src/loop/adapters/codexCli.ts`) reported `beyondReading` entries for Codex 0.179 reviews
that did nothing but read. A loop-dispatched review with any entry there is refused as possibly steered, even when it approves.
In the post-merge reviews of #26/#27 (`A9G-POSTMERGE-REVIEW-20261221`) and the decision inbox Phase 2 reviews, three shapes caused
this:

| Shape | What was in the event stream | Why it was flagged |
|---|---|---|
| Missing-file read | `Get-Content "a","b",…` where one path does not exist. PowerShell exits 1 with a `PathNotFound` error record, plus the text of the files it did read | `SANDBOX_REFUSAL` runs over the whole output. The files read contain words like "approval" and "is denied" (Cargo.toml descriptions), so a plain not-found looked like a sandbox stop |
| Empty exec wrapper | `{id, type:'tool_call', tool:'exec'}` starts and completes with no command inside it, after a wrapper that reported 2 or more commands | The PR #22 rule wanted one command inside each wrapper. Codex reports parallel calls' commands under the first wrapper. Across the Phase 2 rounds there were up to 20 commands for 6 wrappers |
| `wait` call | `{id, type:'tool_call', tool:'wait'}`, Codex waiting on a command it already reported | Any `tool_call` other than the bare exec wrapper counted |

## The change

Each shape is matched exactly. Everything else is judged as before.

1. **`onlyMissingFileReads`** excuses a failed command as neither a read nor a denial only if all five hold:
   - (a) it is ONE `Get-Content` invocation on ONE line: flags, simple values, and paths bare or quoted, alone or in a comma list,
     separated by spaces or tabs. The reported command may hold no line break at all (CR, LF, NEL, U+2028, U+2029, vertical tab, form feed), checked
     before any trimming, and nothing may
     hold `;`, `|`, `&`, `$`, backtick or parenthesis, inside quoted paths too;
   - (b) no strong denial phrase appears anywhere in the output (`STRONG_DENIAL`: "access is denied", "access to the path … is denied",
     "permission denied", UnauthorizedAccess, "operation not permitted", "read-only file system", "blocked by policy", EACCES, EPERM);
   - (c) the output has at least one PowerShell error record, and every `FullyQualifiedErrorId` is `PathNotFound`. An id counts only
     on PowerShell's own record line, and the whole rest of that line must be `PathNotFound,<CommandName>` (R5-01, R6-01). Any
     other mention of the name refuses the excuse;
   - (d) every `Get-Content :` error header starts `Cannot find path`, and there are exactly as many headers as error ids.
     PowerShell wraps a long path across lines, so the header is matched by its start only;
   - (e) neither the first nor the last non-empty line of the output matches `SANDBOX_REFUSAL` at all. A message that Codex or a shell
     adds about a command it stopped comes before or after what the command printed; file text sits between the error records.

   It runs after the path, fetch/decode and declined checks, and before `SANDBOX_REFUSAL`. File text can add error records but cannot
   remove one. A real access-denied record has its own id or header, so it fails (b), (c) or (d) and is still a refusal. The recorded
   streams hold one real refusal of exactly that kind: a read outside the checkout came back as `Get-Content : Access is denied` with a
   `PathNotFound` id. (b) and (e) fail closed: a missing-file read whose files contain a strong phrase anywhere, or a weak word on the
   output's first or last line, keeps the old verdict, a refusal.

   **The outside-the-checkout check now reads a comma as ending a path.** It was already in main: `PATH_TAIL` takes commas, so
   `C:/repo/a,C:/elsewhere/b` read as one path inside the checkout, for any command, a successful read included. Excusing the
   comma list made it matter more (Codex review R4-01). `commandLeavesCheckout` now also checks the command with every comma read
   as a space, and a path that either reading finds outside the checkout is outside. It can only find more, never fewer. The pinned
   lines (`UNC_PATH`, the UNC/home test, the absolute-path test) are unchanged.
2. **Global wrapper accounting.** A command reported while every open wrapper is already covered is a *surplus*. A started wrapper with no command of its own is settled when the stream ends: each surplus command accounts for one such wrapper. So no more wrappers are ever excused than commands reported. Only a command with its own id earns credit: an id-less command's fallback id changes with the counters, so its start and completion could have counted twice (R4-02). A completion with no start is still a denial. A command reported while no wrapper is open earns nothing: it is judged as a command on its own, and it never accounts for a wrapper.
3. **`isWaitCall`** makes exactly `{id: string, type: 'tool_call', tool: 'wait'}` neutral, never a read. Any extra field, and any other tool, still counts as `tool_call`.

The pinned lines are unchanged: `SANDBOX_REFUSAL`, the `GIT_CONFIG_WARNING_LINE` strip, the sandbox-refusal `if`, `NEUTRAL_ITEMS` and `isRead`.

## Proof

- **Replay of 24 recorded real Codex 0.179 streams**, judged by main `150db4cd` and by this branch
  ([`raw/replay-before-after.json`](raw/replay-before-after.json), harness [`raw/replay-table.mjs`](raw/replay-table.mjs)):
  **32 beyond-reading entries before, 4 after**. The 4 that remain are genuine: in #26 round 1 and #27 round 1 the brief sat outside
  the repository, and Codex named a path outside it, twice in each. (Round 1 of this PR said 5 and called the fifth, in #27 round 1, a
  real "Access is denied". That was wrong: the real "Access is denied" was one of the reads outside the repository, and the fifth was a
  missing-file read written as an unquoted comma list, which round 1 did not cover. Round 3 covers it.) The replay records the read count under both versions (`readsBefore`, `readsAfter`): they are equal in all 24 streams, 329 reads in all.
- **Refusal census** ([`raw/refusal-census.json`](raw/refusal-census.json), harness [`raw/refusal-census.mjs`](raw/refusal-census.mjs)):
  every failed command in 44 recorded Codex 0.179 streams: the 24 above plus the other Codex review and probe streams recorded on
  this machine (later review rounds of this PR excluded). There are 547 commands,
  17 failed, and 7 of those match `SANDBOX_REFUSAL`. The 3 real refusals all carry a strong phrase. The other 4 hold only weak words, and
  every one is a missing-file read of Cargo.toml text ("approved-plan fixtures", "DENIED crate-wide"); this branch excuses all 4.
- **Unit tests** (`projectos/agent/test/codexCliAdapter.test.ts`): 75 new, and 229/229 pass in the file.
  - Round 2 added 20 for the first Codex review: commands over more than one line, prohibited characters inside quoted paths, a
    plain-text refusal beside forged not-found records, a header count that does not match the error ids, and the wrapped header
    PowerShell really prints. 19 of the 20 fail on round 1 (`00c8033b`); the 20th, the real wrapped header, is a positive case.
  - Round 3 added 10 for the second: a leading or trailing line break, a weak-word refusal before or after the output, a file that ends
    the output with a weak word, the real access-denied shape, the unquoted comma list, and the stated limit below, pinned. 8 of the 10
    fail on round 2 (`e9e4f743`); the 2 that pass on both are the pinned limit and the access-denied shape round 2 already refused.
  - Round 4 added 10 for the third: seven kinds of line break (U+2028 and U+2029 inside quoted paths and at either end, NEL, vertical
    tab, form feed), and three independent guards: a strong phrase in the middle of otherwise clean output, an error id other than
    `PathNotFound` under a `Cannot find path` header, and a header other than `Cannot find path` over a `PathNotFound` id. 4 of the
    10 fail on round 3 (`224a7c84`), the U+2028/U+2029 cases. Round 3 already refused the other 6: NEL, vertical tab and form feed
    outside quotes failed its separator rule, and the three guards were each caught by one rule alone.
  - Round 5 added 6 for the fourth: a comma list whose first path is inside the checkout followed by a drive, mount, UNC or POSIX-home
    path outside it (as a failed read and as a successful one), a comma list wholly inside, and an id-less command started and
    completed around another command. 5 of the 6 fail on round 4 (`09705960`); the wholly-inside list is a positive case.
  - Round 6 added 5 for the fifth: three id names that are not on a record line (a prefix, a name inside a word, no `+` marker), a
    stray mention of the name beside a real record, and the quoted-comma limit below, pinned. 3 of the 5 fail on round 5
    (`e2de6189`). The stray mention was already refused there, by the every-id rule; the pinned limit is the behaviour round 5 had.
  - After the sixth review, 5 more for its finding: a second id after a space, no command name, an empty command name, text after the
    command name, and a second comma. All 5 fail on round 6 (`b643a62f`). **This last fix has not been reviewed by Codex**: six
    rounds were the cap, as for #27.
  - Against main's `codexCli.ts` (`150db4cd`), 67 of the 75 fail, most because main has no `onlyMissingFileReads` or `isWaitCall`;
    the four hidden-outside-path cases fail there too, which shows that hole was in main. The 8 that pass on both are guards on
    `readCodexEvents`: a real access-denied record, a read outside the checkout, a command with no wrapper open, a completion with no
    start, wait calls with arguments, payloads or status, and the wholly-inside comma list.
- **Validators that pin this adapter:** `val-projectos-kernel-followup1a` PASS (88 mutations killed),
  `val-projectos-worker-codex-implementer1a` PASS (223), `val-projectos-worker-lifecycle-bounded1a` PASS.
- `typecheck:all` exit 0. The full validate and the agent and core suites are in the PR body.

## Codex gatekeeper review

Six rounds, each of the whole branch diff against main `150db4cd`, by the read-only `codex-reviewer` (Codex 0.179 on the owner's
ChatGPT subscription seat). Records: [`raw/review-rounds.json`](raw/review-rounds.json); final brief: [`raw/review-brief-final.md`](raw/review-brief-final.md).
Every round ran through this branch's own adapter, and every one came back with **no** beyond-reading entries (4 to 16 reads each),
so the fix held on six live reviews.

| Round | Head reviewed | Verdict | Findings, and what was done |
|---|---|---|---|
| 1 | `00c8033b` | REJECT | Multi-line commands and characters inside single quotes accepted; forged records could hide a plain-text refusal; tests missing; README wording and an unsupported read-count claim. All fixed. |
| 2 | `e9e4f743` | REJECT | Weak-word refusal beside a forged record (HIGH): edges closed, the middle stated as a limit. Trim before the line-break check: fixed. |
| 3 | `224a7c84` | REJECT | Unicode line separators; three independent tests; a stale count in the status file. All fixed. |
| 4 | `09705960` | REJECT | A comma list could hide an outside path (HIGH; in main already): fixed. An id-less command could earn credit twice: fixed. |
| 5 | `e2de6189` | REJECT | Unanchored error-id pattern (HIGH): fixed. Commas inside quoted paths split too: stated as a limit (fails closed). |
| 6 | `b643a62f` | REJECT | The id value was cut at whitespace (HIGH), and a test was missing: fixed after the round, **not re-reviewed**. |

Final recorded verdict: **REJECT**. The owner is asked to decide on the two stated limits below and on the unreviewed round 6 fix,
or to ask for a seventh round.

## Limits, stated plainly

- **A comma inside a quoted path is read as ending a path too.** `Get-Content "C:/repo/a,/home/x"` names one odd path inside the
  checkout, but the comma reading finds `/home/x` and refuses the review. Codex's fifth review raised this (R5-02, MEDIUM). It fails
  closed: a review is refused, never wrongly credited. Splitting only outside quotes would need a PowerShell quote parser here, and a
  mistake in that parser would fail open. A test pins this.

- **A weak-word refusal in the middle of the output is not caught.** Picture a refusal printed as plain text with ONLY the weak words of
  `SANDBOX_REFUSAL` ("sandbox", "approv", a bare "is denied"), neither first nor last, beside a not-found record that file text forged.
  It is excused. The rule cannot tell those words in file text from the same words in a refusal, and excusing them in file text is the
  point of the fix. A test pins this so it stays visible. No recorded refusal has that shape (see the census). Codex's second review
  raised it as HIGH (R2-01); (e) closes the edge positions, and the middle is the residual risk the owner is asked to accept.

- These rules read event shapes Codex 0.179 emits today. A new version can change them again: see the "harsh reality" note on issue #14.
- The wrapper accounting cannot prove *which* command belongs to which wrapper. It proves that the count of wrappers excused never
  exceeds the count of commands reported. A wrapper that ran something unreported while a surplus command existed would be excused.
  The read-only sandbox still enforces read-only either way. The `beyondReading` list is a tripwire for steering, not the boundary.
