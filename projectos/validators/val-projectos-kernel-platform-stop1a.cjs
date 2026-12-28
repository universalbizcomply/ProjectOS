"use strict";
/**
 * THE PLATFORM-WIDE EMERGENCY STOP — PROJECTOS-KERNEL-PLATFORM-STOP1A.
 *
 * One owner command halts every loop, suspends every technical delegation and refuses new operations
 * until the owner lifts it — and says plainly that it cannot undo what already left the machine. The
 * value of a stop is that it reaches EVERYTHING, so this pins every place it is asked, and the shape of
 * each rule that keeps it honest, because every way of undoing one reads reasonably in a diff:
 *
 *   PS-1  "the CLI can allow by default"          — and next month's command keeps running through a stop
 *   PS-2  "the loop checks once, at the start"     — and a stop engaged mid-run is honoured next run
 *   PS-3  "the commands are behind the CLI gate"   — and the sidecar and in-process callers walk past it
 *   PS-4  "a delegation can stay live under a stop" — and ProjectOS keeps committing and paying
 *   PS-5  "the surfaces outside the CLI need no check" — and the bridge lies and the sidecar acts
 *   PS-6  "a damaged record is no record"          — and corrupting one file lifts the stop
 *   PS-7  "no state directory means no stop"       — and unsetting one variable lifts the stop
 *   PS-8  "any commit of the lift record will do"   — and the implementer, or anybody, lifts the stop
 *   PS-9  "the owner can say so on the command line" — and `--as owner` lifts the stop
 *   PS-10 "the statement is decoration"            — and a stop implies it recalled sends and payments
 *   PS-11 "the stop may write wherever it likes"    — and engaging or lifting edits authority records
 *   PS-12 "the check may ask git"                   — and it breaks, or lies, where git is not established
 *
 * Added in the fix round after the ECC SECURITY review (H1, H2, M1-M6) and the identity review:
 *
 *   PS-13 "a typed id is a typed id, terminal or not" — and an agent with no terminal lifts the stop
 *   PS-14 "any commit carrying the lift record will do" — and a `git add -A` sweep lifts the stop
 *   PS-15 "a lift from any project will do"         — and a repository an agent creates lifts the stop
 *   PS-16 "the refusal can always say nothing happened" — and a paid call or a dispatched worker is denied
 *   PS-17 "the entry check is enough"               — and a stop engaged mid-step lets the commit or push through
 *   PS-18 "replace the damaged record, then write"  — and a failed write drops a standing stop
 *   PS-19 "the environment names the directory"     — and one variable points the stop at an empty folder
 *   PS-20 "the sectioned review asks the stop once"  — and a stop engaged mid-review is not asked before the next section
 *
 * Each rule has a NAMED MUTATION; `selfTest` applies it in memory and counts it killed only when THAT
 * rule fires. Comments are stripped first. Reads files; runs nothing.
 */
/*
 * What a pin here promises (contract 6, issue #14; residual C6-R1). A text pin catches an edit written in the source's own
 * style: the surrounding file's formatting and its direct-assignment form. Spelling variants that defeat a text pin
 * (unusual whitespace such as `break ;` or `a=b`, or an equivalent rewrite through a helper or alias) are NOT promised;
 * the test suite and the independent review of every governed change are what stand behind those. A conditional
 * assignment is in the promise. Follow-up F18 moves the single-assignment guarantees to a structural check.
 */

const fs = require("fs");
const path = require("path");
const { executableIndexOf, stripped } = require("./lib/source-scan.cjs");

const ROOT = path.resolve(__dirname, "..", "..");
const STOP_REL = "projectos/agent/src/loop/platformStop.ts";
const STOPCMD_REL = "projectos/agent/src/commands/stop.ts";
const CLI_REL = "projectos/agent/src/cli.ts";
const RUNNER_REL = "projectos/agent/src/loop/runner.ts";
const RUN_REL = "projectos/agent/src/commands/run.ts";
const CLOSURE_REL = "projectos/agent/src/commands/closure.ts";
const PHASE_REL = "projectos/agent/src/commands/phase.ts";
const PLAN_REL = "projectos/agent/src/commands/plan.ts";
const RECONCILE_REL = "projectos/agent/src/commands/reconcile.ts";
const GK_REL = "projectos/agent/src/loop/gatekeeperConfig.ts";
const TC_REL = "projectos/agent/src/loop/technicalContinuation.ts";
const BRIDGE_REL = "projectos/agent/src/mcp/bridge.ts";
const SIDECAR_REL = "projectos/control-center/sidecar/host.mjs";
const INDEP_REL = "projectos/agent/src/loop/independentReview.ts";
const SOURCES = [STOP_REL, STOPCMD_REL, CLI_REL, RUNNER_REL, RUN_REL, CLOSURE_REL, PHASE_REL, PLAN_REL, RECONCILE_REL, GK_REL, TC_REL, BRIDGE_REL, SIDECAR_REL, INDEP_REL];

const TESTS = {
  "projectos/agent/test/platformStop.test.ts": [
    "reads an ABSENT record as running, and never runs a command",
    "reads an ENGAGED record as a refusal carrying the stop id and the honest statement",
    "reads a MALFORMED record as stopped — invalid JSON, a wrong schema, or a lift with no commit",
    "reads a record that EXISTS but cannot be read as stopped, never as absent",
    "reads a validly LIFTED record as running",
    "reads a NULL or blank state directory as stopped",
    "classifies every command cli.ts dispatches — a new command without a row here fails",
    "refuses `%s` while engaged, with the statement, zero writes and zero execs",
    "run, continue, closure prepare/request/resume, reconcile, plan draft and phase advance/new all refuse; origin unchanged",
    "runLoop starts nothing and writes nothing under a stop, and runs again once the stop is lifted",
    "the technical continuation and the records commit refuse before git is asked anything",
    "the technical and closure-commit delegations report problems while engaged and resolve again after the lift",
    "admitGatekeeperSpend refuses before the lock or the ledger is touched",
    "refused with no lift record: the first call only writes the request, uncommitted",
    "refused while the lift record is uncommitted",
    "refused when the committed lift record has been changed since (dirty)",
    "refused when committed by the ProjectOS implementer identity",
    "refused when committed by a name the approved plan does not record as owner",
    "refused when only `--as owner` is given: a flag is not the owner",
    "refused when the stop id does not match the engaged stop",
    "accepted for an owner-identity commit, after which runLoop proceeds",
    "the run never folds a lift record into its own records commit",
    "refuses a SWEEP commit: the lift record committed together with any other file lifts nothing",
    "refuses a lift from a FOREIGN repository, even one with its own approved plan and owner",
    "refuses with NO TERMINAL: the production confirmation answers no-terminal when stdin or stdout is not a TTY",
    "refuses a WRONG typed id — near misses included",
    "every `stop lift` answer, refusals included, carries the honest statement and no copy-paste lift command",
    "the lift is a compare-and-swap: a stop re-engaged between the read and the write is not lifted",
    "a FAILING WRITE leaves the damaged record exactly where it was, still refusing",
    "a failing move INTO place restores the damaged record, so a reader never finds nothing",
    "agrees with the installation state directory in the suite, and is unverifiable — stopped — when the environment disagrees",
    "strips C1 controls, line separators and bidirectional overrides from the reason and the claim",
    "a history with a null element is a damaged record — stopped — and `stop status` does not throw on it",
    "an unreachable record (a parent that is a FILE, ENOTDIR) is unreadable — stopped — never absent",
    "refuses every verb that can act while engaged, and lets only refresh, project.select and run.stop through",
    "the sidecar asks this gate before any in-process dispatch, run start or off-loop worker",
    "refuses both with the statement and writes nothing",
    "commitOwnRecords refuses before git is asked anything",
    "a stop engaged outside any project binds to the INSTALLATION project recorded then — not to wherever code runs later",
    "a stop that could be bound to no project RECORDS why, and `stop lift` cannot lift it from anywhere",
    "a recorded project root that no longer exists is said plainly, with the way back",
    "refuses a RENAME onto the lift path: a `git mv` of a decoy is two paths, not one",
    "an unknown `stop` subcommand also carries the honest statement",
  ],
  "projectos/agent/test/technicalContinuation.test.ts": [
    "doCommit refuses: nothing is staged and nothing is committed",
    "doPush refuses: the local commit stands and origin does not move",
  ],
  "projectos/agent/test/loopRunner.test.ts": [
    "[PLATFORM-STOP] engaged before the run: zero worker starts, zero writes, zero gatekeeper calls",
    "[PLATFORM-STOP] engaged during the first attempt: no second dispatch, BLOCKED, and the gatekeeper is never called",
    "[PLATFORM-STOP] a stop engaged while a refused worker was out means the reviewer is not paid to look",
    "[PLATFORM-STOP] degraded mode spends no grant when the stop is engaged while the reviewer is being reached",
    "[PLATFORM-STOP] an owner receipt is never burned on a passage the stop will refuse",
    // Card 69 test 10 (F21): the stop is asked once more before a review-only pass writes its record.
    "[F21] a stop engaged during the last live section of a resumed pass: the pass halts with no reviewer record and no evidence written; once the stop is lifted the same pass completes from the kept sections",
  ],
  "projectos/agent/test/sectionedReview.test.ts": [
    // Card 69 test 10 (F21), the four tests of its describe block.
    "a stop that engages during an earlier live section: the later kept sections are not asked, the refusal is returned, no record is written",
    "every section kept and the stop engaged: no section is asked, no record is written, the kept sections are untouched",
    "once the stop is lifted, the same review-only pass completes from the kept sections with zero reviewer dispatches",
    "an ordinary sectioned review, with no kept sections, asks the stop before each section and not again: unchanged",
  ],
  "projectos/agent/test/mcpBridge.test.ts": [
    "[PLATFORM-STOP] stop-work really engages the platform stop, and says what it cannot undo",
  ],
  "projectos/agent/test/closureEndToEnd.test.ts": [
    "[PLATFORM-STOP] a stop engaged while the closure question was out: the paid answer is presented, nothing is committed",
  ],
};

/** The first-statement check every command entry carries. */
const ENTRY = String.raw`const halted = platformStopRefusal\(ctx\.sys, platformStopDirOf\(ctx\)\);\s*if \(halted !== null\) return fail\(2, halted\);`;
const ENTRY_SYS = String.raw`const halted = platformStopRefusal\(sys, platformStopDirOf\(ctx\)\);\s*if \(halted !== null\) return fail\(2, halted\);`;
const PLAN_FN = (name) => new RegExp(String.raw`function ${name}\(ctx: CommandContext, flags: Record<string, string \| boolean>\): CommandResult \{\s*${ENTRY}`);
/** A runner site: the check, with whatever honest consequence it passes. */
const SITE = String.raw`platformStopRefusal\(sys, stopDir(?:, [A-Za-z_ =?:0-9]+)?\)`;

const PIN_TABLE = {
  // PS-1
  cliGate: /export function run\(ctx: CommandContext, argv: readonly string\[\]\): CommandResult \{\s*const \{ command, flags, positionals \} = parseArgs\(argv\);\s*if \(!readOnlyUnderPlatformStop\(command, positionals, flags\)\) \{\s*const halted = platformStopRefusal\(ctx\.sys, platformStopDirOf\(ctx\)\);\s*if \(halted !== null\) return \{ code: 2, lines: halted \};\s*\}\s*switch \(command\) \{/,
  cliDenyDefault: /default:\s*return false;\s*\}\s*\}\s*export function run\(/,
  cliClosure: /case 'closure':\s*return sub === undefined \|\| sub === 'status';/,
  cliPhaseApprove: /case 'phase':\s*case 'approve':\s*return sub === undefined \|\| sub === 'show' \|\| sub === 'list';/,
  cliPlan: /case 'plan':\s*return sub === undefined \|\| sub === 'show' \|\| sub === 'drafts';/,
  cliWorkforce: /case 'workforce':\s*return sub === 'roster' \|\| sub === 'team' \|\| sub === 'check-update';/,
  cliMcp: /case 'mcp':\s*return sub === undefined \|\| sub === 'status';/,
  cliReport: /case 'report':\s*return flags\['phase'\] === undefined;/,
  cliMutatingAllowed: /case '(run|continue|reconcile|init|install|close)':/,
  cliReexport: "export { controlCenterVerbRefusal, platformStopRefusal, PLATFORM_STOP_STATEMENT } from './loop/platformStop.js';",
  // PS-2
  runnerEntry: /export function runLoop\(sys: System, root: string, options: RunOptions = \{\}\): RunResult \{\s*const stopDir = options\.platformStopStateDir;\s*const stoppedAtEntry = platformStopRefusal\(sys, stopDir\);\s*if \(stoppedAtEntry !== null\) return refused\(stoppedAtEntry\);\s*(?:\/\/[^\n]*\n\s*)*if \(reviewStateUnverifiable\(options\.contextStateDir\)\) return refused\(REVIEW_STATE_UNVERIFIABLE_LINES\);\s*const contextResult = loadGovernedContext\(sys, root\);/,
  runnerDispatch: new RegExp(String.raw`const haltedDispatch = ${SITE};\s*if \(haltedDispatch !== null\) return haltMidRun\(haltedDispatch, attempts\);\s*options\.onWorkState\?\.\(\{\s*state: 'WAITING_AI',`),
  // PS-2 refusal bodies (contract 8, P2): the whole refusal as written, guard to closing brace, whitespace flexible and nothing
  // else between its statements. A call inserted in the branch, or a brace moved so the return leaves the guard, breaks the match.
  runnerConsult: new RegExp(String.raw`const consultGatekeeper = \(candidate: LoopStop, evidenceText: string\): 'retry' \| 'proceed' \| null => \{\s*const haltedReview = ${SITE};\s*if \(haltedReview !== null\) \{\s*lines\.push\('  the reviewer was not asked: the platform stop is engaged, so nothing was spent', \.\.\.haltedReview\.map\(\(l\) => \`    \$\{l\}\`\)\);\s*return null;\s*\}`),
  runnerCandidate: new RegExp(String.raw`const recordLocalCandidate = \(\): Record<string, unknown> \| null => \{\s*const haltedCandidate = ${SITE};\s*if \(haltedCandidate !== null\) \{\s*localCandidateRefusal = haltedCandidate;\s*return \{ available: false,`),
  // The reviewer is started through the local `dispatchReview` wrapper, which calls runIndependentReview; the stop is asked
  // immediately before the first wrapper call, and again immediately before the one retry call (runnerRetry).
  runnerReviewer: new RegExp(String.raw`const haltedReviewer = ${SITE};\s*if \(haltedReviewer !== null\) return haltMidRun\(haltedReviewer, attempts\);\s*if \(decision\.kind === 'stop' && decision\.reason\.code === 'REVIEW_OUTSTANDING' && outstandingIndependent\.length > 0\) \{\s*const dispatchReview = \(expectedCandidateDigest\?: string, expectedAssignedDigest\?: string\) =>\s*runIndependentReview\(`),
  // The retry's stop, its one log line and the retry call are adjacent: no brace can sit between the stop and the dispatch it guards.
  runnerRetry: new RegExp(String.raw`const haltedRetry = ${SITE};\s*if \(haltedRetry !== null\) return haltMidRun\(haltedRetry, attempts\);\s*lines\.push\('  asking for the independent review once more, of the same candidate; no correction is spent'\);\s*reviewed = dispatchReview\(reviewed\.candidateDigest, reviewed\.assignedDigest\);`),
  // The first wrapper call is the initial dispatch, made unconditionally right after the wrapper it calls.
  runnerFirstDispatch: /\}\);\s*let reviewed = dispatchReview\(\);/,
  runnerDegraded: new RegExp(String.raw`const degradedContinuation = \(candidate: LoopStop, cause: GatekeeperUnavailabilityCause\): DegradedOutcome => \{\s*const haltedDegraded = ${SITE};\s*if \(haltedDegraded !== null\) \{\s*lines\.push\('  degraded mode REFUSED: the platform stop is engaged; nothing was authorised and no grant was spent'\);\s*return \{ kind: 'REFUSED', reasons: haltedDegraded \};\s*\}`),
  runnerReceipts: /const payForPendingOwnerGates = \(\): boolean => \{\s*if \(platformStopRefusal\(sys, stopDir\) !== null\) \{\s*lines\.push\('  no owner receipt was spent: the platform stop is engaged'\);\s*return false;\s*\}/,
  runnerContinuation: new RegExp(String.raw`const runContinuation = \(\): ContinuationResult => \{\s*const haltedContinuation = ${SITE};\s*if \(haltedContinuation !== null\) \{\s*lines\.push\('  no technical continuation: the platform stop is engaged', \.\.\.haltedContinuation\.map\(\(l\) => \`    \$\{l\}\`\)\);\s*return \{ kind: 'REFUSED', detail: 'the platform stop is engaged, so nothing was committed or pushed' \};\s*\}`),
  runnerFinal: new RegExp(String.raw`const haltedAtEnd = ${SITE};\s*if \(haltedAtEnd !== null\) \{\s*return haltMidRun\(`),
  runnerHalt: /const haltMidRun = \(refusal: readonly string\[\], attempt: number\): RunResult => \{\s*options\.onWorkState\?\.\(\{\s*state: 'BLOCKED',[\s\S]{0,300}?ownerRequired: true,\s*\}\);\s*return refused\(\[\.\.\.lines, \.\.\.refusal\]\);/,
  runnerExecutorDir: "platformStopStateDir: stopDir,",
  // PS-3
  closurePrepare: new RegExp(String.raw`export function closurePrepare\(ctx: CommandContext, flags: Flags\): CommandResult \{\s*const \{ sys, root \} = ctx;\s*${ENTRY_SYS}`),
  closureRequest: new RegExp(String.raw`export function closureRequest\(ctx: CommandContext, flags: Flags, makeDeps\?: MakeClosureDeps\): CommandResult \{\s*const \{ sys, root \} = ctx;\s*${ENTRY_SYS}`),
  closureResume: new RegExp(String.raw`export function closureResume\(ctx: CommandContext, flags: Flags, ownerWait: OwnerCommitWaitPorts = \{\}\): CommandResult \{\s*const \{ sys, root \} = ctx;\s*${ENTRY_SYS}`),
  closureBeforeAsk: /const haltedBeforeAsk = platformStopRefusal\(sys, platformStopDirOf\(ctx\)\);\s*if \(haltedBeforeAsk !== null\) return fail\(2,[\s\S]{0,200}?\);\s*const turn: ClosureTurnResult =/,
  closureBeforeCommit: /const haltedBeforeCommit = platformStopRefusal\(sys, platformStopDirOf\(ctx\)(?:, [A-Z_]+)?\);\s*if \(haltedBeforeCommit !== null\) \{\s*return fail\(2,[\s\S]{0,300}?\}\s*if \(modeResolution\.mode !== 'unattended' \|\| !closureCommitGrant/,
  closureBeforeClose: /const haltedBeforeClose = platformStopRefusal\(sys, platformStopDirOf\(ctx\)(?:, [A-Z_]+)?\);\s*if \(haltedBeforeClose !== null\) \{\s*return fail\(2,[\s\S]{0,300}?\}\s*const advanced = phaseCommand\(/,
  phaseNew: new RegExp(String.raw`function phaseNew\(ctx: CommandContext, flags: Flags\): CommandResult \{\s*const \{ sys, root \} = ctx;\s*${ENTRY}`),
  phaseAdvance: new RegExp(String.raw`function phaseAdvance\(ctx: CommandContext, flags: Flags\): CommandResult \{\s*const \{ sys, root \} = ctx;\s*${ENTRY}`),
  planDraft: PLAN_FN("draft"),
  planActivate: PLAN_FN("activate"),
  planApprove: PLAN_FN("approve"),
  planDecide: PLAN_FN("decide"),
  reconcile: new RegExp(String.raw`export function reconcile\(ctx: CommandContext, flags: Flags, seams: ReconcileSeams = \{\}\): CommandResult \{\s*${ENTRY}`),
  runEntry: new RegExp(String.raw`export function run\(ctx: CommandContext, flags: Flags\): CommandResult \{\s*${ENTRY}`),
  continueEntry: new RegExp(String.raw`export function continueCommand\(ctx: CommandContext, flags: Flags, ownerWait: OwnerCommitWaitPorts = \{\}\): CommandResult \{\s*${ENTRY}`),
  runLoopDir: /runLoop\(ctx\.sys, ctx\.root, \{\s*platformStopStateDir: platformStopDirOf\(ctx\),/,
  // PS-4
  deciderSuspended: /requiredScope: DelegableScope = GATEKEEPER_REVIEW_SCOPE,\s*platformStopStateDir\?: string \| null,\s*\): DelegatedDeciderResolution \{\s*const stopped = delegationSuspension\(sys, platformStopStateDir\);\s*if \(stopped !== null\) return \{ ok: false, problems: stopped \};/,
  suspensionCheck: /function delegationSuspension\(sys: System, platformStopStateDir: string \| null \| undefined\): readonly string\[\] \| null \{\s*const stopped = platformStopRefusal\(sys, platformStopStateDir\);\s*return stopped === null \? null : \[/,
  technicalSuspended: /\): TechnicalDelegationState \{\s*const suspended = delegationSuspension\(sys, platformStopStateDir\);\s*if \(suspended !== null\) \{/,
  closureCommitSuspended: /\): ClosureCommitDelegationState \{\s*const suspended = delegationSuspension\(sys, platformStopStateDir\);\s*if \(suspended !== null\) return \{ granted: false, problems: suspended \};/,
  spendRefused: /platformStopStateDir\?: string \| null,\s*\): SpendAdmission \{\s*const stopped = platformStopRefusal\(sys, platformStopStateDir\);\s*if \(stopped !== null\) return \{ allowed: false,[\s\S]{0,200}?\};\s*return underCostLedgerLock<SpendAdmission>\(/,
  continuationRefused: /export function runTechnicalContinuation\(sys: System, request: ContinuationRequest\): ContinuationOutcome \{\s*const stopped = platformStopRefusal\(sys, request\.platformStopStateDir\);\s*if \(stopped !== null\) return refuse\(/,
  recordsRefused: /platformStopStateDir\?: string \| null,\s*\): OwnRecordsOutcome \{\s*const stopped = platformStopRefusal\(sys, platformStopStateDir\);\s*if \(stopped !== null\) \{\s*return \{ kind: 'REFUSED',/,
  // PS-5
  bridgeEngages: /function stopWork\(deps: BridgeDeps\): ReturnType<typeof engagePlatformStop> \{\s*return engagePlatformStop\(deps\.ctx\.sys, deps\.stateDir,/,
  bridgeError: /if \(verdict\.operation === 'stop-work'\) \{\s*const engaged = stopWork\(deps\);\s*return ok\(request, toolResult\(engaged\.lines, engaged\.kind === 'FAILED'\)\);/,
  sidecarCheck: /const halted = controlCenterVerbRefusal\(agentSystem, check\.request\.verb\);\s*if \(halted !== null\) \{\s*emit\(2, halted, check\.request\.verb\);/,
  sidecarImport: /setGovernanceEngines, controlCenterVerbRefusal \} from '@projectos\/agent';/,
  ccVerbs: "export const CONTROL_CENTER_VERBS_UNDER_STOP: readonly string[] = ['refresh', 'project.select', 'run.stop'];",
  ccGate: /if \(CONTROL_CENTER_VERBS_UNDER_STOP\.includes\(verb\)\) return null;\s*return platformStopRefusal\(sys, stateDir\);/,
  // PS-6
  absentRunning: "if (read.kind === 'absent') return null;",
  liftedRunning: "if (read.kind === 'ok' && read.record.state === 'lifted') return null;",
  invalidJson: "return { why: 'it is not valid JSON' };",
  invalidRecord: "return record === null ? { why: 'it is not a valid platform stop record' } : { record };",
  invalidUnreadable: "if ('why' in parsed) return { kind: 'unreadable', path, why: parsed.why };",
  unreadableFile: "return present ? { kind: 'unreadable', path, why: 'it exists or is unreachable, but could not be read' } : { kind: 'absent', path };",
  unreachableProbe: "present = sys.exists(path) || !definitelyAbsent(path);",
  enoentOnly: "if ((error as { code?: unknown }).code !== 'ENOENT') return false;",
  schemaChecked: "if (r['schemaVersion'] !== PLATFORM_STOP_SCHEMA_VERSION) return null;",
  stateChecked: "if (r['state'] !== 'engaged' && r['state'] !== 'lifted') return null;",
  historyChecked: "if (!(r['history'] as unknown[]).every(validEvent)) return null;",
  projectChecked: "if (!('project' in r) || !validProject(r['project'])) return null;",
  liftNamesStop: "if (r['liftedStopId'] !== r['stopId']) return null;",
  liftNamesCommit: "if (typeof r['liftCommit'] !== 'string' || !/^[0-9a-f]{40}$/.test(r['liftCommit'])) return null;",
  // PS-7
  unresolvable: "if (stateDir === null || stateDir.trim() === '') return { kind: 'unresolvable' };",
  unresolvableRefuses: /if \(read\.kind === 'unresolvable'\) \{\s*return \[\s*`REFUSED \(PLATFORM_STOP_UNVERIFIABLE\)/,
  contextNull: "return typeof named === 'string' && named.trim() !== '' ? named : null;",
  // PS-8
  ownerOnly: "const problems = ownerCommitIdentityProblems(identity, owner, null);",
  ownerRefuses: /if \(problems\.length > 0\) \{\s*return liftAnswer\(2, \[\s*`REFUSED \(LIFT_NOT_OWNER_COMMIT\)/,
  committedOwner: "const owner = gc.ok ? committedGovernanceOwner(sys, root, gc.context.planPath) : null;",
  identityOf: "const identity = commitIdentityOf(sys, root, rel);",
  dirtyChecked: "return { state: dirty.stdout.trim() === '' ? 'committed' : 'dirty', commit };",
  committedBytes: "const shown = sys.exec('git', ['-C', root, 'show', `HEAD:./${rel}`]);",
  liftMatches: "if (committed === null || committed['kind'] !== STOP_LIFT_KIND || committed['stopId'] !== stopId) {",
  engagedMatches: "if (read.record.state !== 'engaged' || read.record.stopId !== stopId) {",
  casRead: "return now.kind === 'ok' && now.record.state === 'engaged' && now.record.stopId === stopId",
  casUsed: "{ stillApplies: stillEngaged },",
  // PS-10
  statementText: [
    "'This stop covers this Windows account on this machine. It does NOT reverse completed external effects: '",
    "'commits already pushed, paid provider calls already made, messages already sent and payments already '",
    "'made all stand. A worker process that is already running is not interrupted; only the next check of its '",
    "'run stops it. The ProjectOS Host service is not touched. Lifting it is an owner-intent check — a git name '",
    "'match plus the stop id retyped in a terminal — not cryptographic proof of the owner; a later phase adds '",
    "'Windows Hello. Anything running as this Windows account can remove or rewrite this record, or type the '",
    "'confirmation for you; the stop restrains ProjectOS commands, not git or agents run directly.'",
  ],
  unknownSubcommand: "return fail(1, [`Unknown 'stop' subcommand: ${sub}`, '', ...USAGE, '', PLATFORM_STOP_STATEMENT]);",
  liftAnswer: /function liftAnswer\(code: number, lines: readonly string\[\]\): CommandResult \{\s*return \{ code, lines: \[\.\.\.lines, PLATFORM_STOP_STATEMENT\] \};/,
  liftHint: "export const STOP_LIFT_HINT = '  - a person lifts this with `projectos stop lift` in a terminal';",
  // PS-11
  recordWrite: "sys.writeText(temporary, `${JSON.stringify(next, null, 2)}\\n`);",
  recordTemp: "const temporary = `${path}.tmp`;",
  recordPath: "const path = platformStopPath(stateDir);",
  liftWrite: "sys.writeText(abs, liftRequestText(stopId, sys.now()));",
  liftAbs: "const abs = join(root, rel);",
  liftRel: "const rel = stopLiftRelPath(stopId) as string;",
  liftsDir: "export const STOP_LIFTS_REL = '.projectops/stop-lifts';",
  liftRelFn: "return isStopId(stopId) ? `${STOP_LIFTS_REL}/${stopId}.json` : null;",
  stopIdShape: "const STOP_ID = /^STOP-[0-9TZ]{8,16}-[0-9a-f]{12}$/;",
  // PS-13
  confirmAsked: "const confirmation = confirm(stopId);",
  confirmParam: "confirm: StopLiftConfirm = terminalStopLiftConfirm(),",
  terminalHint: "'  - use PowerShell or Windows Terminal (Git Bash/mintty gives no terminal)',",
  confirmTerminal: /if \(confirmation\.kind !== 'typed'\) \{\s*return liftAnswer\(2, \[\s*'REFUSED \(LIFT_NEEDS_A_TERMINAL\)/,
  confirmExact: /if \(confirmation\.text !== stopId\) \{\s*return liftAnswer\(2,/,
  ttyBoth: "if (t.stdinIsTTY !== true || t.stdoutIsTTY !== true) return { kind: 'no-terminal' };",
  ttyFromProcess: "return { stdinIsTTY: process.stdin.isTTY === true, stdoutIsTTY: process.stdout.isTTY === true, ask: askTerminal };",
  // PS-14
  commitPaths: "const shown = sys.exec('git', ['-C', root, 'show', '--no-renames', '--name-only', '--format=', commit]);",
  commitAlone: "if (touched === null || touched.paths.length !== 1 || touched.paths[0] !== expected) {",
  commitPrefix: "const expected = `${touched?.prefix ?? ''}${rel}`;",
  // PS-15
  bindingAsked: "const binding = projectBindingProblem(ctx, read.record);",
  bindingRefuses: "if (binding !== null) return liftAnswer(2, ['REFUSED (LIFT_WRONG_PROJECT): the stop stays engaged.', ...binding, ...asIgnored(flags)]);",
  bindingSameProject: "if (at === null || at.projectId !== bound.projectId || at.planId !== bound.planId || !sameStopPath(at.root, bound.root)) {",
  bindingUnboundRefuses: /if \(record\.project === null\) \{\s*return \[/,
  bindingRootGone: "if (!ctx.sys.exists(bound.root)) {",
  engageBinds: "...stopBindingFor(ctx.sys, ctx.root, platformStopInstallRootOf(ctx)),",
  bridgeBinds: "...stopBindingFor(deps.ctx.sys, deps.ctx.root, platformStopInstallRootOf(deps.ctx)),",
  bindingInstallation: "const installation = governedProjectAt(sys, installRoot);",
  bindingUnboundRecorded: "return { project: null, projectUnbound: `${here.problem}; and the ProjectOS installation project: ${installation.problem}` };",
  // PS-16
  honestDefault: "consequence: string = STOP_NOTHING_DONE,",
  honestEnd: "const haltedAtEnd = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);",
  honestReviewer: "const haltedReviewer = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);",
  honestDispatch: "const haltedDispatch = platformStopRefusal(sys, stopDir, attempts === 0 ? STOP_NOTHING_DONE : STOP_AFTER_WORK);",
  honestAsk: "const haltedBeforeCommit = platformStopRefusal(sys, platformStopDirOf(ctx), STOP_AFTER_ASK);",
  honestClose: "const haltedBeforeClose = platformStopRefusal(sys, platformStopDirOf(ctx), STOP_AFTER_OWNER_COMMIT);",
  // PS-17
  actCommit: /const stoppedBeforeCommit = platformStopRefusal\(sys, request\.platformStopStateDir, STOP_BEFORE_ACT\);\s*if \(stoppedBeforeCommit !== null\) return refuse\([^\n]*\n\s*const staged = sys\.exec\('git', \['--literal-pathspecs', '-C', root, 'add', '--', \.\.\.paths\]\);/,
  actPush: /const stoppedBeforePush = platformStopRefusal\(sys, request\.platformStopStateDir, STOP_BEFORE_ACT\);\s*if \(stoppedBeforePush !== null\) return refuse\([^\n]*\n\s*const pushed = sys\.exec\('git', \['-C', root, 'push',/,
  actMerge: /const stoppedBeforeMerge = platformStopRefusal\(sys, request\.platformStopStateDir, STOP_BEFORE_ACT\);\s*if \(stoppedBeforeMerge !== null\) return refuse\([^\n]*\n\s*const merged = sys\.exec\('git', \[/,
  actRecordsEntry: /export function commitOwnRecords\(sys: System, request: OwnRecordsCommitRequest\): OwnRecordsOutcome \{\s*const stoppedAtEntry = platformStopRefusal\(sys, request\.platformStopStateDir\);\s*if \(stoppedAtEntry !== null\) \{/,
  actRecordsCommit: /const stoppedBeforeRecordsCommit = platformStopRefusal\(sys, request\.platformStopStateDir, STOP_BEFORE_ACT\);\s*if \(stoppedBeforeRecordsCommit !== null\) return refuseNow\([^\n]*\n\s*const staged = sys\.exec\('git', \['--literal-pathspecs', '-C', root, 'add'/,
  actRecordsPush: /const stoppedBeforeRecordsPush = platformStopRefusal\(sys, request\.platformStopStateDir, STOP_AFTER_COMMIT\);\s*if \(stoppedBeforeRecordsPush !== null\) \{[\s\S]{0,300}?\}\s*const pushed = sys\.exec\('git', \['-C', root, 'push',/,
  actRecordsDir: /closureCommit: resolveClosureCommitDelegation\(sys, root, programme\) \} : \{\}\),\s*platformStopStateDir,\s*\}\);/,
  // PS-18
  stagedRead: "const staged = sys.readText(temporary);",
  stagedChecked: "if (stagedRecord === null || 'why' in stagedRecord || stagedRecord.record.stopId !== next.stopId || stagedRecord.record.state !== next.state) {",
  casAsked: "const changed = opts.stillApplies?.() ?? null;",
  asideMove: "if (opts.aside !== undefined && !sys.renameFile(path, opts.aside)) {",
  recordMove: "if (!sys.renameFile(temporary, path)) {",
  asideRestore: "if (opts.aside !== undefined) sys.renameFile(opts.aside, path);",
  // PS-19
  osHome: "home = os.userInfo().homedir;",
  osAgrees: "return sameStopPath(derived, configured) ? derived : null;",
  osDefaultDir: "if (!('platformStopStateDir' in ctx)) return defaultPlatformStopStateDir();",
  osDefaultParam: "stateDir: string | null | undefined = defaultPlatformStopStateDir(),",
  // PS-20 (contract 8, P1): the sectioned review's stop. Each anchor is code (the scanner), so a string or comment cannot stand in.
  haltCheckRunner: "haltCheck: () => platformStopRefusal(sys, stopDir, STOP_AFTER_WORK),",
  reviewObject: "runIndependentReview(sys, root, {",
  dispatchOpen: "const dispatchReview = (expectedCandidateDigest?: string, expectedAssignedDigest?: string) =>",
  firstCall: "let reviewed = dispatchReview();",
  haltedReturn: "if (!reviewed.ok && reviewed.halted !== undefined) return haltMidRun(reviewed.halted, attempts);",
  retryBranch: "if (!reviewed.ok && reviewed.retryable === true && reviewed.candidateDigest !== undefined) {",
  sectionLoop: "for (const [i, section] of plan.sections.entries()) {",
  sectionSession: "const one = session(instruction, nonce);",
  afterAttemptHead: "if (got === null) return { ok: false, problems: [",
  afterAttempt: "if (got === null) return { ok: false, problems: [`${named} was not obtained`], log };",
  // Contract 8 (P1, H1-H4): each UNINTERRUPTED executable sequence, matched by sequenceAt on comment-blanked text. The parts are
  // consecutive statements with whitespace only between them, so a conditional wrapper, a brace or an extra token breaks the match.
  // H1 (C8-01): the review object of the first dispatch, from its opening through its third property. Every property between the
  // opening and the stop check is a part, so no conditional wrapper can sit anywhere inside the object (a wrapper that encloses only
  // the kept-sections spread, the check and the digest spread leaves the sequence broken at its opening). The check is part 11.
  // A smaller pin that starts at the kept-sections spread would let a wrapper open above it and still hold the three properties.
  haltSequence: [
    "runIndependentReview(sys, root, {",
    "sessionId,",
    "brief,",
    "implementer: resolution.worker,",
    "reviewer: resolveReviewer(context, options.adapters ?? BUILT_IN_ADAPTERS),",
    "outstanding: outstandingIndependent,",
    "now: sys.now(),",
    "earlierFindings: earlierReviewFindings,",
    "...(earlierFromSections ? { earlierFromSections: true } : {}),",
    "...(reviewOnlyOn !== null ? { heldToCandidateDigest: reviewOnlyOn.reviewedCandidateDigest, dispositionsRequired: true } : {}),",
    "...(reviewOnlyOn !== null && keptSectionsDir !== null ? { keptSections: { dir: keptSectionsDir } } : {}),",
    "haltCheck: () => platformStopRefusal(sys, stopDir, STOP_AFTER_WORK),",
    "...(expectedCandidateDigest !== undefined ? { expectedCandidateDigest } : {}),",
  ],
  // H2: the first dispatch, its log line, and the first halted return, with nothing between them.
  firstSequence: [
    "let reviewed = dispatchReview();",
    "if (reviewed.log !== undefined) lines.push(...reviewed.log);",
    "if (!reviewed.ok && reviewed.halted !== undefined) return haltMidRun(reviewed.halted, attempts);",
  ],
  // H3: the attempt loop's opening, the stop check, and its refusal, with nothing between them.
  attemptSequence: [
    "for (let attempt = 1; attempt <= 2 && got === null; attempt += 1) {",
    "const halted = input.haltCheck?.() ?? null;",
    "if (halted !== null) return { ok: false, problems: [`the review was stopped before ${named} was asked for; nothing is credited`], halted, log };",
  ],
  // H4: the result is returned from `try`, and `finally` holds the one cleanup statement and nothing else.
  finallySequence: [
    "return sectioned();",
    "} finally {",
    "if (keptDir !== null) releasePassLock(sys, keptDir, input.sessionId);",
    "}",
  ],
  // H5 (contract 8, F21; GC9-01): where a kept section was taken, the stop is asked once more before the record is written, and the
  // refusal applies only while every completed section is durably kept (`allKept`). The statement that gives the performed reviews,
  // the guard, its check, its refusal, the log line for a record written under an engaged stop, the closing brace and `return write(`
  // are one uninterrupted sequence. It starts at the performed-reviews statement, which occurs once; a guard on its own would not
  // (`if (keptDir !== null) {` recurs).
  beforeWriteSequence: [
    "const performed = requested.filter((r) => done.every((d) => d.record.reviewsPerformed.includes(r)));",
    "if (keptDir !== null) {",
    "const halted = input.haltCheck?.() ?? null;",
    "if (halted !== null && allKept) return { ok: false, problems: ['the review was stopped before its record was written; nothing is credited'], halted, log };",
    "if (halted !== null) log.push('  the record is written although the stop is engaged, because a section could not be kept for a later pass');",
    "}",
    "return write(",
  ],
  // H5 (GC9-01): a section whose kept result could not be saved clears the durable flag, so the record is written under an engaged stop
  // and no answer is lost. The flag is cleared in the not-kept branch, which is not inside the H5 sequence, so it is pinned here.
  // A regex, not sequenceAt: the first part holds a string literal, which the scanner's code-offset lookup does not accept as code.
  // Matched on the comment-blanked text; the log line is one line, so `.*` stops at its own end.
  notKeptSequence: /if \(kept\.kind === 'not-kept'\) \{\s*log\.push\(.*\);\s*allKept = false;\s*\}/,
  tryHead: /\btry \{\s*$/,
};

// V6: every PIN a check consumes must be a defined, non-empty pin, on EVERY access path (`.test`, `.includes`, `.indexOf`,
// `.search`, `.every`, a mutation table, a template), not only through `has`. A missing entry fails loudly here.
const PIN = new Proxy(PIN_TABLE, {
  get(table, name) {
    if (typeof name !== "string") return undefined;
    const value = table[name];
    const defined =
      value instanceof RegExp ||
      (typeof value === "string" && value !== "") ||
      (Array.isArray(value) && value.length > 0 && value.every((p) => typeof p === "string" && p !== ""));
    if (!defined) throw new Error(`PS-0: PIN.${name} is missing or empty; a pin a check consumes must be a non-empty pin`);
    return value;
  },
});

const MUTATIONS = [
  // PS-1
  { name: "cli-gate-removed", rule: "PS-1", rel: CLI_REL, from: "  if (!readOnlyUnderPlatformStop(command, positionals, flags)) {", to: "  if (false) {" },
  { name: "cli-allow-by-default", rule: "PS-1", rel: CLI_REL, from: "    default:\n      return false;\n  }\n}\n\nexport function run(", to: "    default:\n      return true;\n  }\n}\n\nexport function run(" },
  { name: "cli-dry-run-allowed", rule: "PS-1", rel: CLI_REL, from: "    case 'prompt':\n      return true;", to: "    case 'prompt':\n    case 'run':\n      return true;" },
  { name: "cli-closure-resume-allowed", rule: "PS-1", rel: CLI_REL, from: "      return sub === undefined || sub === 'status';\n    case 'phase':", to: "      return true;\n    case 'phase':" },
  { name: "cli-report-write-allowed", rule: "PS-1", rel: CLI_REL, from: "      return flags['phase'] === undefined;", to: "      return true;" },
  // PS-2
  { name: "runner-entry-deleted", rule: "PS-2", rel: RUNNER_REL, from: "  const stoppedAtEntry = platformStopRefusal(sys, stopDir);", to: "  const stoppedAtEntry = null as readonly string[] | null;" },
  { name: "runner-dispatch-deleted", rule: "PS-2", rel: RUNNER_REL, from: "    const haltedDispatch = platformStopRefusal(sys, stopDir, attempts === 0 ? STOP_NOTHING_DONE : STOP_AFTER_WORK);", to: "    const haltedDispatch = null as readonly string[] | null;" },
  { name: "runner-gatekeeper-deleted", rule: "PS-2", rel: RUNNER_REL, from: "    const haltedReview = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);", to: "    const haltedReview = null as readonly string[] | null;" },
  { name: "runner-candidate-deleted", rule: "PS-2", rel: RUNNER_REL, from: "    const haltedCandidate = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);", to: "    const haltedCandidate = null as readonly string[] | null;" },
  { name: "runner-reviewer-deleted", rule: "PS-2", rel: RUNNER_REL, from: "    const haltedReviewer = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);", to: "    const haltedReviewer = null as readonly string[] | null;" },
  { name: "runner-reviewer-stop-not-honoured", rule: "PS-2", rel: RUNNER_REL, from: "    if (haltedReviewer !== null) return haltMidRun(haltedReviewer, attempts);", to: "    if (haltedReviewer !== null && false) return haltMidRun(haltedReviewer, attempts);" },
  { name: "runner-reviewer-started-outside-wrapper", rule: "PS-2", rel: RUNNER_REL, from: "      let reviewed = dispatchReview();", to: "      runIndependentReview(sys, root, {});\n      let reviewed = dispatchReview();" },
  { name: "runner-retry-deleted", rule: "PS-2", rel: RUNNER_REL, from: "        const haltedRetry = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);", to: "        const haltedRetry = null as readonly string[] | null;" },
  { name: "runner-retry-stop-not-honoured", rule: "PS-2", rel: RUNNER_REL, from: "        if (haltedRetry !== null) return haltMidRun(haltedRetry, attempts);", to: "        if (haltedRetry !== null && false) return haltMidRun(haltedRetry, attempts);" },
  { name: "runner-retry-stop-alone-conditional", rule: "PS-2", rel: RUNNER_REL, from: "        const haltedRetry = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);\n        if (haltedRetry !== null) return haltMidRun(haltedRetry, attempts);\n", to: "        if (reviewOnly !== null) {\n        const haltedRetry = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);\n        if (haltedRetry !== null) return haltMidRun(haltedRetry, attempts);\n        }\n" },
  { name: "runner-first-dispatch-conditional", rule: "PS-2", rel: RUNNER_REL, from: "      let reviewed = dispatchReview();", to: "      let reviewed = (reviewOnlyOn === null ? dispatchReview() : undefined) as ReturnType<typeof dispatchReview>;" },
  { name: "runner-reviewer-third-dispatch-unchecked", rule: "PS-2", rel: RUNNER_REL, from: "      if (reviewed.ok) {\n        reviewerRecord = reviewed.record;", to: "      void dispatchReview();\n      if (reviewed.ok) {\n        reviewerRecord = reviewed.record;" },
  { name: "runner-degraded-deleted", rule: "PS-2", rel: RUNNER_REL, from: "    const haltedDegraded = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);", to: "    const haltedDegraded = null as readonly string[] | null;" },
  { name: "runner-receipt-burned", rule: "PS-2", rel: RUNNER_REL, from: "    if (platformStopRefusal(sys, stopDir) !== null) {", to: "    if (false) {" },
  { name: "runner-continuation-deleted", rule: "PS-2", rel: RUNNER_REL, from: "    const haltedContinuation = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);", to: "    const haltedContinuation = null as readonly string[] | null;" },
  { name: "runner-final-deleted", rule: "PS-2", rel: RUNNER_REL, from: "  const haltedAtEnd = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);", to: "  const haltedAtEnd = null as readonly string[] | null;" },
  { name: "runner-halt-reported-as-success", rule: "PS-2", rel: RUNNER_REL, from: "    return refused([...lines, ...refusal]);", to: "    return { ok: true, lines, phaseId, sessionId, stop: null, attempts: attempt };" },
  // P2 (contract 8): the four refusal branches, one inserted call each. Reachable state for each: the platform stop is engaged
  // when the branch is entered. Before: the branch logs and returns; nothing is spent. After: the inserted statement runs under
  // the stop, and its named effect is the difference. Each inserted statement is compiler-valid in its scope (TypeScript, strict:
  // no new diagnostic). The complete shape pins also refuse a brace moved so the return leaves the guard. That form was tried as a
  // mutation and is NOT added: it fails the compiler (after the unconditional return, the code that follows loses its narrowing),
  // and the brief adds it only where it is compiler-accepted.
  // Reachable: the stop is engaged when the reviewer is asked. Before: return null, no review. After: the branch runs `git fetch`
  // from origin under the stop (an external contact), then returns null. (A paid reviewer turn cannot be called here: its
  // input is built after the guard, so the fetch stands in for an external effect in the branch.)
  { name: "consult-branch-fetches-origin", rule: "PS-2", rel: RUNNER_REL, from: "      lines.push('  the reviewer was not asked: the platform stop is engaged, so nothing was spent', ...haltedReview.map((l) => `    ${l}`));\n      return null;", to: "      lines.push('  the reviewer was not asked: the platform stop is engaged, so nothing was spent', ...haltedReview.map((l) => `    ${l}`));\n      sys.exec('git', ['-C', root, 'fetch', 'origin']);\n      return null;" },
  // Reachable: a stop engaged while degraded mode is asked. Before: refused, no grant spent. After: a commit is made under the stop
  // (standing in for the authority commit a degraded grant records), then refused. The commit moves HEAD under the stop.
  { name: "degraded-branch-commits-under-stop", rule: "PS-2", rel: RUNNER_REL, from: "      lines.push('  degraded mode REFUSED: the platform stop is engaged; nothing was authorised and no grant was spent');\n      return { kind: 'REFUSED', reasons: haltedDegraded };", to: "      lines.push('  degraded mode REFUSED: the platform stop is engaged; nothing was authorised and no grant was spent');\n      sys.exec('git', ['-C', root, 'commit', '--allow-empty', '-m', 'degraded grant under a stop']);\n      return { kind: 'REFUSED', reasons: haltedDegraded };" },
  // Reachable: a stop engaged while a technical owner gate is pending, its receipt committed and ANSWERED, bound to the subject the runner
  // waits on (the live HEAD on a fresh wait, as waitingSubject resolves it). Before: the branch returns false and the receipt stays unspent.
  // After: the branch resolves the same subject, plan owner and unpaid technical gates that the runner resolves further down, and runs
  // consumeAnsweredOwnerGates under the stop, which writes the spent record for that receipt. Both lookups are guarded, so a state with no
  // subject or no committed plan owner runs nothing. (The one-line 'HEAD' subject of the earlier form could never match a receipt, so it spent nothing.)
  { name: "receipts-branch-consumes-under-stop", rule: "PS-2", rel: RUNNER_REL, from: "      lines.push('  no owner receipt was spent: the platform stop is engaged');\n      return false;", to: "      lines.push('  no owner receipt was spent: the platform stop is engaged');\n      const stoppedPending = brief.phase.requiredOwnerGates.filter((g) => (TECHNICAL_ACTIONS as readonly string[]).includes(g)).filter((g) => !paidOwnerGates.has(g));\n      const stoppedSubject = waitingSubject(stoppedPending);\n      const stoppedPlanOwner = committedGovernanceOwner(sys, root, context.planPath);\n      if (stoppedSubject !== null && stoppedPlanOwner !== null) {\n        consumeAnsweredOwnerGates(sys, root, { projectId: context.projectId, phaseId, requiredOwnerGates: stoppedPending, evidenceSubjectHead: stoppedSubject, planOwner: stoppedPlanOwner, alreadyConsumedDecisionIds: [...paidOwnerGates.values()] }, sys.now());\n      }\n      return false;" },
  // Reachable: a stop engaged at the continuation step. Before: REFUSED, nothing pushed. After: `git push origin HEAD` runs under the stop, so a
  // branch reaches the remote while the stop stands (an external effect the stop does not reverse).
  { name: "continuation-pushes-under-stop", rule: "PS-2", rel: RUNNER_REL, from: "      return { kind: 'REFUSED', detail: 'the platform stop is engaged, so nothing was committed or pushed' };", to: "      sys.exec('git', ['-C', root, 'push', 'origin', 'HEAD']);\n      return { kind: 'REFUSED', detail: 'the platform stop is engaged, so nothing was committed or pushed' };" },
  // PS-3
  { name: "closure-prepare-deleted", rule: "PS-3", rel: CLOSURE_REL, from: "export function closurePrepare(ctx: CommandContext, flags: Flags): CommandResult {\n  const { sys, root } = ctx;\n", to: "export function closurePrepare(ctx: CommandContext, flags: Flags): CommandResult {\n  const { sys, root } = ctx;\n  return closureStatus(ctx, flags);\n" },
  { name: "closure-request-before-ask-deleted", rule: "PS-3", rel: CLOSURE_REL, from: "  const haltedBeforeAsk = platformStopRefusal(sys, platformStopDirOf(ctx));", to: "  const haltedBeforeAsk = null as readonly string[] | null;" },
  { name: "closure-request-before-commit-deleted", rule: "PS-3", rel: CLOSURE_REL, from: "  const haltedBeforeCommit = platformStopRefusal(sys, platformStopDirOf(ctx), STOP_AFTER_ASK);", to: "  const haltedBeforeCommit = null as readonly string[] | null;" },
  { name: "closure-resume-before-close-deleted", rule: "PS-3", rel: CLOSURE_REL, from: "  const haltedBeforeClose = platformStopRefusal(sys, platformStopDirOf(ctx), STOP_AFTER_OWNER_COMMIT);", to: "  const haltedBeforeClose = null as readonly string[] | null;" },
  { name: "phase-advance-deleted", rule: "PS-3", rel: PHASE_REL, from: "function phaseAdvance(ctx: CommandContext, flags: Flags): CommandResult {\n  const { sys, root } = ctx;\n  const halted = platformStopRefusal(ctx.sys, platformStopDirOf(ctx));", to: "function phaseAdvance(ctx: CommandContext, flags: Flags): CommandResult {\n  const { sys, root } = ctx;\n  const halted = null as readonly string[] | null;" },
  { name: "phase-new-deleted", rule: "PS-3", rel: PHASE_REL, from: "and `closure resume` calls `phase advance` for a delegated close — none of them through the CLI gate.\n  const halted = platformStopRefusal(ctx.sys, platformStopDirOf(ctx));", to: "and `closure resume` calls `phase advance` for a delegated close — none of them through the CLI gate.\n  const halted = null as readonly string[] | null;" },
  { name: "plan-draft-deleted", rule: "PS-3", rel: PLAN_REL, from: "An authored draft is a paid provider call; a decision is committed; activation materialises a plan.\n  const halted = platformStopRefusal(ctx.sys, platformStopDirOf(ctx));", to: "An authored draft is a paid provider call; a decision is committed; activation materialises a plan.\n  const halted = null as readonly string[] | null;" },
  { name: "plan-decide-deleted", rule: "PS-3", rel: PLAN_REL, from: "function decide(ctx: CommandContext, flags: Record<string, string | boolean>): CommandResult {\n  const halted = platformStopRefusal(ctx.sys, platformStopDirOf(ctx));", to: "function decide(ctx: CommandContext, flags: Record<string, string | boolean>): CommandResult {\n  const halted = null as readonly string[] | null;" },
  { name: "plan-activate-deleted", rule: "PS-3", rel: PLAN_REL, from: "function activate(ctx: CommandContext, flags: Record<string, string | boolean>): CommandResult {\n  const halted = platformStopRefusal(ctx.sys, platformStopDirOf(ctx));", to: "function activate(ctx: CommandContext, flags: Record<string, string | boolean>): CommandResult {\n  const halted = null as readonly string[] | null;" },
  { name: "plan-approve-deleted", rule: "PS-3", rel: PLAN_REL, from: "function approve(ctx: CommandContext, flags: Record<string, string | boolean>): CommandResult {\n  const halted = platformStopRefusal(ctx.sys, platformStopDirOf(ctx));", to: "function approve(ctx: CommandContext, flags: Record<string, string | boolean>): CommandResult {\n  const halted = null as readonly string[] | null;" },
  { name: "reconcile-deleted", rule: "PS-3", rel: RECONCILE_REL, from: "  const halted = platformStopRefusal(ctx.sys, platformStopDirOf(ctx));", to: "  const halted = null as readonly string[] | null;" },
  { name: "run-entry-deleted", rule: "PS-3", rel: RUN_REL, from: "  const halted = platformStopRefusal(ctx.sys, platformStopDirOf(ctx));\n  if (halted !== null) return fail(2, halted);\n  const worker = str(flags, 'worker');", to: "  const worker = str(flags, 'worker');" },
  { name: "continue-entry-deleted", rule: "PS-3", rel: RUN_REL, from: "  const halted = platformStopRefusal(ctx.sys, platformStopDirOf(ctx));\n  if (halted !== null) return fail(2, halted);\n  const dryRun = bool(flags, 'dry-run');\n  const execute = bool(flags, 'execute');\n  if (dryRun === execute) {", to: "  const dryRun = bool(flags, 'dry-run');\n  const execute = bool(flags, 'execute');\n  if (dryRun === execute) {" },
  // PS-4
  { name: "delegation-not-suspended", rule: "PS-4", rel: GK_REL, from: "  const stopped = delegationSuspension(sys, platformStopStateDir);\n  if (stopped !== null) return { ok: false, problems: stopped };", to: "" },
  { name: "suspension-never-fires", rule: "PS-4", rel: GK_REL, from: "  const stopped = platformStopRefusal(sys, platformStopStateDir);\n  return stopped === null ? null : [", to: "  const stopped = null as readonly string[] | null;\n  return stopped === null ? null : [" },
  { name: "spend-admitted-under-stop", rule: "PS-4", rel: GK_REL, from: "  if (stopped !== null) return { allowed: false, reasons: ['no provider call is admitted while the platform stop is engaged', ...stopped] };", to: "" },
  { name: "continuation-under-stop", rule: "PS-4", rel: TC_REL, from: "  const stopped = platformStopRefusal(sys, request.platformStopStateDir);", to: "  const stopped = null as readonly string[] | null;" },
  { name: "records-commit-under-stop", rule: "PS-4", rel: TC_REL, from: "  const stopped = platformStopRefusal(sys, platformStopStateDir);\n  if (stopped !== null) {\n    return { kind: 'REFUSED'", to: "  const stopped = null as readonly string[] | null;\n  if (stopped !== null) {\n    return { kind: 'REFUSED'" },
  // PS-5
  { name: "bridge-claims-without-recording", rule: "PS-5", rel: BRIDGE_REL, from: "    const engaged = stopWork(deps);\n    return ok(request, toolResult(engaged.lines, engaged.kind === 'FAILED'));", to: "    return ok(request, toolResult(['stop requested and recorded'], false));" },
  { name: "sidecar-unchecked", rule: "PS-5", rel: SIDECAR_REL, from: "  const halted = controlCenterVerbRefusal(agentSystem, check.request.verb);", to: "  const halted = null;" },
  { name: "control-center-run-start-allowed", rule: "PS-5", rel: STOP_REL, from: "['refresh', 'project.select', 'run.stop'];", to: "['refresh', 'project.select', 'run.stop', 'run.start'];" },
  { name: "control-center-gate-open", rule: "PS-5", rel: STOP_REL, from: "  if (CONTROL_CENTER_VERBS_UNDER_STOP.includes(verb)) return null;\n  return platformStopRefusal(sys, stateDir);", to: "  return null;" },
  // PS-6
  { name: "malformed-means-running", rule: "PS-6", rel: STOP_REL, from: "  if (read.kind === 'absent') return null;", to: "  if (read.kind === 'absent' || read.kind === 'unreadable') return null;" },
  { name: "invalid-is-absent", rule: "PS-6", rel: STOP_REL, from: "if ('why' in parsed) return { kind: 'unreadable', path, why: parsed.why };", to: "if ('why' in parsed) return { kind: 'absent', path };" },
  { name: "unreadable-file-is-absent", rule: "PS-6", rel: STOP_REL, from: "return present ? { kind: 'unreadable', path, why: 'it exists or is unreachable, but could not be read' } : { kind: 'absent', path };", to: "return { kind: 'absent', path };" },
  { name: "unreachable-is-absent", rule: "PS-6", rel: STOP_REL, from: "present = sys.exists(path) || !definitelyAbsent(path);", to: "present = sys.exists(path);" },
  { name: "any-error-is-absent", rule: "PS-6", rel: STOP_REL, from: "if ((error as { code?: unknown }).code !== 'ENOENT') return false;", to: "void error;" },
  { name: "history-unchecked", rule: "PS-6", rel: STOP_REL, from: "  if (!(r['history'] as unknown[]).every(validEvent)) return null;", to: "" },
  { name: "lift-without-commit-accepted", rule: "PS-6", rel: STOP_REL, from: "    if (typeof r['liftCommit'] !== 'string' || !/^[0-9a-f]{40}$/.test(r['liftCommit'])) return null;", to: "" },
  // PS-7
  { name: "unresolvable-means-running", rule: "PS-7", rel: STOP_REL, from: "return { kind: 'unresolvable' };", to: "return { kind: 'absent', path: '' };" },
  { name: "context-null-falls-back", rule: "PS-7", rel: STOP_REL, from: "return typeof named === 'string' && named.trim() !== '' ? named : null;", to: "return typeof named === 'string' && named.trim() !== '' ? named : defaultPlatformStopStateDir();" },
  { name: "environment-override", rule: "PS-7", rel: STOP_REL, from: "  if (!('platformStopStateDir' in ctx)) return defaultPlatformStopStateDir();", to: "  if (!('platformStopStateDir' in ctx)) return process.env['PROJECTOS_STOP_DIR'] ?? defaultPlatformStopStateDir();" },
  // PS-8
  { name: "implementer-may-lift", rule: "PS-8", rel: STOPCMD_REL, from: "ownerCommitIdentityProblems(identity, owner, null)", to: "ownerCommitIdentityProblems(identity, owner, { name: 'ProjectOS implementer', email: 'projectos-implementer@projectos.invalid' })" },
  { name: "any-committer-may-lift", rule: "PS-8", rel: STOPCMD_REL, from: "  const problems = ownerCommitIdentityProblems(identity, owner, null);", to: "  const problems: string[] = [];" },
  { name: "dirty-lift-accepted", rule: "PS-8", rel: STOPCMD_REL, from: "return { state: dirty.stdout.trim() === '' ? 'committed' : 'dirty', commit };", to: "return { state: 'committed', commit };" },
  { name: "working-tree-lift-record", rule: "PS-8", rel: STOPCMD_REL, from: "const shown = sys.exec('git', ['-C', root, 'show', `HEAD:./${rel}`]);", to: "const shown = { code: 0, stdout: sys.readText(join(root, rel)) ?? '' };" },
  { name: "lift-for-another-stop", rule: "PS-8", rel: STOPCMD_REL, from: " || committed['stopId'] !== stopId) {", to: ") {" },
  { name: "lift-mismatched-engaged-stop", rule: "PS-8", rel: STOPCMD_REL, from: "if (read.record.state !== 'engaged' || read.record.stopId !== stopId) {", to: "if (read.record.state !== 'engaged') {" },
  { name: "owner-from-working-plan", rule: "PS-8", rel: STOPCMD_REL, from: "const owner = gc.ok ? committedGovernanceOwner(sys, root, gc.context.planPath) : null;", to: "const owner = gc.ok ? String((gc.context.plan['governance'] as Record<string, unknown> | undefined)?.['owner'] ?? '') || null : null;" },
  { name: "lift-not-compare-and-swap", rule: "PS-8", rel: STOP_REL, from: "    { stillApplies: stillEngaged },", to: "    {}," },
  // PS-9
  { name: "as-owner-lifts", rule: "PS-9", rel: STOPCMD_REL, from: "  if (git.state === 'uncommitted') return requestOwnerCommit(sys, abs, rel, stopId, flags);", to: "  if (flags['as'] === 'owner') recordPlatformStopLift(sys, stateDir, stopId, 'f'.repeat(40));\n  if (git.state === 'uncommitted') return requestOwnerCommit(sys, abs, rel, stopId, flags);" },
  { name: "as-owner-skips-identity", rule: "PS-9", rel: STOPCMD_REL, from: "  if (problems.length > 0) {", to: "  if (problems.length > 0 && str(flags, 'as') !== 'owner') {" },
  // PS-10
  { name: "statement-softened", rule: "PS-10", rel: STOP_REL, from: "'made all stand. A worker process that is already running is not interrupted; only the next check of its '", to: "'made all stand. A worker that is already running is stopped at once; its '" },
  { name: "statement-overclaims-proof", rule: "PS-10", rel: STOP_REL, from: "'match plus the stop id retyped in a terminal — not cryptographic proof of the owner; a later phase adds '", to: "'match plus the stop id retyped in a terminal — proof of the owner; a later phase adds '" },
  { name: "statement-hides-same-account-reach", rule: "PS-10", rel: STOP_REL, from: "'confirmation for you; the stop restrains ProjectOS commands, not git or agents run directly.'", to: "'confirmation for you.'" },
  { name: "statement-dropped-from-refusal", rule: "PS-10", rel: STOP_REL, from: "    STOP_LIFT_HINT,\n    PLATFORM_STOP_STATEMENT,\n  ];\n}\n\n/**\n * The Control Center", to: "    STOP_LIFT_HINT,\n  ];\n}\n\n/**\n * The Control Center" },
  { name: "statement-dropped-from-lift-answers", rule: "PS-10", rel: STOPCMD_REL, from: "  return { code, lines: [...lines, PLATFORM_STOP_STATEMENT] };", to: "  return { code, lines };" },
  { name: "lift-refusal-bypasses-statement", rule: "PS-10", rel: STOPCMD_REL, from: "    return liftAnswer(2, ['REFUSED (LIFT_CONFIRMATION_MISMATCH):", to: "    return fail(2, ['REFUSED (LIFT_CONFIRMATION_MISMATCH):" },
  { name: "copy-paste-lift-command", rule: "PS-10", rel: STOP_REL, from: "    `  - ${consequence}`,\n    STOP_LIFT_HINT,", to: "    `  - ${consequence}`,\n    `  - lift it: projectos stop lift --stop ${r.stopId}`," },
  // PS-11
  { name: "lift-writes-elsewhere", rule: "PS-11", rel: STOPCMD_REL, from: "sys.writeText(abs, liftRequestText(stopId, sys.now()));", to: "sys.writeText(join(root, '.projectops', 'authority', 'closure-delegation.json'), liftRequestText(stopId, sys.now()));" },
  { name: "lift-commits-itself", rule: "PS-11", rel: STOPCMD_REL, from: "  const written = recordPlatformStopLift(sys, stateDir, stopId, liftCommit);", to: "  sys.exec('git', ['-C', root, 'commit', '-m', 'lift']);\n  const written = recordPlatformStopLift(sys, stateDir, stopId, liftCommit);" },
  { name: "record-removed", rule: "PS-11", rel: STOP_REL, from: "  const changed = opts.stillApplies?.() ?? null;", to: "  sys.removeFile(path);\n  const changed = opts.stillApplies?.() ?? null;" },
  { name: "lift-path-unchecked", rule: "PS-11", rel: STOP_REL, from: "return isStopId(stopId) ? `${STOP_LIFTS_REL}/${stopId}.json` : null;", to: "return `${STOP_LIFTS_REL}/${stopId}.json`;" },
  // PS-12
  { name: "check-asks-git", rule: "PS-12", rel: STOP_REL, from: "  const path = platformStopPath(stateDir);\n  let raw: string | null;", to: "  const path = platformStopPath(stateDir);\n  sys.exec('git', ['rev-parse', 'HEAD']);\n  let raw: string | null;" },
  // PS-13
  { name: "confirmation-skipped", rule: "PS-13", rel: STOPCMD_REL, from: "  const confirmation = confirm(stopId);", to: "  const confirmation = { kind: 'typed' as const, text: stopId };" },
  { name: "no-terminal-accepted", rule: "PS-13", rel: STOPCMD_REL, from: "  if (confirmation.kind !== 'typed') {", to: "  if (false) {" },
  { name: "loose-typed-match", rule: "PS-13", rel: STOPCMD_REL, from: "  if (confirmation.text !== stopId) {", to: "  if (confirmation.kind === 'typed' && confirmation.text.trim().toLowerCase() !== stopId.toLowerCase()) {" },
  { name: "stdin-tty-not-required", rule: "PS-13", rel: STOP_REL, from: "if (t.stdinIsTTY !== true || t.stdoutIsTTY !== true) return { kind: 'no-terminal' };", to: "if (t.stdoutIsTTY !== true) return { kind: 'no-terminal' };" },
  { name: "default-confirms-silently", rule: "PS-13", rel: STOPCMD_REL, from: "confirm: StopLiftConfirm = terminalStopLiftConfirm(),", to: "confirm: StopLiftConfirm = (id: string) => ({ kind: 'typed' as const, text: id })," },
  { name: "context-confirmation-seam", rule: "PS-13", rel: STOPCMD_REL, from: "  const confirmation = confirm(stopId);", to: "  const confirmation = ((ctx as { platformStopConfirm?: StopLiftConfirm }).platformStopConfirm ?? confirm)(stopId);" },
  { name: "no-terminal-hint-dropped", rule: "PS-13", rel: STOPCMD_REL, from: "      '  - use PowerShell or Windows Terminal (Git Bash/mintty gives no terminal)',\n", to: "" },
  // PS-14
  { name: "sweep-commit-accepted", rule: "PS-14", rel: STOPCMD_REL, from: "if (touched === null || touched.paths.length !== 1 || touched.paths[0] !== expected) {", to: "if (touched === null || !touched.paths.includes(expected)) {" },
  { name: "relative-hides-the-sweep", rule: "PS-14", rel: STOPCMD_REL, from: "'show', '--no-renames', '--name-only', '--format=', commit]", to: "'show', '--no-renames', '--name-only', '--relative', '--format=', commit]" },
  { name: "rename-hides-the-decoy", rule: "PS-14", rel: STOPCMD_REL, from: "'show', '--no-renames', '--name-only', '--format=', commit]", to: "'show', '--name-only', '--format=', commit]" },
  // PS-15
  { name: "project-binding-skipped", rule: "PS-15", rel: STOPCMD_REL, from: "  if (binding !== null) return liftAnswer(2, ['REFUSED (LIFT_WRONG_PROJECT): the stop stays engaged.', ...binding, ...asIgnored(flags)]);", to: "" },
  { name: "foreign-root-accepted", rule: "PS-15", rel: STOPCMD_REL, from: " || !sameStopPath(at.root, bound.root)) {", to: ") {" },
  { name: "plan-not-compared", rule: "PS-15", rel: STOPCMD_REL, from: " || at.planId !== bound.planId", to: "" },
  { name: "lift-follows-running-code", rule: "PS-15", rel: STOPCMD_REL, from: "  if (record.project === null) {\n    return [", to: "  if (record.project === null && !sameStopPath(ctx.root, platformStopInstallRootOf(ctx))) {\n    return [" },
  { name: "unbound-reason-swallowed", rule: "PS-15", rel: STOP_REL, from: "return { project: null, projectUnbound: `${here.problem}; and the ProjectOS installation project: ${installation.problem}` };", to: "return { project: null, projectUnbound: null };" },
  { name: "engage-binds-nothing", rule: "PS-15", rel: STOPCMD_REL, from: "    ...stopBindingFor(ctx.sys, ctx.root, platformStopInstallRootOf(ctx)),", to: "    project: null," },
  { name: "unknown-subcommand-without-statement", rule: "PS-10", rel: STOPCMD_REL, from: "...USAGE, '', PLATFORM_STOP_STATEMENT]);", to: "...USAGE]);" },
  // PS-16
  { name: "end-of-run-claims-nothing", rule: "PS-16", rel: RUNNER_REL, from: "  const haltedAtEnd = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);", to: "  const haltedAtEnd = platformStopRefusal(sys, stopDir);" },
  { name: "post-ask-claims-nothing", rule: "PS-16", rel: CLOSURE_REL, from: "  const haltedBeforeCommit = platformStopRefusal(sys, platformStopDirOf(ctx), STOP_AFTER_ASK);", to: "  const haltedBeforeCommit = platformStopRefusal(sys, platformStopDirOf(ctx));" },
  { name: "consequence-ignored", rule: "PS-16", rel: STOP_REL, from: "    `  - ${consequence}`,", to: "    `  - ${STOP_NOTHING_DONE}`," },
  // PS-17
  { name: "commit-not-rechecked", rule: "PS-17", rel: TC_REL, from: "  const stoppedBeforeCommit = platformStopRefusal(sys, request.platformStopStateDir, STOP_BEFORE_ACT);", to: "  const stoppedBeforeCommit = null as readonly string[] | null;" },
  { name: "push-not-rechecked", rule: "PS-17", rel: TC_REL, from: "  const stoppedBeforePush = platformStopRefusal(sys, request.platformStopStateDir, STOP_BEFORE_ACT);", to: "  const stoppedBeforePush = null as readonly string[] | null;" },
  { name: "merge-not-rechecked", rule: "PS-17", rel: TC_REL, from: "  const stoppedBeforeMerge = platformStopRefusal(sys, request.platformStopStateDir, STOP_BEFORE_ACT);", to: "  const stoppedBeforeMerge = null as readonly string[] | null;" },
  { name: "records-commit-not-rechecked", rule: "PS-17", rel: TC_REL, from: "  const stoppedBeforeRecordsCommit = platformStopRefusal(sys, request.platformStopStateDir, STOP_BEFORE_ACT);", to: "  const stoppedBeforeRecordsCommit = null as readonly string[] | null;" },
  { name: "records-push-not-rechecked", rule: "PS-17", rel: TC_REL, from: "  const stoppedBeforeRecordsPush = platformStopRefusal(sys, request.platformStopStateDir, STOP_AFTER_COMMIT);", to: "  const stoppedBeforeRecordsPush = null as readonly string[] | null;" },
  { name: "records-entry-not-checked", rule: "PS-17", rel: TC_REL, from: "  const stoppedAtEntry = platformStopRefusal(sys, request.platformStopStateDir);", to: "  const stoppedAtEntry = null as readonly string[] | null;" },
  // PS-18
  { name: "unverified-temporary", rule: "PS-18", rel: STOP_REL, from: "  if (stagedRecord === null || 'why' in stagedRecord || stagedRecord.record.stopId !== next.stopId || stagedRecord.record.state !== next.state) {", to: "  if (false) {" },
  { name: "damaged-not-restored", rule: "PS-18", rel: STOP_REL, from: "    if (opts.aside !== undefined) sys.renameFile(opts.aside, path);", to: "" },
  { name: "aside-before-staging", rule: "PS-18", rel: STOP_REL, from: "  const temporary = `${path}.tmp`;\n  try {\n    sys.writeText(temporary,", to: "  const temporary = `${path}.tmp`;\n  if (opts.aside !== undefined) sys.renameFile(path, opts.aside);\n  try {\n    sys.writeText(temporary," },
  // PS-19
  { name: "environment-names-the-directory", rule: "PS-19", rel: STOP_REL, from: "  return sameStopPath(derived, configured) ? derived : null;", to: "  return configured;" },
  { name: "environment-home", rule: "PS-19", rel: STOP_REL, from: "    home = os.userInfo().homedir;", to: "    home = os.homedir();" },
  { name: "check-defaults-to-environment", rule: "PS-19", rel: STOP_REL, from: "  stateDir: string | null | undefined = defaultPlatformStopStateDir(),\n  consequence", to: "  stateDir: string | null | undefined = nodeInstallationStateDir(),\n  consequence" },
  // PS-20 (contract 8, P1). A sectioned review is run by runIndependentReview, one session per section and one repeat of a section.
  // Reachable state for every mutation below: the review is sectioned and the stop engages after section 1 has been kept.
  // Before: the stop is asked before section 2's session, a halt is returned as `halted`, and the run halts with nothing credited.
  // The mutation's difference is named in each comment.
  // Reachable: the review is sectioned; a stop engages after the first section. Before: the object given to runIndependentReview carries
  // haltCheck, which is asked before each section session. After: the property is gone, so section 2 starts its session under the stop.
  { name: "halt-check-not-passed", rule: "PS-20", rel: RUNNER_REL, from: "          haltCheck: () => platformStopRefusal(sys, stopDir, STOP_AFTER_WORK),\n", to: "" },
  // Reachable: the same state. Before: haltCheck returns the stop's refusal once the stop is engaged. After: it returns null, so the stop is
  // never seen by the sectioned review and section 2 starts its session under the stop.
  { name: "halt-check-constant-null", rule: "PS-20", rel: RUNNER_REL, from: "haltCheck: () => platformStopRefusal(sys, stopDir, STOP_AFTER_WORK),", to: "haltCheck: () => null," },
  // Reachable: the first dispatch of the sectioned review returns the stop's refusal (ok: false, halted set, not retryable). Before: the run
  // halts (haltMidRun) on that refusal. After: the return is gone, so the refusal falls to the ordinary review-failure path below.
  { name: "first-halted-return-removed", rule: "PS-20", rel: RUNNER_REL, from: "      if (!reviewed.ok && reviewed.halted !== undefined) return haltMidRun(reviewed.halted, attempts);\n      // ONE MORE,", to: "      // ONE MORE," },
  // Reachable: the same first-dispatch refusal, and the retry branch is not entered (a halted result is not retryable). Before: halts at the
  // first return. After: the return sits inside the retry branch, which such a result never enters, so the refusal is not honoured.
  { name: "first-halted-return-moved-into-retry", rule: "PS-20", rel: RUNNER_REL, edits: [
    { from: "      if (!reviewed.ok && reviewed.halted !== undefined) return haltMidRun(reviewed.halted, attempts);\n      // ONE MORE,", to: "      // ONE MORE," },
    { from: "        const haltedRetry = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);", to: "        if (!reviewed.ok && reviewed.halted !== undefined) return haltMidRun(reviewed.halted, attempts);\n        const haltedRetry = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);" },
  ] },
  // Reachable: the stop engages before section 2 (it is engaged once section 1 is kept). Before: the check precedes section 2's session, so
  // the run halts with no worker started for section 2. After: the check is placed after section 2's session of the same attempt, so a
  // worker session runs under the stop; the halt follows and nothing is credited, but the dispatch has happened.
  { name: "section-check-after-session", rule: "PS-20", rel: INDEP_REL, edits: [
    { from: "      const halted = input.haltCheck?.() ?? null;\n      if (halted !== null) return { ok: false, problems: [`the review was stopped before ${named} was asked for; nothing is credited`], halted, log };\n", to: "" },
    { from: "      const one = session(instruction, nonce);\n", to: "      const one = session(instruction, nonce);\n      const halted = input.haltCheck?.() ?? null;\n      if (halted !== null) return { ok: false, problems: [`the review was stopped before ${named} was asked for; nothing is credited`], halted, log };\n" },
  ] },
  // Reachable: the stop engages before section 2's session. Before: the refusal returns and the session is never dispatched. After: the check's
  // refusal is logged and the loop goes on, so a worker session starts under the stop.
  { name: "section-check-result-ignored", rule: "PS-20", rel: INDEP_REL, from: "      if (halted !== null) return { ok: false, problems: [`the review was stopped before ${named} was asked for; nothing is credited`], halted, log };", to: "      if (halted !== null) log.push(`  the review was stopped before ${named}; the stop is not honoured`);" },
  // Reachable: a section's first attempt returns with no answer, so attempt 2 runs, and the stop engages during attempt 1. Before: the check runs
  // before each attempt, so attempt 2 is refused. After: the check runs once, before the attempt loop, so attempt 2 starts its session under the stop.
  { name: "section-check-hoisted-above-attempts", rule: "PS-20", rel: INDEP_REL, edits: [
    { from: "      const halted = input.haltCheck?.() ?? null;\n", to: "" },
    { from: "    let got: Extract<SessionResult, { ok: true }> | null = null;\n", to: "    const halted = input.haltCheck?.() ?? null;\n    let got: Extract<SessionResult, { ok: true }> | null = null;\n" },
  ] },
  // Reachable: the stop engages before section 2. Before: the refusal carries `halted`, and the runner halts on it (haltMidRun). After: the
  // refusal has no `halted`, so the runner takes its ordinary review-failure branch (REVIEW_OUTSTANDING, the review's problems as the reason)
  // and the run is not halted by the stop at that point.
  { name: "halted-dropped-from-refusal", rule: "PS-20", rel: INDEP_REL, from: "      if (halted !== null) return { ok: false, problems: [`the review was stopped before ${named} was asked for; nothing is credited`], halted, log };", to: "      if (halted !== null) return { ok: false, problems: [`the review was stopped before ${named} was asked for; nothing is credited`], log };" },
  // Reachable: the stop engages before section 2, and the review is sectioned. Before: `return sectioned();` passes the result, halted included, to
  // the runner. After: the result is re-wrapped without `halted`, so the runner treats the stop as an ordinary failure.
  { name: "sectioned-result-rewrapped-without-halted", rule: "PS-20", rel: INDEP_REL, from: "    return sectioned();", to: "    const result = sectioned();\n    if (!result.ok) return { ok: false, problems: result.problems, ...(result.log === undefined ? {} : { log: result.log }) };\n    return result;" },
  // Contract 8 (P1, H1). Reachable: an ORDINARY sectioned review (reviewOnlyOn null, so the conditional spread is false), and the stop engages
  // after section 1. Before: the review object carries haltCheck, which is asked before section 2's session. After: the property sits in a
  // conditional spread that is empty here, so section 2 starts its session under the stop. Compiler-accepted (the spread is typed as optional).
  { name: "halt-check-conditional-spread", rule: "PS-20", rel: RUNNER_REL, from: "          haltCheck: () => platformStopRefusal(sys, stopDir, STOP_AFTER_WORK),\n", to: "          ...(reviewOnlyOn !== null ? {\n          haltCheck: () => platformStopRefusal(sys, stopDir, STOP_AFTER_WORK),\n          } : {}),\n" },
  // Contract 8 (P1, H2). Reachable: an ORDINARY sectioned review whose first dispatch returns the stop's refusal (ok false, halted set, not
  // retryable). Before: the run halts (haltMidRun) on that refusal. After: the return is taken only in a review-only pass, so an ordinary
  // review's refusal falls through to the ordinary review-failure path. Compiler-accepted.
  { name: "first-halted-return-conditional", rule: "PS-20", rel: RUNNER_REL, from: "      if (!reviewed.ok && reviewed.halted !== undefined) return haltMidRun(reviewed.halted, attempts);\n      // ONE MORE,", to: "      if (reviewOnlyOn !== null)\n      if (!reviewed.ok && reviewed.halted !== undefined) return haltMidRun(reviewed.halted, attempts);\n      // ONE MORE," },
  // Contract 8 (P1, H3). Reachable: section 1's attempt 1 gives no answer (retryable), so attempt 2 runs, and the stop engages during attempt 1.
  // Before: the check runs before each attempt, so attempt 2 is refused and nothing is dispatched under the stop. After: the check runs on
  // attempt 1 only, so attempt 2 starts its reviewer session under the stop. Compiler-accepted (`attempt` is the loop's counter).
  { name: "section-check-attempt-one-only", rule: "PS-20", rel: INDEP_REL, from: "      const halted = input.haltCheck?.() ?? null;\n      if (halted !== null) return { ok: false, problems: [`the review was stopped before ${named} was asked for; nothing is credited`], halted, log };\n", to: "      if (attempt === 1) {\n      const halted = input.haltCheck?.() ?? null;\n      if (halted !== null) return { ok: false, problems: [`the review was stopped before ${named} was asked for; nothing is credited`], halted, log };\n      }\n" },
  // Contract 8 (P1, H4, Codex). Reachable: a sectioned review halted by the stop (its result carries halted). Before: `return sectioned();`
  // hands the halted result to the runner, which halts. After: the `finally` return replaces the pending result, since a return in finally
  // overrides a return in try, so the runner sees a plain failure and the halt is lost. It is the same for every successful review, which
  // would be reported as a failure. Compiler-accepted.
  { name: "sectioned-finally-returns-failure", rule: "PS-20", rel: INDEP_REL, from: "    if (keptDir !== null) releasePassLock(sys, keptDir, input.sessionId);\n", to: "    if (keptDir !== null) releasePassLock(sys, keptDir, input.sessionId);\n    return { ok: false, problems: ['the sectioned review failed'] };\n" },
  // Contract 8 (P1, H4, Gemini). Reachable: an ordinary sectioned review (no kept sections, keptDir null) halted by the stop before section 2.
  // Before: `return sectioned();` passes the halted result on. After: the result is re-wrapped without `halted` on that path only, so the
  // runner takes its ordinary review-failure branch instead of halting on the stop. Compiler-accepted.
  { name: "sectioned-result-rewrapped-when-not-kept", rule: "PS-20", rel: INDEP_REL, from: "    return sectioned();", to: "    if (keptDir !== null) return sectioned();\n    const res = sectioned();\n    return res.ok ? res : { ok: false, problems: res.problems, ...(res.log === undefined ? {} : { log: res.log }) };" },
  // Contract 8 (P1, H1). Reachable: an ORDINARY sectioned review (reviewOnlyOn null), the stop engaged after section 1. Before: haltCheck is the stop's
  // check, asked before section 2. After: a later conditional spread in the same object sets haltCheck to a check that never refuses, so section 2
  // starts its session under the stop. The H1 sequence is untouched (the spread sits after the pinned three), so only the count of `haltCheck` as
  // code refuses it. (An unconditional spread of the same property is a compile error, TS2783, so the override is conditional.) Compiler-accepted.
  { name: "halt-check-overridden-by-later-spread", rule: "PS-20", rel: RUNNER_REL, from: "          ...(expectedAssignedDigest !== undefined ? { expectedAssignedDigest } : {}),\n", to: "          ...(expectedAssignedDigest !== undefined ? { expectedAssignedDigest } : {}),\n          ...(reviewOnlyOn === null ? { haltCheck: () => null } : {}),\n" },
  // Contract 8 (P1, H4). Reachable: any sectioned review. Before: `sectioned()` runs once, and its result is returned from `try`. After: a call
  // placed before `try` runs the whole sectioned review (its reviewer sessions) and its result is discarded, then the review runs again, so every
  // section is dispatched twice. The `try {` head, the `return sectioned();` line and the finally sequence are all unchanged, so only the count
  // of `sectioned(` as code refuses it. Compiler-accepted.
  { name: "sectioned-called-twice", rule: "PS-20", rel: INDEP_REL, from: "  try {\n    return sectioned();", to: "  void sectioned();\n  try {\n    return sectioned();" },
  // F21 (contract 8, H5). Reachable: a review-only pass in which every section is kept (or the last live section ended while the stop was
  // engaged), with the stop engaged before the record is written. Before: the guard asks the stop, and the refusal (halted set) ends the review
  // with no record written. After: the guard is gone, so `return write(` writes the reviewer record and the evidence under an engaged stop.
  // Compiler-accepted (the guard is an ordinary statement).
  // GC9-01 state: a review-only pass in which every section is durably kept (or, after the fix, one could not be kept and the record is
  // written anyway), and the stop is engaged before the record is written. Before: the guard asks the stop and refuses with `halted` while
  // every section is kept. After: the guard is gone, so `return write(` writes the reviewer record and the evidence under an engaged stop.
  { name: "pre-write-check-removed", rule: "PS-20", rel: INDEP_REL, from: "  if (keptDir !== null) {\n    const halted = input.haltCheck?.() ?? null;\n    if (halted !== null && allKept) return { ok: false, problems: ['the review was stopped before its record was written; nothing is credited'], halted, log };\n    if (halted !== null) log.push('  the record is written although the stop is engaged, because a section could not be kept for a later pass');\n  }\n", to: "" },
  // GC9-01 state (as above), with every section durably kept. Before: the refusal carries `halted`, so the runner halts on the stop. After: the
  // refusal has no `halted`, so the review returns an ordinary failure, and the runner does not see the stop from it. Nothing is written either way.
  { name: "pre-write-refusal-without-halted", rule: "PS-20", rel: INDEP_REL, from: "    if (halted !== null && allKept) return { ok: false, problems: ['the review was stopped before its record was written; nothing is credited'], halted, log };", to: "    if (halted !== null && allKept) return { ok: false, problems: ['the review was stopped before its record was written; nothing is credited'], log };" },
  // GC9-01, the refusal's condition weakened back to the kept folder alone (the state before the fix). Reachable: a review-only pass in which the
  // last live section's kept result could not be saved (so not every section is durably kept), and the stop is engaged before the record is written.
  // Before: the record is written with the rejection, and the log says the stop is engaged. After: the refusal applies whenever the folder is
  // set, so nothing is written and the rejection, which exists nowhere else, is lost. Killed by H5, whose part 3 is the guard's own text.
  { name: "pre-write-condition-weakened-to-kept-dir", rule: "PS-20", rel: INDEP_REL, from: "    if (halted !== null && allKept) return { ok: false, problems: ['the review was stopped before its record was written; nothing is credited'], halted, log };", to: "    if (halted !== null) return { ok: false, problems: ['the review was stopped before its record was written; nothing is credited'], halted, log };" },
  // GC9-01, the not-kept result no longer clears the durable flag. Reachable: the same state as the mutation above (the last live section's kept
  // result could not be saved, and the stop is engaged before the record). Before: the not-kept branch clears the flag, so the record is written
  // under the stop. After: the flag stays true, so the refusal is taken and nothing is written; the answer is lost. Killed by the notKept pin.
  { name: "not-kept-does-not-clear-durable-flag", rule: "PS-20", rel: INDEP_REL, from: "        allKept = false;\n", to: "" },
  // GC9-01 state (every section durably kept, the stop engaged before the record). Reachable: the same state as pre-write-check-removed.
  // Before: the refusal is returned before the record is written. After: `write` runs first, so the reviewer record IS written under the
  // engaged stop; the check follows and returns the halted result, which prevents the runner from writing the evidence record. The write
  // is not undone. Compiler-accepted (`written` is the write's own result, returned unchanged).
  { name: "check-moved-after-write", rule: "PS-20", rel: INDEP_REL, edits: [
    { from: "  if (keptDir !== null) {\n    const halted = input.haltCheck?.() ?? null;\n    if (halted !== null && allKept) return { ok: false, problems: ['the review was stopped before its record was written; nothing is credited'], halted, log };\n    if (halted !== null) log.push('  the record is written although the stop is engaged, because a section could not be kept for a later pass');\n  }\n  return write(\n", to: "  const written = write(\n" },
    { from: "    done.map((d) => d.record),\n    total,\n    log,\n  );\n", to: "    done.map((d) => d.record),\n    total,\n    log,\n  );\n  if (keptDir !== null) {\n    const halted = input.haltCheck?.() ?? null;\n    if (halted !== null && allKept) return { ok: false, problems: ['the review was stopped before its record was written; nothing is credited'], halted, log };\n    if (halted !== null) log.push('  the record is written although the stop is engaged, because a section could not be kept for a later pass');\n  }\n  return written;\n" },
  ] },
  // GC9-01 (delta). Reachable: a review-only pass in which every section is durably kept and the stop is engaged before the record is
  // written (the F21 state). Before: the flag is true, the refusal is returned, nothing is written. After: the flag starts false, so the
  // refusal never fires and the record is written under the engaged stop, with a log line that wrongly says a section could not be kept.
  { name: "durable-flag-starts-false", rule: "PS-20", rel: INDEP_REL, from: "  let allKept = true;\n", to: "  let allKept = false;\n" },
  // GC9-01 (delta). The same state. Before: refused, nothing written. After: the flag is cleared just before the check, whatever the
  // sections' saves answered, so the record is written under the engaged stop.
  { name: "durable-flag-cleared-before-check", rule: "PS-20", rel: INDEP_REL, from: "  const performed = requested.filter((r) => done.every((d) => d.record.reviewsPerformed.includes(r)));\n", to: "  allKept = false;\n  const performed = requested.filter((r) => done.every((d) => d.record.reviewsPerformed.includes(r)));\n" },
  // GC9-01 state (the same as pre-write-check-removed, every section durably kept). Reachable: a review-only pass (keptDir set) in which every
  // section is kept, with the stop engaged before the record is written. Before: the guard runs for a review-only pass and refuses. After: the
  // guard runs only for an ordinary run (keptDir null), which never has kept sections, so a review-only pass writes its record under the engaged
  // stop. Compiler-accepted.
  { name: "guard-narrowed-to-ordinary-runs", rule: "PS-20", rel: INDEP_REL, from: "  if (keptDir !== null) {\n    const halted = input.haltCheck?.() ?? null;\n    if (halted !== null && allKept) return { ok: false, problems: ['the review was stopped before its record was written; nothing is credited'], halted, log };\n    if (halted !== null) log.push('  the record is written although the stop is engaged, because a section could not be kept for a later pass');\n  }\n  return write(", to: "  if (keptDir === null) {\n    const halted = input.haltCheck?.() ?? null;\n    if (halted !== null && allKept) return { ok: false, problems: ['the review was stopped before its record was written; nothing is credited'], halted, log };\n    if (halted !== null) log.push('  the record is written although the stop is engaged, because a section could not be kept for a later pass');\n  }\n  return write(" },
  // C9-05 (contract 9, PS-20 H5): an early `return write(` on the sectioned path, placed before the performed-reviews statement and so before the
  // stop is asked once more. Reachable: every section is taken from a kept result (keptDir set, done.length === total) and the stop is engaged
  // before the record is written. Before: the stop is asked, the write is refused, nothing is written. After: the early return writes the
  // reviewer record and the evidence under the engaged stop. Compiler-accepted (the same arguments as the write below it).
  { name: "early-sectioned-write-before-stop", rule: "PS-20", rel: INDEP_REL, from: "  const performed = requested.filter((r) => done.every((d) => d.record.reviewsPerformed.includes(r)));\n", to: "  if (keptDir !== null && done.length === total) {\n    return write(\n      input.nonce ?? randomBytes(16).toString('hex'),\n      aggregateVerdict(done.map((d) => d.record.verdict)),\n      requested.filter((r) => done.every((d) => d.record.reviewsPerformed.includes(r))),\n      done.flatMap((d) => d.findings),\n      done.map((d) => d.record),\n      log,\n    );\n  }\n  const performed = requested.filter((r) => done.every((d) => d.record.reviewsPerformed.includes(r)));\n" },
  // GC9-03. The same early write as early-sectioned-write-before-stop, spelt with an optional call. Reachable: every section taken from a kept
  // result (keptDir set, done.length === total) and the stop engaged before the record is written. Before: the stop is asked, the write is
  // refused, nothing is written. After: `write?.(` writes the reviewer record and the evidence under the engaged stop. The old call-spelling
  // count (`write(`) does not see it; the identifier count does, since `write` is a token either way. Compiler-accepted (`write` is a function).
  { name: "early-sectioned-write-before-stop-optional-call", rule: "PS-20", rel: INDEP_REL, from: "  const performed = requested.filter((r) => done.every((d) => d.record.reviewsPerformed.includes(r)));\n", to: "  if (keptDir !== null && done.length === total) {\n    return write?.(\n      input.nonce ?? randomBytes(16).toString('hex'),\n      aggregateVerdict(done.map((d) => d.record.verdict)),\n      requested.filter((r) => done.every((d) => d.record.reviewsPerformed.includes(r))),\n      done.flatMap((d) => d.findings),\n      done.map((d) => d.record),\n      log,\n    );\n  }\n  const performed = requested.filter((r) => done.every((d) => d.record.reviewsPerformed.includes(r)));\n" },
  // C8-01 (H1). The reviewer's edit: the three properties of the first dispatch's review object (the kept-sections spread, the stop check and
  // the digest spread) wrapped in one conditional spread. Reachable: an ORDINARY sectioned review (reviewOnlyOn null, so the wrapper is empty)
  // and the stop engaged during section 1. Before: the review object carries haltCheck, which is asked before section 2's session, so section 2
  // is not dispatched. After: the wrapper makes the whole object conditional, so section 2 is dispatched under the stop. Before the H1 pin
  // extension this wrapper stayed green, because the three parts stayed uninterrupted inside it.
  { name: "halt-check-wrapped-in-conditional-spread", rule: "PS-20", rel: RUNNER_REL, from: "          ...(reviewOnlyOn !== null && keptSectionsDir !== null ? { keptSections: { dir: keptSectionsDir } } : {}),\n          // A sectioned review is several dispatches; each one, and each repeat, is held to the platform stop (Card 69).\n          haltCheck: () => platformStopRefusal(sys, stopDir, STOP_AFTER_WORK),\n          ...(expectedCandidateDigest !== undefined ? { expectedCandidateDigest } : {}),\n", to: "          ...(reviewOnlyOn !== null ? {\n          ...(reviewOnlyOn !== null && keptSectionsDir !== null ? { keptSections: { dir: keptSectionsDir } } : {}),\n          // A sectioned review is several dispatches; each one, and each repeat, is held to the platform stop (Card 69).\n          haltCheck: () => platformStopRefusal(sys, stopDir, STOP_AFTER_WORK),\n          ...(expectedCandidateDigest !== undefined ? { expectedCandidateDigest } : {}),\n          } : {}),\n" },
  // C8-04 (H4). The reviewer's edit: an outer try/finally around the inner one, whose finally returns a plain failure when the stop is engaged.
  // Reachable: a sectioned review halted by the stop with a halted result from a section while the stop stays engaged. Before: the result from
  // `return sectioned();` carries `halted`, so the runner takes its halted branch and stops. After: the outer finally overrides the result with an
  // ordinary failure without `halted`, so the runner takes its ordinary review-failure branch. Judged by reading: not compiled (TypeScript accepts
  // a return in finally; no-unsafe-finally is a lint rule, not a compile error).
  { name: "outer-finally-overrides-halted", rule: "PS-20", rel: INDEP_REL, from: "  try {\n    return sectioned();\n  } finally {\n    if (keptDir !== null) releasePassLock(sys, keptDir, input.sessionId);\n  }\n}", to: "  try {\n    try {\n      return sectioned();\n    } finally {\n      if (keptDir !== null) releasePassLock(sys, keptDir, input.sessionId);\n    }\n  } finally {\n    if ((input.haltCheck?.() ?? null) !== null) return { ok: false, problems: ['the sectioned review was stopped'] };\n  }\n}" },
];

function read(rel) {
  const abs = path.join(ROOT, ...rel.split("/"));
  return fs.existsSync(abs) ? fs.readFileSync(abs, "utf8").replace(/\r\n/g, "\n") : null;
}

/**
 * The text with its comments blanked by the scanner's stripped() (contract 9, FU-3): the same offsets as the raw text, so every offset
 * read from it is comparable with the others. Contract 9 (C9-01, C9-03): when stripped() fails for a source (an unterminated comment, or
 * valid code the scanner fails closed on, such as a regex statement after a closing brace), that is a FILE-LEVEL unreadability, whether or
 * not any scanner lookup reads the file. The text is then "" (never the raw text, where a commented-out check still satisfies a pin), and
 * the file is reported as PS-READ on the real tree and is never credited as a kill in the mutation harness.
 */
function code(rel, text) {
  // A shebang line is not code (host.mjs begins with one): it is blanked to spaces, so the offsets are unchanged.
  const blanked = stripped(text.replace(/^#![^\n]*/, (m) => " ".repeat(m.length)));
  if (blanked.ok) return blanked.text;
  FILE_WHY.set(rel, blanked.why);
  UNREADABLE.add(`PS-READ@${rel}`);
  return "";
}

/** A function's text from its declaration to the next top-level declaration — enough to scope a count. */
function fnSpan(text, name) {
  const start = text.search(new RegExp(String.raw`(export )?function ${name}\(`));
  if (start < 0) return "";
  const rest = text.slice(start + 1);
  const next = rest.search(/\n(export )?(function |const [A-Z_]+ =|type |interface )/);
  return next < 0 ? text.slice(start) : text.slice(start, start + 1 + next);
}

/** The [start, end) offsets of a top-level function in `text`: the span fnSpan gives, as offsets in the same text (for code offsets). */
function fnRange(text, name) {
  const start = text.search(new RegExp(String.raw`(export )?function ${name}\(`));
  if (start < 0) return null;
  return [start, start + fnSpan(text, name).length];
}

// A missing PIN entry must fail loudly, not search the source for the text "undefined" (V6).
const has = (src, pin) => {
  if (pin instanceof RegExp) return pin.test(src);
  if (typeof pin !== "string" || pin === "") throw new Error("PS-0: a PIN entry is not a defined non-empty string");
  return src.includes(pin);
};
const all = (src, pins) => pins.every((p) => has(src, p));

/**
 * The rules the scanner could not read in the text the last `check` was given (contract 8, N4), keyed `rule@source`: the rule that
 * reported the unreadability and the source it was reading. Reset by every `check`.
 */
let UNREADABLE = new Set();
/** The source name of each comment-blanked text the last `check` scanned, keyed by its text. */
let SOURCE_OF = new Map();
/** The scanner's reason for each source that stripped() cannot read, keyed by its path (contract 9, C9-01): reported as PS-READ. */
let FILE_WHY = new Map();

/** Records that the scanner could not read `text` for `rule`. */
function markUnreadable(rule, text) {
  UNREADABLE.add(`${rule}@${SOURCE_OF.get(text) ?? "unknown"}`);
}

/**
 * The offset of a snippet that occurs exactly once AS CODE, or -1. A scanner failure marks `rule` unreadable (an error, never a
 * kill) and is never turned into a silent answer. Ordering pins compare these offsets, so a string or comment cannot stand in.
 */
function codeOffset(rule, text, snippet) {
  const found = executableIndexOf(text, snippet.trimStart());
  if (!found.ok) {
    markUnreadable(rule, text);
    return -1;
  }
  return found.offsets.length === 1 ? found.offsets[0] : -1;
}

/** Every code offset of a snippet; a scanner failure marks `rule` unreadable and yields no offsets. */
function codeOffsets(rule, text, snippet) {
  const found = executableIndexOf(text, snippet.trimStart());
  if (!found.ok) {
    markUnreadable(rule, text);
    return [];
  }
  return found.offsets;
}

/** The code offset of a snippet that occurs as code exactly once where the text at that offset starts with `prefix`, or -1. */
function codeOffsetWhere(rule, text, snippet, prefix) {
  const found = executableIndexOf(text, snippet.trimStart());
  if (!found.ok) {
    markUnreadable(rule, text);
    return -1;
  }
  const at = found.offsets.filter((o) => text.startsWith(prefix, o));
  return at.length === 1 ? at[0] : -1;
}

/**
 * An UNINTERRUPTED executable sequence (contract 8, P1): the first part occurs once as code, and every later part follows the one
 * before it with whitespace only between them. The text is comment-blanked (code()), so a comment between two statements is
 * whitespace and does not break the sequence; a conditional wrapper, a brace or any other token between two parts does.
 * Returns the offset of each part, or null when the sequence is not there. A scanner failure marks `rule` unreadable.
 */
function sequenceAt(rule, text, parts) {
  const first = codeOffset(rule, text, parts[0]);
  if (first < 0) return null;
  const escape = (s) => s.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^${parts.map((p) => `(${escape(p)})`).join("\\s*")}`, "d");
  const m = pattern.exec(text.slice(first));
  if (m === null) return null;
  return m.indices.slice(1).map((ix) => first + ix[0]);
}

/** True when every offset was found (none is -1) and they strictly increase. */
const inOrder = (offsets) => offsets.every((o) => o >= 0) && offsets.every((o, i) => i === 0 || offsets[i - 1] < o);

/** The edits of a mutation: its `edits` when it has them (a multi-edit move), else its single `from`/`to`. */
const editsOf = (m) => m.edits ?? [{ from: m.from, to: m.to }];

/**
 * Applies the edits to the PRISTINE text. Each anchor must occur exactly once in it, and no two may overlap; otherwise
 * `{ problem }`, which the self-test reports as a stale mutation (never applied, never credited).
 */
function applyEdits(text, edits) {
  const spans = [];
  for (const e of edits) {
    const n = text.split(e.from).length - 1;
    if (n !== 1) return { problem: `occurs ${n} times` };
    const at = text.indexOf(e.from);
    spans.push({ at, end: at + e.from.length, to: e.to });
  }
  spans.sort((a, b) => a.at - b.at);
  for (let k = 1; k < spans.length; k += 1) {
    if (spans[k].at < spans[k - 1].end) return { problem: "two anchors overlap" };
  }
  let out = "";
  let pos = 0;
  for (const s of spans) {
    out += text.slice(pos, s.at) + s.to;
    pos = s.end;
  }
  return { text: out + text.slice(pos) };
}

/** The rules, over a map of rel -> raw text. Returns `[rule, message]` pairs. */
function check(raw) {
  const errors = [];
  UNREADABLE = new Set();
  SOURCE_OF = new Map();
  FILE_WHY = new Map();
  const E = (rule, msg) => errors.push([rule, `${rule}: ${msg}`]);
  const src = {};
  for (const rel of SOURCES) {
    if (raw[rel] === null || raw[rel] === undefined) {
      E("PS-0", `${rel} is missing`);
      return errors;
    }
    src[rel] = code(rel, raw[rel]);
    SOURCE_OF.set(src[rel], rel);
  }
  const stopSrc = src[STOP_REL];
  const cmd = src[STOPCMD_REL];
  const cli = src[CLI_REL];
  const runner = src[RUNNER_REL];
  const tc = src[TC_REL];

  // PS-1: the CLI asks the one check before dispatching anything, and allows only by name.
  const allow = fnSpan(cli, "readOnlyUnderPlatformStop");
  if (!all(cli, [PIN.cliGate, PIN.cliDenyDefault, PIN.cliClosure, PIN.cliPhaseApprove, PIN.cliPlan, PIN.cliWorkforce, PIN.cliMcp, PIN.cliReport, PIN.cliReexport]) ||
      PIN.cliMutatingAllowed.test(allow)) {
    E("PS-1", "the CLI gate is missing, allows by default, or lets a command through that can act");
  }
  // PS-2: every runner step that can act asks again, and a halt mid-run is recorded BLOCKED.
  const runnerPins = ["runnerEntry", "runnerDispatch", "runnerConsult", "runnerCandidate", "runnerReviewer", "runnerFirstDispatch", "runnerRetry", "runnerDegraded", "runnerReceipts", "runnerContinuation", "runnerFinal", "runnerHalt", "runnerExecutorDir"];
  const missingRunner = runnerPins.filter((k) => !has(runner, PIN[k]));
  const finalAt = runner.search(PIN.runnerFinal);
  const completeAt = runner.indexOf("state: stop === null ? 'COMPLETE' : 'BLOCKED',");
  // Every reviewer start goes through the wrapper (two calls: the first dispatch and the one retry), and the wrapper is the only caller of runIndependentReview.
  const reviewerStarts = (runner.match(/dispatchReview\(/g) || []).length;
  const reviewerCalls = (runner.match(/runIndependentReview\(/g) || []).length;
  if (missingRunner.length > 0 || reviewerStarts !== 2 || reviewerCalls !== 1 || finalAt < 0 || completeAt < 0 || finalAt > completeAt) {
    E("PS-2", `the run loop no longer asks the stop at every step that can act (${missingRunner.join(", ") || "final check after COMPLETE"})`);
  }
  // PS-3: every command the CLI gate does not cover by itself asks for itself.
  const commandPins = [
    [CLOSURE_REL, ["closurePrepare", "closureRequest", "closureResume", "closureBeforeAsk", "closureBeforeCommit", "closureBeforeClose"]],
    [PHASE_REL, ["phaseNew", "phaseAdvance"]],
    [PLAN_REL, ["planDraft", "planActivate", "planApprove", "planDecide"]],
    [RECONCILE_REL, ["reconcile"]],
    [RUN_REL, ["runEntry", "continueEntry", "runLoopDir"]],
  ];
  const missingCommands = commandPins.flatMap(([rel, keys]) => keys.filter((k) => !has(src[rel], PIN[k])));
  if (missingCommands.length > 0) E("PS-3", `a governed command no longer refuses under the stop before acting (${missingCommands.join(", ")})`);
  // PS-4: delegations are suspended at their one resolver, and no spend, continuation or records commit runs.
  if (!all(src[GK_REL], [PIN.deciderSuspended, PIN.suspensionCheck, PIN.technicalSuspended, PIN.closureCommitSuspended, PIN.spendRefused]) ||
      !all(tc, [PIN.continuationRefused, PIN.recordsRefused])) {
    E("PS-4", "a delegation, a paid call, the technical continuation or the records commit stays live under the stop");
  }
  // PS-5: the bridge records a real stop; the sidecar asks the agent's one gate before any in-process act.
  const sidecar = src[SIDECAR_REL];
  const handlerAt = sidecar.indexOf("function handleGovernedCommand(");
  const sidecarAt = sidecar.search(PIN.sidecarCheck);
  const firstAct = Math.min(
    ...["startGovernedRun(root,", "startOffLoopCommand({", "const COMMANDS = {"].map((n) => {
      const i = sidecar.indexOf(n, handlerAt);
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    }),
  );
  if (!all(src[BRIDGE_REL], [PIN.bridgeEngages, PIN.bridgeError]) || src[BRIDGE_REL].includes("stop requested and recorded") ||
      !PIN.sidecarImport.test(sidecar) || sidecarAt < handlerAt || sidecarAt > firstAct ||
      !all(stopSrc, [PIN.ccVerbs, PIN.ccGate])) {
    E("PS-5", "the owner bridge claims a stop it does not record, or the Control Center acts without asking the stop");
  }
  // PS-6: a damaged or unreachable record is a stop. Absent and validly lifted are the only "running" answers.
  const refusalFn = fnSpan(stopSrc, "platformStopRefusal");
  if (!all(stopSrc, [PIN.absentRunning, PIN.liftedRunning, PIN.invalidJson, PIN.invalidRecord, PIN.invalidUnreadable, PIN.unreadableFile, PIN.unreachableProbe, PIN.enoentOnly, PIN.schemaChecked, PIN.stateChecked, PIN.historyChecked, PIN.projectChecked, PIN.liftNamesStop, PIN.liftNamesCommit]) ||
      (refusalFn.match(/return null;/g) || []).length !== 2 || /'unreadable'\) return null/.test(refusalFn)) {
    E("PS-6", "a malformed, unreachable or unaccountable record can read as running");
  }
  // PS-7: no directory is a stop, the test seam cannot fall back to a real one, and nothing reads the environment.
  if (!all(stopSrc, [PIN.unresolvable, PIN.contextNull, PIN.osDefaultDir]) || !PIN.unresolvableRefuses.test(stopSrc) || /process\.env/.test(stopSrc)) {
    E("PS-7", "an unresolvable state directory can read as running, or the stop can be pointed elsewhere");
  }
  // PS-8: the owner's git name made the commit of the committed record for exactly this stop; the lift is a CAS.
  const verify = fnSpan(cmd, "verifyAndLift");
  const ownerAt = verify.indexOf(PIN.ownerOnly);
  const liftAt = verify.indexOf("recordPlatformStopLift(");
  if (!all(cmd, [PIN.ownerOnly, PIN.committedOwner, PIN.identityOf, PIN.dirtyChecked, PIN.committedBytes, PIN.liftMatches, PIN.engagedMatches, PIN.ownerRefuses]) ||
      !all(stopSrc, [PIN.casRead, PIN.casUsed]) || ownerAt < 0 || liftAt < ownerAt ||
      /ownerCommitIdentityProblems\([^)]*PROJECTOS_COMMIT|ownerCommitIdentityProblems\(identity, owner, \{/.test(cmd)) {
    E("PS-8", "the lift no longer requires the owner's git name on the committed lift record for exactly this stop, compare-and-swapped");
  }
  // PS-9: a command-line role never lifts. `as` is read only to say it was ignored, and the lift is written once.
  if ((cmd.match(/recordPlatformStopLift\(/g) || []).length !== 1 ||
      /flags\[['"]as['"]\]\s*===\s*['"]owner|str\(flags, ['"]as['"]\)/.test(cmd) ||
      !cmd.includes("return flags['as'] === undefined ? [] :")) {
    E("PS-9", "`--as owner` (or any command-line role) can lift the stop or skip the owner's commit");
  }
  // PS-10: the honest statement is exact; every refusal, engagement, status and EVERY lift answer carries it;
  // no output carries a lift command an agent could paste.
  const liftFns = ["lift", "requestOwnerCommit", "verifyAndLift"].map((n) => fnSpan(cmd, n)).join("\n");
  if (!PIN.statementText.every((p) => stopSrc.includes(p)) ||
      (refusalFn.match(/PLATFORM_STOP_STATEMENT,/g) || []).length !== 3 ||
      !fnSpan(stopSrc, "engagedLines").includes("PLATFORM_STOP_STATEMENT,") ||
      !fnSpan(stopSrc, "platformStopStatusLines").includes("PLATFORM_STOP_STATEMENT") ||
      !PIN.liftAnswer.test(cmd) || /\b(fail|ok)\(/.test(liftFns) || !cmd.includes(PIN.unknownSubcommand) ||
      !stopSrc.includes(PIN.liftHint) || (refusalFn.match(/STOP_LIFT_HINT,/g) || []).length !== 1 ||
      /stop lift --stop \$\{|git add \$\{|git commit -m/.test(stopSrc + cmd)) {
    E("PS-10", "a stop output no longer carries the honest statement, a lift answer bypasses it, or an output carries a pasteable lift command");
  }
  // PS-11: the stop writes only its record (through a temporary file) and the lift file, and commits nothing.
  const writesIn = (s, re) => (s.match(re) || []).length;
  if (!all(stopSrc, [PIN.recordWrite, PIN.recordTemp, PIN.recordPath, PIN.liftsDir, PIN.liftRelFn, PIN.stopIdShape]) ||
      writesIn(stopSrc, /sys\.writeText\(/g) !== 1 || writesIn(stopSrc, /sys\.renameFile\(/g) !== 3 || /sys\.(removeFile|createExclusive|exec)\(/.test(stopSrc) ||
      /\b(writeFileSync|renameSync|rmSync|unlinkSync|appendFileSync)\b/.test(stopSrc) ||
      !all(cmd, [PIN.liftWrite, PIN.liftAbs, PIN.liftRel]) ||
      writesIn(cmd, /sys\.writeText\(/g) !== 1 || /sys\.(renameFile|removeFile|createExclusive)\(/.test(cmd) ||
      /sys\.exec\('git', \[[^\]]*'(commit|push|add|reset|checkout|rm|restore|update-ref)'/.test(cmd)) {
    E("PS-11", "engaging or lifting the stop writes, moves, removes or commits something other than the stop record and the lift file");
  }
  // PS-12: the check reads one file and runs nothing.
  if (["readPlatformStop", "platformStopRefusal", "validRecord", "definitelyAbsent", "parseRecord"].some((n) => /exec\(/.test(fnSpan(stopSrc, n)))) {
    E("PS-12", "the emergency stop check runs a command");
  }
  // PS-13: the lift needs the stop id retyped exactly, and the production confirmation needs a terminal on both ends.
  const confirmAt = verify.indexOf(PIN.confirmAsked);
  if (!all(cmd, [PIN.confirmAsked, PIN.confirmTerminal, PIN.confirmExact, PIN.confirmParam, PIN.terminalHint]) || confirmAt < 0 || liftAt < confirmAt ||
      !all(stopSrc, [PIN.ttyBoth, PIN.ttyFromProcess]) || /platformStopConfirm/.test(cmd + stopSrc)) {
    E("PS-13", "the lift no longer needs the stop id retyped exactly in an interactive terminal");
  }
  // PS-14: the lift commit carries the lift record and nothing else, compared repository-wide.
  const aloneAt = verify.indexOf(PIN.commitAlone);
  if (!all(cmd, [PIN.commitPaths, PIN.commitAlone, PIN.commitPrefix]) || /--relative/.test(cmd) || !cmd.includes("'--no-renames'") || aloneAt < 0 || liftAt < aloneAt) {
    E("PS-14", "a commit that also carries other files (a sweep) can lift the stop");
  }
  // PS-15: engaging binds the stop to its project; a lift runs only from the same project, or the installation root.
  const liftFn = fnSpan(cmd, "lift");
  const bindAt = liftFn.indexOf(PIN.bindingAsked);
  const writeAt = liftFn.indexOf("requestOwnerCommit(");
  if (!all(cmd, [PIN.bindingAsked, PIN.bindingRefuses, PIN.bindingSameProject, PIN.bindingUnboundRefuses, PIN.bindingRootGone, PIN.engageBinds]) ||
      !all(stopSrc, [PIN.bindingInstallation, PIN.bindingUnboundRecorded]) || /platformStopInstallRootOf/.test(fnSpan(cmd, "projectBindingProblem")) ||
      !src[BRIDGE_REL].includes(PIN.bridgeBinds) || bindAt < 0 || writeAt < bindAt) {
    E("PS-15", "a lift from another repository or plan, or outside the installation root, can lift the stop");
  }
  // PS-16: a refusal says truthfully what the refusing step had already done.
  if (!stopSrc.includes(PIN.honestDefault) || !/`  - \$\{consequence\}`,/.test(refusalFn) ||
      !all(runner, [PIN.honestEnd, PIN.honestReviewer, PIN.honestDispatch]) || !all(src[CLOSURE_REL], [PIN.honestAsk, PIN.honestClose])) {
    E("PS-16", "a refusal after real work or a paid call says nothing was started, spent, committed or pushed");
  }
  // PS-17: the stop is asked again immediately before every commit, push and integration.
  if (!all(tc, [PIN.actCommit, PIN.actPush, PIN.actMerge, PIN.actRecordsEntry, PIN.actRecordsCommit, PIN.actRecordsPush, PIN.actRecordsDir])) {
    E("PS-17", "a commit, push or integration can run without the stop being asked immediately before it");
  }
  // PS-18: a standing stop is never dropped: stage and verify first, then move aside, then move in, restoring on failure.
  const writeFn = fnSpan(stopSrc, "writeRecord");
  const order = [PIN.recordWrite, PIN.stagedRead, PIN.stagedChecked, PIN.casAsked, PIN.asideMove, PIN.recordMove, PIN.asideRestore].map((p) => writeFn.indexOf(p));
  if (order.some((i) => i < 0) || order.some((i, k) => k > 0 && i < order[k - 1]) || (writeFn.match(/sys\.renameFile\(path, opts\.aside\)/g) || []).length !== 1) {
    E("PS-18", "replacing the record can drop a standing stop: the new record is not staged and verified before the old one moves, or it is not restored");
  }
  // PS-19: the directory is the operating system's, and the environment can only make it unverifiable.
  if (!all(stopSrc, [PIN.osHome, PIN.osAgrees, PIN.osDefaultDir]) || !refusalFn.includes(PIN.osDefaultParam) ||
      !fnSpan(stopSrc, "controlCenterVerbRefusal").includes(PIN.osDefaultParam) || /os\.homedir\(/.test(stopSrc)) {
    E("PS-19", "the stop's directory can be chosen by an environment variable rather than derived from the operating system");
  }
  // PS-20 (contract 8, P1): a sectioned review asks the platform stop before every section session, and before every repeat of
  // one (Card 69). The check sits in the section's attempt loop, before that attempt's session; a halt is returned as `halted`,
  // credited with nothing; the run halts on it (the first return after the first dispatch, and the repeat's); and the review's
  // result reaches the run unchanged. Every position is a code offset from the scanner.
  const indep = src[INDEP_REL];
  // H1 (contract 8): the stop check is a property of the review object of the first dispatch, and the spread before it, the
  // check and the spread after it are one uninterrupted sequence (so no conditional spread can hold the check). The identifier
  // `haltCheck` occurs exactly once as code between that object's opening and the first call: no later spread can override it.
  const dispatchAt = [
    codeOffset("PS-20", runner, PIN.dispatchOpen),
    codeOffset("PS-20", runner, PIN.reviewObject),
    codeOffset("PS-20", runner, PIN.haltCheckRunner),
    codeOffset("PS-20", runner, PIN.firstCall),
  ];
  if (!inOrder(dispatchAt)) E("PS-20", "a sectioned review is not asked the platform stop inside the object of its dispatch, before its first call");
  const haltSeq = sequenceAt("PS-20", runner, PIN.haltSequence);
  const haltIdentifierAt = codeOffsets("PS-20", runner, "haltCheck").filter((o) => o > dispatchAt[1] && o < dispatchAt[3]);
  // The check is part 11 of the sequence (part 0 is the object's opening, the same text as the reviewObject pin).
  if (haltSeq === null || haltSeq[11] !== dispatchAt[2] || haltIdentifierAt.length !== 1) {
    E("PS-20", "the stop check is not an unconditional property of the sectioned review's object (a conditional spread, or a second `haltCheck`, holds it)");
  }
  // H2 (contract 8): the first dispatch, its log line and the first halted return are one uninterrupted sequence, and the repeat's
  // return follows the repeat's branch. The SECOND return is DEFENSIVE (unreachable today: a repeat that would be sectioned is refused
  // before any section). It is pinned by the count only, and declared witness-only in the clause-deletion run.
  const haltedReturns = codeOffsets("PS-20", runner, PIN.haltedReturn);
  const firstSeq = sequenceAt("PS-20", runner, PIN.firstSequence);
  const retryAt = codeOffset("PS-20", runner, PIN.retryBranch);
  if (!(haltedReturns.length === 2 && firstSeq !== null && inOrder([firstSeq[0], firstSeq[2], retryAt, haltedReturns[1] ?? -1]))) {
    E("PS-20", "a sectioned review's halt is not returned straight after the first dispatch and before the repeat, or its repeat's return is missing");
  }
  // H3 (contract 8): the attempt loop's opening, the stop check and its refusal are one uninterrupted sequence, inside the section
  // loop and before the section's session, and the next statement after the attempt loop follows all of them.
  const attemptAt = sequenceAt("PS-20", indep, PIN.attemptSequence);
  const sectionChain = attemptAt !== null && inOrder([
    codeOffset("PS-20", indep, PIN.sectionLoop),
    attemptAt[0] ?? -1,
    attemptAt[1] ?? -1,
    attemptAt[2] ?? -1,
    codeOffset("PS-20", indep, PIN.sectionSession),
    codeOffsetWhere("PS-20", indep, PIN.afterAttemptHead, PIN.afterAttempt),
  ]);
  if (!sectionChain) {
    E("PS-20", "a sectioned review is not asked the platform stop before every section attempt's session, or its refusal does not carry the halt");
  }
  // H4 (contract 8): `return sectioned();` is the one result of the review, returned from `try`; `finally` holds the one cleanup
  // statement and nothing else. `sectioned(` is counted as code: its definition is `const sectioned = (...) =>`, which holds no
  // such text, so the count is the calls, and there must be exactly one.
  // C8-04: the `try` and `finally` keywords are counted as code inside the review body's span (`reviewOnce`, which `runIndependentReview` wraps since contract 10A; the whole file's offsets, filtered
  // to the span; the span is never passed to the scanner), so a second try/finally around the result is an error. Only whitespace and the
  // function's closing brace may follow the pinned finally block.
  const finallyAt = sequenceAt("PS-20", indep, PIN.finallySequence);
  const sectionedCalls = codeOffsets("PS-20", indep, "sectioned(");
  const reviewSpan = fnRange(indep, "reviewOnce");
  const inReview = (o) => reviewSpan !== null && o >= reviewSpan[0] && o < reviewSpan[1];
  const tryKeywords = codeOffsets("PS-20", indep, "try").filter(inReview);
  const finallyKeywords = codeOffsets("PS-20", indep, "finally").filter(inReview);
  const tailAfterFinally = finallyAt === null || reviewSpan === null ? "" : indep.slice(finallyAt[3] + 1, reviewSpan[1]);
  if (finallyAt === null || !PIN.tryHead.test(indep.slice(0, finallyAt[0])) || sectionedCalls.length !== 1 ||
      tryKeywords.length !== 1 || finallyKeywords.length !== 1 || !/^\s*\}\s*$/.test(tailAfterFinally)) {
    E("PS-20", "a sectioned review's result is not passed up to the run unchanged (it is not the one return of try, with finally holding only the cleanup, and nothing but the function's closing brace after it)");
  }
  // H5 (contract 8, F21): the record is written only after the stop has been asked once more, in one uninterrupted sequence, and
  // that sequence comes after the statement that follows the attempt loop (the last section's settling).
  const beforeWriteSeq = sequenceAt("PS-20", indep, PIN.beforeWriteSequence);
  const beforeWriteChain = beforeWriteSeq !== null && inOrder([
    codeOffsetWhere("PS-20", indep, PIN.afterAttemptHead, PIN.afterAttempt),
    beforeWriteSeq[0] ?? -1,
    beforeWriteSeq[6] ?? -1,
  ]);
  if (!beforeWriteChain) {
    E("PS-20", "a sectioned review can write its record under an engaged stop: the stop is not asked once more before `return write(` when a kept section was taken, the refusal is not made only while every section is durably kept, or its refusal does not carry the halt");
  }
  // GC9-01: a section whose kept result could not be saved clears the durable flag (the flag is what the refusal above is conditioned on).
  if (!PIN.notKeptSequence.test(indep)) {
    E("PS-20", "a section whose kept result could not be saved does not clear the durable flag, so the record can be refused under a stop that loses that section's answer");
  }
  // GC9-01 (delta): the durable flag starts TRUE, before the section loop, and is named exactly three times (its declaration, the
  // not-kept clear, the refusal's condition). A flag that starts false, or is cleared anywhere else, turns the refusal off for a pass
  // whose sections are all durably kept, which is the state F21 exists for.
  const allKeptAt = codeOffset("PS-20", indep, "let allKept = true;");
  if (allKeptAt < 0 || !inOrder([allKeptAt, codeOffset("PS-20", indep, PIN.sectionLoop)]) || codeOffsets("PS-20", indep, "allKept").length !== 3) {
    E("PS-20", "the durable flag does not start true before the sections, or is written somewhere other than the not-kept branch, so the refusal before the record can be turned off while every section is durably kept");
  }
  // C9-05 (contract 9), GC9-03: the record is written at the call sites of `write` and the reviewer record at those of `writeReviewerRecord`.
  // What is counted: every executable IDENTIFIER TOKEN `write` (a name, a call, a property or key such as `.write` or `write?.(`; never a
  // string, template or comment, and never part of a longer name such as `writeReviewerRecord`, since the scanner needs token boundaries).
  // The real source has three: the declaration `const write = (`, and two calls (the single-session path and the sectioned path's
  // `return write(`). `writeReviewerRecord` has two: the import, and one call inside `write`. Any early `return write?.(`, a third `write`,
  // or a second `writeReviewerRecord` changes the count and is an error.
  if (codeOffsets("PS-20", indep, "write").length !== 3 || codeOffsets("PS-20", indep, "writeReviewerRecord").length !== 2) {
    E("PS-20", "the review's record can be written at a call site the pins do not count: a `write` identifier other than the three, or a second `writeReviewerRecord` identifier, may write under an engaged stop");
  }
  // PS-READ (contract 9, C9-01, C9-03): a source the scanner cannot strip is an error of its own, naming the file and the scanner's reason.
  for (const [rel, why] of FILE_WHY) {
    E("PS-READ", `${rel} is unreadable: the scanner cannot read the source (${why}), so no pin is checked against its unstripped text; an error, never a pass`);
  }
  for (const key of UNREADABLE) {
    if (key.startsWith("PS-READ@")) continue;
    E(key.slice(0, key.indexOf("@")), "the scanner cannot read the source, so this rule cannot be checked (an error, never a kill)");
  }
  return errors;
}

/** The rule ids that fail on the given check output: the F17 baseline. */
function ruleSet(problems) {
  return new Set(problems.map(([rule]) => rule));
}

/**
 * Every named mutation must be killed by its own rule (F17). The anchor is checked FIRST, always: a stale or duplicate anchor
 * is an error whether or not the tree is green. A mutation whose rule already fails on the pristine tree (`rules`) is not
 * run and not credited: "not exercised". Only the mutation's own rule is compared with what fires: a rule that already
 * fails was skipped above, so no other red rule can change the answer.
 */
function selfTestDetail(raw, table, rules) {
  const errors = [];
  const killed = [];
  const notExercised = [];
  let stale = 0;
  // Contract 8, N4: what the scanner cannot read ON THE BASELINE is not a new unreadability. Only a source that becomes unreadable
  // because of the mutation (a key absent from this baseline set) is refused, whatever other rules already fail.
  check(raw);
  const baselineUnreadable = new Set(UNREADABLE);
  for (const m of table) {
    // A missing file reads as the text "null", which holds no anchor.
    const text = String(raw[m.rel]);
    const applied = applyEdits(text, editsOf(m));
    if (applied.problem !== undefined) {
      stale += 1;
      errors.push(`PS-M: mutation '${m.name}' no longer applies exactly once to ${m.rel} (${applied.problem}); update the mutation with the rule`);
      continue;
    }
    if (rules.has(m.rule)) {
      notExercised.push(m.name);
      continue;
    }
    const problems = check({ ...raw, [m.rel]: applied.text });
    // A source the mutation makes unreadable to the scanner is an error, never a kill (contract 8, N4), reported before any rule
    // is compared, and whether or not another rule already fails on the baseline.
    const newlyUnreadable = [...UNREADABLE].filter((key) => !baselineUnreadable.has(key));
    if (newlyUnreadable.length > 0) {
      const named = newlyUnreadable.map((key) => (key.startsWith("PS-READ@") ? `file ${key.slice("PS-READ@".length)}` : key.replace("@", " on "))).join(", ");
      errors.push(`PS-M: mutation '${m.name}' made the source unreadable to the scanner (${named}); that is an error, never a kill`);
      continue;
    }
    const fired = [...ruleSet(problems)];
    if (!fired.includes(m.rule)) errors.push(`PS-M: mutation '${m.name}' survived; ${m.rule} did not fire`);
    else killed.push(m.name);
  }
  return { errors, killed, notExercised, stale };
}

/** The named mutations, checked against the pristine tree's own baseline. */
function selfTest(raw) {
  return selfTestDetail(raw, MUTATIONS, ruleSet(check(raw))).errors;
}

/**
 * F17 proof, inside the self-test, on an in-memory copy (no file is changed). (i) A rule made to fail by an edit (a probe that
 * reads the operating system's home directory makes PS-19 fail) must leave its own mutation NOT credited; (ii) a stale anchor
 * must be reported; (iii) a mutation of an unrelated rule must still be killed.
 */
function proofF17(raw) {
  PROOF_RAN = true;
  const UNREADABLE_PROBE = { name: "proof-unreadable-halt-source", rule: "PS-20", rel: INDEP_REL, from: "    let got: Extract<SessionResult, { ok: true }> | null = null;", to: "    let got: Extract<SessionResult, { ok: true }> | null = null;\n    const unreadableProbe = 'open;" };
  const UNTERMINATED_COMMENT_PROBE = { name: "proof-unterminated-comment", rule: "PS-20", rel: INDEP_REL, from: "    let got: Extract<SessionResult, { ok: true }> | null = null;", to: "    /* open\n    let got: Extract<SessionResult, { ok: true }> | null = null;" };
  // Contract 9 (C9-01, C9-03): a COMPILING edit the scanner fails closed on (a regex statement after a closing brace), in platformStop.ts, which
  // no scanner lookup reads. Before: stripped() fails, the raw text is used, and a commented-out check would satisfy its pin. After: the file is
  // PS-READ on its own, and the probe is reported as unreadable, never credited.
  const UNSTRIPPABLE_PROBE = { name: "proof-unstrippable-stop-source", rule: "PS-6", rel: STOP_REL, from: "export function platformStopPath(stateDir: string): string {", to: "if (false) {\n}\n/^x$/.test('x');\nexport function platformStopPath(stateDir: string): string {" };
  const probes = [
    MUTATIONS.find((m) => m.name === "environment-home"),
    MUTATIONS.find((m) => m.name === "cli-gate-removed"),
    { name: "proof-stale-anchor", rule: "PS-1", rel: CLI_REL, from: "no such text occurs in the command line module", to: "" },
    // A stale anchor on a rule that already fails is reported too: the anchor check runs before the baseline skip.
    { name: "proof-stale-anchor-on-red-rule", rule: "PS-19", rel: STOP_REL, from: "no such text occurs in the platform stop module", to: "" },
    // A duplicate anchor (it occurs twice in the command line module) is reported; the edit is a no-op so nothing else can answer.
    { name: "proof-duplicate-anchor", rule: "PS-1", rel: CLI_REL, from: "      return sub === undefined || sub === 'status';", to: "      return sub === undefined || sub === 'status';" },
    // An unreadable source (contract 8, N4): an unterminated string makes the halt path's source unreadable to the scanner. PS-20 is
    // then marked unreadable, the probe is reported and never credited, and the same probe is reported while PS-19 already fails.
    UNREADABLE_PROBE,
    // Contract 9 (FU-3): an UNTERMINATED block comment is unreadable too. The anchor is after the file's last comment closer, so the
    // comment never closes. Before the change, code() cut the rest of the file at the `/*` and PS-20 failed on the missing text, which
    // credited the probe as a kill; now the scanner reads the source as unreadable and the probe is reported, never credited.
    UNTERMINATED_COMMENT_PROBE,
    UNSTRIPPABLE_PROBE,
  ];
  if (probes.some((p) => p === undefined)) return ["PS-PROOF: a probe mutation is no longer in the table"];
  const red = { ...raw, [STOP_REL]: raw[STOP_REL] + "\nconst probeDirectory = os.homedir();\n" };
  const rules = ruleSet(check(red));
  const d = selfTestDetail(red, probes, rules);
  const problems = [];
  if (!rules.has("PS-19")) problems.push("the probe does not make PS-19 fail");
  // The probes read the real tree, so one of them may already be stale there; that is reported by the self-test itself.
  if (!d.errors.some((e) => e.includes("'proof-stale-anchor'") && e.includes("exactly once"))) problems.push("a stale anchor is not reported");
  if (!d.errors.some((e) => e.includes("'proof-stale-anchor-on-red-rule'"))) problems.push("a stale anchor on a failing rule is not reported");
  if (!d.errors.some((e) => e.includes("'proof-duplicate-anchor'") && e.includes("exactly once"))) problems.push("a duplicate anchor is not reported");
  if (d.killed.includes("environment-home")) problems.push("a mutation of the failing rule is credited as killed");
  if (!d.killed.includes("cli-gate-removed") && !d.errors.some((e) => e.includes("'cli-gate-removed'") && e.includes("no longer applies"))) {
    problems.push("a mutation of an unrelated rule is not killed");
  }
  // Unreadable source (N4): with PS-19 already failing (the red copy above), the unreadable probe is reported, and never credited.
  if (d.killed.includes("proof-unreadable-halt-source")) problems.push("a mutated source the scanner cannot read is credited as killed");
  if (d.killed.includes("proof-unterminated-comment")) problems.push("a mutated source with an unterminated block comment is credited as killed");
  if (!d.errors.some((e) => e.includes("'proof-unterminated-comment'") && e.includes("made the source unreadable"))) {
    problems.push("a mutated source with an unterminated block comment is not reported as unreadable");
  }
  if (!d.errors.some((e) => e.includes("'proof-unreadable-halt-source'") && e.includes("made the source unreadable"))) {
    problems.push("an unreadable mutated source is not reported while another rule fails");
  }
  // The same probe on the pristine tree (no other rule failing) is reported too, and never credited.
  const quiet = selfTestDetail(raw, [UNREADABLE_PROBE, UNTERMINATED_COMMENT_PROBE, UNSTRIPPABLE_PROBE], ruleSet(check(raw)));
  if (quiet.killed.includes("proof-unterminated-comment")) problems.push("an unterminated block comment is credited as killed on the pristine tree");
  if (!quiet.errors.some((e) => e.includes("'proof-unterminated-comment'") && e.includes("made the source unreadable"))) {
    problems.push("an unterminated block comment is not reported as unreadable on the pristine tree");
  }
  if (quiet.killed.includes("proof-unreadable-halt-source")) problems.push("an unreadable mutated source is credited as killed on the pristine tree");
  // C9-01/C9-03: the unstrippable file is a PS-READ failure of the real check, on the red tree and on the pristine tree, and is never credited.
  const unstrippedText = { ...raw, [STOP_REL]: raw[STOP_REL].replace(UNSTRIPPABLE_PROBE.from, () => UNSTRIPPABLE_PROBE.to) };
  if (!check(unstrippedText).some(([rule, msg]) => rule === "PS-READ" && msg.includes(STOP_REL))) problems.push("a source the scanner cannot strip is not a PS-READ failure of the check");
  if (d.killed.includes("proof-unstrippable-stop-source") || quiet.killed.includes("proof-unstrippable-stop-source")) problems.push("an unstrippable source is credited as killed");
  if (!d.notExercised.includes(UNSTRIPPABLE_PROBE.name) && !d.errors.some((e) => e.includes("'proof-unstrippable-stop-source'") && e.includes("made the source unreadable"))) problems.push("an unstrippable source is not reported while another rule fails");
  if (!quiet.notExercised.includes(UNSTRIPPABLE_PROBE.name) && !quiet.errors.some((e) => e.includes("'proof-unstrippable-stop-source'") && e.includes("made the source unreadable"))) problems.push("an unstrippable source is not reported on the pristine tree");
  if (!quiet.errors.some((e) => e.includes("'proof-unreadable-halt-source'") && e.includes("made the source unreadable"))) {
    problems.push("an unreadable mutated source is not reported on the pristine tree");
  }
  // C8-07 (contract 8, N4, Codex): a probe that makes a source unreadable is NOT credited when its own rule already fails on the baseline
  // for a readable reason. The baseline is red because the stop check returns null (PS-20, readable). The probe is a PS-2 edit that leaves
  // an unterminated string in the consult guard, so the scanner cannot read the runner: PS-20 reports that, and the probe is not credited.
  const redCallback = { ...raw, [RUNNER_REL]: raw[RUNNER_REL].replace("haltCheck: () => platformStopRefusal(sys, stopDir, STOP_AFTER_WORK),", () => "haltCheck: () => null,") };
  const unreadableGuard = { name: "proof-unreadable-on-red-rule", rule: "PS-2", rel: RUNNER_REL, from: "    const haltedReview = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);", to: "    const haltedReview = 'open;" };
  const redRules = ruleSet(check(redCallback));
  if (!redRules.has("PS-20")) problems.push("the callback probe does not make PS-20 fail");
  const dRed = selfTestDetail(redCallback, [unreadableGuard], redRules);
  if (dRed.killed.includes("proof-unreadable-on-red-rule")) problems.push("a probe that makes the source unreadable is credited while its rule already fails for a readable reason");
  if (!dRed.errors.some((e) => e.includes("'proof-unreadable-on-red-rule'") && e.includes("made the source unreadable"))) {
    problems.push("an unreadable probe is not reported while PS-20 already fails for a readable reason");
  }
  // The baseline's own unreadability is a baseline error and is NOT newly unreadable: here the indep source is unreadable on the baseline
  // (an unterminated string), and a PS-2 probe on the runner (readable both before and after) is judged by its own rule and killed.
  const unreadableBaseline = { ...raw, [INDEP_REL]: raw[INDEP_REL].replace("    let got: Extract<SessionResult, { ok: true }> | null = null;", () => "    let got: Extract<SessionResult, { ok: true }> | null = null;\n    const unreadableBaseline = 'open;") };
  const baseRules = ruleSet(check(unreadableBaseline));
  const candidate = MUTATIONS.find((m) => m.name === "runner-candidate-deleted");
  const dBase = selfTestDetail(unreadableBaseline, [candidate], baseRules);
  if (!check(unreadableBaseline).some(([, msg]) => msg.includes("the scanner cannot read the source"))) problems.push("the baseline probe is not unreadable");
  if (!dBase.killed.includes("runner-candidate-deleted")) problems.push("a probe on a readable source is not judged by its own rule while another source is unreadable on the baseline");
  // By source (N4): the key is the rule AND the source. A probe that makes the RUNNER unreadable for PS-20 is new, although the INDEP source
  // is unreadable for PS-20 on the baseline; a key of the rule alone would call it baseline and credit it.
  const dSource = selfTestDetail(unreadableBaseline, [unreadableGuard], baseRules);
  if (dSource.killed.includes("proof-unreadable-on-red-rule")) problems.push("an unreadable source is credited because another source is unreadable for the same rule on the baseline (keys are not by source)");
  if (!dSource.errors.some((e) => e.includes("'proof-unreadable-on-red-rule'") && e.includes("made the source unreadable"))) problems.push("a newly unreadable source is not reported when the same rule is unreadable on another source");
  // Multi-edit mutations (contract 8): overlapping anchors are refused, and two non-overlapping edits are applied to the pristine text together.
  if (applyEdits("abcdef", [{ from: "abc", to: "X" }, { from: "cde", to: "Y" }]).problem === undefined) problems.push("overlapping edits are not refused");
  if (applyEdits("abcdef", [{ from: "ab", to: "X" }, { from: "ef", to: "Y" }]).text !== "XcdY") problems.push("two edits are not applied to the pristine text together");
  // A probe that survives, or runs although its rule already fails, is a proof failure too (its own line names it).
  problems.push(...d.errors.filter((e) => e.includes(" survived;")));
  return problems.map((p) => `PS-PROOF: ${p}`);
}

/** Set on a red tree: the one-line summary the self-test prints after its findings. */
let RED_SUMMARY = null;
/** Set by the F17 proof when it runs, so run() can say when it did not. */
let PROOF_RAN = false;

function run() {
  const raw = {};
  for (const rel of SOURCES) raw[rel] = read(rel);
  const problems = check(raw);
  // F17: the self-test runs on a red tree too; its anchor checks and its proof are not skipped.
  const d = selfTestDetail(raw, MUTATIONS, ruleSet(problems));
  const hasMissing = problems.some(([rule]) => rule === "PS-0");
  PROOF_RAN = false;
  const errors = [...problems.map(([, msg]) => msg), ...d.errors, ...(hasMissing ? [] : proofF17(raw))];
  if (!hasMissing && !PROOF_RAN) errors.push("PS-PROOF: the F17 proof did not run");
  if (problems.length > 0) {
    RED_SUMMARY = `val-projectos-kernel-platform-stop1a: self-test on a red tree: ${d.killed.length} mutations killed, ${d.notExercised.length} not exercised (rule already failing), ${d.stale} stale anchors`;
  }
  for (const [rel, needles] of Object.entries(TESTS)) {
    const t = read(rel);
    if (t === null) {
      errors.push(`PS-T: ${rel} is missing`);
      continue;
    }
    const blanked = stripped(t);
    if (!blanked.ok) {
      errors.push(`PS-READ: ${rel} is unreadable: the scanner cannot read the source (${blanked.why}); its needles are not checked against unstripped text`);
      continue;
    }
    for (const n of needles) if (!blanked.text.includes(n)) errors.push(`PS-T: ${rel} no longer proves "${n}"`);
  }
  return errors;
}

if (require.main === module) {
  const e = run();
  if (e.length) {
    e.forEach((x) => console.error("FAIL: " + x));
    if (RED_SUMMARY !== null) console.error(RED_SUMMARY);
    console.error("val-projectos-kernel-platform-stop1a: " + e.length + " error(s)");
    process.exit(1);
  }
  console.log(`val-projectos-kernel-platform-stop1a: PASS (${MUTATIONS.length} named mutations killed)`);
}

module.exports = { run, check, selfTest, MUTATIONS, TESTS };
