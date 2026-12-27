/**
 * `projectos ui serve`: the HTTP layer, over a real server on 127.0.0.1 (port 0), against a real temporary checkout
 * holding genuine inbox records. Covers invariants 1 (zero writes), 3 (loopback, host check, no CORS), 8 (exact
 * headers), 9 (stop visibility, live), 11 (bounded git work), and HEAD without a body.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { engagePlatformStop } from '../src/loop/platformStop.js';
import { nodeSystem, type System } from '../src/system.js';
import { createPage } from '../src/ui/page.js';
import { startUiServer, UI_SECURITY_HEADERS, hostAllowed, type UiHandle } from '../src/ui/server.js';
import { uiServeOptions } from '../src/commands/ui.js';
import { commitInbox, makeCheckout, removeCheckout, seedCard, STANDARD_CARDS, NOW, PROJECT, TENANT } from './support/uiWorld.js';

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

function send(port: number, method: string, path: string, host?: string): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, method, path, headers: host === undefined ? {} : { Host: host } }, (res) => {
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
    const sock = connect({ host: '127.0.0.1', port }, () => sock.write('GET / HTTP/1.0\r\n\r\n'));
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

const made: string[] = [];
let root = '';
let stateDir = '';
let port = 0;
let handle: UiHandle | null = null;

async function serve(spy: Spy, refreshMs = 0): Promise<UiHandle> {
  const page = createPage({
    sys: spy.sys,
    root,
    stateDir,
    identity: () => ({ tenant: TENANT, project: PROJECT }),
    installRoot: join(root, 'no-registry-here'),
    refreshMs,
  });
  const h = await startUiServer({ port: 0, html: () => page.html() });
  handle = h;
  port = h.port;
  return h;
}

beforeAll(() => {
  root = makeCheckout();
  for (const spec of STANDARD_CARDS) seedCard(root, spec);
  commitInbox(root);
  stateDir = mkdtempSync(join(tmpdir(), 'ui1-state-'));
  made.push(root, stateDir);
});

afterEach(async () => {
  if (handle !== null) await handle.close();
  handle = null;
});

afterAll(() => {
  for (const d of made) removeCheckout(d);
});

describe('routes, methods and the Host check (invariants 1, 3)', () => {
  it('serves the page on GET / with the exact security headers, and no CORS header', async () => {
    const spy = spying();
    await serve(spy);
    const r = await send(port, 'GET', '/', `127.0.0.1:${port}`);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(r.headers['content-security-policy']).toBe("default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(Object.keys(r.headers).filter((k) => k.startsWith('access-control-'))).toEqual([]);
    expect(UI_SECURITY_HEADERS['Cache-Control']).toBe('no-store');
    expect(r.body).toContain('Pay the supplier invoice');
  });

  it('answers HEAD with the same headers and NO body', async () => {
    const spy = spying();
    await serve(spy);
    const r = await send(port, 'HEAD', '/', `127.0.0.1:${port}`);
    expect(r.status).toBe(200);
    expect(r.body).toBe('');
    expect(r.headers['content-security-policy']).toBeDefined();
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])('answers %s with 405 and Allow: GET, HEAD, and changes nothing', async (method) => {
    const spy = spying();
    await serve(spy);
    const before = tree(root);
    const r = await send(port, method, '/', `127.0.0.1:${port}`);
    expect(r.status).toBe(405);
    expect(r.headers['allow']).toBe('GET, HEAD');
    expect(r.headers['content-security-policy']).toBeDefined();
    expect(tree(root)).toBe(before);
  });

  it('refuses a request whose Host is not this server, with 403', async () => {
    const spy = spying();
    await serve(spy);
    for (const host of ['evil.example', `evil.example:${port}`, '127.0.0.1', `127.0.0.1:${port + 1}`, `10.0.0.5:${port}`, `[::1]:${port}`]) {
      const r = await send(port, 'GET', '/', host);
      expect(r.status, host).toBe(403);
      expect(r.body).not.toContain('Pay the supplier invoice');
    }
    expect((await rawNoHost(port)).status).toBe(403);
  });

  it('accepts 127.0.0.1 and localhost on this port only', async () => {
    expect(hostAllowed(`127.0.0.1:4317`, 4317)).toBe(true);
    expect(hostAllowed(`localhost:4317`, 4317)).toBe(true);
    expect(hostAllowed(`LOCALHOST:4317`, 4317)).toBe(true);
    expect(hostAllowed(`localhost:4318`, 4317)).toBe(false);
    expect(hostAllowed(undefined, 4317)).toBe(false);
    expect(hostAllowed(`localhost.evil.example:4317`, 4317)).toBe(false);
  });

  it('serves nothing but "/": unknown paths, traversal and encoded traversal are 404', async () => {
    const spy = spying();
    await serve(spy);
    for (const path of ['/x', '/index.html', '/../etc/passwd', '/%2e%2e/%2e%2e/etc/passwd', '/.projectops/inbox', '//etc']) {
      const r = await send(port, 'GET', path, `127.0.0.1:${port}`);
      expect(r.status, path).toBe(404);
      expect(r.body).not.toContain('Pay the supplier invoice');
    }
  });

  it('ignores request input: a query string cannot choose a tenant, project or path', async () => {
    const spy = spying();
    await serve(spy);
    const plain = await send(port, 'GET', '/', `127.0.0.1:${port}`);
    const forged = await send(port, 'GET', `/?tenant=agency-business&project=seo-agency&root=/etc&path=../../x&token=abc`, `127.0.0.1:${port}`);
    expect(forged.status).toBe(200);
    expect(forged.body.replace(/Generated [^<]*/g, '')).toBe(plain.body.replace(/Generated [^<]*/g, ''));
    expect(forged.body).not.toContain('seo-agency');
    expect(forged.body).not.toContain('agency-business');
  });

  it('a request line that is not a valid URL is refused, not answered', async () => {
    const spy = spying();
    await serve(spy);
    const r = await send(port, 'GET', '//[bad', `127.0.0.1:${port}`);
    expect([400, 404]).toContain(r.status);
  });
});

describe('zero writes (invariant 1)', () => {
  it('serving every route and method writes nothing: no write call, no changed file, no write.lock', async () => {
    const spy = spying();
    await serve(spy);
    const before = tree(root);
    const host = `127.0.0.1:${port}`;
    for (const [method, path] of [
      ['GET', '/'],
      ['HEAD', '/'],
      ['POST', '/'],
      ['PUT', '/'],
      ['DELETE', '/'],
      ['GET', '/nope'],
      ['GET', '/?x=1'],
    ] as const) {
      await send(port, method, path, host);
    }
    expect(spy.writes).toEqual([]);
    expect(tree(root)).toBe(before);
    expect(existsSync(join(root, '.projectops', 'inbox', TENANT, 'write.lock'))).toBe(false);
  });
});

describe('platform stop (invariant 9, item F)', () => {
  it('a stop engaged BEFORE startup shows the banner on the first page', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ui1-stop-'));
    made.push(dir);
    engagePlatformStop(nodeSystem, dir, { reason: 'before start', engagedBy: 'tester' }, () => 'STOP-20261227T100000Z-aaaaaaaaaaaa');
    const page = createPage({ sys: nodeSystem, root, stateDir: dir, identity: () => ({ tenant: TENANT, project: PROJECT }), installRoot: join(root, 'x'), refreshMs: 0 });
    const h = await startUiServer({ port: 0, html: () => page.html() });
    handle = h;
    const r = await send(h.port, 'GET', '/', `127.0.0.1:${h.port}`);
    expect(r.body).toContain('EMERGENCY STOP IS ENGAGED');
    expect(r.body).toContain('STOP-20261227T100000Z-aaaaaaaaaaaa');
  });

  it('a stop engaged WHILE RUNNING shows on the very next request, with the cache on', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ui1-stop-live-'));
    made.push(dir);
    const page = createPage({ sys: nodeSystem, root, stateDir: dir, identity: () => ({ tenant: TENANT, project: PROJECT }), installRoot: join(root, 'x'), refreshMs: 60_000 });
    const h = await startUiServer({ port: 0, html: () => page.html() });
    handle = h;
    const host = `127.0.0.1:${h.port}`;
    expect((await send(h.port, 'GET', '/', host)).body).toContain('Emergency stop: not engaged');
    engagePlatformStop(nodeSystem, dir, { reason: 'during run', engagedBy: 'tester' }, () => 'STOP-20261227T110000Z-bbbbbbbbbbbb');
    const after = await send(h.port, 'GET', '/', host);
    expect(after.body).toContain('EMERGENCY STOP IS ENGAGED');
    expect(after.body).toContain('STOP-20261227T110000Z-bbbbbbbbbbbb');
  });

  it('an unreadable stop record is shown as unknown and treated as stopped', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ui1-stop-bad-'));
    made.push(dir);
    mkdirSync(dir, { recursive: true });
    const page = createPage({ sys: nodeSystem, root, stateDir: dir, identity: () => ({ tenant: TENANT, project: PROJECT }), installRoot: join(root, 'x'), refreshMs: 0 });
    const { writeFileSync } = await import('node:fs');
    const h = await startUiServer({ port: 0, html: () => page.html() });
    handle = h;
    const { platformStopPath } = await import('../src/loop/platformStop.js');
    writeFileSync(platformStopPath(dir), '{ not json', 'utf8');
    const r = await send(h.port, 'GET', '/', `127.0.0.1:${h.port}`);
    expect(r.body).toContain('EMERGENCY STOP STATE UNKNOWN');
    expect(r.body).not.toContain('not engaged');
    expect(readFileSync(platformStopPath(dir), 'utf8')).toBe('{ not json');
  });
});

describe('bounded git work (invariant 11, item G)', () => {
  it('N parallel page loads start a small fixed number of git processes, not N times the work', async () => {
    const spy = spying();
    await serve(spy, 60_000);
    const host = `127.0.0.1:${port}`;
    const replies = await Promise.all(Array.from({ length: 20 }, () => send(port, 'GET', '/', host)));
    expect(replies.every((r) => r.status === 200)).toBe(true);
    // One gather shared by all twenty: the store's history check is about six git runs, and nothing else runs.
    expect(spy.gitRuns.length).toBeGreaterThan(0);
    expect(spy.gitRuns.length).toBeLessThanOrEqual(12);
  });
});

describe('startup and the loopback bind (invariant 3)', () => {
  it('binds 127.0.0.1 only: refuses 0.0.0.0, ::, a LAN address and a name', async () => {
    const page = { html: async () => '<!DOCTYPE html>' };
    for (const host of ['0.0.0.0', '::', '192.168.1.20', 'localhost', '']) {
      await expect(startUiServer({ port: 0, host, html: page.html }), host).rejects.toThrow(/loopback/i);
    }
  });

  it('there is no --host option: a host flag is refused, the port flag is checked', () => {
    expect(uiServeOptions({ host: '0.0.0.0' }).ok).toBe(false);
    expect(uiServeOptions({ host: true }).ok).toBe(false);
    expect(uiServeOptions({ port: 'abc' }).ok).toBe(false);
    expect(uiServeOptions({ port: '70000' }).ok).toBe(false);
    expect(uiServeOptions({})).toEqual({ ok: true, port: 4317 });
    expect(uiServeOptions({ port: '0' })).toEqual({ ok: true, port: 0 });
    expect(uiServeOptions({ port: '8080' })).toEqual({ ok: true, port: 8080 });
  });

  it('the bound address is loopback', async () => {
    const h = await startUiServer({ port: 0, html: async () => '<!DOCTYPE html>' });
    handle = h;
    expect(h.host).toBe('127.0.0.1');
    expect(h.port).toBeGreaterThan(0);
  });
});

describe('the page reads its own checkout only', () => {
  it('shows the checkout cards, with NOW fixed in the rendered snapshot', async () => {
    const spy = spying();
    await serve(spy);
    const r = await send(port, 'GET', '/', `127.0.0.1:${port}`);
    expect(r.body).toContain('Reply to a client about the delay');
    expect(r.body).toContain('Update the project notes');
    expect(NOW).toBe('2026-12-27T10:00:00Z');
  });
});
