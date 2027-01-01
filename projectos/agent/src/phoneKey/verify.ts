/**
 * PK-1: the checks on what a phone's passkey returns. PURE: no file, no network, no clock, no inbox. Everything here is a
 * function of its arguments, so each check can be tested by changing exactly one thing.
 *
 * WHAT A PASSING RESULT SHOWS: the private key of the enrolled credential signed this exact challenge, for this exact origin,
 * with "user present" and "user verified" set in the signed data. It does NOT show what the phone's screen displayed (PH-R1),
 * nor which unlock was used (face or passcode), nor that the key sits on one phone only (a passkey may be synced), nor that
 * the signer is a phone at all: any client that holds the private key can produce it.
 *
 * No new dependency: the signature is ES256, checked with node:crypto. Nothing here parses an attestation, the key written
 * inside the attested data, or extension data: extension data is covered by the signature (it is part of the signed bytes)
 * but its contents are not read.
 */
import { createHash, createPublicKey, timingSafeEqual, verify as verifySignature, type KeyObject } from 'node:crypto';

/** Size caps, in bytes, on each field a phone sends. A larger field is refused before it is looked at. */
export const MAX_CLIENT_DATA_BYTES = 2048;
export const MAX_AUTH_DATA_BYTES = 2048;
export const MAX_SIGNATURE_BYTES = 128;
export const MAX_CREDENTIAL_ID_BYTES = 1023;
/** A P-256 public key in SubjectPublicKeyInfo DER form is exactly this long: a fixed 26-byte prefix, 0x04, X (32) and Y (32). */
export const SPKI_P256_BYTES = 91;
const SPKI_P256_PREFIX = Buffer.from('3059301306072a8648ce3d020106082a8648ce3d030107034200', 'hex');

const FLAG_UP = 0x01;
const FLAG_UV = 0x04;
const FLAG_BE = 0x08;
const FLAG_BS = 0x10;
const FLAG_AT = 0x40;
const FLAG_ED = 0x80;

/** Why a check failed. A short fixed word, never any part of what was sent. */
export type PhoneKeyProblem =
  | 'size'
  | 'client-data'
  | 'type'
  | 'challenge'
  | 'origin'
  | 'cross-origin'
  | 'top-origin'
  | 'auth-data-length'
  | 'attested-flag'
  | 'rp-id'
  | 'user-present'
  | 'user-verified'
  | 'backup-state'
  | 'backup-eligible'
  | 'credential-id'
  | 'public-key'
  | 'signature'
  | 'counter';

/**
 * Strict unpadded base64url to bytes, or null. Refused: an empty string, a result over `maxBytes`, and any string that is not
 * EXACTLY what encoding its own bytes gives back. That one comparison refuses every character outside the alphabet (`=`, `+`,
 * `/`, spaces: the platform decoder skips or converts them, so they never come back), a length no encoding has, and a
 * non-canonical tail (bits that are not zero). So exactly one string decodes to each byte string.
 */
export function strictBase64Url(text: unknown, maxBytes: number): Buffer | null {
  if (typeof text !== 'string' || text.length === 0) return null;
  if (Math.floor((text.length * 3) / 4) > maxBytes) return null;
  const bytes = Buffer.from(text, 'base64url');
  if (bytes.length > maxBytes || bytes.toString('base64url') !== text) return null;
  return bytes;
}

export const sha256 = (bytes: Uint8Array | string): Buffer => createHash('sha256').update(bytes).digest();

/** Equal byte strings, compared in constant time. A different length is unequal. */
export function sameBytes(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * A P-256 public key from its SubjectPublicKeyInfo bytes, or null. Only the one canonical 91-byte form is taken: the fixed
 * prefix for an uncompressed P-256 point, and a point node:crypto accepts as being on the curve.
 */
export function p256KeyOf(spki: Buffer): KeyObject | null {
  if (spki.length !== SPKI_P256_BYTES || !spki.subarray(0, SPKI_P256_PREFIX.length).equals(SPKI_P256_PREFIX) || spki[SPKI_P256_PREFIX.length] !== 0x04) return null;
  try {
    const key = createPublicKey({ key: spki, format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') return null;
    // The key is read back out: only bytes that are the key's own canonical form are accepted.
    if (!(key.export({ format: 'der', type: 'spki' }) as Buffer).equals(spki)) return null;
    return key;
  } catch {
    return null;
  }
}

export interface ClientDataExpectation {
  readonly type: 'webauthn.create' | 'webauthn.get';
  /** The challenge bytes this server made. */
  readonly challenge: Buffer;
  /** Exactly `https://<network name>`. */
  readonly origin: string;
}

/**
 * The client data, read from the RAW bytes the phone sent (the same bytes the signature covers): strict UTF-8, one JSON
 * object, then type, challenge, origin, and the two cross-origin fields. Keys a browser adds beyond these are allowed.
 *
 * `crossOrigin` may be absent (older browsers leave it out) or exactly the JSON value `false`. Anything else, `null` and the
 * text `"false"` included, is refused. A leading byte order mark is refused: the WebAuthn standard has a verifier strip one
 * before parsing, so this is STRICTER than the standard, on purpose (no browser is known to send one).
 */
export function clientDataProblem(raw: Buffer, want: ClientDataExpectation): PhoneKeyProblem | null {
  if (raw.length === 0 || raw.length > MAX_CLIENT_DATA_BYTES) return 'size';
  let text: string;
  try {
    // `ignoreBOM: true` KEEPS a byte order mark in the text (the name is the platform's), so the JSON parse below refuses it.
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw);
  } catch {
    return 'client-data';
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return 'client-data';
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return 'client-data';
  const d = data as Record<string, unknown>;
  if (d['type'] !== want.type) return 'type';
  const challenge = strictBase64Url(d['challenge'], 64);
  if (challenge === null || !sameBytes(challenge, want.challenge)) return 'challenge';
  if (typeof d['origin'] !== 'string' || d['origin'] !== want.origin) return 'origin';
  if (d['crossOrigin'] !== undefined && d['crossOrigin'] !== false) return 'cross-origin';
  if (d['topOrigin'] !== undefined) return 'top-origin';
  return null;
}

export interface AuthData {
  readonly rpIdHash: Buffer;
  readonly userPresent: boolean;
  readonly userVerified: boolean;
  readonly backupEligible: boolean;
  readonly backupState: boolean;
  readonly attested: boolean;
  readonly extensions: boolean;
  readonly signCount: number;
  /** The bytes after the 37-byte head (attested credential data, extensions). */
  readonly rest: Buffer;
}

/** The fixed 37-byte head of authenticator data, or null when there are fewer than 37 bytes or more than the cap. */
export function authDataOf(bytes: Buffer): AuthData | null {
  if (bytes.length < 37 || bytes.length > MAX_AUTH_DATA_BYTES) return null;
  const flags = bytes[32] as number;
  return {
    rpIdHash: bytes.subarray(0, 32),
    userPresent: (flags & FLAG_UP) !== 0,
    userVerified: (flags & FLAG_UV) !== 0,
    backupEligible: (flags & FLAG_BE) !== 0,
    backupState: (flags & FLAG_BS) !== 0,
    attested: (flags & FLAG_AT) !== 0,
    extensions: (flags & FLAG_ED) !== 0,
    signCount: bytes.readUInt32BE(33),
    rest: bytes.subarray(37),
  };
}

/** The checks both ceremonies share on the head of the authenticator data. */
function authHeadProblem(a: AuthData, rpId: string): PhoneKeyProblem | null {
  if (!sameBytes(a.rpIdHash, sha256(rpId))) return 'rp-id';
  if (!a.userPresent) return 'user-present';
  if (!a.userVerified) return 'user-verified';
  if (a.backupState && !a.backupEligible) return 'backup-state';
  return null;
}

/** What a verified assertion reported. Shown to the owner on the check page; none of it is a secret. */
export interface AssertionFacts {
  readonly userVerified: boolean;
  readonly backupEligible: boolean;
  readonly backupState: boolean;
  readonly signCount: number;
}

export type AssertionResult = { readonly ok: true; readonly facts: AssertionFacts } | { readonly ok: false; readonly problem: PhoneKeyProblem };

export interface AssertionExpectation {
  /** The enrolled key, as its 91 SubjectPublicKeyInfo bytes. */
  readonly publicKeySpki: Buffer;
  readonly credentialId: Buffer;
  /** The network name: the relying party id. The origin is `https://` plus this, and nothing else. */
  readonly rpId: string;
  readonly challenge: Buffer;
  /** The backup-eligible flag seen at enrolment. It is a fixed property of a credential, so it must not change. */
  readonly backupEligible: boolean;
  /** The last counter this process saw for the credential (0 when none). It is not stored. */
  readonly lastSignCount: number;
}

export interface AssertionInput {
  readonly credentialId: Buffer;
  readonly clientDataJSON: Buffer;
  readonly authenticatorData: Buffer;
  readonly signature: Buffer;
}

/**
 * One `get` result, checked in full. Order: sizes; credential id; client data (type, challenge, origin, cross-origin fields);
 * authenticator data (length, attested flag clear, network-name hash, user present, user verified, backup flags); the
 * signature over authenticator data plus the hash of the raw client data; then the counter rule.
 */
export function verifyAssertion(want: AssertionExpectation, got: AssertionInput): AssertionResult {
  const no = (problem: PhoneKeyProblem): AssertionResult => ({ ok: false, problem });
  if (got.credentialId.length === 0 || got.credentialId.length > MAX_CREDENTIAL_ID_BYTES) return no('size');
  if (got.signature.length === 0 || got.signature.length > MAX_SIGNATURE_BYTES) return no('size');
  if (got.authenticatorData.length > MAX_AUTH_DATA_BYTES) return no('size');
  if (!sameBytes(got.credentialId, want.credentialId)) return no('credential-id');
  const client = clientDataProblem(got.clientDataJSON, { type: 'webauthn.get', challenge: want.challenge, origin: `https://${want.rpId}` });
  if (client !== null) return no(client);
  const a = authDataOf(got.authenticatorData);
  if (a === null) return no('auth-data-length');
  // An assertion carries no attested credential data. With no extension flag there is nothing after the 37-byte head.
  if (a.attested) return no('attested-flag');
  if (!a.extensions && a.rest.length !== 0) return no('auth-data-length');
  // PK1-G6: and with the extension flag set, extension data must follow. What follows is not parsed (see the file header).
  if (a.extensions && a.rest.length === 0) return no('auth-data-length');
  const headProblem = authHeadProblem(a, want.rpId);
  if (headProblem !== null) return no(headProblem);
  if (a.backupEligible !== want.backupEligible) return no('backup-eligible');
  const key = p256KeyOf(want.publicKeySpki);
  if (key === null) return no('public-key');
  let signed = false;
  try {
    signed = verifySignature('sha256', Buffer.concat([got.authenticatorData, sha256(got.clientDataJSON)]), { key, dsaEncoding: 'der' }, got.signature);
  } catch {
    signed = false;
  }
  if (!signed) return no('signature');
  // The counter: an authenticator that keeps no counter reports 0 every time (synced passkeys usually do), which is allowed.
  // Once either side is not 0 it must rise. A counter of 0 therefore shows nothing about copies of the key.
  if ((a.signCount !== 0 || want.lastSignCount !== 0) && a.signCount <= want.lastSignCount) return no('counter');
  return { ok: true, facts: { userVerified: a.userVerified, backupEligible: a.backupEligible, backupState: a.backupState, signCount: a.signCount } };
}

export interface CreationExpectation {
  readonly rpId: string;
  readonly challenge: Buffer;
}

export interface CreationInput {
  readonly credentialId: Buffer;
  readonly clientDataJSON: Buffer;
  readonly authenticatorData: Buffer;
  readonly publicKeySpki: Buffer;
}

export type CreationResult = { readonly ok: true; readonly backupEligible: boolean } | { readonly ok: false; readonly problem: PhoneKeyProblem };

/**
 * One `create` result. The public key is the one the client hands over; no attestation is read, so nothing here shows the
 * make of the phone or that the key is hardware-held. That the client HOLDS the matching private key is shown by the proof
 * that must follow (verifyAssertion with this key). Checked here: sizes; client data for `webauthn.create`; authenticator data
 * head (network name hash, user present, user verified, backup flags); the attested flag set; the credential id length
 * stated inside the attested data from 1 to 1023 and wholly present, with at least one byte of key after it; that id equal to
 * the one sent; the public key a canonical P-256 key.
 */
export function verifyCreation(want: CreationExpectation, got: CreationInput): CreationResult {
  const no = (problem: PhoneKeyProblem): CreationResult => ({ ok: false, problem });
  if (got.credentialId.length === 0 || got.credentialId.length > MAX_CREDENTIAL_ID_BYTES) return no('size');
  if (got.authenticatorData.length > MAX_AUTH_DATA_BYTES) return no('size');
  const client = clientDataProblem(got.clientDataJSON, { type: 'webauthn.create', challenge: want.challenge, origin: `https://${want.rpId}` });
  if (client !== null) return no(client);
  const a = authDataOf(got.authenticatorData);
  if (a === null) return no('auth-data-length');
  const headProblem = authHeadProblem(a, want.rpId);
  if (headProblem !== null) return no(headProblem);
  if (!a.attested) return no('attested-flag');
  // Attested credential data: 16 bytes of authenticator model id, a 2-byte length, then the credential id. The key that follows
  // is not parsed here (the browser's own copy is used), so only the id is compared.
  if (a.rest.length < 18) return no('auth-data-length');
  const idLength = a.rest.readUInt16BE(16);
  // PK1-G2 / PR131-05: the stated length must be one a credential id can have (1 to 1023), and the id, with at least one byte
  // of the key that follows it, must really be there. Without the second check a cut-short block with a larger stated length
  // would be read to its end and compare equal.
  if (idLength === 0 || idLength > MAX_CREDENTIAL_ID_BYTES) return no('auth-data-length');
  if (a.rest.length < 18 + idLength + 1) return no('auth-data-length');
  if (!sameBytes(a.rest.subarray(18, 18 + idLength), got.credentialId)) return no('credential-id');
  if (p256KeyOf(got.publicKeySpki) === null) return no('public-key');
  return { ok: true, backupEligible: a.backupEligible };
}
