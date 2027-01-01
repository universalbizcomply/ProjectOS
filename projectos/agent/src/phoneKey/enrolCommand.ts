/**
 * `projectos ui enrol-phone` (PK-1): set up a CANDIDATE phone key. A candidate has no authority: this slice only ever uses it
 * for the no-effect check in `ui serve`.
 *
 *   projectos ui enrol-phone --port N --tailnet-name <name> --tailnet-owner <login> --phone-key-file <path>
 *
 * All four options are required. BEFORE anything listens, the command refuses when: an option is missing or malformed; the
 * file path is not a full path outside this checkout; the platform stop is on; there is no interactive terminal; something
 * is already at the file path; or the folder for the file is not there. A port already in use is refused when it is opened.
 *
 * Then it serves ONLY the enrol routes (src/phoneKey/routes.ts), on this computer only, in the same request order as the
 * read-only page (the owner's Tailscale identity or the printed password, then the Host, then the route). These routes never
 * exist in `ui serve`. The run is open for at most ten minutes and takes ONE enrolment.
 *
 * THE LAST STEP IS AT THE COMPUTER. The phone shows a fingerprint of the new key. This command asks the owner to type it and
 * NEVER prints it, in any form, so what is typed can only have come from the phone's screen. On a match the candidate record
 * is written, create-only. Otherwise nothing is written. Limit: a program running as the same user can drive a terminal, so
 * this step ties the record to the phone that is in the owner's hand; it is not a defence against programs on this computer.
 */
import { createInterface } from 'node:readline';
import type { CommandContext } from '../context.js';
import { platformStopDirOf, platformStopRefusal } from '../loop/platformStop.js';
import { ownerLoginProblem, startUiServer, TAILNET_NAME_PATTERN, type UiApp, type UiHandle } from '../ui/server.js';
import { fingerprintMatches } from './fingerprint.js';
import { phoneKeyFileExists, phoneKeyFolderExists, phoneKeyPathProblem } from './record.js';
import { writeCandidateRecord } from './recordWrite.js';
import { createPhoneEnrol, ENROL_PAGE_PATH, type ProvedCandidate } from './routes.js';

export const ENROL_OPEN_MS = 10 * 60 * 1000;
export const ENROL_FINGERPRINT_TRIES = 3;

export const ENROL_USAGE: readonly string[] = [
  'Usage:',
  '  projectos ui enrol-phone --port N --tailnet-name <name> --tailnet-owner <login> --phone-key-file <path>   set up a candidate phone key (it can approve nothing); run it in a terminal window, with the read-only page stopped',
];

/** The terminal, as the command sees it. Tests pass their own; the real one reads the keyboard. */
export interface EnrolTerminal {
  /** True only when both the keyboard and the screen are a real terminal. */
  readonly interactive: boolean;
  print(line: string): void;
  /** One typed line, or null when the terminal closed or the time ran out. */
  ask(prompt: string, withinMs: number): Promise<string | null>;
}

export interface EnrolDeps {
  readonly terminal: EnrolTerminal;
  readonly clock?: () => number;
  readonly random?: (bytes: number) => Buffer;
  /** The sign-in password. Tests pass one; the command makes a new one per run. */
  readonly key?: string;
  /** How long the run stays open. Tests shorten it. */
  readonly openMs?: number;
  /** Called once the enrol routes are listening. Tests use it to drive the phone's side. */
  readonly onListening?: (handle: UiHandle) => void;
}

export interface EnrolOptions {
  readonly port: number;
  readonly tailnetName: string;
  readonly tailnetOwner: string;
  readonly file: string;
}

const NAMES = ['port', 'tailnet-name', 'tailnet-owner', 'phone-key-file'];

/** The options, or the reason they are refused. No value is ever printed back: a login or a path may be among them. */
export function enrolPhoneOptions(flags: Readonly<Record<string, string | boolean>>, positionals: readonly string[], checkoutRoot: string): { readonly ok: true; readonly options: EnrolOptions } | { readonly ok: false; readonly reason: string } {
  const no = (reason: string): { readonly ok: false; readonly reason: string } => ({ ok: false, reason });
  const extra = Object.keys(flags).filter((k) => !NAMES.includes(k));
  if (extra.length > 0) return no(`${extra.length === 1 ? 'one option is' : `${extra.length} options are`} not offered, and not shown here: --port, --tailnet-name, --tailnet-owner and --phone-key-file are the only options, each written as --name, a space, then its value`);
  if (positionals.length !== 1 || positionals[0] !== 'enrol-phone') return no('unexpected words on the command line, not shown here: the command is ui enrol-phone, followed only by its four options');
  for (const name of NAMES) if (typeof flags[name] !== 'string') return no(`--${name} is required, with a value`);
  const port = flags['port'] as string;
  if (!/^\d{1,5}$/.test(port) || Number(port) > 65535 || Number(port) === 0) return no('--port must be a whole number from 1 to 65535');
  const tailnetName = flags['tailnet-name'] as string;
  if (!TAILNET_NAME_PATTERN.test(tailnetName)) return no('--tailnet-name must be a Tailscale machine name in lower case, of the form <device>.<tailnet>.ts.net');
  const tailnetOwner = flags['tailnet-owner'] as string;
  const ownerProblem = ownerLoginProblem(tailnetOwner);
  if (ownerProblem !== null) return no(ownerProblem);
  const file = flags['phone-key-file'] as string;
  const pathProblem = phoneKeyPathProblem(file, checkoutRoot);
  if (pathProblem !== null) return no(pathProblem);
  return { ok: true, options: { port: Number(port), tailnetName, tailnetOwner, file } };
}

/** The enrol run serves no page of its own: only the phone routes. Nothing here is reachable (see `phoneOnly` in ui/server.ts). */
const NO_PAGE: UiApp = {
  html: () => Promise.resolve(''),
  review: () => Promise.resolve({ status: 404 }),
  send: () => Promise.resolve({ status: 404 }),
  refuse: () => undefined,
};

export interface EnrolResult {
  readonly code: number;
}

/** Run one enrolment. Everything it says goes through `deps.terminal.print`. */
export async function enrolPhone(ctx: CommandContext, flags: Readonly<Record<string, string | boolean>>, positionals: readonly string[], deps: EnrolDeps): Promise<EnrolResult> {
  const { terminal } = deps;
  const refuse = (reason: string, usage = false): EnrolResult => {
    terminal.print(`REFUSED: ${reason}`);
    if (usage) for (const line of ENROL_USAGE) terminal.print(line);
    return { code: 1 };
  };
  const parsed = enrolPhoneOptions(flags, positionals, ctx.root);
  if (!parsed.ok) return refuse(parsed.reason, true);
  const { port, tailnetName, tailnetOwner, file } = parsed.options;
  const halted = platformStopRefusal(ctx.sys, platformStopDirOf(ctx));
  if (halted !== null) {
    for (const line of halted) terminal.print(line);
    return { code: 2 };
  }
  // Each of these is checked BEFORE anything listens.
  if (!terminal.interactive) return refuse('ui enrol-phone needs an interactive terminal: the last step is typed at this computer. Run it in a terminal window, not from a script or a scheduled task');
  if (phoneKeyFileExists(file)) return refuse('a phone key file is already there, and it was not changed. This command never replaces one');
  if (!phoneKeyFolderExists(file)) return refuse('the folder for the phone key file is not there. Make the folder first');

  const clock = deps.clock ?? (() => Date.now());
  const openMs = deps.openMs ?? ENROL_OPEN_MS;
  let tellProved: (candidate: ProvedCandidate) => void = () => undefined;
  const provedLater = new Promise<ProvedCandidate>((resolve) => {
    tellProved = resolve;
  });
  const enrol = createPhoneEnrol(tailnetName, { ...(deps.clock ? { clock: deps.clock } : {}), ...(deps.random ? { random: deps.random } : {}), onProved: (c) => tellProved(c) });

  let handle: UiHandle;
  try {
    handle = await startUiServer({ port, app: NO_PAGE, tailnetName, tailnetOwner, phone: enrol.routes, phoneOnly: true, ...(deps.key !== undefined ? { key: deps.key } : {}), ...(deps.clock ? { clock: deps.clock } : {}) });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EADDRINUSE') return refuse(`port ${port} is in use. Stop the read-only page on that port first, then run this again`);
    return refuse(error instanceof Error ? error.message : 'the set-up page could not start');
  }
  const started = clock();
  const left = (): number => Math.max(0, openMs - (clock() - started));
  let timer: NodeJS.Timeout | undefined;
  try {
    terminal.print(`Phone key set-up is open on this computer only, port ${handle.port}, for ten minutes.`);
    terminal.print(`On your phone, open the address of your read-only page with ${ENROL_PAGE_PATH} on the end, and tap Set up now.`);
    terminal.print(`If the phone asks you to sign in: user name owner and this password: ${handle.key}`);
    terminal.print('The password is shown once. It is not saved, and it ends when this command ends.');
    terminal.print('The phone will show a number. This computer will not show it. You will be asked to type it here.');
    deps.onListening?.(handle);
    const candidate = await Promise.race([
      provedLater,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), left());
      }),
    ]);
    if (candidate === null) return refuse('no phone finished the set-up in ten minutes. Nothing was saved');
    terminal.print('A phone made a key and showed that it holds it.');
    for (let attempt = 1; attempt <= ENROL_FINGERPRINT_TRIES; attempt += 1) {
      const typed = await terminal.ask('Type the number the phone shows, then press Enter: ', left());
      if (typed === null) return refuse('the time ran out, or the terminal closed, before the number was typed. Nothing was saved');
      if (fingerprintMatches(typed, candidate.publicKeySpki)) {
        const written = writeCandidateRecord(file, {
          version: 1,
          status: 'candidate',
          credentialId: candidate.credentialId,
          publicKeySpki: candidate.publicKeySpki,
          rpId: tailnetName,
          backupEligible: candidate.backupEligible,
          createdAt: new Date(clock()).toISOString(),
        });
        if (!written.ok) return refuse(`${written.reason}. Nothing was saved`);
        terminal.print('The number matches. The phone key is saved as a candidate. A candidate can approve nothing.');
        terminal.print('Start the read-only page again with --phone-key-file to use Check my phone key.');
        return { code: 0 };
      }
      if (attempt < ENROL_FINGERPRINT_TRIES) terminal.print('That is not the number for the key that was set up. Read it from the phone and try again.');
    }
    return refuse('the number did not match in three tries. Nothing was saved. Delete the unused key on the phone (Settings, Passwords) and start again');
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    await handle.close();
  }
}

/** The real terminal: the keyboard and the screen of the window the command was started in. */
export function realTerminal(): EnrolTerminal {
  return {
    interactive: process.stdin.isTTY === true && process.stdout.isTTY === true,
    print: (line: string): void => {
      console.log(line);
    },
    ask: (prompt: string, withinMs: number): Promise<string | null> =>
      new Promise((resolve) => {
        const rl = createInterface({ input: process.stdin, output: process.stdout });
        let settled = false;
        const done = (value: string | null): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          rl.close();
          resolve(value);
        };
        const timer = setTimeout(() => done(null), withinMs);
        rl.once('close', () => done(null));
        rl.question(prompt, (answer) => done(answer));
      }),
  };
}
