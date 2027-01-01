/**
 * UI-5b: `--tailnet-owner <login>` lets devices signed in to Tailscale as that login open the READ-ONLY copy without the
 * password. Tailscale Serve sets the `Tailscale-User-Login` header; the ordinary copy never reads it. These tests send raw
 * HTTP over a real socket, so the duplicate, comma-joined and padded headers reach the gate exactly as a client sends them.
 * Every name and login is obviously fake (example.com, example-net.ts.net). Ports are ephemeral. No test prints a key.
 */
import { connect } from 'node:net';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { serveUi, uiServeOptions } from '../src/commands/ui.js';
import { maskedOwnerLogin, ownerLoginProblem, OWNER_LOGIN_MAX, startUiServer, type UiApp, type UiHandle } from '../src/ui/server.js';
import { cleanupScratch, ctxFor, fixedClock } from './support/uiWorld.js';
import { noteWorld, type NoteWorld } from './support/noteWorld.js';

vi.setConfig({ testTimeout: 60_000 });

const NAME = 'desk-pc.example-net.ts.net';
const OWNER = 'desk.owner@example.com';
const OTHER = 'other.user@example.com';
const IDENTITY = 'Tailscale-User-Login';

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

/** An app that records every call. The gate is tested without a page: html, review or send being called means "reached". */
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

interface StartOpts {
  readonly tailnetName?: string;
  readonly tailnetOwner?: string;
  readonly clock?: () => number;
}

async function start(opts: StartOpts): Promise<{ h: UiHandle; c: Counts }> {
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

const basicOf = (key: string): string => `Basic ${Buffer.from(`owner:${key}`, 'utf8').toString('base64')}`;

interface Raw {
  readonly status: number;
  readonly body: string;
}

/** One raw HTTP/1.1 exchange. `lines` are sent exactly as given, so a duplicate or padded header reaches the gate unchanged. */
function raw(port: number, startLine: string, lines: readonly string[], body = ''): Promise<Raw> {
  return new Promise((resolve) => {
    const all = [startLine, ...lines];
    if (body !== '') all.push(`Content-Length: ${Buffer.byteLength(body)}`);
    all.push('Connection: close');
    const sock = connect({ host: '127.0.0.1', port }, () => sock.write(`${all.join('\r\n')}\r\n\r\n${body}`));
    const chunks: Buffer[] = [];
    sock.on('data', (c: Buffer) => chunks.push(c));
    sock.on('error', () => undefined);
    sock.on('close', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const split = text.indexOf('\r\n\r\n');
      const head = split < 0 ? text : text.slice(0, split);
      const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(head)?.[1] ?? 0);
      resolve({ status, body: split < 0 ? '' : text.slice(split + 4) });
    });
  });
}

/** The request lines: Host (when given), the key (when given), the identity line (when given), then any extra lines. */
function lines(opts: { host?: string | null; key?: string | null; identity?: string | null; extra?: readonly string[] }): string[] {
  const out: string[] = [];
  if (opts.host !== null && opts.host !== undefined) out.push(`Host: ${opts.host}`);
  if (opts.key !== null && opts.key !== undefined) out.push(`Authorization: ${basicOf(opts.key)}`);
  if (opts.identity !== null && opts.identity !== undefined) out.push(`${IDENTITY}: ${opts.identity}`);
  return [...out, ...(opts.extra ?? [])];
}

const get = (port: number, opts: Parameters<typeof lines>[0], path = '/'): Promise<Raw> => raw(port, `GET ${path} HTTP/1.1`, lines(opts));

/** Shorthand for a signed-in identity request to the tailnet name, with no key. */
const signedIn = (port: number, login: string = OWNER): Promise<Raw> => get(port, { host: NAME, identity: login });

async function world(): Promise<NoteWorld> {
  const w = await noteWorld();
  worlds.push(w);
  return w;
}

describe('UI-5b option validation: --tailnet-owner is valid only with --tailnet-name, and only for a usable login', () => {
  it('with --tailnet-name and --port: accepted, and the login is carried', () => {
    const parsed = uiServeOptions({ port: '0', 'tailnet-name': NAME, 'tailnet-owner': OWNER });
    expect(parsed).toEqual({ ok: true, port: 0, status: [], tailnetName: NAME, tailnetOwner: OWNER });
  });

  it('without --tailnet-name: refused, and the refusal says why', () => {
    const parsed = uiServeOptions({ port: '0', 'tailnet-owner': OWNER });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) throw new Error('expected a refusal');
    expect(parsed.lines[0]).toBe('REFUSED: --tailnet-owner is valid only together with --tailnet-name');
  });

  it('with no owner option at all: no owner is carried (the ordinary parse is unchanged)', () => {
    expect(uiServeOptions({ port: '0', 'tailnet-name': NAME })).toEqual({ ok: true, port: 0, status: [], tailnetName: NAME });
    expect(uiServeOptions({ port: '0' })).toEqual({ ok: true, port: 0, status: [] });
  });

  it('a flag with no value is refused', () => {
    const parsed = uiServeOptions({ port: '0', 'tailnet-name': NAME, 'tailnet-owner': true });
    expect(parsed.ok).toBe(false);
  });

  it.each([
    ['empty', ''],
    ['no @ sign', 'desk.owner.example.com'],
    ['two @ signs', 'desk@owner@example.com'],
    ['no local part', '@example.org'],
    ['no domain part', 'desk.owner@'],
    ['an inner space', 'desk owner@example.com'],
    ['a trailing space', `${OWNER} `],
    ['a tab', 'desk\towner@example.com'],
    ['a control character', 'desk\u0007owner@example.com'],
    ['longer than the bound', `${'a'.repeat(OWNER_LOGIN_MAX)}@example.com`],
  ])('%s is refused before anything listens', (_label, value) => {
    const parsed = uiServeOptions({ port: '0', 'tailnet-name': NAME, 'tailnet-owner': value });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) throw new Error('expected a refusal');
    expect(parsed.lines[0]?.startsWith('REFUSED: ')).toBe(true);
    // The refusal never echoes the value it refused.
    if (value.length > 0) expect(parsed.lines.join('\n')).not.toContain(value);
  });

  it('a login of exactly the bound length is accepted', () => {
    const login = `${'a'.repeat(OWNER_LOGIN_MAX - '@example.com'.length)}@example.com`;
    expect(login.length).toBe(OWNER_LOGIN_MAX);
    expect(ownerLoginProblem(login)).toBeNull();
    expect(ownerLoginProblem(`${login}x`)).not.toBeNull();
  });

  it('serveUi refuses the option with no tailnet name and starts nothing', async () => {
    const w = await world();
    const served = await serveUi(ctxFor(w.root, w.inst), { port: '0', 'tailnet-owner': OWNER });
    expect(served.code).toBe(1);
    expect(served.handle).toBeUndefined();
  });

  it('startUiServer refuses an owner with no tailnet name, and an invalid owner, before it listens', async () => {
    await expect(startUiServer({ port: 0, app: spyApp().app, tailnetOwner: OWNER })).rejects.toThrow('valid only together with --tailnet-name');
    await expect(startUiServer({ port: 0, app: spyApp().app, tailnetName: NAME, tailnetOwner: 'no-at-sign' })).rejects.toThrow('exactly one @');
  });
});

describe('UI-5b accepted: the read-only copy takes the owner without a key, on the exact tailnet Host', () => {
  it('Host <name> with the owner login and no key: 200, and the page is built', async () => {
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER });
    const r = await signedIn(h.port);
    expect(r.status).toBe(200);
    expect(r.body).toBe('<!DOCTYPE html><p>spy page</p>');
    expect(c.html).toBe(1);
  });

  it('Host <name>:443 with the owner login and no key: 200', async () => {
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER });
    expect((await get(h.port, { host: `${NAME}:443`, identity: OWNER })).status).toBe(200);
    expect(c.html).toBe(1);
  });

  it('an identity-accepted request with a wrong key is still accepted: the identity is judged first, and the key is not read', async () => {
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER });
    expect((await get(h.port, { host: NAME, key: 'not-the-key', identity: OWNER })).status).toBe(200);
    expect(c.html).toBe(1);
  });

  it('the page GET, HEAD and the font paths all pass with the identity and no key', async () => {
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER });
    expect((await raw(h.port, 'HEAD / HTTP/1.1', lines({ host: NAME, identity: OWNER }))).status).toBe(200);
    expect((await raw(h.port, 'GET /fonts/public-sans-400.woff2 HTTP/1.1', lines({ host: NAME, identity: OWNER }))).status).toBe(200);
    expect(c.html).toBe(1);
  });
});

describe('UI-5b refused: any other identity falls through to the key check (401 without a key)', () => {
  it.each([
    ['a different login', OTHER],
    ['the same login in upper case', OWNER.toUpperCase()],
    ['the login with a non-breaking space before it', `\u00a0${OWNER}`],
    ['the login with a space inside it', 'desk.owner @example.com'],
    ['an empty value', ''],
    ['a comma-joined value, the owner first', `${OWNER}, ${OTHER}`],
    ['a comma-joined value, the owner twice', `${OWNER},${OWNER}`],
  ])('%s: 401, no page built', async (_label, login) => {
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER });
    const r = await get(h.port, { host: NAME, identity: login });
    expect(r.status).toBe(401);
    expect(r.body).toBe('');
    expect(c.html).toBe(0);
  });

  it('a duplicate identity header, two raw occurrences with the same value: 401 without a key', async () => {
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER });
    const r = await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `${IDENTITY}: ${OWNER}`, `${IDENTITY}: ${OWNER}`]);
    expect(r.status).toBe(401);
    expect(c.html).toBe(0);
  });

  it('a header whose name is in another letter case is still counted: two occurrences are refused as duplicates', async () => {
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER });
    const r = await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `${IDENTITY}: ${OWNER}`, `TAILSCALE-USER-LOGIN: ${OWNER}`]);
    expect(r.status).toBe(401);
    expect(c.html).toBe(0);
  });

  it('the loopback Host with the owner login: 401 without a key (the identity needs the tailnet name)', async () => {
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER });
    expect((await get(h.port, { host: `127.0.0.1:${h.port}`, identity: OWNER })).status).toBe(401);
    expect(c.html).toBe(0);
  });

  it('the option not set at all: the header is ignored, as today, so 401 without a key', async () => {
    const { h, c } = await start({ tailnetName: NAME });
    expect((await signedIn(h.port)).status).toBe(401);
    expect(c.html).toBe(0);
  });

  it('a padded value with ordinary spaces: Node removes the optional spaces at the edges of a header value, so it is the same value and is accepted (recorded, see the report)', async () => {
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER });
    expect((await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `${IDENTITY}:   ${OWNER}   `])).status).toBe(200);
    expect(c.html).toBe(1);
  });
});

describe('UI-5b: with identity refused, the key still works exactly as before', () => {
  it('the right key, with no identity, on the tailnet name: 200', async () => {
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER });
    expect((await get(h.port, { host: NAME, key: h.key })).status).toBe(200);
    expect(c.html).toBe(1);
  });

  it('a wrong identity with the right key: 200 through the key, as today', async () => {
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER });
    expect((await get(h.port, { host: NAME, key: h.key, identity: OTHER })).status).toBe(200);
    expect(c.html).toBe(1);
  });

  it('a wrong identity with a wrong key: 401, as today', async () => {
    const { h } = await start({ tailnetName: NAME, tailnetOwner: OWNER });
    expect((await get(h.port, { host: NAME, key: 'wrong', identity: OTHER })).status).toBe(401);
  });
});

describe('UI-5b: the ordinary copy never reads the identity', () => {
  it('the ordinary copy with the right key and the identity header: 403, because it refuses any tailscale-* header, as today', async () => {
    const { h, c } = await start({});
    expect((await get(h.port, { host: `127.0.0.1:${h.port}`, key: h.key, identity: OWNER })).status).toBe(403);
    expect(c.html).toBe(0);
  });

  it('the ordinary copy with the identity header and no key: 401', async () => {
    const { h, c } = await start({});
    expect((await get(h.port, { host: `127.0.0.1:${h.port}`, identity: OWNER })).status).toBe(401);
    expect(c.html).toBe(0);
  });

  it('the ordinary copy with the tailnet name and the identity header and no key: 401, the key is asked for first', async () => {
    const { h, c } = await start({});
    expect((await get(h.port, { host: NAME, identity: OWNER })).status).toBe(401);
    expect(c.html).toBe(0);
  });

  it('the ordinary copy with the tailnet name, the identity header AND the right key: 403, the name is not its Host', async () => {
    const { h, c } = await start({});
    expect((await get(h.port, { host: NAME, key: h.key, identity: OWNER })).status).toBe(403);
    expect(c.html).toBe(0);
  });
});

describe('UI-5b after sign-in: everything else is unchanged', () => {
  it('a note POST with a valid identity and no key: 403, and no review or send is reached', async () => {
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER });
    const body = 'words=Call+the+plumber';
    const origin = `Origin: http://127.0.0.1:${h.port}`;
    const review = await raw(h.port, 'POST /note/review HTTP/1.1', lines({ host: NAME, identity: OWNER, extra: [origin, 'Content-Type: application/x-www-form-urlencoded'] }), body);
    expect(review.status).toBe(403);
    const send = await raw(h.port, 'POST /note/send HTTP/1.1', lines({ host: NAME, identity: OWNER, extra: [origin, 'Content-Type: application/x-www-form-urlencoded'] }), 'token=x');
    expect(send.status).toBe(403);
    expect(c.review).toBe(0);
    expect(c.send).toBe(0);
  });

  it('other methods and paths keep their answers with a valid identity: PUT 405, unknown path 404, the note path by GET 405', async () => {
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER });
    const put = await raw(h.port, 'PUT / HTTP/1.1', lines({ host: NAME, identity: OWNER }), 'x');
    expect(put.status).toBe(405);
    expect((await raw(h.port, 'POST /nope HTTP/1.1', lines({ host: NAME, identity: OWNER }), 'x')).status).toBe(405);
    expect((await get(h.port, { host: NAME, identity: OWNER }, '/nope')).status).toBe(404);
    expect((await get(h.port, { host: NAME, identity: OWNER }, '/note/review')).status).toBe(405);
    expect(c.html).toBe(0);
  });

  it('a request with the identity and a Host with two copies is not accepted by the identity: it falls to the key check (401 without a key)', async () => {
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER });
    const r = await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `Host: ${NAME}`, `${IDENTITY}: ${OWNER}`]);
    expect(r.status).toBe(401);
    expect(c.html).toBe(0);
  });

  it('the same two Host copies with the identity and the right key: 403 from the Host rule, never the page', async () => {
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER });
    const r = await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `Host: ${NAME}`, `${IDENTITY}: ${OWNER}`, `Authorization: ${basicOf(h.key)}`]);
    expect([400, 403]).toContain(r.status);
    expect(c.html).toBe(0);
  });
});

describe('UI-5b lockout: an identity-accepted request is judged before the lockout and never counted', () => {
  it('while the lockout from 11 wrong keys is active, the identity still passes, and a keyless request is 429', async () => {
    let now = 1_000_000;
    const { h, c } = await start({ tailnetName: NAME, tailnetOwner: OWNER, clock: () => now });
    for (let i = 0; i < 11; i += 1) await get(h.port, { host: NAME, key: `wrong-${i}` });
    expect((await get(h.port, { host: NAME, key: h.key })).status).toBe(429);
    expect((await signedIn(h.port)).status).toBe(200);
    expect((await get(h.port, { host: NAME })).status).toBe(429);
    expect(c.html).toBe(1);
    now += 61_000;
    expect((await get(h.port, { host: NAME, key: h.key })).status).toBe(200);
  });

  it('identity-accepted requests do not count: 30 of them, then 10 wrong keys are still each 401, and the 11th is 429', async () => {
    let now = 1_000_000;
    const { h } = await start({ tailnetName: NAME, tailnetOwner: OWNER, clock: () => now });
    for (let i = 0; i < 30; i += 1) expect((await signedIn(h.port)).status).toBe(200);
    for (let i = 0; i < 10; i += 1) expect((await get(h.port, { host: NAME, key: `wrong-${i}` })).status, `wrong key ${i}`).toBe(401);
    expect((await get(h.port, { host: NAME, key: 'wrong-11' })).status).toBe(429);
  });

  it('identity-accepted requests that also carry wrong keys do not count either', async () => {
    let now = 1_000_000;
    const { h } = await start({ tailnetName: NAME, tailnetOwner: OWNER, clock: () => now });
    for (let i = 0; i < 30; i += 1) expect((await get(h.port, { host: NAME, key: `wrong-${i}`, identity: OWNER })).status).toBe(200);
    for (let i = 0; i < 10; i += 1) expect((await get(h.port, { host: NAME, key: `wrong-${i}` })).status, `wrong key ${i}`).toBe(401);
    expect((await get(h.port, { host: NAME, key: 'wrong-11' })).status).toBe(429);
  });

  it('a wrong identity with no Authorization header does not count: 30 of them, then 10 wrong keys are each 401', async () => {
    let now = 1_000_000;
    const { h } = await start({ tailnetName: NAME, tailnetOwner: OWNER, clock: () => now });
    for (let i = 0; i < 30; i += 1) expect((await signedIn(h.port, OTHER)).status).toBe(401);
    for (let i = 0; i < 10; i += 1) expect((await get(h.port, { host: NAME, key: `wrong-${i}` })).status, `wrong key ${i}`).toBe(401);
  });

  it('a wrong identity WITH a wrong key counts, as today: the 11th such request is 429', async () => {
    let now = 1_000_000;
    const { h } = await start({ tailnetName: NAME, tailnetOwner: OWNER, clock: () => now });
    for (let i = 0; i < 10; i += 1) expect((await get(h.port, { host: NAME, key: `wrong-${i}`, identity: OTHER })).status).toBe(401);
    expect((await get(h.port, { host: NAME, key: 'wrong-10', identity: OTHER })).status).toBe(429);
  });
});

describe('UI-5b start-up lines and page: the login is never printed in full and never in the page', () => {
  it('maskedOwnerLogin shows the first character, three stars and the domain part', () => {
    expect(maskedOwnerLogin(OWNER)).toBe('d***@example.com');
    expect(maskedOwnerLogin('x@example.com')).toBe('x***@example.com');
  });

  it('with the option: the start-up lines say the sign-in is accepted without a password, that programs on this computer can do the same, and that the printed password still works; the full login is absent', async () => {
    const w = await world();
    const served = await serveUi(ctxFor(w.root, w.inst), { port: '0', 'tailnet-name': NAME, 'tailnet-owner': OWNER });
    if (served.handle === undefined) throw new Error('the page did not start');
    open.push(served.handle);
    const text = served.lines.join('\n');
    expect(text).toContain('Devices signed in to Tailscale as d***@example.com open this read-only page without a password.');
    expect(text).toContain('Any program on this computer can send the same sign-in');
    expect(text).toContain('The printed password still works.');
    expect(text).not.toContain(OWNER);
    expect(text).not.toContain('desk.owner');
    expect(text).toContain(served.handle.key);
  });

  it('without the option: none of the sign-in lines appear', async () => {
    const w = await world();
    const served = await serveUi(ctxFor(w.root, w.inst), { port: '0', 'tailnet-name': NAME });
    if (served.handle === undefined) throw new Error('the page did not start');
    open.push(served.handle);
    expect(served.lines.join('\n')).not.toContain('without a password');
  });

  it('the phone page says how sign-in works, names no login, and the ordinary page never says it', async () => {
    const w = await world();
    const served = await serveUi(ctxFor(w.root, w.inst, fixedClock()), { port: '0', 'tailnet-name': NAME, 'tailnet-owner': OWNER });
    if (served.handle === undefined) throw new Error('the page did not start');
    open.push(served.handle);
    const h = served.handle;
    const page = await raw(h.port, 'GET / HTTP/1.1', [`Host: ${NAME}`, `${IDENTITY}: ${OWNER}`]);
    expect(page.status).toBe(200);
    expect(page.body).toContain('Devices signed in to Tailscale as the owner open it without a password; the printed password also works.');
    expect(page.body).toContain(`Served on this computer only. This copy is read-only and also answers to the name ${NAME}.`);
    expect(page.body).not.toContain(OWNER);
    expect(page.body).not.toContain('desk.owner');
    expect(page.body).not.toContain(h.key);
  });

  it('the ordinary page never carries the sign-in sentence', async () => {
    const w = await world();
    const ordinary = await serveUi(ctxFor(w.root, w.inst, fixedClock()), { port: '0' });
    if (ordinary.handle === undefined) throw new Error('the page did not start');
    open.push(ordinary.handle);
    const page = await raw(ordinary.handle.port, 'GET / HTTP/1.1', [`Host: 127.0.0.1:${ordinary.handle.port}`, `Authorization: ${basicOf(ordinary.handle.key)}`]);
    expect(page.status).toBe(200);
    expect(page.body).not.toContain('Devices signed in to Tailscale');
  });
});
