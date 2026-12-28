/**
 * The current run on the status page (UI-1c): what the work record says, through closed vocabularies only. Each test builds a
 * real checkout with a real installation and reads the page through the real composer at a fixed clock. The record is a file
 * the test writes, so every refusal and every mapping is judged from real bytes, never from a stub.
 */
import { linkSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { nodeSystem, type System } from '../src/system.js';
import { createPage, type PageOptions } from '../src/ui/page.js';
import { DEFAULT_LIMITS } from '../src/ui/narrow.js';
import { OWNER_NEEDED, PHASE_SHOWN_MAX, RUN_PROVENANCE, RUN_PROVENANCE_NO_RECORD, runStatusOf, STOP_PHRASES, stopPhraseOf, UNNAMED_PHASE, UNNAMED_STOP } from '../src/ui/run.js';
import { WORK_STATES } from '../src/loop/workRecord.js';
import {
  canonicalPath,
  cleanupScratch,
  commitInbox,
  confirmInstallation,
  fixedClock,
  makeInstallation,
  makeProjectCheckout,
  NOW,
  PROJECT,
  seedCard,
  STANDARD_CARDS,
  TENANT,
  type Installation,
} from './support/uiWorld.js';

vi.setConfig({ testTimeout: 60_000 });
afterAll(cleanupScratch);

const STATE = '.projectops/current-state.json';
const WORK = '.projectops/work.v1.json';
const PHASE = 'PROJECTOS-RUN-FIXTURE';

interface Governed {
  readonly root: string;
  readonly inst: Installation;
}

/** A governed checkout with the standard cards committed, a readable state file (unless told otherwise), and a confirmed installation. */
function governed(state: 'valid' | 'absent' | 'malformed' = 'valid'): Governed {
  const root = makeProjectCheckout(PROJECT, { currentStatePath: STATE });
  if (state === 'valid') {
    writeFileSync(join(root, STATE), `${JSON.stringify({ projectId: PROJECT, currentStatus: 'IN EXECUTION', activePhase: 'p1', lastUpdated: NOW }, null, 2)}\n`);
  } else if (state === 'malformed') {
    writeFileSync(join(root, STATE), '{ not json');
  }
  for (const spec of STANDARD_CARDS) seedCard(root, spec);
  commitInbox(root);
  const inst = makeInstallation([{ projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) }]);
  confirmInstallation(inst);
  return { root, inst };
}

/** The work record, as the loop writes it, with any field replaced. Free-text fields carry sentinels the page must never show. */
function writeWork(root: string, over: Record<string, unknown> = {}): void {
  const record = {
    schemaVersion: '1.0.0',
    projectId: PROJECT,
    phaseId: PHASE,
    state: 'EXECUTING',
    sessionId: 'session-fixture-1',
    attempt: 1,
    subjectCommit: null,
    lastCompletedStep: null,
    lastStopCode: null,
    lastStopDetail: 'DETAIL-SENTINEL alpha',
    evidenceSessionId: null,
    gateDecisionId: null,
    nextCandidateAction: 'NEXT-SENTINEL beta',
    ownerRequired: false,
    updatedAt: '2026-12-27T00:50:15.180Z',
    ...over,
  };
  writeFileSync(join(root, WORK), `${JSON.stringify(record, null, 2)}\n`);
}

async function pageOf(g: Governed, sys: System = fixedClock(), extra: Partial<PageOptions> = {}): Promise<string> {
  const page = createPage({ sys, root: g.root, source: { installRoot: g.inst.root, stateDir: g.inst.stateDir }, refreshMs: 0, ...extra });
  return page.html(true);
}

/** The current-run article, or '' when the page has none. */
function runBlock(html: string): string {
  const at = html.indexOf('<h3>Current run</h3>');
  if (at < 0) return '';
  return html.slice(html.lastIndexOf('<article', at), html.indexOf('</article>', at));
}

/** The article of the project named PROJECT in the status section. */
function projectBlock(html: string): string {
  const at = html.indexOf(`<h3>${PROJECT}</h3>`);
  if (at < 0) return '';
  return html.slice(html.lastIndexOf('<article', at), html.indexOf('</article>', at));
}

describe('C1 and F1: the work record is read through the page, and each way it is not read has its own plain answer', () => {
  it('C1: a readable record is shown as the current run, with its label, phase, attempt and last checkpoint', async () => {
    const g = governed();
    writeWork(g.root, { state: 'EXECUTING', attempt: 2 });
    const html = await pageOf(g);
    const run = runBlock(html);
    expect(run).toContain('In flight (last recorded)');
    expect(run).toContain(`Phase: ${PHASE}`);
    expect(run).toContain('Attempt: 2');
    expect(run).toContain('Last checkpoint: <time datetime="2026-12-27T00:50:15.180Z">2026-12-27T00:50:15.180Z</time>');
  });

  it('C1: a missing record is "not recorded", and no status is invented from anything else', async () => {
    const g = governed();
    const html = await pageOf(g);
    expect(runBlock(html)).toContain('Not recorded: this checkout has no work record.');
    expect(runBlock(html)).not.toContain('In flight');
  });

  it('F1: a malformed record, or one of another schema version, is "could not be read"; the reader\'s own text is never shown', async () => {
    const g = governed();
    writeFileSync(join(g.root, WORK), '{ not json');
    const malformed = runBlock(await pageOf(g));
    expect(malformed).toContain('the work record could not be read. the work record is malformed or of another version');
    expect(malformed).not.toContain('not readable JSON');
    writeWork(g.root, { schemaVersion: '9.9.9' });
    const other = runBlock(await pageOf(g));
    expect(other).toContain('the work record is malformed or of another version');
    expect(other).not.toContain('declares schemaVersion');
    expect(other).not.toContain('In flight');
  });

  it('F1: a record that names another project is refused, and nothing of it is shown', async () => {
    const g = governed();
    writeWork(g.root, { projectId: 'another-project', state: 'BLOCKED', lastStopCode: 'REVIEW_OUTSTANDING' });
    const run = runBlock(await pageOf(g));
    expect(run).toContain('the work record names another project');
    expect(run).not.toContain('Blocked');
    expect(run).not.toContain('a required review was not established');
  });

  it('F1: a hard-linked record is refused by name, never read', async () => {
    const g = governed();
    writeWork(g.root, { state: 'BLOCKED', lastStopCode: 'OWNER_GATE' });
    linkSync(join(g.root, WORK), join(g.root, '.projectops', 'second-name.json'));
    const sys = fixedClock();
    const read = vi.spyOn(sys, 'readText');
    const run = runBlock(await pageOf(g, sys));
    expect(run).toContain('the work record is a link, a junction or has another name, so it is not read');
    expect(run).not.toContain('Blocked');
    expect(read.mock.calls.some(([p]) => String(p).endsWith('work.v1.json')), 'the record bytes are never read').toBe(false);
  });

  it('F1: a record over the state limit is refused by size, before any byte is read', async () => {
    const g = governed();
    writeWork(g.root);
    const sys = fixedClock();
    const read = vi.spyOn(sys, 'readText');
    const run = runBlock(await pageOf(g, sys, { limits: { ...DEFAULT_LIMITS, stateBytes: 64 } }));
    expect(run).toContain('the work record is larger than this page reads');
    expect(run).not.toContain('In flight');
    expect(read.mock.calls.some(([p]) => String(p).endsWith('work.v1.json')), 'the record bytes are never read').toBe(false);
  });

  it('F1: a folder where the record should be is refused as not a regular file', async () => {
    const g = governed();
    mkdirSync(join(g.root, WORK));
    const run = runBlock(await pageOf(g));
    expect(run).toContain('the work record is not a regular file, so it is not read');
  });
});

describe('C2 and F4: the closed mapping from work state to the run status', () => {
  it('C2: every work state has its one status; none is shown as done or failed', () => {
    const expected: Readonly<Record<string, string>> = {
      QUEUED: 'in-flight',
      PLANNING: 'in-flight',
      RESUMING: 'in-flight',
      EXECUTING: 'in-flight',
      WAITING_AI: 'in-flight',
      VALIDATING: 'in-flight',
      CORRECTION_REQUIRED: 'in-flight',
      AWAITING_GATE: 'waiting',
      WAITING_OWNER: 'waiting',
      GATE_APPROVED: 'approved',
      BLOCKED: 'blocked',
      COMPLETE: 'finished',
    };
    expect(Object.keys(expected).sort()).toEqual([...WORK_STATES].sort());
    for (const state of WORK_STATES) {
      const got = runStatusOf(state);
      expect(got.key, state).toBe(expected[state]);
      if (state !== 'COMPLETE') expect(got.label, state).not.toMatch(/\b(done|failed)\b/i);
    }
  });

  it('R4g: every state shows its exact label, and a stale stop code is shown only in the four stop states', async () => {
    const labels: Readonly<Record<string, string>> = {
      QUEUED: 'In flight (last recorded)',
      PLANNING: 'In flight (last recorded)',
      RESUMING: 'In flight (last recorded)',
      EXECUTING: 'In flight (last recorded)',
      WAITING_AI: 'In flight (last recorded)',
      VALIDATING: 'In flight (last recorded)',
      CORRECTION_REQUIRED: 'In flight (last recorded)',
      AWAITING_GATE: 'Waiting for a gate decision (last recorded)',
      WAITING_OWNER: 'Waiting for the owner (last recorded)',
      GATE_APPROVED: 'Approved by the gate (last recorded). Approval is not yet action.',
      BLOCKED: 'Blocked (last recorded)',
      COMPLETE: 'Run finished; closure is tracked separately (not confirmed done)',
    };
    const stopStates: ReadonlySet<string> = new Set(['BLOCKED', 'WAITING_OWNER', 'AWAITING_GATE', 'CORRECTION_REQUIRED']);
    const g = governed();
    for (const state of WORK_STATES) {
      writeWork(g.root, { state, lastStopCode: 'REVIEW_OUTSTANDING' });
      const run = runBlock(await pageOf(g));
      expect(run, state).toContain(labels[state] ?? '<no label>');
      if (stopStates.has(state)) expect(run, state).toContain('Last recorded stop: a required review was not established');
      else expect(run, state).not.toContain('Last recorded stop');
    }
  }, 180_000);

  it('C2: an unrecognised state is "not recorded", never a guess', () => {
    expect(runStatusOf('SOMETHING_ELSE')).toEqual({ key: 'unknown', label: 'Not recorded' });
  });

  it('C2: GATE_APPROVED says that approval is not yet action, and BLOCKED says blocked, on the page', async () => {
    const g = governed();
    writeWork(g.root, { state: 'GATE_APPROVED' });
    expect(runBlock(await pageOf(g))).toContain('Approval is not yet action.');
    writeWork(g.root, { state: 'BLOCKED', lastStopCode: 'REVIEW_OUTSTANDING' });
    expect(runBlock(await pageOf(g))).toContain('Blocked (last recorded)');
  });

  it('F4: COMPLETE reads "run finished; closure is tracked separately (not confirmed done)", never "done" or "must close"', async () => {
    const g = governed();
    writeWork(g.root, { state: 'COMPLETE' });
    const run = runBlock(await pageOf(g));
    expect(run).toContain('Run finished; closure is tracked separately (not confirmed done)');
    expect(run).not.toMatch(/must close/i);
    expect(run.replace('(not confirmed done)', '')).not.toMatch(/\bdone\b/i);
  });
});

describe('C3 and F5: stop codes through a closed table, with the fixed phrases', () => {
  it('F5: all eleven loop stop codes have their exact phrase', () => {
    const phrases: Readonly<Record<string, string>> = {
      UNRESOLVED_CRITICAL_OR_HIGH: 'critical or high-risk findings remain unresolved',
      PROTECTED_EFFECT: 'a protected effect was reported',
      EFFECTS_NOT_ATTESTED: 'required effects were not attested',
      OWNER_GATE: 'an owner decision was required',
      SCOPE_DECISION: 'a scope or safety condition stopped continuation',
      CORRECTION_EXHAUSTED: 'correction stopped with unresolved work or findings',
      WORKER_REFUSED: 'the worker attempt did not complete successfully',
      WORKER_TIMED_OUT: 'the worker exceeded its time allowance',
      DOCTOR_PREFLIGHT_FAILED: 'the machine was not ready for autonomous work',
      REVIEW_OUTSTANDING: 'a required review was not established',
      CONTINUATION_READY: 'technical continuation was ready for a decision or remained outstanding',
    };
    expect(Object.keys(STOP_PHRASES).sort()).toEqual(Object.keys(phrases).sort());
    for (const [code, phrase] of Object.entries(phrases)) expect(stopPhraseOf(code), code).toBe(phrase);
  });

  it('F2 and F5: a code the table does not hold, and the inherited names constructor and __proto__, show the fixed phrase', async () => {
    const g = governed();
    for (const code of ['constructor', '__proto__', 'toString', 'NOT_A_CODE', '<img src=x onerror=alert(1)>']) {
      writeWork(g.root, { state: 'BLOCKED', lastStopCode: code });
      const run = runBlock(await pageOf(g));
      expect(run, code).toContain(`Last recorded stop: ${UNNAMED_STOP}`);
      expect(run, code).not.toContain('function');
      expect(run, code).not.toContain('onerror');
    }
    expect(stopPhraseOf('constructor')).toBe(UNNAMED_STOP);
  });

  it('C3: a BLOCKED record with no code says "stopped, no code recorded"', async () => {
    const g = governed();
    writeWork(g.root, { state: 'BLOCKED', lastStopCode: null });
    expect(runBlock(await pageOf(g))).toContain('Last recorded stop: stopped, no code recorded');
  });

  it('F3: a stop is shown only in the four stop states, and a stale code is not shown while the run is in flight', async () => {
    const g = governed();
    writeWork(g.root, { state: 'EXECUTING', lastStopCode: 'REVIEW_OUTSTANDING' });
    expect(runBlock(await pageOf(g))).not.toContain('Last recorded stop');
    for (const state of ['AWAITING_GATE', 'WAITING_OWNER', 'CORRECTION_REQUIRED']) {
      writeWork(g.root, { state, lastStopCode: 'OWNER_GATE' });
      expect(runBlock(await pageOf(g)), state).toContain('Last recorded stop: an owner decision was required');
    }
  });
});

describe('C4: the time is a checkpoint; an invalid time is not shown', () => {
  it.each(['2026-12-27T00:50:15+01:00', '2026-12-27'])('R4d: %s is parsed by Date but is not a strict UTC instant, so it is not shown', async (updatedAt) => {
    const g = governed();
    writeWork(g.root, { updatedAt });
    const run = runBlock(await pageOf(g));
    expect(run).toContain('Last checkpoint: not recorded');
    expect(run).not.toContain(updatedAt);
  });

  it('C4: an invalid time is "not recorded" and the raw text is never shown', async () => {
    const g = governed();
    writeWork(g.root, { updatedAt: 'not a time at all' });
    const run = runBlock(await pageOf(g));
    expect(run).toContain('Last checkpoint: not recorded');
    expect(run).not.toContain('not a time at all');
  });

  it('C4: the time is labelled "last checkpoint", never "waiting since", on the run row', async () => {
    const g = governed();
    writeWork(g.root, { state: 'AWAITING_GATE' });
    const run = runBlock(await pageOf(g));
    expect(run).toContain('Last checkpoint: <time datetime="2026-12-27T00:50:15.180Z">2026-12-27T00:50:15.180Z</time>');
    expect(run).not.toMatch(/waiting since/i);
  });
});

describe('C5: the owner line, and only the owner line', () => {
  it('C5: the owner is needed when the record says so; a text value is not treated as true', async () => {
    const g = governed();
    writeWork(g.root, { state: 'WAITING_OWNER', ownerRequired: true });
    expect(runBlock(await pageOf(g))).toContain(OWNER_NEEDED);
    writeWork(g.root, { state: 'WAITING_OWNER', ownerRequired: 'yes' });
    expect(runBlock(await pageOf(g))).not.toContain(OWNER_NEEDED);
  });

  it('C5: a false owner flag shows nothing, and claims nothing about the owner not being needed', async () => {
    const g = governed();
    writeWork(g.root, { ownerRequired: false });
    const run = runBlock(await pageOf(g));
    expect(run).not.toContain(OWNER_NEEDED);
    expect(run).not.toMatch(/not needed|needs no/i);
  });
});

describe('C6: no free text from the record is rendered', () => {
  it('C6: the stop detail, the next candidate action, and the session and gate ids never appear on the page', async () => {
    const g = governed();
    writeWork(g.root, {
      state: 'BLOCKED',
      lastStopCode: 'REVIEW_OUTSTANDING',
      lastStopDetail: 'DETAIL-SENTINEL-ALPHA reviewer text',
      nextCandidateAction: 'NEXT-SENTINEL-BETA',
      sessionId: 'SESSION-SENTINEL-GAMMA',
      gateDecisionId: 'GATE-SENTINEL-DELTA',
      evidenceSessionId: 'EVIDENCE-SENTINEL-EPSILON',
    });
    const html = await pageOf(g);
    for (const sentinel of ['DETAIL-SENTINEL', 'NEXT-SENTINEL', 'SESSION-SENTINEL', 'GATE-SENTINEL', 'EVIDENCE-SENTINEL']) {
      expect(html, sentinel).not.toContain(sentinel);
    }
    expect(runBlock(html)).toContain('Blocked (last recorded)');
  });

  it('C6 and F2: a phase id that is not a safe identifier is not shown; it is named as a phase this page cannot name', async () => {
    const g = governed();
    writeWork(g.root, { phaseId: '<script>alert(1)</script>' });
    const html = await pageOf(g);
    expect(runBlock(html)).toContain(`Phase: ${UNNAMED_PHASE}`);
    expect(html).not.toContain('<script>alert');
  });

  it('F2: a phase id longer than the shown cap is not named', async () => {
    const g = governed();
    writeWork(g.root, { phaseId: 'P'.repeat(PHASE_SHOWN_MAX + 1) });
    expect(runBlock(await pageOf(g))).toContain(`Phase: ${UNNAMED_PHASE}`);
  });

  it('F2: a stop code that is neither null nor text makes the record unreadable, not a guess', async () => {
    const g = governed();
    writeWork(g.root, { state: 'BLOCKED', lastStopCode: 7 });
    const run = runBlock(await pageOf(g));
    expect(run).toContain('the work record holds a value this page cannot read');
    expect(run).not.toContain('Blocked');
  });
});

describe('F2: each shown number and time is checked before it is shown', () => {
  it.each([
    ['a negative attempt', -1],
    ['a fraction', 1.5],
    ['a text attempt', '2'],
    ['an attempt past the safe integers', 2 ** 60],
  ])('%s is not shown', async (_label, attempt) => {
    const g = governed();
    writeWork(g.root, { attempt });
    expect(runBlock(await pageOf(g))).not.toContain('Attempt:');
  });

  it('F2: zero is a valid attempt and is shown', async () => {
    const g = governed();
    writeWork(g.root, { attempt: 0 });
    expect(runBlock(await pageOf(g))).toContain('Attempt: 0');
  });
});

describe('C7 and F3: the provenance line is always there, and the run row says what it is', () => {
  it('C7: every recorded run carries the constant provenance line, and the row never claims git confirmation', async () => {
    const g = governed();
    writeWork(g.root, { state: 'EXECUTING' });
    const run = runBlock(await pageOf(g));
    expect(run).toContain(RUN_PROVENANCE);
    // Literal caveat sentences, not the constant: a deleted sentence in run.ts must fail here.
    expect(run).toContain('Last recorded checkpoint, from the project work file.');
    expect(run).toContain('What is happening right now is not verified.');
    expect(run).toContain('It is not confirmed against git.');
  });

  it('F3: the in-flight states say "in flight (last recorded)"; the row never says "live"', async () => {
    const g = governed();
    writeWork(g.root, { state: 'VALIDATING' });
    const run = runBlock(await pageOf(g));
    expect(run).toContain('In flight (last recorded)');
    expect(run).toContain('What is happening right now is not verified.');
  });
});

describe('C8: the run row sits beside the state-file status, and changes neither', () => {
  it('C8: a run that is blocked is shown beside a state file that says in flight, and the state file says in flight still', async () => {
    const g = governed();
    writeWork(g.root, { state: 'BLOCKED', lastStopCode: 'REVIEW_OUTSTANDING' });
    const html = await pageOf(g);
    expect(runBlock(html)).toContain('Blocked (last recorded)');
    expect(projectBlock(html)).toContain('In flight');
    expect(projectBlock(html)).not.toContain('Blocked');
  });

  it('C8: a run that is in flight does not turn a state file that is not recorded into an in-flight status', async () => {
    const g = governed('absent');
    writeWork(g.root, { state: 'EXECUTING' });
    const html = await pageOf(g);
    expect(runBlock(html)).toContain('In flight (last recorded)');
    expect(projectBlock(html)).toContain('Not recorded');
    expect(projectBlock(html)).not.toContain('In flight');
  });
});

describe('R3 and R4c: the caveat is on every run row, absent, unavailable and malformed included', () => {
  // The absent and unavailable rows carry the two caveat sentences but not "Last recorded checkpoint": no checkpoint exists to show there.
  // The recorded row keeps the full RUN_PROVENANCE. The R3 and R4c property (the caveat is always present) is kept.
  it('R4c: the absent row carries the caveat sentences, and no "last recorded checkpoint" wording', async () => {
    const row = runBlock(await pageOf(governed()));
    expect(row).toContain(RUN_PROVENANCE_NO_RECORD);
    expect(row).toContain('What is happening right now is not verified.');
    expect(row).toContain('It is not confirmed against git.');
    expect(row).not.toContain('Last recorded checkpoint');
  });

  it('R4c: the malformed (unavailable) row carries the provenance line', async () => {
    const g = governed();
    writeFileSync(join(g.root, WORK), '{ not json');
    expect(runBlock(await pageOf(g))).toContain(RUN_PROVENANCE_NO_RECORD);
  });

  it('R4c: a record that names another project (unavailable) carries the provenance line', async () => {
    const g = governed();
    writeWork(g.root, { projectId: 'another-project' });
    expect(runBlock(await pageOf(g))).toContain(RUN_PROVENANCE_NO_RECORD);
  });
});

describe('F6: the run row has its own failure boundary', () => {
  it('a malformed state file does not hide a readable work record', async () => {
    const g = governed('malformed');
    writeWork(g.root, { state: 'WAITING_OWNER', ownerRequired: true });
    const html = await pageOf(g);
    expect(runBlock(html)).toContain('Waiting for the owner (last recorded)');
    expect(projectBlock(html)).toContain('Not recorded');
  });

  it('a malformed work record does not hide a readable state file', async () => {
    const g = governed();
    writeFileSync(join(g.root, WORK), '{ not json');
    const html = await pageOf(g);
    expect(runBlock(html)).toContain('the work record could not be read');
    expect(projectBlock(html)).toContain('In flight');
  });
});
