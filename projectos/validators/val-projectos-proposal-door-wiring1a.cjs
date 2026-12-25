"use strict";
/**
 * THE PROPOSAL DOOR IS CALLED BY THE LOOP - PROJECTOS-PROPOSAL-DOOR-WIRING1A (plan v1.38, Stage 3 carry-forward C).
 *
 * `openProposalDoor` had no caller, so a worker's `proposals` entry was ignored. This wires it into the loop. Each rule is pinned because every
 * way of undoing it reads reasonably in a diff:
 *
 *   DW-1  "the door can propose a skill"                 - the door hands `SkillStatePorts` to the one `proposeSkill` call, and the loop builds them
 *         from the checkout identity and the installation state directory, so the proposal is minted and can be reviewed
 *   DW-2  "any point in the attempt will do"             - ONE call, inside the attempt loop, after the post-checks store judgement and before the
 *         evidence is written
 *   DW-3  "an entry may be queued every attempt"         - one entry is one pending proposal pinned by hash; the same entry again is a duplicate, and what an entry acts on
 *         (the entry a replace names, the ledger record it cites) is part of what makes it the same
 *   DW-4  "the record can name its author"               - the caller is `{worker id, implementer, session}` from the kernel; nothing of it is read from the record
 *   DW-5  "git ignores the directory, so skip the guard" - nothing in the guard exempts `proposals/`; a worker write there is still refused
 *   DW-6  "exempt proposals from the guard"              - the baseline is re-taken after the door for exactly the files it made (a shaped
 *         `mem-` or `skl-` file under a proposals directory, and the directories above it); anything else keeps the old baseline
 *   DW-7  "ignore the stores"                            - `.gitignore` names the two proposals directories exactly, and nothing that holds an
 *         approved memory or a promoted skill
 *   DW-8  "the door is harmless anywhere"                - not on a refused worker, not on a dry run, not on a findings record the loop cannot read
 *   DW-9  "an honest compaction is a model summary"      - the deterministic kind exists, and is what a compaction with no drafter port is recorded under
 *   DW-10 "a second caller is the same door"             - `runner.ts` is the only caller, and imports no propose, approve or write entry point
 *   DW-11 "print what was asked"                         - the output lines carry codes, indexes, ids and hashes, never worker text or a door message
 *   DW-12 "the queue the owner reads is the worker's"    - the loop gives the door a budget: the stores are measured the way the digest measures them and an entry that
 *         would take them past 6 MiB (under the 8 MiB the digest refuses above), or would reach the digest's entry-count bound (the roots, every directory and every file, counting the
 *         file and the directories the entry creates), is refused with a code before anything is written, so a worker cannot lock every later run out
 *   DW-R  "it is built, so it runs"                      - registered in both runners, identical, immediately before the provider roles validator (which is itself immediately before the memory stores validator)
 *
 * Each rule has a NAMED MUTATION; `selfTest` applies it in memory and counts it killed only when THAT rule fires. Comments are stripped first
 * (a mutation that only changes a comment is not a mutation). Reads files; runs nothing and calls no provider.
 */
/*
 * What a pin here promises (contract 6, issue #14; residual C6-R1). A text pin catches an edit written in the source's own
 * style: the surrounding file's formatting and its direct-assignment form. Spelling variants that defeat a text pin
 * (unusual whitespace such as `break ;` or `a=b`, or an equivalent rewrite through a helper or alias) are NOT promised;
 * the test suite and the independent review of every governed change are what stand behind those. A conditional
 * assignment is in the promise. Follow-up F18 moves the single-assignment guarantees to a structural check.
 * Contract 7: the write counts of `checks` and `evidence` (DW-2) are token-level (lib/source-scan.cjs); a mutation may carry
 * `also` edits, each anchor checked against the pristine text like its main anchor.
 */

const fs = require("fs");
const path = require("path");
const { writesTo, executableIndexOf } = require("./lib/source-scan.cjs");

const ROOT = path.resolve(__dirname, "..", "..");
const RUNNER = "projectos/agent/src/loop/runner.ts";
const DOOR = "projectos/agent/src/memory/proposalDoor.ts";
const GUARD = "projectos/agent/src/context/contextStoreGuard.ts";
const STEP = "projectos/agent/src/context/proposalDoorStep.ts";
const BUDGET = "projectos/agent/src/context/proposalBudget.ts";
const DIGEST = "projectos/agent/src/memory/storeDigest.ts";
const MANAGER = "projectos/agent/src/context/contextManager.ts";
const PROVENANCE = "projectos/core/src/context/provenance.ts";
const GITIGNORE = ".gitignore";
const VA = "projectos/validators/validate-all.cjs";
const CR = "projectos/speed/cached-runner.cjs";
const SRC = "projectos/agent/src";
const THIS = "val-projectos-proposal-door-wiring1a";
const NEXT = "val-projectos-provider-roles1a";
const FIXED = [RUNNER, DOOR, GUARD, STEP, BUDGET, DIGEST, MANAGER, PROVENANCE, GITIGNORE, VA, CR];

const TESTS = {
  "projectos/agent/test/proposalDoorWiring.test.ts": [
    "records the mint when it is given state, and the proposal then reads as minted for this checkout",
    "records no mint without state, which is how the door behaved before it was wired",
    "a run mints the proposal in the installation state, outside the project tree",
    "writes the proposal after the checks ran and before the evidence record",
    "is not reached when check code wrote a store: nothing is proposed for a run the judgement stopped",
    "turns a memory entry and a skill entry of one record into one pending proposal each",
    "across correction attempts the same record stays one proposal and every attempt reaches the end of the loop",
    "says so on the second attempt: a duplicate, with the id and hash of the first",
    "records the worker the loop ran, the implementer role and this session, whatever the entry claims",
    "refuses a %s proposal the worker wrote itself, by the digest",
    "refuses it when git does show it, by the path rule",
    "the next attempt is not refused for the kernel\\'s own proposal (%s)",
    "a worker file placed beside the door\\'s file in the next attempt is still refused (%s)",
    "a worker file in a skills directory beside the door\\'s is refused too",
    "absorbs the file and its new parent directories, and then judges the next worker against that",
    "keeps the old baseline when something else changed beside the door\\'s file, so the next judgement refuses it",
    "refuses to absorb a change to a file that was already there, and a removal",
    "is never told to absorb %s",
    "keeps the old baseline when the baseline could not be taken, or git cannot say",
    "with nothing made, there is nothing to absorb and the baseline is the one it was",
    "holds exactly the two lines",
    "git status is clean after a real door on a real repository, and MEMORY.md and promoted skills still show",
    "the digest guard watches the ignored directories: a worker file there is refused on a real repository",
    "a worker that %s ends the run at WORKER_REFUSED and makes no proposal",
    "a dry run makes no proposal and writes nothing",
    "an unreadable findings record (%s) makes no proposal",
    "an absent findings record makes no proposal and no directory",
    "two replaces with the same new content but different targets are two proposals",
    "the same replace of the same target twice is still one proposal and a duplicate",
    "two adds with the same content and different ledger references are two proposals",
    "the lock-out this prevents: ten large proposals through the door with no budget leave a store the digest refuses, so every later run would be",
    "with the budget the first are accepted and the rest refused with a code, nothing is written for a refused one, and the guard still clears",
    "a refused entry does not stop an accepted one beside it from being absorbed, and the next attempt of the run is not refused by the guard",
    "applies to a memory entry too, and refuses when the stores cannot be measured",
    "measures what the digest measures: the size of every file under both store roots, and nothing outside them",
    "an entry that is already pending is a duplicate and costs the budget nothing",
    "counts the way the digest counts: both roots, every directory and every file, and the digest reads exactly that many",
    "refuses a memory entry with the stores %s",
    "counts the directories the entry would create: a proposals directory that is not there yet is one more entry",
    "with the proposals directory already there only the file is new, and a skill counts its own store roots",
    "what the door accepts at the edge still digests, and the guard clears it",
    "a run with the stores one entry under the bound refuses the entry, writes nothing, and the next attempt is not stopped by the guard",
    "is the deterministic kind when no drafter port exists, and the agent-model kind when one does",
    "the context manager applies the compaction it made itself under deterministic-selection, and the kernel accepts it",
    "records the agent-model kind for the same compaction when a drafter port wrote it",
    "makes no draft at all when everything fits, so no kind is recorded for a compaction that did not happen",
    "calls openProposalDoor from one file in src, and that file is the runner",
    "the runner imports the door and nothing that proposes, approves or promotes",
    "quotes none of the entry, accepted or refused, in the run output",
    "the line builder says nothing but a code, an index, a class, an id and a hash",
    "is bounded: a record with many refused entries prints a few lines and says how many more",
    "names the files the door made, and only for an accepted, new proposal",
  ],
  "projectos/core/test/context-hardening.test.ts": [
    "names a deterministic kind, so a compaction nothing generated is not recorded as a model summary",
    "knows exactly these kinds",
  ],
};

const PIN_TABLE = {
  // DW-1
  doorStateParam: "export function openProposalDoor(sys: System, root: string, caller: ProposalDoorCaller, findingsText: string | null, state?: SkillStatePorts,",
  skillStateParam: "function skillEntry(sys: System, root: string, caller: ProposalDoorCaller, one: FindingsSkillRequest, state?: SkillStatePorts,",
  skillStatePassed: "{ files: one.files }, state);",
  skillEntryState: "skillEntry(sys, root, caller, one, state",
  runnerState: "doorFindings.ok ? sys.readText(store.findingsPath(root, sessionId)) : null, doorState",
  checkoutPort: "checkout: contextPorts?.checkout ?? (() => checkoutIdentityOf(sys, root)),",
  stateDirPort: "stateDir: options.contextStateDir === undefined ? nodeInstallationStateDir() : options.contextStateDir,",
  doorStateConst: "const doorState = {",
  // DW-2 / DW-8
  afterChecks: "const storeAfterChecks = storeGuardNow();",
  validating: "options.onWorkState?.({\n      state: 'VALIDATING',",
  // `evidence` and `checks` are declared with `let` above the loop and ASSIGNED here (each occurs once: DW-2 checks it).
  // Each anchor starts at the line (the newline and the statement's own indentation), so `xevidence = ...` cannot match.
  evidenceWritten: "\n    evidence = withStoredContext(",
  loopStart: "let approvedGrantOnRetry = false;\n  for (;;) {",
  checksStart: "\n    checks = withPinnedValidators(",
  refusedBranch: "const refused: LoopStop = described.stop;",
  dryRun: "if (dryRun) {",
  doorSequence: "const door = afterProposalDoor(\n      sys,\n      root,\n      storeGuardFs,\n      storeGuardCurrent,\n      openProposalDoor(",
  readFindingsGate: "const doorFindings = store.readFindings(sys, root, sessionId);",
  // DW-3
  memoryDuplicate: "if (same !== undefined) return { ok: true, index: one.index, class: 'memory', id: same.id, proposalHash: same.proposalHash, state: 'pending', duplicate: true };",
  skillDuplicate: "if (same !== undefined) return { ok: true, index: one.index, class: 'skill', id: same.id, proposalHash: same.proposalHash, state: 'pending', duplicate: true };",
  skillWanted: "const wanted = filesKey(one.files);",
  sameTargetCall: "        sameTarget(held, request) &&\n",
  sameLedger: "if (held.ledgerRef !== (request.ledgerRef ?? null)) return false;",
  sameOldText: "return held.targetEntry !== null && normalizedEntryKey(held.targetEntry).includes(wantedOld);",
  sameNoOldText: "if (wantedOld === '') return held.targetEntry === null;",
  // DW-4
  caller: "{ author: resolution.worker.workerId, role: 'implementer', session: sessionId }",
  // DW-5
  changedPaths: "const changed = after.filter((path) => !already.has(path));",
  directRule: "const direct = checkNoDirectStoreWrites(changed);",
  digestRule: "const digest = checkStoreUnchanged(before.snapshot, snapshotMemoryStores(root, fs));",
  // DW-6
  current: "let storeGuardCurrent = storeGuardBaseline;",
  judgedAgainstCurrent: "storeGuardNow = () => endStoreGuard(sys, root, storeGuardFs, storeGuardCurrent);",
  retaken: "storeGuardCurrent = door.baseline;",
  doorFileShape: "const DOOR_FILE = /^\\.projectops\\/(?:memory|skills)\\/proposals\\/(?:mem|skl)-[0-9a-f]{24}\\.json$/;",
  rebaseEveryShaped: "if (!made.every((path) => DOOR_FILE.test(path))) return kept;",
  rebaseAllowed: "const allowed = new Set(made.flatMap((path) => [...withParents(path), path]));",
  rebaseAddedOnly: "if (was.has(path) || !allowed.has(path)) return kept;",
  rebaseRemoved: "for (const path of was.keys()) if (!is.has(path)) return kept;",
  rebaseDirty: "const dirty = [...before.dirty, ...now.dirty.filter((path) => allowed.has(path) && !known.has(path))];",
  rebaseBlind: "if (!before.snapshot.ok || !now.snapshot.ok || before.dirty === null || now.dirty === null) return kept;",
  stepMade: "entry.ok && !entry.duplicate ?",
  stepRebase: "const rebased = rebaseStoreGuard(sys, root, fs, baseline, made);",
  stepBaseline: "return { lines: [...lines, ...note], baseline: rebased.baseline };",
  // DW-7
  memoryLine: ".projectops/memory/proposals/",
  skillLine: ".projectops/skills/proposals/",
  // DW-9
  kinds: "export const SUMMARISER_KINDS = ['summary-model', 'agent-model', 'deterministic-selection'] as const;",
  kindOf: "return drafter === undefined ? DETERMINISTIC_SUMMARISER : DRAFTED_SUMMARISER;",
  kindUsed: "summarisedBy: summariserKindOf(ports.drafter)",
  deterministicConst: "const DETERMINISTIC_SUMMARISER = 'deterministic-selection';",
  // DW-12
  doorBudgetType: "export type ProposalBudget = (entry: FindingsMemoryRequest | FindingsSkillRequest) => boolean;",
  doorBudgetCode: "code: 'PROPOSAL_DOOR_BUDGET',",
  doorMemoryCall: "memoryEntry(sys, root, caller, one, budget)",
  doorSkillCall: "skillEntry(sys, root, caller, one, state, budget))",
  askMemory: "  if (budget !== undefined && !budget(one)) return overBudget(one.index, 'memory');\n",
  askSkill: "  if (budget !== undefined && !budget(one)) return overBudget(one.index, 'skill');\n",
  runnerBudget: ", doorState, proposalBudgetOf(storeGuardFs, root)),",
  runnerBudgetImport: "import { proposalBudgetOf } from '../context/proposalBudget.js';",
  budgetFits: "return used.bytes + entryBytesBound(entry) <= PROPOSALS_BUDGET_BYTES;",
  budgetNullRefusal: "if (used === null) return false;",
  budgetOverhead: "+ PROPOSAL_FILE_OVERHEAD_BYTES;",
  budgetEstimate: "Buffer.byteLength(JSON.stringify(own, null, 2), 'utf8')",
  budgetRoots: "const STORE_ROOTS: readonly string[] = ['.projectops/memory', '.projectops/skills'];",
  budgetLink: "if (stat === null || stat.kind === 'link') return false;",
  budgetAgain: "return (entry) => {\n    const used = storeUsageNow(fs, root);",
  budgetUnmeasurable: "if (parent.kind !== 'directory') return null;",
  budgetCountCheck: "if (used.entries + newEntriesFor(fs, root, entry) >= MAX_STORE_DIGEST_FILES) return false;",
  budgetRootsCounted: "tally.entries += 1;\n    if (!addBytesUnder(fs, root, store, 1, tally)) return null;",
  budgetWalkCount: "tally.entries += 1;\n    if (tally.entries > MAX_STORE_DIGEST_FILES) return false;",
  budgetDepth: "if (depth > MAX_STORE_DIGEST_DEPTH) return false;",
  budgetNewStore: "const store = entry.class === 'skill' ? '.projectops/skills' : '.projectops/memory';",
  budgetNewDirs: "const missing = [store, `${store}/proposals`].filter((directory) => fs.stat(`${root}/${directory}`) === null).length;",
  budgetNewFile: "return 1 + missing;",
  budgetImport: "import { MAX_STORE_DIGEST_DEPTH, MAX_STORE_DIGEST_FILES } from '../memory/storeDigest.js';",
  doorBudgetText: "Proposals that were already decided stay on disk and still count, and nothing removes them, so room comes back only when files are deleted by hand.",
  // DW-10
  runnerImport: "import { openProposalDoor } from '../memory/proposalDoor.js';",
  // DW-11
  refusedLine: "REFUSED (${entry.code})`;",
  boundedLines: "const shown = outcome.entries.slice(0, MAX_DOOR_LINES).map(lineOf);",
  runnerLines: "lines.push(...door.lines);",
};

// V6: every PIN a check consumes must be a defined, non-empty pin, on EVERY access path (`has`, `includes`, `indexOf`,
// `split`, `search`, a mutation table, a template), not only through `has`. A missing entry fails loudly here.
const PIN = new Proxy(PIN_TABLE, {
  get(table, name) {
    if (typeof name !== "string") return undefined;
    const value = table[name];
    if (typeof value !== "string" || value === "") {
      throw new Error(`DW-0: PIN.${name} is missing or empty; a pin a check consumes must be a non-empty string`);
    }
    return value;
  },
});

const PROPOSE_NAMES = /\b(?:proposeMemoryWrite|proposeSkill|importSkill|approveMemoryProposal|rejectMemoryProposal|reviewAndPromoteSkill|rejectSkillProposal|writeMemoryEntries|writeMemoryProvenance|applyMemoryProposal)\b/;
const DOOR_CALL = /(?<![.\w])openProposalDoor\(/g;

// The statement after which the attempt's extra writes are inserted (each occurs once in the runner).
const CHECKS_STATEMENT = "    const established: { readonly digest: string; readonly pathCount: number; readonly attempt: number } | null = checkedWork;";
const EVIDENCE_WRITE = "    store.writeEvidence(sys, root, evidence);";
// The ordinary `checks` write, as one statement (four lines), for the move mutation.
const CHECKS_WRITE_BLOCK = "    checks = withPinnedValidators(sys, root, String(brief.repository.head), (pin) => [\n" +
  "      ...runChecks(sys, root, requiredChecks(sys, root, brief, suites.checks, pin)),\n" +
  "      ...runPhaseCopyChecks(sys, root, phaseCopyChecks(sys, root, brief.phase.requiredValidators, writeGrant.paths)),\n" +
  "    ]);\n";

// The object the site-moved mutations write through: declared just above the loop, where `let approvedGrantOnRetry` is (once in runner.ts).
const SINK_EDIT = ["  let approvedGrantOnRetry = false;\n", "  const sink: { checks: unknown; evidence: unknown } = { checks: null, evidence: null };\n  let approvedGrantOnRetry = false;\n"];

const MUTATIONS = [
  // DW-1
  { name: "the-door-drops-the-state", rule: "DW-1", rel: DOOR, from: PIN.skillStatePassed, to: "{ files: one.files });" },
  { name: "the-door-forgets-to-pass-state-on", rule: "DW-1", rel: DOOR, from: PIN.skillEntryState, to: "skillEntry(sys, root, caller, one))" },
  { name: "the-runner-passes-no-state", rule: "DW-1", rel: RUNNER, from: PIN.runnerState, to: "doorFindings.ok ? sys.readText(store.findingsPath(root, sessionId)) : null, undefined" },
  { name: "the-state-names-no-checkout", rule: "DW-1", rel: RUNNER, from: PIN.checkoutPort, to: "checkout: () => null," },
  { name: "the-state-names-no-state-directory", rule: "DW-1", rel: RUNNER, from: PIN.stateDirPort, to: "stateDir: null," },
  // DW-2
  { name: "the-door-runs-before-the-checks", rule: "DW-2", rel: RUNNER, from: PIN.checksStart, to: "\n    const doorEarly = openProposalDoor(sys, root, { author: resolution.worker.workerId, role: 'implementer', session: sessionId }, null);" + PIN.checksStart },
  { name: "evidence-assignment-renamed", rule: "DW-2", rel: RUNNER, from: "    evidence = withStoredContext(", to: "    xevidence = withStoredContext(" },
  { name: "checks-assignment-renamed", rule: "DW-2", rel: RUNNER, from: "    checks = withPinnedValidators(", to: "    xchecks = withPinnedValidators(" },
  { name: "conditional-duplicate-evidence-assignment", rule: "DW-2", rel: RUNNER, from: "    store.writeEvidence(sys, root, evidence);", to: "    if (contextRun !== null) evidence = withStoredContext(evidence, null);\n    store.writeEvidence(sys, root, evidence);" },
  { name: "conditional-duplicate-checks-assignment", rule: "DW-2", rel: RUNNER, from: "    const established: { readonly digest: string; readonly pathCount: number; readonly attempt: number } | null = checkedWork;", to: "    if (reviewOnly === null) checks = withPinnedValidators(sys, root, String(brief.repository.head), (pin) => []);\n    const established: { readonly digest: string; readonly pathCount: number; readonly attempt: number } | null = checkedWork;" },
  { name: "duplicate-evidence-assignment", rule: "DW-2", rel: RUNNER, from: "    store.writeEvidence(sys, root, evidence);", to: "    evidence = withStoredContext(evidence, null);\n    store.writeEvidence(sys, root, evidence);" },
  { name: "duplicate-checks-assignment", rule: "DW-2", rel: RUNNER, from: "    const established: { readonly digest: string; readonly pathCount: number; readonly attempt: number } | null = checkedWork;", to: "    checks = withPinnedValidators(sys, root, String(brief.repository.head), (pin) => []);\n    const established: { readonly digest: string; readonly pathCount: number; readonly attempt: number } | null = checkedWork;" },
  { name: "the-door-runs-after-the-evidence", rule: "DW-2", rel: RUNNER, from: "const findings = store.parseFindingsText(recordSnapshot.findingsText, store.findingsPath(root, sessionId));\n    if (!findings.ok) {", to: "const doorLate = openProposalDoor(sys, root, { author: resolution.worker.workerId, role: 'implementer', session: sessionId }, null);\n    const findings = store.parseFindingsText(recordSnapshot.findingsText, store.findingsPath(root, sessionId));\n    if (!findings.ok) {" },
  { name: "the-door-is-called-twice-an-attempt", rule: "DW-2", rel: RUNNER, from: "    storeGuardCurrent = door.baseline;\n", to: "    storeGuardCurrent = door.baseline;\n    void openProposalDoor(sys, root, { author: resolution.worker.workerId, role: 'implementer', session: sessionId }, null);\n" },
  // Contract 7: extra writes to `checks` and `evidence` in every token form, inserted where the attempt's own statements run, so
  // the door count, the ordering and the right-hand-side anchors are unchanged and only the write count changes. Each one
  // changes what the attempt records (the checks it judges, or the evidence it writes), so each is a behaviour change.
  { name: "checks-assignment-unspaced", rule: "DW-2", rel: RUNNER, from: CHECKS_STATEMENT, to: "    checks=[];\n" + CHECKS_STATEMENT },
  { name: "checks-assignment-logical", rule: "DW-2", rel: RUNNER, from: CHECKS_STATEMENT, to: "    checks &&= [];\n" + CHECKS_STATEMENT },
  // Contract 7 fix batch: forms the first scanner missed (a parenthesised target, a prefix update after a control head).
  { name: "checks-assignment-parenthesised-logical", rule: "DW-2", rel: RUNNER, from: CHECKS_STATEMENT, to: "    (checks) &&= [];\n" + CHECKS_STATEMENT },
  { name: "evidence-assignment-parenthesised-logical", rule: "DW-2", rel: RUNNER, from: EVIDENCE_WRITE, to: "    (evidence) &&= null as unknown as ExecutionEvidence;\n" + EVIDENCE_WRITE },
  { name: "checks-assignment-destructured", rule: "DW-2", rel: RUNNER, from: CHECKS_STATEMENT, to: "    [checks] = [[]];\n" + CHECKS_STATEMENT },
  { name: "evidence-assignment-unspaced", rule: "DW-2", rel: RUNNER, from: EVIDENCE_WRITE, to: "    evidence=null as unknown as ExecutionEvidence;\n" + EVIDENCE_WRITE },
  { name: "evidence-assignment-logical", rule: "DW-2", rel: RUNNER, from: EVIDENCE_WRITE, to: "    evidence &&= null as unknown as ExecutionEvidence;\n" + EVIDENCE_WRITE },
  { name: "evidence-assignment-destructured", rule: "DW-2", rel: RUNNER, from: EVIDENCE_WRITE, to: "    [evidence] = [null as unknown as ExecutionEvidence];\n" + EVIDENCE_WRITE },
  // A TRUE MOVE (contract 7): the ordinary checks write is cut from before the post-checks judgement and pasted after it. The
  // checks are then read (`for (const c of checks)`) before they are written: a use before assignment, a run-time error on every
  // attempt. The move is an ordering change, so the ordering pin is what fires.
  { name: "checks-written-after-the-judgement", rule: "DW-2", rel: RUNNER, from: CHECKS_WRITE_BLOCK, to: "",
    also: [["const storeAfterChecks = storeGuardNow();\n", "const storeAfterChecks = storeGuardNow();\n" + CHECKS_WRITE_BLOCK]] },
  // Contract 7 (F8): site-moved mutations. Each expected write site loses its text while the write COUNT stays at two. The review-only
  // sites are replaced by their right-hand side (a plain write of another value); the ordinary sites become a member write through
  // `sink` plus a compensating plain write (the CM-9 model), with `sink` declared by the `also` edit. Each changes what the attempt records.
  { name: "checks-review-only-site-moved", rule: "DW-2", rel: RUNNER, from: "checks = reviewOnlyOn.checks;", to: "checks = [];" },
  { name: "evidence-review-only-site-moved", rule: "DW-2", rel: RUNNER, from: "evidence = reviewOnlyOn.evidence;", to: "evidence = null as unknown as ExecutionEvidence;" },
  { name: "checks-ordinary-site-moved", rule: "DW-2", rel: RUNNER, from: "    checks = withPinnedValidators(", to: "    checks = [];\n    sink.checks = withPinnedValidators(", also: [SINK_EDIT] },
  { name: "evidence-ordinary-site-moved", rule: "DW-2", rel: RUNNER, from: "    evidence = withStoredContext(", to: "    evidence = null as unknown as ExecutionEvidence;\n    sink.evidence = withStoredContext(", also: [SINK_EDIT] },
  // Contract 7 (C7-04): the store judgement moved above the checks. In the first, the judgement is spelled with a space, so it is no
  // longer the pinned text, and the original is replaced by a string holding the same words (a string is not code). In the second it
  // is spelled as the pin spells it. Either way the judgement now precedes the checks it judges: a behaviour change.
  { name: "store-judgement-decoy-before-checks", rule: "DW-2", rel: RUNNER, from: "    checks = withPinnedValidators(", to: "    const storeAfterChecks = storeGuardNow( );\n    checks = withPinnedValidators(", also: [["    const storeAfterChecks = storeGuardNow();\n", "    void 'const storeAfterChecks = storeGuardNow();';\n"]] },
  { name: "store-judgement-moved-before-checks", rule: "DW-2", rel: RUNNER, from: "    checks = withPinnedValidators(", to: "    const storeAfterChecks = storeGuardNow();\n    checks = withPinnedValidators(", also: [["    const storeAfterChecks = storeGuardNow();\n", ""]] },
  // The VALIDATING report moved above the door call: the report precedes the proposal door it describes, so the ordering test refuses it.
  { name: "validating-report-before-the-door", rule: "DW-2", rel: RUNNER, from: "    const door = afterProposalDoor(", to: "    options.onWorkState?.({\n      state: 'VALIDATING',\n      phaseId,\n      sessionId,\n      attempt: attempts + 1,\n      lastCompletedStep: `checks ran for attempt ${attempts + 1}`,\n    });\n" + "    const door = afterProposalDoor(", also: [["    options.onWorkState?.({\n      state: 'VALIDATING',\n      phaseId,\n      sessionId,\n      attempt: attempts + 1,\n      lastCompletedStep: `checks ran for attempt ${attempts + 1}`,\n    });\n", ""]] },
  // The door block moved above the store judgement: the door would judge and propose before the judgement that refuses a run it must not propose for.
  { name: "the-door-runs-before-the-judgement", rule: "DW-2", rel: RUNNER, from: "    const door = afterProposalDoor(\n      sys,\n      root,\n      storeGuardFs,\n      storeGuardCurrent,\n      openProposalDoor(sys, root, { author: resolution.worker.workerId, role: 'implementer', session: sessionId }, doorFindings.ok ? sys.readText(store.findingsPath(root, sessionId)) : null, doorState, proposalBudgetOf(storeGuardFs, root)),\n    );\n    storeGuardCurrent = door.baseline;\n    lines.push(...door.lines);\n", to: "", also: [["    const storeAfterChecks = storeGuardNow();\n", "    const door = afterProposalDoor(\n      sys,\n      root,\n      storeGuardFs,\n      storeGuardCurrent,\n      openProposalDoor(sys, root, { author: resolution.worker.workerId, role: 'implementer', session: sessionId }, doorFindings.ok ? sys.readText(store.findingsPath(root, sessionId)) : null, doorState, proposalBudgetOf(storeGuardFs, root)),\n    );\n    storeGuardCurrent = door.baseline;\n    lines.push(...door.lines);\n" + "    const storeAfterChecks = storeGuardNow();\n"]] },
  // The door block and the VALIDATING report both moved after the evidence record: the door runs after the evidence is written, and the report follows it.
  { name: "the-door-runs-after-the-evidence-write", rule: "DW-2", rel: RUNNER, from: "    const door = afterProposalDoor(\n      sys,\n      root,\n      storeGuardFs,\n      storeGuardCurrent,\n      openProposalDoor(sys, root, { author: resolution.worker.workerId, role: 'implementer', session: sessionId }, doorFindings.ok ? sys.readText(store.findingsPath(root, sessionId)) : null, doorState, proposalBudgetOf(storeGuardFs, root)),\n    );\n    storeGuardCurrent = door.baseline;\n    lines.push(...door.lines);\n", to: "", also: [["    options.onWorkState?.({\n      state: 'VALIDATING',\n      phaseId,\n      sessionId,\n      attempt: attempts + 1,\n      lastCompletedStep: `checks ran for attempt ${attempts + 1}`,\n    });\n", ""], ["    store.writeEvidence(sys, root, evidence);\n", "    store.writeEvidence(sys, root, evidence);\n" + "    const door = afterProposalDoor(\n      sys,\n      root,\n      storeGuardFs,\n      storeGuardCurrent,\n      openProposalDoor(sys, root, { author: resolution.worker.workerId, role: 'implementer', session: sessionId }, doorFindings.ok ? sys.readText(store.findingsPath(root, sessionId)) : null, doorState, proposalBudgetOf(storeGuardFs, root)),\n    );\n    storeGuardCurrent = door.baseline;\n    lines.push(...door.lines);\n" + "    options.onWorkState?.({\n      state: 'VALIDATING',\n      phaseId,\n      sessionId,\n      attempt: attempts + 1,\n      lastCompletedStep: `checks ran for attempt ${attempts + 1}`,\n    });\n"]] },
  // DW-3
  { name: "the-memory-duplicate-is-queued-again", rule: "DW-3", rel: DOOR, from: PIN.memoryDuplicate, to: "if (false) return { ok: true, index: one.index, class: 'memory', id: 'x', proposalHash: 'x', state: 'pending', duplicate: true };" },
  { name: "the-skill-duplicate-is-queued-again", rule: "DW-3", rel: DOOR, from: PIN.skillDuplicate, to: "if (false) return { ok: true, index: one.index, class: 'skill', id: 'x', proposalHash: 'x', state: 'pending', duplicate: true };" },
  { name: "the-skill-entry-is-not-compared-by-its-files", rule: "DW-3", rel: DOOR, from: PIN.skillWanted, to: "const wanted = '';" },
  { name: "the-memory-duplicate-ignores-the-target", rule: "DW-3", rel: DOOR, from: PIN.sameTargetCall, to: "" },
  { name: "the-duplicate-ignores-the-ledger-reference", rule: "DW-3", rel: DOOR, from: PIN.sameLedger, to: "" },
  { name: "the-duplicate-ignores-which-entry-is-replaced", rule: "DW-3", rel: DOOR, from: PIN.sameOldText, to: "return true;" },
  { name: "an-add-is-a-duplicate-of-a-replace", rule: "DW-3", rel: DOOR, from: PIN.sameNoOldText, to: "if (wantedOld === '') return true;" },
  // DW-4
  { name: "the-caller-is-the-owner", rule: "DW-4", rel: RUNNER, from: PIN.caller, to: "{ author: resolution.worker.workerId, role: 'owner', session: sessionId }" },
  { name: "the-author-comes-from-the-record", rule: "DW-4", rel: RUNNER, from: PIN.caller, to: "{ author: doorFindings.ok ? String((doorFindings.value as unknown as { author?: string }).author) : 'x', role: 'implementer', session: sessionId }" },
  { name: "the-session-is-not-this-one", rule: "DW-4", rel: RUNNER, from: PIN.caller, to: "{ author: resolution.worker.workerId, role: 'implementer', session: 'anything' }" },
  // DW-5
  { name: "proposals-are-exempt-from-the-path-rule", rule: "DW-5", rel: GUARD, from: PIN.changedPaths, to: "const changed = after.filter((path) => !already.has(path) && !path.includes('/proposals/'));" },
  { name: "the-digest-skips-proposals", rule: "DW-5", rel: GUARD, from: PIN.digestRule, to: "const digest = checkStoreUnchanged(before.snapshot, snapshotMemoryStores(root, fs));\n  if (digest.ok === false && digest.code === 'MEMORY_STORE_CHANGED' && (digest.added ?? []).every((p) => p.includes('/proposals/'))) return { ok: true };" },
  { name: "the-direct-write-rule-is-dropped", rule: "DW-5", rel: GUARD, from: PIN.directRule, to: "const direct = { ok: true } as ReturnType<typeof checkNoDirectStoreWrites>;" },
  // DW-6
  { name: "the-baseline-is-not-retaken", rule: "DW-6", rel: RUNNER, from: PIN.retaken, to: "storeGuardCurrent = storeGuardCurrent;" },
  { name: "the-judgement-uses-the-first-baseline", rule: "DW-6", rel: RUNNER, from: PIN.judgedAgainstCurrent, to: "storeGuardNow = () => endStoreGuard(sys, root, storeGuardFs, storeGuardBaseline);" },
  { name: "the-rebase-absorbs-a-worker-file-beside-the-door", rule: "DW-6", rel: GUARD, from: PIN.rebaseAddedOnly, to: "if (was.has(path)) return kept;" },
  { name: "the-rebase-absorbs-a-changed-file", rule: "DW-6", rel: GUARD, from: PIN.rebaseAddedOnly, to: "if (!allowed.has(path)) return kept;" },
  { name: "the-rebase-ignores-a-removal", rule: "DW-6", rel: GUARD, from: PIN.rebaseRemoved, to: "" },
  { name: "the-rebase-takes-any-path-it-is-told", rule: "DW-6", rel: GUARD, from: PIN.rebaseEveryShaped, to: "" },
  { name: "the-door-file-is-any-store-path", rule: "DW-6", rel: GUARD, from: PIN.doorFileShape, to: "const DOOR_FILE = /^\\.projectops\\/(?:memory|skills)\\/.+$/;" },
  { name: "the-dirty-list-takes-everything", rule: "DW-6", rel: GUARD, from: PIN.rebaseDirty, to: "const dirty = now.dirty;" },
  { name: "the-rebase-allows-every-new-path", rule: "DW-6", rel: GUARD, from: PIN.rebaseAllowed, to: "const allowed = { has: () => true };" },
  { name: "the-rebase-takes-a-baseline-it-could-not-take", rule: "DW-6", rel: GUARD, from: PIN.rebaseBlind, to: "if (before.dirty === null || now.dirty === null) return kept;" },
  { name: "a-duplicate-counts-as-made", rule: "DW-6", rel: STEP, from: PIN.stepMade, to: "entry.ok ?" },
  { name: "the-step-keeps-the-old-baseline", rule: "DW-6", rel: STEP, from: PIN.stepBaseline, to: "return { lines: [...lines, ...note], baseline };" },
  { name: "the-step-does-not-rebase", rule: "DW-6", rel: STEP, from: PIN.stepRebase, to: "const rebased = { baseline, absorbed: true };" },
  // DW-7
  { name: "the-memory-proposals-are-not-ignored", rule: "DW-7", rel: GITIGNORE, from: PIN.memoryLine + "\n", to: "" },
  { name: "the-skill-proposals-are-not-ignored", rule: "DW-7", rel: GITIGNORE, from: PIN.skillLine + "\n", to: "" },
  { name: "the-whole-memory-store-is-ignored", rule: "DW-7", rel: GITIGNORE, from: PIN.memoryLine + "\n", to: ".projectops/memory/\n" },
  { name: "promoted-skills-are-ignored", rule: "DW-7", rel: GITIGNORE, from: PIN.skillLine + "\n", to: PIN.skillLine + "\n.projectops/skills/promoted/\n" },
  { name: "the-skill-line-names-the-wrong-directory", rule: "DW-7", rel: GITIGNORE, from: PIN.skillLine + "\n", to: ".projectops/skills/proposal/\n" },
  { name: "the-approved-memory-file-is-ignored", rule: "DW-7", rel: GITIGNORE, from: PIN.memoryLine + "\n", to: PIN.memoryLine + "\n.projectops/memory/MEMORY.md\n" },
  // DW-8
  { name: "the-door-reads-an-unreadable-record", rule: "DW-8", rel: RUNNER, from: PIN.runnerState, to: "sys.readText(store.findingsPath(root, sessionId)), doorState" },
  { name: "the-door-runs-for-a-refused-worker", rule: "DW-8", rel: RUNNER, from: PIN.refusedBranch, to: PIN.refusedBranch + "\n      void openProposalDoor(sys, root, { author: resolution.worker.workerId, role: 'implementer', session: sessionId }, null);" },
  { name: "the-door-runs-in-a-dry-run", rule: "DW-8", rel: RUNNER, from: PIN.dryRun, to: "void openProposalDoor(sys, root, { author: 'dry', role: 'implementer', session: sessionId }, null);\n  " + PIN.dryRun },
  { name: "the-findings-are-not-read-before-the-door", rule: "DW-8", rel: RUNNER, from: PIN.readFindingsGate, to: "const doorFindings = { ok: true } as ReturnType<typeof store.readFindings>;" },
  // DW-9
  { name: "the-deterministic-kind-is-not-known", rule: "DW-9", rel: PROVENANCE, from: PIN.kinds, to: "export const SUMMARISER_KINDS = ['summary-model', 'agent-model'] as const;" },
  { name: "a-deterministic-run-is-recorded-as-a-model", rule: "DW-9", rel: MANAGER, from: PIN.kindOf, to: "return DRAFTED_SUMMARISER;" },
  { name: "the-kind-is-not-asked-of-the-ports", rule: "DW-9", rel: MANAGER, from: PIN.kindUsed, to: "summarisedBy: 'agent-model'" },
  { name: "the-deterministic-name-is-another", rule: "DW-9", rel: MANAGER, from: PIN.deterministicConst, to: "const DETERMINISTIC_SUMMARISER = 'deterministic';" },
  // DW-10
  { name: "a-second-caller-of-the-door", rule: "DW-10", rel: STEP, from: "const lines = doorOutcomeLines(outcome);", to: "const lines = doorOutcomeLines(outcome);\n  void openProposalDoor(null as never, root, null as never, null);" },
  { name: "the-runner-imports-a-propose-entry", rule: "DW-10", rel: RUNNER, from: PIN.runnerImport, to: PIN.runnerImport + "\nimport { proposeMemoryWrite } from '../memory/proposalQueue.js';" },
  { name: "the-runner-imports-an-approve-entry", rule: "DW-10", rel: RUNNER, from: PIN.runnerImport, to: "import { openProposalDoor, approveMemoryProposal } from '../memory/proposalDoor.js';" },
  // DW-11
  { name: "the-line-quotes-the-door-message", rule: "DW-11", rel: STEP, from: PIN.refusedLine, to: "REFUSED (${entry.code}): ${entry.message}`;" },
  { name: "the-lines-are-unbounded", rule: "DW-11", rel: STEP, from: PIN.boundedLines, to: "const shown = outcome.entries.map(lineOf);" },
  { name: "the-runner-prints-more-than-the-lines", rule: "DW-11", rel: RUNNER, from: PIN.runnerLines, to: "lines.push(...door.lines, JSON.stringify(door));" },
  // DW-12
  { name: "the-door-takes-no-budget", rule: "DW-12", rel: DOOR, from: PIN.doorBudgetType, to: "export type ProposalBudget = never;" },
  { name: "the-budget-code-is-another", rule: "DW-12", rel: DOOR, from: PIN.doorBudgetCode, to: "code: 'PROPOSAL_DOOR_FULL'," },
  { name: "a-memory-entry-is-not-asked-of-the-budget", rule: "DW-12", rel: DOOR, from: PIN.askMemory, to: "" },
  { name: "a-skill-entry-is-not-asked-of-the-budget", rule: "DW-12", rel: DOOR, from: PIN.askSkill, to: "" },
  { name: "the-skill-is-proposed-before-the-budget-is-asked", rule: "DW-12", rel: DOOR, from: PIN.askSkill, to: "", also: [["  if (!made.ok) return { ok: false, index: one.index, class: 'skill'", "  if (budget !== undefined && !budget(one)) return overBudget(one.index, 'skill');\n  if (!made.ok) return { ok: false, index: one.index, class: 'skill'"]] },
  { name: "the-door-does-not-hand-the-budget-to-the-memory-entry", rule: "DW-12", rel: DOOR, from: PIN.doorMemoryCall, to: "memoryEntry(sys, root, caller, one)" },
  { name: "the-door-does-not-hand-the-budget-to-the-skill-entry", rule: "DW-12", rel: DOOR, from: PIN.doorSkillCall, to: "skillEntry(sys, root, caller, one, state))" },
  { name: "the-runner-gives-the-door-no-budget", rule: "DW-12", rel: RUNNER, from: PIN.runnerBudget, to: ", doorState)," },
  { name: "the-runner-does-not-import-the-budget", rule: "DW-12", rel: RUNNER, from: PIN.runnerBudgetImport, to: "const proposalBudgetOf = (..._args: unknown[]) => (): boolean => true;" },
  { name: "the-budget-is-at-the-digest-bound", rule: "DW-12", rel: BUDGET, from: "PROPOSALS_BUDGET_BYTES = 6 * 1024 * 1024;", to: "PROPOSALS_BUDGET_BYTES = 8 * 1024 * 1024;" },
  { name: "the-budget-leaves-no-room-for-the-file-overhead", rel: BUDGET, rule: "DW-12", from: "PROPOSAL_FILE_OVERHEAD_BYTES = 64 * 1024;", to: "PROPOSAL_FILE_OVERHEAD_BYTES = 3 * 1024 * 1024;" },
  { name: "the-entry-size-is-not-counted", rule: "DW-12", rel: BUDGET, from: PIN.budgetFits, to: "return used.bytes <= PROPOSALS_BUDGET_BYTES;" },
  { name: "an-unmeasurable-store-counts-as-empty", rule: "DW-12", rel: BUDGET, from: PIN.budgetNullRefusal, to: "" },
  { name: "the-estimate-leaves-out-the-fixed-overhead", rule: "DW-12", rel: BUDGET, from: PIN.budgetOverhead, to: "+ 0;" },
  { name: "the-estimate-ignores-the-text", rule: "DW-12", rel: BUDGET, from: PIN.budgetEstimate, to: "0" },
  { name: "the-skills-store-is-not-measured", rule: "DW-12", rel: BUDGET, from: PIN.budgetRoots, to: "const STORE_ROOTS: readonly string[] = ['.projectops/memory'];" },
  { name: "a-link-in-a-store-is-measured-as-a-file", rule: "DW-12", rel: BUDGET, from: PIN.budgetLink, to: "if (stat === null) return false;" },
  { name: "the-stores-are-measured-once", rule: "DW-12", rel: BUDGET, from: PIN.budgetAgain, to: "const used = storeUsageNow(fs, root);\n  return (entry) => {" },
  { name: "a-store-that-is-not-a-directory-is-skipped", rule: "DW-12", rel: BUDGET, from: PIN.budgetUnmeasurable, to: "if (parent.kind !== 'directory') return 0;" },
  { name: "the-entry-count-is-not-checked", rule: "DW-12", rel: BUDGET, from: PIN.budgetCountCheck, to: "" },
  { name: "the-entry-bound-is-passed-and-not-reached", rule: "DW-12", rel: BUDGET, from: "newEntriesFor(fs, root, entry) >= MAX_STORE_DIGEST_FILES) return false;", to: "newEntriesFor(fs, root, entry) > MAX_STORE_DIGEST_FILES) return false;" },
  { name: "the-directories-an-entry-creates-are-not-counted", rule: "DW-12", rel: BUDGET, from: "newEntriesFor(fs, root, entry) >= MAX_STORE_DIGEST_FILES", to: "1 >= MAX_STORE_DIGEST_FILES" },
  { name: "the-store-roots-are-not-counted", rule: "DW-12", rel: BUDGET, from: PIN.budgetRootsCounted, to: "if (!addBytesUnder(fs, root, store, 1, tally)) return null;" },
  { name: "the-entry-bound-is-a-copy-of-the-digests", rule: "DW-12", rel: BUDGET, from: PIN.budgetCountCheck, to: "if (used.entries + newEntriesFor(fs, root, entry) >= 2000) return false;" },
  { name: "the-walk-does-not-stop-at-the-digests-entry-bound", rule: "DW-12", rel: BUDGET, from: PIN.budgetWalkCount, to: "tally.entries += 1;" },
  { name: "the-walk-does-not-stop-at-the-digests-depth", rule: "DW-12", rel: BUDGET, from: PIN.budgetDepth, to: "if (depth > 100) return false;" },
  { name: "the-new-entries-ignore-the-skill-store", rule: "DW-12", rel: BUDGET, from: PIN.budgetNewStore, to: "const store = '.projectops/memory';" },
  { name: "the-new-entries-ignore-the-missing-directories", rule: "DW-12", rel: BUDGET, from: PIN.budgetNewDirs, to: "const missing = 0;" },
  { name: "the-new-file-is-not-counted", rule: "DW-12", rel: BUDGET, from: PIN.budgetNewFile, to: "return missing;" },
  { name: "the-refusal-message-promises-room-the-owner-cannot-make", rule: "DW-12", rel: DOOR, from: PIN.doorBudgetText, to: "The owner decides what is waiting, and then it can be asked again." },
  // DW-R
  { name: "validate-all-omits-this-validator", rule: "DW-R", rel: VA, from: `  "${THIS}",\n`, to: "" },
  { name: "the-cached-runner-omits-this-validator", rule: "DW-R", rel: CR, from: `  "${THIS}",\n`, to: "" },
  { name: "the-validator-is-commented-out", rule: "DW-R", rel: VA, from: `  "${THIS}",`, to: `  // "${THIS}",` },
  { name: "the-validator-runs-after-the-roles-validator", rule: "DW-R", rel: CR, from: `  "${THIS}",\n`, to: "" , also: [[`  "${NEXT}",`, `  "${NEXT}",\n  "${THIS}",`]] },
  { name: "another-validator-is-put-between-this-one-and-the-roles-one", rule: "DW-R", rel: VA, from: `  "${THIS}",
`, to: `  "${THIS}",
  "val-projectos-memory-stores1a",
` },
  { name: "the-roles-comment-line-is-not-directly-after-this-entry", rule: "DW-R", rel: CR, from: "// PROJECTOS-PROVIDER-ROLES1A", to: "// PROJECTOS-PROVIDER-ROLES-1A" },
  { name: "the-runners-list-different-validators-from-this-one-on", rule: "DW-R", rel: CR, from: `  "${NEXT}",
`, to: `  "${NEXT}",
  "val-projectos-not-in-the-other-runner",
` },
];

function read(rel) {
  const abs = path.join(ROOT, ...rel.split("/"));
  return fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null;
}

/** Strip comments outside strings. CRLF is folded to LF first. */
function code(raw) {
  const text = raw.replace(/\r\n/g, "\n");
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (c === "/" && n === "*") {
      const end = text.indexOf("*/", i + 2);
      out += " ";
      i = end < 0 ? text.length : end + 2;
      continue;
    }
    if (c === "/" && n === "/" && text[i - 1] !== ":") {
      const end = text.indexOf("\n", i);
      i = end < 0 ? text.length : end;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== c) {
        if (text[j] === "\\") j += 1;
        else if (c !== "`" && text[j] === "\n") break;
        j += 1;
      }
      out += text.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

const count = (text, needle) => text.split(needle).length - 1;
// A missing PIN entry must fail loudly, not search the source for the text "undefined" (V6).
const has = (text, ...needles) => needles.every((n) => {
  if (typeof n !== "string" || n === "") throw new Error("DW-0: a PIN entry is not a defined non-empty string");
  return text.includes(n);
});
const positions = (text, re) => [...text.matchAll(re)].map((m) => m.index);

/** The body of a function or block that starts at `start`: up to the next top-level `\n}\n`. */
function bodyFrom(text, start) {
  const at = text.indexOf(start);
  if (at < 0) return "";
  const end = text.indexOf("\n}\n", at);
  return text.slice(at, end < 0 ? text.length : end + 3);
}

/** The `[modules]` array of a runner, in order, or null. */
function modulesOf(text) {
  if (text === null) return null;
  const at = text.search(/const MODULES\s*=\s*\[/);
  if (at < 0) return null;
  const end = text.indexOf("];", at);
  return [...text.slice(at, end).matchAll(/^\s*"([^"]+)"/gm)].map((m) => m[1]);
}

/** The rules, over a map of rel -> raw text. Returns `[rule, message]` pairs. */
/**
 * Token-level write sites of one identifier (contract 7). Exactly `count` executable writes to `name` must exist, and each
 * expected site (exact text, executable, found once) must begin at one of them. Returns { problem, unreadable }: `problem` is
 * null when that holds, else the reason; `unreadable` is true when the scanner could not read the text, which is an error of
 * the self-test when it happens to a mutated text, never a kill.
 */
function writeSitesProblem(text, name, count, sites) {
  const w = writesTo(text, name);
  if (!w.ok) return { problem: `the scanner cannot read the writes to ${name} (${w.why})`, unreadable: true };
  if (w.writes.length !== count) return { problem: `${w.writes.length} writes to ${name} as code, expected ${count}`, unreadable: false };
  for (const site of sites) {
    const found = executableIndexOf(text, site);
    if (!found.ok) return { problem: `the scanner cannot locate "${site}" (${found.why})`, unreadable: true };
    if (found.offsets.length !== 1) return { problem: `"${site}" occurs ${found.offsets.length} times as code, expected once`, unreadable: false };
    const at = found.offsets[0] + site.indexOf(name);
    if (!w.writes.some((x) => x.start === at)) return { problem: `"${site}" is not a write to ${name} as code`, unreadable: false };
  }
  return { problem: null, unreadable: false };
}

/**
 * The offset of a snippet that occurs exactly once AS CODE in the text (comments are kept, strings and comments are not code),
 * or -1. Ordering pins compare these offsets, so a string or a comment holding the same words cannot stand in for the statement.
 * Contract 8 (N4): when the scanner cannot read the text, `onUnreadable` is called and -1 is returned; the caller marks its rule
 * unreadable (an error, never a kill), so -1 is never read as "not found" silently.
 */
function codeOffset(text, snippet, onUnreadable) {
  const found = executableIndexOf(text, snippet.trimStart());
  if (!found.ok) {
    onUnreadable();
    return -1;
  }
  return found.offsets.length === 1 ? found.offsets[0] : -1;
}

/** The edits of a mutation: its main anchor and its `also` secondary edits, in that order. */
function editsOf(m) {
  return [[m.from, m.to], ...(m.also || [])];
}

/**
 * Applies the edits to the PRISTINE text (F17). Every anchor, the main one and each `also` edit, must occur exactly once in
 * it, and no two edits may overlap. Returns { text } or { problem }.
 */
function applyEdits(text, edits) {
  const spans = [];
  for (const [from, to] of edits) {
    if (typeof from !== "string" || from === "") return { problem: "an anchor is not a non-empty string" };
    const occurrences = text.split(from).length - 1;
    if (occurrences !== 1) return { problem: `an anchor occurs ${occurrences} times` };
    const start = text.indexOf(from);
    spans.push({ start, end: start + from.length, to });
  }
  spans.sort((a, b) => a.start - b.start);
  for (let k = 1; k < spans.length; k++) {
    if (spans[k].start < spans[k - 1].end) return { problem: "two edits overlap" };
  }
  let out = "";
  let at = 0;
  for (const s of spans) {
    out += text.slice(at, s.start) + s.to;
    at = s.end;
  }
  return { text: out + text.slice(at) };
}

/** The rule ids that fail on the given check output: the F17 baseline. */
function ruleSet(problems) {
  return new Set(problems.map(([rule]) => rule));
}

/** The rules that a check output marks unreadable by the scanner (Contract 8, C8-07: the baseline's unreadability, kept apart from its failures). */
function unreadableSet(problems) {
  return new Set(problems.filter(([, , unreadable]) => unreadable).map(([rule]) => rule));
}

/** A finding is `[rule, message, unreadable]`; `unreadable` marks a scanner failure (see writeSitesProblem). */
function check(raw) {
  const errors = [];
  const E = (rule, msg, unreadable = false) => errors.push([rule, `${rule}: ${msg}`, unreadable]);
  for (const rel of FIXED) {
    if (raw[rel] === null || raw[rel] === undefined) {
      E("DW-0", `${rel} is missing`);
      return errors;
    }
  }
  const runner = code(raw[RUNNER]);
  const door = code(raw[DOOR]);
  const guard = code(raw[GUARD]);
  const step = code(raw[STEP]);
  const manager = code(raw[MANAGER]);
  const provenance = code(raw[PROVENANCE]);

  // DW-1
  if (!has(door, PIN.doorStateParam, PIN.skillStateParam, PIN.skillEntryState)) E("DW-1", "the door does not take the skill state ports and hand them to the skill entry");
  if (!door.includes(PIN.skillStatePassed) || count(door, "proposeSkill(") !== 1) E("DW-1", "the one proposeSkill call does not receive the state, so a skill proposal can never be reviewed");
  if (!has(runner, PIN.runnerState, PIN.doorStateConst, PIN.checkoutPort, PIN.stateDirPort)) E("DW-1", "the loop does not build the state ports from the checkout identity and the installation state directory, or does not pass them");

  // DW-2: exactly one call, inside the attempt loop, after the post-checks judgement and before the evidence
  const calls = positions(runner, DOOR_CALL);
  if (calls.length !== 1) E("DW-2", `the loop calls the door ${calls.length} times, not once`);
  // The write counts of `checks` and `evidence` are token-level (contract 7): every executable write to each name in the
  // runner, not only the ordinary assignment. Each has two today: the review-only pass's assignment (`= reviewOnlyOn.checks`,
  // `= reviewOnlyOn.evidence`) and the ordinary attempt's (`= withPinnedValidators(`, `= withStoredContext(`), the two
  // right-hand-side anchors below. The declarations (`let checks: ...;`) have no initialiser and write nothing.
  const runnerRaw = raw[RUNNER].replace(/\r\n/g, "\n");
  // Contract 8 (B2, N4): DW-2 and DW-8 read their ordering anchors as CODE offsets on runnerRaw (comments and strings kept, so a string
  // copy of a statement is never code). A lookup the scanner cannot read marks its rule unreadable; it is never read as "not found".
  const readable = { "DW-2": true, "DW-8": true };
  const codeAt = (rule, snippet) => codeOffset(runnerRaw, snippet, () => {
    readable[rule] = false;
  });
  for (const [name, sites] of [
    ["checks", ["checks = reviewOnlyOn.checks;", "checks = withPinnedValidators("]],
    ["evidence", ["evidence = reviewOnlyOn.evidence;", "evidence = withStoredContext("]],
  ]) {
    const outcome = writeSitesProblem(runnerRaw, name, 2, sites);
    if (outcome.problem !== null) E("DW-2", `${name}: ${outcome.problem}`, outcome.unreadable);
  }
  // The ordering anchors are CODE offsets on the same text (contract 7, C7-04): a string or a comment holding the same words
  // cannot stand in for the statement, and a missing or doubled statement is -1 here, which the test below refuses.
  const judged = codeAt("DW-2", PIN.afterChecks);
  // The VALIDATING report is one of several `onWorkState` calls: the one whose text starts with the pinned state is taken, as code.
  const validatingCalls = executableIndexOf(runnerRaw, "options.onWorkState?.({");
  if (!validatingCalls.ok) readable["DW-2"] = false;
  const validatingHits = validatingCalls.ok ? validatingCalls.offsets.filter((o) => runnerRaw.startsWith(PIN.validating, o)) : [];
  const validating = validatingHits.length === 1 ? validatingHits[0] : -1;
  const evidenceAt = codeAt("DW-2", PIN.evidenceWritten);
  const checksWrittenAt = codeAt("DW-2", PIN.checksStart);
  // The door's calls as code (contract 8, B2): exactly one is the door DW-2 places; DW-8 reads the same list.
  const doorCalls = executableIndexOf(runnerRaw, "openProposalDoor(");
  if (!doorCalls.ok) readable["DW-2"] = false;
  const doorAt = doorCalls.ok && doorCalls.offsets.length === 1 ? doorCalls.offsets[0] : -1;
  // A missing anchor is -1, which the two tests below refuse without a separate presence test: a missing judgement is below the checks
  // (-1 < checksWrittenAt), and a missing VALIDATING report, evidence record or door call leaves the door outside its window.
  if (!readable["DW-2"]) E("DW-2", "the scanner cannot read the runner, so the door's place in the attempt is not judged", true);
  else if (checksWrittenAt < 0 || checksWrittenAt > judged) E("DW-2", "an anchor of the attempt (the post-checks judgement, the checks or the loop) moved, or the checks are written after their judgement");
  else if (!(doorAt > judged && doorAt < validating && doorAt < evidenceAt)) E("DW-2", "the door is not called after the post-checks store judgement, before the VALIDATING report and before the evidence is written, or one of those anchors moved");
  if (!runner.includes(PIN.doorSequence) || !runner.includes(PIN.retaken) || !runner.includes(PIN.runnerLines)) E("DW-2", "the door is not followed by the re-baseline and the outcome lines, in one step");

  // DW-3
  if (!has(door, PIN.memoryDuplicate, PIN.skillDuplicate, PIN.skillWanted)) E("DW-3", "an entry that is already pending is not answered as a duplicate");

  if (!has(door, PIN.sameTargetCall, PIN.sameLedger, PIN.sameOldText, PIN.sameNoOldText)) E("DW-3", "the duplicate test ignores what an entry acts on: two requests for different targets collapse into one proposal");

  // DW-4
  if (!runner.includes(PIN.caller)) E("DW-4", "the caller is not the worker the loop ran, in the implementer role, in this session");
  if (/doorFindings\.value/.test(runner)) E("DW-4", "something of the caller is read from the findings record");

  // DW-5: nothing in the guard exempts a proposals path, and its refusal rules are the ones that were
  const endBody = bodyFrom(guard, "export function endStoreGuard(");
  if (/proposals/.test(endBody)) E("DW-5", "endStoreGuard names a proposals path: the guard exempts it");
  if (!has(guard, PIN.changedPaths, PIN.directRule, PIN.digestRule)) E("DW-5", "the guard's direct-write rule or digest comparison is not the one that refused a worker write");

  // DW-6
  if (!has(runner, PIN.current, PIN.judgedAgainstCurrent, PIN.retaken, "storeGuardCurrent,\n      openProposalDoor(")) E("DW-6", "the loop does not keep a current baseline and re-take it after the door");
  if (!has(guard, PIN.doorFileShape, PIN.rebaseEveryShaped, PIN.rebaseAllowed, PIN.rebaseAddedOnly, PIN.rebaseRemoved, PIN.rebaseDirty, PIN.rebaseBlind)) E("DW-6", "the re-baseline absorbs more than the files the door made, or does not keep the old baseline when it cannot");
  if (!has(step, PIN.stepMade, PIN.stepRebase, PIN.stepBaseline)) E("DW-6", "the step does not re-baseline for exactly the files the door reported making");

  // DW-7
  const ignore = raw[GITIGNORE].replace(/\r\n/g, "\n").split("\n").filter((line) => line.trim() !== "" && !line.trim().startsWith("#")).map((line) => line.trim());
  if (ignore.filter((line) => line === PIN.memoryLine).length !== 1 || ignore.filter((line) => line === PIN.skillLine).length !== 1) E("DW-7", ".gitignore does not name each proposals directory exactly once");
  const tooMuch = ignore.filter((line) => /MEMORY\.md|USER\.md|promoted|^\/?\.projectops\/?\*?$|^\/?\.projectops\/(?:memory|skills)\/?\*{0,2}$|^\/?\.projectops\/(?:memory|skills)\/\*/.test(line));
  if (tooMuch.length > 0) E("DW-7", `.gitignore also ignores a store: ${tooMuch.join(", ")}`);

  // DW-8
  if (!runner.includes(PIN.runnerState) || !runner.includes(PIN.readFindingsGate)) E("DW-8", "the door is not given a null record when the loop cannot read the findings record");
  // The refused-worker branch, the dry run and the loop are code offsets; the checks are DW-2's code offset (the same text), and the
  // door's calls are DW-2's executable list. A lookup the scanner cannot read is unreadable for DW-8, never a pass.
  const refusedAt = codeAt("DW-8", PIN.refusedBranch);
  const dryAt = codeAt("DW-8", PIN.dryRun);
  const loopAt = codeAt("DW-8", PIN.loopStart);
  const doorCallsAt = doorCalls.ok ? doorCalls.offsets : [];
  if (!readable["DW-8"]) E("DW-8", "the scanner cannot read the runner, so the refused-worker branch, the dry run and the loop are not judged", true);
  else if (refusedAt < 0 || checksWrittenAt < 0 || dryAt < 0 || loopAt < 0) E("DW-8", "an anchor (the refused-worker branch, the checks, the dry run or the loop) moved");
  else {
    // The refusal window is [refusedAt, checksWrittenAt); an empty or reversed window would judge no refused worker at all.
    if (!(refusedAt < checksWrittenAt)) E("DW-8", "the refused-worker branch does not come before the checks, so the refusal window is empty");
    if (doorCallsAt.some((at) => at >= refusedAt && at < checksWrittenAt)) E("DW-8", "the door is called on a worker that refused");
    if (doorCallsAt.some((at) => at < loopAt || at < dryAt)) E("DW-8", "the door is called before the loop starts, where a dry run has already ended");
  }

  // DW-9
  if (!provenance.includes(PIN.kinds)) E("DW-9", "the kernel's list of summarisers has no deterministic kind");
  if (!has(manager, PIN.kindOf, PIN.kindUsed, PIN.deterministicConst, "const DRAFTED_SUMMARISER = 'agent-model';") || /\bSUMMARISED_BY\b/.test(manager)) E("DW-9", "a compaction with no drafter port is not recorded under the deterministic kind");

  // DW-10: runner.ts is the only caller, and imports no propose entry point
  const callers = Object.keys(raw)
    .filter((rel) => rel.startsWith(`${SRC}/`) && rel.endsWith(".ts") && rel !== DOOR)
    .filter((rel) => raw[rel] !== null && raw[rel].includes("openProposalDoor(") && positions(code(raw[rel]), DOOR_CALL).length > 0)
    .sort();
  if (callers.length !== 1 || callers[0] !== RUNNER) E("DW-10", `the door is called from ${callers.length === 0 ? "nowhere" : callers.join(", ")}, not from the runner alone`);
  const importLines = runner.split("\n").filter((line) => /^import\b/.test(line)).join("\n");
  if (!importLines.includes(PIN.runnerImport) || PROPOSE_NAMES.test(importLines) || PROPOSE_NAMES.test(runner)) E("DW-10", "the runner does not import the door alone, or names a propose, approve or write entry point");

  // DW-11: the step names a code, an index, a class, an id and a hash, and nothing the worker wrote
  if (/\.(?:message|content|text|files|oldText|targetEntry)\b/.test(step)) E("DW-11", "the step reads a message or the worker's text");
  if (!has(step, PIN.refusedLine, PIN.boundedLines)) E("DW-11", "a refused entry line is not a code alone, or the lines are not bounded");
  if (count(runner, "lines.push(...door") !== 1 || (runner.match(/\bdoor\b/g) || []).length !== 3) E("DW-11", "the runner uses the door's answer for anything but its lines and its baseline");

  // DW-12: the door asks a budget before it writes, the loop gives it one measured as the digest measures, and the budget is a line under the digest bound
  const budgetSrc = code(raw[BUDGET]);
  const askedBeforeWrite = (ask, write) => door.indexOf(ask) >= 0 && door.indexOf(write) > door.indexOf(ask);
  if (!has(door, PIN.doorBudgetType, PIN.doorBudgetCode, PIN.doorMemoryCall, PIN.doorSkillCall)) E("DW-12", "the door does not take a budget, hand it to each entry, or refuse with its own closed code");
  if (!askedBeforeWrite(PIN.askMemory, "proposeMemoryWrite(sys, root, caller, request)") || !askedBeforeWrite(PIN.askSkill, "proposeSkill(sys, root,")) E("DW-12", "an entry is proposed without the budget having been asked first");
  if (!has(runner, PIN.runnerBudget, PIN.runnerBudgetImport)) E("DW-12", "the loop does not give the door a budget measured on the file system the guard reads");
  const budgetBytes = /export const PROPOSALS_BUDGET_BYTES = (\d+) \* 1024 \* 1024;/.exec(budgetSrc);
  const overheadBytes = /export const PROPOSAL_FILE_OVERHEAD_BYTES = (\d+) \* 1024;/.exec(budgetSrc);
  const digestBytes = /export const MAX_STORE_DIGEST_TOTAL_BYTES = (\d+) \* 1024 \* 1024;/.exec(code(raw[DIGEST]));
  if (!budgetBytes || !overheadBytes || !digestBytes) E("DW-12", "the budget, the file overhead or the digest bound is not a plain number of mebibytes or kibibytes");
  else {
    const room = Number(digestBytes[1]) * 1048576 - Number(budgetBytes[1]) * 1048576 - Number(overheadBytes[1]) * 1024;
    if (Number(budgetBytes[1]) < 1 || room < 1048576) E("DW-12", "the budget plus one file's overhead is not at least 1 MiB under the bound the store digest refuses above");
  }
  if (!has(budgetSrc, PIN.budgetCountCheck, PIN.budgetRootsCounted, PIN.budgetWalkCount, PIN.budgetDepth, PIN.budgetNewStore, PIN.budgetNewDirs, PIN.budgetNewFile, PIN.budgetImport) || /\b2000\b|\b2_000\b/.test(budgetSrc)) E("DW-12", "the budget does not count entries the way the digest counts them (the roots, every directory, every file, the new file and the directories it creates) against the digest's own bound");
  if (!door.includes(PIN.doorBudgetText)) E("DW-12", "the budget refusal message does not say that decided proposals stay on disk and still count");
  if (!has(budgetSrc, PIN.budgetNullRefusal, PIN.budgetFits, PIN.budgetOverhead, PIN.budgetEstimate, PIN.budgetRoots, PIN.budgetLink, PIN.budgetAgain, PIN.budgetUnmeasurable)) E("DW-12", "the budget does not measure both store roots as the digest does, count the entry, or refuse a store it cannot measure");

  // DW-R: registered in both runners, identical, immediately before the provider roles validator
  const a = modulesOf(raw[VA]);
  const c = modulesOf(raw[CR]);
  for (const [name, list] of [["validate-all.cjs", a], ["cached-runner.cjs", c]]) {
    if (list === null || !list.includes(THIS)) E("DW-R", `${THIS} is not registered in ${name}`);
    else if (list.indexOf(THIS) + 1 !== list.indexOf(NEXT)) E("DW-R", `${THIS} is not immediately before ${NEXT} in ${name}`);
  }
  if (a !== null && c !== null && JSON.stringify(a.slice(a.indexOf(THIS) - 1)) !== JSON.stringify(c.slice(c.indexOf(THIS) - 1))) E("DW-R", "the two runners do not list the same validators from this one on");
  for (const rel of [VA, CR]) {
    const text = raw[rel].replace(/\r\n/g, "\n");
    if (!new RegExp(`\\n  // PROJECTOS-PROPOSAL-DOOR-WIRING1A[^\\n]*\\n  "${THIS}",\\n  // PROJECTOS-PROVIDER-ROLES1A`).test(text)) E("DW-R", `${rel} has not got this validator's comment line and entry directly above the provider roles validator's`);
  }
  return errors;
}

/**
 * Every named mutation must be killed by its own rule (F17). The anchors, main and `also`, are checked FIRST, always, against
 * the pristine text: a stale or duplicate anchor, or overlapping edits, is an error whether or not the tree is green. A
 * mutation whose rule already fails on the pristine tree (`rules`) is not run and not credited: "not exercised". A mutated
 * text the scanner cannot read is an error, never a kill (contract 7). Applied to CRLF-folded text, as `check` reads it.
 */
function selfTestDetail(raw, table, rules, baseUnreadable) {
  const errors = [];
  const killed = [];
  const notExercised = [];
  let stale = 0;
  for (const m of table) {
    const text = raw[m.rel] === null || raw[m.rel] === undefined ? null : raw[m.rel].replace(/\r\n/g, "\n");
    const applied = text === null ? { problem: "the file is missing" } : applyEdits(text, editsOf(m));
    if (applied.problem !== undefined) {
      stale += 1;
      errors.push(`DW-M: mutation '${m.name}' no longer applies exactly once to ${m.rel} (${applied.problem}); update the mutation with the rule`);
      continue;
    }
    if (rules.has(m.rule)) {
      notExercised.push(m.name);
      continue;
    }
    const outcome = check({ ...raw, [m.rel]: applied.text });
    // A mutated text the scanner cannot read is an error of the self-test, never a kill (contract 7, C7-05): the rule is named.
    // Contract 8 (C8-07, N4): NEWLY unreadable = unreadable after the mutation and not unreadable on the baseline. A rule that already fails
    // for a readable reason is not exempt: the mutation that makes its source unreadable is an error, never a kill.
    const unreadable = [...new Set(outcome.filter(([, , u]) => u).map(([r]) => r).filter((r) => !baseUnreadable.has(r)))];
    if (unreadable.length > 0) {
      errors.push(`DW-M: mutation '${m.name}' made the source unreadable (${unreadable.join(", ")}); a scanner failure is an error, never a kill`);
      continue;
    }
    // Only the mutation's own rule is compared: a rule that already fails was skipped above, so no other red rule can change the answer.
    const fired = [...ruleSet(outcome)];
    if (!fired.includes(m.rule)) errors.push(`DW-M: mutation '${m.name}' survived; ${m.rule} did not fire`);
    else killed.push(m.name);
  }
  return { errors, killed, notExercised, stale };
}

/** The named mutations, checked against the pristine tree's own baseline. */
function selfTest(raw) {
  const findings = check(raw);
  return selfTestDetail(raw, MUTATIONS, ruleSet(findings), unreadableSet(findings)).errors;
}

/**
 * F17 proof, inside the self-test, on an in-memory copy (no file is changed). (i) A rule made to fail by an edit (a probe that
 * reads the findings record's author makes DW-4 fail) must leave its own mutation NOT credited; (ii) a stale anchor must be
 * reported; (iii) a mutation of an unrelated rule must still be killed.
 */
function proofF17(raw) {
  PROOF_RAN = true;
  const probes = [
    MUTATIONS.find((m) => m.name === "the-caller-is-the-owner"),
    MUTATIONS.find((m) => m.name === "the-door-drops-the-state"),
    { name: "proof-stale-anchor", rule: "DW-1", rel: DOOR, from: "no such text occurs in the door module", to: "" },
    // A stale anchor on a rule that already fails is reported too: the anchor check runs before the baseline skip.
    { name: "proof-stale-anchor-on-red-rule", rule: "DW-4", rel: RUNNER, from: "no such text occurs in the runner module", to: "" },
    // A secondary (`also`) anchor that occurs twice is reported too, even though its main anchor is unique.
    { name: "proof-duplicate-also-anchor", rule: "DW-1", rel: DOOR, from: "export function openProposalDoor(", to: "export function openProposalDoor(", also: [["  if (", "  if ("]] },
    // Contract 7 (C7-05): a mutated runner the scanner cannot read (an unterminated string, unreadable by construction) is an error, not a kill.
    { name: "proof-unreadable-source", rule: "DW-2", rel: RUNNER, from: CHECKS_STATEMENT, to: "    const unreadableProbe = 'open;\n" + CHECKS_STATEMENT },
  ];
  if (probes.some((p) => p === undefined)) return ["DW-PROOF: a probe mutation is no longer in the table"];
  const red = { ...raw, [RUNNER]: raw[RUNNER].replace(/\r\n/g, "\n") + "\nconst doorFindingsProbe = doorFindings.value;\n" };
  const rules = ruleSet(check(red));
  const d = selfTestDetail(red, probes, rules, unreadableSet(check(red)));
  const problems = [];
  if (!rules.has("DW-4")) problems.push("the probe does not make DW-4 fail");
  // The probes read the real tree, so one of them may already be stale there; that is reported by the self-test itself.
  if (!d.errors.some((e) => e.includes("'proof-stale-anchor'") && e.includes("exactly once"))) problems.push("a stale anchor is not reported");
  if (!d.errors.some((e) => e.includes("'proof-stale-anchor-on-red-rule'") && e.includes("exactly once"))) problems.push("a stale anchor on a failing rule is not reported");
  if (!d.errors.some((e) => e.includes("'proof-duplicate-also-anchor'") && e.includes("exactly once"))) problems.push("a duplicate also anchor is not reported");
  if (d.killed.includes("the-caller-is-the-owner")) problems.push("a mutation of the failing rule is credited as killed");
  if (!d.killed.includes("the-door-drops-the-state") && !d.errors.some((e) => e.includes("'the-door-drops-the-state'") && e.includes("exactly once"))) {
    problems.push("a mutation of an unrelated rule is not killed");
  }
  if (!d.errors.some((e) => e.includes("'proof-unreadable-source'") && e.includes("made the source unreadable"))) problems.push("an unreadable mutated source is not reported as an error");
  // Contract 8 (N4): DW-8's code-offset lookups are unreadable too, with DW-4 already failing, and the report names DW-8.
  if (!d.errors.some((e) => e.includes("'proof-unreadable-source'") && e.includes("made the source unreadable") && /\bDW-8\b/.test(e))) problems.push("an unreadable runner is not reported as unreadable for DW-8 while DW-4 is failing");
  if (d.killed.includes("proof-unreadable-source")) problems.push("an unreadable mutated source is credited as killed");
  // Overlapping edits are refused, and two disjoint edits of one text are applied together (F12, the multi-edit harness).
  // Contract 8 (C8-07, N4): a mutation that makes the runner NEWLY unreadable is never credited, even when DW-2 and DW-8 already fail on
  // the baseline for a readable reason. Baseline: the judgement anchor (DW-2) and the refused-branch anchor (DW-8) are renamed, so both
  // fail while the scanner still reads the runner. Probe (rule DW-4): an unterminated string before a statement that reads the findings
  // record, so DW-4 fires and the scanner cannot read the runner for DW-2 and DW-8.
  const c07Base = { ...raw, [RUNNER]: raw[RUNNER].replace(/\r\n/g, "\n").replace(PIN.afterChecks, "const storeAfterChecksC07 = storeGuardNow();").replace(PIN.refusedBranch, "const refusedC07: LoopStop = described.stop;") };
  const c07Rules = ruleSet(check(c07Base));
  const c07Unreadable = unreadableSet(check(c07Base));
  if (c07Unreadable.size !== 0 || !c07Rules.has("DW-2") || !c07Rules.has("DW-8") || c07Rules.has("DW-4")) {
    problems.push("the C8-07 baseline does not make DW-2 and DW-8 fail for a readable reason, with DW-4 green");
  } else {
    const newlyUnreadable = { name: "proof-newly-unreadable-red-reporters", rule: "DW-4", rel: RUNNER, from: CHECKS_STATEMENT,
      to: "    const unreadableProbe = 'open;\n    const c07Findings = doorFindings.value;\n" + CHECKS_STATEMENT };
    const d5 = selfTestDetail(c07Base, [newlyUnreadable], c07Rules, c07Unreadable);
    if (d5.killed.includes(newlyUnreadable.name)) problems.push("a mutation that makes the runner newly unreadable is credited as killed while DW-2 and DW-8 already fail");
    if (!d5.errors.some((e) => e.includes(`'${newlyUnreadable.name}'`) && e.includes("made the source unreadable"))) {
      problems.push("a mutation that makes the runner newly unreadable is not reported while DW-2 and DW-8 already fail");
    }
  }
  // The converse (kept): an unreadable PRISTINE runner does not make an unrelated mutation unreadable.
  const pristineUnreadable = { ...raw, [RUNNER]: raw[RUNNER].replace(/\r\n/g, "\n").replace(CHECKS_STATEMENT, "    const unreadableBase = 'open;\n" + CHECKS_STATEMENT) };
  const baseUnreadable = unreadableSet(check(pristineUnreadable));
  if (!baseUnreadable.has("DW-2")) problems.push("the unreadable baseline edit does not make DW-2 unreadable");
  else {
    const unrelated = MUTATIONS.find((m) => m.name === "the-door-drops-the-state");
    const d6 = selfTestDetail(pristineUnreadable, [unrelated], ruleSet(check(pristineUnreadable)), baseUnreadable);
    if (!d6.killed.includes(unrelated.name)) problems.push("an unrelated mutation is not killed while an unreadable pristine runner is in the baseline");
  }
  if (applyEdits("abcdef", [["abc", "X"], ["cde", "Y"]]).problem === undefined) problems.push("overlapping edits are not refused");
  if (applyEdits("abcdef", [["ab", "X"], ["ef", "Y"]]).text !== "XcdY") problems.push("two edits are not applied to the pristine text together");
  // A probe that survives, or runs although its rule already fails, is a proof failure too (its own line names it).
  problems.push(...d.errors.filter((e) => e.includes(" survived;")));
  return problems.map((p) => `DW-PROOF: ${p}`);
}

/** Set on a red tree: the one-line summary the self-test prints after its findings. */
let RED_SUMMARY = null;
/** Set by the F17 proof when it runs, so run() can say when it did not. */
let PROOF_RAN = false;

/** Every agent source file, so DW-10 can see a second caller wherever it is. */
function agentSources() {
  const found = {};
  const walk = (rel) => {
    const abs = path.join(ROOT, ...rel.split("/"));
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (entry.name.endsWith(".ts")) found[child] = fs.readFileSync(path.join(ROOT, ...child.split("/")), "utf8");
    }
  };
  walk(SRC);
  return found;
}

function run() {
  const raw = agentSources();
  for (const rel of FIXED) raw[rel] = read(rel);
  const problems = check(raw);
  // F17: the self-test runs on a red tree too; its anchor checks and its proof are not skipped.
  const d = selfTestDetail(raw, MUTATIONS, ruleSet(problems), unreadableSet(problems));
  const hasMissing = problems.some(([rule]) => rule === "DW-0");
  PROOF_RAN = false;
  const errors = [...problems.map(([, msg]) => msg), ...d.errors, ...(hasMissing ? [] : proofF17(raw))];
  if (!hasMissing && !PROOF_RAN) errors.push("DW-PROOF: the F17 proof did not run");
  if (problems.length > 0) {
    RED_SUMMARY = `val-projectos-proposal-door-wiring1a: self-test on a red tree: ${d.killed.length} mutations killed, ${d.notExercised.length} not exercised (rule already failing), ${d.stale} stale anchors`;
  }
  for (const [rel, needles] of Object.entries(TESTS)) {
    const t = read(rel);
    if (t === null) {
      errors.push(`DW-T: ${rel} is missing`);
      continue;
    }
    for (const n of needles) if (!t.includes(n)) errors.push(`DW-T: ${rel} no longer proves "${n}"`);
  }
  return errors;
}

if (require.main === module) {
  const e = run();
  if (e.length) {
    e.forEach((x) => console.error("FAIL: " + x));
    if (RED_SUMMARY !== null) console.error(RED_SUMMARY);
    console.error("val-projectos-proposal-door-wiring1a: " + e.length + " error(s)");
    process.exit(1);
  }
  console.log(`val-projectos-proposal-door-wiring1a: PASS (${MUTATIONS.length} named mutations killed)`);
}

module.exports = { run, check, selfTest, MUTATIONS, TESTS };
