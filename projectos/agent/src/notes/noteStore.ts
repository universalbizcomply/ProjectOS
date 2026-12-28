/**
 * THE OWNER'S NOTES (UI-2a amendment 1). A note the owner sends from the page is kept in its own store, apart from the
 * inbox. It is NOT a card: no inbox record is made, no payload type is added, and nothing in the decision code (count,
 * decide, expire, void, the inbox list) reads this folder. A note asks for nothing and starts nothing.
 *
 *   .projectops/notes/<tenant>/000001.json, 000002.json, ...   one file per note, written once, never rewritten
 *
 * EACH RECORD CARRIES THE HASH OF THE ONE BEFORE IT (`prevHash`), and its own hash over every other field. So a record
 * that is changed, removed from the middle, renamed or moved out of order is detected on read, and the whole list is
 * refused (never a partial list). THE NEWEST RECORD is covered by the in-process tail (`NoteTail`): a running page
 * remembers the newest note it has written or read, so a store that later ends earlier, or differently, is refused. A
 * page that is NOT running when the newest note is removed does not detect that: a stated residual, the same limit the
 * uncommitted inbox records have.
 *
 * TWO HANDS, KEPT APART:
 *   * READ: `readNotes` takes a System with `listDir` and `readText`. The page passes the checkout's narrowed System,
 *     which refuses any folder or file on the way that is a link or a junction.
 *   * WRITE: `noteWriterOf` creates one file through `createNoteFileWithin` (narrow.ts), the only write in the agent that
 *     makes a note file. It checks every folder on the way first, creates only a new numbered file, and on a failed
 *     create removes only the file that same call made. Nothing else holds a writer.
 *
 * A TORN FILE (UI-2a F2): one left by a killed process or by a clean-up that failed twice is named by every later read, and
 * a torn file never parses, so it is never read as a note. See narrow.ts for the stated residual.
 *
 * WORDS (N6): CRLF becomes LF; 1 to 2,000 characters and at most 60 lines, not empty or only spaces; a control,
 * direction-override or invisible character is refused with a plain reason. Otherwise the words are kept exactly.
 */
import { createHash, randomBytes } from 'node:crypto';
import { inbox as core, isTenantId } from '@projectos/core';
import { join, projectopsDir } from '../context.js';
import type { System } from '../system.js';
import { createNoteFileWithin, type NoteFileCreate } from '../ui/narrow.js';
import { UNSAFE_MULTI_TEST } from '../ui/text.js';

export const NOTE_MAX_CHARS = 2000;
export const NOTE_MAX_LINES = 60;
/** How many of the newest notes the page shows. */
export const NOTES_SHOWN = 20;
/** The most note files the store holds. A note past this is refused, so the store can never be written past what it reads. */
export const NOTE_FILES_MAX = 2000;
/** The same words within this many milliseconds of ANY note of the store are refused as a duplicate (UI-2a M6). */
export const NOTE_DUPLICATE_MS = 60_000;
/** Who a note is recorded as: the page, never a person. */
export const NOTE_BY = 'owner-page';
/** The project whose checkout is the owner desk. Notes are written only when the served checkout is this project (UI-2a M2). */
export const DESK_PROJECT = 'owner-desk';
/** The line a recorded note shows, beside a listed note. Fixed words. */
export const NOTE_RECORDED_LINE = 'This note has been recorded. Nothing has been started from it.';
/** The line shown whenever the notes cannot be read in full. No partial list is ever shown with it. */
export const NOTES_UNREADABLE = 'notes could not be read';

export type WordsCheck = { readonly ok: true; readonly words: string } | { readonly ok: false; readonly reason: string };

/** The owner's words, checked (N6). The words are kept exactly: no trimming and no rewriting, only CRLF becomes LF. */
export function checkWords(raw: string): WordsCheck {
  const words = raw.replace(/\r\n/g, '\n');
  if (words.trim() === '') return { ok: false, reason: 'the note is empty' };
  // F1: the replacement character is what a decoder writes in place of bytes it could not read. A note never holds one.
  if (words.includes('\uFFFD')) return { ok: false, reason: 'it holds the replacement character (U+FFFD), which cannot be shown exactly' };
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

/**
 * THE TAIL, as this process has seen it (UI-2a M3). The newest note this process has written or read is remembered by its
 * number and hash. A store that later ends earlier, or holds a different record at that number, is not read. A restart
 * forgets the tail: that is the stated residual, not a cross-restart anchor.
 */
export class NoteTail {
  private seen: { readonly folder: string; readonly seq: number; readonly hash: string } | null = null;

  /** Does this store still hold the newest note this process has seen, unchanged? */
  agrees(folder: string, notes: readonly NoteRecord[]): boolean {
    if (this.seen === null || this.seen.folder !== folder) return true;
    const at = notes[this.seen.seq - 1];
    return at !== undefined && at.seq === this.seen.seq && at.hash === this.seen.hash;
  }

  remember(folder: string, note: NoteRecord): void {
    this.seen = { folder, seq: note.seq, hash: note.hash };
  }
}

/** The one line a broken store says, naming the file that broke it. Only a name in the closed NNNNNN.json shape is ever named. */
const brokenAt = (name: string): NotesRead => ({ ok: false, reason: `${NOTES_UNREADABLE}: the file ${name} in the notes folder is not a valid note` });
const unreadable: NotesRead = { ok: false, reason: NOTES_UNREADABLE };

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
 * Every note of this tenant, in order, with the chain checked from the first note to the last, and the tail checked
 * against the newest note this process has seen. Any failure refuses the WHOLE list: the caller shows the reason and no
 * note at all. A broken file is named by its file name.
 */
export function readNotes(sys: System, root: string, tenant: string, tail?: NoteTail): NotesRead {
  if (!isTenantId(tenant)) return unreadable;
  const dir = notesFolder(root, tenant);
  let names: string[];
  try {
    names = [...sys.listDir(dir)];
  } catch {
    return unreadable;
  }
  if (names.length > NOTE_FILES_MAX) return unreadable;
  // A name outside the closed NNNNNN.json shape is refused WITHOUT being echoed: a stray name is never shown on the page.
  if (names.some((n) => !FILE.test(n))) return unreadable;
  names.sort();
  const notes: NoteRecord[] = [];
  let prevHash: string | null = null;
  for (const [i, name] of names.entries()) {
    const seq = i + 1;
    if (name !== padded(seq)) return brokenAt(name);
    const judged = recordOf(sys.readText(join(dir, name)), tenant, seq, prevHash);
    if (typeof judged === 'string') return brokenAt(name);
    notes.push(judged);
    prevHash = judged.hash;
  }
  if (tail !== undefined && !tail.agrees(dir, notes)) return unreadable;
  const newest = notes[notes.length - 1];
  if (tail !== undefined && newest !== undefined) tail.remember(dir, newest);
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
  create(seq: number, content: string): NoteFileCreate;
}

/** The writer for one tenant of one checkout. A tenant id that is not valid, or a number out of range, creates nothing. */
export function noteWriterOf(sys: System, root: string, tenant: string): NoteWriter {
  return {
    create: (seq, content) => {
      if (!isTenantId(tenant) || !Number.isSafeInteger(seq) || seq < 1 || seq > NOTE_FILES_MAX) return 'unsafe';
      return createNoteFileWithin(sys, root, ['.projectops', 'notes', tenant], padded(seq), content);
    },
  };
}

export type RecordOutcome =
  | { readonly kind: 'saved'; readonly note: NoteRecord }
  | { readonly kind: 'unreadable'; readonly reason: string }
  | { readonly kind: 'duplicate' }
  | { readonly kind: 'store-full' }
  | { readonly kind: 'not-saved' }
  /** The file this call made and could not remove. Named to the owner, never hidden. */
  | { readonly kind: 'uncertain'; readonly file: string };

/**
 * Record one note. Read and check the whole chain first (a broken chain writes nothing). Refuse a store that is full, and the
 * same words as ANY note of the last 60 seconds. Then create the next record. A create that fails leaves nothing behind
 * (the writer removes its own file), and is `not-saved`; a file it could not remove is `uncertain`.
 */
export function recordNote(
  readSys: System,
  writer: NoteWriter,
  root: string,
  tenant: string,
  words: string,
  at: string,
  ref: string,
  tail?: NoteTail,
): RecordOutcome {
  if (core.utcInstantMs(at) === null) return { kind: 'not-saved' };
  const chain = readNotes(readSys, root, tenant, tail);
  if (!chain.ok) return { kind: 'unreadable', reason: chain.reason };
  if (chain.notes.length >= NOTE_FILES_MAX) return { kind: 'store-full' };
  const now = Date.parse(at);
  if (chain.notes.some((n) => n.words === words && Math.abs(now - Date.parse(n.at)) < NOTE_DUPLICATE_MS)) return { kind: 'duplicate' };
  const last = chain.notes[chain.notes.length - 1];
  const seq = (last?.seq ?? 0) + 1;
  const body: Omit<NoteRecord, 'hash'> = { schemaVersion: 1, tenantId: tenant, seq, ref, at, by: NOTE_BY, words, prevHash: last?.hash ?? null };
  const note: NoteRecord = { ...body, hash: noteHashOf(body) };
  switch (writerCreate(writer, seq, `${JSON.stringify(note, null, 2)}\n`)) {
    case 'created':
      tail?.remember(notesFolder(root, tenant), note);
      return { kind: 'saved', note };
    case 'taken':
    case 'failed':
      return { kind: 'not-saved' };
    case 'kept':
      return { kind: 'uncertain', file: padded(seq) };
    case 'unsafe':
      return { kind: 'unreadable', reason: NOTES_UNREADABLE };
  }
}

function writerCreate(writer: NoteWriter, seq: number, content: string): NoteFileCreate {
  try {
    return writer.create(seq, content);
  } catch {
    return 'failed';
  }
}
