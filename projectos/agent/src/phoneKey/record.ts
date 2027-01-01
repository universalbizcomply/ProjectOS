/**
 * PK-1: the record of a CANDIDATE phone key. One small JSON file, kept OUTSIDE the repository (it names the machine's
 * private network name). It holds public material only: there is no secret in it, and the private key never leaves the phone.
 *
 * A CANDIDATE HAS NO AUTHORITY. In this slice the only thing a record is used for is the no-effect check. Nothing reads it
 * to decide a card, and the only status this slice reads or writes is `candidate`.
 *
 * The file is written once, create-only, by recordWrite.ts: an existing file is never replaced. This module only reads.
 */
import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import * as platformPath from 'node:path';
import { basename, dirname, join, resolve } from 'node:path';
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

const NO_STEP_UP = '--phone-key-file must be spelt without a step up a folder (..): give the full path of the file itself';
const INSIDE_CHECKOUT = '--phone-key-file must be outside this checkout: the file names your private network name and must never be committed';

/** The path functions of one platform. The real ones are the default; a test passes `path.win32` or `path.posix`. */
export type PathRules = Pick<typeof platformPath, 'isAbsolute' | 'relative' | 'resolve' | 'sep'>;

/**
 * True when `file` is outside `root`, by the two spellings alone. Outside means: the way from the root to the file starts by
 * going UP a folder (`..` alone, or `..` then a separator; a name that merely begins with two dots, such as `..private`, is
 * inside), or the file is on another drive (the way is then a full path).
 */
function outsideOf(root: string, file: string, p: PathRules): boolean {
  const rel = p.relative(p.resolve(root), p.resolve(file));
  return rel === '..' || rel.startsWith(`..${p.sep}`) || p.isAbsolute(rel);
}

/**
 * Why a `--phone-key-file` path is refused, or null. It must be an absolute path, and it must NOT lie inside the checkout:
 * the record names the private network name, and the checkout may be a public repository. The path is never echoed.
 *
 * THIS IS THE RULE ON THE SPELLING ONLY: it reads no disk, so it can run before anything else. A spelling outside the checkout
 * can still lead inside it through a link or a junction; phoneKeyRealPathProblem below is the rule on where the path really
 * leads, and both must pass.
 */
export function phoneKeyPathProblem(path: unknown, checkoutRoot: string, p: PathRules = platformPath): string | null {
  if (typeof path !== 'string' || path.length === 0) return '--phone-key-file needs a file path';
  if (path.includes('\0') || !p.isAbsolute(path)) return '--phone-key-file must be a full path, starting from the drive or the root folder';
  // PK1-G1: a network or device path (two leading slashes, which covers the Windows long-path form) is refused outright,
  // because such a spelling of a folder inside the checkout does not compare as inside it.
  if (/^[\\/]{2}/.test(path) || /^[\\/]{2}/.test(checkoutRoot)) return '--phone-key-file must be an ordinary path on a drive, not a network or device path';
  // PK1-G7: a step up a folder (`..`) is refused wherever it stands. Where a path passes through a link and then steps up,
  // the spelling and the operating system disagree about where it leads (the spelling removes the step before the link is
  // followed; POSIX follows the link first), so the two rules here would look at one place and the write would go to another.
  if (path.split(/[\\/]/).includes('..')) return NO_STEP_UP;
  if (!outsideOf(checkoutRoot, path, p)) return INSIDE_CHECKOUT;
  return null;
}

/**
 * PK1-G1 / PR131-01 / PR131-10: the same rule on where the path REALLY leads, and the ONE location to use from then on. The
 * checkout root and the folder the file is in are each resolved on disk (links and junctions followed, by the operating
 * system), and the file's resolved location (that folder, then the file's own name) must be outside the resolved checkout. So
 * a folder outside the checkout that is a link or a junction INTO it is refused. A folder that cannot be resolved is refused:
 * nothing is assumed about a path that cannot be looked at. The path is never echoed.
 *
 * PR131-10, ONE INTERPRETATION. A path with a step up a folder is refused here too, so what is resolved is the folder exactly
 * as it was spelt. And the answer carries the resolved location: once it has this answer the enrol command checks, looks for a
 * file at, and writes to THAT location, so the check and the write cannot read the path two ways. (Before it has the answer
 * it looks twice at the path as spelt, for a file and for a missing folder; those two looks only ever refuse.)
 *
 * PK1-G10 (LOW, open): a path that ends in a separator or a dot, and on Windows a path with no drive letter, is not refused
 * here by its spelling. None leads into the checkout, and a drive-less path stays on one drive. A trailing separator on a
 * path that names nothing yet is dropped by the set-up, which then writes a file of that name (see the findings register).
 *
 * It is a look at one moment. The enrol command looks again immediately before it writes and refuses if the answer is not the
 * same location; between that look and the write there is no further check (a program running as the owner could swap a
 * folder in that moment, which is PK1-R3).
 */
export function phoneKeyRealLocation(path: string, checkoutRoot: string): { readonly ok: true; readonly file: string } | { readonly ok: false; readonly reason: string } {
  const unchecked = 'the folder for the phone key file could not be checked';
  if (path.split(/[\\/]/).includes('..')) return { ok: false, reason: NO_STEP_UP };
  let root: string;
  let folder: string;
  try {
    root = realpathSync.native(checkoutRoot);
    folder = realpathSync.native(dirname(path));
  } catch {
    return { ok: false, reason: unchecked };
  }
  const file = join(folder, basename(path));
  if (!outsideOf(root, file, platformPath)) return { ok: false, reason: INSIDE_CHECKOUT };
  return { ok: true, file };
}

/**
 * Why a path is refused by where it really leads, or null. The rule above, and one more for a file that is already there (the
 * read at `ui serve`): the file's own resolved location, which follows a link at the file's own name, must be outside too.
 */
export function phoneKeyRealPathProblem(path: string, checkoutRoot: string): string | null {
  const where = phoneKeyRealLocation(path, checkoutRoot);
  if (!where.ok) return where.reason;
  let root: string;
  let file: string;
  try {
    root = realpathSync.native(checkoutRoot);
    file = realpathSync.native(path);
  } catch (error) {
    // No file there yet (enrolment): the folder rule above is the whole rule. Any other failure is not assumed to be safe.
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : 'the folder for the phone key file could not be checked';
  }
  return outsideOf(root, file, platformPath) ? null : INSIDE_CHECKOUT;
}

export function phoneKeyFileExists(path: string): boolean {
  try {
    // PK1-G4: the entry itself is looked at, not what it points to and not its contents. A link that points nowhere is still
    // something at that path, and a large file is not read.
    lstatSync(path);
    return true;
  } catch (error) {
    // Anything other than "there is no such file" is treated as "something is there": enrolment must not write over it.
    return (error as NodeJS.ErrnoException).code !== 'ENOENT';
  }
}

/**
 * Read and check a record file. A missing, oversized or unreadable file, or something at the path that is not an ordinary
 * file, is a refusal with a plain reason.
 */
export function readPhoneKeyRecord(path: string): RecordRead {
  let bytes: Buffer;
  try {
    // PK1-G4 / PR131-09: the entry itself is looked at before anything is read. Only an ordinary file is read: a folder, a
    // link (whatever it points to), a device or a pipe is refused. Then the size, still before the file is read.
    const entry = lstatSync(path);
    if (!entry.isFile()) return { ok: false, reason: 'the phone key file is not an ordinary file' };
    if (entry.size > MAX_RECORD_BYTES) return { ok: false, reason: 'the phone key file is too large to be a phone key record' };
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
