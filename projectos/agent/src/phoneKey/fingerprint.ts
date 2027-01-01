/**
 * PK-1: the fingerprint of a phone key, in a form a person can read off a phone and type at a computer.
 *
 * It is sixteen digits in four groups (`1234 5678 9012 3456`), taken from the SHA-256 of the key's 91 public bytes: the first
 * eight bytes as a whole number, reduced to sixteen decimal digits (about 53 bits). Digits only, so there is no 0/O or 1/l/I
 * to confuse. It is derived from the PUBLIC key, so it is not a secret; its use is that a key made by anything other than
 * the owner's phone has a different fingerprint from the one the owner's phone shows.
 */
import { sha256, sameBytes } from './verify.js';

export const FINGERPRINT_DIGITS = 16;

/** The sixteen digits, with no spaces. */
export function fingerprintDigits(publicKeySpki: Buffer): string {
  const n = sha256(publicKeySpki).readBigUInt64BE(0) % 10n ** BigInt(FINGERPRINT_DIGITS);
  return n.toString(10).padStart(FINGERPRINT_DIGITS, '0');
}

/** The form shown on the phone: four groups of four digits. */
export function fingerprintShown(publicKeySpki: Buffer): string {
  return (fingerprintDigits(publicKeySpki).match(/.{4}/g) ?? []).join(' ');
}

/**
 * Does what was typed match the key's fingerprint? Spaces, tabs and hyphens in what was typed are ignored. Anything that is
 * then not exactly sixteen digits is no match. The comparison is constant time.
 */
export function fingerprintMatches(typed: string, publicKeySpki: Buffer): boolean {
  const cleaned = typed.replace(/[\s-]/g, '');
  if (!/^[0-9]{16}$/.test(cleaned)) return false;
  return sameBytes(Buffer.from(cleaned, 'ascii'), Buffer.from(fingerprintDigits(publicKeySpki), 'ascii'));
}
