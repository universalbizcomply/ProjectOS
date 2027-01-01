/**
 * UI-5c: the hardening of the owner sign-in on the READ-ONLY copy (`--tailnet-owner`), and the tests the two reviews of UI-5b
 * asked for. Raw HTTP over a real socket, so header names, duplicates, request targets and a reused connection reach the gate
 * exactly as a client sends them. Every name and login is obviously fake (example.com, example-net.ts.net). Ports are
 * ephemeral. No test prints a key.
 */
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { parseArgs } from '../src/cli.js';
import { serveUi, uiServeOptions } from '../src/commands/ui.js';
import { maskedOwnerLogin, OWNER_LOGIN_NOT_SHOWN, ownerLoginProblem, startUiServer, type UiApp, type UiHandle } from '../src/ui/server.js';
import { cleanupScratch, ctxFor, fixedClock } from './support/uiWorld.js';
import { noteWorld, type NoteWorld } from './support/noteWorld.js';

vi.setConfig({ testTimeout: 60_000 });

const NAME = 'desk-pc.example-net.ts.net';
const OWNER = 'desk.owner@example.com';
const OTHER = 'other.user@example.com';
const IDENTITY = 'Tailscale-User-Login';
const CORP = 'cross-origin-resource-policy';

const open: { close(): Promise<void> }[] = [];
const worlds: NoteWorld[] = [];
afterEach(async () => {
  for (const h of open.splice(0)) await h.close();
  for (const w of worlds.splice(0)) await w.close();
  vi.restoreAllMocks();
});
afterAll(cleanupScratch);

interface Counts {
  html: number;
  review: number;
  send: number;
  refusals: number;
}

function spyApp(): { app: UiApp; c: Counts } {
  const c: Counts = { html: 0, review: 0, send: 0, refusals: 0 };
  const app: UiApp = {
    html: async () => {
      c.html += 1;
      return '<!DOCTYPE html><p>spy page</p>';
    },
    review: async () => {
      c.review += 1;
      return { status: 200, html: '' };
    },
    send: async () => {
      c.send += 1;
      return { status: 303, location: '/' };
    },
    refuse: () => {
      c.refusals += 1;
    },
  };
  return { app, c };
}

async function start(opts: { tailnetName?: string; tailnetOwner?: string; clock?: () => number }): Promise<{ h: UiHandle; c: Counts }> {
  const spy = spyApp();
  const h = await startUiServer({
    port: 0,
    app: spy.app,
    ...(opts.tailnetName === undefined ? {} : { tailnetName: opts.tailnetName }),
    ...(opts.tailnetOwner === undefined ? {} : { tailnetOwner: opts.tailnetOwner }),
    ...(opts.clock === undefined ? {} : { clock: opts.clock }),
  });
  open.push(h);
  return { h, c: spy.c };
}

const readOnly = (): Promise<{ h: UiHandle; c: Counts }> => start({ tailnetName: NAME, tailnetOwner: OWNER });
const basicOf = (key: string): string => `Basic ${Buffer.from(`owner:${key}`, 'utf8').toString('base64')}`;

interface Raw {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/**
 * Every response in the bytes a socket returned, in order. Each one's body is cut by its Content-Length. With `whole`, a
 * response counts only once every byte of its declared body has arrived (UI-5d, PR128-04): a head with part of its body is
 * not yet a response. `whole` is for GET replies only, since a HEAD reply declares a length and sends no body.
 */
function parseResponses(text: string, whole = false): Raw[] {
  const out: Raw[] = [];
  let rest = text;
  while (rest.length > 0) {
    const split = rest.indexOf('\r\n\r\n');
    if (split < 0) break;
    const headLines = rest.slice(0, split).split('\r\n');
    const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(headLines[0] ?? '')?.[1] ?? 0);
    const headers: Record<string, string> = {};
    for (const line of headLines.slice(1)) {
      const colon = line.indexOf(':');
      if (colon > 0) headers[line.slice(0, colon).toLowerCase()] = line.slice(colon + 1).trim();
    }
    const length = Number(headers['content-length'] ?? '0');
    if (whole && rest.length < split + 4 + length) break;
    out.push({ status, headers, body: rest.slice(split + 4, split + 4 + length) });
    rest = rest.slice(split + 4 + length);
  }
  return out;
}

/** Write these bytes on ONE socket and return every response that came back before the server closed it. */
function wire(port: number, bytes: string): Promise<Raw[]> {
  return new Promise((resolve) => {
    const sock = connect({ host: '127.0.0.1', port }, () => sock.write(bytes));
    const chunks: Buffer[] = [];
    sock.on('data', (c: Buffer) => chunks.push(c));
    sock.on('error', () => undefined);
    sock.on('close', () => resolve(parseResponses(Buffer.concat(chunks).toString('latin1'))));
  });
}

const EMPTY: Raw = { status: 0, headers: {}, body: '' };

/** One request, its lines sent exactly as given, then the connection closed. */
async function raw(port: number, startLine: string, lines: readonly string[], body = ''): Promise<Raw> {
  const all = [startLine, ...lines];
  if (body !== '') all.push(`Content-Length: ${Buffer.byteLength(body)}`);
  all.push('Connection: close');
  return (await wire(port, `${all.join('\r\n')}\r\n\r\n${body}`))[0] ?? EMPTY;
}

const idLines = (extra: readonly string[] = [], login: string = OWNER): string[] => [`Host: ${NAME}`, `${IDENTITY}: ${login}`, ...extra];
const fetchLines = (site: string | null, mode: string | null, dest: string | null): string[] => [
  ...(site === null ? [] : [`Sec-Fetch-Site: ${site}`]),
  ...(mode === null ? [] : [`Sec-Fetch-Mode: ${mode}`]),
  ...(dest === null ? [] : [`Sec-Fetch-Dest: ${dest}`]),
];

async function world(): Promise<NoteWorld> {
  const w = await noteWorld();
  worlds.push(w);
  return w;
}

describe('UI-5c (UI5B-1): a login written with an equals sign is never printed back', () => {
  it('through the real argument reader: --tailnet-owner=<login> is refused, and no part of the login is in any line', () => {
    const { flags, positionals } = parseArgs(['ui', 'serve', '--port', '0', '--tailnet-name', NAME, `--tailnet-owner=${OWNER}`]);
    const parsed = uiServeOptions(flags, positionals);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) throw new Error('expected a refusal');
    const text = parsed.lines.join('\n');
    expect(parsed.lines[0]?.startsWith('REFUSED: one option is written in a form this command does not read')).toBe(true);
    expect(text).toContain('write each option as --name, a space, then its value');
    expect(text).not.toContain(OWNER);
    expect(text).not.toContain('desk.owner');
    expect(text).not.toContain('example.com is not offered');
    expect(text).not.toContain('tailnet-owner=');
  });

  it('serveUi prints the same refusal and starts nothing', async () => {
    const w = await world();
    const { flags, positionals } = parseArgs(['ui', 'serve', '--port', '0', '--tailnet-name', NAME, `--tailnet-owner=${OWNER}`]);
    const served = await serveUi(ctxFor(w.root, w.inst), flags, positionals);
    expect(served.code).toBe(1);
    expect(served.handle).toBeUndefined();
    expect(served.lines.join('\n')).not.toContain('desk.owner');
  });

  it.each([
    ['an equals sign', `tailnet-owner=${OWNER}`],
    ['a colon', `tailnet-owner:${OWNER}`],
    ['the login alone as a flag', OWNER],
    ['upper case', 'Tailnet-Owner'],
    ['longer than a flag name', 'a'.repeat(41)],
  ])('an unknown flag that is not a plain name (%s) is counted and not shown', (_label, flag) => {
    const parsed = uiServeOptions({ port: '0', [flag]: true });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) throw new Error('expected a refusal');
    expect(parsed.lines.join('\n')).not.toContain(flag);
    expect(parsed.lines[0]).toContain('one option is written in a form this command does not read');
  });

  it('a plain unknown flag is still named, and a mix names only the plain one', () => {
    const plain = uiServeOptions({ port: '0', host: '0.0.0.0' });
    if (plain.ok) throw new Error('expected a refusal');
    expect(plain.lines[0]).toMatch(/^REFUSED: --host is not offered: /);
    const mix = uiServeOptions({ port: '0', host: '0.0.0.0', [`tailnet-owner=${OWNER}`]: true, [`x=${OTHER}`]: true });
    if (mix.ok) throw new Error('expected a refusal');
    expect(mix.lines[0]).toContain('2 options are written in a form this command does not read');
    expect(mix.lines[0]).toContain('Also, --host is not offered');
    expect(mix.lines.join('\n')).not.toContain('example.com is');
    expect(mix.lines.join('\n')).not.toContain('desk.owner');
    expect(mix.lines.join('\n')).not.toContain('other.user');
  });
});

describe('UI-5c (UI5C-G1): a login that arrives as a stray word is never printed back', () => {
  const cases: ReadonlyArray<readonly [string, readonly string[], string]> = [
    ['spaces around an equals sign', ['--tailnet-owner', '=', OWNER], 'REFUSED: one unexpected word on the command line, not shown here'],
    ['one hyphen instead of two', ['-tailnet-owner', OWNER], 'REFUSED: 2 unexpected words on the command line, not shown here'],
    ['one hyphen and an equals sign', [`-tailnet-owner=${OWNER}`], 'REFUSED: one unexpected word on the command line, not shown here'],
    ['the login alone, with no option name', [OWNER], 'REFUSED: one unexpected word on the command line, not shown here'],
  ];
  for (const [title, tail, first] of cases) {
    it(`${title}: refused, and no part of the login or of the stray words is in any line`, async () => {
      const { flags, positionals } = parseArgs(['ui', 'serve', '--port', '0', '--tailnet-name', NAME, ...tail]);
      const parsed = uiServeOptions(flags, positionals);
      expect(parsed.ok).toBe(false);
      if (parsed.ok) throw new Error('expected a refusal');
      const text = parsed.lines.join('\n');
      expect(parsed.lines[0]?.startsWith(first)).toBe(true);
      expect(text).not.toContain(OWNER);
      expect(text).not.toContain('desk.owner');
      expect(text).not.toContain('-tailnet-owner=');
      expect(text).not.toContain('"');
      const w = await world();
      const served = await serveUi(ctxFor(w.root, w.inst), flags, positionals);
      expect(served.code).toBe(1);
      expect(served.handle).toBeUndefined();
      expect(served.lines.join('\n')).not.toContain(OWNER);
    });
  }

  it('a word in place of serve is counted too, and not printed', () => {
    const parsed = uiServeOptions({}, ['start', 'now']);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) throw new Error('expected a refusal');
    expect(parsed.lines[0]?.startsWith('REFUSED: 2 unexpected words on the command line, not shown here')).toBe(true);
    expect(parsed.lines.join('\n')).not.toContain('start');
    expect(parsed.lines.join('\n')).not.toContain('now');
  });
});

describe('UI-5c: --tailnet-owner reaches the server through the real argument reader', () => {
  it('the space form is parsed, carried, and the server it starts signs the owner in without a key', async () => {
    const w = await world();
    const { flags, positionals } = parseArgs(['ui', 'serve', '--port', '0', '--tailnet-name', NAME, '--tailnet-owner', OWNER]);
    expect(uiServeOptions(flags, positionals)).toEqual({ ok: true, port: 0, status: [], tailnetName: NAME, tailnetOwner: OWNER });
    const served = await serveUi(ctxFor(w.root, w.inst, fixedClock()), flags, positionals);
    if (served.handle === undefined) throw new Error('the page did not start');
    open.push(served.handle);
    expect((await raw(served.handle.port, 'GET / HTTP/1.1', idLines())).status).toBe(200);
    expect((await raw(served.handle.port, 'GET / HTTP/1.1', idLines([], OTHER))).status).toBe(401);
  });

  it('both tailnet options without --port: refused', () => {
    const { flags, positionals } = parseArgs(['ui', 'serve', '--tailnet-name', NAME, '--tailnet-owner', OWNER]);
    const parsed = uiServeOptions(flags, positionals);
    if (parsed.ok) throw new Error('expected a refusal');
    expect(parsed.lines[0]).toContain('--tailnet-name needs --port too');
    expect(parsed.lines.join('\n')).not.toContain(OWNER);
  });

  it('--tailnet-owner as the last word, with no value: refused', () => {
    const { flags, positionals } = parseArgs(['ui', 'serve', '--port', '0', '--tailnet-name', NAME, '--tailnet-owner']);
    expect(uiServeOptions(flags, positionals).ok).toBe(false);
  });
});

describe('UI-5c (PR126-01, PR128-01): the masked login is never the login and never contains it', () => {
  const AWKWARD = ['a***@example.com', '****@example.com', '***@example.com', '**@example.com', '*@example.com', 'x***@y', '*@*', '***@***', 'a***@***', '***', 'a***', '*', 'a'];

  it.each(AWKWARD)('%s is shown as the fixed words, with no part of it', (login) => {
    expect(maskedOwnerLogin(login)).toBe(OWNER_LOGIN_NOT_SHOWN);
    expect(OWNER_LOGIN_NOT_SHOWN.includes(login)).toBe(false);
  });

  it.each([
    ['a@b', 'a***@b'],
    ['ab@example.com', 'a***@example.com'],
    [OWNER, 'd***@example.com'],
    ['a*@example.com', 'a***@example.com'],
  ])('%s keeps the ordinary masked form %s', (login, shown) => {
    expect(maskedOwnerLogin(login)).toBe(shown);
    expect(shown.includes(login)).toBe(false);
  });

  it('every login of these shapes that the option accepts is shown without equalling or containing it (PR128-06)', () => {
    const accepted = ['a***@example.com', '****@example.com', '***@example.com', '**@example.com', '*@example.com', 'x***@y', '*@*', '***@***', 'a***@***', '*****@example.com', 'a@b', 'ab@example.com', 'a*@example.com', 'aa@a', OWNER];
    for (const login of accepted) {
      expect(ownerLoginProblem(login), login).toBeNull();
      const shown = maskedOwnerLogin(login);
      expect(shown, login).not.toBe(login);
      expect(shown.includes(login), login).toBe(false);
    }
    // Five or more stars before the @ keep the ordinary masked form: it is shorter than the login, so it cannot contain it.
    expect(maskedOwnerLogin('*****@example.com')).toBe('****@example.com');
  });

  it('for every login in both lists, what is shown neither equals the login nor contains it', () => {
    for (const login of [...AWKWARD, 'a@b', 'ab@example.com', 'a*@example.com', 'aa@a', OWNER]) {
      const shown = maskedOwnerLogin(login);
      expect(shown, login).not.toBe(login);
      expect(shown.includes(login), login).toBe(false);
    }
  });

  it.each(['d***@example.com', '***@example.com', '**@example.com', '*@example.com'])('the start-up lines for the accepted login %s do not carry it anywhere', async (login) => {
    expect(ownerLoginProblem(login)).toBeNull();
    const w = await world();
    const served = await serveUi(ctxFor(w.root, w.inst), { port: '0', 'tailnet-name': NAME, 'tailnet-owner': login });
    if (served.handle === undefined) throw new Error('the page did not start');
    open.push(served.handle);
    const text = served.lines.join('\n');
    expect(text).toContain(`Devices signed in to Tailscale as ${OWNER_LOGIN_NOT_SHOWN} open this read-only page without a password.`);
    expect(text.includes(login)).toBe(false);
  });

  it('the start-up lines for an ordinary login show the masked form and do not carry the login', async () => {
    const w = await world();
    const served = await serveUi(ctxFor(w.root, w.inst), { port: '0', 'tailnet-name': NAME, 'tailnet-owner': OWNER });
    if (served.handle === undefined) throw new Error('the page did not start');
    open.push(served.handle);
    const text = served.lines.join('\n');
    expect(text).toContain('Devices signed in to Tailscale as d***@example.com open this read-only page without a password.');
    expect(text.includes(OWNER)).toBe(false);
  });
});

describe('UI-5c (PR126-02): the login is made of visible ASCII characters only, without the comma', () => {
  it.each([
    ['a comma', 'desk,owner@example.com'],
    ['a comma in the domain', 'desk.owner@example.com,other.user@example.com'],
    ['a C1 control (U+0085)', 'desk\u0085owner@example.com'],
    ['a C1 control (U+009F)', 'desk\u009fowner@example.com'],
    ['DEL', 'desk\u007fowner@example.com'],
    ['NUL', 'desk\u0000owner@example.com'],
    ['a non-breaking space', 'desk\u00a0owner@example.com'],
    ['a zero-width space', 'desk\u200bowner@example.com'],
    ['a right-to-left mark', 'desk\u200fowner@example.com'],
    ['an accented letter', 'd\u00e9sk.owner@example.com'],
    ['two Latin-1 letters that are the bytes of an accented one', 'd\u00c3\u00a9sk.owner@example.com'],
    ['a letter outside Latin-1', 'desk.owner@ex\u0430mple.com'],
    ['a line feed', 'desk\nowner@example.com'],
  ])('%s is refused, and the refusal does not print the value', (_label, value) => {
    expect(ownerLoginProblem(value)).toContain('plain visible characters only');
    const parsed = uiServeOptions({ port: '0', 'tailnet-name': NAME, 'tailnet-owner': value });
    if (parsed.ok) throw new Error('expected a refusal');
    expect(parsed.lines.join('\n')).not.toContain(value);
  });

  it('the server itself refuses such a login before it listens', async () => {
    await expect(startUiServer({ port: 0, app: spyApp().app, tailnetName: NAME, tailnetOwner: 'desk,owner@example.com' })).rejects.toThrow('plain visible characters only');
  });

  it.each([['the usual shape', OWNER], ['every other visible ASCII mark', "!#$%&'*+-./:;<=>?[\\]^_`{|}~\"()0Az@example-1.test"], ['a provider-style login', 'desk-owner@github']])(
    '%s is still accepted',
    (_label, value) => {
      expect(ownerLoginProblem(value)).toBeNull();
    },
  );
});

describe('UI-5c (UI5B-2): every response of the read-only copy carries Cross-Origin-Resource-Policy: same-origin', () => {
  it('the page, a font, a key refusal, a Host refusal, a wrong method, an unknown path, a refused note and a lockout all carry it', async () => {
    let now = 1_000_000;
    const { h } = await start({ tailnetName: NAME, tailnetOwner: OWNER, clock: () => now });
    const seen: [string, Raw][] = [
      ['page by identity', await raw(h.port, 'GET / HTTP/1.1', idLines())],
      ['page by key', await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `Authorization: ${basicOf(h.key)}`])],
      ['HEAD', await raw(h.port, 'HEAD / HTTP/1.1', idLines())],
      ['font', await raw(h.port, 'GET /fonts/public-sans-400.woff2 HTTP/1.1', idLines())],
      ['no key', await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`])],
      ['wrong Host', await raw(h.port, 'GET / HTTP/1.1', ['Host: evil.example', `Authorization: ${basicOf(h.key)}`])],
      ['PUT', await raw(h.port, 'PUT / HTTP/1.1', idLines(), 'x')],
      ['unknown path', await raw(h.port, 'GET /nope HTTP/1.1', idLines())],
      ['note POST', await raw(h.port, 'POST /note/review HTTP/1.1', idLines(), 'words=x')],
      ['other site', await raw(h.port, 'GET / HTTP/1.1', idLines(fetchLines('cross-site', 'no-cors', 'image')))],
    ];
    expect(seen.map(([, r]) => r.status)).toEqual([200, 200, 200, 200, 401, 403, 405, 404, 403, 403]);
    for (const [label, r] of seen) expect(r.headers[CORP], label).toBe('same-origin');
    for (let i = 0; i < 11; i += 1) await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `Authorization: ${basicOf(`wrong-${i}`)}`]);
    const locked = await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `Authorization: ${basicOf(h.key)}`]);
    expect(locked.status).toBe(429);
    expect(locked.headers[CORP]).toBe('same-origin');
    now += 61_000;
  });

  it('a read-only copy started without an owner carries it too', async () => {
    const { h } = await start({ tailnetName: NAME });
    expect((await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `Authorization: ${basicOf(h.key)}`])).headers[CORP]).toBe('same-origin');
    expect((await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`])).headers[CORP]).toBe('same-origin');
  });

  it('the ordinary copy is unchanged: it does not send the header', async () => {
    const { h } = await start({});
    const page = await raw(h.port, 'GET / HTTP/1.1', [`Host: 127.0.0.1:${h.port}`, `Authorization: ${basicOf(h.key)}`]);
    expect(page.status).toBe(200);
    expect(page.headers[CORP]).toBeUndefined();
    expect((await raw(h.port, 'GET / HTTP/1.1', [`Host: 127.0.0.1:${h.port}`])).headers[CORP]).toBeUndefined();
  });
});

describe('UI-5c (UI5B-2): a signed-in request made by another site is refused before the page is built', () => {
  it.each([
    ['cross-site image', 'cross-site', 'no-cors', 'image'],
    ['cross-site script', 'cross-site', 'no-cors', 'script'],
    ['cross-site fetch', 'cross-site', 'cors', 'empty'],
    ['cross-site frame', 'cross-site', 'navigate', 'iframe'],
    ['cross-site navigate with no destination', 'cross-site', 'navigate', null],
    ['cross-site document with no mode', 'cross-site', null, 'document'],
    ['cross-site with nothing else', 'cross-site', null, null],
    ['same-site image', 'same-site', 'no-cors', 'image'],
    ['an unknown word', 'elsewhere', 'no-cors', 'image'],
    ['upper case', 'CROSS-SITE', 'no-cors', 'image'],
    ['an empty value', '', 'no-cors', 'image'],
  ])('%s: 403, no page, no key prompt', async (_label, site, mode, dest) => {
    const { h, c } = await readOnly();
    const r = await raw(h.port, 'GET / HTTP/1.1', idLines(fetchLines(site, mode, dest)));
    expect(r.status).toBe(403);
    expect(r.body).toBe('Forbidden');
    expect(r.headers['www-authenticate']).toBeUndefined();
    expect(c.html).toBe(0);
    expect(c.refusals).toBe(1);
  });

  it('a repeated Sec-Fetch-Site (same-origin, then cross-site) is not same-origin: 403', async () => {
    const { h, c } = await readOnly();
    const r = await raw(h.port, 'GET / HTTP/1.1', idLines(['Sec-Fetch-Site: same-origin', 'Sec-Fetch-Site: cross-site', 'Sec-Fetch-Mode: no-cors']));
    expect(r.status).toBe(403);
    expect(c.html).toBe(0);
  });

  it('a repeated Sec-Fetch-Mode or Sec-Fetch-Dest does not make a navigation: 403', async () => {
    const { h, c } = await readOnly();
    const twoModes = await raw(h.port, 'GET / HTTP/1.1', idLines(['Sec-Fetch-Site: cross-site', 'Sec-Fetch-Mode: navigate', 'Sec-Fetch-Mode: no-cors', 'Sec-Fetch-Dest: document']));
    const twoDests = await raw(h.port, 'GET / HTTP/1.1', idLines(['Sec-Fetch-Site: cross-site', 'Sec-Fetch-Mode: navigate', 'Sec-Fetch-Dest: document', 'Sec-Fetch-Dest: image']));
    expect([twoModes.status, twoDests.status]).toEqual([403, 403]);
    expect(c.html).toBe(0);
  });

  it('a font, a HEAD and a note POST from another site are refused the same way, and no note is reached', async () => {
    const { h, c } = await readOnly();
    const other = fetchLines('cross-site', 'no-cors', 'font');
    expect((await raw(h.port, 'GET /fonts/public-sans-400.woff2 HTTP/1.1', idLines(other))).status).toBe(403);
    expect((await raw(h.port, 'HEAD / HTTP/1.1', idLines(other))).status).toBe(403);
    expect((await raw(h.port, 'POST /note/review HTTP/1.1', idLines([...other, 'Content-Type: application/x-www-form-urlencoded']), 'words=x')).status).toBe(403);
    expect(c).toEqual({ html: 0, review: 0, send: 0, refusals: 3 });
  });

  it('another site with the owner identity AND the right key is still refused: the identity path does not read the key', async () => {
    const { h, c } = await readOnly();
    const r = await raw(h.port, 'GET / HTTP/1.1', idLines([`Authorization: ${basicOf(h.key)}`, ...fetchLines('cross-site', 'no-cors', 'image')]));
    expect(r.status).toBe(403);
    expect(c.html).toBe(0);
  });

  it.each([
    ['no Sec-Fetch headers at all', null, null, null],
    ['same-origin (a font or the timed refresh)', 'same-origin', 'no-cors', 'font'],
    ['same-origin navigation', 'same-origin', 'navigate', 'document'],
    ['none (typed, bookmark, home-screen icon)', 'none', 'navigate', 'document'],
    ['a link followed from another site', 'cross-site', 'navigate', 'document'],
    ['a link followed from the same site', 'same-site', 'navigate', 'document'],
    ['mode and destination with no site header', null, 'no-cors', 'image'],
  ])('%s: accepted as before, 200', async (_label, site, mode, dest) => {
    const { h, c } = await readOnly();
    expect((await raw(h.port, 'GET / HTTP/1.1', idLines(fetchLines(site, mode, dest)))).status).toBe(200);
    expect(c.html).toBe(1);
    expect(c.refusals).toBe(0);
  });

  it('the rule is for the identity path only: the same other-site request with the right key and no identity is answered as before UI-5c', async () => {
    const { h, c } = await readOnly();
    const other = fetchLines('cross-site', 'no-cors', 'image');
    expect((await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `Authorization: ${basicOf(h.key)}`, ...other])).status).toBe(200);
    expect((await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `${IDENTITY}: ${OTHER}`, `Authorization: ${basicOf(h.key)}`, ...other])).status).toBe(200);
    expect((await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, ...other])).status).toBe(401);
    expect(c.html).toBe(2);
  });

  it('the rule is off with the option off, and on the ordinary copy: an other-site request with the right key is answered as before', async () => {
    const noOwner = await start({ tailnetName: NAME });
    const other = fetchLines('cross-site', 'no-cors', 'image');
    expect((await raw(noOwner.h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `Authorization: ${basicOf(noOwner.h.key)}`, ...other])).status).toBe(200);
    const ordinary = await start({});
    expect((await raw(ordinary.h.port, 'GET / HTTP/1.1', [`Host: 127.0.0.1:${ordinary.h.port}`, `Authorization: ${basicOf(ordinary.h.key)}`, ...other])).status).toBe(200);
  });

  it('other-site refusals are not counted by the lockout: 30 of them, then 10 wrong keys are each 401 and the 11th is 429', async () => {
    const now = 1_000_000;
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER, clock: () => now });
    const other = fetchLines('cross-site', 'no-cors', 'image');
    for (let i = 0; i < 30; i += 1) expect((await raw(h.port, 'GET / HTTP/1.1', idLines([`Authorization: ${basicOf(`wrong-${i}`)}`, ...other]))).status).toBe(403);
    for (let i = 0; i < 10; i += 1) expect((await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `Authorization: ${basicOf(`wrong-${i}`)}`])).status, `wrong key ${i}`).toBe(401);
    expect((await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `Authorization: ${basicOf('wrong-11')}`])).status).toBe(429);
    expect(c.html).toBe(0);
  });

  it('while the lockout is active, an other-site request by identity is 403 (not 429), and the owner still gets the page', async () => {
    const now = 1_000_000;
    const { h } = await start({ tailnetName: NAME, tailnetOwner: OWNER, clock: () => now });
    for (let i = 0; i < 11; i += 1) await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `Authorization: ${basicOf(`wrong-${i}`)}`]);
    expect((await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`])).status).toBe(429);
    expect((await raw(h.port, 'GET / HTTP/1.1', idLines(fetchLines('cross-site', 'no-cors', 'image')))).status).toBe(403);
    expect((await raw(h.port, 'GET / HTTP/1.1', idLines())).status).toBe(200);
  });
});

describe('UI-5c: each request on a reused connection is judged on its own', () => {
  const keyless = `GET / HTTP/1.1\r\nHost: ${NAME}\r\n\r\n`;
  const owner = `GET / HTTP/1.1\r\nHost: ${NAME}\r\n${IDENTITY}: ${OWNER}\r\n\r\n`;
  const wrong = `GET / HTTP/1.1\r\nHost: ${NAME}\r\n${IDENTITY}: ${OTHER}\r\n\r\n`;
  const last = (request: string): string => request.replace('\r\n\r\n', '\r\nConnection: close\r\n\r\n');

  it('the owner, then no identity, then another login, on one socket: 200, 401, 401', async () => {
    const { h, c } = await readOnly();
    const replies = await wire(h.port, owner + keyless + last(wrong));
    expect(replies.map((r) => r.status)).toEqual([200, 401, 401]);
    expect(replies[1]?.body).toBe('');
    expect(c.html).toBe(1);
  });

  it('no identity, then the owner, then no identity again: 401, 200, 401', async () => {
    const { h, c } = await readOnly();
    const replies = await wire(h.port, keyless + owner + last(keyless));
    expect(replies.map((r) => r.status)).toEqual([401, 200, 401]);
    expect(c.html).toBe(1);
  });

  it('the right key, then nothing, on one socket: 200, 401 (the key is not remembered either)', async () => {
    const { h } = await readOnly();
    const keyed = `GET / HTTP/1.1\r\nHost: ${NAME}\r\nAuthorization: ${basicOf(h.key)}\r\n\r\n`;
    expect((await wire(h.port, keyed + last(keyless))).map((r) => r.status)).toEqual([200, 401]);
  });

  it('the owner, then the owner from another site, then the owner: 200, 403, 200', async () => {
    const { h, c } = await readOnly();
    const other = `GET / HTTP/1.1\r\nHost: ${NAME}\r\n${IDENTITY}: ${OWNER}\r\nSec-Fetch-Site: cross-site\r\nSec-Fetch-Mode: no-cors\r\n\r\n`;
    expect((await wire(h.port, owner + other + last(owner))).map((r) => r.status)).toEqual([200, 403, 200]);
    expect(c.html).toBe(2);
  });

  it('a request sent only after the first answer has arrived is judged the same way', async () => {
    const { h, c } = await readOnly();
    const statuses = await new Promise<number[]>((resolve) => {
      const sock = connect({ host: '127.0.0.1', port: h.port }, () => sock.write(owner));
      let text = '';
      let sentSecond = false;
      sock.on('data', (chunk: Buffer) => {
        text += chunk.toString('latin1');
        // The second request goes out only when the WHOLE first reply is in: its head and every byte of its declared body.
        if (!sentSecond && parseResponses(text, true).length === 1) {
          sentSecond = true;
          sock.write(last(keyless));
        }
      });
      sock.on('error', () => undefined);
      sock.on('close', () => resolve(parseResponses(text, true).map((r) => r.status)));
    });
    expect(statuses).toEqual([200, 401]);
    expect(c.html).toBe(1);
  });
});

describe('UI-5c: request targets, Host variants and header names with a valid identity and no key', () => {
  it.each([
    ['the tailnet name as an absolute target', `http://${NAME}/`],
    ['the tailnet name over https as an absolute target', `https://${NAME}/`],
    ['another host as an absolute target', 'http://evil.example/'],
    ['the loopback address as an absolute target', 'http://127.0.0.1/'],
  ])('%s: never the page', async (_label, target) => {
    const { h, c } = await readOnly();
    const r = await raw(h.port, `GET ${target} HTTP/1.1`, idLines());
    expect(r.status).toBe(404);
    expect(r.body).not.toContain('spy page');
    expect(c.html).toBe(0);
  });

  it.each([
    ['upper case', NAME.toUpperCase()],
    ['one letter in upper case', `D${NAME.slice(1)}`],
    ['a trailing dot', `${NAME}.`],
    ['port 80', `${NAME}:80`],
    ['port 8443', `${NAME}:8443`],
    ['port 4430', `${NAME}:4430`],
    ['port 443 with a trailing dot on the name', `${NAME}.:443`],
    ['an empty port', `${NAME}:`],
    ['user information before the name', `owner@${NAME}`],
    ['another host', 'evil.example'],
    ['the name as a prefix of another host', `${NAME}.evil.example`],
    ['the name as a suffix of another host', `evil.${NAME}`],
    ['the loopback form', null],
  ])('Host %s: not accepted by the identity', async (_label, host) => {
    const { h, c } = await readOnly();
    const r = await raw(h.port, 'GET / HTTP/1.1', [`Host: ${host ?? `127.0.0.1:${h.port}`}`, `${IDENTITY}: ${OWNER}`]);
    expect([400, 401]).toContain(r.status);
    expect(c.html).toBe(0);
  });

  it('the same Host variants with the right key as well are refused by the Host rule: the identity never rescues a wrong Host', async () => {
    const { h, c } = await readOnly();
    for (const host of [NAME.toUpperCase(), `${NAME}.`, `${NAME}:80`, `owner@${NAME}`, 'evil.example']) {
      const r = await raw(h.port, 'GET / HTTP/1.1', [`Host: ${host}`, `${IDENTITY}: ${OWNER}`, `Authorization: ${basicOf(h.key)}`]);
      expect([400, 403], host).toContain(r.status);
    }
    expect(c.html).toBe(0);
  });

  it('no Host at all (HTTP/1.0), and two different Hosts, with the identity: not accepted', async () => {
    const { h, c } = await readOnly();
    const none = await raw(h.port, 'GET / HTTP/1.0', [`${IDENTITY}: ${OWNER}`]);
    const nameThenOther = await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, 'Host: evil.example', `${IDENTITY}: ${OWNER}`]);
    const otherThenName = await raw(h.port, 'GET / HTTP/1.1', ['Host: evil.example', `Host: ${NAME}`, `${IDENTITY}: ${OWNER}`]);
    for (const r of [none, nameThenOther, otherThenName]) expect([400, 401]).toContain(r.status);
    expect(c.html).toBe(0);
  });

  it.each([
    ['lower case', 'tailscale-user-login'],
    ['upper case', 'TAILSCALE-USER-LOGIN'],
    ['mixed case', 'tAiLsCaLe-UsEr-LoGiN'],
  ])('the header name in %s is the same header: 200', async (_label, name) => {
    const { h, c } = await readOnly();
    expect((await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `${name}: ${OWNER}`])).status).toBe(200);
    expect(c.html).toBe(1);
  });

  it.each([
    ['underscores', 'Tailscale_User_Login'],
    ['the display-name header', 'Tailscale-User-Name'],
    ['an X- prefix', 'X-Tailscale-User-Login'],
    ['a longer name', 'Tailscale-User-Login-Id'],
    ['a shorter name', 'Tailscale-User'],
    ['a forwarded-style name', 'X-Forwarded-User'],
  ])('a different header name (%s) carrying the owner login: 401', async (_label, name) => {
    const { h, c } = await readOnly();
    const r = await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `${name}: ${OWNER}`]);
    expect(r.status).toBe(401);
    expect(c.html).toBe(0);
  });

  it.each([
    ['another login, then the owner', [OTHER, OWNER]],
    ['the owner, then another login', [OWNER, OTHER]],
    ['the owner, then an empty value', [OWNER, '']],
    ['an empty value, then the owner', ['', OWNER]],
    ['the owner three times', [OWNER, OWNER, OWNER]],
  ])('two or more identity headers (%s): 401', async (_label, values) => {
    const { h, c } = await readOnly();
    const r = await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, ...values.map((v) => `${IDENTITY}: ${v}`)]);
    expect(r.status).toBe(401);
    expect(c.html).toBe(0);
  });

  it('mixed duplicates in two letter cases of the name: 401', async () => {
    const { h, c } = await readOnly();
    const r = await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `tailscale-user-login: ${OTHER}`, `${IDENTITY}: ${OWNER}`]);
    expect(r.status).toBe(401);
    expect(c.html).toBe(0);
  });
});

describe('UI-5c: what is counted as a refusal, with the option on', () => {
  it('an accepted identity is not a refusal; a wrong identity, a refused note and an other-site request each count once', async () => {
    const { h, c } = await readOnly();
    expect((await raw(h.port, 'GET / HTTP/1.1', idLines())).status).toBe(200);
    expect((await raw(h.port, 'HEAD / HTTP/1.1', idLines())).status).toBe(200);
    expect((await raw(h.port, 'GET /fonts/public-sans-400.woff2 HTTP/1.1', idLines())).status).toBe(200);
    expect(c.refusals).toBe(0);
    expect((await raw(h.port, 'GET / HTTP/1.1', idLines([], OTHER))).status).toBe(401);
    expect(c.refusals).toBe(1);
    expect((await raw(h.port, 'POST /note/review HTTP/1.1', idLines([`Origin: http://127.0.0.1:${h.port}`, 'Content-Type: application/x-www-form-urlencoded']), 'words=x')).status).toBe(403);
    expect(c.refusals).toBe(2);
    expect((await raw(h.port, 'GET / HTTP/1.1', idLines(fetchLines('cross-site', 'cors', 'empty')))).status).toBe(403);
    expect(c.refusals).toBe(3);
    expect(c.review + c.send).toBe(0);
  });
});

describe('UI-5c: a real checkout takes no note from a signed-in owner', () => {
  it('both note paths by identity, well formed in every other way: 403, and the notes folder is never made', async () => {
    const w = await world();
    const served = await serveUi(ctxFor(w.root, w.inst, fixedClock()), { port: '0', 'tailnet-name': NAME, 'tailnet-owner': OWNER });
    if (served.handle === undefined) throw new Error('the page did not start');
    open.push(served.handle);
    const port = served.handle.port;
    expect(existsSync(w.notesDir)).toBe(false);
    const form = 'Content-Type: application/x-www-form-urlencoded';
    for (const origin of [`http://127.0.0.1:${port}`, `https://${NAME}`]) {
      const extra = [`Origin: ${origin}`, form, 'Sec-Fetch-Site: same-origin'];
      expect((await raw(port, 'POST /note/review HTTP/1.1', idLines(extra), 'words=Call+the+plumber')).status, origin).toBe(403);
      expect((await raw(port, 'POST /note/send HTTP/1.1', idLines(extra), 'token=x')).status, origin).toBe(403);
      expect((await raw(port, 'POST /note/review HTTP/1.1', [...idLines(extra), `Authorization: ${basicOf(served.handle.key)}`], 'words=Call+the+plumber')).status, origin).toBe(403);
    }
    expect(existsSync(w.notesDir)).toBe(false);
    const page = await raw(port, 'GET / HTTP/1.1', idLines());
    expect(page.status).toBe(200);
    expect(page.headers[CORP]).toBe('same-origin');
    expect(page.body).not.toContain('<form');
    expect(page.body).not.toContain(OWNER);
  });
});

describe('UI-5d (PR128-04): the reply reader, a 500 the page writes, and font requests to a real font path', () => {
  const FONT = '/fonts/public-sans-400.woff2';

  it('the whole-body reader does not count a reply whose declared body has not all arrived', () => {
    const head = 'HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\n';
    expect(parseResponses(`${head}12345`, true)).toEqual([]);
    expect(parseResponses(`${head}123456789`, true)).toEqual([]);
    expect(parseResponses(`${head}1234567890`, true).map((r) => r.body)).toEqual(['1234567890']);
    expect(parseResponses(`${head}1234567890${head}123`, true).map((r) => r.body)).toEqual(['1234567890']);
    // Without the flag the old reading stands: a head alone is taken as a reply (this is what a HEAD reply looks like).
    expect(parseResponses(`${head}12345`).map((r) => r.status)).toEqual([200]);
  });

  async function failing(tailnet: boolean): Promise<UiHandle> {
    const app: UiApp = {
      html: async () => {
        throw new Error('the page cannot be built in this test');
      },
      review: async () => ({ status: 200, html: '' }),
      send: async () => ({ status: 303, location: '/' }),
      refuse: () => undefined,
    };
    const h = await startUiServer({ port: 0, app, ...(tailnet ? { tailnetName: NAME, tailnetOwner: OWNER } : {}) });
    open.push(h);
    return h;
  }

  it('a 500 the read-only copy writes carries the resource-policy header, by identity and by key', async () => {
    const h = await failing(true);
    const byIdentity = await raw(h.port, 'GET / HTTP/1.1', idLines());
    expect(byIdentity.status).toBe(500);
    expect(byIdentity.body).toBe('The page could not be built.');
    expect(byIdentity.headers['cross-origin-resource-policy']).toBe('same-origin');
    const byKey = await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `Authorization: ${basicOf(h.key)}`]);
    expect(byKey.status).toBe(500);
    expect(byKey.headers['cross-origin-resource-policy']).toBe('same-origin');
  });

  it('a 500 the ordinary copy writes does not carry it', async () => {
    const h = await failing(false);
    const r = await raw(h.port, 'GET / HTTP/1.1', [`Host: 127.0.0.1:${h.port}`, `Authorization: ${basicOf(h.key)}`]);
    expect(r.status).toBe(500);
    expect(r.headers['cross-origin-resource-policy']).toBeUndefined();
  });

  it.each([
    ['cors', 'font'],
    ['no-cors', 'font'],
  ])('the page\'s own font request (same-origin, %s, %s) to a real font path is answered with the font', async (mode, dest) => {
    const { h, c } = await readOnly();
    const r = await raw(h.port, `GET ${FONT} HTTP/1.1`, idLines(fetchLines('same-origin', mode, dest)));
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('font/woff2');
    expect(r.headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(Number(r.headers['content-length'])).toBeGreaterThan(1000);
    expect(r.body.length).toBe(Number(r.headers['content-length']));
    expect(r.body.slice(0, 4)).toBe('wOF2');
    expect(c.html).toBe(0);
  });

  it.each([
    ['cross-site', 'cors'],
    ['cross-site', 'no-cors'],
    ['same-site', 'cors'],
  ])('a font request marked %s (%s) to the same real font path is refused on the identity path, with no font bytes', async (site, mode) => {
    const { h, c } = await readOnly();
    const r = await raw(h.port, `GET ${FONT} HTTP/1.1`, idLines(fetchLines(site, mode, 'font')));
    expect(r.status).toBe(403);
    expect(r.body).toBe('Forbidden');
    expect(r.headers['content-type']).not.toBe('font/woff2');
    expect(r.headers['www-authenticate']).toBeUndefined();
    expect(r.headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(c.html).toBe(0);
  });

  it('the same cross-site font request with the key and no identity is answered as before UI-5c: the rule is on the identity path only', async () => {
    const { h } = await readOnly();
    const r = await raw(h.port, `GET ${FONT} HTTP/1.1`, [`Host: ${NAME}`, `Authorization: ${basicOf(h.key)}`, ...fetchLines('cross-site', 'cors', 'font')]);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('font/woff2');
  });

  it('a font request with no fetch headers at all is answered as before', async () => {
    const { h } = await readOnly();
    const r = await raw(h.port, `GET ${FONT} HTTP/1.1`, idLines());
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('font/woff2');
  });
});
