/**
 * The note flow of the page (UI-2a N5, N6, N10, N11). Two steps, and the second sends no text:
 *
 *   review(words)  only on the owner desk (M2). Checks the words (N6) and KEEPS them here, in memory, under a random
 *                  single-use token. It returns the token for the review page only. At most 8 reviews wait; each expires
 *                  after 10 minutes.
 *   send(token)    takes the token (spending it BEFORE anything else), then makes the fresh checks (N10): the desk folder's
 *                  identity and tenant are read again, and the stop state is read again (engaged or unknown refuses). Then
 *                  the bounds (N11): at most 20 notes per process hour, and the same words within 60 seconds of any note are
 *                  a duplicate. Then one record is written (notes/noteStore.ts), read and written only through the
 *                  checkout's contained System (M1). The saved words are the STORED ones, never the request's.
 *
 * Nothing here touches the inbox: no card, no decision, no count. The only write is `recordNote` into the notes store.
 * One write at a time: a send that finds another in progress refuses. The write itself is synchronous, so two sends cannot
 * interleave inside it; the flag makes that explicit.
 */
import { randomBytes } from 'node:crypto';
import { checkWords, DESK_PROJECT, newNoteRef, NOTE_RECORDED_LINE, noteWriterOf, NoteTail, recordNote, type RecordOutcome } from '../notes/noteStore.js';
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
  /** The tail of the note store as this process has seen it (M3). The page passes the same one it gathers with. */
  readonly tail: NoteTail;
}

export type ReviewOutcome =
  | { readonly ok: true; readonly words: string; readonly token: string }
  | { readonly ok: false; readonly kind: 'words' | 'full' | 'desk'; readonly reason: string };

/** A send's outcome. `token` is the one case with no page of its own: the request is refused with 403 and no detail. */
export type SendOutcome =
  | { readonly kind: 'saved' }
  | { readonly kind: 'token' }
  | { readonly kind: 'busy' }
  | { readonly kind: 'identity'; readonly reason: string }
  | { readonly kind: 'stop' }
  | { readonly kind: 'limit' }
  | { readonly kind: 'duplicate' }
  | { readonly kind: 'store-full' }
  | { readonly kind: 'desk' }
  | { readonly kind: 'unreadable'; readonly reason: string }
  | { readonly kind: 'not-saved' }
  | { readonly kind: 'uncertain'; readonly file: string };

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
    // M2: notes are written only from the owner desk. Checked before anything else is done with the request.
    if (!this.onDesk()) return { ok: false, kind: 'desk', reason: 'this checkout is not the owner desk' };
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

  /** Is the served checkout the owner desk, bound in the registry as that project? Read now, never remembered. */
  private onDesk(): boolean {
    const { sys, root, source } = this.input;
    const id = deriveIdentity({ sys, root, source }, new Budget(DEFAULT_LIMITS, this.input.clock));
    return id.ok && id.project === DESK_PROJECT;
  }

  private write(words: string): SendOutcome {
    const { sys, root, source } = this.input;
    // N10: the desk folder's identity and tenant are read again, now, not when the words were reviewed.
    const id = deriveIdentity({ sys, root, source }, new Budget(DEFAULT_LIMITS, this.input.clock));
    if (!id.ok) return { kind: 'identity', reason: id.reason };
    // M2: only the owner desk writes a note.
    if (id.project !== DESK_PROJECT) return { kind: 'desk' };
    // N10: the stop state is read again. Engaged or unknown refuses; only "not engaged" lets a note through.
    if (stopStateOf(readStopContained(sys, source.stateDir)) !== 'off') return { kind: 'stop' };
    // N11: the hourly bound, counted in this process.
    const now = this.input.clock();
    while (this.sentAt.length > 0 && now - (this.sentAt[0] as number) >= HOUR_MS) this.sentAt.shift();
    if (this.sentAt.length >= NOTES_PER_HOUR) return { kind: 'limit' };
    const at = sys.now();
    // M1: the store is read through the checkout's contained System, the one the identity check just judged. The write hand
    // is the only thing that gets the raw System, and it checks every folder on the way itself.
    const outcome: RecordOutcome = recordNote(id.checkout.sys, noteWriterOf(sys, root, id.tenant), root, id.tenant, words, at, newNoteRef(), this.input.tail);
    switch (outcome.kind) {
      case 'saved':
        this.sentAt.push(now);
        this.notice = NOTE_RECORDED_LINE;
        return { kind: 'saved' };
      case 'duplicate':
        return { kind: 'duplicate' };
      case 'store-full':
        return { kind: 'store-full' };
      case 'unreadable':
        // The reason names only a file in the closed NNNNNN.json shape, and the page escapes it (UI-2a M4).
        return { kind: 'unreadable', reason: outcome.reason };
      case 'uncertain':
        return { kind: 'uncertain', file: outcome.file };
      default:
        return { kind: 'not-saved' };
    }
  }
}
