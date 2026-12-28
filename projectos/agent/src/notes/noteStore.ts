/**
 * THE OWNER'S NOTES (UI-2a amendment 1). A note the owner sends from the page is kept in its own store, apart from the
 * inbox. It is NOT a card: no inbox record is made, no payload type is added, and nothing in the decision code (count,
 * decide, expire, void, the inbox list) reads this folder. A note asks for nothing and starts nothing.
 *
 *   .projectops/notes/<tenant>/000001.json, 000002.json, ...   one file per note, written once, never rewritten
 *
 * EACH RECORD CARRIES THE HASH OF THE ONE BEFORE IT (`prevHash`), and its own hash over every other field. So a record
 * that is changed, removed from the middle, renamed or moved out of order is detected on read, and the whole list is
 * refused (never a partial list). STATED LIMIT: removing the newest record leaves a chain that still verifies; nothing
 * in this folder detects that, and the committed history (if the owner commits the desk) is where it would show.
 *
 * TWO HANDS, KEPT APART:
 *   * READ: `readNotes` takes any System with `listDir` and `readText`. The page passes its narrowed, read-only System.
 *   * WRITE: `noteWriterOf` is the one write capability. It can create a file ONLY inside this tenant's notes folder,
 *     named by a sequence number, and it never overwrites (the filesystem decides `wx`). Nothing else holds a writer.
 *
 * WORDS (N6): CRLF becomes LF; 1 to 2,000 characters and at most 60 lines, not empty or only spaces; a control,
 * direction-override or invisible character is refused with a plain reason. Otherwise the words are kept exactly.
 */
import { createHash, randomBytes } from 'node:crypto';
import { inbox as core } from '@projectos/core';
import { join, projectopsDir } from '../context.js';
import type { System } from '../system.js';
import { UNSAFE_MULTI_TEST } from '../ui/text.js';

export const NOTE_MAX_CHARS = 2000;
export const NOTE_MAX_LINES = 60;
/** How many of the newest notes the page shows. */
export const NOTES_SHOWN = 20;
/** The most note files the page reads in full. More than this is "could not be read", never a partial list. */
export const NOTE_FILES_MAX = 2000;
/** The same words within this many milliseconds are refused as a duplicate. */
export const NOTE_DUPLICATE_MS = 60_000;
/** Who a note is recorded as: the page, never a person. */
export const NOTE_BY = 'owner-page';
/** The line a recorded note shows, on the confirmation and under Your notes. Fixed words. */
export const NOTE_RECORDED_LINE = 'This note has been recorded. Nothing has been started from it.';
/** The one line shown whenever the notes cannot be read in full. No partial list is ever shown with it. */
export const NOTES_UNREADABLE = 'notes could not be read';

export type WordsCheck = { readonly ok: true; readonly words: string } | { readonly ok: false; readonly reason: string };

/** The owner's words, checked (N6). The words are kept exactly: no trimming and no rewriting, only CRLF becomes LF. */
export function checkWords(raw: string): WordsCheck {
  const words = raw.replace(/\r\n/g, '\n');
  if (words.trim() === '') return { ok: false, reason: 'the note is empty' };
  if ([...words].length > NOTE_MAX_CHARS) return { ok: false, reason: `the note is longer than ${NOTE_MAX_CHARS} characters` };
  if (words.split('\n').length > NOTE_MAX_LINES) return { ok: false, reason: `the note has more than ${NOTE_MAX_LINES} lines` };
  if (UNSAFE_MULTI_TEST.test(words)) {
    return { ok: false, reason: 'it holds a character that cannot be shown exactly (a control, a direction mark or an invisible character)' };
  }
  return { ok: true, words };
}

export interface NoteRecord {
  readonly schemaVersion: 1;
  readonly tenantId: string;
  readonly seq: number;
  readonly ref: string;
  readonly at: string;
  readonly by: typeof NOTE_BY;
  readonly words: string;
  readonly prevHash: string | null;
  readonly hash: string;
}

const FILE = /^(\d{6})\.json$/;
const REF = /^note_[0-9a-f]{32}$/;
const padded = (seq: number): string => `${String(seq).padStart(6, '0')}.json`;

export function notesFolder(root: string, tenant: string): string {
  return join(projectopsDir(root), 'notes', tenant);
}

/** The hash of a record's fields, every field except its own hash. */
export function noteHashOf(body: Omit<NoteRecord, 'hash'>): string {
  return `sha256:${createHash('sha256').update(core.canonicalJson(body), 'utf8').digest('hex')}`;
}

/** A new unique reference for a note: 128 random bits. */
export function newNoteRef(): string {
  return `note_${randomBytes(16).toString('hex')}`;
}

export type NotesRead = { readonly ok: true; readonly notes: readonly NoteRecord[] } | { readonly ok: false; readonly reason: string };

/** One record, judged. Returns the record, or a plain reason with the record number only (never file text). */
function recordOf(text: string | null, tenant: string, seq: number, prevHash: string | null): NoteRecord | string {
  const at = `note ${seq}`;
  if (text === null) return `${at} could not be read`;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return `${at} is not a readable record`;
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return `${at} is not a readable record`;
  const o = v as Record<string, unknown>;
  if (o['schemaVersion'] !== 1) return `${at} is not schema version 1`;
  if (o['tenantId'] !== tenant) return `${at} belongs to another tenant`;
  if (o['seq'] !== seq) return `${at} holds another number`;
  if (typeof o['ref'] !== 'string' || !REF.test(o['ref'])) return `${at} has no valid reference`;
  if (typeof o['at'] !== 'string' || core.utcInstantMs(o['at']) === null) return `${at} has no exact UTC time`;
  if (o['by'] !== NOTE_BY) return `${at} was not recorded by the page`;
  if (typeof o['words'] !== 'string') return `${at} holds no words`;
  const again = checkWords(o['words']);
  if (!again.ok || again.words !== o['words']) return `${at} holds words that cannot be shown exactly`;
  if (o['prevHash'] !== prevHash) return `${at} does not follow the note before it`;
  if (typeof o['hash'] !== 'string') return `${at} has no hash`;
  const { hash, ...body } = o as Record<string, unknown> & { hash: unknown };
  if (noteHashOf(body as Omit<NoteRecord, 'hash'>) !== hash) return `${at} has been changed`;
  return o as unknown as NoteRecord;
}

/**
 * Every note of this tenant, in order, with the chain checked from the first note to the last. Any failure refuses the
 * WHOLE list: the caller shows NOTES_UNREADABLE and no note at all.
 */
export function readNotes(sys: System, root: string, tenant: string): NotesRead {
  const dir = notesFolder(root, tenant);
  let names: string[];
  try {
    names = [...sys.listDir(dir)];
  } catch {
    return { ok: false, reason: NOTES_UNREADABLE };
  }
  if (names.length > NOTE_FILES_MAX) return { ok: false, reason: NOTES_UNREADABLE };
  if (names.some((n) => !FILE.test(n))) return { ok: false, reason: NOTES_UNREADABLE };
  names.sort();
  const notes: NoteRecord[] = [];
  let prevHash: string | null = null;
  for (const [i, name] of names.entries()) {
    const seq = i + 1;
    if (name !== padded(seq)) return { ok: false, reason: NOTES_UNREADABLE };
    const judged = recordOf(sys.readText(join(dir, name)), tenant, seq, prevHash);
    if (typeof judged === 'string') return { ok: false, reason: NOTES_UNREADABLE };
    notes.push(judged);
    prevHash = judged.hash;
  }
  return { ok: true, notes };
}

/** The newest notes, newest first, up to the page's limit. */
export function newestNotes(notes: readonly NoteRecord[]): readonly NoteRecord[] {
  return notes.slice(-NOTES_SHOWN).reverse();
}

/**
 * THE WRITE HAND. Creates one note file in this tenant's notes folder, by sequence number, and never overwrites. Nothing
 * else in the agent holds this capability; the page reaches it only through `recordNote`.
 */
export interface NoteWriter {
  create(seq: number, content: string): boolean;
  exists(seq: number): boolean;
}

export function noteWriterOf(sys: System, root: string, tenant: string): NoteWriter {
  const dir = notesFolder(root, tenant);
  const pathOf = (seq: number): string => {
    if (!Number.isSafeInteger(seq) || seq < 1 || seq > 999_999) throw new Error('a note number out of range');
    return join(dir, padded(seq));
  };
  return {
    create: (seq, content) => sys.createExclusive(pathOf(seq), content),
    exists: (seq) => sys.exists(pathOf(seq)),
  };
}

export type RecordOutcome =
  | { readonly kind: 'saved'; readonly note: NoteRecord }
  | { readonly kind: 'unreadable'; readonly reason: string }
  | { readonly kind: 'duplicate' }
  | { readonly kind: 'not-saved' }
  | { readonly kind: 'uncertain' };

/**
 * Record one note: read and check the whole chain first (a broken chain writes nothing), refuse the same words within the
 * duplicate window, then create the next record. If the create fails, the file is looked for: if it is there the outcome is
 * `uncertain` (it cannot be told whether it was saved), otherwise `not-saved`.
 */
export function recordNote(sys: System, writer: NoteWriter, root: string, tenant: string, words: string, at: string, ref: string): RecordOutcome {
  if (core.utcInstantMs(at) === null) return { kind: 'not-saved' };
  const chain = readNotes(sys, root, tenant);
  if (!chain.ok) return { kind: 'unreadable', reason: chain.reason };
  const last = chain.notes[chain.notes.length - 1];
  if (last !== undefined && last.words === words && Math.abs(Date.parse(at) - Date.parse(last.at)) < NOTE_DUPLICATE_MS) return { kind: 'duplicate' };
  const seq = (last?.seq ?? 0) + 1;
  const body: Omit<NoteRecord, 'hash'> = { schemaVersion: 1, tenantId: tenant, seq, ref, at, by: NOTE_BY, words, prevHash: last?.hash ?? null };
  const note: NoteRecord = { ...body, hash: noteHashOf(body) };
  if (!writerCreate(writer, seq, `${JSON.stringify(note, null, 2)}\n`)) {
    return writer.exists(seq) ? { kind: 'uncertain' } : { kind: 'not-saved' };
  }
  return { kind: 'saved', note };
}

function writerCreate(writer: NoteWriter, seq: number, content: string): boolean {
  try {
    return writer.create(seq, content);
  } catch {
    return false;
  }
}
