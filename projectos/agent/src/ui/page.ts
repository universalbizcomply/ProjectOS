/**
 * The page's composer: gathers the snapshot (reused for a short window, so a burst of page loads costs one gather) and
 * renders it, and answers the note requests through the note flow (notes.ts). Two things are never reused: the platform-stop
 * state, which is read on EVERY request (UI-1 item F), and the page's clock, which is read on every request from the system's
 * `now()`. The page writes nothing itself: a note is written only by the flow's `recordNote`, and only after a send.
 */
import { renderNoteOutcome, renderPage, renderReview, type Outcome, type OutcomeKind } from './render.js';
import { gatherSnapshot, type GatherInput, type UiSnapshot } from './snapshot.js';
import { readStopContained } from './stop.js';
import { NoteFlow, type SendOutcome } from './notes.js';
import { NoteTail } from '../notes/noteStore.js';
import type { AppReply, UiApp } from './server.js';

/** How long the checkout's git-derived data is reused. The platform stop and the clock are never reused. */
export const DEFAULT_REFRESH_MS = 2000;

export interface PageOptions extends GatherInput {
  /** The reuse window for the gathered data; 0 gathers on every request (tests use it). */
  readonly refreshMs?: number;
  /** UI-4: set only in a read-only instance, to the tailnet name it answers to. Absent: the ordinary page, unchanged. */
  readonly readOnlyName?: string | undefined;
  /** UI-5b: set only with readOnlyName, when owner sign-in by Tailscale identity is on. A boolean: the login is never passed here. */
  readonly ownerSignIn?: boolean;
  /** PK-1: set only with readOnlyName, when the phone key check routes are served. A boolean: nothing from the record is passed here. */
  readonly phoneKeyCheck?: boolean;
}

const processClock = (): number => Date.now();

export interface Page extends UiApp {
  /** Refused requests counted since start, shown on the page (UI-2a N12). */
  refused(): number;
  /** Drop the gathered data, so the next page shows what was just written. */
  invalidate(): void;
}

/** A snapshot that says the page could not be gathered: every section refused, nothing invented. */
function failedSnapshot(reason: string): UiSnapshot {
  const why = `the page could not be gathered (${reason})`;
  return {
    checkout: { ok: false, reason: why },
    integrity: { ok: false, reason: why },
    cards: [],
    projects: [],
    ownProjects: { ok: false, reason: why },
    run: { kind: 'unavailable', reason: why },
    notes: { ok: false, reason: 'notes could not be read' },
  };
}

/** The outcome of a send, as the page words it. A token refusal is never a page: it is a 403 with no detail. */
const OUTCOME_KIND: Readonly<Record<Exclude<SendOutcome['kind'], 'saved' | 'token' | 'desk' | 'identity' | 'unreadable' | 'uncertain'>, OutcomeKind>> = {
  busy: 'busy',
  stop: 'stop',
  limit: 'limit',
  duplicate: 'duplicate',
  'store-full': 'store-full',
  'not-saved': 'not-saved',
};

export function createPage(opts: PageOptions): Page {
  const ttl = opts.refreshMs ?? DEFAULT_REFRESH_MS;
  const clock = opts.clock ?? processClock;
  let cached: { readonly at: number; readonly snap: UiSnapshot } | null = null;
  let refusedCount = 0;
  // ONE tail for the page's gathers and its note flow: a note written here is the newest the gather must find (UI-2a M3).
  const tail = new NoteTail();
  const flow = new NoteFlow({ sys: opts.sys, root: opts.root, source: opts.source, clock, tail });

  const gathered = (): UiSnapshot => {
    if (cached !== null && ttl > 0 && clock() - cached.at < ttl) return cached.snap;
    let snap: UiSnapshot;
    try {
      snap = gatherSnapshot({ ...opts, clock, noteTail: tail });
    } catch {
      snap = failedSnapshot('an internal read failed');
    }
    // STAMPED AFTER THE GATHER, so the reuse window is measured from when the data was read, not from when it began (UI-1
    // item B5): a gather that takes longer than the window is not reused as if it were fresh.
    cached = { at: clock(), snap };
    return snap;
  };

  const refusedWith = (outcome: Outcome): AppReply => {
    refusedCount += 1;
    return { status: 200, html: renderNoteOutcome(outcome, refusedCount) };
  };

  return {
    async html(takeNotice: boolean) {
      const snap = gathered();
      const asOf = opts.sys.now();
      // The greeting's hour is the server's local hour of the same instant the page is read at (UI-1d G4). No name is read.
      const hour = new Date(asOf).getHours();
      return renderPage({
        ...snap,
        asOf,
        hour,
        stop: readStopContained(opts.sys, opts.source.stateDir),
        // The one-time confirmation is taken by a page the owner is shown, never by a HEAD request (UI-2a M7).
        notice: takeNotice ? flow.takeNotice() : null,
        refused: refusedCount,
        readOnlyName: opts.readOnlyName,
        ownerSignIn: opts.readOnlyName !== undefined && opts.ownerSignIn === true,
        phoneKeyCheck: opts.readOnlyName !== undefined && opts.phoneKeyCheck === true,
      });
    },

    async review(words: string): Promise<AppReply> {
      // R8: a read-only instance takes no note. Refused before the note flow is touched (the server refuses it first as well).
      if (opts.readOnlyName !== undefined) return { status: 403 };
      const r = flow.review(words);
      // Not the owner desk: refused with 403 (the server counts it), and nothing is kept.
      if (!r.ok && r.kind === 'desk') return { status: 403 };
      if (r.ok) return { status: 200, html: renderReview(r.words, r.token, refusedCount) };
      if (r.kind === 'full') return refusedWith({ kind: 'full', reason: r.reason });
      // F3: a refused note text is a refused request, counted like every other refusal, and the page says why.
      return refusedWith({ kind: 'words', reason: r.reason });
    },

    async send(token: string): Promise<AppReply> {
      // R8: as review(): a read-only instance writes nothing, whatever the token.
      if (opts.readOnlyName !== undefined) return { status: 403 };
      const outcome = flow.send(token);
      if (outcome.kind === 'saved') {
        cached = null;
        return { status: 303, location: '/' };
      }
      // A token refusal and a send from another project are 403s with no detail; the server counts every 403 (UI-2a M10).
      if (outcome.kind === 'token' || outcome.kind === 'desk') return { status: 403 };
      if (outcome.kind === 'identity') return refusedWith({ kind: 'identity', reason: outcome.reason });
      if (outcome.kind === 'unreadable') return refusedWith({ kind: 'unreadable', reason: outcome.reason });
      // Named to the owner: the file that was left (a closed NNNNNN.json name), and no other detail (UI-2a F2).
      if (outcome.kind === 'uncertain') return refusedWith({ kind: 'uncertain', reason: `The file ${outcome.file} in the notes folder was left behind and could not be removed.` });
      return refusedWith({ kind: OUTCOME_KIND[outcome.kind] });
    },

    refuse() {
      refusedCount += 1;
    },

    refused() {
      return refusedCount;
    },

    invalidate() {
      cached = null;
    },
  };
}
