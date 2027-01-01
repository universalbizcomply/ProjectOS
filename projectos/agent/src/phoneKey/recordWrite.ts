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
 * PR131-11, NO OTHER WAY IN. Where the file system cannot give a file a second name, the record is NOT written: there is no
 * second, weaker way of writing it. And every result, success or failure, says whether the temporary file was removed.
 */
import { randomBytes } from 'node:crypto';
import { closeSync, fsyncSync, linkSync, openSync, unlinkSync, writeFileSync } from 'node:fs';
import { parsePhoneKeyRecord, phoneKeyRecordText, type PhoneKeyRecord } from './record.js';

/** The file system calls the writer makes. The real ones are the default; a test passes its own to make one of them fail. */
export interface RecordFiles {
  openSync(path: string, flags: 'wx'): number;
  writeFileSync(fd: number, text: string): void;
  fsyncSync(fd: number): void;
  closeSync(fd: number): void;
  linkSync(existing: string, created: string): void;
  unlinkSync(path: string): void;
}

const REAL_FILES: RecordFiles = { openSync, writeFileSync, fsyncSync, closeSync, linkSync, unlinkSync };

/**
 * What happened. `ok: false` always means that THIS CALL put nothing at the record's own path (the name is made in one step or
 * not at all). `spareLeft` is in every result: true when the temporary file this call made beside the record could not be
 * removed, so it may still be there and may hold the record's text (public material only).
 */
export type RecordWritten =
  | { readonly ok: true; readonly spareLeft: boolean }
  | { readonly ok: false; readonly reason: string; readonly spareLeft: boolean };

const EXISTS = 'a phone key file is already there, and it was not changed';
const NOT_WRITTEN = 'the phone key file could not be written';
/** The link errors that mean "this file system, or this folder, cannot give a file a second name". Used for the wording only. */
const NO_HARD_LINKS = ['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'];
const NO_SECOND_NAME = 'this disk cannot save the phone key file safely (it cannot give a file a second name). Use a folder on an ordinary disk of this computer';

const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code;

/**
 * Write a candidate record, create-only: if anything is at the path nothing is changed. The text is checked by the reader
 * before it is written, so a record this program could not read back is never written.
 */
export function writeCandidateRecord(path: string, record: PhoneKeyRecord, files: RecordFiles = REAL_FILES, random: (bytes: number) => Buffer = randomBytes): RecordWritten {
  /** A refusal before any temporary file was made, or after a create-only open failed: this call left nothing anywhere. */
  const nothing = (reason: string): RecordWritten => ({ ok: false, reason, spareLeft: false });
  /** A refusal after the temporary file was made: it is removed, and the result says whether that worked. */
  const failed = (reason: string): RecordWritten => ({ ok: false, reason, spareLeft: !removeSpare() });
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
    return failed(NOT_WRITTEN);
  }
  try {
    files.closeSync(fd);
  } catch {
    return failed(NOT_WRITTEN);
  }
  try {
    files.linkSync(spare, path);
  } catch (error) {
    const code = codeOf(error);
    if (code === 'EEXIST') return failed(EXISTS);
    // PR131-11: no second way of writing. A disk with no second names is refused, in words that say why.
    return failed(code !== undefined && NO_HARD_LINKS.includes(code) ? NO_SECOND_NAME : NOT_WRITTEN);
  }
  return { ok: true, spareLeft: !removeSpare() };
}
