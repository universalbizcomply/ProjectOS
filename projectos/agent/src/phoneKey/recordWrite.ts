/**
 * PK-1: the ONE place a phone key record is written. It is reached only from the enrol command (enrolCommand.ts), never from
 * `ui serve` or anything under src/ui: test/uiStatic.test.ts pins that.
 *
 * PR131-04, HOW IT IS PUBLISHED. The whole text is first written to a new temporary file in the SAME folder (create-only), and
 * flushed to disk. Then the record's own name is made as a second name (a hard link) for that finished file, which the file
 * system does in one step and refuses when anything is already at the name. Then the temporary name is removed. So the
 * record's name either does not exist or names the complete text: a failure part-way leaves no half-written record, and an
 * existing file is never replaced.
 *
 * Where the file system has no hard links, the record is written directly, create-only. That one path can leave an incomplete
 * file if the write fails part-way, and the result then says so instead of saying that nothing was saved.
 */
import { randomBytes } from 'node:crypto';
import { closeSync, fsyncSync, linkSync, lstatSync, openSync, unlinkSync, writeFileSync } from 'node:fs';
import { parsePhoneKeyRecord, phoneKeyRecordText, type PhoneKeyRecord } from './record.js';

/** The file system calls the writer makes. The real ones are the default; a test passes its own to make one of them fail. */
export interface RecordFiles {
  openSync(path: string, flags: 'wx'): number;
  writeFileSync(target: number | string, text: string, options?: { readonly flag: 'wx'; readonly encoding: 'utf8' }): void;
  fsyncSync(fd: number): void;
  closeSync(fd: number): void;
  linkSync(existing: string, created: string): void;
  unlinkSync(path: string): void;
  lstatSync(path: string): unknown;
}

const REAL_FILES: RecordFiles = { openSync, writeFileSync, fsyncSync, closeSync, linkSync, unlinkSync, lstatSync };

export type RecordWritten =
  /** The record is at its path, complete. `spareLeft`: the temporary copy beside it could not be removed. */
  | { readonly ok: true; readonly spareLeft: boolean }
  /** `left` says what is at the record's path now: `nothing` this call put there, or a file that `may-be-incomplete`. */
  | { readonly ok: false; readonly reason: string; readonly left: 'nothing' | 'may-be-incomplete' };

const EXISTS = 'a phone key file is already there, and it was not changed';
const NOT_WRITTEN = 'the phone key file could not be written';
/** The link errors that mean "this file system, or this folder, has no hard links", and nothing else. */
const NO_HARD_LINKS = ['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'];

const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code;

/**
 * Write a candidate record, create-only: if anything is at the path nothing is changed. The text is checked by the reader
 * before it is written, so a record this program could not read back is never written.
 */
export function writeCandidateRecord(path: string, record: PhoneKeyRecord, files: RecordFiles = REAL_FILES, random: (bytes: number) => Buffer = randomBytes): RecordWritten {
  const nothing = (reason: string): RecordWritten => ({ ok: false, reason, left: 'nothing' });
  const text = phoneKeyRecordText(record);
  const back = parsePhoneKeyRecord(text);
  if (!back.ok) return nothing(back.reason);
  // The temporary file: beside the record, so the second name is made inside one folder. Its name is random and ends `.tmp`.
  const spare = `${path}.${random(8).toString('hex')}.tmp`;
  /** Remove the temporary file. True when it is gone. Only ever the temporary name: the record's own name is never removed. */
  const removeSpare = (): boolean => {
    try {
      files.unlinkSync(spare);
      return true;
    } catch (error) {
      return codeOf(error) === 'ENOENT';
    }
  };
  let fd: number;
  try {
    fd = files.openSync(spare, 'wx');
  } catch {
    // Nothing was made: a create-only open that fails leaves what was there (if anything) as it was, and it is not ours to remove.
    return nothing(NOT_WRITTEN);
  }
  try {
    files.writeFileSync(fd, text);
    files.fsyncSync(fd);
  } catch {
    try {
      files.closeSync(fd);
    } catch {
      // The write already failed; the temporary file is removed next either way.
    }
    removeSpare();
    return nothing(NOT_WRITTEN);
  }
  try {
    files.closeSync(fd);
  } catch {
    removeSpare();
    return nothing(NOT_WRITTEN);
  }
  try {
    files.linkSync(spare, path);
  } catch (error) {
    removeSpare();
    const code = codeOf(error);
    if (code === 'EEXIST') return nothing(EXISTS);
    if (code === undefined || !NO_HARD_LINKS.includes(code)) return nothing(NOT_WRITTEN);
    return writeDirect(path, text, files);
  }
  return { ok: true, spareLeft: !removeSpare() };
}

/**
 * The fallback for a file system with no hard links: one create-only write at the record's own path. If it fails, the path is
 * looked at: when nothing is there, nothing was saved; when something is there, it may be part of a record, and the result
 * says so. It is not removed here: after a failure this program cannot be sure the file is its own.
 */
function writeDirect(path: string, text: string, files: RecordFiles): RecordWritten {
  try {
    files.writeFileSync(path, text, { flag: 'wx', encoding: 'utf8' });
    return { ok: true, spareLeft: false };
  } catch (error) {
    if (codeOf(error) === 'EEXIST') return { ok: false, reason: EXISTS, left: 'nothing' };
    let gone = false;
    try {
      files.lstatSync(path);
    } catch (look) {
      gone = codeOf(look) === 'ENOENT';
    }
    return gone ? { ok: false, reason: NOT_WRITTEN, left: 'nothing' } : { ok: false, reason: 'the phone key file may be incomplete: delete it and start again', left: 'may-be-incomplete' };
  }
}
