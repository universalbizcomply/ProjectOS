/**
 * The correction path, as owner Cards 20a and 20b (22 Dec 2026) changed it.
 *
 * The runner-level behaviour (retry grants, consult-first, the LOW residual ask, the review that still
 * follows it) is exercised in loopRunner.test.ts, where the fake worker and reviewer live. This file pins the
 * pure rules those paths depend on: which LOW-only residuals may be accepted, which verdicts may answer
 * which stop, how a `dir/**` approval is matched, and how an accepted LOW is shown on the closure card.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { decideContinuation, type EffectsRecord, type ReviewFinding, type LoopStop } from '../src/loop/outcome.js';
import { applicableVerdictsFor, applyVerdictToStop, routeStop } from '../src/loop/gatekeeperRouting.js';
import { authoriseCorrection, excludedByScope, implementationPathsNamedIn, overlaps, pathsNamedIn, within } from '../src/loop/correctionBoundary.js';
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

describe('Card 20a/B: approved boundaries match exact files and dir/** entries (correctionBoundary)', () => {
  it('a dir/** entry contains every path strictly beneath it, and not the directory itself', () => {
    expect(within('projectos/agent/src/loop/runner.ts', 'projectos/agent/src/loop/**')).toBe(true);
    expect(within('projectos/agent/src/loop/deep/x.ts', 'projectos/agent/src/loop/**')).toBe(true);
    expect(within('projectos/agent/src/loop', 'projectos/agent/src/loop/**')).toBe(false);
  });

  it('matches on whole segments: a sibling that shares a prefix is outside', () => {
    expect(within('projectos/agent/src/loopy/x.ts', 'projectos/agent/src/loop/**')).toBe(false);
    expect(within('projectos/agent/src/loop-x.ts', 'projectos/agent/src/loop')).toBe(false);
  });

  it('an anchored root file and a plain one are the same file', () => {
    expect(within('./notes.md', 'notes.md')).toBe(true);
    expect(within('notes.md', './notes.md')).toBe(true);
  });

  it('overlaps is symmetric and glob-aware, so a directory that contains a named file overlaps it', () => {
    expect(overlaps('projectos/agent/src/loop/**', 'projectos/agent/src/loop/runner.ts')).toBe(true);
    expect(overlaps('projectos/agent/src/loop/runner.ts', 'projectos/agent/src/loop/**')).toBe(true);
    expect(overlaps('projectos/agent/src/loop/**', 'projectos/agent/src/other.ts')).toBe(false);
    expect(overlaps('projectos/agent/src/loop/**', 'projectos/agent/src/loopy.ts')).toBe(false);
    expect(overlaps('x/**', 'x/**')).toBe(true);
  });

  const ctx = {
    maximumPaths: ['docs/**', 'notes.md'],
    projectId: 'p',
    phaseId: 'PH',
    subjectCommit: 'c'.repeat(40),
    consumedDecisionIds: [] as string[],
    attemptsRemaining: 3,
  };
  const req = (requestedPaths: string[]) => ({ requestedPaths, projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), decisionId: 'GKDEC-1' });

  it('authorises a correction to a file beneath an approved directory, and to an approved file', () => {
    const ok = authoriseCorrection(req(['docs/a.md', 'docs/sub/b.md', 'notes.md']), ctx);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.correction.grants).toContain('Write(docs/a.md)');
  });

  it('refuses a path that only looks like it is inside an approved directory', () => {
    const r = authoriseCorrection(req(['docsx/a.md']), ctx);
    expect(r.ok).toBe(false);
  });

  it('refuses a glob as a requested path, since a grant over a glob is a grant over more than was named', () => {
    expect(authoriseCorrection(req(['docs/**']), ctx).ok).toBe(false);
    expect(authoriseCorrection(req(['docs/*.md']), ctx).ok).toBe(false);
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

describe('COR-01: a file entry matches exactly that file; only a directory entry reaches beneath it', () => {
  const req = (requestedPaths: string[]) => ({ requestedPaths, projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), decisionId: 'GKDEC-COR01' });
  const fileCtx = {
    maximumPaths: ['src/config.ts'],
    projectId: 'p',
    phaseId: 'PH',
    subjectCommit: 'c'.repeat(40),
    consumedDecisionIds: [],
    attemptsRemaining: 3,
  };

  it('a file entry does not authorise a path beneath it', () => {
    expect(within('src/config.ts/extra.ts', 'src/config.ts')).toBe(false);
    expect(within('src/config.ts', 'src/config.ts')).toBe(true);
    expect(authoriseCorrection(req(['src/config.ts/extra.ts']), fileCtx).ok).toBe(false);
    expect(authoriseCorrection(req(['src/config.ts']), fileCtx).ok).toBe(true);
  });

  it('a directory entry still reaches every path beneath it, but not the directory itself', () => {
    expect(within('src/config.ts/extra.ts', 'src/config.ts/**')).toBe(true);
    expect(within('src/config.ts', 'src/config.ts/**')).toBe(false);
  });
});

describe('SEC-01: the exclusion extractor is fail-closed; amendment parsing stays strict', () => {
  it('names an implementation path of any extension, with or without a directory form', () => {
    expect(implementationPathsNamedIn('Edit src/internal.css.')).toEqual(['src/internal.css']);
    expect(implementationPathsNamedIn('Update config/app.yml and db/schema.sql')).toEqual(['config/app.yml', 'db/schema.sql']);
    expect(implementationPathsNamedIn('Work in `src/loop/`')).toEqual(['src/loop']);
    expect(implementationPathsNamedIn('Work in src/loop')).toEqual(['src/loop']);
    expect(implementationPathsNamedIn('touch src/loop/**')).toContain('**');
    expect(implementationPathsNamedIn('see src/x.ts:12')).toEqual(['src/x.ts']);
    expect(implementationPathsNamedIn('plain words only')).toEqual([]);
  });

  it('a glob with no literal directory in front of it excludes everything', () => {
    expect(implementationPathsNamedIn('run **/*.ts')).toContain('**');
    expect(overlaps('src/x.ts', '**')).toBe(true);
  });

  it('the amendment extractor is still strict: a .css is not read as a requested path', () => {
    expect(pathsNamedIn('Edit src/internal.css')).toEqual([]);
  });

  it('the exclusion overlaps in both directions, and never a sibling that only shares a prefix', () => {
    expect(overlaps('src/**', 'src/internal.css')).toBe(true);
    expect(overlaps('src/loop/**', 'src')).toBe(true);
    expect(overlaps('src/loop/**', 'src/other.ts')).toBe(false);
    expect(overlaps('src/loop/**', 'src/loopy.ts')).toBe(false);
  });
});

describe('Codex round 2: single-segment directories are excluded; a glob amendment is never trimmed', () => {
  const ctx = {
    maximumPaths: ['docs/**', 'notes.md'],
    projectId: 'p',
    phaseId: 'PH',
    subjectCommit: 'c'.repeat(40),
    consumedDecisionIds: [] as string[],
    attemptsRemaining: 3,
  };
  const req = (requestedPaths: readonly string[]) => ({ requestedPaths: [...requestedPaths], projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), decisionId: 'GKDEC-R2' });
  it('SEC-01: a root-level directory named as `src/` or `src/**` is excluded, and covers an approved src/**', () => {
    expect(implementationPathsNamedIn('Work in `src/`')).toEqual(['src']);
    expect(implementationPathsNamedIn('touch src/**')).toContain('**');
    expect(implementationPathsNamedIn('touch src*')).toContain('**');
    expect(overlaps('src/**', implementationPathsNamedIn('Work in src/')[0]!)).toBe(true);
    // A plain word with no directory marker is still not a path.
    expect(implementationPathsNamedIn('Work in src')).toEqual([]);
  });

  it('COR-01: a glob in an amendment is extracted whole and refused, never authorised as the plain path inside it', () => {
    expect(pathsNamedIn('Fix `*notes.md` now')).toContain('*notes.md');
    expect(pathsNamedIn('Fix src/**/a.ts')).toEqual(['src/**/a.ts']);
    expect(authoriseCorrection(req(pathsNamedIn('Fix `*notes.md` now')), ctx).ok).toBe(false);
    expect(authoriseCorrection(req(pathsNamedIn('Fix notes.md now')), ctx).ok).toBe(true);
  });
});

describe('Codex round 3: a glob excludes its parent, authority keeps case, amendment paths are whole tokens', () => {
  const ctx = {
    maximumPaths: ['docs/**', 'notes.md', 'src/config.ts'],
    projectId: 'p',
    phaseId: 'PH',
    subjectCommit: 'c'.repeat(40),
    consumedDecisionIds: [] as string[],
    attemptsRemaining: 3,
  };
  const req = (requestedPaths: readonly string[]) => ({ requestedPaths: [...requestedPaths], projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), decisionId: 'GKDEC-R3' });

  it('SEC-01: a glob in the scope excludes its whole parent directory, so no sibling escapes it', () => {
    expect(implementationPathsNamedIn('Edit src/worker*.ts')).toContain('**');
    expect(implementationPathsNamedIn('Edit src/worker[0-9].ts')).toContain('**');
    expect(overlaps('src/workerA.ts', implementationPathsNamedIn('Edit src/worker*.ts')[0]!)).toBe(true);
    expect(implementationPathsNamedIn('Edit *.ts')).toContain('**');
    // A bracket that only wraps a path is not a glob.
    // Round 8: a square bracket is always glob syntax in a scope, so this now excludes everything.
    expect(implementationPathsNamedIn('see [src/x.ts]')).toContain('**');
  });

  it('SEC-02: authority is case-exact, and the grant is issued under the checked spelling', () => {
    expect(within('src/Config.ts', 'src/config.ts')).toBe(false);
    expect(authoriseCorrection(req(['src/Config.ts']), ctx).ok).toBe(false);
    const ok = authoriseCorrection(req(['./src/config.ts']), ctx);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.correction.grants).toEqual(['Edit(src/config.ts)', 'Write(src/config.ts)']);
    // The exclusion side still folds case: matching more only excludes more.
    expect(overlaps('src/Config.ts', 'src/config.ts')).toBe(true);
  });

  it('COR-01: a glob on either side of a path, or a longer name, is never read as the plain path', () => {
    expect(pathsNamedIn('Fix notes.md*')).toEqual(['notes.md*']);
    expect(authoriseCorrection(req(pathsNamedIn('Fix notes.md*')), ctx).ok).toBe(false);
    expect(authoriseCorrection(req(pathsNamedIn('Fix *notes.md')), ctx).ok).toBe(false);
    // Round 9: only a token ENDING in an allowed extension is a request, so this names nothing.
    expect(pathsNamedIn('Fix docs/a.md.bak')).toEqual([]);
    // Inside the approved docs/**, so it is authorised, but only as itself, never as docs/a.md.
    // Refused for naming nothing, and never read as docs/a.md.
    expect(authoriseCorrection(req(pathsNamedIn('Fix docs/a.md.bak')), ctx).ok).toBe(false);
    expect(authoriseCorrection(req(pathsNamedIn('Fix src/config.ts.bak')), ctx).ok).toBe(false);
    expect(pathsNamedIn('Fix docs/a.md, then docs/b.md.')).toEqual(['docs/a.md', 'docs/b.md']);
    expect(pathsNamedIn('see docs/a.md:12')).toEqual(['docs/a.md']);
  });
});

describe('Codex round 4: root files stay anchored, dot segments cannot hide a path, a trailing ? is a wildcard', () => {
  const ctx = {
    maximumPaths: ['./README.md', 'notes.md', 'src/config.ts', 'docs/**'],
    projectId: 'p',
    phaseId: 'PH',
    subjectCommit: 'c'.repeat(40),
    consumedDecisionIds: [] as string[],
    attemptsRemaining: 3,
  };
  const req = (requestedPaths: readonly string[]) => ({ requestedPaths: [...requestedPaths], projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), decisionId: 'GKDEC-R4' });

  it('SEC-01: a root file is granted anchored, as writePathGrants anchors it, never as a bare name', () => {
    for (const asked of ['README.md', './README.md']) {
      const ok = authoriseCorrection(req([asked]), ctx);
      expect(ok.ok).toBe(true);
      if (ok.ok) expect(ok.correction.grants).toEqual(['Edit(./README.md)', 'Write(./README.md)']);
    }
    const nested = authoriseCorrection(req(['docs/sub/a.md']), ctx);
    if (nested.ok) expect(nested.correction.grants).toEqual(['Edit(docs/sub/a.md)', 'Write(docs/sub/a.md)']);
    expect(nested.ok).toBe(true);
  });

  it('SEC-02: dot segments and repeated slashes normalise away on both sides', () => {
    expect(overlaps('src/config.ts', implementationPathsNamedIn('Edit src/./config.ts')[0]!)).toBe(true);
    expect(overlaps('src/config.ts', 'src//config.ts')).toBe(true);
    // Round 6: a request that needs normalising is refused, never normalised into an approved path.
    expect(authoriseCorrection(req(['src/./config.ts']), ctx).ok).toBe(false);
    expect(authoriseCorrection(req(['src//config.ts']), ctx).ok).toBe(false);
    expect(authoriseCorrection(req(['src/../src/config.ts']), ctx).ok).toBe(false);
    expect(authoriseCorrection(req(['~/notes.md']), ctx).ok).toBe(false);
  });

  it('COR-01: a trailing ? is kept as a wildcard and the request is refused', () => {
    expect(pathsNamedIn('Fix notes.md?')).toEqual(['notes.md?']);
    expect(authoriseCorrection(req(pathsNamedIn('Fix notes.md?')), ctx).ok).toBe(false);
    expect(implementationPathsNamedIn('Edit src/x.ts?')).toContain('**');
    expect(pathsNamedIn('Fix notes.md!')).toEqual(['notes.md']);
  });
});

describe('Design pass after round 4: allow-listed characters, package-relative and root-anchored scope names', () => {
  const ctx = {
    maximumPaths: ['docs/**', './README.md'],
    projectId: 'p',
    phaseId: 'PH',
    subjectCommit: 'c'.repeat(40),
    consumedDecisionIds: [] as string[],
    attemptsRemaining: 3,
  };
  const req = (requestedPaths: readonly string[]) => ({ requestedPaths: [...requestedPaths], projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), decisionId: 'GKDEC-DP' });

  it('refuses any requested path with a character outside the plain path set', () => {
    for (const bad of ['docs/a).md', 'docs/(a).md', '!docs/a.md', 'docs/#a.md', 'docs/a b.md', 'docs/a\u200b.md', 'docs/~a.md', 'docs/a%2e.md']) {
      expect(authoriseCorrection(req([bad]), ctx).ok).toBe(false);
    }
    expect(authoriseCorrection(req(['docs/a-b_c.v2.md']), ctx).ok).toBe(true);
    expect(authoriseCorrection(req(['docs\\sub\\a.md']), ctx).ok).toBe(true);
  });

  it('a scope name relative to a package still excludes the repository-relative entry', () => {
    expect(overlaps('projectos/agent/src/planApproval.ts', 'planApproval.ts')).toBe(true);
    expect(overlaps('projectos/agent/src/**', 'src/loop/runner.ts')).toBe(true);
    expect(overlaps('projectos/host/core/src/ipc.rs', 'host/core')).toBe(true);
    // Segment-aligned only.
    expect(overlaps('projectos/agent-secrets/x.ts', 'agent/x.ts')).toBe(false);
    expect(overlaps('projectos/agent/src/loopy.ts', 'loop')).toBe(false);
  });

  it('a scope name written from the repository root with a leading slash still excludes', () => {
    expect(implementationPathsNamedIn('Edit /projectos/agent/src/loop/')).toEqual(['projectos/agent/src/loop']);
    expect(overlaps('projectos/agent/src/loop/**', '/projectos/agent/src/loop')).toBe(true);
  });
});

describe('Codex round 5: explicitly relative single segments are excluded; extraction never decides what a glob is', () => {
  const ctx = {
    maximumPaths: ['docs/**', 'notes.md', './README.md'],
    projectId: 'p',
    phaseId: 'PH',
    subjectCommit: 'c'.repeat(40),
    consumedDecisionIds: [] as string[],
    attemptsRemaining: 3,
  };
  const req = (requestedPaths: readonly string[]) => ({ requestedPaths: [...requestedPaths], projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), decisionId: 'GKDEC-R5' });

  it('SEC-01: ./src and /src exclude an approved src/**', () => {
    expect(implementationPathsNamedIn('Work in ./src')).toEqual(['src']);
    expect(implementationPathsNamedIn('Work in /src')).toEqual(['src']);
    expect(implementationPathsNamedIn('Work in .\\src')).toEqual(['src']);
    expect(overlaps('src/**', implementationPathsNamedIn('Work in ./src')[0]!)).toBe(true);
  });

  it('COR-01: extended globs and alternations are extracted whole and refused', () => {
    for (const glob of ['*(notes.md)', '?(notes.md)', '+(notes.md)', '@(notes.md)', '!(notes.md)', '*(a.md|notes.md)', '{a.md,notes.md}', '[n]otes.md', 'notes.m[d]']) {
      const named = pathsNamedIn(`Fix ${glob} now`);
      expect(authoriseCorrection(req(named), ctx).ok, glob).toBe(false);
    }
  });

  it('ordinary prose still names its paths', () => {
    expect(pathsNamedIn('Fix notes.md (see docs/a.md), then README.md.')).toEqual(['notes.md', 'docs/a.md', 'README.md']);
    expect(pathsNamedIn('(notes.md)')).toEqual(['notes.md']);
    const ok = authoriseCorrection(req(pathsNamedIn('Fix notes.md (see docs/a.md).')), ctx);
    expect(ok.ok).toBe(true);
  });
});

describe('Before round 6: scope alternations and extended globs are globs, not separators', () => {
  it('excludes everything an alternation could name', () => {
    expect(implementationPathsNamedIn('Edit @(src|lib)/x.ts')).toContain('**');
    expect(implementationPathsNamedIn('Edit pkg/@(src|lib)/x.ts')).toContain('pkg');
    expect(implementationPathsNamedIn('Edit pkg/*(a|b).ts')).toContain('pkg');
    // A bracket that only wraps a path is still not a glob.
    expect(implementationPathsNamedIn('(see src/x.ts)')).toEqual(['src/x.ts']);
    expect(implementationPathsNamedIn('see (src/loop/).')).toEqual(['src/loop']);
  });
});

describe('Codex round 6: location suffixes cannot hide a scope file; a request must already be canonical', () => {
  const ctx = {
    maximumPaths: ['docs/**', 'notes.md', 'src/config.ts'],
    projectId: 'p',
    phaseId: 'PH',
    subjectCommit: 'c'.repeat(40),
    consumedDecisionIds: [] as string[],
    attemptsRemaining: 3,
  };
  const req = (requestedPaths: readonly string[]) => ({ requestedPaths: [...requestedPaths], projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), decisionId: 'GKDEC-R6' });
  const excluded = (entry: string, scope: string) => excludedByScope(entry, scope, implementationPathsNamedIn(scope));

  it('SEC-01: a scope naming a file with a location suffix withholds that file', () => {
    for (const scope of ['Edit src/config.ts#L10', 'Edit src/config.ts:10-20', 'Edit src/config.ts@main', 'Edit config.ts#L10-L20', 'see \'src/config.ts\'s header']) {
      expect(excluded('src/config.ts', scope), scope).toBe(true);
    }
    expect(excluded('projectos/agent/src/loop/**', 'Edit src/loop#readme')).toBe(true);
  });

  it('a file entry is withheld whenever its name appears in the scope as plain text', () => {
    expect(excludedByScope('src/Config.ts', 'the CONFIG.TS reader', [])).toBe(true);
    expect(excludedByScope('src/config.ts', 'nothing relevant here', [])).toBe(false);
    // Directory entries are not matched by a bare word: their own names are common words.
    expect(excludedByScope('projectos/agent/test/**', 'their tests', [])).toBe(false);
  });

  it('COR-01: traversal and dot segments are refused, not trimmed or normalised away', () => {
    for (const asked of ['Fix notes.md/..', 'Fix notes.md/.', 'Fix notes.md/../notes.md', 'Fix ./notes.md/.']) {
      expect(authoriseCorrection(req(pathsNamedIn(asked)), ctx).ok, asked).toBe(false);
    }
    expect(pathsNamedIn('Fix notes.md.')).toEqual(['notes.md']);
    expect(pathsNamedIn('Fix notes.md).')).toEqual(['notes.md']);
    expect(authoriseCorrection(req(['./notes.md']), ctx).ok).toBe(true);
    expect(authoriseCorrection(req(['docs/']), ctx).ok).toBe(false);
  });
});

describe('Codex round 7: no quoting hides a scope path; no separator splits an amendment glob', () => {
  const ctx = {
    maximumPaths: ['docs/**', 'notes.md', 'src/**'],
    projectId: 'p',
    phaseId: 'PH',
    subjectCommit: 'c'.repeat(40),
    consumedDecisionIds: [] as string[],
    attemptsRemaining: 3,
  };
  const req = (requestedPaths: readonly string[]) => ({ requestedPaths: [...requestedPaths], projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), decisionId: 'GKDEC-R7' });
  const excluded = (entry: string, scope: string) => excludedByScope(entry, scope, implementationPathsNamedIn(scope));

  it('SEC-01: a scope path in any quotes or next to any character still excludes the approved directory', () => {
    for (const scope of ['Edit \u201Csrc/config.ts\u201D', 'Edit \u2018src/config.ts\u2019', 'Edit «src/config.ts»', 'Edit \u300Csrc/config.ts\u300D', 'Edit src/config.ts\u00A0now', 'see\u2014src/config.ts']) {
      expect(excluded('src/**', scope), scope).toBe(true);
    }
  });

  it('COR-01: brace, class and extended-glob groups stay whole and are refused', () => {
    for (const asked of ['Fix {foo,notes.md,bar}', 'Fix {foo, notes.md}', 'Fix *(foo | notes.md)', 'Fix [ab, notes.md]', 'Fix @(x,notes.md)', 'Fix {notes.md']) {
      expect(authoriseCorrection(req(pathsNamedIn(asked)), ctx).ok, asked).toBe(false);
    }
  });

  it('ordinary prose, including typographic quotes and parentheses, still names its paths', () => {
    expect(pathsNamedIn('Fix \u201Cnotes.md\u201D and (see docs/a.md), then src/b.ts.')).toEqual(['notes.md', 'docs/a.md', 'src/b.ts']);
    expect(authoriseCorrection(req(pathsNamedIn('Fix \u201Cnotes.md\u201D (see docs/a.md).')), ctx).ok).toBe(true);
  });
});

describe('Codex round 8: scope brackets are always globs; any path-like glob refuses the whole amendment', () => {
  const ctx = {
    maximumPaths: ['docs/**', 'notes.md', 'a/**'],
    projectId: 'p',
    phaseId: 'PH',
    subjectCommit: 'c'.repeat(40),
    consumedDecisionIds: [] as string[],
    attemptsRemaining: 3,
  };
  const req = (requestedPaths: readonly string[]) => ({ requestedPaths: [...requestedPaths], projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), decisionId: 'GKDEC-R8' });
  const excluded = (entry: string, scope: string) => excludedByScope(entry, scope, implementationPathsNamedIn(scope));

  it('SEC-01: a bracket or brace pattern in the scope excludes everything it could cover', () => {
    for (const scope of ['Edit [ab]', 'Edit {a,b}', 'Edit [a]/config.ts', 'Edit {a}']) {
      expect(excluded('a/**', scope), scope).toBe(true);
    }
    // Parentheses that only wrap prose are still prose.
    expect(excluded('a/**', '(see docs/x.md)')).toBe(false);
  });

  it('COR-01: a path-like glob anywhere in the amendment refuses it, even beside a permitted file', () => {
    for (const asked of ['Fix docs/notes.md and src/**', 'Fix docs/notes.md and a/*', 'Fix notes.md, also [ab]', 'Fix notes.md and {a,b}', 'Fix notes.md and *.yml', 'Fix notes.md and @(a)']) {
      expect(authoriseCorrection(req(pathsNamedIn(asked)), ctx).ok, asked).toBe(false);
    }
  });

  it('round 9: markdown emphasis is refused too (fail-closed); plain prose is authorised', () => {
    expect(authoriseCorrection(req(pathsNamedIn('**Fix the bug** in notes.md.')), ctx).ok).toBe(false);
    expect(authoriseCorrection(req(pathsNamedIn('Fix the bug in notes.md.')), ctx).ok).toBe(true);
  });
});

describe('Codex round 9: whole-text rules, nothing left to spell around', () => {
  const ctx = {
    maximumPaths: ['docs/**', 'notes.md', 'src/**'],
    projectId: 'p',
    phaseId: 'PH',
    subjectCommit: 'c'.repeat(40),
    consumedDecisionIds: [] as string[],
    attemptsRemaining: 3,
  };
  const req = (requestedPaths: readonly string[]) => ({ requestedPaths: [...requestedPaths], projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), decisionId: 'GKDEC-R9' });
  const excluded = (entry: string, scope: string) => excludedByScope(entry, scope, implementationPathsNamedIn(scope));

  it('SEC-01: any wildcard or group syntax anywhere in a scope excludes everything, whatever surrounds it', () => {
    for (const scope of ['Edit \u300Csrc/worker*.ts\u300D', 'Edit \u201Csrc/x?.ts\u201D', 'Edit src\\worker[0-9].ts', 'a|b', 'Edit @(src)/x.ts', 'Edit {a}']) {
      expect(excluded('src/workerA.ts', scope), scope).toBe(true);
      expect(excluded('src/**', scope), scope).toBe(true);
    }
  });

  it('COR-01: any wildcard or group syntax anywhere in an amendment refuses it, beside any permitted file', () => {
    for (const asked of ['Fix notes.md and src\\**', 'Fix notes.md and ./*', 'Fix notes.md and *', 'Fix notes.md, why?', 'Fix notes.md and [x]', 'Fix notes.md and {x}', 'Fix notes.md and +(x)', 'Fix notes.md and \u300Csrc/**\u300D']) {
      expect(authoriseCorrection(req(pathsNamedIn(asked)), ctx).ok, asked).toBe(false);
    }
  });

  it('plain prose still works: paths in quotes, parentheses, with line numbers, at sentence end', () => {
    const named = pathsNamedIn('Fix \u201Cnotes.md\u201D (line 3), docs/a.md:12 and src/b.ts.');
    expect(named).toEqual(['notes.md', 'docs/a.md', 'src/b.ts']);
    expect(authoriseCorrection(req(named), ctx).ok).toBe(true);
  });
});

describe('Codex round 10: sentence-ending directories are excluded; any traversal or absolute path refuses the amendment', () => {
  const ctx = {
    maximumPaths: ['docs/**', 'notes.md', 'src/**'],
    projectId: 'p',
    phaseId: 'PH',
    subjectCommit: 'c'.repeat(40),
    consumedDecisionIds: [] as string[],
    attemptsRemaining: 3,
  };
  const req = (requestedPaths: readonly string[]) => ({ requestedPaths: [...requestedPaths], projectId: 'p', phaseId: 'PH', subjectCommit: 'c'.repeat(40), decisionId: 'GKDEC-R10' });
  const excluded = (entry: string, scope: string) => excludedByScope(entry, scope, implementationPathsNamedIn(scope));

  it('SEC-01: a directory at the end of a sentence still excludes the approved entry', () => {
    for (const scope of ['Implement src/.', 'Implement src/...', 'Implement ./src.', 'Work in src/, then stop.']) {
      expect(excluded('src/**', scope), scope).toBe(true);
    }
  });

  it('COR-01: a traversal or absolute path anywhere refuses the amendment, with or without an extension', () => {
    for (const asked of ['Fix docs/notes.md and ../private/config', 'Fix notes.md and /etc/hosts', 'Fix notes.md and ~/x', 'Fix notes.md and C:/x', 'Fix notes.md and ..\\x', 'Fix notes.md and docs/../../x']) {
      expect(authoriseCorrection(req(pathsNamedIn(asked)), ctx).ok, asked).toBe(false);
    }
    expect(authoriseCorrection(req(pathsNamedIn('Fix docs/notes.md, and/or notes.md.')), ctx).ok).toBe(true);
  });
});
