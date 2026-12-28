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
  const h = await startUiServer({ port: 0, app: page });
  try {
    return await (await fetch(h.url, { headers: { Authorization: `Basic ${Buffer.from(`owner:${h.key}`, 'utf8').toString('base64')}` } })).text();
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
    expect(html).toContain('The inbox is unavailable.');
    expect(html).not.toContain('Pay the supplier invoice');
  });

  it('no committed history: the junctioned inbox is refused the same way', async () => {
    const { root, inst } = governed({ commit: false });
    junctionOver(join(root, '.projectops', 'inbox'));
    const html = await pageHtml(root, inst);
    expect(html).toContain('The inbox is unavailable.');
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
    expect(html).toContain('Emergency stop state unknown.');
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
    expect(html).toContain('Emergency stop state unknown.');
    expect(html).not.toContain("The owner's emergency stop is engaged.");
    expect(html).toContain('it is a link, a junction or not a regular file');
  });

  it('a hard-linked stop record shows the stop as unknown, never as inactive', async () => {
    const { root, inst } = governed();
    const engaged = engagePlatformStop(nodeSystem, inst.stateDir, { reason: 'linked', engagedBy: 'tester' }, () => 'STOP-20261227T100000Z-0123456789ab');
    expect(engaged.kind).not.toBe('FAILED');
    const record = join(inst.stateDir, PLATFORM_STOP_FILENAME);
    linkSync(record, join(scratch('second-name'), 'second.json'));
    const html = await pageHtml(root, inst);
    expect(html).toContain('Emergency stop state unknown.');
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

/** The git runs the gather makes before its first run that names the inbox: the identity steps, counted through the System. */
async function gitRunsBeforeInbox(root: string, inst: Installation): Promise<number> {
  let runs = 0;
  let before = -1;
  const sys: System = {
    ...fixedClock(),
    exec: (cmd, args, options) => {
      if (cmd === 'git') {
        if (before < 0 && args.includes('.projectops/inbox')) before = runs;
        runs += 1;
      }
      return nodeSystem.exec(cmd, args, options);
    },
  };
  await pageHtml(root, inst, sys);
  return before;
}

describe('large stores and spent allowances: bounded, and named as such', () => {
  it('a git allowance spent DURING THE INBOX READ refuses the inbox, and the reason is the inbox, not the identity', async () => {
    const { root, inst } = governed();
    const before = await gitRunsBeforeInbox(root, inst);
    expect(before, 'the inbox read makes git runs of its own').toBeGreaterThan(0);
    // The allowance is exactly the identity's runs: identity completes, and the first inbox run is the one refused.
    const html = await pageHtml(root, inst, fixedClock(), { limits: { ...DEFAULT_LIMITS, gitProcesses: before } });
    expect(html).toContain('The inbox is unavailable');
    expect(html).toMatch(/the inbox could not be read in full: the page ran out of its allowance of \d+ git reads/);
    expect(html).not.toContain('registry could not be read');
    expect(html).not.toContain('Pay the supplier invoice');
  });
});

describe('R4: the whole gather is bounded: a cumulative read allowance, and the elapsed-time check on reads', () => {
  it('many near-ceiling uncommitted records: the total read stops at the allowance, and the inbox is refused as incomplete', async () => {
    const { root, inst } = governed();
    const audit = join(root, '.projectops', 'inbox', TENANT, 'audit');
    // 20 files of 1,024,000 bytes: each under the per-file bound, together over the 16 MiB allowance. Valid JSON with the
    // sequence number the store checks. Uncommitted, so the committed-history check does not see them.
    const size = 1_024_000;
    for (let seq = 100; seq < 120; seq += 1) {
      const empty = JSON.stringify({ seq, pad: '' });
      writeFileSync(join(audit, `${String(seq).padStart(6, '0')}.json`), JSON.stringify({ seq, pad: 'x'.repeat(size - empty.length) }));
    }
    let bytes = 0;
    const counting: System = {
      ...fixedClock(),
      readText: (p) => {
        const text = nodeSystem.readText(p);
        bytes += text === null ? 0 : Buffer.byteLength(text);
        return text;
      },
    };
    const html = await pageHtml(root, inst, counting);
    expect(html).toContain('The inbox is unavailable');
    expect(html).toMatch(/the page ran out of its allowance of 16 MiB of reads/);
    expect(html).not.toContain('Pay the supplier invoice');
    expect(bytes, 'the bytes actually read stay within the allowance').toBeLessThanOrEqual(16 * 1024 * 1024);
  });

  it('a gather that runs out of time reads and lists nothing more: the reads and listings after the spent allowance never reach the disk', async () => {
    const { root, inst } = governed();
    mkdirSync(join(root, '.projectops', 'approvals'), { recursive: true });
    let now = 0;
    // The clock jumps 30 seconds (the allowance is 20) during the first listing of the audit folder, which is admitted.
    // From then on, a read or a listing that is refused by the page's own check never reaches the System. So the count of
    // calls that DO reach the System after the jump must be zero. Without the read check, the audit reads that follow reach
    // it; without the listing check, the card and approval folders are listed.
    let jumped = false;
    let readsAfter = 0;
    let listingsAfter = 0;
    const slow: System = {
      ...fixedClock(),
      readText: (p) => {
        if (jumped) readsAfter += 1;
        return nodeSystem.readText(p);
      },
      listDirBounded: (p, max) => {
        if (jumped) listingsAfter += 1;
        const got = nodeSystem.listDirBounded?.(p, max) ?? { kind: 'failed' as const };
        // The store's paths use either separator, so both spellings of the audit folder are matched.
        if (!jumped && /inbox[\\/]owner-personal[\\/]audit$/.test(p)) {
          jumped = true;
          now += 30_000;
        }
        return got;
      },
    };
    const html = await pageHtml(root, inst, slow, { clock: () => now });
    expect(jumped, 'the audit folder was listed, so the clock moved').toBe(true);
    expect(readsAfter, 'no file is read once the allowance is spent').toBe(0);
    expect(listingsAfter, 'no folder is listed once the allowance is spent').toBe(0);
    expect(html).toContain('ran out of its time allowance');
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

  it('R5: a MISSING state file still shows the readable pending approvals as waiting for the owner; the status stays not recorded', () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: STATE });
    const dir = join(root, '.projectops', 'approvals');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'gated.json'), JSON.stringify({ id: 'g1', state: 'pending', gated: true, prohibited: false, action: 'send the invoice' }));
    writeFileSync(join(dir, 'ungated.json'), JSON.stringify({ id: 'u1', state: 'pending', gated: false, prohibited: false, action: 'tidy notes' }));
    const s = projectStatusOf(uiSystem(nodeSystem, [root]), root, PROJECT);
    expect(s.status).toBe('unknown');
    expect(s.note).toMatch(/does not exist/);
    expect(s.waitingTotal).toBe(1);
    expect(s.waiting[0]?.id).toBe('g1');
    expect(s.pendingOtherTotal).toBe(1);
  });

  it('R5: an UNREADABLE state file (a corrupt record) shows the approvals too, and says why the status is not recorded', () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: STATE });
    writeFileSync(join(root, STATE), '{ not json');
    const dir = join(root, '.projectops', 'approvals');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'gated.json'), JSON.stringify({ id: 'g1', state: 'pending', gated: true, prohibited: false, action: 'send the invoice' }));
    const s = projectStatusOf(uiSystem(nodeSystem, [root]), root, PROJECT);
    expect(s.status).toBe('unknown');
    expect(s.note).toMatch(/could not be read/);
    expect(s.problems.join(' ')).toMatch(/current-state file is not a readable record/);
    expect(s.waiting[0]?.id).toBe('g1');
  });
});
