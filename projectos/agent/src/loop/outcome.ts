/**
 * What the loop does next: correct and carry on, or stop and say whose decision it is.
 *
 * THE WHOLE PHASE TURNS ON THIS ASYMMETRY. An ordinary defect — a failing validator, a failing test,
 * a LOW or MEDIUM review finding — is work, and stopping for it would make the loop pointless. A
 * CRITICAL or HIGH finding, a protected effect, an owner gate or a scope question is a DECISION, and
 * correcting it automatically would make the loop dangerous. So the classification here is the
 * safety property, and it fails towards stopping: anything it cannot classify stops.
 *
 * BOUNDED CORRECTION. Retrying forever is how an autonomous loop turns a defect into an outage. The
 * attempt bound is small and, when it is exhausted, the loop stops and says the defect resisted
 * correction rather than reporting that it is still working on it.
 *
 * Created in PROJECTOS-RECOVERY-AUTONOMOUS-LOOP1A.
 */
// The closed set of things the loop would actually DO next. Imported rather than restated so that
// "which declared gates are pending" and "which actions ProjectOS can perform" cannot drift apart.
import { TECHNICAL_ACTIONS } from '@projectos/core';
import type { CheckResult } from './verification.js';
import type { WorkerBrief } from './brief.js';
import { independentReviews } from './reviewRoles.js';

/** Correction attempts on the same phase before the loop hands it back. */
export const MAX_CORRECTION_ATTEMPTS = 3;

export type LoopStopCode =
  | 'UNRESOLVED_CRITICAL_OR_HIGH'
  | 'PROTECTED_EFFECT'
  | 'EFFECTS_NOT_ATTESTED'
  | 'OWNER_GATE'
  | 'SCOPE_DECISION'
  | 'CORRECTION_EXHAUSTED'
  | 'WORKER_REFUSED'
  /**
   * The attempt ran past its bound and was ended before it finished.
   *
   * SEPARATE FROM `WORKER_REFUSED` BECAUSE IT MEANS SOMETHING ELSE. A refusal is the worker's
   * statement about the task; a timeout is ProjectOS's statement about the run. Collapsing them
   * would put words in the worker's mouth it never said, and would hide the one fact that matters
   * here: whatever is on disk is a partial account of work that never reached its own conclusion.
   */
  | 'WORKER_TIMED_OUT'
  /**
   * The machine stopped being fit for autonomous work part-way through a run.
   *
   * A STATEMENT ABOUT THE MACHINE, NOT THE WORK. Every other stop here describes something about
   * the task, the worker or the evidence. This one says the run was ended because the environment
   * it depends on changed underneath it — git went, the checks' runtime went — and continuing would
   * produce findings about the code that are really findings about the machine. That mistake has
   * been made in this project before, and cost a day.
   *
   * IT IS NOT REVIEWER-ANSWERABLE, deliberately. A reviewer cannot make a disk writable or a
   * binary present, so there is nothing to ask: the stop stands and the run ends. Doctor withholds;
   * it never asks permission to proceed anyway.
   */
  | 'DOCTOR_PREFLIGHT_FAILED'
  | 'REVIEW_OUTSTANDING'
  /**
   * The work is FINISHED AND SOUND, and what happens to it next is the reviewer's to say.
   *
   * THE ONE SUCCESS STOP, AND THE LOOP HAD NONE. Every other stop in this union is a failure: a
   * refusal, a timeout, a failing check, a missing review, an unattested effect, a protected effect,
   * an owner gate. So a run whose checks all passed and whose reviews were all recorded had exactly
   * one way to end — `proceed`, which asks nobody anything — and the technical continuation built in
   * this phase could never receive a decision, because the loop had no word for the question
   * "the work is complete; may the continuation happen?".
   *
   * IT IS NOT `OWNER_GATE`, and the distinction is the whole reason this exists. `OWNER_GATE` means
   * a person must do something. This means the work is ready and a REVIEWER must judge it. Conflating
   * them would either send every completed phase to the owner forever, or hand the reviewer a stop
   * that also carries protected effects — and the second is how a protected action acquires a
   * gatekeeper-answerable route.
   *
   * WHAT IT DOES NOT AUTHORISE. Reaching it authorises nothing at all. It is a question, and the
   * answer still goes through `checkGatekeeperDecision`, the technical delegation, the closed action
   * vocabulary, the owner-only floor and the candidate binding — every one of which can refuse.
   *
   * Added in PROJECTOS-AUTOMATIC-TECHNICAL-CONTINUATION1A under the owner's explicit
   * "APPROVE B6 SUCCESSFUL-WORK GATEKEEPER STOP".
   */
  | 'CONTINUATION_READY';

export interface LoopStop {
  readonly code: LoopStopCode;
  readonly detail: string;
  /**
   * Set ONLY on a `CORRECTION_EXHAUSTED` stop whose sole remainder is unresolved LOW findings while
   * every required check passes (owner Card 20b). It is what makes `APPROVED_TO_PROCEED` applicable to
   * that stop: `applyVerdictToStop` refuses the verdict when this is absent, so a text-only exhausted
   * stop (a failing check, a MEDIUM, the consult-first shortcut) can never be approved past.
   */
  readonly acceptableLow?: readonly ReviewFinding[];
}

export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export interface ReviewFinding {
  readonly id: string;
  readonly severity: Severity;
  readonly category: string;
  readonly summary: string;
  readonly resolved: boolean;
}

/**
 * Effects that end unattended execution, named exactly as the closure gate already names them so the
 * loop and the gate cannot disagree about what a protected effect is.
 *
 * EVERY FIELD IS REQUIRED, and required to be a boolean. An optional field lets `{}` certify a run
 * that attested to nothing, which is the same fail-open the absent-record rule already closes,
 * wearing a different hat: the answer "I did not say" would be read as "no". A worker must state a
 * position on each effect, and stating none is not one.
 *
 * This is an ATTESTATION under the project's existing manual-governance model — `tamperProof: false`
 * throughout. Anything that can write this file can write `false` into it. The backstop is the owner
 * commit/push gate, where the claim is a visible diff; nothing here is cryptographic and nothing
 * here should be described as tamper-proof.
 */
export interface EffectsRecord {
  readonly productionTouched: boolean;
  readonly deploymentOccurred: boolean;
  readonly databaseMutationOccurred: boolean;
  readonly externalSendOccurred: boolean;
  readonly paymentOccurred: boolean;
  readonly rawSecretStored: boolean;
}

/** The fields an attestation must carry. Exported so the reader and the judge cannot drift apart. */
export const PROTECTED_EFFECT_FIELDS: readonly (keyof EffectsRecord)[] = [
  'productionTouched',
  'deploymentOccurred',
  'databaseMutationOccurred',
  'externalSendOccurred',
  'paymentOccurred',
  'rawSecretStored',
];

export type ContinuationDecision =
  | { readonly kind: 'retry'; readonly attempt: number; readonly detail: string }
  | { readonly kind: 'stop'; readonly reason: LoopStop }
  | { readonly kind: 'proceed'; readonly detail: string };

/** The severities the loop may never carry past, whether or not the checks pass. */
export function blockingFindings(findings: readonly ReviewFinding[]): readonly ReviewFinding[] {
  return findings.filter((f) => !f.resolved && (f.severity === 'CRITICAL' || f.severity === 'HIGH'));
}

/**
 * The severities that are WORK: an unresolved LOW or MEDIUM goes back to the worker like a failing
 * test does.
 *
 * Carrying them to the owner gate untouched was the quieter half of the same mistake as never
 * retrying a failing check: the loop exists to correct ordinary defects, and a MEDIUM finding
 * nobody acted on is an ordinary defect that reached the owner wearing "reviewed" as a label.
 */
export function correctableFindings(findings: readonly ReviewFinding[]): readonly ReviewFinding[] {
  return findings.filter((f) => !f.resolved && (f.severity === 'MEDIUM' || f.severity === 'LOW'));
}

/** Protected effects the run attested to, by name. Empty means it attested `false` to every one. */
export function protectedEffects(effects: EffectsRecord | null): readonly string[] {
  if (effects === null) return [];
  return PROTECTED_EFFECT_FIELDS.filter((f) => effects[f] === true);
}

/**
 * Why this is not a usable attestation, or empty when it is.
 *
 * Kept beside the judge rather than in the reader so both use one rule: a field that is absent, or
 * present as a string, a number or null, is not an answer. `"false"` is a particularly nasty case —
 * it LOOKS like a denial and is truthy in JavaScript.
 */
export function attestationProblems(value: unknown): readonly string[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return ['the effects attestation is not an object'];
  }
  const rec = value as Record<string, unknown>;
  const problems: string[] = [];
  for (const field of PROTECTED_EFFECT_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(rec, field)) {
      problems.push(`the effects attestation does not state ${field}`);
    } else if (typeof rec[field] !== 'boolean') {
      problems.push(`the effects attestation states ${field} as ${JSON.stringify(rec[field])}, which is not a boolean`);
    }
  }
  return problems;
}

/** Reviews the plan requires that this run has no finding record for at all. */
export function outstandingReviews(
  brief: WorkerBrief,
  reviewsRecorded: readonly string[],
): readonly string[] {
  return brief.phase.requiredReviews.filter((r) => !reviewsRecorded.includes(r));
}

export interface DecisionInput {
  readonly brief: WorkerBrief;
  readonly checks: readonly CheckResult[];
  readonly findings: readonly ReviewFinding[];
  /**
   * The run's effects attestation. `null` means NONE WAS WRITTEN, which is not the same as "nothing
   * happened" and is never treated as such — see `decideContinuation`.
   */
  readonly effects: EffectsRecord | null;
  /**
   * An earlier attempt of this run that was sent back for correction without writing its own effects
   * attestation (owner Card 26, structured review round 18). Every attempt attests its own effects, so
   * a later attestation does not cover it: nothing is certified, and no LOW-only residual is offered.
   */
  readonly unattestedAttempt?: number | null;
  /**
   * Which of the plan's required reviews this run has SATISFIED, as `creditedReviews` judged them:
   * a self-review from the implementer's own record, an independent review only from the reviewer
   * record the loop wrote (D11). Never the implementer's `reviews` list passed straight through.
   */
  readonly reviewsRecorded: readonly string[];
  /** Correction attempts already spent on this phase. */
  readonly attemptsSpent: number;
  /**
   * Ids of LOW findings the gatekeeper has accepted as residual (owner Card 20b), once it has said
   * `APPROVED_TO_PROCEED` to a LOW-only `CORRECTION_EXHAUSTED`. Only LOW findings are ever removed by
   * this; a MEDIUM or above, or any failing check, is unaffected by what is listed here.
   */
  readonly acceptedLow?: readonly string[];
  /**
   * What happens to the implementer's own unresolved LOW findings when every check passes and nothing else is
   * correctable (owner Card 54, RUNNER-REVIEW-ORDER1A).
   *
   * `'correct'`, the default and the behaviour before the card: they go back to the worker under the correction budget,
   * and are offered to the gatekeeper only once that budget is spent.
   *
   * `'defer'`: they cost no correction. While an independent review is still outstanding they are stepped over, so the
   * review runs first and the budget is kept for what it finds. Once no independent review is outstanding they are put
   * to the gatekeeper at once (the same `acceptableLow` stop), whatever budget remains. They are never dropped: nothing
   * is certified while one is neither resolved nor accepted. A MEDIUM, or a failing check, is unaffected.
   */
  readonly lowFindings?: 'correct' | 'defer';
  /** A scope question the worker raised, when it raised one. */
  readonly scopeQuestion?: string | null;
  /** Set when the worker itself refused to run. */
  readonly workerRefusal?: string | null;
  /**
   * Owner gates the OWNER has answered, by a receipt the runtime read from the committed tree and
   * judged with `checkOwnerGateReceipt`.
   *
   * RESOLVED BY THE CALLER, because this function is pure and a receipt lives in git. What arrives
   * here is the OUTCOME of that judgement, never the receipt: this module cannot be handed a record
   * and talked into believing it, and a caller that resolves nothing leaves the gates standing.
   *
   * ABSENT MEANS NONE ANSWERED, which is the safe reading. A run with no gatekeeper, a checkout with
   * no receipts, or a caller that has not been told about this all behave exactly as before.
   */
  readonly ownerGatesSatisfied?: readonly string[];
}

/**
 * Decide what happens next. The ORDER is the safety argument, so it is spelled out:
 *
 *  1. a worker that refused never produces a pass, so nothing after it may be read as one;
 *  2. a protected effect stops everything, including a run whose checks all passed — a green run
 *     that touched production is the worst thing to carry forward, not the best;
 *  3. an unresolved CRITICAL or HIGH stops next, ahead of ordinary defects, so a failing test can
 *     never mask a security finding by being retried first;
 *  4. a scope question is the owner's and is not a defect to be corrected;
 *  5. only then is ordinary work handled — failing checks AND unresolved LOW/MEDIUM findings, which
 *     are the same kind of thing — and only while attempts remain;
 *  6. a run that attested nothing about its own effects cannot be certified, and a required review
 *     with no record is outstanding, not passed;
 *  7. everything green with reviews recorded reaches the owner gate, which is a stop with a name.
 */
export function decideContinuation(input: DecisionInput): ContinuationDecision {
  const refusal = input.workerRefusal ?? null;
  if (refusal !== null && refusal !== '') {
    return { kind: 'stop', reason: { code: 'WORKER_REFUSED', detail: refusal } };
  }

  const effects = protectedEffects(input.effects);
  if (effects.length > 0) {
    return {
      kind: 'stop',
      reason: {
        code: 'PROTECTED_EFFECT',
        detail: `this run recorded a protected effect (${effects.join(', ')}); unattended execution ends here regardless of what the checks say`,
      },
    };
  }

  const blocking = blockingFindings(input.findings);
  if (blocking.length > 0) {
    return {
      kind: 'stop',
      reason: {
        code: 'UNRESOLVED_CRITICAL_OR_HIGH',
        detail: `${blocking.length} unresolved finding(s) at CRITICAL or HIGH: ${blocking
          .map((f) => `${f.severity} ${f.id} — ${f.summary}`)
          .join('; ')}`,
      },
    };
  }

  const scope = input.scopeQuestion ?? null;
  if (scope !== null && scope !== '') {
    return { kind: 'stop', reason: { code: 'SCOPE_DECISION', detail: scope } };
  }

  // ORDINARY WORK: a failing check and an unresolved LOW/MEDIUM finding are the same kind of thing,
  // and both go back to the worker under the same bound.
  // A LOW the gatekeeper has accepted as residual is no longer work. Only LOW is ever removable here:
  // a MEDIUM stays correctable whatever the gatekeeper said, and a failing check is handled above.
  const accepted = new Set(input.acceptedLow ?? []);
  const failed = input.checks.filter((c) => !c.passed);
  const correctable = correctableFindings(input.findings).filter((f) => !(f.severity === 'LOW' && accepted.has(f.id)));
  if (failed.length > 0 || correctable.length > 0) {
    const parts: string[] = [];
    if (failed.length > 0) parts.push(`${failed.length} required check(s) failing: ${failed.map((c) => c.id).join(', ')}`);
    if (correctable.length > 0) {
      parts.push(
        `${correctable.length} unresolved finding(s) at MEDIUM or LOW: ${correctable
          .map((f) => `${f.severity} ${f.id}`)
          .join(', ')}`,
      );
    }
    const what = parts.join('; ');
    // DEFERRED LOW FINDINGS (Card 54). Only when nothing but LOW findings is in the way: a failing check or a MEDIUM still
    // goes back to the worker first, exactly as before, and takes the LOW findings with it.
    const onlyLow = failed.length === 0 && correctable.length > 0 && correctable.every((f) => f.severity === 'LOW');
    if (input.lowFindings === 'defer' && onlyLow) {
      const reviewStillOwed = outstandingReviews(input.brief, input.reviewsRecorded).some((r) => independentReviews(input.brief.phase.requiredReviews).includes(r));
      const attested = input.effects !== null && (input.unattestedAttempt ?? null) === null;
      if (attested && !reviewStillOwed) {
        return {
          kind: 'stop',
          reason: {
            code: 'CORRECTION_EXHAUSTED',
            detail:
              `${what} — not sent back for correction (${input.attemptsSpent} correction attempt(s) spent on other things), and every required check passes. ` +
              'Only LOW findings remain. The gatekeeper may accept them as residual, each one listed on the closure card; ' +
              'no independent review is outstanding, and nothing at MEDIUM or above may be accepted.',
            acceptableLow: correctable,
          },
        };
      }
      // STEPPED OVER, NOT FORGIVEN. Nothing is returned here, so the run goes on to the attestation checks and the outstanding
      // review below, each of which is a stop: with a review owed (or no usable attestation) nothing can be certified from here.
      // The findings stay in `input.findings`, so the decision taken once the review is recorded meets them again.
    } else {
      if (input.attemptsSpent >= MAX_CORRECTION_ATTEMPTS) {
        // CARD 20b. Offered to the gatekeeper as a proceed only when the remainder is LOW and nothing
        // else is wrong: every check passes, and the effects were attested (an unattested run is
        // answered by EFFECTS_NOT_ATTESTED, which is checked below and must still be reached).
        const lowOnly =
          failed.length === 0 && correctable.length > 0 && correctable.every((f) => f.severity === 'LOW') && input.effects !== null && (input.unattestedAttempt ?? null) === null;
        if (lowOnly) {
          return {
            kind: 'stop',
            reason: {
              code: 'CORRECTION_EXHAUSTED',
              detail:
                `${what} — still outstanding after ${input.attemptsSpent} correction attempt(s), and every required check passes. ` +
                'Only LOW findings remain. The gatekeeper may accept them as residual, each one listed on the closure card, ' +
                'and the independent review still runs; it may not accept anything at MEDIUM or above.',
              acceptableLow: correctable,
            },
          };
        }
        return {
          kind: 'stop',
          reason: {
            code: 'CORRECTION_EXHAUSTED',
            detail: `${what} — still outstanding after ${input.attemptsSpent} correction attempt(s). It resisted correction and is now a decision, not work.`,
          },
        };
      }
      return { kind: 'retry', attempt: input.attemptsSpent + 1, detail: what };
    }
  }

  // ABSENCE IS NOT INNOCENCE. A missing attestation was, in the first cut of this module, read as
  // "no protected effect occurred" — which made the PROTECTED_EFFECT branch above unreachable on
  // every real run, since nothing had written the record yet. It is checked HERE, at the point of
  // certification, rather than at the top: a failing check does not need an attestation to be sent
  // back for correction, but nothing may be CERTIFIED by a run that never said what it did.
  const unattested = input.unattestedAttempt ?? null;
  if (unattested !== null) {
    return {
      kind: 'stop',
      reason: {
        code: 'EFFECTS_NOT_ATTESTED',
        detail:
          `${unattested > 0 ? `attempt ${unattested}` : 'an earlier attempt'} of this session was sent back for correction without writing its own effects attestation, ` +
          'so whether it touched anything protected is unknown; a later attempt\'s attestation does not cover it',
      },
    };
  }
  if (input.effects === null) {
    return {
      kind: 'stop',
      reason: {
        code: 'EFFECTS_NOT_ATTESTED',
        detail:
          'this run wrote no effects attestation, so whether it touched anything protected is unknown; ' +
          'an absent record is not evidence that nothing happened',
      },
    };
  }

  // D11 R5. A phase with no independent review has nobody but its author to say the work is done, and
  // that is how an agency phase closed with its own criteria unmet. Checked here, at certification,
  // so a plan approved before the rule existed is still held to it.
  if (independentReviews(input.brief.phase.requiredReviews).length === 0) {
    return {
      kind: 'stop',
      reason: {
        code: 'REVIEW_OUTSTANDING',
        detail:
          "the approved plan names no independent review for this phase, only the implementer's own; " +
          "D11 forbids certifying work on its author's word, so the plan must add an independent review",
      },
    };
  }

  const outstanding = outstandingReviews(input.brief, input.reviewsRecorded);
  if (outstanding.length > 0) {
    return {
      kind: 'stop',
      reason: {
        code: 'REVIEW_OUTSTANDING',
        detail:
          `the approved plan requires ${outstanding.join(', ')} for this phase and this run has no record ` +
          'satisfying them; a review that did not happen has not passed, and an independent review is ' +
          "satisfied only by the loop's reviewer record, never by the implementer's own claim",
      },
    };
  }

  // A DECLARED PROTECTION IS NOT A PENDING ACTION, and treating it as one made this stop say
  // something false.
  //
  // The test used to be `gates.length > 0`, so a phase declaring `secrets-handling` and
  // `payment-or-live-charge` stopped with "the phase now needs secrets-handling,
  // payment-or-live-charge, which the loop may not perform" — a sentence about work nobody was
  // proposing to do. Those two are standing protections: they matter when such an act is ATTEMPTED,
  // and an act that actually happened is already caught upstream by `PROTECTED_EFFECT`, which runs
  // before any of this.
  //
  // What is genuinely PENDING at this point is the technical continuation — commit, push, an
  // integration. So the gates are intersected with the closed vocabulary of things the loop would
  // now do, rather than counted. A phase that gates one of THOSE still stops for the owner exactly
  // as before; a phase that gates only protections does not, because it is not waiting on the owner
  // for anything.
  //
  // DETERMINISTIC, AND IT INFERS NOTHING. Membership of a fixed list, not a judgement about what a
  // gate might mean.
  const gates = input.brief.phase.requiredOwnerGates;
  // AND A GATE THE OWNER HAS ALREADY ANSWERED IS NOT PENDING EITHER.
  //
  // The receipt mechanism — deterministic gate instance, committed provenance, replay refusal — was
  // built and had no consumer, so a phase reserving an action to the owner stopped for ever even
  // after the owner had recorded their decision. What is subtracted here is the answered gate, and
  // only after the runtime judged the receipt: an unanswered, malformed, stale or spent receipt
  // leaves its gate exactly where it was.
  const answered = input.ownerGatesSatisfied ?? [];
  const pendingOwnerActions = gates
    .filter((g) => (TECHNICAL_ACTIONS as readonly string[]).includes(g))
    .filter((g) => !answered.includes(g));
  if (pendingOwnerActions.length > 0) {
    return {
      kind: 'stop',
      reason: {
        code: 'OWNER_GATE',
        detail:
          'every required check passed and every required review is recorded; the phase now needs ' +
          `${pendingOwnerActions.join(', ')}, which this phase reserves to the owner`,
      },
    };
  }

  // THE WORK IS DONE AND SOMEBODY HAS TO SAY WHAT HAPPENS TO IT. Previously this returned `proceed`,
  // which ends the run having asked nobody anything — so a completed phase and an unreviewable one
  // were indistinguishable, and the technical continuation had no decision to act on.
  return {
    kind: 'stop',
    reason: {
      code: 'CONTINUATION_READY',
      detail:
        'every required check passed, every required review is recorded, and this phase reserves no ' +
        'part of the technical continuation to the owner; the completed work is ready for the ' +
        "reviewer's decision on whether the bounded technical continuation may happen",
    },
  };
}

/** Render a loop stop for the CLI, in the same shape every other refusal uses. */
export function loopStopLines(reason: LoopStop): readonly string[] {
  return [`STOPPED (${reason.code}): ${reason.detail}`];
}
