/**
 * The note store on its own (UI-2a N6, N7, N9): the words rules, the chain that refuses a changed, removed, reordered or
 * foreign record as a whole, the one write hand that creates a file only inside the tenant's notes folder, and the two
 * create outcomes (not saved, and uncertain: the file is there though the create said no).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { nodeSystem, type System } from '../src/system.js';
import {
  checkWords,
  NOTE_RECORDED_LINE,
  NOTES_UNREADABLE,
  newNoteRef,
  newestNotes,
  noteHashOf,
  noteWriterOf,
  readNotes,
  recordNote,
  type NoteRecord,
} from '../src/notes/noteStore.js';
import { cleanupScratch, scratch, TENANT } from './support/uiWorld.js';

afterAll(cleanupScratch);

const AT = '2026-12-27T10:00:00.000Z';

function freshRoot(label: string): string {
  const root = scratch(label);
  mkdirSync(join(root, '.projectops'), { recursive: true });
  return root;
}

/** A record written the way the store writes one, so a test can change exactly one thing. */
function recordFor(seq: number, words: string, prevHash: string | null, at = AT): NoteRecord {
  const body = { schemaVersion: 1 as const, tenantId: TENANT, seq, ref: newNoteRef(), at, by: 'owner-page' as const, words, prevHash };
  return { ...body, hash: noteHashOf(body) };
}

function putNote(root: string, n: NoteRecord, name = `${String(n.seq).padStart(6, '0')}.json`): void {
  const dir = join(root, '.projectops', 'notes', TENANT);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), `${JSON.stringify(n, null, 2)}\n`);
}

describe('N6: the words are checked, and kept exactly', () => {
  it('CRLF becomes LF and nothing else changes', () => {
    expect(checkWords('a\r\n  b\t\r\n')).toEqual({ ok: true, words: 'a\n  b\t\n' });
  });

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['over 2000 characters', 'x'.repeat(2001)],
    ['over 60 lines', Array.from({ length: 61 }, () => 'l').join('\n')],
    ['a control character', 'a\u0001'],
    ['a bidi override', '\u202e'],
    ['an invisible character', 'a\ufeffb'],
    ['a lone carriage return', 'a\rb'],
  ])('%s is refused', (_name, text) => {
    expect(checkWords(text).ok).toBe(false);
  });

  it('counts characters, not UTF-16 units: 2000 emoji-free letters are accepted and 2001 are refused', () => {
    expect(checkWords('a'.repeat(2000)).ok).toBe(true);
    expect(checkWords('a'.repeat(2001)).ok).toBe(false);
  });
});

describe('the chain: a changed, removed, reordered, foreign or unreadable record refuses the whole list', () => {
  it('an empty or missing folder is an empty, readable list', () => {
    expect(readNotes(nodeSystem, freshRoot('notes-empty'), TENANT)).toEqual({ ok: true, notes: [] });
  });

  it('a chain of three reads in order, and the newest come first', () => {
    const root = freshRoot('notes-chain');
    const a = recordFor(1, 'one', null);
    const b = recordFor(2, 'two', a.hash);
    const c = recordFor(3, 'three', b.hash);
    putNote(root, a);
    putNote(root, b);
    putNote(root, c);
    const read = readNotes(nodeSystem, root, TENANT);
    expect(read.ok).toBe(true);
    if (read.ok) expect(newestNotes(read.notes).map((n) => n.words)).toEqual(['three', 'two', 'one']);
  });

  it('a record whose words were changed is refused: its own hash no longer matches', () => {
    const root = freshRoot('notes-changed');
    const a = recordFor(1, 'original', null);
    putNote(root, { ...a, words: 'changed' });
    expect(readNotes(nodeSystem, root, TENANT)).toEqual({ ok: false, reason: NOTES_UNREADABLE });
  });

  it('a record with a broken link to the one before is refused', () => {
    const root = freshRoot('notes-link');
    const a = recordFor(1, 'one', null);
    putNote(root, a);
    putNote(root, recordFor(2, 'two', 'sha256:' + '0'.repeat(64)));
    expect(readNotes(nodeSystem, root, TENANT).ok).toBe(false);
  });

  it('a gap in the numbers is refused (a record removed from the middle)', () => {
    const root = freshRoot('notes-gap');
    const a = recordFor(1, 'one', null);
    const b = recordFor(2, 'two', a.hash);
    const c = recordFor(3, 'three', b.hash);
    putNote(root, a);
    putNote(root, c);
    expect(readNotes(nodeSystem, root, TENANT).ok).toBe(false);
  });

  it('a record under another name than its number is refused (reordered or renamed)', () => {
    const root = freshRoot('notes-rename');
    const a = recordFor(1, 'one', null);
    putNote(root, a, '000002.json');
    expect(readNotes(nodeSystem, root, TENANT).ok).toBe(false);
  });

  it('a record of another tenant is refused', () => {
    const root = freshRoot('notes-tenant');
    const body = { schemaVersion: 1 as const, tenantId: 'other-tenant', seq: 1, ref: newNoteRef(), at: AT, by: 'owner-page' as const, words: 'x', prevHash: null };
    putNote(root, { ...body, hash: noteHashOf(body) });
    expect(readNotes(nodeSystem, root, TENANT).ok).toBe(false);
  });

  it('a stored record whose words could not be shown (a control character) is refused, even with a valid hash', () => {
    const root = freshRoot('notes-control');
    putNote(root, recordFor(1, 'bad\u0007words', null));
    expect(readNotes(nodeSystem, root, TENANT).ok).toBe(false);
  });

  it('a stray file in the notes folder, or a file that is not JSON, refuses the list', () => {
    const root = freshRoot('notes-stray');
    putNote(root, recordFor(1, 'one', null));
    writeFileSync(join(root, '.projectops', 'notes', TENANT, 'readme.txt'), 'x');
    expect(readNotes(nodeSystem, root, TENANT)).toEqual({ ok: false, reason: NOTES_UNREADABLE });
  });

  it('a read that throws is "could not be read", never an empty list', () => {
    const broken = { ...nodeSystem, listDir: () => { throw new Error('boom'); } } as unknown as System;
    expect(readNotes(broken, freshRoot('notes-throw'), TENANT)).toEqual({ ok: false, reason: NOTES_UNREADABLE });
  });
});

describe('the write hand: one note file, created once, inside the tenant notes folder only (N9)', () => {
  it('a recorded note is one new file, and the chain reads it back with the same words', () => {
    const root = freshRoot('notes-write');
    const out = recordNote(nodeSystem, noteWriterOf(nodeSystem, root, TENANT), root, TENANT, 'hello there', AT, newNoteRef());
    expect(out.kind).toBe('saved');
    expect(readdirSync(join(root, '.projectops', 'notes', TENANT))).toEqual(['000001.json']);
    const read = readNotes(nodeSystem, root, TENANT);
    expect(read.ok && read.notes[0]?.words).toBe('hello there');
  });

  it('the writer creates only a sequence-numbered file in the tenant folder, and refuses a number out of range', () => {
    const root = freshRoot('notes-writer');
    const writer = noteWriterOf(nodeSystem, root, TENANT);
    expect(() => writer.create(0, 'x')).toThrow();
    expect(() => writer.create(1.5, 'x')).toThrow();
    expect(() => writer.create(1_000_000, 'x')).toThrow();
    expect(existsSync(join(root, '.projectops', 'notes', TENANT))).toBe(false);
    expect(writer.create(1, 'first')).toBe(true);
    expect(writer.create(1, 'second')).toBe(false);
    expect(readFileSync(join(root, '.projectops', 'notes', TENANT, '000001.json'), 'utf8')).toBe('first');
  });

  it('a create that says no and leaves no file is "not saved"', () => {
    const root = freshRoot('notes-nosave');
    const refusing = { ...nodeSystem, createExclusive: () => false } as unknown as System;
    const out = recordNote(refusing, noteWriterOf(refusing, root, TENANT), root, TENANT, 'x', AT, newNoteRef());
    expect(out.kind).toBe('not-saved');
    expect(NOTE_RECORDED_LINE).toContain('recorded');
  });

  it('a create that says no but leaves the file is "uncertain": it cannot be told whether the note was saved', () => {
    const root = freshRoot('notes-uncertain');
    const half = { ...nodeSystem, createExclusive: (p: string, c: string) => { nodeSystem.createExclusive(p, c); return false; } } as unknown as System;
    const out = recordNote(half, noteWriterOf(half, root, TENANT), root, TENANT, 'x', AT, newNoteRef());
    expect(out.kind).toBe('uncertain');
  });

  it('a broken chain writes nothing: the create is never reached', () => {
    const root = freshRoot('notes-broken-write');
    putNote(root, recordFor(1, 'one', 'sha256:' + '1'.repeat(64)));
    let created = 0;
    const counting = { ...nodeSystem, createExclusive: (p: string, c: string) => { created += 1; return nodeSystem.createExclusive(p, c); } } as unknown as System;
    const out = recordNote(counting, noteWriterOf(counting, root, TENANT), root, TENANT, 'two', AT, newNoteRef());
    expect(out.kind).toBe('unreadable');
    expect(created).toBe(0);
  });
});
