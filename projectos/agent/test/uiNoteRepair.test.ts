/**
 * The page's note behaviour after the verification repair (UI-2a M3, M7, M8, M9, M10), over the real server: a running page
 * that sees its newest note removed, HEAD never taking the one-time notice, a form body that is not UTF-8, the recorded line
 * only beside a listed note, and the refused-request counter counting every refusal.
 */
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { NOTE_RECORDED_LINE } from '../src/notes/noteStore.js';
import { getPage, noteWorld, post, request, tokenOf, type NoteWorld, type Reply } from './support/noteWorld.js';
import { cleanupScratch } from './support/uiWorld.js';

vi.setConfig({ testTimeout: 60_000 });
afterAll(cleanupScratch);

const worlds: NoteWorld[] = [];
async function world(): Promise<NoteWorld> {
  const w = await noteWorld();
  worlds.push(w);
  return w;
}
afterEach(async () => {
  for (const w of worlds.splice(0)) await w.close();
});

/** Review then send one note, as the browser does. Returns the send's reply. */
async function sendNote(w: NoteWorld, words: string): Promise<Reply> {
  const reviewed = await post(w, '/note/review', { words });
  const token = tokenOf(reviewed.body) ?? '';
  return post(w, '/note/send', { token });
}

const notesFolder = (w: NoteWorld): string => join(w.root, '.projectops', 'notes', w.tenant);

describe('M3: a running page sees its newest note removed, and refuses the list', () => {
  it('after a note file is removed from the end, the page says the notes could not be read and lists no note', async () => {
    const w = await world();
    expect((await sendNote(w, 'first note')).status).toBe(303);
    w.clock.t += 120_000;
    expect((await sendNote(w, 'second note')).status).toBe(303);
    expect((await getPage(w)).body).toContain('first note');
    rmSync(join(notesFolder(w), '000002.json'));
    const page = (await getPage(w)).body;
    expect(page).toContain('notes could not be read');
    expect(page).not.toContain('first note');
    expect(page).not.toContain('Nothing needs you.');
  });
});

describe('M7: HEAD never takes the one-time confirmation', () => {
  it('a HEAD request after a send leaves the confirmation for the next page the owner is shown', async () => {
    const w = await world();
    expect((await sendNote(w, 'a note to keep')).status).toBe(303);
    const head = await request(w.port, 'HEAD', '/', null, { key: w.key });
    expect(head.status).toBe(200);
    const shown = (await getPage(w)).body;
    expect(shown).toContain(`<p class="banner ok" role="status">${NOTE_RECORDED_LINE}</p>`);
  });
});

describe('M8: a form body that is not valid UTF-8 is refused, not changed', () => {
  it('a review body with bytes that are not UTF-8 is refused with 403 and nothing is kept', async () => {
    const w = await world();
    const body = Buffer.concat([Buffer.from('words='), Buffer.from([0x61, 0xff, 0xfe, 0x62])]);
    const reply = await request(w.port, 'POST', '/note/review', body, { key: w.key });
    expect(reply.status).toBe(403);
    expect(reply.body).not.toContain('\uFFFD');
    expect(reply.body).not.toContain('Check your note');
  });
});

describe('M9: the recorded line appears only beside a listed note', () => {
  it('a fresh store shows no recorded line at all', async () => {
    const w = await world();
    expect((await getPage(w)).body).not.toContain(NOTE_RECORDED_LINE);
  });

  it('a store that can no longer be read shows no recorded line and no confirmation, even right after a send', async () => {
    const w = await world();
    expect((await sendNote(w, 'a note before the damage')).status).toBe(303);
    writeFileSync(join(notesFolder(w), '000001.json'), 'not a note at all');
    const page = (await getPage(w)).body;
    expect(page).toContain('notes could not be read');
    expect(page).not.toContain(NOTE_RECORDED_LINE);
    expect(page).not.toContain('role="status"');
  });
});

describe('M10: the refused-request counter counts every refusal', () => {
  it('no key, wrong key, wrong host, wrong method, an unknown POST path, and a bad Origin each count once', async () => {
    const w = await world();
    const statuses: number[] = [];
    const note = async (r: Promise<Reply>): Promise<void> => {
      statuses.push((await r).status);
    };
    await note(request(w.port, 'GET', '/', null, {}));
    await note(request(w.port, 'GET', '/', null, { key: 'not-the-key' }));
    await note(request(w.port, 'GET', '/', null, { key: w.key, host: `localhost:${w.port}` }));
    await note(request(w.port, 'PUT', '/', 'x', { key: w.key }));
    await note(request(w.port, 'POST', '/elsewhere', 'x=1', { key: w.key }));
    await note(post(w, '/note/review', { words: 'hello' }, { origin: 'http://localhost:1' }));
    const refused = statuses.filter((s) => s >= 400).length;
    expect(refused).toBe(6);
    expect((await getPage(w)).body).toContain(`refused requests since start: ${refused}`);
  });

  it('every refusal of the wrong-key lockout counts too, including the 429s', async () => {
    let now = 1_000_000;
    const { startUiServer } = await import('../src/ui/server.js');
    const { createPage } = await import('../src/ui/page.js');
    const { nodeSystem } = await import('../src/system.js');
    const w = await world();
    const page = createPage({ sys: nodeSystem, root: w.root, source: { installRoot: w.inst.root, stateDir: w.inst.stateDir }, refreshMs: 0, clock: () => now });
    const handle = await startUiServer({ port: 0, app: page, clock: () => now });
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 12; i += 1) statuses.push((await request(handle.port, 'GET', '/', null, { key: `wrong-${i}` })).status);
      statuses.push((await request(handle.port, 'GET', '/', null, { key: handle.key })).status);
      expect(statuses).toContain(429);
      const refused = statuses.filter((s) => s >= 400).length;
      now += 61_000;
      const shown = await request(handle.port, 'GET', '/', null, { key: handle.key });
      expect(shown.status).toBe(200);
      expect(shown.body).toContain(`refused requests since start: ${refused}`);
    } finally {
      await handle.close();
    }
  });
});
