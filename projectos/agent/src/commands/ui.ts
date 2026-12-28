/**
 * `projectos ui serve` — the decision inbox and status page, read-only, on this computer only (UI-1 slice 1).
 *
 *   projectos ui serve [--port N] [--status <project>]   serve http://127.0.0.1:N/ (default 4317; 0 takes any free port)
 *
 * It is a SERVER, so it is started by the command-line entrypoint (bin/projectos.js), not by the synchronous command
 * table in cli.ts. The options are --port and --status <project>: any other flag, and any word after `serve`, is refused.
 * There is no host option: the page is reachable from this computer only.
 *
 * UI-2a: every request needs the key this process prints ONCE, on its own line, never inside the address (ui/auth.ts). The
 * page writes only a note, through the note flow (ui/notes.ts); the command itself writes nothing.
 *
 * WHAT THIS COMMAND DOES NOT DO: it does not derive the checkout's identity itself. That is derived inside the page's own
 * gather (ui/identity.ts), through the page's narrowed Systems, so the identity path and the inbox path read the same
 * way. Serving writes nothing (see ui/narrow.ts for every read it makes).
 */
import type { CommandContext } from '../context.js';
import { tenantSourceOf } from '../governedContext.js';
import { platformStopDirOf } from '../loop/platformStop.js';
import { isProjectId } from '@projectos/core';
import { createPage } from '../ui/page.js';
import { startUiServer, type UiHandle } from '../ui/server.js';

export const UI_DEFAULT_PORT = 4317;

export const UI_USAGE: readonly string[] = [
  'Usage:',
  '  projectos ui serve [--port N] [--status <project>]   the decision inbox, status and notes, on this computer only (http://127.0.0.1:N/)',
];

export type UiServeOptions = { readonly ok: true; readonly port: number; readonly status: readonly string[] } | { readonly ok: false; readonly lines: readonly string[] };

const refusedOptions = (reason: string): UiServeOptions => ({ ok: false, lines: [`REFUSED: ${reason}`, ...UI_USAGE] });

/**
 * The flags and words `ui serve` accepts: exactly `serve`, and the flag `--port` with a number. Anything else is refused,
 * never ignored: a `--host` or `--bind` is not a way to reach the page from another computer, so it is named and refused.
 */
export function uiServeOptions(flags: Readonly<Record<string, string | boolean>>, positionals: readonly string[] = ['serve']): UiServeOptions {
  const extra = Object.keys(flags).filter((k) => k !== 'port' && k !== 'status');
  if (extra.length > 0) {
    return refusedOptions(`${extra.map((k) => `--${k}`).join(', ')} is not offered: the page is served on 127.0.0.1 from this computer only, and --port and --status are the only options`);
  }
  if (positionals.length !== 1 || positionals[0] !== 'serve') {
    return refusedOptions(`unexpected words after serve: ${positionals.slice(1).map((p) => `"${p}"`).join(' ') || '(none expected)'}`);
  }
  const raw = flags['port'];
  let port = UI_DEFAULT_PORT;
  if (raw !== undefined) {
    if (typeof raw !== 'string' || !/^\d{1,5}$/.test(raw) || Number(raw) > 65535) {
      return refusedOptions('--port must be a whole number from 0 to 65535');
    }
    port = Number(raw);
  }
  const status = flags['status'];
  if (status === undefined) return { ok: true, port, status: [] };
  if (typeof status !== 'string' || !isProjectId(status)) return refusedOptions('--status must name one project (a project id)');
  return { ok: true, port, status: [status] };
}

export interface ServeResult {
  readonly code: number;
  readonly lines: readonly string[];
  /** Present when the server is running: the caller keeps the process alive and closes it on exit. */
  readonly handle?: UiHandle;
}

/** Start the page for this checkout. The caller keeps the process alive while `handle` is present. */
export async function serveUi(
  ctx: CommandContext,
  flags: Readonly<Record<string, string | boolean>>,
  positionals: readonly string[] = ['serve'],
): Promise<ServeResult> {
  const parsed = uiServeOptions(flags, positionals);
  if (!parsed.ok) return { code: 1, lines: parsed.lines };
  const page = createPage({
    sys: ctx.sys,
    root: ctx.root,
    source: { installRoot: tenantSourceOf(ctx).installRoot, stateDir: platformStopDirOf(ctx) },
    statusFor: parsed.status,
  });
  try {
    const handle = await startUiServer({ port: parsed.port, app: page });
    return {
      code: 0,
      handle,
      lines: [
        `ProjectOS decision inbox: ${handle.url}`,
        `Sign in with user name owner and this password: ${handle.key}`,
        'The password is shown once. It is not saved, and it ends when this window closes. Press Ctrl+C to stop.',
      ],
    };
  } catch (error) {
    const why = error instanceof Error ? error.message : 'the page could not start';
    return { code: 1, lines: [`REFUSED: ${why}`] };
  }
}
