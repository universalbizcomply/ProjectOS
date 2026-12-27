/**
 * Containment and large stores, through the page: a junction or a hard link where the inbox, the approvals, a registered
 * project or the stop folder should be; an oversized state file that is never read; a large approvals folder and a git
 * allowance that runs out. And the status rules of `projectStatusOf`, judged from real files. Every page is built by the
 * real composer and checked as HTML; nothing is stubbed except the clock, and the reads are the real ones.
 */
import { existsSync, linkSync, mkdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { engagePlatformStop, PLATFORM_STOP_FILENAME } from '../src/loop/platformStop.js';
import { nodeSystem, type System } from '../src/system.js';
import { createPage, type PageOptions } from '../src/ui/page.js';
import { DEFAULT_LIMITS, uiSystem } from '../src/ui/narrow.js';
import { projectStatusOf } from '../src/ui/snapshot.js';
import { startUiServer } from '../src/ui/server.js';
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

// The real git and the real file system run here: allow for a shared, loaded machine (the repo's own real-process tests use 60 s too).
vi.setConfig({ testTimeout: 60_000 });

afterAll(cleanupScratch);

const STATE = '.projectops/current-state.json';

/** A governed checkout: the standard cards committed, a current state, and an installation confirmed by an owner receipt. */
function governed(opts: { commit?: boolean } = {}): { root: string; inst: Installation } {
  const root = makeProjectCheckout(PROJECT, { currentStatePath: STATE });
  writeFileSync(join(root, STATE), `${JSON.stringify({ projectId: PROJECT, currentStatus: 'IN EXECUTION', activePhase: 'p1', lastUpdated: NOW }, null, 2)}\n`);
  for (const spec of STANDARD_CARDS) seedCard(root, spec);
  if (opts.commit !== false) commitInbox(root);
  const inst = makeInstallation([{ projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) }]);
  confirmInstallation(inst);
  return { root, inst };
}

/** The page's HTML, through the real composer and a real server, fetched once. */
async function pageHtml(root: string, inst: Installation, sys: System = fixedClock(), extra: Partial<PageOptions> = {}): Promise<string> {
  const page = createPage({ sys, root, source: { installRoot: inst.root, stateDir: inst.stateDir }, refreshMs: 0, ...extra });
  const h = await startUiServer({ port: 0, html: () => page.html() });
  try {
    return await (await fetch(h.url)).text();
  } finally {
    await h.close();
  }
}

/** Replace a folder by a junction to a copy that holds the same content, moved out of the way. */
function junctionOver(path: string): string {
  const moved = scratch('moved');
  const target = join(moved, 'target');
  renameSync(path, target);
  symlinkSync(target, path, 'junction');
  return target;
}

describe('the inbox folder: a junction is unavailable, with or without committed history', () => {
  it('committed history: the junctioned inbox is refused, and none of its cards is shown', async () => {
    const { root, inst } = governed();
    junctionOver(join(root, '.projectops', 'inbox'));
    const html = await pageHtml(root, inst);
    expect(html).toContain('THE INBOX IS UNAVAILABLE.');
    expect(html).not.toContain('Pay the supplier invoice');
  });

  it('no committed history: the junctioned inbox is refused the same way', async () => {
    const { root, inst } = governed({ commit: false });
    junctionOver(join(root, '.projectops', 'inbox'));
    const html = await pageHtml(root, inst);
    expect(html).toContain('THE INBOX IS UNAVAILABLE.');
    expect(html).not.toContain('Pay the supplier invoice');
  });
});

describe('the approvals folder: a junction is reported as unreadable, never as an empty list', () => {
  it('the project card names the approvals folder as not read, and shows no "nothing waits" claim', async () => {
    const { root, inst } = governed();
    const elsewhere = scratch('approvals-target');
    writeFileSync(join(elsewhere, 'a.json'), JSON.stringify({ id: 'a', state: 'pending', gated: true, prohibited: false, action: 'pay' }));
    mkdirSync(join(root, '.projectops'), { recursive: true });
    symlinkSync(elsewhere, join(root, '.projectops', 'approvals'), 'junction');
    const html = await pageHtml(root, inst);
    expect(html).toContain('the approvals folder could not be read');
    expect(html).not.toContain('Waiting for your approval');
  });
});

describe('a registered project folder that is a junction is not read', () => {
  it('its own-projects entry says it is a link and shows no git head', async () => {
    const { root } = governed();
    const real = makeProjectCheckout('other', 'none');
    const link = join(scratch('links'), 'other-link');
    symlinkSync(real, link, 'junction');
    const inst = makeInstallation([
      { projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) },
      // The registry requires the canonical forward-slash form; the link itself is what is registered.
      { projectId: 'other', tenant: TENANT, repository: 'github.com/universalbizcomply/other', governedRoot: link.split('\\').join('/') },
    ]);
    confirmInstallation(inst);
    const html = await pageHtml(root, inst);
    expect(html).toContain('the folder is a link, a junction or not a folder, so it is not read');
  });
});

describe('the stop folder and the stop record: anything that is not a plain file is UNKNOWN, treated as stopped', () => {
  it('a junctioned state folder shows the stop as unknown', async () => {
    const { root, inst } = governed();
    junctionOver(inst.stateDir);
    const html = await pageHtml(root, inst);
    expect(html).toContain('EMERGENCY STOP STATE UNKNOWN.');
    expect(html).toContain('the installation state folder is a link or a junction, so the owner receipt is not read');
  });

  it('a stop record that is a symbolic link is UNKNOWN even though it reads: a link is never followed', async () => {
    const { root, inst } = governed();
    engagePlatformStop(nodeSystem, inst.stateDir, { reason: 'through a link', engagedBy: 'tester' }, () => 'STOP-20261227T100000Z-0123456789ab');
    const record = join(inst.stateDir, PLATFORM_STOP_FILENAME);
    const elsewhere = join(scratch('stop-target'), 'record.json');
    renameSync(record, elsewhere);
    symlinkSync(elsewhere, record, 'file');
    const html = await pageHtml(root, inst);
    expect(html).toContain('EMERGENCY STOP STATE UNKNOWN.');
    expect(html).not.toContain("THE OWNER'S EMERGENCY STOP IS ENGAGED.");
    expect(html).toContain('it is a link, a junction or not a regular file');
  });

  it('a hard-linked stop record shows the stop as unknown, never as inactive', async () => {
    const { root, inst } = governed();
    const engaged = engagePlatformStop(nodeSystem, inst.stateDir, { reason: 'linked', engagedBy: 'tester' }, () => 'STOP-20261227T100000Z-0123456789ab');
    expect(engaged.kind).not.toBe('FAILED');
    const record = join(inst.stateDir, PLATFORM_STOP_FILENAME);
    linkSync(record, join(scratch('second-name'), 'second.json'));
    const html = await pageHtml(root, inst);
    expect(html).toContain('EMERGENCY STOP STATE UNKNOWN.');
  });
});

describe('an oversized state file is never read', () => {
  it('the read is not attempted on the underlying System, and the status says the file is too large', async () => {
    const { root, inst } = governed();
    writeFileSync(join(root, STATE), `{"projectId":"${PROJECT}","padding":"${'x'.repeat(2 * 1024 * 1024)}"}`);
    const reads: string[] = [];
    const spied: System = { ...fixedClock(), readText: (p: string) => (reads.push(p), nodeSystem.readText(p)) };
    const html = await pageHtml(root, inst, spied);
    expect(reads.some((p) => p.endsWith('current-state.json'))).toBe(false);
    expect(html).toContain('larger than this page reads');
  });
});

describe('large stores and spent allowances: bounded, and named as such', () => {
  it('a git allowance that runs out refuses the inbox as incomplete, and no card is shown as if whole', async () => {
    const { root, inst } = governed();
    const html = await pageHtml(root, inst, fixedClock(), { limits: { ...DEFAULT_LIMITS, gitProcesses: 1 } });
    expect(html).toMatch(/allowance of 1 git reads/);
    expect(html).not.toContain('Pay the supplier invoice');
  });
});

describe('projectStatusOf: the configured state file only, with the vocabulary the page shows', () => {
  it('the configured file is the status source; another file with a different status is ignored', () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: STATE });
    writeFileSync(join(root, STATE), JSON.stringify({ projectId: PROJECT, currentStatus: 'IN EXECUTION', activePhase: 'p1', lastUpdated: NOW }));
    writeFileSync(join(root, '.projectops', 'stale.json'), JSON.stringify({ projectId: PROJECT, currentStatus: 'COMPLETE', lastUpdated: '2027-01-01T00:00:00Z' }));
    const s = projectStatusOf(uiSystem(nodeSystem, [root]), root, PROJECT);
    expect(s.rawStatus).toBe('IN EXECUTION');
    expect(s.status).toBe('in-flight');
    expect(s.since).toBe(NOW);
  });

  it('an invalid lastUpdated gives no "since" (null), never an invented date', () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: STATE });
    writeFileSync(join(root, STATE), JSON.stringify({ projectId: PROJECT, currentStatus: 'IN EXECUTION', activePhase: 'p1', lastUpdated: 'not a time' }));
    const s = projectStatusOf(uiSystem(nodeSystem, [root]), root, PROJECT);
    expect(s.since).toBeNull();
  });

  it('no declared state file is said to be not recorded, with no status invented', () => {
    const root = makeProjectCheckout(PROJECT, 'none');
    const s = projectStatusOf(uiSystem(nodeSystem, [root]), root, PROJECT);
    expect(s.status).toBe('unknown');
    expect(s.note).toMatch(/declares no current-state file/);
  });

  it('a gated pending approval is waiting for the owner; an ungated one is pending but not waiting', () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: STATE });
    writeFileSync(join(root, STATE), JSON.stringify({ projectId: PROJECT, currentStatus: 'IN EXECUTION', activePhase: 'p1', lastUpdated: NOW }));
    const dir = join(root, '.projectops', 'approvals');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'gated.json'), JSON.stringify({ id: 'g1', state: 'pending', gated: true, prohibited: false, action: 'send the invoice' }));
    writeFileSync(join(dir, 'ungated.json'), JSON.stringify({ id: 'u1', state: 'pending', gated: false, prohibited: false, action: 'tidy notes' }));
    const s = projectStatusOf(uiSystem(nodeSystem, [root]), root, PROJECT);
    expect(s.status).toBe('waiting');
    expect(s.waitingTotal).toBe(1);
    expect(s.waiting[0]?.id).toBe('g1');
    expect(s.pendingOtherTotal).toBe(1);
    expect(s.pendingOther[0]?.id).toBe('u1');
  });

  it('a corrupt approval is a named problem, and a status that would claim nothing waits is not shown', () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: STATE });
    writeFileSync(join(root, STATE), JSON.stringify({ projectId: PROJECT, currentStatus: 'COMPLETE', lastUpdated: NOW }));
    const dir = join(root, '.projectops', 'approvals');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'bad.json'), '{ not json');
    const s = projectStatusOf(uiSystem(nodeSystem, [root]), root, PROJECT);
    expect(s.problems.join(' ')).toMatch(/approval file\(s\) could not be read/);
    expect(s.status).toBe('unknown');
    expect(s.note).toMatch(/could not all be read/);
  });

  it('a hard-linked state file is not read, and is named as a problem', () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: STATE });
    const statePath = join(root, STATE);
    writeFileSync(statePath, JSON.stringify({ projectId: PROJECT, currentStatus: 'IN EXECUTION', activePhase: 'p1', lastUpdated: NOW }));
    linkSync(statePath, join(scratch('state-second'), 'second.json'));
    const s = projectStatusOf(uiSystem(nodeSystem, [root]), root, PROJECT);
    expect(s.problems.join(' ')).toMatch(/current-state file could not be read/);
    expect(s.rawStatus).toBeNull();
    expect(existsSync(statePath)).toBe(true);
  });
});
