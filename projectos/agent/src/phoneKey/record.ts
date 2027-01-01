/**
 * PK-1: the record of a CANDIDATE phone key. One small JSON file, kept OUTSIDE the repository (it names the machine's
 * private network name). It holds public material only: there is no secret in it, and the private key never leaves the phone.
 *
 * A CANDIDATE HAS NO AUTHORITY. In this slice the only thing a record is used for is the no-effect check. Nothing reads it
 * to decide a card, and the only status this slice reads or writes is `candidate`.
 *
 * The file is written once, create-only, by recordWrite.ts: an existing file is never replaced. This module only reads.
 */
import { readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { MAX_CREDENTIAL_ID_BYTES, p256KeyOf, SPKI_P256_BYTES, strictBase64Url } from './verify.js';

export const PHONE_KEY_RECORD_VERSION = 1;
/** The largest record file read. A real one is a few hundred bytes. */
export const MAX_RECORD_BYTES = 8 * 1024;

const NAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.ts\.net$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

export interface PhoneKeyRecord {
  readonly version: 1;
  readonly status: 'candidate';
  readonly credentialId: Buffer;
  readonly publicKeySpki: Buffer;
  /** The network name the key was made for: the relying party id. */
  readonly rpId: string;
  /** The backup-eligible flag the phone reported at enrolment. */
  readonly backupEligible: boolean;
  readonly createdAt: string;
}

export type RecordRead = { readonly ok: true; readonly record: PhoneKeyRecord } | { readonly ok: false; readonly reason: string };

const KEYS = ['version', 'status', 'credentialId', 'publicKeySpki', 'rpId', 'backupEligible', 'createdAt'];

/** A record from its file text, checked field by field. Any unknown field, missing field or wrong value is a refusal. */
export function parsePhoneKeyRecord(text: string): RecordRead {
  const no = (reason: string): RecordRead => ({ ok: false, reason });
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return no('the phone key file is not valid JSON');
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return no('the phone key file is not a record');
  const d = data as Record<string, unknown>;
  const keys = Object.keys(d).sort();
  if (keys.length !== KEYS.length || [...KEYS].sort().some((k, i) => keys[i] !== k)) return no('the phone key file does not have exactly the expected fields');
  if (d['version'] !== PHONE_KEY_RECORD_VERSION) return no('the phone key file has a version this program does not read');
  if (d['status'] !== 'candidate') return no('the phone key file has a status this program does not read');
  const credentialId = strictBase64Url(d['credentialId'], MAX_CREDENTIAL_ID_BYTES);
  if (credentialId === null) return no('the phone key file has no usable credential id');
  const publicKeySpki = strictBase64Url(d['publicKeySpki'], SPKI_P256_BYTES);
  if (publicKeySpki === null || p256KeyOf(publicKeySpki) === null) return no('the phone key file has no usable public key');
  if (typeof d['rpId'] !== 'string' || !NAME_PATTERN.test(d['rpId'])) return no('the phone key file has no usable network name');
  if (typeof d['backupEligible'] !== 'boolean') return no('the phone key file has no usable backup flag');
  if (typeof d['createdAt'] !== 'string' || !ISO_INSTANT.test(d['createdAt']) || Number.isNaN(Date.parse(d['createdAt']))) return no('the phone key file has no usable time');
  return { ok: true, record: { version: 1, status: 'candidate', credentialId, publicKeySpki, rpId: d['rpId'], backupEligible: d['backupEligible'], createdAt: d['createdAt'] } };
}

/** The file text of a record. */
export function phoneKeyRecordText(record: PhoneKeyRecord): string {
  return `${JSON.stringify(
    {
      version: record.version,
      status: record.status,
      credentialId: record.credentialId.toString('base64url'),
      publicKeySpki: record.publicKeySpki.toString('base64url'),
      rpId: record.rpId,
      backupEligible: record.backupEligible,
      createdAt: record.createdAt,
    },
    null,
    2,
  )}\n`;
}

/**
 * Why a `--phone-key-file` path is refused, or null. It must be an absolute path, and it must NOT lie inside the checkout:
 * the record names the private network name, and the checkout may be a public repository. The path is never echoed.
 */
export function phoneKeyPathProblem(path: unknown, checkoutRoot: string): string | null {
  if (typeof path !== 'string' || path.length === 0) return '--phone-key-file needs a file path';
  if (path.includes('\0') || !isAbsolute(path)) return '--phone-key-file must be a full path, starting from the drive or the root folder';
  const rel = relative(resolve(checkoutRoot), resolve(path));
  if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) return '--phone-key-file must be outside this checkout: the file names your private network name and must never be committed';
  return null;
}

export function phoneKeyFileExists(path: string): boolean {
  try {
    readFileSync(path, { flag: 'r' });
    return true;
  } catch (error) {
    // Anything other than "there is no such file" is treated as "something is there": enrolment must not write over it.
    return (error as NodeJS.ErrnoException).code !== 'ENOENT';
  }
}

/** Read and check a record file. A missing, oversized or unreadable file is a refusal with a plain reason. */
export function readPhoneKeyRecord(path: string): RecordRead {
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch {
    return { ok: false, reason: 'the phone key file could not be read (set the phone key up first: projectos ui enrol-phone)' };
  }
  if (bytes.length > MAX_RECORD_BYTES) return { ok: false, reason: 'the phone key file is too large to be a phone key record' };
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, reason: 'the phone key file is not text' };
  }
  return parsePhoneKeyRecord(text);
}

/** True when the folder the record would be written into is there. Checked before enrolment starts, so it cannot fail at the end. */
export function phoneKeyFolderExists(path: string): boolean {
  try {
    return statSync(dirname(resolve(path))).isDirectory();
  } catch {
    return false;
  }
}
