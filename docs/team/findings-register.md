# Findings register

The one route for review feedback (blueprint §5.2, point 6). A finding is recorded here once and its row is updated; it is not raised again in another form.

**A finding blocks** only when it names the agreed invariant or contract rule it breaks, the in-scope actor and precondition, the concrete disk or Git state, the wrong outcome, and a failing reproduction. Anything else is a follow-up with an owner. Classification is cross-checked by a seat other than the author.

**Columns.** Severity: CRITICAL, HIGH, MEDIUM, LOW. Status: `open`, `fixed, awaiting verification`, `verified closed`, `follow-up`, `withdrawn`.

## Card 69 stage 1 (T1) — closed

27 findings over 13 serial rounds before this register existed; each is listed with its correction in the review brief summarised in the pull request and on issue #14. 26 were corrected and verified, 1 was withdrawn by the reviewer as out of scope. None is open. The follow-ups from the joint triage:

| Id | Severity | Rule or invariant | Evidence | Impact | Owner | Proposed fix | Status |
|---|---|---|---|---|---|---|---|
| T1-F1 | MEDIUM | inherited, outside the contract (A) | Codex consult, point A | A seal may not match the credited review's representation | Claude | Task F1 | follow-up |
| T1-F2 | HIGH | inherited, outside the contract (C) | Codex consult, point C | A withheld reply is asked again; a second answer could replace a hidden rejection | Claude | Task T2 (PR #67) | verified closed |
| T1-F3 | HIGH | inherited, outside the contract (D) | Codex consult, point D | Only the last message is read; duplicate property names accepted in one-session answers | Claude | Task T2 (PR #67) | verified closed |
| T1-F4 | MEDIUM | inherited, outside the contract (F) | Codex round 11, withdrawn there | Git's own reads follow linked tracked files; renames and odd names | Claude | Task F2 | follow-up |
| T1-F5 | LOW | coverage, acceptance tests 1, 3 and 4 | Gemini coverage audit | Four behaviours not pinned by a test that fails without them | Claude | Task F3 | follow-up |
| T1-F6 | LOW | none (operational) | Codex joint session | Long sectioned reviews and large gatekeeper summaries | Gemini | Task F4 | follow-up |

## Reviewer-answer integrity (T2) — approved

One critic pass on fingerprint `53c780f8d5cb9e68` (Codex: BLOCKED, 1 blocking and 1 follow-up; Gemini: APPROVE, 3 follow-ups). One fix batch. One delta verification on fingerprint `6ad8ab2a7c540303` (Codex: APPROVE, all five verified closed). Review cycles failed: 0 of the 2 the loop breaker allows.

| Id | Severity | Rule or invariant | Evidence | Impact | Owner | Fix | Status |
|---|---|---|---|---|---|---|---|
| T2-C01 | HIGH | invariants 4 and 6 | A run that timed out having said nothing, after a command printed the dispatch's marker: the raw stream was handed on and the marker in it ended the one legitimate repeat | A review that never answered was not asked again | Claude | Whole command items are left out of a timeout's stream; lines cut short and the error stream are kept | verified closed |
| T2-C02 | LOW | invariant 6, test evidence | The silence test did not assert that the repeat had a fresh nonce | A claim in a test name that the test did not check | Claude | The fixture gives the repeat its own nonce and both routes assert it | verified closed |
| G-01 | LOW | none (adapter boundary) | A non-zero exit after a withheld message handed the raw stream on | The loop discarded it unread, so no wrong outcome; closed for safety | Claude | The adapter's refusal comes before the exit code is looked at | verified closed |
| G-02 | LOW | invariant 6, test evidence | Same gap as T2-C02, found independently | as T2-C02 | Claude | as T2-C02 | verified closed |
| G-03 | LOW | invariant 6, coverage | The one-denial repeat was tested only with a fake adapter | Coverage gap | Claude | A test with the real adapter on both routes | verified closed |

**Known cost, accepted in the contract:** a false alarm of the credential heuristic on any reviewer message, a progress note included, now ends that review with no repeat. In a sectioned review that loses the whole review.

## Review-only entry (T3) — approved

One critic pass on fingerprint `739e48e1a8979f40` (Codex: BLOCKED, 4 blocking and 3 follow-ups; Gemini: APPROVE, 7 non-blocking). One joint triage: all four of Codex's findings accepted as blocking. One fix batch. One delta verification on fingerprint `f78f3e81b58d3e74` (Codex: APPROVE, all four verified closed, no regression). Review cycles failed: 0 of the 2 the loop breaker allows.

| Id | Severity | Rule or invariant | Evidence | Impact | Owner | Fix | Status |
|---|---|---|---|---|---|---|---|
| T3-C1 | CRITICAL | invariants 2 and 6 | Source changed during section 1 with a rejecting gatekeeper: the pass published a request pairing the recorded checks with the changed bytes, and a later pass accepted it | Checks credited to bytes they never ran on | Claude | A review-only pass publishes a question only when the candidate captured into the gate evidence is exactly the one the recorded checks passed for; otherwise nothing is published and the run stops | verified closed |
| T3-C2 | HIGH | invariants 2 and 3 | A change written between the last review comparison and the gate evidence capture | As T3-C1, through a narrower window | Claude | The comparison is of the captured entries themselves, immediately before the question is published | verified closed |
| T3-C3 | HIGH | invariant 6 | The request's outer stop code is not under the request digest and could be rewritten | A request that was not an outstanding review could be entered | Claude | The stop code inside the digest-bound evidence must also be REVIEW_OUTSTANDING | verified closed |
| T3-C4 | HIGH | invariant 4 | The earlier reviewer record removed after the candidate was named | A single-session approval with no disposition of the earlier findings | Claude | Refused when the request recorded a reviewer record and none can be read; the candidate is named again after every record is read | verified closed |
| T3-G01 | MEDIUM | invariant 2 | The expected check list left out the phase's own copy of a granted validator | A recorded check set missing that check would have grounded | Claude | The phase copy checks are part of the expected set | verified closed |
| T3-G02 | LOW | invariant 6 | Records beginning with a byte order mark were refused though the gate reads them | A valid request refused | Claude | Records are read past the mark, as the gate does | verified closed |
| T3-G03 | LOW | invariant 1, coverage | No test that a pass selects no workforce | Coverage gap | Claude | Test added; the owner-gate receipt and a positive command-line wiring test are task F7 | verified closed in part; rest follow-up |
| T3-G04 | LOW | coverage | Refusal branches of the grounding step without a test | Coverage gap | Claude | 14 refusal tests added; the remaining branches are task F7 | verified closed in part; rest follow-up |
| T3-G05 | LOW | coverage | The test fixture builds its records by hand | A fixture could drift from what the loop writes | Claude | Task F7 | follow-up |
| T3-G06 | LOW | contract wording (A7) | The paper's description of when a pass comes round again was wrong | Documentation only | Claude | Wording corrected; a guard on a retry decision was not added because that decision cannot be reached, and a test shows it | verified closed |
| T3-G07 | HIGH | invariant 4 | Same gap as T3-C4, found independently | as T3-C4 | Claude | as T3-C4 | verified closed |
| T3-F2 | MEDIUM | none (limit, fails closed) | Gate evidence lists at most 200 paths, so a larger candidate cannot be entered | Review-only entry unavailable for large candidates | Claude | Task F8 | follow-up |
| T3-F6 | HIGH | outside the contract (non-goal) | An ordinary run whose source drifts between its checks and its gate still records the drifted bytes | The base case of T3-C1 for ordinary runs | Claude | Task F6 | follow-up |
| T3-F9 | LOW | none (wording) | The `NO_SESSION_NAMED` message mentions only `--resume` | Misleading hint | Claude | Task F7 | follow-up |
| T3-F10 | LOW | invariant 4, scope | Dispositions are required of a single-session review only on a review-only pass | Ordinary corrected runs keep the older rule | Claude | Task F7 | follow-up |

**Mutation check:** 50 of 52 single-line mutations of the new code were killed by the tests; the 2 survivors are a pair that cover each other and are killed when applied together.

## Kept sections (T7, contract 4) — merged (PR #69); residual risk accepted by both seats and by Murad (Card 81)

One critic pass on fingerprint `b00ae8524ffc554e` (Codex: BLOCKED, 3 blocking and 4 follow-ups; Gemini: BLOCKED, 1 blocking and 5 follow-ups). One triage: all four accepted as blocking. Fix batch 1, then a delta verification on `54a42e4fafdbd5db` (Codex: BLOCKED; three verified closed, C4-G01 still failing on one spelling, one regression of the fix). Fix batch 2 at the causes, then the second and last verification on `21227d742b5371db` (Codex: BLOCKED; the regression verified closed, no new regression, C4-G01 still failing on another spelling). **Two failed cycles, so coding stopped (operating rule, point 7).** One root-cause session per seat: both agreed the cause (containment decided by comparing names, and a location has an open-ended set of names) and both chose the same option, a documented residual risk with one agreed line. Final state: fingerprint `b0e3f0a58ab4e1bc`.

| Id | Severity | Rule or invariant | Evidence | Impact | Owner | Fix | Status |
|---|---|---|---|---|---|---|---|
| C4-C01 | HIGH | K4 | Two passes finishing the same section at once: check, then rename, let an approval replace a kept rejection | A rejection lost | Claude | Records are created exclusively and never replaced or removed; and only one pass at a time works on a session's kept sections (a mark taken before anything is read) | verified closed |
| C4-C02 | HIGH | K4 | A kept rejection that could not be read for a moment was treated as absent and the section asked again | A fresh approval used in place of a kept rejection | Claude | A file that is there and gives nothing is `unreadable` and stops the review | verified closed |
| C4-C03 | MEDIUM | K8 | Refused command text travelled in the stream the loop searches for an answer | A refused command could change the repeat decision | Claude | Refused commands travel beside the outcome, never in the searched text | verified closed |
| C4-R0 | HIGH | K4 (regression of fix batch 1) | With exclusive create, a second pass that looked while the first pass's record was half written kept its own approval | As C4-C01, through a narrower window | Claude | One pass at a time (as C4-C01) | verified closed |
| C4-G01 | HIGH | K7 | A folder for kept sections inside the checkout, relative, or (cycle 1) spelled with a doubled separator, or (cycle 2) inside a checkout whose root was given as a namespaced path | Records among the candidate's files | Claude | Not an absolute path, the checkout or inside it by the platform's own path resolution, a UNC or namespaced folder, or a UNC or namespaced root: nothing is kept, read or noted | closed for every reproduction given; see C4-R1 |
| C4-R1 | MEDIUM | K7, **accepted residual risk** | The guard compares names. A folder reached under another name of the checkout (short 8.3 name, junction, link, substituted drive) is not seen | If the folder is visible to Git, the pass mark changes the candidate and the pass stops with nothing credited (fail closed). If the checkout's ignore rules hide it, or it is under `.git/`, kept sections and the refused-command note sit where a reviewer session could read them. Physical separation is not proven. Neither name is chosen by the worker, a check, an editor or the reviewer; the owner's command line and environment set both | Claude | Task F9 (decide by physical identity) | accepted by Codex and Gemini in the root-cause session; disclosed on the merge card |
| C4-F01 | LOW | K3 | A section that answers without a requested review is kept and reused | A weaker section reused | Claude | Task F11 | follow-up |
| C4-F02 | MEDIUM | liveness | Every section calling the same earlier finding out of scope, a mark left by a pass that died, or a half-written record, each repeat until the owner removes a file by hand | A pass that cannot complete without the owner | Claude | Task F10 | follow-up |
| C4-F03 | LOW | K8 | The note's size bound did not count the line being added | Bound exceeded by one line | Claude | Counted | closed in fix batch 1 |
| C4-F04 | LOW | K2 | No reviewer configuration revision in the binding | None today | Claude | Task F11 | follow-up |
| C4-GF | LOW | coverage | Gemini F-01, F-02, F-05: binding fields varied only at unit level; some read branches untested | Coverage gap | Claude; Gemini | Task F11 (F-04 closed in fix batch 1) | follow-up |

**Mutation check:** first snapshot 15 of 16 killed (the survivor, the candidate comparison before a kept section is taken, was declared); the four mutations of fix batch 2 (mark ignored, mark never released, names compared as text, UNC folder allowed) were all killed.

**Cost of disagreement:** 4 seat sessions on the work (2 for the critic pass, 2 verifications), 2 for the root-cause session; 2 failed cycles; no time waiting for Murad.

## Checked candidate (F6, F7, F8; contract 3) — approved

One critic pass on fingerprint `139658899c3f555e` (Codex: BLOCKED, 4 blocking and 3 follow-ups; Gemini: BLOCKED, 1 blocking, the same as one of Codex's, and 6 follow-ups). One triage: all accepted as blocking. One fix batch. One delta verification on fingerprint `78f29ef441d89063` (Codex: APPROVE, all four verified closed, no regression; Gemini: APPROVE, its finding verified closed, no regression). No failed cycle.

| Id | Severity | Rule or invariant | Evidence | Impact | Owner | Fix | Status |
|---|---|---|---|---|---|---|---|
| C3-CODEX-01 | HIGH | I1, I6, I7 | On the unattended route a file written after the first look was committed as the local candidate and put to the Host beside checks that ran on other bytes | Checks credited to bytes they never ran on | Claude | The local commit is held to the checked candidate: HEAD, the entries it names and the very blobs it stores; otherwise nothing is committed and the run stops `SCOPE_DECISION` | verified closed |
| C3-CODEX-02 = C3-G01 | HIGH | I2 | The checked candidate recorded the invocation's retry counter, not the ledger's attempt; a resumed or amended session recorded attempt 1 for attempt 2 | An honest session could not be entered for a review-only pass | Claude | The ledger's attempt number is recorded; with none, nothing is recorded as checked | verified closed (both seats) |
| C3-CODEX-03 | HIGH | I1, I4, I5, I7 | Candidate naming read back a file name Git escapes as another path (so the real file counted as deleted), and kept only the destination of a rename | A change to such a file, or to which file a rename removed, did not change the identity | Claude | A rename names both paths; a candidate holding an escaped name is not named at all (a refusal, the lead's decision, accepted by Codex under I5). Lossless naming is task F2 | verified closed |
| C3-CODEX-04 | HIGH | I1, I5, I6 | A failed index-mode lookup was treated as an empty answer and every mode became the default | A mode change, or a failed naming, went unseen | Claude | A failed lookup means the candidate cannot be named | verified closed |
| C3-CODEX-F01 | MEDIUM | I1 | HEAD was compared only at the first of the two looks | A branch movement between the looks with identical files | Claude | HEAD compared at both | closed in the fix batch (also Gemini FG-06, second item) |
| C3-CODEX-F02 | LOW | coverage | No test drove the unattended route into drift before the gate | The mutation declared as surviving | Claude | Test added with real Git; the mutation is now killed | closed in the fix batch (also Gemini FG-06, first item, with C3-CODEX-01) |
| C3-CODEX-F03 | LOW | documentation | The opening comment of the grounding file described only the older rule | Misleading | Claude | Rewritten | closed in the fix batch |
| C3-FG-01 | LOW | coverage | No test that a review-only pass carries the checked candidate unchanged and makes none | Coverage gap | Claude | Two tests | closed in the fix batch |
| C3-FG-02 | LOW | coverage | Only one check in every test; the "any passing check" guard is not distinguished from "every check passing" | Coverage gap | Claude | Task F12 | follow-up |
| C3-FG-03 | LOW | coverage | Refusal branches of the bound grounding without a test | Coverage gap | Claude | Six rows added; the large-candidate branches are task F12 | closed in part; rest follow-up |
| C3-FG-04 | LOW | coverage | The live test world lists only two folders and no state-tail path is ever non-empty | Fixture fidelity | Claude | Task F12 | follow-up |
| C3-FG-05 | LOW | coverage | A weak assertion in one I6 test; I5 branches without a test | Coverage gap | Claude | Assertion strengthened; the remaining branches are task F12 | closed in part; rest follow-up |
| C3-FG-06 | LOW | I2, tidiness | The checked candidate is reset before the checks, not at the top of the attempt (safe today) | None today | Claude | Task F12 (its first and second items are C3-CODEX-01 and C3-CODEX-F01 above) | follow-up |

**Declared consequence:** a second run of a session is a further attempt and its evidence now names it, so its gate request is its own even in a fully deterministic test world. The durable replay test was reworked for that and both seats found no weakening of the replay guard.

**Known cost, accepted by the lead:** until task F2, a governed run whose changes include a file name Git escapes stops with a sentence saying so.

**Mutation check:** 30 of 30 single-line mutations of the new code are killed by the tests on the fixed state.

**Cost of disagreement:** 3 seat sessions for the discussion, 2 for the critic pass, 2 for the delta verification; no failed cycle; no time waiting for Murad.

## Lossless naming (F2, contract 5) — approved

Contract: #14 `8066892974`. One critic pass on fingerprint `38ba7fad8d5c05b4` (Codex: BLOCKED, 7 blocking and 2 follow-ups; Gemini: BLOCKED, 4 blocking, all coverage, and 2 follow-ups). One triage: every blocking finding accepted; two answered by a declared exception, as Codex itself proposed for one of them. One fix batch. First delta verification on fingerprint `4a17b9bc342e702e`: Gemini APPROVE (its four closed, no dissent, no regression); Codex BLOCKED (four closed, no dissent on the exceptions; C5-CODEX-01, -02 and -03 still open, the first with a reproduction against the fix itself). That is one failed cycle. A second fix followed. Second delta verification on fingerprint `ee3c7c6d3fcca4f8`: Codex APPROVE (all three closed, no regression); Gemini APPROVE (no regression). No second failed cycle, so rule 7 was not reached.

| Id | Severity | Rule or invariant | Evidence | Impact | Owner | Fix | Status |
|---|---|---|---|---|---|---|---|
| C5-CODEX-01 | HIGH | N4, scope 5 and 6 | A literal path still takes in everything beneath it: a reviewed file replaced by a folder between the last look and the `add` had that folder's files staged and committed | An unreviewed path committed, including a name the step refuses | Claude | First fix: the index was read back and then committed by a second command; Codex showed a path staged between the two was committed. Second fix: the index is written once into a tree, the TREE is compared with the reviewed candidate on the reviewed base, that tree is committed (`commit-tree`), and the branch is moved by compare-and-swap from the reviewed base only. Nothing reads the index or the worktree after the tree is made | verified closed (second verification, both seats) |
| C5-CODEX-02 | HIGH | N1, N2, scope 4 | An empty index answer, or one short by whole records, gave a tracked executable the default mode | Two different candidates named alike | Claude | The status settles which paths have an index entry; the answer must agree with it, both ways. Second fix: an unmerged path counts as in the index, so an empty answer for it is refused too | verified closed (second verification, both seats) |
| C5-CODEX-03 | MEDIUM | N2, scope 1 | Status pairs Git never prints were accepted (`UM`, `U `, `RR`) | A malformed answer named a candidate | Claude | Second fix: exactly the pairs of Git's own table (a worktree-only change; an index change with the worktree the same, modified, type-changed or deleted; a deletion from the index; the seven unmerged pairs; untracked; ignored). `DM`, `MA`, `RR` and the like are refused | verified closed (second verification, both seats) |
| C5-CODEX-04 | MEDIUM | N2, scope 4 | An index record with mode `777777` or a 41-character object id was accepted | A malformed answer became an entry | Claude | Object ids of exactly 40 or 64 characters; the four modes an index entry can carry | verified closed |
| C5-CODEX-05 | MEDIUM | N2 (older code, concrete reproduction) | A content-hash answer of `garbage` was counted as a hash; blank lines were dropped | An identity that binds no content | Claude | Each line must be a whole object id; no blank line is dropped | verified closed |
| C5-CODEX-06 | MEDIUM | N3 | A file name that really holds the replacement character U+FFFD could be named before and is refused now | A rare, valid name loses its identity | Claude | Declared exception (c) to N3: the runner hands over decoded text, so a real U+FFFD and an undecodable name read alike, and refusing both is the fail-closed side. A strict decoding boundary is part of task F13 | accepted by the lead as a declared exception |
| C5-CODEX-07 | MEDIUM | N3 | A name that is also pathspec magic had its mode looked up as a pattern before (and usually took the default); it now gets its real mode, so its digest differs | The compatibility promise was stated too widely | Claude | Declared exception (d) to N3, as the finding proposes: such a candidate is named correctly now and needs a fresh review | accepted as a declared exception |
| C5-GEMINI-01 | HIGH | scope 5, 7 | No test made the commit fail, so the literal rollback had no test | Coverage gap | Claude | Test with real Git and a failing commit | verified closed |
| C5-GEMINI-02 | HIGH | scope 6, 7 | Only a non-ASCII name was tested at the commit step; control characters, DEL, backslash and the empty name were not | Coverage gap | Claude | The rule is exported and tested as a table; a stand-in Git shows a backslash or newline name refused before anything is staged | verified closed |
| C5-GEMINI-03 | MEDIUM | scope 1, N2, N3 | The limit of 100,000 paths had no test | Coverage gap | Claude | Tests at the limit, one over, and a rename that crosses it | verified closed |
| C5-GEMINI-04 | MEDIUM | scope 4, N1, N4 | No tracked name with a newline through the mode lookup; no bad mode digit or object id; the real-Git pattern test asserted the default mode | Coverage gap | Claude | Rows added; the real-Git test now makes the pattern-named file the executable one | verified closed |
| C5-CODEX-F01 | MEDIUM | outside the contract | A failed commit's rollback resets the candidate's paths to HEAD, which drops a version the owner had staged; the reset's own result is not checked | A staging selection lost on a failed commit | Claude | Task F15 | follow-up |
| C5-CODEX-F02 | LOW | display | Drift lines interpolated a name as it is | A newline in a name could write a line of its own | Claude | A name that is not plain printable ASCII is shown quoted | closed in the fix batch |
| C5-GEMINI-F01 | LOW | coverage, platform | No real-Git test with an undecodable name; the tests for names Windows cannot hold run only off Windows, and this machine is Windows | Those names are covered here by stand-in tests only | Claude | Task F13 (run the skipped cases on a non-Windows runner) | follow-up |
| C5-GEMINI-F02 | LOW | coverage | The unattended route's name rule lacks rows for DEL, control characters and empty segments | Coverage gap in older code | Claude | Task F12 | follow-up |

**N3, as it now stands.** A candidate that was named before, within the 100,000-path limit, keeps its entries and digest, with four declared differences: (a) a name with a space at either end is exact, not trimmed; (b) a candidate with an unmerged path is refused; (c) a name holding U+FFFD is refused; (d) a name that is also pathspec magic gets its real recorded mode.

**Declared consequences of the fix batches.** (1) The interactive commit step now refuses when anything is already staged that is not part of the reviewed candidate; before, it committed only the candidate's paths and left the rest staged. (1a) It makes its commit with `commit-tree` and `update-ref`, so the checkout's commit hooks and commit-signing setting do not run for it (the unattended local commit already works this way). (1b) The file-name refusal now comes before the emergency-stop check, so the stop is still asked immediately before staging. (2) A stand-in Git in the tests that calls a file tracked must also give its index record; five test doubles were made honest in that way and no assertion was weakened.

**Accepted residual risks.** C5-R1: a candidate with a name outside printable ASCII is reviewed but not committed by ProjectOS. C5-R2: within such a run the candidate list holds the exact name and the older evidence list holds Git's escaped spelling (task F13). C5-R3: displayed names are quoted, but look-alike and direction-changing characters are not neutralised (task F14).

**Reach today.** The interactive commit step is behind the owner-only floor: `commit` is an owner-only action, so production cannot reach it until that floor is changed by Murad.

**Validators that pin source text (found during this contract).** `val-projectos-technical-continuation1a` passed before contract 3 and failed on main after it (PR #70): two of its text pins no longer matched two reworded lines in `runner.ts`. The properties they protect were intact (the local commit is still behind the unattended-route guard, and still recorded before the candidate is sealed). The pins are repaired here and the validator passes. The lead ran only three validators before that merge; that was the gap. The second fix of this contract also moved one pin each in `val-projectos-boot-continue1a` (MP-7) and `val-projectos-kernel-platform-stop1a` (PS-17); both are updated and both validators are back to the failure count they have on main. Six loop validators fail on main with stale pins older than these contracts (boot-continue 2, context-manager 7, kernel-followup 8, kernel-platform-stop 1, kernel-role-review 3, proposal-door-wiring 2): task F16.

**Follow-ups from the second verification (all in the interactive commit step, which production cannot reach today; added to task F15):** the step reports the HEAD it reads afterwards, not the commit id it made (Codex); a candidate reverted to the base just before staging yields an empty commit where `git commit` would have refused (Gemini); no test feeds `commit-tree` a malformed answer, one test claims two windows and drives one, and one does not assert the index after a rollback (Gemini); a mode-only change between the last look and the `add` is not compared (Gemini).

**Mutation check:** first snapshot 27 of 27, first fix batch 27 of 27, second fix 22 of 22.

**Cost of disagreement:** 2 seat sessions for the discussion, 2 for the critic pass, 2 for the first verification, 2 for the second; one failed cycle (Codex, first verification); no time waiting for Murad.

## Validator pins (F16, contract 6) — closed by a root-cause decision after two failed cycles

Contract: #14 `8069398326`. Six validators that pin loop source text failed on main `2caaed04` (23 failing checks); all six pass now, with their mutation self-tests (boot-continue 25, context-manager 308, kernel-followup 228, kernel-platform-stop 108, kernel-role-review 55, proposal-door-wiring 97). All 114 `val-*` validators were compared with main in one tree: nothing else changed.

**A finding from the build.** The Card 26 test "an attestation from an earlier attempt does not stand in for a later one" was renamed under Card 54 and its fixture changed from LOW to MEDIUM, which no longer shows the LOW-only case. Its pin was not re-pointed. One test was added that restores the LOW-only case under the old title (a scope change both seats accepted); with the worker attesting every attempt the same scenario does reach acceptance, so the test is not vacuous.

**Review.** Critic pass on `6e171408`: Codex BLOCKED (12 blocking, 1 follow-up), Gemini BLOCKED (7 blocking, 3 follow-ups); merged into 16 items, all accepted (#14 `8070100297`). One fix batch (`35cdd7e7`). Delta verification: both BLOCKED again, with six items open. That was the second failed cycle, so coding stopped (rule 7).

| Id | Open after the delta | Disposition |
|---|---|---|
| C6-D1 | DW-2 counted the assignments with an indent literal, so a conditional duplicate was not counted (Codex R2) | corrected: identifier-bounded count; a conditional-duplicate mutation for each of `evidence` and `checks` |
| C6-D2 | CM-9's "exactly two assignments" clause had no mutation that changes the count (Gemini) | corrected: one mutation adding a third, context-dropping assignment |
| C6-D3 | One RC-1 mutation was behaviourally equivalent (Codex R1) | corrected: replaced by one that withholds the last permitted correction |
| C6-D4 | `break ;` passes the RC-1 gap (Codex) | residual C6-R1 |
| C6-D5 | `checkedCandidate=precheckCandidate;` is not counted by CB-4 (Codex) | residual C6-R1 |
| C6-D6 | TR-3's clause "definition before the guard" has no isolating mutation (declared by the writer) | residual C6-R2 |

**Root cause (agreed by both seats, with their additions).** (A) The bar "no edit to the source passes a pin" has no finish line for text pins: a text pin recognises one spelling, and the contract's threat model (drift on one owner's machine) had not been carried into the bar. (B) Each fix added pins and mutations, and each was new review surface; the three corrected defects were in clauses the fix batch itself wrote. (C) The source had replaced compiler guarantees (`const`) with assignable variables, so the validators fell back on text counts. Added by Codex: a killed mutation was taken as proof both that the mutation matters and that it isolates its clause; neither follows. Added by Gemini: a tightened positional anchor was reused as a global counter, and a weak mutation was swapped without checking which clause lost its only cover.

**Decision.** The bar is restated in each validator's header: a pin catches the edit written in the source's own style, conditional assignments included. The three corrections above were a closed list, each proved mechanically: the critic's reproduction fails the intended rule, and deleting the corrected clause lets the new mutation survive. No third review round.

**Residuals.** C6-R1: spelling variants that defeat a text pin (unusual whitespace, an equivalent rewrite) are not caught; the test suite and the independent review of every governed change stand behind them; F18 moves the guarantee to a structural check. C6-R2: one TR-3 ordering clause has no isolating mutation; the clause is present, the other three are isolated, and the language itself forbids using the definition before it is declared. Stated exception from the contract: CM-1's whole-file pin of `run.ts` is retired; arbitrary edits to that file outside the envelope option and the context wiring, and comment-only changes, are no longer caught.

**Follow-ups.** F17 (anchors checked even when a check fails), F18 (structural single-assignment checks; multi-edit mutations in boot-continue; the sectioned-review halt path; the four PS-2 gaps not edited here).

**Cost of disagreement:** 8 seat sessions (2 discussion, 2 critic, 2 delta, 2 root cause), 6 writer sessions, 2 failed cycles, no time waiting for Murad.

## Structural pins (F17, F18; contract 7) — closed by a root-cause decision after two failed cycles

Contract: #14 `8071038793`. The six pinning validators no longer count assignments or look for exit keywords with text patterns: a dependency-free token scanner (`projectos/validators/lib/source-scan.cjs`, self-test 338 cases) answers "where is this identifier written" and "which exit keywords are in this span", and the validators compare write counts, write sites, exit gaps and statement order on those answers (rules CB-4, CM-9, DW-2, RC-1, BC-8n, TR-3). Each validator also checks every mutation anchor on a red tree, sets a red rule's mutations aside without credit, treats a source the scanner cannot read as an error and never as a kill, and proves that behaviour on an in-memory copy (F17). No source or test file changed. Mutations killed: boot-continue 37, context-manager 314, kernel-followup 254, kernel-platform-stop 108, kernel-role-review 55, proposal-door-wiring 115.

**Review.** Critic pass on `72522647`: Codex BLOCKED (5 blocking, 1 follow-up), Gemini BLOCKED (9 blocking, 3 follow-ups); merged into 14 items, all accepted (#14 `8072277195`). One fix batch (`7f41f05f`), with the scanner compared against the TypeScript compiler's own parse as a test oracle kept outside the repository (0 disagreements on 895 files and 28,927 generated programs). Delta verification: every finding of the first pass closed except Gemini F8, and both BLOCKED again on what the fix itself introduced or left (#14 `8074716088`). That was the second failed cycle, so coding stopped.

| Id | Open after the delta | Disposition |
|---|---|---|
| C7-D1 | `exitKeywordsIn` threw on a `return()` member in a parameter type literal (Gemini) | corrected, D4(a): every entry point turns an internal error into a fail-closed answer; one constructor for the classification context |
| C7-D2 | `if (c) ++checks![0].count;` reported as a write to `checks` (Codex) | corrected, D4(b) |
| C7-D3 | A destructuring write after a `class` statement with no semicolon before it was missed (Gemini) | corrected, D4(c) |
| C7-D4 | A `throw` in a function with a literal return type was missed (Gemini) | corrected, D4(d): literal return types are read, and a body of unknown kind reports the exit |
| C7-D5 | The two mutations isolating boot-continue's BC-8n site loop changed no value (Gemini F8) | corrected, D4(e): replaced by two that change the next dispatch's grant; the two swap mutations removed |
| C7-D6 | An unreadable TR-3 lookup was not marked while BC-8n was already failing (Gemini) | corrected, D4(f), with its own in-memory proof |
| C7-D7 | Two more phantom writes (a second defaulted type parameter in a nested generic function; a parenthesised parameter type naming the target) | residual C7-R1 |

**Root cause (agreed by both seats, with their additions).** (A) The bar asked a hand-written token scanner to be right, or to fail closed, on every TypeScript form within one edit of the loop sources. That is a parser's job: a static review finds one more grammar corner each pass and each fix makes the next, and the oracle run only covered the forms its generator knew. (B) The bar treated both directions of error alike. A write or exit reported where there is none, a fail-closed answer or a crash turns a validator red on a harmless edit and a person looks; only a missed write or exit lets a real change through. (C) Gemini: an uncaught exception is worse than a clean fail-closed answer because it stops the validator before its other rules run, and it came from a context object written out twice; unreadability tracking in a harness is its own invariant. (D) The equivalent mutations came from checking survival mechanically without checking that the mutation changes behaviour.

**Decision.** The bar is one-sided and written in the scanner's header: it must not miss a write to a pinned identifier or an exit in a pinned gap; under doubt it reports or fails closed. The six corrections above were a closed list; each scanner correction fails a named self-test case when reverted, and the validator corrections are in the clause-deletion run (85 of 85 as recorded).

**Residuals.** C7-R1: the scanner is not a parser and is not complete for TypeScript; phantom writes or exits, fail-closed answers and internal errors can turn a validator red on a harmless edit (known instances are listed in the scanner's header). It does not see through aliases, helper functions or dynamic writes. Nine clause-deletion entries are witness-only (removing the clause changes nothing observable while the proof call is intact). The oracle scripts are not in the repository.

**Follow-ups.** F19 (halt path, PS-2 gaps, context-manager's comment stripper, the remaining text-position ordering checks, one lex per check) and F20 (compiler-enforced single assignment or the TypeScript parser in the validators; needs Murad's card).

**Cost of disagreement:** 10 seat sessions (2 discussion, 2 critic, 2 delta, 2 root cause, 2 confirmation), 8 writer sessions, 2 failed cycles, no time waiting for Murad.

## Remaining pins (F19, contract 8) — fix batch verified by Gemini; Codex's verification not obtained (usage limit)

Contract: #14 `8075852117`. Validators only. The platform-stop validator pins the halt path of the sectioned review as rule PS-20 (the stop check passed to the review, the first halted return, the check before every section attempt, the refusal carrying `halted`, the result propagated) and the four refusal branches as their whole bodies. Boot-continue's ZT-2, ZT-3, MP-2b, MP-2c, BC-5 and TR-1 and door-wiring's DW-8 read code offsets, and context-manager strips comments with the scanner. Mutations killed: boot-continue 42, context-manager 315, kernel-followup 254, kernel-platform-stop 128, kernel-role-review 55, proposal-door-wiring 115.

**What the contract did differently after contracts 6 and 7.** The blocking bar was written as two closed cases before any work (a concrete, compiler-accepted single edit using constructs the source already uses that defeats a named obligation; or a concrete violation of an invariant), with the delta limited to registered findings. Every added mutation carries the reachable state and the observable difference it changes (N3). Decoy mutations were added only after the decoy was shown to survive the validator as it was on main: five string decoys and one trailing-comment decoy did.

**Review.** Critic pass on `421e2ab2`: both seats BLOCKED, with the same four halt-path findings (#14 `8076637816`).

| Id | Finding | Disposition |
|---|---|---|
| C8-01 to C8-04 (Codex), C8-F2 to C8-F5 (Gemini) | PS-20 compared the ORDER of code offsets; a conditional spread or a conditional wrapper keeps the order and removes the stop check for ordinary reviews | corrected: each of H1 to H4 is an uninterrupted executable sequence, with the critics' edits kept as mutations |
| C8-05, C8-F1 | The ZT-2 decoy mutation did not change behaviour in the state its comment named | corrected: the reservation moves after the commit and the push |
| C8-06 | The receipts mutation could not spend a receipt with the subject it passed | corrected: it passes the runner's own evidence subject |
| C8-07 | A mutation that makes a source unreadable was credited when the rule reporting it was already failing for a readable reason (four harnesses) | corrected: baseline unreadability is tracked apart from baseline failures; each harness has the proof |

**Lesson.** An order of offsets does not show that a statement runs unconditionally; adjacency does. The other 18 of the 19 added mutations were judged live by both seats in the first pass.

**Delta verification on `9cf1ef13`.** Gemini: APPROVE, its findings and FU-2 closed, no regression. Codex: no answer (subscription usage limit). Gemini also verified Codex's seven findings as a marked stand-in: all closed, no regression. That is recorded as a stand-in and does not replace Codex's own verification.

**Declared and accepted by Gemini.** The two corrected mutations were checked by reading and compiling, not by execution. H1's sequence does not exclude a wrapper around all three adjacent properties together. No "guard closed early" mutation exists for the refusal branches (not accepted by the compiler). 43 of 89 clause-deletion entries are witness-only.

**Follow-ups.** F21 (a source matter: the stop is not asked again when the remaining sections are all kept) and F22 (MP-2c's body, raw text to the scanner's locator in two validators, kernel-followup's unreadability baseline, one lex per check).

**Cost of disagreement:** 7 seat sessions (2 discussion, 2 critic, 2 delta of which 1 answered, 1 stand-in), 4 writer sessions, 1 failed cycle, no time waiting for Murad before the merge card.

## Stop before the record, and validator leftovers (F21, F22; contract 9) — closed by a root-cause decision after two failed reads; one recorded dissent

Contract: #14 `8097850265`. The Codex seat was at its subscription usage limit throughout; at Murad's direction (#14 `8080421097`) the second seat was ChatGPT's ordinary chat, recorded as "ChatGPT chat", never as Codex. It read the branch from GitHub and ran the validators itself in memory.

**F21 (source).** In `sectioned()` (`independentReview.ts`), when kept sections are in use the platform stop is asked once more immediately before the review record is written. An engaged stop returns a halted refusal and writes nothing, but only while every section completed in the pass is durably kept (`allKept`); if a section's answer could not be saved, the record is written and the log says so, because that answer exists nowhere else. Reason for the check: the reviewer and evidence records are inside the candidate digest, so a record written under a stop strands review-only re-entry. Not guarded, on purpose: the write of an ordinary or single-session review (a refusal there would discard a paid session). Both seats accept that as a logged follow-up (F24).

**F22 and two leftovers of contract 8 (validators).** MP-2c is one uninterrupted sequence of 11 parts from `const upstream` through the fetch, the counts, the parse and the refusal. Platform-stop and boot-continue blank comments with the scanner; a file the scanner cannot read is a failure of its own (`PS-READ`, `BC-READ`) and no pin sees unstripped text. Kernel-followup tracks baseline unreadability apart from baseline rule failures. PS-20: the F21 sequence (H5), executable identifier counts for the record writers, H1 anchored to the opening of the review-input object, one `try` and one `finally` in the enclosing function, the durable flag starting true and named three times. Mutations killed: boot-continue 51, kernel-platform-stop 140, kernel-followup 254, context-manager 315, kernel-role-review 55, proposal-door-wiring 115. Not done: one lex per check; kernel-followup's own older comment stripper.

**Reads and findings.**

| Id | Reader | Finding | Disposition |
|---|---|---|---|
| C9-01, C9-03 | Gemini | `code()` fell back to raw text when the scanner refused a file, so commented-out code satisfied pins and unreadable mutations were credited | corrected: empty text and a file-level failure |
| C9-02, C9-04 | Gemini | MP-2c accepted a refusal before an emptied guard, an `else if`, an enclosing condition | corrected: one sequence, three mutations |
| C9-05 | Gemini | PS-20 did not bound the record-writing calls | corrected |
| GC9-01 | ChatGPT chat | HIGH, source: the F21 refusal was conditioned on a checkpoint folder existing, not on every answer being saved; a save failure under a stop lost a paid rejection | corrected: `allKept`; tests at section and runner level |
| GC9-02 | ChatGPT chat | HIGH: MP-2c pinned the refusal, not the comparison feeding it (`HEAD...${expectedBranch}` stayed green) | corrected: the producers are in the sequence |
| GC9-03 | ChatGPT chat | MEDIUM: the write count missed `write?.(` | corrected: identifier counts |
| C8-01, C8-04 | ChatGPT chat (its check of contract 8 on main: 5 of 7 closed) | a wrapper around all three adjacent properties; an outer `finally` overriding the halted result | corrected in this contract |

**Root cause (both seats agreed, #14 `8097850265`).** F21's guard named the wrong fact. And text pins cannot be finished by review: each read finds the next spelling or wrapper. Stopping rule frozen before the batch: one batch, one delta answering CLOSED or OPEN for the five registered items plus regression; a new text-pin variant is logged for F20 and is not blocking.

**Delta on `bbf6fc07`.** ChatGPT chat: five of five CLOSED, no regression, APPROVE WITH FINDINGS. Gemini: five of five CLOSED, BLOCK on one item it classed as a regression: the durable flag's start and writes were unpinned. That was pinned in `ff8332a6` (two mutations). Gemini's confirmation: the two original reproductions are closed, but it keeps BLOCK because the clearing block can be moved next to the check with a redeclared `kept`, or imitated by a string, and PS-20 stays green.

**Lead decision and recorded dissent.** Under the frozen stopping rule those two remaining edits are new text-pin variants (Gemini itself listed the string form under "for F20" in the same delta; ChatGPT chat classed the flag's protection as F20 input, not blocking). The contract is closed without another batch. Gemini's dissent (BLOCK) is recorded here and put to Murad at the merge card as residual C9-R3.

**Residuals for the owner's acceptance.**
- C9-R1: on a tree already red because a file is unreadable, "must not contain" rules see empty text and pass, so extra lines follow the `PS-READ` / `BC-READ` line. Never green.
- C9-R2 (older than this contract): an earlier live section fails to save and the stop then refuses the next section before any record exists, so that paid answer is lost; the same if a kept file disappears between passes.
- C9-R3: the condition of the F21 refusal can be defeated by a mistaken edit that moves or imitates the flag-clearing block while PS-20 stays green. The runtime behaviour on this commit is correct and tested; the weakness is in the checker.

**Inputs handed to F20** (approved by Murad, Card 89): C9-R3's two reproductions; a direct `sys.writeText` or bracket-accessed writer; a computed spread overriding `haltCheck`; an alias or wrapper of `runIndependentReview`; a shadowed `upstream` around the MP-2c sequence; the new F21 test titles are not in the validator's test list.

**Lesson.** A fallback that keeps a check running on input it could not read turns "cannot judge" into "judged on the wrong text". And a guard is only as good as the fact its condition names.

**Checks on `ff8332a6`.** Six structural validators exit 0; 61 clause-deletion runs, 0 defects (several witness-only, marked in the proof files); all 114 validators same as main. On `bbf6fc07` (the last commit that changes source or tests): typecheck exit 0; agent suite 5,926 passed, 11 skipped, one test file that cannot load (same on main).

**Cost of disagreement:** 9 seat sessions (Gemini: critic, delta, root cause, delta, confirmation; ChatGPT chat: critic, root cause, delta; plus its contract 8 check), 5 writer sessions, 2 failed reads, about 12 hours waiting for a second seat.

## Reviewer seats with substitution (contract 10A, PR #76) — closed by the owner's decision after a root-cause session; one recorded dissent

**Scope.** Shared machinery only: provider table, ordered reviewer list, substitution on a usage limit before any answer, seat pins and limit marks outside the checkout, the Codex limit rule, records. No new seat; project configuration unchanged. Contract and cards on #14: `8099973922`, `8100004024` (Cards 92a–d).

**Reads.** Full review of `dc5b4a9a`: Gemini BLOCK, ChatGPT chat BLOCK; 13 merged findings R1–R13 (#14 `8101851337`). Delta on `3b857826`: Gemini 13 of 13 closed; ChatGPT chat BLOCK with R5, R6, R8, R11 open in narrower forms and two regressions, DR-01 (a checkout file could name the reviewer seat) and DR-02 (#14 `8102956495`). Targeted delta on `15be6a84`: Gemini all six closed, APPROVE WITH FINDINGS; ChatGPT chat five closed, R6 open in one form, no regression, BLOCK (#14 `8104015159`).

**Root causes (both seats agreed).** Deny-lists where allow-lists were needed (limit stream, timestamps). The lead's own instruction to recover a seat from reviewer records, which live in the untrusted checkout. Two copies of the selection logic. A fix batch too large, with tests written from the same understanding as the code; one seat's delta followed the checklist instead of attacking the new code. Guarantees pushed into single-seat projects with no trusted state folder.

**Worst first-draft defect.** R1: pins and marks were checked against the checkout folder, so on the real file system nothing would have been written; the suite was green because the tests' fake file system lacked the production guard. Real-file-system tests were added.

**Decisions.** Card 93: corrective batch (exact four-frame limit stream; canonical timestamps; no seat identity from the checkout; one selection routine), residuals C10A-RA and C10A-RB accepted. Card 94: residual C10A-RC accepted and PR #76 merged with ChatGPT chat's dissent recorded: it holds that a pinned review must not fall back to single-seat mode when the host later provides no state folder at all.

**Residuals accepted by the owner.** C10A-RA, C10A-RB, C10A-RC, as written in `docs/reviewer-seats.md`.

**Follow-ups logged.** Four-digit-year check in the timestamp rule; `canonicalIso` rejecting instead of rolling impossible dates; outside-checkout guard in the earlier-review presence check; clearer stop wording for a no-substitution round; stricter thread id and message equality in the limit frames; a kept-section test with a valid historical checkpoint; gatekeeper evidence summary showing the new fields; seat-list check before the implementer runs; one lock over select-dispatch-update; refusing a host with no state folder (would close C10A-RC and remove C10A-RA); syntax-tree pins for the seat wrapper (F20).

**Lesson.** State read from the candidate checkout may only ever make a run more restrictive. And a fake file system in tests must carry the same guards as the real one, or a placement bug stays invisible.

**Checks on `15be6a84`.** Typecheck exit 0; agent suite 6,059 passed, 11 skipped, one file cannot load (same on main); all 114 validators same as main; lead's break-tests 6 of 7 caught, 1 redundant layer.

**Cost of disagreement.** 8 seat sessions (two discussions, two full reads, two deltas, two root-cause answers, two targeted deltas across both seats), 4 writer sessions, 2 failed reads, about five and a half hours elapsed.

## Narrow reply filter, delta review and owner attestation (contract 11, PR #77) — merged by the owner's decision after a split verification; one recorded dissent

**Scope.** (A) The reviewer-reply filter replaces a 64-character digest the loop itself computed with a fixed token instead of withholding the whole reply. (B) Delta review: when the loop holds a complete earlier review with findings, the next review must dispose every earlier finding and may reject only for an open earlier finding, a regression, or a concrete breach; other observations are follow-ups. Baselines of complete reviews live in the trusted state folder. (C) Owner attestation (`projectos review attest-earlier`, Card 99): an owner-run record outside the checkout that binds the digest of a genuine earlier review record to its session when no baseline exists, used only in a review-only run. Contract and cards on #14: `8108254045`, Cards 98, 99, 101, 102.

**Reads.** First read of `a19ca9e6`: Gemini APPROVE WITH FINDINGS, ChatGPT chat BLOCK, six merged findings GC11-01 to GC11-06 (#14 `8110030648`). Two read-only critics before the delta read found two HIGH and four MEDIUM further defects, fixed in the same batch. Delta read of `b55383e6`: both BLOCK, six blocking items (#14 `8124956951`). One named repair by the owner's decision (Card 101). Verification of `d9f64603`: Gemini APPROVE WITH FINDINGS, all six closed; ChatGPT chat BLOCK, four closed and two open in a narrower form (#14 `8125975297`).

**Root causes.** The corrective batch grew from seven items to about nineteen inside a last read. The lead instructed a stricter completeness test (`sectionsPlanned`) and did not try it on the real historical record it was meant to serve, although that record was on the machine; the fix for one finding removed the purpose of the owner's card (C11D-01). The positive test used an unsectioned record.

**Decisions.** Card 98: build. Card 99: owner attestation. Card 101: one named repair of six items, then one verification. Card 102: merged with residual C11-R1 accepted and ChatGPT chat's dissent recorded.

**Residual accepted by the owner. C11-R1.** When a trusted review-state file cannot be read, the code asks whether it exists to tell "unreadable" from "absent". If the folder itself is inaccessible, the existence check also answers no, so an inaccessible file is treated as absent. In the new code this touches the baseline state read (`readReviewBaselineState`, so an attestation could be created or used although a baseline exists) and the older kept-answer check (`staleKeptAnswer`, so a kept rejection could be asked again). The same pattern is in code merged earlier (`readKeptSection`, and two reads in `reviewerSeats.ts`) and in folder listing. It needs the owner's trusted state folder to become inaccessible to the owner's own account. **Dissent (ChatGPT chat):** it rates the kept-answer case HIGH and the baseline case MEDIUM, holds that the two items are therefore still open, and recommended parking the contract. Gemini rates it LOW.

**Follow-ups logged.** One contract that replaces the existence check with the confirmed-absence check (`nothingAt`) in every trusted-state read and treats a failed folder listing as unreadable (closes C11-R1); a malformed binding array with a valid digest should be unclassified; a worker-marker guard on owner commands, with the isolation work; disposition history kept in the single-session record; kept sections adopted without re-applying the delta verdict rule; instruction text that offers a status the code refuses; the 300-character limit in a single-session delta; audit wording for the three kinds of delta; follow-up summaries in gatekeeper evidence; an end-to-end review-only runner test; baseline diagnostics and a base-commit check in the anchor; unredacted stderr in the not-started refusal; the test helper that leaves a wrapped writer in place; three mislabelled test names (C11D-06, C11D-01, C11D-05 for GC11-06, GC11-01, GC11-05); the git reads of the inbox store run without isolation (found in the UI-1 build); syntax-tree pins (F20).

**Lesson.** Try a fix on the real artefact it exists for before sending it to review. And a check for "absent" must be a positive finding of absence: a failed question is not a no.

**Checks on `d9f64603`.** Typecheck exit 0; build exit 0; agent suite 6,176 passed, 11 skipped, one test file that cannot load (same on main); 187 validator scripts (114 `val-*`, 73 `validate-*`) all with the same result as main; 48 clause-deletion runs across the two batches, two redundant parser clauses not caught, one race not testable in-process.

**Cost of disagreement.** 8 seat sessions (root-cause discussion, first read, delta read and verification across both seats), 2 critic sessions, 3 writer sessions, 2 failed reads and one split verification, about 16 hours elapsed of which about 12 were an idle wait on an owner question that should not have blocked work.

## UI-1 slice 1: read-only decision inbox and status page (PR #78)

**What it is.** `projectos ui serve [--port N]`: one server-rendered page on this computer only (127.0.0.1), `GET /` and `HEAD /` only, no client script, no write route. It shows cards awaiting decision with the exact terminal commands, status, the owner's own projects and the emergency-stop state. Deciding stays in the terminal.

**Reviews.** First read: both seats BLOCK (identity through the unprotected path, no owner-receipt check, stop record uncontained, empty inbox on a failed listing, unbounded work, misleading status). Delta read after one corrective batch: both seats BLOCK, mainly on defences against a writer inside `.git`. Coding stopped under the loop-breaker rule.

**Decisions.** Card 104: one final named repair (R1 to R8), one verification read, anything further inside `.git` is a residual owned by worker hardening (ISO-1). Verification split: Gemini APPROVE WITH FINDINGS; ChatGPT chat BLOCK on one point (UI1-R1). Card 105: merged with the residuals below accepted and ChatGPT chat's dissent recorded.

**Residuals accepted by the owner.**
- **UI1-R1.** The elapsed-time allowance is checked before each read, not after. If the final inbox read is the one that passes the allowance, the inbox is shown instead of refused. What is shown is genuine and complete.
- **UI1-R2.** On a clone made with `core.autocrlf=true` the page reports the tenant registry as changed and shows the inbox as unavailable, because its git runs ignore the user's global configuration. It fails closed.
- **UI1-R3.** Defences against a process that controls the inside of `.git` stop at: worktree configuration refused, `.git` a real folder with a single-link config, a failed scan is a refusal. Anything further is owned by ISO-1. The same exposure exists in every other command, which runs git unprotected.
- **UI1-R4.** The real entry has no installation override, so the entry test in a temporary checkout reaches only the identity banner; the gather with live canaries is tested through the command handler.
- **UI1-R5.** The page refuses to run from a linked worktree (its `.git` is a pointer). Intended; run it from a real clone.
- Not defended in this slice: another process on the same Windows account reading the loopback page; a file swapped between check and read.

**Follow-ups logged (one contract).** Close UI1-R1 (check the clock when a section completes) and UI1-R2 (line endings); a signal-killed git child must not read as "no matches"; a spent allowance should stop the whole gather; direct tests for the bounded listing and the not-started scan; the shape check on the config path; preserve a sibling's own refusal reason; budget verdicts keyed by one folder spelling; stop and identity checks on every path segment; the static test to follow re-exports and dynamic imports; the inbox store's own history check reads every committed record; status from execution records (most projects show "not recorded" today).

**UI1-R1 closed (UI-1c).** The elapsed-time allowance is checked after each page section and before each git run starts. It is an admit-then-discard deadline, not an interruption of a synchronous read: a read or run admitted in time is not cut short, and its section is shown unavailable when the clock is past the allowance by then.

**Lesson.** Making git safe by flags against someone who controls `.git` is an open-ended surface; the cure is that workers cannot write there. And a trial on the real installation must go through the real entry from a real clone: it found the worktree refusal and the line-ending limit that tests in a work folder did not.

**Checks on `f37abf1f`.** Typecheck exit 0; build exit 0; agent suite 6,335 passed, 11 skipped, one test file that cannot load (same on main); 187 validator scripts same as main (15 re-run after the first comparison was starved of memory by an unrelated job on the machine).

**Cost of disagreement.** 6 seat sessions (first read, delta read, verification across both seats), 3 writer sessions, 2 failed reads and one split verification, two owner cards.

## UI-1c, UI-1d, the chat note, and the plan track (28 December)

**Merged.** UI-1c (PR #80): the current run on the page, read from the work record, and UI1-R1 closed. UI-1d (PR #81): the approved look, with the fonts served from the page itself and no scripts; one named repair after both seats blocked the first read (the headline said "Nothing needs you" while a source was unread or the run needed the owner; a mutable font table; a duplicated minutes rule). The owner-desk registry line (PR #82) was merged and then reverted (PR #84).

**What went wrong with the registry line.** The plan told the owner that one typed confirmation from the installation would accept the new line. That was never tried first. The confirmation is bound to the installation the command runs from, and it refuses when that installation is a separate clone: it accepts only the registered root of the installation's own project or a linked worktree that root lists. The installation in use is a separate clone, and the registered root is held unchanged by an unfinished governed run. With the line merged and no confirmation possible, the page showed the inbox as unreadable until the revert (Card 112). Two lessons: an owner step is proved by a dry run before it is put on a card; and a registry change must not depend on one folder that can be frozen (follow-up below).

**Chat note (PR #83), held, not merged.** A note from the owner to the lead, kept in a create-only chained store inside the owner desk, behind a sign-in key. Sequence: two failed reads reached the loop breaker; Card 110 allowed one final fix and one last look, then no further read. Before the final fix Gemini had approved the repair. On the final fix ChatGPT chat closed two of its three points and dissented on the third (a leading byte-order mark dropped by the decoder). A later commit answers that point; no seat has read that commit. It stays unmerged because the owner desk cannot be registered (above).

**Residuals and follow-ups recorded.**
- **UI2-R1.** The sign-in key is printed where any process of the owner's Windows user can read it. It proves "this Windows user", not "a person". It must be settled before the key guards Stop all or any decision.
- **UI2-R2.** The note store's tail anchor is held in memory; a note removed from the end while the page is not running is not noticed at the next start.
- **UI2-R3.** The real-installation trial of the note could not be run (no registered desk).
- **REG-R1.** The registry confirmation is refused from an installation clone that is neither the registered root of its own project nor a worktree that root lists. Follow-up: key the confirmation to the installation, with a presence proof a worker cannot give.
- **OWN-R1.** The typed-terminal check on the confirmation, and `review attest-earlier` (which has no terminal check), do not prove a person under the same-user model; a console can be driven by a process. Owned by the owner-steps-on-the-page work and by ISO-1.
- UI-1d follow-ups: wording on Status and My projects; the remaining screens of the approved reference.

**Plan track.**
- **Pace (step B8).** 25 changes measured. Median paper to merge: small 19 minutes, medium 1 h 16 min, large 8 h 52 min; docs-only and tests-only 3 to 4 minutes. Review is the largest phase. The first read failed on 19 of 20 reviewed changes, so the reads are finding real faults.
- **Bars (step B9, Card 113): three tiers.** Light (docs, comments, tests only): one seat reads the diff, lead merges. Standard (page or read-only changes under about 150 lines, away from gates): short note, both seats read once, one repair. Full (anything that writes, or touches a gate, stop or approval controls, secrets, the gatekeeper or the registry): unchanged.
- **Validators (F20 returned as narrow checks).** A real wrong pass on main: the regex comment stripper is not string-aware, so a string holding `/*` hides the code after it, up to the next `*/`, from the core-purity rule (PP-5 in the port-providers validator). Slice 0 swaps in the existing string-aware scanner for the 14 validators that name the stripper; the same regex sits in 48 more files, inventoried for a later slice. Slice 1 is planned as a narrow syntax-tree check for PP-5 alone; the seats' corrections to it (C3 to C8: keep every existing ban, allow the one reviewed `Reflect.ownKeys` use, cover bare references and `Date()` forms, use core's locked compiler with a containment check, and make the validation cache unable to pass without the compiler) are in the contract paper on the coordination issue. The paper's count of 14 was wrong as a count of the fault and neither seat caught it; the writer did.
- **Isolation (ISO-1, Card 114).** Measured with dummy files: the Claude reviewer and the Codex reviewer can read outside the project folder; the Claude implementer and the Antigravity seat were refused by their permission setup, not by the folder. The data drive used for worktrees grants every signed-in account write access by inheritance. A test of a separate low-privilege worker account is approved and running.

## Run 13 parked, the state-folder refusal, and isolation results (28 December, afternoon)

**Run 13 (the demo proof): not completed, parked by the owner (Card 119).** The owner allowed the lead to carry the gatekeeper's requests and answers for this run only, word for word (Cards 117, 117b); each carried answer is on the coordination issue with its checksum, and every other run keeps the old relay rule. One review-only pass was approved (Card 118). Result: nine sections; seven file sections approved with no findings; the records section rejected on one LOW finding (REC-01, still open; seven of the eight earlier findings were fixed); the integration section was not obtained because the Codex reviewer exited with an error after one refused command. The gatekeeper answered do not proceed, with no retry. The run's folder and records are kept unchanged. The demo proof stays unmet until a fresh run.
- **RUN13-R1.** The cause of the integration reviewer's exit is not investigated. It must be understood before the next governed run that needs a whole-candidate integration read.
- **RUN13-R2.** The reply filter's exemption for a vouched digest was not exercised by this pass (no digest was redacted), so it is still untested live.

**The registered folder moves to the installation (ROOT-1, in flight).** Follows from Card 119. Read-only research found that the installation can confirm its own registry once the committed registry names it, which corrects the earlier reading recorded under REG-R1 that only the old folder could confirm. No safe rehearsal of the real command exists: there is one confirmation record per Windows user, and a trial run of the command would overwrite the real one (in-process tests with their own folders are not affected). The confirmation step goes to the owner as its own card after both seats read the change.

**State-folder refusal and honest wording for the owner's statement (OS-1a, PR #86): merged by the owner's decision after two failed reads (Card 120).** When the environment names an installation state folder that cannot be verified against the account profile, and the caller named no folder, the loop now refuses to start instead of running without its seat pins, limit marks and kept rejections. Two cases are unchanged: a host that names no state folder at all keeps its accepted legacy behaviour, and a folder the caller names is used as given. In ordinary use the emergency-stop check at entry already refuses on the same mismatch; the new refusal is the one that still fires when that check's folder is overridden. The help and refusal text of `review attest-earlier` no longer claim that a person at a terminal is checked; other commands still carry that wording (follow-up below). First read: both seats blocked (the unverifiable folder collapsed to "absent" and the loop failed open). After one repair both seats closed three of four points and both held the fourth open: the tests planted placeholder records. The owner chose one test-only fix and merge with no further read. The lead removed each of the two guards (the entry refusal in the runner, and the verified-folder lookup in the reviewer-seats module) and saw tests fail each time.
- **OS1A-R1.** With both guards removed the loop test fails at its first assertion, so its later assertions are not separately shown to bite.
- **OS1A-R2.** Removing the verified-folder lookup alone is caught by unit tests, not by a full loop run.
- **OS1A-R3.** Found by the reader of this record, after the merge: the limit mark the test plants is stamped with the real clock, while the test world's clock is fixed at an earlier date, so the loop would treat that mark as not yet valid. The planted pin and kept rejection are real; the planted limit mark is not live. A test-only follow-up.
- Follow-ups: other owner-step wording that overclaims (stop lift, tenant receipt, approve, plan decide, memory index delete); folder comparison on hosts other than Windows, where case is not folded.

**Isolation (ISO-1): what the tests showed.**
- Separate Windows account (Cards 114 to 116): a low-privilege account cannot be started for a worker without a stored password; the start was refused even with the batch-logon right granted. The account and the right were removed and the security policy compared equal to before.
- Linux subsystem route (Card 116b): the drives can be hidden and privilege escalation closed, but the setting that should stop Windows programs being started from inside did not take effect, and the host's file-sharing and remote-call ports, the shared mount and the graphics sockets stayed reachable. It is defence in depth, not a boundary, and is not taken further. Both seats disagreed with the lead's first paper on this, which overpromised; the day estimates in it are withdrawn.
- Standing position: every worker and every candidate check runs as the owner's Windows user. No other party's data or credentials go on this machine until a real boundary exists (a separate machine or a full virtual machine), which is an owner cost decision at Stage C. A narrower contract to limit the two reviewer seats' reads to the project folder is owed.
- Owner steps by tap (F35) are parked behind that boundary; no tap is to be called a presence proof.

**Validators (F20 slice 0): residuals recorded in the contract (open limitations, not repairs).**
- **F20-R1.** `.tsx` and `.jsx` files keep the old regex stripper, chosen by extension, because the string-aware scanner cannot lex JSX.
- **F20-R2.** The two exit-proof validators are unchanged.
- A slowdown in one validator was traced to a memo that was too small for the product walk and re-lexed the same files. Fixed; the remaining cost was in a product redactor pattern (F43). Timing accepted by the lead as F20-R3.

## Folder move, validators, redactor speed, the chat note and two page slices (28 December, evening)

**Folder move (ROOT-1, PR #89; ROOT-R1, PR #90). Done.**
- The registered folder of the ProjectOS project is now the installation itself, and the owner-desk line is restored. Both seats read the change; all 187 validator scripts gave the same result as main.
- The registry receipt was entered once in a real console by Claude as the owner's scribe, on the owner's explicit card (Card 121). It is the owner's statement, recorded as such on the issue.
- REG-R1 is closed for this installation. **ROOT-R1-01 (LOW, open):** confirm the next plan record names the new folder, and reconcile one comment in the gatekeeper configuration code. The gatekeeper's own settings file still names the old folder in its thread binding; that file belongs to the gatekeeper relay and is the owner's to change.
- The owner desk's settings file lacked two required lists, so the page said the desk named no project. Fixed in the desk repository.

**Chat note (PR #83). Merged.** A note typed on the page is reviewed, confirmed with a one-time token and stored in the owner desk as a hash-chained record. Nothing is started from it. Tried for real on this installation. UI2-R3 closed; UI2-R1 and UI2-R2 stay open.

**Validators (F20B slice 0, PR #91). Merged after two reads.**
- First read: both seats blocked. An allowed importer that could not be lexed counted as a verified importer, kernel-closure reads did not fail closed, and the new source rules had no mutation that bit. The lead's paper had claimed "none reduced" without a clause-deletion test.
- Repair R1 to R5, then both seats passed with follow-ups. All 187 scripts same as main.
- **Follow-ups:** F20C-1 an integrated mutation through the real importer discovery; F20C-2 one mutation per source-rule site where a file is covered twice; F20C-3 offsets in two inline messages; F20C-4 the `scanCode()` wrapper returns an empty string on refusal for a caller that skips the refusal check; F20C-5 a K1 fixture that is valid TypeScript.
- **Residuals:** F20-R1, F20-R2 as before; **F20-R3** timing accepted; about 48 other files still use the regex stripper.

**Redactor speed (F43).**
- **F43a (PRs #92, #93). Merged (Card 122).** The URL-password pattern was quadratic; fixed with an anchor, with an equivalence table, a seeded differential against the original and work bounds. A simpler anchor suggested by the lead would have leaked and was rejected by measurement. A reviewer's claim that a lookahead was needed for linear time was measured false and the comment corrected.
- **F43b (PR #96). In review, not merged.** Exact rewrites of the three other slow patterns. Both seats found no differing output, and both found the configured-value scanner still quadratic on one shape (a keyword followed by a letter evicts the cached result for the run's end). Reproduced by the lead. In repair.
- **F44 (open, HIGH).** A second, separate redactor in the loop's verification code is cubic on a run of a keyword: 6.3 seconds at 4,000 characters, measured on main. It handles reply excerpts (capped at 8,000 characters, which does not make it safe) and check output. Under analysis for an exact rewrite.
- **Open:** nothing bounds the length of a turn's text before the context redactor runs.

**Page slices.**
- **Plain words (UI-3a, PR #94). Merged with one item withdrawn.** First read blocked by both seats: three new phrases claimed more than the code knows. After one repair, one seat blocked a single line (the refused-requests counter does not count 500 and 503 answers); that line was left exactly as on main rather than reworded a third time. **UI3A-F1** plain words for that line; **UI3A-F2**, **UI3A-F3** small test and guard follow-ups.
- **Latest AI work (UI-3b, PR #95). Merged by the owner's decision (Card 123) after a split final read.** The tile shows the last recorded call per role from existing usage records, read-only, same tenant only, with lower-bound wording and an amber pill when anything was not read in full. First read blocked by both seats (a clean "not recorded" or 0 could be shown after a partial read; research calls would never appear). **Recorded dissent (one seat) and residuals:** **UI3B-RES-1** the page's shared reader checks a file and then opens it by name, so a file swapped or appended in between could pass the boundary or the byte bound (applies to every page section); **UI3B-RES-2** a tenant literally named `no-tenant` with a project `no-project` would share the folder research calls are recorded in; **UI3B-RES-3** the page is cached for two seconds, so just after midnight UTC a dated figure can be the previous day's.
- The new file is well over the Standard guide of about 150 lines; recorded.

**OS1A-R3** (the planted limit mark in the override test was not live) is closed by PR #88.

**Lessons recorded.**
- A report was posted from the same script as the step it reported, and the step had failed. Reports are written from checked results only.
- Two page slices were blocked on first read for wording that claimed more than the code knows, some of it suggested by the lead. Contract notes for page slices now list, per sentence, the state in which it must stay true.
- Speed claims need an adversarial search for other slow shapes, not only timings on the shape that prompted the work.

## Redactor speed finished for the loop, the gatekeeper folder line, and Run 14 preparation (28 to 29 December)

**Redactor speed.**
- **F43b (PR #96). Merged (Card 124).** After the repair the configured-value scanner keeps its separator results per position, so the shape both seats found is linear. The lead's own comparison of old and new builds found no differing output in 800,000 strings. One seat kept a LOW coverage item open (F43B-F1) and passed with follow-ups.
- **F44 (PR #98). Merged (Card 125).** The loop's second redactor was cubic on a keyword run (6.3 seconds at 4,000 characters on main). It is now a linear scanner: 500,000 strings compared against the old build, none different. Both seats passed on first read. Follow-ups F44-F1 to F3.
- **F48 (PR #99). Both seats read it; merged on the owner's word.** The authoring-evidence redactor's JWT-shape pattern was quadratic. It is applied by a linear scanner between the patterns before and after it, with no differing output from either the redacting function or the contains-a-secret check over 600,000 strings compared against the old build. The writer had also rewritten the F44 file a second time; that duplicate was dropped before review. Follow-ups F48-F1, F48-F2, and **F48-F3 (MEDIUM):** the key-shapes validator has no JWT fixture.
- **F49 (parts a and b merged as PR #102 and PR #104, Cards 129a and 129b; the rest open, see row F49 in the task graph).** As first recorded, the same quadratic JWT-shape pattern was in the bridge daemon's redactor, the control-centre daemon's redactor, the search sensitive-content check, the shared credential-shapes module and about 25 validator and script copies. The search check (PR #102) and the two daemon redactors (PR #104) are now fixed. Still open: the shared credential-shapes module, about 18 validator and script copies (LOW, #14 `8172058701`), and `governedProjection.ts`, whose patterns are key-value shaped rather than the JWT shape and have not been timed. The follow-ups F49A-F1 to F3 and F49B-F1 to F4 are recorded on issue #14 with those two pull requests and are not itemised here. The bridge's key-value pattern is also quadratic on whitespace.
- **F47 (open).** Nothing bounds input length before four redactor calls: the turn text, a refusal detail, a structured candidate that is turned into text before its 16,000-character cap, and check output, which is redacted before its 4,000-character cap.

**Gatekeeper folder line (F50; GK-ROOT-1, PR #100). Merged on the owner's instruction, with a correction.**
- One line changed: the thread binding's folder now names the installation.
- **Correction recorded.** The lead told the owner, and wrote in the paper, that a governed run from the installation would be refused without this change. That was wrong. The lead had called the binding check directly; both seats showed that the interactive gatekeeper mode in use never calls it. The change aligns a record. It unblocks nothing.
- **GK-F1 (open):** the thread binding and transport are read from the working file and are not compared with the committed copy. GK-F2 to GK-F4 are small notes from the same read. The thread-binding gap noted beside ROOT-R1-01 is closed by this change; ROOT-R1-01's plan-record check and the comment in the gatekeeper configuration code remain open.

**Run 14 preparation (F51; read-only research; no run started).**
- A fresh governed run cannot start from the installation as it stands: the main branch is protected, and the installation holds no approved plan with an open phase. The plan that contains the demo phase exists only as local records in the parked run 13 folder.
- Re-running the old demo task is the wrong proof: a new worker rewrites all of it and run 13's fixes are not inherited.
- **Decided by the owner (Card 126a):** Run 14 is one tiny new phase taken through the whole chain. **Card 126b:** the owner makes each judgment on its own card and Claude enters it as scribe, for Run 14 only. The owner also allowed Claude to carry the gatekeeper request and decision for Run 14 only, word for word, on the terms used for run 13.
- By code inspection, no step on that path is forced to a typed terminal; the owner steps are owner steps by policy. Everything after the plan step is unverified by execution until rehearsed.

**Tailscale** is installed and signed in on the PC (owner's instruction). The page is still reachable from this PC only. Reading it from the phone is a separate slice (F52, UI-4) under the full review bar. Its first contract was blocked by both seats: it inferred a read-only phone view from a browser header, which a client holding the key can forge. The contract was rewritten around a dedicated read-only instance; code and second read are pending. (Update, 30 December: merged as PR #103; see the UI-4 section below.)

**Lessons recorded.**
- A claim that something "would be refused" was made from calling one function, not from tracing who calls it. Claims about what a run will do are made from the call path, or stated as unverified.
- A writer that branches before a sibling change merges can redo that change. Writers are told what is in flight, and the lead checks the file list before review.

## Run 14 residuals, LOOP-R1 and the Run 15 timing stop (29 to 30 December)

**Run 14 residuals (F51; stopped, not completed; #14 `8171511301`, `8171717276`).**
- **RUN14-R1 (the lead's preparation fault).** The run's folder lacked two package installs, so a required check could not pass on the first attempt. The same cause explains the test file that "could not load" on the installation. Run 15 onward used a folder with all four packages installed and built (#14 `8219501832`).
- **RUN14-R2 (the lead's wording, and the pre-read's).** The phase text forbade changes outside two record folders, but every governed run rewrites the plan's current-state file and the work record. Run 15's wording names those record classes. A real reviewer approved the corrected wording in Run 16, which closes RUN15-R2 (#14 `8223276328`).
- **RUN14-R3 (a loop defect).** After a REJECT the correction is a delta review, which needed every earlier summary within 300 characters. The reviewer's two summaries were 462 and 585 characters, so no review could be asked in the same run. LOOP-R1 removes that limit on the one-session delta path. The rest of the 300-character rule is LOOPR1-F2 (#14 `8171717276`, `8187009414`).

**LOOP-R1 (PR #105, merged; Card 100 and Murad's 29 December instruction).**
- **What it does.** One limit for the reviewer's finding summaries and the delta review: at most 12 earlier findings, each within the 1,200 characters the reviewer is told, and the whole list within 16,000 command-line characters. A list over a bound is refused, nothing is asked and nothing is cut. Every review instruction gains one labelled paragraph about the records the loop writes itself (#14 `8172273587`, `8187009414`).
- **Whole-command check.** Before a reviewer is started, the command the seat's own adapter will start is measured and refused whole if it is over 31,742 characters. Both the Codex and Claude seats are covered (#14 `8187009414`).
- **Two failed review cycles** on the command-length check (#14 `8172509992`, `8186456744`). LOOPR1-C1, G1 and G6 are closed by the whole-command check, and LOOPR1-C2 and G2 by the repaired paragraph and comments (#14 `8186209252`, `8186760132`). The first version bounded only the earlier-findings list; the second measured one adapter's arguments for every seat. The lead's own repair instruction in the second cycle named the wrong builders. The cause was the same both times: measuring something other than what is started. The fix measures the arguments each adapter passes when it starts its process (`reviewArgv`) (#14 `8186456744`, `8186760132`).
- **Merge without a card.** Murad's words, typed in the session on 29 December: "You don't have to wait for me to merge" (#14 `8186209252`). The lead's reading, which Murad is to correct: a pull request that both review seats passed, whose checks match main and which stays inside its agreed contract, is merged by the lead without a card, including Full-tier changes that touch a gate. Still Murad's card: merging over a failed review, accepting a HIGH risk, and everything on the protected list (secrets, gatekeeper decisions, `plan decide`, phase closure, payments, production deploys, external sends, owner statements). The lead applied this to PR #105 (#14 `8187009414`).
- **Open follow-ups.**
  - LOOPR1-F1: the changed-path lists have no total bound. At today's caps a delta review now measures 36,096 characters and is refused cleanly, where before the loop would have tried to start a process the operating system cannot start. The proper fix is lower caps or passing the lists by file.
  - LOOPR1-F2 (also LOOPR1-C3 and LOOPR1-G5): a 300-character rule remains for a review made in sections and later fitted to one session. It also catches delta reviews in that case.
  - LOOPR1-F3: every sectioned instruction is 985 characters longer, so a section near the budget is refused. Not measured on a real candidate.
  - LOOPR1-C4: kept section answers made under the old instruction will stop with the stale-answer refusal. Fail-closed; an upgrade note.
  - LOOPR1-GK2: sections are measured one at a time, so an earlier section can be asked and kept before a later one is refused.
  - LOOPR1-GD1 (also CD1): no test pins that the measured adapter follows a move from one reviewer seat to the next.
  - LOOPR1-G3: three import cycles, safe today because the paragraph is built when called.
  - A future reviewer adapter outside the built-in set without `reviewArgv` would be unmeasured. T3-F10 is unchanged.
- **Lessons recorded.** Whether a command can start depends on the exact arguments each adapter passes. A check written from a stand-in measures something else.

**TIM timing-test fix (PR #106, Card 133; merged #14 `8221785919`).**
- **What changed.** Four tests now take the fastest of up to three measurements, with every limit, input and assertion unchanged (#14 `8220747716`).
- **Repair of the ratio statistic (TIM-G1 and TIM-C1; both seats BLOCK on the first read).** Keeping the smallest ratio lets a disturbed small measurement make a quadratic implementation pass. The repair takes the fastest time per size and then one ratio, three rounds (#14 `8221300165`). Measured by the lead: the current code reads 1.96 to 2.09, a quadratic stand-in 3.75 to 4.03.
- **Stated plainly.** A slowdown that shows only when the machine is busy would no longer fail. A slowdown that is there on every try still fails (#14 `8220747716`).
- **TIM-C2 closed for `research-fixround`:** there the output is checked on every try, so a retry for time cannot discard a wrong result. The other three tests time the call only and check its output in separate tests.
- **Repeated suites.** At the first head, core and agent suites were run back to back three times each, with no timing failure in six runs. At the merge head one agent-suite run failed on the lock test (RUN15-R3), which the change does not touch. The lead's reading: this does not prove the fixed-limit tests will never fail (#14 `8221300165`, `8221785919`).
- **Open follow-ups.** TIM-G3: the ratio cases time the whole check, so a slowdown in the JWT part alone is diluted on the light shapes, and a shape whose scan runs to the end before matching is not among the cases. TIM-G4: single-shot assertions remain in the same files. Two were named on #14 `8221300165` (`skills-round1` near line 251, and the 1,554 single-shot 250 ms checks in `search-jwt-linear`); the read of this register found a third, a 2,000 ms limit in `research-fixround`. None has been seen to fail. The four files have not been audited for more.

**Run 15 (F55; Cards 131a, 131b, 131c; #14 `8219501832`, `8220505083`).**
- Plan approved on Card 131a and entered by the lead as Murad's statement; dry run clean; the worker wrote its two files each time. `validate-no-secrets` and `agent-typecheck` passed on all four attempts.
- Each attempt failed one timing assertion: `contextReviewRound2` three times (145 ms against 100 ms, 151 ms against 150 ms, 111 ms against 100 ms) and `search-jwt-linear` once (time ratio 3.0005 and 3.06 against 3). No attempt reached review. Stop `CORRECTION_EXHAUSTED`; gatekeeper `DO_NOT_PROCEED`.
- The lead's read-only investigation: the same call took a median of 27 to 30 ms on an idle computer, and 111 to 145 ms inside the run. The lead's conclusion is environmental load, not a regression. How often it happens is not established.
- **RUN15-R1:** the required checks contain single-shot timing limits that fail under the suite's own load. Addressed by PR #106 for four tests; TIM-G4 remains. The measured cause is recorded under Capacity (F65) below.
- **RUN15-R2:** the phase wording was unproven against a reviewer. Closed by Run 16.
- **RUN15-R3 (open):** one known load-dependent failure in the lock test `tenantReviewRound` ("a busy bridge does not fail `run --execute`"), which holds a lock in another process for 300 ms. Seen once in four suite runs (#14 `8221785919`), and once in Run 16's first attempt (#14 `8223276328`).

**Run 16 (F56; Cards 134, 135, 136; #14 `8223276328`, `8224246216`).**
- Plan approved on Card 135. Attempt 1 failed on the lock test (RUN15-R3). Attempt 2 failed on the `search-jwt-linear` growth ratio (3.26 against 3). Attempt 3 failed on `contextReviewRound2` (110 ms against 100 ms). Attempt 4, the last allowed, passed all four required checks. Codex APPROVE, 0 findings.
- Card 136: Murad approved the commit and push gates ("Approve both, Claude enters (Recommended)"). The lead wrote the two receipts as his statement. The resume passed all four checks again and Codex APPROVE again. The loop then stopped `REVIEW_OUTSTANDING`, because the candidate changed after the review. The gatekeeper answered `DO_NOT_PROCEED`. The loop did not commit or push.
- The lead's own reading of what this shows: the corrected phase wording survived a real reviewer, and the loop carries a phase from plan approval through checks and review to the owner gate. It does not show reliable checks. Inside the run the same timing call measured about four times slower than idle, and the run passed on its last attempt, which the lead calls luck, not a fix.
- **RUN16-R1 (HIGH for the plan track, open; measured under Capacity, F65, below):** timing-limited tests are required checks of every governed run and fail at random under the run's own load. It needs a measured root cause before any further test edit. No blind third round of loosening.
- **RUN16-R2 (LOW, open):** the console prints "the gatekeeper decision did not pass its own checks, so no verdict was applied" directly under "no gatekeeper request was made". The wording is misleading when no decision exists.
- **RUN16-R3 (HIGH, blocks the governed proof, open):** the owner-gate resume invalidates the independent review. Root cause, read from the code and the run's records (#14 `8224280835`): the review records a digest of the candidate; the owner receipts are committed and not part of it; after the review the loop spends the receipts, which writes `consumedAt` into each receipt file; the seal check then finds the digest different and stops. With a reviewer configured and an owner gate pending, every resume fails this way. The fix is in parked PR #107 (see the receipt section below).
- **RUN16-R4 (MEDIUM, open):** two of Murad's receipts were consumed for no passage. The loop's own comments say a receipt must not be spent on a passage that is then refused, and here it was.
- The gatekeeper's request for Run 16 showed 28 current paths against a checked candidate of 22. The lead's root-cause note says four of the six extra paths are this session's evidence and reviewer records and the two receipts, and that the other two do not bear on the stop (#14 `8224280835`). This is not yet fully reconciled.

**Lessons recorded.**
- A cap on the length of a command is only a check if it measures the command that is started, for each seat.
- A per-question fact kept in a pass-wide variable has to be reset by hand at every exit. The lead named this as the common cause of PR #107's blocked finding and of the GK-RECONCILE-1 review rounds (#14 `8226311490`).

## Receipt seal and the owner-gate route (PR #107, parked; 30 December)

**What PR #107 would do (RECEIPT-SEAL-1, RUN16-R3; #14 `8224280835`).** A receipt file is left out of the seal comparison only if it is the receipt of a gate this pass has just validated from the committed tree and spent, and its working bytes are exactly the committed receipt plus a non-empty `consumedAt`. Anything else that differs from the reviewed candidate still stops the run `REVIEW_OUTSTANDING`.

**Review (#14 `8224923095`).** Both seats BLOCK on the first read. Findings accepted by the lead, none disputed:
- **C1 (Gemini 2, HIGH):** the "regular file" check uses the mode from git's index, so a link swapped in for a receipt would pass. The existing `regularFileWithin` guard is needed.
- **C4 (Gemini 3, HIGH):** the seal check and the evidence sealed for the gatekeeper name the candidate in two separate looks. Receipt paths are exempt from the later drift check, so a receipt changed between the two is not caught. An inherited gap that this change makes matter.
- **C5 (Gemini 1, HIGH):** the run's evidence lists changed files before the spend, so a spent receipt committed later is foreign to closure, which would refuse `SUBJECT_NOT_FROM_RUN`. The lead checked `commands/closure.ts` and the claim holds.
- **C3 (Gemini 4, MEDIUM or LOW):** spent gates are tracked for the whole pass, not per review round. The two seats show opposite failures: one lets an old spend excuse a later edit, the other refuses a legitimate mixed case.
- **C2 (MEDIUM):** the test fixture pins `core.autocrlf`, so byte equality is shown only for that configuration.
- **Gemini 5 (LOW):** no test for file type; the post-spend test changes an extra field instead of the timestamp; the flow test asserts only what the stop is not.

**The owner-only route problem (found in the same review).** ChatGPT's follow-up, which the lead verified: `enforcedOwnerOnlyActions` keeps every gate a phase declares as owner-only, and the continuation authoriser refuses such an action. Runs 15 and 16 declared `commit` and `push` as owner gates. So even with the seal repaired, the loop would still refuse to commit or push for that phase (#14 `8224923095`).

**Lead's correction.** The lead wrote the Run 15 and 16 phase with `commit` and `push` as required owner gates, copying earlier proof phases, without tracing what that declaration does at the continuation. That put the proof on a path whose last step is, by design, done by the owner by hand, and Murad's two receipts were spent on it (#14 `8224923095`).

**Decision.** PR #107 is parked as a draft with these findings attached. It fixes a real defect on the owner-gated path, but finishing it properly means C4 (an architectural binding) and C5, and the path still ends in an owner ruling. RUN16-R3 and RUN16-R4 stay open against it. The governed proof moved to the route the loop supports end to end: a phase reserving only the standing protections (#14 `8224923095`, Card 138 `8224942226`).

**Lessons recorded.** Before a phase declares an owner gate, trace what that gate does at the continuation. A phase that reserves an action to the owner cannot show that the loop performs that action (#14 `8224923095`).

## Gatekeeper question reconciliation (GK-RECONCILE-1, PR #108; 30 December)

**Run 17 (F58; #14 `8225394673`).** Reached `CONTINUATION_READY` for the first time. The gatekeeper answered `DO_NOT_PROCEED` on an evidence question: the request listed 12 paths against 8 in the checked candidate, with different digests, and did not establish that the difference was only authorised governance records. The read-only reconciliation found a mechanical answer (the loop's checked candidate leaves out four lifecycle records by construction), but the request did not say so. RUN17-R1 (HIGH) was the request's wording.
- **Lead's note.** Runs 15 and 16 had the same path-count mismatch in the gatekeeper's notes. The lead did not treat it as a defect then, and should have.
- **Correction of the lead's Run 17 report (#14 `8226051935`).** The report said the loop already verifies what the gatekeeper was asked to see. That was right for the checked candidate and wrong for the reviewed one: the loop rewrites the phase record and the current-state file after the review is sealed and before the question is assembled. Nothing held the question to the review.

**GK-RECONCILE-1 (PR #108, merged; #14 `8227128293`).**
- **What it does.** The gatekeeper question states, from the entries it lists, which paths it leaves out of the checked comparison and why, and the digest of the rest. When an independent review stands, it also states the review comparison. A question carrying a review is published only if its work outside the named lifecycle paths is the work the review's seal compared. Otherwise the run stops `REVIEW_OUTSTANDING` and nothing is asked. That hold is a new refusal.
- **First reads, both BLOCK (#14 `8226051935`).** The review comparison was false on every live run and not enforced; above 200 entries the statement could not be redone from the question; a path exclusion was presented as write provenance; a review mismatch could reach a published question.
- **Second reads, both BLOCK (#14 `8226311490`).** GKREC2-01: the review seal survived into the next attempt, so an amendment followed by a failed worker stopped a later question as a false refusal. The lead reproduced it in a test before changing anything. GKREC2-02: the statement said the sealed digest left out the excluded paths; it leaves out the runtime's whole list. Loop breaker applied: the seal was moved to one question's life.
- **Closure reads, PASS on both points (#14 `8226728115`).** The validator `val-projectos-kernel-role-review1a` failed on the one line this PR changed, because it pins that text. The lead restated the pin. The first version of this PR had not touched that line, which is why its comparison was clean. PR #107 rewrites the same pinned line, which accounts for the validator difference recorded as unexplained on that PR; if PR #107 is taken up again, its validator pin needs the same restatement.
- **Four review rounds** for one PR (#14 `8227128293`).
- **Open follow-ups.** GKREC-R1: changes to the excluded lifecycle paths themselves are not examined, because exclusion is by exact path; the four excluded runtime paths were not independently verified for provenance (the gatekeeper's own caveat, #14 `8227577053`). The first brief said the unattended route was unchanged; the unattended broker route does receive the new key (#14 `8226051935`). GKREC-R2 (Gemini LOW): the gate is announced before the new hold can refuse. GKREC-R3: pass the seal as a parameter so its one-question life is structural, and have the validator tie the two pinned lines together. The low-residual question is asked before any seal and says so; it is not held to one.
- **Lessons recorded.** The repeated cause here, and on PR #107, is per-question state kept in pass-wide variables of `runner.ts`. GKREC-R3 is the place to start on that.

## Run 18, the closure, and PR #109 (30 December)

**Run 18 (F60; Cards 140, 141; #14 `8227141475`, `8227174997`, `8227577053`).**
- A tiny phase: one note and one test, no product change, only the standing protections reserved. Murad approved the plan draft on Card 141 and the lead entered it as his statement. Dry run clean. One worker attempt. All four required checks passed first time. Codex APPROVE. The question put to the gatekeeper stated the reconciliation: 12 paths listed, 4 excluded by exact path, the remaining 8 matching the checked and the sealed reviewed candidate.
- Gatekeeper `APPROVED_TO_PROCEED`, allowing `commit` and `push` and forbidding closure, `secrets-handling` and `payment-or-live-charge`. The loop committed its own work and pushed the run's side branch. Main was not touched.
- The gatekeeper's caveats, not softened: the four excluded runtime paths are not independently verified for provenance (GKREC-R1), and the request digest's encoding is not stated in the request (RUN18-R1). The log reports the reviewer seat (Codex) and the gatekeeper (ChatGPT) as one provider, which is known and was accepted earlier.
- What the run proves, as the lead states it: the chain from approved plan to worker, checks, independent review, gatekeeper approval, and the loop's own commit and push works once, on a deliberately tiny phase. It does not prove it on real work.

**Closure (Cards 142, 143, 145, 146; #14 `8227679865`, `8227952650`, `8228272945`, `8228378597`).**
- Card 142: closure preparation only. Card 143: Murad approved asking for the closure decision for this run only. The closure authority (ChatGPT) decided `close` (`CLDEC-39f8f01e51a9a91e75252448`). ProjectOS stopped at `WAITING_OWNER`, because the plan owner must commit the decision file.
- **Refused commit (Card 145).** The lead made one commit of the decision file as Murad's scribe, under the git name on this computer. The owner-commit gate refused it (`AWAITING_OWNER_COMMIT`), because it checks the commit's git identity against the owner the plan records. The lead had not dry-run that check before carding the step, which was the lead's miss.
- **Owner commit (Card 146).** The lead did not change the git name to pass the check. Murad ran a small script himself, which checked the folder and file were unchanged, then committed under his name and pushed. The script's first run changed nothing because of a quoting fault in the lead's script. The lead fixed it and tested it with the commit steps disabled before Murad ran it again. The refused commit was withdrawn (`b88e91eb`) and the file committed again under his name (`4a83afba`).
- Closure resume: `awaiting_closure` to `closed` under the projectos-scoped phase-closure delegation (#14 `8228378597`). The plan has 58 of 59 phases complete.

**PR #109 (Run 18's records to main, merge `8dca0eaf`; #14 `8228410117`, `8229107559`).**
- The lead opened it on Murad's instruction, with 26 files: the phase entry and commit messages by hand, the worker's test and note, and the records ProjectOS wrote. No file under the agent source, core or validators changed. The lead merged it with a merge commit, keeping the history, under Card 100 and Murad's instruction.
- Reads: Gemini PASS WITH FOLLOW-UPS; ChatGPT PASS WITH FOLLOW-UPS (0 critical, 0 high, 0 medium, 4 low), which recalculated the request, candidate, decision and closure digests itself and found them as reported.
- Checks: type check 0; full agent suite 185 of 185 files, 6,957 passed, 1 skipped; the 187 validator scripts no different from main; `validate-no-secrets` PASS.
- **PR109-01 (both seats, LOW; closed by PR #111):** the closure evidence report lists the independent ECC CODE review as worker-attested. The JSON records are right; the report's text generator is wrong.
- **PR109-02 (ChatGPT, LOW):** the closure request itself is not among the committed records, so its reported hash cannot be reproduced from the repository alone.
- **PR109-03 (ChatGPT, LOW):** run records carry machine-local detail (folder paths, process identifiers, a provider session reference) into a public repository. Future records should be minimised before digests are taken.
- **PR109-04 (ChatGPT, LOW), and a correction.** The lead wrote in #14 `8228272945` and told Murad that a `closure-decision-commit` grant would let ProjectOS make the closure commit itself. For an interactive closure that is wrong: the runtime keeps the owner's commit regardless. RUN18-R2 is restated: removing the owner's commit from closure needs more than that grant, and what it needs is not yet established.
- **RUN18-R1 (open):** the question should state the request digest's encoding.
- **RUN18-R2 (open, owner decision):** every interactive closure needs an owner commit under the owner's git name, and the `closure-decision-commit` grant does not remove it there (PR109-04 above). What would remove it is not yet established. Any change to it is for Murad to decide, on its own card.
- **F61, the gates of the last plan phase (Card 147, #14 `8229729670`).** `PROJECTOS-RBT-BACKUP-CHECK1A` reserved `commit` and `push` to the owner, so the loop could not perform them for it, and the receipt route for those gates is the one PR #107 leaves unrepaired. Murad chose the same gates as Run 18: only secrets and payments stay reserved. The edit is on a run branch and not on main. At the time of that card no run had started. Since then Murad approved the plan version on Card 148 and Run 19 ran under Card 149 and stopped (F64, below); the edit is still on the run branch and not on main.
- **RUN18-R3 (MEDIUM; closed by PR #111 for the reported failure, R18F-01 remains):** the attempt record stores the effects path as an absolute folder path. Re-checking the closed phase's eligibility from another checkout would falsely report a protected effect (PR #109 review, Gemini). Store and compare repository-relative paths.

**Lessons recorded.** Dry-run an owner step's own check before it goes on a card (#14 `8228272945`). A phase whose last step is the owner's hand does not show the loop's own route (#14 `8229107559`).

## Run 18 follow-ups, the gate edit, Run 19 and the capacity finding (30 to 31 December)

**PR #111 (F62; #14 `8230619962`, `8231191150`).**
- **What changed.** New attempt records store the repository-relative path of their effects account. A stored path is accepted only as that relative path, or as a legacy absolute path whose tail is exactly this attempt's account under an absolute root. The stored path is only compared; the file opened is always the one under the current checkout. The closure report lists self-reviews and independent reviews on separate lines.
- **Seats.** Gemini PASS WITH FOLLOW-UPS; its one code finding (a drive-relative path was accepted as a root) was repaired before the merge. ChatGPT PASS WITH FOLLOW-UPS on the repaired head. RUN18-R3 and PR109-01 are closed.
- **Open (LOW).** R18F-01: a legacy record from a checkout at the POSIX filesystem root `/` would be refused. R18F-02 (older behaviour): the review-only path reads the worker brief's account path before comparing it. R18F-03: tests to add (reconciliation never reads the stored legacy location; the committed Run 18 record itself; the report lines through closure prepare). R18F-04: a legacy record judged later keeps its absolute path.

**The gate edit for the last phase (F61; Cards 147, 148; #14 `8230424879`, `8231257209`).**
- Both seats read the edit: PASS WITH FOLLOW-UPS twice. The follow-ups (the delta spec entry; one sentence in the phase text so its first exclusion is not read against the loop's own push) were repaired on the run branch. Murad approved the plan version on Card 148.
- **RBTG-03 (ChatGPT, MEDIUM; closed to the extent of Card 150).** GitHub did not protect `main`. One ruleset is now active (F63): pull request required, no force-push, no deletion. Still not enforced by GitHub: that both seats read a pull request before it merges; that stays a rule the lead follows.

**Run 19 (F64; Card 149; #14 `8234306128`).**
- **Outcome.** Attempt 1 passed all six checks. The independent security review then rejected it. Three corrections each failed a test suite, at the end on two time-limit tests outside the task. `CORRECTION_EXHAUSTED`, gatekeeper `DO_NOT_PROCEED`. The independent review worked as intended on real code: 14 findings on the first candidate, 7 of them HIGH. The worker's corrections were never reviewed again, so those findings count as unresolved.
- **RUN19-R1 (open).** The evidence keeps only the last attempt's check output, so which tests failed in attempts 2 and 3 is on no record.
- **RUN19-R2 (open).** The candidate's two new test files add about four minutes to the agent suite (one takes 242 to 280 seconds).
- **RUN19-R3 (settled by Card 154, F67).** A fresh run starts from nothing; the preserved candidate is evidence, not a starting point, unless Murad decides otherwise.

**Capacity (F65; Cards 151 to 153; #14 `8235458185`, `8236240863`, `8239229308`).**
- **Measured.** The loop runs checks one at a time after the worker has exited. The failing tests pass alone, ten times out of ten. Full agent suites failed on a time-limit test in two of three uncapped runs outside any governed run, each time a different test. Free memory fell to almost nothing during those runs. With six test processes, no time-limit test failed in four suite runs, but one run still exited non-zero when the test tool could not shut a process down, and memory still ran short.
- **A correction.** PR #106 treated this as a fault of four particular tests, and the lead's Run 19 report again read it as the pattern of particular tests. RUN16-R1 had already asked for a measured root cause; this is that measurement. It points to the capacity of this installation during test runs as the main trigger. On this evidence, editing more single-shot tests (TIM-G4) is not the fix; the small samples do not show that TIM-G4 contributes nothing.
- **Not established.** Memory and load during Run 19's own attempts; whether worker child processes outlive the worker; antivirus cost. The stress contrast was not completed. The sample sizes are small.
- **Owner decisions.** Cards 152 and 153 are described once, under PR #113 and Card 153 below (PR #113 merged as `454f00e8`).
- **Lesson recorded.** When the same class of failure returns after a fix, measure the machine before fixing more instances.

## UI-4 (PR #103), its residuals and the phone set-up (30 December)

**UI-4 (PR #103, merged on Card 130; #14 `8186187526`).** The read-only copy of the page: `ui serve --tailnet-name <name> --port <n>` starts a separate process on its own port with its own key. It listens on this computer only, has no note form, and refuses both note routes with 403 before the note flow. Gemini PASS; ChatGPT PASS WITH FOLLOW-UPS (UI4K-F1 to F4, all LOW). Checks: 6,884 passed, 11 skipped; one file cannot load in a folder without the control-centre install, same as main (#14 `8172273587`, `8186187526`).
- **Set-up (Cards 132 and 144; #14 `8228137867`).** Murad enabled HTTPS certificates himself after a second confirmation, because the device's name is published in a public certificate ledger. One serve rule to the read-only copy's port only; Funnel is off. A live check from this computer: 401 without sign-in, 200 signed in. The read-only copy runs as a background process started in the session, so it stops when the computer restarts. The phone check is still owed.

**Residuals (as recorded on #14).**
- **UI4-RES-1.** A device on the private network can lock the read-only copy for 60 seconds at a time with 11 wrong keys, and can repeat it. A stale saved key after a restart can also lock the owner out for 60 seconds. The ordinary page is a separate process and is not locked by this (#14 `8170865870`, `8186187526`).
- **UI4-RES-2 (reduced).** A cross-site GET cannot use up a note confirmation through the phone route, because the read-only copy has no note flow. Unchanged on the ordinary page (#14 `8170865870`).
- **UI4-RES-3.** Unmarked forwarding (a forwarder that adds no proxy header and passes the loopback Host) to the ordinary page's port exposes the writable page to whoever can reach the forwarder and holds the key. The code cannot detect it; it is an owner-side control. Keeping every forwarding rule off the ordinary page's port is the owner's job (#14 `8171637112`, `8186187526`).
- **UI4-F1.** A repeated `--tailnet-name` keeps only the last value, so an earlier invalid value is never seen. A parser change is deferred (#14 `8170865870`, `8171637112`).
- **UI4K-F1 to F4 (LOW, from ChatGPT's confirmation read; #14 `8172273587`).** F1: the start-up line says a forwarding rule "would expose" the writable page, where "could expose" is accurate. F2: the direct-send test would pass without the new page-level guard. F3: the refuse-and-close branch for an unexpected bound address has no test. F4: the contract should say the refusal is unconditional but the status can be 401 or 429.
- **Not verified on #14:** what Host and which headers the forwarder really sends (the live check recorded the responses, not the headers); the phone's sign-in behaviour; and Gemini's two LOW notes on the read, which are not itemised on #14.
- **Usability, stated plainly (#14 `8186187526`).** Signing in from the phone means typing a 43-character key that changes each time the page starts. A better sign-in is a later slice.

**Lessons recorded.** A sentence in a contract may promise only what the code checks. Anything that depends on configuration outside the code is written as an owner-side control with its own evidence step (#14 `8171637112`).

## PR #113, the Run 19 set-up, Card 154 and the Run 20 preparation (31 December)

**PR #113 (capacity, Card 152; merged as `454f00e8`; F65).**
- **What changed.** Both vitest configurations (core and agent) name the fork pool and cap it at six forks, with a minimum of one. The loop records free and total physical memory before and after each check on the check result. The reading is informational and decides nothing.
- **Checks on the PR.** Typecheck exit 0; build exit 0; core suite 5,316 passed; agent suite 6,986 passed, 1 skipped, 1 failed. The failure was a 5-second timeout in an OAuth test that passed alone on rerun (37 of 37). Validator comparison equal to main. After the seats' repair only the touched tests were rerun (67 of 67), not the full suites.
- **Seats.** Both PASS WITH FOLLOW-UPS. CAP-F1 to CAP-F4 and CAP2-01 to CAP2-03 stay open; they are recorded on issue #14 comments `8242149261` and `8242607950` (F66).
- **Correction of the lead's contract note.** The note said the gatekeeper evidence text was unchanged. The check summaries are unchanged. The evidence file, which is one listed candidate entry, changes fingerprint (#14 `8242607950`).
- **Card 153 (owner).** Before a governed run, the lead may stop one large speech application's server process, about 13 GB of memory, which the lead did not start. Only that one process. The lead reports each stop and does not restart it.

**Run 19 set-up (RUN19-R4, the lead's own reconciliation failure; #14 `8242637969`; F67).**
- Run 19 was set up from main's thin v1.47 wording of phase PROJECTOS-RBT-BACKUP-CHECK1A. A parked run branch held the owner-approved v1.51 wording, two supporting documents and a candidate of about 7,700 lines. Run 19 therefore started from nothing and re-found old findings.
- **Owner Card 154: reuse that earlier run's work.** This settles the starting-point question left open by RUN19-R3.

**Fit check for Card 154 (#14 `8242655095` and `8243445897`).**
- The earlier candidate was applied to today's main in a new run folder. It had one conflict, in the help list in `cli.ts`, where both sides were kept. Six new files are byte-identical to the earlier candidate.
- With it applied: typecheck exit 0; build exit 0; agent suite 7,117 passed, 2 skipped, 0 failed (1,174 seconds); core suite 5,316 passed (32 seconds); the three required validators PASS; the 187-validator comparison equals main.
- A fit check is not a governed run.
- **The earlier run's eight findings (six MEDIUM, two LOW).** Seven have changes in the candidate that no reviewer has read. One is a stale record line. Until they are read, none is treated as closed.

**Run 20 preparation (branch `a9g/run20-rbt`; not merged; run started 31 December; F68).**
- Commit `2413da55` brings the v1.51 definition, the two supporting documents and the delta spec entries. Commits `118495af` and `051ae09d` add the starting-material statement and correct its wording after the seats' reads.
- **Gemini's first read of the route: BLOCK.** The starting material was not disclosed to the worker, the reviewer or the gatekeeper. There was no pre-start check. The lead's review diff was generated in a dirty tree and wrongly included three candidate files. Gemini's read of the documents: PASS WITH FOLLOW-UPS.
- **Repairs made for the route:** a one-sentence notice in the phase description, pointing to the delta spec entry; the full statement in that entry; an origin section in the candidate's finish document; a pre-start check, run once and to be repeated before any start. Still depending on the owner: the gatekeeper told in the hand-over cover note.
- **Second reads (issue #14 comment 8243860515):** Gemini PASS WITH FOLLOW-UPS; ChatGPT PASS WITH FOLLOW-UPS, for the route only. ChatGPT's point, accepted: the pre-start check and the full review compensate for the worker's write grant, sandbox and effects record but are not equivalent to them, and the run must never describe the starting files as having passed those controls. Gemini proposed cutting one sentence of the approved threat model from the description to widen the brief margin; the lead did not, and the dissent is recorded.
- Owner Cards 155 to 157 (issue #14 comment 8243886950): plan approved, start allowed with the origin statement in the gatekeeper hand-over, and the substitute controls accepted for this run only. Run 20 started at `521822ed` (issue #14 comment 8243923990); the real brief measured 15,956 characters, equal to the simulation.

**RUN20-R1 (measured worker brief size; open; F69).**
- The worker brief is bounded at 16,000 characters (`MAX_BRIEF_CHARS` in `projectos/agent/src/loop/brief.ts`). The definition as first committed (`2413da55`) would have produced a brief of about 16,180 characters, so the run would have been refused at start.
- The phase now measures 15,956 characters, a margin of 44. The Card 147 sentence about the delegated commit and push moved from the description to the first exclusion, which is not part of the brief.
- The measurement puts the new phase entry into the last real brief of this phase. The live run confirmed it: the real brief measured 15,956 characters, equal to the simulation.
- **Follow-up.** A phase this close to the bound cannot carry further wording. A check at plan-draft time that reports brief size would have caught this earlier. It is not built.

**Loop gaps read from the code (RUN20-R2 to RUN20-R5; open; F70).** Read during the fit check and Gemini's read.
- **RUN20-R2.** On the loop's Claude implementer route, nothing at loop level compares the candidate's paths with the phase's write paths after the worker finishes; other routes (the Codex implementer's copy-back scope check, the dirty-path check on resume) have their own checks. On that route, only the worker's tool grant constrains writes, and only during its session.
- **RUN20-R3.** Files present before the run are outside the worker sandbox and the per-attempt effects record. The loop records no author for them.
- **RUN20-R4.** The gatekeeper's question does not carry the phase description. The reviewer summary drops finding summaries.
- **RUN20-R5.** This phase declares no `correctionExcludedPaths` list, so gatekeeper-ordered edits are withheld for it; the loop's own correction retries (ordinary retries and retries after a review rejection) still re-issue the approved write grant.
- **Recorded residual.** The reviewer adapter withholds a reply that quotes a long hex digest it has not been told about. This phase's description cites two such digests.

## Run 20's outcome, Card 158 and the adoption pull requests #115 to #117 (31 December)

**Run 20 (PROJECTOS-RBT-BACKUP-CHECK1A, branch `a9g/run20-rbt` at `521822ed`; F68).**
- **What happened.** The worker attempt finished, and six checks passed. The independent review ran in nine sections: five APPROVE and three REJECT. The three rejections carried five MEDIUM findings: F3-01, F3-02, ECC-F4-01, ECC-F4-02 and FILES7-01. The integration section was not obtained: the reviewer denied it twice (once a command with a UNC-path rule, once an exec wrapper with no reported command). Two denials mean no retry. The run stopped with REVIEW_OUTSTANDING.
- **Gatekeeper decision: DO_NOT_PROCEED.** Reasons: the mandatory review is missing, and there is a provenance gap for the nine pre-placed files. Issue #14 comment `8244595684`. The run committed and pushed nothing. The candidate is preserved.

**New findings from Run 20.**
- **RUN20-R6 (fixed by PR #117).** A lost review section discarded the evidence: the refused command text and the findings of the sections that had finished were not kept on disk. PR #117 keeps them (see below).
- **RUN20-R7 (recorded).** The seeded-files route has a provenance gap that disclosure cannot close. Lesson: do not pre-place candidate files.
- **Recovery proposal (blocked).** The lead's recovery proposal was BLOCKED by both review seats (issue #14 comment `8244774775`). Two of its parts were withdrawn as wrong: feeding findings from a lost review into correction, and having a worker retype committed code.

**Card 158 (owner, issue #14 comment `8256775692`).**
- The RBT code is adopted as unapproved input, through ordinary reviewed pull requests. It is never to be described as produced under the governed loop's worker controls. Run 18 remains the loop's proof. There is no further governed run of this phase. The phase's plan entry is to be corrected by a later owner-approved plan change (F73).

**PR #115 (check tool `projectos rbt backup-check`, and the two scope documents; Full tier; merged `5e729f35`; F71).**
- **First reads.** Both seats BLOCK. Three repair commits followed: `61c3a15f`, `1817264a` and `bf163b27`.
- **Later reads.** The second and third reads by one seat each found a MEDIUM defect introduced by the previous repair, in the overlapping-roots walk. Loop breaker applied. The root cause was that disclosures were recorded only on a folder's first visit. The design changed so that they are recorded on every visit, once each.
- **Closed.** PR115-R2-01, PR115-R2-02 and PR115-R3-01.
- **Final.** Both seats PASS at `bf163b27`. Full agent suite: 189 files, 7,068 passed, 2 skipped, 0 failed. 187 validators equal to main.

**PR #116 (carry-out executor `projectos inbox carry-out`; Full tier; merged `76cdcf74`; F71).**
- **First reads.** Both seats BLOCK (7 MEDIUM, 2 LOW). Repair `c2358fc5` (ten items).
- **Second reads.** Both seats BLOCK on one MEDIUM, PR116-B2-01 (folders made by the receipt publication were not settled when it throws), and PR116-B2-L1 (carry-out's identity git calls were not routed through the fixed git wrapper). Repair `7ce7b304`. Both now closed.
- **Final.** Both seats PASS. Checks on the branch with main merged in (`ec390853`): typecheck 0; build 0; full agent suite 191 files, 7,163 passed, 2 skipped, 13 failed, all 13 in five page and sidecar test files the pull request does not touch, in a 29 minute run on a machine short of memory; those five files run alone: 127 of 127 passed; 187 validators equal to main. Merged by the lead on that evidence; the first run's failures are recorded here, not hidden.

**PR #117 (review evidence: a write-once record of each review pass in the installation state folder, outside the checkout; never read back; `runner.ts` unchanged; Full tier; merged `624af18e`; F72).**
- **First reads.** One seat PASS WITH FOLLOW-UPS. The other raised REVEV-01 to REVEV-06. Repair `ccf1eb19` (seven items).
- **Second read.** One MEDIUM: a denial name was cut to length before the credential screen. Fixed in `186035a2`.
- **Final.** One seat PASS; the other PASS WITH FOLLOW-UPS, with three LOW items: REVEV-R2-01 (output-overflow diagnostics not collected), REVEV-R2-02 (cap test across dispatches) and REVEV-R2-03 (strengthen one test branch). All three are open.
- Full suite: 189 files, 7,015 passed, 1 skipped, 0 failed. 187 validators equal to main.

**Open follow-ups (not closed).**
- PR #115: `maxCheckouts` on a depth-cut folder has no test of its own. The check tool does not refuse a root that is the governed checkout; carry-out refuses such a report.
- PR #116: the claim lock is per card, not execution-wide. Both seats accepted this under the single-owner, non-concurrent execution model the pull request stated; the scope document does not itself rule on it, so it stays an open follow-up. A very large governed history has not been measured against the 120 s limit and the 64 MiB cap now on store reads.
- Both tools: both seats recommend shrinking defences that lie outside the pilot threat model.
- Run 20's five findings: the text is unrecoverable; only the ids and severity survive.
- 25 older Run 13 finding ids, in seven reviewer records, are not analysed.

## The plan change (PR #119, Card 159) and the first real backup check (Card 160) (31 December)

**Plan change, PR #119, merged `f153a560`.**
- Gemini, first read: BLOCK. Six items, among them: a finish record cited before it was on the branch; a grant on a whole folder beside wording that said no grant is issued; one plan file named for withdrawal where two carry the entry; two wrong statements about the plan machinery. All corrected. Second read: PASS.
- ChatGPT: PASS WITH FOLLOW-UPS, 0 HIGH, 0 MEDIUM, 5 LOW. PLAN158-01 parking described as already done; PLAN158-02 the standing proof grant described imprecisely; PLAN158-03 an accidental run could also make ordinary correction retries; PLAN158-04 parking is reversible by hand, not a withdrawal lock; PLAN158-05 the objective record was not in the change list. All five applied before the owner's card.
- Not taken up: ChatGPT's option of parking before activation. The reviewed order was kept and done as one owner operation with no run in between.
- Open: the entry is withdrawn when the next phase is defined (a plan-withdrawal record naming both plan files). Until then the phase shows as pending. Nothing in the command line checks for an owner card before a pending phase is started.

**First real backup check, Card 160. Counts only; the reports stay on the owner's machine.**
- B6-01 (HIGH for the purpose of plan step B6): the fixed limit of 200,000 folders stops the scan on this machine. One repository exceeds it alone, because every folder is walked, dependency folders included.
- B6-02 (HIGH for B6): a repository that uses the per-working-copy settings extension is recorded as not read (unsupported format; where the git folder also holds a per-working-copy settings file, the earlier layout check names it instead). The pass itself exits normally and is marked INCOMPLETE. Two of the six main repositories tried are of this kind, and most linked working copies on the machine belong to them.
- B6-03 (MEDIUM): a code folder whose `.git` is a pointer file is recorded as not read (146 of 174 code folders in the first pass). The tool does not follow the pointer, so this covers linked working copies and submodules alike; the 146 here were checked by hand to be linked working copies. A linked working copy's commits live in its main repository and are counted only when that main repository is read (see B6-02); its uncommitted files and any detached position are not counted. A submodule's commits do not live in the parent repository at all.
- B6-04 (LOW): one checkout was reported unreadable because git printed a warning about a file it could not open. The refusal is correct; the owner has no hint in the summary line about which kind of problem it is without opening the report.
- What held: every gap above was stated by the tool's own report, each incomplete result was marked INCOMPLETE, and nothing was copied or changed.
- Decision by the lead: no safety copy is made from an incomplete report. A scope change is proposed as F75.

## The two backup-check changes (F75, Card 161, PR #121 and PR #122) (31 December to 1 January)

**Contract, before any code.**
- Gemini on the first version: AGREE WITH CHANGES, 4 HIGH, 4 MEDIUM, 1 LOW. Taken up: the proposed ceiling of 20 million folders was above what the scan's in-memory table can hold, so the ceiling became 2 million; the lead's statement that the code refuses a card for any incomplete report was wrong (only a scan-limit stop blocks the card; holding back a safety copy from an incomplete report is the lead's decision, not a lock); the design for reading linked working copies had too many open points and was taken out of this contract.
- ChatGPT on the second version (slices 1 and 2 only): AGREE WITH CHANGES, 0 HIGH, 5 MEDIUM, 2 LOW (F75-D-01 to 07), all carried into the two briefs. It supported deferring slice 3 and added a caution the lead repeats in every report: a bundle made from a supported checkout is not proof that all local work on the machine is protected.
- Slice 3 design findings, recorded so the next contract starts from them: settings and links inside a working copy's own admin folder; absolute pointers in both directions; a trailing newline in the common-folder file; telling a `.git` file from a `.git` folder by file identity; a symbolic position outside the branch namespace; an empty selection; a report field naming a main repository that carry-out must not trust; the main repository must itself be read; the stash is shared; a governed checkout shares its git store with its main repository; counting the same commits twice.

**Slice 2, PR #121, merged `9d01d4f1`.**
- Gemini, first read: PASS WITH FOLLOW-UPS, 2 MEDIUM (carry-out tests missing and two weak assertions; stale or overstated lines in three documents), 2 LOW. All four repaired; confirmation read PASS WITH FOLLOW-UPS. It confirmed that no setting reaches git unchecked and that carry-out's live re-check holds.
- ChatGPT: PASS WITH FOLLOW-UPS, 0 HIGH, 0 MEDIUM, 4 LOW. PR121-01: among the second pass's refusals (includes, excludes or attributes files, extensions, format version, bare), which span three categories, the first refused line gives the reported category (now stated truthfully in the code comment and the structure document; behaviour unchanged). PR121-02: more tests wanted for main-settings failure precedence, duplicate settings and reports written before this change. PR121-03 and PR121-04: two document qualifications. Open, LOW.
- Checks: typecheck 0, build 0; writer's clause-deletion check 15 of 16 caught (the sixteenth is a redundant clause); full agent suite 190 of 191 files, 7,182 tests passed. The one failing file (sidecar tests) was a set-up gap in the lead's working folder, two sibling packages not built, and passed 10 of 10 after building them; all 187 validators the same as main.

**Slice 1, PR #122, merged `cc87ef95`.**
- Gemini, first read: BLOCK, 1 MEDIUM, 5 LOW. The MEDIUM came with a reproduction: a report that stopped because one of its lists was full could be edited to drop the limit's name, claim it was complete, and be accepted for a card and for carry-out. Repaired with a two-way rule shared by the report check and the card builder: a list at its limit and the limit's name must appear together. A report written before this change that sits exactly at the boundary with no name is refused on purpose.
- Gemini, second read: the blocker closed, but the repair had added a bound on the number of roots that refused the tool's own stopped report (a defect introduced by a repair). The lead narrowed it.
- ChatGPT: BLOCK, 1 MEDIUM, 4 LOW. The MEDIUM (F75A-03): the narrowed roots rule still refused a real report, one folder given twice where one identity lookup fails.
- Loop breaker (operating rule 7): two failed reviews on the same rule, so no third patch. The bound tying the number of roots to the folder limit was removed (the fixed ceiling of 1,000 roots stays). Kept: a report may not hold more code folders than its folder limit, because each is a folder the walk visited. Accepted residual, stated in the structure and finish documents: a report may name more roots than its folder limit. No security effect, since roots are not used by the card or by carry-out. Both seats then read the final head: PASS WITH FOLLOW-UPS.
- Open, LOW: PR122-02 (a report cannot prove that an older scan was complete); PR122-03 (inconsistent combinations of limit names are accepted by the report check but always refused for a card); PR122-04 (one more list-stop test); PR122-05 (three document qualifications); from Gemini, read the folder identity once instead of twice.
- Left out on purpose: a faster folder listing. It could not be shown to tell links and junctions apart exactly as the present code does. Memory use near the 2 million ceiling is not measured.
- Checks at the merged head: typecheck 0, build 0; full agent suite 191 of 191 files, 7,214 passed, 2 skipped, 0 failed; all 187 validators the same as main.

**Cost of disagreement, both pull requests together.** 5 repair commits (2 by the lead), 5 Gemini reads, 4 ChatGPT reads including the contract, 1 defect introduced by a repair, loop breaker used once.

**Found on the way, not part of either change.**
- The structure document's third line says the phase entry in `docs/projectos-finish-phases.json` carries the structure document's sha256 and an acceptance criterion 19. The entry names the document but carries no sha256 and no such criterion (the entry was reduced by the plan change, PR #119). LOW, closed by PR #125.
- The finish document's table headed as the allow-list, key by key, now holds 27 section-form rows, because the row for the per-working-copy settings extension was added to it in slice 2. The text above the table and the code both say 26 section-form keys and 11 subsection-form keys; the extension is not on the allow-list and is handled by a separate pass. The table heading or the row's placement needs correcting. LOW, closed by PR #125.
- After a restart of the owner's machine the development drive's start-up task failed and the drive was attached by hand. The lead's own set-up, open.

## The whole-folder check, the first safety copy and the plain copy (Cards 162a, 162b, 163) (1 January)

- The approved folder was read in 1,887 read-only passes (96 top-level folders and the 1,791 subfolders of the one folder that alone exceeds 2 million folders); none stopped by a limit.
- 1,479 code folders; 69 read; 1,410 not read (1,374 pointer-file `.git`, 31 unsupported layout, 2 setting not on the allowed list, 1 setting not classifiable, 1 partial clone, 1 unreadable).
- In the 69 read: 14 hold 379 commits on no remote; 45 hold 25,125 changed or untracked files.
- B6-05 (HIGH for plan step B6): the tool does not see a bare repository at all, because it finds code folders by their `.git` entry. Hand check by the lead: 593 of the pointer folders are working copies of 4 bare repositories; 605 belong to 22 main repositories that were read; 111 to 2 main repositories seen and not read; 64 stale; 1 not a pointer line.
- B6-06 (MEDIUM): one folder that exceeds the 2 million ceiling cannot be checked as one root; it must be split by hand. The tool gives no help with that.
- Card 162a: owner approved at the tool's own prompt; carry-out exit 0; 379 commits, 14 of 14 bundles written and checked, 0 failed, restore check passed, receipt written. First real use of the route from report to receipt.
- Card 163: the owner approved a plain file copy of the folder without dependency and build-output folders (named `node_modules`, `dist`, `.next`, `build`) to the private safety folder on another drive of the same machine. This is outside the tool. Its result is reported on issue #14 when it ends.
- Said plainly: the tool covers a small part of the machine; the plain copy is what covers uncommitted files, linked working copies and bare repositories.
- Closed by PR #125 (tests and documents only): PR121-02 and PR122-04 (three tests added; the test for reports carrying the earlier supported statement already existed), and the two document points recorded in the section above. One behaviour is pinned by a test and judged safe by the reviewer: repeated or contradictory `extensions.worktreeConfig` lines are accepted when each is a git boolean, because the per-working-copy settings file is read and checked whenever it is present, whatever that setting says.
- Card 163, result: 8,436,492 files, 269.8 GB copied; 1 file failed (a 17-byte lock file deleted by a running job). A count of the destination by the copy tool's own listing gives the same number of files. Hash sample of 3,000 files chosen at random: 2,985 identical, 15 created after the copy started, 0 different without explanation. No folder inside a git store was left out by the name exclusions. Restore proof: three code folders copied back and checked with git (same HEAD, branches and tags; integrity check clean; two show one tracked file missing, inside a folder with an excluded name).
- B6-07 (MEDIUM): one of the 4 bare repositories reports 4 missing objects in git's connectivity check, in the source and in the copy alike. The damage is in the original. Not repaired.
- Limits of both copies: same machine, another drive; a snapshot of 1 January; build output and dependency folders left out by the owner's choice.
- Found on the way (UI track): the phone sign-in as built is not usable by hand. The owner could not type the 43-character key and was signed in only after the key was shown as a QR code on the computer screen. Carried to UI-5b.
- Incident, 1 January: while sending a review request to the chat seat, text copied elsewhere on the machine was sent from the shared clipboard to a chat in a different account from the review seat. No password or secret key was in it. Cause: the lead used the shared clipboard while the machine was in use and did not confirm the signed-in account first. Changed practice: no clipboard for that seat while the machine is in use; the account is confirmed before anything is entered; a stale draft in the message box is a stop. Issue #14 comment `8283365744`.

## UI-5b: phone sign-in by Tailscale identity (owner option, read-only copy only)

The read-only copy takes `--tailnet-owner <login>` (with `--tailnet-name` only). A request on the tailnet name, with exactly one `Host` header and exactly one `Tailscale-User-Login` header equal to that login, skips the password check and is not counted toward the lockout. Everything else is as before. Runbook: `docs/ui-phone-sign-in.md`.

- **UI5B-R1.** The identity header can be forged by any process that can reach the loopback port on the owner's machine, including other local accounts. Accepted for the read-only page by owner Card 164a. Approve-from-phone must not rest on it.
- **UI4-RES-1, answered only for signed-in requests through the tailnet name.** With the option on, a request from a device signed in as the owner that arrives through the tailnet name skips the password path, so it cannot be locked out by wrong passwords. A third party can still lock out password users, and the password path keeps its lockout. The owner's own computer, when it opens the read-only copy by its loopback address, is a password user.

## UI-5c: hardening of the phone sign-in (follow-ups from the two reviews of PR #126)

One change, Full tier, inside the UI-5b design. No new way in, and no write added.

- **UI5B-1, closed.** An option written with an equals sign reached the refusal line as one flag name, so the line printed the login. A flag name is now printed back only when it is a plain name; any other is counted and never shown.
- **UI5B-2, closed for browsers.** Every response from the read-only copy carries `Cross-Origin-Resource-Policy: same-origin`. A signed-in request that the browser marks as made by another site (`Sec-Fetch-Site` anything other than `same-origin` or `none`) is refused with 403 before the page is built, unless it is a top-level navigation (`Sec-Fetch-Mode: navigate` and `Sec-Fetch-Dest: document`). A request with no `Sec-Fetch-Site` header is judged as before. The refusal does not read the password and is not counted by the lockout.
- **PR126-01, closed.** A login that already had the masked shape was printed whole at start-up. See PR128-01 for how it is shown now.
- **PR126-02, closed, and narrowed further than asked.** The login is made of visible ASCII characters only, without the comma. Letters outside ASCII are refused as well: the server reads a header one byte per character, so such a login could never match the header sent for it.
- **UI5B-3 and PR126-03, closed.** The runbook, this register and the code comments now say: spaces and tabs at the edges of the header value are removed by the web server and do not count; the lockout is skipped only for requests through the tailnet name; an accepted request goes on to steps 3 to 5; the masked form is the first character, three stars, the `@` and the domain.
- **UI5B-4 and PR126-05, closed.** The test whose title said 403 and asserted 401 is retitled, and the 403 case has its own test.
- **PR126-04 and the test gaps listed by the first review, closed.** Tests added for a reused connection, an absolute-form request target, Host variants, header-name variants, mixed duplicate values, the note refusal against a real checkout, refusal counting, and the option passing through the real argument reader.
- **UI5C-G1 (MEDIUM, first review of UI-5c), closed.** The refusal for stray words on the command line printed them, so a login written as `--tailnet-owner = <login>`, or after `-tailnet-owner` with one hyphen, was printed whole. Stray words are now counted and never shown.
- **PR128-01 (MEDIUM, second seat's review of UI-5c), closed.** The first correction of PR126-01 compared the masked form with the login for equality only, so a login with only one to three stars before the `@` was still shown whole inside a longer masked form. Whenever the masked form would contain the login, the start-up line now says "the owner login (not shown)" and shows no part of it.
- **PR128-02 to PR128-05 (LOW, second seat). PR128-02, 03 and 04 are closed by UI-5d, below; PR128-05 is open.** PR128-02: the wording on requests made by other sites is wider than the gate, which acts only on the identity path and only on the headers a browser sends; a comment says non-browser clients are judged as before, while the code looks only at headers. PR128-03: a comment assumes another machine on the tailnet is always the same site; and "the password also works" holds only for a request that is not refused on the identity path. PR128-04: no test asserts the new header on a 500 reply, none sends font request headers to a font route, and the reused-connection test does not wait for the whole declared body. PR128-05: the unknown-option line counts the flags the shared argument reader kept, not every token typed.
- **PR128-06 (LOW, second seat's confirmation read), closed in the follow-up.** The repair of PR128-01 dropped the assertions that the awkward logins are ones the option accepts. Restored for every valid shape in the list.
- **PR128-07 and UI5C-G5 (LOW), closed in the follow-up.** The runbook and a comment said "made of stars before the `@`"; exact is one to four stars (five or more keep the ordinary masked form, which is shorter than the login).
- **UI5C-G6 (LOW, first seat's confirmation read), open.** The mask helper, called directly with an empty string or a single character that occurs in the fixed words, would return words that contain it. No caller does this: the only caller passes a login the option has accepted, which always has an `@`.
- **Review record.** Merged `5dc5e4b3` (PR #128; issue #14 `8286771207`). First seat: BLOCK (UI5C-G1), then PASS, then PASS WITH FOLLOW-UPS on the second repair. Second seat: BLOCK (PR128-01), then PASS WITH FOLLOW-UPS. Loop breaker used once, as a design change: the mask rule is by construction, not shape by shape. The second seat read attached copies of the public files in a new chat, because its long review chat no longer loaded and the new one could not fetch links; it states it reviewed the attachments only. Cost: 2 repair commits, first seat 3 reads, second seat 2 reads.
- **UI-5d (Standard tier; two page sentences on the status page, wording, and tests).** Closes PR124-05 (the read-only copy no longer shows the terminal command for the stop; it says to stop everything at the computer; the ordinary page is unchanged), the two low points from the first seat on UI-5a (with no safety-copy card the second sentence under the backup line no longer speaks of "the card's recorded state"; the 24-hour count is tested to the millisecond: inclusive at exactly 24 hours), PR128-02 and PR128-03 (the runbook and the comments now say the other-site refusal is on the identity path only, goes only by the three Fetch Metadata headers on the request, does not tell kinds of client apart, that a browser may report another tailnet machine as the same site, and that a request refused on the identity path stays refused even with the right password), and PR128-04 (tests for the resource-policy header on a 500 reply the page's code writes, for font requests to a real font path with the headers a browser sends, and a reused-connection reader that waits for the whole declared body). PR128-05 and UI5C-G6 stay open.
- **UI5C-R1, recorded.** The other-site rule rests on headers a browser sets. A browser too old to send them is judged as before UI-5c, and a program that is not a browser can send anything (that is UI5B-R1, unchanged). A reply the web server writes itself, before the page's code sees the request (a request it cannot parse, headers that are too large, a request that timed out), does not carry the new header.

## The phone daily read and the phone sign-in: review record (PR #124, PR #126, Card 164b) (1 January)

- **PR #124 (UI-5a, task F76), merged `4eec0f07`.** Standard tier. Gemini: BLOCK (1 HIGH on the wording for an approval that has expired, 3 MEDIUM, 3 LOW), one repair, then BLOCK on the confirmation read because the repair had deleted two tests and one assertion, which were restored. ChatGPT: BLOCK (2 MEDIUM on wording, 3 LOW). Loop breaker used once, as a design change: the page states the card record only and says so (issue #14 `8284185458`). A sentence the lead wrote in that change was itself untrue (PR124-06, MEDIUM) and was replaced. Final reads by both seats: PASS WITH FOLLOW-UPS. Cost: 5 repair commits, Gemini 3 reads, ChatGPT 4 reads, 2 defects introduced by repairs. Three LOW points were left open at merge and closed by UI-5d: PR124-05 (the hint about engaging the stop control was shown on the phone copy, where it cannot be done); the phrase "the card's recorded state" was shown when there is no card; the test for the 24-hour boundary was one second wide. Open, LOW, found in the review of UI-5d (UI5D-G1): with a safety-copy card present and a page time that cannot be read, the line says the time could not be read and the sentence under it still speaks of the card's recorded state.
- **PR #126 (UI-5b, task F77), merged `b5904ddc`.** Full tier. Gemini: PASS WITH FOLLOW-UPS, 0 HIGH, 0 MEDIUM, 4 LOW. ChatGPT: PASS WITH FOLLOW-UPS, 0 HIGH, 0 MEDIUM, 5 LOW. No repair round. The 9 LOW findings:
  - UI5B-1: the `--tailnet-owner=value` form echoes the value in the refusal line.
  - UI5B-2: a cross-site request from a page the owner visits can make the status page do work, though it cannot read or change anything.
  - UI5B-3 and PR126-03: runbook, register and comment statements wider than the code.
  - UI5B-4 and PR126-05: a test whose title does not match its assertion.
  - PR126-01: a masked login can equal the real one for one shape of address.
  - PR126-02: the accepted login characters are wider than intended.
  - PR126-04: tests missing for a reused connection, absolute-form targets, Host variants, header-name variants and mixed duplicate values.
  These are task F78 (UI-5c; contract on issue #14 `8285476609`); how each was closed is in the UI-5c section above.
- **Live check after PR #126, from the owner's machine (issue #14 `8285407299`).** Through the private link with no password: 200. Note POST with the owner identity: 403. Direct request to the port with no key: 401. The owner login does not appear in the page. The owner has not yet confirmed it on the phone.
- **Card 164b carried out (issue #14 `8285407299`).** A scheduled task on the owner's machine starts the read-only page at the owner's log-in, with ordinary rights; its script and the two private values it needs are kept outside this repository. The development drive's start-up task, recorded above as failing after a restart, now retries for two minutes and falls back to a second attach method. Neither has been through a real restart yet, so both stay open until one has.

## PK-1: the phone key and a check that decides nothing (slice 1 of phone decisions; Card 165)

The contract is on issue #14 (`8290943187`); the owner's card is `8290900985`. The runbook is `docs/ui-phone-key.md`.

- **What was built.** A set-up command, `projectos ui enrol-phone`, that records a candidate passkey after the owner types, at the computer, the fingerprint the phone shows. A page on the read-only phone copy, behind the new option `--phone-key-file`, that asks the phone to sign a fresh challenge and says whether it verifies. Nothing in the slice decides, expires or changes a card, and a static test pins that no phone key file names an inbox store function.
- **PH-R1, open residual.** A signature shows that the key was used on a page at this address. It does not show what that page displayed, because the phone signs a challenge and not the screen. This slice gives the key no authority, so nothing rests on it yet. Any later slice that lets the key approve something must answer PH-R1 in its own contract.
- **PK1-R2, recorded.** The phone passcode also unlocks the key, and the key may sync to the owner's other Apple devices. Disclosed to the owner on Card 165 and accepted for this slice. The check page shows the backup flags the phone reports.
- **PK1-R3, recorded.** The terminal step of the set-up is not an anchor against a program running as the owner on the computer: such a program can start the set-up and type into a terminal. The sign-in residual UI5B-R1 is unchanged.
- **PK1-R4, recorded.** No attestation is read, so the computer does not learn the make of the phone or whether the key is held in hardware. The public key is the copy the browser hands over; that the phone holds the matching private key is shown by the signature the set-up requires straight after the key is made. The key written inside the phone's own data at creation is not compared with the browser's copy.
- **Recorded dissent (ChatGPT).** ChatGPT preferred a maintained library for the passkey checks over checks written here with the platform's own cryptography. The contract chose no new dependency for this slice. The dissent stands, and the question returns in the slice 2 contract.
- **Review round (PR #131): Gemini PASS WITH FOLLOW-UPS (PK1-G1 to G6), ChatGPT BLOCK (PR131-01 to 09; five MEDIUM, four LOW). One repair round; each is closed below.**
  - **PK1-G1 / PR131-01, closed.** The file path rule now has two parts. The spelling rule refuses a network or device spelling and treats a folder whose name only begins with two dots as inside the checkout. The location rule resolves the checkout and the file's folder on disk and refuses a path that leads into the checkout through a link or a junction. The set-up applies the location rule before it listens and again immediately before it writes; `ui serve` applies it before it reads.
  - **PR131-02, closed.** The fingerprint is typed with the terminal's echo off and nothing printed for a key. Enter, Backspace, Ctrl+C, the time limit and a closed keyboard are handled, and the terminal's mode is restored in each case.
  - **PR131-03, closed.** The ten-minute limit is looked at after the typing returns and immediately before the write, on a clock the computer's date and time does not move. At the limit or past it, nothing is written.
  - **PR131-04, closed.** The record is written to a temporary file beside it and then given its own name in one create-only step, so its path holds the complete record or nothing. Where the disk has no hard links the record is written directly, and a failure there is reported as "may be incomplete" and never as "nothing was saved".
  - **PR131-05 / PK1-G2, closed.** The id length stated inside the phone's data must be from 1 to 1023, and the id with at least one byte after it must be present, before the id is compared. The software key in the tests now writes a real ES256 key after the id.
  - **PR131-06, closed.** An accepted key creation drops every confirmation challenge that was waiting, so only the newest key can be confirmed. The comments on when a challenge is spent now say exactly what the code does: a malformed body spends nothing, a well-formed one spends its challenge before anything is verified.
  - **PR131-07 / PK1-G6, closed.** Tested: data that says it has extensions and carries none is refused; `crossOrigin` may be absent or `false`, and `null` or the text "false" are refused; a leading byte order mark is refused, which is stricter than the standard and is now documented as such; a phone POST with the Host as the name and `:443` is accepted. Extension data is signed over and not read, and the runbook says so. The unused problem word `encoding` is removed.
  - **PK1-G3, closed.** Exactly one Content-Type header is required, read from the raw headers, with a raw-socket test of two headers in each order.
  - **PK1-G4 / PR131-09, closed.** A record path that is not an ordinary file (a folder, a link, a device) is refused on read, and its size is looked at before it is read. Whether something is at the path is decided from the entry itself, so a link that points nowhere counts as something there.
  - **PK1-G5 / PR131-08, closed.** The runbook and the comments now claim only what is shown: a request satisfies the HTTP guard (a program that is not a browser can send the same headers); a client supplied a public key and proved it holds the matching private key; a key with no counter reports zero; the page policy allows same-origin scripts and the route table serves one script per page; a matching number shows the typed number is the candidate key's fingerprint, not which device made the key.
- **Confirmation reads of the repair (head `34aa73db`): Gemini PASS WITH FOLLOW-UPS (PK1-G7 MEDIUM on POSIX only, PK1-G8 and PK1-G9 LOW), ChatGPT BLOCK (PR131-10 to 12 MEDIUM, each reproduced; PR131-13 LOW; it kept PR131-01, 02, 04 open through them, and PR131-07, 08, 09 open as LOW). Two failed cycles at the second seat: the loop breaker was invoked (issue #14, comment 8293171470). What is said above under "closed" for PR131-01, 02 and 04 was the repair's claim; the lines below are what stands.**
  - **Root cause, recorded.** The contract made absolute promises on three surfaces that belong to the operating system (terminal echo, file publication, path resolution), and those surfaces were tested with stand-ins that cannot show echo timing or how a link is followed. The repair patched each finding where it was reported instead of removing the class. The signature checking passed both seats.
  - **PR131-10 / PK1-G7, design change.** A step up a folder (`..`) anywhere in the path is refused, by the spelling rule and by the location rule. The set-up resolves the folder once and then looks for a file at, checks, and writes to that one resolved location; immediately before the write it resolves again and refuses unless the answer is the same location. Tested with a real folder link followed by a step up, with a link to another outside folder, and with a link that is moved while the set-up is open.
  - **PR131-11 / PK1-G9, scope cut.** The direct write for a disk with no hard links is removed: on such a disk the set-up refuses and nothing is written at the record's path. Every result of the writer, success or failure, now says whether the temporary file was removed, and the command says "Nothing was saved" only when it was. Tested for a failed write, flush, close and link, and for a disk with no hard links, each with a temporary file that cannot be removed.
  - **PR131-12, design change.** The terminal's echo is turned off and the listeners are in place before the prompt is printed; when the echo cannot be turned off no prompt is shown. The order is pinned by a test. Run once on a real Windows console on the lead's machine with a made-up number: the number was read, the screen held only the prompt, and the terminal was out of raw mode afterwards. Not run on a POSIX pseudo-terminal by the lead.
  - **PR131-13 / PK1-G8, part closed, part open (LOW).** Closed: the terminal is put back in the mode it was in on entry; a line feed that follows a carriage return in a later chunk is not taken as the next answer; a screen that throws does not keep the answer back. Open: an escape sequence that arrives in parts, or behind other keys, is not pieced together and can put stray characters in the line (the number then does not match and is asked again); a key of more than one byte split across chunks; a failure to put the terminal's mode back is not reported; keys pressed before the prompt are outside the reader.
  - **PR131-07, open (LOW), for the slice that gives a key authority.** Extension data that is present is covered by the signature and is not parsed.
  - **PR131-09, open (LOW).** The record's size is looked at before it is read, and the read that follows is not itself bounded, so a file that grows between the two is read whole.
  - **PR131-08, narrowed.** The runbook no longer says a partial file is never read as a record (the direct write that could leave one is gone), and it says that keys pressed before the question are outside the hidden typing.
- **Reads after the loop breaker (head `29745c94`): ChatGPT PASS WITH FOLLOW-UPS, Gemini PASS WITH FOLLOW-UPS. Merged as `3710385e` (PR #131; issue #14 comment 8293944370).** The second seat reran its three reproductions against the new code, the typing one on a real POSIX pseudo-terminal, and closed PR131-10, 11 and 12, and with them PR131-01, 02 and 04.
  - **PR131-14 / PK1-G11, open (LOW).** The note that a hidden line ended on a carriage return is kept even when its line feed came in the same chunk, and a plain Enter on a real terminal sets it too. The next read on the same keyboard then passes over one leading line feed that it should have taken as an empty line, and waits. It cannot swallow a number, show one, or save a key.
  - **PK1-G10, open (LOW).** A path that ends in a separator or in a dot, and on Windows a path with no drive letter, is not refused by its spelling. Followed through: none leads into the checkout, and a drive-less path stays on one drive. The page fails closed on a trailing separator or dot. The set-up does not always: for a path that ends in a separator, names nothing yet, and has its parent folder there, it drops the separator and writes the record as a file of that name, so the page must then be given the path without the separator.
  - **PR130-01 and PR130-02 (UI-5d, second seat, LOW), recorded here because they were only on issue #14 (comment 8291015426).** PR130-01 is the same finding as UI5D-G1 and is open with it. PR130-02, open: the runbook of the phone sign-in says "another site" where the rule also refuses requests a browser marks same-site.
- **PK1-G12 and the last sentence of PR131-08, closed by a Light change.** The runbook no longer says the number can only have been read from the phone; it and two comments now say that the set-up first looks twice at the path as spelt before it has the resolved location; a test title and a stale comment about the removed direct write are corrected; one test case that did not reach what its comment said now does.
- **Left open.** (1) Between the last look at the file path and the write there is a moment in which a program running as the owner could change a folder; this is inside PK1-R3, and the same holds for the temporary file's name. (2) The file-link cases of the path and read tests need a Windows right the test account may not have; where it is missing those two cases are skipped and the folder-link cases still run. (3) The challenge table's two-minute life is measured on the wall clock; only the ten-minute set-up limit is on the monotonic clock.
- **Not verified without the real phone.** The software key used in the tests plays the phone. What a real iPhone sends (its flags, its counter, whether a second prompt needs a second tap) is the owner's acceptance test for this slice.

## UI-6a: the Costs section with real figures only (2 January)

The contract is the UI-6a note for the lead (standard tier). The section is in `docs/03_UI_Spec.md`, section 7.

- **What was built.** A `#costs` section after Status, and the sidebar's Costs item as an in-page link. Per project the page shows usage for: the AI calls in the newest seven day files, split Builder and Reviewer and subscription and metered, with no price on a subscription call. It also shows the project's gatekeeper ledger as recorded (entries, first and last entry, the recorded total in US dollars, the amount dated today in UTC) and the hard stops in `gatekeeper.json`. The tile "running cost today" shows this checkout's amount dated today only when its ledger was read whole.
- **UI6A-R1, open residual.** The section reads the ledger and `gatekeeper.json` as they are on disk. The gatekeeper reads the ledger from disk as well, but takes its limits and prices from the committed copy of `gatekeeper.json`, so an uncommitted edit of that file can show stops the gatekeeper does not enforce. The page says so beside the figures. A committed-only read needs a git read through the narrowed route, which is a later slice.
- **UI6A-R2, open residual.** The page cannot import the gatekeeper's readers (they sit beside the writers), so `src/ui/costs.ts` holds its own checks. The ledger check follows `readLedgerStrict` with one rule stricter (an amount must be a whole exact number). The configuration check is far narrower than `loadGatekeeperConfig`: the version and the three stops only. A test keeps the two file paths in step, not the checks.
- **UI6A-R3, recorded.** The status pill turns amber when a ledger or configuration is not read in full. This rule is the page's existing one, applied to the new reads; the contract did not name it.
- **UI6A-R4, recorded.** Three defensive branches of the bound-folder route (a project with no registry line, another tenant, a binding that names another project) cannot be reached through the gather, because the usage targets already drop them. They have no test. The costs reads' time allowance is not tested either.
- **UI6A-G1, HIGH, fixed.** An amount could be a fraction or past the exact range of a number, and the figure was printed through a fraction, so the page could show an infinite sign, an exponent or a rounded figure. Amounts are now safe integers, sums are checked, and figures are cut by whole-number division.
- **UI6A-G2, MEDIUM, fixed.** A `--status` project whose allowance ran out while its folder was being bound was reported as not bound. It now says the allowance reason.
- **UI6A-G3, MEDIUM, fixed in part.** Comments said "committed" and "the same strict checks" where the code read the disk and checked less; they now say what the code does. The hard stops were shown from a file the gatekeeper would refuse. A file that is not version 1.0.0 now shows no stops, a file that is not enabled says so, and a fixed sentence beside the figures says what the page did not check. The page still does not run the gatekeeper's full acceptance (UI6A-R2).
- **UI6A-G4, MEDIUM, fixed.** The AI part printed "Not read: not read:" when the usage section was not read. The usage reader's reason is now carried as it is, and a test uses the real usage reader.
- **UI6A-G5, LOW, fixed.** The allowance is checked after the look for each file and after each read, so a file looked for with a spent allowance is never reported as absent.
- **UI6A-G6, LOW, fixed.** A usage folder holding only names that are not day files no longer says "no usage files"; it says how many names were not read.
- **UI6A-G7, LOW, fixed.** The unbound-folder test now has a ledger in the folder, so its "no figure" line can fail. Tests were added for amounts past the exact range, the allowance on a `--status` project, a shared-name configuration, the allowance during a read, a repeated request id with another amount, and the tile on the phone copy.
- **UI6A-G8, LOW, open.** `rootOfProject` does not recheck the allowance after the real-folder look, so a slow look can say "not its own real checkout" instead of the allowance reason. No figure is shown either way.
- **ChatGPT's first read, recorded.** The second seat's first attempt returned no text (only the attachments had been sent). It read the repaired head `06faee7c` and returned BLOCK. That was the second failed cycle, so the loop breaker applied: root cause and decision were recorded on the coordination issue before any code.
- **Root cause of UI6A-G1, PR133-01, PR133-03 and PR133-04.** The page's sentences promised more than its checks established. "Exact or not shown" was a promise about the file's text, checked on a value the JSON reader had already rounded. The tests built their files with the same library, which cannot write the bad case.
- **PR133-01, HIGH, fixed by a design change.** An amount such as `9007199254740990.5` was rounded to a whole number by the JSON reader before the whole-number check. Each amount is now checked on its own characters in the file (`parseAmountsExact`), and no amount is shown when the runtime gives no characters. The tests use hand-written file text.
- **PR133-02, MEDIUM, bounded here, open for the shared reader.** The Costs readers refuse a text that comes back larger than the read limit. The shared reader in `src/ui/narrow.ts` still charges the allowance from the size seen before the read; it predates this slice and is the page's containment boundary, so a change to it is a Full-tier change. Recorded as a hardening follow-up.
- **PR133-03, LOW, fixed by wording.** The sentence is now "No usage day file is recorded for this project", which is true whatever other names the folder holds.
- **PR133-04, LOW, fixed by wording.** "Could not be confirmed as a plain file with one name" replaces the claim that the file is a link, a junction, not a file or shared.
- **PR133-05, LOW, fixed.** The order test now requires each section to be there, and the sample-figure test pins the exact figures per state.
- **PR133-06, LOW, fixed (Light follow-up).** The spec now says that a field written twice in one object follows last-one-wins, and that only the surviving one's characters are checked.
- **PR133-07, LOW, fixed (Light follow-up).** The sample-figure test also counts the dollar signs, so an invented one-digit figure fails it.
- **Reads after the loop breaker (head `ac9ef552`): Gemini PASS, ChatGPT PASS WITH FOLLOW-UPS. Merged as `1205feb8` (PR #133; issue #14 comment `8299972221`).** Full suite 198 of 198 files, 7,909 passed, 2 skipped; validator comparison against main unchanged.
- **Checks.** Mutation pass over the new rules: 62 named mutations, each removing one condition, each killed by a test (the first pass missed three, and each got a test). The full ui suite and the two import validators are recorded on the PR. After the loop breaker: 13 more named mutations over the new rules, each killed (a fourteenth is equivalent: the flag it guards never turns back); 133 tests in the costs file. After the repair: 17 more named mutations over the repair's rules, each killed (two were first caught only together, and each got its own test); 107 tests in the costs file.
