/**
 * "Latest AI work" (UI-3b, repair batch): the usage reader and the tile, on real files and through the real page. One test
 * per reproduction in the Gemini review (F1 to F6, F2 in four cases, F3a with the pill), named for it. The reader reads only
 * the bound project's usage folder and the same-tenant status projects; another tenant's folder is never read. Anything not
 * read in full is said first and every figure is a lower bound. Times are strict UTC instants, and the page's own clock
 * sets "today".
 */
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { nodeSystem, type System } from '../src/system.js';
import { createPage } from '../src/ui/page.js';
import { renderPage, type PageView } from '../src/ui/render.js';
import { Budget, DEFAULT_LIMITS } from '../src/ui/narrow.js';
import { startUiServer } from '../src/ui/server.js';
import {
  USAGE_DAY_FILES,
  USAGE_HONESTY,
  USAGE_LINES_PER_FILE,
  USAGE_PROJECTS,
  usageIncomplete,
  usageSectionOf,
  USAGE_FOLDER_NOT_PLAIN,
  usageTile,
  utcStamp,
  type UsageSection,
  type UsageTarget,
} from '../src/ui/usage.js';
import { projectKeyOf } from '../src/usage/location.js';
import { USAGE_RECORD_SCHEMA, type UsageRole } from '../src/usage/record.js';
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
  scratch,
  seedCard,
  STANDARD_CARDS,
  TENANT,
  type Installation,
} from './support/uiWorld.js';

vi.setConfig({ testTimeout: 60_000 });
afterAll(cleanupScratch);

const OTHER_TENANT = 'agency-business';
const TODAY_MS = Date.parse(NOW);
const KEY = projectKeyOf(TENANT, PROJECT);
const RESEARCH_KEY = projectKeyOf(null, null);

/** One usage line, as the writer writes it. Only the fields the reader reads matter; the rest are the real shape. */
interface Row {
  readonly ts: string;
  readonly key: string;
  readonly role?: UsageRole;
  readonly ok?: boolean;
}
const line = (r: Row): string =>
  JSON.stringify({
    schema: USAGE_RECORD_SCHEMA,
    ts: r.ts,
    projectKey: r.key,
    phaseId: 'p1',
    sessionId: null,
    role: r.role ?? 'implementer',
    workerId: 'w1',
    kind: 'claude-code',
    costClass: 'subscription',
    inputTokens: 10,
    cachedInputTokens: 4,
    outputTokens: 2,
    thinkingTokens: null,
    turns: 1,
    wallMs: 5,
    exit: 0,
    ok: r.ok ?? true,
    round: null,
  });

/** A project's usage folder under the state folder, made if needed. */
function folderOf(stateDir: string, projectId: string, tenant = TENANT): string {
  const dir = join(stateDir, 'usage', projectKeyOf(tenant, projectId));
  mkdirSync(dir, { recursive: true });
  return dir;
}

function writeDay(dir: string, day: string, rows: readonly Row[], raw: readonly string[] = []): void {
  writeFileSync(join(dir, `${day}.jsonl`), `${[...rows.map(line), ...raw].join('\n')}\n`);
}

/** The real System, with every path it is asked about recorded. */
function recording(seen: string[]): System {
  const base = fixedClock();
  const bounded = base.listDirBounded;
  const stat = base.statWithin;
  return {
    ...base,
    readText: (p) => {
      seen.push(p);
      return base.readText(p);
    },
    listDirBounded: (p, max) => {
      seen.push(p);
      return bounded?.(p, max) ?? { kind: 'failed' };
    },
    statWithin: (root, p) => {
      seen.push(p);
      return stat?.(root, p) ?? { kind: 'no', size: 0, links: 0 };
    },
  };
}

function sectionFor(stateDir: string, targets: readonly string[] = [PROJECT], budget = new Budget(), sys: System = fixedClock()): UsageSection {
  return usageSectionOf(
    sys,
    stateDir,
    targets.map((projectId): UsageTarget => ({ projectId, unread: null })),
    TENANT,
    TODAY_MS,
    budget,
  );
}

function onlyProject(section: UsageSection) {
  if (!section.ok) throw new Error(`section not ok: ${section.reason}`);
  const [first] = section.projects;
  if (first === undefined) throw new Error('no project');
  return first;
}

/** The page's view with the usage section given, for the pill and the hero (as uiLook builds it). */
function pageWith(usage: UsageSection): string {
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
    usage,
  };
  return renderPage(view);
}

describe('the last recorded call per role, with the year and the outcome words (R8)', () => {
  it('a complete project shows the newest call per role, with the year, and today (UTC); no Researcher row', () => {
    const stateDir = scratch('usage-state');
    const dir = folderOf(stateDir, PROJECT);
    writeDay(dir, '2026-12-26', [
      { ts: '2026-12-26T22:36:00Z', key: KEY, role: 'reviewer', ok: true },
      { ts: '2026-12-26T09:00:00Z', key: KEY, role: 'implementer', ok: true },
    ]);
    writeDay(dir, '2026-12-27', [
      { ts: '2026-12-27T08:05:00Z', key: KEY, role: 'implementer', ok: false },
      { ts: '2026-12-27T07:00:00Z', key: KEY, role: 'implementer', ok: true },
    ]);
    const p = onlyProject(sectionFor(stateDir));
    expect(p.state).toBe('read');
    expect(p.last.map((r) => r.label)).toEqual(['Builder', 'Reviewer']);
    expect(p.today).toBe(2);
    const html = usageTile(sectionFor(stateDir));
    expect(html).toContain('Builder: last recorded call 27 Dec 2026, 08:05 UTC (ended with an error)');
    expect(html).toContain('Reviewer: last recorded call 26 Dec 2026, 22:36 UTC (ended without an error)');
    expect(html).toContain('Calls recorded today (UTC): 2');
    expect(html).not.toContain('Researcher');
    expect(html).not.toContain('Not read in full');
  });

  it('a project with no usage folder says not recorded for each role, and today (UTC) is 0', () => {
    const html = usageTile(sectionFor(scratch('usage-empty')));
    expect(html).toContain('Builder: not recorded');
    expect(html).toContain('Reviewer: not recorded');
    expect(html).toContain('Calls recorded today (UTC): 0');
  });

  it('a record that does not say whether the call ended with an error is not called either', () => {
    const stateDir = scratch('usage-unknown-ok');
    const withoutOk = { ...(JSON.parse(line({ ts: '2026-12-27T01:00:00Z', key: KEY })) as Record<string, unknown>), ok: undefined };
    writeFileSync(join(folderOf(stateDir, PROJECT), '2026-12-27.jsonl'), `${JSON.stringify(withoutOk)}\n`);
    expect(usageTile(sectionFor(stateDir))).toContain('Builder: last recorded call 27 Dec 2026, 01:00 UTC (outcome not recorded)');
  });
});

describe('F1: research calls have no project, so they are not shown and the tile says so', () => {
  it('F1: a research call recorded with no project is not a Researcher row, and the tile says research calls are not shown here', () => {
    const stateDir = scratch('usage-research');
    const researchDir = join(stateDir, 'usage', RESEARCH_KEY);
    mkdirSync(researchDir, { recursive: true });
    writeDay(researchDir, '2026-12-27', [
      { ts: '2026-12-27T01:00:00Z', key: RESEARCH_KEY, role: 'researcher' },
    ]);
    const html = usageTile(sectionFor(stateDir));
    expect(html).not.toContain('Researcher');
    expect(html).toContain('Research calls are recorded without a project, so they are not shown here.');
    expect(onlyProject(sectionFor(stateDir)).today).toBe(0);
  });
});

describe('F2: "today (UTC)" counts only strict UTC times; any other time is skipped, once, and never today or latest (R2)', () => {
  /** A project folder holding one record with the given time, which the reader must skip. */
  function oneLineAt(ts: string, day = '2026-12-27') {
    const stateDir = scratch('usage-time');
    writeDay(folderOf(stateDir, PROJECT), day, [{ ts, key: KEY }]);
    const p = onlyProject(sectionFor(stateDir));
    return { p, html: usageTile(sectionFor(stateDir)) };
  }

  it('F2 case 1: a time with a +02:00 offset is skipped, not counted today, not shown as the last call', () => {
    const { p, html } = oneLineAt('2026-12-27T00:30:00+02:00');
    expect(p.skipped).toBe(1);
    expect(p.today).toBe(0);
    expect(p.last.every((r) => r.at === null)).toBe(true);
    expect(html).toContain('Calls recorded today (UTC): at least 0');
  });

  it('F2 case 2: a late-evening -02:00 time in the day file before is skipped, not counted for the day it falls in', () => {
    const { p, html } = oneLineAt('2026-12-26T23:30:00-02:00', '2026-12-26');
    expect(p.skipped).toBe(1);
    expect(p.last.every((r) => r.at === null)).toBe(true);
    expect(html).toContain('line(s) skipped');
  });

  it('F2 case 3: a malformed time that starts with a date is skipped, not counted today', () => {
    const { p } = oneLineAt('2026-12-27-bogus');
    expect(p.skipped).toBe(1);
    expect(p.today).toBe(0);
  });

  it('F2 case 4: a time with no zone is skipped, not read in local time and labelled UTC', () => {
    const { p, html } = oneLineAt('2026-12-27T08:00:00');
    expect(p.skipped).toBe(1);
    expect(p.last.every((r) => r.at === null)).toBe(true);
    expect(html).not.toContain('27 Dec 2026, 08:00 UTC');
  });
});

describe('F3a: anything not read in full is said first, every figure is a lower bound, and the pill is amber (R3)', () => {
  it('F3a: an oversized day file is said first; roles say none found in what was read; today is at least 0; never a bare not recorded', () => {
    const stateDir = scratch('usage-big');
    writeFileSync(join(folderOf(stateDir, PROJECT), '2026-12-27.jsonl'), 'x'.repeat(1024 * 1024 + 1));
    const p = onlyProject(sectionFor(stateDir));
    expect(p.unreadFiles).toBe(1);
    const html = usageTile(sectionFor(stateDir));
    expect(html.indexOf('Not read in full, so every figure is a lower bound.')).toBeLessThan(html.indexOf('Builder:'));
    expect(html).toContain('Builder: none found in what was read');
    expect(html).toContain('Calls recorded today (UTC): at least 0');
    expect(html).toContain('1 record file(s) could not be read in full');
    expect(html).not.toContain('Builder: not recorded');
  });

  it('F3a: a day file over the line bound says lines are past the bound, not that they could not be read', () => {
    const stateDir = scratch('usage-lines');
    writeFileSync(join(folderOf(stateDir, PROJECT), '2026-12-27.jsonl'), 'x\n'.repeat(USAGE_LINES_PER_FILE + 1));
    const p = onlyProject(sectionFor(stateDir));
    expect(p.capped).toBe(1);
    const html = usageTile(sectionFor(stateDir));
    expect(html).toContain(`1 line(s) past the ${USAGE_LINES_PER_FILE}-line bound, not read`);
    expect(html).not.toContain('could not be read and were skipped');
  });

  it('F3a: the pill is amber, not green, and the hero does not say nothing needs you, when usage is not read in full', () => {
    const stateDir = scratch('usage-pill');
    expect(pageWith(sectionFor(stateDir))).toContain('Emergency stop is off');
    expect(pageWith(sectionFor(stateDir))).toContain('Nothing needs you.');
    writeFileSync(join(folderOf(stateDir, PROJECT), '2026-12-27.jsonl'), 'x'.repeat(1024 * 1024 + 1));
    const amber = pageWith(sectionFor(stateDir));
    expect(amber).toContain('Not everything could be read');
    expect(amber).not.toContain('Emergency stop is off');
    expect(amber).not.toContain('Nothing needs you.');
    expect(usageIncomplete(sectionFor(stateDir))).toBe(true);
  });
});

describe('F3b: a spent allowance before the tile is read is "not read", never "not recorded" (R4)', () => {
  /** A budget whose byte allowance is already spent before the tile is read. */
  const spentBudget = (): Budget => {
    const b = new Budget();
    b.admitRead(DEFAULT_LIMITS.readBytes + 1);
    return b;
  };

  it('F3b: a spent allowance and no usage folder: the project is not read in full, and no absent claim is made', () => {
    const p = onlyProject(sectionFor(scratch('usage-spent'), [PROJECT], spentBudget()));
    expect(p.state).toBe('unread');
    expect(p.reason).toContain('not read in full');
    const html = usageTile(sectionFor(scratch('usage-spent-2'), [PROJECT], spentBudget()));
    expect(html).toContain('not read (not read in full:');
    expect(html).not.toContain('not recorded');
  });
});

describe('F4: only real calendar days up to today are day files; other names are counted as ignored (R5)', () => {
  it('F4: future and invalid day-named files cannot displace today\'s file; they are counted and the sentence says newest 7 day files', () => {
    const stateDir = scratch('usage-future');
    const dir = folderOf(stateDir, PROJECT);
    writeDay(dir, '2026-12-27', [{ ts: '2026-12-27T01:00:00Z', key: KEY }]);
    for (let d = 1; d <= 7; d += 1) writeFileSync(join(dir, `2099-01-0${d}.jsonl`), '');
    writeFileSync(join(dir, '9999-99-91.jsonl'), '');
    const p = onlyProject(sectionFor(stateDir));
    expect(p.today).toBe(1);
    expect(p.ignored).toBe(8);
    const html = usageTile(sectionFor(stateDir));
    expect(html).toContain('8 file(s) ignored: not a day file up to today');
    expect(html).toContain('Only the newest 7 day files of each project are looked at; anything that could not be read is listed above.');
    expect(USAGE_HONESTY).toContain('Only the newest 7 day files of each project are looked at; anything that could not be read is listed above.');
    expect(USAGE_DAY_FILES).toBe(7);
  });
});

describe('F5: "today" comes from the page\'s own clock, through the real page (R6)', () => {
  it('F5: the real page counts today from its own clock, not from the stopwatch, which is set years away here', async () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: '.projectops/current-state.json' });
    for (const spec of STANDARD_CARDS) seedCard(root, spec);
    commitInbox(root);
    const inst: Installation = makeInstallation([{ projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) }]);
    confirmInstallation(inst);
    writeDay(folderOf(inst.stateDir, PROJECT), '2026-12-27', [{ ts: '2026-12-27T01:00:00Z', key: KEY }]);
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
      expect(html).toContain('Calls recorded today (UTC): 1');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('F6: duplicates are read once, projects left out are said, and unregistered names do not displace registered ones (R7)', () => {
  it('F6: eight distinct targets read six and say two were left out; duplicates are not read twice', () => {
    const eight = Array.from({ length: 8 }, (_, i) => `p${i}`);
    const section = sectionFor(scratch('usage-cap'), eight);
    expect(section.ok && section.projects.length).toBe(USAGE_PROJECTS);
    expect(section.ok && section.omittedProjects).toBe(2);
    expect(usageTile(section)).toContain('2 project(s) past the limit of 6 were left out');
    const dup = sectionFor(scratch('usage-dup'), ['mate', 'mate', 'mate', 'mate', 'mate', 'mate2']);
    expect(dup.ok && dup.projects.map((p) => p.projectId)).toEqual(['mate', 'mate2']);
    expect(dup.ok && dup.omittedProjects).toBe(0);
  });

  it('F6: six unregistered names ahead of a registered same-tenant project do not push it out', () => {
    const targets: UsageTarget[] = [
      ...Array.from({ length: 6 }, (_, i) => ({ projectId: `ghost${i}`, unread: 'no project of that name is registered for this tenant' })),
      { projectId: 'mate', unread: null },
    ];
    const section = usageSectionOf(fixedClock(), scratch('usage-ghosts'), targets, TENANT, TODAY_MS, new Budget());
    if (!section.ok) throw new Error('not ok');
    expect(section.projects.some((p) => p.projectId === 'mate' && p.state !== 'unread')).toBe(true);
    expect(section.omittedProjects).toBe(1);
  });
});

describe('unreadable files and bad lines are counted, never taken for an empty list', () => {
  it('a bad line, a line of another schema, and a day file that cannot be read are each counted', () => {
    const stateDir = scratch('usage-bad');
    const dir = folderOf(stateDir, PROJECT);
    writeDay(dir, '2026-12-27', [{ ts: '2026-12-27T01:00:00Z', key: KEY }], ['not json at all', JSON.stringify({ schema: 'other/9', ts: 'x' })]);
    mkdirSync(join(dir, '2026-12-26.jsonl'));
    const p = onlyProject(sectionFor(stateDir));
    expect(p.state).toBe('read');
    expect(p.skipped).toBe(2);
    expect(p.unreadFiles).toBe(1);
    expect(p.today).toBe(1);
    const html = usageTile(sectionFor(stateDir));
    expect(html).toContain('2 line(s) skipped: not a usage record, or no UTC time');
    expect(html).toContain('1 record file(s) could not be read in full');
  });

  it('a record that names another project in this folder is left out and counted apart', () => {
    const stateDir = scratch('usage-left-out');
    writeDay(folderOf(stateDir, PROJECT), '2026-12-27', [
      { ts: '2026-12-27T01:00:00Z', key: KEY },
      { ts: '2026-12-27T02:00:00Z', key: projectKeyOf(TENANT, 'someone-else') },
    ]);
    const p = onlyProject(sectionFor(stateDir));
    expect(p.leftOut).toBe(1);
    expect(p.today).toBe(1);
    expect(usageTile(sectionFor(stateDir))).toContain('1 line(s) left out: they name no project of this name');
  });

  it('a usage folder that is a junction is not read, and the tile says so', () => {
    const stateDir = scratch('usage-junction');
    const real = scratch('usage-junction-target');
    writeDay(real, '2026-12-27', [{ ts: '2026-12-27T01:00:00Z', key: KEY }]);
    mkdirSync(join(stateDir, 'usage'), { recursive: true });
    symlinkSync(real, join(stateDir, 'usage', KEY), 'junction');
    const p = onlyProject(sectionFor(stateDir));
    expect(p.state).toBe('unread');
    // The look cannot say which of a link, a junction or a file it is, so the page says only that it could not confirm a plain folder.
    expect(usageTile(sectionFor(stateDir))).toContain(`not read (${USAGE_FOLDER_NOT_PLAIN})`);
    expect(usageTile(sectionFor(stateDir))).not.toContain('is a link, a junction or not a folder, so');
  });

  it('the look of the usage folder throws: the sentence says it could not be confirmed as a plain folder, and never the exception (PR137-07)', () => {
    const stateDir = scratch('usage-root-look-throws');
    mkdirSync(join(stateDir, 'usage'), { recursive: true });
    const base = fixedClock();
    const sys: System = {
      ...base,
      statWithin: (root, p) => {
        if (p.endsWith('usage')) throw new Error('CANARY-LOOK-usage-root');
        return base.statWithin?.(root, p) ?? { kind: 'no', size: 0, links: 0 };
      },
    };
    const s = sectionFor(stateDir, [PROJECT], new Budget(), sys);
    const p = onlyProject(s);
    expect(p.state).toBe('unread');
    expect(p.reason).toBe(USAGE_FOLDER_NOT_PLAIN);
    expect(usageTile(s)).toContain(`not read (${USAGE_FOLDER_NOT_PLAIN})`);
    expect(usageTile(s)).not.toContain('is a link, a junction or not a folder, so');
    expect(usageTile(s)).not.toContain('CANARY-LOOK-usage-root');
  });

  it('the look of one project folder throws: the same sentence for that project, read through the narrowed System (PR137-07)', () => {
    const stateDir = scratch('usage-project-look-throws');
    mkdirSync(join(stateDir, 'usage', KEY), { recursive: true });
    const base = fixedClock();
    const sys: System = {
      ...base,
      statWithin: (root, p) => {
        if (p.endsWith(KEY)) throw new Error('CANARY-LOOK-project-folder');
        return base.statWithin?.(root, p) ?? { kind: 'no', size: 0, links: 0 };
      },
    };
    const s = sectionFor(stateDir, [PROJECT], new Budget(), sys);
    const p = onlyProject(s);
    expect(p.state).toBe('unread');
    expect(p.reason).toBe(USAGE_FOLDER_NOT_PLAIN);
    expect(usageTile(s)).toContain(`not read (${USAGE_FOLDER_NOT_PLAIN})`);
    expect(usageTile(s)).not.toContain('CANARY-LOOK-project-folder');
  });
});

describe('the bounds hold', () => {
  it('only the newest seven day files are read: an older record outside them is not shown', () => {
    const stateDir = scratch('usage-days');
    const dir = folderOf(stateDir, PROJECT);
    writeDay(dir, '2026-12-19', [{ ts: '2026-12-19T01:00:00Z', key: KEY, role: 'reviewer' }]);
    for (let d = 20; d <= 27; d += 1) writeDay(dir, `2026-12-${String(d).padStart(2, '0')}`, [{ ts: `2026-12-${d}T01:00:00Z`, key: KEY }]);
    const p = onlyProject(sectionFor(stateDir));
    expect(p.last.find((r) => r.label === 'Reviewer')?.at).toBeNull();
    expect(p.last.find((r) => r.label === 'Builder')?.at).toBe(Date.parse('2026-12-27T01:00:00Z'));
  });

  it('a spent allowance on a read makes the project unread, never partial', () => {
    const stateDir = scratch('usage-allowance');
    writeDay(folderOf(stateDir, PROJECT), '2026-12-27', [{ ts: '2026-12-27T01:00:00Z', key: KEY }]);
    const p = onlyProject(sectionFor(stateDir, [PROJECT], new Budget({ ...DEFAULT_LIMITS, readBytes: 10 })));
    expect(p.state).toBe('unread');
    expect(p.reason).toContain('not read in full');
    expect(usageTile(sectionFor(stateDir, [PROJECT], new Budget({ ...DEFAULT_LIMITS, readBytes: 10 })))).toContain('not read (not read in full');
  });
});

describe('the words on the tile', () => {
  it('says what the figures are not: the last recorded call, not whether anything works now; ProjectOS calls only; start times', () => {
    const html = usageTile(sectionFor(scratch('usage-words')));
    expect(html).toContain(USAGE_HONESTY);
    expect(html).toContain('This shows the last recorded call, not whether anything is working now.');
    expect(html).toContain('Only calls made through ProjectOS are recorded.');
    expect(html).toContain('Times are when a call started.');
    expect(html).not.toMatch(/\$|cost|token/i);
  });

  it('a section the page could not gather says why, and names no project', () => {
    expect(usageTile({ ok: false, reason: 'not read: no installation state folder can be established' })).toContain('not read: no installation state folder can be established');
    expect(usageTile(undefined)).toContain('not read: this page could not identify its checkout');
  });
});

describe('UTC time formatting (R8)', () => {
  it('formats the start time as day, short month, year, and hours and minutes in UTC', () => {
    expect(utcStamp(Date.parse('2026-12-26T22:36:00Z'))).toBe('26 Dec 2026, 22:36 UTC');
    expect(utcStamp(Date.parse('2026-01-05T09:05:00Z'))).toBe('5 Jan 2026, 09:05 UTC');
  });

  it('shows the year of an older record, so it is not mistaken for this year', () => {
    expect(utcStamp(Date.parse('2025-12-26T22:36:00Z'))).toBe('26 Dec 2025, 22:36 UTC');
  });
});

describe('the other tenant, through the real page', () => {
  it('a status project of another tenant is never read, and the same-tenant one is', async () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: '.projectops/current-state.json' });
    for (const spec of STANDARD_CARDS) seedCard(root, spec);
    commitInbox(root);
    const elsewhere = scratch('elsewhere-root');
    const mate = scratch('mate-root');
    const inst: Installation = makeInstallation([
      { projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) },
      { projectId: 'mate', tenant: TENANT, repository: 'github.com/universalbizcomply/mate', governedRoot: canonicalPath(mate) },
      { projectId: 'secret', tenant: OTHER_TENANT, repository: 'github.com/universalbizcomply/secret', governedRoot: canonicalPath(elsewhere) },
    ]);
    confirmInstallation(inst);
    writeDay(folderOf(inst.stateDir, PROJECT), '2026-12-27', [{ ts: '2026-12-27T08:05:00Z', key: KEY, ok: false }]);
    writeDay(folderOf(inst.stateDir, 'mate'), '2026-12-27', [{ ts: '2026-12-27T09:10:00Z', key: projectKeyOf(TENANT, 'mate'), role: 'reviewer' }]);
    writeDay(folderOf(inst.stateDir, 'secret', OTHER_TENANT), '2026-12-27', [{ ts: '2026-12-27T10:00:00Z', key: projectKeyOf(OTHER_TENANT, 'secret') }]);

    const seen: string[] = [];
    const page = createPage({
      sys: recording(seen),
      root,
      source: { installRoot: inst.root, stateDir: inst.stateDir },
      statusFor: ['mate', 'secret'],
      refreshMs: 0,
    });
    const h = await startUiServer({ port: 0, app: page });
    let html: string;
    try {
      html = await (await fetch(h.url, { headers: { Authorization: `Basic ${Buffer.from(`owner:${h.key}`, 'utf8').toString('base64')}` } })).text();
    } finally {
      await h.close();
    }
    expect(html).toContain('Latest AI work');
    expect(html).toContain('<b>mate</b><br>');
    expect(html).toContain('Reviewer: last recorded call 27 Dec 2026, 09:10 UTC (ended without an error)');
    expect(html).toContain('Builder: last recorded call 27 Dec 2026, 08:05 UTC (ended with an error)');
    expect(html).not.toContain('secret');
    expect(seen.some((p) => p.includes(OTHER_TENANT) || p.includes(projectKeyOf(OTHER_TENANT, 'secret')))).toBe(false);
  });
});

describe('the usage folder sentence, as written (FU1-G1)', () => {
  it('says only that a plain folder could not be confirmed', () => {
    expect(USAGE_FOLDER_NOT_PLAIN).toBe('the usage folder could not be confirmed as a plain folder (it may be a link, a junction or not a folder), so it is not read');
  });
});
