/**
 * Where a stopped loop goes next — the gatekeeper, or the owner.
 *
 * WHAT THIS REPLACES. `decideContinuation` already ends a run with a named stop. Until now every one
 * of those stops ended at the same place: the owner, reading a report and carrying it to ChatGPT by
 * hand. That relay is the only thing left in ProjectOS that a person still has to do, and it is what
 * this phase removes.
 *
 * THE ROUTING IS THE SAFETY PROPERTY, so it is a table rather than a condition. Some stops are
 * REVIEW questions — is this finding real, is this correction sound, did the review happen — and a
 * reviewer is exactly what answers them. Others are AUTHORITY questions — may this be committed, may
 * production be touched, may the scope change — and no reviewer can answer those, however well it
 * reasons, because the answer is not a matter of judgement but of who is entitled to say yes.
 *
 * A VERDICT IS ONLY APPLICABLE TO SOME STOPS. The gatekeeper returns one of a closed set of verdicts,
 * but "APPROVED_TO_PROCEED" means something very different after a failing validator than after a run
 * that never said whether it touched production. So each routed stop declares which verdicts can
 * answer it, and a verdict outside that set is refused rather than applied. Without this, a single
 * over-agreeable reply would carry the loop past the one thing it was stopped for.
 *
 * NOTHING HERE CALLS ANYTHING. It decides; the runner acts. That keeps the routing testable without a
 * network, a key or a worker.
 *
 * Created in PROJECTOS-AUTONOMOUS-GATEKEEPER-LOOP1A.
 */
import type { GatekeeperVerdict } from '@projectos/core';
import type { LoopStop, LoopStopCode } from './outcome.js';

/**
 * Characters that are printable but reorder what a reader sees.
 *
 * GK-SEC-002, raised by the loop's own worker against this code. The sanitisers filtered on
 * `ch >= ' '`, which keeps every Unicode bidirectional override and format character: U+202A-U+202E
 * and U+2066-U+2069 are all above the space. Text carrying them renders in an order that has nothing
 * to do with its bytes, so a refusal quoted into a governance record - or an instruction shown to a
 * reviewer - can be made to READ as the opposite of what it says. Stripped, not escaped: nothing
 * legitimate in an identifier, an operation name or a governance instruction needs them.
 */
const REORDERING = /[‪-‮⁦-⁩‎‏؜]/g;

export type StopAudience = 'gatekeeper' | 'owner';

export interface StopRoute {
  readonly audience: StopAudience;
  /** Verdicts that can actually answer this stop. Ignored when the audience is the owner. */
  readonly applicableVerdicts: readonly GatekeeperVerdict[];
  /** Why it goes where it goes, carried into the request and the report. */
  readonly rationale: string;
}

/**
 * Every stop code, routed. EXHAUSTIVE BY TYPE — adding a stop code without routing it is a compile
 * error, which is the point: an unrouted stop would otherwise fall through to some default, and the
 * safe default is not obvious enough to be worth guessing.
 */
export const STOP_ROUTES: { readonly [K in LoopStopCode]: StopRoute } = {
  UNRESOLVED_CRITICAL_OR_HIGH: {
    audience: 'gatekeeper',
    applicableVerdicts: ['AMENDMENT_REQUIRED', 'APPROVED_TO_PROCEED', 'DO_NOT_PROCEED', 'AWAITING_OWNER'],
    rationale:
      'whether a finding is real, and what to do about it, is a review question — this is the judgement ' +
      'the owner has been relaying by hand',
  },
  DOCTOR_PREFLIGHT_FAILED: {
    audience: 'owner',
    // NO VERDICT CAN ANSWER THIS, so none is offered. A reviewer cannot make a disk writable or a
    // missing binary present, and asking one to judge the state of a machine would be paying for an
    // opinion about something it cannot observe. Doctor WITHHOLDS; it never asks permission to
    // proceed anyway, and this route is what makes that structural rather than a convention.
    applicableVerdicts: [],
    rationale:
      'the machine stopped being fit for autonomous work; that is a fact about the environment, not a ' +
      'judgement about the work, and no review can change it',
  },
  CORRECTION_EXHAUSTED: {
    audience: 'gatekeeper',
    // APPROVED_TO_PROCEED IS LISTED BUT NOT OFFERED UNLESS THE STOP IS LOW-ONLY. The table says which
    // verdicts this stop can ever take; `applicableVerdictsFor` narrows the offer to the stop as raised,
    // and `applyVerdictToStop` refuses the verdict when the stop carries no acceptable LOW. A failing
    // check or a MEDIUM is never approvable here (owner Card 20b).
    applicableVerdicts: ['AMENDMENT_REQUIRED', 'APPROVED_TO_PROCEED', 'DO_NOT_PROCEED', 'AWAITING_OWNER'],
    rationale:
      'a defect that resisted the bounded correction loop needs a different instruction, not another ' +
      'identical attempt; it may not simply be approved past, except that a LOW-only residual with every ' +
      'check passing may be accepted and listed on the closure card',
  },
  REVIEW_OUTSTANDING: {
    audience: 'gatekeeper',
    // NO APPROVED_TO_PROCEED. This stop means a review the approved plan requires has produced no
    // record. A verdict saying "proceed" would discharge EVERY outstanding review at once — including
    // a security review nobody performed — on the strength of one word. The way to satisfy a missing
    // review is for the review to happen and produce its record; until then the honest answers are to
    // ask for the work, to stop, or to refer it upward.
    applicableVerdicts: ['AMENDMENT_REQUIRED', 'DO_NOT_PROCEED', 'AWAITING_OWNER'],
    rationale:
      'the missing review is the gatekeeper own review; asking for it is what this stop is for, and ' +
      'a bare approval would discharge reviews that never happened',
  },
  WORKER_TIMED_OUT: {
    audience: 'gatekeeper',
    // NEVER APPROVED_TO_PROCEED. The run did not finish, so there is no completed work to approve —
    // any records it left describe an attempt that was cut off mid-flight, and a verdict of "proceed"
    // would certify them as though the worker had reached its own end. What CAN be answered here is
    // whether to try differently (amend), to stop, or to put it in front of the owner.
    applicableVerdicts: ['AMENDMENT_REQUIRED', 'DO_NOT_PROCEED', 'AWAITING_OWNER'],
    rationale:
      'a bounded attempt that was ended has produced a partial account, not a result; it can be ' +
      'reshaped or referred upward, but it cannot be approved as finished work',
  },
  WORKER_REFUSED: {
    audience: 'gatekeeper',
    // NEVER APPROVED_TO_PROCEED. A worker's refusal is evidence about the task, and approving past it
    // would carry on with whatever the worker declined to do.
    applicableVerdicts: ['AMENDMENT_REQUIRED', 'DO_NOT_PROCEED', 'AWAITING_OWNER'],
    rationale: 'a refusal is information about the brief; the brief may be amended but the refusal may not be overruled',
  },
  EFFECTS_NOT_ATTESTED: {
    // MOVED OFF THE REVIEWER, AND IT COST $0.46 TO LEARN WHY.
    //
    // This stop was routed to the gatekeeper on the reasoning that "a run that never said what it did
    // can be sent back to say so". That is true, and it is also something no reviewer is needed for.
    // Whether a named local file exists is not a judgement — it is a fact the loop has already read,
    // and the only verdict a reviewer could usefully return is AMENDMENT_REQUIRED, which says exactly
    // what the loop already knows: ask the worker again. Two overnight runs proved it. Each paid a
    // strong-tier model ~$0.23 to reply, in prose, that an effects attestation was absent — 63% of the
    // whole night's provider spend, on the one question with a mechanical answer.
    //
    // SO THE LOOP ANSWERS IT ITSELF, FREE, FIRST: the runner re-asks the worker for the record within
    // the same attempt budget (`attestationReasks`), and only a run that STILL wrote nothing after
    // being asked again reaches this route. At that point the machine has done everything it can and
    // the question is no longer "is the record missing" but "why will this worker not attest", which
    // is the owner's to look at.
    //
    // THIS DOES NOT WEAKEN THE ATTESTATION REQUIREMENT — it hardens it. `applicableVerdicts: []` means
    // no verdict can answer this stop, so there is no longer any verdict that could carry a run past a
    // missing attestation. Absence still fails closed; it now fails closed for nothing.
    audience: 'owner',
    applicableVerdicts: [],
    rationale:
      'whether the record exists is a fact the loop already read, not a judgement a reviewer can add; ' +
      'the worker has been asked again and still wrote none, and nothing may be certified as having ' +
      'done nothing',
  },
  PROTECTED_EFFECT: {
    audience: 'owner',
    applicableVerdicts: [],
    rationale: 'a protected effect is the owner\'s to accept or reverse; no reviewer holds that authority',
  },
  OWNER_GATE: {
    audience: 'owner',
    applicableVerdicts: [],
    rationale: 'the plan names this gate as the owner\'s; a review can recommend it but never satisfy it',
  },
  SCOPE_DECISION: {
    audience: 'owner',
    applicableVerdicts: [],
    rationale: 'material scope change is excluded from every delegation this project has recorded',
  },
  CONTINUATION_READY: {
    audience: 'gatekeeper',
    // THE ONLY STOP HERE THAT IS NOT A FAILURE, and the only one where APPROVED_TO_PROCEED means
    // "carry on and do the next thing" rather than "carry on despite this". `AMENDMENT_REQUIRED`
    // sends finished-looking work back for more; `DO_NOT_PROCEED` stops it; `AWAITING_OWNER` is how
    // the reviewer declines to decide. Deliberately NOT `APPROVED_TO_COMMIT` — that verdict is
    // owner-gated, `applyVerdictToStop` has no case for it, and the technical authority this stop
    // leads to is carried by the decision's `allowedActions`, which the executor's conjunction
    // checks against a closed vocabulary. One authority model, not two.
    applicableVerdicts: ['APPROVED_TO_PROCEED', 'AMENDMENT_REQUIRED', 'DO_NOT_PROCEED', 'AWAITING_OWNER'],
    rationale:
      'the work is finished and sound, and whether the bounded technical continuation may happen is a ' +
      'review question — the owner delegated that class of decision, and every protected action ' +
      'remains unreachable from it',
  },
};

/** Where this stop goes. */
export function routeStop(stop: LoopStop): StopRoute {
  return STOP_ROUTES[stop.code];
}

/**
 * The verdicts that may answer THIS stop as it was raised, which is what the gatekeeper is offered.
 *
 * Narrower than the route's table where the table is only the ceiling: `APPROVED_TO_PROCEED` for a
 * `CORRECTION_EXHAUSTED` is offered only when the stop carries acceptable LOW findings. Offering it
 * otherwise would invite an approval that `applyVerdictToStop` then has to refuse.
 */
export function applicableVerdictsFor(stop: LoopStop): readonly GatekeeperVerdict[] {
  const route = routeStop(stop);
  if (stop.code === 'CORRECTION_EXHAUSTED' && (stop.acceptableLow ?? []).length === 0) {
    return route.applicableVerdicts.filter((v) => v !== 'APPROVED_TO_PROCEED');
  }
  return route.applicableVerdicts;
}

/** Stops the loop can resolve without the owner — the relay this phase removes. */
export function gatekeeperRoutableCodes(): readonly LoopStopCode[] {
  return (Object.keys(STOP_ROUTES) as LoopStopCode[]).filter((c) => STOP_ROUTES[c].audience === 'gatekeeper');
}

export type NextLoopAction =
  | {
      readonly kind: 'retry';
      readonly instruction: string;
      /**
       * The decision's `correctionPaths`, carried exactly as the checked decision stated it. ABSENT when the
       * decision had no such list, which `authoriseCorrection` refuses as missing. It is judged entry by entry
       * there, never here.
       */
      readonly correctionPaths?: readonly unknown[];
    }
  | { readonly kind: 'proceed'; readonly detail: string }
  | { readonly kind: 'owner'; readonly reasons: readonly string[] };

/**
 * A decision that has been through `checkGatekeeperDecision`, together with what that check said.
 *
 * THE PROBLEMS LIST IS PART OF THE ARGUMENT ON PURPOSE. The previous signature took a bare verdict and
 * a bare instruction, and trusted a caller convention stated only in a comment — so a caller could
 * check decision A and then act on a verdict it had parsed from somewhere else entirely, and nothing
 * in this module or its tests could tell. Passing the checked record and the check's own output makes
 * the linkage structural: this function cannot be called without saying whether the decision passed.
 */
export interface CheckedDecision {
  readonly decision: GatekeeperVerdict | string | undefined;
  readonly nextClaudeInstruction?: string | null;
  /** The decision's `correctionPaths` as stated, or absent. Judged by `authoriseCorrection`, never trusted here. */
  readonly correctionPaths?: readonly unknown[] | undefined;
  /** Exactly what `checkGatekeeperDecision` returned. Empty means it was accepted. */
  readonly problems: readonly string[];
}

/**
 * Turn a checked gatekeeper decision into the loop's next move, or refuse it.
 *
 * Binding, replay and authority are `checkGatekeeperDecision`'s job. What this adds is APPLICABILITY:
 * the right answer to the wrong question is still the wrong answer.
 */
export function applyVerdictToStop(stop: LoopStop, checked: CheckedDecision): NextLoopAction {
  const route = routeStop(stop);

  // A DECISION THAT DID NOT PASS ITS OWN CHECK DECIDES NOTHING — and a caller that does not SAY
  // whether it checked has not checked. An absent `problems` array is treated as a failure rather
  // than as an empty one, because the alternative is that forgetting to check looks like passing.
  const problems = Array.isArray(checked?.problems)
    ? checked.problems
    : ['no result from checkGatekeeperDecision was supplied, so it is not known whether the decision passed'];
  if (problems.length > 0) {
    return {
      kind: 'owner',
      reasons: [
        `STOPPED (${stop.code}): ${stop.detail}`,
        'the gatekeeper decision did not pass its own checks, so no verdict was applied',
        ...problems,
      ],
    };
  }

  const verdict = checked.decision as GatekeeperVerdict;
  const nextInstruction = checked.nextClaudeInstruction ?? null;

  if (route.audience === 'owner') {
    return {
      kind: 'owner',
      reasons: [
        `STOPPED (${stop.code}): ${stop.detail}`,
        `this stop is the owner's: ${route.rationale}`,
        'a gatekeeper verdict cannot answer it, so none was applied',
      ],
    };
  }

  if (!applicableVerdictsFor(stop).includes(verdict)) {
    return {
      kind: 'owner',
      reasons: [
        `STOPPED (${stop.code}): ${stop.detail}`,
        `the gatekeeper returned ${verdict}, which cannot answer this stop; ` +
          `applicable verdicts are: ${applicableVerdictsFor(stop).join(', ')}`,
        route.rationale,
      ],
    };
  }

  // AN OWNER-GATED VERDICT IS NEVER APPLICABLE TO ANY STOP — that is an invariant of the table above,
  // asserted in the tests rather than re-checked here. A redundant runtime guard for it would be
  // unreachable code that reads like protection; the switch below has no case for those verdicts, so
  // one arriving anyway falls through to the owner.
  switch (verdict) {
    case 'AMENDMENT_REQUIRED': {
      // A correction with no instruction is an instruction to guess.
      if (nextInstruction === null || nextInstruction.trim() === '') {
        return {
          kind: 'owner',
          reasons: [
            `STOPPED (${stop.code}): ${stop.detail}`,
            'the gatekeeper required an amendment but gave no instruction, so there is nothing to act on',
          ],
        };
      }
      // BOUNDED. This string is written by a model and becomes the implementer's next instruction, so
      // it is truncated and stripped of control characters. An unbounded instruction is both a
      // practical hazard (it is carried into records and prompts) and an honesty problem: the loop
      // should not relay arbitrary volumes of model text as though ProjectOS had authored it.
      // Bidi and format characters are stripped first: they are printable, so a filter on `ch >= ' '`
      // keeps them, and they reorder what a reader sees without changing the bytes. GK-SEC-002.
      const instruction = Array.from(nextInstruction.replace(REORDERING, '').trim())
        .filter((ch) => ch >= ' ' || ch === '\n')
        .join('')
        .slice(0, 2000);
      return {
        kind: 'retry',
        instruction,
        ...(Array.isArray(checked.correctionPaths) ? { correctionPaths: [...checked.correctionPaths] } : {}),
      };
    }
    case 'APPROVED_TO_PROCEED':
      return { kind: 'proceed', detail: `the gatekeeper reviewed ${stop.code} and approved continuation` };
    case 'DO_NOT_PROCEED':
      return {
        kind: 'owner',
        reasons: [
          `STOPPED (${stop.code}): ${stop.detail}`,
          'the gatekeeper decided the work must not continue',
        ],
      };
    case 'AWAITING_OWNER':
      return {
        kind: 'owner',
        reasons: [
          `STOPPED (${stop.code}): ${stop.detail}`,
          'the gatekeeper referred this to the owner rather than deciding it',
        ],
      };
    default:
      // Unreachable while the vocabulary and the routing table agree; fails towards the owner if not.
      return {
        kind: 'owner',
        reasons: [`STOPPED (${stop.code}): ${stop.detail}`, `unhandled gatekeeper verdict ${String(verdict)}`],
      };
  }
}
