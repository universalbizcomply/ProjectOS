/**
 * "Latest AI work" (UI-3b): the usage reader and the tile, on real files and through the real page. The reader reads only
 * the bound project's usage folder and the same-tenant status projects; another tenant's folder is never listed or read.
 * Unreadable files and bad lines are counted, never taken for an empty list. The bounds hold. Times are UTC.
 */
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { nodeSystem, type System } from '../src/system.js';
import { createPage } from '../src/ui/page.js';
import { Budget, DEFAULT_LIMITS } from '../src/ui/narrow.js';
import { startUiServer } from '../src/ui/server.js';
import { USAGE_DAY_FILES, USAGE_HONESTY, USAGE_PROJECTS, usageSectionOf, usageTile, utcStamp, type UsageSection } from '../src/ui/usage.js';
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

const KEY = projectKeyOf(TENANT, PROJECT);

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
  return usageSectionOf(sys, stateDir, targets.map((projectId) => ({ projectId, unread: null })), TENANT, TODAY_MS, budget);
}

function onlyProject(section: UsageSection) {
  if (!section.ok) throw new Error(`section not ok: ${section.reason}`);
  const [first] = section.projects;
  if (first === undefined) throw new Error('no project');
  return first;
}

describe('the last recorded call per role, and the calls recorded today', () => {
  it('shows each role\'s newest call in UTC with its outcome, and today\'s count', () => {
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
    expect(p.last.map((r) => [r.label, r.at, r.ok])).toEqual([
      ['Builder', '2026-12-27T08:05:00Z', false],
      ['Reviewer', '2026-12-26T22:36:00Z', true],
      ['Researcher', null, null],
    ]);
    expect(p.today).toBe(2);
    const html = usageTile(sectionFor(stateDir));
    expect(html).toContain('Builder: last recorded call 27 Dec, 08:05 UTC (failed)');
    expect(html).toContain('Reviewer: last recorded call 26 Dec, 22:36 UTC (succeeded)');
    expect(html).toContain('Researcher: not recorded');
    expect(html).toContain('Calls recorded today: 2');
  });

  it('a project with no usage folder says not recorded for every role, and nothing is claimed for today', () => {
    const stateDir = scratch('usage-empty');
    const html = usageTile(sectionFor(stateDir));
    expect(html).toContain('Builder: not recorded');
    expect(html).toContain('Reviewer: not recorded');
    expect(html).toContain('Researcher: not recorded');
    expect(html).toContain('Calls recorded today: 0');
  });

  it('a call whose record does not say whether it succeeded is not called successful', () => {
    const stateDir = scratch('usage-unknown-ok');
    const withoutOk = { ...(JSON.parse(line({ ts: '2026-12-27T01:00:00Z', key: KEY })) as Record<string, unknown>), ok: undefined };
    writeFileSync(join(folderOf(stateDir, PROJECT), '2026-12-27.jsonl'), `${JSON.stringify(withoutOk)}\n`);
    expect(usageTile(sectionFor(stateDir))).toContain('Builder: last recorded call 27 Dec, 01:00 UTC (outcome not recorded)');
  });
});

describe('same tenant only: another tenant\'s folder is never listed or read, even when it is present', () => {
  it('the reader touches the bound project\'s folder and nothing of another tenant', () => {
    const stateDir = scratch('usage-scope');
    writeDay(folderOf(stateDir, PROJECT), '2026-12-27', [{ ts: '2026-12-27T01:00:00Z', key: KEY }]);
    writeDay(folderOf(stateDir, 'secret', OTHER_TENANT), '2026-12-27', [{ ts: '2026-12-27T02:00:00Z', key: projectKeyOf(OTHER_TENANT, 'secret') }]);
    const seen: string[] = [];
    const section = sectionFor(stateDir, [PROJECT], new Budget(), recording(seen));
    expect(onlyProject(section).today).toBe(1);
    expect(seen.some((p) => p.includes(OTHER_TENANT))).toBe(false);
    expect(seen.some((p) => p.includes(KEY))).toBe(true);
  });

  it('through the real page: a status project of another tenant is never read, and the same-tenant one is', async () => {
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
    expect(html).toContain('Reviewer: last recorded call 27 Dec, 09:10 UTC (succeeded)');
    expect(html).toContain('Builder: last recorded call 27 Dec, 08:05 UTC (failed)');
    expect(html).not.toContain('secret');
    expect(seen.some((p) => p.includes(OTHER_TENANT) || p.includes(projectKeyOf(OTHER_TENANT, 'secret')))).toBe(false);
  });

  it('a target that is not registered is named as not read, and its folder is not opened', () => {
    const stateDir = scratch('usage-unregistered');
    const section = usageSectionOf(fixedClock(), stateDir, [{ projectId: PROJECT, unread: null }, { projectId: 'ghost', unread: 'no project of that name is registered for this tenant' }], TENANT, TODAY_MS, new Budget());
    expect(usageTile(section)).toContain('<b>ghost</b>: not read (no project of that name is registered for this tenant)');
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
    expect(html).toContain('2 line(s) could not be read and were skipped');
    expect(html).toContain('1 record file(s) could not be read');
  });

  it('a day file over the one-megabyte limit is counted as unreadable, not read', () => {
    const stateDir = scratch('usage-big');
    const dir = folderOf(stateDir, PROJECT);
    writeFileSync(join(dir, '2026-12-27.jsonl'), 'x'.repeat(1024 * 1024 + 1));
    const p = onlyProject(sectionFor(stateDir));
    expect(p.unreadFiles).toBe(1);
    expect(p.today).toBe(0);
  });

  it('a record that names another project in this folder is left out and counted', () => {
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
    expect(usageTile(sectionFor(stateDir))).toContain('not read (its usage folder is a link, a junction or not a folder, so it is not read)');
  });
});

describe('the bounds hold', () => {
  it('only the newest seven day files are read: an older record outside them is not shown', () => {
    const stateDir = scratch('usage-days');
    const dir = folderOf(stateDir, PROJECT);
    writeDay(dir, '2026-12-19', [{ ts: '2026-12-19T01:00:00Z', key: KEY, role: 'researcher' }]);
    for (let d = 20; d <= 27; d += 1) writeDay(dir, `2026-12-${String(d).padStart(2, '0')}`, [{ ts: `2026-12-${d}T01:00:00Z`, key: KEY }]);
    expect(USAGE_DAY_FILES).toBe(7);
    const p = onlyProject(sectionFor(stateDir));
    expect(p.last.find((r) => r.label === 'Researcher')?.at).toBeNull();
    expect(p.last.find((r) => r.label === 'Builder')?.at).toBe('2026-12-27T01:00:00Z');
  });

  it('at most six projects are read, whatever the targets', () => {
    const stateDir = scratch('usage-projects');
    const many = Array.from({ length: 9 }, (_, i) => `p${i}`);
    const section = sectionFor(stateDir, many);
    expect(section.ok && section.projects.length).toBe(USAGE_PROJECTS);
  });

  it('the page\'s read allowance is shared: a spent allowance makes the project unread, never partial', () => {
    const stateDir = scratch('usage-allowance');
    writeDay(folderOf(stateDir, PROJECT), '2026-12-27', [{ ts: '2026-12-27T01:00:00Z', key: KEY }]);
    const budget = new Budget({ ...DEFAULT_LIMITS, readBytes: 10 });
    const p = onlyProject(sectionFor(stateDir, [PROJECT], budget));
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

describe('UTC time formatting', () => {
  it('formats the start time as day, short month, hours and minutes in UTC', () => {
    expect(utcStamp('2026-12-26T22:36:00Z')).toBe('26 Dec, 22:36 UTC');
    expect(utcStamp('2026-01-05T09:05:00Z')).toBe('5 Jan, 09:05 UTC');
  });

  it('converts a record written with a local offset to UTC', () => {
    expect(utcStamp('2026-12-27T00:30:00+02:00')).toBe('26 Dec, 22:30 UTC');
  });
});
