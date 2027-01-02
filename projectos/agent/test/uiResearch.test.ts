/**
 * The Research Centre (UI-6d), on real usage day files in a scratch state folder, read through the real usage reader. The records
 * are hand-written raw JSON lines (not JSON.stringify), so what is tested is the text a person would see in the file. Research
 * calls are recorded in the folder keyed `no-tenant__no-project`, which is read LAST in the gather: the gather tests show that the
 * research read never changes another section. Every fixed sentence has a test, every allowance check has its own, and the
 * latest-record rule is tested in both orders, across files and for equal start times. Example names only.
 */
import { linkSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { PlatformStopRead } from '../src/loop/platformStop.js';
import type { System } from '../src/system.js';
import { renderPage, type PageView } from '../src/ui/render.js';
import { Budget, DEFAULT_LIMITS } from '../src/ui/narrow.js';
import {
  ALWAYS_COUNTS,
  COUNTED,
  INSTALLATION_SCOPE,
  LOWER_BOUND,
  NOT_IDENTIFIED,
  NO_DAY_FILE,
  NO_RUN_IN_PART,
  NO_RUN_RECORDED,
  newestOnly,
  researchBlock,
  researchIncomplete,
  researchSectionOf,
  type ResearchSection,
} from '../src/ui/research.js';
import { researchUsageOf, USAGE_DAY_FILES, USAGE_FOLDER_NOT_PLAIN, USAGE_UNREADABLE, type ResearchTally, type ResearchUsage, type UsageProject, type UsageTarget } from '../src/ui/usage.js';
import { gatherSnapshot } from '../src/ui/snapshot.js';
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

/** The research read of one page, as the gather makes it (last, with the budget given). */
function researchOf(stateDir: string | null, over: { sys?: System; budget?: Budget } = {}): ResearchUsage {
  return researchUsageOf(over.sys ?? fixedClock(), stateDir, TODAY_MS, over.budget ?? new Budget());
}
const html = (s: ResearchSection | undefined): string => researchBlock(s).replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const sectionOf = (usage: ResearchUsage | undefined): ResearchSection => researchSectionOf(usage);
const page = (usage: ResearchUsage | undefined): string => html(sectionOf(usage));

/** The words that say something was not read in full or left out. The pill's rule must agree with their presence. */
const FLAG_MARKERS = ['Research calls not read', LOWER_BOUND, 'None of the', 'The one usage day file selected'];
/** A count sentence of records found (the fixed lines also say 'research call record', so they are not matched). */
const COUNT_SENTENCE = /\d+ research call records? (is|are|found) in the day files read/;

describe('what is counted, and where the figures come from', () => {
  it('the fixed scope lines are exact: the installation-wide folder, the newest day files, what is counted, and the always line', () => {
    expect(INSTALLATION_SCOPE).toBe("Research calls are recorded without a project or a tenant, so these figures cover this installation's research usage folder, not only this checkout's.");
    expect(newestOnly(USAGE_DAY_FILES)).toBe('Only the newest 7 day files of that folder are read.');
    expect(COUNTED).toBe('Counted: records with the research role, a strict UTC start time and no project.');
    expect(ALWAYS_COUNTS).toBe('This counts recorded calls only. Research questions and answers are not shown here.');
  });

  it('eight day files, one record each: the count is seven, the newest-only line is given, and no count claims all eight', () => {
    const files: Record<string, string> = {};
    for (let d = 20; d <= 27; d += 1) files[`${RESEARCH_KEY}/2026-12-${d}.jsonl`] = day(rawLine(`2026-12-${d}T08:05:00Z`));
    const h = page(researchOf(stateWith(files)));
    expect(h).toContain('7 research call records are in the day files read.');
    expect(h).not.toContain('8 research call records');
    expect(h).toContain(newestOnly(7));
    expect(h).toContain(INSTALLATION_SCOPE);
  });

  it('no usage folder at all: "No usage day file was read for research call records", not amber; the fixed lines stay', () => {
    const usage = researchOf(stateWith({}));
    const h = page(usage);
    expect(h).toContain(NO_DAY_FILE);
    expect(h).toContain(INSTALLATION_SCOPE);
    expect(h).toContain(COUNTED);
    expect(h).toContain(ALWAYS_COUNTS);
    expect(researchIncomplete(sectionOf(usage))).toBe(false);
  });

  it('a project folder but no research folder: the research folder is absent, and that is said as no day file read', () => {
    const usage = researchOf(stateWith({ [`${PROJECT_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true', 'implementer', PROJECT_KEY)) }));
    expect(page(usage)).toContain(NO_DAY_FILE);
    expect(researchIncomplete(sectionOf(usage))).toBe(false);
  });

  it('a research folder with no research record (only a builder record in it): the complete zero sentence, and not amber', () => {
    const usage = researchOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true', 'implementer')) }));
    expect(page(usage)).toContain(NO_RUN_RECORDED);
    expect(researchIncomplete(sectionOf(usage))).toBe(false);
  });

  it('positive control: the same folder with one research record counts it as a record', () => {
    const usage = researchOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true', 'researcher')) }));
    expect(page(usage)).toContain('1 research call record is in the day files read.');
    expect(page(usage)).not.toContain(NO_RUN_RECORDED);
  });

  it('a research record in a PROJECT folder is not counted here (research is recorded without a project)', () => {
    const usage = researchOf(stateWith({ [`${PROJECT_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true', 'researcher', PROJECT_KEY)) }));
    expect(page(usage)).not.toMatch(COUNT_SENTENCE);
    expect(page(usage)).toContain(NO_DAY_FILE);
  });

  it('plural: two records are "2 research call records are in the day files read."', () => {
    const usage = researchOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z'), rawLine('2026-12-27T09:00:00Z', 'false')) }));
    expect(page(usage)).toContain('2 research call records are in the day files read.');
  });

  it('a repeated record line is a second record (records are counted, not runs)', () => {
    const line = rawLine('2026-12-27T08:05:00Z');
    const usage = researchOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(line, line) }));
    expect(page(usage)).toContain('2 research call records are in the day files read.');
  });

  it('a researcher record with another project key is left out and is not counted; the Counted line is still given', () => {
    const usage = researchOf(
      stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true', 'reviewer'), rawLine('2026-12-27T08:06:00Z', 'true', 'researcher', PROJECT_KEY)) }),
    );
    const h = page(usage);
    expect(h).toContain(NO_RUN_RECORDED);
    expect(h).toContain(COUNTED);
    expect(h).not.toMatch(COUNT_SENTENCE);
  });

  it('a timed record whose date does not exist (2026-02-30) is not counted, and the part is a lower bound', () => {
    const usage = researchOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-02-30T10:00:00Z'), rawLine('2026-12-27T08:05:00Z', 'true')) }));
    const h = page(usage);
    expect(h).toContain('1 research call record found in the day files read.');
    expect(h).toContain(LOWER_BOUND);
    expect(researchIncomplete(sectionOf(usage))).toBe(true);
  });

  it('only a record with no strict time (an offset) is skipped: no record found in the part read', () => {
    const usage = researchOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00+02:00')) }));
    const h = page(usage);
    expect(h).toContain(NO_RUN_IN_PART);
    expect(h).toContain(LOWER_BOUND);
  });
});

describe('the latest record: the latest start, its own outcome, and the rules for ties', () => {
  it('earlier then later in one file: the later start is the latest', () => {
    const usage = researchOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T07:00:00Z', 'false'), rawLine('2026-12-27T08:05:00Z', 'true')) }));
    expect(page(usage)).toContain(`Latest research call record found started ${STAMP}; it ended without an error.`);
  });

  it('later then earlier in one file: the later start is still the latest, not the last line', () => {
    const usage = researchOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true'), rawLine('2026-12-27T07:00:00Z', 'false')) }));
    expect(page(usage)).toContain(`Latest research call record found started ${STAMP}; it ended without an error.`);
    expect(page(usage)).not.toContain('ended with an error');
  });

  it('a later start in an OLDER day file beats an earlier start in the newest file (the newest file is read first)', () => {
    const usage = researchOf(
      stateWith({
        [`${RESEARCH_KEY}/2026-12-26.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true')),
        [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T07:00:00Z', 'false')),
      }),
    );
    const h = page(usage);
    expect(h).toContain(`Latest research call record found started ${STAMP}; it ended without an error.`);
    expect(h).not.toContain('ended with an error');
  });

  it('an equal start in two day files: the record met first (the newest file) is kept, so its outcome is the one said', () => {
    const usage = researchOf(
      stateWith({
        [`${RESEARCH_KEY}/2026-12-26.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'false')),
        [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true')),
      }),
    );
    expect(page(usage)).toContain('it ended without an error.');
    expect(page(usage)).not.toContain('it ended with an error.');
  });

  it('an error outcome is said as an error', () => {
    const usage = researchOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'false')) }));
    expect(page(usage)).toContain(`Latest research call record found started ${STAMP}; it ended with an error.`);
  });

  it('a record that does not say its outcome: "how it ended is not recorded"', () => {
    const usage = researchOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', null)) }));
    expect(page(usage)).toContain(`Latest research call record found started ${STAMP}; how it ended is not recorded.`);
  });

  it('a partial read says "found in the day files read" for the latest start', () => {
    const usage = researchOf(stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z', 'true'), 'not a usage record') }));
    expect(page(usage)).toContain(`Latest research call record found in the day files read started ${STAMP}; it ended without an error.`);
    expect(page(usage)).toContain(LOWER_BOUND);
  });
});

describe('the files read: a day file not read in full, names that are not day files, and the plural', () => {
  it('a day file that is a hard link (two names) is not read: the rest is counted, and the lower bound says so', () => {
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')), [`${RESEARCH_KEY}/2026-12-26.jsonl`]: day(rawLine('2026-12-26T08:05:00Z')) });
    linkSync(join(stateDir, 'usage', RESEARCH_KEY, '2026-12-26.jsonl'), join(stateDir, 'usage', RESEARCH_KEY, 'second-name.txt'));
    const usage = researchOf(stateDir);
    expect(page(usage)).toContain('1 research call record found in the day files read.');
    expect(page(usage)).toContain(LOWER_BOUND);
    expect(researchIncomplete(sectionOf(usage))).toBe(true);
  });

  it('every selected day file unreadable: the one-file sentence, and no zero sentence', () => {
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')) });
    linkSync(join(stateDir, 'usage', RESEARCH_KEY, '2026-12-27.jsonl'), join(stateDir, 'usage', RESEARCH_KEY, 'second-name.txt'));
    const h = page(researchOf(stateDir));
    expect(h).toContain('The one usage day file selected could not be read.');
    expect(h).not.toContain(NO_RUN_RECORDED);
    expect(h).not.toMatch(COUNT_SENTENCE);
  });

  it('two selected day files, both unreadable: "None of the 2 usage day files selected could be read."', () => {
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')), [`${RESEARCH_KEY}/2026-12-26.jsonl`]: day(rawLine('2026-12-26T08:05:00Z')) });
    linkSync(join(stateDir, 'usage', RESEARCH_KEY, '2026-12-27.jsonl'), join(stateDir, 'usage', RESEARCH_KEY, 'a.txt'));
    linkSync(join(stateDir, 'usage', RESEARCH_KEY, '2026-12-26.jsonl'), join(stateDir, 'usage', RESEARCH_KEY, 'b.txt'));
    expect(page(researchOf(stateDir))).toContain('None of the 2 usage day files selected could be read.');
  });

  it('one name that is not a day file up to today: counted, stated, and NOT amber (the page reads day files only)', () => {
    const usage = researchOf(stateWith({ [`${RESEARCH_KEY}/2027-01-30.jsonl`]: day(rawLine('2027-01-30T08:05:00Z')), [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')) }));
    const h = page(usage);
    expect(h).toContain('1 name in that folder is not a day file of today or earlier; this page reads day files only.');
    expect(h).toContain('1 research call record is in the day files read.');
    expect(researchIncomplete(sectionOf(usage))).toBe(false);
  });

  it('two names that are not day files: the plural line, and NOT amber', () => {
    const usage = researchOf(
      stateWith({
        [`${RESEARCH_KEY}/2027-01-30.jsonl`]: day(rawLine('2027-01-30T08:05:00Z')),
        [`${RESEARCH_KEY}/2027-01-31.jsonl`]: day(rawLine('2027-01-31T08:05:00Z')),
        [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')),
      }),
    );
    const h = page(usage);
    expect(h).toContain('2 names in that folder are not day files of today or earlier; this page reads day files only.');
    expect(researchIncomplete(sectionOf(usage))).toBe(false);
  });
});

describe('the allowance: each check has its own test, and a failure is never shown as zero', () => {
  it('the allowance spent BEFORE the usage read: nothing in the usage folder is looked at, the line says not read in full, and the zero sentence is not given', () => {
    const clock = clockAt();
    spend(clock);
    const looked: string[] = [];
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')) });
    const usage = researchOf(stateDir, { sys: hookedSys({ before: (p) => looked.push(p) }), budget: new Budget(DEFAULT_LIMITS, clock.read, 0) });
    expect(looked).toEqual([]);
    const h = page(usage);
    expect(h).toContain('Research calls not read in full: ');
    expect(h).not.toContain(NO_RUN_RECORDED);
    expect(h).not.toMatch(COUNT_SENTENCE);
    expect(researchIncomplete(sectionOf(usage))).toBe(true);
  });

  it('the allowance spent at the look of the usage root (before the research folder is looked at): not read in full', () => {
    const clock = clockAt();
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')) });
    const sys = hookedSys({ before: (p) => p === join(stateDir, 'usage') && spend(clock) });
    const usage = researchOf(stateDir, { sys, budget: new Budget(DEFAULT_LIMITS, clock.read, 0) });
    expect(page(usage)).toContain('Research calls not read in full: ');
    expect(page(usage)).not.toContain(NO_RUN_RECORDED);
  });

  it('PR139-06: the usage folder is ABSENT and the allowance is spent at its look: not read in full, never "No usage day file was read"', () => {
    const clock = clockAt();
    const stateDir = stateWith({});
    const sys = hookedSys({ before: (p) => p === join(stateDir, 'usage') && spend(clock) });
    const usage = researchOf(stateDir, { sys, budget: new Budget(DEFAULT_LIMITS, clock.read, 0) });
    expect(page(usage)).toContain('Research calls not read in full: ');
    expect(page(usage)).not.toContain(NO_DAY_FILE);
    expect(researchIncomplete(sectionOf(usage))).toBe(true);
  });

  it('PR139-06: the usage folder is a plain file and the allowance is spent at its look: not read in full, not "not a plain folder"', () => {
    const clock = clockAt();
    const stateDir = scratch('research-state-file-spent');
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(join(stateDir, USAGE_SUBDIR), 'not a folder\n');
    const sys = hookedSys({ before: (p) => p === join(stateDir, 'usage') && spend(clock) });
    const h = page(researchOf(stateDir, { sys, budget: new Budget(DEFAULT_LIMITS, clock.read, 0) }));
    expect(h).toContain('Research calls not read in full: ');
    expect(h).not.toContain(USAGE_FOLDER_NOT_PLAIN);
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
    const usage = researchOf(stateDir, { sys, budget: new Budget(DEFAULT_LIMITS, clock.read, 0) });
    expect(page(usage)).toContain('Research calls not read in full: ');
    expect(seen.some((p) => p.includes(RESEARCH_KEY))).toBe(false);
  });

  it('the allowance spent DURING the read of the research day file: the text is not judged', () => {
    const clock = clockAt();
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')) });
    const sys = hookedSys({ text: (p, real) => (p.includes(RESEARCH_KEY) ? (spend(clock), real) : real) });
    const usage = researchOf(stateDir, { sys, budget: new Budget(DEFAULT_LIMITS, clock.read, 0) });
    expect(page(usage)).toContain('Research calls not read in full: ');
    expect(page(usage)).not.toContain('research call record is');
  });

  it('the allowance refuses the LISTING of the research folder (the reader words it as the allowance, with no "in full" prefix)', () => {
    // The clock is read once per check. The read is refused at its listing check, the fifth read after the budget starts, so the
    // listing is the refusal (narrow.ts listDir). The line is then the allowance's reason as the reader gives it.
    let reads = 0;
    const clock = (): number => {
      reads += 1;
      return reads >= LISTING_READ ? 1e9 : 0;
    };
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')) });
    const h = page(researchOf(stateDir, { budget: new Budget(DEFAULT_LIMITS, clock, 0) }));
    expect(h).toContain('Research calls not read: the page ran out of its time allowance for this refresh (20 seconds).');
    expect(h).not.toContain('Research calls not read in full');
    expect(h).not.toContain(NO_RUN_RECORDED);
  });

  it('a usage read that is not available (no installation state folder): "Research calls not read", amber', () => {
    const usage = researchOf(null);
    expect(usage.ok).toBe(false);
    expect(page(usage)).toContain('Research calls not read: no installation state folder can be established.');
    expect(researchIncomplete(sectionOf(usage))).toBe(true);
  });

  it('the page did not identify its checkout (no research read): the fixed line, flagged, and the page rule covers it as for Workers', () => {
    expect(page(undefined)).toContain(`<p class="warn">${NOT_IDENTIFIED}</p>`);
    expect(researchIncomplete(sectionOf(undefined))).toBe(false);
  });
});

/** The clock read that refuses the research folder's listing (see the allowance test above). */
const LISTING_READ = 5;

describe('exception safety: a clock that throws in the read and again in the recovery, and a read that throws', () => {
  it('the fixed sentence stands, the thrown text is not shown, and the section renders', () => {
    let calls = 0;
    const clock = (): number => {
      calls += 1;
      if (calls > 1) throw new Error(CANARY_THROWN);
      return 0;
    };
    const stateDir = stateWith({ [`${RESEARCH_KEY}/2026-12-27.jsonl`]: day(rawLine('2026-12-27T08:05:00Z')) });
    const usage = researchOf(stateDir, { budget: new Budget(DEFAULT_LIMITS, clock, 0) });
    const h = page(usage);
    expect(h).toContain(`Research calls not read: ${USAGE_UNREADABLE}.`);
    expect(h).not.toContain(CANARY_THROWN);
    expect(h).toContain(INSTALLATION_SCOPE);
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
    const usage = researchOf(stateDir, { sys });
    const h = page(usage);
    expect(h).toContain('Research calls not read');
    expect(h).not.toContain(CANARY_THROWN);
    expect(h).not.toContain(CANARY_PROMPT);
    expect(h).not.toContain(NO_RUN_RECORDED);
  });
});

describe('every state combination: each state against the sentences it may carry', () => {
  const ABSENT: UsageProject = (researchOf(stateWith({})) as { readonly ok: true; readonly project: UsageProject }).project;
  const read = (over: Partial<UsageProject>): UsageProject => {
    const dayFiles = over.dayFiles ?? 1;
    return { ...ABSENT, state: 'read', dayFiles, ...over, filesRead: over.filesRead ?? dayFiles - (over.unreadFiles ?? 0) };
  };
  const usageWith = (project: UsageProject, research = zeroCalls): ResearchUsage => ({ ok: true, project, research });
  const zeroCalls: ResearchTally = { calls: 0, lastAt: null, lastOk: null };
  const oneCall: ResearchTally = { calls: 1, lastAt: Date.parse('2026-12-27T08:05:00Z'), lastOk: true };
  const threeCalls: ResearchTally = { calls: 3, lastAt: Date.parse('2026-12-27T08:05:00Z'), lastOk: false };
  const STATES: readonly [string, ResearchUsage | undefined, readonly string[], boolean][] = [
    ['not identified', undefined, [NOT_IDENTIFIED], false],
    ['usage not read', { ok: false, reason: 'not read: no installation state folder can be established' }, ['Research calls not read: no installation state folder can be established.'], true],
    ['research folder unread', usageWith(read({ state: 'unread', reason: 'not read in full: the page ran out of its time allowance for this refresh (20 seconds)' })), ['Research calls not read in full: '], true],
    ['research folder absent', usageWith(read({ state: 'absent', dayFiles: 0, filesRead: 0 })), [NO_DAY_FILE], false],
    ['no day file, one name ignored', usageWith(read({ dayFiles: 0, filesRead: 0, ignored: 1 })), [NO_DAY_FILE, 'name in that folder'], false],
    ['every day file unreadable', usageWith(read({ unreadFiles: 1, filesRead: 0 })), ['The one usage day file selected could not be read.'], true],
    ['complete, no record', usageWith(read({})), [NO_RUN_RECORDED, ALWAYS_COUNTS], false],
    ['complete, one record', usageWith(read({}), oneCall), ['1 research call record is in the day files read.', `Latest research call record found started ${STAMP}; it ended without an error.`], false],
    ['complete, three records, last with error', usageWith(read({}), threeCalls), ['3 research call records are in the day files read.', 'it ended with an error.'], false],
    ['partial, no record', usageWith(read({ dayFiles: 2, unreadFiles: 1 }), zeroCalls), [NO_RUN_IN_PART, LOWER_BOUND], true],
    ['partial, a line past the bound only', usageWith(read({ capped: 1 }), oneCall), ['1 research call record found in the day files read.', LOWER_BOUND], true],
    ['partial, three records', usageWith(read({ skipped: 2 }), threeCalls), ['3 research call records found in the day files read.', LOWER_BOUND], true],
    ['complete, one record, one name ignored', usageWith(read({ ignored: 1 }), oneCall), ['1 research call record is in the day files read.', 'name in that folder'], false],
    ['complete, two names ignored', usageWith(read({ ignored: 2 }), oneCall), ['2 names in that folder'], false],
  ];

  it.each(STATES)('%s', (_name, usage, expected, flagged) => {
    const section = sectionOf(usage);
    const h = html(section);
    for (const sentence of expected) expect(h, sentence).toContain(sentence);
    // No contradiction: a zero sentence never sits with a count, and an absent-folder sentence never sits with a zero sentence.
    const zero = h.includes(NO_RUN_RECORDED) || h.includes(NO_RUN_IN_PART);
    const count = COUNT_SENTENCE.test(h);
    expect(zero && count, h).toBe(false);
    expect(h.includes(NO_DAY_FILE) && zero, h).toBe(false);
    // The pill rule: incomplete exactly when a not-read or left-out sentence is present.
    expect(researchIncomplete(section), h).toBe(flagged);
    expect(researchIncomplete(section), h).toBe(FLAG_MARKERS.some((m) => h.includes(m)));
  });
});

describe('the usage folder itself, and the section when the page has none', () => {
  it('the usage folder is a plain file: the calls are not read, and the plain-folder sentence is said (not "No usage day file")', () => {
    const stateDir = scratch('research-state-file');
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(join(stateDir, USAGE_SUBDIR), 'not a folder\n');
    const section = sectionOf(researchOf(stateDir));
    expect(html(section)).toContain(`Research calls not read: ${USAGE_FOLDER_NOT_PLAIN}.`);
    expect(html(section)).not.toContain(NO_DAY_FILE);
    expect(researchIncomplete(section)).toBe(true);
  });

  it('a clock value outside the calendar range (not NaN) is refused by the same boundary: not read, with the plain sentence', () => {
    const usage = researchUsageOf(fixedClock(), stateWith({}), 1e20, new Budget());
    expect(usage.ok).toBe(false);
    expect(page(usage)).toContain(`Research calls not read: ${USAGE_UNREADABLE}.`);
    expect(researchIncomplete(sectionOf(usage))).toBe(true);
  });

  it('the page clock could not be read: "Research calls not read: the page clock could not be read.", amber', () => {
    const usage = researchUsageOf(fixedClock(), stateWith({}), Number.NaN, new Budget());
    expect(usage.ok).toBe(false);
    expect(page(usage)).toContain('Research calls not read: the page clock could not be read.');
    expect(researchIncomplete(sectionOf(usage))).toBe(true);
  });

  it('no research read given (the page did not identify its checkout): the not-identified line, not an unread line', () => {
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
  const absentRead = (): ResearchSection => sectionOf(researchOf(stateWith({})));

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

  it('a research read not read makes the pill amber; the same page with the folder read is not amber for it (positive control)', () => {
    const calm = renderPage(pageView({ research: absentRead() }));
    const unread = renderPage(pageView({ research: { kind: 'unread', sentence: 'Research calls not read: its usage could not be read, so it is not read.' } }));
    expect(pillOf(unread)).not.toBe(pillOf(calm));
    expect(unread).toContain('Research calls not read: its usage could not be read');
  });
});

describe('the gather: the research read is last and changes no other section', () => {
  /** A checkout and an installation with one project that has a usage day file, so the other sections have real figures to read. */
  function installed(): { readonly root: string; readonly inst: Installation } {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: '.projectops/current-state.json' });
    const inst: Installation = makeInstallation([{ projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) }]);
    confirmInstallation(inst);
    const projectDir = join(inst.stateDir, 'usage', PROJECT_KEY);
    mkdirSync(projectDir, { recursive: true });
    writeFileSync(join(projectDir, '2026-12-27.jsonl'), day(rawLine('2026-12-27T08:05:00Z', 'true', 'implementer', PROJECT_KEY)));
    return { root, inst };
  }
  const researchFile = (inst: Installation): string => join(inst.stateDir, 'usage', RESEARCH_KEY, '2026-12-27.jsonl');
  /** The sections the research read must not change, as JSON, from one gather. */
  function othersOf(snap: ReturnType<typeof gatherSnapshot>): string {
    return JSON.stringify({ usage: snap.usage, costs: snap.costs, activity: snap.activity, workers: snap.workers, connectors: snap.connectors });
  }

  it('with an allowance that the research read exhausts, Costs, Activity, Workers, Connectors and usage are identical to a run with no research folder; Research is not read in full (amber)', () => {
    const { root, inst } = installed();
    mkdirSync(join(inst.stateDir, 'usage', RESEARCH_KEY), { recursive: true });
    writeFileSync(researchFile(inst), day(rawLine('2026-12-27T08:05:00Z')));
    const clock = clockAt();
    // The research day file's read spends the allowance. Every other section has already taken its share by then.
    const sys = hookedSys({ text: (p, real) => (p.includes(RESEARCH_KEY) ? (spend(clock), real) : real) });
    const withFolder = gatherSnapshot({ sys, root, source: { installRoot: inst.root, stateDir: inst.stateDir }, clock: clock.read });
    rmSync(join(inst.stateDir, 'usage', RESEARCH_KEY), { recursive: true, force: true });
    const clock2 = clockAt();
    const without = gatherSnapshot({ sys: fixedClock(), root, source: { installRoot: inst.root, stateDir: inst.stateDir }, clock: clock2.read });
    expect(othersOf(withFolder)).toBe(othersOf(without));
    expect(html(withFolder.research)).toContain('Research calls not read in full: ');
    expect(researchIncomplete(withFolder.research)).toBe(true);
    expect(html(without.research)).toContain(NO_DAY_FILE);
    expect(researchIncomplete(without.research)).toBe(false);
  });

  it('a throw in the research read changes no other section, and the Research Centre says the usage could not be read, with no thrown text', () => {
    const { root, inst } = installed();
    mkdirSync(join(inst.stateDir, 'usage', RESEARCH_KEY), { recursive: true });
    writeFileSync(researchFile(inst), day(rawLine('2026-12-27T08:05:00Z')));
    const sys = hookedSys({
      text: (p, real) => {
        if (p.includes(RESEARCH_KEY)) throw new Error(`${CANARY_THROWN} ${CANARY_PROMPT}`);
        return real;
      },
    });
    const withThrow = gatherSnapshot({ sys, root, source: { installRoot: inst.root, stateDir: inst.stateDir } });
    rmSync(join(inst.stateDir, 'usage', RESEARCH_KEY), { recursive: true, force: true });
    const without = gatherSnapshot({ sys: fixedClock(), root, source: { installRoot: inst.root, stateDir: inst.stateDir } });
    expect(othersOf(withThrow)).toBe(othersOf(without));
    const h = html(withThrow.research);
    expect(h).toContain('Research calls not read');
    expect(h).not.toContain(CANARY_THROWN);
    expect(h).not.toContain(CANARY_PROMPT);
  });

  it('the Research Centre counts the research record in the no-project folder, and the Connectors section says no registry file is recorded', async () => {
    const { root, inst } = installed();
    mkdirSync(join(inst.stateDir, 'usage', RESEARCH_KEY), { recursive: true });
    writeFileSync(researchFile(inst), `${rawLine('2026-12-27T08:05:00Z', 'true')}\n`);
    const page = createPage({ sys: fixedClock(), root, source: { installRoot: inst.root, stateDir: inst.stateDir }, refreshMs: 0 });
    const h = await startUiServer({ port: 0, app: page });
    let text: string;
    try {
      text = await (await fetch(h.url, { headers: { Authorization: `Basic ${Buffer.from(`owner:${h.key}`, 'utf8').toString('base64')}` } })).text();
    } finally {
      await h.close();
    }
    const research = text.slice(text.indexOf('<section id="research">'), text.indexOf('</section>', text.indexOf('<section id="research">')));
    expect(research).toContain('1 research call record is in the day files read.');
    expect(research).toContain(`Latest research call record found started ${STAMP}; it ended without an error.`);
    const connectors = text.slice(text.indexOf('<section id="connectors">'), text.indexOf('</section>', text.indexOf('<section id="connectors">')));
    expect(connectors).toContain(NO_REGISTRY_FILE);
    expect(text).toContain('<li class="live"><a href="#research">Research Centre</a></li>');
    expect(text).toContain('<li class="live"><a href="#connectors">Connectors</a></li>');
    expect(text).not.toMatch(/<script/i);
  });
});
