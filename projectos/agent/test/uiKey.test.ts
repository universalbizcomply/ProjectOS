/**
 * The key (UI-2a N1), over a real server: every request kind needs it; a wrong, missing, wrongly-schemed or wrongly-named
 * credential gets 401 with no body; more than 10 wrong keys in a minute is 429 until the minute passes; the key is in no
 * body, header, redirect or address; and the command prints it once, on its own line, and never in the address.
 * No test prints the key: the assertions compare, and a failure message never carries it.
 */
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { serveUi } from '../src/commands/ui.js';
import { newUiKey, keyFromBasic, sameSecret, WRONG_KEY_LIMIT, WRONG_KEY_WINDOW_MS } from '../src/ui/auth.js';
import { type UiHandle } from '../src/ui/server.js';
import { noteWorld, post, request, type NoteWorld } from './support/noteWorld.js';
import { cleanupScratch, ctxFor, fixedClock } from './support/uiWorld.js';

vi.setConfig({ testTimeout: 60_000 });

const worlds: NoteWorld[] = [];
async function world(): Promise<NoteWorld> {
  const w = await noteWorld();
  worlds.push(w);
  return w;
}
afterEach(async () => {
  for (const w of worlds.splice(0)) await w.close();
});
afterAll(cleanupScratch);

const WWW = 'Basic realm="ProjectOS", charset="UTF-8"';
const basic = (user: string, password: string): string => `Basic ${Buffer.from(`${user}:${password}`, 'utf8').toString('base64')}`;

describe('N1: every request of every kind needs the key', () => {
  it('a request with no Authorization header is 401 with the challenge and an EMPTY body, on every kind of request', async () => {
    const w = await world();
    for (const [method, path, body] of [
      ['GET', '/', null],
      ['HEAD', '/', null],
      ['GET', '/fonts/public-sans-400.woff2', null],
      ['POST', '/note/review', 'words=hi'],
      ['POST', '/note/send', 'token=x'],
    ] as const) {
      const r = await request(w.port, method, path, body, {});
      expect(r.status, `${method} ${path}`).toBe(401);
      expect(r.headers['www-authenticate'], `${method} ${path}`).toBe(WWW);
      expect(r.body, `${method} ${path}`).toBe('');
    }
  });

  it.each([
    ['a wrong password', (k: string) => basic('owner', `${k}x`)],
    ['the key with the wrong user name', (k: string) => basic('root', k)],
    ['the key in the Bearer scheme', (k: string) => `Bearer ${k}`],
    ['the key with no user name', (k: string) => `Basic ${Buffer.from(k).toString('base64')}`],
    ['a malformed Basic value', () => 'Basic !!!not-base64!!!'],
  ])('a request with %s is 401', async (_name, make) => {
    const w = await world();
    const r = await request(w.port, 'GET', '/', null, { authorization: make(w.key) });
    expect(r.status).toBe(401);
    expect(r.body).toBe('');
  });

  it('the right key opens the page, the fonts, HEAD and the note box', async () => {
    const w = await world();
    expect((await request(w.port, 'GET', '/', null, { key: w.key })).status).toBe(200);
    expect((await request(w.port, 'HEAD', '/', null, { key: w.key })).status).toBe(200);
    expect((await request(w.port, 'GET', '/fonts/public-sans-400.woff2', null, { key: w.key })).status).toBe(200);
    expect((await post(w, '/note/review', { words: 'hello' })).status).toBe(200);
  });

  it('the key is at least 256 bits, URL-safe, and a new one each process', () => {
    const a = newUiKey();
    const b = newUiKey();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    expect(a).not.toBe(b);
    expect(keyFromBasic(basic('owner', 'abc:def'))).toBe('abc:def');
    expect(keyFromBasic(basic('someone', 'abc'))).toBeNull();
    expect(sameSecret('abc', 'abc')).toBe(true);
    expect(sameSecret('abc', 'abd')).toBe(false);
  });
});

describe('N1: too many wrong keys is refused for the rest of the minute', () => {
  it(`more than ${WRONG_KEY_LIMIT} wrong keys in a minute: the next request is 429, even with the right key, until the minute passes`, async () => {
    const w = await world();
    for (let i = 0; i < WRONG_KEY_LIMIT; i += 1) {
      expect((await request(w.port, 'GET', '/', null, { key: `wrong-${i}` })).status).toBe(401);
    }
    const locked = await request(w.port, 'GET', '/', null, { key: 'wrong-again' });
    expect(locked.status).toBe(429);
    expect((await request(w.port, 'GET', '/', null, { key: w.key })).status).toBe(429);
    w.clock.t += WRONG_KEY_WINDOW_MS - 1;
    expect((await request(w.port, 'GET', '/', null, { key: w.key })).status).toBe(429);
    w.clock.t += 2;
    expect((await request(w.port, 'GET', '/', null, { key: w.key })).status).toBe(200);
  });

  it('a request with no credential at all does not count toward the limit', async () => {
    const w = await world();
    for (let i = 0; i < WRONG_KEY_LIMIT + 5; i += 1) expect((await request(w.port, 'GET', '/', null, {})).status).toBe(401);
    expect((await request(w.port, 'GET', '/', null, { key: w.key })).status).toBe(200);
  });
});

describe('N1: the key is in no body, header, redirect or address', () => {
  it('across every kind of response the server gives, the key is never present', async () => {
    const w = await world();
    const seen: string[] = [];
    const note = async (r: { body: string; headers: Record<string, string | string[] | undefined> }) => {
      seen.push(r.body, JSON.stringify(r.headers));
    };
    await note(await request(w.port, 'GET', '/', null, {}));
    await note(await request(w.port, 'GET', '/', null, { key: 'wrong' }));
    await note(await request(w.port, 'GET', '/', null, { key: w.key }));
    await note(await request(w.port, 'HEAD', '/', null, { key: w.key }));
    await note(await request(w.port, 'GET', '/nope', null, { key: w.key }));
    await note(await request(w.port, 'GET', '/note/send', null, { key: w.key }));
    const review = await post(w, '/note/review', { words: 'a note' });
    await note(review);
    const tokenMatch = /name="token" value="([^"]+)"/.exec(review.body);
    const sent = await post(w, '/note/send', { token: tokenMatch?.[1] ?? '' });
    await note(sent);
    await note(await post(w, '/note/send', { token: 'again' }));
    await note(await post(w, '/note/review', { words: 'x' }, { origin: 'http://evil.example' }));
    expect(seen.length).toBeGreaterThan(8);
    for (const s of seen) expect(s.includes(w.key), 'the key was found in a response').toBe(false);
    expect(w.handle.url.includes(w.key)).toBe(false);
  });
});

describe('N1: the command prints the key once, on its own line, and never in the address', () => {
  it('serveUi prints the key exactly once, on the sign-in line, and not in the page address', async () => {
    const w = await world();
    const served = await serveUi(ctxFor(w.root, w.inst, fixedClock()), { port: '0' });
    if (served.handle === undefined) throw new Error('the page did not start');
    const handle: UiHandle = served.handle;
    try {
      const text = served.lines.join('\n');
      const occurrences = text.split(handle.key).length - 1;
      expect(occurrences).toBe(1);
      const keyLine = served.lines.find((l) => l.includes(handle.key)) ?? '';
      expect(keyLine).toMatch(/^Sign in with user name owner and this password: /);
      expect(handle.url.includes(handle.key)).toBe(false);
      expect(served.lines.find((l) => l.startsWith('ProjectOS decision inbox:')) ?? '').not.toContain(handle.key);
    } finally {
      await handle.close();
    }
  });
});
