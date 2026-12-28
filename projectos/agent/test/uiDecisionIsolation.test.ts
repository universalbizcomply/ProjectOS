/**
 * The decision code never reads the notes (UI-2a amendment 1): the inbox batch, its count and minutes, the `inbox list`
 * output and the inbox bytes are identical before and after notes are sent from the page. Notes sit in their own store.
 */
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { inbox } from '../src/commands/inbox.js';
import { nodeSystem } from '../src/system.js';
import { loadAllCards } from '../src/inboxStore.js';
import { inbox as core } from '@projectos/core';
import { getPage, noteWorld, post, tokenOf, treeBytes, type NoteWorld } from './support/noteWorld.js';
import { cleanupScratch, ctxFor, fixedClock, NOW, TENANT } from './support/uiWorld.js';
import { join } from 'node:path';

vi.setConfig({ testTimeout: 60_000 });
afterAll(cleanupScratch);

const worlds: NoteWorld[] = [];
afterEach(async () => {
  for (const w of worlds.splice(0)) await w.close();
});

/** What the decision code shows, read through its own functions: the batch, the count, the minutes, and the list. */
function decisionView(w: NoteWorld): { readonly batch: string; readonly header: string; readonly ids: readonly string[]; readonly list: readonly string[]; readonly inbox: string } {
  const ctx = ctxFor(w.root, w.inst, fixedClock());
  const all = loadAllCards(nodeSystem, w.root, TENANT);
  if (!all.ok) throw new Error('the inbox could not be read');
  const batch = core.assembleBatch(all.value, TENANT, NOW);
  const list = inbox(ctx, {}, ['list']);
  return {
    // The WHOLE batch, every field, in canonical form (UI-2a M12): nothing about it may move when a note is sent.
    batch: core.canonicalJson(batch),
    header: batch.header,
    ids: batch.cards.map((c) => c.id),
    list: [...list.lines, `code ${list.code}`],
    inbox: treeBytes(join(w.root, '.projectops', 'inbox')),
  };
}

describe('the decision code is unchanged by notes', () => {
  it('the batch, the count, the minutes, the inbox list and the inbox bytes are identical before and after notes are sent', async () => {
    const w = await noteWorld();
    worlds.push(w);
    const before = decisionView(w);
    expect(before.ids.length).toBeGreaterThan(0);

    const page = (await getPage(w)).body;
    // The decisions section ends where "Your notes" begins: the notes are a separate section and are compared on their own.
    const decisionsBefore = page.slice(page.indexOf('<section id="decisions"'), page.indexOf('<section id="notes"'));

    // The clock does not move: the decision cards' waiting times are read from it, so they must not change for this test.
    for (const words of ['first note, not a decision', 'second note, not a decision']) {
      const reviewed = await post(w, '/note/review', { words });
      const token = tokenOf(reviewed.body) as string;
      expect((await post(w, '/note/send', { token })).status).toBe(303);
    }

    const after = decisionView(w);
    expect(after).toEqual(before);

    const pageAfter = (await getPage(w)).body;
    const decisionsAfter = pageAfter.slice(pageAfter.indexOf('<section id="decisions"'), pageAfter.indexOf('<section id="notes"'));
    if (decisionsAfter !== decisionsBefore) {
      let i = 0;
      while (decisionsAfter[i] === decisionsBefore[i]) i += 1;
      throw new Error(`the decisions section changed at ${i}: before "${decisionsBefore.slice(i - 80, i + 80)}" after "${decisionsAfter.slice(i - 80, i + 80)}"`);
    }
    // The notes are there, in their own store, and nowhere in the inbox.
    expect(treeBytes(join(w.root, '.projectops', 'notes'))).not.toBe(treeBytes(join(w.root, '.projectops', 'inbox')));
    expect(pageAfter).toContain('first note, not a decision');
  });
});
