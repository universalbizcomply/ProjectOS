# PROJECTOS-RBT-BACKUP-CHECK1A: the RBT backup check and its inbox executor

## Status (read this first)

- **This phase was not completed by the governed loop.** Three governed runs of it (Run 13, Run 19 and
  Run 20) were stopped by the gatekeeper, each with the outcome `DO_NOT_PROCEED`. There will be no
  further governed run of this phase.
- **The code was adopted as unapproved input.** Under Card 158, which the owner recorded on issue #14
  (comment 8256775692), the two tools are adopted through ordinary reviewed pull requests: PR #115 (the
  check tool) and PR #116 (the carry-out executor). Two review seats read the code.
- **This document is not evidence of the loop.** The code was not produced under the governed loop's
  worker controls. The loop's write permission check, its no-shell sandbox and its per-attempt effects
  record did not apply to it. Run 18 remains the loop's proof.
- **The plan entry for this phase has not been corrected.** A later plan change, which is the owner's to
  approve, will correct it.
- **Both PRs are merged.** PR #115 (the check tool and the two scope documents) merged as `5e729f35`. PR #116 (the carry-out executor) merged as `76cdcf74`. The files `docs/rbt-backup-check-pilot-scope.md` and `docs/rbt-backup-check-structure.md` now resolve on `main`.

## What the two tools are

Two small tools, and nothing else:

- `projectos rbt backup-check`: a read-only check of the git checkouts under the roots it is given. It
  writes a report and, on request, a card. Reading never writes into a checkout.
- `projectos inbox carry-out --id <card>`: copies the commit bundles that an approved card lists to a
  backup folder, restores the first fully written and verified bundle into a new empty scratch repository to check it, and writes a receipt.

Checked against the merged pull requests (PR #115 `5e729f35` and PR #116 `76cdcf74`), neither tool
touches core, the loop, workers, closure, the gatekeeper, tenant or credential code, or `system.ts`. Both tools do
change the shared command dispatch and the inbox command, as follows:

- `projectos/agent/src/cli.ts`: an import, two help lines and the `rbt` case.
- `projectos/agent/src/commands/inbox.ts`: the `carry-out` subcommand, and an identity lookup that uses the fixed git wrapper for carry-out only.
- `projectos/agent/test/platformStop.test.ts`: the two new commands are listed as refused under a stop.

The rest is new: `projectos/agent/src/commands/rbt.ts`, `projectos/agent/src/rbt/backupScan.ts`, `projectos/agent/src/inboxExecutor.ts`, and the tests `projectos/agent/test/rbtBackupScan.test.ts` and `projectos/agent/test/inboxExecutor.test.ts`.

The structure of both tools follows the five pieces in `docs/rbt-backup-check-structure.md` (S1 to S5).
The pilot's scope, its twelve blocking findings (F01 to F12) and its wording rules are in
`docs/rbt-backup-check-pilot-scope.md`. Two of those wording rules apply throughout: the changed-file count
is described as git's status count under fixed settings, never as an upper bound; and only the receipt
says "commits copied". The report and the card say "commits selected for copying".

## Origin of the code

- The code was first written during three governed runs of this phase (Run 13, Run 19 and Run 20). Each run
  was stopped by the gatekeeper with `DO_NOT_PROCEED`. No review record from those runs is carried over,
  except the finding ids listed under "Findings and dispositions" below.
- At the start of Run 20, nine uncommitted files sat in the phase's write paths. They were placed there
  outside the worker's write permission check, its no-shell sandbox and its per-attempt effects record.
  They are six new files (`projectos/agent/src/rbt/backupScan.ts`, `projectos/agent/src/commands/rbt.ts`, `projectos/agent/src/inboxExecutor.ts`, `projectos/agent/test/rbtBackupScan.test.ts`, `projectos/agent/test/inboxExecutor.test.ts` and `docs/finish/PROJECTOS-RBT-BACKUP-CHECK1A.md`) and three existing files carrying the same changes, adapted
  by hand to the current `main`: `projectos/agent/src/cli.ts`, `projectos/agent/src/commands/inbox.ts` and
  `projectos/agent/test/platformStop.test.ts`. Nothing about these nine files passed those controls, and
  no document should say that they did.
- The code is therefore unapproved input. Both PRs read every file as new and untrusted.
- A check recorded before Run 20 started showed only these nine paths changed, nothing staged, no links and
  no leftover run records for this phase.

## Supported environment (pilot)

Both commands run on **Windows only**. Off Windows they are refused with exit 2, before any path they were
given is touched and before any git call. The refusal says: "this command runs only on Windows, the one
platform this pilot supports; nothing was read, written or started". The pilot's supported environment is
Windows 11 Pro 10.0.26300, Node 24.21.0 and Git for Windows 2.55.0.

## What was built

| File | What it holds |
| --- | --- |
| `projectos/agent/src/rbt/backupScan.ts` | S1 to S5, paths and links, the selection, reading a checkout, the report, the card |
| `projectos/agent/src/commands/rbt.ts` | `projectos rbt backup-check` |
| `projectos/agent/src/inboxExecutor.ts` | The backup-copy executor: authorisation, bundles, receipt, restore check, ledger, outcome |
| `projectos/agent/src/commands/inbox.ts` | `projectos inbox carry-out --id <card>`; its output is shown uncut |
| `projectos/agent/src/cli.ts` | `case 'rbt'`, after the platform-stop gate; help lines |
| `projectos/agent/test/rbtBackupScan.test.ts` | The check over real checkouts the test makes; S1 to S5 tests |
| `projectos/agent/test/inboxExecutor.test.ts` | The executor end to end through the inbox; S1, S2 and S4 tests |
| `projectos/agent/test/platformStop.test.ts` | `rbt backup-check` and `inbox carry-out` classified as refused under a stop |

## Security model (pilot)

The tools run on the owner's own machine, started by the owner. The git program and the machine are
trusted. The scanned roots, `--out`, the backup folder and the scratch folder belong to the owner, and no
untrusted process changes them while a command runs. Treated as untrusted, and handled:

- every card and report, and every path or value either carries;
- every link, junction and `.git` pointer that exists when a command starts;
- every setting, hook and filter inside a scanned checkout.

The owner's global git settings are trusted. S2 still suppresses them, and the system settings, on every
call, so no inherited setting can defeat S2, criterion 14 or the ban on unintended writes.

## S1: one supported-checkout rule (`supportedCheckoutProblem`)

One function decides whether a checkout is supported. The scan, carry-out (before each bundle) and the
restore check (before it asks anything of the source checkout) all call it, through `readableProblem`.
**It makes no git call.** The first git call comes only after it passes: `rev-parse --show-toplevel`,
which reads no object, and must name this very folder.

**What is supported.** A checkout counts as supported only when all of these hold:

- it is not bare;
- its `.git` is an ordinary local folder, not a link and not a file;
- none of the git-folder paths S1 inspects is a link or a junction (`S1_METADATA_PATHS`: `config`,
  `HEAD`, `objects`, `objects/info`, `objects/info/alternates`, `refs`, `refs/replace`, `packed-refs`,
  `commondir`, `shallow`, `config.worktree`);
- its layout is standard: a plain `config` and `HEAD`, `objects/` and `refs/` folders, no `commondir`,
  no `shallow`, and no alternates file holding any byte at all (an entry may be spaces alone, so nothing
  is trimmed or judged blank; only an empty file holds no entry, SEC-05). A `config.worktree` is allowed
  only as a plain file, read under the F75 slice 2 rules (see the note at the end); a link or a non-file
  there is refused;
- it has no replacement ref, neither loose (`refs/replace/*`) nor packed;
- its local settings file is valid UTF-8, and every line is one S1 classifies with certainty (see below);
  a `config.worktree` plain file, when present, is held to the same rules, in the stricter worktree-config
  mode described below;
- every key is on the allow-list `S1_ALLOWED_SETTINGS`, in the form its rule gives (section form for 26 keys, subsection form for 11), with an allowed value.

**The allow-list** (`S1_ALLOWED_SETTINGS`), key by key. Key names are compared in lower case, as git
compares them. "Section form" means the key is written under its section alone (`[core]`); "subsection
form" means under a named subsection only (`[remote "origin"]`). A value is allowed whatever it is,
unless a restriction is given.

| Key | Form | Values allowed |
| --- | --- | --- |
| `core.repositoryformatversion` | section | `0` or `1` in `config`; refused in `config.worktree` (F75 slice 2) |
| `core.bare` | section | false only, as git reads a boolean |
| `core.filemode` | section | any |
| `core.autocrlf` | section | any |
| `core.eol` | section | any |
| `core.safecrlf` | section | any |
| `core.ignorecase` | section | any |
| `core.symlinks` | section | any |
| `core.logallrefupdates` | section | any |
| `core.fscache` | section | any |
| `core.longpaths` | section | any |
| `core.protectntfs` | section | any |
| `core.precomposeunicode` | section | any |
| `core.hidedotfiles` | section | any |
| `user.name` | section | any |
| `user.email` | section | any |
| `branch.<name>.remote` | subsection | any |
| `branch.<name>.merge` | subsection | any |
| `branch.<name>.rebase` | subsection | any |
| `branch.<name>.description` | subsection | any |
| `branch.<name>.vscode-merge-base` | subsection | any |
| `remote.<name>.url` | subsection | any |
| `remote.<name>.pushurl` | subsection | any |
| `remote.<name>.fetch` | subsection | any |
| `remote.<name>.tagopt` | subsection | any |
| `remote.<name>.prune` | subsection | any |
| `remote.<name>.promisor` | subsection | false only, as git reads a boolean (a true value is a partial clone) |
| `pull.rebase` | section | any |
| `pull.ff` | section | any |
| `push.default` | section | any |
| `push.autosetupremote` | section | any |
| `fetch.prune` | section | any |
| `merge.ff` | section | any |
| `init.defaultbranch` | section | any |
| `commit.gpgsign` | section | any |
| `tag.gpgsign` | section | any |
| `gpg.format` | section | any |

`extensions.worktreeConfig` is not on this list. It is judged by a separate pass, because it is the one extension S1 reads: with no subsection and a git boolean value, in `config` only. `config.worktree` refuses it, and every other `extensions.*` key is refused (F75 slice 2).

A key written in the other form (for example `remote.url` with no subsection, or `core.bare` under a
subsection) is not allowed. Every value is still subject to the classifier below, so none holds a
backslash.

The list leaves out on purpose every key that can run a program or move where git reads or writes:
`filter.*`, `diff.*`, `credential.*`, `lfs.*`, `url.*`, `protocol.*`, `core.fsmonitor`, `core.hooksPath`,
`core.sshCommand`, `core.worktree` and the rest.

**The settings classifier** (`parseSupportedSettings`) classifies only these forms:

- blank lines and comment lines;
- `[section]` and `[section "subsection"]` headers with no backslash escape, optionally followed by a
  comment;
- `key`, `key = value` and `key = "value"`, where the value holds no backslash;
- leading spaces and tabs, LF or CRLF line endings, and a leading byte-order mark.

Any other line makes the settings unclassifiable, and the checkout is not read. That includes:

- **every backslash escape, with no exception** (SEC-04): `\\`, `\"`, `\n`, `\t`, `\b` or any other, in
  a value or in a header. This is the structure file's grammar. Its consequence: `git clone` of a local
  path spelt with backslashes records the remote's url with each backslash written as `\\`, so such a
  checkout is recorded as not read (`unclassifiable-settings`). A url spelt with forward slashes, as
  `C:/...`, holds no backslash and is read;
- a continuation line;
- an unclosed, inner or partial quote;
- an unquoted value that holds `#` or `;`;
- a control character;
- the old `[section.name]` header;
- a key on a header's line, or a key before any header.

**Unsupported categories.** Each checkout that is not read is recorded in the report with
`notReadKind: "unsupported"`, its `unsupportedCategory`, and a reason that starts "not read: unsupported
arrangement (category)". It is counted in `unsupportedNotRead`, makes the result incomplete, and is not
copied. Nothing an unsupported arrangement points at is followed, resolved or validated: no include, no
excludes or attributes file, no alternates path, no worktree path.

| Category | Examples |
| --- | --- |
| `gitdir-pointer` | a linked worktree or a submodule (`.git` is a file). The pointer is checked against the network and device rule so the reason can say so, and is never followed |
| `link` | `.git`, or a metadata path inside it, is a link or a junction |
| `layout` | `commondir`, `shallow`, a `config.worktree` that is not a plain file (a folder or another non-file; a link is `link`), an alternates file holding any byte (spaces or a blank line included), a missing `HEAD`, `config`, `objects` or `refs` |
| `include` | `include.*` or `includeIf.*`, whatever path it names, quoted or not (ECC-01) |
| `replace-ref` | an entry under `refs/replace`, or a `refs/replace/` line in `packed-refs` (ECC-02) |
| `excludes-or-attributes` | `core.excludesFile`, `core.attributesFile` |
| `format` | `core.repositoryformatversion` not `0` or `1`, `core.bare` not false, any `extensions.*` other than `extensions.worktreeConfig` in `config` with a git boolean value; in `config.worktree`, any `extensions.*` and any `core.repositoryformatversion` |
| `setting-not-allowed` | any key not on the allow-list, or one in the wrong form or with a value not allowed |
| `unclassifiable-settings` | a line the classifier refuses; non-UTF-8 settings; a `promisor` value git would not read as yes or no |
| `cannot-inspect` | a metadata path, the settings or a pointer that cannot be looked at or read: never taken as absent |

**Partial clones** keep their own kind (`partial-clone`) and count, as criterion 14 asks. S1 looks for
`extensions.partialClone`, `remote.<name>.partialCloneFilter` and a true `remote.<name>.promisor` before
any other check. A remote name with spaces is read whole from its quoted subsection. A true value is read
as git reads a boolean: a bare key, `true`, `yes`, `on`, or any non-zero number such as `1`, `2` or `0x1`.
So a partial clone with format version 1 is still a partial clone, not `format`.

**Worktrees and submodules** are reported as not read, under `gitdir-pointer`. The status read of a
supported checkout passes `--ignore-submodules=all`.

**Limits of detection.** S1 reads only the checkout's own git folder. It cannot see a setting that git
would take from the environment, from a system or global file, or from a file it does not read. S2 closes
those: system and global settings are suppressed, and nothing in the environment can name a settings
file, because the seam fixes the git environment.

## S2: one fixed git environment (`runGit`)

Every git call of both tools goes through `runGit`, the restore check's included. Each call has:

- a fixed argument list through the System seam (`spawnSync`, no shell);
- `GIT_FIXED_ARGS` first: `--no-optional-locks` and `--no-replace-objects`;
- these command-scope settings (`GIT_BASE_CONFIG`):
  - `core.fsmonitor=false`;
  - `core.hooksPath=` the null device;
  - `protocol.allow=never`;
  - `protocol.<name>.allow=never` for each of git's standard transports by name (`NAMED_PROTOCOLS`):
    `file`, `git`, `ssh`, `http`, `https`, `ftp`, `ftps`, `ext` and `fd`;
  - `advice.graftFileDeprecated=false`. The seam points the graft file at the null device, so git
    would write a routine deprecation hint on its error stream for every call that reads history. Under
    F01 that hint would make every checkout "not read". Only this one advice message is switched off,
    so any real diagnostic still counts;
- the seam's git isolation (`isolatedGit`), which sets:
  - `GIT_CONFIG_NOSYSTEM`;
  - `GIT_CONFIG_GLOBAL` to the null device;
  - `GIT_ATTR_NOSYSTEM`;
  - `GIT_NO_REPLACE_OBJECTS`;
  - `GIT_GRAFT_FILE` to the null device;
  - `GIT_NO_LAZY_FETCH`;
  - `LC_ALL=C` and a fixed identity;
- a time limit and an output bound.

Only the restore check's two fetches add `protocol.file.allow=always`. It comes after `GIT_BASE_CONFIG` on
the command line, so it overrides the `protocol.file.allow=never` set there. The fetches need it to read a
local bundle file. A custom transport helper has a name no list can foresee. `protocol.allow=never` keeps
it disallowed, and nothing can allow it again: S1 refuses a checkout holding any `protocol.*` key, and
system and global settings are not read.

Git's protocol allow-list environment variable is not set by this phase, and must not be. The System seam
(`system.ts`) gives git a fixed, minimal environment that passes on none of the owner's `GIT_*` variables,
so an inherited allow-list cannot reach git.

**The choice of S2: global and system settings are suppressed.** Nothing from them is read: no inherited
filter driver, excludes file, attributes, include, URL rewrite or protocol setting. S1 lets the checkout's
own settings define no filter. So filter drivers are off for every status read. Each read entry says so
(`filtersSwitchedOff: true`), and so do the totals (`checkoutsWithFiltersSwitchedOff`).

**W2:** the report, the command output and the receipt describe the count in one statement
(`STATUS_STATEMENT`, the report's `statusStatement`): it is git's status count under this tool's fixed
settings, with filter drivers switched off and system and global settings not read. It can differ from the
owner's usual git status, and changed and untracked files are counted only, never copied. Nothing calls it
an upper bound. A machine that needs `safe.directory` for a checkout gets that checkout recorded as
unreadable. That is a disclosed refusal, never a silent one.

**F01: a critical read counts only when it is conclusive.** Each read that decides a count, an answer or a
selection counts only with exit 0 **and** nothing on the error stream (`conclusive`). These are
`rev-parse --show-toplevel`, `remote`, `status`, `symbolic-ref`, `rev-parse --verify` (`HEAD^{commit}`), every
`rev-list` (the bundle history comparison included), every `for-each-ref`, the `cat-file -t` that says what
a tag of a tag finally names, and the restored copy's `for-each-ref --contains`. A read that ran but wrote a
diagnostic, such as git's warning about a broken branch, tag or remote-tracking ref, or a folder it could not
read, makes the checkout not read. Its reason says git's answer "is not conclusive: it wrote a diagnostic".
The "absent" answer (exit 1 from `symbolic-ref -q` or `rev-parse --verify -q`) counts only with nothing on
the error stream (`conclusivelyAbsent`). Four calls are judged by exit code alone (`exitedCleanly`), because
git writes routine messages on the error stream for them: bundle creation, the scratch repository's
`init --bare`, `bundle verify`, and the restore fetches. Each of these is checked by what it produced: the
bundle's header and commits, the verify result, and the restored copy's refs.

## S3: one report contract (`reportProblem`, `parseReport`)

`BACKUP_LIMITS` holds every limit, and the report records it:

| Limit | Value |
| --- | --- |
| `maxFolders` | 200,000 folders over all roots |
| `maxDepth` | 64 |
| `maxCheckouts` | 10,000 |
| `maxReportBytes` | 32 MiB |
| `maxRoots` | 1,000 |
| `maxListEntries` | 200,000, for each of `foldersNotListed` and `linksNotFollowed` |
| `maxTextLength` | 32,767 characters, for every path, reason, root, time and shown line |
| `maxOlderStashEntries` | 10,000 per checkout |

Dated note (2026-12-31, F75 revision slice 1): `maxFolders` is 200,000 unless the owner passes `--max-folders N` (a whole number from 1 to 2,000,000); the report records the N it used. A list that reaches `maxListEntries` stops the walk and is named as `maxListEntries (n)`, INCOMPLETE with no card. See docs/rbt-backup-check-structure.md, S3, "F75 revision, slice 1".

Repair round (same date): a list that reaches `maxListEntries` stops the whole discovery, later roots included; the entry that
filled the list is kept; an entry already disclosed does not use up the limit again. A list at the limit must be named, and the name
may appear only when a list is at the limit. A report written before this change, with a list at exactly `maxListEntries` and no name,
is now refused by reportProblem, carry-out and the card builder: a deliberate, conservative change, so the owner reruns `backup-check`.
The ceiling of 2,000,000 folders is an operational limit, not a guarantee of memory or time, and the 32 MiB report limit still applies.
A larger `--max-folders` lets the next run inspect more folders; it still names any limit or unreadable arrangement it meets, and it
does not promise a complete result.

`reportProblem` checks a parsed report whole:

- the schema;
- every limit above;
- every entry's shape and agreement with itself (read or not read, the kind, the category);
- every checkout and root a full local path;
- no checkout named twice;
- the fixed statements in this check's words;
- the totals and the incomplete statement are what the entries add up to.

**F05: a record the scan could never write is refused.** On top of the list above, the contract holds:

- every entry and the report carry only the fields the scan writes (`ENTRY_KEYS`, `REPORT_KEYS`);
- a read entry carries every count and every yes-or-no answer. `changedOrUntrackedFiles` is `changedFiles`
  plus `untrackedFiles`, and `filtersSwitchedOff` is true;
- an entry not read carries every count, answer, fingerprint, newest commit and time as null, no older stash
  entries, and `filtersSwitchedOff` false;
- zero commits on no remote goes with no newest commit and the fingerprint of no commits
  (`EMPTY_SET_SHA256`). A positive count needs a newest commit of 40 lowercase hex characters and a
  fingerprint that is not that of no commits;
- a time for the newest remote-tracking commit is in the form the scan writes, and only with a
  remote-tracking ref;
- every total is a safe integer;
- `statusStatement` and `shown` are exactly what the totals give, regenerated and compared;
- every scan limit named is in the form `maxFolders (n)`, `maxDepth (n)`, `maxCheckouts (n)` or
  `maxListEntries (n)`, and `maxFolders (n)` is the report's own declared `limits.maxFolders` (F75 slice 1);
- a list (folders not listed, links not followed) at `maxListEntries` entries names `maxListEntries (n)`, and
  the name appears only when a list is at the limit (F75A-01);
- the checkouts are no more than the declared `maxFolders`, since each is a folder the walk visited. The roots are not bounded this way: a stopped scan names roots it never visited, and two roots can name one folder when an identity lookup failed once (F75A-03, PR122-01);
- the declared `limits` are the contract's, with `maxFolders` the report's own value (1 to 2,000,000, F75 slice 1).
  The report's `maxFolders` is read and range-checked first, because the scan-limit names are built from it; the
  whole declared record is compared last, so a report past one limit is refused by that limit's name first.

backup-check refuses `--root` past `maxRoots` before anything is read. It runs `parseReport` on the exact
text it would write, **before** it writes the report or a card. If the text fails, nothing is written, and
the limit is named. Before ECC-04, some limits were enforced only by the reader. carry-out runs the same
`parseReport`, with the same limits, on the bytes it read and hashed.

A scan cut short by `maxFolders`, `maxDepth`, `maxCheckouts` or `maxListEntries` still writes a contract-valid
report. That report names the limit, says it is incomplete, and gets no card; carry-out refuses it.

## S4: one ledger (`Ledger`)

Every file and folder a command creates is entered in the ledger at the moment it is created:

- the claim;
- each reservation (bundle, report, card, receipt);
- each staging folder and the scratch folder;
- each folder of an output path;
- each private holding folder `discard` makes to take a reservation back (F09).

Each entry ends in exactly one outcome: published, removed, or left behind. An item is entered as left at
once when it was made but its identity could not be read. When the ledger closes, any entry whose outcome
was never shown becomes left behind.

**F09: the holding folder's whole life is in the ledger.** `discard` names its holding folder in every
answer, with the identity it had when made (`holding: {path, id, removed}`). `giveBackReservation` enters it
as made (`holding-folder`), then marks it removed or left. A holding folder whose identity cannot be read is
not used and not removed; it is entered and left, and the reservation with it. A holding folder is removed
only while it still has the identity it had when made.

**F10: a throw is disclosed, never lost.** Both commands create the ledger at their top level, before
anything can be created, and catch any unexpected error there. The command then exits 2 with a `STOPPED`
line and names, from the ledger, every item it cannot show the end of as `LEFT BEHIND`. backup-check also
names each file it published as `WRITTEN (kind): path`. carry-out attempts the release of a claim it holds;
a release that throws is entered in the ledger and hides nothing else.

Every disclosure comes from the ledger and from nothing else:

- the `LEFT BEHIND (kind): path (why)` lines of both commands;
- carry-out's `REMOVED (kind): path` lines, after the left-behind lines;
- the receipt's `leftBehind`, `removed`, `itemsLeftBehind` and `itemsRemoved`;
- the recorded outcome's `items left behind: N`.

The receipt uses the ledger as it stands when its contents are finalised, before receipt publication and with the claim still held. The recorded outcome uses the ledger after receipt publication and backup-path folder settlement, while the claim is still held, so a failed receipt and any unsettled folders made for it are counted. The command output uses the final ledger, after the claim is released. A claim that is
left makes the command exit non-zero.

A failed or part-written bundle copy is in the ledger as left behind, whether or not it could be hashed
(ECC-05). No length limit shortens a path or a line in the output: carry-out's lines go through
`visibleText` with no cap, and the executor's refusals are not sliced (ECC-06).

Only what a command can show it made is removed:

- a folder, while it has the identity it had when made, and is empty (or is the scratch or staging folder,
  removed whole);
- a reservation, by its held handle, while empty;
- the claim, by its token.

## S5: one way to classify a folder (`findCheckouts`)

- A child folder counts as git metadata only when it **is** the checkout's own git folder, by identity
  (device and file id), never by name. On a case-sensitive filesystem a `.GIT` folder is an ordinary folder
  and is walked (ECC-03). A child whose identity cannot be read, beside a git folder, is named in
  `foldersNotListed` rather than walked or dropped.
- No subtree is skipped by name. `node_modules` is walked, so an independent checkout anywhere is found,
  subject only to actual git metadata, disclosed failures and the scan limits.
- An entry whose inspection fails (anything other than "does not exist") is named in `foldersNotListed` and
  counted. A `.git` that cannot be looked at makes its folder a checkout found, recorded as not read from
  that very inspection (`MARKER_NOT_INSPECTED`, `cannot-inspect`, reviewer ECC-03). It is never asked again,
  so a later look that succeeds cannot make it readable. No child named `.git` of it is walked.
- A link is never followed. Every link found is named in `linksNotFollowed`.
- The same checkout reached twice (two roots over one folder) is reported once, told by its filesystem
  identity (device and file id), never by a case-folded or slash-folded spelling (SEC-03). The report
  contract likewise refuses a checkout named twice only for the very same text.
- **F06: one rule for a usable identity** (`usableIdentity`): it reads as `device:file`, both numbers, and
  the file id is not 0. A checkout whose identity is not usable is keyed by its exact path text, so two
  distinct checkouts are never merged. It is also **recorded as not read** (`IDENTITY_NOT_READ`: unsupported,
  `cannot-inspect`), with no git call in it, and the result says it is incomplete. A git folder, or a child
  beside one, whose identity is not usable is treated as having none.

## Paths: split and compared the platform's own way (SEC-01)

Every split of a path into its parts, and every containment comparison, follows the platform. On Windows
both slashes separate parts, and containment folds letter case one character for one character
(`foldCase`, reviewer ECC-01), so a path is never judged outside a folder it lies in. Two names NTFS keeps
apart never fold to one key. Two roots are one root only when they are one folder by identity. On POSIX
only `/` separates parts: a backslash is an ordinary character of a file name. A name holding one is one
part, looked at and, if it is a link, checked and followed as one part, exactly as the system opens it; and
`a\b` and `a/b` are never taken for one place.

## carry-out, step by step

1. **Authorisation**, before any access to the report path: the card's kind, its approved state, its expiry
   (a lapse is recorded through `executionCheck` with no payload) and its tenant. The report path and the
   backup folder must be full local paths.
2. **The report**: placed, then read once through a bounded read of a plain file, hashed from those bytes
   and matched to the card, then checked by S3.
3. **The backup folder and every listed checkout**, before anything is written:
   - the backup folder must place at exactly the approved path, as a folder or not yet made. Nothing is asked
     of the folder itself until its placement succeeds (F04, `destinationHolds`, `stillApproved`);
   - every checkout the report lists, read or not, with commits or without, is placed. It must still be a
     folder, must have a usable identity, and must be a different folder from every other entry (F02, F06).
     Otherwise the carry-out is refused with "run the check again and decide a new card", and the path text
     as written is never used in place of a placement;
   - the backup folder may not lie inside a listed checkout or hold one.
4. **Payload**: the exact payload is built again and `executionCheck` passes, all before anything is written.
5. **The claim** (SEC-06): its place is checked to lie inside the governed checkout before it or any folder
   for it is made. Every folder made for it is entered in the ledger as it is made, a partly made path
   included. The claim itself is an exclusive, held reservation, entered in the ledger the moment it exists
   and before this run's token is written through the held handle. A failure part way is refused as what it
   is, not as another run's claim, and every folder and claim it left is named by path.
6. **The temporary folder** (`temporaryFolderProblem`, R10-02). This is checked once, before anything is
   reserved or created for a bundle, and only when there is a bundle to write.
   - Criterion 11 is applied to the folder.
   - The links and junctions that already exist on it are resolved by `placeOf`. A folder whose real name
     cannot be read is not used (F03: "could not be confirmed").
   - It must lie inside none of these: the governed checkout, the backup folder, any checkout in the report.
   - The resolved folder and every parent up to the drive root are then listed. The folder is not used if
     any of them holds an entry named `.git`, in any letter case. That entry can be a file, a folder or a
     link, whether or not the link leads anywhere. The folder is also not used if any of them cannot be listed.
   - When it is not used, nothing is made: no staging folder, no scratch folder, no bundle and no reservation.
     The card is recorded failed, and `receipt.json` is still written. The receipt's `temporaryFolder.problem`,
     each `failed` entry and the recorded outcome (`restore check: not run (...)`) give the reason as one
     fixed phrase with no path:
     - "the temporary folder lies inside a checkout";
     - "the temporary folder could not be confirmed to lie outside every checkout";
     - "the temporary folder was refused under criterion 11";
     - "the temporary folder lies inside the governed checkout, the backup folder or a checkout in the report".
7. **Each readable checkout listed with no commits on no remote is asked again** (F07, `confirmNothingToCopy`).
   It is placed, S1 is applied again, and its live selection must still be empty with the fingerprint the
   report carries. If git now names commits on no remote, because one was made or the report was not what git
   answers, that checkout fails, and no reservation or bundle is made for it. The other checkouts go on. Those
   confirmed are counted in `checkoutsConfirmedWithNoCommitsOnNoRemote`.
8. **Bundles**, one per readable checkout with commits on no remote. For each:
   - S1 again, then the one selection, which must match the approved fingerprint before and after git writes;
   - the newest commit of that live selection, asked of git again before and after it writes, which must be
     exactly the report's newest commit (SEC-02); the restore check then looks for this live answer, never for
     a value the report alone supplied;
   - the name is reserved and held; git writes into a private staging folder;
   - the bundle header must hold exactly the approved commits;
   - the bytes are copied in through the held handle, and `git bundle verify` checks the file.
   - **F08: each bundle record says what is true of it.** Once a file is created in the backup folder it is
     listed, with `fullyWritten` (every byte copied and its hash matched git's file), `verified` (`git bundle
     verify` passed), `commitsSelected` (what it was meant to hold) and `commitsCopied`. `commitsCopied` is
     above zero only for a verified bundle. `sha256` is null when the file could not be read back. The receipt
     counts `bundlesCreated`, `bundlesFullyWritten` and `bundlesVerified` separately, and its `commitsCopied`
     adds up verified bundles only.
9. **Restore check** on the first bundle that is both fully written and verified:
   - S1 again;
   - a new, empty scratch folder, made an empty bare repository;
   - the remote-tracking history is supplied only when the bundle names prerequisites;
   - the copy is fetched with only the local file protocol allowed;
   - the restored copy must hold the newest commit on no remote, as git named it in step 8.
10. **Receipt**, through a held reservation, then the outcome through `recordStoredExecution`: counts and fixed
    phrases only, with the receipt shown as `written` or `NOT written` and never its digest. The digest is shown
    in the command's own output. The restore check is "not needed" only when no bundle was planned and every
    readable checkout listed with no commits on no remote was confirmed so. The receipt is written even when no
    bundle was written, so the backup folder does not exist yet. Its folder is checked before it is made, then
    checked again once it is made, then checked again on the held file. This covers a card with nothing to copy
    and a temporary folder that was refused.

## Rules both tools keep

- **Two counts.** The commit count and "changed files detected, not copied" stay separate in the report, the
  card and the receipt. **W10:** the report and the card say "commits selected for copying: N", because nothing
  has been copied when they are written. Only the receipt says "commits copied: N", and it counts verified
  bundles only. None of them says or implies that uncommitted work is protected or backed up, or that the
  bundles alone bring back a checkout whose source and remote copies are both lost. The tests fail on such words.
- **Real names (F03).** `placeOf` requires the real name of the part of a path that exists. When that cannot be
  read, the path is refused ("the real name of the part of it that exists cannot be read, so where it leads is
  not known"), and the spelling as given is never used instead. This applies to `--out`, `--card`, `--dest`, the
  roots, the report, the backup folder, each listed checkout and the temporary folder.
- **Paths first.** A network or device path is refused before any filesystem or git call uses it. Each path is
  placed by `placeOf`, which checks every existing link's target before following it, and refuses a `..` that
  would name two places.
- **Device names (R10-01).** On Windows, `pathProblem` judges every path component on its own, through
  `namesWindowsDevice`:
  - a leading drive prefix such as `C:` is removed from the first component;
  - the text before the component's first dot is taken, and its trailing spaces are removed;
  - that text is compared, ignoring letter case, with the device names: `CON`, `PRN`, `AUX`, `NUL`, `COM0` to
    `COM9`, `LPT0` to `LPT9` (with the superscript digits), `CONIN$`, `CONOUT$` and `CLOCK$`.

  So `NUL .txt`, `con .log`, `COM1  .x`, `aux.`, `LPT1 `, `C:NUL` and `C:NUL .txt` are refused, in any component.
  `nullable.txt`, `console` and `auxiliary` are accepted.

## Tests

The test names in `projectos/agent/test/rbtBackupScan.test.ts` and `projectos/agent/test/inboxExecutor.test.ts`
say which behaviour each test covers, including the pilot scope's findings F01 to F12 and the earlier review
ids cited in the code comments (ECC, SEC and run-10 and run-11 ids). This document does not restate that
mapping. The earlier review rounds were not re-analysed for this document. Test and validator results belong
to PRs #115 and #116, not to this document.

## Residual risks

These are the risks this phase identifies and does not close. None of them names a client project or path.

1. **A folder swapped for a link between a check and a create.** Node has no folder-relative create.
   - *When:* another process swaps an output folder for a link between the containment check and the
     exclusive create.
   - *What can happen:* an empty reservation, and folders made with it, can exist for a moment where the link
     leads.
   - *What cannot:* no byte is written there, because the held file is checked before any byte is written. The
     empty reservation is taken back only if it is the held file. Whatever is left is in the ledger and named
     by path.
2. **A swap during clean-up.**
   - *What can happen:* the item is left where the link led, and named.
   - *What cannot:* nothing else is removed. Removal is by identity, or by the held empty file.
3. **A swap between a temporary folder's identity check and its removal.**
   - *What can happen:* the removal can act on what was put at that one name, under the system temporary
     folder, outside every checkout.
4. **A swap of the report between placing and reading.**
   - *What cannot:* the report is used only if its sha256 is the approved one and it is within the byte limit.
5. **The reservation race in `discard`.** The reservation is moved into a private folder beside it, and removed
   only if it is still the held, empty file; anything else is put back without overwriting.
   - *What can happen:* if putting it back fails, the item stays in that private folder. The folder is entered
     in the ledger and named.
6. **Claim release race.**
   - *What can happen:* a process that rewrites the claim between this run's token check and the removal can
     have its claim removed.
   - *What cannot:* a claim not holding this run's token is never removed on purpose.
7. **A drive letter mapped to a network share.**
   - *What can happen:* it is not recognised as a network path, so the share is reached through that letter.
   - *Why it is open:* the path rules see only two leading slashes or backslashes, devices and streams. The
     owner maps drive letters, and the model trusts the machine.
8. **What the temporary-folder check cannot see (R10-02).** It looks for an entry named `.git` in the folder and
   its parents.
   - *What it does not detect:* a bare repository; a work tree whose repository folder is elsewhere and which
     holds no `.git` entry; a checkout that is not on the folder's path.
   - *What can happen:* a staging or scratch folder can be made inside such a place. It is still checked against
     the governed checkout, the backup folder and every checkout in the report, and it is removed by identity
     afterwards.
   - *A swap:* a parent changed between the listing and the creation is a swap, outside the threat model.
9. **Remote-tracking refs are as recorded.** Nothing is fetched, so a stale ref can count a commit as on no
   remote, or hide one. The report says this in words.
10. **What the selection leaves out.** Commits reachable only from other refs (notes, custom namespaces) or from
    older stash entries are not counted or copied. Older stash entries are named.
11. **S1 is deliberately narrow.** A checkout with a harmless setting not on the list is reported as not read.
    That is fail-closed, never silent: the result says it is incomplete, and the category names the reason. The
    list can be widened key by key.
12. **Linked worktrees and submodules are reported as not read.** Their committed history is not guaranteed to be
    covered: only commits reachable through the one selection in a supported checkout are counted. A linked
    worktree's branches are counted through its main checkout. Its detached HEAD, and a submodule's own history,
    may not be counted. Their uncommitted changes are not counted.
13. **A remote url written with backslashes means "not read" (SEC-04).** S1 refuses every backslash escape in the
    checkout's settings, as the structure file requires.
    - *When:* a checkout was cloned from a local path spelt with backslashes, or its settings hold a backslash
      anywhere.
    - *What happens:* it is recorded as not read (`unclassifiable-settings`), counted, and makes the result
      incomplete: fail-closed, never silent. It is not copied.
    - *What the owner can do:* set its url with forward slashes, and it is read.
14. **A folder whose identity is not usable (SEC-03, F06).**
    - *When:* the folder's identity cannot be read, or is a file id of 0.
    - *What happens:* the scan records it as not read (`IDENTITY_NOT_READ`), with no git call in it, and the
      result says it is incomplete. carry-out refuses a report that lists a checkout whose identity is not usable
      now, and one that lists one folder twice. So no second bundle of the same commits is written.
    - *What cannot:* nothing is dropped, and two distinct checkouts are never merged.
15. **A checkout's state between its re-check and the end of the carry-out (F07).** A commit made in a checkout
    listed with no commits, after it was asked again, is not seen by this run. The receipt counts what was
    confirmed when it was asked.
16. **The error stream as a signal (F01).** A git build that writes a routine message on the error stream for a
    critical read makes the checkout not read: fail-closed, never silent. The one routine message known to occur,
    the graft-file deprecation hint, is switched off in S2. The tests expect the supported environment above to
    write nothing there for these reads in a supported checkout. Whether that holds is for the test run on the
    pull requests to show, not for this document.
17. **Tags the selection cannot leave out exactly (ECC-04).** A tag that names no commit is left out by name. More
    than `MAX_NON_COMMIT_TAGS` (256) such tags, more than `MAX_TAG_CHAINS` (256) tags of tags, or such a tag whose
    name holds a pattern character, make the checkout not read: fail-closed, counted, and the result says it is
    incomplete. A tag of a tag is judged by what its chain finally names, so a commit reachable only through one
    is counted and copied.

### The pilot scope's exclusions (P7) and residuals (R)

The pilot scope's P7 conditions are outside the pilot, and its section R records three residuals. Each is LOW
and disclosed here. An exclusion never excuses a failure of a safeguard on supported input, and an untrusted card
or report stays untrusted even when it describes an unsupported checkout.

| # | Condition | What can happen | What cannot, or what the tools do |
| --- | --- | --- | --- |
| P7-1 | Production use on POSIX, WSL or another unsupported system | nothing: both commands refuse off Windows (F12) | no path is touched and git is not started |
| P7-2 | Case-sensitive Windows folders | two folders whose names differ only by case are judged one place by containment checks, which can refuse a path that is in fact outside a checkout | a `.git` entry is told by identity (S5); two roots or two checkouts are merged only by identity, never by spelling |
| P7-3 | File names the file system interface cannot represent losslessly | such a folder can be missed by the walk or not be placed | a folder that cannot be listed or inspected is named and counted, never taken as empty |
| P7-4 | Remote, mapped, virtual or non-NTFS drives | a drive letter mapped to a share is reached through that letter (residual 7); identities may be unreliable (P7-5) | a path starting with two slashes or backslashes, or naming a device, is refused everywhere |
| P7-5 | Unreliable folder identities | see R3 | a missing or zero identity is unusable: not read in the scan, refused at carry-out (F06) |
| P7-6 | A path substituted, linked, renamed or changed after it was inspected | the swap windows of residuals 1 to 6 | no byte is written through a path the held file was not checked against; every item left is named |
| P7-7 | Malicious change to the installation, inbox store, environment or git program | the tools' checks can be defeated | outside the trust model (P4); not detected |
| P7-8 | A repository prepared to redirect git beyond S1's inspections | git may read or act through that arrangement | S1 inspects the arrangements it lists and S2 fixes the environment; anything else is not detected |
| P7-9 | Git features, settings grammars or transports outside S1, S2 and the recorded versions | behaviour other than the tests show | S1 refuses unknown settings; S2 disallows every protocol but the restore's local file one |
| P7-10 | Work outside the agreed selection | commits reachable only from other refs (notes, custom namespaces) or older stash entries are not copied | older stash entries are named (residual 10) |
| P7-11 | Stale or wrong remote-tracking refs | a commit can be counted as on no remote, or hidden (residual 9) | the report says the refs are as recorded and nothing was fetched |
| P7-12 | A checkout left out of the approved report entirely | it is not copied, and carry-out cannot tell | carry-out copies only what the approved report lists, each placed and identified again |
| P7-13 | Work made after the scan in a checkout the report does not list | it is not copied | for a listed checkout, a change since the scan fails that checkout (F07, residual 15) |
| P7-14 | The process killed or the machine failing part way | a claim, a reservation, a staging or scratch folder, or a part-written bundle can stay, and the outcome may not be recorded | nothing is written over; a claim left behind refuses the next run of the card until the owner looks and removes it; an item left is never taken for a finished one, since only a verified bundle is listed as copied |
| R1 | Roots that differ only by letter case on Windows | on a case-sensitive Windows folder, two such roots are two folders by identity and are both walked; containment can still judge them one place (P7-2) | the text-based root de-duplication was removed (ECC-01): roots are one only by identity |
| R2 | Folder names that are not valid Unicode, on POSIX | they can be skipped | POSIX is not supported in production (P7-1) |
| R3 | A file system that reports colliding or unstable identities that are not missing or zero | two distinct checkouts with one colliding identity are reported as one, so the second is neither counted nor copied; at carry-out two such entries are refused as one folder. An identity that changes between scan and carry-out is not detected by identity alone | a missing or zero identity is unusable (F06); every checkout is placed again at carry-out and its selection fingerprint asked again |

## Stated limits

- **No test or validator result is recorded here.** Results belong to PRs #115 and #116, both merged (see Status), not to this document.
- **Formats.** The report schema is `projectos-rbt-backup-check/4`: `upperBoundStatement` is now `statusStatement`,
  and `changedFileCountIsUpperBound` is gone. The receipt schema is version 4, with the F08 bundle fields and
  counts, `statusStatement` and `removed`. carry-out refuses a report written under an earlier schema, so a card
  made from one is not carried out.
- **What stays on this machine.** The report, the receipt, the bundles and the command output name client
  folders, so they stay on the owner's machine. The recorded outcome carries counts and fixed phrases only, with no path and no digest. The card's owner-facing text carries counts only, and its payload carries counts, the report and backup folder paths, and the report's sha256, with no client name.

## Owner steps that remain

- The owner runs `projectos rbt backup-check` on the owner's own machine, and, for an approved card,
  `projectos inbox carry-out --id <card>`.
- Reports, receipts, bundles and command output stay on that machine.
- Only counts go to the public repository.
- The plan entry for this phase is corrected by a later plan change that the owner approves. This document does
  not make that change.

## Findings and dispositions

This section lists the 27 review findings recorded against the three stopped runs. It covers Run 13 (8 findings:
6 MEDIUM and 2 LOW), Run 19 (14 findings: 7 HIGH and 7 MEDIUM) and Run 20 (5 MEDIUM).

How to read the tables:

- **Adopted-code note** says what the source analysis found in the adopted code, by identifier, for the reviewed file. Where the merged code or tests contradicted a note, the note was corrected here. A note that was not re-checked is the source's, and is not restated as fact.
- **Disposition** was checked against the merged code and the named tests of PR #115 (`5e729f35`) and PR #116 (`76cdcf74`). Where a test exists, it is named by its title. "Open follow-up" marks a gap that remains. "Not confirmed" says what could not be found. The tests were read, not run, for this document. No disposition is taken from a review seat's verdict, because the seats reviewed whole pull requests, not these ids.
- Run 13's reviewed candidate is not the adopted state, and line numbers differ. Run 13 findings are therefore mapped by identifier, not by line.
- Run 19 reviewed a different, from-scratch implementation. Its applicability verdicts are the source's. The dispositions were checked against the adopted code.

### Run 13 (8 findings: 6 MEDIUM, 2 LOW)

Run 13's reviewer records came from the stopped run. Seven older Run 13 reviewer records, holding 25 further ids, were
not analysed for this document.

| Id | Severity | Finding (short) | Adopted-code note | Disposition |
| --- | --- | --- | --- | --- |
| REC-01 | LOW | The phase record's objective describes superseded behaviour (branch-only selection, restore keyed on a configured remote, an upper-bound changed-file count). | Not applicable: the record file is not part of PR #115 or #116. | Correction of the plan entry is a later plan change that the owner approves (Card 158). |
| ECC-F3-01 | MEDIUM | A single readable checkout listed with no commits gains a commit after the scan, yet the receipt and output said "no checkout had commits on no remote". Disclosure of the mismatch was asked for. | The re-check (`confirmNothingToCopy`) and the `NOT_CONFIRMED_EMPTY_RESTORE` detail are claimed in the executor; a named regression test is claimed. | Addressed in merged PR #116 (`76cdcf74`). Test "reviewer ECC-F3-01: the only readable checkout, listed with no commits on no remote, gets a commit after the scan: the receipt and the output say the selection changed, and claim no passed restore". |
| ECC-F3-02 | MEDIUM | The receipt's SHA-256 was passed into the recorded outcome, against the counts-and-fixed-phrases rule. Only a fixed receipt status was asked for. | The recorded outcome uses the fixed text `receipt: written`; the digest appears only in command output. A test asserts no 40 to 64 character hex run in the stored detail. | Addressed in merged PR #116 (`76cdcf74`). Test "writes one checked bundle per checkout with commits on no remote, the receipt, proves one restores with the history it needs, and is recorded done" asserts that the recorded outcome holds no 40 to 64 character hex run and shows `receipt: written`. |
| ECC-F4-01 | MEDIUM | `settingsVerdict` returned "unsupported" on an unclassifiable promisor value before reading a later partial-clone key. | The verdict checks partial-clone keys across every line first. Regression cases use `promisor = invalid` followed by `extensions.partialclone`. | Addressed in merged PR #115 (`5e729f35`). Test "reads a boolean as git does, and gives each partial-clone setting its own category (criterion 14)" asserts that `promisor = invalid` followed by `extensions.partialclone` is a partial clone. |
| ECC-F5-01 | MEDIUM | The ECC-05 test forced the copy to fail, so the destination-hash check was untested when the copy succeeds. | A test is claimed where the copy succeeds and the destination hash is unreadable or differs. | Addressed in merged PR #116 (`76cdcf74`). Test "reviewer ECC-F5-01: a bundle copied whole whose destination hash cannot be read, or differs, is not verified: failed, no commits copied for it, disclosed, and the other bundle kept". |
| ECC-F5-02 | MEDIUM | No test fails receipt publication after successful bundles, so that disclosure and cleanup were untested. | The receipt decision and its disclosure exist in the executor, and a test covers a receipt that cannot be published. | Addressed in merged PR #116 (`76cdcf74`). Test "reviewer ECC-F5-02: a receipt that cannot be published after both bundles were verified fails the card, keeps the bundles, discloses the receipt path and releases the claim". |
| FILES7-ECC-01 | LOW | The fixed-git test assertion was compared with production constants, so removing an override from the constant also removed it from the expectation. | The test asserts each required override as a literal. | Partly addressed. In merged PR #115 (`5e729f35`), the check tool test "reading never writes, and every git call of the scan is the one fixed form: options, command-scope settings, isolation and a time limit (criterion 2, S2)" asserts `--no-optional-locks`, `--no-replace-objects` and the 12 command-scope overrides as literals (through `expectFixedGit`). In merged PR #116 (`76cdcf74`), the carry-out test "writes one checked bundle per checkout with commits on no remote, the receipt, proves one restores with the history it needs, and is recorded done" asserts those 12 overrides as literals, and still reads the two fixed options from `GIT_FIXED_ARGS`. Open follow-up: both identity-chain tests ("makes every git call of the production identity chain with the S2 fixed arguments, configuration, isolation and time limit (T10, S2)" and "PR116-B2-L1 (T10/S2): carry-out asks what the checkout is through the fixed git form, with no identity override") still compare with `GIT_FIXED_ARGS` and `GIT_BASE_CONFIG`. |
| INT-01 | MEDIUM | The receipt SHA-256 reached the stored audit detail that the inbox store persists. | Same change as ECC-F3-02. `inboxStore.ts` is changed by neither PR. | Addressed in merged PR #116 (`76cdcf74`), as ECC-F3-02: the recorded outcome holds no digest (same test). |

### Run 19 (14 findings: 7 HIGH, 7 MEDIUM)

| Id | Severity | Finding (short) | Source's applicability verdict and adopted-code note | Disposition |
| --- | --- | --- | --- | --- |
| files-1/1.F1 | HIGH | `--card` is not refused inside a scanned checkout, so a card written there after the scan changes the checkout. | Applies. The check tool refuses a `--card` inside a discovered checkout; the test named in the disposition asserts this. | Addressed in merged PR #115 (`5e729f35`). Test "T06: --card and --dest inside a discovered checkout (directly or through a junction) and a --dest holding one are refused (T06)". |
| files-1/2.F2 | HIGH | Output containment is checked lexically, so a junction or symlink ancestor could redirect a report, bundle or receipt. | Applies. Both commands place paths through `placeOf`, which resolves links and junctions and calls `physicalPlaceOf` for paths with dots. The executor checks placement and the held file's identity on each bundle and receipt write (`destinationHolds`, `writeHeldText`). | Addressed in merged PR #115 (`5e729f35`) and PR #116 (`76cdcf74`). Tests: "T06: --card and --dest inside a discovered checkout (directly or through a junction) and a --dest holding one are refused (T06)" (in PR #115); "LOW (T05): a backup folder whose parent became a junction after the approval is refused, and nothing is written where the junction points" (in PR #116). |
| files-1/3.F3 | HIGH | The bundle step recomputes remotes and counts without comparing them with the approval, so a remote lost after approval can widen the copy. | Applies. The commit set and count are compared with the approved entry before and after copying (`changedSinceApproval`). Whether a remote-only change alone is refused was not confirmed. | Addressed in merged PR #116 (`76cdcf74`) for changes to commits. Test "a checkout that gained a commit after the approval is not copied, the card is recorded failed, and the unchanged one is copied". Not confirmed: a change to remotes alone, with the commit set unchanged; no test of that case was found. |
| files-1/4.F4 | MEDIUM | Scratch cleanup in the restore check removes a folder recursively after an init that may fail. | Partly applies. The scratch folder is made by the command's own helper, ledgered and removed by identity. Whether that answers the collision concern is unclear. | Partly addressed in merged PR #116 (`76cdcf74`). Tests: "a scratch folder it cannot remove is named by path, fails the restore check, and is counted in the outcome"; "LOW (T17): a scratch folder that cannot be made is reported, no folder is made, and the bundles and receipt still stand". Not confirmed: a folder already present at the scratch path; no collision test was found. |
| files-1/5.F5 | MEDIUM | Whole-file hashing of binary bundles could exhaust memory. | Does not apply as worded: there is no whole-file helper; hashing streams through a fixed-size buffer. | Not applicable as worded (source's verdict). Checked: neither file calls a whole-file read; the bundle hash is read in fixed-size chunks (`readSync` loops in `rbt/backupScan.ts`). |
| files-2/1.F2-01 | HIGH | The scan stops silently at the depth limit, and deeper checkouts can be absent without disclosure. | Applies. Reaching `maxDepth (64)` is named in the report and makes the result incomplete. Independent checkouts nested inside another checkout are found and read on their own (test named in the disposition). | Addressed in merged PR #115 (`5e729f35`). Tests: "a depth or folder limit that stops the scan is named, the report says it is incomplete, and no card is written (criterion 15)"; "finds an independent checkout nested inside another checkout, and reads each on its own". |
| files-2/2.F2-02 | MEDIUM | No test injects a failure of the newest-commit presence check after fetches succeed. | Applies. The restore copy's presence check (`for-each-ref --contains`) runs after its fetches. | Addressed in merged PR #116 (`76cdcf74`). Test "a bundle whose restored copy does not hold the newest commit on no remote records the card failed, and the scratch folder is still removed" makes that check answer that the copy holds nothing, after the fetches have succeeded. |
| files-3/1.RBT-R4-01 | MEDIUM | Tests check count labels without their numbers in card text. | Applies. The changed-file value is asserted in report text, and the commit-count value is asserted in card text (test named in the disposition). | Addressed in merged PR #115 (`5e729f35`). Test "writes a card that passes the plain-English check, carries counts only, and keeps the two counts apart" asserts `commits selected for copying: 3` and `2 checkouts with commits on no remote` in the card text. |
| integration/1.INT-01 | HIGH | Output containment uses normalised path text (the same concern as files-1/2.F2). | Applies, on the same evidence as files-1/2.F2. | Addressed in merged PR #115 (`5e729f35`) and PR #116 (`76cdcf74`), as files-1/2.F2. Tests: "F03: an --out, --card or --dest whose existing part has no readable real name is refused before any git call, and nothing is made" (in PR #115); "reviewer T19/F03: a report path whose existing part cannot be placed is refused before anything is created" (in PR #116). |
| integration/2.INT-02 | HIGH | A card path inside a checkout is not tested. | Applies. The refusal exists (as files-1/1.F1), with its test. | Addressed in merged PR #115 (`5e729f35`), by the test named under files-1/1.F1. |
| integration/3.INT-03 | HIGH | The approval does not bind the source identity or ref tips, and the restore check takes its expected commit from the live source. | Applies. The live newest commit is compared with the approved one before copying and again after. A source-change test exists; a remote-removal case was not located. | Addressed in merged PR #116 (`76cdcf74`) for commit changes. Tests: "a checkout that gained a commit after the approval is not copied, the card is recorded failed, and the unchanged one is copied"; "SEC-02: a report that keeps the right count and fingerprint but names an older, published commit as the newest is not copied, and the restore check looks for the newest commit git names now". Not confirmed: a remote removed after approval; no such case was found. |
| integration/4.INT-04 | MEDIUM | History helpers in `inboxStore.ts` run git without the fixed options or time limits. | Applies to `inboxStore.ts`, which neither PR changes. Carry-out's own git calls, including those that reach the store, take the fixed arguments through `fixedGitSystem`. | Addressed for carry-out in merged PR #116 (`76cdcf74`). Tests: "writes one checked bundle per checkout with commits on no remote, the receipt, proves one restores with the history it needs, and is recorded done" asserts the fixed form on every git call of the run; "PR116-B2-L1 (T10/S2): carry-out asks what the checkout is through the fixed git form, with no identity override". Open follow-up: the other inbox commands were not changed, so their git calls still lack the fixed options. |
| integration/5.INT-05 | MEDIUM | Two carry-outs can overlap, because the execution check and the record are locked separately. | Applies. The only lock is the per-card claim. No test runs two attempts at the same time. | Open follow-up. The per-card claim is the only lock (one carry-out of a card at a time, per the code's comment). Test "a card another carry-out holds: the second run is refused before anything is written and records nothing" covers a claim already held. Not confirmed: any simultaneous-attempt test. The scope document does not place this outside its threat model, so this record does not say so. |
| integration/6.INT-06 | MEDIUM | Scratch folder ownership and collision handling. | Partly applies (see files-1/4.F4). Tests for an initialisation failure and a scratch-creation failure exist (named in the disposition). | Partly addressed in merged PR #116 (`76cdcf74`). Tests: "LOW (T17): a scratch repository that git cannot create is reported, its folder is removed, and the card is failed" (initialisation failure); "LOW (T17): a scratch folder that cannot be made is reported, no folder is made, and the bundles and receipt still stand" (creation failure). Not confirmed: no name-collision test was found. |

### Run 20 (5 findings, all MEDIUM)

For these five findings only the ids and the severity survive. Their text was not kept and cannot be recovered. They
are not mapped to adopted code. The two-seat review of PRs #115 and #116 is the substitute for the review they
would otherwise have had.

| Id | Severity | Text | Disposition |
| --- | --- | --- | --- |
| files-3/F3-01 | MEDIUM | Not kept; unrecoverable | Cannot be confirmed: the text is unrecoverable. The two-seat reads of PR #115 (`5e729f35`) and PR #116 (`76cdcf74`) are the substitute. |
| files-3/F3-02 | MEDIUM | Not kept; unrecoverable | Cannot be confirmed: the text is unrecoverable. The two-seat reads of PR #115 (`5e729f35`) and PR #116 (`76cdcf74`) are the substitute. |
| files-4/ECC-F4-01 | MEDIUM | Not kept; unrecoverable | Cannot be confirmed: the text is unrecoverable. The two-seat reads of PR #115 (`5e729f35`) and PR #116 (`76cdcf74`) are the substitute. |
| files-4/ECC-F4-02 | MEDIUM | Not kept; unrecoverable | Cannot be confirmed: the text is unrecoverable. The two-seat reads of PR #115 (`5e729f35`) and PR #116 (`76cdcf74`) are the substitute. |
| files-7/FILES7-01 | MEDIUM | Not kept; unrecoverable | Cannot be confirmed: the text is unrecoverable. The two-seat reads of PR #115 (`5e729f35`) and PR #116 (`76cdcf74`) are the substitute. |

### Totals

| Run | Findings | Severity breakdown | Status here |
| --- | --- | --- | --- |
| Run 13 | 8 | 6 MEDIUM, 2 LOW | Text kept for all 8 |
| Run 19 | 14 | 7 HIGH, 7 MEDIUM | Text kept for all 14 |
| Run 20 | 5 | 5 MEDIUM | Ids and severity only |
| **Total** | **27** | | |

## Note, 2027-01-01: F75 slice 2 (per-working-copy settings)

The backup check now reads checkouts whose settings enable `extensions.worktreeConfig` (the only extension it accepts, in `config`, with a git boolean value), with format version 1 allowed. It reads a plain `config.worktree` file in the git folder whenever one is present, with the extension on or off. That file is read with the same byte bound and UTF-8 rule as `config`, is refused for every extension and for `core.repositoryformatversion`, includes and `core.worktree`, and otherwise uses the same allow-list. `config` and `config.worktree` are judged separately; partial-clone precedence applies once both are readable text. The report's `supportedStatement` text changed accordingly; carry-out accepts the text on main too. Linked worktrees and submodules are still not read: no `.git` pointer is followed, so no worktree admin folder is ever used as a git folder. Checkouts with object alternates and shallow clones are still not read. The adoption and the "not to be run" status of this phase are unchanged. This note does not change the phase record.
