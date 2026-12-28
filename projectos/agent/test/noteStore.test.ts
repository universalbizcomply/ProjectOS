/**
 * The note store on its own (UI-2a N6, N7, N9): the words rules, the chain that refuses a changed, removed, reordered or
 * foreign record as a whole, the one write hand that creates a file only inside the tenant's notes folder, and the two
 * create outcomes (not saved, and uncertain: the file is there though the create said no).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { rmSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { nodeSystem, type ExclusiveCreate, type System } from '../src/system.js';
import {
  checkWords,
  NOTE_RECORDED_LINE,
  NOTE_FILES_MAX,
  NOTES_UNREADABLE,
  newNoteRef,
  NoteTail,
  newestNotes,
  noteHashOf,
  noteWriterOf,
  readNotes,
  recordNote,
  type NoteRecord,
} from '../src/notes/noteStore.js';
import { cleanupScratch, scratch, TENANT } from './support/uiWorld.js';

const at = (ms: number): string => new Date(Date.parse(AT) + ms).toISOString();
/** The real checked create, for the wrappers that count or interfere before it. */
const realChecked = (p: string, c: string): ExclusiveCreate => (nodeSystem.createExclusiveChecked as NonNullable<System['createExclusiveChecked']>)(p, c);

afterAll(cleanupScratch);

const AT = '2026-12-27T10:00:00.000Z';
const padded = (seq: number): string => `${String(seq).padStart(6, '0')}.json`;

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

  it('a record whose words were changed is refused: its own hash no longer matches, and the page names the file', () => {
    const root = freshRoot('notes-changed');
    const a = recordFor(1, 'original', null);
    putNote(root, { ...a, words: 'changed' });
    const read = readNotes(nodeSystem, root, TENANT);
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.reason).toContain(`${NOTES_UNREADABLE}: the file 000001.json`);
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
    const read = readNotes(nodeSystem, root, TENANT);
    expect(read.ok).toBe(false);
    // A stray name is never echoed: the reason is the plain line, with no file name in it.
    if (!read.ok) expect(read.reason).toBe(NOTES_UNREADABLE);
    if (!read.ok) expect(read.reason).not.toContain('readme.txt');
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
    expect(writer.create(0, 'x')).toBe('unsafe');
    expect(writer.create(1.5, 'x')).toBe('unsafe');
    expect(writer.create(2001, 'x')).toBe('unsafe');
    expect(existsSync(join(root, '.projectops', 'notes', TENANT))).toBe(false);
    expect(writer.create(1, 'first')).toBe('created');
    expect(writer.create(1, 'second')).toBe('unsafe');
    expect(readFileSync(join(root, '.projectops', 'notes', TENANT, '000001.json'), 'utf8')).toBe('first');
  });

  it('a create that says no and leaves no file is "not saved"', () => {
    const root = freshRoot('notes-nosave');
    const refusing = { ...nodeSystem, createExclusiveChecked: () => 'failed' } as unknown as System;
    const out = recordNote(refusing, noteWriterOf(refusing, root, TENANT), root, TENANT, 'x', AT, newNoteRef());
    expect(out.kind).toBe('not-saved');
    expect(NOTE_RECORDED_LINE).toContain('recorded');
  });

  it('a create that says no and leaves a file that cannot be removed is "uncertain": the file is named as left, not hidden', () => {
    const root = freshRoot('notes-uncertain');
    const half = { ...nodeSystem, createExclusiveChecked: (p: string, c: string) => { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, c); return 'partial' as const; }, removeFile: () => false } as unknown as System;
    const out = recordNote(half, noteWriterOf(half, root, TENANT), root, TENANT, 'x', AT, newNoteRef());
    expect(out.kind).toBe('uncertain');
  });

  it('a broken chain writes nothing: the create is never reached', () => {
    const root = freshRoot('notes-broken-write');
    putNote(root, recordFor(1, 'one', 'sha256:' + '1'.repeat(64)));
    let created = 0;
    const counting = { ...nodeSystem, createExclusiveChecked: (p: string, c: string) => { created += 1; return realChecked(p, c); } } as unknown as System;
    const out = recordNote(counting, noteWriterOf(counting, root, TENANT), root, TENANT, 'two', AT, newNoteRef());
    expect(out.kind).toBe('unreadable');
    expect(created).toBe(0);
  });
});

describe('F2: the clean-up of a torn file is tried once more; a file left behind is named as uncertain', () => {
  it('removal that fails twice leaves the file, and the outcome names it', () => {
    const root = freshRoot('notes-f2-twice');
    let removals = 0;
    const sys = {
      ...nodeSystem,
      createExclusiveChecked: (p: string, c: string) => { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, c.slice(0, 5)); return 'partial' as const; },
      removeFile: () => { removals += 1; return false; },
    } as unknown as System;
    const out = recordNote(sys, noteWriterOf(sys, root, TENANT), root, TENANT, 'x', AT, newNoteRef());
    expect(out).toEqual({ kind: 'uncertain', file: '000001.json' });
    expect(removals).toBe(2);
    expect(existsSync(join(root, '.projectops', 'notes', TENANT, '000001.json'))).toBe(true);
  });

  it('removal that fails once and then succeeds is a clean not-saved, with no file left', () => {
    const root = freshRoot('notes-f2-once');
    let removals = 0;
    const sys = {
      ...nodeSystem,
      createExclusiveChecked: (p: string, c: string) => { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, c.slice(0, 5)); return 'partial' as const; },
      removeFile: (p: string) => { removals += 1; return removals === 1 ? false : nodeSystem.removeFile(p); },
    } as unknown as System;
    const out = recordNote(sys, noteWriterOf(sys, root, TENANT), root, TENANT, 'x', AT, newNoteRef());
    expect(out.kind).toBe('not-saved');
    expect(removals).toBe(2);
    expect(existsSync(join(root, '.projectops', 'notes', TENANT, '000001.json'))).toBe(false);
  });
});

describe('F1: the replacement character is refused by the words check', () => {
  it('a note holding U+FFFD is refused with a plain reason', () => {
    const checked = checkWords('a\uFFFDb');
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.reason).toContain('U+FFFD');
  });
});

describe('M4: a failed create leaves nothing behind, and removes only the file that same call made', () => {
  it('a create that writes part of the file and then fails leaves no file, and the outcome is not saved', () => {
    const root = freshRoot('notes-partial');
    const partial = { ...nodeSystem, createExclusiveChecked: (p: string, c: string) => { writeFileSync(p, c.slice(0, 20)); return 'partial' as const; } } as unknown as System;
    const out = recordNote(partial, noteWriterOf(partial, root, TENANT), root, TENANT, 'x', AT, newNoteRef());
    expect(out.kind).toBe('not-saved');
    expect(existsSync(join(root, '.projectops', 'notes', TENANT, '000001.json'))).toBe(false);
  });

  it('the removal is for the one file the call named, and nothing else in the folder is touched', () => {
    const root = freshRoot('notes-only-own');
    const folder = join(root, '.projectops', 'notes', TENANT);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'keep.txt'), 'mine');
    const removed: string[] = [];
    const sys = {
      ...nodeSystem,
      createExclusiveChecked: (p: string, c: string) => { writeFileSync(p, c.slice(0, 5)); return 'partial' as const; },
      removeFile: (p: string) => { removed.push(p); return nodeSystem.removeFile(p); },
    } as unknown as System;
    expect(noteWriterOf(sys, root, TENANT).create(1, 'a whole note')).toBe('failed');
    expect(removed).toEqual([join(folder, '000001.json')]);
    expect(readFileSync(join(folder, 'keep.txt'), 'utf8')).toBe('mine');
  });

  it('a name taken between the check and the create is left exactly as it is, is not removed, and the outcome is not saved (UI-2a M4)', () => {
    const root = freshRoot('notes-race');
    const folder = join(root, '.projectops', 'notes', TENANT);
    mkdirSync(folder, { recursive: true });
    const removed: string[] = [];
    const sys = {
      ...nodeSystem,
      createExclusiveChecked: (p: string, c: string) => {
        // Another writer takes the name after the check and before this create.
        writeFileSync(p, 'OTHER');
        return realChecked(p, c);
      },
      removeFile: (p: string) => { removed.push(p); return nodeSystem.removeFile(p); },
    } as unknown as System;
    const out = recordNote(sys, noteWriterOf(sys, root, TENANT), root, TENANT, 'x', AT, newNoteRef());
    expect(out.kind).toBe('not-saved');
    expect(readFileSync(join(folder, '000001.json'), 'utf8')).toBe('OTHER');
    expect(removed).toEqual([]);
  });

  it('a file already at the number is never removed or written over', () => {
    const root = freshRoot('notes-existing');
    putNote(root, recordFor(1, 'old', null));
    const folder = join(root, '.projectops', 'notes', TENANT);
    const before = readFileSync(join(folder, '000001.json'), 'utf8');
    const removed: string[] = [];
    const sys = { ...nodeSystem, removeFile: (p: string) => { removed.push(p); return nodeSystem.removeFile(p); } } as unknown as System;
    expect(noteWriterOf(sys, root, TENANT).create(1, 'new')).toBe('unsafe');
    expect(removed).toEqual([]);
    expect(readFileSync(join(folder, '000001.json'), 'utf8')).toBe(before);
  });
});

describe('M1: the note folder is read and written only inside the checkout, through real folders', () => {
  it('a junction at the tenant folder: the writer refuses, and nothing is written outside the checkout', () => {
    const root = freshRoot('notes-junction-tenant');
    const outside = scratch('notes-outside-tenant');
    mkdirSync(join(root, '.projectops', 'notes'), { recursive: true });
    symlinkSync(outside, join(root, '.projectops', 'notes', TENANT), 'junction');
    expect(noteWriterOf(nodeSystem, root, TENANT).create(1, 'x')).toBe('unsafe');
    expect(readdirSync(outside)).toEqual([]);
  });

  it('a tenant id that is not valid writes nothing and is not read', () => {
    const root = freshRoot('notes-bad-tenant');
    const bad = '../escape';
    expect(noteWriterOf(nodeSystem, root, bad).create(1, 'x')).toBe('unsafe');
    expect(readNotes(nodeSystem, root, bad).ok).toBe(false);
    expect(existsSync(join(root, '.projectops', 'escape'))).toBe(false);
  });
});

describe('M3: a running page sees the newest note removed (the tail)', () => {
  it('with the tail, a store that ends earlier than the newest note this process saw is refused', () => {
    const root = freshRoot('notes-tail');
    const tail = new NoteTail();
    const writer = noteWriterOf(nodeSystem, root, TENANT);
    expect(recordNote(nodeSystem, writer, root, TENANT, 'first note', at(0), newNoteRef(), tail).kind).toBe('saved');
    expect(recordNote(nodeSystem, writer, root, TENANT, 'second note', at(120_000), newNoteRef(), tail).kind).toBe('saved');
    rmSync(join(root, '.projectops', 'notes', TENANT, '000002.json'));
    const seen = readNotes(nodeSystem, root, TENANT, tail);
    expect(seen.ok).toBe(false);
    // Stated residual: a page that is not running (no tail) reads the shorter list without noticing.
    const fresh = readNotes(nodeSystem, root, TENANT);
    expect(fresh.ok && fresh.notes.length).toBe(1);
  });
});

describe('M5: note 2,001 is refused, and a full store is never written past what it reads', () => {
  it('a store of 2,000 notes refuses the next note, and writes nothing', () => {
    const root = freshRoot('notes-full');
    const files = new Map<string, string>();
    let prev: string | null = null;
    for (let seq = 1; seq <= NOTE_FILES_MAX; seq += 1) {
      const n = recordFor(seq, `note ${seq}`, prev, at(seq * 1000));
      files.set(padded(seq), JSON.stringify(n));
      prev = n.hash;
    }
    const names = [...files.keys()];
    let created = 0;
    const sys = {
      ...nodeSystem,
      listDir: () => names,
      readText: (p: string) => files.get(basename(p)) ?? null,
      createExclusiveChecked: () => { created += 1; return 'created' as const; },
    } as unknown as System;
    const out = recordNote(sys, noteWriterOf(sys, root, TENANT), root, TENANT, 'one more', at(9_999_999), newNoteRef());
    expect(out.kind).toBe('store-full');
    expect(created).toBe(0);
  });

  it('a folder with more than 2,000 note files is not read at all', () => {
    const names = Array.from({ length: NOTE_FILES_MAX + 1 }, (_, i) => padded(i + 1));
    const sys = { ...nodeSystem, listDir: () => names } as unknown as System;
    expect(readNotes(sys, freshRoot('notes-over'), TENANT).ok).toBe(false);
  });
});

describe('M6: the same words within 60 seconds are a duplicate of ANY note, not only the last one', () => {
  it('A, then B, then A again within a minute: the third is refused as a duplicate', () => {
    const root = freshRoot('notes-aba');
    const writer = noteWriterOf(nodeSystem, root, TENANT);
    const send = (words: string, ms: number) => recordNote(nodeSystem, writer, root, TENANT, words, at(ms), newNoteRef()).kind;
    expect(send('A', 0)).toBe('saved');
    expect(send('B', 10_000)).toBe('saved');
    expect(send('A', 20_000)).toBe('duplicate');
    expect(send('A', 70_000)).toBe('saved');
  });
});
