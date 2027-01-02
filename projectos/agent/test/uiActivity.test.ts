/**
 * The Activity section (UI-6b, first slice): the decision, run start and note records of THIS checkout, as recorded, on the
 * real files through the real narrowed System. Every sentence and every failure wording has its own test. No record's free
 * text reaches the page: the canaries below sit in the fields that must never be shown, and must never appear in the page.
 * "Now" is the page's own clock (NOW, set by the fixed System).
 */
import { linkSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GATEKEEPER_DECISION_SCHEMA_VERSION, GATEKEEPER_VERDICTS } from '@projectos/core';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { recordGatekeeperDecisionEvidence } from '../src/loop/gatekeeperConfig.js';
import { INVOCATION_SCHEMA_VERSION } from '../src/loop/invocation.js';
import type { NoteRecord } from '../src/notes/noteStore.js';
import type { System } from '../src/system.js';
import {
  ACTIVITY_ROWS,
  type ActivityNotes,
  type ActivitySection,
  activityBlock,
  activityIncomplete,
  activitySectionOf,
  FILE_NOT_READ,
  INCOMPLETE,
  NO_DECISIONS,
  NO_IDENTITY,
  NO_RUNS,
  NOT_A_FOLDER,
  NOT_LISTED,
  NOTES_FAILED,
  NOTES_NOT_KEPT,
  NOTHING_LISTED,
  OVER_LIMIT,
  OWNER_NOTE,
  RUN_START_LIMIT,
  RUNS_OVER_LIMIT,
  UNKNOWN_ID,
  UNKNOWN_VALUE,
  ACTIVITY_INTRO,
  sentenceOf,
} from '../src/ui/activity.js';
import { renderPage, type PageView } from '../src/ui/render.js';
import { Budget, DEFAULT_LIMITS, MAX_READ_BYTES, uiSystem } from '../src/ui/narrow.js';
import { createPage } from '../src/ui/page.js';
import { startUiServer } from '../src/ui/server.js';
import { fixedClock, cleanupScratch, canonicalPath, confirmInstallation, makeInstallation, makeProjectCheckout, NOW, PROJECT, scratch, TENANT, type Installation } from './support/uiWorld.js';

vi.setConfig({ testTimeout: 60_000 });
afterAll(cleanupScratch);

const DEC = ['.projectops', 'gatekeeper-decisions'];
const RUN = ['.projectops', 'execution'];
const NO_NOTES: ActivityNotes = { ok: true, newest: [], total: 0 };
/** Canaries: free text that must never reach the page. */
const CANARY_REASON = 'CANARY-REASON-7f3a';
const CANARY_DECIDER = 'CANARY-DECIDER-7f3a';
const CANARY_BRIEF = 'CANARY-BRIEF-7f3a';
const CANARY_NOTE = 'CANARY-NOTE-7f3a';
/** The words the section must never say (the intro says the work was "done" as a DISCLAIMER, so "done" is not on this list). */
const FORBIDDEN = /\b(finished|succeeded|completed|success|approved the work)\b/i;

/** A decision record as the writer writes it (the fields the reader reads, with the free text as canaries). */
const decisionOf = (o: Record<string, unknown> = {}): Record<string, unknown> => ({
  schemaVersion: GATEKEEPER_DECISION_SCHEMA_VERSION,
  recordKind: 'gatekeeper-decision-evidence',
  decisionId: 'GKDEC-GKREQ-aaa001',
  projectId: PROJECT,
  phaseId: 'p1',
  subjectCommit: 'abc1234',
  requestDigest: 'sha256:0',
  decision: 'APPROVED_TO_PROCEED',
  reason: CANARY_REASON,
  allowedActions: [],
  forbiddenActions: [],
  ownerApprovalRequired: false,
  decidedBy: CANARY_DECIDER,
  decidedAt: '2026-12-27T08:00:00Z',
  ...o,
});

/** A run start record as the writer writes it (the brief carries a canary: free text, never shown). */
const runOf = (o: Record<string, unknown> = {}): Record<string, unknown> => ({
  schemaVersion: INVOCATION_SCHEMA_VERSION,
  invocationId: 'inv-aaa001',
  createdAt: '2026-12-27T09:00:00Z',
  projectId: PROJECT,
  phaseId: 'p1',
  sessionId: 'sess-aaa001',
  repository: { root: 'x', branch: null, head: null },
  executionMode: 'live',
  process: { pid: 1, ppid: 0, argv: [], cwd: 'x' },
  workerId: 'w1',
  workerKind: 'claude-code',
  brief: { path: `briefs/${CANARY_BRIEF}.md`, briefId: 'b1', digest: 'sha256:0' },
  ...o,
});

const noteOf = (o: Partial<Record<string, unknown>> = {}): NoteRecord =>
  ({ schemaVersion: 1, tenantId: TENANT, seq: 1, ref: `note_${'a'.repeat(32)}`, at: '2026-12-27T07:00:00Z', by: 'owner-page', words: CANARY_NOTE, prevHash: null, hash: 'x', ...o }) as unknown as NoteRecord;

/** A checkout root (a plain folder: the section reads its files, not git). */
const newRoot = (): string => scratch('activity-root');
function put(root: string, dir: readonly string[], name: string, body: string): void {
  mkdirSync(join(root, ...dir), { recursive: true });
  writeFileSync(join(root, ...dir, name), body);
}
const decisionFile = (root: string, name: string, o: Record<string, unknown> = {}): void => put(root, DEC, name, JSON.stringify(decisionOf(o)));
const runFile = (root: string, name: string, o: Record<string, unknown> = {}): void => put(root, RUN, name, JSON.stringify(runOf(o)));

/** The section for the page's own project, as the gather builds it: the narrowed System and the shared Budget. */
function activityOf(root: string, over: { readonly sys?: System; readonly budget?: Budget; readonly notes?: ActivityNotes } = {}): ActivitySection {
  const sys = over.sys ?? fixedClock();
  const budget = over.budget ?? new Budget();
  return activitySectionOf({ nar: uiSystem(sys, [root], budget), root, projectId: PROJECT, budget, notes: over.notes ?? NO_NOTES });
}
/** The rendered section of a section, and its rows as text (what the page shows). */
const htmlOf = (s: ActivitySection | undefined): string => activityBlock(s);

/** The page's Activity section, cut out of the page. */
function activityHtml(html: string): string {
  const start = html.indexOf('<section id="activity">');
  if (start < 0) return '';
  return html.slice(start, html.indexOf('</section>', start) + '</section>'.length);
}

/** A page view with the given Activity section (no other section's data), as the page is built. */
function pageWith(activity: ActivitySection | undefined, over: Partial<PageView> = {}): string {
  const view: PageView = {
    asOf: NOW,
    hour: 10,
    stop: { kind: 'absent', path: '/state/platform-stop.json' },
    checkout: { ok: true, tenant: TENANT, project: PROJECT },
    integrity: { ok: true },
    cards: [],
    projects: [],
    ownProjects: { ok: true, projects: [], total: 0 },
    run: { kind: 'absent' },
    notes: { ok: true, newest: [], total: 0 },
    ...(activity === undefined ? {} : { activity }),
    ...over,
  };
  return renderPage(view);
}

/** A System whose folder look, file look or file read spends the whole allowance, on the path that ends with `part`. */
function sysSpendingAt(part: string, when: 'look' | 'read'): { readonly sys: System; readonly budget: Budget } {
  const base = fixedClock();
  const budget = new Budget();
  const stat = base.statWithin;
  if (stat === undefined) throw new Error('the fixture System has no statWithin');
  const sys: System = {
    ...base,
    statWithin: (within, p) => {
      const st = stat(within, p);
      if (when === 'look' && p.endsWith(part)) budget.admitRead(DEFAULT_LIMITS.readBytes + 1);
      return st;
    },
    readText: (p) => {
      const text = base.readText(p);
      if (when === 'read' && p.endsWith(part)) budget.admitRead(DEFAULT_LIMITS.readBytes + 1);
      return text;
    },
  };
  return { sys, budget };
}

describe('the fixed sentences: each is exact, and each is the whole of its reason', () => {
  it('the intro says what the records are, and does not say how a run ended or that the work was done', () => {
    expect(ACTIVITY_INTRO).toBe(
      'These are the records in the files of this checkout, as they are on disk. A run start record does not say how the run ended. A decision record does not say the work was done.',
    );
    expect(htmlOf(activityOf(newRoot()))).toContain(ACTIVITY_INTRO);
  });

  it('the absent and not-identified sentences, exactly', () => {
    expect(NO_DECISIONS).toBe('No gatekeeper decision is recorded in this checkout.');
    expect(NO_RUNS).toBe('No governed run start is recorded in this checkout.');
    expect(NOTHING_LISTED).toBe('No row is listed from the records read.');
    expect(INCOMPLETE).toBe('The list is not complete: a source was not read in full, and that source shows no rows.');
    expect(OWNER_NOTE).toBe('Owner note recorded.');
    expect(UNKNOWN_VALUE).toBe('a value this page does not know');
    expect(UNKNOWN_ID).toBe('an id this page cannot show');
    expect(sentenceOf(NO_IDENTITY)).toBe('Not read: this page could not identify its checkout.');
  });

  it('a section for a page that could not identify its checkout says so, with the fixed sentence', () => {
    const html = htmlOf(undefined);
    expect(html).toContain('<section id="activity">');
    expect(html).toContain('<p class="muted">Not read: this page could not identify its checkout.</p>');
    expect(activityIncomplete(undefined)).toBe(false);
  });

  it('with no records at all, the three sources say they are absent, and nothing is listed', () => {
    const s = activityOf(newRoot());
    expect(s.rows).toEqual([]);
    expect(s.lines).toEqual([NO_DECISIONS, NO_RUNS, 'Owner notes: 0 read.', NOTHING_LISTED]);
    expect(s.incomplete).toBe(false);
    expect(activityIncomplete(s)).toBe(false);
  });
});

describe('a gatekeeper decision record is listed as one fixed sentence, with its time in UTC', () => {
  it('a known decision is shown as its value, with the phase id and the UTC time', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-one.json');
    const s = activityOf(root);
    const html = htmlOf(s);
    expect(html).toContain('<span>27 Dec 2026, 08:00 UTC</span> A gatekeeper decision record says APPROVED_TO_PROCEED for phase p1.');
    expect(s.lines).toContain('Gatekeeper decision records: 1 read.');
  });

  it.each(GATEKEEPER_VERDICTS)('the known value %s is shown as itself', (verdict) => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-known.json', { decision: verdict });
    expect(htmlOf(activityOf(root))).toContain(`A gatekeeper decision record says ${verdict} for phase p1.`);
  });

  it('a value the page does not know is shown as the fixed words, never as the value', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-unknown.json', { decision: 'MADE_UP_VERDICT' });
    const html = htmlOf(activityOf(root));
    expect(html).toContain(`A gatekeeper decision record says ${UNKNOWN_VALUE} for phase p1.`);
    expect(html).not.toContain('MADE_UP_VERDICT');
  });

  it('a phase id that does not match the shape is replaced by the fixed words, and the row is still listed', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-badid.json', { phaseId: 'p 1 <b>' });
    const html = htmlOf(activityOf(root));
    expect(html).toContain(`A gatekeeper decision record says APPROVED_TO_PROCEED for phase ${UNKNOWN_ID}.`);
    expect(html).not.toContain('<b>');
  });

  it('an id of exactly 80 characters is shown, and one of 81 is not', () => {
    const ok80 = `p${'a'.repeat(79)}`;
    const bad81 = `p${'a'.repeat(80)}`;
    const root = newRoot();
    decisionFile(root, 'GKDEC-80.json', { phaseId: ok80, decidedAt: '2026-12-27T08:00:00Z' });
    decisionFile(root, 'GKDEC-81.json', { phaseId: bad81, decidedAt: '2026-12-27T07:00:00Z' });
    const html = htmlOf(activityOf(root));
    expect(html).toContain(`for phase ${ok80}.`);
    expect(html).toContain(`for phase ${UNKNOWN_ID}.`);
    expect(html).not.toContain(bad81);
  });

  it('the decision id, the decided-by name and the reason are never shown (canaries)', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-canary.json');
    const html = htmlOf(activityOf(root));
    expect(html).not.toContain(CANARY_REASON);
    expect(html).not.toContain(CANARY_DECIDER);
    expect(html).not.toContain('GKDEC-GKREQ-aaa001');
  });

  it('a record written with the decision schema of the core is listed; another schema version is malformed', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-ok.json');
    decisionFile(root, 'GKDEC-v2.json', { schemaVersion: '2.0.0' });
    const s = activityOf(root);
    expect(s.rows).toHaveLength(1);
    expect(s.lines).toContain('Gatekeeper decision records: 2 read.');
    expect(s.lines).toContain('1 record could not be read and is not listed.');
  });
});

describe('a governed run start record is listed as one fixed sentence: it does not say how the run ended', () => {
  it('the sentence, with the phase and the worker, and the UTC time of the start', () => {
    const root = newRoot();
    runFile(root, 'sess-aaa001.invocation.json');
    const s = activityOf(root);
    const html = htmlOf(s);
    expect(html).toContain('<span>27 Dec 2026, 09:00 UTC</span> A run start record names phase p1 and worker w1.');
    expect(s.lines).toContain('Run start records: 1 read.');
    // The intro says "how the run ended" as a disclaimer; the ROWS say nothing about an outcome.
    expect(html.slice(html.indexOf('<ul>'), html.indexOf('</ul>'))).not.toMatch(/finished|ended|succeeded|failed/i);
  });

  it('the brief and the session id are never shown (canary)', () => {
    const root = newRoot();
    runFile(root, 'sess-aaa002.invocation.json');
    const html = htmlOf(activityOf(root));
    expect(html).not.toContain(CANARY_BRIEF);
    expect(html).not.toContain('sess-aaa001');
    expect(html).not.toContain('inv-aaa001');
  });

  it('a worker id that does not match the shape is replaced by the fixed words', () => {
    const root = newRoot();
    runFile(root, 'sess-bad.invocation.json', { workerId: '../etc' });
    expect(htmlOf(activityOf(root))).toContain(`A run start record names phase p1 and worker ${UNKNOWN_ID}.`);
  });

  it('the run record schema is the one loop/invocation.ts writes (the mirror is kept in step)', () => {
    const root = newRoot();
    runFile(root, 'sess-mirror.invocation.json', { schemaVersion: INVOCATION_SCHEMA_VERSION });
    expect(activityOf(root).rows).toHaveLength(1);
  });

  it('a run start record of another schema version is not read: counted as could not be read, and not listed', () => {
    const root = newRoot();
    runFile(root, 'sess-v2.invocation.json', { schemaVersion: '2.0.0' });
    const s = activityOf(root);
    expect(s.rows).toEqual([]);
    expect(s.lines).toContain('1 record could not be read and is not listed.');
  });

  it('only names ending .invocation.json are read: the other kinds in the folder are ignored silently, not failures', () => {
    const root = newRoot();
    put(root, RUN, 'sess-x.brief.json', '{}');
    put(root, RUN, 'sess-x.effects.json', 'not json');
    put(root, RUN, 'sess-x.evidence.json', 'not json');
    const s = activityOf(root);
    expect(s.lines).toContain('Run start records: 0 read.');
    expect(s.lines.join(' ')).not.toMatch(/could not be read|not read/);
    expect(s.incomplete).toBe(false);
  });

  it('more than 400 run start records: none is listed, the source says so, and the other sources still show', () => {
    const root = newRoot();
    for (let i = 0; i <= RUN_START_LIMIT; i += 1) runFile(root, `sess-${String(i).padStart(4, '0')}.invocation.json`);
    decisionFile(root, 'GKDEC-survives.json');
    const s = activityOf(root);
    const html = htmlOf(s);
    expect(s.lines).toContain(sentenceOf(RUNS_OVER_LIMIT));
    expect(html).not.toContain('A run start record names');
    expect(html).toContain('A gatekeeper decision record says APPROVED_TO_PROCEED for phase p1.');
    expect(s.incomplete).toBe(true);
    expect(html).toContain(INCOMPLETE);
  });

  it('exactly 400 run start records are all read', () => {
    const root = newRoot();
    for (let i = 0; i < RUN_START_LIMIT; i += 1) runFile(root, `sess-${String(i).padStart(4, '0')}.invocation.json`);
    const s = activityOf(root);
    expect(s.lines).toContain(`Run start records: ${RUN_START_LIMIT} read.`);
    expect(s.incomplete).toBe(false);
  });
});

describe('a note is listed as the fixed sentence, and its words never are', () => {
  it('a note in the notes outcome is listed as "Owner note recorded." at its own time', () => {
    const s = activityOf(newRoot(), { notes: { ok: true, newest: [noteOf()], total: 1 } });
    expect(htmlOf(s)).toContain('<span>27 Dec 2026, 07:00 UTC</span> Owner note recorded.');
    expect(s.lines).toContain('Owner notes: 1 read.');
  });

  it('the words of a note are never shown (canary)', () => {
    const html = htmlOf(activityOf(newRoot(), { notes: { ok: true, newest: [noteOf()], total: 1 } }));
    expect(html).not.toContain(CANARY_NOTE);
  });

  it('a note whose time is not readable is not listed, and is counted', () => {
    const s = activityOf(newRoot(), { notes: { ok: true, newest: [noteOf({ at: '2026-12-27 07:00' })], total: 1 } });
    expect(s.rows).toEqual([]);
    expect(s.lines).toContain('1 record without a readable time is not listed.');
  });

  it('when the notes outcome holds fewer notes than the notes total, the notes are not listed as whole (none shown)', () => {
    const notes: ActivityNotes = { ok: true, newest: [noteOf()], total: 25 };
    const s = activityOf(newRoot(), { notes });
    expect(s.rows.filter((r) => r.source === 'note')).toEqual([]);
    expect(s.lines).toContain(sentenceOf(NOTES_NOT_KEPT));
    expect(s.lines).not.toContain('Owner notes: 25 read.');
    expect(s.incomplete).toBe(true);
  });

  it('a notes outcome that could not be read gives the one fixed reason, and no note rows', () => {
    const s = activityOf(newRoot(), { notes: { ok: false, reason: 'notes could not be read' } });
    expect(s.lines).toContain(sentenceOf(NOTES_FAILED));
    expect(s.lines).toContain('Not read: the owner notes could not be read; the reason is under "Your notes".');
    expect(s.incomplete).toBe(true);
  });

  it('a notes outcome whose reason is an allowance one still gets the fixed reason: the gather does not separate the two (residual UI6B-R7)', () => {
    const s = activityOf(newRoot(), { notes: { ok: false, reason: 'not read in full: the page ran out of its allowance for this refresh (20 seconds)' } });
    expect(s.lines).toContain(sentenceOf(NOTES_FAILED));
    expect(s.lines.join(' ')).not.toContain('20 seconds');
    expect(s.incomplete).toBe(true);
  });

  it('a notes reason that names a file from disk is never printed (canary)', () => {
    const canary = 'CANARY-FILE-7f3a';
    for (const reason of [`notes could not be read: the file 000003.json in the notes folder is not a valid note ${canary}`, `not read in full: ${canary}`]) {
      const s = activityOf(newRoot(), { notes: { ok: false, reason } });
      expect(s.lines.join(' ')).not.toContain(canary);
      expect(htmlOf(s)).not.toContain(canary);
      expect(htmlOf(s)).not.toContain('000003.json');
    }
  });
});

describe('the list: interleaved by time, deterministic, and limited to 30 rows', () => {
  it('rows from all three sources are interleaved newest first', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-a.json', { decidedAt: '2026-12-27T08:00:00Z' });
    decisionFile(root, 'GKDEC-b.json', { decidedAt: '2026-12-27T10:00:00Z', phaseId: 'p10' });
    runFile(root, 'sess-r.invocation.json', { createdAt: '2026-12-27T09:00:00Z' });
    const s = activityOf(root, { notes: { ok: true, newest: [noteOf()], total: 1 } });
    const html = htmlOf(s);
    const at = (t: string): number => html.indexOf(t);
    expect(at('for phase p10')).toBeLessThan(at('A run start record names'));
    expect(at('A run start record names')).toBeLessThan(at('for phase p1.'));
    expect(at('for phase p1.')).toBeLessThan(at('Owner note recorded.'));
    expect(s.rows.map((r) => r.source)).toEqual(['decision', 'run', 'decision', 'note']);
  });

  it('ties are broken by source (decision, then note, then run), then by the record id', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-t.json', { decisionId: 'GKDEC-tie-2', decidedAt: '2026-12-27T09:00:00Z' });
    decisionFile(root, 'GKDEC-u.json', { decisionId: 'GKDEC-tie-1', decidedAt: '2026-12-27T09:00:00Z' });
    runFile(root, 'sess-t.invocation.json', { createdAt: '2026-12-27T09:00:00Z', invocationId: 'inv-tie' });
    const s = activityOf(root, { notes: { ok: true, newest: [noteOf({ at: '2026-12-27T09:00:00Z' })], total: 1 } });
    expect(s.rows.map((r) => `${r.source}:${r.id}`)).toEqual(['decision:GKDEC-tie-1', 'decision:GKDEC-tie-2', 'note:' + noteOf().ref, 'run:inv-tie']);
  });

  it('the same records give the same list on every read', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-s.json', { decidedAt: '2026-12-27T08:00:00Z' });
    runFile(root, 'sess-s.invocation.json', { createdAt: '2026-12-27T08:00:00Z' });
    expect(htmlOf(activityOf(root))).toBe(htmlOf(activityOf(root)));
  });

  it(`at most ${ACTIVITY_ROWS} rows are shown, and the line says how many of how many`, () => {
    const root = newRoot();
    for (let i = 0; i < ACTIVITY_ROWS + 5; i += 1) decisionFile(root, `GKDEC-${i}.json`, { decisionId: `GKDEC-n${i}`, decidedAt: `2026-12-27T08:${String(i).padStart(2, '0')}:00Z` });
    const s = activityOf(root);
    expect(s.rows).toHaveLength(ACTIVITY_ROWS);
    expect(s.lines).toContain(`Showing ${ACTIVITY_ROWS} of ${ACTIVITY_ROWS + 5} rows. 5 rows are left out by the limit of ${ACTIVITY_ROWS}.`);
    // The newest are the ones kept: the oldest five are the ones left out.
    expect(htmlOf(s)).not.toContain('<span>27 Dec 2026, 08:00 UTC</span>');
    expect(htmlOf(s).match(/<li>/g)).toHaveLength(ACTIVITY_ROWS);
  });

  it('no limit line when the rows fit', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-fit.json');
    expect(activityOf(root).lines.join(' ')).not.toMatch(/Showing/);
  });
});

describe('a record that cannot be listed is counted and said, and never listed', () => {
  it('malformed JSON, a non-object, a missing field, a wrong type: each is counted as could not be read', () => {
    const root = newRoot();
    put(root, DEC, 'GKDEC-json.json', '{ not json');
    put(root, DEC, 'GKDEC-array.json', '[]');
    const noTime = decisionOf();
    delete noTime['decidedAt'];
    put(root, DEC, 'GKDEC-nodecided.json', JSON.stringify(noTime));
    decisionFile(root, 'GKDEC-wrongtype.json', { decision: 7 });
    const s = activityOf(root);
    expect(s.rows).toEqual([]);
    expect(s.lines).toContain('Gatekeeper decision records: 4 read.');
    expect(s.lines).toContain('4 records could not be read and are not listed.');
    expect(htmlOf(s)).not.toContain('A gatekeeper decision record says');
  });

  it('a run start record with a wrong type is counted as could not be read', () => {
    const root = newRoot();
    runFile(root, 'sess-w.invocation.json', { workerId: 3 });
    runFile(root, 'sess-ok.invocation.json');
    const s = activityOf(root);
    expect(s.lines).toContain('1 record could not be read and is not listed.');
    expect(s.rows.map((r) => r.source)).toEqual(['run']);
  });

  it('a record with no readable time is not listed, and is counted', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-t1.json', { decidedAt: '2026-12-27 08:00' });
    decisionFile(root, 'GKDEC-t2.json', { decidedAt: '2026-13-27T08:00:00Z' });
    decisionFile(root, 'GKDEC-t3.json', { decidedAt: '2026-12-27T08:00:00Z' });
    runFile(root, 'sess-t.invocation.json', { createdAt: 'yesterday' });
    const s = activityOf(root);
    expect(s.lines).toContain('2 records without a readable time are not listed.');
    expect(s.lines).toContain('1 record without a readable time is not listed.');
    expect(s.rows).toHaveLength(1);
  });

  it('a record of another project is not listed, and is counted', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-other.json', { projectId: 'some-other-project' });
    decisionFile(root, 'GKDEC-other2.json', { projectId: 'some-other-project' });
    runFile(root, 'sess-other.invocation.json', { projectId: 'some-other-project' });
    const s = activityOf(root);
    expect(s.lines).toContain('2 records of another project are not listed.');
    expect(s.lines).toContain('1 record of another project is not listed.');
    expect(s.rows).toEqual([]);
  });

  it('a file that is not JSON in the decisions folder is not listed, and the other records still are', () => {
    const root = newRoot();
    put(root, DEC, 'GKDEC-broken.json', 'x');
    decisionFile(root, 'GKDEC-good.json');
    const s = activityOf(root);
    expect(s.rows).toHaveLength(1);
    expect(s.lines).toContain('1 record could not be read and is not listed.');
    expect(s.incomplete).toBe(false);
  });

  it('a name that is not a .json record in the decisions folder is ignored silently', () => {
    const root = newRoot();
    put(root, DEC, 'README.txt', 'hello');
    const s = activityOf(root);
    expect(s.lines).toContain('Gatekeeper decision records: 0 read.');
    expect(s.lines.join(' ')).not.toMatch(/could not be read/);
  });
});

describe('a source not read in full shows no rows, says why, and does not hide another source', () => {
  it('a decisions folder that is a file is not read: a fixed sentence, and the other sources still show', () => {
    const root = newRoot();
    mkdirSync(join(root, '.projectops'), { recursive: true });
    writeFileSync(join(root, ...DEC), 'x');
    runFile(root, 'sess-still.invocation.json');
    const s = activityOf(root);
    expect(s.lines).toContain(`Not read: ${NOT_A_FOLDER}.`);
    expect(htmlOf(s)).toContain('A run start record names phase p1 and worker w1.');
    expect(s.incomplete).toBe(true);
  });

  it('a runs folder that is a file is not read, and names the same reason', () => {
    const root = newRoot();
    mkdirSync(join(root, '.projectops'), { recursive: true });
    writeFileSync(join(root, ...RUN), 'x');
    decisionFile(root, 'GKDEC-still.json');
    const s = activityOf(root);
    expect(s.lines).toContain(`Not read: ${NOT_A_FOLDER}.`);
    expect(htmlOf(s)).toContain('A gatekeeper decision record says');
  });

  it('a folder that cannot be listed is not read, with its reason (listing refused by the System)', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-list.json');
    const base = fixedClock();
    const sys: System = { ...base, listDirBounded: () => ({ kind: 'failed' }) };
    const s = activityOf(root, { sys });
    expect(s.lines).toContain(`Not read: ${NOT_LISTED}.`);
    expect(s.rows.filter((r) => r.source === 'decision')).toEqual([]);
    expect(s.incomplete).toBe(true);
  });

  it('a folder over the listing limit is not read, with its reason', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-over.json');
    const base = fixedClock();
    const sys: System = { ...base, listDirBounded: () => ({ kind: 'over' }) };
    const s = activityOf(root, { sys });
    expect(s.lines).toContain(`Not read: ${OVER_LIMIT}.`);
    expect(s.rows).toEqual([]);
  });

  it('a record file that is a hard link (more than one name) makes its source unread, with the file reason', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-linked.json');
    const elsewhere = scratch('activity-shared');
    linkSync(join(root, ...DEC, 'GKDEC-linked.json'), join(elsewhere, 'shared.json'));
    runFile(root, 'sess-ok.invocation.json');
    const s = activityOf(root);
    expect(s.lines).toContain(`Not read: ${FILE_NOT_READ}.`);
    expect(htmlOf(s)).not.toContain('A gatekeeper decision record says');
    expect(htmlOf(s)).toContain('A run start record names');
  });

  it('a record file over the size the page reads makes its source unread, with the file reason', () => {
    const root = newRoot();
    put(root, DEC, 'GKDEC-big.json', 'x'.repeat(MAX_READ_BYTES + 1));
    expect(activityOf(root).lines).toContain(`Not read: ${FILE_NOT_READ}.`);
  });

  it('a record file that cannot be read makes its source unread, with the file reason', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-unreadable.json');
    const base = fixedClock();
    const sys: System = { ...base, readText: () => null };
    const s = activityOf(root, { sys });
    expect(s.lines).toContain(`Not read: ${FILE_NOT_READ}.`);
    expect(s.rows).toEqual([]);
  });
});

describe('the allowance: spent before, during the look, and during a read, for each source', () => {
  it('spent before the section: every folder source says so, and nothing is claimed absent', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-pre.json');
    runFile(root, 'sess-pre.invocation.json');
    const budget = new Budget();
    budget.admitRead(DEFAULT_LIMITS.readBytes + 1);
    const s = activityOf(root, { budget });
    expect(s.lines.filter((l) => /^Not read in full: the page ran out of its allowance/.test(l))).toHaveLength(2);
    expect(s.lines.join(' ')).not.toMatch(/No gatekeeper decision|No governed run start/);
    expect(s.rows).toEqual([]);
    expect(s.incomplete).toBe(true);
  });

  it.each([
    ['the decisions folder', 'gatekeeper-decisions', 'decision'],
    ['the run start folder', 'execution', 'run'],
  ])('spent while %s is being looked at: "not read in full", never absent, and no rows from it', (_name, folderPart, source) => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-look.json');
    runFile(root, 'sess-look.invocation.json');
    const { sys, budget } = sysSpendingAt(folderPart, 'look');
    const s = activityOf(root, { sys, budget });
    expect(s.lines.filter((l) => /^Not read in full: /.test(l)).length).toBeGreaterThan(0);
    expect(s.lines.join(' ')).not.toMatch(/No gatekeeper decision|No governed run start/);
    expect(s.rows.filter((r) => r.source === source)).toEqual([]);
    expect(s.incomplete).toBe(true);
  });

  it.each([
    ['a decision record', 'GKDEC-read.json', 'decision'],
    ['a run start record', 'sess-read.invocation.json', 'run'],
  ])('spent while %s is being looked at (its own file): "not read in full", and none of its rows (%s)', (_name, file, source) => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-read.json');
    runFile(root, 'sess-read.invocation.json');
    const { sys, budget } = sysSpendingAt(file, 'look');
    const s = activityOf(root, { sys, budget });
    expect(s.lines.find((l) => /^Not read in full: /.test(l))).toBeDefined();
    expect(s.rows.filter((r) => r.source === source)).toEqual([]);
    expect(s.incomplete).toBe(true);
  });

  it.each([
    ['a decision record', 'GKDEC-read.json', 'decision'],
    ['a run start record', 'sess-read.invocation.json', 'run'],
  ])('spent while %s is being read: "not read in full", and none of its rows (%s)', (_name, file, source) => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-read.json');
    runFile(root, 'sess-read.invocation.json');
    const { sys, budget } = sysSpendingAt(file, 'read');
    const s = activityOf(root, { sys, budget });
    expect(s.lines.find((l) => l.startsWith('Not read in full: '))).toBeDefined();
    expect(s.rows.filter((r) => r.source === source)).toEqual([]);
    expect(s.lines.join(' ')).not.toContain('could not be read and is not listed');
    expect(s.incomplete).toBe(true);
  });

  it('spent before the notes are looked at: the notes outcome says so, and no note row is listed', () => {
    const budget = new Budget();
    budget.admitRead(DEFAULT_LIMITS.readBytes + 1);
    const s = activityOf(newRoot(), { budget, notes: { ok: false, reason: 'not read in full: the page ran out of its allowance for this refresh (20 seconds)' } });
    expect(s.lines).toContain(sentenceOf(NOTES_FAILED));
    expect(s.rows).toEqual([]);
  });
});

describe('the section never claims the work finished, and never shows free text (every fixture)', () => {
  const fixtures: Array<[string, () => ActivitySection]> = [
    ['an empty checkout', () => activityOf(newRoot())],
    [
      'every source with a record',
      () => {
        const root = newRoot();
        decisionFile(root, 'GKDEC-f.json');
        runFile(root, 'sess-f.invocation.json');
        return activityOf(root, { notes: { ok: true, newest: [noteOf()], total: 1 } });
      },
    ],
    [
      'every way a record is left out',
      () => {
        const root = newRoot();
        put(root, DEC, 'GKDEC-bad.json', '{');
        decisionFile(root, 'GKDEC-oth.json', { projectId: 'other' });
        decisionFile(root, 'GKDEC-nt.json', { decidedAt: 'soon' });
        runFile(root, 'sess-id.invocation.json', { workerId: '<x>' });
        return activityOf(root, { notes: { ok: true, newest: [noteOf({ at: 'soon' })], total: 1 } });
      },
    ],
    ['an unread decisions folder', () => activityOf(newRoot(), { budget: (() => { const b = new Budget(); b.admitRead(DEFAULT_LIMITS.readBytes + 1); return b; })() })],
    ['a notes outcome not read', () => activityOf(newRoot(), { notes: { ok: false, reason: 'notes could not be read' } })],
  ];
  it.each(fixtures)('%s: no forbidden word, no record free text, no id that is not shown', (_name, make) => {
    const s = make();
    const html = htmlOf(s);
    const page = pageWith(s);
    for (const text of [html, activityHtml(page)]) {
      expect(text).not.toMatch(FORBIDDEN);
      expect(text).not.toContain(CANARY_REASON);
      expect(text).not.toContain(CANARY_DECIDER);
      expect(text).not.toContain(CANARY_BRIEF);
      expect(text).not.toContain(CANARY_NOTE);
      expect(text).not.toContain('GKDEC-GKREQ-aaa001');
      expect(text).not.toMatch(/<script/i);
    }
  });

  it('the canaries are in the records of the full fixture, and still do not reach the full page', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-full.json');
    runFile(root, 'sess-full.invocation.json');
    const s = activityOf(root, { notes: { ok: true, newest: [noteOf()], total: 1 } });
    const page = pageWith(s);
    for (const c of [CANARY_REASON, CANARY_DECIDER, CANARY_BRIEF, CANARY_NOTE]) expect(page).not.toContain(c);
    expect(page).toContain('A gatekeeper decision record says APPROVED_TO_PROCEED for phase p1.');
  });
});

describe('the section in the page: its place, the sidebar link, the pill, the phone copy', () => {
  it('sits after Costs and before My projects; the sidebar Activity item is a live in-page link', () => {
    const html = pageWith(activityOf(newRoot()));
    expect(html).toContain('<li class="live"><a href="#activity">Activity</a></li>');
    const at = (s: string) => html.indexOf(s);
    expect(at('id="costs"')).toBeLessThan(at('id="activity"'));
    expect(at('id="activity"')).toBeLessThan(at('id="projects"'));
  });

  it('the phone copy shows the same Activity section, word for word', () => {
    const s = activityOf(newRoot());
    const owner = pageWith(s);
    const phone = pageWith(s, { readOnlyName: 'fixture-desk.example-tailnet.ts.net' });
    expect(activityHtml(phone)).not.toBe('');
    expect(activityHtml(phone)).toBe(activityHtml(owner));
    expect(phone).toContain('<li class="live"><a href="#activity">Activity</a></li>');
  });

  it('a section that is not read in full turns the pill amber, not green', () => {
    const budget = new Budget();
    budget.admitRead(DEFAULT_LIMITS.readBytes + 1);
    const incomplete = activityOf(newRoot(), { budget });
    expect(activityIncomplete(incomplete)).toBe(true);
    const html = pageWith(incomplete);
    expect(html).toContain('Not everything could be read');
    expect(html).not.toContain('Emergency stop is off');
    expect(html).toContain(INCOMPLETE);
  });

  it('a complete section leaves the pill as it was (green), and shows no warning', () => {
    const complete = activityOf(newRoot());
    expect(activityIncomplete(complete)).toBe(false);
    const html = pageWith(complete);
    expect(html).toContain('Emergency stop is off');
    expect(html).not.toContain(INCOMPLETE);
  });

  it('the page adds no script: the whole page has no script tag', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-sc.json');
    expect(pageWith(activityOf(root))).not.toMatch(/<script/i);
  });

});

describe('the gather: the section on the real page, read from this checkout, through the server', () => {
  it('the page shows the section with the records of its own checkout, and the sidebar link is live', async () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: '.projectops/current-state.json' });
    decisionFile(root, 'GKDEC-page.json');
    runFile(root, 'sess-page.invocation.json');
    const inst: Installation = makeInstallation([{ projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) }]);
    confirmInstallation(inst);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2031-05-05T12:00:00Z'));
    try {
      const page = createPage({ sys: fixedClock(), root, source: { installRoot: inst.root, stateDir: inst.stateDir }, refreshMs: 0 });
      const h = await startUiServer({ port: 0, app: page });
      let html: string;
      try {
        html = await (await fetch(h.url, { headers: { Authorization: `Basic ${Buffer.from(`owner:${h.key}`, 'utf8').toString('base64')}` } })).text();
      } finally {
        await h.close();
      }
      const section = activityHtml(html);
      expect(section).toContain('A gatekeeper decision record says APPROVED_TO_PROCEED for phase p1.');
      expect(section).toContain('A run start record names phase p1 and worker w1.');
      expect(section).toContain('Gatekeeper decision records: 1 read.');
      expect(section).toContain('Run start records: 1 read.');
      expect(html).toContain('<li class="live"><a href="#activity">Activity</a></li>');
      expect(html).not.toContain(CANARY_REASON);
      expect(html).not.toMatch(/<script/i);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the schema versions and the verdicts are read exactly as the writers write them', () => {
  it('the decision schema is the core one, and the run start schema is the one the writer uses', () => {
    expect(GATEKEEPER_DECISION_SCHEMA_VERSION).toBe('1.0.0');
    expect(INVOCATION_SCHEMA_VERSION).toBe('1.0.0');
  });
});

describe('clause coverage: the checks before a look, the time allowance, the order, and the boundaries', () => {
  it('spent before the section: no filesystem claim is made at all, so nothing is looked at', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-nolook.json');
    runFile(root, 'sess-nolook.invocation.json');
    const base = fixedClock();
    const seen: string[] = [];
    const sys: System = {
      ...base,
      statWithin: (within, p) => {
        seen.push(p);
        return (base.statWithin as NonNullable<System['statWithin']>)(within, p);
      },
      listDirBounded: (p, max) => {
        seen.push(p);
        return (base.listDirBounded as NonNullable<System['listDirBounded']>)(p, max);
      },
      readText: (p) => {
        seen.push(p);
        return base.readText(p);
      },
    };
    const budget = new Budget();
    budget.admitRead(DEFAULT_LIMITS.readBytes + 1);
    const s = activityOf(root, { sys, budget });
    expect(seen).toEqual([]);
    expect(s.lines.filter((l) => /^Not read in full: /.test(l))).toHaveLength(2);
    expect(s.lines).not.toContain(NOTHING_LISTED);
  });

  it('spent while a folder is listed, with no record in it: "not read in full", never "0 read"', () => {
    const root = newRoot();
    put(root, DEC, 'README.txt', 'x');
    const base = fixedClock();
    const budget = new Budget();
    const sys: System = {
      ...base,
      listDirBounded: (p, max) => {
        const got = (base.listDirBounded as NonNullable<System['listDirBounded']>)(p, max);
        budget.admitRead(DEFAULT_LIMITS.readBytes + 1);
        return got;
      },
    };
    const s = activityOf(root, { sys, budget });
    expect(s.lines.find((l) => /^Not read in full: /.test(l))).toBeDefined();
    expect(s.lines).not.toContain('Gatekeeper decision records: 0 read.');
    expect(s.incomplete).toBe(true);
  });

  it('the time allowance running out during a read: "not read in full" (time), and none of the rows of that source', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-slow.json');
    let now = 0;
    const budget = new Budget({ ...DEFAULT_LIMITS, elapsedMs: 1000 }, () => now);
    const base = fixedClock();
    const sys: System = {
      ...base,
      readText: (p) => {
        const text = base.readText(p);
        if (p.endsWith('GKDEC-slow.json')) now += 5000;
        return text;
      },
    };
    const s = activityOf(root, { sys, budget });
    expect(s.lines.find((l) => /^Not read in full: the page ran out of its time allowance/.test(l))).toBeDefined();
    expect(htmlOf(s)).not.toContain('A gatekeeper decision record says');
    expect(s.incomplete).toBe(true);
  });

  it('a record file of exactly MAX_READ_BYTES is read; one byte more is not', () => {
    const root = newRoot();
    const empty = JSON.stringify(decisionOf({ reason: '' })).length;
    const pad = MAX_READ_BYTES - empty;
    put(root, DEC, 'GKDEC-exact.json', JSON.stringify(decisionOf({ reason: 'x'.repeat(pad) })));
    expect(statSync(join(root, ...DEC, 'GKDEC-exact.json')).size).toBe(MAX_READ_BYTES);
    expect(activityOf(root).rows).toHaveLength(1);
    put(root, DEC, 'GKDEC-over.json', JSON.stringify(decisionOf({ reason: 'x'.repeat(pad + 1) })));
    expect(activityOf(root).lines).toContain(`Not read: ${FILE_NOT_READ}.`);
  });

  it('the same records give the same order whatever order the folder lists them in', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-a.json', { phaseId: 'p1', decisionId: 'GKDEC-same' });
    decisionFile(root, 'GKDEC-b.json', { phaseId: 'p2', decisionId: 'GKDEC-same' });
    const base = fixedClock();
    const sys: System = {
      ...base,
      listDirBounded: (p, max) => {
        const got = (base.listDirBounded as NonNullable<System['listDirBounded']>)(p, max);
        return got.kind === 'ok' ? { kind: 'ok', names: [...got.names].reverse() } : got;
      },
    };
    const html = htmlOf(activityOf(root, { sys }));
    expect(html.indexOf('for phase p1.')).toBeLessThan(html.indexOf('for phase p2.'));
  });

  it('exactly 30 rows: all are shown, and no limit line', () => {
    const root = newRoot();
    for (let i = 0; i < ACTIVITY_ROWS; i += 1) decisionFile(root, `GKDEC-e${i}.json`, { decisionId: `GKDEC-e${i}`, decidedAt: `2026-12-27T08:${String(i).padStart(2, '0')}:00Z` });
    const s = activityOf(root);
    expect(s.rows).toHaveLength(ACTIVITY_ROWS);
    expect(s.lines.join(' ')).not.toMatch(/Showing/);
  });

  it('31 rows: 30 are shown, and the line says that 1 row is left out', () => {
    const root = newRoot();
    for (let i = 0; i <= ACTIVITY_ROWS; i += 1) decisionFile(root, `GKDEC-f${i}.json`, { decisionId: `GKDEC-f${i}`, decidedAt: `2026-12-27T08:${String(i).padStart(2, '0')}:00Z` });
    const s = activityOf(root);
    expect(s.rows).toHaveLength(ACTIVITY_ROWS);
    expect(s.lines).toContain(`Showing ${ACTIVITY_ROWS} of ${ACTIVITY_ROWS + 1} rows. 1 row is left out by the limit of ${ACTIVITY_ROWS}.`);
  });

  it('a phase id of 80 characters is shown in full (the shape rule allows up to 80 after the first)', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-edge.json', { phaseId: `p${'b'.repeat(79)}` });
    expect(htmlOf(activityOf(root))).toContain(`for phase p${'b'.repeat(79)}.`);
  });
});

describe('the limits and the fixed values the page relies on', () => {
  it('the row limit is 30 and the run start limit is 400, as the contract says', () => {
    expect(ACTIVITY_ROWS).toBe(30);
    expect(RUN_START_LIMIT).toBe(400);
  });
});

describe('a folder whose look fails is not called a plain folder; a file read after a larger replacement is refused (UI-6b review)', () => {
  it('statWithin throws for the decisions folder: the sentence says the folder could not be confirmed, not that it is a link or a file', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-look-fails.json');
    const base = fixedClock();
    const stat = base.statWithin as NonNullable<System['statWithin']>;
    const sys: System = {
      ...base,
      statWithin: (within, p) => {
        if (p.endsWith('gatekeeper-decisions')) throw new Error('the look failed');
        return stat(within, p);
      },
    };
    const s = activityOf(root, { sys });
    expect(s.lines).toContain(sentenceOf(NOT_A_FOLDER));
    expect(s.lines).toContain('Not read: its folder could not be confirmed as a plain folder (it may be a link, a junction or not a folder), so it is not read.');
    expect(htmlOf(s)).not.toContain('Gatekeeper decision');
    expect(s.incomplete).toBe(true);
  });

  it('a record file replaced by a larger one between the look and the read is refused, with the file reason', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-grow.json');
    const base = fixedClock();
    const padded = JSON.stringify(decisionOf({ reason: 'x'.repeat(MAX_READ_BYTES) }));
    const sys: System = { ...base, readText: (p) => (p.endsWith('GKDEC-grow.json') ? padded : base.readText(p)) };
    const s = activityOf(root, { sys });
    expect(s.lines).toContain(`Not read: ${FILE_NOT_READ}.`);
    expect(htmlOf(s)).not.toContain('A gatekeeper decision record says');
  });

  it('the size refused after a read is measured in BYTES: a text of fewer characters than the limit but more bytes is refused', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-bytes.json');
    const base = fixedClock();
    // Each e-acute is two bytes in UTF-8: about 0.6 of the limit in characters, about 1.2 of it in bytes.
    const text = JSON.stringify(decisionOf({ reason: '\u00e9'.repeat(Math.floor(MAX_READ_BYTES * 0.6)) }));
    expect(text.length).toBeLessThan(MAX_READ_BYTES);
    expect(Buffer.byteLength(text, 'utf8')).toBeGreaterThan(MAX_READ_BYTES);
    const sys: System = { ...base, readText: (p) => (p.endsWith('GKDEC-bytes.json') ? text : base.readText(p)) };
    expect(activityOf(root, { sys }).lines).toContain(`Not read: ${FILE_NOT_READ}.`);
  });
});

describe('the decision record kind is the one the real decision writer writes (UI-6b review, item D)', () => {
  it('a record written by recordGatekeeperDecisionEvidence is listed, and its recordKind is the one the page checks', () => {
    const root = newRoot();
    const out = recordGatekeeperDecisionEvidence(fixedClock(), root, {
      schemaVersion: GATEKEEPER_DECISION_SCHEMA_VERSION,
      decisionId: 'GKREQ-writer01',
      projectId: PROJECT,
      phaseId: 'p1',
      subjectCommit: 'abc1234',
      requestDigest: 'sha256:0',
      decision: 'APPROVED_TO_PROCEED',
      reason: CANARY_REASON,
      allowedActions: [],
      forbiddenActions: [],
      ownerApprovalRequired: false,
      decidedBy: CANARY_DECIDER,
      decidedAt: '2026-12-27T08:00:00Z',
    });
    expect(out.kind).toBe('written');
    const written = JSON.parse(readFileSync(join(root, '.projectops', 'gatekeeper-decisions', 'GKREQ-writer01.json'), 'utf8')) as Record<string, unknown>;
    expect(written['recordKind']).toBe('gatekeeper-decision-evidence');
    const s = activityOf(root);
    expect(s.lines).toContain('Gatekeeper decision records: 1 read.');
    expect(htmlOf(s)).toContain('A gatekeeper decision record says APPROVED_TO_PROCEED for phase p1.');
    expect(htmlOf(s)).not.toContain(CANARY_REASON);
  });

  it('a decision-shaped record of another recordKind is counted as could not be read', () => {
    const root = newRoot();
    decisionFile(root, 'GKDEC-kind.json', { recordKind: 'something-else' });
    expect(activityOf(root).lines).toContain('1 record could not be read and is not listed.');
  });
});

/**
 * RAW FIXTURES (UI-6b review, item F). These record texts are written BY HAND as strings, never built by JSON.stringify, so
 * what is tested is exactly the bytes on disk: a duplicate key, an escaped key, a byte order mark, trailing text, escapes
 * inside values, and HTML. Each gives its own expectation.
 */
describe('raw record text, written by hand: what the bytes on disk give (UI-6b review, item F)', () => {
  const rawDecision = (body: string): string => body;
  const put1 = (root: string, name: string, text: string): void => put(root, DEC, name, text);

  it('a field written twice: JSON.parse keeps the LAST one, so the row shows the last value, never the first', () => {
    const root = newRoot();
    put1(root, 'GKDEC-dup.json', rawDecision('{"schemaVersion":"1.0.0","recordKind":"gatekeeper-decision-evidence","decisionId":"GKDEC-dup","projectId":"projectos","phaseId":"p1","decision":"DO_NOT_PROCEED","decision":"APPROVED_TO_PROCEED","reason":"r","decidedBy":"d","decidedAt":"2026-12-27T08:00:00Z"}'));
    const html = htmlOf(activityOf(root));
    expect(html).toContain('A gatekeeper decision record says APPROVED_TO_PROCEED for phase p1.');
    expect(html).not.toContain('DO_NOT_PROCEED');
  });

  it('a key written with a unicode escape (phase\\u0049d) is the key phaseId once parsed, and is shown', () => {
    const root = newRoot();
    put1(root, 'GKDEC-esc.json', rawDecision('{"schemaVersion":"1.0.0","recordKind":"gatekeeper-decision-evidence","decisionId":"GKDEC-esc","projectId":"projectos","phase\\u0049d":"p7","decision":"APPROVED_TO_PROCEED","reason":"r","decidedBy":"d","decidedAt":"2026-12-27T08:00:00Z"}'));
    expect(htmlOf(activityOf(root))).toContain('for phase p7.');
  });

  it('a byte order mark at the start of the file: JSON.parse refuses it, so the record is counted as could not be read, not listed', () => {
    const root = newRoot();
    put1(root, 'GKDEC-bom.json', '\uFEFF{"schemaVersion":"1.0.0","recordKind":"gatekeeper-decision-evidence","decisionId":"GKDEC-bom","projectId":"projectos","phaseId":"p1","decision":"APPROVED_TO_PROCEED","reason":"r","decidedBy":"d","decidedAt":"2026-12-27T08:00:00Z"}');
    const s = activityOf(root);
    expect(s.rows).toEqual([]);
    expect(s.lines).toContain('1 record could not be read and is not listed.');
  });

  it('trailing text after the object: not one JSON value, so counted as could not be read', () => {
    const root = newRoot();
    put1(root, 'GKDEC-tail.json', '{"schemaVersion":"1.0.0","recordKind":"gatekeeper-decision-evidence","decisionId":"GKDEC-tail","projectId":"projectos","phaseId":"p1","decision":"APPROVED_TO_PROCEED","reason":"r","decidedBy":"d","decidedAt":"2026-12-27T08:00:00Z"} and more');
    const s = activityOf(root);
    expect(s.rows).toEqual([]);
    expect(s.lines).toContain('1 record could not be read and is not listed.');
  });

  it('an id with a trailing newline inside the string (an escaped \\n) is NOT an id the page can show: the shape test refuses it', () => {
    const root = newRoot();
    put1(root, 'GKDEC-nl.json', rawDecision('{"schemaVersion":"1.0.0","recordKind":"gatekeeper-decision-evidence","decisionId":"GKDEC-nl","projectId":"projectos","phaseId":"p1\\n","decision":"APPROVED_TO_PROCEED","reason":"r","decidedBy":"d","decidedAt":"2026-12-27T08:00:00Z"}'));
    expect(htmlOf(activityOf(root))).toContain(`for phase ${UNKNOWN_ID}.`);
    // Proof of the regular expression itself: in JavaScript, a dollar sign without the m flag does not match before a final newline.
    expect(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test('p1\n')).toBe(false);
    expect(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test('p1')).toBe(true);
  });

  it('a raw line break inside a string is not valid JSON: counted as could not be read', () => {
    const root = newRoot();
    put1(root, 'GKDEC-rawnl.json', '{"schemaVersion":"1.0.0","recordKind":"gatekeeper-decision-evidence","decisionId":"GKDEC-rawnl","projectId":"projectos","phaseId":"p1\n","decision":"APPROVED_TO_PROCEED","reason":"r","decidedBy":"d","decidedAt":"2026-12-27T08:00:00Z"}');
    expect(activityOf(root).lines).toContain('1 record could not be read and is not listed.');
  });

  it('HTML in an id: the id is replaced by the fixed words, and the raw HTML never reaches the page', () => {
    const root = newRoot();
    put1(root, 'GKDEC-html.json', rawDecision('{"schemaVersion":"1.0.0","recordKind":"gatekeeper-decision-evidence","decisionId":"GKDEC-html","projectId":"projectos","phaseId":"<img src=x onerror=alert(1)>","decision":"APPROVED_TO_PROCEED","reason":"r","decidedBy":"d","decidedAt":"2026-12-27T08:00:00Z"}'));
    put1(root, 'GKDEC-script.json', rawDecision('{"schemaVersion":"1.0.0","recordKind":"gatekeeper-decision-evidence","decisionId":"GKDEC-script","projectId":"projectos","phaseId":"</script><script>alert(2)</script>","decision":"APPROVED_TO_PROCEED","reason":"r","decidedBy":"d","decidedAt":"2026-12-27T08:00:00Z"}'));
    const html = htmlOf(activityOf(root));
    expect(html.split(`for phase ${UNKNOWN_ID}.`).length - 1).toBe(2);
    for (const bad of ['<img', 'onerror', '<script', 'alert(', '</script']) expect(html).not.toContain(bad);
    const page = pageWith(activityOf(root));
    expect(page).not.toMatch(/<script/i);
    expect(page).not.toContain('<img');
  });

  it('HTML in a worker id of a run start record: the fixed words, and no tag reaches the page', () => {
    const root = newRoot();
    put(root, RUN, 'sess-html.invocation.json', '{"schemaVersion":"1.0.0","invocationId":"inv-html","createdAt":"2026-12-27T09:00:00Z","projectId":"projectos","phaseId":"p1","sessionId":"sess-html","workerId":"<b>w</b>","workerKind":"claude-code"}');
    const html = htmlOf(activityOf(root));
    expect(html).toContain(`A run start record names phase p1 and worker ${UNKNOWN_ID}.`);
    expect(html).not.toContain('<b>');
  });
});
