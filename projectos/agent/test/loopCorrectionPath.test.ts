/**
 * The correction path, as owner Cards 20a, 20b and 23 shape it.
 *
 * Card 23 replaced prose authority with data. A gatekeeper decision names the files it wants changed in a
 * structured `correctionPaths` array, which `authoriseCorrection` judges one entry at a time against the phase's
 * correction maximum. The maximum is derived from the approved writePaths and the explicit exclusion lists. No
 * instruction text, scope text or phase description decides anything here: the tests below check that changing
 * prose changes nothing, and that every malformed spelling from the eleven review rounds is refused as a
 * structured entry. The runner-level behaviour lives in loopRunner.test.ts.
 */
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { decideContinuation, type EffectsRecord, type ReviewFinding, type LoopStop } from '../src/loop/outcome.js';
import { applicableVerdictsFor, applyVerdictToStop, routeStop } from '../src/loop/gatekeeperRouting.js';
import {
  authoriseCorrection,
  CORRECTION_PROTECTED_PATHS,
  isCanonicalExclusionPath,
  correctionMaximumOf,
  within,
  type CorrectionContext,
} from '../src/loop/correctionBoundary.js';
import { lowFindingLines, unresolvedLowRecords } from '../src/commands/closure.js';
import { buildWorkerBrief, type WorkerBrief } from '../src/loop/brief.js';
import type { GovernedContext } from '../src/governedContext.js';
import type { RepositoryObservation } from '../src/loop/observation.js';
import type { ProjectConfig } from '@projectos/core';
import type { CheckResult } from '../src/loop/verification.js';


const ROOT = '/proj';
const BASE = 'd'.repeat(40);
const PHASE = 'PROJECTOS-RECOVERY-AUTONOMOUS-LOOP1A';
const ATTESTED: EffectsRecord = {
  productionTouched: false,
  deploymentOccurred: false,
  databaseMutationOccurred: false,
  externalSendOccurred: false,
  paymentOccurred: false,
  rawSecretStored: false,
};

function realConfig(): ProjectConfig {
  return JSON.parse(readFileSync(resolve(__dirname, '../../../.projectops/project-config.json'), 'utf8')) as ProjectConfig;
}
function realPlan(): Record<string, unknown> {
  return JSON.parse(readFileSync(resolve(__dirname, '../../state/projectos-recovery.plan.json'), 'utf8')) as Record<string, unknown>;
}
function brief(): WorkerBrief {
  const config = realConfig();
  const observed: RepositoryObservation = {
    root: ROOT,
    branch: 'projectos-recovery-phase4-prep',
    head: BASE,
    remote: 'universalbizcomply/ProjectOS',
    clean: true,
    dirtyPaths: [],
  };
  const context: GovernedContext = {
    config,
    plan: realPlan(),
    projectId: config.projectId,
    planPath: 'projectos/state/projectos-recovery.plan.json',
    currentStatePath: null,
  };
  const records = {
    briefPath: `${ROOT}/.projectops/execution/s1.brief.json`,
    findingsPath: `${ROOT}/.projectops/execution/s1.findings.json`,
    effectsPath: `${ROOT}/.projectops/execution/s1.effects.json`,
    evidencePath: `${ROOT}/.projectops/execution/s1.evidence.json`,
  };
  const r = buildWorkerBrief(context, PHASE, observed, '2026-08-11T18:00:00Z', records);
  if (!r.ok) throw new Error(r.problems.join('; '));
  return r.brief;
}

const PASS: CheckResult = { id: 'validate-all', kind: 'validator', passed: true, exitCode: 0, output: '', at: 'now' };
const FAIL: CheckResult = { ...PASS, passed: false, exitCode: 1, output: 'FAIL' };
const finding = (id: string, severity: ReviewFinding['severity']): ReviewFinding => ({
  id,
  severity,
  category: 'style',
  summary: `${severity.toLowerCase()} ${id}`,
  resolved: false,
});

/** A run whose checks pass, whose reviews are all recorded and whose effects are attested, with the budget spent. */
function exhaustedInput(findings: readonly ReviewFinding[], over: Partial<Parameters<typeof decideContinuation>[0]> = {}) {
  const b = brief();
  return {
    brief: b,
    checks: [PASS],
    findings,
    effects: ATTESTED as EffectsRecord | null,
    reviewsRecorded: [...b.phase.requiredReviews],
    attemptsSpent: 3,
    ...over,
  };
}

describe('Card 20b: which residuals the gatekeeper may accept (decideContinuation)', () => {
  it('a LOW-only residual with every check passing exhausts into a stop that carries the LOW findings as acceptable', () => {
    const d = decideContinuation(exhaustedInput([finding('L1', 'LOW'), finding('L2', 'LOW')]));
    expect(d.kind).toBe('stop');
    if (d.kind !== 'stop') return;
    expect(d.reason.code).toBe('CORRECTION_EXHAUSTED');
    expect(d.reason.acceptableLow?.map((f) => f.id)).toEqual(['L1', 'L2']);
    expect(d.reason.detail).toContain('Only LOW findings remain');
  });

  it('a MEDIUM anywhere in the residual makes the stop text-only: nothing is acceptable', () => {
    const d = decideContinuation(exhaustedInput([finding('L1', 'LOW'), finding('M1', 'MEDIUM')]));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') {
      expect(d.reason.code).toBe('CORRECTION_EXHAUSTED');
      expect(d.reason.acceptableLow).toBeUndefined();
    }
  });

  it('a failing check makes the stop text-only, even when the only other residual is LOW', () => {
    const d = decideContinuation(exhaustedInput([finding('L1', 'LOW')], { checks: [FAIL] }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') expect(d.reason.acceptableLow).toBeUndefined();
  });

  it('a run that attested nothing about its effects cannot have a LOW residual accepted', () => {
    const d = decideContinuation(exhaustedInput([finding('L1', 'LOW')], { effects: null }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') {
      expect(d.reason.code).toBe('CORRECTION_EXHAUSTED');
      expect(d.reason.acceptableLow).toBeUndefined();
    }
  });

  it('while attempts remain, a LOW residual is still work: a retry, not a question', () => {
    const d = decideContinuation(exhaustedInput([finding('L1', 'LOW')], { attemptsSpent: 1 }));
    expect(d.kind).toBe('retry');
  });

  it('an accepted LOW is no longer outstanding, so the run proceeds to the continuation question', () => {
    const d = decideContinuation(exhaustedInput([finding('L1', 'LOW')], { acceptedLow: ['L1'] }));
    expect(d.kind).toBe('stop');
    // The real plan reserves commit and push to the owner, so the question after acceptance is OWNER_GATE here;
    // what matters is that the residual no longer holds the run in the correction loop.
    if (d.kind === 'stop') expect(['CONTINUATION_READY', 'OWNER_GATE']).toContain(d.reason.code);
  });

  it('acceptance removes LOW only: an unaccepted MEDIUM alongside an accepted LOW still stops the run', () => {
    const d = decideContinuation(exhaustedInput([finding('L1', 'LOW'), finding('M1', 'MEDIUM')], { acceptedLow: ['L1'] }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') {
      expect(d.reason.code).toBe('CORRECTION_EXHAUSTED');
      expect(d.reason.detail).toContain('M1');
      expect(d.reason.detail).not.toContain('L1');
      expect(d.reason.acceptableLow).toBeUndefined();
    }
  });

  it('a MEDIUM finding can never be accepted, even when its id is on the accepted list', () => {
    const d = decideContinuation(exhaustedInput([finding('M1', 'MEDIUM')], { acceptedLow: ['M1'] }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') {
      expect(d.reason.code).toBe('CORRECTION_EXHAUSTED');
      expect(d.reason.detail).toContain('M1');
    }
  });

  it('a failing check is never removed by acceptance', () => {
    const d = decideContinuation(exhaustedInput([finding('L1', 'LOW')], { checks: [FAIL], acceptedLow: ['L1'] }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') expect(d.reason.code).toBe('CORRECTION_EXHAUSTED');
  });

  it('an accepted LOW still needs the independent review: with no review recorded, the run stops on REVIEW_OUTSTANDING', () => {
    const d = decideContinuation(exhaustedInput([finding('L1', 'LOW')], { acceptedLow: ['L1'], reviewsRecorded: [] }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') expect(d.reason.code).toBe('REVIEW_OUTSTANDING');
  });
});

describe('Card 20b: which verdicts may answer which stop (gatekeeperRouting)', () => {
  const exhausted = (acceptableLow?: ReviewFinding[]): LoopStop => ({
    code: 'CORRECTION_EXHAUSTED',
    detail: 'exhausted',
    ...(acceptableLow === undefined ? {} : { acceptableLow }),
  });
  const approved = { decision: 'APPROVED_TO_PROCEED', nextClaudeInstruction: null, problems: [] as string[] };

  it('APPROVED_TO_PROCEED is offered for an exhausted stop only when it carries acceptable LOW findings', () => {
    expect(applicableVerdictsFor(exhausted())).not.toContain('APPROVED_TO_PROCEED');
    expect(applicableVerdictsFor(exhausted([finding('L1', 'LOW')]))).toContain('APPROVED_TO_PROCEED');
  });

  it('an approval of a text-only exhausted stop is refused and the run ends on the owner', () => {
    const a = applyVerdictToStop(exhausted(), approved);
    expect(a.kind).toBe('owner');
    if (a.kind === 'owner') expect(a.reasons.join(' ')).toContain('cannot answer this stop');
  });

  it('an approval of a LOW-only exhausted stop is a proceed', () => {
    const a = applyVerdictToStop(exhausted([finding('L1', 'LOW')]), approved);
    expect(a.kind).toBe('proceed');
  });

  it('the other stops keep their verdicts: a CRITICAL/HIGH stop still takes APPROVED_TO_PROCEED as before', () => {
    const stop: LoopStop = { code: 'UNRESOLVED_CRITICAL_OR_HIGH', detail: 'x' };
    expect(applyVerdictToStop(stop, approved).kind).toBe('proceed');
  });

  it('REVIEW_OUTSTANDING and WORKER_REFUSED still never offer APPROVED_TO_PROCEED', () => {
    for (const code of ['REVIEW_OUTSTANDING', 'WORKER_REFUSED', 'WORKER_TIMED_OUT'] as const) {
      expect(applicableVerdictsFor({ code, detail: 'x' })).not.toContain('APPROVED_TO_PROCEED');
      expect(applyVerdictToStop({ code, detail: 'x' }, approved).kind).toBe('owner');
    }
  });

  it('owner-only stops still offer no verdict at all', () => {
    for (const code of ['PROTECTED_EFFECT', 'OWNER_GATE', 'SCOPE_DECISION', 'EFFECTS_NOT_ATTESTED'] as const) {
      expect(routeStop({ code, detail: 'x' }).audience).toBe('owner');
      expect(applicableVerdictsFor({ code, detail: 'x' })).toEqual([]);
    }
  });
});

describe('Card 20b closure card: the LOW list comes from the findings record, never from a run claim (AC-01)', () => {
  it('lists each unresolved LOW on its own line, from the bound findings record', () => {
    const lines = lowFindingLines(unresolvedLowRecords([
      { id: 'L1', severity: 'LOW', summary: 'first nit', resolved: false },
      { id: 'L2', severity: 'LOW', summary: 'second nit', resolved: false },
      { id: 'M1', severity: 'MEDIUM', summary: 'not minor', resolved: false },
      { id: 'L3', severity: 'LOW', summary: 'already fixed', resolved: true },
    ]));
    expect(lines[0]).toBe('- Unresolved LOW (minor, does not block closure): 2');
    expect(lines).toContain('  - L1: first nit');
    expect(lines).toContain('  - L2: second nit');
    expect(lines).toHaveLength(3);
  });

  it('an evidence entry that CLAIMS acceptance shows no accepted label: the claim is not an input', () => {
    const lines = lowFindingLines([{ id: 'L1', summary: 'first nit', acceptedByGatekeeper: true }]);
    expect(lines).toContain('  - L1: first nit');
    expect(lines.join('\n')).not.toContain('accepted');
  });

  it('the LOW selection takes only the findings record: a record with no LOW yields none', () => {
    expect(unresolvedLowRecords([{ id: 'M1', severity: 'MEDIUM', summary: 's', resolved: false }])).toEqual([]);
  });

  it('shows a zero count and nothing else when there are no LOW findings', () => {
    expect(lowFindingLines(undefined)).toEqual(['- Unresolved LOW (minor, does not block closure): 0']);
  });

  it('drops a malformed entry rather than showing it as a finding', () => {
    const lines = lowFindingLines([null, 'nope', { id: 'L9', summary: 's' }]);
    expect(lines).toEqual(['- Unresolved LOW (minor, does not block closure): 1', '  - L9: s']);
  });
});


const SUBJECT = 'c'.repeat(40);
const DECISION = 'GKDEC-CARD23';
const STOP: LoopStop = { code: 'UNRESOLVED_CRITICAL_OR_HIGH', detail: 'a HIGH finding is open' };

/** A correction context for the phase `PH`, with the given maximum and withheld/excluded lists. */
function ctxOf(maximumPaths: readonly string[], over: Partial<CorrectionContext> = {}): CorrectionContext {
  return {
    maximumPaths,
    withheldPaths: [],
    excludedPaths: [],
    projectId: 'p',
    phaseId: 'PH',
    subjectCommit: SUBJECT,
    consumedDecisionIds: [],
    attemptsRemaining: 2,
    ...over,
  };
}

/** Route a decision as the runner does, then authorise the correction its action carries. */
function judgeDecision(
  checked: { readonly nextClaudeInstruction?: string | null; readonly correctionPaths?: readonly unknown[] },
  maximum: readonly string[],
) {
  const action = applyVerdictToStop(STOP, {
    decision: 'AMENDMENT_REQUIRED',
    problems: [],
    ...checked,
  });
  if (action.kind !== 'retry') throw new Error(`expected a retry, got ${action.kind}`);
  return authoriseCorrection(
    { requestedPaths: action.correctionPaths, projectId: 'p', phaseId: 'PH', subjectCommit: SUBJECT, decisionId: DECISION },
    ctxOf(maximum),
  );
}

describe('Card 23: the structured correctionPaths list is the only authority', () => {
  const maximum = ['docs/notes.md', 'src/app.ts', 'src/lib/**'];

  it('arbitrary prose next to an unchanged valid array gives IDENTICAL grants', () => {
    const proses = [
      'Fix it.',
      'Touch only docs/notes.md, ignore src/app.ts, and also edit package.json and ../../etc/passwd (really).',
      'Edit *.ts everywhere, including .projectops/authority/closure-delegation.json and src/lib/**',
      'Apply the list.',
    ];
    const grants = proses.map((nextClaudeInstruction) => {
      const v = judgeDecision({ nextClaudeInstruction, correctionPaths: ['src/app.ts', 'src/lib/util.ts'] }, maximum);
      expect(v.ok).toBe(true);
      if (!v.ok) throw new Error('unreachable');
      return v.correction.grants;
    });
    for (const g of grants) expect(g).toEqual(grants[0]);
    expect(grants[0]).toEqual(['Edit(src/app.ts)', 'Write(src/app.ts)', 'Edit(src/lib/util.ts)', 'Write(src/lib/util.ts)']);
  });

  it('prose cannot ADD a path the list does not name', () => {
    const v = judgeDecision(
      { nextClaudeInstruction: 'Also correct docs/notes.md and src/app.ts', correctionPaths: ['src/app.ts'] },
      maximum,
    );
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.correction.paths).toEqual(['src/app.ts']);
  });

  it('a decision with no correctionPaths is refused as missing, whatever its prose names', () => {
    const v = judgeDecision({ nextClaudeInstruction: 'Edit docs/notes.md now' }, maximum);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reasons.join(' ')).toContain('[missing]');
  });

  it('an empty correctionPaths is refused as missing', () => {
    const v = judgeDecision({ nextClaudeInstruction: 'Edit docs/notes.md now', correctionPaths: [] }, maximum);
    expect(v.ok).toBe(false);
  });

  it('the checked array is carried on the retry action unchanged, entries untrimmed', () => {
    const action = applyVerdictToStop(STOP, {
      decision: 'AMENDMENT_REQUIRED',
      nextClaudeInstruction: 'x',
      correctionPaths: [' src/app.ts'],
      problems: [],
    });
    expect(action).toEqual({ kind: 'retry', instruction: 'x', correctionPaths: [' src/app.ts'] });
    const v = judgeDecision({ nextClaudeInstruction: 'x', correctionPaths: [' src/app.ts'] }, maximum);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reasons.join(' ')).toContain('correctionPaths[0] " src/app.ts" is [invalid syntax]');
  });

  it('a decision that did not pass its own check decides nothing, whatever list it carries', () => {
    const action = applyVerdictToStop(STOP, {
      decision: 'AMENDMENT_REQUIRED',
      nextClaudeInstruction: 'x',
      correctionPaths: ['src/app.ts'],
      problems: ['decision correctionPaths is not an array of strings'],
    });
    expect(action.kind).toBe('owner');
  });
});

/**
 * THE MALFORMED SPELLINGS OF ROUNDS 1 TO 11, AS STRUCTURED ENTRIES. Each was once a prose-parsing gap. As a
 * list entry each must be refused, and the refusal must name its index and the value.
 */
describe('Card 23: every spelling that defeated the prose extractors is refused as a structured entry', () => {
  const maximum = ['src/config.ts', 'notes.md', 'docs/**'];
  const spellings: readonly string[] = [
    'src/config.ts#L10',
    'src/config.ts:10-20',
    'src/./config.ts',
    'src//config.ts',
    'src/../src/config.ts',
    'notes.md/.',
    'notes.md?',
    '*notes.md',
    'notes.md*',
    '(/etc/hosts)',
    '../private/config',
    'docs/*.md',
    'docs/**',
    '{notes.md,docs/a.md}',
    '[ab]/config.ts',
    'docs/notes.md/',
    './notes.md',
    '~/notes.md',
    'docs\\notes.md',
    '\u201Csrc/config.ts\u201D',
    '_src/config.ts_',
    'src/config.ts ',
    ' src/config.ts',
  ];

  it.each(spellings.map((s, i) => [i, s] as const))('refuses spelling %i: %j', (_i, spelling) => {
    const v = judgeDecision({ nextClaudeInstruction: 'x', correctionPaths: [spelling] }, maximum);
    expect(v.ok).toBe(false);
    if (v.ok) throw new Error('unreachable');
    expect(v.reasons.join(' ')).toContain(`correctionPaths[0] ${JSON.stringify(spelling)}`);
  });

  it('one malformed entry beside a valid one refuses the whole amendment', () => {
    const v = judgeDecision({ nextClaudeInstruction: 'x', correctionPaths: ['notes.md', 'src/config.ts#L10'] }, maximum);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reasons.join(' ')).toContain('correctionPaths[1]');
  });

  it('a directory entry cannot be requested, though it describes the maximum', () => {
    const v = judgeDecision({ nextClaudeInstruction: 'x', correctionPaths: ['docs/**'] }, maximum);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reasons.join(' ')).toContain('[invalid syntax]');
  });

  it('a file beneath an approved directory is requested exactly, and granted exactly', () => {
    const v = judgeDecision({ nextClaudeInstruction: 'x', correctionPaths: ['docs/sub/a.md'] }, maximum);
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.correction.grants).toEqual(['Edit(docs/sub/a.md)', 'Write(docs/sub/a.md)']);
  });
});

/** Card 23, B and C: the protected list and the phase's own list are data the decision cannot change. */
describe('Card 23: exclusions come from explicit lists, never from scope prose', () => {
  it('arbitrary scope prose gives identical exclusions for an unchanged approved plan', () => {
    // The derivation takes the approved writePaths and the phase list. It has no parameter for scope text.
    const approved = ['src/**', 'docs/notes.md'];
    const first = correctionMaximumOf(approved, ['src/a.ts']);
    const second = correctionMaximumOf(approved, ['src/a.ts']);
    expect(second).toEqual(first);
    expect(first.withheld).toEqual(['src/**']);
  });

  it('a legacy phase (no correctionExcludedPaths) runs with an EMPTY maximum and can authorise nothing', () => {
    const legacy = correctionMaximumOf(['src/**', 'docs/notes.md'], undefined);
    expect(legacy.state).toBe('legacy');
    expect(legacy.maximum).toEqual([]);
    const v = authoriseCorrection(
      { requestedPaths: ['docs/notes.md'], projectId: 'p', phaseId: 'PH', subjectCommit: SUBJECT, decisionId: DECISION },
      ctxOf(legacy.maximum),
    );
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reasons.join(' ')).toContain('[outside maximum]');
  });

  it('a declared list excludes the protected machinery even when the phase approves the directory that holds it', () => {
    const m = correctionMaximumOf(['projectos/**', 'docs/notes.md'], []);
    expect(m.maximum).toEqual(['docs/notes.md']);
    expect(m.withheld).toContain('projectos/**');
  });

  it('the protected list is applied to every phase, declared or not', () => {
    expect(CORRECTION_PROTECTED_PATHS).toContain('projectos/**');
    expect(within('projectos/core/src/x.ts', 'projectos/core/**')).toBe(true);
    expect(correctionMaximumOf(['projectos/core/src/x.ts'], []).maximum).toEqual([]);
  });
});

/** Round 1 COR-01 (regression): a FILE approval matches exactly that file; only a directory reaches beneath. */
describe('COR-01: a file entry matches exactly that file; only a directory entry reaches beneath it', () => {
  const ctx = ctxOf(['src/config.ts']);
  const req = (requestedPaths: unknown[]) => ({ requestedPaths, projectId: 'p', phaseId: 'PH', subjectCommit: SUBJECT, decisionId: DECISION });

  it('a file entry does not authorise a path beneath it', () => {
    expect(within('src/config.ts/extra.ts', 'src/config.ts')).toBe(false);
    expect(within('src/config.ts', 'src/config.ts')).toBe(true);
    expect(authoriseCorrection(req(['src/config.ts/extra.ts']), ctx).ok).toBe(false);
    expect(authoriseCorrection(req(['src/config.ts']), ctx).ok).toBe(true);
  });

  it('a directory entry still reaches every path beneath it, but not the directory itself', () => {
    expect(within('src/config.ts/extra.ts', 'src/config.ts/**')).toBe(true);
    expect(within('src/config.ts', 'src/config.ts/**')).toBe(false);
  });
});

/** Round 3 SEC-02 (regression): authority is case-exact. */
describe('SEC-02: authority is case-exact, and the grant is issued under the checked spelling', () => {
  const ctx = ctxOf(['src/config.ts']);
  const req = (requestedPaths: unknown[]) => ({ requestedPaths, projectId: 'p', phaseId: 'PH', subjectCommit: SUBJECT, decisionId: DECISION });

  it('authority never folds case: src/Config.ts is not src/config.ts', () => {
    expect(within('src/Config.ts', 'src/config.ts')).toBe(false);
    expect(authoriseCorrection(req(['src/Config.ts']), ctx).ok).toBe(false);
    const ok = authoriseCorrection(req(['src/config.ts']), ctx);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.correction.grants).toEqual(['Edit(src/config.ts)', 'Write(src/config.ts)']);
  });
});

/** Round 4 SEC-01 (regression): a root file is granted ANCHORED, never as a bare name. */
describe('SEC-01: a root file is granted anchored, as writePathGrants anchors it', () => {
  const ctx = ctxOf(['./README.md', 'notes.md']);
  const req = (requestedPaths: unknown[]) => ({ requestedPaths, projectId: 'p', phaseId: 'PH', subjectCommit: SUBJECT, decisionId: DECISION });

  it('a root file requested by its bare name is granted as ./name, and never deeper', () => {
    const v = authoriseCorrection(req(['README.md']), ctx);
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.correction.grants).toEqual(['Edit(./README.md)', 'Write(./README.md)']);
    const w = authoriseCorrection(req(['notes.md']), ctx);
    expect(w.ok).toBe(true);
    if (w.ok) expect(w.correction.grants).toEqual(['Edit(./notes.md)', 'Write(./notes.md)']);
  });
});

describe('Structured review round 1: one exclusion grammar; the protected list covers every machinery area', () => {
  it('SEC-01: a backslash or non-canonical exclusion makes the whole list malformed, never silently ineffective', () => {
    for (const bad of ['docs\\notes.md', 'docs/./notes.md', 'docs//notes.md', './docs/notes.md', '/docs/notes.md', 'docs/notes.md/', 'docs/../x', 'docs/*.md', 'docs/**/x', '']) {
      expect(isCanonicalExclusionPath(bad), JSON.stringify(bad)).toBe(false);
      const m = correctionMaximumOf(['docs/notes.md', 'docs/other.md'], [bad]);
      expect(m.state, JSON.stringify(bad)).toBe('malformed');
      expect(m.maximum).toEqual([]);
    }
    for (const good of ['docs/notes.md', 'docs/**', 'knowledge/a-b_c.v2.md']) expect(isCanonicalExclusionPath(good), good).toBe(true);
    expect(correctionMaximumOf(['docs/notes.md', 'docs/other.md'], ['docs/notes.md']).maximum).toEqual(['docs/other.md']);
  });

  it('SEC-02: every ProjectOS module, including governedContext.ts, is protected', () => {
    for (const machinery of ['projectos/agent/src/governedContext.ts', 'projectos/agent/src/closureGate.ts', 'projectos/agent/src/modelBroker/x.ts', 'projectos/host/core/src/ipc_session.rs', 'projectos/agent/test/x.test.ts', 'projectos/agent/package.json', '.claude/settings.json', 'package.json']) {
      expect(correctionMaximumOf([machinery], []).maximum, machinery).toEqual([]);
    }
    expect(correctionMaximumOf(['docs/guide.md'], []).maximum).toEqual(['docs/guide.md']);
  });
});

describe('Structured review round 2: maximum before withheld; the worker path rules apply to every corrected path', () => {
  const base = (maximumPaths: string[], withheldPaths: string[], excludedPaths: string[], pathProblem?: (p: string) => string | null) => ({
    maximumPaths, withheldPaths, excludedPaths, ...(pathProblem === undefined ? {} : { pathProblem }),
    projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), consumedDecisionIds: [] as string[], attemptsRemaining: 3,
  });
  const req = (requestedPaths: unknown[]) => ({ requestedPaths, projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), decisionId: 'GKDEC-S2' });

  it('COR-01: a file approved on its own is authorised although its approved parent directory is withheld', () => {
    const m = correctionMaximumOf(['docs/**', 'docs/ok.md'], ['docs/private.md']);
    expect(m.maximum).toEqual(['docs/ok.md']);
    expect(m.withheld).toEqual(['docs/**']);
    const ctx = base([...m.maximum], [...m.withheld], [...m.excluded]);
    expect(authoriseCorrection(req(['docs/ok.md']), ctx).ok).toBe(true);
    const other = authoriseCorrection(req(['docs/other.md']), ctx);
    expect(other.ok).toBe(false);
    if (!other.ok) expect(other.reasons.join(' ')).toContain('withheld');
    expect(authoriseCorrection(req(['docs/private.md']), ctx).ok).toBe(false);
  });

  it('SEC-01: a path the worker rules refuse is refused even inside the maximum, with the rule named', () => {
    const rule = (p: string) => (/(^|\/)(AGENTS|CLAUDE|GEMINI)\.md$/i.test(p) ? 'is an agent instruction file' : null);
    const ctx = base(['docs/**'], [], [], rule);
    const r = authoriseCorrection(req(['docs/AGENTS.md']), ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reasons.join(' ')).toContain('[worker rule]');
    expect(authoriseCorrection(req(['docs/guide.md']), ctx).ok).toBe(true);
  });
});

describe('Structured review round 3: a correction path is exactly one file', () => {
  it('COR-01: an existing directory is refused, a file or a new file is accepted, the worker rules still apply', async () => {
    const { correctionFileProblem } = await import('../src/loop/workers.js');
    const root = mkdtempSync(join(tmpdir(), 'projectos-correction-file-'));
    try {
      mkdirSync(join(root, 'src', 'subdir'), { recursive: true });
      writeFileSync(join(root, 'src', 'ok.ts'), '');
      writeFileSync(join(root, 'README.md'), '');
      const inspect = () => ({ ignored: false, packageRoot: false });
      expect(correctionFileProblem(root, 'src/subdir', inspect)).toContain('is a directory on disk');
      expect(correctionFileProblem(root, 'src', inspect)).toContain('is a directory on disk');
      expect(correctionFileProblem(root, 'src/ok.ts', inspect)).toBeNull();
      expect(correctionFileProblem(root, 'src/new.ts', inspect)).toBeNull();
      expect(correctionFileProblem(root, 'README.md', inspect)).toBeNull();
      expect(correctionFileProblem(root, 'src/AGENTS.md', inspect)).not.toBeNull();
      expect(correctionFileProblem(root, 'src/.git/config', inspect)).not.toBeNull();
      expect(correctionFileProblem(root, 'src/ok.ts/x.ts', inspect)).toContain('which is a file on disk');
      expect(correctionFileProblem(root, 'README.md/x', inspect)).toContain('which is a file on disk');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('Structured review round 4: one amendment names one set of files', () => {
  const ctx = {
    maximumPaths: ['src/**'], withheldPaths: [] as string[], excludedPaths: [] as string[],
    projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), consumedDecisionIds: [] as string[], attemptsRemaining: 3,
  };
  const req = (requestedPaths: unknown[]) => ({ requestedPaths, projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), decisionId: 'GKDEC-S4' });
  it('COR-02: a path and a path beneath it cannot both be files, so the whole amendment is refused, in either order', () => {
    for (const pair of [['src/new', 'src/new/file.ts'], ['src/new/file.ts', 'src/new']]) {
      const r = authoriseCorrection(req(pair), ctx);
      expect(r.ok, pair.join(' ')).toBe(false);
      if (!r.ok) expect(r.reasons.join(' ')).toContain('[conflicting]');
    }
    expect(authoriseCorrection(req(['src/new', 'src/newer.ts', 'src/new.ts']), ctx).ok).toBe(true);
  });
});

describe('Structured review round 5: Windows spellings', () => {
  const ctx = {
    maximumPaths: ['src/**'], withheldPaths: [] as string[], excludedPaths: [] as string[],
    projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), consumedDecisionIds: [] as string[], attemptsRemaining: 3,
  };
  const req = (requestedPaths: unknown[]) => ({ requestedPaths, projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), decisionId: 'GKDEC-S5' });
  it('SEC-01: an exclusion or a request with a segment ending in a dot is not canonical, and the maximum fails closed', () => {
    for (const bad of ['src/private.', 'src./private', 'src/private./**', 'src..']) {
      expect(isCanonicalExclusionPath(bad), bad).toBe(false);
      expect(correctionMaximumOf(['src/**'], [bad]).state, bad).toBe('malformed');
      expect(correctionMaximumOf(['src/**'], [bad]).maximum, bad).toEqual([]);
    }
    expect(isCanonicalExclusionPath('src/.env')).toBe(true);
    const r = authoriseCorrection(req(['src/private.']), ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reasons.join(' ')).toContain('[invalid syntax]');
  });
  it('COR-01: conflicts are found ignoring case, and two spellings of one name conflict', () => {
    for (const pair of [['src/New', 'src/new/file.ts'], ['src/new/file.ts', 'src/NEW'], ['src/a.ts', 'src/A.ts']]) {
      const r = authoriseCorrection(req(pair), ctx);
      expect(r.ok, pair.join(' ')).toBe(false);
      if (!r.ok) expect(r.reasons.join(' ')).toContain('[conflicting]');
    }
  });
});

describe('Structured review round 6: the approved grant is re-judged before every dispatch that carries it', () => {
  it('SEC-01: a grant whose directory became a link, or a file, no longer holds; an unchanged one does', async () => {
    const { approvedGrantProblem, writePathGrants } = await import('../src/loop/workers.js');
    const root = mkdtempSync(join(tmpdir(), 'projectos-regrant-'));
    const elsewhere = mkdtempSync(join(tmpdir(), 'projectos-regrant-target-'));
    try {
      mkdirSync(join(root, 'docs', 'a'), { recursive: true });
      const inspect = () => ({ ignored: false, packageRoot: false });
      const issued = writePathGrants(root, ['docs/a/'], inspect).grants;
      expect(issued).toEqual(['Write(docs/a/**)', 'Edit(docs/a/**)']);
      expect(approvedGrantProblem(root, ['docs/a/'], inspect, [], { grants: issued })).toBeNull();
      // The directory is replaced by a link to somewhere else between dispatches.
      rmSync(join(root, 'docs', 'a'), { recursive: true });
      symlinkSync(elsewhere, join(root, 'docs', 'a'), 'junction');
      expect(approvedGrantProblem(root, ['docs/a/'], inspect, [], { grants: issued })).toContain('link');
      // ...or by a file.
      rmSync(join(root, 'docs', 'a'), { recursive: true, force: true });
      writeFileSync(join(root, 'docs', 'a'), '');
      expect(approvedGrantProblem(root, ['docs/a/'], inspect, [], { grants: issued })).not.toBeNull();
      // A grant that is now built differently from the one issued does not hold either.
      expect(approvedGrantProblem(root, ['docs/b.md'], inspect, [], { grants: issued })).toContain('no longer the grant issued');
      // A path that became ignored.
      expect(approvedGrantProblem(root, ['docs/c.md'], () => ({ ignored: true, packageRoot: false }), [], { grants: writePathGrants(root, ['docs/c.md'], inspect).grants })).not.toBeNull();
    } finally {
      rmSync(join(root, 'docs', 'a'), { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });
});

describe('Structured review round 8: hard links and directory spellings', () => {
  it('SEC-01: a hard-linked file is refused for correction and fails the approved-grant re-judge, file or beneath a directory', async () => {
    const { approvedGrantProblem, correctionFileProblem, writePathGrants } = await import('../src/loop/workers.js');
    const root = mkdtempSync(join(tmpdir(), 'projectos-hardlink-'));
    try {
      mkdirSync(join(root, 'docs', 'a'), { recursive: true });
      mkdirSync(join(root, 'secret'), { recursive: true });
      writeFileSync(join(root, 'secret', 'key.txt'), 'x');
      writeFileSync(join(root, 'docs', 'a', 'plain.md'), 'x');
      const inspect = () => ({ ignored: false, packageRoot: false });
      const dirGrant = writePathGrants(root, ['docs/a/'], inspect);
      const fileGrant = writePathGrants(root, ['docs/a/alias.md'], inspect);
      expect(approvedGrantProblem(root, ['docs/a/'], inspect, [], dirGrant)).toBeNull();
      expect(correctionFileProblem(root, 'docs/a/plain.md', inspect)).toBeNull();
      linkSync(join(root, 'secret', 'key.txt'), join(root, 'docs', 'a', 'alias.md'));
      expect(correctionFileProblem(root, 'docs/a/alias.md', inspect)).toContain('hard links');
      expect(approvedGrantProblem(root, ['docs/a/'], inspect, [], dirGrant)).toContain('hard links');
      expect(approvedGrantProblem(root, ['docs/a/alias.md'], inspect, [], fileGrant)).toContain('hard links');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('COR-01: one directory spelled two ways across entries is [conflicting]; one spelling is fine', () => {
    const ctx = {
      maximumPaths: ['src/**'], withheldPaths: [] as string[], excludedPaths: [] as string[],
      projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), consumedDecisionIds: [] as string[], attemptsRemaining: 3,
    };
    const req = (requestedPaths: unknown[]) => ({ requestedPaths, projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), decisionId: 'GKDEC-S8' });
    const r = authoriseCorrection(req(['src/New/a.ts', 'src/new/b.ts']), ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reasons.join(' ')).toContain('[conflicting]');
    expect(authoriseCorrection(req(['src/New/a.ts', 'src/New/b.ts']), ctx).ok).toBe(true);
  });
});

describe('Structured review round 9: only a confirmed absence reads as absent', () => {
  it('SEC-01: ENOENT and ENOTDIR confirm absence; any other error does not', async () => {
    const { confirmedAbsent } = await import('../src/loop/workers.js');
    expect(confirmedAbsent(Object.assign(new Error('x'), { code: 'ENOENT' }))).toBe(true);
    expect(confirmedAbsent(Object.assign(new Error('x'), { code: 'ENOTDIR' }))).toBe(true);
    for (const code of ['EACCES', 'EPERM', 'EIO', 'EBUSY', undefined]) {
      expect(confirmedAbsent(Object.assign(new Error('x'), { code })), String(code)).toBe(false);
    }
    expect(confirmedAbsent(null)).toBe(false);
  });
});

describe('Structured review round 14: closure parses the findings it verified', () => {
  it('SEC-01 (round 14): findings are parsed from the text given, so closure parses the bytes it verified', async () => {
    const { parseFindingsText } = await import('../src/loop/session.js');
    expect(parseFindingsText(null, 'f.json')).toEqual({ ok: true, value: { reviews: [], findings: [] } });
    const text = JSON.stringify({ reviews: ['correctness'], findings: [{ id: 'L1', severity: 'LOW', summary: 'tidy', resolved: false }] });
    const r = parseFindingsText(text, 'f.json');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.findings.map((f) => f.id)).toEqual(['L1']);
    expect(parseFindingsText('not json', 'f.json').ok).toBe(false);
    const closure = readFileSync(resolve(__dirname, '../src/commands/closure.ts'), 'utf8');
    expect(closure).toContain('const findings = parseFindingsText(findingsText, findingsPath(root, sessionId));');
    expect(closure).not.toContain('readFindings(sys, root, sessionId)');
  });
});

describe('Structured review round 15: the evidence digests the bytes the loop parses', () => {
  it('SEC-01 (round 15): collectEvidence hashes the records it is given, not a second read', async () => {
    const { collectEvidence } = await import('../src/loop/verification.js');
    const { createHash } = await import('node:crypto');
    const reads: string[] = [];
    const sys = {
      exec: () => ({ code: 0, stdout: '', stderr: '' }),
      readText: (p: string) => { reads.push(p); return 'ON DISK, DIFFERENT'; },
      now: () => '2026-12-22T00:00:00Z',
    } as unknown as Parameters<typeof collectEvidence>[0];
    const brief = { briefId: 'b', repository: { head: 'a'.repeat(40) }, phase: { phaseId: 'PH', requiredReviews: [] } } as unknown as Parameters<typeof collectEvidence>[2]['brief'];
    const findingsText = '{"reviews":[],"findings":[]}';
    const e = collectEvidence(sys, '/r', { sessionId: 's', brief, checks: [], records: { findingsText, effectsText: null } });
    expect(e.findingsSha256).toBe(createHash('sha256').update(findingsText, 'utf8').digest('hex'));
    expect(e.effectsSha256).toBeNull();
    expect(reads).toEqual([]);
  });
});
