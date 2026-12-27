/**
 * `projectos ui serve` — the decision inbox and status page, read-only, on this computer only (UI-1 slice 1).
 *
 *   projectos ui serve [--port N]     serve http://127.0.0.1:N/ (default 4317; 0 takes any free port)
 *
 * It is a SERVER, so it is started by the command-line entrypoint (bin/projectos.js), not by the synchronous command
 * table in cli.ts. There is no --host option: the page is reachable from this computer only, and a host flag is refused.
 * Serving writes nothing (see ui/narrow.ts for every read it makes).
 */
import type { CommandContext } from '../context.js';
import { checkoutIdentityOf } from '../context/contextCheckout.js';
import { tenantSourceOf } from '../governedContext.js';
import { platformStopDirOf } from '../loop/platformStop.js';
import { createPage } from '../ui/page.js';
import { startUiServer, type UiHandle } from '../ui/server.js';

export const UI_DEFAULT_PORT = 4317;

export const UI_USAGE: readonly string[] = [
  'Usage:',
  '  projectos ui serve [--port N]   the decision inbox and status, read-only, on this computer only (http://127.0.0.1:N/)',
];

export type UiServeOptions = { readonly ok: true; readonly port: number } | { readonly ok: false; readonly lines: readonly string[] };

const refusedOptions = (reason: string): UiServeOptions => ({ ok: false, lines: [`REFUSED: ${reason}`, ...UI_USAGE] });

/** The flags `ui serve` accepts. There is no host flag: any host flag is refused, not ignored. */
export function uiServeOptions(flags: Readonly<Record<string, string | boolean>>): UiServeOptions {
  if (Object.prototype.hasOwnProperty.call(flags, 'host')) {
    return refusedOptions('--host is not offered: the page is served on 127.0.0.1 only, from this computer');
  }
  const raw = flags['port'];
  if (raw === undefined) return { ok: true, port: UI_DEFAULT_PORT };
  if (typeof raw !== 'string' || !/^\d{1,5}$/.test(raw) || Number(raw) > 65535) {
    return refusedOptions('--port must be a whole number from 0 to 65535');
  }
  return { ok: true, port: Number(raw) };
}

const CAUSE: Readonly<Record<string, string>> = {
  'no-project-config': 'this directory names no project: it has no readable project configuration',
  'registry-unreadable': 'the installation tenant registry could not be read',
  'not-registered': 'the installation tenant registry does not name this checkout',
};

/** The checkout's own tenant and project, from the installation registry. Never from a request. */
function identityOf(ctx: CommandContext): { tenant: string; project: string } | { problem: string } {
  let found: ReturnType<typeof checkoutIdentityOf>;
  try {
    found = checkoutIdentityOf(ctx.sys, ctx.root);
  } catch {
    return { problem: 'the installation could not say what this checkout is governed as' };
  }
  if (found === null) return { problem: 'the installation could not say what this checkout is governed as' };
  if ('cause' in found) return { problem: CAUSE[found.cause] ?? 'the installation could not say what this checkout is governed as' };
  return { tenant: found.tenant, project: found.project };
}

export interface ServeResult {
  readonly code: number;
  readonly lines: readonly string[];
  /** Present when the server is running: the caller keeps the process alive and closes it on exit. */
  readonly handle?: UiHandle;
}

/** Start the page for this checkout. The caller keeps the process alive while `handle` is present. */
export async function serveUi(ctx: CommandContext, flags: Readonly<Record<string, string | boolean>>): Promise<ServeResult> {
  const parsed = uiServeOptions(flags);
  if (!parsed.ok) return { code: 1, lines: parsed.lines };
  const page = createPage({
    sys: ctx.sys,
    root: ctx.root,
    stateDir: platformStopDirOf(ctx),
    identity: () => identityOf(ctx),
    installRoot: tenantSourceOf(ctx).installRoot,
  });
  try {
    const handle = await startUiServer({ port: parsed.port, html: () => page.html() });
    return {
      code: 0,
      handle,
      lines: [`ProjectOS decision inbox: ${handle.url}`, 'Read-only, on this computer only. Press Ctrl+C to stop.'],
    };
  } catch (error) {
    const why = error instanceof Error ? error.message : 'the page could not start';
    return { code: 1, lines: [`REFUSED: ${why}`] };
  }
}
