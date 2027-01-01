# PROJECTOS-RBT-BACKUP-CHECK1A: required structure (plan v1.51)

This file was written as part of the phase's acceptance. The phase entry in `docs/projectos-finish-phases.json` names it. The entry no longer carries a sha256 for this file or acceptance criterion 19, which a plan change removed: the entry now says the phase is not to be run through the governed loop, and its two acceptance criteria are the ones that plan change put in its place. S1 to S5 below are the structure the tools were read against. It lies outside the entry's write paths.

From plan v1.51 this file is read together with `docs/rbt-backup-check-pilot-scope.md`, which sets the pilot's boundary, the list of findings still to correct and the rule for when the review is finished. Where the two differ, the pilot scope file governs.

## Why this exists

Governed runs 8 and 9 passed all six checks on every attempt. Their five valid independent reviews each rejected the work with new findings, fifteen in all. Most were one family: the tools tried to work out, case by case, everything an unusual checkout could make git do. The reviewer's consult after run 9 (issue #14, Card 51) recommended structure in place of more patches, and a pilot that refuses what it does not support. The owner chose that on Card 51.

## The pilot's bar

The pilot supports ordinary git checkouts that the owner keeps on the owner's own machine.

A checkout prepared in advance to redirect git through nested filesystem links, unusual repository layouts or exotic settings is outside the pilot's threat model. The tools refuse every unsupported arrangement they detect. They treat a failed or inconclusive inspection as "not read". The finish document states the limits of the inspection.

The exclusion is narrow. It does not cover ordinary filesystem errors, incomplete scans, wrong backup counts, unintended writes, missing clean-up disclosure or failed authorisation. Every card, every report and every value they carry stays untrusted, whether or not the card was approved. Paths given directly through a command, a card or a report get the full checks of criterion 11.

"Established as supported" and "nothing unusual was noticed" are different claims. Only the first one lets a checkout be read. Any doubt means "not read".

## S1. One supported-checkout rule

One function decides whether a checkout is supported. The scan, carry-out and the restore check all call it, and it runs before any git call whose behaviour depends on the checkout's own settings or object store.

**Supported:** a non-bare checkout with an ordinary local `.git` directory, its own common directory, the standard object store and ref layout, and a readable local settings file.

A checkout is **not supported**, and is recorded as "not read: unsupported arrangement" with a reason category, when any of these holds:

- its `.git` entry is a file (a gitdir pointer, as linked worktrees and submodules have), a link or a junction. A gitdir pointer is first checked against criterion 11's network and device rule, and its target is not followed;
- any of its inspected metadata paths is a link or a junction: `config`, `HEAD`, `objects`, `objects/info`, `objects/info/alternates`, `refs`, `refs/replace`, `packed-refs`, `commondir`, `shallow`;
- it has a `commondir` file, a `shallow` file, a `config.worktree` file, or an object alternates file with any entry;
- its own settings contain any include or conditional-include directive;
- it has any replacement ref: a loose entry under `refs/replace/`, or a `refs/replace/` entry in `packed-refs`;
- its own settings name an excludes file or an attributes file;
- `core.repositoryformatversion` has any value other than `0`, `core.bare` has any value git reads as true, or any `extensions.*` key is set. One exception: criterion 14's partial-clone keys are looked for across the parsed settings first, so a partial clone keeps its partial-clone category, including when its settings carry `core.repositoryformatversion` 1 together with `extensions.partialclone`;
- its own settings set any key that is not on the rule's allow-list. The rule works from an allow-list of individually named keys it knows to be harmless here, with the permitted subsection forms, and with permitted values where behaviour depends on the value. It never works from a list of dangerous keys. Examples of keys expected on it: `core.repositoryformatversion` (0), `core.bare` (false), `core.filemode`, `core.autocrlf`, `core.eol`, `core.safecrlf`, `core.ignorecase`, `core.symlinks`, `core.logallrefupdates`, `core.fscache`, `core.longpaths`, `core.protectntfs`, `core.precomposeunicode`, `core.hidedotfiles`, `user.name`, `user.email`, the remote, merge and rebase keys of a branch, `pull.rebase`, `pull.ff`, `push.default`, `push.autosetupremote`, `fetch.prune`, `merge.ff`, `init.defaultbranch`, `commit.gpgsign`, `tag.gpgsign`, `gpg.format`, and the `url`, `pushurl`, `fetch`, `tagopt` and `prune` keys of its remotes. Keys that can run a program or move where git reads or writes stay off it, for example `filter.*`, `diff.*`, `credential.*`, `lfs.*`, `core.fsmonitor`, `core.hooksPath`, `core.sshCommand`, `core.worktree`, `url.*`. The partial-clone keys of criterion 14 are classified first and keep their own category. The allow-list is named in the code and listed in the finish document;
- a settings line cannot be classified with certainty. Ordinary lines are classified: standard `[section "subsection"]` headers without backslash escapes, leading spaces and tabs, and LF or CRLF line endings. Refused: backslash escapes, unclosed or nested quotes, continuation lines, control characters, and any unknown or ambiguous form;
- its settings file or its git folder cannot be read or inspected.

The rule does not follow, resolve or validate what an unsupported arrangement points at. Detection is enough, and the checkout is not read further.

A checkout recorded as "not read" is counted in the totals under its own count, makes the result incomplete under criterion 13, and gets no bundle. Partial clones keep their own category under criterion 14: when the rule can inspect the checkout's own settings and finds a partial-clone key, the checkout is recorded as a partial clone; when another unsupported arrangement is found first, the checkout may be refused at once without establishing anything beyond it.

A required S1 to S5 check that is missing, ineffective or bypassed by ordinary supported input is a defect inside the model. The residual-risk class applies only where an excluded arrangement gets past those checks although they are correctly built.

Consequence to disclose in the finish document: linked worktrees and submodules are reported as "not read". Their committed history is not guaranteed to be covered: only commits reachable through criterion 12's revision selection in a supported checkout are counted. A linked worktree's branches are counted through its main checkout; its detached HEAD and a submodule's own history may not be. Their uncommitted changes are not counted.

Tests: one per category above, each showing that no git call that depends on settings or objects was made for that checkout. Ordinary `git init` and `git clone` checkouts whose own settings fit the grammar above are accepted, including normal quoted subsections, tabs, CRLF, Windows-generated settings and branch tracking settings. A local clone whose recorded URL holds a backslash escape does not fit it and is recorded as not read.

## S2. One fixed git environment

Every git call in both commands goes through one helper that sets the same environment and overrides:

- replacement objects are switched off;
- hooks, filter drivers and filesystem monitors are switched off (see also "The status read, as built" below);
- every transport protocol is disallowed at command scope on every git call: the general protocol setting is set to never, and so is each of git's standard transports by name (`file`, `git`, `ssh`, `http`, `https`, `ftp`, `ftps`, `ext`, `fd`). The restore check alone then allows `file`, by a later command-scope setting. A custom transport helper has a name no list can foresee; it stays disallowed by the general setting, and nothing can re-allow it, because S1 refuses a checkout holding any `protocol.*` key and system and global settings are not read. That is the whole requirement: a review does not ask for more names. Git's protocol allow-list environment variable is NOT set by this phase and must not be: the System seam (`system.ts`, outside this phase's write paths) already gives git a fixed, minimal environment that passes on none of the owner's `GIT_*` variables, so an inherited allow-list cannot reach git. The phase does not change the seam and does not report this as a finding (plan v1.50; in run 10 it cost two corrections);
- system and global git settings are suppressed on every call, so none is read. The owner's global settings are trusted, and trust does not forbid suppressing them. No inherited setting may defeat S2, criterion 14 or the ban on unintended writes. This is stated in the finish document and asserted in tests. If suppressing global settings makes git refuse a checkout (for example over folder ownership), that checkout is recorded as unreadable;
- `git --no-optional-locks`, so that reading a checkout never rewrites its index; a time limit; a fixed argument list run through the System seam with no shell.

The count, the newest-commit check, the fingerprint, the bundle and the restore check therefore all see the same history. This is defence in depth behind S1, not a replacement for it.

Tests: the helper's environment and overrides are asserted for calls made by the scan, by carry-out and by the restore check.

## S3. One report contract

One shared module, inside the phase's existing write paths, defines the report's shape and every limit on it: size, number of checkouts, number of roots, list lengths, string lengths and stash-entry counts. backup-check validates a report against that contract before it writes the report or a card. carry-out validates against the same contract when it reads one.

Round-trip rule: every report that backup-check writes is one that carry-out accepts for format and limits. If a complete report would exceed a limit, backup-check refuses, or writes an incomplete report that itself meets the contract and refuses `--card`.

Tests: for each limit, a report at the limit round-trips and one over the limit is refused by backup-check before anything is written for the card.

### F75 revision, slice 1: the folder limit and the list stop

- `maxFolders` is the owner's choice for a run. `projectos rbt backup-check --max-folders N` takes a strict positive decimal: digits only, no sign, no space, no leading zero, from 1 to 2,000,000 (the ceiling). Without the flag it is 200,000, as before. A malformed or out-of-range value is refused before any filesystem or git call.
- The report records the value used in `limits.maxFolders`. `reportProblem` accepts that one field as a safe integer from 1 to 2,000,000 and keeps the other seven limits equal to the contract. The scan-limit names it accepts are built from the report's own `maxFolders`, so a `maxFolders (n)` name with any other value is refused. Carry-out reads with the same shared parser and accepts a report written with any such N.
- A new scan-limit name, `maxListEntries (n)`. When `foldersNotListed` or `linksNotFollowed` reaches `maxListEntries` (the list holds that many entries), the walk stops at once and names it. Such a report is INCOMPLETE and gets no card, as with every scan-limit stop. A list one entry short of the limit does not stop the walk.
- Not changed: the walk visits the same folders in the same order for any N up to the limit, nothing is skipped by name (S5), and the other six limits are as before.
- Not done in this slice: listing each folder with entry types in one call (`withFileTypes`) in place of one stat per entry. Dirent types are not shown to give the same link, junction and reparse-point classification as the stat on Windows, so the per-entry stat stays.
- When a list reaches `maxListEntries`, the whole discovery stops, not only the folder being walked: later roots are
  not visited and nothing more is listed. The entry that filled the list is kept, so the list holds exactly
  `maxListEntries`. An entry already disclosed (the same folder reached again, for example from an overlapping
  root) is named once and does not use up the limit again. Tests: "addendum" cases in the backup-scan tests.
- The two-way rule: a report whose folders-not-listed or links-not-followed list holds exactly `maxListEntries`
  entries must name `maxListEntries (n)`, and that name may not appear when neither list is at the limit.
  **Deliberate, conservative change for old reports:** a report written before this revision, with a list at
  exactly `maxListEntries` and no name, is now refused by `reportProblem`, by carry-out and by the card builder.
  Such a report may have stopped at the limit without saying so. The owner reruns `backup-check` to get a report
  the current check accepts. A test pins this refusal.
- A report holding more checkouts than its declared `maxFolders` is refused, since each is a folder the walk
  visited and the walk counts each first visit against `maxFolders`. The number of roots is deliberately not
  bounded the same way: a scan stopped by a limit names every root it was given, visited or not, and two roots can
  name one folder when an identity lookup failed once. Accepted residual: a report may name more roots than its
  `maxFolders`.
- The 2,000,000 ceiling is an operational limit chosen for this pilot. It is not a guarantee of memory or time:
  other structures grow with the folders and checkouts as well, and the 32 MiB report limit still applies.
- A run with a larger N can inspect more folders. It still names any limit it reaches and any unreadable or
  unsupported arrangement it meets. A larger N does not promise that the next run is complete.

## S4. One ledger of what was created

One ledger records every file and folder a command manages, as it is created, with its identity. A private staging, scratch or holding folder the command has just created may be recorded as one owned tree, including what git writes inside it; the holding folder itself is always recorded. Each entry ends in exactly one outcome: published, removed, or left behind. An entry whose outcome cannot be proven is "left behind". A copy or hash that fails leaves its entry in the ledger. A temporary folder whose identity could not be obtained, and parents made by a partly failed create, are entered with what is known.

Every created-item, clean-up and left-behind disclosure and count comes from the ledger and from nothing else, as the ledger stands when each output is finalised. The receipt and the recorded outcome reflect the ledger when the receipt is finalised, while the claim is still held. The command output reflects the final ledger after the claim is released. A later failure is disclosed under criterion 17 without rewriting an earlier output. Other receipt and outcome fields, such as bundle hashes, commit counts and the restore result, come from the operation's own results. Paths in the command output and in the receipt are complete: no length limit shortens them. The committed inbox outcome keeps counts and fixed status phrases only, never a path.

Tests: a failure is injected at each step (create, write, copy, hash, remove, release). For a failure before the receipt is finalised, the ledger, receipt and command output agree. For a claim-release failure after the outcome is recorded, the final ledger and the command output disclose the claim that was not removed and the command exits non-zero. A path longer than 600 characters is disclosed in full.

## S5. One way to classify a folder

One function classifies each folder the scan meets. Three rules:

- A folder is git metadata only when it is the checkout's actual git folder by identity, not by a case-folded name. On a case-sensitive filesystem a folder named `.GIT` is an ordinary folder and is scanned.
- No subtree is skipped by name, `node_modules` included. Independent nested checkouts are sought throughout the scan, subject only to actual git metadata, disclosed inspection failures and the scan limits of criterion 15.
- A folder or marker whose inspection fails (permission, I/O, anything other than "does not exist") is recorded as unlisted or unreadable under criterion 13. It is never treated as absent.

Tests: a `.GIT` folder holding a checkout on a case-sensitive filesystem (or through the classifier's seam where the platform is case-insensitive), a checkout nested under a folder named `node_modules` that is found and reported, and an inspection failure that is not "does not exist".

## The restore check, as built (moved here from the phase description)

A bundle of unpublished commits can have prerequisites, so a plain clone cannot succeed. The scratch folder is an empty bare repository. When the bundle requires prerequisites, a temporary bundle of the source checkout's remote-tracking history (`refs/remotes/*`) is written inside the scratch folder and fetched first, whatever the number of configured remotes. Then the copy is fetched.

## The status read, as built (moved here from the phase description)

When filter drivers are switched off for the status read, the report says so per checkout and in the totals, and states that its changed-file count is git's status count under the tool's fixed settings, that it can differ from the owner's usual git status, and that changed and untracked files are not copied. No text calls the count an upper bound.

## The six findings open at the end of run 9

Each must be closed, with a regression test. S1 to S5 are the intended way to close them.

| Finding | Criterion | Defect | Closed by |
|---|---|---|---|
| ECC-01, HIGH | 11, 14 | Settings values were trimmed before include paths were resolved, so the check could inspect a different file from the one git reads. | S1: any include is unsupported; nothing is resolved. |
| ECC-02, HIGH | 12 | Replacement refs stayed enabled and could hide unpublished ancestors. | S1 refuses them; S2 switches them off. |
| ECC-03, MEDIUM | 13, 15 | Folder names were lower-cased before `.git` was excluded, so `.GIT` subtrees were skipped silently. | S5. |
| ECC-04, MEDIUM | 15 | carry-out enforced limits that backup-check did not apply when writing. | S3. |
| ECC-05, HIGH | 17 | A failed copy left a destination file that was not listed as left behind. | S4. |
| ECC-06, MEDIUM | 17 | Clean-up paths over 600 characters were cut short in the output. | S4. |

Code written in earlier runs to follow or validate alternates chains, include paths and excludes files is no longer needed once S1 refuses those arrangements. Removing it is in scope.

## The two findings open at the end of run 10 (plan v1.50)

Each must be closed, with a regression test. None of the six run-9 findings recurred in run 10; their regression tests stay.

| Finding | Criterion | Defect | Required fix |
|---|---|---|---|
| R10-01, HIGH | 11 | A Windows device name followed by spaces before an extension, such as `NUL .txt`, was not refused: trailing spaces and dots were removed from the whole name, then the name was compared, so the space before the dot defeated the comparison. | Judge every path component on its own. Remove a leading drive prefix such as `C:` from the first component. Then take the text before the component's first dot, remove trailing spaces from it, and compare that, ignoring letter case, with the device names the tools already list. Refuse on a match. |
| R10-02, MEDIUM | 6 | The temporary folder, under which the staging folder and the restore check's scratch folder are made, was checked only against the governed checkout, the destination and the checkouts named in the report, so both could be created inside some other checkout. | A further check, in addition to those three, made once and before anything is reserved or created for a bundle. First apply criterion 11 to the temporary folder and resolve links and junctions that already exist on it, as the tools do for other paths. Then inspect the resolved location and every parent folder up to the drive root. The temporary folder is not used if any of them holds an entry named `.git` (a file, a folder or a link, whether or not the link leads anywhere, in any letter case), or if any of them cannot be inspected. Then no staging folder, no scratch folder, no bundle and no bundle reservation is made. The card is recorded failed. receipt.json is still written; it and the recorded outcome give the actual reason as a fixed phrase with no path (the temporary folder lies inside a checkout; or it could not be confirmed to lie outside every checkout; or it was refused under criterion 11) and say that the restore check was not run. A card with no bundle to write needs no temporary folder and is unchanged. |

Tests for R10-01: `NUL .txt`, `con .log`, `COM1  .x`, `aux.`, `LPT1 ` and a device name in a middle component, each as a component of an otherwise valid full local path, are refused as naming a device through every path input criterion 11 lists and through a gitdir pointer. `C:NUL` and `C:NUL .txt` are refused as naming a device where the path check is reached directly, such as a gitdir pointer. Ordinary names that only begin with those letters, such as `nullable.txt`, `console` and `auxiliary/`, are accepted as components.

Tests for R10-02: a temporary folder directly inside a checkout, one several folders below a checkout, one below a folder holding a `.git` file, one below `.GIT`, one below a folder holding a `.git` link that leads nowhere, one reached through an existing link into a checkout, and one with a parent that cannot be inspected. In each, no staging folder, scratch folder, bundle or reservation is made, the card is recorded failed, and the receipt gives the matching reason. A temporary folder inside the destination is still refused as before. A temporary folder with no such parent is used, and the staging and scratch folders are removed afterwards.

Limit to disclose under criterion 18: a bare repository, and a work tree whose repository folder is elsewhere and which holds no `.git` entry, are not detected by this check. Neither is an ordinary checkout.

Also required by plan v1.50, in the work as it stands after run 10:

- `file` joins the standard transports set to never by name on every git call (S2). The restore check still re-allows it.
- The finish document no longer lists the protocol allow-list environment variable as a gap. It states S2 as it now reads.

## The implementer's own records

- In the findings record, `reviews` lists the self-review as exactly `Claude self-review`, with nothing added to the text. In run 10 a description was appended to it, so the self-review was not counted.
- A limit that the implementer cannot remove inside the write paths, and judges LOW, is recorded once as a LOW finding and described in the finish document under criterion 18. Later attempts do not work on it again: the runner no longer spends corrections on LOW findings, and they are put to the gatekeeper after the review. Anything the implementer judges MEDIUM or above is fixed, not recorded and left.

## How the review is done

- The review is finished before the verdict is chosen.
- It gives "met" or "not met" for each of criteria 10 to 19, including those with no finding, and lists the files it read.
- It says what became of every finding from the earlier reviews of this phase: resolved, still open, or new.
- It reports together every blocking finding it identified, with the threat (T01 to T20), criterion, file and lines, the defect and the evidence section P8 of the pilot scope file asks for. What may block, and when the review is finished, is set by sections P8 to P10 of that file; anything else is reported as LOW under its section G.
- A finding that needs an arrangement this file places outside the pilot is LOW and is named as a residual for criterion 18.
- If the review could not be finished, it says so plainly and names what was not covered.

## F75 revision, slice 2: the per-working-copy settings extension

This revision changes S1, and the text of the report's `supportedStatement` field (a field of the S3 report contract). The other pieces are unchanged.

- The main settings file (`config`) may set `extensions.worktreeConfig`, and only that extension: with no subsection, and with a value git reads as yes or no. Any other `extensions.*` key is refused, even one set to false.
- `core.repositoryformatversion` may be 0 or 1 in `config`. Version 1 with no extension at all is read. Any other value is refused.
- `config.worktree` in the git folder is checked whenever it is present, with the extension on or off. A link is refused as `link`; a folder or other non-file as `layout`; an unreadable, oversize or non-UTF-8 file as `cannot-inspect` or `unclassifiable-settings`. A plain file is parsed in a worktree-config mode that is stricter than `config`: it refuses every `extensions.*` key and `core.repositoryformatversion`, although the main list allows `extensions.worktreeConfig` and versions 0 and 1. It refuses includes and `core.worktree` as `config` does, and otherwise uses the same allow-list.
- `config` and `config.worktree` are judged separately and never merged. Partial-clone precedence applies once both files are readable text. Before that, an unreadable, oversize or non-UTF-8 `config` is refused first, and `config.worktree` is not read at all. A partial clone in `config` stands whatever `config.worktree` holds. A partial clone in `config.worktree` stands over any refusal in a readable `config`.
- Every parsed line of a file is inspected before its verdict. The order of the lines changes the words of a refusal, never whether it is refused: the format and include refusals are judged before the allow-list, and `core.worktree` is judged on the allow-list pass, so a format or include refusal is reported before an allow-list refusal whatever the line order. Among the format and include refusals themselves (an include, an excludes or attributes file, an extension, the format version, `core.bare`) the first refused line gives the category, so a file holding two of them is reported by whichever comes first. Both are refused either way.
- Which reasons name what. The refusals for a key (the allow-list, the format refusals, `core.worktree` and the extension) name the file and the key. The excludes-or-attributes refusal names the key. The include refusal names the section. The unclassifiable and cannot-inspect reasons name the file but not a key. The partial-clone reason names neither the file nor the key.

Still not read, and why no pointer is followed:

- Linked worktrees and submodules (a `.git` file). Following the pointer would make git run with a worktree's admin folder as its git folder, and the admin folder's own `config.worktree` and other settings are not inspected. So a `.git` file stays "not read (gitdir-pointer)" and nothing it names is followed.
- Checkouts with object alternates, shallow clones, includes, and replacement refs. These stay refused as before.

The report statement changed. A new report says that an ordinary checkout may turn on the per-working-copy extension, and that its `config.worktree` is read and checked whenever it is present. The report schema is unchanged (`projectos-rbt-backup-check/4`). Carry-out accepts both the statement this revision writes and the statement on main (`PREVIOUS_SUPPORTED_STATEMENT`), so reports written before this revision still parse.
