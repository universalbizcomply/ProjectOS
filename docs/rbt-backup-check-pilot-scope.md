# PROJECTOS-RBT-BACKUP-CHECK1A — Pilot scope and stopping rule (plan v1.51)

This file is part of the phase and outside its write paths. The implementer and the independent
reviewer both read it. It was drafted by the reviewer seat at the owner's request after twelve demo
runs in which each review found new counter-examples although every earlier finding had been fixed.
It bounds what "done" means for the pilot. It does not lower the bar inside that boundary.

Recorded acceptance environment: Windows 11 Pro 10.0.26300, Node.js 24.21.0, Git for Windows 2.55.0.

### P1. Authority and purpose

This pilot provides an owner-operated, local check of Git working checkouts and an owner-approved copy of the committed work selected by this phase.

This document defines the complete acceptance domain for the pilot. It takes precedence over any broader interpretation of words including "all", "any", "every", "never", "nothing", "complete", "supported" and "ordinary" in the phase description, its acceptance criteria and its structure document.

The existing nineteen acceptance criteria and S1 through S5 continue to apply within the domain defined here.

The independent reviewer assesses conformance to this version of the domain and its enumerated properties.

### P2. Supported operating environment

The supported environment is:

1. The owner's own Windows PC.
2. The recorded Windows, Node.js and Git for Windows versions used for pilot acceptance.
3. Local, fixed NTFS volumes with ordinary Windows case-insensitive directory semantics.
4. Conventional drive-letter paths on those local volumes.
5. Filesystem names representable without loss by the Windows and Node.js filesystem interfaces.
6. Filesystems providing stable, non-zero directory and file identities whenever an operation relies on identity.
7. Owner-controlled scan roots, output folders, backup destinations and temporary folders.
8. An owner-controlled installation, governed checkout, tenant registry and inbox store.
9. A trusted Git executable, operating system and execution environment.
10. No concurrent modification of the relevant checkouts, cards, reports or folder topology during a command.

The owner establishes the environmental preconditions concerning local drives, filesystem configuration and concurrent use.

Both production commands refuse when `process.platform` is not `win32`, before accessing supplied filesystem paths, creating files or starting Git.

Unit tests of platform-independent helpers may run on other platforms. Passing such tests does not extend the supported production environment.

A failure to obtain a filesystem identity or canonical location required for a safety decision results in refusal or an explicitly incomplete scan.

### P3. Supported repositories

A supported checkout is one that passes the enumerated S1 checks using the recorded Git for Windows version.

Its settings conform to the specified S1 grammar and allow-list.

A checkout failing an S1 check is recorded under the specified not-read category and receives no bundle.

The reviewer verifies the enumerated S1 inspections and the specified S2 isolation. The reviewer does not require inspection of additional Git internals, additional metadata paths, additional configuration grammars or additional Git transport names unless this document is revised.

A checkout prepared in advance to redirect Git through arrangements outside those enumerated inspections is outside the pilot.

A damaged otherwise ordinary repository remains in scope for the Git failure and warning cases specified in P5.

### P4. Trust and authority

Command arguments, card details, report bytes, report fields and existing links or junctions on supplied filesystem paths are untrusted throughout both commands.

Approval authorises the exact payload and report hash. It does not waive path safety, schema validation, selection validation, exclusive creation or cleanup safeguards.

The approved report defines the set of checkouts to consider during carry-out. Carry-out is not required to establish the historical provenance of the report, rediscover the roots or detect checkouts omitted entirely from that report.

Carry-out verifies the live revision selection of every listed readable checkout, including those recorded with zero unpublished commits. A mismatch cannot be recorded as a successful copy of the approved selection.

Entries explicitly recorded as unreadable, unsupported or partial clones are not read through Git during carry-out. Their paths remain subject to containment checks.

### P5. Enumerated threats and required properties

The following is the complete threat and property inventory for this pilot.

**T01. Platform and platform stop**

Both production commands refuse outside Windows and under an engaged platform stop without writing or starting Git.

**T02. Unauthorised execution**

Wrong kind, wrong tenant, unapproved, expired and already claimed cards receive the specified refusal. Report-path filesystem access occurs only after the required initial card authorisation.

**T03. Report integrity**

The report is a bounded regular file. Its hash matches the approval. Its schema, applicable limits, generated statements, internal count relationships and selection fields pass the shared contract. The rebuilt payload passes the existing execution authority checks.

**T04. Forbidden path forms**

For every path input named in criterion 11, reject UNC and doubled-separator forms, Windows device namespaces, streams, the enumerated reserved device names and their R10-01 variants, and paths that are not full drive-letter paths where full paths are required.

No filesystem or Git call uses a path after its rejection.

**T05. Existing links and junctions**

Inspect existing path components and their link targets before following them. Refuse a forbidden target, unreadable target, uninspectable component, unresolved required existing prefix, excessive link chain or ambiguous parent traversal.

**T06. Containment**

Establish physical placement before creating output folders or their parents. Keep report and card outside the governed checkout and discovered checkouts. Keep the backup destination outside the governed checkout and listed checkouts, and prevent the destination from containing a listed checkout.

Every listed checkout participates in placement checks, whether or not it receives a bundle.

**T07. Temporary folders**

Apply the R10-02 checks to the temporary root, including every ancestor and the specified `.git` marker forms, before any bundle reservation, staging folder or scratch folder is created.

**T08. Discovery**

Exercise the enumerated S5 cases for independent nested checkouts, `node_modules`, metadata identity, overlapping roots, repeated checkouts and failed inspection.

A failed listing or inspection is disclosed. A scan limit is named, and a stopped scan cannot produce an executable card.

**T09. Unsupported repository arrangements**

Exercise every S1 category and the partial-clone precedence cases enumerated in criterion 14. Demonstrate that no checkout-dependent Git call is made for a refused checkout.

**T10. Git isolation**

All Git calls use the fixed S2 helper, the System seam, no shell, the specified time and output bounds, the required configuration overrides and the specified protocol policy.

The restore fetch alone permits the local file protocol.

**T11. Read-only behaviour**

On the supported acceptance fixtures, the working files, index and refs are unchanged after each command.

The tool performs no Git network operation and no lazy object fetch.

**T12. Revision selection**

Use the same specified revision selection for counting, fingerprinting, live agreement, bundling and restore verification.

Exercise ordinary branches, detached HEAD, tag-only commits, stash, older stash entries, unborn HEAD, no remotes, configured remotes without tracking refs, and tracking refs without configured remotes.

For this pilot "newest" means the first commit returned by the agreed Git revision command for that selection.

**T13. Inconclusive Git answers**

A timeout, output overflow, launch failure, unexpected exit code or diagnostic indicating ignored, broken, unreadable or incomplete input during a critical Git observation cannot produce a successful complete result.

The acceptance fixtures include a broken non-HEAD branch, a broken tag, a broken remote-tracking ref, an unreadable status subtree and inconclusive HEAD or stash identification.

Routine diagnostics of the specific Git operations that legitimately emit them are permitted.

**T14. Untrusted report planning**

Reject duplicate established checkout identities, inconsistent count fields, inconsistent empty and non-empty selections, and report limits different from the agreed contract.

Recheck the live selections of listed readable checkouts before accepting the operation as successful.

**T15. Exclusive creation**

Exercise existing target files, exclusive reservation failure, changed reservation identity, failed copy, failed hash and failed bundle verification.

Never overwrite an existing destination file. Retain successful independent bundles when another bundle fails.

**T16. Restore proof**

Restore the first fully written and verified bundle into an empty scratch repository.

Supply remote-tracking history only where prerequisites require it. Demonstrate the presence of the agreed newest selected commit.

Record whether prerequisite history was required and supplied. Record failure if a required restore does not pass.

**T17. Cleanup and disclosure**

Exercise creation, partial directory creation, missing identity, write, copy, hash, verification, removal and claim-release failures for the applicable ledger items.

Every command-created output, reservation, claim, staging folder, scratch folder, holding folder and output parent is accounted for through the ledger.

A temporary working directory created by the command may be accounted for as one owned tree, including its Git-created contents.

Disclose unresolved items by full path at the specified output times. A failure to release a claim produces a non-zero exit.

**T18. Accurate owner-facing claims**

Report committed and changed work separately. Only verified bundles contribute to commits copied.

The changed-file count describes Git status under the tool's fixed settings. It may differ from the owner's usual Git status.

No owner-facing text claims protection of uncommitted work or independent recovery of prerequisite-dependent history.

**T19. Regression and evidence**

The existing six automated checks pass. Every previously accepted in-scope finding has a regression test. The finish document lists the supported environment, complete S1 allow-list, unsupported categories, residuals and applicable cleanup limitations.

**T20. Public output**

The card text and the recorded inbox outcome carry counts and fixed phrases only. The finish document may hold technical descriptions, setting names, restrictions and explanations of residual risks. None of the three contains a client project name or an actual path on this machine. Paths appear only in the card's local payload, report.json, receipt.json and the command output, which stay on this machine.

### P6. Finite failure model

The ordinary failures covered for this pilot are the failure outcomes exposed by the existing System and BackupFiles operations used by the two commands.

Acceptance tests cover each applicable operation family at its security-relevant boundary:

1. Failure before creation.
2. Partial creation.
3. Failure after creation and before publication.
4. Failure during cleanup.
5. Failure releasing the claim after recording the outcome.

The reviewer requires representative failures for each operation family and each distinct ownership or disclosure decision.

The reviewer does not require every permutation of multiple simultaneous failures or every operating-system error code that produces the same handling branch.

Process termination, machine failure, operating-system compromise, power loss and resource exhaustion of the machine are outside this model.

### P7. Explicit non-goals and LOW residuals

The following conditions are outside the pilot. A finding requiring one of these conditions is recorded as LOW and disclosed under criterion 18:

1. Production execution on POSIX, WSL or another unsupported operating system.
2. Case-sensitive Windows directories, except that S5's check of a `.git` entry by its identity stays required.
3. Filenames that cannot be represented losslessly by the supported filesystem interface.
4. Remote, mapped, virtual or non-NTFS drives contrary to the environmental preconditions.
5. A filesystem that supplies unreliable identities contrary to the environmental preconditions.
6. Concurrent substitution, linking, renaming or modification of a path after inspection.
7. Malicious modification of the trusted installation, inbox store, execution environment or Git executable.
8. A repository deliberately prepared to redirect Git through an arrangement beyond the specified S1 inspections.
9. Git features, settings grammars or transport mechanisms outside S1, S2 and the recorded versions.
10. Recovery of work excluded by the agreed revision selection.
11. Detection of inaccurate or stale remote-tracking information without contacting a remote.
12. Detection of a checkout omitted entirely from an approved manifest.
13. Discovery of work created after the scan in a checkout absent from that manifest.
14. Recovery following abrupt process termination or machine failure.

An exclusion does not excuse a failure of an enumerated safeguard on supported input.

In particular, an untrusted card or report remains untrusted even when it describes an unsupported checkout.

### P8. Evidence required for a blocking finding

A blocking finding must provide:

1. An identifier from T01 through T20.
2. The specific failed acceptance property.
3. The source file, function and relevant lines.
4. A precondition within P2 through P6.
5. A concrete input, execution trace, failed assertion or direct code path demonstrating the failure.
6. The observable incorrect result.
7. The smallest regression test capable of distinguishing the defect from correct behaviour.

A hypothetical concern without an identified in-scope execution path is advisory.

A difference in implementation preference is advisory.

A request to extend the supported environment or add a security property is a design proposal.

### P9. Review closure

Before the correction run begins, the owner freezes the scope version, threat inventory, applicable regression inventory and outstanding blocking findings.

The first conformance review examines the complete frozen inventory, T01 to T20 and F01 to F12. Under plan v1.51 that is the review whose instruction lists no findings of an earlier review of the same run.

A review whose instruction does list earlier findings of the run is a correction review. Correction reviews examine:

1. Every outstanding blocking finding.
2. The corresponding regression evidence.
3. The production changes made to correct those findings.
4. Direct regressions in previously accepted properties caused by those changes.
5. The required automated check results.

In a correction review, a property the conformance review accepted is reopened by a regression that the correction introduced, by a MEDIUM failure already present where the correction changed the function containing the failed decision or a shared helper that decision depends on (editing an unrelated function in the same file does not count), or by a HIGH failure of that same frozen property on supported input, each shown with the evidence P8 asks for. A MEDIUM failure of a frozen property that the correction did not cause, in code the correction did not touch, is reported as LOW with the category `late-finding`, with the same evidence, for the owner to decide; it does not change the verdict of a correction review.

The independent reviewer gives APPROVE when every frozen blocking finding is resolved, the specified evidence is present, the required checks pass and no blocking violation of the frozen inventory remains.

A demonstrated failure on supported input that permits unauthorised execution, an unintended overwrite or deletion, forbidden network access, the silent omission of selected committed work, or a false report of a successful backup is HIGH whenever it is found.

Approval does not require a conclusion that every conceivable security defect has been excluded.

### P10. Newly discovered security classes

A newly discovered issue that requires a new threat, environment, failure class or property outside the frozen inventory is entered in a separate design-gap register.

The entry states the affected behaviour, precondition, potential impact and recommended disposition.

It does not reject implementation work satisfying the frozen acceptance inventory.

The owner may explicitly suspend the pilot, approve a scope amendment or schedule a follow-up phase.

A reviewer may recommend suspension where a new design gap presents a credible risk of substantial harm in the intended deployment. The decision to amend the frozen acceptance scope belongs to the owner.

A new example demonstrating failure of an existing frozen property remains an in-scope finding, handled under P9. Relabelling an existing violation as a new class is not permitted.

---

## F. Frozen findings at the scope freeze (plan v1.51)

These are the findings open when this scope was frozen. "Blocking" ones must be corrected in this
phase, each with the regression tests named. The others are closed as stated.

### Blocking

- **F01 (HIGH, T13; criteria 1, 12, 13).** A git answer is accepted on its exit code alone, so git can
  warn that it ignored a broken or unreadable ref and the tool still reports a complete result. One
  shared rule decides whether a critical git read is conclusive: HEAD and stash identification, ref
  listing, revision counting and fingerprinting, newest-commit identification, changed-file listing and
  bundle history comparison. On these reads ANY output on git's error stream makes the answer inconclusive: the checkout is "not
  read", or the operation failed. Bundle creation, the bare scratch repository's creation, bundle verification and the restore
  check's local fetch, which may write routine messages there, are judged by exit code alone. The "absent" answer
  (exit code 1) is accepted only with no error diagnostic. Tests: a broken non-HEAD branch, a broken
  tag, a broken remote-tracking ref, a status read with a warning about an unreadable folder, and an
  absence answer that carries an error diagnostic. The tests may supply git's answer through the
  System seam instead of damaging a real checkout.
- **F02 (HIGH, T06; criteria 11, 17).** `verifyForCarryOut` uses the supplied path text when the
  checkout's placement cannot be established. Every checkout entry in the report (readable, zero
  commits, unreadable, unsupported, partial clone) has its placement established before anything is
  created in the destination; a listed path that cannot be inspected, or is no longer there, refuses the carry-out and asks for a
  new scan, whatever the entry's recorded state. Test: an injected placement failure for an entry
  that receives no bundle, and one for an entry recorded as unreadable.
- **F03 (HIGH, T05; criteria 11, 17, 18).** `placeOf` and `physicalPlaceOf` continue with the
  unresolved spelling when the canonical name of an existing prefix cannot be obtained. Both require
  the existing prefix to resolve, build a missing suffix only after that, and keep "absent" distinct
  from "could not be inspected". Tests: an injected failure for an existing parent of each of the
  --out, --card, destination and checkout paths, each refused before anything is created. The
  temporary folder keeps the outcome R10-02 sets (the card is failed and receipt.json is still written).
- **F04 (HIGH, T05, T06; criterion 11).** `destinationHolds` inspects the destination after its
  placement check has failed, and `stillApproved` inspects it before the check. Both return at once if placement
  fails. Only after placement succeeds may either inspect the destination itself. Test: a junction
  whose target fails placement, with zero calls on the destination beyond those needed to establish
  placement.
- **F05 (MEDIUM, T03, T14; criteria 5, 13, 15, 19).** The shared report check accepts records the
  scan could never produce. It enforces: in each checkout the combined changed-file count equals tracked changes plus untracked files, and
  each checkout-derived report total equals the corresponding sum across checkout entries, and the unlisted-folder total equals the number of unlisted folders recorded; read and unread
  entries carry the right empty fields; zero commits go with no newest commit and the empty-set
  fingerprint; a positive count needs a newest commit of 40 lowercase hex characters; the filter and count-statement fields
  match what the tool does; the declared limits are the contract's; the generated count statements
  match the computed totals; totals stay safe integers. One test per rule.
- **F06 (MEDIUM, T14; criteria 13, 19).** Two spellings of one checkout in a report give two bundles.
  Carry-out refuses a report in which two entries have the same established folder identity, and
  refuses when an identity it needs for that is not available. One shared rule says what a usable
  identity is (present and not zero), and the scan uses the same rule. Test: two capitalisations of one
  existing checkout.
- **F07 (HIGH if unfixed, T14; criteria 4, 12, 13).** A readable entry recorded with zero unpublished
  commits is never checked at carry-out. Carry-out checks that the live selection of every listed
  readable checkout still matches the report, including the empty ones; this is checked before any reservation or bundle is made
  for that entry. A mismatch is treated as the tool already treats a changed selection in an entry
  with commits: no bundle for that entry, the other bundles are kept, receipt.json is written, the
  card is recorded failed with the count, and the output asks for a new scan. Carry-out does not re-scan roots and does not look for checkouts the report
  omits. Tests: a false zero in a report; a commit made after the scan.
- **F08 (MEDIUM, T15, T18; criteria 4, 5, 6, 16).** A bundle that was written and then failed
  verification is recorded with a positive copied count. Three states are kept apart: file created,
  fully written, verified. Only verified bundles count as commits copied; a failed entry may carry
  the intended count under a different name. The field names are the implementer's choice and are
  listed in the finish document. Test: a verification failure after a complete write.
- **F09 (MEDIUM, T17; criteria 17, 19).** The private holding folder that `discard` makes is outside
  the ledger unless it is left behind. Its whole life is reported through the command's ledger,
  including successful removal and an identity that could not be shown. Test: a failed bundle that
  triggers reservation clean-up.
- **F10 (MEDIUM, T17; criteria 17, 19).** A file operation that throws after something was created
  (for example a close that fails inside a `finally`) can skip the final ledger disclosure. The throw is
  caught at the command's top level, and after it the command exits non-zero, discloses every unresolved ledger item, attempts the claim
  release where one is held, and a failure in the release hides nothing else. Tests: one injected
  throw after creation for each of report publishing, card publishing, claim creation and claim release.
- **F11 (MEDIUM, T19; criteria 18, 19).** The finish document describes the S1 settings allow-list
  instead of listing it. It lists every accepted key, marking which take restricted values. The stale
  comment above `parseSupportedSettings` about accepted backslash escapes is corrected.
- **F12 (HIGH, T01; criterion 8).** Both production commands refuse off Windows, as P2 says: after
  the platform-stop gate, with a non-zero exit, and before any access to a supplied path or any git
  call. The platform is read through an injectable value so the tests cover both answers and count
  zero file and git calls on a refusal.

### Closed by wording (no reviewer finding may reopen them)

- **W1.** Criterion 6 means the first fully written and verified bundle. If none verified, the receipt
  says no bundle was eligible for the restore check and the card is failed when a bundle was required.
- **W2.** The changed-file count is git's status count under the tool's fixed settings. The report
  says filter drivers and system and global settings are off, that the count can differ from the
  owner's usual git status, and that changed and untracked files are not copied. No text says the
  count is an upper bound.
- **W3.** "Ordinary checkouts are accepted" means checkouts whose own settings fit the S1 grammar. A
  local clone whose recorded URL holds a backslash escape is an unsupported arrangement and is
  recorded as not read.
- **W4.** A checkout is "established as supported" when every listed S1 inspection succeeds and git
  can read it. Nothing is claimed about arrangements outside those inspections.
- **W5.** "Never silently left out" (criterion 12) is about the defined local selection. Nothing is
  claimed about the present state of any server.
- **W6.** The ledger records every file and folder the command manages, as it is created. A private
  staging, scratch or holding folder the command has just created may be recorded as one owned tree,
  including what git writes inside it.
- **W7.** The receipt records the failures known when its contents are finalised. A failure to
  publish the receipt is recorded in the inbox outcome and in the command output. A later claim
  release failure is disclosed in the command output and makes the exit non-zero.
- **W8.** "All the identified residual risks" (criterion 18) means the list in P7 and in section R
  below, plus any residual found while correcting the frozen findings.
- **W9.** "The same checkout reached twice is reported once" (criterion 13) holds wherever folder
  identities are available, which P2 requires; where one is not, the tool refuses or marks the scan
  incomplete.
- **W10.** Before the copy, the card text and the report show the commits selected for copying; only
  receipt.json shows commits copied, and only verified ones (criterion 5, T18, F08). All three show
  changed files detected and not copied as a separate count.

### R. Residuals recorded at the freeze (LOW; disclosed in the finish document)

- **R1.** Roots that differ only by letter case are treated as one on Windows. This matters only for
  case-sensitive Windows folders (P7 item 2). The early text-based root de-duplication in
  `backupCheck` may be removed if that is cheap; it is not required.
- **R2.** Folder names that are not valid Unicode can be skipped on POSIX (P7 items 1 and 3).
- **R3.** A file system that reports colliding or unstable identities (P7 item 5). Treating a missing
  or zero identity as unusable (a refusal in carry-out; a refusal or an incomplete scan in
  backup-check) is required under F06; the identity failures that remain are this residual.
- Every residual already listed in docs/finish/PROJECTOS-RBT-BACKUP-CHECK1A.md stays listed.

## G. New classes raised in review

A reviewer who finds a problem that needs a new threat, environment, failure class or property
outside P5 reports it as a LOW finding with the category `design-gap`, saying what it affects, its
precondition, its possible impact and a recommended disposition. It does not change the verdict. The
gatekeeper and the owner see it in the review record, and the owner decides: suspend the pilot, amend
this scope, or schedule a follow-up phase.

A `late-finding` under P9 is handled the same way. It is a defect inside this scope that was found
after the conformance review, not a new class. It stays in the review record for the gatekeeper and
the owner; the implementer is not asked to act on it in that run.

## F75 revision, slice 1: limits (T14, F05)

- **T14 (report limits).** "Report limits different from the agreed contract" now means every limit except `maxFolders`. `maxFolders` is the value the owner chose with `--max-folders N` (1 to 2,000,000, default 200,000) and the report records it in `limits.maxFolders`. The other seven limits are the contract's.
- **F05 (declared limits and named scan limits).** The declared `limits` are the contract's except `maxFolders` as above. Each scan limit named must be one the declared limits give: `maxFolders (n)` with the report's own value, `maxDepth (n)`, `maxCheckouts (n)`, or `maxListEntries (n)`. The last is new in this revision.
- **Scan stops.** A walk whose folders-not-listed or links-not-followed list reaches `maxListEntries` stops at once and names it. Such a report is INCOMPLETE and gets no card, as with `maxFolders`, `maxDepth` and `maxCheckouts`.
- The detail, and what is not done in this slice, is in docs/rbt-backup-check-structure.md under S3, "F75 revision, slice 1".
- **Repair round additions.** A list that reaches `maxListEntries` stops the whole discovery, later roots included; the entry that filled the list is kept; an entry already disclosed does not use up the limit again. A list at exactly `maxListEntries` must be named, and the name may appear only when a list is at the limit. A report written before this change with such a list and no name is now refused, deliberately and conservatively: the owner reruns `backup-check`. The ceiling of 2,000,000 folders is an operational limit, not a guarantee of memory or time, and the 32 MiB report limit still applies. A larger `--max-folders` lets the next run inspect more folders; it still names any limit or unreadable arrangement it meets, and it does not promise a complete result.

## F75 revision, slice 2

- **P3 (supported repositories).** A checkout may now enable `extensions.worktreeConfig` with a git boolean value. Its `config.worktree` file, when present, is read and checked on its own with the same allow-list, whether or not the extension is on. `core.repositoryformatversion` 1 is supported with no extension or with this one. Every other extension stays unsupported. In `config.worktree` every extension and `core.repositoryformatversion` are refused, though the main list allows some of them. Linked worktrees and submodules stay not read: their `.git` pointer is never followed.
- **T09 (unsupported arrangements).** The new refusals are exercised: link, layout, unreadable, oversize, invalid UTF-8, an extension or format version in `config.worktree`, include, `core.worktree`, excludes and attributes files, a key not on the list, an unclassifiable line or promisor value, an uninspectable entry, and a partial clone in either file. Real-git cases cover a carry-out of a v1 checkout with the extension, a forbidden `config.worktree` gained after approval, and a main checkout beside a linked worktree. Every refused checkout still gets no checkout-dependent git call. The reasons name the file, and the key where one applies (as the structure document says).
- **P7 residual 8** (a repository deliberately prepared to redirect Git). The per-working-copy settings file of a supported checkout is now inspected, so it no longer falls in this residual. It still applies to what is not read: linked worktree admin folders, and anything a `.git` pointer names.
- **P7 residual 9** (git features and settings grammars outside S1). `extensions.worktreeConfig` and format version 1 are now inside S1, with the rules above. Every other extension, and every settings grammar form S1 does not classify, stays outside and stays refused.
- **Report statement (S3 field).** `supportedStatement` now says that `config.worktree` is read and checked whenever it is present. The report schema is unchanged. Carry-out accepts the statement on main as well, so reports written before this revision still parse.
- **Still unread after this revision:** linked worktrees and submodules (a `.git` file, not followed), checkouts with object alternates, and shallow clones. A run over the same roots is still INCOMPLETE and names each of these.
