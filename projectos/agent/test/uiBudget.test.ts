/**
 * The page's shared allowance (UI-1c): sticky refusals (C10, F7), the elapsed-time check after each section (C9, F6), the
 * deadline checked again before a git subprocess starts (F7), and the crossing of the allowance DURING a final successful
 * read (F8). The clock is injected; every read and listing is the real one. Where a test needs the byte count of a read, it
 * comes from the file's own size, measured by a first page load that is not limited.
 */
import { linkSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { nodeSystem, type System } from '../src/system.js';
import { createPage, type PageOptions } from '../src/ui/page.js';
import { Budget, DEFAULT_LIMITS, MAX_READ_BYTES, uiSystem } from '../src/ui/narrow.js';
import { runOf } from '../src/ui/run.js';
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
const SECOND = 30_000;

interface Governed {
  readonly root: string;
  readonly inst: Installation;
}

/** A governed checkout: a state file with padding (so it is larger than the work record), the standard cards, and a confirmed installation. */
function governed(): Governed {
  const root = makeProjectCheckout(PROJECT, { currentStatePath: STATE });
  writeFileSync(
    join(root, STATE),
    `${JSON.stringify({ projectId: PROJECT, currentStatus: 'IN EXECUTION', activePhase: 'p1', lastUpdated: NOW, padding: 'x'.repeat(2000) }, null, 2)}\n`,
  );
  for (const spec of STANDARD_CARDS) seedCard(root, spec);
  commitInbox(root);
  const inst = makeInstallation([{ projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) }]);
  confirmInstallation(inst);
  return { root, inst };
}

function writeWork(root: string): void {
  writeFileSync(
    join(root, WORK),
    `${JSON.stringify({
      schemaVersion: '1.0.0',
      projectId: PROJECT,
      phaseId: 'PROJECTOS-RUN-FIXTURE',
      state: 'EXECUTING',
      sessionId: 'session-fixture-1',
      attempt: 1,
      subjectCommit: null,
      lastCompletedStep: null,
      lastStopCode: null,
      lastStopDetail: null,
      evidenceSessionId: null,
      gateDecisionId: null,
      nextCandidateAction: null,
      ownerRequired: false,
      updatedAt: '2026-12-27T00:50:15.180Z',
    }, null, 2)}\n`,
  );
}

/** A raw System that records every read that reaches the disk, and can move the clock during one of them or one git run. */
interface Recorder {
  readonly sys: System;
  /** Every read that reached the raw System, in order, with the file's size. */
  readonly reads: { readonly path: string; readonly bytes: number }[];
  /** Every git argument list that reached the raw System. */
  readonly execs: string[][];
}

interface Hooks {
  readonly afterRead?: (index: number, path: string) => void;
  readonly afterExec?: (args: readonly string[]) => void;
  readonly afterList?: (path: string) => void;
}

function recorder(base: System, hooks: Hooks = {}): Recorder {
  const reads: { path: string; bytes: number }[] = [];
  const execs: string[][] = [];
  const sys: System = {
    ...base,
    readText(path) {
      const index = reads.length;
      const bytes = (() => {
        try {
          return statSync(path).size;
        } catch {
          return 0;
        }
      })();
      reads.push({ path, bytes });
      const text = base.readText(path);
      hooks.afterRead?.(index, path);
      return text;
    },
    exec(cmd, args, opts) {
      execs.push([...args]);
      const r = base.exec(cmd, args, opts);
      hooks.afterExec?.(args);
      return r;
    },
    listDirBounded(path, max) {
      const r = base.listDirBounded?.(path, max) ?? { kind: 'failed' as const };
      hooks.afterList?.(path);
      return r;
    },
  };
  return { sys, reads, execs };
}

const endsWithPath = (path: string, suffix: string): boolean => path.split('\\').join('/').endsWith(suffix);

async function pageOf(g: Governed, sys: System, extra: Partial<PageOptions> = {}): Promise<string> {
  const page = createPage({ sys, root: g.root, source: { installRoot: g.inst.root, stateDir: g.inst.stateDir }, refreshMs: 0, ...extra });
  return page.html(true);
}

/** One section of the page, by its id. */
function section(html: string, id: string): string {
  const start = html.indexOf(`<section id="${id}"`);
  if (start < 0) return '';
  return html.slice(start, html.indexOf('</section>', start));
}

/** The current-run article, or '' when the page has none. */
function runBlock(html: string): string {
  const at = html.indexOf('<h3>Current run</h3>');
  if (at < 0) return '';
  return html.slice(html.lastIndexOf('<article', at), html.indexOf('</article>', at));
}

/** The article of the fixture project in the status section. */
function projectBlock(html: string): string {
  const at = html.indexOf(`<h3>${PROJECT}</h3>`);
  if (at < 0) return '';
  return html.slice(html.lastIndexOf('<article', at), html.indexOf('</article>', at));
}

/** A budget whose clock the test moves. The first reading is taken at construction. */
function clockedBudget(limits = DEFAULT_LIMITS): { budget: Budget; now: { at: number } } {
  const now = { at: 0 };
  return { budget: new Budget(limits, () => now.at), now };
}

describe('C10 and F7: once the allowance refuses anything, every later gate of the gather refuses it too', () => {
  it('C10: a read refused for bytes is followed by a smaller read that is ALSO refused, with the first reason', () => {
    const { budget } = clockedBudget({ ...DEFAULT_LIMITS, readBytes: 10 });
    const first = budget.admitRead(20);
    expect(first).toMatch(/MiB of reads/);
    expect(budget.admitRead(1)).toBe(first);
    expect(budget.spentReason()).toBe(first);
  });

  it('C10 and F7: after the clock refuses a git run, a listing and a read, the clock going back does not admit them; the first reason is kept', () => {
    const { budget, now } = clockedBudget();
    now.at = SECOND;
    const first = budget.admit();
    expect(first).toMatch(/time allowance/);
    now.at = 0;
    expect(budget.admit()).toBe(first);
    expect(budget.admitList()).toBe(first);
    expect(budget.admitRead(1)).toBe(first);
    expect(budget.checkTime()).toBe(first);
    expect(budget.gitRuns).toBe(0);
  });

  it('F7: the first refusal is kept even when a later refusal is of another kind', () => {
    const { budget, now } = clockedBudget({ ...DEFAULT_LIMITS, readBytes: 10 });
    now.at = SECOND;
    const time = budget.checkTime();
    now.at = 0;
    expect(budget.admitRead(1_000_000)).toBe(time);
  });

  it('F7: a single file refused for its size or its link does not spend the shared allowance', async () => {
    const root = makeProjectCheckout(PROJECT, 'none');
    const big = join(root, '.projectops', 'big.json');
    writeFileSync(big, 'x'.repeat(MAX_READ_BYTES + 1));
    const small = join(root, '.projectops', 'small.json');
    writeFileSync(small, '{}');
    const shared = join(root, '.projectops', 'shared.json');
    writeFileSync(shared, '{}');
    const linked = join(root, '.projectops', 'linked.json');
    linkSync(shared, linked);
    const budget = new Budget();
    const nar = uiSystem(nodeSystem, [root], budget);
    expect(nar.sys.readText(big)).toBeNull();
    expect(nar.sys.readText(linked)).toBeNull();
    expect(budget.spentReason()).toBeNull();
    expect(nar.sys.readText(small)).toBe('{}');
  });
});

describe('F7: the deadline before a listing or a git run, judged in the same gate that charges', () => {
  it('F7: a listing of an ABSENT folder is refused once the allowance is spent, and never answers "nothing here"', () => {
    const root = makeProjectCheckout(PROJECT, 'none');
    const { budget, now } = clockedBudget();
    now.at = SECOND;
    budget.checkTime();
    const nar = uiSystem(nodeSystem, [root], budget);
    expect(() => nar.sys.listDir(join(root, 'no-such-folder'))).toThrow(/UNREADABLE/);
  });

  it('F7: the deadline is checked again after the configuration scan, before the git run starts, and the run is charged once', () => {
    const root = makeProjectCheckout(PROJECT, 'none');
    const { budget, now } = clockedBudget();
    const rec = recorder(nodeSystem, {
      // The configuration scan that a filter-driver read makes. The clock moves while it runs.
      afterExec: (args) => {
        if (args.includes('^filter\\.')) now.at = SECOND;
      },
    });
    const nar = uiSystem(rec.sys, [root], budget);
    const r = nar.sys.exec('git', ['-C', root, 'log', '-1', '--format=%H']);
    expect(r.code).toBe(126);
    expect(r.stderr).toMatch(/ran out of its time allowance/);
    expect(rec.execs.some((args) => args.includes('log')), 'the git log run is never launched').toBe(false);
    expect(budget.gitRuns, 'the scan, the run and the deadline: each run is charged once').toBe(3);
  });
});

describe('F1 and F7: the current run is refused by the allowance, and says so; a spent allowance is never "not recorded"', () => {
  it('F7: a run row asked for while the allowance is spent says the allowance ran out, not that no record exists', async () => {
    const root = makeProjectCheckout(PROJECT, 'none');
    const { budget, now } = clockedBudget();
    now.at = SECOND;
    budget.checkTime();
    const nar = uiSystem(nodeSystem, [root], budget);
    const run = runOf(nar, root, PROJECT, budget, DEFAULT_LIMITS);
    expect(run.kind).toBe('unavailable');
    if (run.kind === 'unavailable') expect(run.reason).toMatch(/time allowance/);
  });

  it('F1: a read the byte allowance refuses, when it is the work record, is named as the allowance and not as a malformed record', async () => {
    const g = governed();
    writeWork(g.root);
    const rec = recorder(fixedClock());
    await pageOf(g, rec.sys);
    const work = rec.reads.findIndex((r) => endsWithPath(r.path, WORK));
    expect(work, 'the record was read in the first load').toBeGreaterThan(-1);
    const before = rec.reads.slice(0, work).reduce((sum, r) => sum + r.bytes, 0);
    const workBytes = rec.reads[work]?.bytes ?? 0;
    // Everything read before the record fits; the record itself does not fit by one byte.
    const limited = recorder(fixedClock());
    const html = await pageOf(g, limited.sys, { limits: { ...DEFAULT_LIMITS, readBytes: before + workBytes - 1 } });
    expect(runBlock(html)).toMatch(/ran out of its allowance of \d+ MiB of reads/);
    expect(runBlock(html)).not.toContain('In flight');
  });
});

describe('F8 and C9: the allowance crossed DURING the final successful read of a section is not shown as whole', () => {
  it('F8: the clock crosses during the read of the work record (the final successful read of the run section): the run row is unavailable, not shown', async () => {
    const g = governed();
    writeWork(g.root);
    const now = { at: 0 };
    const rec = recorder(fixedClock(), {
      afterRead: (_index, path) => {
        if (endsWithPath(path, WORK)) now.at = SECOND;
      },
    });
    const html = await pageOf(g, rec.sys, { clock: () => now.at });
    expect(section(html, 'status')).toContain('ran out of its time allowance');
    expect(runBlock(html)).toContain('Not recorded: the work record could not be read.');
    expect(runBlock(html)).not.toContain('In flight');
  });

  it('C9: the clock crosses during the state-file read: the project status is unavailable and says the allowance ran out, not that a file is missing', async () => {
    const g = governed();
    const now = { at: 0 };
    const rec = recorder(fixedClock(), {
      afterRead: (_index, path) => {
        if (endsWithPath(path, STATE)) now.at = SECOND;
      },
    });
    const html = await pageOf(g, rec.sys, { clock: () => now.at });
    const project = projectBlock(html);
    expect(project).toContain('ran out of its time allowance');
    expect(project).not.toMatch(/could not be read/i);
    expect(project).not.toContain('In flight');
  });

  it('C9: the clock crosses during the approvals listing, with nothing read after it: the project status is still unavailable, not shown whole', async () => {
    const g = governed();
    mkdirSync(join(g.root, '.projectops', 'approvals'), { recursive: true });
    const now = { at: 0 };
    const rec = recorder(fixedClock(), {
      afterList: (path) => {
        if (endsWithPath(path, '/approvals')) now.at = SECOND;
      },
    });
    const html = await pageOf(g, rec.sys, { clock: () => now.at });
    const project = projectBlock(html);
    expect(project).toContain('ran out of its time allowance');
    expect(project).not.toContain('In flight');
  });

  it('C9: the clock crosses during the last git run of the own-projects section: the section is unavailable, and no git head is shown as read', async () => {
    const g = governed();
    const now = { at: 0 };
    const rec = recorder(fixedClock(), {
      afterExec: (args) => {
        if (args.includes('--abbrev-ref')) now.at = SECOND;
      },
    });
    const html = await pageOf(g, rec.sys, { clock: () => now.at });
    expect(section(html, 'projects')).toContain('not read in full: the page ran out of its time allowance');
    expect(section(html, 'projects')).not.toContain('read from git');
  });

  it('C9: the clock crosses during the final read of the inbox: the inbox is unavailable and no card is shown as whole', async () => {
    const g = governed();
    // A first, unlimited load finds the last read of the inbox folder. The second load moves the clock during that read.
    const first = recorder(fixedClock());
    await pageOf(g, first.sys);
    const last = first.reads.map((r) => r.path).reduce((found, path, index) => (/[\\/]inbox[\\/]/.test(path) ? index : found), -1);
    expect(last, 'the inbox was read').toBeGreaterThan(-1);
    const now = { at: 0 };
    const rec = recorder(fixedClock(), {
      afterRead: (index) => {
        if (index === last) now.at = SECOND;
      },
    });
    const html = await pageOf(g, rec.sys, { clock: () => now.at });
    expect(html).toContain('The inbox is unavailable');
    expect(html).toContain('ran out of its time allowance');
    expect(html).not.toContain('Pay the supplier invoice');
  });
});

describe('C10 on the page: after a read is refused for bytes, the later reads of the gather are refused too', () => {
  it('C10: the work record, a smaller read after the refused state file, is not read at all', async () => {
    const g = governed();
    writeWork(g.root);
    const first = recorder(fixedClock());
    await pageOf(g, first.sys);
    const stateIndex = first.reads.findIndex((r) => endsWithPath(r.path, STATE));
    expect(stateIndex).toBeGreaterThan(-1);
    const workBytes = first.reads.find((r) => endsWithPath(r.path, WORK))?.bytes ?? 0;
    const stateBytes = first.reads[stateIndex]?.bytes ?? 0;
    expect(workBytes, 'the record is smaller than the state file, so only the sticky refusal can stop it').toBeLessThan(stateBytes - 1);
    const before = first.reads.slice(0, stateIndex).reduce((sum, r) => sum + r.bytes, 0);
    const rec = recorder(fixedClock());
    const html = await pageOf(g, rec.sys, { limits: { ...DEFAULT_LIMITS, readBytes: before + stateBytes - 1 } });
    const inside = (path: string) => path.split('\\').join('/').includes('/.projectops/');
    const readsAfterRefusal = rec.reads.filter((r) => inside(r.path) && endsWithPath(r.path, WORK));
    expect(readsAfterRefusal, 'the record is never read once the allowance has refused a read').toHaveLength(0);
    expect(runBlock(html)).toMatch(/ran out of its allowance/);
    expect(projectBlock(html)).toMatch(/ran out of its allowance/);
  });
});

/**
 * A System whose check of the work record moves the clock past the allowance, then answers as the real one does. By default the
 * clock moves at the entry check. With `throwOnRead` it moves inside the read, which then throws (the narrowed read admits it first).
 */
function crossingOnWorkStat(now: { at: number }, throwOnRead = false): System {
  return {
    ...nodeSystem,
    statWithin(root, path) {
      if (!throwOnRead && endsWithPath(path, WORK)) now.at = SECOND;
      return nodeSystem.statWithin?.(root, path) ?? { kind: 'no', size: 0, links: 0 };
    },
    readText(path) {
      if (throwOnRead && endsWithPath(path, WORK)) {
        now.at = SECOND;
        throw new Error('the reader failed');
      }
      return nodeSystem.readText(path);
    },
  };
}

describe('R1 and R4a: the run section checks the allowance on every exit, so a crossed deadline is never a file answer', () => {
  it.each([
    ['an absent record', (_g: Governed) => {}, undefined],
    ['a record that is not a regular file', (g: Governed) => mkdirSync(join(g.root, WORK)), undefined],
    [
      'a hard-linked record',
      (g: Governed) => {
        writeWork(g.root);
        linkSync(join(g.root, WORK), join(g.root, '.projectops', 'second-name.json'));
      },
      undefined,
    ],
    ['an oversized record', (g: Governed) => writeWork(g.root), { ...DEFAULT_LIMITS, stateBytes: 64 }],
    ['a reader that throws', (g: Governed) => writeWork(g.root), undefined],
  ] as const)('%s: a deadline crossed during its check or its read gives the time reason, not the file reason', async (label, setup, limits) => {
    const g = governed();
    setup(g);
    const now = { at: 0 };
    const sys = crossingOnWorkStat(now, label === 'a reader that throws');
    const html = await pageOf(g, sys, { clock: () => now.at, ...(limits === undefined ? {} : { limits }) });
    const run = runBlock(html);
    expect(run, label).toContain('ran out of its time allowance');
    expect(run, label).not.toContain('no work record');
    expect(run, label).not.toContain('regular file');
    expect(run, label).not.toContain('link, a junction');
    expect(run, label).not.toContain('larger than this page reads');
    expect(run, label).not.toContain('could not be read. the work record');
    expect(run, label).not.toContain('In flight');
  });
});

describe('R2 and R4b: the own-projects section is refused when the allowance is spent on entry, and claims no folder absent', () => {
  it('a second registered project whose folder is not on the computer, with the allowance spent in the status section: the section is unavailable and says nothing of the folder', async () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: STATE });
    writeFileSync(
      join(root, STATE),
      `${JSON.stringify({ projectId: PROJECT, currentStatus: 'IN EXECUTION', activePhase: 'p1', lastUpdated: NOW }, null, 2)}\n`,
    );
    for (const spec of STANDARD_CARDS) seedCard(root, spec);
    commitInbox(root);
    const inst = makeInstallation([
      { projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) },
      {
        projectId: 'second-project',
        tenant: TENANT,
        governedRoot: `${canonicalPath(root)}-missing`,
        repository: 'github.com/universalbizcomply/projectos-second',
      },
    ]);
    confirmInstallation(inst);
    const g: Governed = { root, inst };
    const now = { at: 0 };
    const rec = recorder(fixedClock(), {
      afterRead: (_index, path) => {
        if (endsWithPath(path, STATE)) now.at = SECOND;
      },
    });
    // Every folder look the page makes is recorded, so the unread project's folder can be seen never to be looked at.
    const looked: string[] = [];
    const sys: System = {
      ...rec.sys,
      statWithin(dir, path) {
        looked.push(path);
        return nodeSystem.statWithin?.(dir, path) ?? { kind: 'no', size: 0, links: 0 };
      },
    };
    const html = await pageOf(g, sys, { clock: () => now.at });
    const own = section(html, 'projects');
    expect(own).toContain('not read in full: the page ran out of its time allowance');
    expect(own).not.toContain('not on this computer');
    expect(own).not.toContain('Not found on this computer');
    expect(looked.some((p) => p.endsWith('-missing')), 'the second project is refused on entry, so its folder is never looked at').toBe(false);
  });
});

describe('F7 and R4e: a git run after the configuration scan is charged once, not twice', () => {
  it('a run that is not expired after the scan leaves the git-run count exactly one higher than before it', () => {
    const root = makeProjectCheckout(PROJECT, 'none');
    const budget = new Budget();
    const nar = uiSystem(nodeSystem, [root], budget);
    nar.sys.exec('git', ['-C', root, 'log', '-1', '--format=%H']);
    const first = budget.gitRuns;
    nar.sys.exec('git', ['-C', root, 'log', '-1', '--format=%H']);
    expect(budget.gitRuns, 'the second run is charged once, the scans being cached').toBe(first + 1);
  });
});

describe('R5: a filter-settings scan the shared allowance refuses reports the allowance, not the settings', () => {
  it('the git run after a refused filter-settings scan says the allowance ran out', () => {
    const root = makeProjectCheckout(PROJECT, 'none');
    // One run for the verdict, one for the run itself: the filter-settings scan is the one the allowance refuses.
    const budget = new Budget({ ...DEFAULT_LIMITS, gitProcesses: 2 });
    const nar = uiSystem(nodeSystem, [root], budget);
    const r = nar.sys.exec('git', ['-C', root, 'log', '-1', '--format=%H']);
    expect(r.stderr).toMatch(/ran out of its allowance of 2 git reads/);
    expect(r.stderr).not.toMatch(/filter settings could not be read/);
  });
});
