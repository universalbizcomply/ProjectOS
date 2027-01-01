/**
 * PK-1: the challenges a phone is asked to sign. Each one is random, made for ONE purpose, used once, and short-lived. The
 * table is held in memory only, so a restart loses every waiting challenge, and it is bounded.
 *
 * THE PURPOSE LABEL is hashed into the challenge bytes: `sha256(label || 0x00 || nonce)`. A signature made for one purpose
 * therefore covers different bytes from one made for any other, and the table also remembers which purpose each challenge
 * was made for. So a no-effect check can never produce something a later, different purpose would accept.
 */
import { randomBytes } from 'node:crypto';
import { sha256 } from './verify.js';

/** The purposes of this slice. A decision purpose does not exist here; it will have its own label. */
export const PURPOSE_CHECK = 'projectos-phone-check-v1';
export const PURPOSE_ENROL_CREATE = 'projectos-phone-enrol-create-v1';
export const PURPOSE_ENROL_PROOF = 'projectos-phone-enrol-proof-v1';
export type ChallengePurpose = typeof PURPOSE_CHECK | typeof PURPOSE_ENROL_CREATE | typeof PURPOSE_ENROL_PROOF;

export const CHALLENGE_LIFE_MS = 120_000;
export const CHALLENGES_WAITING_MAX = 8;
export const NONCE_BYTES = 32;

/** The challenge bytes for a purpose and a nonce. */
export function challengeBytes(purpose: string, nonce: Buffer): Buffer {
  return sha256(Buffer.concat([Buffer.from(purpose, 'utf8'), Buffer.from([0]), nonce]));
}

export interface ChallengeTableOptions {
  readonly clock?: () => number;
  readonly random?: (bytes: number) => Buffer;
  readonly lifeMs?: number;
  readonly max?: number;
}

interface Waiting {
  readonly purpose: ChallengePurpose;
  readonly expiresAt: number;
}

export class ChallengeTable {
  private readonly waiting = new Map<string, Waiting>();
  private readonly clock: () => number;
  private readonly random: (bytes: number) => Buffer;
  private readonly lifeMs: number;
  private readonly max: number;

  constructor(opts: ChallengeTableOptions = {}) {
    this.clock = opts.clock ?? (() => Date.now());
    this.random = opts.random ?? ((n) => randomBytes(n));
    this.lifeMs = opts.lifeMs ?? CHALLENGE_LIFE_MS;
    this.max = opts.max ?? CHALLENGES_WAITING_MAX;
  }

  /**
   * A new challenge for one purpose. Expired ones are dropped first. When the table is still full, the OLDEST waiting one is
   * dropped to make room: a flood of requests cannot stop a new challenge being made, it can only spoil older ones.
   */
  mint(purpose: ChallengePurpose): Buffer {
    const now = this.clock();
    for (const [k, w] of this.waiting) if (now >= w.expiresAt) this.waiting.delete(k);
    while (this.waiting.size >= this.max) {
      const oldest = this.waiting.keys().next();
      if (oldest.done === true) break;
      this.waiting.delete(oldest.value);
    }
    const challenge = challengeBytes(purpose, this.random(NONCE_BYTES));
    this.waiting.set(challenge.toString('hex'), { purpose, expiresAt: now + this.lifeMs });
    return challenge;
  }

  /**
   * Spend a challenge: it is removed FIRST, whatever the answer, so it can never be used twice. True only when it was
   * waiting, was made for this purpose, and has not expired.
   */
  spend(challenge: Buffer, purpose: ChallengePurpose): boolean {
    const key = challenge.toString('hex');
    const w = this.waiting.get(key);
    this.waiting.delete(key);
    return w !== undefined && w.purpose === purpose && this.clock() < w.expiresAt;
  }

  /** PR131-06: drop every waiting challenge made for one purpose. They can then never be spent. */
  dropAll(purpose: ChallengePurpose): void {
    for (const [k, w] of this.waiting) if (w.purpose === purpose) this.waiting.delete(k);
  }

  size(): number {
    return this.waiting.size;
  }
}
