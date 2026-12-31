/**
 * Required checks, evidence, and the decision that follows them.
 *
 * The ordering assertions are the point. Each one encodes a way an autonomous loop kills someone's
 * afternoon: a green run that touched production being carried forward; a security finding masked by
 * a failing test that gets retried first; a missing validator counted as a skip; a review nobody did
 * counted as passed.
 *
 * Created in PROJECTOS-RECOVERY-AUTONOMOUS-LOOP1A.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { requiredChecks, runChecks, collectEvidence, redact, MAX_OUTPUT_CHARS, VALIDATOR_RUNNER } from '../src/loop/verification.js';
import {
  decideContinuation,
  blockingFindings,
  protectedEffects,
  MAX_CORRECTION_ATTEMPTS,
  PROTECTED_EFFECT_FIELDS,
  type EffectsRecord,
  type ReviewFinding,
} from '../src/loop/outcome.js';
import { buildWorkerBrief, type WorkerBrief } from '../src/loop/brief.js';
import type { ValidatorPin } from '../src/loop/pinnedValidators.js';
import type { GovernedContext } from '../src/governedContext.js';
import type { RepositoryObservation } from '../src/loop/observation.js';
import type { System, ExecResult } from '../src/system.js';
import type { CheckResult } from '../src/loop/verification.js';
import type { ProjectConfig } from '@projectos/core';

const ROOT = '/proj';
const BASE = 'd'.repeat(40);
const PHASE = 'PROJECTOS-RECOVERY-AUTONOMOUS-LOOP1A';

function realConfig(): ProjectConfig {
  return JSON.parse(
    readFileSync(resolve(__dirname, '../../../.projectops/project-config.json'), 'utf8'),
  ) as ProjectConfig;
}

function realPlan(): Record<string, unknown> {
  return JSON.parse(
    readFileSync(resolve(__dirname, '../../state/projectos-recovery.plan.json'), 'utf8'),
  ) as Record<string, unknown>;
}

const OBSERVED: RepositoryObservation = {
  root: ROOT,
  branch: 'projectos-recovery-phase4-prep',
  head: BASE,
  remote: 'universalbizcomply/ProjectOS',
  clean: true,
  dirtyPaths: [],
};

function context(planOverride: Record<string, unknown> = {}): GovernedContext {
  const config = realConfig();
  return {
    config,
    plan: { ...realPlan(), ...planOverride },
    projectId: config.projectId,
    planPath: 'projectos/state/projectos-recovery.plan.json',
    currentStatePath: null,
  };
}

/** Record paths the loop derives; addressing only, never instruction. */
const RECORDS = {
  briefPath: `${ROOT}/.projectops/execution/s1.brief.json`,
  findingsPath: `${ROOT}/.projectops/execution/s1.findings.json`,
  effectsPath: `${ROOT}/.projectops/execution/s1.effects.json`,
  evidencePath: `${ROOT}/.projectops/execution/s1.evidence.json`,
};

function brief(phaseId = PHASE, planOverride: Record<string, unknown> = {}): WorkerBrief {
  const r = buildWorkerBrief(context(planOverride), phaseId, OBSERVED, '2026-08-11T18:00:00Z', RECORDS);
  if (!r.ok) throw new Error(r.problems.join('; '));
  return r.brief;
}

interface SysOpts {
  readonly files?: readonly string[];
  readonly exec?: (cmd: string, args: readonly string[]) => ExecResult;
}

function fakeSystem(opts: SysOpts = {}) {
  const present = new Set(opts.files ?? []);
  const calls: { cmd: string; args: readonly string[] }[] = [];
  const sys: System & { calls: typeof calls } = {
    calls,
    cwd: () => ROOT,
    now: () => '2026-08-11T18:30:00Z',
    readText: () => null,
    writeText: () => undefined,
    exists: (p) => present.has(p),
    listDir: () => [],
    createExclusive: () => true,
    removeFile: () => true,
    renameFile: () => true,
    exec: (cmd, args) => {
      calls.push({ cmd, args });
      return opts.exec === undefined ? { code: 0, stdout: '', stderr: '' } : opts.exec(cmd, args);
    },
  };
  return sys;
}

/** A pin as `pinValidators` returns it for a base commit holding validate-all. */
const PIN: ValidatorPin = {
  ok: true,
  commit: 'a'.repeat(40),
  loader: '/pin/pinned-loader.cjs',
  files: new Set(['projectos/validators/validate-all.cjs']),
  dir: '/pin',
};

describe('requiredChecks', () => {
  it('takes the validator list from the approved plan, not from the loop', () => {
    const sys = fakeSystem({ files: [`${ROOT}/projectos/validators/validate-all.cjs`] });
    const checks = requiredChecks(sys, ROOT, brief(), [], PIN);
    expect(checks.map((c) => c.id)).toEqual(brief().phase.requiredValidators);
    expect(checks[0].args).toEqual(['--require', PIN.ok ? PIN.loader : '', `${ROOT}/projectos/validators/validate-all.cjs`]);
    expect(checks[0].unrunnable).toBeNull();
  });

  it('adds the project’s own suites after the plan’s validators, and never instead of them', () => {
    const sys = fakeSystem({ files: [`${ROOT}/projectos/validators/validate-all.cjs`] });
    const checks = requiredChecks(sys, ROOT, brief(), [
      { id: 'agent-tests', kind: 'test', command: 'C:/Program Files/nodejs/npm.cmd', args: ['test'] },
    ], PIN);
    expect(checks.map((c) => `${c.kind}:${c.id}`)).toEqual(['validator:validate-all', 'test:agent-tests']);
  });

  it('a configured check with a bare command cannot run, and so has not passed', () => {
    const sys = fakeSystem({ files: [`${ROOT}/projectos/validators/validate-all.cjs`] });
    const specs = requiredChecks(sys, ROOT, brief(), [{ id: 'agent-tests', kind: 'test', command: 'npm', args: ['test'] }], PIN);
    const results = runChecks(sys, ROOT, specs);
    expect(results[1].passed).toBe(false);
    expect(results[1].output).toContain('not an absolute path');
    // Only the validator was executed; the unsafe command never reached a spawn.
    expect(sys.calls).toHaveLength(1);
  });

  /**
   * `requiredValidators` is a plain array of strings in a FILE the worker this loop spawns can write
   * to, and the plan schema constrains it no further. `../../../../payload` resolves out of the
   * validators directory at the syscall boundary, and its exit code would be recorded as a required
   * validator that passed. Security review, HIGH.
   */
  it('refuses to turn a traversing validator name into a path', () => {
    const phases = (realPlan()['phases'] as Record<string, unknown>[]).map((p) =>
      p['phaseId'] === PHASE ? { ...p, requiredValidators: ['../../../../tmp/payload'] } : p,
    );
    const sys = fakeSystem({ files: [] });
    const specs = requiredChecks(sys, ROOT, brief(PHASE, { phases }), [], PIN);
    expect(specs[0].unrunnable).toContain('not a plain validator name');
    const results = runChecks(sys, ROOT, specs);
    expect(results[0].passed).toBe(false);
    expect(sys.calls).toHaveLength(0);
  });

  it('refuses a validator name carrying a separator or a dot segment', () => {
    const sys = fakeSystem({ files: [] });
    for (const name of ['a/b', 'a\\b', '..', 'valid.name', '']) {
      const phases = (realPlan()['phases'] as Record<string, unknown>[]).map((p) =>
        p['phaseId'] === PHASE ? { ...p, requiredValidators: [name] } : p,
      );
      const specs = requiredChecks(sys, ROOT, brief(PHASE, { phases }), [], PIN);
      expect(specs[0].unrunnable, name).toContain('not a plain validator name');
    }
  });

  /**
   * PROJECTOS-FINISH-WRITEPATHS1A: every validator runs from the phase's base commit. One the phase itself
   * added, and every one when the base commit cannot be pinned, cannot run — and so has not passed.
   */
  it('a validator absent from the base commit cannot judge the phase, even when the working tree has it', () => {
    const sys = fakeSystem({ files: [`${ROOT}/projectos/validators/validate-all.cjs`] });
    const specs = requiredChecks(sys, ROOT, brief(), [], { ...PIN, files: new Set<string>() });
    expect(specs[0].unrunnable).toContain("not in the phase's base commit");
    expect(runChecks(sys, ROOT, specs)[0].passed).toBe(false);
    expect(sys.calls).toHaveLength(0);
  });

  it('a base commit that could not be pinned leaves every validator unrunnable — never run unpinned', () => {
    const sys = fakeSystem({ files: [`${ROOT}/projectos/validators/validate-all.cjs`] });
    const specs = requiredChecks(sys, ROOT, brief(), [], { ok: false, commit: 'a'.repeat(40), problem: 'git could not list it' });
    expect(specs[0].unrunnable).toContain("cannot be run from the phase's base commit: git could not list it");
    expect(runChecks(sys, ROOT, specs)[0].passed).toBe(false);
    expect(sys.calls).toHaveLength(0);
  });

  it('a validator the plan names but the repository lacks FAILS — it is never a skip', () => {
    const sys = fakeSystem({ files: [] });
    const results = runChecks(sys, ROOT, requiredChecks(sys, ROOT, brief(), [], PIN));
    expect(results.every((r) => !r.passed)).toBe(true);
    expect(results[0].output).toContain('does not exist');
    // Nothing was executed, so a missing validator cannot be mistaken for one that ran.
    expect(sys.calls).toHaveLength(0);
  });
});

describe('runChecks', () => {
  const script = `${ROOT}/projectos/validators/validate-all.cjs`;

  it('passes on exit code 0 and runs the resolved script through an ABSOLUTE node', () => {
    const sys = fakeSystem({ files: [script], exec: () => ({ code: 0, stdout: '127 PASS', stderr: '' }) });
    const results = runChecks(sys, ROOT, requiredChecks(sys, ROOT, brief(), [], PIN));
    expect(results[0].passed).toBe(true);
    expect(sys.calls[0]).toEqual({ cmd: VALIDATOR_RUNNER, args: ['--require', PIN.ok ? PIN.loader : '', script] });
  });

  /**
   * A bare `node` would resolve against the governed checkout before PATH on Windows, letting a
   * `node.exe` committed to a repository decide whether that repository's validators passed.
   */
  it('never spawns a bare command name to run a validator', () => {
    const sys = fakeSystem({ files: [script], exec: () => ({ code: 0, stdout: '', stderr: '' }) });
    runChecks(sys, ROOT, requiredChecks(sys, ROOT, brief(), [], PIN));
    expect(sys.calls[0].cmd).not.toBe('node');
    expect(/^([A-Za-z]:[\\/]|\/)/.test(sys.calls[0].cmd)).toBe(true);
  });

  it('fails on any non-zero exit and keeps the output', () => {
    const sys = fakeSystem({ files: [script], exec: () => ({ code: 1, stdout: 'FAIL x', stderr: 'boom' }) });
    const results = runChecks(sys, ROOT, requiredChecks(sys, ROOT, brief(), [], PIN));
    expect(results[0].passed).toBe(false);
    expect(results[0].output).toContain('FAIL x');
    expect(results[0].output).toContain('boom');
  });

  it('redacts credential-shaped output before it reaches the durable evidence record', () => {
    const sys = fakeSystem({
      files: [script],
      exec: () => ({ code: 1, stdout: 'ANTHROPIC_API_KEY=sk-ant-live-abc123\nplain line', stderr: 'token: hunter2' }),
    });
    const results = runChecks(sys, ROOT, requiredChecks(sys, ROOT, brief(), [], PIN));
    expect(results[0].output).not.toContain('sk-ant-live-abc123');
    expect(results[0].output).not.toContain('hunter2');
    expect(results[0].output).toContain('<redacted>');
    expect(results[0].output).toContain('plain line');
  });

  it('redact leaves ordinary output alone', () => {
    expect(redact('42 modules, 42 PASS, 0 FAIL')).toBe('42 modules, 42 PASS, 0 FAIL');
  });

  it('bounds the output it keeps rather than swallowing a huge log', () => {
    const sys = fakeSystem({
      files: [script],
      exec: () => ({ code: 1, stdout: 'y'.repeat(MAX_OUTPUT_CHARS * 2), stderr: '' }),
    });
    const results = runChecks(sys, ROOT, requiredChecks(sys, ROOT, brief(), [], PIN));
    expect(results[0].output.length).toBeLessThan(MAX_OUTPUT_CHARS + 200);
    expect(results[0].output).toContain('truncated');
  });

  it('keeps the start AND the end of long output, so a failure a test runner prints last is not lost (demo run 5)', () => {
    const passing = Array.from({ length: 200 }, (_, i) => `\u001b[32m✓\u001b[39m test/file${i}.test.ts (10 tests)`).join('\n');
    const failure = ' FAIL  test/inboxExecutor.test.ts > reads a bundle header\nAssertionError: expected { …(2) } to be null\n Tests  1 failed | 238 passed (239)';
    const sys = fakeSystem({ files: [script], exec: () => ({ code: 1, stdout: `RUN v2.1.9\n${passing}\n${failure}`, stderr: '' }) });
    const output = runChecks(sys, ROOT, requiredChecks(sys, ROOT, brief(), [], PIN))[0].output;
    expect(output.length).toBeLessThan(MAX_OUTPUT_CHARS + 200);
    expect(output.startsWith('RUN v2.1.9')).toBe(true);
    expect(output).toContain('AssertionError: expected { …(2) } to be null');
    expect(output).toContain('Tests  1 failed | 238 passed (239)');
    expect(output).toMatch(/characters omitted here/);
    // Colour codes are dropped; the text they coloured is kept.
    expect(output).not.toContain('\u001b[');
    expect(output).toContain('✓ test/file0.test.ts');
  });
});

describe('collectEvidence', () => {
  function gitSystem(map: Readonly<Record<string, ExecResult>>) {
    return fakeSystem({
      exec: (_cmd, args) => {
        const key = args.join(' ');
        for (const [k, v] of Object.entries(map)) if (key.includes(k)) return v;
        return { code: 1, stdout: '', stderr: `unexpected: ${key}` };
      },
    });
  }

  it('measures change from the commit the brief was bound to, not from HEAD', () => {
    const sys = gitSystem({
      'rev-parse HEAD': { code: 0, stdout: `${'e'.repeat(40)}\n`, stderr: '' },
      [`diff --name-only ${BASE}..HEAD`]: { code: 0, stdout: 'src/a.ts\nsrc/b.ts\n', stderr: '' },
      'status --porcelain': { code: 0, stdout: ' M src/c.ts\n', stderr: '' },
      'diff --stat': { code: 0, stdout: ' 3 files changed\n', stderr: '' },
    });
    const ev = collectEvidence(sys, ROOT, { sessionId: 's1', brief: brief(), checks: [] });
    expect(ev.baseHead).toBe(BASE);
    expect(ev.currentHead).toBe('e'.repeat(40));
    expect(ev.changedFiles).toEqual(['src/a.ts', 'src/b.ts', 'src/c.ts']);
    expect(ev.diffStat).toContain('3 files changed');
  });

  it('carries the memory each check ran under into the evidence record', () => {
    const sys = gitSystem({ 'rev-parse HEAD': { code: 0, stdout: `${BASE}\n`, stderr: '' } });
    const check: CheckResult = {
      id: 'core-tests',
      kind: 'test',
      passed: true,
      exitCode: 0,
      output: '',
      at: '2026-08-11T18:00:00Z',
      memoryBefore: { freeMB: 5000, totalMB: 16384 },
      memoryAfter: { freeMB: 4000, totalMB: 16384 },
    };
    const ev = collectEvidence(sys, ROOT, { sessionId: 's1', brief: brief(), checks: [check] });
    expect(JSON.parse(JSON.stringify(ev)).checks[0]).toMatchObject({
      memoryBefore: { freeMB: 5000, totalMB: 16384 },
      memoryAfter: { freeMB: 4000, totalMB: 16384 },
    });
  });

  it('says so when the diff cannot be read instead of reporting no change', () => {
    const sys = gitSystem({ 'rev-parse HEAD': { code: 0, stdout: `${'e'.repeat(40)}\n`, stderr: '' } });
    const ev = collectEvidence(sys, ROOT, { sessionId: 's1', brief: brief(), checks: [] });
    expect(ev.diffStat).toContain('could not be read');
  });

  it('records the reviews the plan requires without claiming they ran', () => {
    const sys = gitSystem({ 'rev-parse HEAD': { code: 0, stdout: `${BASE}\n`, stderr: '' } });
    const ev = collectEvidence(sys, ROOT, { sessionId: 's1', brief: brief(), checks: [] });
    expect(ev.requiredReviews).toEqual(brief().phase.requiredReviews);
  });
});

/* ------------------------------------------------------------------------------------------- */

const PASS = { id: 'validate-all', kind: 'validator' as const, passed: true, exitCode: 0, output: '', at: 'now' };
const FAIL = { ...PASS, passed: false, exitCode: 1, output: 'FAIL' };

function finding(severity: ReviewFinding['severity'], resolved = false): ReviewFinding {
  return { id: `F-${severity}`, severity, category: 'correctness', summary: 'a thing', resolved };
}

/** A complete attestation: all six effects stated, all false. Nothing less is an attestation. */
function attested(over: Partial<EffectsRecord> = {}): EffectsRecord {
  return {
    productionTouched: false,
    deploymentOccurred: false,
    databaseMutationOccurred: false,
    externalSendOccurred: false,
    paymentOccurred: false,
    rawSecretStored: false,
    ...over,
  };
}

/**
 * Everything green: checks pass, both required reviews recorded, and an effects attestation that
 * says nothing protected happened. `effects: {}` is an ATTESTATION; `effects: null` is silence, and
 * the two are deliberately not the same thing.
 */
function greenInput(over: Partial<Parameters<typeof decideContinuation>[0]> = {}) {
  const b = brief();
  return {
    brief: b,
    checks: [PASS],
    findings: [] as ReviewFinding[],
    effects: attested() as EffectsRecord | null,
    reviewsRecorded: [...b.phase.requiredReviews],
    attemptsSpent: 0,
    ...over,
  };
}

describe('decideContinuation', () => {
  /**
   * The first cut of this module read an ABSENT attestation as "no protected effect occurred", which
   * made the PROTECTED_EFFECT branch below unreachable on every real run — nothing had written the
   * record yet. Found by security review as CRITICAL.
   */
  it('stops when the run attested nothing — absence is not innocence', () => {
    const d = decideContinuation(greenInput({ effects: null }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') expect(d.reason.code).toBe('EFFECTS_NOT_ATTESTED');
  });

  it('an unattested run cannot reach the owner gate however green it is', () => {
    const d = decideContinuation(greenInput({ effects: null, checks: [PASS] }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') expect(d.reason.code).not.toBe('OWNER_GATE');
  });

  it('but an unattested run with a failing check is still ORDINARY WORK, and is sent back', () => {
    // Attestation is a condition of certification, not of correction. Demanding it before a retry
    // would make every ordinary defect look like a governance stop.
    const d = decideContinuation(greenInput({ effects: null, checks: [FAIL] }));
    expect(d.kind).toBe('retry');
  });

  it('a concrete HIGH finding is reported ahead of a missing attestation', () => {
    const d = decideContinuation(greenInput({ effects: null, findings: [finding('HIGH')] }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') expect(d.reason.code).toBe('UNRESOLVED_CRITICAL_OR_HIGH');
  });

  it('retries an ordinary failing check rather than stopping', () => {
    const d = decideContinuation(greenInput({ checks: [FAIL] }));
    expect(d.kind).toBe('retry');
    if (d.kind === 'retry') expect(d.attempt).toBe(1);
  });

  it('sends unresolved LOW and MEDIUM findings back as work, not on to the owner', () => {
    const d = decideContinuation(greenInput({ findings: [finding('LOW'), finding('MEDIUM')] }));
    expect(d.kind).toBe('retry');
    if (d.kind === 'retry') {
      expect(d.attempt).toBe(1);
      expect(d.detail).toContain('MEDIUM');
      expect(d.detail).toContain('LOW');
    }
  });

  it('corrects a MEDIUM finding even when every check passed', () => {
    const d = decideContinuation(greenInput({ checks: [PASS], findings: [finding('MEDIUM')] }));
    expect(d.kind).toBe('retry');
  });

  it('stops once LOW/MEDIUM findings resist correction to the bound', () => {
    const d = decideContinuation(greenInput({ findings: [finding('LOW')], attemptsSpent: MAX_CORRECTION_ATTEMPTS }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') {
      expect(d.reason.code).toBe('CORRECTION_EXHAUSTED');
      expect(d.reason.detail).toContain('LOW');
    }
  });

  it('reports a failing check and an unresolved finding together when both are outstanding', () => {
    const d = decideContinuation(greenInput({ checks: [FAIL], findings: [finding('MEDIUM')] }));
    expect(d.kind).toBe('retry');
    if (d.kind === 'retry') {
      expect(d.detail).toContain('validate-all');
      expect(d.detail).toContain('MEDIUM');
    }
  });

  it('a RESOLVED LOW or MEDIUM is done, and does not restart correction', () => {
    const d = decideContinuation(greenInput({ findings: [finding('LOW', true), finding('MEDIUM', true)] }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') expect(d.reason.code).toBe('OWNER_GATE');
  });

  it('stops on an unresolved CRITICAL', () => {
    const d = decideContinuation(greenInput({ findings: [finding('CRITICAL')] }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') expect(d.reason.code).toBe('UNRESOLVED_CRITICAL_OR_HIGH');
  });

  it('does not stop on a CRITICAL that is recorded resolved', () => {
    const d = decideContinuation(greenInput({ findings: [finding('CRITICAL', true)] }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') expect(d.reason.code).toBe('OWNER_GATE');
  });

  it('a HIGH finding outranks a failing check — a defect can never mask a security finding', () => {
    const d = decideContinuation(greenInput({ checks: [FAIL], findings: [finding('HIGH')] }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') expect(d.reason.code).toBe('UNRESOLVED_CRITICAL_OR_HIGH');
  });

  it('a protected effect stops a run whose checks all passed', () => {
    const d = decideContinuation(greenInput({ effects: attested({ productionTouched: true }) }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') {
      expect(d.reason.code).toBe('PROTECTED_EFFECT');
      expect(d.reason.detail).toContain('productionTouched');
    }
  });

  it('a protected effect outranks even a CRITICAL finding', () => {
    const d = decideContinuation(greenInput({ effects: attested({ paymentOccurred: true }), findings: [finding('CRITICAL')] }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') expect(d.reason.code).toBe('PROTECTED_EFFECT');
  });

  it('a worker refusal is never read as a pass', () => {
    const d = decideContinuation(greenInput({ workerRefusal: 'the worker could not take ownership' }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') expect(d.reason.code).toBe('WORKER_REFUSED');
  });

  it('a scope question is the owner’s, not a defect to correct', () => {
    const d = decideContinuation(greenInput({ checks: [FAIL], scopeQuestion: 'should this also cover X?' }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') expect(d.reason.code).toBe('SCOPE_DECISION');
  });

  it('stops once correction attempts are exhausted instead of retrying forever', () => {
    const d = decideContinuation(greenInput({ checks: [FAIL], attemptsSpent: MAX_CORRECTION_ATTEMPTS }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') {
      expect(d.reason.code).toBe('CORRECTION_EXHAUSTED');
      expect(d.reason.detail).toContain('validate-all');
    }
  });

  it('a required review with no record is outstanding, not passed', () => {
    const d = decideContinuation(greenInput({ reviewsRecorded: ['code-review'] }));
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') {
      expect(d.reason.code).toBe('REVIEW_OUTSTANDING');
      expect(d.reason.detail).toContain('security-review');
    }
  });

  it('a fully green run stops at the owner gate the plan declares', () => {
    const d = decideContinuation(greenInput());
    expect(d.kind).toBe('stop');
    if (d.kind === 'stop') {
      expect(d.reason.code).toBe('OWNER_GATE');
      expect(d.reason.detail).toContain('commit');
    }
  });

  /**
   * COMPLETED WORK NOW ASKS RATHER THAN ENDING.
   *
   * This asserted `proceed` — the loop's way of ending having asked nobody anything. That was the only
   * outcome available to a successful run, and it is why the technical continuation could never
   * receive a decision. A finished, sound phase that reserves no part of the continuation to the owner
   * now raises `CONTINUATION_READY`, which is a question for the reviewer and authorises nothing.
   */
  it('raises the successful-work gate when the phase reserves no continuation action to the owner', () => {
    const phases = (realPlan()['phases'] as Record<string, unknown>[]).map((p) =>
      p['phaseId'] === PHASE ? { ...p, requiredOwnerGates: [], requiredReviews: ['independent review'] } : p,
    );
    const b = brief(PHASE, { phases });
    const d = decideContinuation({
      brief: b,
      checks: [PASS],
      findings: [],
      effects: attested(),
      reviewsRecorded: ['independent review'],
      attemptsSpent: 0,
    });
    expect(d.kind).toBe('stop');
    if (d.kind !== 'stop') throw new Error('unreachable');
    expect(d.reason.code).toBe('CONTINUATION_READY');
  });

  /**
   * A DECLARED PROTECTION IS NOT A PENDING ACTION — the correction this phase made.
   *
   * `secrets-handling` and `payment-or-live-charge` are standing protections; nothing is waiting on
   * the owner for them, and an act that actually happened is caught upstream by `PROTECTED_EFFECT`.
   * The old test was gate COUNT, so this stopped for the owner and said "the phase now needs
   * secrets-handling, payment-or-live-charge" about work nobody proposed.
   */
  it('does not treat standing protections as work the owner must now perform', () => {
    const phases = (realPlan()['phases'] as Record<string, unknown>[]).map((p) =>
      p['phaseId'] === PHASE
        ? { ...p, requiredOwnerGates: ['secrets-handling', 'payment-or-live-charge'], requiredReviews: ['independent review'] }
        : p,
    );
    const d = decideContinuation({
      brief: brief(PHASE, { phases }),
      checks: [PASS],
      findings: [],
      effects: attested(),
      reviewsRecorded: ['independent review'],
      attemptsSpent: 0,
    });
    expect(d.kind).toBe('stop');
    if (d.kind !== 'stop') throw new Error('unreachable');
    expect(d.reason.code).toBe('CONTINUATION_READY');
  });

  /** A phase that DOES reserve a continuation action still stops for the owner, exactly as before. */
  it.each(['commit', 'push'])('still stops at OWNER_GATE when the phase reserves %s', (gate) => {
    const phases = (realPlan()['phases'] as Record<string, unknown>[]).map((p) =>
      p['phaseId'] === PHASE
        ? { ...p, requiredOwnerGates: [gate, 'secrets-handling'], requiredReviews: ['independent review'] }
        : p,
    );
    const d = decideContinuation({
      brief: brief(PHASE, { phases }),
      checks: [PASS],
      findings: [],
      effects: attested(),
      reviewsRecorded: ['independent review'],
      attemptsSpent: 0,
    });
    expect(d.kind).toBe('stop');
    if (d.kind !== 'stop') throw new Error('unreachable');
    expect(d.reason.code).toBe('OWNER_GATE');
    expect(d.reason.detail).toContain(gate);
    // And it names only what is genuinely pending, not every protection the phase declares.
    expect(d.reason.detail).not.toContain('secrets-handling');
  });
});

describe('the classification helpers', () => {
  it('blockingFindings takes unresolved CRITICAL and HIGH only', () => {
    const all = [finding('CRITICAL'), finding('HIGH'), finding('MEDIUM'), finding('LOW'), finding('HIGH', true)];
    expect(blockingFindings(all).map((f) => f.severity)).toEqual(['CRITICAL', 'HIGH']);
  });

  it('protectedEffects names every effect a run admits to and nothing else', () => {
    expect(protectedEffects(attested({ externalSendOccurred: true }))).toEqual(['externalSendOccurred']);
    expect(protectedEffects(attested())).toEqual([]);
    // An absent attestation admits nothing; the not-attested stop, not this function, judges that.
    expect(protectedEffects(null)).toEqual([]);
  });

  it('the fields it judges are exactly the fields an attestation must state', () => {
    const allTrue = attested({
      productionTouched: true,
      deploymentOccurred: true,
      databaseMutationOccurred: true,
      externalSendOccurred: true,
      paymentOccurred: true,
      rawSecretStored: true,
    });
    expect(protectedEffects(allTrue)).toEqual([...PROTECTED_EFFECT_FIELDS]);
  });
});

/** D11 R5 at certification — PROJECTOS-KERNEL-ROLE-REVIEW1A. */
describe('D11: a phase nobody independent reviews cannot be certified', () => {
  const withReviews = (requiredReviews: string[]) =>
    brief(PHASE, {
      phases: (realPlan()['phases'] as Record<string, unknown>[]).map((p) =>
        p['phaseId'] === PHASE ? { ...p, requiredOwnerGates: [], requiredReviews } : p,
      ),
    });
  const decide = (b: WorkerBrief) =>
    decideContinuation({ brief: b, checks: [PASS], findings: [], effects: attested(), reviewsRecorded: [...b.phase.requiredReviews], attemptsSpent: 0 });

  it('stops a phase whose only review is a self-review, even with that review recorded', () => {
    const d = decide(withReviews(['Claude self-review']));
    expect(d.kind === 'stop' && d.reason.code).toBe('REVIEW_OUTSTANDING');
    expect(d.kind === 'stop' && d.reason.detail).toContain('D11');
  });

  it('stops a phase that declares no review at all', () => {
    const d = decide(withReviews([]));
    expect(d.kind === 'stop' && d.reason.code).toBe('REVIEW_OUTSTANDING');
  });

  it('lets a phase with a credited independent review through to the continuation question', () => {
    const d = decide(withReviews(['Claude self-review', 'ECC SECURITY review']));
    expect(d.kind === 'stop' && d.reason.code).toBe('CONTINUATION_READY');
  });
});

/**
 * Owner Card 54 (RUNNER-REVIEW-ORDER1A). RBT demo run 10 spent two of its three corrections on one LOW finding the worker
 * could not fix, before the independent review had seen the work. With `lowFindings: 'defer'` the worker's own LOW findings
 * cost no correction: the review goes first, and they are then put to the gatekeeper. They are never dropped.
 */
describe("Card 54: the implementer's own LOW findings are deferred, not corrected and not forgiven", () => {
  const phases = (realPlan()['phases'] as Record<string, unknown>[]).map((p) =>
    p['phaseId'] === PHASE ? { ...p, requiredOwnerGates: [], requiredReviews: ['independent review'] } : p,
  );
  const b = brief(PHASE, { phases });
  const low = (id: string) => ({ id, severity: 'LOW' as const, category: 'style', summary: `low ${id}`, resolved: false });
  const medium = { id: 'M1', severity: 'MEDIUM' as const, category: 'logic', summary: 'medium M1', resolved: false };
  const base = { brief: b, checks: [PASS], effects: attested(), attemptsSpent: 0, lowFindings: 'defer' as const };

  it('steps over them while the independent review is owed, so the review runs first and no correction is spent', () => {
    const d = decideContinuation({ ...base, findings: [low('L1')], reviewsRecorded: [] });
    expect(d.kind).toBe('stop');
    expect(d.kind === 'stop' && d.reason.code).toBe('REVIEW_OUTSTANDING');
    expect(d.kind === 'stop' && d.reason.acceptableLow).toBeUndefined();
  });

  it('puts them to the gatekeeper at once when no independent review is owed, whatever budget remains', () => {
    for (const attemptsSpent of [0, 1, MAX_CORRECTION_ATTEMPTS]) {
      const d = decideContinuation({ ...base, attemptsSpent, findings: [low('L1'), low('L2')], reviewsRecorded: ['independent review'] });
      expect(d.kind === 'stop' && d.reason.code).toBe('CORRECTION_EXHAUSTED');
      expect(d.kind === 'stop' && d.reason.acceptableLow?.map((f) => f.id)).toEqual(['L1', 'L2']);
      // The words the runner's withholding and the gatekeeper's routing rely on.
      expect(d.kind === 'stop' && d.reason.detail).toContain(' Only LOW findings remain. The gatekeeper may accept them as residual');
    }
  });

  it('never certifies past one: with the review recorded and nothing accepted, the answer is the LOW stop, not the continuation', () => {
    const d = decideContinuation({ ...base, findings: [low('L1')], reviewsRecorded: ['independent review'] });
    expect(d.kind === 'stop' && d.reason.code).not.toBe('CONTINUATION_READY');
    const accepted = decideContinuation({ ...base, findings: [low('L1')], reviewsRecorded: ['independent review'], acceptedLow: ['L1'] });
    expect(accepted.kind === 'stop' && accepted.reason.code).toBe('CONTINUATION_READY');
  });

  it('still sends a MEDIUM, or a failing check, back to the worker first, and the LOW findings go with it', () => {
    const withMedium = decideContinuation({ ...base, findings: [low('L1'), medium], reviewsRecorded: [] });
    expect(withMedium).toMatchObject({ kind: 'retry', attempt: 1 });
    const failing = decideContinuation({ ...base, checks: [FAIL], findings: [low('L1')], reviewsRecorded: [] });
    expect(failing).toMatchObject({ kind: 'retry', attempt: 1 });
    const spent = decideContinuation({ ...base, attemptsSpent: MAX_CORRECTION_ATTEMPTS, findings: [medium], reviewsRecorded: ['independent review'] });
    expect(spent.kind === 'stop' && spent.reason.code).toBe('CORRECTION_EXHAUSTED');
    expect(spent.kind === 'stop' && spent.reason.acceptableLow).toBeUndefined();
  });

  it('does not offer them from a run that attested nothing, or whose earlier attempt did not: that stop comes first', () => {
    const none = decideContinuation({ ...base, effects: null, findings: [low('L1')], reviewsRecorded: ['independent review'] });
    expect(none.kind === 'stop' && none.reason.code).toBe('EFFECTS_NOT_ATTESTED');
    const earlier = decideContinuation({ ...base, unattestedAttempt: 1, findings: [low('L1')], reviewsRecorded: ['independent review'] });
    expect(earlier.kind === 'stop' && earlier.reason.code).toBe('EFFECTS_NOT_ATTESTED');
  });

  it('leaves a CRITICAL or HIGH where it was: a stop ahead of everything deferred', () => {
    const high = { id: 'H1', severity: 'HIGH' as const, category: 'security', summary: 'high H1', resolved: false };
    const d = decideContinuation({ ...base, findings: [low('L1'), high], reviewsRecorded: [] });
    expect(d.kind === 'stop' && d.reason.code).toBe('UNRESOLVED_CRITICAL_OR_HIGH');
  });

  it("changes nothing when it is not asked for: the default still corrects a LOW finding under the budget", () => {
    const { lowFindings: _unused, ...asBefore } = base;
    expect(decideContinuation({ ...asBefore, findings: [low('L1')], reviewsRecorded: [] })).toMatchObject({ kind: 'retry', attempt: 1 });
    expect(decideContinuation({ ...asBefore, lowFindings: 'correct', findings: [low('L1')], reviewsRecorded: [] })).toMatchObject({ kind: 'retry', attempt: 1 });
    const spent = decideContinuation({ ...asBefore, attemptsSpent: MAX_CORRECTION_ATTEMPTS, findings: [low('L1')], reviewsRecorded: [] });
    expect(spent.kind === 'stop' && spent.reason.acceptableLow?.map((f) => f.id)).toEqual(['L1']);
  });
});
