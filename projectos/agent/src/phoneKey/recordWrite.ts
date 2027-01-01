/**
 * PK-1: the ONE place a phone key record is written. It is reached only from the enrol command (enrolCommand.ts), never from
 * `ui serve` or anything under src/ui: test/uiStatic.test.ts pins that.
 */
import { writeFileSync } from 'node:fs';
import { parsePhoneKeyRecord, phoneKeyRecordText, type PhoneKeyRecord } from './record.js';

/**
 * Write a candidate record, create-only (`wx`): if anything is at the path the write fails and nothing is changed. The text
 * is checked by the reader before it is written, so a record this program could not read back is never written.
 */
export function writeCandidateRecord(path: string, record: PhoneKeyRecord): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  const text = phoneKeyRecordText(record);
  const back = parsePhoneKeyRecord(text);
  if (!back.ok) return { ok: false, reason: back.reason };
  try {
    writeFileSync(path, text, { flag: 'wx', encoding: 'utf8' });
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: (error as NodeJS.ErrnoException).code === 'EEXIST' ? 'a phone key file is already there, and it was not changed' : 'the phone key file could not be written' };
  }
}
