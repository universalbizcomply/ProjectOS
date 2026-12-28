/**
 * The Status row for another project of THIS checkout's tenant (UI-2a N13): read from that project's registered folder,
 * read-only and bounded on the one request budget. A project of another tenant is never read, not even its folder listing
 * or its state file. A registered folder that is not its own real checkout is said to be not read, never read.
 */
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { nodeSystem, type System } from '../src/system.js';
import { createPage } from '../src/ui/page.js';
import { cleanupScratch, confirmInstallation, canonicalPath, makeInstallation, makeProjectCheckout, NOW, scratch, TENANT } from './support/uiWorld.js';

afterAll(cleanupScratch);

/** A tenant the committed registry declares, other than the checkout's own. */
const OTHER_TENANT = 'agency-business';
const OTHER_PROJECT = 'elsewhere-project';
/** The registry allows one governed root per repository, so each fixture project names its own repository. */
const ELSEWHERE_REPO = 'github.com/example-org/elsewhere-fixture';
/** The desk has its own origin, so each checkout binds to its own registry line (one governed root per repository). */
const DESK_REPO = 'github.com/example-org/desk-fixture';
const DESK_URL = 'https://github.com/example-org/desk-fixture.git';
const setOrigin = (root: string, url: string): void => {
  execFileSync('git', ['-C', root, 'remote', 'set-url', 'origin', url], { stdio: 'ignore', windowsHide: true });
};

function stateFile(root: string, projectId: string, status: string): void {
  writeFileSync(join(root, '.projectops', 'current-state.json'), `${JSON.stringify({ projectId, currentStatus: status, activePhase: 'p1', lastUpdated: NOW }, null, 2)}\n`);
}

describe('N13: the status of another project of this tenant is read from its registered folder', () => {
  it('shows the projectos row from its folder, and never reads another tenant\'s folder', () => {
    const desk = makeProjectCheckout('owner-desk', 'none');
    setOrigin(desk, DESK_URL);
    const projectos = makeProjectCheckout('projectos', { currentStatePath: '.projectops/current-state.json' });
    stateFile(projectos, 'projectos', 'IN EXECUTION');
    const elsewhere = makeProjectCheckout(OTHER_PROJECT, { currentStatePath: '.projectops/current-state.json' });
    stateFile(elsewhere, OTHER_PROJECT, 'IN EXECUTION');
    const inst = makeInstallation([
      { projectId: 'owner-desk', tenant: TENANT, governedRoot: canonicalPath(desk), repository: DESK_REPO },
      { projectId: 'projectos', tenant: TENANT, governedRoot: canonicalPath(projectos) },
      { projectId: OTHER_PROJECT, tenant: OTHER_TENANT, governedRoot: canonicalPath(elsewhere), repository: ELSEWHERE_REPO },
    ]);
    confirmInstallation(inst);

    // Every System call that takes a path is recorded, so a read of another tenant's folder by ANY method is seen.
    const reads: string[] = [];
    const spied: Record<string, unknown> = {};
    for (const [name, fn] of Object.entries(nodeSystem)) {
      if (typeof fn !== 'function') continue;
      spied[name] = (...args: unknown[]) => {
        for (const a of args) if (typeof a === 'string') reads.push(a);
        return (fn as (...xs: unknown[]) => unknown).apply(nodeSystem, args);
      };
    }
    const counted: System = { ...(spied as unknown as System), now: () => NOW };
    const page = createPage({
      sys: counted,
      root: desk,
      source: { installRoot: inst.root, stateDir: inst.stateDir },
      refreshMs: 0,
      statusFor: ['projectos', OTHER_PROJECT],
    });

    return page.html(true).then((html) => {
      expect(html).toContain('projectos');
      expect(html).toContain('In flight');
      expect(html).toContain("(the project's status file says: IN EXECUTION)");
      // A project named with --status is shown above under Status, so its My projects card must not say its status is
      // not recorded here, and no line may claim that only the started-in project has its status shown.
      expect(html).toContain('Status: shown above, in the Status section.');
      expect(html).not.toContain('Status: not recorded here');
      expect(html).not.toContain('Only the project');
      // The other tenant's project is neither named nor read: its row says only that it belongs elsewhere.
      expect(html).not.toContain(OTHER_PROJECT);
      expect(html).toContain('a project of another tenant');
      expect(reads.some((p) => p.toLowerCase().includes(elsewhere.toLowerCase()))).toBe(false);
      expect(reads.some((p) => p.toLowerCase().includes(projectos.toLowerCase()))).toBe(true);
      // The desk page still shows its own projects list.
      expect(html).toContain('My projects');
    });
  });

  it('a same-tenant project whose folder is not its own real checkout is said to be not read', () => {
    const desk = makeProjectCheckout('owner-desk', 'none');
    setOrigin(desk, DESK_URL);
    const projectos = makeProjectCheckout('projectos', { currentStatePath: '.projectops/current-state.json' });
    stateFile(projectos, 'projectos', 'IN EXECUTION');
    // A real folder that is NOT a git checkout (no .git): the registry accepts it, and the status read refuses it.
    const plain = scratch('plain-folder');
    const inst = makeInstallation([
      { projectId: 'owner-desk', tenant: TENANT, governedRoot: canonicalPath(desk), repository: DESK_REPO },
      { projectId: 'projectos', tenant: TENANT, governedRoot: canonicalPath(plain) },
    ]);
    confirmInstallation(inst);
    const page = createPage({
      sys: { ...nodeSystem, now: () => NOW },
      root: desk,
      source: { installRoot: inst.root, stateDir: inst.stateDir },
      refreshMs: 0,
      statusFor: ['projectos'],
    });
    return page.html(true).then((html) => {
      expect(html).toContain('not read: its folder is not its own real checkout');
      expect(html).not.toContain('In flight');
    });
  });

  it('with no --status, the page reads only the checkout\'s own project status (as before)', () => {
    const desk = makeProjectCheckout('owner-desk', 'none');
    setOrigin(desk, DESK_URL);
    const projectos = makeProjectCheckout('projectos', { currentStatePath: '.projectops/current-state.json' });
    stateFile(projectos, 'projectos', 'IN EXECUTION');
    const inst = makeInstallation([
      { projectId: 'owner-desk', tenant: TENANT, governedRoot: canonicalPath(desk), repository: DESK_REPO },
      { projectId: 'projectos', tenant: TENANT, governedRoot: canonicalPath(projectos) },
    ]);
    confirmInstallation(inst);
    const reads: string[] = [];
    const counted: System = { ...nodeSystem, now: () => NOW, readText: (p: string) => { reads.push(p); return nodeSystem.readText(p); } };
    const page = createPage({ sys: counted, root: desk, source: { installRoot: inst.root, stateDir: inst.stateDir }, refreshMs: 0 });
    return page.html(true).then(() => {
      expect(reads.some((p) => p.startsWith(projectos))).toBe(false);
    });
  });
});

describe('M11: a requested project is read only after its folder is bound to its registry line', () => {
  it('a folder whose repository does not match its registry line is not read, and the page is never green', async () => {
    const desk = makeProjectCheckout('owner-desk', 'none');
    setOrigin(desk, DESK_URL);
    const projectos = makeProjectCheckout('projectos', { currentStatePath: '.projectops/current-state.json' });
    stateFile(projectos, 'projectos', 'IN EXECUTION');
    const inst = makeInstallation([
      { projectId: 'owner-desk', tenant: TENANT, governedRoot: canonicalPath(desk), repository: DESK_REPO },
      { projectId: 'projectos', tenant: TENANT, governedRoot: canonicalPath(projectos), repository: 'github.com/example-org/not-this-checkout' },
    ]);
    confirmInstallation(inst);
    const page = createPage({
      sys: { ...nodeSystem, now: () => NOW },
      root: desk,
      source: { installRoot: inst.root, stateDir: inst.stateDir },
      refreshMs: 0,
      statusFor: ['projectos'],
    });
    const html = await page.html(true);
    expect(html).toContain('is not bound to this project in the registry');
    expect(html).not.toContain('In flight');
    expect(html).not.toContain('Nothing needs you.');
    expect(html).not.toContain('Emergency stop is off');
    expect(html).toContain('Not everything could be read');
  });
});
