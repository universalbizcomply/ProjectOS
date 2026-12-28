/**
 * THE KEY (UI-2a N1). `ui serve` makes ONE random 256-bit key per process and prints it once in the terminal. Every request
 * of every kind (page, fonts, HEAD, POST) must carry `Authorization: Basic` with the fixed user name `owner` and the key as
 * the password. Anything else is 401 with no body. There is no cookie and no session: the key lives in the process, and it
 * dies with the process.
 *
 *   * The comparison is constant time: both sides are hashed to 32 bytes, then compared with `timingSafeEqual`.
 *   * More than 10 wrong keys in one minute: every request is 429 until that minute has passed, even with the right key.
 *   * The key is never put in a URL, a page, a redirect or a log line. Nothing in this module writes or prints it.
 *
 * STATED LIMITS: any program running as this Windows user is outside the threat model (as for the CLI); the key travels
 * unencrypted, on the loopback interface only.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const UI_USER = 'owner';
/** Wrong keys allowed in one window before every request is refused for the rest of the window. */
export const WRONG_KEY_LIMIT = 10;
export const WRONG_KEY_WINDOW_MS = 60_000;

/** A new key: 256 random bits, URL-safe. */
export function newUiKey(): string {
  return randomBytes(32).toString('base64url');
}

const digest = (text: string): Buffer => createHash('sha256').update(text, 'utf8').digest();

/** Equal secrets, compared in constant time. */
export function sameSecret(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

/** The password from a Basic header for the fixed user name, or null when the header is any other shape. */
export function keyFromBasic(header: string): string | null {
  const m = header.trim().match(/^Basic ([A-Za-z0-9+/]+={0,2})$/i);
  if (m === null) return null;
  const decoded = Buffer.from(m[1] as string, 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon < 0 || decoded.slice(0, colon) !== UI_USER) return null;
  return decoded.slice(colon + 1);
}

export type KeyVerdict = 'ok' | 'missing' | 'wrong' | 'locked';

export class KeyGuard {
  private failures: number[] = [];
  private lockedUntil = 0;

  constructor(
    private readonly key: string,
    private readonly clock: () => number,
  ) {}

  /** Judge one request's Authorization header. Only a presented, wrong credential counts toward the limit. */
  check(header: string | undefined): KeyVerdict {
    const now = this.clock();
    if (now < this.lockedUntil) return 'locked';
    if (header === undefined) return 'missing';
    const presented = keyFromBasic(header);
    if (presented !== null && sameSecret(presented, this.key)) return 'ok';
    this.failures = this.failures.filter((t) => now - t < WRONG_KEY_WINDOW_MS);
    this.failures.push(now);
    if (this.failures.length > WRONG_KEY_LIMIT) {
      this.lockedUntil = now + WRONG_KEY_WINDOW_MS;
      return 'locked';
    }
    return 'wrong';
  }
}
