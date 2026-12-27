/**
 * The page's composer: gathers the snapshot (cached for a short window, so a burst of page loads costs one gather)
 * and renders it. The platform-stop state is read on EVERY request, because it is one file read and a stop engaged
 * while the server runs must show on the very next page (UI-1 item F). Nothing here writes.
 */
import { readPlatformStop } from '../loop/platformStop.js';
import { renderPage } from './render.js';
import { gatherSnapshot, type GatherInput, type UiSnapshot } from './snapshot.js';

/** How long the checkout's git-derived data is reused. The platform stop is never cached. */
export const DEFAULT_REFRESH_MS = 2000;

export interface PageOptions extends GatherInput {
  /** The reuse window for the gathered data; 0 gathers on every request (tests use it). */
  readonly refreshMs?: number;
}

export interface Page {
  html(): Promise<string>;
}

export function createPage(opts: PageOptions): Page {
  const ttl = opts.refreshMs ?? DEFAULT_REFRESH_MS;
  let cached: { readonly at: number; readonly snap: UiSnapshot } | null = null;
  const gathered = (): UiSnapshot => {
    const now = Date.now();
    if (cached !== null && ttl > 0 && now - cached.at < ttl) return cached.snap;
    const snap = gatherSnapshot(opts);
    cached = { at: now, snap };
    return snap;
  };
  return {
    async html() {
      const snap = gathered();
      return renderPage({ ...snap, asOf: opts.sys.now(), stop: readPlatformStop(opts.sys, opts.stateDir) });
    },
  };
}
