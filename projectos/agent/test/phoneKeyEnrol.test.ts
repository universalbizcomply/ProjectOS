/**
 * PK-1: `projectos ui enrol-phone`, driven end to end with a software authenticator and a test terminal. The refusals that
 * come before anything listens, the enrol routes and their guards, the fingerprint typed at the computer, the create-only
 * record, and that the inbox is byte for byte what it was after an enrolment and several checks.
 */
import { createServer, type Server } from 'node:net';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, symlinkSync, writeFileSync } from 'node:fs';
import * as fs from 'node:fs';
import { PassThrough } from 'node:stream';
import { basename, dirname, join, sep } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { inbox as core } from '@projectos/core';
import { parseArgs, run } from '../src/cli.js';
import { inbox } from '../src/commands/inbox.js';
import { serveUi } from '../src/commands/ui.js';
import { loadAllCards } from '../src/inboxStore.js';
import { engagePlatformStop } from '../src/loop/platformStop.js';
import { ENROL_FINGERPRINT_TRIES, ENROL_OPEN_MS, ENROL_PROMPT, enrolPhone, enrolPhoneOptions, HIDDEN_LINE_MAX, readHiddenLine, type EnrolTerminal, type HiddenInput } from '../src/phoneKey/enrolCommand.js';
import { fingerprintDigits, fingerprintShown } from '../src/phoneKey/fingerprint.js';
import { ENROL_PAGE, ENROL_SCRIPT } from '../src/phoneKey/pages.js';
import { parsePhoneKeyRecord, phoneKeyPathProblem, phoneKeyRealLocation, phoneKeyRealPathProblem } from '../src/phoneKey/record.js';
import type { RecordFiles } from '../src/phoneKey/recordWrite.js';
import { CHECK_BEGIN_PATH, CHECK_FINISH_PATH, createPhoneEnrol, ENROL_BEGIN_PATH, ENROL_CREATED_PATH, ENROL_PROVED_PATH } from '../src/phoneKey/routes.js';
import { PHONE_PAGE_CSP, type UiHandle } from '../src/ui/server.js';
import { nodeSystem } from '../src/system.js';
import { basicOf, treeBytes } from './support/noteWorld.js';
import { b64, checkoutWithInbox, fieldsOfAssertion, fieldsOfCreation, NAME, ORIGIN, OTHER_NAME, OWNER, ownerGet, phonePost, send, SoftPhone, UP, UV, type Checkout, type Tweak } from './support/phoneWorld.js';
import { cleanupScratch, NOW, TENANT } from './support/uiWorld.js';

vi.setConfig({ testTimeout: 60_000 });
afterAll(cleanupScratch);

const bytesOf = (text: string): Buffer => Buffer.from(text, 'base64url');
let shared: Checkout | undefined;
const world = (): Checkout => (shared ??= checkoutWithInbox());
let fileNumber = 0;
const newFile = (w: Checkout = world()): string => join(w.keyDir, `phone-${(fileNumber += 1)}.json`);
const flagsOf = (file: string, port = '0'): Record<string, string> => ({ port, 'tailnet-name': NAME, 'tailnet-owner': OWNER, 'phone-key-file': file });

/** A terminal a test drives: what is printed is kept, and each question is answered by the test. */
function terminalOf(answers: (asked: number, prompt: string) => string | null | Promise<string | null>, interactive = true): EnrolTerminal & { readonly lines: string[]; readonly prompts: string[] } {
  const lines: string[] = [];
  const prompts: string[] = [];
  return {
    interactive,
    lines,
    prompts,
    print: (line) => {
      lines.push(line);
    },
    ask: async (prompt) => {
      prompts.push(prompt);
      return answers(prompts.length, prompt);
    },
  };
}

/** The phone's side of an enrolment, over HTTP. Returns the fingerprint the phone is shown. */
async function phoneEnrols(port: number, phone: SoftPhone, createTweak: Tweak = {}, proofTweak: Tweak = {}): Promise<{ readonly fingerprint: unknown; readonly created: Record<string, unknown>; readonly proved: Record<string, unknown> }> {
  const started = await phonePost(port, ENROL_BEGIN_PATH, {});
  const c1 = started.json['challenge'] as string;
  const created = await phonePost(port, ENROL_CREATED_PATH, fieldsOfCreation(c1, phone.creation(bytesOf(c1), createTweak)));
  if (created.json['ok'] !== true) return { fingerprint: undefined, created: created.json, proved: {} };
  const c2 = created.json['challenge'] as string;
  const proved = await phonePost(port, ENROL_PROVED_PATH, fieldsOfAssertion(c2, phone.assertion(bytesOf(c2), proofTweak)));
  return { fingerprint: proved.json['fingerprint'], created: created.json, proved: proved.json };
}

/** The port 0 cannot be asked for here (the command needs a real port), so a free one is found first. */
async function freePort(): Promise<number> {
  const s: Server = createServer();
  await new Promise<void>((done) => s.listen(0, '127.0.0.1', () => done()));
  const address = s.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  await new Promise<void>((done) => s.close(() => done()));
  return port;
}

interface Run {
  readonly code: number;
  readonly terminal: ReturnType<typeof terminalOf>;
  readonly file: string;
  readonly shown: unknown;
}

/** One whole run: the command, the phone enrolling as soon as the routes listen, and the answers typed at the terminal. */
async function enrolRun(phone: SoftPhone, typed: (shown: string, asked: number) => string | null, opts: { readonly file?: string; readonly world?: Checkout; readonly phoneActs?: (handle: UiHandle) => Promise<unknown>; readonly openMs?: number; readonly monotonic?: () => number; readonly files?: RecordFiles } = {}): Promise<Run> {
  const w = opts.world ?? world();
  const file = opts.file ?? newFile(w);
  let shown: unknown;
  let acted: Promise<unknown> = Promise.resolve();
  const terminal = terminalOf(async (asked) => {
    await acted;
    return typed(String(shown), asked);
  });
  const result = await enrolPhone(w.ctx, flagsOf(file, String(await freePort())), ['enrol-phone'], {
    terminal,
    ...(opts.openMs === undefined ? {} : { openMs: opts.openMs }),
    ...(opts.monotonic === undefined ? {} : { monotonic: opts.monotonic }),
    ...(opts.files === undefined ? {} : { files: opts.files }),
    onListening: (handle) => {
      acted = (opts.phoneActs ?? (async (h: UiHandle) => {
        shown = (await phoneEnrols(h.port, phone)).fingerprint;
      }))(handle);
    },
  });
  await acted;
  return { code: result.code, terminal, file, shown };
}

describe('refused before anything listens', () => {
  const outside = process.platform === 'win32' ? 'C:\\keys\\phone.json' : '/keys/phone.json';
  const root = process.platform === 'win32' ? 'C:\\work\\checkout' : '/work/checkout';
  const all = { port: '4318', 'tailnet-name': NAME, 'tailnet-owner': OWNER, 'phone-key-file': outside };

  it('all four options are required, and a refusal repeats no value', () => {
    expect(enrolPhoneOptions(all, ['enrol-phone'], root)).toEqual({ ok: true, options: { port: 4318, tailnetName: NAME, tailnetOwner: OWNER, file: outside } });
    for (const name of Object.keys(all)) {
      const flags: Record<string, string | boolean> = { ...all };
      delete flags[name];
      const parsed = enrolPhoneOptions(flags, ['enrol-phone'], root);
      expect(parsed, name).toEqual({ ok: false, reason: `--${name} is required, with a value` });
      expect(enrolPhoneOptions({ ...all, [name]: true }, ['enrol-phone'], root).ok).toBe(false);
    }
    const cases: Record<string, string | boolean>[] = [
      { ...all, port: '0' },
      { ...all, port: '70000' },
      { ...all, 'tailnet-name': 'Desk-PC.example-net.ts.net' },
      { ...all, 'tailnet-owner': 'not a login' },
      { ...all, 'phone-key-file': 'phone.json' },
      { ...all, 'phone-key-file': join(root, 'phone.json') },
      { ...all, host: '0.0.0.0' },
      { ...all, [`tailnet-owner=${OWNER}`]: true },
    ];
    for (const flags of cases) {
      const parsed = enrolPhoneOptions(flags, ['enrol-phone'], root);
      expect(parsed.ok).toBe(false);
      if (parsed.ok) continue;
      for (const value of [OWNER, 'not a login', join(root, 'phone.json'), '0.0.0.0', 'Desk-PC']) expect(parsed.reason).not.toContain(value);
    }
    expect(enrolPhoneOptions(all, ['enrol-phone', OWNER], root)).toMatchObject({ ok: false });
    expect(enrolPhoneOptions(all, ['serve'], root)).toMatchObject({ ok: false });
  });

  it('through the real argument reader the four options are read', () => {
    const { flags, positionals } = parseArgs(['ui', 'enrol-phone', '--port', '4318', '--tailnet-name', NAME, '--tailnet-owner', OWNER, '--phone-key-file', outside]);
    expect(enrolPhoneOptions(flags, positionals, root).ok).toBe(true);
  });

  it('the synchronous command table does not run it', () => {
    const w = world();
    const result = run(w.ctx, ['ui', 'enrol-phone', '--port', '4318', '--tailnet-name', NAME, '--tailnet-owner', OWNER, '--phone-key-file', newFile(w)]);
    expect(result.code).toBe(1);
    expect(result.lines.join('\n')).toContain('REFUSED');
  });

  it('without an interactive terminal it is refused, nothing listens, and nothing is written', async () => {
    const w = world();
    const file = newFile(w);
    const port = await freePort();
    let listened = false;
    const terminal = terminalOf(() => null, false);
    const result = await enrolPhone(w.ctx, flagsOf(file, String(port)), ['enrol-phone'], { terminal, onListening: () => (listened = true) });
    expect(result.code).toBe(1);
    expect(listened).toBe(false);
    expect(terminal.lines).toEqual(['REFUSED: ui enrol-phone needs an interactive terminal: the last step is typed at this computer. Run it in a terminal window, not from a script or a scheduled task']);
    expect(terminal.prompts).toEqual([]);
    expect(existsSync(file)).toBe(false);
    // The port is still free: a listener can take it.
    const probe = createServer();
    await new Promise<void>((done, fail) => probe.once('error', fail).listen(port, '127.0.0.1', () => done()));
    await new Promise<void>((done) => probe.close(() => done()));
  });

  it('when a file is already there it is refused, nothing listens, and the file is not changed', async () => {
    const w = world();
    const file = newFile(w);
    writeFileSync(file, 'something the owner keeps');
    let listened = false;
    const terminal = terminalOf(() => null);
    const result = await enrolPhone(w.ctx, flagsOf(file, String(await freePort())), ['enrol-phone'], { terminal, onListening: () => (listened = true) });
    expect(result.code).toBe(1);
    expect(listened).toBe(false);
    expect(terminal.lines).toEqual(['REFUSED: a phone key file is already there, and it was not changed. This command never replaces one']);
    expect(readFileSync(file, 'utf8')).toBe('something the owner keeps');
  });

  it('when the folder for the file is not there it is refused before anything listens', async () => {
    const w = world();
    let listened = false;
    const terminal = terminalOf(() => null);
    const result = await enrolPhone(w.ctx, flagsOf(join(w.keyDir, 'no-such-folder', 'phone.json'), String(await freePort())), ['enrol-phone'], { terminal, onListening: () => (listened = true) });
    expect(result.code).toBe(1);
    expect(listened).toBe(false);
    expect(terminal.lines[0]).toMatch(/^REFUSED: the folder for the phone key file is not there/);
  });

  it('a file path inside the checkout is refused, and the path is not printed', async () => {
    const w = world();
    const inside = join(w.root, 'phone.json');
    const terminal = terminalOf(() => null);
    const result = await enrolPhone(w.ctx, flagsOf(inside, '4318'), ['enrol-phone'], { terminal });
    expect(result.code).toBe(1);
    expect(terminal.lines[0]).toMatch(/^REFUSED: --phone-key-file must be outside this checkout/);
    expect(terminal.lines.join('\n')).not.toContain(inside);
    expect(existsSync(inside)).toBe(false);
  });

  it('under the owner\u0027s emergency stop it is refused, nothing listens, and nothing is written', async () => {
    const w = checkoutWithInbox();
    const file = newFile(w);
    const engaged = engagePlatformStop(nodeSystem, w.inst.stateDir, { reason: 'before set-up', engagedBy: 'tester' }, () => 'STOP-20261227T100000Z-0123456789ab');
    expect(engaged.kind).not.toBe('FAILED');
    let listened = false;
    const terminal = terminalOf(() => null);
    const result = await enrolPhone(w.ctx, flagsOf(file, String(await freePort())), ['enrol-phone'], { terminal, onListening: () => (listened = true) });
    expect(result.code).toBe(2);
    expect(listened).toBe(false);
    expect(terminal.prompts).toEqual([]);
    expect(existsSync(file)).toBe(false);
  });

  it('a port in use is refused, and nothing is written', async () => {
    const w = world();
    const file = newFile(w);
    const holder = createServer();
    await new Promise<void>((done) => holder.listen(0, '127.0.0.1', () => done()));
    const address = holder.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    try {
      const terminal = terminalOf(() => null);
      const result = await enrolPhone(w.ctx, flagsOf(file, String(port)), ['enrol-phone'], { terminal });
      expect(result.code).toBe(1);
      expect(terminal.lines).toEqual([`REFUSED: port ${port} is in use. Stop the read-only page on that port first, then run this again`]);
      expect(terminal.prompts).toEqual([]);
      expect(existsSync(file)).toBe(false);
    } finally {
      await new Promise<void>((done) => holder.close(() => done()));
    }
  });
});

describe('one enrolment', () => {
  it('the phone makes a key and proves it, the owner types the number the phone shows, and a candidate record is written', async () => {
    const phone = new SoftPhone();
    const r = await enrolRun(phone, (shown) => shown);
    expect(r.code).toBe(0);
    expect(r.shown).toBe(fingerprintShown(phone.spki));
    const read = parsePhoneKeyRecord(readFileSync(r.file, 'utf8'));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.record).toMatchObject({ version: 1, status: 'candidate', rpId: NAME, backupEligible: true });
    expect(read.record.publicKeySpki.equals(phone.spki)).toBe(true);
    expect(read.record.credentialId.equals(phone.credentialId)).toBe(true);
    expect(Number.isNaN(Date.parse(read.record.createdAt))).toBe(false);
    expect(r.terminal.prompts).toEqual(['Type the number the phone shows, then press Enter. The number will not show as you type: ']);
    expect(ENROL_PROMPT).toBe(r.terminal.prompts[0]);
    expect(r.terminal.lines.at(-2)).toBe('The number matches. The phone key is saved as a candidate. A candidate can approve nothing.');
  });

  it('the computer never prints the fingerprint, the key, the login, the network name or the file path', async () => {
    const phone = new SoftPhone();
    const r = await enrolRun(phone, (shown) => shown);
    expect(r.code).toBe(0);
    const text = [...r.terminal.lines, ...r.terminal.prompts].join('\n');
    const digits = fingerprintDigits(phone.spki);
    for (const secret of [digits, fingerprintShown(phone.spki), b64(phone.spki), b64(phone.credentialId), OWNER, NAME, r.file]) expect(text, secret).not.toContain(secret);
    // Nothing printed holds a run of digits at all, once the two lines that carry the port and the password are set aside.
    const fixed = r.terminal.lines.filter((l) => !l.startsWith('Phone key set-up is open') && !l.startsWith('If the phone asks you to sign in')).join('\n');
    expect(fixed).not.toMatch(/\d{3}/);
    expect(r.terminal.prompts.join('\n')).not.toMatch(/\d/);
    // The same holds when the wrong number is typed three times.
    const other = new SoftPhone();
    const bad = await enrolRun(other, () => '0000 0000 0000 0000');
    const badText = [...bad.terminal.lines, ...bad.terminal.prompts].join('\n');
    const otherDigits = fingerprintDigits(other.spki);
    for (const secret of [otherDigits, fingerprintShown(other.spki)]) expect(badText, secret).not.toContain(secret);
    expect(bad.terminal.lines.filter((l) => !l.startsWith('Phone key set-up is open') && !l.startsWith('If the phone asks you to sign in')).join('\n')).not.toMatch(/\d{3}/);
  });

  it('the typed number may be written without spaces, or with hyphens', async () => {
    const phone = new SoftPhone();
    expect((await enrolRun(phone, (shown) => shown.replace(/ /g, ''))).code).toBe(0);
    const again = new SoftPhone();
    expect((await enrolRun(again, (shown) => shown.replace(/ /g, '-'))).code).toBe(0);
  });

  it('a wrong number three times writes nothing; the third try is the last', async () => {
    expect(ENROL_FINGERPRINT_TRIES).toBe(3);
    const phone = new SoftPhone();
    const r = await enrolRun(phone, () => '1111 2222 3333 4444');
    expect(r.code).toBe(1);
    expect(r.terminal.prompts.length).toBe(3);
    expect(existsSync(r.file)).toBe(false);
    expect(r.terminal.lines.at(-1)).toMatch(/^REFUSED: the number did not match in three tries\. Nothing was saved/);
  });

  it('the right number on the third try is accepted; it would not be asked a fourth time', async () => {
    const phone = new SoftPhone();
    const r = await enrolRun(phone, (shown, asked) => (asked < 3 ? '1111 2222 3333 4444' : shown));
    expect(r.code).toBe(0);
    expect(r.terminal.prompts.length).toBe(3);
    expect(existsSync(r.file)).toBe(true);
  });

  it('the fingerprint of ANOTHER key is not accepted: only the key that was proved', async () => {
    const phone = new SoftPhone();
    const stranger = new SoftPhone();
    const r = await enrolRun(phone, () => fingerprintShown(stranger.spki));
    expect(r.code).toBe(1);
    expect(existsSync(r.file)).toBe(false);
  });

  it('a closed terminal, or no typing, writes nothing', async () => {
    const r = await enrolRun(new SoftPhone(), () => null);
    expect(r.code).toBe(1);
    expect(existsSync(r.file)).toBe(false);
    expect(r.terminal.lines.at(-1)).toMatch(/Nothing was saved$/);
  });

  it('when no phone finishes in the time, it closes, asks nothing and writes nothing', async () => {
    expect(ENROL_OPEN_MS).toBe(600_000);
    let port = 0;
    const r = await enrolRun(new SoftPhone(), (shown) => shown, { openMs: 300, phoneActs: async (h) => void (port = h.port) });
    expect(r.code).toBe(1);
    expect(r.terminal.prompts).toEqual([]);
    expect(existsSync(r.file)).toBe(false);
    expect(r.terminal.lines.at(-1)).toBe('REFUSED: no phone finished the set-up in ten minutes. Nothing was saved');
    // It has closed: nothing answers on the port.
    await expect(send(port, 'GET', '/phone/enrol', ownerGet())).rejects.toThrow();
  });

  it('it closes after the enrolment: nothing answers on the port afterwards', async () => {
    let port = 0;
    const phone = new SoftPhone();
    let shown: unknown;
    const r = await enrolRun(phone, () => String(shown), {
      phoneActs: async (h) => {
        port = h.port;
        shown = (await phoneEnrols(h.port, phone)).fingerprint;
      },
    });
    expect(r.code).toBe(0);
    await expect(send(port, 'GET', '/phone/enrol', ownerGet())).rejects.toThrow();
  });

  it('a device-bound key is recorded as not backup eligible', async () => {
    const phone = new SoftPhone(NAME, UP | UV);
    const r = await enrolRun(phone, (shown) => shown);
    const read = parsePhoneKeyRecord(readFileSync(r.file, 'utf8'));
    expect(read.ok && read.record.backupEligible).toBe(false);
  });

  it('a file that appears at the path while the run is open is not replaced', async () => {
    const phone = new SoftPhone();
    const w = world();
    const file = newFile(w);
    const r = await enrolRun(phone, (shown) => {
      writeFileSync(file, 'put there meanwhile');
      return shown;
    }, { file, world: w });
    expect(r.code).toBe(1);
    expect(readFileSync(file, 'utf8')).toBe('put there meanwhile');
    expect(r.terminal.lines.at(-1)).toMatch(/^REFUSED: a phone key file is already there, and it was not changed/);
  });
});

/** A folder link into `target`: a junction on Windows (no special right needed), a symbolic link elsewhere. */
const linkFolder = (target: string, at: string): void => symlinkSync(target, at, 'junction');

describe('where the file path really leads (PK1-G1, PR131-01)', () => {
  it('a folder outside the checkout that is a link into it is refused, though its spelling is outside', () => {
    const w = world();
    const door = join(w.keyDir, 'door-1');
    linkFolder(w.root, door);
    const file = join(door, 'phone.json');
    expect(phoneKeyPathProblem(file, w.root)).toBeNull();
    expect(phoneKeyRealPathProblem(file, w.root)).toBe('--phone-key-file must be outside this checkout: the file names your private network name and must never be committed');
    // A link into a folder INSIDE the checkout too.
    const deep = join(w.keyDir, 'door-2');
    linkFolder(join(w.root, '.projectops'), deep);
    expect(phoneKeyRealPathProblem(join(deep, 'phone.json'), w.root)).not.toBeNull();
    // An ordinary folder outside is accepted, and so is a link that leads to one.
    expect(phoneKeyRealPathProblem(join(w.keyDir, 'phone.json'), w.root)).toBeNull();
    const real = join(w.keyDir, 'real-folder');
    mkdirSync(real);
    const fine = join(w.keyDir, 'door-3');
    linkFolder(real, fine);
    expect(phoneKeyRealPathProblem(join(fine, 'phone.json'), w.root)).toBeNull();
  });

  it('a folder that is not there cannot be checked, and is refused', () => {
    const w = world();
    expect(phoneKeyRealPathProblem(join(w.keyDir, 'no-such-folder', 'phone.json'), w.root)).toBe('the folder for the phone key file could not be checked');
    expect(phoneKeyRealPathProblem(join(w.keyDir, 'phone.json'), join(w.keyDir, 'no-such-checkout'))).toBe('the folder for the phone key file could not be checked');
  });

  it('a file that is there is checked by its own location too: a link to a file in the checkout is refused', (ctx) => {
    const w = world();
    const target = join(w.root, '.projectops', 'current-state.json');
    const link = join(w.keyDir, 'file-link.json');
    try {
      symlinkSync(target, link, 'file');
    } catch {
      // A file link needs a right this account may not have on Windows. The folder cases above do not.
      ctx.skip();
      return;
    }
    expect(phoneKeyRealPathProblem(link, w.root)).toBe('--phone-key-file must be outside this checkout: the file names your private network name and must never be committed');
  });

  it('the set-up refuses such a path before anything listens, prints no path, and writes nothing in the checkout', async () => {
    const w = world();
    const door = join(w.keyDir, 'door-4');
    linkFolder(w.root, door);
    const file = join(door, 'phone.json');
    let listened = false;
    const terminal = terminalOf(() => null);
    const result = await enrolPhone(w.ctx, flagsOf(file, String(await freePort())), ['enrol-phone'], { terminal, onListening: () => (listened = true) });
    expect(result.code).toBe(1);
    expect(listened).toBe(false);
    expect(terminal.lines).toEqual(['REFUSED: --phone-key-file must be outside this checkout: the file names your private network name and must never be committed']);
    expect(existsSync(join(w.root, 'phone.json'))).toBe(false);
  });

  it('it is looked at AGAIN immediately before the write: a folder swapped for a link into the checkout while the run is open is refused', async () => {
    const w = world();
    const folder = join(w.keyDir, 'swap-1');
    mkdirSync(folder);
    const file = join(folder, 'phone.json');
    const phone = new SoftPhone();
    const r = await enrolRun(phone, (shown) => {
      rmdirSync(folder);
      linkFolder(w.root, folder);
      return shown;
    }, { file, world: w });
    expect(r.code).toBe(1);
    expect(r.terminal.lines.at(-1)).toBe('REFUSED: --phone-key-file must be outside this checkout: the file names your private network name and must never be committed. Nothing was saved');
    expect(existsSync(join(w.root, 'phone.json'))).toBe(false);
    expect(readdirSync(w.root).filter((n) => n.includes('phone'))).toEqual([]);
    // The same run without the swap writes the record: the swap is what refused it.
    const plainFolder = join(w.keyDir, 'swap-2');
    mkdirSync(plainFolder);
    expect((await enrolRun(new SoftPhone(), (shown) => shown, { file: join(plainFolder, 'phone.json'), world: w })).code).toBe(0);
  });

  it('a wrong number is told as a wrong number, not as a path problem, when the folder was swapped', async () => {
    const w = world();
    const folder = join(w.keyDir, 'swap-3');
    mkdirSync(folder);
    const r = await enrolRun(new SoftPhone(), (_shown, asked) => {
      if (asked === 1) {
        rmdirSync(folder);
        linkFolder(w.root, folder);
      }
      return '1111 2222 3333 4444';
    }, { file: join(folder, 'phone.json'), world: w });
    expect(r.code).toBe(1);
    expect(r.terminal.prompts.length).toBe(3);
    expect(r.terminal.lines.at(-1)).toMatch(/^REFUSED: the number did not match in three tries/);
  });
});

describe('one location is checked and written to (PR131-10, PK1-G7)', () => {
  const STEP_UP = '--phone-key-file must be spelt without a step up a folder (..): give the full path of the file itself';

  it('the second seat\'s reproduction: a folder link followed by a step up is refused by both rules, on a real link', () => {
    const w = world();
    // door-up is outside the checkout and leads to a folder INSIDE it; "door-up/.." is then the checkout itself to an
    // operating system that follows the link first, and the keys folder to one that removes the step first.
    const door = join(w.keyDir, 'door-up');
    linkFolder(join(w.root, '.projectops'), door);
    const file = `${door}${sep}..${sep}phone.json`;
    expect(phoneKeyPathProblem(file, w.root)).toBe(STEP_UP);
    expect(phoneKeyRealLocation(file, w.root)).toEqual({ ok: false, reason: STEP_UP });
    expect(phoneKeyRealPathProblem(file, w.root)).toBe(STEP_UP);
  });

  it('the set-up refuses it before anything listens, and nothing is written on either reading of the path', async () => {
    const w = world();
    const door = join(w.keyDir, 'door-up-2');
    linkFolder(join(w.root, '.projectops'), door);
    let listened = false;
    const terminal = terminalOf(() => null);
    const result = await enrolPhone(w.ctx, flagsOf(`${door}${sep}..${sep}phone-up.json`, String(await freePort())), ['enrol-phone'], { terminal, onListening: () => (listened = true) });
    expect(result.code).toBe(1);
    expect(listened).toBe(false);
    expect(terminal.lines[0]).toBe(`REFUSED: ${STEP_UP}`);
    expect(existsSync(join(w.root, 'phone-up.json'))).toBe(false);
    expect(existsSync(join(w.keyDir, 'phone-up.json'))).toBe(false);
  });

  it('the location that is answered is the folder as the system resolves it, then the file name', () => {
    const w = world();
    const real = join(w.keyDir, 'loc-real');
    mkdirSync(real);
    const door = join(w.keyDir, 'loc-door');
    linkFolder(real, door);
    const direct = phoneKeyRealLocation(join(real, 'phone.json'), w.root);
    const through = phoneKeyRealLocation(join(door, 'phone.json'), w.root);
    expect(direct.ok && through.ok && through.file === direct.file).toBe(true);
    expect(direct.ok && basename(direct.file)).toBe('phone.json');
    expect(direct.ok && direct.file.includes('loc-door')).toBe(false);
  });

  it('the record is written to that resolved location, and a file already there is seen through a link', async () => {
    const w = world();
    const real = join(w.keyDir, 'write-real');
    mkdirSync(real);
    const door = join(w.keyDir, 'write-door');
    linkFolder(real, door);
    const opened: string[] = [];
    const files: RecordFiles = { openSync: (path, flags) => {
      opened.push(path);
      return fs.openSync(path, flags);
    }, writeFileSync: fs.writeFileSync as RecordFiles['writeFileSync'], fsyncSync: fs.fsyncSync, closeSync: fs.closeSync, linkSync: fs.linkSync, unlinkSync: fs.unlinkSync };
    const r = await enrolRun(new SoftPhone(), (shown) => shown, { file: join(door, 'phone.json'), world: w, files });
    expect(r.code).toBe(0);
    const where = phoneKeyRealLocation(join(real, 'phone-other.json'), w.root);
    expect(where.ok && opened.length === 1 && dirname(opened[0] as string) === dirname(where.file)).toBe(true);
    expect(opened[0]?.includes('write-door')).toBe(false);
    expect(parsePhoneKeyRecord(readFileSync(join(real, 'phone.json'), 'utf8')).ok).toBe(true);
    // A second run through the link is refused: the file is there.
    let listened = false;
    const terminal = terminalOf(() => null);
    const again = await enrolPhone(w.ctx, flagsOf(join(door, 'phone.json'), String(await freePort())), ['enrol-phone'], { terminal, onListening: () => (listened = true) });
    expect(again.code).toBe(1);
    expect(listened).toBe(false);
    expect(terminal.lines).toEqual(['REFUSED: a phone key file is already there, and it was not changed. This command never replaces one']);
  });

  it('a folder that leads to ANOTHER place outside the checkout by the time of the write is refused too: it is not the location that was checked', async () => {
    const w = world();
    const first = join(w.keyDir, 'moved-first');
    const second = join(w.keyDir, 'moved-second');
    mkdirSync(first);
    mkdirSync(second);
    const door = join(w.keyDir, 'moved-door');
    linkFolder(first, door);
    const r = await enrolRun(new SoftPhone(), (shown) => {
      rmdirSync(door);
      linkFolder(second, door);
      return shown;
    }, { file: join(door, 'phone.json'), world: w });
    expect(r.code).toBe(1);
    expect(r.terminal.lines.at(-1)).toBe('REFUSED: the folder for the phone key file now leads somewhere else. Nothing was saved');
    expect(readdirSync(first)).toEqual([]);
    expect(readdirSync(second)).toEqual([]);
  });
});

describe('the ten-minute limit is looked at after the typing returns, immediately before the write (PR131-03)', () => {
  /** The run's own clock, moved by the test while the owner is "typing". The terminal here does not stop at the limit. */
  async function typedAt(elapsedMs: number, answer: (shown: string) => string = (shown) => shown): Promise<Run> {
    const mono = { t: 5_000 };
    return enrolRun(new SoftPhone(), (shown) => {
      mono.t = 5_000 + elapsedMs;
      return answer(shown);
    }, { monotonic: () => mono.t });
  }

  it('one millisecond before the limit the record is written', async () => {
    const r = await typedAt(ENROL_OPEN_MS - 1);
    expect(r.code).toBe(0);
    expect(parsePhoneKeyRecord(readFileSync(r.file, 'utf8')).ok).toBe(true);
  });

  it.each([
    ['exactly at the limit', ENROL_OPEN_MS],
    ['one millisecond after', ENROL_OPEN_MS + 1],
    ['long after', ENROL_OPEN_MS * 3],
  ] as const)('%s the right number is refused and no file is written', async (_name, elapsed) => {
    const r = await typedAt(elapsed);
    expect(r.code).toBe(1);
    expect(existsSync(r.file)).toBe(false);
    expect(readdirSync(world().keyDir).filter((n) => n.endsWith('.tmp'))).toEqual([]);
    expect(r.terminal.prompts.length).toBe(1);
    expect(r.terminal.lines.at(-1)).toBe('REFUSED: the ten minutes ran out before the number was checked. Nothing was saved. Delete the unused key on the phone (Settings, Passwords) and start again');
  });

  it('a wrong number typed past the limit is not asked for again', async () => {
    const r = await typedAt(ENROL_OPEN_MS, () => '1111 2222 3333 4444');
    expect(r.code).toBe(1);
    expect(r.terminal.prompts.length).toBe(1);
    expect(r.terminal.lines.at(-1)).toMatch(/^REFUSED: the ten minutes ran out/);
  });

  it('the limit is measured on the run clock, not on the date and time', async () => {
    // The date-and-time clock jumps a day ahead while the run clock has moved one second: the record is written.
    const w = world();
    const file = newFile(w);
    const phone = new SoftPhone();
    let shown: unknown;
    let acted: Promise<unknown> = Promise.resolve();
    const wall = { t: Date.parse(NOW) };
    const mono = { t: 0 };
    const terminal = terminalOf(async () => {
      await acted;
      wall.t += 24 * 60 * 60 * 1000;
      mono.t += 1_000;
      return String(shown);
    });
    const result = await enrolPhone(w.ctx, flagsOf(file, String(await freePort())), ['enrol-phone'], {
      terminal,
      clock: () => wall.t,
      monotonic: () => mono.t,
      onListening: (h) => {
        acted = (async () => {
          shown = (await phoneEnrols(h.port, phone)).fingerprint;
        })();
      },
    });
    await acted;
    expect(result.code).toBe(0);
    expect(existsSync(file)).toBe(true);
  });
});

describe('what the command says about the file is true in each case (PR131-04, PR131-11)', () => {
  const real = (): RecordFiles => ({ openSync: fs.openSync, writeFileSync: fs.writeFileSync as RecordFiles['writeFileSync'], fsyncSync: fs.fsyncSync, closeSync: fs.closeSync, linkSync: fs.linkSync, unlinkSync: fs.unlinkSync });
  const fail = (code: string): never => {
    throw Object.assign(new Error(code), { code });
  };

  it('a write that fails before the record has its name: "Nothing was saved", and nothing is there', async () => {
    const r = await enrolRun(new SoftPhone(), (shown) => shown, { files: { ...real(), fsyncSync: () => fail('EIO') } });
    expect(r.code).toBe(1);
    expect(r.terminal.lines.at(-1)).toBe('REFUSED: the phone key file could not be written. Nothing was saved');
    expect(existsSync(r.file)).toBe(false);
    expect(readdirSync(world().keyDir).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('a disk with no second names: refused in words that say why, nothing is written at the record path, and there is no other way of writing', async () => {
    const w = checkoutWithInbox();
    const r = await enrolRun(new SoftPhone(), (shown) => shown, { world: w, files: { ...real(), linkSync: () => fail('EPERM') } });
    expect(r.code).toBe(1);
    expect(r.terminal.lines.at(-1)).toBe('REFUSED: this disk cannot save the phone key file safely (it cannot give a file a second name). Use a folder on an ordinary disk of this computer. Nothing was saved');
    expect(readdirSync(w.keyDir)).toEqual([]);
  });

  it.each([
    ['the flush fails', (): Partial<RecordFiles> => ({ fsyncSync: () => fail('EIO') }), 'the phone key file could not be written'],
    ['the disk has no second names', (): Partial<RecordFiles> => ({ linkSync: () => fail('EPERM') }), 'this disk cannot save the phone key file safely (it cannot give a file a second name). Use a folder on an ordinary disk of this computer'],
  ] as const)('%s AND the temporary copy cannot be removed: it does NOT say nothing was saved, it says a copy may be left, and one is', async (_name, broken, reason) => {
    const w = checkoutWithInbox();
    const r = await enrolRun(new SoftPhone(), (shown) => shown, { world: w, files: { ...real(), ...broken(), unlinkSync: () => fail('EBUSY') } });
    expect(r.code).toBe(1);
    expect(r.terminal.lines.at(-1)).toBe(`REFUSED: ${reason}. No phone key file was saved, but a temporary copy could not be removed. It is in the folder chosen for the phone key file, its name ends in .tmp, it may hold the record, and it can be deleted`);
    expect(r.terminal.lines.join('\n')).not.toContain('Nothing was saved');
    expect(existsSync(r.file)).toBe(false);
    const left = readdirSync(w.keyDir);
    expect(left.length).toBe(1);
    expect(left[0]?.endsWith('.tmp')).toBe(true);
  });

  it('the temporary copy cannot be removed: the record is saved, and the command says a copy was left', async () => {
    const r = await enrolRun(new SoftPhone(), (shown) => shown, { files: { ...real(), unlinkSync: () => fail('EBUSY') } });
    expect(r.code).toBe(0);
    expect(parsePhoneKeyRecord(readFileSync(r.file, 'utf8')).ok).toBe(true);
    expect(r.terminal.lines.at(-1)).toBe('A temporary copy could not be removed. It is beside the phone key file, its name ends in .tmp, it holds the same record, and it can be deleted.');
    const spare = readdirSync(world().keyDir).filter((n) => n.endsWith('.tmp'));
    expect(spare.length).toBe(1);
    fs.unlinkSync(join(world().keyDir, spare[0] as string));
  });

  it('an ordinary run leaves exactly the record: no temporary copy, and no line about one', async () => {
    const w = checkoutWithInbox();
    const r = await enrolRun(new SoftPhone(), (shown) => shown, { world: w });
    expect(r.code).toBe(0);
    expect(readdirSync(w.keyDir)).toEqual([basename(r.file)]);
    expect(r.terminal.lines.at(-1)).toBe('Start the read-only page again with --phone-key-file to use Check my phone key.');
  });
});

describe('the number is typed without being shown (PR131-02)', () => {
  /** A keyboard and a screen that are not a real terminal: the keys a test sends, and everything the reader prints. */
  function desk(): { readonly input: PassThrough & { setRawMode: (on: boolean) => unknown }; readonly raw: boolean[]; readonly screen: () => string; readonly output: { write(text: string): boolean } } {
    const raw: boolean[] = [];
    let shown = '';
    // PR131-12: the order of the two is kept. `order` holds each change of mode and each thing printed, as they happened.
    const order: string[] = [];
    const input = Object.assign(new PassThrough(), { setRawMode: (on: boolean): unknown => {
      order.push(`raw ${String(on)}`);
      return raw.push(on);
    } });
    ORDER.set(input, order);
    return { input, raw, screen: () => shown, output: { write: (text: string) => {
      order.push(`print ${JSON.stringify(text)}`);
      shown += text;
      return true;
    } } };
  }
  const ORDER = new WeakMap<object, string[]>();
  const DIGITS = '4821 0937 5566 1204';
  const keys = async (d: ReturnType<typeof desk>, text: string): Promise<void> => {
    for (const key of text) {
      d.input.write(key);
      await new Promise((done) => setImmediate(done));
    }
  };

  /** The answer, when it comes within a second; otherwise the words "still waiting". The reader's own limit is far longer. */
  const soon = (line: Promise<string | null>): Promise<string | null> => {
    let timer: NodeJS.Timeout | undefined;
    const waiting = new Promise<string>((done) => {
      timer = setTimeout(() => done('still waiting'), 1_000);
    });
    return Promise.race([line, waiting]).finally(() => clearTimeout(timer));
  };
  const LONG_MS = 30_000;

  it('Enter ends the line; what was typed is returned and is never on the screen, in whole or in part', async () => {
    const d = desk();
    const line = readHiddenLine(d.input, d.output, ENROL_PROMPT, 5_000);
    await keys(d, `${DIGITS}\r`);
    expect(await line).toBe(DIGITS);
    // The screen holds the prompt and one line break, and nothing else: no digit, no mark for a key.
    expect(d.screen()).toBe(`${ENROL_PROMPT}\n`);
    expect(d.screen()).not.toMatch(/\d/);
    expect(d.raw).toEqual([true, false]);
    expect(d.input.isPaused()).toBe(true);
    expect(d.input.listenerCount('data')).toBe(0);
  });

  it('a pasted line, and a line ended by a line feed, are read the same way', async () => {
    const d = desk();
    const line = readHiddenLine(d.input, d.output, 'p: ', 5_000);
    d.input.write(`${DIGITS}\nignored after the line`);
    expect(await line).toBe(DIGITS);
    expect(d.screen()).toBe('p: \n');
  });

  it('Backspace removes the last key, in both of its forms, and shows nothing', async () => {
    const d = desk();
    const line = readHiddenLine(d.input, d.output, 'p: ', 5_000);
    await keys(d, '\u007f12\u007f3\b45\r');
    expect(await line).toBe('145');
    expect(d.screen()).toBe('p: \n');
  });

  it('arrow keys and other control keys are not part of the line', async () => {
    const d = desk();
    const line = readHiddenLine(d.input, d.output, 'p: ', 5_000);
    d.input.write('12');
    await new Promise((done) => setImmediate(done));
    d.input.write('\u001b[A');
    await new Promise((done) => setImmediate(done));
    d.input.write('\t3\u0001\r');
    expect(await line).toBe('123');
  });

  it.each([
    ['Ctrl+C', '\u0003'],
    ['Ctrl+D', '\u0004'],
  ] as const)('%s cancels: nothing is returned, and the terminal is put back', async (_name, key) => {
    const d = desk();
    // The answer comes at once, from the key: the time limit is thirty seconds away.
    const line = readHiddenLine(d.input, d.output, ENROL_PROMPT, LONG_MS);
    await keys(d, `4821${key}`);
    expect(await soon(line)).toBeNull();
    expect(d.raw).toEqual([true, false]);
    expect(d.input.isPaused()).toBe(true);
    expect(d.input.listenerCount('data')).toBe(0);
    expect(d.screen()).toBe(`${ENROL_PROMPT}\n`);
  });

  it('the time limit ends it: nothing is returned, what was typed so far is dropped, and the terminal is put back', async () => {
    const d = desk();
    const started = Date.now();
    const line = readHiddenLine(d.input, d.output, ENROL_PROMPT, 80);
    await keys(d, '4821');
    expect(await line).toBeNull();
    expect(Date.now() - started).toBeGreaterThanOrEqual(70);
    expect(d.raw).toEqual([true, false]);
    expect(d.input.isPaused()).toBe(true);
    expect(d.screen()).toBe(`${ENROL_PROMPT}\n`);
  });

  it('a keyboard that closes ends it, and the terminal is put back', async () => {
    const d = desk();
    const line = readHiddenLine(d.input, d.output, 'p: ', LONG_MS);
    await keys(d, '48');
    d.input.end();
    expect(await soon(line)).toBeNull();
    expect(d.raw).toEqual([true, false]);
  });

  it('a keyboard that is torn down with an error ends it too', async () => {
    const d = desk();
    const line = readHiddenLine(d.input, d.output, 'p: ', LONG_MS);
    await keys(d, '48');
    d.input.destroy(new Error('the terminal went away'));
    expect(await soon(line)).toBeNull();
    expect(d.raw).toEqual([true, false]);
  });

  it('a keyboard whose echo cannot be turned off is not read at all', async () => {
    const plain = new PassThrough();
    let shown = '';
    const line = readHiddenLine(plain as HiddenInput, { write: (t) => (shown += t) }, ENROL_PROMPT, 5_000);
    plain.write(`${DIGITS}\r`);
    expect(await line).toBeNull();
    expect(shown).toBe('');
    // And when turning it off fails.
    const d = desk();
    const broken = Object.assign(new PassThrough(), { setRawMode: (on: boolean): unknown => {
      if (on) throw new Error('not a terminal');
      return undefined;
    } });
    const second = readHiddenLine(broken, d.output, 'p: ', 5_000);
    broken.write(`${DIGITS}\r`);
    expect(await second).toBeNull();
    expect(broken.listenerCount('data')).toBe(0);
  });

  it('PR131-12: the echo is off BEFORE the prompt is printed, and the mode is put back before the closing line break', async () => {
    const d = desk();
    const line = readHiddenLine(d.input, d.output, ENROL_PROMPT, 5_000);
    // Typed at once, with no wait for anything: the second seat's reproduction sent the number the moment the prompt appeared.
    d.input.write(`${DIGITS}\r`);
    expect(await line).toBe(DIGITS);
    expect(ORDER.get(d.input)).toEqual(['raw true', `print ${JSON.stringify(ENROL_PROMPT)}`, 'raw false', 'print "\\n"']);
  });

  it('PR131-12: at the moment the prompt is printed the listeners are already in place and the mode is already raw', async () => {
    const raw: boolean[] = [];
    const input = Object.assign(new PassThrough(), { setRawMode: (on: boolean): unknown => raw.push(on) });
    const seen: { raw: boolean[]; listeners: number }[] = [];
    const line = readHiddenLine(input, { write: (text) => {
      if (text === ENROL_PROMPT) seen.push({ raw: [...raw], listeners: input.listenerCount('data') });
      return true;
    } }, ENROL_PROMPT, 5_000);
    input.write('1\r');
    expect(await line).toBe('1');
    expect(seen).toEqual([{ raw: [true], listeners: 1 }]);
  });

  it('PR131-12: when the echo cannot be turned off, no prompt is shown and nothing at all is printed', async () => {
    const shown: string[] = [];
    const broken = Object.assign(new PassThrough(), { setRawMode: (on: boolean): unknown => {
      if (on) throw new Error('not a terminal');
      return undefined;
    } });
    const line = readHiddenLine(broken, { write: (t) => shown.push(t) }, ENROL_PROMPT, 5_000);
    broken.write(`${DIGITS}\r`);
    expect(await line).toBeNull();
    expect(shown).toEqual([]);
    expect(broken.listenerCount('data')).toBe(0);
  });

  it('PR131-13: the terminal is put back in the mode it was in on entry, raw or not', async () => {
    const raw: boolean[] = [];
    const wasRaw = Object.assign(new PassThrough(), { isRaw: true, setRawMode: (on: boolean): unknown => raw.push(on) });
    const line = readHiddenLine(wasRaw, { write: () => true }, 'p: ', 5_000);
    wasRaw.write('12\r');
    expect(await line).toBe('12');
    expect(raw).toEqual([true, true]);
    // The second seat's check: a terminal that was NOT raw on entry is left not raw.
    const d = desk();
    const second = readHiddenLine(d.input, d.output, 'p: ', 5_000);
    d.input.write('12\r');
    await second;
    expect(d.raw).toEqual([true, false]);
  });

  it('PR131-13: a line feed that follows a carriage return in a later chunk is not an empty answer to the next question', async () => {
    const d = desk();
    const first = readHiddenLine(d.input, d.output, 'p: ', 5_000);
    d.input.write('wrong\r');
    expect(await first).toBe('wrong');
    const second = readHiddenLine(d.input, d.output, 'p: ', 5_000);
    d.input.write('\n');
    await new Promise((done) => setImmediate(done));
    d.input.write(`${DIGITS}\r`);
    expect(await second).toBe(DIGITS);
    // After that read (which also ended on a carriage return) one leading line feed is passed over again, and the next ends the line.
    const third = readHiddenLine(d.input, d.output, 'p: ', 5_000);
    let thirdDone = false;
    void third.then(() => (thirdDone = true));
    d.input.write('\n');
    await new Promise((done) => setTimeout(done, 30));
    // The first line feed was passed over: the read is still waiting.
    expect(thirdDone).toBe(false);
    d.input.write('\n');
    expect(await third).toBe('');
    // A keyboard with no carriage return before it: a line feed that comes first ends the line (PK1-G11: this is the case the
    // lines above did not reach). What is NOT covered, and is open as PR131-14: after a carriage return and line feed that
    // came TOGETHER, the next read still passes over one leading line feed.
    const fresh = desk();
    const bare = readHiddenLine(fresh.input, fresh.output, 'p: ', 5_000);
    fresh.input.write('\n');
    expect(await bare).toBe('');
  });

  it('a screen that throws does not keep the answer back, and the terminal is still put back', async () => {
    const raw: boolean[] = [];
    const input = Object.assign(new PassThrough(), { setRawMode: (on: boolean): unknown => raw.push(on) });
    const line = readHiddenLine(input, { write: (text) => {
      if (text === '\n') throw new Error('the screen went away');
      return true;
    } }, 'p: ', 5_000);
    input.write('77\r');
    expect(await line).toBe('77');
    expect(raw).toEqual([true, false]);
    // And when the screen throws on the prompt itself: no answer, the mode put back, nothing left listening.
    const raw2: boolean[] = [];
    const input2 = Object.assign(new PassThrough(), { setRawMode: (on: boolean): unknown => raw2.push(on) });
    const none = readHiddenLine(input2, { write: () => {
      throw new Error('no screen');
    } }, 'p: ', 5_000);
    expect(await none).toBeNull();
    expect(raw2).toEqual([true, false]);
    expect(input2.listenerCount('data')).toBe(0);
  });

  it('a line is kept to a fixed length', async () => {
    const d = desk();
    const line = readHiddenLine(d.input, d.output, 'p: ', 5_000);
    d.input.write(`${'7'.repeat(HIDDEN_LINE_MAX + 40)}\r`);
    expect((await line)?.length).toBe(HIDDEN_LINE_MAX);
  });

  it('the command passes the prompt that says so, and refuses with nothing saved when the typing is cancelled', async () => {
    const r = await enrolRun(new SoftPhone(), () => null);
    expect(r.terminal.prompts).toEqual([ENROL_PROMPT]);
    expect(ENROL_PROMPT).toContain('The number will not show as you type');
    expect(r.terminal.lines.at(-1)).toBe('REFUSED: the number was not typed: the time ran out, the terminal closed, or the typing was cancelled. Nothing was saved');
    expect(existsSync(r.file)).toBe(false);
  });
});

describe('the enrol run serves only the enrol routes, in the same request order', () => {
  /** A run held open while `inside` looks at the server; then the terminal is closed so it ends. */
  async function during(inside: (handle: UiHandle) => Promise<void>): Promise<void> {
    await enrolRun(new SoftPhone(), () => null, { openMs: 30_000, phoneActs: async (h) => {
      await inside(h);
      // Let the run end: a phone enrols, and the terminal then answers null.
      await phoneEnrols(h.port, new SoftPhone());
    } });
  }

  it('the page and script are fixed and carry the phone policy; nothing else is served', async () => {
    await during(async (h) => {
      const page = await send(h.port, 'GET', '/phone/enrol', ownerGet());
      expect(page.status).toBe(200);
      expect(page.body).toBe(ENROL_PAGE);
      expect(page.headers['content-security-policy']).toBe(PHONE_PAGE_CSP);
      expect(page.headers['cache-control']).toBe('no-store');
      expect(page.headers['cross-origin-resource-policy']).toBe('same-origin');
      const script = await send(h.port, 'GET', '/phone/enrol.js', ownerGet());
      expect(script.body).toBe(ENROL_SCRIPT);
      expect(script.headers['content-type']).toBe('text/javascript; charset=utf-8');
      for (const path of ['/', '/phone/check', '/phone/check.js', '/fonts/anything.woff2', '/phone/enrol/begin']) expect((await send(h.port, 'GET', path, ownerGet())).status, path).toBe(404);
      for (const path of [CHECK_BEGIN_PATH, CHECK_FINISH_PATH, '/']) expect((await phonePost(h.port, path, {})).status, path).toBe(405);
      expect((await phonePost(h.port, '/note/review', {})).status).toBe(403);
      for (const r of [page, script]) expect(Object.keys(r.headers).filter((k) => k.startsWith('access-control-'))).toEqual([]);
    });
  });

  it('identity or the printed password first, then the Host, then the POST guard', async () => {
    await during(async (h) => {
      expect((await send(h.port, 'GET', '/phone/enrol', { Host: NAME })).status).toBe(401);
      expect((await phonePost(h.port, ENROL_BEGIN_PATH, {}, { 'Tailscale-User-Login': null })).status).toBe(401);
      expect((await phonePost(h.port, ENROL_BEGIN_PATH, {}, { 'Tailscale-User-Login': 'someone.else@example.com' })).status).toBe(401);
      const key = { 'Tailscale-User-Login': null, Authorization: basicOf(h.key) };
      expect((await send(h.port, 'GET', '/phone/enrol', { Host: NAME, Authorization: basicOf(h.key) })).status).toBe(200);
      expect((await phonePost(h.port, ENROL_BEGIN_PATH, {}, key)).status).toBe(200);
      expect((await phonePost(h.port, ENROL_BEGIN_PATH, {}, { ...key, Host: OTHER_NAME })).status).toBe(403);
      for (const over of [{ Origin: null }, { Origin: `https://${OTHER_NAME}` }, { Origin: [ORIGIN, ORIGIN] }, { 'Sec-Fetch-Site': 'same-site' }, { 'Content-Type': 'text/plain' }] as const) {
        expect((await phonePost(h.port, ENROL_BEGIN_PATH, {}, { ...key, ...over })).status, JSON.stringify(over)).toBe(403);
      }
      expect((await phonePost(h.port, ENROL_BEGIN_PATH, {}, key, '[]')).status).toBe(403);
      expect((await phonePost(h.port, ENROL_BEGIN_PATH, {}, key, 'x'.repeat(16 * 1024 + 1))).status).toBe(403);
    });
  });

  it('the password is printed once, as ui serve prints it', async () => {
    let key = '';
    const r = await enrolRun(new SoftPhone(), () => null, { openMs: 300, phoneActs: async (h) => void (key = h.key) });
    expect(r.terminal.lines.filter((l) => l.includes(key))).toEqual([`If the phone asks you to sign in: user name owner and this password: ${key}`]);
  });
});

describe('the enrol checks: each refusal differs from an accepted enrolment in one respect', () => {
  const start = (): { readonly enrol: ReturnType<typeof createPhoneEnrol>; readonly phone: SoftPhone; readonly clock: { t: number } } => {
    const clock = { t: 9_000_000 };
    return { enrol: createPhoneEnrol(NAME, { clock: () => clock.t }), phone: new SoftPhone(), clock };
  };
  const created = (s: ReturnType<typeof start>, t: Tweak = {}, challenge?: string): Record<string, unknown> => {
    const c = challenge ?? (s.enrol.routes.post(ENROL_BEGIN_PATH, {}).json['challenge'] as string);
    return s.enrol.routes.post(ENROL_CREATED_PATH, fieldsOfCreation(c, s.phone.creation(bytesOf(c), t))).json;
  };
  const proved = (s: ReturnType<typeof start>, c: string, t: Tweak = {}, by: SoftPhone = s.phone): Record<string, unknown> =>
    s.enrol.routes.post(ENROL_PROVED_PATH, fieldsOfAssertion(c, by.assertion(bytesOf(c), t))).json;

  it('an accepted enrolment: created, then proved, then the fingerprint goes to the phone', () => {
    const s = start();
    const made = created(s);
    expect(made).toMatchObject({ ok: true, credentialId: b64(s.phone.credentialId) });
    expect(s.enrol.proved()).toBeUndefined();
    expect(proved(s, made['challenge'] as string)).toEqual({ ok: true, fingerprint: fingerprintShown(s.phone.spki) });
    expect(s.enrol.proved()?.publicKeySpki.equals(s.phone.spki)).toBe(true);
  });

  it.each([
    ['the type of a get', { type: 'webauthn.get' }, 'type'],
    ['another origin', { origin: `https://${OTHER_NAME}` }, 'origin'],
    ['an http origin', { origin: `http://${NAME}` }, 'origin'],
    ['crossOrigin true', { crossOrigin: true }, 'cross-origin'],
    ['a topOrigin', { topOrigin: ORIGIN }, 'top-origin'],
    ['another challenge in the client data', { challengeText: b64(Buffer.alloc(32, 2)) }, 'challenge'],
    ['the hash of another name', { rpId: OTHER_NAME }, 'rp-id'],
    ['user present clear', { flags: UV | 0x08 | 0x10 | 0x40 }, 'user-present'],
    ['user verified clear', { flags: UP | 0x08 | 0x10 | 0x40 }, 'user-verified'],
    ['backed up without backup eligible', { flags: UP | UV | 0x10 | 0x40 }, 'backup-state'],
    ['no attested data flag', { flags: UP | UV | 0x08 | 0x10 }, 'attested-flag'],
    ['another credential id in the attested data', { attestedId: Buffer.alloc(20, 6) }, 'credential-id'],
    ['a key that is not P-256 in the canonical form', { publicKey: Buffer.alloc(91, 3) }, 'public-key'],
  ] as const)('created: %s is refused, and no key is held', (_name, tweak, problem) => {
    const s = start();
    expect(created(s, tweak)).toEqual({ ok: false, problem });
    expect(s.enrol.proved()).toBeUndefined();
    // With no key held, a proof is refused whatever it is.
    const c = s.enrol.routes.post(ENROL_BEGIN_PATH, {}).json['challenge'] as string;
    expect(proved(s, c)).toMatchObject({ ok: false });
  });

  it('created: the challenge is single-use, must be one this run made, and lives two minutes', () => {
    const s = start();
    const c = s.enrol.routes.post(ENROL_BEGIN_PATH, {}).json['challenge'] as string;
    expect(created(s, {}, c)).toMatchObject({ ok: true });
    expect(created(s, {}, c)).toEqual({ ok: false, problem: 'challenge' });
    expect(created(s, {}, b64(Buffer.alloc(32, 1)))).toEqual({ ok: false, problem: 'challenge' });
    const late = s.enrol.routes.post(ENROL_BEGIN_PATH, {}).json['challenge'] as string;
    s.clock.t += 120_000;
    expect(created(s, {}, late)).toEqual({ ok: false, problem: 'challenge' });
  });

  it('created: a missing, padded or oversized field is refused', () => {
    const s = start();
    const c = s.enrol.routes.post(ENROL_BEGIN_PATH, {}).json['challenge'] as string;
    const fields = fieldsOfCreation(c, s.phone.creation(bytesOf(c)));
    for (const bad of [{ ...fields, publicKey: undefined }, { ...fields, publicKey: `${fields['publicKey'] ?? ''}=` }, { ...fields, publicKey: b64(Buffer.alloc(92, 1)) }, { ...fields, authenticatorData: b64(Buffer.alloc(2049, 1)) }]) {
      expect(s.enrol.routes.post(ENROL_CREATED_PATH, bad as Record<string, unknown>).json).toEqual({ ok: false, problem: 'size' });
    }
    expect(s.enrol.routes.post(ENROL_CREATED_PATH, fields).json).toMatchObject({ ok: true });
  });

  it('proof of possession: a created key is NOT a candidate until the phone signs the second challenge', () => {
    const s = start();
    const made = created(s);
    expect(made['ok']).toBe(true);
    expect(s.enrol.proved()).toBeUndefined();
  });

  it.each([
    ['a signature by another key', { signWith: new SoftPhone().privateKey }, 'signature'],
    ['another origin', { origin: `https://${OTHER_NAME}` }, 'origin'],
    ['the type of a create', { type: 'webauthn.create' }, 'type'],
    ['user verified clear', { flags: UP | 0x08 | 0x10 }, 'user-verified'],
    ['user present clear', { flags: UV | 0x08 | 0x10 }, 'user-present'],
    ['the hash of another name', { rpId: OTHER_NAME }, 'rp-id'],
    ['backup eligible unlike the created key', { flags: UP | UV }, 'backup-eligible'],
    ['another credential id', { credentialId: Buffer.alloc(20, 5) }, 'credential-id'],
  ] as const)('proved: %s is refused, nothing is a candidate, and the proof challenge is spent', (_name, tweak, problem) => {
    const s = start();
    const c = created(s)['challenge'] as string;
    expect(proved(s, c, tweak)).toEqual({ ok: false, problem });
    expect(s.enrol.proved()).toBeUndefined();
    expect(proved(s, c)).toEqual({ ok: false, problem: 'challenge' });
  });

  it('proved: the create challenge cannot be used as the proof challenge, nor the other way round', () => {
    const s = start();
    const create = s.enrol.routes.post(ENROL_BEGIN_PATH, {}).json['challenge'] as string;
    const spare = s.enrol.routes.post(ENROL_BEGIN_PATH, {}).json['challenge'] as string;
    const proof = created(s, {}, create)['challenge'] as string;
    expect(proved(s, spare)).toEqual({ ok: false, problem: 'challenge' });
    expect(created(s, {}, proof)).toEqual({ ok: false, problem: 'challenge' });
  });

  it('proved: a proof with no key created first is refused', () => {
    const s = start();
    const other = start();
    const c = created(other)['challenge'] as string;
    expect(proved(s, c)).toEqual({ ok: false, problem: 'challenge' });
  });

  it('proved: the proof challenge lives two minutes', () => {
    const s = start();
    const c = created(s)['challenge'] as string;
    s.clock.t += 120_000;
    expect(proved(s, c)).toEqual({ ok: false, problem: 'challenge' });
  });

  it('one enrolment: after a key is proved, every enrol POST is refused', () => {
    const s = start();
    const spare = s.enrol.routes.post(ENROL_BEGIN_PATH, {}).json['challenge'] as string;
    expect(proved(s, created(s)['challenge'] as string)).toMatchObject({ ok: true });
    const second = new SoftPhone();
    expect(s.enrol.routes.post(ENROL_BEGIN_PATH, {})).toEqual({ status: 409, json: { ok: false, problem: 'closed' } });
    expect(s.enrol.routes.post(ENROL_CREATED_PATH, fieldsOfCreation(spare, second.creation(bytesOf(spare)))).status).toBe(409);
    expect(s.enrol.routes.post(ENROL_PROVED_PATH, {}).status).toBe(409);
    expect(s.enrol.proved()?.publicKeySpki.equals(s.phone.spki)).toBe(true);
  });

  it('the key that is proved is the one recorded: a second phone that creates later replaces the pending key, and only the prover counts', () => {
    const s = start();
    const firstProof = created(s)['challenge'] as string;
    const second = new SoftPhone();
    const c = s.enrol.routes.post(ENROL_BEGIN_PATH, {}).json['challenge'] as string;
    const secondProof = s.enrol.routes.post(ENROL_CREATED_PATH, fieldsOfCreation(c, second.creation(bytesOf(c)))).json['challenge'] as string;
    // PR131-06: the first phone's proof challenge was dropped when the second key was created, so it is refused as a challenge.
    expect(proved(s, firstProof)).toEqual({ ok: false, problem: 'challenge' });
    expect(proved(s, secondProof, {}, second)).toEqual({ ok: true, fingerprint: fingerprintShown(second.spki) });
  });

  it('a new creation kills every proof challenge made before it, whoever answers and whichever key signs (PR131-06)', () => {
    // Without a second creation, the first proof challenge works: this is what the second creation takes away.
    const plain = start();
    expect(proved(plain, created(plain)['challenge'] as string)).toMatchObject({ ok: true });

    const s = start();
    const firstProof = created(s)['challenge'] as string;
    const second = new SoftPhone();
    const c = s.enrol.routes.post(ENROL_BEGIN_PATH, {}).json['challenge'] as string;
    const secondProof = s.enrol.routes.post(ENROL_CREATED_PATH, fieldsOfCreation(c, second.creation(bytesOf(c)))).json['challenge'] as string;
    // The SECOND phone, whose key is the pending one, answers the FIRST proof challenge with a good signature. Before
    // PR131-06 that was accepted. It is refused as a challenge, and nothing is a candidate.
    expect(proved(s, firstProof, {}, second)).toEqual({ ok: false, problem: 'challenge' });
    expect(s.enrol.proved()).toBeUndefined();
    // The newest proof challenge is untouched by that, and still works once.
    expect(proved(s, secondProof, {}, second)).toEqual({ ok: true, fingerprint: fingerprintShown(second.spki) });
  });

  it('a creation drops proof challenges only: a create challenge that was waiting still works afterwards (PR131-06)', () => {
    const s = start();
    const first = s.enrol.routes.post(ENROL_BEGIN_PATH, {}).json['challenge'] as string;
    const spare = s.enrol.routes.post(ENROL_BEGIN_PATH, {}).json['challenge'] as string;
    expect(created(s, {}, first)).toMatchObject({ ok: true });
    const second = new SoftPhone();
    const made = s.enrol.routes.post(ENROL_CREATED_PATH, fieldsOfCreation(spare, second.creation(bytesOf(spare)))).json;
    expect(made).toMatchObject({ ok: true });
    expect(proved(s, made['challenge'] as string, {}, second)).toEqual({ ok: true, fingerprint: fingerprintShown(second.spki) });
  });

  it('a creation that is refused kills nothing: the pending key and its proof challenge stand (PR131-06)', () => {
    const s = start();
    const firstProof = created(s)['challenge'] as string;
    expect(created(s, { origin: `https://${OTHER_NAME}` })).toEqual({ ok: false, problem: 'origin' });
    expect(proved(s, firstProof)).toEqual({ ok: true, fingerprint: fingerprintShown(s.phone.spki) });
  });

  it('a malformed body spends no challenge; a well-formed one spends it before it is verified', () => {
    const s = start();
    const c = s.enrol.routes.post(ENROL_BEGIN_PATH, {}).json['challenge'] as string;
    const fields = fieldsOfCreation(c, s.phone.creation(bytesOf(c)));
    expect(s.enrol.routes.post(ENROL_CREATED_PATH, { ...fields, publicKey: undefined } as Record<string, unknown>).json).toEqual({ ok: false, problem: 'size' });
    // Well formed, but for the wrong origin: refused, and the challenge is gone.
    expect(created(s, { origin: `https://${OTHER_NAME}` }, c)).toEqual({ ok: false, problem: 'origin' });
    expect(s.enrol.routes.post(ENROL_CREATED_PATH, fields).json).toEqual({ ok: false, problem: 'challenge' });
  });
});

describe('the inbox is untouched by an enrolment and by checks', () => {
  function decisionView(w: Checkout): Record<string, unknown> {
    const all = loadAllCards(nodeSystem, w.root, TENANT);
    if (!all.ok) throw new Error('the inbox could not be read');
    const batch = core.assembleBatch(all.value, TENANT, NOW);
    const list = inbox(w.ctx, {}, ['list']);
    return {
      batch: core.canonicalJson(batch),
      ids: batch.cards.map((c) => c.id),
      list: [...list.lines, `code ${list.code}`],
      inbox: treeBytes(join(w.root, '.projectops', 'inbox')),
      projectops: treeBytes(join(w.root, '.projectops')),
    };
  }

  it('the batch, the inbox list and every byte under .projectops are identical before and after; the only new file is the record', async () => {
    const w = checkoutWithInbox();
    const before = decisionView(w);
    expect((before['ids'] as string[]).length).toBeGreaterThan(0);
    const keyDirBefore = readdirSync(w.keyDir);

    const phone = new SoftPhone();
    const enrolled = await enrolRun(phone, (shown) => shown, { world: w });
    expect(enrolled.code).toBe(0);
    // A failed enrolment too.
    expect((await enrolRun(new SoftPhone(), () => '0000 0000 0000 0000', { world: w })).code).toBe(1);

    const served = await serveUi(w.ctx, flagsOf(enrolled.file));
    const handle = served.handle;
    if (handle === undefined) throw new Error(served.lines.join(' | '));
    try {
      const pageBefore = (await send(handle.port, 'GET', '/', ownerGet())).body;
      for (let i = 0; i < 3; i += 1) {
        const challenge = (await phonePost(handle.port, CHECK_BEGIN_PATH, {})).json['challenge'] as string;
        const done = await phonePost(handle.port, CHECK_FINISH_PATH, fieldsOfAssertion(challenge, phone.assertion(bytesOf(challenge))));
        expect(done.json).toMatchObject({ ok: true, decided: false });
      }
      // And checks that fail.
      const challenge = (await phonePost(handle.port, CHECK_BEGIN_PATH, {})).json['challenge'] as string;
      expect((await phonePost(handle.port, CHECK_FINISH_PATH, fieldsOfAssertion(challenge, new SoftPhone().assertion(bytesOf(challenge))))).json).toMatchObject({ ok: false });
      expect((await send(handle.port, 'GET', '/', ownerGet())).body).toBe(pageBefore);
    } finally {
      await handle.close();
    }
    expect(decisionView(w)).toEqual(before);
    // The one thing written anywhere: the candidate record, outside the checkout.
    expect(readdirSync(w.keyDir).filter((n) => !keyDirBefore.includes(n))).toEqual([basename(enrolled.file)]);
  });
});
