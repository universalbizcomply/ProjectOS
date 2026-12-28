/**
 * The page's fonts (UI-1d D2, G1): six WOFF2 files, bundled with their licences, served by the page's own server from a
 * FIXED table keyed by the exact path, private to its module. These tests prove the bytes the module holds are the bytes the asset files hold and
 * that SHA256SUMS names; that a font answers exactly; that HEAD carries no body; that Host, method and path refusals hold on
 * the font paths; and that a font request gathers nothing.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';
import * as fontModule from '../src/ui/fontData.js';
import { fontRouteFor } from '../src/ui/fontData.js';
import { startUiServer, UI_SECURITY_HEADERS, type UiHandle } from '../src/ui/server.js';

const FONTS = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fonts');

/** The served paths, exactly. A new font is a deliberate change to this list and to the generator. */
const PATHS = [
  '/fonts/public-sans-400.woff2',
  '/fonts/public-sans-600.woff2',
  '/fonts/public-sans-700.woff2',
  '/fonts/public-sans-800.woff2',
  '/fonts/ibm-plex-mono-400.woff2',
  '/fonts/ibm-plex-mono-500.woff2',
];

const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

const sums = new Map<string, string>(
  readFileSync(join(FONTS, 'SHA256SUMS'), 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => {
      const m = /^([0-9a-f]{64}) \*(.+)$/.exec(l);
      if (m === null) throw new Error(`unreadable SHA256SUMS line: ${l}`);
      return [m[2], m[1]] as const;
    }),
);

interface Raw {
  readonly status: number;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body: Buffer;
}

/** A request whose body is kept as bytes, so a font is compared byte for byte. `host` undefined lets Node name the server. */
let KEY = '';
function raw(port: number, method: string, path: string, host?: string): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = host === undefined ? {} : { Host: host };
    headers['Authorization'] = `Basic ${Buffer.from(`owner:${KEY}`, 'utf8').toString('base64')}`;
    const req = httpRequest({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

const CSP = "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

describe('the font module holds the asset files, and SHA256SUMS names them', () => {
  it('the module holds exactly the six fixed paths, and its only export is the exact-path lookup', () => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'ui', 'fontData.ts'), 'utf8');
    const keys = [...source.matchAll(/^ {2}'(\/fonts\/[^']+)': Object\.freeze\(/gm)].map((m) => m[1] ?? '');
    expect(keys.sort()).toEqual([...PATHS].sort());
    expect(Object.keys(fontModule)).toEqual(['fontRouteFor']);
    expect(source).not.toMatch(/^export (const|let|var) /m);
  });

  it.each(PATHS.map((p) => [p, fontRouteFor(p)?.file ?? ''] as const))('%s: the module bytes are the asset file bytes and hash to SHA256SUMS', (path, file) => {
    const route = fontRouteFor(path);
    expect(route, path).toBeDefined();
    const onDisk = readFileSync(join(FONTS, file));
    expect(route?.bytes.equals(onDisk), `${file} bytes`).toBe(true);
    expect(sha256(onDisk), file).toBe(sums.get(file));
    expect(route?.sha256, file).toBe(sums.get(file));
    expect(sha256(route?.bytes ?? Buffer.alloc(0)), `${path} module bytes`).toBe(sums.get(file));
  });

  it('the licence files and SOURCES.txt are in the asset folder with the fonts', () => {
    for (const f of ['PublicSans-OFL.txt', 'IBMPlex-LICENSE.txt', 'SOURCES.txt']) expect(() => readFileSync(join(FONTS, f)), f).not.toThrow();
    expect(readFileSync(join(FONTS, '.gitattributes'), 'utf8')).toContain('*.woff2 binary');
  });
});

describe('the font route answers exactly (UI-1d G1)', () => {
  const opened: UiHandle[] = [];
  const html = vi.fn(async () => '<!DOCTYPE html><html></html>');

  const up = async (): Promise<UiHandle> => {
    const app = { html, review: async () => ({ status: 200, html: '' }), send: async () => ({ status: 403 }), refuse: () => undefined };
    const h = await startUiServer({ port: 0, app });
    KEY = h.key;
    opened.push(h);
    return h;
  };

  afterAll(async () => {
    for (const h of opened) await h.close();
  });

  it('GET returns each font as font/woff2, with the exact length, every security header and the exact CSP', async () => {
    const h = await up();
    for (const path of PATHS) {
      const r = await raw(h.port, 'GET', path);
      expect(r.status, path).toBe(200);
      expect(r.headers['content-type'], path).toBe('font/woff2');
      expect(r.headers['content-length'], path).toBe(String(fontRouteFor(path)?.bytes.length));
      expect(r.body.equals(fontRouteFor(path)?.bytes ?? Buffer.alloc(0)), `${path} body`).toBe(true);
      expect(r.headers['content-security-policy'], path).toBe(CSP);
      for (const [k, v] of Object.entries(UI_SECURITY_HEADERS)) if (k !== 'Content-Security-Policy') expect(r.headers[k.toLowerCase()], `${path} ${k}`).toBe(v);
    }
    expect(CSP).toBe(UI_SECURITY_HEADERS['Content-Security-Policy']);
  });

  it('HEAD returns the same headers, the exact length, and no body', async () => {
    const h = await up();
    const r = await raw(h.port, 'HEAD', PATHS[0] ?? '');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('font/woff2');
    expect(r.headers['content-length']).toBe(String(fontRouteFor(PATHS[0] ?? '')?.bytes.length));
    expect(r.body.length).toBe(0);
  });

  it('a font request gathers nothing: the page builder is not called', async () => {
    html.mockClear();
    const h = await up();
    for (const path of PATHS) await raw(h.port, 'GET', path);
    await raw(h.port, 'HEAD', PATHS[1] ?? '');
    expect(html).not.toHaveBeenCalled();
  });

  it.each([
    '/fonts/../fonts/public-sans-400.woff2',
    '/fonts/%2e%2e/fonts/public-sans-400.woff2',
    '/fonts/..%2fpublic-sans-400.woff2',
    '/fonts/%70ublic-sans-400.woff2',
    '/fonts/public-sans-400.woff2/',
    '/fonts/public-sans-400.woff2/x',
    '/fonts/PUBLIC-SANS-400.woff2',
    '/fonts/public-sans-900.woff2',
    '/fonts/public-sans-400.woff',
    '/fonts/PublicSans-Regular.woff2',
    '/fonts/',
    '/fonts',
    '/fonts/public-sans-400.woff2%00',
  ])('an unknown or encoded font path is refused with 404: %s', async (path) => {
    const h = await up();
    const r = await raw(h.port, 'GET', path);
    expect(r.status, path).toBe(404);
    expect(r.headers['content-type'], path).not.toBe('font/woff2');
    expect(r.body.toString('utf8'), path).toBe('Not found');
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])('%s to a font path is refused with 405 and names the methods the page takes', async (method) => {
    const h = await up();
    const r = await raw(h.port, method, PATHS[0] ?? '');
    expect(r.status, method).toBe(405);
    // POST is taken only on the two note paths (UI-2a N3); every other method is named as GET, HEAD, POST or GET, HEAD.
    expect(r.headers['allow'], method).toBe(method === 'POST' ? 'GET, HEAD' : 'GET, HEAD, POST');
    expect(r.body.length, method).toBeGreaterThan(0);
    expect(r.body.equals(fontRouteFor(PATHS[0] ?? '')?.bytes ?? Buffer.alloc(0)), method).toBe(false);
  });

  it('a font path with a foreign Host is refused with 403, and the font is not sent', async () => {
    const h = await up();
    const r = await raw(h.port, 'GET', PATHS[0] ?? '', 'evil.example');
    expect(r.status).toBe(403);
    expect(r.headers['content-type']).not.toBe('font/woff2');
  });

  it('the page and the font paths are the only paths: "/" is still the page and any other path is not found', async () => {
    const h = await up();
    expect((await raw(h.port, 'GET', '/')).status).toBe(200);
    expect((await raw(h.port, 'GET', '/?font=1')).status).toBe(200);
    for (const path of ['/index.html', '/fonts/x', '/api', '/status']) expect((await raw(h.port, 'GET', path)).status, path).toBe(404);
  });
});

describe('the exact-path lookup cannot be changed at run time (UI-1d G1, L4)', () => {
  it.each(['__proto__', 'constructor', 'toString', 'hasOwnProperty', '/fonts/__proto__', '/fonts/constructor', '', '/fonts/public-sans-400.woff2/', '/FONTS/public-sans-400.woff2', '/fonts/../fonts/public-sans-400.woff2'])(
    'the path %j is not a font: the lookup returns nothing (own keys only, exact match only)',
    (path) => {
      expect(fontRouteFor(path)).toBeUndefined();
    },
  );

  it('a returned font is a copy: changing its bytes does not change what the next request gets', () => {
    const path = PATHS[0] ?? '';
    const first = fontRouteFor(path);
    expect(first).toBeDefined();
    const before = sha256(fontRouteFor(path)?.bytes ?? Buffer.alloc(0));
    first?.bytes.fill(0);
    expect(sha256(fontRouteFor(path)?.bytes ?? Buffer.alloc(0)), 'after a write to a returned copy').toBe(before);
    expect(first?.bytes).not.toBe(fontRouteFor(path)?.bytes);
  });

  it('the module exposes no table and no setter: only the lookup function is a value export', () => {
    expect(typeof fontModule.fontRouteFor).toBe('function');
    expect(Object.keys(fontModule)).toEqual(['fontRouteFor']);
  });
});
