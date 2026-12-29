/**
 * UI-4 (contract v2): `projectos ui serve --port N --tailnet-name <name>` starts a READ-ONLY instance. It is a separate
 * process on its own port, answers to one Tailscale name as well as 127.0.0.1, takes no note at all, and shows no note form.
 * The ordinary page (no flag) never accepts a tailnet name, and refuses any request that carries a proxy header.
 *
 * The twelve sentences of the v2 contract are tested here through the real option parsing (uiServeOptions, serveUi) and
 * through real HTTP dispatch on a real socket. Raw sockets send the headers a client library would not (a duplicate Host, an
 * absolute-form target, an absent Host). Every name is obviously fake (desk-pc.example-net.ts.net). Ports are ephemeral.
 */
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { HELP } from '../src/cli.js';
import { serveUi, uiServeOptions, UI_DEFAULT_PORT, UI_USAGE } from '../src/commands/ui.js';
import { countHostHeaders, isProxyHeaderName, startUiServer, type UiApp, type UiHandle } from '../src/ui/server.js';
import { cleanupScratch, ctxFor } from './support/uiWorld.js';
import { DESK_FIXTURE, getPage, noteWorld, tokenOf, writableBytes, type NoteWorld } from './support/noteWorld.js';

vi.setConfig({ testTimeout: 60_000 });

const NAME = 'desk-pc.example-net.ts.net';
const WORDS = 'Call the plumber on Monday';
const FORM = 'application/x-www-form-urlencoded';

const open: { close(): Promise<void> }[] = [];
afterEach(async () => {
  for (const h of open.splice(0)) await h.close();
  vi.restoreAllMocks();
});
afterAll(cleanupScratch);

interface Counts {
  html: number;
  review: number;
  send: number;
  refusals: number;
}

/** An app that records every call. The gate is tested without a page, so a call to html, review or send means "reached". */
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

async function start(opts: { tailnetName?: string; clock?: () => number }): Promise<{ h: UiHandle; c: Counts }> {
  const spy = spyApp();
  const h = await startUiServer({
    port: 0,
    app: spy.app,
    ...(opts.tailnetName === undefined ? {} : { tailnetName: opts.tailnetName }),
    ...(opts.clock === undefined ? {} : { clock: opts.clock }),
  });
  open.push(h);
  return { h, c: spy.c };
}

const basicOf = (key: string): string => `Basic ${Buffer.from(`owner:${key}`, 'utf8').toString('base64')}`;

interface Raw {
  readonly status: number;
  /** The lower-cased names of the response headers. */
  readonly headerNames: readonly string[];
  readonly body: string;
}

/** One raw HTTP/1.1 exchange over a real socket. The lines are sent exactly as given (no client library adds a Host). */
function raw(port: number, startLine: string, headers: readonly string[], body = ''): Promise<Raw> {
  return new Promise((resolve) => {
    const lines = [startLine, ...headers];
    if (body !== '') lines.push(`Content-Length: ${Buffer.byteLength(body)}`);
    lines.push('Connection: close');
    const sock = connect({ host: '127.0.0.1', port }, () => sock.write(`${lines.join('\r\n')}\r\n\r\n${body}`));
    const chunks: Buffer[] = [];
    sock.on('data', (c: Buffer) => chunks.push(c));
    sock.on('error', () => undefined);
    sock.on('close', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const split = text.indexOf('\r\n\r\n');
      const head = split < 0 ? text : text.slice(0, split);
      const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(head)?.[1] ?? 0);
      const headerNames = head.split('\r\n').slice(1).map((l) => (l.split(':')[0] ?? '').toLowerCase());
      resolve({ status, headerNames, body: split < 0 ? '' : text.slice(split + 4) });
    });
  });
}

/** The Host line (or none), the key line (or none), then the extra headers. */
function headersFor(key: string | null, host: string | null, extra: readonly string[] = []): string[] {
  return [...(host === null ? [] : [`Host: ${host}`]), ...(key === null ? [] : [`Authorization: ${basicOf(key)}`]), ...extra];
}

/** An absent Host is sent as HTTP/1.0: Node refuses an HTTP/1.1 request with no Host before any gate runs (a parser 400). */
const get = (port: number, key: string | null, host: string | null, extra: readonly string[] = [], path = '/'): Promise<Raw> =>
  raw(port, `GET ${path} HTTP/1.${host === null ? 0 : 1}`, headersFor(key, host, extra));

const postForm = (port: number, key: string | null, host: string | null, path: string, fields: Record<string, string>, extra: readonly string[] = []): Promise<Raw> =>
  raw(port, `POST ${path} HTTP/1.1`, [...headersFor(key, host, extra), `Content-Type: ${FORM}`], new URLSearchParams(fields).toString());

/** True when no connection to a non-loopback IPv4 address of this machine reaches the port. */
async function nonLoopbackRefused(port: number): Promise<boolean> {
  const addresses = Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((i) => i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
  for (const address of addresses) {
    const result = await new Promise<string>((resolve) => {
      const sock = connect({ host: address, port });
      sock.once('connect', () => {
        sock.destroy();
        resolve('connected');
      });
      sock.once('error', (e: NodeJS.ErrnoException) => resolve(e.code ?? 'error'));
    });
    if (result === 'connected') return false;
  }
  return true;
}

async function world(tailnetName?: string): Promise<NoteWorld> {
  const w = await noteWorld(DESK_FIXTURE, {}, tailnetName);
  open.push(w);
  return w;
}

describe('sentence 1: the ordinary instance refuses the tailnet name as Host (403)', () => {
  it('right key, Host desk-pc.example-net.ts.net, no tailnet name: 403, the page is not built', async () => {
    const { h, c } = await start({});
    expect((await get(h.port, h.key, NAME)).status).toBe(403);
    expect((await get(h.port, h.key, `${NAME}:443`)).status).toBe(403);
    expect(c.html).toBe(0);
    expect((await get(h.port, h.key, `127.0.0.1:${h.port}`)).status).toBe(200);
  });

  it('the ordinary command never takes a tailnet name: with no flag the parsed options carry none', () => {
    expect(uiServeOptions({ port: '0' })).toEqual({ ok: true, port: 0, status: [] });
  });
});

describe('sentence 2: the read-only instance answers to <name> and <name>:443 with the page, and no note form', () => {
  it('through serveUi with --port and --tailnet-name: Host <name> and <name>:443 get 200, with the read-only text and no form', async () => {
    const w = await world();
    const served = await serveUi(ctxFor(w.root, w.inst), { port: '0', 'tailnet-name': NAME });
    expect(served.code).toBe(0);
    const h = served.handle as UiHandle;
    open.push(h);
    const byName = await get(h.port, h.key, NAME);
    expect(byName.status).toBe(200);
    expect(byName.body).toContain('Pay the supplier invoice');
    expect(byName.body).toContain('To read this page from your phone, first set up Tailscale Serve. To add a note, use the ordinary page on your computer.');
    expect(byName.body).toContain('Read-only. Notes cannot be sent from this copy.');
    expect(byName.body).not.toContain('Read-only, except the note box.');
    expect(byName.body).not.toContain('action="/note/review"');
    expect(byName.body).toContain(`Served on this computer only. This copy is read-only and also answers to the name ${NAME}.`);
    expect((await get(h.port, h.key, `${NAME}:443`)).status).toBe(200);
    expect((await get(h.port, h.key, `127.0.0.1:${h.port}`)).status).toBe(200);
  });

  it('the ordinary page still contains its original three strings, and never the read-only text', async () => {
    const w = await world();
    const page = (await getPage(w)).body;
    expect(page).toContain('Read-only, except the note box.');
    expect(page).toContain('action="/note/review"');
    expect(page).toContain('Only this computer can open this page.');
    expect(page).not.toContain('To read this page from your phone');
    expect(page).not.toContain('Notes cannot be sent from this copy');
  });
});

describe('sentence 3: the read-only instance refuses every other Host (403), before any page is built', () => {
  it.each([
    ['127.0.0.1 on a wrong port', (p: number) => `127.0.0.1:${p + 1}`],
    ['127.0.0.1 without a port', () => '127.0.0.1'],
    ['localhost with the port', (p: number) => `localhost:${p}`],
    ['an IP literal with the port', (p: number) => `100.64.0.1:${p}`],
    ['another .ts.net name', () => 'other-pc.example-net.ts.net'],
    ['the name with a trailing dot', () => `${NAME}.`],
    ['the name in upper case', () => NAME.toUpperCase()],
    ['the name on port 80', () => `${NAME}:80`],
    ['the name on the page port', (p: number) => `${NAME}:${p}`],
    ['the name on port 0443', () => `${NAME}:0443`],
    ['the name with an empty port', () => `${NAME}:`],
    ['a name ending in the tailnet name', () => `evil.${NAME}`],
    ['the tailnet name with a foreign suffix', () => `${NAME}.evil.com`],
  ])('%s: 403, no page built', async (_label, hostOf) => {
    const { h, c } = await start({ tailnetName: NAME });
    expect((await get(h.port, h.key, hostOf(h.port))).status).toBe(403);
    expect(c.html).toBe(0);
  });

  it('a right X-Forwarded-Host with a wrong Host is 403: the forwarded header allows nothing', async () => {
    const { h, c } = await start({ tailnetName: NAME });
    expect((await get(h.port, h.key, 'evil.example.com', [`X-Forwarded-Host: ${NAME}`])).status).toBe(403);
    expect(c.html).toBe(0);
  });

  it('an absent Host is 403', async () => {
    const { h, c } = await start({ tailnetName: NAME });
    expect((await get(h.port, h.key, null)).status).toBe(403);
    expect(c.html).toBe(0);
  });

  it('the exactly-one-Host rule is counted from the raw header list, case-insensitively (no parser involved)', () => {
    expect(countHostHeaders([])).toBe(0);
    expect(countHostHeaders(['Content-Type', 'x'])).toBe(0);
    expect(countHostHeaders(['Host', 'a'])).toBe(1);
    expect(countHostHeaders(['HOST', 'a', 'X-A', 'b'])).toBe(1);
    expect(countHostHeaders(['host', 'a', 'HOST', 'b'])).toBe(2);
    expect(countHostHeaders(['hOsT', 'a', 'X-A', 'b', 'Host', 'c'])).toBe(2);
  });

  it('the proxy-header names: every x-forwarded-*, forwarded, via, and every tailscale-*; nothing else', () => {
    for (const name of ['X-Forwarded-For', 'x-forwarded-host', 'X-Forwarded-Proto', 'x-forwarded-port', 'Forwarded', 'Via', 'Tailscale-User-Login', 'tailscale-anything']) {
      expect(isProxyHeaderName(name), name).toBe(true);
    }
    for (const name of ['X-Forwarded', 'Forwarded-Host-Foo', 'Viaduct', 'Host', 'Content-Type', 'X-Tailscale-Nope']) {
      expect(isProxyHeaderName(name), name).toBe(false);
    }
  });

  it('two Host headers, in either order, are never the page (a parser 400 or a 403)', async () => {
    const { h, c } = await start({ tailnetName: NAME });
    const loop = `127.0.0.1:${h.port}`;
    for (const order of [[NAME, loop], [loop, NAME]]) {
      const r = await raw(h.port, 'GET / HTTP/1.1', [`Host: ${order[0]}`, `Host: ${order[1]}`, `Authorization: ${basicOf(h.key)}`]);
      expect([400, 403], JSON.stringify(order)).toContain(r.status);
      expect(r.body).not.toContain('spy page');
    }
    expect(c.html).toBe(0);
  });

  it('the same two-Host check on the ordinary instance: never the page', async () => {
    const { h, c } = await start({});
    const loop = `127.0.0.1:${h.port}`;
    for (const order of [[loop, loop], [loop, NAME]]) {
      const r = await raw(h.port, 'GET / HTTP/1.1', [`Host: ${order[0]}`, `Host: ${order[1]}`, `Authorization: ${basicOf(h.key)}`]);
      expect([400, 403], JSON.stringify(order)).toContain(r.status);
    }
    expect(c.html).toBe(0);
  });
});

describe('sentence 4: no lockout: a missing or wrong key is 401 for any Host; lockout active: every request is 429', () => {
  it('no key, or a wrong key, is 401 whatever the Host, on both instances (the key is checked before the Host)', async () => {
    for (const tailnetName of [undefined, NAME]) {
      const { h } = await start(tailnetName === undefined ? {} : { tailnetName });
      for (const host of [NAME, `127.0.0.1:${h.port}`, 'evil.example', null]) {
        expect((await get(h.port, null, host)).status, `no key, host ${host}, name ${tailnetName}`).toBe(401);
        expect((await get(h.port, 'not-the-key', host)).status, `wrong key, host ${host}, name ${tailnetName}`).toBe(401);
      }
    }
  });

  it('after 11 wrong keys every request, even the right key on the right Host, is 429; after 60 s the right key gets the page', async () => {
    let now = 1_000_000;
    const { h, c } = await start({ tailnetName: NAME, clock: () => now });
    for (let i = 0; i < 11; i += 1) await get(h.port, 'wrong', NAME);
    expect((await get(h.port, h.key, NAME)).status).toBe(429);
    expect((await get(h.port, null, NAME)).status).toBe(429);
    expect(c.html).toBe(0);
    now += 61_000;
    expect((await get(h.port, h.key, NAME)).status).toBe(200);
  });
});

describe('sentence 5: the read-only instance refuses every note POST before the note flow, whatever the headers', () => {
  it('right key, an accepted Host, Origin http://127.0.0.1:<port>, no Sec-Fetch-Site, valid content: 403; no review, no send', async () => {
    const { h, c } = await start({ tailnetName: NAME });
    const origin = `Origin: http://127.0.0.1:${h.port}`;
    for (const host of [NAME, `127.0.0.1:${h.port}`]) {
      const review = await postForm(h.port, h.key, host, '/note/review', { words: WORDS }, [origin]);
      expect(review.status, `review via ${host}`).toBe(403);
      expect(tokenOf(review.body), `no token in the refused review via ${host}`).toBeNull();
      expect((await postForm(h.port, h.key, host, '/note/send', { token: 'x'.repeat(43) }, [origin])).status, `send via ${host}`).toBe(403);
    }
    expect(c.review).toBe(0);
    expect(c.send).toBe(0);
  });

  it('the same with Origin https://<name>: 403; no review, no send', async () => {
    const { h, c } = await start({ tailnetName: NAME });
    const origin = `Origin: https://${NAME}`;
    expect((await postForm(h.port, h.key, NAME, '/note/review', { words: WORDS }, [origin])).status).toBe(403);
    expect((await postForm(h.port, h.key, NAME, '/note/send', { token: 'x'.repeat(43) }, [origin])).status).toBe(403);
    expect(c.review).toBe(0);
    expect(c.send).toBe(0);
  });

  it('on a real checkout: a read-only instance keeps no token and writes no note file', async () => {
    const w = await world(NAME);
    const before = writableBytes(w);
    const origin = `Origin: http://127.0.0.1:${w.port}`;
    expect((await postForm(w.port, w.key, NAME, '/note/review', { words: WORDS }, [origin])).status).toBe(403);
    expect((await postForm(w.port, w.key, `127.0.0.1:${w.port}`, '/note/review', { words: WORDS }, [origin])).status).toBe(403);
    expect((await postForm(w.port, w.key, NAME, '/note/send', { token: 'x'.repeat(43) }, [origin])).status).toBe(403);
    expect(writableBytes(w)).toBe(before);
    expect(existsSync(w.notesDir)).toBe(false);
  });
});

describe('sentence 6: the flag refuses every bad name, and the flag without --port', () => {
  const withPort = (value: string | boolean) => uiServeOptions({ port: '0', 'tailnet-name': value });

  it.each([
    '*',
    '0.0.0.0',
    'localhost',
    '100.64.0.1',
    `${NAME}:443`,
    `${NAME}/x`,
    'a.b.example.com',
    'a.ts.net',
    'a.b.c.ts.net',
    'A.example-net.ts.net',
    '-a.example-net.ts.net',
    'a-.example-net.ts.net',
    `${'a'.repeat(64)}.example-net.ts.net`,
    `${NAME}.`,
    'a_b.example-net.ts.net',
    'a.-b.ts.net',
    'a.b-.ts.net',
    'a.B.ts.net',
    `a.${'b'.repeat(64)}.ts.net`,
    'a.b_c.ts.net',
  ])('refuses the name %j', (value) => {
    const r = withPort(value);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.lines[0]).toMatch(/^REFUSED: --tailnet-name /);
  });

  it('refuses an empty value and a flag with no value, by name', () => {
    for (const value of ['', true]) {
      const r = withPort(value);
      expect(r.ok, JSON.stringify(value)).toBe(false);
      if (!r.ok) expect(r.lines[0]).toMatch(/^REFUSED: --tailnet-name /);
    }
  });

  it('refuses the flag without --port, naming --port', () => {
    const r = uiServeOptions({ 'tailnet-name': NAME });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.lines[0]).toMatch(/^REFUSED: --tailnet-name needs --port/);
  });

  it('accepts a name of two labels, each up to 63 characters', () => {
    expect(withPort(NAME)).toEqual({ ok: true, port: 0, status: [], tailnetName: NAME });
    const longest = `a${'b'.repeat(61)}c`;
    expect(longest.length).toBe(63);
    expect(withPort(`${longest}.example-net.ts.net`).ok).toBe(true);
  });

  it('serveUi refuses a bad name before any socket opens, and startUiServer checks the name again', async () => {
    const w = await world();
    const served = await serveUi(ctxFor(w.root, w.inst), { port: '0', 'tailnet-name': '*' });
    expect(served.code).toBe(1);
    expect(served.handle).toBeUndefined();
    await expect(startUiServer({ port: 0, app: spyApp().app, tailnetName: 'localhost' })).rejects.toThrow(/--tailnet-name/);
    await expect(startUiServer({ port: 0, app: spyApp().app, tailnetName: `${'a'.repeat(64)}.example-net.ts.net` })).rejects.toThrow(/--tailnet-name/);
  });

  it('the default port is still 4317 and a plain start has no name', () => {
    expect(uiServeOptions({})).toEqual({ ok: true, port: UI_DEFAULT_PORT, status: [] });
  });
});

describe('sentence 7: --host and --bind are refused, with and without the flag', () => {
  it('refused alone, and refused with --tailnet-name and --port, each named', () => {
    for (const extra of ['host', 'bind']) {
      const alone = uiServeOptions({ [extra]: '0.0.0.0' });
      expect(alone.ok, extra).toBe(false);
      if (!alone.ok) expect(alone.lines[0]).toMatch(new RegExp(`^REFUSED: --${extra} is not offered`));
      const withFlag = uiServeOptions({ [extra]: '0.0.0.0', 'tailnet-name': NAME, port: '0' });
      expect(withFlag.ok, `${extra} with the flag`).toBe(false);
      if (!withFlag.ok) expect(withFlag.lines[0]).toMatch(new RegExp(`^REFUSED: --${extra} is not offered`));
    }
  });

  it('startUiServer refuses any host other than 127.0.0.1, with a tailnet name too', async () => {
    await expect(startUiServer({ port: 0, host: '0.0.0.0', app: spyApp().app, tailnetName: NAME })).rejects.toThrow(/127\.0\.0\.1 only/);
  });
});

describe('sentence 8: both instances are bound to 127.0.0.1 only (read from the socket)', () => {
  it('the ordinary and the read-only instance each refuse connections on every non-loopback address', async () => {
    const ordinary = await start({});
    const readOnly = await start({ tailnetName: NAME });
    expect(ordinary.h.host).toBe('127.0.0.1');
    expect(readOnly.h.host).toBe('127.0.0.1');
    expect(ordinary.h.url).toBe(`http://127.0.0.1:${ordinary.h.port}/`);
    expect(readOnly.h.url).toBe(`http://127.0.0.1:${readOnly.h.port}/`);
    // A machine with no non-loopback IPv4 address proves nothing here; the check then passes trivially.
    expect(await nonLoopbackRefused(ordinary.h.port)).toBe(true);
    expect(await nonLoopbackRefused(readOnly.h.port)).toBe(true);
  });
});

describe('sentence 9: no response carries Access-Control-Allow-Origin, on either instance', () => {
  it('the answers of both instances (page, key refusal, Host refusal, proxy refusal, 404, 405, note refusal) have no CORS header', async () => {
    const ordinary = await start({});
    const readOnly = await start({ tailnetName: NAME });
    const evil = ['Origin: https://evil.example'];
    const loop = `127.0.0.1:${ordinary.h.port}`;
    const answers: Raw[] = [
      await get(ordinary.h.port, ordinary.h.key, loop, evil),
      await get(ordinary.h.port, null, loop, evil),
      await get(ordinary.h.port, ordinary.h.key, NAME, evil),
      await get(ordinary.h.port, ordinary.h.key, loop, ['X-Forwarded-For: 192.0.2.1', ...evil]),
      await get(ordinary.h.port, ordinary.h.key, loop, evil, '/nope'),
      await raw(ordinary.h.port, 'PUT / HTTP/1.1', headersFor(ordinary.h.key, loop, evil)),
      await get(readOnly.h.port, readOnly.h.key, NAME, evil),
      await get(readOnly.h.port, readOnly.h.key, 'evil.example', evil),
      await postForm(readOnly.h.port, readOnly.h.key, NAME, '/note/review', { words: 'x' }, evil),
    ];
    for (const r of answers) {
      expect(r.headerNames.filter((n) => n.startsWith('access-control-'))).toEqual([]);
    }
  });
});

describe('sentence 10: application refusals (401, 403, 404, 405, 429) are counted, each exactly once', () => {
  it('on both instances: 401, 403, 404, 405 and, after 11 wrong keys, 429 are each counted once; a 200 is not', async () => {
    for (const tailnetName of [undefined, NAME]) {
      let now = 1_000_000;
      const { h, c } = await start(tailnetName === undefined ? { clock: () => now } : { tailnetName, clock: () => now });
      const loop = `127.0.0.1:${h.port}`;
      const statuses: number[] = [];
      const record = async (p: Promise<Raw>): Promise<number> => {
        const { status } = await p;
        statuses.push(status);
        return status;
      };
      expect(await record(get(h.port, h.key, loop)), `200 on ${tailnetName}`).toBe(200);
      expect(c.refusals).toBe(0);
      expect(await record(get(h.port, null, loop)), 'no key').toBe(401);
      expect(await record(get(h.port, h.key, 'evil.example')), 'foreign Host').toBe(403);
      expect(await record(get(h.port, h.key, loop, [], '/nope')), 'unknown path').toBe(404);
      expect(await record(raw(h.port, 'PUT / HTTP/1.1', headersFor(h.key, loop))), 'PUT').toBe(405);
      for (let i = 0; i < 11; i += 1) await record(get(h.port, 'wrong', loop));
      expect(await record(get(h.port, h.key, loop)), 'locked, right key').toBe(429);
      const refusedSeen = statuses.filter((st) => [401, 403, 404, 405, 429].includes(st));
      expect(refusedSeen, `statuses seen on ${tailnetName}`).toEqual(expect.arrayContaining([401, 403, 404, 405, 429]));
      expect(c.refusals, `refusals on ${tailnetName}`).toBe(refusedSeen.length);
      now += 61_000;
    }
  });
});

describe('sentence 11: the ordinary instance refuses any proxy header with 403, for GET and for POST; a POST writes nothing', () => {
  const proxyHeaders = [
    'X-Forwarded-For: 192.0.2.1',
    `X-Forwarded-Host: ${NAME}`,
    'X-Forwarded-Proto: https',
    'Forwarded: for=192.0.2.1;host=example.invalid',
    'Via: 1.1 proxy.example',
    'Tailscale-User-Login: someone',
    'TAILSCALE-USER-NAME: someone',
    'tailscale-anything: 1',
  ];

  it.each(proxyHeaders)('%s with Host 127.0.0.1 and the right key: GET 403 and the page is not built', async (header) => {
    const { h, c } = await start({});
    expect((await get(h.port, h.key, `127.0.0.1:${h.port}`, [header])).status).toBe(403);
    expect(c.html).toBe(0);
  });

  it('a REAL review token, sent with each prohibited header category, is 403 and writes nothing; the same token sent locally still works', async () => {
    const w = await world();
    const loop = `127.0.0.1:${w.port}`;
    const origin = `Origin: http://127.0.0.1:${w.port}`;
    // The token comes from an ordinary local review, with no proxy header.
    const reviewed = await postForm(w.port, w.key, loop, '/note/review', { words: WORDS }, [origin]);
    expect(reviewed.status).toBe(200);
    const token = tokenOf(reviewed.body);
    expect(token).not.toBeNull();
    const before = writableBytes(w);
    const categories = [
      'X-Forwarded-For: 192.0.2.1',
      `X-Forwarded-Host: ${NAME}`,
      'X-Forwarded-Proto: https',
      'Forwarded: for=192.0.2.1;host=example.invalid',
      'Via: 1.1 proxy.example',
      'Tailscale-User-Login: someone',
      'X-Forwarded-Port: 443',
    ];
    for (const header of categories) {
      const r = await postForm(w.port, w.key, loop, '/note/send', { token: token ?? '' }, [origin, header]);
      expect(r.status, header).toBe(403);
      expect(writableBytes(w), `bytes after ${header}`).toBe(before);
    }
    // The refused requests did not consume the token: the same token, sent locally with no header, is saved.
    const sent = await postForm(w.port, w.key, loop, '/note/send', { token: token ?? '' }, [origin]);
    expect(sent.status).toBe(303);
    expect(writableBytes(w)).not.toBe(before);
    expect(existsSync(w.notesDir)).toBe(true);
  });
});

describe('defence in depth (R8): the read-only page refuses review and send when called directly', () => {
  it('the app methods, called directly in read-only mode, return 403: nothing kept, nothing written', async () => {
    const w = await world(NAME);
    const before = writableBytes(w);
    expect(await w.page.review(WORDS)).toEqual({ status: 403 });
    expect(await w.page.send('x'.repeat(43))).toEqual({ status: 403 });
    expect(writableBytes(w)).toBe(before);
    expect(existsSync(w.notesDir)).toBe(false);
  });

  it('the same methods on the ordinary page do review (a token is shown), so the refusal is the read-only mode', async () => {
    const w = await world();
    const reviewed = await w.page.review(WORDS);
    expect(reviewed.status).toBe(200);
    expect(tokenOf(reviewed.html ?? '')).not.toBeNull();
  });
});

describe('start-up and help wording (R9)', () => {
  it('the read-only start-up lines say what is true, and drop the old phone line', async () => {
    const w = await world();
    const served = await serveUi(ctxFor(w.root, w.inst), { port: '0', 'tailnet-name': NAME });
    if (served.handle !== undefined) open.push(served.handle);
    const text = served.lines.join('\n');
    expect(text).toContain('Notes cannot be sent from it.');
    expect(text).toContain("A forwarding rule pointed at the ordinary page's port would expose the writable page. Point it at this port only.");
    expect(text).toContain('It does not start, set up or check Tailscale.');
    expect(text).not.toContain('You can read this page from your phone');
  });

  it('HELP and UI_USAGE both list --tailnet-name', () => {
    expect(HELP.some((line) => line.includes('--tailnet-name <name> --port N'))).toBe(true);
    expect(UI_USAGE.some((line) => line.includes('--tailnet-name'))).toBe(true);
  });
});

describe('sentence 12: an absolute-form request target with a valid Host does not return the page', () => {
  it('on both instances, GET http://<host>/ is not the page', async () => {
    const ordinary = await start({});
    const readOnly = await start({ tailnetName: NAME });
    const cases: [number, string, string][] = [
      [ordinary.h.port, ordinary.h.key, `127.0.0.1:${ordinary.h.port}`],
      [readOnly.h.port, readOnly.h.key, NAME],
    ];
    for (const [port, key, host] of cases) {
      const r = await raw(port, `GET http://${host}/ HTTP/1.1`, headersFor(key, host));
      expect(r.status, host).not.toBe(200);
      expect(r.body).not.toContain('spy page');
    }
    expect(ordinary.c.html).toBe(0);
    expect(readOnly.c.html).toBe(0);
  });
});
