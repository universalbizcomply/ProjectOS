/**
 * The Research Centre (UI-6d), on real usage day files in a scratch state folder, read through the real usage reader. The records
 * are hand-written raw JSON lines (not JSON.stringify), so what is tested is the text a person would see in the file. Research
 * runs are recorded in the folder keyed `no-tenant__no-project`, and a test shows that a research record in a project's own folder
 * is not counted here. Every fixed sentence has a test, every allowance check has its own, and the latest-run rule is tested in
 * both orders and for equal start times. Example names only.
 */
import { linkSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { PlatformStopRead } from '../src/loop/platformStop.js';
import type { System } from '../src/system.js';
import { renderPage, type PageView } from '../src/ui/render.js';
import { Budget, DEFAULT_LIMITS } from '../src/ui/narrow.js';
import {
  ALWAYS_COUNTS,
  LOWER_BOUND,
  NOT_IDENTIFIED,
  NOT_TIED,
  NO_DAY_FILE,
  NO_RUN_IN_PART,
  NO_RUN_RECORDED,
  researchBlock,
  researchIncomplete,
  researchSectionOf,
  type ResearchSection,
} from '../src/ui/research.js';
import { emptyProject, usageSectionOf, USAGE_FOLDER_NOT_PLAIN, USAGE_UNREADABLE, type UsageProject, type UsageSection, type UsageTarget } from '../src/ui/usage.js';
import { NO_PROJECT, USAGE_SUBDIR } from '../src/usage/location.js';
import { USAGE_RECORD_SCHEMA } from '../src/usage/record.js';
import { canonicalPath, cleanupScratch, confirmInstallation, fixedClock, makeInstallation, makeProjectCheckout, NOW, PROJECT, scratch, TENANT, type Installation } from './support/uiWorld.js';
import { createPage } from '../src/ui/page.js';
import { startUiServer } from '../src/ui/server.js';
import { NO_REGISTRY_FILE } from '../src/ui/connectors.js';

afterAll(cleanupScratch);

const RESEARCH_KEY = 'no-tenant__no-project';
const PROJECT_KEY = `${TENANT}__${PROJECT}`;
const TODAY_MS = Date.parse(NOW);
const CANARY_THROWN = 'CANARY-THROWN-7731';
const CANARY_PROMPT = 'CANARY-PROMPT-7731';
const STAMP = '27 Dec 2026, 08:05 UTC';
const TARGETS: UsageTarget[] = [{ projectId: PROJECT, unread: null }];

/** One usage record, written by hand. `ok` null omits the field; `role` and `key` let a test place the record where it belongs. */
function rawLine(ts: string, ok: 'true' | 'false' | null = 'true', role = 'researcher', key = RESEARCH_KEY): string {
  const outcome = ok === null ? '' : `,"ok":${ok}`;
  return `{"schema":"${USAGE_RECORD_SCHEMA}","ts":"${ts}","projectKey":"${key}","phaseId":null,"sessionId":null,"role":"${role}","workerId":"example-research","kind":"example-cli","costClass":"subscription","inputTokens":null,"cachedInputTokens":null,"outputTokens":null,"thinkingTokens":null,"turns":null,"wallMs":5,"exit":0${outcome},"round":null}`;
}
/** A day file's text from its lines, each ending in a line break. */
const day = (...lines: string[]): string => `${lines.join('\n')}\n`;

/** A state folder with the given files, relative to its usage folder (raw text). */
function stateWith(files: Record<string, string>): string {
  const stateDir = scratch('research-state');
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(stateDir, 'usage', ...rel.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
  return stateDir;
}

type Hook = { before?: (path: string) => void; text?: (path: string, real: string | null) => string | null };
/** A System that reports each look and read to the hooks, and can change what a read returns. Everything else is the real System. */
function hookedSys(h: Hook): System {
  const base = fixedClock();
  return {
    ...base,
    statWithin: base.statWithin
      ? (root: string, path: string) => {
          h.before?.(path);
          return base.statWithin!(root, path);
        }
      : undefined,
    readText: (path: string) => {
      const real = base.readText(path);
      return h.text ? h.text(path, real) : real;
    },
  } as System;
}

const clockAt = (): { now: number; read: () => number } => {
  const c = { now: 0, read: () => c.now };
  return c;
};
const spend = (clock: { now: number }): void => {
  clock.now = 1e9;
};

/** The usage read of one page, as the gather makes it, and the Research Centre section built from it. */
function usageOf(stateDir: string | null, over: { sys?: System; budget?: Budget } = {}): UsageSection {
  return usageSectionOf(over.sys ?? fixedClock(), stateDir, TARGETS, TENANT, TODAY_MS, over.budget ?? new Budget());
}
const html = (s: ResearchSection | undefined): string => researchBlock(s).replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const sectionOf = (usage: UsageSection | undefined): ResearchSection => researchSectionOf(usage);
const page = (usage: UsageSection | undefined): string => html(sectionOf(usage));

/** The words that say something was not read in full or left out. The pill's rule must agree with their presence. */
const FLAG_MARKERS = ['Research runs not read', LOWER_BOUND, 'None of the', 'The one usage day file selected'];
/** A count sentence of runs found or recorded (the fixed intro and the always lines also say 'research runs', so they are not matched). */
const COUNT_SENTENCE = /\d+ research runs? (is recorded|are recorded|found)/;

describe('where research runs are recorded, and what is counted', () => {
  it('the tenancy sentence says the count is installation-wide, not only this checkout', () => {
    expect(NOT_TIED).toBe("Research runs are recorded without a project or a tenant, so this counts every research run recorded on this installation, not only this checkout's.");
  });

  it('no usage folder at all: "No usage day file was read for research runs", not amber; the fixed lines stay', () => {
    const usage = usageOf(stateWith({}));
    const h = page(usage);
    expect(h).toContain(NO_DAY_FILE);
    expect(h).toContain(NOT_TIED);
    expect(h).toContain(ALWAYS_COUNTS);
    expect(researchIncomplete(sectionOf(usage))).toBe(false);
  });

  it('a project folder but no research folder: the research folder is absent, and that is said as no day file read', () => {
    const usage = usageOf(stateWith({ [`${PROJECT_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true', 'implementer', PROJECT_KEY)) }));
    expect(page(usage)).toContain(NO_DAY_FILE);
    expect(researchIncomplete(sectionOf(usage))).toBe(false);
  });

  it('a research folder with no research record (only a builder record in it): the complete zero sentence, and not amber', () => {
    const usage = usageOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true', 'implementer')) }));
    expect(page(usage)).toContain(NO_RUN_RECORDED);
    expect(researchIncomplete(sectionOf(usage))).toBe(false);
  });

  it('positive control: the same folder with one research record counts it', () => {
    const usage = usageOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true', 'researcher')) }));
    expect(page(usage)).toContain('1 research run is recorded in the usage files this page reads.');
    expect(page(usage)).not.toContain(NO_RUN_RECORDED);
  });

  it('a research record in a PROJECT folder is not counted here (research is recorded without a project)', () => {
    const usage = usageOf(stateWith({ [`${PROJECT_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true', 'researcher', PROJECT_KEY)) }));
    expect(page(usage)).not.toMatch(COUNT_SENTENCE);
    expect(page(usage)).toContain(NO_DAY_FILE);
  });

  it('plural: two research records are "2 research runs are recorded"', () => {
    const usage = usageOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z'), rawLine('2026-12-27T09:00:00Z', 'false')) }));
    expect(page(usage)).toContain('2 research runs are recorded in the usage files this page reads.');
  });

  it('a record with no role of research, or with another key, is not counted; a researcher record with another key is left out', () => {
    const usage = usageOf(
      stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true', 'reviewer'), rawLine('2026-12-27T08:06:00Z', 'true', 'researcher', PROJECT_KEY)) }),
    );
    expect(page(usage)).toContain(NO_RUN_RECORDED);
  });

  it('a timed record whose date does not exist (2026-02-30) is not counted, and the part is a lower bound', () => {
    const usage = usageOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-02-30T10:00:00Z'), rawLine('2026-12-27T08:05:00Z', 'true')) }));
    const h = page(usage);
    expect(h).toContain('1 research run found in the files read.');
    expect(h).toContain(LOWER_BOUND);
    expect(researchIncomplete(sectionOf(usage))).toBe(true);
  });

  it('only a record with no strict time (an offset) is skipped: no run found in the part read', () => {
    const usage = usageOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00+02:00')) }));
    const h = page(usage);
    expect(h).toContain(NO_RUN_IN_PART);
    expect(h).toContain(LOWER_BOUND);
  });
});

describe('the latest run: the latest start, its own outcome, and the rules for ties', () => {
  it('earlier then later in one file: the later start is the latest', () => {
    const usage = usageOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T07:00:00Z', 'false'), rawLine('2026-12-27T08:05:00Z', 'true')) }));
    expect(page(usage)).toContain(`Latest research run found started ${STAMP}; it ended without an error.`);
  });

  it('later then earlier in one file: the later start is still the latest, not the last line', () => {
    const usage = usageOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true'), rawLine('2026-12-27T07:00:00Z', 'false')) }));
    expect(page(usage)).toContain(`Latest research run found started ${STAMP}; it ended without an error.`);
    expect(page(usage)).not.toContain('ended with an error');
  });

  it('the later start in an OLDER day file beats an earlier start in the newest file', () => {
    const usage = usageOf(
      stateWith({
        [`${RESEARCH_KEY}/2026-12-26.jsonl`]: day(rawLine('2026-12-26T23:00:00Z', 'false')),
        [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true')),
      }),
    );
    expect(page(usage)).toContain(`Latest research run found started ${STAMP}; it ended without an error.`);
  });

  it('an equal start in two day files: the record met first (the newest file) is kept, so its outcome is the one said', () => {
    const usage = usageOf(
      stateWith({
        [`${RESEARCH_KEY}/2026-12-26.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'false')),
        [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true')),
      }),
    );
    expect(page(usage)).toContain('it ended without an error.');
    expect(page(usage)).not.toContain('it ended with an error.');
  });

  it('an error outcome is said as an error', () => {
    const usage = usageOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'false')) }));
    expect(page(usage)).toContain(`Latest research run found started ${STAMP}; it ended with an error.`);
  });

  it('a record that does not say its outcome: "how it ended is not recorded"', () => {
    const usage = usageOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', null)) }));
    expect(page(usage)).toContain(`Latest research run found started ${STAMP}; how it ended is not recorded.`);
  });

  it('a partial read says "found in the files read" for the latest start', () => {
    const usage = usageOf(
      stateWith({
        [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true'), 'not a usage record'),
      }),
    );
    expect(page(usage)).toContain(`Latest research run found in the files read started ${STAMP}; it ended without an error.`);
    expect(page(usage)).toContain(LOWER_BOUND);
  });
});

describe('the files read: a day file not read in full, an ignored name, and the one-file wording', () => {
  it('a day file that is a hard link (two names) is not read: the rest is counted, and the lower bound says so', () => {
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')), [`${RESEARCH_KEY}/2026-12-26.jsonl`]: day(rawLine('2026-12-26T08:05:00Z')) });
    linkSync(join(stateDir, 'usage', RESEARCH_KEY, '2026-12-26.jsonl'), join(stateDir, 'usage', RESEARCH_KEY, 'second-name.txt'));
    const usage = usageOf(stateDir);
    expect(page(usage)).toContain('1 research run found in the files read.');
    expect(page(usage)).toContain(LOWER_BOUND);
    expect(researchIncomplete(sectionOf(usage))).toBe(true);
  });

  it('every selected day file unreadable: the one-file sentence, and no zero sentence', () => {
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')) });
    linkSync(join(stateDir, 'usage', RESEARCH_KEY, '2026-12-27.jsonl'), join(stateDir, 'usage', RESEARCH_KEY, 'second-name.txt'));
    const h = page(usageOf(stateDir));
    expect(h).toContain('The one usage day file selected could not be read.');
    expect(h).not.toContain(NO_RUN_RECORDED);
    expect(h).not.toMatch(COUNT_SENTENCE);
  });

  it('two selected day files, both unreadable: "None of the 2 usage day files selected could be read."', () => {
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')), [`${RESEARCH_KEY}/2026-12-26.jsonl`]: day(rawLine('2026-12-26T08:05:00Z')) });
    linkSync(join(stateDir, 'usage', RESEARCH_KEY, '2026-12-27.jsonl'), join(stateDir, 'usage', RESEARCH_KEY, 'a.txt'));
    linkSync(join(stateDir, 'usage', RESEARCH_KEY, '2026-12-26.jsonl'), join(stateDir, 'usage', RESEARCH_KEY, 'b.txt'));
    expect(page(usageOf(stateDir))).toContain('None of the 2 usage day files selected could be read.');
  });

  it('a name in the folder that is not a day file up to today is counted and is NOT amber (not a partial read of the day files), and the count is not changed by it', () => {
    const usage = usageOf(stateWith({ [`${RESEARCH_KEY}/2027-01-30.jsonl`]: day(rawLine('2027-01-30T08:05:00Z')), [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')) }));
    const h = page(usage);
    expect(h).toContain('1 name in the usage folder that holds research runs is not a day file of today or earlier, so it was not read.');
    expect(h).toContain('1 research run is recorded in the usage files this page reads.');
    expect(researchIncomplete(sectionOf(usage))).toBe(false);
  });
});

describe('the allowance: each check has its own test, and a failure is never shown as zero', () => {
  it('the allowance spent BEFORE the usage read: nothing in the usage folder is looked at, the section says the runs are not read in full, and the zero sentence is not given', () => {
    const clock = clockAt();
    spend(clock);
    const looked: string[] = [];
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')) });
    const usage = usageOf(stateDir, { sys: hookedSys({ before: (p) => looked.push(p) }), budget: new Budget(DEFAULT_LIMITS, clock.read, 0) });
    expect(looked).toEqual([]);
    const h = page(usage);
    expect(h).toContain('Research runs not read in full: ');
    expect(h).not.toContain(NO_RUN_RECORDED);
    expect(h).not.toMatch(COUNT_SENTENCE);
    expect(researchIncomplete(sectionOf(usage))).toBe(true);
  });

  it('the allowance spent at the look of the usage root (before the research folder is looked at): not read in full', () => {
    const clock = clockAt();
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')) });
    const sys = hookedSys({ before: (p) => p === join(stateDir, 'usage') && spend(clock) });
    const usage = usageOf(stateDir, { sys, budget: new Budget(DEFAULT_LIMITS, clock.read, 0) });
    expect(page(usage)).toContain('Research runs not read in full: ');
    expect(page(usage)).not.toContain(NO_RUN_RECORDED);
  });

  it('the allowance spent at the look of a usage folder that does not exist: not read in full, never "No usage day file was read"', () => {
    const clock = clockAt();
    const stateDir = stateWith({});
    const sys = hookedSys({ before: (p) => p === join(stateDir, 'usage') && spend(clock) });
    const usage = usageOf(stateDir, { sys, budget: new Budget(DEFAULT_LIMITS, clock.read, 0) });
    expect(page(usage)).toContain('Research runs not read in full: ');
    expect(page(usage)).not.toContain(NO_DAY_FILE);
  });

  it('the allowance spent at the look of the research folder: not read in full, and the day file is not read', () => {
    const clock = clockAt();
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')) });
    const seen: string[] = [];
    const base = hookedSys({ before: (p) => p.endsWith(RESEARCH_KEY) && spend(clock) });
    const sys: System = {
      ...base,
      readText: (path: string) => {
        seen.push(path);
        return base.readText(path);
      },
    };
    const usage = usageOf(stateDir, { sys, budget: new Budget(DEFAULT_LIMITS, clock.read, 0) });
    expect(page(usage)).toContain('Research runs not read in full: ');
    expect(seen.some((p) => p.includes(RESEARCH_KEY))).toBe(false);
  });

  it('the allowance spent DURING the read of the research day file: the text is not judged', () => {
    const clock = clockAt();
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')) });
    const sys = hookedSys({ text: (p, real) => (p.includes(RESEARCH_KEY) ? (spend(clock), real) : real) });
    const usage = usageOf(stateDir, { sys, budget: new Budget(DEFAULT_LIMITS, clock.read, 0) });
    expect(page(usage)).toContain('Research runs not read in full: ');
    expect(page(usage)).not.toContain('research run is recorded');
  });

  it('a usage read that is not available (no installation state folder): "Research runs not read", amber', () => {
    const usage = usageOf(null);
    expect(usage.ok).toBe(false);
    expect(page(usage)).toContain('Research runs not read: no installation state folder can be established.');
    expect(researchIncomplete(sectionOf(usage))).toBe(true);
  });

  it('the page did not identify its checkout (no usage section): the fixed line; the page rule covers it, as for Workers', () => {
    expect(page(undefined)).toContain(`<p class="warn">${NOT_IDENTIFIED}</p>`);
    expect(researchIncomplete(sectionOf(undefined))).toBe(false);
  });
});

describe('exception safety: a clock that throws in the read and again in the recovery', () => {
  it('the fixed sentence stands, the thrown text is not shown, and the section renders', () => {
    let calls = 0;
    const clock = (): number => {
      calls += 1;
      if (calls > 1) throw new Error(CANARY_THROWN);
      return 0;
    };
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')) });
    const usage = usageOf(stateDir, { budget: new Budget(DEFAULT_LIMITS, clock, 0) });
    const h = page(usage);
    expect(h).toContain(`Research runs not read: ${USAGE_UNREADABLE}.`);
    expect(h).not.toContain(CANARY_THROWN);
    expect(h).toContain(NOT_TIED);
    expect(researchIncomplete(sectionOf(usage))).toBe(true);
  });

  it('a throw from the research folder read itself: not shown, and no prompt text reaches the page', () => {
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')) });
    const sys = hookedSys({
      text: (p, real) => {
        if (p.includes(RESEARCH_KEY)) throw new Error(`${CANARY_THROWN} ${CANARY_PROMPT}`);
        return real;
      },
    });
    const usage = usageOf(stateDir, { sys });
    const h = page(usage);
    // The failure is the research folder's alone: the project sections of the same read are still read.
    expect(usage.ok).toBe(true);
    expect(h).toContain('Research runs not read');
    expect(h).not.toContain(CANARY_THROWN);
    expect(h).not.toContain(CANARY_PROMPT);
    expect(h).not.toContain(NO_RUN_RECORDED);
  });
});

describe('every state combination: each state against the sentences it may carry', () => {
  const read = (over: Partial<UsageProject>): UsageProject => {
    const base = { ...emptyProject(NO_PROJECT, 'read'), state: 'read' as const };
    const dayFiles = over.dayFiles ?? 1;
    return { ...base, dayFiles, ...over, filesRead: over.filesRead ?? dayFiles - (over.unreadFiles ?? 0) };
  };
  const usageWith = (project: UsageProject): UsageSection => ({ ok: true, projects: [], omittedProjects: 0, research: project });
  const zeroCalls = { calls: 0, lastAt: null, lastOk: null };
  const oneCall = { calls: 1, lastAt: Date.parse('2026-12-27T08:05:00Z'), lastOk: true };
  const threeCalls = { calls: 3, lastAt: Date.parse('2026-12-27T08:05:00Z'), lastOk: false };
  const STATES: readonly [string, UsageSection | undefined, readonly string[], boolean][] = [
    ['not identified', undefined, [NOT_IDENTIFIED], false],
    ['usage not read', { ok: false, reason: 'not read: no installation state folder can be established' }, ['Research runs not read: no installation state folder can be established.'], true],
    ['research folder unread', usageWith(read({ state: 'unread', reason: 'not read in full: the page ran out of its time allowance for this refresh (20 seconds)' })), ['Research runs not read in full: '], true],
    ['research folder absent', usageWith(read({ state: 'absent', dayFiles: 0, filesRead: 0 })), [NO_DAY_FILE], false],
    ['no day file, one name ignored', usageWith(read({ dayFiles: 0, filesRead: 0, ignored: 1 })), [NO_DAY_FILE, 'name in the usage folder'], false],
    ['every day file unreadable', usageWith(read({ unreadFiles: 1, filesRead: 0 })), ['The one usage day file selected could not be read.'], true],
    ['complete, no run', usageWith(read({ research: zeroCalls })), [NO_RUN_RECORDED, ALWAYS_COUNTS], false],
    ['complete, one run', usageWith(read({ research: oneCall })), ['1 research run is recorded in the usage files this page reads.', `Latest research run found started ${STAMP}; it ended without an error.`], false],
    ['complete, three runs, last with error', usageWith(read({ research: threeCalls })), ['3 research runs are recorded in the usage files this page reads.', `it ended with an error.`], false],
    ['partial, no run', usageWith(read({ dayFiles: 2, unreadFiles: 1, research: zeroCalls })), [NO_RUN_IN_PART, LOWER_BOUND], true],
    ['partial, a line past the bound only', usageWith(read({ capped: 1, research: oneCall })), ['1 research run found in the files read.', LOWER_BOUND], true],
    ['partial, three runs', usageWith(read({ skipped: 2, research: threeCalls })), ['3 research runs found in the files read.', LOWER_BOUND], true],
    ['complete, one run, one name ignored', usageWith(read({ ignored: 1, research: oneCall })), ['1 research run is recorded', 'name in the usage folder'], false],
  ];

  it.each(STATES)('%s', (_name, usage, expected, flagged) => {
    const section = sectionOf(usage);
    const h = html(section);
    for (const sentence of expected) expect(h, sentence).toContain(sentence);
    // No contradiction: a zero sentence never sits with a count, and an absent-folder sentence never sits with a zero sentence.
    const zero = h.includes(NO_RUN_RECORDED) || h.includes(NO_RUN_IN_PART);
    const count = /(^|>)\d+ research runs? (is recorded|are recorded|found)/.test(h);
    expect(zero && count, h).toBe(false);
    expect(h.includes(NO_DAY_FILE) && zero, h).toBe(false);
    // The pill rule: incomplete exactly when a not-read or left-out sentence is present.
    expect(researchIncomplete(section), h).toBe(flagged);
    expect(researchIncomplete(section), h).toBe(FLAG_MARKERS.some((m) => h.includes(m)) || h.includes('Research runs not read'));
  });
});

describe('the usage folder itself, and the section when the page has none', () => {
  it('the usage folder is a plain file: the runs are not read, and the plain-folder sentence is said (not "No usage day file")', () => {
    const stateDir = scratch('research-state-file');
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(join(stateDir, USAGE_SUBDIR), 'not a folder\n');
    const section = sectionOf(usageOf(stateDir));
    expect(html(section)).toContain(`Research runs not read: ${USAGE_FOLDER_NOT_PLAIN}.`);
    expect(html(section)).not.toContain(NO_DAY_FILE);
    expect(researchIncomplete(section)).toBe(true);
  });

  it('no research section given (the usage read is not in the gather): the not-identified line, not an unread line', () => {
    expect(html(undefined)).toContain(NOT_IDENTIFIED);
    expect(researchIncomplete(undefined)).toBe(false);
  });
});

describe('the page: where the section sits, the link, and the pill', () => {
  const absentStop: PlatformStopRead = { kind: 'absent', path: '/state/platform-stop.json' };
  const pageView = (over: Partial<PageView>): PageView => ({
    asOf: NOW,
    hour: 10,
    stop: absentStop,
    checkout: { ok: true, tenant: TENANT, project: PROJECT },
    integrity: { ok: true },
    cards: [],
    projects: [],
    ownProjects: { ok: true, projects: [], total: 0 },
    run: { kind: 'absent' },
    notes: { ok: true, newest: [], total: 0 },
    ...over,
  });
  const pillOf = (h: string): string => /<span class="pill ([a-z]+)">/.exec(h)?.[1] ?? '';

  it('the section is after Connectors and before My projects, and the sidebar links to it', () => {
    const h = renderPage(pageView({ research: { kind: 'none' } }));
    expect(h).toContain('<li class="live"><a href="#research">Research Centre</a></li>');
    const at = (s: string) => h.indexOf(s);
    expect(at('id="connectors"')).toBeGreaterThanOrEqual(0);
    expect(at('id="research"')).toBeGreaterThanOrEqual(0);
    expect(at('id="projects"')).toBeGreaterThanOrEqual(0);
    expect(at('id="connectors"')).toBeLessThan(at('id="research"'));
    expect(at('id="research"')).toBeLessThan(at('id="projects"'));
  });

  it('a research folder not read makes the pill amber; the same page with the folder read is not amber for it (positive control)', () => {
    const calm = renderPage(pageView({ research: { kind: 'read', project: { ...emptyProject(NO_PROJECT, 'absent') } } }));
    const unread = renderPage(pageView({ research: { kind: 'unread', sentence: 'Research runs not read: its usage could not be read, so it is not read.' } }));
    expect(pillOf(unread)).not.toBe(pillOf(calm));
    expect(unread).toContain('Research runs not read: its usage could not be read');
  });
});

describe('the gather: the two sections on the real page, read from this checkout and its usage folder, through the server', () => {
  it('the Research Centre counts the research record in the no-project folder, and the Connectors section says no registry file is recorded', async () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: '.projectops/current-state.json' });
    const inst: Installation = makeInstallation([{ projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) }]);
    confirmInstallation(inst);
    const dir = join(inst.stateDir, 'usage', RESEARCH_KEY);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '2026-12-27.jsonl'), `${rawLine('2026-12-27T08:05:00Z', 'true')}\n`);
    const page = createPage({ sys: fixedClock(), root, source: { installRoot: inst.root, stateDir: inst.stateDir }, refreshMs: 0 });
    const h = await startUiServer({ port: 0, app: page });
    let text: string;
    try {
      text = await (await fetch(h.url, { headers: { Authorization: `Basic ${Buffer.from(`owner:${h.key}`, 'utf8').toString('base64')}` } })).text();
    } finally {
      await h.close();
    }
    const research = text.slice(text.indexOf('<section id="research">'), text.indexOf('</section>', text.indexOf('<section id="research">')));
    expect(research).toContain('1 research run is recorded in the usage files this page reads.');
    expect(research).toContain(`Latest research run found started ${STAMP}; it ended without an error.`);
    const connectors = text.slice(text.indexOf('<section id="connectors">'), text.indexOf('</section>', text.indexOf('<section id="connectors">')));
    expect(connectors).toContain(NO_REGISTRY_FILE);
    expect(text).toContain('<li class="live"><a href="#research">Research Centre</a></li>');
    expect(text).toContain('<li class="live"><a href="#connectors">Connectors</a></li>');
    expect(text).not.toMatch(/<script/i);
  });
});
