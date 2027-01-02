/**
 * The Workers section (UI-6c, first slice), on real files in scratch folders through the real narrowed System. Every fixed
 * sentence has a test. Configuration and usage fixtures are mostly hand-written raw text (not JSON.stringify), so what is
 * tested is the text a person would see in the file. Every allowance check has its own test that fails when that check alone
 * is deleted. Example names only: every worker, kind and id here is an example.
 */
import { linkSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { System } from '../src/system.js';
import { createPage } from '../src/ui/page.js';
import { renderPage, type PageView } from '../src/ui/render.js';
import { Budget, DEFAULT_LIMITS, MAX_READ_BYTES, uiSystem, type NarrowedSystem } from '../src/ui/narrow.js';
import { startUiServer } from '../src/ui/server.js';
import { usageSectionOf, USAGE_FOLDER_NOT_PLAIN, USAGE_UNREADABLE, WORKER_IDS_TRACKED, type UsageProject, type UsageSection, type UsageTarget, emptyProject } from '../src/ui/usage.js';
import {
  CONFIG_LINK,
  CONFIG_NOT_JSON,
  CONFIG_TOO_LARGE,
  CONFIG_UNREADABLE,
  DEFAULT_ROLE,
  FIGURES_NOT_SHOWN,
  ID_HIDDEN,
  INTRO,
  KIND_HIDDEN,
  LOWER_BOUND,
  NO_CALL,
  NO_DAY_FILES,
  NO_CALL_IN_PART,
  NO_CONFIG,
  NO_LIST,
  NO_ROLE,
  NONE_LISTED,
  NOT_IDENTIFIED_LINE,
  OUTSIDE_PROJECT,
  REVIEWER_ROLE,
  TOO_MANY_IDS,
  WORKER_CARDS,
  workersBlock,
  workersIncomplete,
  workersSectionOf,
  type WorkersSection,
} from '../src/ui/workers.js';
import { parseUsageLine } from '../src/usage/summary.js';
import { escapeHtml } from '../src/ui/text.js';
import { projectKeyOf } from '../src/usage/location.js';
import { USAGE_RECORD_SCHEMA } from '../src/usage/record.js';
import { canonicalPath, cleanupScratch, confirmInstallation, fixedClock, makeInstallation, makeProjectCheckout, NOW, PROJECT, scratch, TENANT, type Installation } from './support/uiWorld.js';

vi.setConfig({ testTimeout: 60_000 });
afterAll(cleanupScratch);

const TODAY_MS = Date.parse(NOW);
const KEY = projectKeyOf(TENANT, PROJECT);
const CONFIG_FILE = ['.projectops', 'project-config.json'] as const;
const CANARY_COMMAND = 'CANARY-COMMAND-7731';
const CANARY_ARG = 'CANARY-ARG-7731';
const CANARY_NOTE = 'CANARY-NOTE-7731';
const CANARY_THROWN = 'CANARY-THROWN-7731';
const FILE_NAMES = ['project-config.json', 'gatekeeper', '.jsonl', 'usage/'];

/** A checkout root with the given files (relative paths, raw text). */
function rootWith(files: Record<string, string>): string {
  const root = scratch('workers-root');
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(root, ...rel.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
  return root;
}
const CONFIG_REL = '.projectops/project-config.json';

/** A state folder with one project's day file holding the given raw lines. */
function stateWith(lines: readonly string[], day = '2026-12-27'): string {
  const stateDir = scratch('workers-state');
  const dir = join(stateDir, 'usage', KEY);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${day}.jsonl`), `${lines.join('\n')}\n`);
  return stateDir;
}
const EMPTY_STATE = (): string => scratch('workers-empty');

/** One usage record, written by hand (not JSON.stringify), as the writer writes it. `ok` null omits the field. */
function rawRecord(ts: string, workerId: string | null, ok: 'true' | 'false' | null = 'true', key: string = KEY): string {
  const id = workerId === null ? '' : `"workerId":"${workerId}",`;
  const outcome = ok === null ? '' : `,"ok":${ok}`;
  return `{"schema":"${USAGE_RECORD_SCHEMA}","ts":"${ts}","projectKey":"${key}","phaseId":"p1","sessionId":null,"role":"implementer",${id}"kind":"example-cli","costClass":"subscription","inputTokens":10,"cachedInputTokens":4,"outputTokens":2,"thinkingTokens":null,"turns":1,"wallMs":5,"exit":0${outcome},"round":null}`;
}

/** One listed worker, written by hand. */
const entry = (workerId: string, kind = 'example-cli'): string => `{"workerId":"${workerId}","kind":"${kind}","command":"${CANARY_COMMAND}","args":["${CANARY_ARG}"],"notes":"${CANARY_NOTE}"}`;
/** A whole configuration file around an `execution` body, written by hand. */
const configOf = (execution: string): string => `{\n  "schemaVersion": "1.0.0",\n  "execution": ${execution}\n}\n`;
const listOf = (...entries: string[]): string => configOf(`{"workers": [${entries.join(', ')}]}`);

type Hook = { before?: (path: string) => void; text?: (path: string, real: string | null) => string | null };
/** A System that reports each look and read to the hooks, and can change what a read returns. Everything else is the real System. */
function hookedSys(h: Hook, seen: string[] = []): System {
  const base = fixedClock();
  return {
    ...base,
    statWithin: base.statWithin
      ? (root: string, path: string) => {
          seen.push(`stat ${path}`);
          h.before?.(path);
          return base.statWithin!(root, path);
        }
      : undefined,
    readText: (path: string) => {
      seen.push(`read ${path}`);
      const real = base.readText(path);
      return h.text ? h.text(path, real) : real;
    },
  } as System;
}

interface Over {
  readonly sys?: System;
  readonly budget?: Budget;
  readonly nar?: NarrowedSystem;
  readonly usage?: UsageSection;
  readonly usageAbsent?: boolean;
}

/** The Workers section for the page's checkout, as the gather builds it: the usage read first, then the configuration. */
function sectionOf(root: string, stateDir: string | null, over: Over = {}): WorkersSection {
  const sys = over.sys ?? fixedClock();
  const budget = over.budget ?? new Budget();
  const targets: UsageTarget[] = [{ projectId: PROJECT, unread: null }];
  let usage: UsageSection | undefined = over.usage;
  if (usage === undefined && !over.usageAbsent && stateDir !== null) usage = usageSectionOf(sys, stateDir, targets, TENANT, TODAY_MS, new Budget());
  const nar = over.nar ?? uiSystem(sys, [root], budget);
  return workersSectionOf({ nar, root, projectId: PROJECT, budget, usage });
}

/** A project's usage as the usage read gives it, built by hand for the states the day files cannot reach. filesRead is derived. */
function projectOf(over: Partial<UsageProject>): UsageProject {
  const base: Omit<UsageProject, 'filesRead'> = {
    projectId: PROJECT,
    state: 'read',
    reason: '',
    last: [],
    totals: [],
    workers: [],
    workerIdsOver: false,
    workersOther: 0,
    noWorkerId: 0,
    dayFiles: 1,
    today: 0,
    skipped: 0,
    capped: 0,
    leftOut: 0,
    unreadFiles: 0,
    ignored: 0,
    research: { calls: 0, lastAt: null, lastOk: null },
    ...over,
  };
  return { ...base, filesRead: over.filesRead ?? base.dayFiles - base.unreadFiles };
}
const usageOf = (p: UsageProject): UsageSection => ({ ok: true, projects: [p], omittedProjects: 0, research: emptyProject('no-project', 'absent') });

const html = (s: WorkersSection | undefined): string => workersBlock(s);
const spend = (clock: { now: number }): void => {
  clock.now = 1e9;
};

describe('the configuration file: each check, and each check alone', () => {
  it('no configuration file: the fixed sentence, and the section still says what is outside the project', () => {
    const s = sectionOf(rootWith({}), EMPTY_STATE());
    expect(s.config.kind).toBe('absent');
    const out = html(s);
    expect(out.indexOf(NO_CONFIG)).toBeGreaterThan(-1);
    expect(out.indexOf(OUTSIDE_PROJECT)).toBeGreaterThan(-1);
    expect(workersIncomplete(s)).toBe(false);
  });

  it('the allowance spent BEFORE the look: the configuration is not read (no look is made at all)', () => {
    const root = rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) });
    const clock = { now: 0 };
    const seen: string[] = [];
    const budget = new Budget(DEFAULT_LIMITS, () => clock.now);
    spend(clock);
    const s = sectionOf(root, EMPTY_STATE(), { sys: hookedSys({}, seen), budget });
    expect(s.config).toMatchObject({ kind: 'unread', sentence: expect.stringMatching(/^Project configuration not read in full: .+\.$/) });
    expect(seen.filter((l) => l.includes('project-config'))).toEqual([]);
  });

  it('the allowance spent DURING the look at an ABSENT file: "not read in full", never "No project configuration file is recorded"', () => {
    const clock = { now: 0 };
    const budget = new Budget(DEFAULT_LIMITS, () => clock.now);
    const sys = hookedSys({ before: (path) => path.endsWith('project-config.json') && spend(clock) });
    const s = sectionOf(rootWith({}), EMPTY_STATE(), { sys, budget });
    expect(s.config.kind).toBe('unread');
    const out = html(s);
    expect(out.indexOf('Project configuration not read in full:')).toBeGreaterThan(-1);
    expect(out.indexOf(NO_CONFIG)).toBe(-1);
  });

  it('the allowance spent DURING the look at a present file: the file is not read in full, and its figures are not shown', () => {
    const root = rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) });
    const clock = { now: 0 };
    const budget = new Budget(DEFAULT_LIMITS, () => clock.now);
    const sys = hookedSys({ before: (path) => path.endsWith('project-config.json') && spend(clock) });
    const s = sectionOf(root, EMPTY_STATE(), { sys, budget });
    expect(s.config).toMatchObject({ kind: 'unread' });
    expect(html(s)).toContain('Project configuration not read in full:');
    expect(html(s)).not.toContain('example-builder');
  });

  it('a file too large before the read: refused, and never read', () => {
    const root = rootWith({});
    mkdirSync(join(root, '.projectops'), { recursive: true });
    writeFileSync(join(root, ...CONFIG_FILE), `{"execution":{"workers":[]},"pad":"${'x'.repeat(1024 * 1024 + 8)}"}`);
    const seen: string[] = [];
    const s = sectionOf(root, EMPTY_STATE(), { sys: hookedSys({}, seen) });
    expect(s.config).toEqual({ kind: 'unread', sentence: CONFIG_TOO_LARGE });
    expect(seen.filter((l) => l.startsWith('read ') && l.includes('project-config'))).toEqual([]);
  });

  it('a file reported small, then read larger than the bound: refused after the read (the byte count is checked)', () => {
    const root = rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) });
    const sys = hookedSys({ text: () => `{"pad":"${'x'.repeat(1024 * 1024 + 8)}"}` });
    const s = sectionOf(root, EMPTY_STATE(), { sys });
    expect(s.config).toEqual({ kind: 'unread', sentence: CONFIG_TOO_LARGE });
  });

  it('a file read back as nothing: unreadable, with the fixed sentence', () => {
    const root = rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) });
    const s = sectionOf(root, EMPTY_STATE(), { sys: hookedSys({ text: () => null }) });
    expect(s.config).toEqual({ kind: 'unread', sentence: CONFIG_UNREADABLE });
  });

  it('a hard link to the file: not a plain file with one name, so it is not read', () => {
    const root = rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) });
    linkSync(join(root, ...CONFIG_FILE), join(root, 'other-name.txt'));
    const s = sectionOf(root, EMPTY_STATE());
    expect(s.config).toEqual({ kind: 'unread', sentence: CONFIG_LINK });
  });

  it('a folder where the file should be: not a plain file, so it is not read', () => {
    const root = rootWith({});
    mkdirSync(join(root, ...CONFIG_FILE), { recursive: true });
    const s = sectionOf(root, EMPTY_STATE());
    expect(s.config).toEqual({ kind: 'unread', sentence: CONFIG_LINK });
  });

  it('a look that fails (the narrowed System refuses the path): "could not be confirmed", never "absent"', () => {
    const root = rootWith({});
    const sys = { ...fixedClock(), statWithin: () => { throw new Error(CANARY_THROWN); } } as unknown as System;
    const s = sectionOf(root, EMPTY_STATE(), { sys, usageAbsent: true });
    expect(s.config).toEqual({ kind: 'unread', sentence: CONFIG_LINK });
    expect(html(s)).not.toContain(CANARY_THROWN);
  });

  it('a throw from the look is not shown, and the rest of the section still renders', () => {
    const root = rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) });
    const real = uiSystem(fixedClock(), [root], new Budget());
    const nar = { ...real, fileState: () => { throw new Error(CANARY_THROWN); } } as unknown as NarrowedSystem;
    const s = sectionOf(root, EMPTY_STATE(), { nar });
    expect(s.config).toEqual({ kind: 'unread', sentence: CONFIG_UNREADABLE });
    const out = html(s);
    expect(out).not.toContain(CANARY_THROWN);
    expect(out.indexOf(CONFIG_UNREADABLE)).toBeGreaterThan(-1);
    expect(out.indexOf(OUTSIDE_PROJECT)).toBeGreaterThan(-1);
  });

  it('a throw from the look while the allowance is spent: the allowance sentence, not the unreadable one', () => {
    const root = rootWith({});
    const clock = { now: 0 };
    const budget = new Budget(DEFAULT_LIMITS, () => clock.now);
    const real = uiSystem(fixedClock(), [root], budget);
    const nar = { ...real, fileState: () => { spend(clock); throw new Error(CANARY_THROWN); } } as unknown as NarrowedSystem;
    const s = sectionOf(root, EMPTY_STATE(), { nar, budget });
    expect(s.config).toMatchObject({ kind: 'unread', sentence: expect.stringMatching(/^Project configuration not read in full: /) });
    expect(html(s)).not.toContain(CANARY_THROWN);
  });

  it('a throw from the read is not shown', () => {
    const root = rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) });
    const real = uiSystem(fixedClock(), [root], new Budget());
    const sys = { ...real.sys, readText: () => { throw new Error(CANARY_THROWN); } } as unknown as System;
    const nar = { ...real, sys } as NarrowedSystem;
    const s = sectionOf(root, EMPTY_STATE(), { nar });
    expect(s.config).toEqual({ kind: 'unread', sentence: CONFIG_UNREADABLE });
    expect(html(s)).not.toContain(CANARY_THROWN);
  });
});

describe('the shape of the configuration: exactly what is read, and what is counted', () => {
  it.each([
    ['not JSON', 'not json'],
    ['truncated JSON', '{"execution": '],
    ['a byte order mark before valid JSON', `\uFEFF${listOf(entry('example-builder'))}`],
    ['an array', '[]'],
    ['a number', '5'],
    ['null', 'null'],
  ])('%s is not read: the fixed not-JSON sentence', (_name, text) => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: text }), EMPTY_STATE());
    expect(s.config).toEqual({ kind: 'unread', sentence: CONFIG_NOT_JSON });
    expect(workersIncomplete(s)).toBe(true);
  });

  it.each([
    ['no execution block', '{"schemaVersion": "1.0.0"}'],
    ['an execution list, not an object', '{"execution": []}'],
    ['an execution text', '{"execution": "x"}'],
  ])('%s: no workers list, and no worker is shown', (_name, text) => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: text }), EMPTY_STATE());
    expect(s.config).toEqual({ kind: 'nolist' });
    expect(html(s).indexOf(NO_LIST)).toBeGreaterThan(-1);
    expect(workersIncomplete(s)).toBe(false);
  });

  it.each([
    ['no workers key', '{"defaultWorkerId": "example-builder"}'],
    ['workers is an object', '{"workers": {}}'],
    ['workers is a text', '{"workers": "example"}'],
  ])('%s: the configuration holds no workers list', (_name, body) => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: configOf(body) }), EMPTY_STATE());
    expect(s.config).toEqual({ kind: 'nolist' });
    expect(html(s).indexOf(NO_LIST)).toBeGreaterThan(-1);
  });

  it('an empty list says that no worker is listed', () => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: configOf('{"workers": []}') }), EMPTY_STATE());
    expect(html(s).indexOf(NONE_LISTED)).toBeGreaterThan(-1);
    expect(html(s)).not.toContain('<article');
  });

  it('a key written twice is read as JSON reads it: the last one', () => {
    const text = configOf(`{"workers": [${entry('example-first')}], "workers": [${entry('example-last')}]}`);
    const s = sectionOf(rootWith({ [CONFIG_REL]: text }), EMPTY_STATE());
    expect(html(s)).toContain('<h3>example-last</h3>');
    expect(html(s)).not.toContain('example-first');
  });

  it('an escaped key is the same key, and is read', () => {
    const text = configOf(`{"work\\u0065rs": [${entry('example-escaped')}]}`);
    const s = sectionOf(rootWith({ [CONFIG_REL]: text }), EMPTY_STATE());
    expect(html(s)).toContain('<h3>example-escaped</h3>');
  });

  it.each([
    ['workerId missing', '{"kind": "example-cli"}'],
    ['workerId a number', '{"workerId": 7, "kind": "example-cli"}'],
    ['workerId null', '{"workerId": null, "kind": "example-cli"}'],
    ['kind missing', '{"workerId": "example-bad"}'],
    ['kind a number', '{"workerId": "example-bad", "kind": 3}'],
    ['the entry a text', '"example-bad"'],
    ['the entry null', 'null'],
    ['the entry a list', '["example-bad", "example-cli"]'],
  ])('an entry with %s is counted as unreadable, and the others are shown', (_name, bad) => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: listOf(bad, entry('example-good')) }), EMPTY_STATE());
    const out = html(s);
    expect(out.indexOf('<h3>example-good</h3>')).toBeGreaterThan(-1);
    expect(out.indexOf('1 entry in the workers list could not be read and is not shown.')).toBeGreaterThan(-1);
    expect(out).not.toContain('example-bad');
    expect(workersIncomplete(s)).toBe(true);
  });

  it('only unreadable entries: none is shown, and the list is not called empty', () => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: listOf('"example-bad"', '7') }), EMPTY_STATE());
    const out = html(s);
    expect(out).toContain('2 entries in the workers list could not be read and are not shown.');
    expect(out).not.toContain(NONE_LISTED);
    expect(out).not.toContain('<article');
  });

  it.each([
    ['defaultWorkerId a number', '"defaultWorkerId": 4'],
    ['defaultWorkerId null', '"defaultWorkerId": null'],
    ['defaultWorkerId a list', '"defaultWorkerId": ["example-builder"]'],
  ])('%s: the role is not read, so no default builder is shown', (_name, field) => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: configOf(`{${field}, "workers": [${entry('example-builder')}]}`) }), EMPTY_STATE());
    expect(html(s)).not.toContain(DEFAULT_ROLE);
    expect(html(s)).toContain(NO_ROLE);
  });

  it.each([
    ['reviewerWorkerId a number', '"reviewerWorkerId": 4'],
    ['reviewerWorkerId null', '"reviewerWorkerId": null'],
  ])('%s: the role is not read, so no configured reviewer is shown', (_name, field) => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: configOf(`{${field}, "workers": [${entry('example-reviewer')}]}`) }), EMPTY_STATE());
    expect(html(s)).not.toContain(REVIEWER_ROLE);
  });

  it('the roles: default only, reviewer only, both, and neither', () => {
    const body = (d: string, r: string) => `{"defaultWorkerId": "${d}", "reviewerWorkerId": "${r}", "workers": [${entry('example-a')}, ${entry('example-b')}, ${entry('example-c')}, ${entry('example-d')}]}`;
    const s = sectionOf(rootWith({ [CONFIG_REL]: configOf(body('example-a', 'example-b')) }), EMPTY_STATE());
    const cards = html(s).split('<article');
    expect(cards[1]).toContain(DEFAULT_ROLE);
    expect(cards[1]).not.toContain(REVIEWER_ROLE);
    expect(cards[2]).toContain(REVIEWER_ROLE);
    expect(cards[2]).not.toContain(DEFAULT_ROLE);
    const both = sectionOf(rootWith({ [CONFIG_REL]: configOf(body('example-a', 'example-a')) }), EMPTY_STATE());
    expect(html(both).split('<article')[1]).toContain(`${DEFAULT_ROLE}</p><p>${REVIEWER_ROLE}`);
    const none = html(sectionOf(rootWith({ [CONFIG_REL]: configOf(body('example-x', 'example-y')) }), EMPTY_STATE())).split('<article');
    expect(none[1]).toContain(NO_ROLE);
    expect(none[1]).not.toContain(DEFAULT_ROLE);
  });

  it('a worker id with a trailing newline is not printed: the fixed words for an id this page cannot show', () => {
    const text = configOf(`{"workers": [{"workerId": "example-nl\\n", "kind": "example-cli"}]}`);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: text }), EMPTY_STATE()));
    expect(out).toContain(`<h3>${ID_HIDDEN}</h3>`);
    expect(out).not.toContain('example-nl');
  });

  it('HTML in a worker id is not printed, and its markup is not a tag on the page', () => {
    const text = configOf(`{"workers": [{"workerId": "<img src=x onerror=alert(1)>", "kind": "example-cli"}]}`);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: text }), EMPTY_STATE()));
    expect(out).toContain(`<h3>${ID_HIDDEN}</h3>`);
    expect(out).not.toContain('<img');
    expect(out).not.toContain('onerror');
  });

  it('a kind that does not match the id pattern is not printed', () => {
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-k', 'a <b>kind</b>')) }), EMPTY_STATE()));
    expect(out).toContain(`Kind: ${KIND_HIDDEN}, as listed in the project configuration on disk.`);
    expect(out).not.toContain('<b>kind');
  });

  it('id shape: 80 characters is shown, 81 is not; a leading dot is not shown', () => {
    const ok80 = `a${'b'.repeat(79)}`;
    const bad81 = `a${'b'.repeat(80)}`;
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry(ok80), entry(bad81), entry('.example-dot')) }), EMPTY_STATE()));
    expect(out).toContain(`<h3>${ok80}</h3>`);
    expect(out).not.toContain(bad81);
    expect(out).not.toContain('.example-dot');
    expect(out.split(ID_HIDDEN).length - 1).toBe(2);
  });

  it('at most 20 cards, and the number left out is said', () => {
    const many = Array.from({ length: 21 }, (_, i) => entry(`example-w${String(i + 1).padStart(2, '0')}`));
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(...many) }), EMPTY_STATE()));
    expect(out.split('<article').length - 1).toBe(WORKER_CARDS);
    expect(out.indexOf('<h3>example-w20</h3>')).toBeGreaterThan(-1);
    expect(out).not.toContain('<h3>example-w21</h3>');
    expect(out.indexOf('1 worker listed past the limit of 20 is left out.')).toBeGreaterThan(-1);
    expect(workersIncomplete(sectionOf(rootWith({ [CONFIG_REL]: listOf(...many) }), EMPTY_STATE()))).toBe(true);
  });

  it('a duplicate id: both cards are shown as listed, and the count of repeated ids is said', () => {
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-dup', 'example-cli'), entry('example-dup', 'example-other')) }), EMPTY_STATE()));
    expect(out.split('<h3>example-dup</h3>').length - 1).toBe(2);
    expect(out.indexOf('1 worker id is listed more than once among the entries read.')).toBeGreaterThan(-1);
  });

  it('two different repeated ids are counted as two', () => {
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-p'), entry('example-p'), entry('example-q'), entry('example-q')) }), EMPTY_STATE()));
    expect(out.indexOf('2 worker ids are listed more than once among the entries read.')).toBeGreaterThan(-1);
  });

  it('the kind line and the fixed words: the kind is printed as listed, and the command, arguments and notes never are', () => {
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder', 'example-cli')) }), EMPTY_STATE()));
    expect(out).toContain('Kind: example-cli, as listed in the project configuration on disk.');
    expect(out).not.toContain(CANARY_COMMAND);
    expect(out).not.toContain(CANARY_ARG);
    expect(out).not.toContain(CANARY_NOTE);
  });
});

describe('the calls recorded in the day files read', () => {
  const ts = { early: '2026-12-27T07:00:00Z', late: '2026-12-27T08:05:00Z' };

  it('no usage folder: the card says no day file was read, and not that the files held no call', () => {
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE()));
    expect(out.indexOf(NO_DAY_FILES)).toBeGreaterThan(-1);
    expect(out).not.toContain(NO_CALL);
    expect(out).not.toContain(LOWER_BOUND);
  });

  it('counts, and the latest call by start time, with its outcome as the record says it', () => {
    const state = stateWith([rawRecord(ts.late, 'example-builder', 'true'), rawRecord(ts.early, 'example-builder', 'false'), rawRecord(ts.late, 'example-other', 'true')]);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), state));
    expect(out.indexOf('2 calls recorded in the day files read.')).toBeGreaterThan(-1);
    expect(out.indexOf('Last recorded call started 27 Dec 2026, 08:05 UTC; it ended without an error.')).toBeGreaterThan(-1);
  });

  it('a latest call that ended with an error is said so', () => {
    const state = stateWith([rawRecord(ts.late, 'example-builder', 'false')]);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), state));
    expect(out.indexOf('1 call recorded in the day files read.')).toBeGreaterThan(-1);
    expect(out.indexOf('it ended with an error.')).toBeGreaterThan(-1);
  });

  it('a record with no ok field: how it ended is not recorded', () => {
    const state = stateWith([rawRecord(ts.late, 'example-builder', null)]);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), state));
    expect(out.indexOf('Last recorded call started 27 Dec 2026, 08:05 UTC; how it ended is not recorded.')).toBeGreaterThan(-1);
    expect(out).not.toContain('ended without an error');
  });

  it('a latest call is the latest start, not the last line in the file', () => {
    const state = stateWith([rawRecord(ts.late, 'example-builder', 'true'), rawRecord(ts.early, 'example-builder', 'false')]);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), state));
    expect(out.indexOf('Last recorded call started 27 Dec 2026, 08:05 UTC; it ended without an error.')).toBeGreaterThan(-1);
  });

  it('a start time that does not exist (2026-02-30) is not given a date: the call is not counted', () => {
    const state = stateWith([rawRecord('2026-02-30T08:00:00Z', 'example-builder', 'true')], '2026-02-28');
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), state));
    // The unreadable start time is a skipped line, so the part read says no call was found in it, and never gives a date.
    expect(out.indexOf(NO_CALL_IN_PART)).toBeGreaterThan(-1);
    expect(out).not.toContain('2 Mar');
    expect(out).not.toContain('Last recorded call');
  });

  it('a skipped line in the files read: the lower-bound line comes first, and no call is found in the part read', () => {
    const state = stateWith(['this line is not a record', rawRecord(ts.late, 'example-other', 'true')]);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), state));
    const first = out.indexOf(LOWER_BOUND);
    const none = out.indexOf(NO_CALL_IN_PART);
    expect(first).toBeGreaterThan(-1);
    expect(none).toBeGreaterThan(-1);
    expect(none).toBeGreaterThan(first);
    expect(out).not.toContain(NO_CALL);
  });

  it('a lower bound with calls found: the bound comes first, then the count', () => {
    const state = stateWith(['not a record', rawRecord(ts.late, 'example-builder', 'true')]);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), state));
    expect(out.indexOf(LOWER_BOUND)).toBeGreaterThan(-1);
    const count = out.indexOf('1 call recorded in the day files read.');
    expect(count).toBeGreaterThan(-1);
    expect(out.indexOf(LOWER_BOUND)).toBeGreaterThan(-1);
    expect(count).toBeGreaterThan(out.indexOf(LOWER_BOUND));
  });

  it('calls under no listed id are counted, with a record that names no worker id, and the count says so', () => {
    const state = stateWith([rawRecord(ts.late, 'example-gone', 'true'), rawRecord(ts.early, null, 'true'), rawRecord(ts.late, 'example-builder', 'true')]);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), state));
    expect(out.indexOf('1 call in the day files read is recorded under a worker id for which no readable worker entry was found in this file.')).toBeGreaterThan(-1);
    expect(out.indexOf('1 call in the day files read carries no usable worker id (none, empty, or not text).')).toBeGreaterThan(-1);
    expect(out).not.toContain('example-gone');
  });

  it('two records that name no worker id: the plural sentence, and no "does not list" line', () => {
    const state = stateWith([rawRecord(ts.late, null, 'true'), rawRecord(ts.early, null, 'true')]);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), state));
    expect(out.indexOf('2 calls in the day files read carry no usable worker id (none, empty, or not text).')).toBeGreaterThan(-1);
    expect(out).not.toContain('no readable worker entry');
  });

  it('no day file read: the card says so, and does not say the files held no call', () => {
    const root = rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) });
    for (const p of [projectOf({ state: 'absent', dayFiles: 0 }), projectOf({ dayFiles: 0 }), projectOf({ dayFiles: 0, ignored: 2 })]) {
      const out = html(sectionOf(root, EMPTY_STATE(), { usage: usageOf(p) }));
      expect(out.indexOf(NO_DAY_FILES)).toBeGreaterThan(-1);
      expect(out).not.toContain(NO_CALL);
      expect(out).not.toContain(NO_CALL_IN_PART);
    }
    const read = html(sectionOf(root, EMPTY_STATE(), { usage: usageOf(projectOf({ dayFiles: 1 })) }));
    expect(read.indexOf(NO_CALL)).toBeGreaterThan(-1);
    expect(read).not.toContain(NO_DAY_FILES);
  });

  it('one call under no listed id: the singular sentence', () => {
    const state = stateWith([rawRecord(ts.late, 'example-gone', 'true')]);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), state));
    expect(out.indexOf('1 call in the day files read is recorded under a worker id for which no readable worker entry was found in this file.')).toBeGreaterThan(-1);
  });

  it('no configuration file: the unlisted calls say "no workers list was read for this checkout", not "in this file" (UI6C-G9)', () => {
    const state = stateWith([rawRecord(ts.late, 'example-gone', 'true'), rawRecord(ts.early, 'example-gone', 'true')]);
    const out = html(sectionOf(rootWith({}), state));
    expect(out.indexOf(NO_CONFIG)).toBeGreaterThan(-1);
    expect(out.indexOf('2 calls in the day files read are recorded under a worker id, and no workers list was read for this checkout.')).toBeGreaterThan(-1);
    expect(out).not.toContain('in this file');
    // Positive control: the same calls under a configuration that IS read keep the "in this file" sentence.
    const read = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), state));
    expect(read.indexOf('2 calls in the day files read are recorded under a worker id for which no readable worker entry was found in this file.')).toBeGreaterThan(-1);
    expect(read).not.toContain('no workers list was read for this checkout');
  });

  it('a configuration with no workers list: the singular no-file sentence, and not "in this file" (UI6C-G9)', () => {
    const state = stateWith([rawRecord(ts.late, 'example-gone', 'true')]);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: '{"execution":{}}' }), state));
    expect(out.indexOf(NO_LIST)).toBeGreaterThan(-1);
    expect(out.indexOf('1 call in the day files read is recorded under a worker id, and no workers list was read for this checkout.')).toBeGreaterThan(-1);
    expect(out).not.toContain('in this file');
  });

  it('a duplicate id: both cards show the same counts', () => {
    const state = stateWith([rawRecord(ts.late, 'example-dup', 'true')]);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-dup'), entry('example-dup')) }), state));
    expect(out.split('1 call recorded in the day files read.').length - 1).toBe(2);
  });

  it('the usage read not available (not identified): the fixed sentence for the calls, and the configuration still shown', () => {
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), null, { usageAbsent: true }));
    expect(out.indexOf('Calls not read: this page could not identify its checkout.')).toBeGreaterThan(-1);
    expect(out.indexOf('<h3>example-builder</h3>')).toBeGreaterThan(-1);
  });

  it('the usage read unread in full: its reason is carried once, with the allowance sentence', () => {
    const usage: UsageSection = { ok: false, reason: 'not read: the page clock could not be read' };
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE(), { usage }));
    expect(out.indexOf('Calls not read: the page clock could not be read.')).toBeGreaterThan(-1);
    expect(out).not.toContain('Not read: not read');
    const partial = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE(), { usage: { ok: false, reason: 'not read in full: the page ran out of its time allowance for this refresh (20 seconds)' } }));
    expect(partial.indexOf('Calls not read in full: the page ran out of its time allowance for this refresh (20 seconds).')).toBeGreaterThan(-1);
  });

  it('the project not found in the usage read: its usage was not read', () => {
    const usage: UsageSection = { ok: true, projects: [], omittedProjects: 0, research: emptyProject('no-project', 'absent') };
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE(), { usage }));
    expect(out.indexOf('Calls not read: its usage was not read.')).toBeGreaterThan(-1);
  });

  it('a project whose usage folder is not read: its reason, in the calls line', () => {
    const usage = usageOf(projectOf({ state: 'unread', reason: PLAIN_FOLDER_REASON }));
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE(), { usage }));
    expect(out.indexOf(`Calls not read: ${PLAIN_FOLDER_REASON}.`)).toBeGreaterThan(-1);
    expect(out).not.toContain('is a link, a junction or not a folder');
    expect(out).not.toContain(NO_CALL);
  });

  it('an absent usage folder: no day file was read, as a plain fact', () => {
    const usage = usageOf(projectOf({ state: 'absent' }));
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE(), { usage }));
    expect(out.indexOf(NO_DAY_FILES)).toBeGreaterThan(-1);
    expect(out).not.toContain(NO_CALL);
  });

  it('more than the tracked bound of worker ids: no call figure is shown, the page says why, and the pill is amber', () => {
    const lines = Array.from({ length: WORKER_IDS_TRACKED + 1 }, (_, i) => rawRecord(ts.late, `example-w${i + 1}`, 'true'));
    const state = stateWith(lines);
    const s = sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-w1')) }), state);
    const out = html(s);
    expect(out.indexOf(TOO_MANY_IDS)).toBeGreaterThan(-1);
    expect(out.indexOf(FIGURES_NOT_SHOWN)).toBeGreaterThan(-1);
    expect(out).not.toContain('recorded in the day files read.');
    expect(out).not.toContain('Last recorded call');
    expect(out).not.toContain('are recorded under a worker id');
    expect(workersIncomplete(s)).toBe(true);
  });

  it('exactly the tracked bound of ids: figures are shown, and no overflow is said', () => {
    const lines = Array.from({ length: WORKER_IDS_TRACKED }, (_, i) => rawRecord(ts.late, `example-w${i + 1}`, 'true'));
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-w1')) }), stateWith(lines)));
    expect(out).not.toContain(TOO_MANY_IDS);
    expect(out.indexOf('1 call recorded in the day files read.')).toBeGreaterThan(-1);
  });

  it('the latest call is shown on the card of the worker it belongs to, and on no other', () => {
    const state = stateWith([rawRecord(ts.late, 'example-one', 'true'), rawRecord(ts.early, 'example-two', 'false')]);
    const cards = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-one'), entry('example-two')) }), state)).split('<article');
    expect(cards[1]).toContain('08:05 UTC; it ended without an error.');
    expect(cards[2]).toContain('07:00 UTC; it ended with an error.');
  });
});

describe('the section: presence, order, and what the page never says', () => {
  const worst = (): WorkersSection => sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder'), entry('example-reviewer')) }), stateWith([rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'true')]));
  const states: Record<string, () => string> = {
    absent: () => html(sectionOf(rootWith({}), EMPTY_STATE())),
    'nolist': () => html(sectionOf(rootWith({ [CONFIG_REL]: '{}' }), EMPTY_STATE())),
    'not json': () => html(sectionOf(rootWith({ [CONFIG_REL]: 'x' }), EMPTY_STATE())),
    'empty list': () => html(sectionOf(rootWith({ [CONFIG_REL]: configOf('{"workers": []}') }), EMPTY_STATE())),
    'cards with calls': () => html(worst()),
    'usage unread': () => html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE(), { usageAbsent: true })),
    'too many ids': () => html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-w1')) }), stateWith(Array.from({ length: WORKER_IDS_TRACKED + 1 }, (_, i) => rawRecord('2026-12-27T08:05:00Z', `example-w${i + 1}`))))),
    'hostile fields': () => html(sectionOf(rootWith({ [CONFIG_REL]: listOf('{"workerId": "<b>x</b>", "kind": "a b"}', entry('example-builder', 'bad kind!'), '"x"') }), stateWith([rawRecord('2026-12-27T08:05:00Z', 'example-builder')]))),
  };

  it('every fixture state renders the section, with its heading and the fixed intro', () => {
    for (const [name, render] of Object.entries(states)) {
      const out = render();
      expect(out.indexOf('<section id="workers"><h2>Workers</h2>'), name).toBe(0);
      expect(out.indexOf(escapeHtml(INTRO)), name).toBeGreaterThan(-1);
      expect(out.indexOf(OUTSIDE_PROJECT), name).toBeGreaterThan(-1);
    }
  });

  it('no state says a word about liveness, money, a model, or a file name', () => {
    const banned = /\b(online|offline|idle|busy|available|healthy|enabled|disabled|active|running|never used|price|sonnet|opus|haiku|fable|gpt|gemini)\b/i;
    for (const [name, render] of Object.entries(states)) {
      const out = render();
      expect(out, name).not.toMatch(banned);
      expect(out, name).not.toMatch(/[$£€]/);
      for (const f of FILE_NAMES) expect(out, `${name}: ${f}`).not.toContain(f);
    }
  });

  it('the canaries in command, arguments and notes are nowhere in any state (positive control: the cards are there)', () => {
    for (const [name, render] of Object.entries(states)) {
      const out = render();
      expect(out, name).not.toContain(CANARY_COMMAND);
      expect(out, name).not.toContain(CANARY_ARG);
      expect(out, name).not.toContain(CANARY_NOTE);
    }
    expect(states['cards with calls']!()).toContain('<h3>example-builder</h3>');
  });

  it('no script, no link, and no markup the page did not write', () => {
    for (const [name, render] of Object.entries(states)) {
      const out = render();
      expect(out, name).not.toMatch(/<script/i);
      expect(out, name).not.toMatch(/<a[\s>]/i);
      expect(out, name).not.toMatch(/<img|<b>x/i);
    }
  });

  it('the section rows come in the fixed order: heading, intro, cards, notes, then the fixed outside line', () => {
    const out = states['cards with calls']!();
    const at = [out.indexOf('<h2>Workers</h2>'), out.indexOf(escapeHtml(INTRO)), out.indexOf('<article'), out.indexOf(OUTSIDE_PROJECT)];
    for (const i of at) expect(i).toBeGreaterThan(-1);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
});

describe('the page: where the section sits, the links, the phone copy, and the pill', () => {
  const base = (over: Partial<PageView> = {}): PageView => ({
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
    ...over,
  });
  const goodSection = (): WorkersSection => sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE());
  const pillOf = (html: string): string => html.match(/<span class="pill (\w+)">/)?.[1] ?? 'none';

  it('the section is after Activity, and before My projects; the sidebar and the phone bar link to it', () => {
    const page = renderPage(base({ workers: goodSection() }));
    const at = (s: string) => page.indexOf(s);
    expect(at('<section id="workers">')).toBeGreaterThan(-1);
    expect(at('<section id="activity">')).toBeGreaterThan(-1);
    expect(at('<section id="projects">')).toBeGreaterThan(-1);
    expect(at('<section id="activity">')).toBeLessThan(at('<section id="workers">'));
    expect(at('<section id="workers">')).toBeLessThan(at('<section id="projects">'));
    expect(page.indexOf('<li class="live"><a href="#workers">Workers</a></li>')).toBeGreaterThan(-1);
    expect(page.indexOf('<nav class="bottom" aria-label="Main">')).toBeGreaterThan(-1);
    expect(page.indexOf('<a href="#workers">Workers</a>', page.indexOf('<nav class="bottom"'))).toBeGreaterThan(-1);
    expect(page).not.toMatch(/<span class="lbl">Workers<\/span>/);
  });

  it('the phone copy shows the same section words as the owner page', () => {
    const section = goodSection();
    const owner = renderPage(base({ workers: section }));
    const phone = renderPage(base({ workers: section, readOnlyName: 'Example Phone' }));
    const cut = (s: string) => s.slice(s.indexOf('<section id="workers">'), s.indexOf('<section id="projects">'));
    expect(cut(owner).length).toBeGreaterThan(0);
    expect(cut(phone)).toBe(cut(owner));
  });

  it('a configuration not read: the pill is amber, not green (positive control: the same page with it read is not amber)', () => {
    const unread = renderPage(base({ workers: sectionOf(rootWith({ [CONFIG_REL]: '{broken' }), EMPTY_STATE()) }));
    expect(pillOf(unread)).toBe('amber');
    const read = renderPage(base({ workers: goodSection() }));
    expect(pillOf(read)).not.toBe('amber');
  });

  it('with no section given (the page could not identify its checkout), the section says so and has no cards', () => {
    const out = html(undefined);
    expect(out).toContain(NOT_IDENTIFIED_LINE);
    expect(out).not.toContain('<article');
  });

  it('the pill is not affected by an absent configuration file (nothing is unread)', () => {
    expect(workersIncomplete(sectionOf(rootWith({}), EMPTY_STATE()))).toBe(false);
    expect(workersIncomplete(undefined)).toBe(false);
  });
});

describe('the gather: the section on the real page, read from this checkout, through the server', () => {
  it('the page shows the section with this checkout\'s configuration and calls, and the links are live', async () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: '.projectops/current-state.json' });
    // The project's own configuration is kept (identity reads it); only the worker list is added to its execution block.
    const cfgPath = join(root, ...CONFIG_FILE);
    const cfg = JSON.parse(readFileSync(cfgPath, 'utf8')) as { execution: Record<string, unknown> };
    cfg.execution['workers'] = [{ workerId: 'example-builder', kind: 'example-cli', command: CANARY_COMMAND, args: [CANARY_ARG], notes: CANARY_NOTE }];
    writeFileSync(cfgPath, JSON.stringify(cfg));
    const inst: Installation = makeInstallation([{ projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) }]);
    confirmInstallation(inst);
    const usageDir = join(inst.stateDir, 'usage', KEY);
    mkdirSync(usageDir, { recursive: true });
    writeFileSync(join(usageDir, '2026-12-27.jsonl'), `${rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'true')}\n`);
    const page = createPage({ sys: fixedClock(), root, source: { installRoot: inst.root, stateDir: inst.stateDir }, refreshMs: 0 });
    const h = await startUiServer({ port: 0, app: page });
    let text: string;
    try {
      text = await (await fetch(h.url, { headers: { Authorization: `Basic ${Buffer.from(`owner:${h.key}`, 'utf8').toString('base64')}` } })).text();
    } finally {
      await h.close();
    }
    const start = text.indexOf('<section id="workers">');
    expect(start).toBeGreaterThan(-1);
    const section = text.slice(start, text.indexOf('</section>', start));
    expect(section).toContain('<h3>example-builder</h3>');
    expect(section).toContain('1 call recorded in the day files read.');
    expect(section).toContain('Last recorded call started 27 Dec 2026, 08:05 UTC; it ended without an error.');
    expect(text).toContain('<li class="live"><a href="#workers">Workers</a></li>');
    expect(text).not.toContain(CANARY_COMMAND);
    expect(text).not.toMatch(/<script/i);
  });
});

describe('the usage read carries worker ids and kinds (summary.ts, additive)', () => {
  it('a record with a worker id and kind: both are read, and the outcome too', () => {
    const r = parseUsageLine(rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'false'));
    expect(r).toMatchObject({ workerId: 'example-builder', kind: 'example-cli', ok: false });
  });

  it('a record with no worker id, or one that is not a string, is still read: the id is null', () => {
    expect(parseUsageLine(rawRecord('2026-12-27T08:05:00Z', null))).toMatchObject({ workerId: null });
    const numeric = rawRecord('2026-12-27T08:05:00Z', null).replace('"kind":', '"workerId":7,"kind":');
    expect(parseUsageLine(numeric)).toMatchObject({ workerId: null, kind: 'example-cli' });
  });

  it('a record with no kind is still read: the kind is null, and an absent ok is null', () => {
    const noKind = rawRecord('2026-12-27T08:05:00Z', 'example-builder', null).replace('"kind":"example-cli",', '');
    expect(parseUsageLine(noKind)).toMatchObject({ workerId: 'example-builder', kind: null, ok: null });
  });

  it('a line that is not a usage record is still refused: no change to which lines are accepted', () => {
    expect(parseUsageLine('{"schema":"other/1","workerId":"example-builder"}')).toBeNull();
  });
});

describe('the per-worker tally of the usage read', () => {
  it('counts per id, counts calls with no id apart, and keeps the latest start and its ok', () => {
    const state = stateWith([rawRecord('2026-12-27T08:05:00Z', 'example-a', 'false'), rawRecord('2026-12-27T07:00:00Z', 'example-a', 'true'), rawRecord('2026-12-27T07:30:00Z', null, 'true')]);
    const usage = usageSectionOf(fixedClock(), state, [{ projectId: PROJECT, unread: null }], TENANT, TODAY_MS, new Budget());
    expect(usage.ok).toBe(true);
    if (!usage.ok) return;
    const p = usage.projects[0]!;
    expect(p.workers).toEqual([{ workerId: 'example-a', calls: 2, lastAt: Date.parse('2026-12-27T08:05:00Z'), lastOk: false }]);
    expect(p.noWorkerId).toBe(1);
    expect(p.workerIdsOver).toBe(false);
  });

  it('past the bound: the ids beyond it are counted as other, and the project is marked as over', () => {
    const lines = Array.from({ length: WORKER_IDS_TRACKED + 2 }, (_, i) => rawRecord('2026-12-27T08:05:00Z', `example-w${i + 1}`));
    const usage = usageSectionOf(fixedClock(), stateWith(lines), [{ projectId: PROJECT, unread: null }], TENANT, TODAY_MS, new Budget());
    if (!usage.ok) throw new Error('expected a read usage section');
    const p = usage.projects[0]!;
    expect(p.workers.length).toBe(WORKER_IDS_TRACKED);
    expect(p.workersOther).toBe(2);
    expect(p.workerIdsOver).toBe(true);
  });
});

describe('the remaining rules, each on its own', () => {
  it('a usage reason that already ends with a full stop is not given a second one', () => {
    const usage = usageOf(projectOf({ state: 'unread', reason: 'its usage folder is a link.' }));
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE(), { usage }));
    expect(out.indexOf('Calls not read: its usage folder is a link.')).toBeGreaterThan(-1);
    expect(out).not.toContain('..');
  });

  it('a lower bound is said once for the section, with the calls under no listed id', () => {
    const state = stateWith(['not a record', rawRecord('2026-12-27T08:05:00Z', 'example-gone', 'true'), rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'true')]);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), state));
    expect(out.split(LOWER_BOUND).length - 1).toBe(1);
    expect(out.indexOf('1 call in the day files read is recorded under a worker id for which no readable worker entry was found in this file.')).toBeGreaterThan(-1);
  });

  it('no duplicate line when every id is listed once', () => {
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-one'), entry('example-two')) }), EMPTY_STATE()));
    expect(out).not.toContain('listed more than once');
  });

  it('no lower-bound line when every file was read in full', () => {
    const state = stateWith([rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'true')]);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), state));
    expect(out).not.toContain(LOWER_BOUND);
  });
});

describe('the allowance after the read, and each part of the pill rule, on its own', () => {
  it('the allowance spent DURING the read (not before the look): the file is not judged', () => {
    const root = rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) });
    const clock = { now: 0 };
    const budget = new Budget(DEFAULT_LIMITS, () => clock.now);
    const sys = hookedSys({ text: (_path, real) => (spend(clock), real) });
    const s = sectionOf(root, EMPTY_STATE(), { sys, budget });
    expect(s.config).toMatchObject({ kind: 'unread', sentence: expect.stringMatching(/^Project configuration not read in full: /) });
    expect(html(s)).not.toContain('example-builder');
  });

  it('the pill is amber when the day files are not read for this project (no usage read at all)', () => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE(), { usageAbsent: true });
    expect(s.config.kind).toBe('read');
    expect(workersIncomplete(s)).toBe(true);
    expect(html(s)).toContain('Calls not read: this page could not identify its checkout.');
  });

  it('the pill is amber when this project is not read in the usage read (the project state is unread)', () => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE(), { usage: usageOf(projectOf({ state: 'unread', reason: PLAIN_FOLDER_REASON })) });
    expect(workersIncomplete(s)).toBe(true);
  });

  it('the pill is amber when the day files were read in part (a line skipped), and not when they were read in full', () => {
    const partial = sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), stateWith(['not a record']));
    expect(workersIncomplete(partial)).toBe(true);
    const full = sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), stateWith([rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'true')]));
    expect(workersIncomplete(full)).toBe(false);
  });
});

describe('exception safety: a clock that throws in the look and again in the fallback', () => {
  it('the fixed unreadable sentence stands, the thrown text is not shown, and the rest of the section renders', () => {
    const root = rootWith({});
    let armed = false;
    const budget = new Budget(DEFAULT_LIMITS, () => {
      if (armed) throw new Error(CANARY_THROWN);
      return 0;
    });
    const real = uiSystem(fixedClock(), [root], budget);
    const nar = {
      ...real,
      fileState: () => {
        armed = true;
        throw new Error(CANARY_THROWN);
      },
    } as unknown as NarrowedSystem;
    const s = sectionOf(root, EMPTY_STATE(), { nar, budget });
    expect(s.config).toEqual({ kind: 'unread', sentence: CONFIG_UNREADABLE });
    const out = html(s);
    expect(out).not.toContain(CANARY_THROWN);
    expect(out.indexOf(CONFIG_UNREADABLE)).toBeGreaterThan(-1);
    expect(out.indexOf(OUTSIDE_PROJECT)).toBeGreaterThan(-1);
  });
});

// ---- UI-6c repair (review round 1: UI6C-G1..G8, PR137-01..PR137-10) -------------------------------------------------------

const TALLY = { workerId: 'example-builder', calls: 1, lastAt: Date.parse('2026-12-27T08:05:00Z'), lastOk: true };
const STAMP = '27 Dec 2026, 08:05 UTC';
const UNLISTED_ONE = '1 call in the day files read is recorded under a worker id for which no readable worker entry was found in this file.';
const UNLISTED_NO_FILE_ONE = '1 call in the day files read is recorded under a worker id, and no workers list was read for this checkout.';
/** The usage folder's look did not confirm a plain folder (PR137-07): the usage read's own sentence (its text is pinned in uiUsage.test.ts). */
const PLAIN_FOLDER_REASON = USAGE_FOLDER_NOT_PLAIN;
const NONE_SELECTED_TWO = 'None of the 2 usage day files selected could be read.';
/** The fixed sentences that say something was not read in full or left out: the pill's rule, as the section's text states it. */
const INCOMPLETE_MARKERS = [CONFIG_LINK, CONFIG_TOO_LARGE, CONFIG_UNREADABLE, CONFIG_NOT_JSON, LOWER_BOUND, TOO_MANY_IDS, FIGURES_NOT_SHOWN, 'Calls not read', 'Project configuration not read in full', 'could not be read', 'could be read', 'listed past the limit'];
/** Pairs of sentences that must never be printed together. */
const CONTRADICTIONS: readonly (readonly [string, string])[] = [
  [NO_DAY_FILES, LOWER_BOUND],
  [NO_CALL, NO_CALL_IN_PART],
  ['Last recorded call started', 'Latest call found in the files read started'],
  [NO_DAY_FILES, NONE_SELECTED_TWO],
];

const CONFIGS: readonly (readonly [string, () => string])[] = [
  ['absent', () => rootWith({})],
  ['unread', () => rootWith({ [CONFIG_REL]: 'not json' })],
  ['nolist', () => rootWith({ [CONFIG_REL]: configOf('{"defaultWorkerId": "example-builder"}') })],
  ['empty', () => rootWith({ [CONFIG_REL]: listOf() })],
  ['only-unreadable', () => rootWith({ [CONFIG_REL]: listOf('5', '{"workerId": "example-x"}') })],
  ['cards', () => rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) })],
];

const USAGES: readonly (readonly [string, UsageSection | undefined])[] = [
  ['undefined', undefined],
  ['not ok', { ok: false, reason: 'not read: no installation state folder can be established' }],
  ['project missing', { ok: true, projects: [], omittedProjects: 0, research: emptyProject('no-project', 'absent') }],
  ['project unread', usageOf(projectOf({ state: 'unread', reason: 'not read in full: the page ran out of its time allowance for this refresh (20 seconds)', dayFiles: 0 }))],
  ['project absent', usageOf(projectOf({ state: 'absent', dayFiles: 0 }))],
  ['zero day files', usageOf(projectOf({ dayFiles: 0 }))],
  ['all files failed', usageOf(projectOf({ dayFiles: 2, unreadFiles: 2, filesRead: 0 }))],
  ['partial', usageOf(projectOf({ dayFiles: 2, unreadFiles: 1, filesRead: 1, workers: [TALLY] }))],
  ['over 50 ids', usageOf(projectOf({ workerIdsOver: true, workersOther: 1 }))],
  ['complete', usageOf(projectOf({ dayFiles: 1, workers: [TALLY] }))],
];

describe('UI-6c repair, item A: the usage part for every configuration state, against every usage state', () => {
  for (const [cName, mk] of CONFIGS) {
    for (const [uName, usage] of USAGES) {
      it(`configuration ${cName} x usage ${uName}: the sentences agree, and the pill is amber exactly when a printed sentence says something was not read`, () => {
        const s = sectionOf(mk(), EMPTY_STATE(), usage === undefined ? { usageAbsent: true } : { usage });
        const out = html(s);
        const has = (t: string): boolean => out.includes(t);
        for (const [a, b] of CONTRADICTIONS) expect(has(a) && has(b)).toBe(false);
        expect(has('<section id="workers">')).toBe(true);
        expect(has(OUTSIDE_PROJECT)).toBe(true);
        // The configuration's own line, for each state.
        const cardsShown = cName === 'cards';
        if (cName === 'absent') expect(has(NO_CONFIG)).toBe(true);
        if (cName === 'unread') expect(has(CONFIG_NOT_JSON)).toBe(true);
        if (cName === 'nolist') expect(has(NO_LIST)).toBe(true);
        if (cName === 'empty') expect(has(NONE_LISTED)).toBe(true);
        if (cName === 'only-unreadable') expect(has('2 entries in the workers list could not be read and are not shown.')).toBe(true);
        if (cardsShown) expect(has('<h3>example-builder</h3>')).toBe(true);
        // The usage part, for each usage state, with every configuration state.
        const notRead = ['undefined', 'not ok', 'project missing', 'project unread'].includes(uName);
        if (notRead) {
          expect(has('Calls not read')).toBe(true);
          expect(has(LOWER_BOUND)).toBe(false);
          expect(has(NO_DAY_FILES)).toBe(false);
        } else if (uName === 'project absent' || uName === 'zero day files') {
          expect(has(NO_DAY_FILES)).toBe(true);
          expect(has(LOWER_BOUND)).toBe(false);
        } else if (uName === 'all files failed') {
          expect(has(NONE_SELECTED_TWO)).toBe(true);
          expect(has(LOWER_BOUND)).toBe(false);
          expect(has(NO_CALL)).toBe(false);
          expect(has(NO_CALL_IN_PART)).toBe(false);
        } else if (uName === 'partial') {
          expect(has(LOWER_BOUND)).toBe(true);
          expect(has('Last recorded call started')).toBe(false);
          expect(has('Latest call found in the files read started')).toBe(cardsShown);
        } else if (uName === 'over 50 ids') {
          expect(has(TOO_MANY_IDS)).toBe(true);
          expect(has(LOWER_BOUND)).toBe(false);
          expect(has(UNLISTED_ONE)).toBe(false);
          if (cardsShown) expect(has(FIGURES_NOT_SHOWN)).toBe(true);
        } else {
          expect(has(LOWER_BOUND)).toBe(false);
          expect(has('Calls not read')).toBe(false);
          expect(has('Latest call found in the files read started')).toBe(false);
          if (cardsShown) expect(has(`Last recorded call started ${STAMP}`)).toBe(true);
        }
        // The call under no listed id: said when the configuration is read and the list does not hold it (absent, nolist, empty,
        // or only unreadable entries), and never when the configuration is not read.
        const unlistedSaid = ['partial', 'complete'].includes(uName) && ['absent', 'nolist', 'empty', 'only-unreadable'].includes(cName);
        // With no file or no list there is no file to name (UI6C-G9): the no-file sentence, and never the "in this file" one.
        const noFile = cName === 'absent' || cName === 'nolist';
        expect(has(noFile ? UNLISTED_NO_FILE_ONE : UNLISTED_ONE)).toBe(unlistedSaid);
        expect(has(noFile ? UNLISTED_ONE : UNLISTED_NO_FILE_ONE)).toBe(false);
        // The pill: amber exactly when the section prints a sentence of the not-read kind, and never for the missing section.
        const configIncomplete = cName === 'unread' || cName === 'only-unreadable';
        const usageIncomplete = ['undefined', 'not ok', 'project missing', 'project unread', 'all files failed', 'partial', 'over 50 ids'].includes(uName);
        expect(workersIncomplete(s)).toBe(configIncomplete || usageIncomplete);
        expect(workersIncomplete(s)).toBe(INCOMPLETE_MARKERS.some((m) => out.includes(m)));
      });
    }
  }
});

describe('UI-6c repair, item B: a lower bound only when a day file was read and another was cut short', () => {
  it.each([
    ['unreadFiles', { dayFiles: 2, unreadFiles: 1, filesRead: 1 }],
    ['skipped', { skipped: 1 }],
    ['capped', { capped: 1 }],
  ])('%s alone: the lower-bound line, and the pill is amber', (_name, over) => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE(), { usage: usageOf(projectOf(over)) });
    expect(html(s).indexOf(LOWER_BOUND)).toBeGreaterThan(-1);
    expect(workersIncomplete(s)).toBe(true);
  });

  it.each([
    [1, '1 name in its usage folder is not a day file of today or earlier, so it was not read.'],
    [2, '2 names in its usage folder are not day files of today or earlier, so they were not read.'],
  ])('%i ignored name(s) alone: their own sentence, no lower bound, and the pill is not amber', (n, sentence) => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE(), { usage: usageOf(projectOf({ ignored: n })) });
    expect(html(s).indexOf(sentence)).toBeGreaterThan(-1);
    expect(html(s)).not.toContain(LOWER_BOUND);
    expect(workersIncomplete(s)).toBe(false);
  });

  it('an ignored name in the real usage folder is counted and said, with no lower bound', () => {
    const stateDir = stateWith([rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'true')]);
    mkdirSync(join(stateDir, 'usage', KEY), { recursive: true });
    writeFileSync(join(stateDir, 'usage', KEY, '2099-01-01.jsonl'), '');
    const s = sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), stateDir);
    expect(html(s)).toContain('1 name in its usage folder is not a day file of today or earlier, so it was not read.');
    expect(html(s)).not.toContain(LOWER_BOUND);
    expect(workersIncomplete(s)).toBe(false);
  });

  it('ignored names and no day file: the no-day-file sentence and the ignored sentence, never a lower bound', () => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE(), { usage: usageOf(projectOf({ dayFiles: 0, ignored: 1 })) });
    expect(html(s)).toContain(NO_DAY_FILES);
    expect(html(s)).toContain('1 name in its usage folder is not a day file of today or earlier, so it was not read.');
    expect(html(s)).not.toContain(LOWER_BOUND);
  });
});

describe('UI-6c repair, item C: files selected against files read', () => {
  it('every selected day file failed: the section and each card say so, and never "no call was found"', () => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder'), entry('example-two')) }), EMPTY_STATE(), { usage: usageOf(projectOf({ dayFiles: 2, unreadFiles: 2, filesRead: 0 })) });
    const out = html(s);
    expect(out.split(NONE_SELECTED_TWO).length - 1).toBe(3);
    expect(out).not.toContain(NO_CALL_IN_PART);
    expect(out).not.toContain(NO_CALL);
    expect(workersIncomplete(s)).toBe(true);
  });

  it('one day file selected and it failed: the one-file sentence', () => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE(), { usage: usageOf(projectOf({ dayFiles: 1, unreadFiles: 1, filesRead: 0 })) });
    expect(html(s)).toContain('The one usage day file selected could not be read.');
    expect(html(s)).not.toContain(NONE_SELECTED_TWO);
  });
});

describe('UI-6c repair, item E: the partial-read wording of the latest call', () => {
  it('a partial read says "Latest call found in the files read started", and not "Last recorded call started"', () => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE(), { usage: usageOf(projectOf({ dayFiles: 2, unreadFiles: 1, filesRead: 1, workers: [TALLY] })) });
    const out = html(s);
    expect(out).toContain(`Latest call found in the files read started ${STAMP}; it ended without an error.`);
    expect(out).not.toContain('Last recorded call started');
  });

  it('a complete read says "Last recorded call started", and not the partial wording', () => {
    const s = sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE(), { usage: usageOf(projectOf({ dayFiles: 1, workers: [TALLY] })) });
    const out = html(s);
    expect(out).toContain(`Last recorded call started ${STAMP}; it ended without an error.`);
    expect(out).not.toContain('Latest call found');
  });
});

describe('UI-6c repair, item D: the unlisted and repeated sentences say what was searched', () => {
  it('a call under an id with no readable entry: the new wording, with "no readable worker entry"', () => {
    const state = stateWith([rawRecord('2026-12-27T08:05:00Z', 'example-gone', 'true')]);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), state));
    expect(out).toContain(UNLISTED_ONE);
    expect(out).not.toContain('does not list');
  });

  it('a repeated id: "among the entries read"', () => {
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-dup'), entry('example-dup')) }), EMPTY_STATE()));
    expect(out).toContain('1 worker id is listed more than once among the entries read.');
  });
});

describe('UI-6c repair, item F: a call with no usable worker id', () => {
  it('an empty workerId is no id: the call is counted under no id, and the sentence says so', () => {
    const state = stateWith([rawRecord('2026-12-27T08:05:00Z', '', 'true')]);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), state));
    expect(out).toContain('1 call in the day files read carries no usable worker id (none, empty, or not text).');
    expect(out).not.toContain(UNLISTED_ONE);
  });

  it('a non-text workerId is no id: the card for the listed id does not count it, and the no-id sentence counts it', () => {
    const line = rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'true').replace('"workerId":"example-builder"', '"workerId":5');
    const rec = parseUsageLine(line);
    expect(rec).not.toBeNull();
    expect(rec?.workerId).toBeNull();
    const state = stateWith([line]);
    const out = html(sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), state));
    expect(out).toContain('1 call in the day files read carries no usable worker id (none, empty, or not text).');
    expect(out).toContain(NO_CALL);
    expect(out).not.toContain(UNLISTED_ONE);
  });
});

describe('UI-6c repair, item G: a throw inside the usage read is an explicit unread outcome', () => {
  it('a throw from the read of a day file: the project is unread with the fixed sentence, and no thrown text reaches the page', () => {
    const stateDir = stateWith([rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'true')]);
    const sys = { ...fixedClock(), readText: () => { throw new Error(CANARY_THROWN); } } as unknown as System;
    const usage = usageSectionOf(sys, stateDir, [{ projectId: PROJECT, unread: null }], TENANT, TODAY_MS, new Budget());
    expect(usage.ok).toBe(true);
    if (!usage.ok) return;
    expect(usage.projects[0]).toMatchObject({ state: 'unread', reason: USAGE_UNREADABLE });
    const s = sectionOf(rootWith({ [CONFIG_REL]: listOf(entry('example-builder')) }), EMPTY_STATE(), { usage });
    const out = html(s);
    expect(out).not.toContain(CANARY_THROWN);
    expect(out).toContain('Calls not read: its usage could not be read, so it is not read.');
    expect(out).toContain('<h3>example-builder</h3>');
    expect(workersIncomplete(s)).toBe(true);
  });

  it('a clock that throws in the read and again in the recovery check: the fixed sentence stands', () => {
    const stateDir = stateWith([rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'true')]);
    let armed = false;
    const budget = new Budget(DEFAULT_LIMITS, () => {
      if (armed) throw new Error(CANARY_THROWN);
      return 0;
    });
    const sys = { ...fixedClock(), readText: () => { armed = true; throw new Error(CANARY_THROWN); } } as unknown as System;
    const usage = usageSectionOf(sys, stateDir, [{ projectId: PROJECT, unread: null }], TENANT, TODAY_MS, budget);
    expect(usage.ok).toBe(true);
    if (!usage.ok) return;
    expect(usage.projects[0]).toMatchObject({ state: 'unread', reason: USAGE_UNREADABLE });
    expect(JSON.stringify(usage)).not.toContain(CANARY_THROWN);
  });

  it('the allowance spent during the read of a project: its reason, not the fixed sentence', () => {
    const stateDir = stateWith([rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'true')]);
    const clock = { now: 0 };
    const budget = new Budget(DEFAULT_LIMITS, () => clock.now);
    const sys = hookedSys({ before: (path) => path.endsWith('.jsonl') && spend(clock) });
    const usage = usageSectionOf(sys, stateDir, [{ projectId: PROJECT, unread: null }], TENANT, TODAY_MS, budget);
    if (!usage.ok) throw new Error('expected a read usage section');
    expect(usage.projects[0]?.reason).toMatch(/^not read in full: the page ran out of its time allowance/);
  });
});

describe('UI-6c repair, item H: a day file over the bound after the read is excluded and counted unread', () => {
  const ts = '2026-12-27T08:05:00Z';

  it('an injected read over MAX_READ_BYTES: excluded whole, counted as an unread file, and its records are not counted', () => {
    const stateDir = stateWith([rawRecord(ts, 'example-builder', 'true')]);
    const sys = hookedSys({ text: (_path, real) => `${real ?? ''}${'x'.repeat(MAX_READ_BYTES)}` });
    const usage = usageSectionOf(sys, stateDir, [{ projectId: PROJECT, unread: null }], TENANT, TODAY_MS, new Budget());
    if (!usage.ok) throw new Error('expected a read usage section');
    const p = usage.projects[0]!;
    expect(p).toMatchObject({ state: 'read', unreadFiles: 1, filesRead: 0, workers: [] });
  });

  it('control: the same day file within the bound is read in full and counted', () => {
    const stateDir = stateWith([rawRecord(ts, 'example-builder', 'true')]);
    const usage = usageSectionOf(hookedSys({}), stateDir, [{ projectId: PROJECT, unread: null }], TENANT, TODAY_MS, new Budget());
    if (!usage.ok) throw new Error('expected a read usage section');
    expect(usage.projects[0]).toMatchObject({ unreadFiles: 0, filesRead: 1 });
    expect(usage.projects[0]?.workers.map((w) => w.workerId)).toEqual(['example-builder']);
  });

  it('the allowance spent during the LOOK of a day file: the project is not read in full, and the file is not read at all', () => {
    const stateDir = stateWith([rawRecord(ts, 'example-builder', 'true')]);
    const clock = { now: 0 };
    const budget = new Budget(DEFAULT_LIMITS, () => clock.now);
    const seen: string[] = [];
    const sys = hookedSys({ before: (path) => path.endsWith('.jsonl') && spend(clock) }, seen);
    const usage = usageSectionOf(sys, stateDir, [{ projectId: PROJECT, unread: null }], TENANT, TODAY_MS, budget);
    if (!usage.ok) throw new Error('expected a read usage section');
    expect(usage.projects[0]?.state).toBe('unread');
    expect(usage.projects[0]?.reason).toMatch(/^not read in full: /);
    expect(seen.filter((l) => l.startsWith('read ') && l.endsWith('.jsonl'))).toEqual([]);
  });

  it('a section-level throw (a date the clock cannot give): the section says it is not read, with the fixed sentence', () => {
    const stateDir = stateWith([rawRecord(ts, 'example-builder', 'true')]);
    const usage = usageSectionOf(fixedClock(), stateDir, [{ projectId: PROJECT, unread: null }], TENANT, Infinity, new Budget());
    expect(usage.ok).toBe(false);
    if (usage.ok) return;
    expect(usage.reason).toBe(`not read: ${USAGE_UNREADABLE}`);
  });

  it('the allowance spent during the READ of a day file: the project is not read in full', () => {
    const stateDir = stateWith([rawRecord(ts, 'example-builder', 'true')]);
    const clock = { now: 0 };
    const budget = new Budget(DEFAULT_LIMITS, () => clock.now);
    const sys = hookedSys({ text: (_path, real) => (spend(clock), real) });
    const usage = usageSectionOf(sys, stateDir, [{ projectId: PROJECT, unread: null }], TENANT, TODAY_MS, budget);
    if (!usage.ok) throw new Error('expected a read usage section');
    expect(usage.projects[0]?.state).toBe('unread');
    expect(usage.projects[0]?.reason).toMatch(/^not read in full: /);
  });
});

describe('UI-6c repair, item I: the tests the review asked for', () => {
  const usageWorkers = (lines: readonly string[]) => {
    const usage = usageSectionOf(fixedClock(), stateWith(lines), [{ projectId: PROJECT, unread: null }], TENANT, TODAY_MS, new Budget());
    if (!usage.ok) throw new Error('expected a read usage section');
    return usage.projects[0]!;
  };

  it('an earlier record read first, then a later one: the later time and its outcome are kept', () => {
    const p = usageWorkers([rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'false'), rawRecord('2026-12-27T09:00:00Z', 'example-builder', 'true')]);
    expect(p.workers).toEqual([{ workerId: 'example-builder', calls: 2, lastAt: Date.parse('2026-12-27T09:00:00Z'), lastOk: true }]);
  });

  it('a later record read first, then an earlier one: the later time and its outcome are still kept', () => {
    const p = usageWorkers([rawRecord('2026-12-27T09:00:00Z', 'example-builder', 'true'), rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'false')]);
    expect(p.workers[0]).toMatchObject({ calls: 2, lastAt: Date.parse('2026-12-27T09:00:00Z'), lastOk: true });
  });

  it('equal start times: the first record met is kept (true first kept)', () => {
    const p = usageWorkers([rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'true'), rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'false')]);
    expect(p.workers[0]).toMatchObject({ lastOk: true });
  });

  it('equal start times: the first record met is kept (false first kept)', () => {
    const p = usageWorkers([rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'false'), rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'true')]);
    expect(p.workers[0]).toMatchObject({ lastOk: false });
  });

  it('a repeat of a tracked id after the 50th distinct id does not mark the project as over', () => {
    const lines = Array.from({ length: WORKER_IDS_TRACKED }, (_, i) => rawRecord('2026-12-27T08:05:00Z', `example-w${i + 1}`));
    lines.push(rawRecord('2026-12-27T08:06:00Z', 'example-w1'));
    const p = usageWorkers(lines);
    expect(p.workerIdsOver).toBe(false);
    expect(p.workersOther).toBe(0);
    expect(p.workers.length).toBe(WORKER_IDS_TRACKED);
    expect(p.workers[0]).toMatchObject({ workerId: 'example-w1', calls: 2 });
  });

  it('a non-string kind is not a reason to refuse the line', () => {
    const line = rawRecord('2026-12-27T08:05:00Z', 'example-builder', 'true').replace('"kind":"example-cli"', '"kind":5');
    const rec = parseUsageLine(line);
    expect(rec).not.toBeNull();
    expect(rec?.kind).toBeNull();
  });

  it('an empty workerId parses as the empty string, and the usage read counts it as no id', () => {
    const line = rawRecord('2026-12-27T08:05:00Z', '', 'true');
    expect(parseUsageLine(line)?.workerId).toBe('');
    const p = usageWorkers([line]);
    expect(p.noWorkerId).toBe(1);
    expect(p.workers).toEqual([]);
  });
});

describe('UI-6c repair, item J: the section with no checkout identified', () => {
  it('prints the not-identified line and the outside-the-project line, and is not amber (the page rule covers it)', () => {
    const out = workersBlock(undefined);
    expect(out).toContain(NOT_IDENTIFIED_LINE);
    expect(out).toContain(OUTSIDE_PROJECT);
    expect(workersIncomplete(undefined)).toBe(false);
  });
});
