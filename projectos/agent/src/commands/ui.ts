/**
 * `projectos ui serve` — the decision inbox and status page, read-only, on this computer only (UI-1 slice 1).
 *
 *   projectos ui serve [--port N] [--status <project>]                       the ordinary page (default 4317; 0 takes any free port)
 *   projectos ui serve --port N --tailnet-name <name> [--status <project>]   a READ-ONLY instance for the owner's phone (UI-4)
 *   projectos ui serve --port N --tailnet-name <name> --tailnet-owner <login> [--status <project>]   the same, and devices signed in
 *                                                                           to Tailscale as <login> open it without the password (UI-5b)
 *   ... --tailnet-name <name> --tailnet-owner <login> --phone-key-file <path>   the same, and the phone copy gains the no-effect
 *                                                                           phone key check (PK-1). The file is read, never written.
 *
 * It is a SERVER, so it is started by the command-line entrypoint (bin/projectos.js), not by the synchronous command
 * table in cli.ts. The options are --port, --status <project>, --tailnet-name <name>, --tailnet-owner <login> and
 * --phone-key-file <path>: any other flag, and any word after `serve`, is refused. There is no host option: every instance listens on this computer only.
 *
 * UI-4: --tailnet-name starts a read-only instance. It is a separate process on its own port, so --port must be given with it.
 * It answers to that one Tailscale name in the Host header, so that `tailscale serve`, set up by the owner, can proxy to it. It
 * takes no note at all (ui/server.ts refuses every note POST) and its page shows no note form. The ordinary page never accepts
 * a tailnet name, and refuses any request that carries a proxy header.
 *
 * PK-1: --phone-key-file is valid only with BOTH --tailnet-name and --tailnet-owner, and never on the ordinary page. It names
 * the candidate record made by `projectos ui enrol-phone` (src/phoneKey/enrolCommand.ts), which must be outside this checkout,
 * readable, valid, and made for the same tailnet name. Then the phone copy serves the check routes (src/phoneKey/routes.ts) and
 * its page shows one plain link to them. The check decides nothing and writes nothing. Without the option the phone copy is
 * exactly what it was: no script, every POST refused. No enrol route is ever served by this command.
 *
 * UI-2a: every request needs the key this process prints ONCE, on its own line, never inside the address (ui/auth.ts). The
 * ordinary page writes only a note, through the note flow (ui/notes.ts); the command itself writes nothing.
 *
 * WHAT THIS COMMAND DOES NOT DO: it does not derive the checkout's identity itself. That is derived inside the page's own
 * gather (ui/identity.ts), through the page's narrowed Systems, so the identity path and the inbox path read the same
 * way. Serving writes nothing (see ui/narrow.ts for every read it makes). It does not start, set up or check Tailscale.
 */
import type { CommandContext } from '../context.js';
import { tenantSourceOf } from '../governedContext.js';
import { platformStopDirOf } from '../loop/platformStop.js';
import { isProjectId } from '@projectos/core';
import { readPhoneKeyRecord, phoneKeyPathProblem, phoneKeyRealPathProblem } from '../phoneKey/record.js';
import { createPhoneCheck } from '../phoneKey/routes.js';
import { createPage } from '../ui/page.js';
import { maskedOwnerLogin, ownerLoginProblem, startUiServer, TAILNET_NAME_PATTERN, type UiHandle } from '../ui/server.js';

export const UI_DEFAULT_PORT = 4317;

export const UI_USAGE: readonly string[] = [
  'Usage:',
  '  projectos ui serve [--port N] [--status <project>]   the decision inbox, status and notes, on this computer only (http://127.0.0.1:N/)',
  '  projectos ui serve --port N --tailnet-name <name> [--status <project>]   read-only, for your phone through Tailscale serve: no notes, no note form',
  '  projectos ui serve --port N --tailnet-name <name> --tailnet-owner <login> [--status <project>]   the same, and devices signed in to Tailscale as <login> need no password',
  '  projectos ui serve --port N --tailnet-name <name> --tailnet-owner <login> --phone-key-file <path> [--status <project>]   the same, with the phone key check: it decides nothing',
];

export type UiServeOptions =
  | { readonly ok: true; readonly port: number; readonly status: readonly string[]; readonly tailnetName?: string | undefined; readonly tailnetOwner?: string | undefined; readonly phoneKeyFile?: string | undefined }
  | { readonly ok: false; readonly lines: readonly string[] };

const refusedOptions = (reason: string): UiServeOptions => ({ ok: false, lines: [`REFUSED: ${reason}`, ...UI_USAGE] });

/** A flag name that is safe to print back: a lower-case letter, then lower-case letters, digits and hyphens, at most 40 characters in all. */
const PLAIN_FLAG_NAME = /^[a-z][a-z0-9-]{0,39}$/;

/**
 * UI-5c (UI5B-1): how the refusal names the flags it does not take. The argument reader takes `--name value` only, so
 * `--tailnet-owner=<login>` arrives here as ONE flag whose name holds the login. A name is therefore printed back only when it
 * is a plain flag name. Any other is never printed, in whole or in part: it is counted, and the line says how to write a value.
 */
function unknownFlagsReason(extra: readonly string[]): string {
  const plain = extra.filter((k) => PLAIN_FLAG_NAME.test(k));
  const hidden = extra.length - plain.length;
  const only = 'the page is served on 127.0.0.1 from this computer only, and --port, --status, --tailnet-name, --tailnet-owner and --phone-key-file are the only options';
  if (hidden === 0) return `${plain.map((k) => `--${k}`).join(', ')} is not offered: ${only}`;
  const unread = `${hidden === 1 ? 'one option is' : `${hidden} options are`} written in a form this command does not read, and ${hidden === 1 ? 'it is' : 'they are'} not shown here: write each option as --name, a space, then its value (--port 4318)`;
  if (plain.length === 0) return `${unread}. ${only[0]?.toUpperCase() ?? ''}${only.slice(1)}`;
  return `${unread}. Also, ${plain.map((k) => `--${k}`).join(', ')} is not offered: ${only}`;
}

/**
 * The flags and words `ui serve` accepts: exactly `serve`, the flag `--port` with a number, `--status` with a project, the
 * opt-in `--tailnet-name` with one Tailscale name, which needs `--port` too (UI-4), and `--tailnet-owner` with a login, which
 * needs `--tailnet-name` (UI-5b). Anything else is refused, never ignored: a `--host` or `--bind` is not a way to reach the
 * page from another computer, so it is named and refused.
 */
export function uiServeOptions(flags: Readonly<Record<string, string | boolean>>, positionals: readonly string[] = ['serve'], checkoutRoot?: string): UiServeOptions {
  const extra = Object.keys(flags).filter((k) => k !== 'port' && k !== 'status' && k !== 'tailnet-name' && k !== 'tailnet-owner' && k !== 'phone-key-file');
  if (extra.length > 0) {
    return refusedOptions(unknownFlagsReason(extra));
  }
  if (positionals.length !== 1 || positionals[0] !== 'serve') {
    // UI-5c (UI5C-G1): the stray words are counted, never printed. A login written as `--tailnet-owner = <login>` or after
    // `-tailnet-owner` (one hyphen) arrives here as a stray word, so printing the words would print the login.
    const stray = positionals[0] === 'serve' ? positionals.length - 1 : positionals.length;
    const what = stray === 1 ? 'one unexpected word' : `${stray} unexpected words`;
    return refusedOptions(`${what} on the command line, not shown here: the command is ui serve, followed only by options, each written as --name, a space, then its value (--port 4318)`);
  }
  const tailnet = flags['tailnet-name'];
  if (tailnet !== undefined) {
    if (typeof tailnet !== 'string') return refusedOptions('--tailnet-name needs a name, for example desk-pc.your-tailnet.ts.net');
    if (!TAILNET_NAME_PATTERN.test(tailnet)) {
      return refusedOptions('--tailnet-name must be a Tailscale machine name in lower case, of the form <device>.<tailnet>.ts.net (two labels, each 1 to 63 letters, digits or inner hyphens)');
    }
    if (flags['port'] === undefined) return refusedOptions('--tailnet-name needs --port too: the read-only instance has its own port, given explicitly');
  }
  // UI-5b: --tailnet-owner is valid ONLY with --tailnet-name. It is checked here, before anything listens.
  const owner = flags['tailnet-owner'];
  if (owner !== undefined) {
    if (tailnet === undefined) return refusedOptions('--tailnet-owner is valid only together with --tailnet-name');
    if (typeof owner !== 'string') return refusedOptions('--tailnet-owner needs a login, for example owner@example.com');
    const problem = ownerLoginProblem(owner);
    if (problem !== null) return refusedOptions(problem);
  }
  // PK-1: --phone-key-file is valid ONLY with both --tailnet-name and --tailnet-owner. The path is never printed back.
  const keyFile = flags['phone-key-file'];
  if (keyFile !== undefined) {
    if (tailnet === undefined || owner === undefined) return refusedOptions('--phone-key-file is valid only together with --tailnet-name and --tailnet-owner');
    if (checkoutRoot === undefined) return refusedOptions('--phone-key-file cannot be checked here: the checkout is not known');
    const problem = phoneKeyPathProblem(keyFile, checkoutRoot);
    if (problem !== null) return refusedOptions(problem);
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
  let statusIds: string[] = [];
  if (status !== undefined) {
    if (typeof status !== 'string' || !isProjectId(status)) return refusedOptions('--status must name one project (a project id)');
    statusIds = [status];
  }
  if (typeof tailnet !== 'string') return { ok: true, port, status: statusIds };
  if (typeof owner !== 'string') return { ok: true, port, status: statusIds, tailnetName: tailnet };
  if (typeof keyFile !== 'string') return { ok: true, port, status: statusIds, tailnetName: tailnet, tailnetOwner: owner };
  return { ok: true, port, status: statusIds, tailnetName: tailnet, tailnetOwner: owner, phoneKeyFile: keyFile };
}

export interface ServeResult {
  readonly code: number;
  readonly lines: readonly string[];
  /** Present when the server is running: the caller keeps the process alive and closes it on exit. */
  readonly handle?: UiHandle;
}

/** Start the page for this checkout. The caller keeps the process alive while `handle` is present. */
export async function serveUi(ctx: CommandContext, flags: Readonly<Record<string, string | boolean>>, positionals: readonly string[] = ['serve']): Promise<ServeResult> {
  const parsed = uiServeOptions(flags, positionals, ctx.root);
  if (!parsed.ok) return { code: 1, lines: parsed.lines };
  // PK-1: the candidate record is read ONCE, here, before anything listens. A missing or invalid one refuses the start: the
  // check routes exist only with a valid record. The reason names no path, no name and nothing from the file.
  let phone: ReturnType<typeof createPhoneCheck> | undefined;
  if (parsed.phoneKeyFile !== undefined && parsed.tailnetName !== undefined) {
    // PK1-G1 / PR131-01: where the path really leads, with links and junctions followed, must also be outside the checkout.
    const leads = phoneKeyRealPathProblem(parsed.phoneKeyFile, ctx.root);
    if (leads !== null) return { code: 1, lines: [`REFUSED: ${leads}`] };
    const read = readPhoneKeyRecord(parsed.phoneKeyFile);
    if (!read.ok) return { code: 1, lines: [`REFUSED: ${read.reason}`] };
    if (read.record.rpId !== parsed.tailnetName) {
      return { code: 1, lines: ['REFUSED: the phone key file was set up for a different --tailnet-name. Use the name it was set up with, or set the phone key up again in a new file'] };
    }
    phone = createPhoneCheck(read.record);
  }
  const page = createPage({
    sys: ctx.sys,
    root: ctx.root,
    source: { installRoot: tenantSourceOf(ctx).installRoot, stateDir: platformStopDirOf(ctx) },
    statusFor: parsed.status,
    readOnlyName: parsed.tailnetName,
    // UI-5b: the page says only that owner sign-in is on. The login is never given to the page.
    ownerSignIn: parsed.tailnetOwner !== undefined,
    // PK-1: the page learns only that the check is on, so it can show the one link. Nothing from the record reaches it.
    phoneKeyCheck: phone !== undefined,
  });
  try {
    const handle = await startUiServer({ port: parsed.port, app: page, tailnetName: parsed.tailnetName, tailnetOwner: parsed.tailnetOwner, phone });
    const phoneLines: readonly string[] =
      phone === undefined
        ? []
        : [
            'The phone key check is on: the phone copy has a link, Check my phone key. It decides nothing and changes nothing.',
            'The phone key is a candidate. It can approve nothing.',
          ];
    const ownerLines: readonly string[] =
      parsed.tailnetOwner === undefined
        ? []
        : [
            `Devices signed in to Tailscale as ${maskedOwnerLogin(parsed.tailnetOwner)} open this read-only page without a password.`,
            'Any program on this computer can send the same sign-in, so this does not guard against programs on this computer.',
            'The printed password still works.',
          ];
    const readOnlyLines: readonly string[] =
      parsed.tailnetName === undefined
        ? []
        : [
            `This read-only instance answers to ${parsed.tailnetName}, and it listens on this computer only.`,
            `It does not start, set up or check Tailscale. The Tailscale serve rule must point at port ${handle.port} and no other, and Funnel must stay off.`,
            'Notes cannot be sent from it.',
            'A forwarding rule pointed at the ordinary page\'s port would expose the writable page. Point it at this port only.',
          ];
    return {
      code: 0,
      handle,
      lines: [
        `ProjectOS decision inbox: ${handle.url}`,
        `Sign in with user name owner and this password: ${handle.key}`,
        'The password is shown once. It is not saved, and it ends when this window closes. Press Ctrl+C to stop.',
        ...readOnlyLines,
        ...ownerLines,
        ...phoneLines,
      ],
    };
  } catch (error) {
    const why = error instanceof Error ? error.message : 'the page could not start';
    return { code: 1, lines: [`REFUSED: ${why}`] };
  }
}
