/**
 * Identity for the page (UI-1 items B1, D4; invariants 7 and 8). The installation is a REAL temporary repository holding the
 * committed registries, and the owner receipt is written by the production writer. Nothing about identity is injected.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { nodeSystem } from '../src/system.js';
import { createPage } from '../src/ui/page.js';
import {
  canonicalPath,
  cleanupScratch,
  commitInbox,
  confirmInstallation,
  git,
  makeCheckout,
  makeInstallation,
  makeProjectCheckout,
  PROJECT,
  seedCard,
  STANDARD_CARDS,
  TENANT,
  treeDigest,
  writeProjectConfig,
  type Installation,
} from './support/uiWorld.js';

// The real git and the real file system run here: allow for a shared, loaded machine (the repo's own real-process tests use 60 s too).
vi.setConfig({ testTimeout: 60_000 });

afterAll(cleanupScratch);

/** A folder that is a real git checkout of its own, for a registered project. */
function sibling(): string {
  return canonicalPath(makeCheckout());
}

function pageOf(root: string, inst: Installation) {
  return createPage({ sys: nodeSystem, root, source: { installRoot: inst.root, stateDir: inst.stateDir }, refreshMs: 0 });
}

/** One page section's markup. */
function section(html: string, id: string): string {
  const start = html.indexOf(`<section id="${id}">`);
  const end = html.indexOf('</section>', start);
  return start < 0 || end < 0 ? '' : html.slice(start, end);
}

/** The checkout of the project, with its origin and the standard cards committed. */
function projectCheckoutWithCards(projectId: string = PROJECT, cards = STANDARD_CARDS): string {
  const root = makeProjectCheckout(projectId, { currentStatePath: '.projectops/current-state.json' });
  for (const spec of cards) seedCard(root, spec);
  commitInbox(root);
  return root;
}

/** The fixture: the checkout is `projectos` (owner-personal) with two siblings: polygo (same tenant), seo-agency (other). */
function fixture() {
  const root = projectCheckoutWithCards();
  const polygo = sibling();
  const agency = sibling();
  const inst = makeInstallation([
    { projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) },
    { projectId: 'polygo', tenant: TENANT, governedRoot: polygo, repository: 'github.com/polygonia-apres/polygo' },
    { projectId: 'seo-agency', tenant: 'agency-business', governedRoot: agency, repository: 'github.com/example/seo-agency' },
  ]);
  return { root, inst };
}

describe('identity comes from the installation, through the owner receipt (B1)', () => {
  it('a confirmed registry: the checkout shows its own tenant and never the other tenant', async () => {
    const { root, inst } = fixture();
    confirmInstallation(inst);
    const html = await pageOf(root, inst).html(true);
    expect(html).not.toContain('The inbox is unavailable');
    expect(html).toContain('Pay the supplier invoice');
    const mine = section(html, 'projects');
    expect(mine).toContain('polygo');
    expect(mine).not.toContain('seo-agency');
  });

  it('a registry without an owner receipt shows no project list and no inbox', async () => {
    const { root, inst } = fixture();
    const html = await pageOf(root, inst).html(true);
    expect(html).toContain('The inbox is unavailable');
    expect(html).toContain('not confirmed by an owner receipt');
    expect(html).not.toContain('Pay the supplier invoice');
    expect(section(html, 'projects')).not.toContain('polygo');
    expect(section(html, 'projects')).not.toContain('seo-agency');
  });

  it('a stale receipt (the registry changed after it was confirmed) is unavailable, not an old project list', async () => {
    const { root, inst } = fixture();
    confirmInstallation(inst);
    const registryPath = join(inst.root, 'projectos', 'security', 'tenant-registry.json');
    writeFileSync(registryPath, readFileSync(registryPath, 'utf8').replace('"note": "fixture"', '"note": "fixture changed"'));
    git(inst.root, ['add', '-A']);
    git(inst.root, ['-c', 'user.name=test', '-c', 'user.email=test@test.invalid', 'commit', '-q', '-m', 'change registry']);
    const html = await pageOf(root, inst).html(true);
    expect(html).toContain('The inbox is unavailable');
    expect(html).toContain('not confirmed by an owner receipt');
    expect(section(html, 'projects')).not.toContain('polygo');
    expect(html).not.toContain('Pay the supplier invoice');
  });

  it('the page writes no receipt, no admission line and no card, however often it is served', async () => {
    const { root, inst } = fixture();
    const stateBefore = treeDigest(inst.stateDir);
    const projectOsBefore = treeDigest(join(root, '.projectops'));
    await pageOf(root, inst).html(true);
    await pageOf(root, inst).html(true);
    expect(treeDigest(inst.stateDir)).toBe(stateBefore);
    expect(treeDigest(join(root, '.projectops'))).toBe(projectOsBefore);
  });

  it('a checkout the installation does not register is named as such, with no inbox and no list', async () => {
    const { inst } = fixture();
    confirmInstallation(inst);
    const stranger = makeProjectCheckout('not-registered');
    const html = await pageOf(stranger, inst).html(true);
    expect(html).toContain('not set up for the inbox');
    expect(html).toContain('Decisions cannot be shown');
    expect(section(html, 'projects')).not.toContain('polygo');
  });

  it('a checkout that names no project is refused by name', async () => {
    const { inst } = fixture();
    confirmInstallation(inst);
    const bare = makeCheckout();
    const html = await pageOf(bare, inst).html(true);
    expect(html).toContain('names no project');
  });

  it('a project id that is not a valid id is refused and never used', async () => {
    const { inst } = fixture();
    confirmInstallation(inst);
    const root = makeCheckout();
    writeProjectConfig(root, 'Bad Id With Spaces');
    const html = await pageOf(root, inst).html(true);
    expect(html).toContain('names no project');
    expect(html).not.toContain('Bad Id With Spaces');
  });

  it('the inbox is read for the tenant the registry binds the checkout to, so another tenant’s records are not shown', async () => {
    const root = projectCheckoutWithCards();
    const inst = makeInstallation([{ projectId: PROJECT, tenant: 'agency-business', governedRoot: canonicalPath(root) }]);
    confirmInstallation(inst);
    const html = await pageOf(root, inst).html(true);
    expect(html).not.toContain('The inbox is unavailable');
    expect(html).not.toContain('Pay the supplier invoice');
    expect(html).toContain('No decisions or cards are recorded yet');
  });
});
