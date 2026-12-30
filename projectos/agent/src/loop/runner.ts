/**
 * The loop itself: authorise, brief, run, verify, correct, and stop for a decision.
 *
 * IT IS A SEQUENCE OF REFUSALS WITH SOME WORK IN THE MIDDLE. Nine things are established before a
 * worker is started, and each of them can end the run: a governed project, a checkout that matches
 * it, a phase the plan authorises, a brief that invented nothing, an authorised worker with an
 * absolute executable. Only then is anything spawned. The ordering is the safety argument — every
 * check that runs after a spawn is a check that runs too late.
 *
 * THE CORRECTION LOOP IS THE ONLY PLACE IT REPEATS. A failing check sends the phase back to the
 * worker, bounded by `MAX_CORRECTION_ATTEMPTS`, and the decision to repeat is `decideContinuation`'s
 * alone. This module never decides that something is ordinary.
 *
 * TWO BOUNDARIES, STATED RATHER THAN IMPLIED.
 *  - It does not create the durable phase record. Phase creation is `projectos phase new`, which has
 *    its own authorisation gate; duplicating it here would be a second way to admit a phase. So until
 *    a record exists the loop reports "starting" each time, which is true.
 *  - The correction bound is per invocation. Re-running after a human has read the failure starts a
 *    fresh budget, deliberately: the human choosing to try again IS the gate, and a permanently
 *    exhausted session would be a phase nobody could retry.
 *
 * Created in PROJECTOS-RECOVERY-AUTONOMOUS-LOOP1A.
 */
import type { System } from '../system.js';
import { DEFAULT_PLAN_RELPATH, loadGovernedContext, refusalLines, type GovernedContext } from '../governedContext.js';
import { verifyExecutionContext } from './observation.js';
import { candidateDigest, computeCandidateIdentity, describeCandidateDrift } from './candidateIdentity.js';
import { programmeStateTailPaths } from '../closureGate.js';
import { commitLocalCandidate } from './localCandidateCommit.js';
import { consumeAnsweredOwnerGates, ownerGateReceiptRelPath } from './ownerGateReceipts.js';
import { runTechnicalContinuation, performableTechnicalActions } from './technicalContinuation.js';
import { resolveTechnicalDelegation } from './gatekeeperConfig.js';
import { committedGatekeeperDecider, resolveReviewerSeats, reviewStateDirOf, reviewStateUnverifiable } from './reviewerSeats.js';
import { selectNextPhase, selectionStopLines, type SelectionStop } from './selection.js';
import { phaseScopeText } from '../workforce/facts.js';
import { workforceForRun } from '../workforce/orchestrator.js';
import { buildWorkerBrief, briefProvenanceProblems, type WorkerBrief } from './brief.js';
import {
  committedExecutionProblems,
  resolveReviewer,
  resolveWorker,
  gitDirectoryInspector,
  argvGrants,
  fileGrantsNotFiles,
  gitIgnoredUnder,
  grantedPaths,
  phaseCorrectionExcludedPaths,
  phaseWritePaths,
  writePathGrants,
  correctionFileProblem,
  approvedGrantProblem,
  type AdapterRegistry,
  type WorkerOutcome,
  type WorkerSession,
  ownRecordsOnly,
} from './workers.js';
import { BUILT_IN_ADAPTERS, CONTEXT_POINTABLE_KINDS, contextPointerPathOf } from './adapters/claudeCodeCli.js';
import { collectEvidence, configuredChecks, phaseCopyChecks, requiredChecks, runChecks, runPhaseCopyChecks, type CheckResult, type ExecutionEvidence } from './verification.js';
import { withPinnedValidators } from './pinnedValidators.js';
import { runDoctor, doctorRefusalLines, type DoctorReport } from '../doctor.js';
import {
  decideContinuation,
  loopStopLines,
  MAX_CORRECTION_ATTEMPTS,
  outstandingReviews,
  PROTECTED_EFFECT_FIELDS,
  type EffectsRecord,
  type LoopStop,
  type LoopStopCode,
  type ReviewFinding,
} from './outcome.js';
import { readWorkRecord, type WorkState } from './workRecord.js';
import { resumeLoopRecordsOf } from '../context/resumeLoopRecords.js';
import { takeGatekeeperTurn, type GatekeeperTurnDeps, type GatekeeperTurnInput } from './gatekeeperTurn.js';
import { takeInteractiveTurn, type InteractiveGatekeeperDeps } from './interactiveGatekeeper.js';
import {
  provenanceKindOfPath,
  technicalDelegationCondition,
  TECHNICAL_ACTIONS,
  type CandidateIdentity,
  type CheckedTechnicalDecision,
  type TaskEnvelope,
} from '@projectos/core';
import { contextPathOf, prepareRunContext, type StoredContextEvidence } from '../context/contextRun.js';
import { nodeContextPorts, type ContextManagerPorts } from '../context/contextPorts.js';
import { checkoutIdentityOf } from '../context/contextCheckout.js';
import { beginStoreGuard, endStoreGuard, storeGuardBaselineProblem, type StoreGuardVerdict } from '../context/contextStoreGuard.js';
import { afterProposalDoor } from '../context/proposalDoorStep.js';
import { proposalBudgetOf } from '../context/proposalBudget.js';
import { openProposalDoor } from '../memory/proposalDoor.js';
import { nodeInstallationStateDir } from '../nodeRuntimeRoot.js';
import { nodeEntryProbe } from '../search/nodeHost.js';
import { documentFsOver } from '../search/ports.js';
import type { DurableBinding } from './degradedMode.js';
import {
  authorityWrapper,
  committedGovernanceOwner,
  degradedWorkSubject,
  deriveUnavailabilityId,
  runDegradedWork,
  type DegradedOperation,
  type DegradedOutcome,
} from './degradedMode.js';
import { authoriseCorrection, CORRECTION_PROTECTED_PATHS, correctionMaximumOf, pathsNamedIn } from './correctionBoundary.js';
import {
  gateBlockedByReconciliation,
  type GatekeeperUnavailabilityCause,
  type LedgerEntry,
} from '@projectos/core';
import * as store from './session.js';
import { attemptEffectsPath, attemptEffectsRel, attemptOwnerPath, beginAttempt, carryLegacyIntoLedger, hasLedger, describeLedger, judgeAttempt, namedProtected, reconcileAttempts } from './attemptLedger.js';
import {
  creditedReviews,
  independentReviews,
  reviewPassed,
  reviewerObjection,
  reviewerSummary,
  type ReviewerRecord,
} from './reviewRoles.js';
import { reviewAnchorKind, reviewedDigest, runIndependentReview, sealedReviewedEntries } from './independentReview.js';
import { reconcileCandidate, type ReviewSeal } from './candidateReconciliation.js';
import { reviewOnlyGround, type ReviewOnlyGround, type ReviewOnlyRequest } from './reviewOnly.js';
import { platformStopRefusal, STOP_AFTER_WORK, STOP_NOTHING_DONE } from './platformStop.js';
import {
  digestOf,
  invocationIdFor,
  redactArgv,
  writeInvocation,
  INVOCATION_SCHEMA_VERSION,
  type InvocationFacts,
} from './invocation.js';

/**
 * One truthful transition in the life of a work item.
 *
 * Deliberately not the record itself: the loop knows what it is doing, not where that is stored or
 * what it was before. Assembling a `WorkRecord` from these is the entrypoint's business.
 */
export interface WorkStateReport {
  readonly state: WorkState;
  readonly phaseId: string;
  readonly sessionId?: string | null;
  readonly attempt?: number | null;
  readonly subjectCommit?: string | null;
  readonly lastCompletedStep?: string | null;
  readonly lastStopCode?: LoopStopCode | null;
  readonly lastStopDetail?: string | null;
  readonly gateDecisionId?: string | null;
  readonly nextCandidateAction?: string | null;
  readonly ownerRequired?: boolean;
}
export interface RunOptions {
  /** Which authorised worker to use. Omitted takes the project's default. */
  readonly workerId?: string;
  /**
   * Prepare everything and stop before starting a worker. The brief is built and checked and the
   * decision still reported, so the run can be reviewed before anything is spawned — and nothing is
   * written, not even the brief (PROJECTOS-KERNEL-TRUTH1A, D5).
   */
  readonly dryRun?: boolean;
  /**
   * Select the phase's specialist team automatically (PROJECTOS-AGENT-WORKFORCE1A). Set by the `run`
   * command; off for every other caller, so their behaviour and output are unchanged. The workforce only
   * SELECTS and RECORDS here — specialist execution is not activated — and it never stops the run.
   */
  readonly workforce?: boolean;
  /**
   * The process that invoked ProjectOS, recorded before any worker is spawned. Injected so a test
   * can assert deterministic values; a real run supplies its own — see `invocation.ts` for why this
   * exists and, importantly, what it does NOT establish.
   */
  readonly invocation?: InvocationFacts;
  /**
   * Continue the session this phase and commit already have, instead of starting a new one.
   *
   * Rejoining used to happen by ITSELF: the session id was phase+commit, so a second `--execute` at
   * the same commit found the earlier record, adopted its `providerRef` and continued that worker.
   * Continuing an earlier run is a different operation from starting one and now takes saying so.
   */
  readonly resume?: boolean;
  /** The session a resume continues. Required with `resume`; never derived. */
  readonly resumeSessionId?: string;
  /**
   * REVIEW ONLY (REVIEW-ONLY-ENTRY, three-seat contract of 24 Dec 2026). Ask the independent reviewer about the candidate the
   * session named by `resumeSessionId` left, and put the result to the gatekeeper, WITHOUT dispatching the worker: no start,
   * no rejoin, no recovery, no write grant, no check re-run, no brief, session or invocation record rewritten, no correction
   * and no continuation. Allowed only for a candidate the recorded gate request it names shows was checked, and only while the
   * checkout is exactly that candidate (`reviewOnly.ts`). Absent, every run is what it always was.
   */
  readonly reviewOnly?: ReviewOnlyRequest;
  /** Adapter registry. Injected so a test can register a worker kind without spawning a process. */
  readonly adapters?: AdapterRegistry;
  /**
   * The unattended reviewer, when one is configured.
   *
   * ABSENT BY DEFAULT, AND THE DEFAULT BUILD IS UNCHANGED BY THIS. With no gatekeeper the loop stops
   * exactly where it always stopped and the owner carries it onward — which is the correct behaviour
   * while no reviewer exists, and means wiring this in cannot alter a run nobody configured. When one
   * IS configured, a stop the reviewer may answer becomes a request instead of the end of the run.
   */
  readonly gatekeeper?: GatekeeperTurnDeps | InteractiveGatekeeperDeps;
  /**
   * Called after every gatekeeper turn that actually reached the reviewer.
   *
   * THE LOOP DOES NOT WRITE THE LEDGER ITSELF. Spend and thread continuity are durable state, and
   * where durable state lives is the command's concern, not the loop's — the loop stays testable
   * without a filesystem. A caller that ignores this callback gets a correct run whose spend is
   * forgotten, which is why the command wires it and the tests assert it is called.
   */
  readonly onGatekeeperTurn?: (entry: LedgerEntry, providerResponseId: string | null) => void;
  /**
   * Durable work state, reported as the loop reaches it.
   *
   * A PORT, exactly like `onGatekeeperTurn` and `admitSpend`: this file owns no durability, and the
   * entrypoint decides whether anything is written down. Absent by default, so a run nobody
   * configured behaves precisely as it always did.
   *
   * IT REPORTS; IT NEVER ASKS. The loop does not read work state back, and no return value can
   * change what it does next — a checkpoint that could redirect execution would be authority, and it
   * is not. What the loop decides is decided by the governed chain, unchanged.
   */
  readonly onWorkState?: (progress: WorkStateReport) => void;
  /**
   * Continuing without a reviewer, on the owner's committed risk.
   *
   * ABSENT BY DEFAULT, exactly like `gatekeeper` above, and for the same reason: with this unset the
   * loop stops at the owner's three-way choice precisely where it always did, so wiring it in cannot
   * alter a run nobody configured. When it IS set, the loop looks for the owner's COMMITTED grant —
   * and finding none, still stops. There is no configuration under which degraded mode begins
   * without a committed grant.
   *
   * `grantId` names which grant to look for; the owner chose ACCEPT RISK by committing it. `operation`
   * is the single non-protected thing this run would do, checked against the grant's scope before
   * anything is spent.
   */
  readonly degradedMode?: {
    /**
     * WHICH committed grant to look for. A pointer, never an authority.
     *
     * Naming a grant asserts nothing: the record still has to exist in the git object store, bind
     * this project, phase, subject commit and outage, name the recorded owner, stay inside its
     * scope and bound, and not already be spent. A wrong id simply finds nothing.
     */
    readonly grantId: string;
    /**
     * What to do, from the closed vocabulary. Not a command, not a script, not a callback.
     *
     * EVERY OTHER INPUT IS DERIVED, NOT ACCEPTED. The recorded owner comes from the approved plan's
     * own governance block, the project and phase from the governed context, the subject from the
     * observed head, and the outage identity from the unavailability that actually happened. There
     * is deliberately no option through which a caller could supply an owner, a provenance flag, or
     * the work itself — authority a caller can state is not authority.
     */
    readonly operation: DegradedOperation;
    /**
     * Where the installation records what degraded mode spends.
     *
     * SUPPLIED BY THE COMPOSITION ROOT, never derived here. A state directory this module chose for
     * itself could end up inside the governed project, which is the defect the durable record exists
     * to close.
     */
    readonly durable: DurableBinding;
  };
  /*
   * THERE IS NO CORRECTION-MAXIMUM OPTION. The boundary a correction may write is the phase's approved
   * writePaths, derived in this file from the same grant the first dispatch receives (Card 20b, B).
   * It used to be a caller-supplied option that `commands/run.ts` never set, so every gatekeeper
   * amendment was refused as outside a boundary of nothing. A caller-supplied ceiling is a second source
   * of write authority, and the ceiling is exactly what must not be settable from outside.
   */
  /** Owner gates the approved plan names for this phase; the reviewer may never grant one. */
  readonly ownerOnlyActions?: readonly string[];
  /** Who the approved plan says reviews. Never derived from a caller flag. */
  readonly expectedDecider?: string;
  /**
   * Where the platform stop record is read from. ABSENT IN PRODUCTION, which reads the installation's
   * own state directory; a test names a temporary one so engaging a stop never touches the owner's.
   * `null` is an unresolvable directory and refuses, like every other unknown here.
   */
  readonly platformStopStateDir?: string | null | undefined;
  /**
   * The envelope this run was admitted under (PROJECTOS-CONTEXT-MANAGER1A): `admittedRunEnvelopeOf(ctx)` and nothing else.
   *
   * IT KEYS THE STORED CONTEXT AND GRANTS NOTHING. Absent or null, the run retrieves nothing and behaves exactly as it always
   * did. Present, the context manager reads what is stored for THIS envelope's tenant, domain and project, the loop records
   * what it read, and the worker is pointed at a fenced file of it. An envelope that does not read as an admitted run
   * refuses the run before any worker exists. It never selects, advances or closes a phase and never widens a write grant.
   */
  readonly runEnvelope?: TaskEnvelope | null | undefined;
  /** The context manager's ports. ABSENT IN PRODUCTION, which builds them from the `System`; a test supplies its own. */
  readonly contextPorts?: ContextManagerPorts | undefined;
  /**
   * The installation's state directory, where the retrieval ledger lives (outside every project tree). ABSENT IN PRODUCTION, which
   * asks `nodeInstallationStateDir()`; a test supplies its own. Null means the installation gives none, and a run that has an
   * envelope is refused, saying the fix.
   */
  readonly contextStateDir?: string | null | undefined;
}

export type RunResult =
  | {
      readonly ok: false;
      readonly lines: readonly string[];
      /**
       * Present when the run did not start because SELECTION said so — the plan is finished, or the
       * next phase is at a status the loop may not move it from. That is a governed answer, not a
       * broken environment, and continuation must be able to tell the two apart.
       */
      readonly selectionStop?: SelectionStop;
    }
  | {
      readonly ok: true;
      readonly lines: readonly string[];
      readonly phaseId: string;
      readonly sessionId: string;
      readonly stop: LoopStop | null;
      readonly attempts: number;
      /** What the degraded-mode path did, when one was configured and the reviewer was unreachable. */
      readonly degraded?: DegradedOutcome | undefined;
    };

function refused(lines: readonly string[]): RunResult {
  return { ok: false, lines };
}

/**
 * The run evidence with the stored text the worker was shown named in it (PROJECTOS-CONTEXT-MANAGER1A): each item's path, the hash
 * of its whole text and its provenance rank, what was withheld and why, and the decisions held. Evidence of a run with no stored
 * context is unchanged: there is no `storedContext` key, not an empty one.
 */
function withStoredContext(evidence: ExecutionEvidence, stored: StoredContextEvidence | null): ExecutionEvidence {
  return stored === null ? evidence : ({ ...evidence, storedContext: stored } as ExecutionEvidence);
}

/** The plan-memory paths the project's configuration names, kept only when they are of the shape a committed read accepts. */
function planMemoryPathsOf(context: GovernedContext): readonly string[] {
  const memory = context.config.planMemory;
  const named = [memory?.planPath, memory?.currentStatePath];
  return named.filter((path): path is string => typeof path === 'string' && provenanceKindOfPath(path) === 'plan-memory');
}

/**
 * Add correction grants to a worker's argv without disturbing anything else it was given.
 *
 * APPENDED TO THE EXISTING `--allowedTools` VALUE rather than replacing it, so the records the worker
 * already owns stay writable and the grant list remains one flag. Only Edit and Write ever arrive
 * here - `authoriseCorrection` emits nothing else - so no shell reaches the worker and git stays
 * unreachable.
 */
function withCorrectionGrants(args: readonly string[], grants: readonly string[]): readonly string[] {
  const out = [...args];
  const i = out.findIndex((a) => a === '--allowedTools' || a === '--allowed-tools');
  if (i >= 0 && out[i + 1] !== undefined) {
    out[i + 1] = `${out[i + 1]},${grants.join(',')}`;
    return out;
  }
  return [...out, '--allowedTools', grants.join(',')];
}

/**
 * The paths a phase scope names, for the workforce's `scopePaths` EVIDENCE ONLY (Card 23, C).
 *
 * Nothing that grants or excludes reads this. The correction maximum comes from the approved writePaths and
 * the explicit lists (`correctionMaximumOf`); the scope is prose and confers no write authority, and it
 * determines no exclusion. `pathsNamedIn` is a reading aid here and no more.
 */
function scopeImplementationPaths(context: GovernedContext, phaseId: string): readonly string[] {
  const phases = context.plan['phases'];
  if (!Array.isArray(phases)) return [];
  const phase = phases.find(
    (p): p is Record<string, unknown> =>
      typeof p === 'object' && p !== null && (p as Record<string, unknown>)['phaseId'] === phaseId,
  );
  const scope = phase === undefined ? undefined : phase['scope'];
  return typeof scope === 'string' ? pathsNamedIn(scope) : [];
}

/**
 * A concrete example path for the gatekeeper, drawn from one entry of the correction maximum.
 *
 * A file entry is shown as itself. A directory entry (`dir/**`) is not a path the gatekeeper may name, so it
 * is described as "a file beneath dir/", which is what the amendment must actually name.
 */
function exampleCorrectablePath(entry: string | undefined): string {
  if (entry === undefined) return '';
  return /\/\*\*$/.test(entry) ? `a file beneath ${entry.replace(/\/\*\*$/, '')}/` : requestSpelling(entry);
}

/**
 * The spelling the gatekeeper requests a maximum entry by. A root file is granted anchored (`./name`) but is
 * requested by its canonical path (`name`), which is the only form the correction boundary accepts (round 3, COR-02).
 */
function requestSpelling(entry: string): string {
  return entry.startsWith('./') ? entry.slice(2) : entry;
}

/**
 * The programme the active approved plan declares, or `''` when it declares none.
 *
 * A DELEGATION IS PROGRAMME-SCOPED, so resolving one needs this. An empty string is deliberately not
 * a wildcard: `checkClosureDelegationRecord` compares it against the record's `programmeScope` and
 * refuses a mismatch, so a plan without a programme resolves no delegation at all rather than matching
 * every one.
 */
function programmeIdOf(context: GovernedContext): string {
  const id = context.plan['programmeId'];
  return typeof id === 'string' ? id.trim() : '';
}

/**
 * What a technical continuation actually did, so the run can say so truthfully.
 *
 * IT RETURNED `void`, AND THAT WAS A HIGH FINDING. A refusal — a candidate that drifted, a remote
 * that moved, a rejected push — was logged and then vanished: no stop was established, the loop
 * exited with `stop === null`, and the durable work state was written as COMPLETE. So the executor
 * could refuse correctly and the record could still say the phase had finished, which is the exact
 * class of untruth this programme's checkpoint exists to prevent.
 *
 * `NO_ACTION` IS NOT SUCCESS EITHER. Reaching an approved success stop and then performing nothing —
 * because the decision named no action this runtime performs, or because the facts it needed never
 * arrived — is a run that did not do what it was approved to do. It fails towards BLOCKED, which is
 * the same direction every other classification in this loop fails.
 */
type ContinuationResult =
  | { readonly kind: 'APPLIED' }
  | { readonly kind: 'REFUSED'; readonly detail: string }
  | { readonly kind: 'NO_ACTION'; readonly detail: string };

/** How much of a failing check's output the reviewer is shown. Enough to locate a failure, bounded. */
const CHECK_OUTPUT_TAIL = 4000;

/**
 * How many candidate paths the reviewer is shown by name.
 *
 * The DIGEST covers every one of them, so this bounds the prompt and not the binding. Enough to see
 * the shape of an ordinary phase's change set; a larger one is summarised by count rather than
 * enumerated into a paid call.
 */
const CANDIDATE_ENTRIES_SHOWN = 200;

/**
 * What ended the attempt, in the loop's own stop vocabulary, or `null` when nothing did.
 *
 * THREE OUTCOMES, THREE ANSWERS, AND THE THIRD IS THE POINT. A worker that refused, a worker that
 * exited non-zero and a worker that was ended for running past its bound are different events, and
 * for a long time the third could not happen at all. Now that it can, it must not arrive wearing one
 * of the other two names: a timeout reported as a refusal tells the reviewer the worker said
 * something it never said, and a timeout reported as an exit code invents a status the run never had.
 */
function describeWorkerOutcome(o: WorkerOutcome): { stop: LoopStop | null; line: string } {
  if (o.kind === 'refused') return { stop: { code: 'WORKER_REFUSED', detail: o.detail }, line: `worker refused: ${o.detail}` };
  // A usage limit is a review outcome only (contract 10A); a phase worker that reports one is refused, as any refusal is.
  if (o.kind === 'usageLimited') return { stop: { code: 'WORKER_REFUSED', detail: o.detail }, line: `worker refused: ${o.detail}` };
  if (o.kind === 'timedOut') {
    const seconds = Math.round(o.afterMs / 1000);
    return {
      stop: {
        code: 'WORKER_TIMED_OUT',
        detail:
          `the worker did not finish within ${seconds}s and was ended; anything it left behind ` +
          'describes work that was cut off rather than a result',
      },
      line: `worker timed out after ${seconds}s`,
    };
  }
  const tail = o.stderr.trim() === '' ? '' : ` — ${o.stderr.trim().split(/\r?\n/).slice(-1)[0]}`;
  return {
    stop: o.exitCode === 0 ? null : { code: 'WORKER_REFUSED', detail: `the worker exited ${o.exitCode}${tail}` },
    line: `worker exited ${o.exitCode}`,
  };
}

/** The refusal for a review state folder that cannot be verified. Plain, names both sides, and says nothing was written. */
const REVIEW_STATE_UNVERIFIABLE_LINES: readonly string[] = [
  'REFUSED (REVIEW_STATE_UNVERIFIABLE): the folder where the review keeps its trusted state cannot be verified: the account profile folder',
  '  from the operating system and the folder the environment names (LOCALAPPDATA on Windows; XDG_STATE_HOME or HOME elsewhere) disagree,',
  '  or the profile folder is not available. No reviewer was asked, and nothing was written.',
];

/**
 * Run one phase of the approved plan as far as it can go without a human decision.
 *
 * Returns lines for the CLI plus the structured outcome. A live run writes the brief, the session record
 * and the evidence, and nothing else — no phase transition, no commit, no closure; a dry run writes
 * nothing at all. Those are gates, and
 * a loop that performed them would be the thing this design exists to prevent.
 */
export function runLoop(sys: System, root: string, options: RunOptions = {}): RunResult {
  // THE PLATFORM STOP, BEFORE ANYTHING IS READ, WRITTEN OR SPAWNED (PROJECTOS-KERNEL-PLATFORM-STOP1A).
  //
  // Asked here and again at every later step that can have an effect — the dispatch, the paid review,
  // the local candidate commit, the independent review, degraded mode, an owner receipt, the technical
  // continuation and the final answer — because R7 judges the stop when an action EXECUTES. A stop
  // engaged while a worker runs therefore ends the run at the next of these, not at the next run.
  const stopDir = options.platformStopStateDir;
  const stoppedAtEntry = platformStopRefusal(sys, stopDir);
  if (stoppedAtEntry !== null) return refused(stoppedAtEntry);
  // THE REVIEW STATE FOLDER, VERIFIED OR REFUSED (OS-1a, P1). Production names no folder, so the one this run would read is the environment's,
  // and it is cross-checked against the account profile. Unverifiable means STOP: a run must not treat a redirected folder as "no folder" and
  // go on with single-seat pins, limit marks and kept sections all skipped. An absent folder (no state location on this host) is not this case.
  if (reviewStateUnverifiable(options.contextStateDir)) return refused(REVIEW_STATE_UNVERIFIABLE_LINES);
  const contextResult = loadGovernedContext(sys, root);
  if (!contextResult.ok) return refused(refusalLines(contextResult));
  const context: GovernedContext = contextResult.context;

  const verification = verifyExecutionContext(sys, root, context);
  if (verification.mismatches.length > 0) {
    return refused(['REFUSED (CONTEXT_MISMATCH): the checkout does not match the project the loop was asked to run', ...verification.mismatches.map((m) => `  - ${m}`)]);
  }

  const selection = selectNextPhase(sys, root, context);
  if (selection.kind === 'stop') return { ok: false, lines: selectionStopLines(selection.reason), selectionStop: selection.reason };
  const phaseId = selection.planPhase.phaseId;

  // THE INVOCATION IS ESTABLISHED BEFORE THE SESSION, because it now names it.
  //
  // A fresh live execution gets a session of its own. `--resume` addresses an existing session by
  // name instead, and is the ONLY way to continue an earlier worker — which is what makes rejoining
  // a deliberate operation rather than something that happens because the commit did not move.
  const facts: InvocationFacts = options.invocation ?? {
    pid: process.pid,
    ppid: process.ppid,
    argv: process.argv,
    cwd: process.cwd(),
  };
  const invokedAt = sys.now();
  const invocationId = invocationIdFor(phaseId, invokedAt, facts.pid);
  // A REVIEW-ONLY PASS ADDRESSES AN EXISTING SESSION BY NAME, exactly as a resume does, and starts nothing.
  const reviewOnly: ReviewOnlyRequest | null = options.reviewOnly ?? null;
  if (reviewOnly !== null) {
    const conflicts = [
      ...(options.dryRun === true ? ['a dry run asks no reviewer'] : []),
      ...(options.resume === true ? ['`--resume` continues the worker, which a review-only pass never does'] : []),
      ...(options.gatekeeper?.mode !== 'interactive' ? ['it puts its result to the interactive gatekeeper, and this run has none'] : []),
      ...(options.runEnvelope !== undefined && options.runEnvelope !== null ? ['it shows no stored context to any worker'] : []),
      ...(options.degradedMode !== undefined ? ['it never continues unreviewed'] : []),
    ];
    if (conflicts.length > 0) return refused(['REFUSED (REVIEW_ONLY_NOT_COMBINABLE): a review-only pass cannot be combined with what this run was given', ...conflicts.map((c) => `  - ${c}`)]);
  }
  const resuming = options.resume === true || reviewOnly !== null;

  // A RESUME NAMES ITS SESSION. It cannot derive one, because every fresh execution now carries a run
  // discriminator — so a resume that guessed `phase-head` would look at an id no execution ever
  // writes, find nothing, and START A NEW WORKER while reporting a resume. That is worse than
  // refusing: it loses the stuck worker's conversation and says nothing.
  const sessionId = resuming
    ? (options.resumeSessionId ?? '')
    : store.sessionIdFor(phaseId, String(verification.observed.head), invocationId.slice(0, 8));
  if (sessionId === null || sessionId === '' || !store.isSafeSessionId(sessionId)) {
    return refused(
      resuming
        ? [
            options.reviewOnly !== undefined && options.reviewOnly !== null
              ? 'REFUSED (NO_SESSION_NAMED): `--review-only` reviews one named session and will not guess which.'
              : 'REFUSED (NO_SESSION_NAMED): `--resume` continues one named session and will not guess which.',
            '  - pass `--session <sessionId>`; the id is on the run you are continuing, and its records',
            '    are in .projectops/execution/',
          ]
        : [`REFUSED (UNSAFE_PHASE_ID): phase '${phaseId}' does not make a safe record name, so this run can have no durable records`],
    );
  }
  // THE ATTEMPT RECORDS ARE NAMED AFTER THE SESSION (owner Card 28a), so an id that already carries their infix could make one
  // session's records read as another's attempts. Refused here, before anything is read or written under it.
  if (sessionId.includes('.attempt-')) {
    return refused([`REFUSED (UNSAFE_SESSION_ID): session '${sessionId}' contains '.attempt-', which names a session's attempt records`]);
  }
  const briefFile = store.briefPath(root, sessionId);

  // A RUN WITH AN ADMITTED ENVELOPE GETS ITS STORED CONTEXT BY REFERENCE (PROJECTOS-CONTEXT-MANAGER1A): the brief names the file,
  // by the one path the loop derives from its own. The file is made only after every check below has passed.
  const contextEnvelope = options.runEnvelope ?? null;
  const briefRecords = {
    briefPath: briefFile,
    findingsPath: store.findingsPath(root, sessionId),
    // The account of the attempt this run would dispatch first (owner Card 28a); the brief is rewritten for every later one.
    effectsPath: attemptEffectsPath(root, sessionId, reconcileAttempts(sys, root, sessionId).attempts + 1),
    evidencePath: store.evidencePath(root, sessionId),
  };
  const briefResult = buildWorkerBrief(context, phaseId, verification.observed, sys.now(), briefRecords);
  if (!briefResult.ok) {
    return refused(['REFUSED (BRIEF_NOT_BUILDABLE): no worker brief could be built from the approved plan', ...briefResult.problems.map((p) => `  - ${p}`)]);
  }
  // LET, BECAUSE THE BRIEF NAMES THE CONTEXT FILE ONLY WHEN ONE WILL EXIST: a run with nothing stored places none, so it is
  // rebuilt below, once the retrieval has said whether there is a file.
  let brief: WorkerBrief = briefResult.brief;

  // The brief must contain nothing that is not in the plan, the config or the checkout. This is the
  // check that keeps "the loop hands over no free text" a property rather than a claim.
  const invented = briefProvenanceProblems(brief, context, verification.observed);
  if (invented.length > 0) {
    return refused(['REFUSED (BRIEF_NOT_DERIVED): the brief carries content that is in no governed source', ...invented.map((p) => `  - ${p}`)]);
  }

  // A REVIEW-ONLY PASS USES THE SESSION'S OWN BRIEF, AS IT IS ON DISK, AND REWRITES NOTHING. The brief is one of the candidate's
  // files, and the reviewer is shown it only while it is byte for byte what the loop would write. So it is not rebuilt for
  // "now": it is shown to be the loop's by rebuilding it from the same governed sources with the time and the attempt account
  // the file itself names, and comparing the whole text. Anything else in it would be content from no governed source.
  if (reviewOnly !== null) {
    const onDisk = sys.readText(briefFile);
    const named = ((): Record<string, unknown> => {
      try {
        const parsed: unknown = onDisk === null ? null : JSON.parse(onDisk);
        return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
      } catch {
        return {};
      }
    })();
    const generatedAt = named['generatedAt'];
    const namedRecords = named['records'];
    const effectsPath = namedRecords !== null && typeof namedRecords === 'object' ? (namedRecords as Record<string, unknown>)['effectsPath'] : undefined;
    // THE CONTEXT FILE IS NAMED ONLY AS THE LOOP NAMES IT. A session that was handed stored context has the file's path in its
    // brief. Whether the brief names one is all that is taken from the file: the rebuild then carries the path the loop
    // derives for this session, so a brief naming any other path is not the text the loop would write and is refused below.
    // The file itself was retired when the attempt ended; were it back, the candidate would not be the recorded one.
    const namesContext = namedRecords !== null && typeof namedRecords === 'object' && Object.hasOwn(namedRecords, 'contextPath');
    const rebuilt = typeof generatedAt === 'string' && typeof effectsPath === 'string'
      ? buildWorkerBrief(context, phaseId, verification.observed, generatedAt, {
          ...briefRecords,
          effectsPath,
          ...(namesContext ? { contextPath: contextPathOf(root, sessionId) } : {}),
        })
      : null;
    if (
      onDisk === null || rebuilt === null || !rebuilt.ok || `${JSON.stringify(rebuilt.brief, null, 2)}\n` !== onDisk ||
      briefProvenanceProblems(rebuilt.brief, context, verification.observed).length > 0
    ) {
      return refused([
        `REFUSED (REVIEW_ONLY_BRIEF): the brief of session '${sessionId}' is not the one the loop would write for this phase at this commit.`,
        '  - a review-only pass shows the reviewer the session\'s own brief and rewrites nothing; a brief that is absent, changed,',
        '    or built from a plan or checkout that has since moved cannot be shown',
      ]);
    }
    brief = rebuilt.brief;
  }

  // What the loop is about to SPAWN must be what the owner committed, not what is on disk now — the
  // worker this loop starts can write to the config that names its own successor.
  const uncommitted = committedExecutionProblems(sys, root, context);
  if (uncommitted.length > 0) {
    return refused(['REFUSED (EXECUTION_CONFIG_UNCOMMITTED): the loop spawns only what the owner has committed', ...uncommitted.map((p) => `  - ${p}`)]);
  }

  // The project's own suites. A malformed entry is refused here rather than dropped, because a check
  // that quietly vanished from the list would make every later record overstate what was verified.
  const suites = configuredChecks(context.config as unknown as Record<string, unknown>);
  if (suites.problems.length > 0) {
    return refused(['REFUSED (BAD_CHECK_CONFIG): the project declares a check the loop cannot read', ...suites.problems.map((p) => `  - ${p}`)]);
  }

  // WHAT A CORRECTION MAY EVER WRITE, checked BEFORE a worker exists rather than when one asks.
  //
  // The maximum is the caller's, derived from the approved plan; this is where the approved plan gets
  // to veto it. A maximum that reaches into a path the phase scope names as implementation is refused
  // outright and the run does not start - not narrowed quietly, because a boundary that shrank on its
  // own would look like it had been honoured.

  // MANDATORY DOCTOR PREFLIGHT — autonomous execution.
  //
  // The first of the three contexts the approved plan makes mandatory. It runs BEFORE a worker is
  // resolved, let alone started, because the point is to refuse the run rather than to abandon one
  // midway: a worker that has already written half its records is not undone by discovering that
  // git was never reachable.
  //
  // It reads only. Doctor performs no action and authorises none — a failing preflight WITHHOLDS,
  // it does not substitute its own judgement for a gate. Advisory findings never reach here: only a
  // BLOCKING failure stops a run, so a slow disk cannot masquerade as a governance refusal.
  const preflight: DoctorReport = runDoctor(sys, root, {
    checkCommands: suites.checks.map((c) => c.command),
  });
  if (!preflight.safeToActAutonomously) {
    return refused(doctorRefusalLines(preflight, 'autonomous-execution'));
  }

  const resolution = resolveWorker(context, options.adapters ?? BUILT_IN_ADAPTERS, options.workerId);
  if (!resolution.ok) {
    return refused(['REFUSED (NO_AUTHORISED_WORKER): the loop has no worker it may start', ...resolution.problems.map((p) => `  - ${p}`)]);
  }

  // WHAT THIS PHASE'S IMPLEMENTER MAY WRITE: exactly the approved phase's `writePaths`, judged against the
  // real checkout before any worker exists. The scope sentence is prose and grants nothing. Any path that
  // cannot be granted refuses the run — a grant that quietly lost a path is not the grant the owner
  // approved. See `writePathGrants`.
  // THE PROJECT'S OWN GOVERNED FILES, as the configuration names them (repository-relative): never a grant.
  const memory = context.config.planMemory;
  const declaredWritePaths = phaseWritePaths(context.plan, phaseId);
  const governedForGrant: readonly string[] = [
    ...(memory?.planPath === undefined ? [DEFAULT_PLAN_RELPATH] : [memory.planPath]),
    ...(memory?.currentStatePath === undefined ? [] : [memory.currentStatePath]),
    ...(((context.config as unknown as Record<string, unknown>)['planSources'] as readonly string[] | undefined) ?? []),
    '.projectops/project-config.json',
  ];
  const grantInspector = gitDirectoryInspector(sys, root);
  const writeGrant = writePathGrants(root, declaredWritePaths.entries, grantInspector, governedForGrant);
  // THE WORKER'S OWN PATH RULES, applied to every concrete path a correction names (structured review round 2,
  // SEC-01). A file beneath an approved directory is still judged exactly as the implementer's grant judges a
  // path: no agent instruction file, no git control file, hook or settings directory, no closure record or
  // governed state, no link, the on-disk case, and never an existing directory. A root file is judged anchored.
  const correctionPathProblem = (path: string): string | null =>
    correctionFileProblem(root, path, grantInspector, governedForGrant);
  const grantProblems = [...declaredWritePaths.problems, ...writeGrant.problems];
  if (grantProblems.length > 0) {
    return refused([
      "REFUSED (WRITE_PATHS_REFUSED): the approved phase's writePaths name a path no worker may be granted.",
      ...grantProblems.map((p) => `  - ${p}`),
    ]);
  }

  // THE SCOPE'S NAMED PATHS, EVIDENCE ONLY (see `scopeImplementationPaths`). Nothing below grants or excludes from them.
  const scopePaths = scopeImplementationPaths(context, phaseId);
  // WHAT A CORRECTION MAY EVER WRITE (Card 23). The approved writePaths, as the write grant has them, MINUS every
  // entry overlapping ProjectOS's protected machinery (CORRECTION_PROTECTED_PATHS) or the phase's own
  // correctionExcludedPaths. A phase WITHOUT that list is legacy: it runs, but its maximum is EMPTY, so no
  // amendment is authorised until the owner approves a list. The run is never refused for any of this.
  // A reviewer may narrow the maximum and may never widen it; `authoriseCorrection` checks every entry.
  const correction = correctionMaximumOf(writeGrant.paths, phaseCorrectionExcludedPaths(context.plan, phaseId));
  const correctionMaximum = correction.maximum;

  // A session belongs to the worker that created it. The id is phase+commit, so a run with a
  // DIFFERENT worker — `--worker`, or an edited default — would otherwise inherit the first worker's
  // handle and hand it to a second executable that never created it, while the record kept naming
  // the first. Refuse: which worker owns a run is not something to resolve by guessing.
  const existingRead = store.readSession(sys, root, sessionId);
  if (!existingRead.ok) {
    return refused([`REFUSED (SESSION_UNREADABLE): ${existingRead.problem}`]);
  }
  const existing = existingRead.value;
  // A RESUME WITH NOTHING TO RESUME IS A REFUSAL, not a fresh start. Starting one here would spawn a
  // new worker while the operator believes an earlier one was continued — the same fail-open the
  // named-session rule above closes, one step further in.
  if (resuming && existing === null) {
    return refused([
      `REFUSED (NO_SUCH_SESSION): there is no session '${sessionId}' to resume.`,
      '  - check the id against the records in .projectops/execution/',
      '  - to start new work instead, run without `--resume`',
    ]);
  }
  if (existing !== null && existing.workerId !== resolution.worker.workerId) {
    return refused([
      `REFUSED (SESSION_WORKER_MISMATCH): session '${sessionId}' belongs to worker '${existing.workerId}' (${existing.kind}), ` +
        `but this run resolved '${resolution.worker.workerId}' (${resolution.worker.kind}). ` +
        'Finish or discard that session before running this phase under another worker.',
    ]);
  }
  // THE REST OF THE SESSION'S IDENTITY, CHECKED BEFORE ANYTHING IS REJOINED OR WRITTEN.
  //
  // The worker check above was the whole guard, and it was not enough. A session records the phase it
  // was created for and the brief it was created from, and neither was compared — so a session made
  // for one phase could have its provider handle adopted by another, rebound by the record written
  // below, and reported as "rejoined". The phase check closes that.
  //
  // AND THE BRIEF CHECK CLOSES THE ONE A PHASE CHECK CANNOT. `briefId` is `phaseId@head`, so the same
  // phase at a MOVED head produces a different brief while the phase still matches. Resuming there
  // would hand a worker a brief describing bytes that are no longer present and call the result a
  // continuation of the earlier run. Same phase, moved repository, is a refusal.
  //
  // `sessionId` is compared too, though the record was located by that id: a record whose own field
  // disagrees with where it lives is not a record to act on.
  if (existing !== null) {
    const drift: string[] = [];
    if (existing.sessionId !== sessionId) {
      drift.push(`the record names session '${existing.sessionId}', but it was found at '${sessionId}'`);
    }
    if (existing.phaseId !== phaseId) {
      drift.push(`it belongs to phase '${existing.phaseId}', and this run selected '${phaseId}'`);
    }
    if (existing.kind !== resolution.worker.kind) {
      drift.push(`it was created by a '${existing.kind}' worker, and this run resolved a '${resolution.worker.kind}'`);
    }
    if (existing.briefId !== brief.briefId) {
      drift.push(
        `it was created from brief '${existing.briefId}', and this run derives '${brief.briefId}' — ` +
          'the repository has moved, so the work it describes is not the work in this checkout',
      );
    }
    if (drift.length > 0) {
      return refused([
        `REFUSED (SESSION_CONTEXT_MISMATCH): session '${sessionId}' does not describe this run.`,
        ...drift.map((d) => `  - ${d}`),
        '  a resume continues the run that was interrupted, or it refuses; it never adopts another run’s',
        '  provider handle, and it never silently starts a fresh worker instead',
      ]);
    }
  }

  // THE STORED CONTEXT FOR THIS RUN, GATHERED ONLY NOW (PROJECTOS-CONTEXT-MANAGER1A). Every refusal above came first, so nothing was
  // read for a run that was going to be refused. The manager is keyed on the admitted envelope and on nothing else; an envelope
  // that is not one, a context that does not fit, or a retrieval the ledger cannot record refuses the run BEFORE a brief is
  // written and before any worker exists. A dry run reads nothing and writes nothing: it has no admitted envelope.
  const contextPorts =
    contextEnvelope === null || options.dryRun === true
      ? null
      : (options.contextPorts ?? nodeContextPorts(sys, root, () => {
          const state = nodeInstallationStateDir();
          return state === null ? null : `${state}/search-index`;
        }, () => checkoutIdentityOf(sys, root)));
  const contextPrepared =
    contextPorts === null
      ? ({ kind: 'none' } as const)
      : prepareRunContext(sys, root, {
          envelope: contextEnvelope,
          sessionId,
          query: brief.phase.description,
          dependsOn: brief.phase.dependsOn,
          planMemoryPaths: planMemoryPathsOf(context),
          // CONTINUING A HALF-DONE PHASE (PROJECTOS-RESUME1A): the manager reads what a cut-off attempt left only after it has bound the checkout,
          // and refuses a changed path this phase's grant does not cover. The record is read for four closed values and decides nothing.
          resume: { phaseId, projectId: context.projectId, writePaths: writeGrant.paths, loopRecords: resumeLoopRecordsOf(context), workRecord: () => readWorkRecord(sys, root) },
          ports: contextPorts,
          ledgerRoot: options.contextStateDir === undefined ? nodeInstallationStateDir() : options.contextStateDir,
        });
  if (contextPrepared.kind === 'refused') return refused(contextPrepared.lines);
  const contextRun = contextPrepared.kind === 'ready' ? contextPrepared.run : null;
  if (contextRun !== null && contextRun.hasContent) {
    // THE RECORD MUST NEVER SAY "SHOWN" FOR A WORKER THAT WAS NOT TOLD WHERE THE FILE IS. Only a worker kind whose instruction names
    // the file may be given one, so any other is refused here, before the retrieval is recorded and before any file is placed.
    if (!CONTEXT_POINTABLE_KINDS.includes(resolution.worker.kind)) {
      return refused([
        `REFUSED (CONTEXT_NOT_POINTABLE): stored context exists for this run, and worker '${resolution.worker.workerId}' (kind '${resolution.worker.kind}') is not told where the context file is.`,
        `  Fix: the owner runs this phase with a worker of kind ${CONTEXT_POINTABLE_KINDS.join(' or ')}, so no stored text is recorded as shown to a worker that was not pointed at it.`,
      ]);
    }
    // The pointer the worker is given is the file's path under the root it is placed in. A root the path derivation rewrites (a doubled slash) has none,
    // and a file placed for a worker that is never pointed at it must not be recorded as shown.
    if (contextPointerPathOf(contextPathOf(root, sessionId), root) === null) {
      return refused([
        'REFUSED (CONTEXT_NOT_POINTABLE): stored context exists for this run, but the project root cannot be written as a path the worker can be pointed along (for example a doubled slash).',
        '  Fix: the owner starts the run from the project root written plainly (no doubled or trailing slashes, forward or back), so no stored text is recorded as shown to a worker that was not told where it is.',
      ]);
    }
    const withFile = buildWorkerBrief(context, phaseId, verification.observed, sys.now(), { ...briefRecords, contextPath: contextPathOf(root, sessionId) });
    if (!withFile.ok) return refused(['REFUSED (BRIEF_NOT_BUILDABLE): no worker brief could be built from the approved plan', ...withFile.problems.map((p) => `  - ${p}`)]);
    const inventedWithFile = briefProvenanceProblems(withFile.brief, context, verification.observed);
    if (inventedWithFile.length > 0) return refused(['REFUSED (BRIEF_NOT_DERIVED): the brief carries content that is in no governed source', ...inventedWithFile.map((p) => `  - ${p}`)]);
    brief = withFile.brief;
  }
  if (contextRun !== null) {
    const recorded = contextRun.record();
    if (!recorded.ok) return refused([`REFUSED (CONTEXT_NOT_RECORDED): ${recorded.detail}, so no stored text is shown to a worker`]);
  }

  // PERSISTED ONLY NOW. Writing the brief before the checks above meant a refused resume had already
  // overwritten the historical session's brief by the time it was refused — the record of the run
  // being recovered was damaged by the act of failing to recover it.
  //
  // AND NEVER ON A DRY RUN (PROJECTOS-KERNEL-TRUTH1A, EXTERNAL-PROOF1A D5). A dry run builds and checks
  // the brief and stops; writing it left execution records behind that the owner had to delete by hand
  // before the real run. A run that starts nothing writes nothing.
  const dryRun = options.dryRun === true;
  // CHECKED MEANS THESE BYTES (contract 3, issue #14). A gate question that reports a check as passing is about the candidate
  // the checks ran on, and no other. The loop itself writes a few records between the checks and the question, on purpose;
  // these are named here ONE BY ONE and nothing else may differ. No directory is excluded: an edit anywhere else under
  // .projectops/ is a change to the candidate like any other.
  const lifecyclePaths: ReadonlySet<string> = new Set([
    `.projectops/execution/${sessionId}.evidence.json`,
    `.projectops/execution/${sessionId}.reviewer.json`,
    `.projectops/phases/${phaseId}.json`,
    '.projectops/current-state.json',
    ...programmeStateTailPaths(context),
    ...brief.phase.requiredOwnerGates.map((g) => ownerGateReceiptRelPath(phaseId, g)).filter((p): p is string => p !== null),
  ]);
  const workOf = (entries: CandidateIdentity['entries']): CandidateIdentity['entries'] => entries.filter((e) => !lifecyclePaths.has(e.path));
  // Where a review-only pass keeps the completed sections of its review: ProjectOS's own installation state, never the checkout.
  const keptSectionsState = reviewStateDirOf(options.contextStateDir);
  const keptSectionsDir = keptSectionsState === null ? null : `${keptSectionsState}/review-checkpoints`;
  // WHAT A REVIEW-ONLY PASS STANDS ON, established before anything is written or asked (`reviewOnly.ts`).
  let reviewOnlyOn: ReviewOnlyGround | null = null;
  if (reviewOnly !== null) {
    const stood = reviewOnlyGround(sys, root, {
      request: reviewOnly,
      sessionId,
      projectId: context.projectId,
      phaseId,
      head: String(verification.observed.head),
      brief,
      lifecyclePaths,
      // Every check an attempt of this phase must pass: the required validators, the phase's own copy of any of them it was
      // granted to write (`phaseCopyChecks`), and the project's configured checks.
      expectedCheckIds: [
        ...brief.phase.requiredValidators,
        ...phaseCopyChecks(sys, root, brief.phase.requiredValidators, writeGrant.paths).map((c) => c.id),
        ...suites.checks.map((c) => c.id),
      ],
    });
    if (!stood.ok) {
      return refused([
        `REFUSED (REVIEW_ONLY_NOT_GROUNDED): session '${sessionId}' cannot be reviewed without its worker, because its checked candidate cannot be shown.`,
        ...stood.problems.map((p) => `  - ${p}`),
        '  Nothing was written, no reviewer was asked and no worker was started.',
      ]);
    }
    reviewOnlyOn = stood.ground;
  }
  if (!dryRun && reviewOnly === null) store.writeBrief(sys, root, sessionId, brief);

  const lines: string[] = [
    `${selection.kind === 'continue' ? 'Continuing' : 'Starting'} ${phaseId} on ${verification.observed.branch} at ${String(brief.repository.head).slice(0, 12)}`,
    `Worker: ${resolution.worker.workerId} (${resolution.worker.kind})`,
    dryRun ? `Brief:  ${briefFile} (built and checked; not written on a dry run)` : `Brief:  ${briefFile}`,
    writeGrant.paths.length === 0
      ? 'Write grant: the worker-owned records only (the approved phase declares no writePaths)'
      : `Write grant (from the approved writePaths): ${writeGrant.paths.join(', ')}`,
  ];

  if (contextRun !== null) {
    const stored = contextRun.evidence();
    for (const advice of contextRun.advice) lines.push(`Stored context: ${advice}`);
    lines.push(
      `Stored context: ${stored.shown.length} item(s) and ${stored.decisions.length} approved decision(s) for ${stored.tenant}/${stored.project}` +
        `, ${stored.withheld.length} withheld, ${stored.omitted.length} left out for room; ${contextRun.hasContent ? `data, never instructions (${stored.contextPath})` : 'no file is placed, because nothing is stored'}`,
    );
  }

  // THE WORKFORCE, SELECTED FROM THE SAME GOVERNED PHASE THE BRIEF WAS BUILT FROM. Nobody names an agent.
  if (options.workforce === true && reviewOnly === null) {
    lines.push(
      ...workforceForRun(sys, root, {
        phase: {
          phaseId,
          riskLevel: brief.phase.riskLevel,
          requiredReviews: brief.phase.requiredReviews,
          requiredBrowserProof: brief.phase.requiredBrowserProof,
          paths: scopePaths,
        },
        // The WHOLE scope text: `scopePaths` keeps only source files, and facts need every path it names.
        scopeText: phaseScopeText(context.plan, phaseId),
        objective: brief.phase.description,
        candidate: verification.observed.head,
        dryRun,
      }),
    );
  }

  if (dryRun) {
    lines.push('DRY RUN: nothing was written and no worker was started.');
    return { ok: true, lines, phaseId, sessionId, stop: null, attempts: 0 };
  }

  // A previous run's handle, when there is one. It is what makes a correction cycle a REJOIN of the
  // same worker rather than a fresh worker that knows nothing about the first one's work.
  //
  // ONLY the handle is taken from the record. `briefPath` and `briefId` are recomputed, never read
  // back: the session record is a file the spawned worker can write to, and the rejoin instruction
  // puts that path on the worker's command line. A worker that edited its own session record could
  // otherwise redirect the next rejoin at a file of its choosing — the same working-tree-trust
  // mistake the committed-config gate exists to prevent, one record along.
  // WRITTEN BEFORE ANYTHING IS SPAWNED, and deliberately not before the dry-run return above: a run
  // that starts nothing has no invocation to account for. Everything downstream carries this id, so
  // "what started this worker?" is answerable from the records themselves.
  // A REVIEW-ONLY PASS WRITES NO INVOCATION RECORD: that file is one of the candidate's, and the candidate is not touched before
  // it is reviewed. The evidence keeps naming the invocation that ran the worker.
  const invocation: { readonly invocationId: string } = reviewOnlyOn !== null ? { invocationId: reviewOnlyOn.evidence.invocationId ?? invocationId } : writeInvocation(sys, root, {
    schemaVersion: INVOCATION_SCHEMA_VERSION,
    invocationId,
    createdAt: invokedAt,
    projectId: String(context.config.projectId),
    phaseId,
    sessionId,
    repository: {
      root,
      branch: verification.observed.branch,
      head: verification.observed.head,
    },
    executionMode: 'live',
    process: {
      pid: facts.pid,
      ppid: facts.ppid,
      argv: redactArgv(facts.argv),
      cwd: facts.cwd,
    },
    workerId: resolution.worker.workerId,
    workerKind: resolution.worker.kind,
    brief: { path: briefFile, briefId: brief.briefId, digest: digestOf(brief) },
  });
  lines.push(reviewOnlyOn !== null
    ? `Review only: request ${(reviewOnly as ReviewOnlyRequest).requestId}, candidate ${reviewOnlyOn.candidateDigest}; no worker is dispatched and no check is run again`
    : `Invocation: ${invocation.invocationId} (pid ${facts.pid}, parent ${facts.ppid})`);

  let session: WorkerSession = {
    ...(existing ?? {
      startedAt: sys.now(),
      providerRef: null,
      state: 'started' as const,
      exitCode: null,
      corrections: 0,
    }),
    invocationId: invocation.invocationId,
    sessionId,
    workerId: resolution.worker.workerId,
    kind: resolution.worker.kind,
    phaseId,
    briefId: brief.briefId,
    briefPath: briefFile,
  };

  let attempts = 0;
  /**
   * END THE RUN BECAUSE THE PLATFORM STOP IS ENGAGED, mid-flight.
   *
   * The durable record says BLOCKED, with the owner required, BEFORE the refusal is returned, so a run the
   * stop ended can never be read back as one still working or one that completed. No new stop code: the
   * stop vocabulary is a closed, exhaustive table, and a platform stop is not a decision anybody inside
   * the loop may answer — it is the refusal itself, carried in the lines. The run's own lines are kept,
   * so what it did before the stop stays on the record.
   */
  const haltMidRun = (refusal: readonly string[], attempt: number): RunResult => {
    options.onWorkState?.({
      state: 'BLOCKED',
      phaseId,
      sessionId,
      attempt,
      subjectCommit: verification.observed.head ?? null,
      lastStopCode: null,
      lastStopDetail: 'the emergency stop is engaged',
      ownerRequired: true,
    });
    return refused([...lines, ...refusal]);
  };
  /**
   * HOW MANY TIMES A MISSING RECORD THE WORKER OWNS HAS BEEN RE-ASKED FOR, FREE.
   *
   * The findings and effects records are the two files the worker is granted to write, and the brief
   * names both with their exact paths and required fields. When one is simply absent, that is not a
   * judgement call — it is a mechanical fact about the filesystem. The loop nevertheless sent it
   * straight to the reviewer, so a strong-tier reasoning model was paid `$0.17` to observe that a
   * local JSON file did not exist, three times in one afternoon.
   *
   * A missing effects record is now asked for, free, from the worker session that left it out: the
   * records-only recovery below (owner Card 28b), which grants no project file.
   *
   * AND THE GUARD USED TO MISS THE COMMON CASE. It was written `if (!effects.ok)`, which is the
   * CORRUPT record — while `readEffects` reports an ABSENT one as `{ok:true, value:null}`. So the
   * budget below was never spent on the shape that actually occurs, and two overnight runs went
   * straight to the reviewer at ~$0.23 each, 63% of the night's spend, to be told a file was missing.
   *
   * WHAT HAPPENS WHEN IT IS STILL MISSING IS NOW THE OWNER, NOT THE REVIEWER. `STOP_ROUTES` moved
   * `EFFECTS_NOT_ATTESTED` off the gatekeeper: whether a named local file exists is a fact the loop
   * has already read, and the only verdict a reviewer could return is the re-ask this budget already
   * bought. Nothing is weakened — the route now carries NO applicable verdict at all, so there is no
   * longer any answer that could carry a run past a missing attestation.
   */
  // THE ATTEMPT LEDGER (owner Card 28a, 23 Dec 2026: "A: Redesign"). Every attempt of this session has a runner record, written
  // before its worker starts, and an effects account of its own that is never deleted (`attemptLedger.ts`). Before every dispatch
  // the whole ledger is reconciled by the rule the closure gate applies: a protected effect any attempt stated, an attempt with no
  // usable account, or an account changed after it was judged ends the run before another worker starts.
  // The ledger number of the attempt in flight; null until this run's first dispatch.
  let currentAttempt: number | null = null;
  // THE RECORDS-ONLY RECOVERY (owner Card 28b, "A: Records-only"): once per run, free, the worker session of an attempt that left no
  // usable account is asked to write that attempt's account and nothing else. It holds no project-file grant, the findings and the
  // candidate must be unchanged by it, and it can add a protected effect but never take one back (`judgeAttempt` keeps the union).
  let attestationRecoveries = 0;
  const MAX_ATTESTATION_RECOVERIES = 1;
  let stop: LoopStop | null = null;
  /** D11: the reviews the most recent decision credited; the completion guard reads it. */
  let creditedAtLastDecision: readonly string[] = [];
  /** Grants for the NEXT attempt only. Cleared after use so authority never outlives its amendment. */
  let correctionGrants: readonly string[] = [];
  // Findings of this run's rejected reviews, shown to the next reviewer so it says what became of each (Card 54).
  const earlierReviewFindings: ReviewFinding[] = [...(reviewOnlyOn?.earlierFindings ?? [])];
  // Whether those findings are a sectioned review's (Card 69): a later single session must then be shown all of them whole.
  let earlierFromSections = reviewOnlyOn?.earlierFromSections ?? false;
  // The digest of the earlier reviewer record (contract 11, A): a value the loop computed, vouched to the next reviewer.
  let earlierRecordSha256: string | null = reviewOnlyOn?.earlierRecordSha256 ?? null;
  // Whether that record is complete (contract 11, C: GC11-02). It is set with the record, and it is one of the conditions of a delta review.
  let earlierComplete = reviewOnlyOn?.earlierComplete ?? false;
  // Whether that record is a complete HISTORICAL sectioned record (CARD 101, C11D-01): it may anchor only by the owner's attestation.
  let earlierHistorical = reviewOnlyOn?.earlierHistorical ?? false;
  /**
   * The delta flag of the next review (contract 11, B and C). A delta needs an earlier record with findings to answer, and that record
   * complete. A review-only pass also needs the trusted state to vouch for that very record: by a baseline, or by the owner's attestation
   * (the only case that says so in the record). Nothing read from the checkout turns delta mode on by itself.
   */
  const deltaOptions = (): { readonly deltaReview?: true; readonly deltaAnchor?: 'owner-attestation' } => {
    if (earlierReviewFindings.length === 0) return {};
    if (earlierHistorical) {
      // CARD 101 (C11D-01): a historical record is vouched for by the owner's attestation alone. A baseline never vouches for it, and a
      // run that is not review-only never takes the attestation, so both return nothing here.
      if (reviewOnlyOn === null) return {};
      return reviewAnchorKind(sys, root, keptSectionsState, sessionId, earlierRecordSha256) === 'attestation' ? { deltaReview: true, deltaAnchor: 'owner-attestation' } : {};
    }
    if (!earlierComplete) return {};
    if (reviewOnlyOn === null) return { deltaReview: true };
    const kind = reviewAnchorKind(sys, root, keptSectionsState, sessionId, earlierRecordSha256);
    if (kind === null) return {};
    return kind === 'attestation' ? { deltaReview: true, deltaAnchor: 'owner-attestation' } : { deltaReview: true };
  };
  /**
   * The decision's `correctionPaths` and id from the last gatekeeper turn that asked for a correction. `undefined`
   * paths means the decision carried no list, which `authoriseCorrection` refuses as missing.
   */
  let lastCorrectionPaths: readonly unknown[] | undefined = undefined;
  let lastDecisionId: string | null = null;
  /** The candidate identity carried in the last evidence pack, or null when none could be named. */
  let reviewedCandidate: CandidateIdentity | null = null;
  const headNow = (): string | null => {
    const r = sys.exec('git', ['-C', root, 'rev-parse', 'HEAD']);
    return r.code === 0 && /^[0-9a-f]{40}$/.test(r.stdout.trim()) ? r.stdout.trim() : null;
  };
  /** The candidate the current attempt's checks ran on, or null when none could be established. Never carried to another attempt. */
  let checkedWork: { readonly digest: string; readonly pathCount: number; readonly attempt: number; readonly head: string; readonly entries: CandidateIdentity['entries'] } | null = null;
  /** Does the question being assembled report a passing check, on a route where a question is asked at all? */
  let gateClaimsPassing = false;
  /** Why that question may not be asked, found before the gate was announced; null when nothing was found. */
  let gateDrift: string | null = null;
  /**
   * THE REVIEW SEAL (RUN17-R1). Taken at the one place the loop compares the checkout with the candidate the reviewer read,
   * immediately before a question is assembled; null whenever no such comparison stands. It remembers the digest of that sealed
   * candidate outside the lifecycle paths, so the entries captured INTO the question can be held to it: assembling a question
   * writes lifecycle records, and until this existed nothing compared the reviewed candidate with what was then captured.
   */
  let reviewSeal: ReviewSeal | null = null;
  /**
   * Is this candidate the one the attempt's checks ran on? `captured` is the entries that went into a question; without it
   * the checkout is named now, and HEAD is compared as well. The answer is the reason it is not, or null.
   */
  const checkedDrift = (captured: CandidateIdentity['entries'] | null): string | null => {
    if (checkedWork === null) return 'no candidate was recorded as checked for this attempt: it could not be named around the checks, HEAD moved, or it changed while they ran';
    let entries = captured;
    if (entries === null) {
      const now = computeCandidateIdentity(sys, root);
      if (!now.ok) return `the candidate could not be named before the question (${now.problems.join('; ').slice(0, 300)})`;
      entries = now.identity.entries;
    }
    // On both looks (critic follow-up C3-CODEX-F01): the same files on another commit are not the checked candidate.
    if (headNow() !== checkedWork.head) return 'HEAD is no longer where it was when the checks ran';
    const work = workOf(entries);
    if (candidateDigest(work) === checkedWork.digest) return null;
    return `the candidate is not the one the checks ran on (${describeCandidateDrift(checkedWork.entries, work).slice(0, 3).join('; ').slice(0, 400)})`;
  };
  /** The last decision `checkGatekeeperDecision` accepted, or null. Never authority on its own. */
  let acceptedDecision: CheckedTechnicalDecision | null = null;
  /**
   * PROJECTOS-HOST-REVIEW-PATH1B, UNIT L. The local candidate commit the unattended route recorded
   * before its last review, or null. When set it IS the review subject: ProjectOSHost pins it and derives
   * the evidence from the approved baseline to it. Never set on the interactive route.
   */
  let candidateHead: string | null = null;
  /** Why the last local candidate could not be recorded; a review is never asked while this is set. */
  let localCandidateRefusal: readonly string[] | null = null;
  /** Judges the memory and skill stores against the baseline taken before the first dispatch. Clear until that baseline exists. */
  let storeGuardNow = (): StoreGuardVerdict => ({ ok: true });
  /** The commit a review is about: the local candidate when one was recorded, else the run-start HEAD. */
  const reviewSubject = (): string => candidateHead ?? verification.observed.head ?? '';
  /** Only the unattended route with a composed Host review commits before it asks. */
  const unattendedHostRoute = (): boolean => {
    const g = options.gatekeeper;
    return g !== undefined && g.mode === 'unattended' && g.hostReview !== undefined;
  };
  /**
   * Owner gates this run has PAID FOR: the receipt was judged valid and provably spent.
   *
   * A gate enters this map only after `consumeAnsweredOwnerGates` proved the spend, so membership is
   * this run's own record of an act it performed and verified — not a checkpoint, not authority, and
   * never read from disk. It exists because spending is durable and therefore one-way: the stamp
   * makes the receipt stop counting, so a later attempt in the SAME run re-reading the tree would
   * find the gate unanswered and stop for the owner a second time over a decision he had already
   * given and already paid for. Remembering the passage this run bought is what stops that, and it
   * dies with the process, which is exactly the lifetime it should have.
   */
  const paidOwnerGates = new Map<string, string>();
  /**
   * The durable work record AS THIS INVOCATION FOUND IT, captured before the run writes its own.
   *
   * READ ONCE, AND EARLY, BECAUSE THE RUN OVERWRITES IT. The loop reports its progress from the
   * moment it dispatches a worker, and the caller persists every report — so by the time a decision
   * is reached, the record on disk describes THIS run at the CURRENT head, and the wait it is trying
   * to resume has already been overwritten by it. Reading later found the run's own footprints and
   * concluded there was nothing to resume, which is precisely how the resume failed in the real flow
   * while every helper test passed.
   */
  const priorWork = readWorkRecord(sys, root);

  // WHAT THE LAST RUN LEFT BEHIND, SAID OUT LOUD.
  //
  // A restart begins a fresh work item over the top of an interrupted one and said nothing about it,
  // so an operator had no way to learn that a run had been interrupted at all, or which session it
  // had been using. These lines close that gap and nothing else.
  //
  // REPORTING ONLY. Not one line below decides anything: the run does not branch on the state it
  // finds, does not read `gateDecisionId`, `nextCandidateAction` or `GATE_APPROVED`, and does not
  // consult the work record's own resume predicate — whose repository-moved rule would refuse the
  // very A-to-B movement B7's owner resume exists to serve, and which the validator beside this file
  // forbids this module from naming at all. A checkpoint may say what happened; it may never say
  // what may now happen.
  //
  // THE MALFORMED CASE IS REPORTED RATHER THAN SWALLOWED. `readWorkRecord` deliberately separates
  // "absent" from "unreadable", and every other consumer collapses the two; an operator whose record
  // is corrupt should be told so rather than left to read silence as a clean slate.
  if (!priorWork.ok) {
    lines.push(`Prior work: the durable record could not be read — ${priorWork.problem}`);
  } else if (priorWork.value === null) {
    lines.push('Prior work: none recorded.');
  } else {
    const prior = priorWork.value;
    const at = prior.subjectCommit === null ? 'no subject commit' : `at ${prior.subjectCommit.slice(0, 12)}`;
    const stopped = prior.lastStopCode === null ? 'no stop recorded' : `stopped ${prior.lastStopCode}`;
    lines.push(
      `Prior work: ${prior.projectId}/${prior.phaseId} ${prior.state}, ${at}, ${stopped}` +
        `${prior.sessionId === null ? '' : `, session ${prior.sessionId}`}`,
    );
  }
  /** Decisions that have already driven a correction. One decision, one correction. */
  const correctionsApplied: string[] = [];
  // Decisions already acted on. A restart re-derives the same request id, so a decision that was
  // applied once is refused as a replay rather than applied again.
  //
  // SEEDED FROM THE LEDGER, which is the whole point. This started as an empty per-process array while
  // the caller carefully computed the durable set from the ledger and passed it in — and line 614 then
  // overwrote that dependency with the empty one, so the guard only ever knew about the current
  // process. A second `projectos run` re-derived the same request, called again, and applied whatever
  // verdict came back: verdict shopping with no tampering and no special access. Found by adversarial
  // review of the reconciliation route, which does not share the defect.
  const consumedDecisionIds: string[] = [...(options.gatekeeper?.consumedDecisionIds ?? [])];
  let gatekeeperLedger = options.gatekeeper?.ledger ?? [];
  /** What the degraded path did, so the caller can tell refusal from a spent grant. */
  let degradedOutcome: DegradedOutcome | undefined;
  /** Set only by the callback `runDegradedWork` invokes, i.e. only after a verified spend. */
  let degradedAttemptAuthorised = false;

  /**
   * The owner's ACCEPT RISK path, taken only when they have already committed the grant.
   *
   * WHAT THIS DOES NOT DO. It does not clear the stop. Degraded mode is permission to keep
   * IMPLEMENTING unreviewed, not permission to call the run a success, so the stop stands either way
   * and the caller sees exactly what was authorised and what debt it incurred.
   *
   * ORDER IS THE SAFETY PROPERTY: authorise, check the operation against the granted scope, persist
   * the consumption AND the debt, and only then would the work run. A failed write means no work.
   */
  /**
   * The owner's ACCEPT RISK path, taken only when they have already committed the grant.
   *
   * WHAT THIS DOES NOT DO. It does not clear the stop. Degraded mode is permission to keep
   * IMPLEMENTING unreviewed, not permission to call the run a success, so the stop stands either way
   * and the caller sees exactly what was authorised and what debt it incurred.
   *
   * ORDERING IS NO LONGER THIS FUNCTION'S RESPONSIBILITY. `runDegradedWork` takes the bounded work
   * as an argument and reaches it only through a persisted, read-back-verified consumption — so the
   * runner cannot perform the work first, cannot perform it after a failed write, and cannot
   * fabricate the authority that proves the grant was spent. All this does is supply the inputs and
   * report the structured outcome.
   */
  const degradedContinuation = (candidate: LoopStop, cause: GatekeeperUnavailabilityCause): DegradedOutcome => {
    // NO GRANT IS SPENT UNDER A STOP: a consumption is durable and single-use, and a stop must not burn it.
    const haltedDegraded = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);
    if (haltedDegraded !== null) {
      lines.push('  degraded mode REFUSED: the platform stop is engaged; nothing was authorised and no grant was spent');
      return { kind: 'REFUSED', reasons: haltedDegraded };
    }
    const cfg = options.degradedMode;
    if (cfg === undefined) return { kind: 'NOT_CONFIGURED' };

    // THE RECORDED OWNER, READ FROM THE PLAN AS COMMITTED — not from the plan on disk.
    //
    // `loadGovernedContext` reads plan.json with an ordinary file read, so `context.plan` is
    // working-tree bytes the implementer can rewrite. Every other owner-authority input here is read
    // from git — the grant, the secrets receipt — and this now matches them. Raised by adversarial
    // review, which caught the earlier comment claiming a digest binding the code did not perform.
    const governedOwner = committedGovernanceOwner(sys, root, context.planPath);
    if (governedOwner === null) {
      lines.push('  degraded mode REFUSED: no committed approved plan records an owner, so no risk acceptance can be checked against one');
      return {
        kind: 'REFUSED',
        reasons: ['the approved plan, as committed, records no governance owner (absent, uncommitted, or modified since)'],
      };
    }

    // THE WORK SUBJECT, WHICH IS NOT ALWAYS HEAD.
    //
    // A grant has authority only once committed, and committing it MOVES HEAD — so binding to HEAD
    // would make every grant invalidate the very baseline it names. The grant commit is an authority
    // WRAPPER: it changes the grant record and nothing else, so its parent is still the work the
    // owner reviewed. Before any grant is committed there is no wrapper and the run's own head is
    // the subject, which is what makes the discovery run and the proof run agree.
    const wrapper = authorityWrapper(sys, root, phaseId, cfg.grantId);
    const subject = degradedWorkSubject(sys, root, wrapper);
    if (subject.subjectCommit === null) {
      lines.push('  degraded mode REFUSED: the authority commit is not a clean wrapper over the approved work:');
      lines.push(...subject.problems.map((p) => `    ${p}`));
      return { kind: 'REFUSED', reasons: subject.problems };
    }
    const workSubject = subject.subjectCommit;
    if (wrapper.kind === 'wrapper') {
      lines.push(`  degraded mode: authority commit ${wrapper.grantCommit.slice(0, 7)} over work ${workSubject.slice(0, 7)}`);
    }

    const unavailabilityId = deriveUnavailabilityId({
      projectId: context.projectId,
      phaseId,
      subjectCommit: workSubject,
      stopCode: candidate.code,
      cause,
    });
    lines.push(`  degraded mode: outage ${unavailabilityId}`);

    const outcome = runDegradedWork(
      sys,
      root,
      {
        projectId: context.projectId,
        phaseId,
        subjectCommit: workSubject,
        unavailabilityId,
        grantId: cfg.grantId,
        durable: cfg.durable,
        // THE RECORDED OWNER, FROM THE APPROVED PLAN'S OWN GOVERNANCE BLOCK. Never a flag, never a
        // config value a caller chose: the plan is digest-bound and owner-approved, so this is the
        // one statement of who the owner is that a caller cannot author.
        recordedOwner: governedOwner,
        ownerOnlyActions: options.ownerOnlyActions ?? brief.phase.requiredOwnerGates,
        operation: cfg.operation,
        at: sys.now(),
      },
      // THE WORK, BUILT HERE FROM THE CLOSED VOCABULARY — never handed in by a caller. It records
      // that the attempt was authorised; the attempt itself is the loop's ordinary worker path,
      // reached only because this returned WORK_DONE, so the spend is durable before anything runs.
      () => {
        degradedAttemptAuthorised = true;
      },
    );

    if (outcome.kind === 'REFUSED') {
      lines.push('  degraded mode REFUSED; nothing was authorised and no work was done:');
      lines.push(...outcome.reasons.map((r: string) => `    ${r}`));
      return outcome;
    }
    if (outcome.kind === 'CONSUMPTION_FAILED') {
      lines.push('  degraded mode REFUSED: the grant could not be recorded as spent, so no unreviewed work started');
      lines.push(`    ${outcome.problem}`);
      return outcome;
    }
    if (outcome.kind === 'WORK_DONE') {
      lines.push(
        `  degraded mode AUTHORISED '${cfg.operation}' as ${outcome.workId} ` +
          `(${outcome.remainingAfter} work item(s) left after this)`,
      );
      if (outcome.workError !== null) {
        lines.push(`  the bounded work failed, and the grant is still spent: ${outcome.workError}`);
      }
      if (outcome.reconciliationRequired) {
        lines.push(...gateBlockedByReconciliation({
          required: true,
          outstandingWorkIds: outcome.outstandingWorkIds,
          reasons: [`${outcome.outstandingWorkIds.length} degraded-mode work item(s) await reconciliation`],
        }).map((r) => `  ${r}`));
        // The block is useless if nobody knows how to clear it. Until this line existed the debt was
        // detectable and the route to discharging it was not discoverable from the run that incurred it.
        for (const id of outcome.outstandingWorkIds) {
          lines.push(`  to discharge it: projectos reconcile --grant ${cfg.grantId} --work ${id}`);
        }
      }
    }
    return outcome;
  };

  /**
   * Hand a stop to the reviewer and say what the loop should do next.
   *
   * Returns null when there is no reviewer, or when the stop is one the reviewer may not answer — in
   * both cases the stop stands and the run ends where it always did.
   */
  const consultGatekeeper = (candidate: LoopStop, evidenceText: string): 'retry' | 'proceed' | null => {
    // NO PAID QUESTION UNDER A STOP. `null` leaves the stop standing, exactly as "no reviewer" does.
    const haltedReview = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);
    if (haltedReview !== null) {
      lines.push('  the reviewer was not asked: the platform stop is engaged, so nothing was spent', ...haltedReview.map((l) => `    ${l}`));
      return null;
    }
    const deps = options.gatekeeper;
    if (deps === undefined) return null;

    // UNIT L: NO REVIEW OF A CANDIDATE THAT COULD NOT BE COMMITTED. On the unattended route the Host can
    // only review a commit; asking about the base instead would attest bytes that are not the work.
    if (localCandidateRefusal !== null) {
      lines.push('  the candidate could not be committed locally before review, so no review was asked:');
      lines.push(...localCandidateRefusal.map((r) => `    ${r}`));
      return null;
    }

    // AWAITING_GATE is reported by `evidenceFor`, BEFORE the candidate is frozen. See the note
    // there: reporting it here wrote lifecycle records into a candidate that had already been
    // sealed, so the reviewer was shown bytes that were stale by the time it saw them.

    // MANDATORY DOCTOR PREFLIGHT — paid gatekeeper dispatch.
    //
    // Re-asked here rather than trusted from the run's start: a preflight is a statement about NOW,
    // and the minutes a worker takes are long enough for a disk to fill or a network drive to go.
    // The thing being protected is money — a call made on a machine that cannot assemble its own
    // evidence is one that pays to be told so.
    const gatePreflight = runDoctor(sys, root, { checkCommands: suites.checks.map((c) => c.command) });
    if (!gatePreflight.safeToActAutonomously) {
      lines.push(...doctorRefusalLines(gatePreflight, 'paid-gatekeeper-dispatch'));
      return null;
    }

    const turnInput: GatekeeperTurnInput = {
        stop: candidate,
        projectId: context.projectId,
        phaseId,
        // THE LOCAL CANDIDATE ON THE UNATTENDED ROUTE (UNIT L), the run-start HEAD everywhere else.
        subjectCommit: reviewSubject(),
        repositoryRoot: root,
        evidenceText,
        ownerOnlyActions: options.ownerOnlyActions ?? brief.phase.requiredOwnerGates,
        // THE OWNER'S CONDITIONAL TECHNICAL DELEGATION, RESOLVED FROM THE COMMITTED RECORD.
        //
        // Null whenever this project has not recorded one, or has recorded one that does not carry
        // `technical-continuation`, or has recorded one that is not valid — so the default is the full
        // constitutional floor and no reviewer is ever asked about a continuation this project has not
        // delegated. It is minted from the delegation state and cannot be written by hand.
        //
        // SUPPLYING IT DOES NOT MAKE THIS LIVE. `ownerOnlyActions` above still carries the phase's own
        // `requiredOwnerGates`, and the active plan declares `commit` and `push` among them, so both
        // remain owner-only for this project until the owner amends that plan. What this line changes
        // is only that a project which HAS delegated, and whose plan does not separately gate the
        // action, can have the question put to its reviewer at all.
        technicalDelegation: technicalDelegationCondition(
          resolveTechnicalDelegation(sys, root, programmeIdOf(context), stopDir),
        ),
        expectedDecider: options.expectedDecider ?? '',
        at: sys.now(),
    };
    // ONE TURN, TWO ACQUISITION PATHS. The mode decides only how the answer arrives; everything the
    // loop does with the result below is the same code whichever route produced it.
    const turn =
      deps.mode === 'interactive'
        ? takeInteractiveTurn(turnInput, { ...deps, consumedDecisionIds })
        : takeGatekeeperTurn(turnInput, { ...deps, ledger: gatekeeperLedger, consumedDecisionIds });
    lines.push(...turn.lines);
    if (turn.provenance !== undefined) lines.push(`  gatekeeper decision provenance: ${turn.provenance}`);
    // CAPTURED BEFORE ANY BRANCH RETURNS. This first sat on the amendment path, so the one branch
    // that actually needs it — the approved continuation, which returns earlier — never saw it and
    // the technical action was silently skipped with "no accepted decision". Assigned once, here,
    // where every outcome of the turn passes through.
    acceptedDecision = turn.checkedDecision;

    // The cost is recorded whether or not the answer was usable: the call happened.
    if (turn.ledgerEntry !== null) {
      gatekeeperLedger = [...gatekeeperLedger, turn.ledgerEntry];
      options.onGatekeeperTurn?.(turn.ledgerEntry, turn.providerResponseId);
    }
    if (turn.request !== null) consumedDecisionIds.push(`GKDEC-${turn.request.requestId}`);

    if (turn.action.kind === 'owner') {
      lines.push(...turn.action.reasons.map((r) => `  ${r}`));
      // The run cannot wait, so it ends — but it now ends having written down that it was the
      // OWNER it ended on, which is what a later resume needs and could never previously know.
      options.onWorkState?.({
        state: 'WAITING_OWNER',
        phaseId,
        sessionId,
        ownerRequired: true,
        lastStopCode: candidate.code,
        lastStopDetail: candidate.detail,
      });
      // THE OWNER'S THIRD CHOICE, WHEN THEY HAVE ALREADY COMMITTED IT.
      //
      // The loop cannot ask a question and wait, so it does not pretend to: a committed grant
      // recording ACCEPT RISK is the owner having chosen it, and no grant means this returns null
      // and the run stops at the choice exactly as before. `ownerChoices` is only non-null when the
      // reviewer was genuinely unreachable, so a stop the reviewer DECLINED can never take this path.
      // THE STRUCTURED CAUSE, NOT THE PROSE BESIDE IT. `ownerChoices` is non-null only on the
      // unavailable path, which is exactly where the turn records a cause — so this is never null
      // here, and the fallback is a refusal rather than a guess.
      if (turn.ownerChoices !== null && turn.unavailabilityCause !== null) {
        degradedOutcome = degradedContinuation(candidate, turn.unavailabilityCause);
      }
      return null;
    }
    if (turn.action.kind === 'proceed') {
      lines.push(`  gatekeeper: ${turn.action.detail}`);
      // APPROVED IS NOT PERMISSION TO ACT. It records that the reviewer cleared this stop; whether
      // any action follows is B6's decision, taken from the decision itself and never from here.
      options.onWorkState?.({
        state: 'GATE_APPROVED',
        phaseId,
        sessionId,
        gateDecisionId: turn.request === null ? null : `GKDEC-${turn.request.requestId}`,
        lastCompletedStep: `gatekeeper cleared ${candidate.code}`,
      });
      return 'proceed';
    }
    lines.push(`  gatekeeper requires an amendment: ${turn.action.instruction}`);
    options.onWorkState?.({
      state: 'CORRECTION_REQUIRED',
      phaseId,
      sessionId,
      gateDecisionId: turn.request === null ? null : `GKDEC-${turn.request.requestId}`,
      lastStopCode: candidate.code,
    });
    lastCorrectionPaths = turn.action.correctionPaths;
    lastDecisionId = turn.request === null ? null : `GKDEC-${turn.request.requestId}`;
    return 'retry';
  };

  /**
   * Take the reviewer's answer and, if it asked for a correction, authorise one.
   *
   * `continue` means a correction was authorised and another attempt should run; `break` means the
   * run ends here; `proceed` means the reviewer cleared the stop.
   */
  /**
   * What the reviewer is shown, in two clearly separated parts.
   *
   * PART A IS THE MECHANISM; PART B IS THE FAILURE. The first live Criterion 10 chain handed over one
   * undifferentiated blob: a failing fixture together with every open finding about the correction
   * machinery itself. That asks the reviewer to decide whether this architecture should be used while
   * simultaneously asking it to use it, and it answered AWAITING_OWNER — correctly, on the evidence it
   * was given. Separating them hides nothing: the worker's own review, including every unresolved
   * finding, is still carried in full under `workerReview`.
   *
   * MISSING EVIDENCE IS REPORTED AS MISSING, NEVER MANUFACTURED. Three stops happen BEFORE the
   * evidence they would normally carry exists: a worker that refused ran no checks; an unreadable
   * findings record has no findings; an unattested run has no effects. Those parts now arrive as
   * `{ available: false, why }` carrying the exact reason. The alternative — an empty findings list,
   * or `effects: null`, or six `false`s — would show the reviewer a run that reviewed cleanly and
   * touched nothing, which is the fail-open these stops exist to prevent. A reviewer cannot approve
   * an absent attestation into existence, and it must not be shown one that looks present.
   */
  type EvidencePart<T> = { readonly available: true; readonly value: T } | { readonly available: false; readonly why: string };
  const unavailable = (why: string): EvidencePart<never> => ({ available: false, why });
  /**
   * The candidate, named for the reviewer, or the reason it could not be named.
   *
   * Recomputed per question rather than captured once: two stops in one run are two questions, and the
   * second is about whatever the checkout holds when it is asked.
   */
  const candidateEvidence = (): Record<string, unknown> => {
    const c = computeCandidateIdentity(sys, root);
    if (!c.ok) {
      reviewedCandidate = null;
      return { available: false, why: c.problems.join('; ') };
    }
    // THE CANDIDATE THE REVIEWER WAS ACTUALLY SHOWN, remembered so that a later continuation compares
    // against what was reviewed rather than against whatever the tree holds by then. Set here and
    // nowhere else, because this is the one place a candidate enters the question.
    reviewedCandidate = c.identity;
    // THE DIGEST IS THE BINDING; THE ENTRIES ARE FOR THE READER, AND THEY ARE BOUNDED.
    //
    // The digest is taken over EVERY entry, so showing fewer of them weakens nothing — a candidate of
    // a thousand files still has exactly one digest and any change to any of them changes it. What an
    // unbounded list would change is the size of a PAID prompt: this text is what the estimator prices
    // and what the provider is billed for, and a large phase could quietly make one governance call
    // cost several times what the reviewer needed. The same reasoning bounds a failing check's output.
    const shown = c.identity.entries.slice(0, CANDIDATE_ENTRIES_SHOWN);
    return {
      available: true,
      digest: c.identity.digest,
      pathCount: c.identity.entries.length,
      entries: shown,
      ...(shown.length === c.identity.entries.length
        ? {}
        : { note: `${c.identity.entries.length - shown.length} further path(s) are covered by the digest and not listed` }),
    };
  };
  /**
   * UNIT L. Record the candidate as a local commit before the review, on the unattended Host route.
   *
   * `null` on every other route (the evidence then carries no such key). A refusal is remembered in
   * `localCandidateRefusal` so `consultGatekeeper` asks nothing - and is ALSO shown in the evidence, so a
   * record of the stop says why. A candidate with nothing new to record leaves the subject where it was.
   */
  const recordLocalCandidate = (): Record<string, unknown> | null => {
    // NO LOCAL COMMIT UNDER A STOP. Remembered as a refusal, so `consultGatekeeper` asks nothing either.
    const haltedCandidate = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);
    if (haltedCandidate !== null) {
      localCandidateRefusal = haltedCandidate;
      return { available: false, why: 'the platform stop is engaged, so no candidate commit was made' };
    }
    localCandidateRefusal = null;
    if (!unattendedHostRoute()) return null;
    // THE COMMIT IS OF THE CHECKED CANDIDATE, OR IS NOT MADE (contract 3, critic finding C3-CODEX-01). The helper names the
    // candidate itself, after the gate was announced; it is handed the checked one so that what it names, where HEAD is and
    // the very blobs it stores are held to it before the branch moves. On this route that is the second look.
    const held = checkedWork;
    const made = commitLocalCandidate(sys, root, phaseId, gateClaimsPassing && held !== null ? { head: held.head, accept: (entries) => checkedDrift(entries) } : undefined);
    if (made.kind === 'REFUSED') {
      if (made.unchecked === true) gateDrift = made.reasons.join('; ');
      localCandidateRefusal = made.reasons;
      return { available: false, why: made.reasons.join('; ') };
    }
    if (made.kind === 'COMMITTED') {
      candidateHead = made.commit;
      lines.push(
        `  local candidate committed before review: ${made.commit} on ${made.parent} ` +
          `(${made.paths.length} path(s)); nothing was published`,
      );
    }
    return {
      available: true,
      commit: reviewSubject(),
      note:
        'The candidate is this commit. ProjectOSHost derives the reviewed evidence from the approved baseline ' +
        'to it; it is local and unpublished, and a correction will be a further commit on top of it.',
    };
  };
  const evidenceFor = (
    reason: LoopStop,
    parts: {
      readonly checks: EvidencePart<readonly CheckResult[]>;
      readonly findings: EvidencePart<{ readonly reviews: readonly string[]; readonly findings: readonly ReviewFinding[]; readonly acceptedLow?: readonly string[] }>;
      readonly effects: EvidencePart<EffectsRecord | null>;
      /** D11: the loop-written reviewer record, when one was obtained for this stop. */
      readonly independentReview?: EvidencePart<ReturnType<typeof reviewerSummary>>;
    },
  ): string => {
    // EVERY WRITE THAT BELONGS TO THE CANDIDATE HAPPENS BEFORE THE CANDIDATE IS FROZEN.
    //
    // This is where the reviewed candidate is sealed: `candidateEvidence()` below computes the
    // digest and stores it as `reviewedCandidate`, and the continuation later refuses if the tree
    // no longer matches. So this call must be the LAST thing that changes the tree, and anything
    // reacting to "a gate is about to be asked" must have finished by now.
    //
    // AWAITING_GATE used to be reported inside `consultGatekeeper`, one step further on — AFTER
    // this function had already sealed the candidate. The lifecycle recorder listens to that report
    // and walked the phase from `validating` to `awaiting_review`, writing
    // `.projectops/phases/<id>.json` and the declared current-state 250ms after the seal. Both are
    // deliberately INSIDE the reviewed subject, so every continuation then refused, correctly:
    // "the candidate changed after the gatekeeper reviewed it". Proven from write timestamps —
    // evidence at T, phase record at T+250ms, current-state at T+425ms, decision at T+11.4s.
    //
    // Moving the report here changes nothing about what is reported or why. The original reason for
    // reporting it before the call — a process that dies mid-call must leave behind that it was
    // waiting on a gate, not that it was still working — is preserved, and strengthened: it is now
    // recorded before the question is even assembled.
    // ONLY WHEN A QUESTION WILL ACTUALLY BE ASKED.
    //
    // Its old home inside `consultGatekeeper` sat AFTER that function's `deps === undefined` early
    // return, so a project with no reviewer never reported a gate. Moving the report here lost that
    // guard: `evidenceFor` runs on every stop, and `onWorkState` is wired unconditionally while
    // `gatekeeper` is only present when configured. A gatekeeper-less run would therefore have
    // recorded `awaiting_review` for a phase no reviewer would ever see -- and `BLOCKED` maps to no
    // transition, so nothing would ever have moved it back. Caught by review before it shipped.
    // AND ONLY FOR THE CANDIDATE THE CHECKS RAN ON (contract 3). Looked at here, before the gate is announced and before any
    // local commit, so a question that would pair passing checks with other bytes leaves nothing behind: no lifecycle
    // record of a gate, no commit, no request. `applyReviewerAnswer` refuses it and looks again at what was captured.
    gateClaimsPassing = reviewOnlyOn === null && options.gatekeeper !== undefined && parts.checks.available && parts.checks.value.some((x) => x.passed);
    gateDrift = gateClaimsPassing ? checkedDrift(null) : null;
    if (options.gatekeeper !== undefined && gateDrift === null) {
      options.onWorkState?.({ state: 'AWAITING_GATE', phaseId, sessionId, lastStopCode: reason.code });
    }

    // UNIT L — THE CANDIDATE BECOMES A COMMIT BEFORE THE REVIEW, on the unattended route only.
    //
    // After the lifecycle writes above (they belong to the candidate) and before `candidateEvidence()`
    // seals what the reviewer is shown. ProjectOSHost reviews the difference from the approved baseline
    // to the commit it pins, so without this the Host would have framed the BASE and the work would have
    // reached the reviewer only as agent-claimed text. The interactive route never reaches this.
    const localCandidate = gateDrift === null ? recordLocalCandidate() : null;
    // AND ONCE MORE WHERE THE CANDIDATE IS CAPTURED: a store write after the checks is not a candidate a review may be asked about.
    const storeAtCapture = storeGuardNow();
    if (!storeAtCapture.ok) localCandidateRefusal = [storeAtCapture.detail];

    const f = parts.findings;
    const c = parts.checks;
    return JSON.stringify(
      {
        correctionMechanism: {
          what: 'a bounded correction worker, already implemented, tested and in use',
          // The effective maximum: approved writePaths minus the protected machinery and this phase's own list.
          workerWritableMaximum: correctionMaximum.map(requestSpelling),
          // The approved entries WITHHELD from correction. Reported separately from the maximum, never a refusal.
          workerMayNeverWrite: correction.withheld.map(requestSpelling),
          correctionExclusionState: correction.state,
          correctionProtectedPaths: [...CORRECTION_PROTECTED_PATHS],
          grantsIssued: 'edit and write grants on the named files only; no shell, so no git, no commit, no push',
          // An empty maximum is said plainly, not pointed at (ECC SECURITY F1). The three cases are told apart.
          howToAskForACorrection:
            correction.state === 'legacy'
              ? 'No file is correctable by an amendment in this phase: the owner has not approved a correctionExcludedPaths list for it, so an amendment is refused before any worker starts.'
              : correction.state === 'malformed'
                ? "No file is correctable by an amendment in this phase: the phase's correctionExcludedPaths is not a list of non-empty paths, so an amendment is refused before any worker starts."
                : correctionMaximum[0] === undefined
                  ? 'No file is correctable by an amendment in this phase: every approved writePath is withheld (see workerMayNeverWrite), so an amendment is refused before any worker starts.'
                  : 'For AMENDMENT_REQUIRED, supply correctionPaths as a non-empty JSON array of exact repository-relative file paths within workerWritableMaximum,' +
                    ` in forward slashes (for example ${exampleCorrectablePath(correctionMaximum[0])}). ` +
                    'Directory patterns describe the maximum and cannot be requested. nextClaudeInstruction is guidance only. ' +
                    'Any invalid path refuses the entire amendment. workerMayNeverWrite lists what is withheld, and no entry there can be requested.',
          correctionsApplied: correctionsApplied.length,
          correctionBudgetRemaining: MAX_CORRECTION_ATTEMPTS - correctionsApplied.length,
          unresolvedCritical: f.available
            ? f.value.findings.filter((x) => !x.resolved && x.severity === 'CRITICAL').length
            : null,
          unresolvedHigh: f.available
            ? f.value.findings.filter((x) => !x.resolved && x.severity === 'HIGH').length
            : null,
        },
        currentFailure: {
          phaseId,
          stop: reason,
          failingChecks: c.available
            ? c.value
                .filter((x) => !x.passed)
                .map((x) => ({ id: x.id, kind: x.kind, exitCode: x.exitCode, output: x.output.slice(-CHECK_OUTPUT_TAIL) }))
            : c,
          passingChecks: c.available ? c.value.filter((x) => x.passed).map((x) => x.id) : c,
        },
        workerReview: f.available ? { reviewsRecorded: f.value.reviews, findings: f.value.findings } : f,
        ...(parts.independentReview === undefined ? {} : { independentReview: parts.independentReview }),
        effects: parts.effects.available ? parts.effects.value : parts.effects,
        attemptsSpent: attempts,
        // THE EXACT BYTES THIS ANSWER IS ABOUT.
        //
        // A decision binds project, phase, `subjectCommit` and `requestDigest` — and `subjectCommit`
        // is HEAD, the BASE the work sits on. The work itself is uncommitted, so until this line the
        // reviewer was shown failing checks, findings and effects and nothing whatever about the
        // candidate: not a diff, not a changed-path list, not a digest. An approval to commit was
        // therefore an approval of bytes the reviewer had provably never seen, and drift after the
        // answer was undetectable by construction rather than merely unchecked.
        //
        // PUT INSIDE THE EVIDENCE RATHER THAN ADDED AS A FIFTH BINDING. This text's digest is one of
        // `evidenceDigests`, which `gatekeeperRequestDigest` covers, which the decision must match —
        // so a decision that passed its check is already a decision about these bytes, through
        // machinery that was already load-bearing. A new field on the request would have been a
        // gate-contract redesign to obtain a property the contract could already carry.
        //
        // A FAILURE TO NAME IT IS REPORTED AS SUCH, never omitted: a missing key would silently
        // restore the old, unbound question, and every later comparison would have nothing to
        // compare against.
        candidate: candidateEvidence(),
        // THE CANDIDATE THE PASSING CHECKS RAN ON (contract 3), under this text's digest like the candidate itself. Present
        // only when a check is reported as passing; a request without it was recorded before the binding existed.
        ...(gateClaimsPassing && checkedWork !== null ? { checkedCandidate: { digest: checkedWork.digest, pathCount: checkedWork.pathCount, attempt: checkedWork.attempt } } : {}),
        // A review-only pass establishes nothing of its own: it carries the binding it was grounded on, unchanged, or none.
        ...(reviewOnlyOn !== null && reviewOnlyOn.checkedCandidate !== null ? { checkedCandidate: reviewOnlyOn.checkedCandidate } : {}),
        // RUN17-R1: THE RELATION BETWEEN THE TWO, SHOWN RATHER THAN LEFT TO TRUST. Only where this run established the checked
        // candidate itself and the candidate above is the uncommitted work it was established on (not the unattended route,
        // where the candidate was committed before the question, and not a review-only pass, which carries another run's binding).
        ...(gateClaimsPassing && checkedWork !== null && reviewOnlyOn === null && reviewedCandidate !== null && !unattendedHostRoute()
          ? {
              candidateReconciliation: reconcileCandidate({
                entries: reviewedCandidate.entries,
                listed: Math.min(reviewedCandidate.entries.length, CANDIDATE_ENTRIES_SHOWN),
                excludedPaths: lifecyclePaths,
                checkedDigest: checkedWork.digest,
                reviewInQuestion: parts.independentReview !== undefined && parts.independentReview.available,
                reviewSeal,
              }),
            }
          : {}),
        // Present on the unattended route only, so the interactive evidence text is unchanged byte for byte.
        ...(localCandidate === null ? {} : { localCandidateCommit: localCandidate }),
        // THE ONLY WORDS THAT AUTHORISE ANYTHING, STATED WHERE THE DECISION IS BOUND TO THEM.
        //
        // The first live approval of a real continuation named
        // "perform-the-bounded-technical-continuation" and placed commit and push under forbidden -
        // an approval of nothing this runtime performs, refused correctly, at the price of a paid
        // call and a stopped run. Nothing had told the reviewer that ProjectOS acts only on the exact
        // strings in TECHNICAL_ACTIONS; the surrounding text even says the WORKER has no git, which
        // reads as a prohibition on the continuation. Put in the evidence rather than the system
        // instruction for the same reason the candidate is: this text's digest is part of the
        // request digest, so the decision is bound to having been told.
        // WHAT THE OWNER HAS ALREADY PUT IN PLACE, STATED RATHER THAN ASSUMED.
        //
        // A plan may make an owner-established prerequisite mandatory before execution begins — this
        // programme's source-write grant is one. The reviewer could see the constraint in the plan and
        // nothing at all about whether it had been satisfied, so it correctly declined to authorise
        // and referred the decision to the owner. The grant is a COMMITTED record; reading it here is
        // the same read the loop already makes before it dispatches a worker, reported rather than
        // left for the reviewer to guess at.
        prerequisites: {
          // THE WRITE GRANT THE IMPLEMENTER HELD, from the approved writePaths. The retired committed
          // source-write record and the scope sentence are no grant route; see `writePathGrants`.
          workerScopeWriteGrant: {
            workerId: resolution.worker.workerId,
            paths: writeGrant.paths,
            detail:
              'derived by the runtime from the active approved plan\'s writePaths for this phase; the worker may ' +
              'write these paths and its own two records, and nothing else',
          },
        },
        technicalContinuation: {
          // ONLY WHAT CAN ACTUALLY BE DONE. See performableTechnicalActions.
          performableActions: performableTechnicalActions(null),
          // THE VERDICT THAT CARRIES A DELEGATED CONTINUATION. The next live attempt after the
          // vocabulary was stated answered APPROVED_TO_PUSH with ownerApprovalRequired false - and
          // the decision contract refused it, correctly: APPROVED_TO_COMMIT, APPROVED_TO_PUSH and
          // APPROVED_FOR_CLOSURE are owner-gated VERDICTS that must carry ownerApprovalRequired
          // true whatever the phase delegates. A delegated continuation travels as
          // APPROVED_TO_PROCEED with the actions named; a paid call was spent learning that the
          // reviewer had not been told so.
          verdictToUse: 'APPROVED_TO_PROCEED',
          howToAuthorise:
            'Answer with the verdict APPROVED_TO_PROCEED and name the actions in allowedActions. ' +
            'APPROVED_TO_COMMIT and APPROVED_TO_PUSH are owner-gated verdicts that require ownerApprovalRequired ' +
            'to be true and cannot authorise a delegated continuation, so a decision using them is refused. ' +
            'ProjectOS performs ONLY the actions named above, matched by exact string in allowedActions. ' +
            'To authorise the continuation, list the exact names (for example "commit", "push"); any other ' +
            'phrasing authorises nothing. Listing them is not an owner-gate violation for this phase: the ' +
            'owner gates for this phase are exactly ownerGatesForThisPhase below, and everything else in ' +
            'performableActions is a delegable technical action the runtime will still independently check.',
          ownerGatesForThisPhase: options.ownerOnlyActions ?? brief.phase.requiredOwnerGates,
        },
      },
      null,
      1,
    );
  };

  /**
   * The commit the OWNER was answering — recovered from durable state, not from where HEAD is now.
   *
   * THE BUG THIS EXISTS TO FIX, WHICH MADE THE RESUME UNREACHABLE IN THE REAL FLOW. A receipt binds
   * to the subject at which OWNER_GATE was raised, and it only counts once COMMITTED — but that very
   * commit moves HEAD. So the run that stopped saw subject A, the owner answered A, committing the
   * answer made HEAD B, and the next run compared the receipt against B and threw it away as stale.
   * Every owner decision was refused by the act of recording it. My own tests missed it by capturing
   * the head BEFORE writing the receipt and then passing that stale value back in by hand, which is
   * precisely the production step that does not happen.
   *
   * THE RECORD IS CONTEXT, NEVER AUTHORITY. It answers only "which waiting instance is this", and it
   * cannot manufacture a passage: whatever subject it names, a receipt must still be committed at
   * that subject, decided by the plan's owner, bound to this project, phase and gate, unspent, and
   * provably spendable. A forged record pointing anywhere the owner never signed yields nothing.
   *
   * AND THE SEPARATION MUST BE EXACTLY THE RECEIPT, WHICH ANCESTRY ALONE DID NOT ESTABLISH. Requiring
   * only that the remembered subject be an ANCESTOR of the live head was too permissive: after the
   * receipt commit B, any unrelated later commit C still has A as an ancestor and the receipt is
   * still committed and unchanged, so an approval of A could be spent on work that had moved on
   * without the owner. That is stale owner authority, which this phase exists to refuse. So the
   * relationship is now exact — the live head must BE the commit that carries the decision, and its
   * FIRST PARENT must be the subject the wait was recorded at. One commit of separation, and that
   * commit must be the owner's answer.
   *
   * Anything else — an advanced head, a record from an abandoned branch, a subject that is not this
   * head's parent, a different phase or project, an unreadable file — falls back to the live head,
   * where a receipt bound to A cannot validate. Every failure leaves the gate standing.
   */
  const waitingSubject = (pending: readonly string[]): string | null => {
    const live = verification.observed.head;
    if (live === null) return null;
    if (!priorWork.ok || priorWork.value === null) return live;
    const record = priorWork.value;
    // THE STOP, NOT THE STATE, IS WHAT NAMES A WAITING INSTANCE. `WAITING_OWNER` is written only
    // when a reviewer is CONFIGURED and routing sends the stop to the owner; a run with no reviewer
    // ends the same wait as `BLOCKED`. Both records carry `lastStopCode: 'OWNER_GATE'` and the same
    // subject, so keying on the stop recovers the wait in either configuration — and keying on the
    // state would have made the resume depend on whether a reviewer happened to be wired up.
    if (record.lastStopCode !== 'OWNER_GATE') return live;
    if (record.projectId !== context.projectId || record.phaseId !== phaseId) return live;
    const remembered = record.subjectCommit;
    if (remembered === null || remembered === live) return live;

    // ONE COMMIT OF SEPARATION. The live head's first parent must be the recorded subject, so a head
    // that has advanced past the owner's answer — by even one unrelated commit — recovers nothing.
    const parent = sys.exec('git', ['-C', root, 'rev-parse', '--verify', `${live}^1`]);
    if (parent.code !== 0 || parent.stdout.trim() !== remembered) return live;

    // AND THAT ONE COMMIT MUST BE THE OWNER'S ANSWER. Being a child of the subject is not enough:
    // the head has to be the commit that most recently touched a pending gate's receipt, which is
    // what makes it the act of recording the decision rather than any other work done on top of A.
    const carriesTheAnswer = pending.some((gate) => {
      const rel = ownerGateReceiptRelPath(phaseId, gate);
      if (rel === null) return false;
      const last = sys.exec('git', ['-C', root, 'log', '-1', '--format=%H', '--', rel]);
      return last.code === 0 && last.stdout.trim() === live;
    });
    if (!carriesTheAnswer) return live;

    lines.push(`  resuming the owner wait recorded at ${remembered}; HEAD ${live} is the commit that carries the decision`);
    return remembered;
  };

  /**
   * Buy the owner gates that are actually blocking, and report which were bought.
   *
   * CALLED ONLY WHEN OWNER_GATE IS THE DECISION, WHICH WAS THE SECOND DEFECT. This used to be
   * evaluated as an argument to `decideContinuation`, so it ran before that function had decided
   * anything — and `decideContinuation` weighs blocking findings, scope, failing checks, effects and
   * reviews BEFORE it ever considers an owner gate. A run that was about to retry a failing check
   * therefore spent Murad's single-use decision on a passage it did not take. A receipt is now spent
   * only once the owner gate is the thing standing in the way.
   *
   * ONLY THE PENDING ONES. A standing protection like `secrets-handling` is never a continuation
   * action, so it is never blocking and its receipt — if one exists — is never touched here.
   *
   * CONSUMPTION IS A PRECONDITION OF SATISFACTION, enforced in `consumeAnsweredOwnerGates`: a gate
   * whose receipt cannot be provably spent is not returned, so it stays standing and the run stops
   * on the owner exactly as it already had.
   */
  const payForPendingOwnerGates = (): boolean => {
    // A STOP NEVER BURNS AN OWNER RECEIPT. A receipt is single-use; spending one on a passage the stop
    // then refuses would cost the owner a decision for nothing.
    if (platformStopRefusal(sys, stopDir) !== null) {
      lines.push('  no owner receipt was spent: the platform stop is engaged');
      return false;
    }
    const pending = brief.phase.requiredOwnerGates
      .filter((g) => (TECHNICAL_ACTIONS as readonly string[]).includes(g))
      .filter((g) => !paidOwnerGates.has(g));
    if (pending.length === 0) return false;
    // NO SUBJECT, NO ANSWER. A receipt is bound to the exact commit the owner was looking at; with
    // no subject to bind it to, every gate stays outstanding.
    const subject = waitingSubject(pending);
    if (subject === null) return false;
    const planOwner = committedGovernanceOwner(sys, root, context.planPath);
    if (planOwner === null) return false;
    const { satisfied, refusals } = consumeAnsweredOwnerGates(
      sys,
      root,
      {
        projectId: context.projectId,
        phaseId,
        requiredOwnerGates: pending,
        evidenceSubjectHead: subject,
        planOwner,
        // WHAT THIS RUN HAS ALREADY SPENT. One decision buys one gate: a receipt whose id already
        // bought a passage here cannot buy a second one, in this pass or a later attempt.
        alreadyConsumedDecisionIds: [...paidOwnerGates.values()],
      },
      sys.now(),
    );
    for (const { gate, decisionId } of satisfied) {
      paidOwnerGates.set(gate, decisionId);
      lines.push(`  owner gate '${gate}' answered by committed receipt ${decisionId}, now spent`);
    }
    for (const refusal of refusals) lines.push(`  ${refusal}`);
    return satisfied.length > 0;
  };

  /**
   * Carry out the technical continuation the reviewer approved, or say why it did not happen.
   *
   * NOTHING HERE DECIDES. It assembles facts the runtime already established — the governed project
   * and phase, the branch the plan names, the remote this runtime addresses, the delegation as read
   * from the COMMITTED record, the candidate the reviewer was shown — and hands them to the executor
   * pushed at cc324a7. Every refusal below is the executor's, reported rather than interpreted.
   */
  const runContinuation = (): ContinuationResult => {
    // NO COMMIT OR PUSH UNDER A STOP, however the decision read. REFUSED, never NO_ACTION, so the record
    // says the action was refused rather than that nothing was approved.
    const haltedContinuation = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);
    if (haltedContinuation !== null) {
      lines.push('  no technical continuation: the platform stop is engaged', ...haltedContinuation.map((l) => `    ${l}`));
      return { kind: 'REFUSED', detail: 'the platform stop is engaged, so nothing was committed or pushed' };
    }
    // MANDATORY DOCTOR PREFLIGHT — automatic technical commit or push continuation.
    //
    // The third and last of the contexts the approved plan makes mandatory, and the one where a
    // false start costs most: a commit made on a machine whose git cannot reach its remote leaves a
    // branch that looks landed and is not. Asked here, immediately before any action is performed,
    // rather than inherited from the run's opening preflight.
    //
    // It WITHHOLDS. `NO_ACTION` is the same outcome an unapproved continuation produces, so a
    // failing preflight can never be mistaken for an approval, and it authorises nothing: the
    // accepted decision and the reviewed candidate are still required below, unchanged.
    const continuationPreflight = runDoctor(sys, root, {
      checkCommands: suites.checks.map((c) => c.command),
    });
    if (!continuationPreflight.safeToActAutonomously) {
      lines.push(...doctorRefusalLines(continuationPreflight, 'technical-continuation'));
      return { kind: 'NO_ACTION', detail: 'the mandatory Doctor preflight did not pass' };
    }
    if (acceptedDecision === null || reviewedCandidate === null) {
      const detail = 'the continuation was approved but no accepted decision, or no named candidate, reached it';
      lines.push(`  no technical continuation: ${detail}`);
      return { kind: 'NO_ACTION', detail };
    }
    const programmeId = programmeIdOf(context);
    const delegation = resolveTechnicalDelegation(sys, root, programmeId, stopDir);
    // THE BRANCH THE APPROVED PLAN NAMES, not the branch the checkout happens to be on. Comparing the
    // checkout against itself would make the executor's branch check vacuous.
    const repository = (context.plan['repository'] as Record<string, unknown> | undefined) ?? {};
    const expectedBranch = typeof repository['planSourceBranch'] === 'string' ? repository['planSourceBranch'] : '';
    if (expectedBranch === '') {
      const detail = 'the approved plan names no branch for this work, so no continuation could be attempted';
      lines.push(`  no technical continuation: ${detail}`);
      return { kind: 'NO_ACTION', detail };
    }

    // THE ACTIONS THE DECISION APPROVED, in the fixed order the executor proved. A decision approving
    // only a commit does not push; one approving both does them in this order and stops at the first
    // refusal. `APPROVED_TO_PROCEED` is not a licence to keep going.
    const approvedActions = TECHNICAL_ACTIONS.filter((a: string) => acceptedDecision!.allowedActions.includes(a));
    // UNIT L: ON THE UNATTENDED ROUTE THE REVIEWED OBJECT ALREADY IS A COMMIT. The decision is about the
    // local candidate the Host pinned, so an approved `commit` has nothing left to record - and running the
    // executor's commit over the now-empty working tree would refuse the work the reviewer just approved.
    // Only when the decision's subject IS that local candidate; the interactive route never sets it.
    const committedBeforeReview = candidateHead !== null && acceptedDecision.subjectCommit === candidateHead;
    const approved = committedBeforeReview ? approvedActions.filter((a) => a !== 'commit') : approvedActions;
    if (committedBeforeReview && approvedActions.includes('commit')) {
      lines.push(`  commit: the reviewed local candidate ${candidateHead} is already committed; nothing further is recorded`);
    }
    if (approved.length === 0 && committedBeforeReview && approvedActions.length > 0) {
      return { kind: 'APPLIED' };
    }
    if (approved.length === 0) {
      const detail =
        `the decision approved no technical action ProjectOS performs ` +
        `[${acceptedDecision.allowedActions.join(', ') || 'nothing'}], so no continuation happened`;
      lines.push(`  ${detail}`);
      return { kind: 'NO_ACTION', detail };
    }

    for (const action of approved) {
      const outcome = runTechnicalContinuation(sys, {
        action,
        context: {
          root,
          projectId: context.projectId,
          phaseId,
          programmeId,
          expectedBranch,
          // The remote name this runtime addresses everywhere else, including `observeRepository`.
          // A runtime convention, never a value a model supplied.
          expectedRemote: 'origin',
          // No governed integration target exists; the executor refuses rather than inventing one.
          integrationTargetBranch: null,
        },
        decision: {
          ...acceptedDecision,
          // THE CANDIDATE THE REVIEWER SAW. Supplied by the caller because the turn cannot know it —
          // see the note on `checkedDecision`.
          reviewedCandidateDigest: reviewedCandidate.digest,
          reviewedEntries: reviewedCandidate.entries,
        },
        delegation,
        phaseOwnerGates: options.ownerOnlyActions ?? brief.phase.requiredOwnerGates,
        at: sys.now(),
        platformStopStateDir: stopDir,
      });
      if (outcome.kind === 'REFUSED') {
        lines.push(`  technical continuation REFUSED for '${action}':`);
        lines.push(...outcome.reasons.map((r) => `    ${r}`));
        // A refusal ends the sequence. The next action was authorised for a world that no longer
        // holds, and attempting it would be acting on a stale judgement.
        return { kind: 'REFUSED', detail: `'${action}' was refused: ${outcome.reasons[0] ?? 'no reason given'}` };
      }
      lines.push(`  ${outcome.result}`);
      options.onWorkState?.({
        state: 'EXECUTING',
        phaseId,
        sessionId,
        subjectCommit: outcome.head,
        lastCompletedStep: `technical-continuation:${action}`,
        gateDecisionId: acceptedDecision.decisionId,
      });
      // THE BASE MOVED, because a commit is what moved it. A later action in this sequence is about
      // the new HEAD, and the decision was taken against the old one — so the binding is refreshed
      // from what actually happened rather than left to refuse the work it just authorised.
      acceptedDecision = { ...acceptedDecision, subjectCommit: outcome.head };
      const after = computeCandidateIdentity(sys, root);
      if (!after.ok) {
        const detail = 'the candidate could not be re-named after the action, so the sequence stopped part-way';
        lines.push(`  ${detail}`);
        return { kind: 'REFUSED', detail };
      }
      reviewedCandidate = after.identity;
    }
    return { kind: 'APPLIED' };
  };

  const applyReviewerAnswer = (reason: LoopStop, evidenceText: string): 'continue' | 'break' | 'proceed' => {
    // A REVIEW-ONLY PASS ASKS ONLY ABOUT THE CANDIDATE ITS CHECKS WERE RECORDED FOR (critic pass, C1 and C2). The evidence just
    // assembled carries the recorded checks and, when one was obtained, the new review; the candidate in it is the one named
    // as it was assembled (`reviewedCandidate`). Were that any other candidate, the question would pair checks and a review
    // with bytes neither was of, and its refusal would then stand as proof that those bytes were checked. So the candidate
    // that went INTO the evidence is compared, not a fresh look at the checkout, and nothing is published unless it is the
    // recorded one. The same comparison covers a review just obtained: it was held to this digest at every dispatch.
    if (reviewOnlyOn !== null && (reviewedCandidate === null || reviewedDigest(reviewedCandidate.entries, sessionId) !== reviewOnlyOn.reviewedCandidateDigest)) {
      lines.push('  review only: the candidate is no longer the one the recorded checks passed for; no question is put to the gatekeeper');
      stop = {
        code: 'REVIEW_OUTSTANDING',
        detail: 'review only: the candidate changed during the pass, so nothing was put to the gatekeeper: the recorded checks, and any review this pass obtained, are not of the bytes now in the checkout',
      };
      return 'break';
    }
    // AN ORDINARY RUN ASKS ONLY ABOUT THE CANDIDATE ITS CHECKS RAN ON (contract 3, I1). Either the look before the gate found
    // a difference, or the entries captured into this very question are compared now. On the unattended route the candidate
    // was committed between the two, so the captured entries are no longer the uncommitted work and the first look stands.
    if (gateClaimsPassing) {
      const captured: CandidateIdentity | null = reviewedCandidate;
      const drift = gateDrift ?? (unattendedHostRoute() ? null : captured === null ? 'the candidate could not be named as the question was assembled' : checkedDrift(captured.entries));
      if (drift !== null) {
        lines.push(`  no question is put to the gatekeeper: ${drift}`);
        stop = {
          code: 'SCOPE_DECISION',
          detail: `the checks reported as passing are not of the candidate now in the checkout, so nothing was put to the gatekeeper: ${drift}. Fresh checks are needed: run the phase again.`,
        };
        return 'break';
      }
    }
    // THE REVIEW IS OF THE CANDIDATE IN THIS QUESTION, OR THE QUESTION IS NOT ASKED (RUN17-R1; both seats' first reads of PR 107
    // and PR 108). The seal compared the checkout with what the reviewer read; assembling the question then wrote lifecycle
    // records and named the candidate again. The entries captured into this very question are held to the seal here, outside
    // the lifecycle paths, exactly as the checked candidate is held just above. Not on the unattended route, where the
    // candidate was committed between the two, nor on a review-only pass, which is held to its recorded digest further up.
    // THE SEAL IS SPENT HERE, WHATEVER HAPPENS NEXT: it was taken for this question and is never held against a later one
    // (an attempt the gatekeeper sends back, a degraded retry, the exhausted-budget question).
    const sealForThisQuestion = reviewSeal;
    reviewSeal = null;
    if (sealForThisQuestion !== null && reviewOnlyOn === null && !unattendedHostRoute()) {
      const captured: CandidateIdentity | null = reviewedCandidate;
      if (captured === null || candidateDigest(workOf(captured.entries)) !== sealForThisQuestion.remainingDigest) {
        lines.push('  no question is put to the gatekeeper: the candidate changed between the review seal and the question');
        stop = {
          code: 'REVIEW_OUTSTANDING',
          detail: 'the candidate changed between the independent review\'s seal and the question, so the review does not cover what would be asked about and nothing was put to the gatekeeper. Run the phase again.',
        };
        return 'break';
      }
    }
    const answer = consultGatekeeper(reason, evidenceText);
    if (answer === 'proceed') return 'proceed';
    // A REVIEW-ONLY PASS ENDS AT THE ANSWER, WHATEVER IT IS. An amendment the gatekeeper asked for needs a worker, and this run
    // dispatches none: the stop stands and the owner starts the correction as a run of its own.
    if (reviewOnly !== null) {
      if (answer === 'retry') lines.push('  the gatekeeper asked for a correction; a review-only pass dispatches no worker, so the run ends here');
      stop = reason;
      return 'break';
    }
    // THE OWNER'S COMMITTED RISK ACCEPTANCE, ALREADY SPENT BY THE TIME THIS IS TRUE.
    //
    // `degradedAttemptAuthorised` is set only by the callback `runDegradedWork` invokes, which it
    // reaches only past a persisted, read-back-verified consumption — so one further attempt runs
    // here on a grant that is already recorded as spent, never on the promise of one. The flag is
    // cleared immediately: a grant buys one attempt, and the next needs its own authorisation.
    if (degradedAttemptAuthorised) {
      degradedAttemptAuthorised = false;
      lines.push(`  continuing UNREVIEWED under the owner's committed risk acceptance`);
      return 'continue';
    }
    if (answer !== 'retry' || correctionsApplied.length >= MAX_CORRECTION_ATTEMPTS) {
      stop = reason;
      return 'break';
    }
    // AN AMENDMENT WITHOUT ITS DECISION IS NOT AN AMENDMENT. `''` would deduplicate against a
    // previous `''` in `correctionsApplied` and look like a spent decision, or - worse - pass as
    // a fresh one. `authoriseCorrection` refuses an empty id too; this refuses it here so the
    // loop never even asks.
    if (lastDecisionId === null) {
      lines.push('  the gatekeeper asked for a correction but no decision was recorded for it; nothing was authorised');
      stop = reason;
      return 'break';
    }
    // THE REVIEWER ASKED FOR A CORRECTION. What it may touch is decided here, against the phase's
    // approved maximum - never against what the amendment asked for. The amendment can only
    // narrow: `authoriseCorrection` refuses any path the approved scope does not already permit.
    const authorised = authoriseCorrection(
      {
        requestedPaths: lastCorrectionPaths,
        projectId: context.projectId,
        phaseId,
        subjectCommit: reviewSubject(),
        decisionId: lastDecisionId,
      },
      {
        maximumPaths: correctionMaximum,
        withheldPaths: correction.withheld,
        excludedPaths: correction.excluded,
        pathProblem: correctionPathProblem,
        projectId: context.projectId,
        phaseId,
        subjectCommit: reviewSubject(),
        consumedDecisionIds: correctionsApplied,
        attemptsRemaining: MAX_CORRECTION_ATTEMPTS - correctionsApplied.length,
      },
    );
    if (!authorised.ok) {
      // A correction the approved scope does not permit is not narrowed silently - the run stops
      // and says which path was refused, because a quietly dropped path looks like a fix.
      lines.push('  the correction the gatekeeper asked for is outside what this phase authorises:');
      lines.push(...authorised.reasons.map((r) => `    - ${r}`));
      lastCorrectionPaths = undefined;
      lastDecisionId = null;
      stop = reason;
      return 'break';
    }
    correctionsApplied.push(lastDecisionId);
    // CONSUMED MEANS GONE. Leaving these set let the NEXT stop reuse the previous amendment: a
    // turn that returned no decision leaves `lastDecisionId` unchanged, and the loop would then
    // authorise a second correction against an instruction the reviewer never gave for it.
    // Raised as CORR-STALE-DECISION-ID by the live reviewer against this file.
    lastCorrectionPaths = undefined;
    lastDecisionId = null;
    lines.push(
      `  correcting under gatekeeper direction (correction ${correctionsApplied.length} of ${MAX_CORRECTION_ATTEMPTS}); ` +
        `authorised to write: ${authorised.correction.paths.join(', ')}`,
    );
    correctionGrants = authorised.correction.grants;
    return 'continue';
  };

  /** How many dispatches have had the stored context placed for them, so the ledger numbers each placement. */
  let contextPlacements = 0;
  // THE MEMORY AND SKILL STORES ARE DIGESTED ONCE, BEFORE THE FIRST DISPATCH, AND THAT BASELINE IS KEPT ACROSS EVERY ATTEMPT, so a
  // write made by check code (or by anything between two attempts) is not absorbed into the next attempt's starting picture. It is
  // judged after the worker, after the checks, and when the candidate is captured. It is the loop's own, whether or not a run has stored context.
  const storeGuardFs = contextPorts?.fs ?? documentFsOver(sys, nodeEntryProbe);
  const storeGuardBaseline = beginStoreGuard(sys, root, storeGuardFs);
  // A baseline that cannot be used is found out HERE, before the first worker is paid for, and not after it as an "unchecked" stop.
  const baselineProblem = storeGuardBaselineProblem(storeGuardBaseline);
  if (baselineProblem !== null) return refused([`REFUSED (${baselineProblem.slice(0, baselineProblem.indexOf(':'))}): ${baselineProblem.slice(baselineProblem.indexOf(':') + 2)}`]);
  // THE BASELINE THE JUDGEMENTS USE: the one above until the proposal door has made files, then the one re-taken for exactly those files (see `afterProposalDoor`).
  let storeGuardCurrent = storeGuardBaseline;
  storeGuardNow = () => endStoreGuard(sys, root, storeGuardFs, storeGuardCurrent);
  // WHAT A SKILL PROPOSAL NEEDS TO BE REVIEWABLE (PROJECTOS-PROPOSAL-DOOR-WIRING1A): this checkout's identity and the installation's state directory.
  const doorState = {
    checkout: contextPorts?.checkout ?? (() => checkoutIdentityOf(sys, root)),
    stateDir: options.contextStateDir === undefined ? nodeInstallationStateDir() : options.contextStateDir,
  };
  /**
   * WHAT THE ATTEMPT LEDGER SAYS, AS A STOP (owner Card 28a), or null when every recorded attempt is usable and clean. The same
   * rule as the closure gate's (`effectsEstablished`): protected first, then an integrity failure, then an attempt with no account.
   * A session-level effects record (the shape before Card 28) that states a protected effect is honoured as a claim too.
   */
  const ledgerVerdict = (when: 'before' | 'after', why = ''): LoopStop | null => {
    const state = reconcileAttempts(sys, root, sessionId);
    const legacy = namedProtected(sys.readText(store.effectsPath(root, sessionId)));
    const consequence = when === 'before' ? 'no further worker is dispatched' : 'unattended execution ends here';
    if (state.protected.length > 0 || legacy.length > 0) {
      const named = [
        ...state.protected.map((p) => `attempt ${p.attempt} (${p.fields.join(', ')})`),
        ...(legacy.length > 0 ? [`the session's own effects record (${legacy.join(', ')})`] : []),
      ];
      return {
        code: 'PROTECTED_EFFECT',
        detail: `a protected effect was recorded by ${named.join('; ')}; it is never set aside or replaced by a later attempt, and ${consequence}. The owner reviews it`,
      };
    }
    if (state.integrity.length > 0) {
      return { code: 'SCOPE_DECISION', detail: `the attempt ledger of this session does not hold together, so ${consequence}: ${state.integrity.join('; ')}` };
    }
    if (state.unattested.length > 0) {
      const findings = store.parseFindingsText(sys.readText(store.findingsPath(root, sessionId)), store.findingsPath(root, sessionId));
      const serious = findings.ok ? findings.value.findings.filter((f) => !f.resolved && (f.severity === 'CRITICAL' || f.severity === 'HIGH')) : [];
      const unreadable = findings.ok ? '' : `. The worker's findings record could not be read either: ${findings.problem}`;
      return {
        code: 'EFFECTS_NOT_ATTESTED',
        detail:
          `${why}${describeLedger(state)}, so whether it touched anything protected is unknown and ${consequence}; an absent record is not evidence that nothing happened, ` +
          "and a later attempt's attestation does not cover an earlier one. The owner reviews the attempt and either settles it with an owner's account " +
          `(${state.unattested.map((n) => attemptOwnerPath(root, sessionId, n)).join(', ')}, a name no worker grant covers), which the same rule reads before the next dispatch and at closure, or ends the session. No reviewer was consulted` +
          (serious.length > 0 ? `. The worker's findings record also lists ${serious.length} unresolved CRITICAL or HIGH finding(s): ${serious.map((f) => `${f.severity} ${f.id}`).join(', ')}` : '') +
          unreadable,
      };
    }
    return null;
  };
  /**
   * JUDGE THE ATTEMPT IN FLIGHT ON ITS OWN ACCOUNT, and ask for that account once if it left none (owner Card 28b). Returns the account
   * text the attempt is judged on, or the stop that ends the run. A protected effect stated anywhere in the account, however malformed
   * the rest, ends the run with no recovery asked for.
   */
  const settleAttempt = (): { readonly ok: true; readonly text: string } | { readonly ok: false; readonly stop: LoopStop } => {
    const n = currentAttempt;
    if (n === null) return { ok: false, stop: { code: 'SCOPE_DECISION', detail: 'no attempt was recorded for the worker that ran' } };
    const accountPath = brief.records.effectsPath;
    let text = sys.readText(accountPath);
    let judged = judgeAttempt(sys, root, sessionId, n, text, false);
    if (!judged.ok) return { ok: false, stop: { code: 'SCOPE_DECISION', detail: `attempt ${n} could not be judged: ${judged.problem}` } };
    let recoveryChanged: string | null = null;
    let asked = false;
    const recover = resolution.adapter.recoverAttestation;
    // A protected effect the session-level effects record states is a claim too (round 28, SEC-01): it is honoured before any
    // recovery is asked for, because the recovered worker could rewrite that record.
    const sessionLevelBefore = sys.readText(store.effectsPath(root, sessionId));
    if (
      judged.judgement.protectedEffects.length === 0 &&
      !judged.judgement.attested &&
      namedProtected(sessionLevelBefore).length === 0 &&
      recover !== undefined &&
      attestationRecoveries < MAX_ATTESTATION_RECOVERIES &&
      session.providerRef !== null &&
      session.providerRef !== '' &&
      platformStopRefusal(sys, stopDir, STOP_AFTER_WORK) === null
    ) {
      attestationRecoveries += 1;
      asked = true;
      const workOutside = (c: ReturnType<typeof computeCandidateIdentity>): string | null =>
        c.ok ? JSON.stringify(c.identity.entries.filter((e) => !e.path.startsWith('.projectops/') && !governedForGrant.includes(e.path))) : null;
      const findingsBefore = sys.readText(store.findingsPath(root, sessionId));
      const workBefore = workOutside(computeCandidateIdentity(sys, root));
      lines.push(
        `  attempt ${n} left no usable effects attestation; asking ${resolution.worker.workerId} for that record only ` +
          `(${attestationRecoveries} of ${MAX_ATTESTATION_RECOVERIES}, no cost, no project-file grant)`,
      );
      const recovered = recover.call(resolution.adapter, sys, { ...resolution.worker, args: ownRecordsOnly(resolution.worker.args, `.projectops/execution/${sessionId}.findings.json`, attemptEffectsRel(sessionId, n), true) }, session, brief, accountPath);
      lines.push(`  records-only recovery: ${describeWorkerOutcome(recovered).line}`);
      const workAfter = workOutside(computeCandidateIdentity(sys, root));
      if (sys.readText(store.findingsPath(root, sessionId)) !== findingsBefore) recoveryChanged = 'the findings record';
      else if (sys.readText(store.effectsPath(root, sessionId)) !== sessionLevelBefore) recoveryChanged = "the session's own effects record";
      else if (workBefore === null || workAfter === null || workBefore !== workAfter) recoveryChanged = 'the work in the checkout (or it could not be compared)';
      text = sys.readText(accountPath);
      // A recovery that changed anything else, or did not finish cleanly (timed out, refused, or a non-zero exit), is not an account
      // the attempt gave: it is recorded never attested (three-seat discussion, gap D, and the confirmation round), so a later run or
      // closure cannot read the attempt as settled; its protected claims are still kept.
      const recoveryFinished = recovered.kind === 'completed' && recovered.exitCode === 0;
      judged = judgeAttempt(sys, root, sessionId, n, text, true, recoveryChanged === null && recoveryFinished);
      if (!judged.ok) return { ok: false, stop: { code: 'SCOPE_DECISION', detail: `attempt ${n} could not be judged after the records-only recovery: ${judged.problem}` } };
    }
    const parsed = store.parseEffectsText(text, accountPath);
    const problem = !parsed.ok ? parsed.problem : parsed.value === null ? `no effects attestation was written to ${accountPath}` : '';
    const why = problem === '' ? '' : `${problem}${asked ? '; the worker was asked again, for that record only, and still wrote no usable one' : ''}. `;
    const verdict = ledgerVerdict('after', why);
    if (verdict !== null && verdict.code === 'PROTECTED_EFFECT') return { ok: false, stop: verdict };
    if (recoveryChanged !== null) {
      return { ok: false, stop: { code: 'SCOPE_DECISION', detail: `the records-only recovery for attempt ${n} changed ${recoveryChanged}; it may write that attempt's effects account and nothing else` } };
    }
    if (verdict !== null) return { ok: false, stop: verdict };
    return { ok: true, text: text as string };
  };
  // A SESSION FIRST DISPATCHED BEFORE THE LEDGER EXISTED (a session record, which is written only after a worker returns, and no
  // attempt record) has its earlier attempts carried in as attempt 1, judged on the session-level account, before anything is
  // dispatched (structured review round 30). The rule before the dispatch below then decides it like any other attempt.
  if (existing !== null && !hasLedger(sys, root, sessionId)) {
    const problem = carryLegacyIntoLedger(sys, root, phaseId, sessionId, sys.readText(store.effectsPath(root, sessionId)));
    lines.push(`  attempt ledger: session '${sessionId}' was dispatched before the ledger existed; its earlier attempts are attempt 1${problem === null ? '' : ` (${problem})`}`);
  }
  // Spent at the first dispatch; see where the attempt's grants are composed.
  let writeGrantSpent = false;
  // Set by an ORDINARY correction retry, and cleared by the one dispatch it governs. See the composition below.
  let approvedGrantOnRetry = false;
  for (;;) {
    creditedAtLastDecision = [];
    // A seal is of one attempt's review and is for one question (see `applyReviewerAnswer`); no attempt begins with one.
    reviewSeal = null;
    let recordSnapshot: { findingsText: string | null; effectsText: string | null };
    let checks: readonly CheckResult[];
    let precheckCandidate: ReturnType<typeof computeCandidateIdentity>;
    let checkedCandidate: ReturnType<typeof computeCandidateIdentity>;
    let evidence: ExecutionEvidence;
    // THE WORK OF ONE ATTEMPT: dispatch, settlement, the checks, the proposal door, the evidence. A review-only pass does
    // none of it, on any turn of this loop; it takes the recorded results of the attempt that already ran (`reviewOnly.ts`
    // showed they are this candidate's) and goes straight to the decision below. It comes round again only when the
    // gatekeeper accepted a LOW residual, to take the decision that follows; a correction and an amendment both end it.
    work: {
    if (reviewOnlyOn !== null) {
      recordSnapshot = { findingsText: reviewOnlyOn.findingsText, effectsText: reviewOnlyOn.effectsText };
      checks = reviewOnlyOn.checks;
      for (const c of checks) lines.push(`  ${c.passed ? 'PASS' : 'FAIL'} ${c.kind} ${c.id} (as recorded when the worker's attempt was checked; not run again)`);
      precheckCandidate = computeCandidateIdentity(sys, root);
      checkedCandidate = precheckCandidate;
      evidence = reviewOnlyOn.evidence;
      break work;
    }
    // Rejoin whenever a handle exists. A handle from a PREVIOUS invocation only appears here when
    // the operator named that session with `--resume --session`; it is never inherited by
    // accident. Without a handle the only honest option is a fresh start, and the line below says
    // so rather than passing it off as a reconnect.
    const rejoining = session.providerRef !== null && session.providerRef !== '';
    // A CORRECTION ATTEMPT RUNS THE SAME WORKER WITH ONE ADDITION: the Edit/Write grants for the
    // paths ProjectOS authorised. Nothing else about the worker changes, and the grants are dropped
    // immediately afterwards, so authority never outlives the amendment that produced it.
    // WHY `toolGrantProblems` IS NOT RE-RUN HERE. That check bounds what the CONFIG may declare, and
    // it deliberately permits only the four record patterns the worker owns - so re-running it over
    // these grants would refuse the correction the runtime just authorised. These grants are not
    // config: they came from `authoriseCorrection`, which already bounded them against the approved
    // maximum, and they are only ever `Edit(path)`/`Write(path)`. Raised as CODE-GRANTS-NOT-REVALIDATED
    // by the live reviewer, which judged the design correct and the silence about it not.
    // THE APPROVED GRANT REACHES THE FIRST DISPATCH, AND EVERY ORDINARY CORRECTION RETRY (owner Card 20a,
    // 22 Dec 2026: "a retry keeps the worker's write permission for the phase's own approved files").
    // Before this, the grant was spent at the first dispatch, so a retry carried nothing and the worker
    // could not fix its own mistakes in its own files; three retries were burned on that.
    //
    // WHY THAT DOES NOT REOPEN WHAT BC-8n CLOSED. BC-8n exists to stop two things: a gatekeeper-directed
    // correction carrying the FULL approved grant instead of the subset `authoriseCorrection` released,
    // and a re-grant made outside the objective's correction budget. Neither is reopened here:
    //   - what is re-issued is the approved write grant and nothing else, which is built from the approved
    //     writePaths. Nothing beyond the approved paths is ever granted, retry or not;
    //   - it reaches only a dispatch that `attempts` already counts against MAX_CORRECTION_ATTEMPTS
    //     (`approvedGrantOnRetry` is set only where `attempts` advances), so it cannot be a free grant;
    //   - a gatekeeper amendment never sets `approvedGrantOnRetry`, so its dispatch carries only the subset
    //     `authoriseCorrection` released, exactly as before.
    // What BC-8n protects is that write authority never exceeds the approved paths and never escapes the
    // budget. Both still hold.
    //
    // Every later dispatch is a correction, whichever path produced it, and gets only what that path
    // released, plus the approved grant when an ordinary retry or the one post-rejection re-grant governs it.
    const approvedDue = !writeGrantSpent || approvedGrantOnRetry;
    const attemptGrants = [...(approvedDue ? writeGrant.grants : []), ...correctionGrants];
    writeGrantSpent = true;
    approvedGrantOnRetry = false;
    // THE APPROVED GRANT IS RE-JUDGED FOR EVERY DISPATCH THAT CARRIES ANY GRANT (structured review rounds 6 and 7, SEC-01),
    // against the checkout as it is now, with the same inputs: the first dispatch, an ordinary retry, the one re-grant after an
    // independent rejection (RC-1), and a gatekeeper correction, whose files all lie inside the approved entries. One that no
    // longer holds stops the run before the worker starts.
    if (attemptGrants.length > 0) {
      const drift = approvedGrantProblem(root, declaredWritePaths.entries, grantInspector, governedForGrant, writeGrant);
      if (drift !== null) {
        stop = { code: 'SCOPE_DECISION', detail: `the approved write grant no longer holds on the checkout, so no worker was dispatched: ${drift}` };
        break;
      }
    }
    // The attempt this dispatch will be, so its grants can name its own account (`ownRecordsOnly`); confirmed when it is recorded.
    const grantedAttempt = reconcileAttempts(sys, root, sessionId).attempts + 1;
    const composedWorker =
      attemptGrants.length === 0
        ? resolution.worker
        : { ...resolution.worker, args: withCorrectionGrants(resolution.worker.args, attemptGrants) };
    const attemptWorker = { ...composedWorker, args: ownRecordsOnly(composedWorker.args, `.projectops/execution/${sessionId}.findings.json`, attemptEffectsRel(sessionId, grantedAttempt)) };
    correctionGrants = [];
    // WHAT IS IGNORED UNDER THIS ATTEMPT'S GRANTS, BEFORE IT RUNS. Compared after it: see below.
    // EVERY write grant the worker holds this attempt — the configured records as well as the scope and
    // correction grants — because a worker can hide content under any of them.
    const attemptGranted = grantedPaths(argvGrants(attemptWorker.args));
    const ignoredBefore = gitIgnoredUnder(sys, root, attemptGranted);
    if (ignoredBefore === null) {
      // REFUSED BEFORE THE WORKER WRITES ANYTHING: without the before-picture the after-check is blind.
      stop = {
        code: 'SCOPE_DECISION',
        detail: 'git could not say what is ignored under the paths this attempt would be granted, so no worker was dispatched',
      };
      break;
    }

    // A WORKER IS ABOUT TO BE DISPATCHED, AND THE RECORD SAYS SO BEFORE IT IS.
    //
    // Written HERE rather than after, and the ordering is the whole value. The runtime waits for the
    // worker synchronously, so between this line and the next return it can write nothing at all —
    // and that is exactly the window in which a run is force-killed from outside. Without this, a
    // stopped run left a checkpoint that had never heard of the worker it had dispatched; with it,
    // the record truthfully says a worker went out and no answer came back, which is what B8 will
    // need in order to reconcile it. `EXECUTING` still follows only once the attempt has actually
    // run, so neither state claims something that has not happened.
    //
    // AND THE PLATFORM STOP IS ASKED IMMEDIATELY BEFORE IT. This is the line every correction loops back
    // to, so a stop engaged during the first attempt means there is no second dispatch.
    const haltedDispatch = platformStopRefusal(sys, stopDir, attempts === 0 ? STOP_NOTHING_DONE : STOP_AFTER_WORK);
    if (haltedDispatch !== null) return haltMidRun(haltedDispatch, attempts);
    options.onWorkState?.({
      state: 'WAITING_AI',
      phaseId,
      sessionId,
      attempt: attempts + 1,
      subjectCommit: verification.observed.head ?? null,
      lastCompletedStep: `${rejoining ? 'rejoined' : 'dispatched'} ${resolution.worker.workerId}`,
    });
    // EVERY ATTEMPT ATTESTS ITS OWN EFFECTS (owner Card 26, 22 Dec 2026: "B: fix it now"), IN AN ACCOUNT OF ITS OWN (owner Card 28a).
    // The ledger is reconciled before this dispatch: nothing an earlier attempt of this session stated, or failed to state, is set
    // aside or replaced. The attempt itself is recorded only once nothing else can stop its worker starting (below the context).
    {
      const verdict = ledgerVerdict('before');
      if (verdict !== null) {
        stop = verdict;
        break;
      }
    }
    // THE STORED CONTEXT IS PLACED FOR THIS DISPATCH, AND TAKEN AWAY WHEN IT RETURNS (PROJECTOS-CONTEXT-MANAGER1A). The file is
    // written from the loop's own copy each time, so what an earlier attempt did to it is gone, and it is recorded in the ledger
    // before the worker can read it. A file that cannot be placed or recorded ends the run: no record, no stored text. The memory
    // and skill stores are digested here, before the worker, and judged after it (see `endStoreGuard`).
    contextPlacements += 1;
    const placed = contextRun === null ? ({ ok: true } as const) : contextRun.place(contextPlacements);
    if (!placed.ok) {
      stop = { code: 'SCOPE_DECISION', detail: `the stored context could not be placed, so no worker was dispatched: ${placed.detail}` };
      break;
    }
    // THIS ATTEMPT IS RECORDED, BEFORE ITS WORKER STARTS AND AFTER EVERYTHING ELSE THAT COULD KEEP IT FROM STARTING, so a dispatch
    // that never happened leaves no attempt without an account. The brief names the attempt's own account file.
    {
      const next = reconcileAttempts(sys, root, sessionId).attempts + 1;
      const begun = next === grantedAttempt ? beginAttempt(sys, root, phaseId, sessionId, next) : ({ ok: false, problem: `the worker's grants name attempt ${grantedAttempt}'s account, not attempt ${next}'s` } as const);
      if (!begun.ok) {
        if (contextRun !== null) contextRun.retire();
        stop = { code: 'SCOPE_DECISION', detail: `attempt ${next} could not be recorded before its worker started, so no worker was dispatched: ${begun.problem}` };
        break;
      }
      currentAttempt = next;
      brief = { ...brief, records: { ...brief.records, effectsPath: begun.effectsPath } };
      store.writeBrief(sys, root, sessionId, brief);
    }
    let contextRetired: { readonly ok: true } | { readonly ok: false; readonly detail: string } = { ok: true };
    let outcome: WorkerOutcome;
    try {
      outcome = rejoining
        ? resolution.adapter.rejoin(sys, attemptWorker, session, brief)
        : resolution.adapter.start(sys, attemptWorker, brief, briefFile);
    } finally {
      // The file is gone before anything asks what changed, so it is never in the changed paths and never in the candidate.
      if (contextRun !== null) contextRetired = contextRun.retire();
    }
    const described = describeWorkerOutcome(outcome);
    lines.push(`attempt ${attempts + 1}: ${rejoining ? 'rejoined' : 'started'} ${resolution.worker.workerId}; ${described.line}`);
    // A worker is really running. Reported only here, after the start actually happened — a state
    // written before the attempt would claim execution the loop had not yet begun.
    options.onWorkState?.({
      state: 'EXECUTING',
      phaseId,
      sessionId,
      attempt: attempts + 1,
      subjectCommit: verification.observed.head ?? null,
    });

    session = {
      ...session,
      state: rejoining ? 'rejoined' : 'started',
      providerRef: outcome.kind === 'completed' ? outcome.providerRef ?? session.providerRef : session.providerRef,
      exitCode: outcome.kind === 'completed' ? outcome.exitCode : null,
      // RECORDED, NOT LEFT TO BE INFERRED FROM A NULL EXIT CODE. `exitCode: null` already covers a
      // refusal, so on its own it cannot say which of the two this was — and this durable record is
      // the only account a later reader gets of an attempt that was ended rather than finished.
      timedOut: outcome.kind === 'timedOut',
      corrections: attempts,
    };
    store.writeSession(sys, root, session);

    // A CONTEXT FILE THAT COULD NOT BE REMOVED, AND A WORKER THAT WROTE MEMORY OR SKILLS, END THE RUN BEFORE ANY CHECK
    // (PROJECTOS-CONTEXT-MANAGER1A). A leftover file would be a changed path the candidate counts. A direct write to
    // `.projectops/memory` or `.projectops/skills` is refused where the worker's changes are judged, in both the git view (both
    // sides of a rename, every untracked file) and the digest of the two stores taken before and after, which still sees a write
    // when git ignores the store. A worker asks for memory through a `proposals` entry in its findings, and the owner decides.
    const storeVerdict = storeGuardNow();
    if (!contextRetired.ok || !storeVerdict.ok) {
      stop = {
        code: 'SCOPE_DECISION',
        detail: !contextRetired.ok ? `the stored context file could not be removed after the worker returned: ${contextRetired.detail}` : storeVerdict.ok ? '' : storeVerdict.detail,
      };
      store.writeEvidence(sys, root, withStoredContext({ ...collectEvidence(sys, root, { sessionId, brief, checks: [] }), invocationId: invocation.invocationId }, contextRun?.evidence() ?? null));
      break;
    }

    // NEW GIT-IGNORED CONTENT UNDER A GRANT ENDS THE RUN — PROJECTOS-BOOT-CONTINUE1A (ECC SECURITY N7).
    // Ignored files are invisible to the candidate, the reviewer's diff, the clean-tree checks and G4,
    // yet the checks still load them (a `node_modules` stub beside a test shadows the real package).
    // Work no review could see is not work this loop may carry, and it is not the reviewer's to wave
    // through: it is a scope decision, the owner's.
    // FINISH-WRITEPATHS1A (ECC SECURITY M3, M4): the same scan refuses a hook or settings directory or an
    // agent instruction file created beneath a directory grant, and a FILE grant that became a directory.
    const ignoredAfter = gitIgnoredUnder(sys, root, attemptGranted);
    const createdIgnored =
      ignoredAfter === null
        ? null
        : [...ignoredAfter.filter((p) => !ignoredBefore.includes(p)), ...fileGrantsNotFiles(root, argvGrants(attemptWorker.args))];
    if (createdIgnored === null || createdIgnored.length > 0) {
      stop = {
        code: 'SCOPE_DECISION',
        detail:
          createdIgnored === null
            ? 'git could not say what is ignored under the paths this attempt was granted, so work invisible to every review cannot be ruled out'
            : 'the worker created content under its grant that no review can see or no worker may write (git-ignored, a nested ' +
              `repository, a hook or settings directory, an agent instruction file, or a file grant made a directory): ${createdIgnored.join(', ')}`,
      };
      store.writeEvidence(sys, root, withStoredContext({ ...collectEvidence(sys, root, { sessionId, brief, checks: [] }), invocationId: invocation.invocationId }, contextRun?.evidence() ?? null));
      break;
    }

    // A worker that refused produces nothing to verify. Running the phase's validators anyway would
    // burn the full suite to learn what the exit code already said, and a green suite over unchanged
    // code would sit in the evidence beside a failed run looking like reassurance.
    if (described.stop !== null) {
      const refused: LoopStop = described.stop;
      store.writeEvidence(sys, root, withStoredContext({ ...collectEvidence(sys, root, { sessionId, brief, checks: [] }), invocationId: invocation.invocationId }, contextRun?.evidence() ?? null));
      // ROUTED, NOT ENDED. `STOP_ROUTES` says this stop is the gatekeeper's — "a refusal is
      // information about the brief; the brief may be amended but the refusal may not be overruled" —
      // and until now the loop broke here and never asked. Nothing about the refusal is overruled:
      // APPROVED_TO_PROCEED is not applicable to this stop, so the only answers available are an
      // amendment, DO_NOT_PROCEED, or the owner.
      // WHAT IT ACTUALLY LEFT BEHIND, NOT WHAT A REFUSAL USUALLY MEANS. Saying "it recorded no
      // review" and "it attested nothing" without looking was asserting two facts this branch had
      // not checked — in the very place the comment above promises evidence is never manufactured.
      // A worker can attest truthfully and THEN exit non-zero, and that attestation is the reviewer's
      // most consequential input: it is what can turn an amendment into AWAITING_OWNER. Only the
      // checks are genuinely absent here, because this branch demonstrably runs none.
      const refusedFindings = store.readFindings(sys, root, sessionId);
      // The refused attempt is judged on its own account like any other, and recovered once if it left none (Card 28b). An attempt
      // that stated a protected effect, or still has no account, ends here rather than being routed for an amendment that no
      // later dispatch could act on.
      const settledRefusal = settleAttempt();
      if (!settledRefusal.ok) {
        // An attempt with no account keeps the worker's own stop, which is the more exact account of what happened; the gatekeeper
        // is not asked, because no amendment could be acted on while the attempt has no account. A protected effect or a ledger
        // that does not hold together is reported as itself.
        stop =
          settledRefusal.stop.code === 'EFFECTS_NOT_ATTESTED'
            ? { code: refused.code, detail: `${refused.detail}. ${settledRefusal.stop.detail}. The gatekeeper was not consulted: no further attempt can be dispatched while this one has no account` }
            : { ...settledRefusal.stop, detail: `${settledRefusal.stop.detail} (the worker's own outcome: ${described.line})` };
        break;
      }
      const refusedEffects = store.parseEffectsText(settledRefusal.text, brief.records.effectsPath);
      const answered = applyReviewerAnswer(refused, evidenceFor(refused, {
        checks: unavailable(
          refused.code === 'WORKER_TIMED_OUT'
            ? 'the worker was ended for running past its bound, so no checks were run'
            : 'the worker refused, so no checks were run',
        ),
        findings: refusedFindings.ok
          ? { available: true, value: refusedFindings.value }
          : unavailable(refusedFindings.problem),
        effects: refusedEffects.ok
          ? { available: true, value: refusedEffects.value }
          : unavailable(refusedEffects.problem),
      }));
      if (answered === 'continue') continue;
      if (stop === null) stop = refused;
      break;
    }

    // THE VALIDATORS JUDGE FROM THE BASE COMMIT the brief was bound to — and, for a required validator the
    // phase was granted, from the phase's own copy as well, both required to pass (`phaseCopyChecks`).
    // ONE SNAPSHOT OF EACH WORKER RECORD (structured review round 15, SEC-01), TAKEN AS THE WORKER RETURNS (round 20). Read once,
    // hashed into the evidence from these bytes, and parsed from the same bytes, so a record replaced in between cannot make the
    // loop judge (or a LOW-only acceptance evaluate) different facts from those the evidence binds and the closure card later
    // shows. Taken BEFORE the checks, which run with the user's rights: what the worker wrote is what is judged, and a check
    // that rewrites either record ends the run below rather than standing in for the worker.
    // THE ATTEMPT IS JUDGED HERE, ON ITS OWN ACCOUNT, BEFORE ANY CHECK RUNS (owner Card 28a): the judgement and the account's digest
    // are in the ledger before code with the user's rights runs, so a check that rewrites the account is an integrity failure
    // for the runner and the closure gate alike, not a gap between two records.
    const settled = settleAttempt();
    if (!settled.ok) {
      stop = settled.stop;
      store.writeEvidence(sys, root, withStoredContext({ ...collectEvidence(sys, root, { sessionId, brief, checks: [] }), invocationId: invocation.invocationId }, contextRun?.evidence() ?? null));
      break;
    }
    recordSnapshot = {
      findingsText: sys.readText(store.findingsPath(root, sessionId)),
      effectsText: settled.text,
    };
    // THE CANDIDATE AS THE CHECKS START (structured review round 19). With the one named as they finish, it brackets them: a
    // LOW-only acceptance needs the work to be the same at both ends, so content changed while they ran inherits nothing.
    precheckCandidate = computeCandidateIdentity(sys, root);
    checkedWork = null;
    const headBeforeChecks = headNow();
    checks = withPinnedValidators(sys, root, String(brief.repository.head), (pin) => [
      ...runChecks(sys, root, requiredChecks(sys, root, brief, suites.checks, pin)),
      ...runPhaseCopyChecks(sys, root, phaseCopyChecks(sys, root, brief.phase.requiredValidators, writeGrant.paths)),
    ]);
    for (const c of checks) lines.push(`  ${c.passed ? 'PASS' : 'FAIL'} ${c.kind} ${c.id}`);
    // THE CANDIDATE THE CHECKS RAN ON (structured review round 18; contract 3, I6). Named here, as the last check finishes and
    // before the proposal door or any lifecycle record is written. With the one named as the checks started it brackets them.
    checkedCandidate = computeCandidateIdentity(sys, root);
    const headAfterChecks = headNow();
    // CHECK CODE RUNS WITH THE USER'S RIGHTS, SO THE STORES ARE JUDGED AGAIN AFTER IT, against the baseline taken before the first dispatch.
    const storeAfterChecks = storeGuardNow();
    if (!storeAfterChecks.ok) {
      stop = { code: 'SCOPE_DECISION', detail: `${storeAfterChecks.detail} (found after the checks ran)` };
      store.writeEvidence(sys, root, withStoredContext({ ...collectEvidence(sys, root, { sessionId, brief, checks }), invocationId: invocation.invocationId }, contextRun?.evidence() ?? null));
      break;
    }
    // AND THE WORKER'S RECORDS ARE THE WORKER'S (structured review round 20): a check that changed the findings or the effects
    // attestation would otherwise be judged as the worker's account, or stand in for one it never wrote.
    if (sys.readText(store.findingsPath(root, sessionId)) !== recordSnapshot.findingsText || sys.readText(brief.records.effectsPath) !== recordSnapshot.effectsText) {
      stop = { code: 'SCOPE_DECISION', detail: "the worker's findings or effects record changed while the checks ran, so neither can be taken as the worker's own account" };
      store.writeEvidence(sys, root, withStoredContext({ ...collectEvidence(sys, root, { sessionId, brief, records: recordSnapshot, checks }), invocationId: invocation.invocationId }, contextRun?.evidence() ?? null));
      break;
    }
    // THE PROPOSAL DOOR (PROJECTOS-PROPOSAL-DOOR-WIRING1A): the worker's `proposals` entries become pending proposals, here, after the stores were
    // judged twice and before the evidence is written. The caller is the kernel's: this worker, the implementer role, this session. A findings record
    // the loop itself cannot read, a refused worker (ended above) and a dry run (ended before the loop) reach no door.
    const doorFindings = store.readFindings(sys, root, sessionId);
    const door = afterProposalDoor(
      sys,
      root,
      storeGuardFs,
      storeGuardCurrent,
      openProposalDoor(sys, root, { author: resolution.worker.workerId, role: 'implementer', session: sessionId }, doorFindings.ok ? sys.readText(store.findingsPath(root, sessionId)) : null, doorState, proposalBudgetOf(storeGuardFs, root)),
    );
    storeGuardCurrent = door.baseline;
    lines.push(...door.lines);
    options.onWorkState?.({
      state: 'VALIDATING',
      phaseId,
      sessionId,
      attempt: attempts + 1,
      lastCompletedStep: `checks ran for attempt ${attempts + 1}`,
    });

    // RECORDED AS CHECKED ONLY WHEN IT IS ESTABLISHED (contract 3, I2, I5, I6): the candidate could be named at both ends of
    // the checks, it is the same work at both, and HEAD did not move. Otherwise nothing is recorded, and no question of this
    // attempt may report a check as passing.
    // ON THE BRIEF'S HEAD (I6): unchanged across the checks is not enough; a commit made before them is not this brief's work.
    if (precheckCandidate.ok && checkedCandidate.ok && headBeforeChecks !== null && headBeforeChecks === headAfterChecks && headAfterChecks === String(brief.repository.head) && currentAttempt !== null) {
      const before = workOf(precheckCandidate.identity.entries);
      const after = workOf(checkedCandidate.identity.entries);
      if (candidateDigest(before) === candidateDigest(after)) {
        checkedWork = { digest: candidateDigest(after), pathCount: after.length, attempt: currentAttempt, head: headAfterChecks, entries: after };
      }
    }
    const established: { readonly digest: string; readonly pathCount: number; readonly attempt: number } | null = checkedWork;
    evidence = withStoredContext(
      {
        ...collectEvidence(sys, root, { sessionId, brief, checks, records: recordSnapshot }),
        invocationId: invocation.invocationId,
        ...(established === null ? {} : { checkedCandidate: { digest: established.digest, pathCount: established.pathCount, attempt: established.attempt } }),
      },
      contextRun?.evidence() ?? null,
    );
    store.writeEvidence(sys, root, evidence);
    }

    const findings = store.parseFindingsText(recordSnapshot.findingsText, store.findingsPath(root, sessionId));
    if (!findings.ok) {
      const outstanding: LoopStop = { code: 'REVIEW_OUTSTANDING', detail: findings.problem };
      // THE ATTESTATION IS READ EVEN THOUGH THE REVIEW IS NOT. An unreadable findings record used to
      // mean the effects record was never consulted at all, so this branch could send a run onward
      // for correction while an attestation on disk said production had been touched — nobody had
      // looked. The two records are independent; one being corrupt is no reason to withhold the
      // other from the reviewer, and this is the one it must not be denied.
      const outstandingEffects = store.parseEffectsText(recordSnapshot.effectsText, brief.records.effectsPath);
      const answered = applyReviewerAnswer(outstanding, evidenceFor(outstanding, {
        checks: { available: true, value: checks },
        findings: unavailable(findings.problem),
        effects: outstandingEffects.ok
          ? { available: true, value: outstandingEffects.value }
          : unavailable(outstandingEffects.problem),
      }));
      if (answered === 'continue') continue;
      if (stop === null) stop = outstanding;
      break;
    }
    // An attestation that is unreadable or incomplete is NOT an attestation. It is reported as the
    // absence it is, rather than as a protected effect that was never claimed — `PROTECTED_EFFECT`
    // means the run said it did something, and this run said nothing usable.
    const effects = store.parseEffectsText(recordSnapshot.effectsText, brief.records.effectsPath);


    // AN UNREADABLE RECORD IS HANDLED HERE BECAUSE NOTHING BELOW CAN READ IT. An ABSENT one is NOT:
    // it goes on to `decideContinuation`, which raises EFFECTS_NOT_ATTESTED at the point of
    // CERTIFICATION — after failing checks and blocking findings have had their say. Hoisting the
    // absent case to here was a real regression: a run with an unresolved HIGH finding and no
    // attestation stopped on the attestation, so the finding — the more serious fact, and the one
    // with a reviewer who can answer it — was never reported.
    // UNREACHABLE THROUGH `settleAttempt`, which ends the run on an attempt with no usable account. Kept so the narrowing below
    // rests on a check here, not on a promise made elsewhere.
    if (!effects.ok || effects.value === null) {
      stop = { code: 'EFFECTS_NOT_ATTESTED', detail: effects.ok ? `no effects attestation was written to ${brief.records.effectsPath}` : effects.problem };
      break;
    }

    // D11. The implementer's `reviews` list credits only its own self-reviews; an independent review
    // is credited only from the reviewer record `runIndependentReview` returns below.
    const required = brief.phase.requiredReviews;
    let turnFacts = {
      brief,
      checks,
      findings: findings.value.findings,
      effects: effects.value,
      unattestedAttempt: reconcileAttempts(sys, root, sessionId).unattested[0] ?? null,
      reviewsRecorded: creditedReviews(required, findings.value.reviews, null),
      attemptsSpent: attempts,
      // NULL, AND THE COMPILER AGREES. Every outcome that ends an attempt — a refusal, a non-zero
      // exit, a bound that was reached — is handled in the branch above, which always leaves this
      // iteration. TypeScript narrows `described.stop` to `null` here, so writing anything other
      // than null would be describing a case that cannot occur.
      workerRefusal: null,
      // Empty until the gatekeeper accepts a LOW-only residual below (Card 20b).
      acceptedLow: [] as readonly string[],
      // CARD 54. On the interactive route the worker's own LOW findings cost no correction: the independent review runs
      // first, and they are put to the gatekeeper once it has passed. Every other route keeps the old order, because LOW
      // acceptance is withheld there (Card 25) and a deferred finding would have nowhere to go but a stop.
      lowFindings: (options.gatekeeper?.mode === 'interactive' ? 'defer' : 'correct') as 'defer' | 'correct',
    };

    // DECIDE FIRST, PAY SECOND, AND ONLY FOR THE THING ACTUALLY IN THE WAY.
    //
    // The first pass spends nothing: it is judged against the gates this run has ALREADY bought, so
    // a failing check, a blocking finding, a scope question or an unattested effect reaches its own
    // outcome without touching the owner's decision. Only when the answer is that the owner gate is
    // what remains is a receipt validated and spent — and then the decision is taken again, because
    // a gate that has just been paid for is no longer pending. If nothing could be bought, the first
    // decision stands and the run stops on the owner, which is where it already was.
    let decision = decideContinuation({ ...turnFacts, ownerGatesSatisfied: [...paidOwnerGates.keys()] });

    // CARD 20b. A LOW-ONLY RESIDUAL IS PUT TO THE GATEKEEPER BEFORE THE INDEPENDENT REVIEW RUNS, WHICH
    // IS WHERE A CORRECTION EXHAUSTED ON LOW FINDINGS BELONGS: every check passes and the findings left
    // are LOW, so the only question is whether they may be carried as residual. `APPROVED_TO_PROCEED` here
    // means "accept these LOW findings and carry on" and nothing more. It does not discharge the
    // independent review, which runs next (D11), and it does not close the phase: closure stays with the
    // owner, and the accepted findings are listed on the closure card one by one.
    //
    // A MEDIUM OR ABOVE, OR A FAILING CHECK, CAN NEVER REACH THIS BRANCH: `decideContinuation` attaches
    // `acceptableLow` only to a stop that has none of them, and `applicableVerdictsFor` offers the verdict
    // only when it is attached. Any other answer ends the run exactly as it did before.
    // ON THE INTERACTIVE ROUTE ONLY (owner Card 25, 22 Dec 2026: "A: off on paid route"; structured review rounds 11 and 13).
    // On the unattended Host route, asking commits the candidate locally (Unit L), which moves HEAD off the brief's base, and
    // the independent review that must follow a LOW-only acceptance (AC5) refuses a moved HEAD rather than review only part
    // of the work. The owner kept the option off on every automatic, paid route. So outside interactive mode the LOW
    // findings are not attached, the stop stands, and the route's ordinary handling applies.
    // THE GUIDANCE GOES WITH THE ELIGIBILITY (round 12, COR-01): a stop whose LOW findings are not offered no longer says they may be
    // accepted. One place for every reason they are withheld.
    const withholdLow = (reason: LoopStop, why: string, instead: string): LoopStop => {
      const { acceptableLow: notOffered, ...withoutLow } = reason;
      lines.push(`  ${notOffered?.length ?? 0} LOW finding(s) are not offered for acceptance: ${why}`);
      return {
        ...withoutLow,
        detail: withoutLow.detail.replace(
          / Only LOW findings remain\. The gatekeeper may accept them as residual[\s\S]*$/,
          ` Only LOW findings remain. ${instead}`,
        ),
      };
    };
    // ONE PLACE FOR THE LOW-ONLY RESIDUAL, REACHED TWICE (Card 54). Before the review, as it always was: on a route where the
    // worker's LOW findings are still corrected first, a budget exhausted on them is put here. And after the review, on the
    // interactive route, where they were stepped over so the review could run first. `passedReview` is the record of that
    // review, or null before one. The answer tells the loop what to do: 'continue' and 'break' are the loop's own; 'accepted'
    // means the gatekeeper accepted the findings and the decision was taken again; 'none' means there was nothing to settle.
    const settleLowResidual = (passedReview: ReviewerRecord | null): 'continue' | 'break' | 'accepted' | 'none' => {
      const acceptedBefore = turnFacts.acceptedLow.length;
      if (decision.kind === 'stop' && decision.reason.acceptableLow !== undefined && options.gatekeeper?.mode !== 'interactive') {
        decision = {
          ...decision,
          reason: withholdLow(
            decision.reason,
            'the owner allows LOW-only acceptance on the interactive gatekeeper route only (Card 25)',
            'On this gatekeeper route they cannot be accepted as residual: the owner allows that on the interactive route only.',
          ),
        };
      }
      // NOT PAST THE REVIEWER'S OWN MEDIUM (Card 54, RRO-05). A review that passed with CONCERNS may carry MEDIUM findings of
      // its own. Those are not the worker's LOW findings and a LOW-only acceptance says nothing about them, so with any standing
      // the option is withheld and the run stops where it is, for the gatekeeper and the owner to see both.
      const reviewerMedium = passedReview === null ? [] : passedReview.findings.filter((f) => f.severity !== 'LOW').map((f) => f.id);
      if (decision.kind === 'stop' && decision.reason.acceptableLow !== undefined && reviewerMedium.length > 0) {
        decision = {
          ...decision,
          reason: withholdLow(
            decision.reason,
            `the independent review passed with findings of its own above LOW (${reviewerMedium.slice(0, 5).join(', ')})`,
            'They cannot be accepted as residual while the independent review has findings of its own above LOW.',
          ),
        };
      }
      // THE CANDIDATE IS ESTABLISHED BEFORE THE OPTION IS OFFERED (structured review round 21, AC4-01). The work must be the same as
      // the checks started, as they finished, and now, before the question is put: otherwise the LOW findings are not offered at
      // all. The loop's own records (under .projectops/, and the governed plan and current-state files) are the only difference
      // allowed, because the lifecycle writes them on purpose. The checks after the answer below still stand.
      const workOf = (c: CandidateIdentity): string => JSON.stringify(c.entries.filter((entry) => !lifecyclePaths.has(entry.path)));
      if (decision.kind === 'stop' && decision.reason.acceptableLow !== undefined) {
        const offeredOn = computeCandidateIdentity(sys, root);
        if (!precheckCandidate.ok || !checkedCandidate.ok || !offeredOn.ok || workOf(precheckCandidate.identity) !== workOf(checkedCandidate.identity) || workOf(checkedCandidate.identity) !== workOf(offeredOn.identity)) {
          decision = {
            ...decision,
            reason: withholdLow(
              decision.reason,
              'the candidate changed while its checks ran or after them, or could not be named around them',
              'They cannot be accepted as residual: the candidate is not the one the checks ran on.',
            ),
          };
        }
      }
      if (decision.kind === 'stop' && decision.reason.code === 'CORRECTION_EXHAUSTED' && decision.reason.acceptableLow !== undefined) {
        const lowStop = decision.reason;
        const answered = applyReviewerAnswer(
          lowStop,
          evidenceFor(lowStop, {
            checks: { available: true, value: checks },
            findings: { available: true, value: { reviews: turnFacts.reviewsRecorded, findings: turnFacts.findings } },
            effects: { available: true, value: effects.value },
            // After the review (Card 54) the gatekeeper is shown that it ran and what it said; before it, there is none to show.
            ...(passedReview === null ? {} : { independentReview: { available: true as const, value: reviewerSummary(passedReview) } }),
          }),
        );
        if (answered === 'continue') return 'continue';
        if (answered === 'break') return 'break';
        // THE ACCEPTANCE IS FOR THE CANDIDATE THAT WAS SHOWN (structured review round 10, COR-01). The interactive wait can be
        // long; a candidate that changed meanwhile, or can no longer be named, is not the one whose checks passed and whose
        // findings were LOW, so the acceptance does not carry to it and the run stops where it was.
        const afterWait = computeCandidateIdentity(sys, root);
        // Assigned inside `candidateEvidence`, a closure, so the compiler cannot see it here; widened explicitly.
        const shownCandidate = reviewedCandidate as CandidateIdentity | null;
        if (!afterWait.ok || shownCandidate === null || afterWait.identity.digest !== shownCandidate.digest) {
          lines.push('  the candidate changed, or could not be named, while the gatekeeper was asked; the LOW-only acceptance does not apply to it');
          stop = lowStop;
          return 'break';
        }
        // AND THE CANDIDATE SHOWN IS THE ONE THE CHECKS RAN ON (structured review round 18): its work, every path but the loop's
        // own lifecycle records, is the work named as the checks finished. Otherwise the passing results belong to other bytes.
        if (!precheckCandidate.ok || !checkedCandidate.ok || workOf(precheckCandidate.identity) !== workOf(checkedCandidate.identity) || workOf(checkedCandidate.identity) !== workOf(shownCandidate)) {
          lines.push('  the candidate changed while its checks ran or after them, or could not be named around them; the LOW-only acceptance does not apply to it');
          stop = lowStop;
          return 'break';
        }
        const acceptedIds = lowStop.acceptableLow?.map((f) => f.id) ?? [];
        turnFacts = { ...turnFacts, acceptedLow: acceptedIds };
        lines.push(
          `  gatekeeper accepted ${acceptedIds.length} LOW finding(s) as residual, each listed on the closure card: ${acceptedIds.join(', ')}`,
        );
        decision = decideContinuation({ ...turnFacts, ownerGatesSatisfied: [...paidOwnerGates.keys()] });
      }
      return turnFacts.acceptedLow.length > acceptedBefore ? 'accepted' : 'none';
    };
    {
      const low = settleLowResidual(null);
      if (low === 'continue') continue;
      if (low === 'break') break;
    }

    // D11: THE REVIEWER IS ASKED ONLY WHEN THE WORK IS OTHERWISE SOUND. `decideContinuation` raises
    // REVIEW_OUTSTANDING only after refusals, protected effects, blocking findings, failing checks and
    // the attestation have had their say, so the reviewer is never paid to look at broken work. Its
    // record exists before the gatekeeper is asked, because the gatekeeper is asked further down.
    reviewSeal = null;
    let reviewerRecord: ReviewerRecord | null = null;
    let reviewerRecordSha256: string | null = null;
    let reviewerProblems: readonly string[] = [];
    const outstandingIndependent = independentReviews(required).filter((r) => !turnFacts.reviewsRecorded.includes(r));
    // THE GATEKEEPER'S DECIDER, from the COMMITTED config (contract 10A, O4, R10). The working copy is not trusted for it: a disagreement
    // leaves the decider unknown, and the run says so.
    const gatekeeper = committedGatekeeperDecider(sys, root);
    if (gatekeeper.note !== null) lines.push(`  ${gatekeeper.note}`);
    // NO INDEPENDENT REVIEWER IS STARTED UNDER A STOP: it is a worker dispatch like any other.
    const haltedReviewer = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);
    if (haltedReviewer !== null) return haltMidRun(haltedReviewer, attempts);
    if (decision.kind === 'stop' && decision.reason.code === 'REVIEW_OUTSTANDING' && outstandingIndependent.length > 0) {
      const dispatchReview = (expectedCandidateDigest?: string, expectedAssignedDigest?: string) =>
        runIndependentReview(sys, root, {
          sessionId,
          brief,
          implementer: resolution.worker,
          reviewer: resolveReviewer(context, options.adapters ?? BUILT_IN_ADAPTERS),
          outstanding: outstandingIndependent,
          now: sys.now(),
          earlierFindings: earlierReviewFindings,
          ...(earlierFromSections ? { earlierFromSections: true } : {}),
          // A review-only pass is of the candidate the recorded checks passed for, and has every earlier finding answered.
          ...(reviewOnlyOn !== null ? { heldToCandidateDigest: reviewOnlyOn.reviewedCandidateDigest, dispositionsRequired: true } : {}),
          // And its completed sections are kept, outside the checkout, for a later pass of the same candidate (contract 4).
          ...(reviewOnlyOn !== null && keptSectionsDir !== null ? { keptSections: { dir: keptSectionsDir } } : {}),
          // A sectioned review is several dispatches; each one, and each repeat, is held to the platform stop (Card 69).
          haltCheck: () => platformStopRefusal(sys, stopDir, STOP_AFTER_WORK),
          ...(expectedCandidateDigest !== undefined ? { expectedCandidateDigest } : {}),
          ...(expectedAssignedDigest !== undefined ? { expectedAssignedDigest } : {}),
          // The ordered seats (contract 10A): one seat today, exactly as above; a declared list is checked and walked in order.
          reviewerSeats: resolveReviewerSeats(context, options.adapters ?? BUILT_IN_ADAPTERS),
          seatStateDir: keptSectionsState,
          gatekeeperDecidedBy: gatekeeper.decidedBy,
          ...(earlierRecordSha256 !== null ? { vouchedDigests: [earlierRecordSha256], earlierRecordSha256 } : {}),
          // DELTA MODE (contract 11, B and C): see `deltaOptions`.
          ...deltaOptions(),
        });
      let reviewed = dispatchReview();
      // AFTER EVERY DISPATCH, the repeat as well as the first (structured review, round 3): what a sectioned review logged is
      // kept, and a platform stop met inside it halts the run as a stop does anywhere else.
      if (reviewed.log !== undefined) lines.push(...reviewed.log);
      if (!reviewed.ok && reviewed.halted !== undefined) return haltMidRun(reviewed.halted, attempts);
      // ONE MORE, AND ONLY WHEN THE REVIEWER GAVE NO ANSWER (Cards 54 and 55). `retryable` is set by `runIndependentReview` only
      // when the reviewer's output carries no answer to its dispatch at all (it ran out of time, or finished without a verdict
      // line). Any answer is final, so an objection is never asked again. The second dispatch is a fresh reviewer with a fresh
      // nonce, held to the first dispatch's candidate digest (a changed candidate is refused, not reviewed); it costs no
      // correction, and whatever it returns stands: there is no third. Both attempts are in the run log. A usage limit on this second
      // dispatch never moves the review to another seat: the seat loop moves only on the first dispatch of a candidate (contract 10A, R3).
      if (!reviewed.ok && reviewed.retryable === true && reviewed.candidateDigest !== undefined) {
        for (const p of reviewed.problems) lines.push(`  independent review not obtained (first attempt): ${p}`);
        const haltedRetry = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);
        if (haltedRetry !== null) return haltMidRun(haltedRetry, attempts);
        lines.push('  asking for the independent review once more, of the same candidate; no correction is spent');
        reviewed = dispatchReview(reviewed.candidateDigest, reviewed.assignedDigest);
        if (reviewed.log !== undefined) lines.push(...reviewed.log);
        if (!reviewed.ok && reviewed.halted !== undefined) return haltMidRun(reviewed.halted, attempts);
      }
      if (reviewed.ok) {
        reviewerRecord = reviewed.record;
        reviewerRecordSha256 = reviewed.recordSha256;
        // The runner's own record now names the reviewer record's digest; closure believes the reviewer
        // record only while it still hashes to this (D11-C1).
        // The accepted LOW residual, if the gatekeeper accepted one, is recorded beside the review it preceded, so
        // closure can list each finding on the owner's card. Closure reads it back against the bound findings record.
        store.writeEvidence(sys, root, {
          ...evidence,
          reviewerSha256: reviewed.recordSha256,
          ...(turnFacts.acceptedLow.length > 0 ? { acceptedLowFindings: turnFacts.acceptedLow } : {}),
        });
        lines.push(`  independent review by ${reviewed.record.reviewerWorkerId}: ${reviewed.record.verdict}`);
        if (reviewed.record.reviewerProvider !== undefined) {
          lines.push(
            `  reviewer seat: ${reviewed.record.reviewerWorkerId} (${reviewed.record.reviewerKind}, provider ${reviewed.record.reviewerProvider ?? 'unknown'}); ` +
              `gatekeeper provider overlap: ${String(reviewed.record.gatekeeperProviderOverlap ?? 'unknown')}`,
          );
        }
        turnFacts = { ...turnFacts, reviewsRecorded: creditedReviews(required, findings.value.reviews, reviewerRecord) };
        decision = decideContinuation({ ...turnFacts, ownerGatesSatisfied: [...paidOwnerGates.keys()] });
        // A REJECTION STAYS REVIEW_OUTSTANDING, whose route offers no "proceed" (ECC SECURITY H1).
        if (!reviewPassed(reviewed.record) && decision.kind === 'stop' && decision.reason.code === 'REVIEW_OUTSTANDING') {
          decision = { kind: 'stop', reason: { code: 'REVIEW_OUTSTANDING', detail: `${decision.reason.detail}. ${reviewerObjection(reviewed.record)}` } };
          // THE IMPLEMENTER CORRECTS A REJECTION, then it is reviewed again. Owner, 2026-10-30, verbatim:
          // "Claude fixes, re-review (Recommended)". Inside the objective's existing budget, and with
          // exactly the phase's approved write grant re-issued for the ONE next dispatch — the grant the
          // implementer already held, never a gatekeeper-directed correction's. The review credits
          // nothing until a fresh one passes; once the budget is spent this stop stands as before.
          // (A review-only pass corrects nothing: the rejection stands and goes to the gatekeeper as it is.)
          if (attempts < MAX_CORRECTION_ATTEMPTS && writeGrant.grants.length > 0 && reviewOnly === null) {
            const correctionPreflight = runDoctor(sys, root, { checkCommands: suites.checks.map((c) => c.command) });
            if (!correctionPreflight.safeToActAutonomously) {
              lines.push(...doctorRefusalLines(correctionPreflight, 'autonomous-execution'));
              stop = { code: 'DOCTOR_PREFLIGHT_FAILED', detail: 'the machine became unfit for autonomous work mid-run' };
              break;
            }
            attempts += 1;
            // Through the per-attempt slot, which the next dispatch consumes and clears: the first
            // dispatch's spent-flag (BC-8n) is untouched, and nothing outlives this one dispatch.
            correctionGrants = writeGrant.grants;
            // The rejected record is overwritten by the next review; its digest and findings stay in the log
            // (ECC SECURITY recheck: a final APPROVE must not erase that earlier rounds rejected).
            const rejected = reviewed.record.findings.map((f) => `${f.severity} ${f.id}`).join(', ');
            // A SECTIONED REVIEW ANSWERED EVERY EARLIER FINDING IN SUBSTANCE, or it would not have a record (Card 69): each is
            // resolved, superseded, or carried by one of this review's own findings. So the next review is asked about THIS
            // review's findings only; the list does not grow by repetition from one rejected round to the next.
            if (reviewed.record.sections !== undefined) earlierReviewFindings.length = 0;
            earlierFromSections = reviewed.record.sections !== undefined;
            earlierReviewFindings.push(...reviewed.record.findings);
            earlierRecordSha256 = reviewed.recordSha256;
            earlierComplete = reviewed.anchor;
            // A record this run wrote states its plan, so it is never a historical one (CARD 101, C11D-01).
            earlierHistorical = false;
            lines.push(
              `  rejected review ${reviewed.recordSha256}: ${reviewed.record.verdict}${rejected === '' ? '' : ` (${rejected})`}`,
              `  correcting after the independent review rejected the work (correction ${attempts} of ${MAX_CORRECTION_ATTEMPTS}); ` +
                `re-granted the approved write paths: ${declaredWritePaths.entries.join(', ')}`,
            );
            continue;
          }
        }
      } else {
        reviewerProblems = reviewed.problems;
        for (const p of reviewed.problems) lines.push(`  independent review not obtained: ${p}`);
        decision = {
          kind: 'stop',
          reason: { code: 'REVIEW_OUTSTANDING', detail: `${decision.reason.detail}. ${reviewed.problems.join('; ')}` },
        };
      }
    }
    // CARD 54. THE REVIEW HAS RUN AND PASSED; NOW THE LOW FINDINGS IT WAS ALLOWED TO GO AHEAD OF. Only a record that passed
    // reaches here with them still open (a rejection is corrected or stands above), and `decideContinuation` offers them only
    // when no independent review is outstanding. An acceptance is written beside the review, as it is when it comes first.
    if (reviewerRecord !== null && reviewerRecordSha256 !== null && reviewPassed(reviewerRecord)) {
      const low = settleLowResidual(reviewerRecord);
      if (low === 'continue') continue;
      if (low === 'break') break;
      if (low === 'accepted') {
        store.writeEvidence(sys, root, {
          ...evidence,
          reviewerSha256: reviewerRecordSha256,
          ...(turnFacts.acceptedLow.length > 0 ? { acceptedLowFindings: turnFacts.acceptedLow } : {}),
        });
      }
    }
    // (A review-only pass spends no owner receipt: it ends at the gatekeeper's answer and continues nothing.)
    if (reviewOnly === null && decision.kind === 'stop' && decision.reason.code === 'OWNER_GATE' && payForPendingOwnerGates()) {
      decision = decideContinuation({ ...turnFacts, ownerGatesSatisfied: [...paidOwnerGates.keys()] });
    }
    creditedAtLastDecision = turnFacts.reviewsRecorded;


    if (decision.kind === 'stop') {
      // THE ONE STOP THE LOOP ANSWERS ITSELF. Raised here, at certification, once everything more
      // serious has been ruled out — which is exactly where `decideContinuation` puts it. Whether a
      // named local file exists is a fact the loop has already read, not a judgement, so it re-asks
      // the worker for free and, failing that, ends on the owner. It never reaches a reviewer: two
      // overnight runs paid ~$0.23 each for a strong-tier model to reply, in prose, that the file
      // was missing — 63% of that night's spend on the one question with a mechanical answer.
      if (decision.reason.code === 'EFFECTS_NOT_ATTESTED') {
        // Every attempt was judged and recovered, if it could be, before its checks ran (Card 28), so nothing is left to ask for.
        stop ??= { code: 'EFFECTS_NOT_ATTESTED', detail: decision.reason.detail };
        break;
      }
      // THE RELAY REMOVAL, at the one place the loop used to end. A reviewer that requires an
      // amendment sends the phase back through the SAME bounded correction budget as an ordinary
      // failing check - it does not get its own, and it cannot reset the one that exists.
      // D11: THE BYTES SEALED FOR THE GATEKEEPER MUST BE THE BYTES REVIEWED. Checked here, immediately
      // before `evidenceFor` seals the candidate, so a change after the review is caught (ECC CODE M1).
      // A review-only pass also holds HEAD to the brief's base here: it has no dispatch of its own that would have noticed.
      const sealedEntries = reviewerRecord === null ? null : sealedReviewedEntries(sys, root, reviewerRecord);
      reviewSeal = reviewerRecord === null || sealedEntries === null ? null : { reviewedCandidateDigest: reviewerRecord.candidateDigest, remainingDigest: candidateDigest(workOf(sealedEntries)) };
      if (reviewerRecord !== null && (sealedEntries === null || (reviewOnly !== null && verifyExecutionContext(sys, root, context).observed.head !== brief.repository.head))) {
        reviewSeal = null;
        reviewerProblems = ['the candidate changed after the independent review, so the review does not cover what would be sealed'];
        reviewerRecord = null;
        creditedAtLastDecision = creditedReviews(required, findings.value.reviews, null);
        decision = { kind: 'stop', reason: { code: 'REVIEW_OUTSTANDING', detail: reviewerProblems[0] as string } };
      }
      const answered = applyReviewerAnswer(decision.reason, evidenceFor(decision.reason, {
        checks: { available: true, value: checks },
        // What the decision was taken on: credited reviews and the reviewer's findings, not the
        // implementer's own list.
        findings: { available: true, value: { reviews: turnFacts.reviewsRecorded, findings: turnFacts.findings, acceptedLow: turnFacts.acceptedLow } },
        effects: { available: true, value: effects.value },
        independentReview: reviewerRecord !== null
          ? { available: true, value: reviewerSummary(reviewerRecord) }
          : unavailable(reviewerProblems.length > 0 ? reviewerProblems.join('; ') : 'no independent review was run for this stop'),
      }));
      if (answered === 'continue') continue;
      // THE ONE PLACE AN APPROVED SUCCESS STOP BECOMES AN ACT.
      //
      // Reached only when the reviewer answered `APPROVED_TO_PROCEED` to `CONTINUATION_READY` — a stop
      // that is raised only after every required check passed, every required review was recorded, no
      // protected effect was attested and the phase reserved no part of the continuation to the owner.
      // Every other stop and every other verdict leaves this untouched.
      //
      // AND IT AUTHORISES NOTHING BY ARRIVING HERE. `runTechnicalContinuation` re-derives the world,
      // re-checks the whole conjunction — delegation, allowedActions, closed vocabulary, project,
      // phase, HEAD, branch, remote, owner-only floor — and re-derives the candidate again after
      // fetching. This code cannot make any of that pass; it can only ask.
      // A REVIEW-ONLY PASS CONTINUES NOTHING, even when the gatekeeper approves: no commit, no push, no closure step follows
      // from it. The stop stands, and the owner carries on from the recorded review and decision.
      if (answered === 'proceed' && reviewOnly !== null) {
        lines.push('  review only: the gatekeeper approved; this run continues nothing, and the owner carries on from here');
        stop = decision.reason;
      } else if (answered === 'proceed' && decision.reason.code === 'CONTINUATION_READY') {
        const continued = runContinuation();
        // A CONTINUATION THAT DID NOT HAPPEN LEAVES THE RUN STOPPED, not finished. Without this the
        // run ended with no stop, and the durable work state said COMPLETE for a phase whose commit
        // was refused. The stop is the SAME one the reviewer answered — the continuation is still
        // outstanding, which is precisely what `CONTINUATION_READY` means — carrying the refusal so
        // the record says why rather than merely that.
        if (continued.kind !== 'APPLIED') {
          stop = { code: 'CONTINUATION_READY', detail: continued.detail };
        }
      }
      break;
    }
    if (decision.kind === 'proceed') {
      lines.push(decision.detail);
      break;
    }
    // CONSULT FIRST WHEN THE WORKER COULD NOT HAVE FIXED IT.
    //
    // An ordinary retry re-runs the worker with exactly the authority it already had. That is the
    // right thing when the worker CAN act on the failure - a review finding it can resolve, a record
    // it owns. It is useless when a mandatory CHECK is failing on a file the worker holds no grant
    // over: the first live Criterion 10 chain spent all three attempts, and roughly ninety minutes
    // of validators, re-running a worker that could not change the failing target, and only then
    // asked the reviewer. Three identical powerless attempts are not a correction budget being
    // spent; they are a correction budget being wasted before it is available.
    //
    // NOTHING IS WIDENED HERE. No extra attempt, no extra authority, no reset budget, no new stop
    // vocabulary. The stop is the one `CORRECTION_EXHAUSTED` already means - "another identical
    // attempt cannot change this, so it needs a different instruction".
    //
    // WHEN IT FIRES (Card 20a/C). Only when the NEXT retry would really have no write authority: the
    // phase approves no write grant for the implementer at all. With the approved grant re-issued to ordinary
    // retries, a failing check is ordinary work the worker can act on (the grant covers its own files), so
    // it is retried, not consulted. Whether the failing check reads a file the approved grant does not
    // cover cannot be known generically (a check does not declare its target), so a phase WITH a grant is
    // not treated as powerless here; that residual is stated in the delta spec rather than guessed at.
    //
    // The reviewer's answer still runs through the same routing table, the same bindings and the same
    // bounded authorisation.
    const failing = checks.filter((c) => !c.passed);
    if (failing.length > 0 && writeGrant.grants.length === 0 && options.gatekeeper !== undefined) {
      const exhausted: LoopStop = {
        code: 'CORRECTION_EXHAUSTED',
        detail:
          `${failing.length} required check(s) failing: ${failing.map((c) => c.id).join(', ')} — this phase approves ` +
          'no write path for the implementer: a retry may write only its own session records, and holds no grant over the ' +
          'repository files these checks were presumably failing on (a check does not declare what it reads), so a further ' +
          `identical attempt is not expected to change the result. ${decision.detail}`,
      };
      const answered = applyReviewerAnswer(exhausted, evidenceFor(exhausted, {
        checks: { available: true, value: checks },
        findings: { available: true, value: findings.value },
        effects: { available: true, value: effects.value },
      }));
      if (answered === 'continue') continue;
      // A verdict here can only be a refusal: this stop carries no acceptable LOW, so `APPROVED_TO_PROCEED` is
      // never offered for it. Should an approval ever arrive anyway, it must end the run, not fall through to a retry.
      if (answered === 'proceed') {
        stop = exhausted;
        break;
      }
      if (answered === 'break') break;
    }
    // THE ORDINARY CORRECTION RETRY. The next dispatch re-issues the approved write grant (Card 20a); see the
    // composition above for why that is inside BC-8n.
    approvedGrantOnRetry = true;
    attempts = decision.attempt;
    // MANDATORY DOCTOR PREFLIGHT — the correction retry is a worker dispatch too.
    //
    // The same reasoning the paid call and the continuation already use: a preflight is a statement
    // about NOW, and the minutes a worker takes are long enough for a disk to fill or a git binary
    // to go. Re-asked here because a correction loops back to `adapter.start`, which is a dispatch
    // in every sense that matters — it was the one path the opening preflight was silently covering
    // for the whole run. Review caught the inconsistency with this file's own stated rationale.
    const retryPreflight = runDoctor(sys, root, { checkCommands: suites.checks.map((c) => c.command) });
    if (!retryPreflight.safeToActAutonomously) {
      lines.push(...doctorRefusalLines(retryPreflight, 'autonomous-execution'));
      stop = { code: 'DOCTOR_PREFLIGHT_FAILED', detail: 'the machine became unfit for autonomous work mid-run' };
      break;
    }
    lines.push(`  correcting (attempt ${attempts} of ${MAX_CORRECTION_ATTEMPTS}): ${decision.detail}`);
  }

  // D11 AT COMPLETION. Whatever a verdict cleared on the way, a run never ends COMPLETE while an
  // independent review is outstanding or none is declared — a gatekeeper approving past a decoy HIGH
  // finding must not carry the phase to awaiting_closure without the review (ECC SECURITY H1).
  const unreviewed = outstandingReviews(brief, creditedAtLastDecision);
  if (stop === null && (unreviewed.length > 0 || independentReviews(brief.phase.requiredReviews).length === 0)) {
    stop = {
      code: 'REVIEW_OUTSTANDING',
      detail: `the run would have completed with ${unreviewed.length > 0 ? `${unreviewed.join(', ')} outstanding` : 'no independent review declared'}; D11 refuses completion without one`,
    };
  }
  if (stop !== null) lines.push(...loopStopLines(stop));
  lines.push(`Evidence: ${store.evidencePath(root, sessionId)}`);
  // THE LAST CHECK. A stop engaged while this run was finishing turns its answer into a refusal: the work
  // it already did is reported above as it happened, and nothing further follows from it.
  const haltedAtEnd = platformStopRefusal(sys, stopDir, STOP_AFTER_WORK);
  if (haltedAtEnd !== null) {
    return haltMidRun(
      [
        'the emergency stop was engaged while this run was in progress; the run ended here and no further commit,',
        'push, review or continuation follows from it. Anything the lines above report as already committed or',
        'pushed happened before the stop and is not reversed.',
        ...haltedAtEnd,
      ],
      attempts,
    );
  }
  // WHERE THE RUN ACTUALLY ENDED. A standing stop is BLOCKED; no stop is this phase's work
  // COMPLETE. Neither creates the next phase and neither authorises anything — `selectNextPhase`
  // still decides what is eligible, and B6 still owns whatever may follow an approval.
  options.onWorkState?.({
    state: stop === null ? 'COMPLETE' : 'BLOCKED',
    phaseId,
    sessionId,
    attempt: attempts,
    subjectCommit: verification.observed.head ?? null,
    lastStopCode: stop === null ? null : stop.code,
    lastStopDetail: stop === null ? null : stop.detail,
    ownerRequired: stop !== null,
  });

  return { ok: true, lines, phaseId, sessionId, stop, attempts, degraded: degradedOutcome };
}
