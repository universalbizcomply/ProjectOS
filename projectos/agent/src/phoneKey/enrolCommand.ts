/**
 * `projectos ui enrol-phone` (PK-1): set up a CANDIDATE phone key. A candidate has no authority: this slice only ever uses it
 * for the no-effect check in `ui serve`.
 *
 *   projectos ui enrol-phone --port N --tailnet-name <name> --tailnet-owner <login> --phone-key-file <path>
 *
 * All four options are required. BEFORE anything listens, the command refuses when: an option is missing or malformed; the
 * file path is not a full path outside this checkout, by its spelling or by where it really leads (a link or a junction into
 * the checkout is refused); the platform stop is on; there is no interactive terminal; something is already at the file path;
 * or the folder for the file is not there. A port already in use is refused when it is opened.
 *
 * Then it serves ONLY the enrol routes (src/phoneKey/routes.ts), on this computer only, in the same request order as the
 * read-only page (the owner's Tailscale identity or the printed password, then the Host, then the route). These routes never
 * exist in `ui serve`. The run is open for at most ten minutes and takes ONE enrolment.
 *
 * THE LAST STEP IS AT THE COMPUTER. The phone shows a fingerprint of the new key. This command asks the owner to type it. It
 * NEVER prints it, in any form, and the typing itself is not shown (PR131-02: the terminal is read key by key with echo off,
 * and nothing is printed for a key). Immediately before writing, the command looks again at where the file path really leads
 * and at the ten-minute limit (PR131-01, PR131-03); past the limit nothing is written, even when the number matches. On a
 * match inside the limit the candidate record is published, create-only and all at once (recordWrite.ts).
 *
 * WHAT A MATCH SHOWS: the number typed is the fingerprint of the candidate key, that is, of the public key a client supplied
 * and proved it holds the private key for. It does NOT show which device made the key. A person who reads the number from
 * their own phone's screen ties the record to that phone; a program running as the same user can start this command, supply a
 * key of its own and drive the terminal, so this step is not a defence against programs on this computer (PK1-R3).
 */
import { performance } from 'node:perf_hooks';
import type { CommandContext } from '../context.js';
import { platformStopDirOf, platformStopRefusal } from '../loop/platformStop.js';
import { ownerLoginProblem, startUiServer, TAILNET_NAME_PATTERN, type UiApp, type UiHandle } from '../ui/server.js';
import { fingerprintMatches } from './fingerprint.js';
import { phoneKeyFileExists, phoneKeyFolderExists, phoneKeyPathProblem, phoneKeyRealLocation } from './record.js';
import { writeCandidateRecord, type RecordFiles } from './recordWrite.js';
import { createPhoneEnrol, ENROL_PAGE_PATH, type ProvedCandidate } from './routes.js';

export const ENROL_OPEN_MS = 10 * 60 * 1000;
export const ENROL_FINGERPRINT_TRIES = 3;
export const ENROL_PROMPT = 'Type the number the phone shows, then press Enter. The number will not show as you type: ';
/** The longest line the hidden reader keeps. The number is sixteen digits; further keys are dropped. */
export const HIDDEN_LINE_MAX = 64;

export const ENROL_USAGE: readonly string[] = [
  'Usage:',
  '  projectos ui enrol-phone --port N --tailnet-name <name> --tailnet-owner <login> --phone-key-file <path>   set up a candidate phone key (it can approve nothing); run it in a terminal window, with the read-only page stopped',
];

/** The terminal, as the command sees it. Tests pass their own; the real one reads the keyboard. */
export interface EnrolTerminal {
  /** True only when both the keyboard and the screen are a real terminal. */
  readonly interactive: boolean;
  print(line: string): void;
  /** One typed line, read WITHOUT showing it, or null when the terminal closed, the typing was cancelled or the time ran out. */
  ask(prompt: string, withinMs: number): Promise<string | null>;
}

export interface EnrolDeps {
  readonly terminal: EnrolTerminal;
  readonly clock?: () => number;
  /**
   * PR131-03: the clock the ten-minute limit is measured on, in milliseconds. The default is the process's monotonic clock,
   * which a change to the computer's date and time does not move. `clock` above is the date and time, used for the record's
   * `createdAt` and by the routes. Tests pass their own.
   */
  readonly monotonic?: () => number;
  readonly random?: (bytes: number) => Buffer;
  /** The file system calls the record writer makes. Tests pass their own to make one fail; the default is the real ones. */
  readonly files?: RecordFiles;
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
  // PK1-G1 / PR131-01 / PR131-10: where the path really leads, with links and junctions followed. The two lines above looked
  // at the path as it was spelt (for the plainer refusals); from here on the resolved location is the one that is looked at
  // and written to. It is looked at again before the write.
  const where = phoneKeyRealLocation(file, ctx.root);
  if (!where.ok) return refuse(where.reason);
  if (phoneKeyFileExists(where.file)) return refuse('a phone key file is already there, and it was not changed. This command never replaces one');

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
  const monotonic = deps.monotonic ?? ((): number => performance.now());
  const started = monotonic();
  const left = (): number => Math.max(0, openMs - (monotonic() - started));
  /** True from the exact end of the open time onwards. */
  const expired = (): boolean => monotonic() - started >= openMs;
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
      const typed = await terminal.ask(ENROL_PROMPT, left());
      if (typed === null) return refuse('the number was not typed: the time ran out, the terminal closed, or the typing was cancelled. Nothing was saved');
      const matches = fingerprintMatches(typed, candidate.publicKeySpki);
      // PR131-01 / PR131-10: immediately before a write, where the path really leads is looked at again. It must be the same
      // location as at the start: that location, and no other spelling, is what is written to.
      const again = matches ? phoneKeyRealLocation(file, ctx.root) : null;
      const moved = again === null ? null : !again.ok ? again.reason : again.file !== where.file ? 'the folder for the phone key file now leads somewhere else' : null;
      // PR131-03: the limit is looked at AFTER the typing returned and immediately before the write: the terminal is not
      // relied on to stop at the limit. At the limit or past it nothing is written, whatever was typed.
      if (expired()) return refuse('the ten minutes ran out before the number was checked. Nothing was saved. Delete the unused key on the phone (Settings, Passwords) and start again');
      if (moved !== null) return refuse(`${moved}. Nothing was saved`);
      if (matches) {
        const written = writeCandidateRecord(where.file, {
          version: 1,
          status: 'candidate',
          credentialId: candidate.credentialId,
          publicKeySpki: candidate.publicKeySpki,
          rpId: tailnetName,
          backupEligible: candidate.backupEligible,
          createdAt: new Date(clock()).toISOString(),
        }, deps.files);
        // PR131-04 / PR131-11: a refusal from the writer means no phone key file was made. "Nothing was saved" is said only
        // when the temporary file is gone as well; when it could not be removed, the command says that instead.
        if (!written.ok) return refuse(written.spareLeft ? `${written.reason}. No phone key file was saved, but a temporary copy could not be removed. It is in the folder chosen for the phone key file, its name ends in .tmp, it may hold the record, and it can be deleted` : `${written.reason}. Nothing was saved`);
        terminal.print('The number matches. The phone key is saved as a candidate. A candidate can approve nothing.');
        terminal.print('Start the read-only page again with --phone-key-file to use Check my phone key.');
        if (written.spareLeft) terminal.print('A temporary copy could not be removed. It is beside the phone key file, its name ends in .tmp, it holds the same record, and it can be deleted.');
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

/** What the hidden reader needs of a keyboard: a stream of keys, and the switch that turns the terminal's own echo off. */
export type HiddenInput = NodeJS.ReadableStream & { setRawMode?: (on: boolean) => unknown; readonly isRaw?: boolean };
export interface HiddenOutput {
  write(text: string): unknown;
}

/**
 * PR131-02 / PR131-12: one line from the keyboard, read WITHOUT showing it. The terminal is put in raw mode, so it echoes
 * nothing and hands over each key, and that is done BEFORE the prompt is printed: nobody is invited to type while the echo is
 * still on. NOTHING is printed for a key (no star, no dot), so neither the number nor its length is on the screen.
 * Enter ends the line. Backspace removes the last key. Ctrl+C and Ctrl+D cancel (null). The time limit, and a keyboard that
 * closes, also give null. An arrow or function key that arrives as one chunk of its own is ignored. At the end the terminal
 * is put back in the mode it was in on entry (if that fails, the terminal is taken to be gone and nothing more is done about
 * it), the keyboard is released, and one line break is printed if the prompt was (no prompt, no line break).
 *
 * What it does not do (recorded as PR131-13, LOW): it does not piece together an escape sequence that arrives in parts or
 * behind other keys, so such a key can put stray characters in the line; the number then does not match and is asked again.
 * And keys typed BEFORE this is called are outside it: whether the terminal showed them is the terminal's own doing.
 * PR131-14 (LOW, open): the note that a line ended on a carriage return is kept even when its line feed came in the same
 * chunk, so the next read on the same keyboard passes over one leading line feed that it should have taken as an empty line.
 *
 * A keyboard whose echo cannot be turned off (no raw mode) is not read at all, and is shown no prompt: the answer is null.
 */
export function readHiddenLine(input: HiddenInput, output: HiddenOutput, prompt: string, withinMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    if (typeof input.setRawMode !== 'function') {
      resolve(null);
      return;
    }
    const setRaw = input.setRawMode.bind(input);
    // PR131-13: the mode the terminal was in on entry is the mode it is put back to.
    const rawBefore = input.isRaw === true;
    let line = '';
    let settled = false;
    let prompted = false;
    let timer: NodeJS.Timeout | undefined;
    // A line ended by carriage return may be followed by a line feed in a later chunk: that line feed belongs to the line
    // already read, and is not an empty answer to the next question.
    let skipLineFeed = ENDED_ON_RETURN.has(input);
    ENDED_ON_RETURN.delete(input);
    const finish = (value: string | null): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      input.removeListener('data', onData);
      input.removeListener('end', onClosed);
      input.removeListener('close', onClosed);
      input.removeListener('error', onClosed);
      try {
        setRaw(rawBefore);
      } catch {
        // The terminal has gone; there is no mode left to restore.
      }
      try {
        input.pause();
        if (prompted) output.write('\n');
      } catch {
        // The screen has gone. The answer is still given.
      }
      resolve(value);
    };
    const onClosed = (): void => finish(null);
    const onData = (chunk: Buffer | string): void => {
      const keys = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      // An arrow or function key arrives as one chunk that starts with the escape character: none of it is part of the line.
      if (keys.startsWith('\u001b')) return;
      for (const key of keys) {
        const afterReturn = skipLineFeed;
        skipLineFeed = false;
        if (key === '\n' && afterReturn) continue;
        if (key === '\r') {
          ENDED_ON_RETURN.add(input);
          return finish(line);
        }
        if (key === '\n') return finish(line);
        if (key === '\u0003' || key === '\u0004') return finish(null);
        if (key === '\u007f' || key === '\b') {
          line = line.slice(0, -1);
          continue;
        }
        if (key < ' ') continue;
        if (line.length < HIDDEN_LINE_MAX) line += key;
      }
    };
    // PR131-12, THE ORDER. The terminal's echo is turned off and the listeners are in place BEFORE anything invites typing.
    // If the echo cannot be turned off, no prompt is shown at all. Only then is the prompt printed and the keyboard read.
    try {
      input.on('data', onData);
      input.on('end', onClosed);
      input.on('close', onClosed);
      input.on('error', onClosed);
      timer = setTimeout(() => finish(null), withinMs);
      setRaw(true);
      output.write(prompt);
      prompted = true;
      input.resume();
    } catch {
      finish(null);
    }
  });
}

/** The keyboards whose last hidden line ended on a carriage return (see `skipLineFeed` above). */
const ENDED_ON_RETURN = new WeakSet<object>();

/** The real terminal: the keyboard and the screen of the window the command was started in. */
export function realTerminal(): EnrolTerminal {
  return {
    interactive: process.stdin.isTTY === true && process.stdout.isTTY === true,
    print: (line: string): void => {
      console.log(line);
    },
    ask: (prompt: string, withinMs: number): Promise<string | null> => readHiddenLine(process.stdin, process.stdout, prompt, withinMs),
  };
}
