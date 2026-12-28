/**
 * `projectos ui serve`: the HTTP layer and the page, over a real server on 127.0.0.1 (port 0), against a real checkout
 * holding genuine inbox records and a real installation registry confirmed by an owner receipt. Covers invariants 1
 * (zero writes), 3 (loopback, Host check, no CORS), 8 (exact headers), 9 (stop visibility, live), 11 (bounded git work),
 * the method and path rules, HEAD without a body, and the refusal of every option that would reach the page from elsewhere.
 */
import { createHash } from 'node:crypto';
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { request as httpRequest, Server } from 'node:http';
import { connect } from 'node:net';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { engagePlatformStop } from '../src/loop/platformStop.js';
import { nodeSystem, type System } from '../src/system.js';
import { serveUi, uiServeOptions, UI_DEFAULT_PORT } from '../src/commands/ui.js';
import { createPage } from '../src/ui/page.js';
import { startUiServer, UI_SECURITY_HEADERS, type UiApp, type UiHandle } from '../src/ui/server.js';
import {
  canonicalPath,
  cleanupScratch,
  commitInbox,
  confirmInstallation,
  ctxFor,
  fixedClock,
  makeInstallation,
  makeProjectCheckout,
  NOW,
  PROJECT,
  seedCard,
  STANDARD_CARDS,
  TENANT,
  type Installation,
} from './support/uiWorld.js';

// The real git and the real file system run here: allow for a shared, loaded machine (the repo's own real-process tests use 60 s too).
vi.setConfig({ testTimeout: 60_000 });

const WRITERS = ['writeText', 'createExclusive', 'renameFile', 'removeFile', 'appendText', 'syncFile'] as const;

interface Spy {
  readonly sys: System;
  readonly writes: string[];
  readonly gitRuns: string[][];
}

/** The real system, with every write and every git run recorded. Nothing is stubbed: the reads are real. */
function spying(): Spy {
  const writes: string[] = [];
  const gitRuns: string[][] = [];
  const sys = { ...nodeSystem } as System & Record<string, unknown>;
  for (const name of WRITERS) {
    const real = (nodeSystem as unknown as Record<string, (...a: unknown[]) => unknown>)[name];
    if (typeof real === 'function') {
      (sys as Record<string, unknown>)[name] = (...args: unknown[]) => {
        writes.push(`${name} ${String(args[0])}`);
        return real.apply(nodeSystem, args);
      };
    }
  }
  sys.exec = (cmd, args, options) => {
    if (cmd === 'git') gitRuns.push([...args]);
    return nodeSystem.exec(cmd, args, options);
  };
  return { sys, writes, gitRuns };
}

interface Reply {
  readonly status: number;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body: string;
}

/** The key of each test server, by port: a request carries it unless a test says otherwise (UI-2a N1). */
const KEYS = new Map<number, string>();
const basicOf = (key: string): string => `Basic ${Buffer.from(`owner:${key}`, 'utf8').toString('base64')}`;

function send(port: number, method: string, path: string, host?: string, extra: Record<string, string> = {}, withKey = true): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const key = KEYS.get(port);
    const headers: Record<string, string> = { ...(host === undefined ? {} : { Host: host }), ...extra };
    if (withKey && key !== undefined) headers['Authorization'] = basicOf(key);
    const req = httpRequest({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

/** A request with NO Host header at all, written to the socket (a client library would add one). */
function rawNoHost(port: number): Promise<{ status: number }> {
  return new Promise((resolve, reject) => {
    const auth = KEYS.has(port) ? `Authorization: ${basicOf(KEYS.get(port) as string)}\r\n` : '';
    const sock = connect({ host: '127.0.0.1', port }, () => sock.write(`GET / HTTP/1.0\r\n${auth}\r\n`));
    let data = '';
    sock.on('data', (c: Buffer) => (data += c.toString('utf8')));
    sock.on('end', () => resolve({ status: Number(/^HTTP\/1\.[01] (\d{3})/.exec(data)?.[1] ?? 0) }));
    sock.on('error', reject);
  });
}

/** Every file and folder under a directory, with its size and modification time: a before-and-after fingerprint. */
function tree(dir: string): string {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      const st = statSync(p);
      out.push(`${p} ${st.isDirectory() ? 'd' : st.size} ${st.mtimeMs}`);
      if (st.isDirectory()) walk(p);
    }
  };
  walk(dir);
  return createHash('sha256').update(out.join('\n')).digest('hex');
}

interface Fixture {
  readonly root: string;
  readonly inst: Installation;
}

/** A governed checkout with the standard cards, a current-state file, and an installation confirmed by an owner receipt. */
function governed(): Fixture {
  const root = makeProjectCheckout(PROJECT, { currentStatePath: '.projectops/current-state.json' });
  writeFileSync(join(root, '.projectops', 'current-state.json'), `${JSON.stringify({ projectId: PROJECT, currentStatus: 'IN EXECUTION', activePhase: 'p1', lastUpdated: NOW }, null, 2)}\n`);
  for (const spec of STANDARD_CARDS) seedCard(root, spec);
  commitInbox(root);
  const inst = makeInstallation([{ projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) }]);
  confirmInstallation(inst);
  return { root, inst };
}

const open: UiHandle[] = [];

/** An app that answers nothing useful: for the tests that only exercise the HTTP layer. */
export function stubApp(): UiApp {
  return {
    html: async () => '',
    review: async () => ({ status: 200, html: '' }),
    send: async () => ({ status: 403 }),
    refuse: () => undefined,
  };
}

/** The page as the real composer builds it, on a real server. `refreshMs` 0 gathers on every request. */
async function serve(fx: Fixture, sys: System, refreshMs = 0): Promise<UiHandle> {
  const page = createPage({ sys, root: fx.root, source: { installRoot: fx.inst.root, stateDir: fx.inst.stateDir }, refreshMs });
  const h = await startUiServer({ port: 0, app: page });
  KEYS.set(h.port, h.key);
  open.push(h);
  return h;
}

afterEach(async () => {
  for (const h of open.splice(0)) await h.close();
  vi.restoreAllMocks();
});

afterAll(cleanupScratch);

describe('routes, methods and the Host check (invariants 1, 3, 8)', () => {
  it('serves the page on GET / with the exact security headers, and no CORS header', async () => {
    const fx = governed();
    const h = await serve(fx, fixedClock());
    const r = await send(h.port, 'GET', '/', `127.0.0.1:${h.port}`);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(r.headers['content-security-policy']).toBe("default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-frame-options']).toBe('DENY');
    // The page carries a form, so the browser sends a real Origin on its POST (UI-2a N3).
    expect(r.headers['referrer-policy']).toBe('same-origin');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(Object.keys(r.headers).filter((k) => k.startsWith('access-control-'))).toEqual([]);
    expect(UI_SECURITY_HEADERS['Cache-Control']).toBe('no-store');
    expect(r.body).toContain('Pay the supplier invoice');
  });

  it('answers HEAD with the same headers and NO body', async () => {
    const fx = governed();
    const h = await serve(fx, fixedClock());
    const r = await send(h.port, 'HEAD', '/', `127.0.0.1:${h.port}`);
    expect(r.status).toBe(200);
    expect(r.headers['content-security-policy']).toBe(UI_SECURITY_HEADERS['Content-Security-Policy']);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body).toBe('');
  });

  it('ignores request input: a query string cannot choose a tenant, project or path', async () => {
    const fx = governed();
    const h = await serve(fx, fixedClock());
    const plain = await send(h.port, 'GET', '/', `127.0.0.1:${h.port}`);
    const withQuery = await send(h.port, 'GET', '/?tenant=other&project=other&path=/etc', `127.0.0.1:${h.port}`);
    expect(withQuery.status).toBe(200);
    expect(withQuery.body).toBe(plain.body);
    expect((await send(h.port, 'GET', '/other', `127.0.0.1:${h.port}`)).status).toBe(404);
  });

  it('refuses every method the page does not take with 405 and says which are allowed (POST only on the note paths)', async () => {
    const fx = governed();
    const h = await serve(fx, fixedClock());
    const post = await send(h.port, 'POST', '/', `127.0.0.1:${h.port}`);
    expect(post.status).toBe(405);
    expect(post.headers['allow']).toBe('GET, HEAD');
    for (const method of ['PUT', 'DELETE', 'PATCH', 'OPTIONS']) {
      const r = await send(h.port, method, '/', `127.0.0.1:${h.port}`);
      expect(r.status, method).toBe(405);
      expect(r.headers['allow']).toBe('GET, HEAD, POST');
    }
    // A GET to a note path is refused and spends nothing (N5).
    const get = await send(h.port, 'GET', '/note/send', `127.0.0.1:${h.port}`);
    expect(get.status).toBe(405);
    expect(get.headers['allow']).toBe('POST');
  });

  it('refuses a foreign Host header and a request with no Host at all (DNS rebinding), and refuses localhost too (UI-2a N2)', async () => {
    const fx = governed();
    const h = await serve(fx, fixedClock());
    expect((await send(h.port, 'GET', '/', `evil.example:${h.port}`)).status).toBe(403);
    expect((await send(h.port, 'GET', '/', `127.0.0.1:${h.port + 1}`)).status).toBe(403);
    expect((await rawNoHost(h.port)).status).toBe(403);
    // The same request with no key is refused by the key check first (N1), before the Host check is reached.
    KEYS.delete(h.port);
    expect((await rawNoHost(h.port)).status).toBe(401);
    KEYS.set(h.port, h.key);
    // One host, one origin: `localhost` is not accepted, for reads as well.
    expect((await send(h.port, 'GET', '/', `localhost:${h.port}`)).status).toBe(403);
    expect((await send(h.port, 'GET', '/', `127.0.0.1:${h.port}`)).status).toBe(200);
  });

  it('answers 503 and never throws when the socket has no address', async () => {
    const fx = governed();
    const h = await serve(fx, fixedClock());
    vi.spyOn(Server.prototype, 'address').mockReturnValue(null);
    const r = await send(h.port, 'GET', '/', `127.0.0.1:${h.port}`);
    expect(r.status).toBe(503);
    expect(r.body).toBe('Unavailable');
  });

  it('stops listening when closed', async () => {
    const fx = governed();
    const h = await serve(fx, fixedClock());
    await h.close();
    await expect(send(h.port, 'GET', '/', `127.0.0.1:${h.port}`)).rejects.toThrow();
  });
});

describe('the page reads its own checkout only, at the injected clock (invariant 1)', () => {
  it('shows the checkout cards, with NOW from the injected clock, and writes nothing', async () => {
    const fx = governed();
    const spy = spying();
    const before = tree(fx.root);
    const h = await serve(fx, fixedClock(spy.sys));
    const r = await send(h.port, 'GET', '/', `127.0.0.1:${h.port}`);
    expect(r.body).toContain('Pay the supplier invoice');
    expect(r.body).toContain(NOW);
    expect(spy.writes).toEqual([]);
    expect(tree(fx.root)).toBe(before);
  });

  it('the composer serves the identical page for repeated loads in one window (one gather, no new state)', async () => {
    const fx = governed();
    const spy = spying();
    const h = await serve(fx, fixedClock(spy.sys), 60_000);
    await send(h.port, 'GET', '/', `127.0.0.1:${h.port}`);
    const afterFirst = spy.gitRuns.length;
    await send(h.port, 'GET', '/', `127.0.0.1:${h.port}`);
    await send(h.port, 'GET', '/', `127.0.0.1:${h.port}`);
    expect(spy.gitRuns.length).toBe(afterFirst);
  });
});

describe('platform stop (invariant 9, item F)', () => {
  it('a stop engaged BEFORE startup shows the banner on the first page', async () => {
    const fx = governed();
    const engaged = engagePlatformStop(nodeSystem, fx.inst.stateDir, { reason: 'before start', engagedBy: 'tester' }, () => 'STOP-20261227T100000Z-0123456789ab');
    expect(engaged.kind).not.toBe('FAILED');
    const h = await serve(fx, fixedClock(), 60_000);
    const r = await send(h.port, 'GET', '/', `127.0.0.1:${h.port}`);
    expect(r.body).toContain("The owner's emergency stop is engaged.");
  });

  it('a stop engaged WHILE RUNNING shows on the very next request, even with the data window on', async () => {
    const fx = governed();
    const h = await serve(fx, fixedClock(), 60_000);
    const first = await send(h.port, 'GET', '/', `127.0.0.1:${h.port}`);
    expect(first.body).not.toContain('EMERGENCY STOP');
    engagePlatformStop(nodeSystem, fx.inst.stateDir, { reason: 'while running', engagedBy: 'tester' }, () => 'STOP-20261227T100000Z-0123456789ab');
    const second = await send(h.port, 'GET', '/', `127.0.0.1:${h.port}`);
    expect(second.body).toContain("The owner's emergency stop is engaged.");
  });

  it('an unreadable stop record is shown as unknown and treated as stopped, never as inactive', async () => {
    const fx = governed();
    // A DIRECTORY where the record should be: present, but not a readable single-link file.
    const record = join(fx.inst.stateDir, 'platform-stop.json');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(record, { recursive: true });
    const h = await serve(fx, fixedClock(), 0);
    const r = await send(h.port, 'GET', '/', `127.0.0.1:${h.port}`);
    expect(r.body).toContain('Emergency stop state unknown.');
    expect(r.body).toContain('treated as stopped');
  });
});

describe('bounded git work (invariant 11, item G)', () => {
  it('N parallel page loads start the same small number of git processes as one load, not N times the work', async () => {
    const fx = governed();
    const single = spying();
    const hOne = await serve(fx, fixedClock(single.sys), 60_000);
    await send(hOne.port, 'GET', '/', `127.0.0.1:${hOne.port}`);
    const oneLoad = single.gitRuns.length;
    expect(oneLoad).toBeGreaterThan(0);
    await hOne.close();
    open.length = 0;

    const many = spying();
    const hMany = await serve(fx, fixedClock(many.sys), 60_000);
    await Promise.all(Array.from({ length: 6 }, () => send(hMany.port, 'GET', '/', `127.0.0.1:${hMany.port}`)));
    expect(many.gitRuns.length).toBe(oneLoad);
  });

  it('R7c: the reuse window runs from when a SLOW gather finished, not from when it began (stamped after the gather)', async () => {
    const fx = governed();
    const counted = spying();
    let now = 0;
    let slowOnce = true;
    // The first gather takes 2.5 s of the page's clock (the window is 2 s): a stamp taken before the gather would be stale
    // by the time the next request arrives, and the second request would gather again.
    const sys: System = {
      ...counted.sys,
      readText: (p: string) => {
        if (slowOnce && p.endsWith('current-state.json')) {
          slowOnce = false;
          now += 2500;
        }
        return counted.sys.readText(p);
      },
    };
    const page = createPage({ sys, root: fx.root, source: { installRoot: fx.inst.root, stateDir: fx.inst.stateDir }, refreshMs: 2000, clock: () => now });
    await page.html(true);
    const afterFirst = counted.gitRuns.length;
    expect(afterFirst, 'the first gather ran git').toBeGreaterThan(0);
    await page.html(true);
    expect(counted.gitRuns.length, 'the second request is answered from the first gather, which finished just now').toBe(afterFirst);
  });
});

describe('the command: options and words are refused, never ignored (no way to reach the page from elsewhere)', () => {
  it('the default port is 4317 and a numeric --port is taken', () => {
    expect(uiServeOptions({})).toEqual({ ok: true, port: UI_DEFAULT_PORT, status: [] });
    expect(UI_DEFAULT_PORT).toBe(4317);
    expect(uiServeOptions({ port: '8080' })).toEqual({ ok: true, port: 8080, status: [] });
    expect(uiServeOptions({ port: '0' })).toEqual({ ok: true, port: 0, status: [] });
    expect(uiServeOptions({ port: '65535' })).toEqual({ ok: true, port: 65535, status: [] });
  });

  it('refuses --host and --bind by name, and any other flag', () => {
    for (const flags of [{ host: '0.0.0.0' }, { bind: '0.0.0.0' }, { port: '8080', host: 'x' }, { verbose: true }]) {
      const r = uiServeOptions(flags);
      expect(r.ok, JSON.stringify(flags)).toBe(false);
      if (!r.ok) expect(r.lines[0]).toMatch(/^REFUSED: --/);
    }
  });

  it('refuses extra words after serve, a non-numeric port, and a port out of range', () => {
    expect(uiServeOptions({}, ['serve', 'extra']).ok).toBe(false);
    expect(uiServeOptions({}, ['start']).ok).toBe(false);
    expect(uiServeOptions({ port: 'abc' }).ok).toBe(false);
    expect(uiServeOptions({ port: '65536' }).ok).toBe(false);
    expect(uiServeOptions({ port: true }).ok).toBe(false);
  });

  it('serveUi returns exit 1 with the usage for a refused option, and starts nothing', async () => {
    const fx = governed();
    const served = await serveUi(ctxFor(fx.root, fx.inst), { host: '0.0.0.0' }, ['serve']);
    expect(served.code).toBe(1);
    expect(served.handle).toBeUndefined();
    expect(served.lines.join('\n')).toContain('REFUSED');
    expect(served.lines.join('\n')).toContain('Usage:');
  });

  it('startUiServer refuses any host other than 127.0.0.1 before it opens a socket', async () => {
    await expect(startUiServer({ port: 0, host: '0.0.0.0', app: stubApp() })).rejects.toThrow(/127\.0\.0\.1 only/);
  });
});
