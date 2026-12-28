/**
 * The note write stays inside the served desk folder (UI-2a M1, M2). Each reproduction a reviewer ran is a test here:
 *   * a junction at `.projectops/notes`, and a junction at `.projectops/notes/<tenant>`: a send must write nothing outside
 *     the checkout, and must say the notes could not be read;
 *   * a checkout registered as a project other than owner-desk: the note box is the switched-off preview, and both note
 *     paths refuse, writing nothing.
 * Junctions are made with fs.symlinkSync(target, path, 'junction'), which needs no administrator rights on Windows.
 */
import { existsSync, mkdirSync, readdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { getPage, noteWorld, post, tokenOf, type NoteWorld } from './support/noteWorld.js';
import { cleanupScratch, scratch } from './support/uiWorld.js';

vi.setConfig({ testTimeout: 60_000 });
afterAll(cleanupScratch);

const WORDS = 'Call the plumber on Monday';

async function reviewAndSend(w: NoteWorld): Promise<{ review: number; send: number; sendBody: string }> {
  const reviewed = await post(w, '/note/review', { words: WORDS });
  const token = tokenOf(reviewed.body);
  if (token === null) return { review: reviewed.status, send: -1, sendBody: '' };
  const sent = await post(w, '/note/send', { token });
  return { review: reviewed.status, send: sent.status, sendBody: sent.body };
}

describe('M1: a junction on the way to the notes folder writes nothing outside the checkout', () => {
  it('a junction at .projectops/notes sends nothing outside the checkout, and the notes are said to be unreadable', async () => {
    const w = await noteWorld();
    const outside = scratch('outside-at-notes');
    symlinkSync(outside, join(w.root, '.projectops', 'notes'), 'junction');
    const r = await reviewAndSend(w);
    expect(r.send).not.toBe(303);
    expect(r.sendBody).toMatch(/could not be read/);
    expect(readdirSync(outside)).toEqual([]);
    await w.close();
  });

  it('a junction at .projectops/notes/<tenant> sends nothing outside the checkout', async () => {
    const w = await noteWorld();
    const outside = scratch('outside-at-tenant');
    mkdirSync(join(w.root, '.projectops', 'notes'));
    symlinkSync(outside, join(w.root, '.projectops', 'notes', w.tenant), 'junction');
    const r = await reviewAndSend(w);
    expect(r.send).not.toBe(303);
    expect(r.sendBody).toMatch(/could not be read/);
    expect(readdirSync(outside)).toEqual([]);
    await w.close();
  });
});

describe('M2: notes are written only from the owner desk', () => {
  it('a checkout registered as another project refuses both note paths and writes nothing', async () => {
    const w = await noteWorld('projectos');
    const reviewed = await post(w, '/note/review', { words: WORDS });
    expect(reviewed.status).toBe(403);
    const sent = await post(w, '/note/send', { token: 'x'.repeat(43) });
    expect(sent.status).toBe(403);
    expect(existsSync(w.notesDir)).toBe(false);
    await w.close();
  });

  it('the page for another project shows the note box as the switched-off preview, not as a form', async () => {
    const w = await noteWorld('projectos');
    const page = (await getPage(w)).body;
    expect(page).not.toContain('action="/note/review"');
    expect(page).toContain('Notes are kept on the owner desk only');
    await w.close();
  });
});
