/**
 * The page's composer: gathers the snapshot (reused for a short window, so a burst of page loads costs one gather) and
 * renders it. Two things are never reused: the platform-stop state, which is read on EVERY request (UI-1 item F), and the
 * page's clock, which is read on every request from the system's `now()`, so a fixed clock in a test is the clock the
 * page uses. Nothing here writes.
 */
import { renderPage } from './render.js';
import { gatherSnapshot, type GatherInput, type UiSnapshot } from './snapshot.js';
import { readStopContained } from './stop.js';

/** How long the checkout's git-derived data is reused. The platform stop and the clock are never reused. */
export const DEFAULT_REFRESH_MS = 2000;

export interface PageOptions extends GatherInput {
  /** The reuse window for the gathered data; 0 gathers on every request (tests use it). */
  readonly refreshMs?: number;
}

const processClock = (): number => Date.now();

export interface Page {
  html(): Promise<string>;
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
  };
}

export function createPage(opts: PageOptions): Page {
  const ttl = opts.refreshMs ?? DEFAULT_REFRESH_MS;
  const clock = opts.clock ?? processClock;
  let cached: { readonly at: number; readonly snap: UiSnapshot } | null = null;
  const gathered = (): UiSnapshot => {
    if (cached !== null && ttl > 0 && clock() - cached.at < ttl) return cached.snap;
    let snap: UiSnapshot;
    try {
      snap = gatherSnapshot({ ...opts, clock });
    } catch {
      snap = failedSnapshot('an internal read failed');
    }
    // STAMPED AFTER THE GATHER, so the reuse window is measured from when the data was read, not from when it began (UI-1
    // item B5): a gather that takes longer than the window is not reused as if it were fresh.
    cached = { at: clock(), snap };
    return snap;
  };
  return {
    async html() {
      const snap = gathered();
      const asOf = opts.sys.now();
      // The greeting's hour is the server's local hour of the same instant the page is read at (UI-1d G4). No name is read.
      const hour = new Date(asOf).getHours();
      return renderPage({ ...snap, asOf, hour, stop: readStopContained(opts.sys, opts.source.stateDir) });
    },
  };
}
