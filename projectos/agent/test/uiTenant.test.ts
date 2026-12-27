/**
 * "My projects" shows only the checkout's own tenant (D4, UI-1 invariant 7). The installation is the REAL committed
 * tenant registry of this repository, which names two tenants: owner-personal and agency-business. Nothing is stubbed.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { nodeSystem } from '../src/system.js';
import { createPage } from '../src/ui/page.js';
import { makeCheckout, removeCheckout, PROJECT, TENANT, STANDARD_CARDS, seedCard, commitInbox } from './support/uiWorld.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const made: string[] = [];

afterAll(() => {
  for (const d of made) removeCheckout(d);
});

function pageFor(tenant: string, project: string): ReturnType<typeof createPage> {
  const root = makeCheckout();
  made.push(root);
  for (const spec of STANDARD_CARDS) seedCard(root, spec);
  commitInbox(root);
  const state = mkdtempSync(join(tmpdir(), 'ui1-tenant-state-'));
  made.push(state);
  return createPage({ sys: nodeSystem, root, stateDir: state, identity: () => ({ tenant, project }), installRoot: REPO, refreshMs: 0 });
}

describe('My projects: only the checkout tenant (D4)', () => {
  it('an owner-personal checkout never shows the agency-business tenant or its project', async () => {
    const html = await pageFor(TENANT, PROJECT).html();
    expect(html).toContain('id="projects"');
    expect(html).toContain('polygo');
    expect(html).not.toContain('seo-agency');
    expect(html).not.toContain('SEOAgency');
    expect(html).not.toContain('agency-business');
  });

  it('an agency-business checkout shows only its own project, and no owner-personal project', async () => {
    const html = await pageFor('agency-business', 'seo-agency').html();
    expect(html).toContain('seo-agency');
    expect(html).not.toContain('polygo');
    expect(html).not.toContain('dead-aisle');
    expect(html).not.toContain('owner-personal');
  });

});
