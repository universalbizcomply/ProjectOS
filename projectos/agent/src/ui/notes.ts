/**
 * The note flow of the page (UI-2a N5, N6, N10, N11). Two steps, and the second sends no text:
 *
 *   review(words)  checks the words (N6) and KEEPS them here, in memory, under a random single-use token. It returns the
 *                  token for the review page only. At most 8 reviews wait; each expires after 10 minutes.
 *   send(token)    takes the token (spending it BEFORE anything else), then makes the fresh checks (N10): the desk folder's
 *                  identity and tenant are read again, and the stop state is read again (engaged or unknown refuses). Then
 *                  the bounds (N11): at most 20 notes per process hour, and the same words within 60 seconds are a duplicate.
 *                  Then one record is written (notes/noteStore.ts). The saved words are the STORED ones, never the request's.
 *
 * Nothing here touches the inbox: no card, no decision, no count. The only write is `recordNote` into the notes store.
 * One write at a time: a send that finds another in progress refuses. The write itself is synchronous, so two sends cannot
 * interleave inside it; the flag makes that explicit.
 */
import { randomBytes } from 'node:crypto';
import { checkWords, newNoteRef, NOTE_RECORDED_LINE, noteWriterOf, recordNote, type RecordOutcome } from '../notes/noteStore.js';
import { deriveIdentity } from './identity.js';
import { stopStateOf } from './render.js';
import { Budget, DEFAULT_LIMITS } from './narrow.js';
import { readStopContained } from './stop.js';
import type { TenantSource } from '../installation/tenantRegistry.js';
import type { System } from '../system.js';

export const REVIEW_WAITING_MAX = 8;
export const REVIEW_TTL_MS = 10 * 60_000;
export const NOTES_PER_HOUR = 20;
const HOUR_MS = 60 * 60_000;

export interface FlowInput {
  readonly sys: System;
  readonly root: string;
  readonly source: TenantSource;
  /** The clock in milliseconds. Tests pass their own. */
  readonly clock: () => number;
}

export type ReviewOutcome =
  | { readonly ok: true; readonly words: string; readonly token: string }
  | { readonly ok: false; readonly kind: 'words' | 'full'; readonly reason: string };

/** A send's outcome. `token` is the one case with no page of its own: the request is refused with 403 and no detail. */
export type SendOutcome =
  | { readonly kind: 'saved' }
  | { readonly kind: 'token' }
  | { readonly kind: 'busy' }
  | { readonly kind: 'identity'; readonly reason: string }
  | { readonly kind: 'stop' }
  | { readonly kind: 'limit' }
  | { readonly kind: 'duplicate' }
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'not-saved' }
  | { readonly kind: 'uncertain' };

interface Waiting {
  readonly words: string;
  readonly expiresAt: number;
}

export class NoteFlow {
  private readonly pending = new Map<string, Waiting>();
  private readonly sentAt: number[] = [];
  private busy = false;
  private notice: string | null = null;

  constructor(private readonly input: FlowInput) {}

  /** Check the words and keep them under a new token. Nothing is written. */
  review(raw: string): ReviewOutcome {
    const checked = checkWords(raw);
    if (!checked.ok) return { ok: false, kind: 'words', reason: checked.reason };
    const now = this.input.clock();
    for (const [token, w] of this.pending) if (now >= w.expiresAt) this.pending.delete(token);
    if (this.pending.size >= REVIEW_WAITING_MAX) return { ok: false, kind: 'full', reason: `${REVIEW_WAITING_MAX} notes are already waiting to be sent` };
    const token = randomBytes(32).toString('base64url');
    this.pending.set(token, { words: checked.words, expiresAt: now + REVIEW_TTL_MS });
    return { ok: true, words: checked.words, token };
  }

  /** Send the stored words of one review. The token is spent first, whatever happens next. */
  send(token: string): SendOutcome {
    const now = this.input.clock();
    const waiting = this.pending.get(token);
    this.pending.delete(token);
    if (waiting === undefined || now >= waiting.expiresAt) return { kind: 'token' };
    if (this.busy) return { kind: 'busy' };
    this.busy = true;
    try {
      return this.write(waiting.words);
    } finally {
      this.busy = false;
    }
  }

  /** The one-time confirmation line, taken: shown once, then gone. */
  takeNotice(): string | null {
    const line = this.notice;
    this.notice = null;
    return line;
  }

  private write(words: string): SendOutcome {
    const { sys, root, source } = this.input;
    // N10: the desk folder's identity and tenant are read again, now, not when the words were reviewed.
    const id = deriveIdentity({ sys, root, source }, new Budget(DEFAULT_LIMITS, this.input.clock));
    if (!id.ok) return { kind: 'identity', reason: id.reason };
    // N10: the stop state is read again. Engaged or unknown refuses; only "not engaged" lets a note through.
    if (stopStateOf(readStopContained(sys, source.stateDir)) !== 'off') return { kind: 'stop' };
    // N11: the hourly bound, counted in this process.
    const now = this.input.clock();
    while (this.sentAt.length > 0 && now - (this.sentAt[0] as number) >= HOUR_MS) this.sentAt.shift();
    if (this.sentAt.length >= NOTES_PER_HOUR) return { kind: 'limit' };
    const at = sys.now();
    const outcome: RecordOutcome = recordNote(sys, noteWriterOf(sys, root, id.tenant), root, id.tenant, words, at, newNoteRef());
    switch (outcome.kind) {
      case 'saved':
        this.sentAt.push(now);
        this.notice = NOTE_RECORDED_LINE;
        return { kind: 'saved' };
      case 'duplicate':
        return { kind: 'duplicate' };
      case 'unreadable':
        return { kind: 'unreadable' };
      case 'uncertain':
        return { kind: 'uncertain' };
      default:
        return { kind: 'not-saved' };
    }
  }
}
