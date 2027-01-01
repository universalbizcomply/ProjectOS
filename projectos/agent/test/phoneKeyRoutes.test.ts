/**
 * PK-1: the phone key check in `ui serve`, over a real server on 127.0.0.1, with a software authenticator. The switch, the
 * fixed page and script, the request order, the POST guard (each refusal differs from a passing request in one respect), and
 * the check itself. Example names only.
 */
import { Script } from 'node:vm';
import { join } from 'node:path';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { parseArgs } from '../src/cli.js';
import { serveUi, uiServeOptions } from '../src/commands/ui.js';
import { fingerprintDigits, fingerprintShown } from '../src/phoneKey/fingerprint.js';
import { CHECK_PAGE, CHECK_SCRIPT, ENROL_PAGE, ENROL_SCRIPT } from '../src/phoneKey/pages.js';
import { MAX_RECORD_BYTES, phoneKeyFileExists, phoneKeyRecordText, readPhoneKeyRecord } from '../src/phoneKey/record.js';
import { writeCandidateRecord } from '../src/phoneKey/recordWrite.js';
import { CHECK_BEGIN_PATH, CHECK_FINISH_PATH, createPhoneCheck, createPhoneEnrol, ENROL_BEGIN_PATH } from '../src/phoneKey/routes.js';
import { MAX_PHONE_JSON_BYTES, PHONE_PAGE_CSP, startUiServer, UI_SECURITY_HEADERS, type UiApp, type UiHandle } from '../src/ui/server.js';
import { basicOf } from './support/noteWorld.js';
import { b64, checkoutWithInbox, fieldsOfAssertion, NAME, ORIGIN, OTHER_NAME, OWNER, ownerGet, ownerPost, phonePost, rawRequest, send, SoftPhone, UP, UV, type Checkout, type Headers } from './support/phoneWorld.js';
import { cleanupScratch } from './support/uiWorld.js';

vi.setConfig({ testTimeout: 60_000 });
afterAll(cleanupScratch);

const open: UiHandle[] = [];
afterEach(async () => {
  for (const h of open.splice(0)) await h.close();
});

interface Served {
  readonly handle: UiHandle;
  readonly port: number;
  readonly lines: readonly string[];
  readonly phone: SoftPhone;
  readonly file: string;
  readonly world: Checkout;
}

const flagsOf = (file?: string): Record<string, string> => ({ port: '0', 'tailnet-name': NAME, 'tailnet-owner': OWNER, ...(file === undefined ? {} : { 'phone-key-file': file }) });

/** `ui serve` as the command starts it: with the phone key file, or without. */
let fileNumber = 0;
let shared: Checkout | undefined;
/** One checkout serves most tests: nothing here writes to it. */
const sharedWorld = (): Checkout => (shared ??= checkoutWithInbox());

async function serve(withKey: boolean, world: Checkout = sharedWorld(), phone: SoftPhone = new SoftPhone()): Promise<Served> {
  const file = join(world.keyDir, `phone-${(fileNumber += 1)}.json`);
  if (withKey) expect(writeCandidateRecord(file, phone.record())).toEqual({ ok: true, spareLeft: false });
  const served = await serveUi(world.ctx, flagsOf(withKey ? file : undefined));
  if (served.handle === undefined) throw new Error(`the page did not start: ${served.lines.join(' | ')}`);
  open.push(served.handle);
  return { handle: served.handle, port: served.handle.port, lines: served.lines, phone, file, world };
}

async function begin(port: number): Promise<string> {
  const a = await phonePost(port, CHECK_BEGIN_PATH, {});
  expect(a.status).toBe(200);
  return a.json['challenge'] as string;
}
const bytesOf = (text: string): Buffer => Buffer.from(text, 'base64url');

const LINK = '<p class="muted read-line"><a href="/phone/check">Check my phone key</a></p>';
const MAIN_CSP = "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

describe('the switch: --phone-key-file', () => {
  const root = process.platform === 'win32' ? 'C:\\work\\checkout' : '/work/checkout';
  const outside = process.platform === 'win32' ? 'C:\\keys\\phone.json' : '/keys/phone.json';

  it('is taken only with BOTH --tailnet-name and --tailnet-owner, and never on the ordinary page', () => {
    expect(uiServeOptions({ port: '0', 'tailnet-name': NAME, 'tailnet-owner': OWNER, 'phone-key-file': outside }, ['serve'], root)).toMatchObject({ ok: true, phoneKeyFile: outside });
    for (const flags of [
      { 'phone-key-file': outside },
      { port: '0', 'phone-key-file': outside },
      { port: '0', 'tailnet-name': NAME, 'phone-key-file': outside },
    ]) {
      const parsed = uiServeOptions(flags, ['serve'], root);
      expect(parsed.ok).toBe(false);
      if (parsed.ok) continue;
      expect(parsed.lines[0]).toBe('REFUSED: --phone-key-file is valid only together with --tailnet-name and --tailnet-owner');
      expect(parsed.lines.join('\n')).not.toContain(outside);
    }
  });

  it('needs a full path outside the checkout, and a refusal never repeats the path', () => {
    const inside = join(root, 'keys', 'phone.json');
    for (const bad of [inside, 'phone.json', true] as const) {
      const parsed = uiServeOptions({ port: '0', 'tailnet-name': NAME, 'tailnet-owner': OWNER, 'phone-key-file': bad }, ['serve'], root);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok && typeof bad === 'string') expect(parsed.lines.join('\n')).not.toContain(bad);
    }
  });

  it('through the real argument reader, the option is read as a name, a space, then the path', () => {
    const { flags, positionals } = parseArgs(['ui', 'serve', '--port', '0', '--tailnet-name', NAME, '--tailnet-owner', OWNER, '--phone-key-file', outside]);
    expect(uiServeOptions(flags, positionals, root)).toMatchObject({ ok: true, phoneKeyFile: outside });
  });

  it('a missing, unreadable, invalid or wrong-name file refuses the start, and the lines name nothing private', async () => {
    const world = checkoutWithInbox();
    const phone = new SoftPhone();
    const missing = join(world.keyDir, 'none.json');
    const broken = join(world.keyDir, 'broken.json');
    writeFileSync(broken, '{"version":1}');
    const active = join(world.keyDir, 'active.json');
    writeFileSync(active, phoneKeyRecordText(phone.record()).replace('"candidate"', '"active"'));
    const other = join(world.keyDir, 'other.json');
    const elsewhere = new SoftPhone(OTHER_NAME);
    expect(writeCandidateRecord(other, elsewhere.record())).toEqual({ ok: true, spareLeft: false });
    for (const file of [missing, broken, active, other]) {
      const served = await serveUi(world.ctx, flagsOf(file));
      if (served.handle !== undefined) open.push(served.handle);
      expect(served.handle, file).toBeUndefined();
      expect(served.code).toBe(1);
      const text = served.lines.join('\n');
      expect(text).toMatch(/^REFUSED: /);
      for (const secret of [file, world.keyDir, OWNER, NAME, OTHER_NAME, b64(phone.spki), fingerprintDigits(phone.spki), fingerprintShown(phone.spki)]) expect(text).not.toContain(secret);
    }
  });

  it('a path that is not an ordinary file is refused on read: a folder, and a link even to a good record (PK1-G4, PR131-09)', async (ctx) => {
    const world = checkoutWithInbox();
    const phone = new SoftPhone();
    const good = join(world.keyDir, 'good.json');
    expect(writeCandidateRecord(good, phone.record())).toEqual({ ok: true, spareLeft: false });
    expect(readPhoneKeyRecord(good).ok).toBe(true);
    const folder = join(world.keyDir, 'a-folder.json');
    mkdirSync(folder);
    expect(readPhoneKeyRecord(folder)).toEqual({ ok: false, reason: 'the phone key file is not an ordinary file' });
    const served = await serveUi(world.ctx, flagsOf(folder));
    if (served.handle !== undefined) open.push(served.handle);
    expect(served.handle).toBeUndefined();
    expect(served.lines).toEqual(['REFUSED: the phone key file is not an ordinary file']);
    // A folder link is not a file either.
    const door = join(world.keyDir, 'door.json');
    symlinkSync(world.keyDir, door, 'junction');
    expect(readPhoneKeyRecord(door)).toEqual({ ok: false, reason: 'the phone key file is not an ordinary file' });
    // Something is there in each case, so a set-up would not write over it.
    for (const path of [good, folder, door]) expect(phoneKeyFileExists(path)).toBe(true);
    expect(phoneKeyFileExists(join(world.keyDir, 'nothing-here.json'))).toBe(false);
    // A link to the good record: what it points to is a valid record, and it is still refused, because the entry is a link.
    const link = join(world.keyDir, 'link.json');
    try {
      symlinkSync(good, link, 'file');
    } catch {
      // A file link needs a right this account may not have on Windows. The folder and folder-link cases above ran.
      ctx.skip();
      return;
    }
    expect(readPhoneKeyRecord(link)).toEqual({ ok: false, reason: 'the phone key file is not an ordinary file' });
    // A link that points nowhere is still something at the path.
    const dangling = join(world.keyDir, 'dangling.json');
    symlinkSync(join(world.keyDir, 'never-made.json'), dangling, 'file');
    expect(phoneKeyFileExists(dangling)).toBe(true);
  });

  it('a file over the size limit is refused by its size, and one at the limit is read', () => {
    const world = sharedWorld();
    const big = join(world.keyDir, 'big.json');
    writeFileSync(big, `${' '.repeat(MAX_RECORD_BYTES - phoneKeyRecordText(new SoftPhone().record()).length + 1)}${phoneKeyRecordText(new SoftPhone().record())}`);
    expect(readPhoneKeyRecord(big)).toEqual({ ok: false, reason: 'the phone key file is too large to be a phone key record' });
    const full = join(world.keyDir, 'full.json');
    const text = phoneKeyRecordText(new SoftPhone().record());
    writeFileSync(full, `${' '.repeat(MAX_RECORD_BYTES - text.length)}${text}`);
    expect(readPhoneKeyRecord(full).ok).toBe(true);
  });

  it('a path that leads into the checkout through a folder link refuses the start, and the line names no path (PK1-G1, PR131-01)', async () => {
    const world = checkoutWithInbox();
    const phone = new SoftPhone();
    // A valid record INSIDE the checkout, reached by a spelling that is outside it.
    const inside = join(world.root, 'phone-inside.json');
    writeFileSync(inside, phoneKeyRecordText(phone.record()));
    const door = join(world.keyDir, 'door');
    symlinkSync(world.root, door, 'junction');
    const file = join(door, 'phone-inside.json');
    expect(readPhoneKeyRecord(file).ok).toBe(true);
    const served = await serveUi(world.ctx, flagsOf(file));
    if (served.handle !== undefined) open.push(served.handle);
    expect(served.handle).toBeUndefined();
    expect(served.code).toBe(1);
    expect(served.lines).toEqual(['REFUSED: --phone-key-file must be outside this checkout: the file names your private network name and must never be committed']);
  });

  it('the start-up lines say the check is on, and print no path, login, key, credential id or fingerprint', async () => {
    const world = checkoutWithInbox();
    const off = await serve(false, world);
    const on = await serve(true, world);
    const added = on.lines.filter((l) => !off.lines.includes(l) && !l.includes(on.handle.key) && !l.includes(String(on.port)));
    expect(added).toEqual([
      'The phone key check is on: the phone copy has a link, Check my phone key. It decides nothing and changes nothing.',
      'The phone key is a candidate. It can approve nothing.',
    ]);
    const text = on.lines.join('\n');
    for (const secret of [on.file, world.keyDir, OWNER, b64(on.phone.spki), b64(on.phone.credentialId), fingerprintDigits(on.phone.spki), fingerprintShown(on.phone.spki)]) expect(text).not.toContain(secret);
    // The network name is printed exactly as often as without the switch.
    expect(text.split(NAME).length).toBe(off.lines.join('\n').split(NAME).length);
  });

  it('the server itself refuses phone routes without both the name and the owner', async () => {
    const routes = createPhoneCheck(new SoftPhone().record());
    const app: UiApp = { html: () => Promise.resolve(''), review: () => Promise.resolve({ status: 404 }), send: () => Promise.resolve({ status: 404 }), refuse: () => undefined };
    await expect(startUiServer({ port: 0, app, phone: routes })).rejects.toThrow('valid only together with --tailnet-name and --tailnet-owner');
    await expect(startUiServer({ port: 0, app, tailnetName: NAME, phone: routes })).rejects.toThrow('valid only together with --tailnet-name and --tailnet-owner');
    await expect(startUiServer({ port: 0, app, tailnetName: NAME, tailnetOwner: OWNER, phoneOnly: true })).rejects.toThrow('needs the phone key routes');
  });
});

describe('without the switch the phone copy is what it was', () => {
  it('no link, no script, no phone path, and every POST refused as before', async () => {
    const s = await serve(false);
    const page = await send(s.port, 'GET', '/', ownerGet());
    expect(page.status).toBe(200);
    expect(page.body).not.toContain('/phone/');
    expect(page.body).not.toContain('Check my phone key');
    expect(page.body.toLowerCase()).not.toContain('<script');
    expect(page.headers['content-security-policy']).toBe(MAIN_CSP);
    for (const path of ['/phone/check', '/phone/check.js', '/phone/enrol', '/phone/enrol.js']) expect((await send(s.port, 'GET', path, ownerGet())).status, path).toBe(404);
    for (const path of ['/phone/check/begin', '/phone/check/finish', '/phone/enrol/begin', '/phone/enrol/created', '/phone/enrol/proved']) {
      const a = await phonePost(s.port, path, {});
      expect(a.status, path).toBe(405);
      expect(a.reply.headers['allow']).toBe('GET, HEAD');
    }
    expect((await phonePost(s.port, '/note/review', {})).status).toBe(403);
  });

  it('the main page with the switch is the page without it plus exactly one plain link line, and it stays free of script', async () => {
    const world = checkoutWithInbox();
    const off = await serve(false, world);
    const on = await serve(true, world);
    const without = await send(off.port, 'GET', '/', ownerGet());
    const withLink = await send(on.port, 'GET', '/', ownerGet());
    expect(withLink.body.split(LINK).length).toBe(2);
    expect(withLink.body.replace(`\n${LINK}`, '').replace(LINK, '')).toBe(without.body);
    expect(withLink.body.toLowerCase()).not.toContain('<script');
    expect(withLink.headers['content-security-policy']).toBe(MAIN_CSP);
    expect(UI_SECURITY_HEADERS['Content-Security-Policy']).toBe(MAIN_CSP);
    expect(without.headers['content-security-policy']).toBe(MAIN_CSP);
  });
});

describe('the phone page and its script are fixed', () => {
  it('the page is served with its own policy, no-store, the resource policy, and no refresh', async () => {
    const s = await serve(true);
    const page = await send(s.port, 'GET', '/phone/check', ownerGet());
    expect(page.status).toBe(200);
    expect(page.body).toBe(CHECK_PAGE);
    expect(page.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(page.headers['content-security-policy']).toBe("default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    expect(PHONE_PAGE_CSP).toBe(page.headers['content-security-policy']);
    expect(page.headers['cache-control']).toBe('no-store');
    expect(page.headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(page.headers['refresh']).toBeUndefined();
    const head = await send(s.port, 'HEAD', '/phone/check', ownerGet());
    expect(head.status).toBe(200);
    expect(head.body).toBe('');
    expect(head.headers['content-security-policy']).toBe(PHONE_PAGE_CSP);
  });

  it('the script is served as a script, and is the constant', async () => {
    const s = await serve(true);
    const script = await send(s.port, 'GET', '/phone/check.js', ownerGet());
    expect(script.status).toBe(200);
    expect(script.body).toBe(CHECK_SCRIPT);
    expect(script.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(script.headers['x-content-type-options']).toBe('nosniff');
    expect(script.headers['cache-control']).toBe('no-store');
    // Two different keys, two different servers: the same bytes. Nothing from the record or the request is in the script or page.
    const t = await serve(true);
    expect((await send(t.port, 'GET', '/phone/check.js', ownerGet())).body).toBe(script.body);
    expect((await send(t.port, 'GET', '/phone/check?x=1', ownerGet())).body).toBe(CHECK_PAGE);
  });

  it.each([['check', CHECK_PAGE, CHECK_SCRIPT, '/phone/check.js'], ['enrol', ENROL_PAGE, ENROL_SCRIPT, '/phone/enrol.js']] as const)('the %s page has one script tag, by address, and no refresh, form or inline handler; its script writes text only', (_n, page, script, src) => {
    expect(page.match(/<script/g)?.length).toBe(1);
    expect(page).toContain(`<script src="${src}" defer></script>`);
    for (const bad of ['http-equiv', '<form', '<iframe', 'onclick', 'onload', 'javascript:', '<img', '<link']) expect(page.toLowerCase()).not.toContain(bad);
    for (const bad of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'eval', 'document.write', 'Function(', 'setTimeout', 'setInterval', 'location.href', 'location.assign', 'location.replace', 'location.reload', 'import(', 'localStorage', 'sessionStorage', 'document.cookie']) {
      expect(script, bad).not.toContain(bad);
    }
    expect(script).toContain('textContent');
    // It parses as a script.
    expect(() => new Script(script)).not.toThrow();
    // It names only its own fixed routes, and no other address.
    // ('/' alone is the base64 character the script swaps, not an address.)
    const routes = [...script.matchAll(/'(\/[^']*)'/g)].map((m) => m[1]).filter((r) => r !== '/');
    const allowed = src === '/phone/check.js' ? ['/phone/check/begin', '/phone/check/finish'] : ['/phone/enrol/begin', '/phone/enrol/created', '/phone/enrol/proved'];
    expect([...new Set(routes)].sort()).toEqual(allowed);
    expect(script).not.toMatch(/https?:/);
    expect(script).not.toContain(NAME);
  });

  it('the key prompt is started only from a tap', () => {
    for (const script of [CHECK_SCRIPT, ENROL_SCRIPT]) {
      expect(script.match(/addEventListener\(/g)?.length).toBe(1);
      expect(script).toContain("button.addEventListener('click', run);");
    }
  });

  it('no enrol route exists in ui serve, with the switch on', async () => {
    const s = await serve(true);
    for (const path of ['/phone/enrol', '/phone/enrol.js']) expect((await send(s.port, 'GET', path, ownerGet())).status, path).toBe(404);
    for (const path of ['/phone/enrol/begin', '/phone/enrol/created', '/phone/enrol/proved']) expect((await phonePost(s.port, path, {})).status, path).toBe(405);
  });

  it('no response carries a CORS header', async () => {
    const s = await serve(true);
    const replies = [
      await send(s.port, 'GET', '/', ownerGet()),
      await send(s.port, 'GET', '/phone/check', ownerGet()),
      await send(s.port, 'GET', '/phone/check.js', ownerGet()),
      (await phonePost(s.port, CHECK_BEGIN_PATH, {})).reply,
      (await phonePost(s.port, CHECK_FINISH_PATH, {})).reply,
      (await phonePost(s.port, CHECK_BEGIN_PATH, {}, { Origin: `https://${OTHER_NAME}` })).reply,
      await send(s.port, 'OPTIONS', CHECK_BEGIN_PATH, { ...ownerPost(), 'Access-Control-Request-Method': 'POST' }),
    ];
    for (const r of replies) {
      expect(Object.keys(r.headers).filter((h) => h.startsWith('access-control-'))).toEqual([]);
      expect(r.headers['cache-control']).toBe('no-store');
      expect(r.headers['cross-origin-resource-policy']).toBe('same-origin');
    }
    expect(replies[6]?.status).toBe(405);
  });
});

describe('the request order is kept: identity or key, then the Host, then the route', () => {
  it('with no identity and no key, every phone path answers 401 and nothing more', async () => {
    const s = await serve(true);
    expect((await send(s.port, 'GET', '/phone/check', { Host: NAME })).status).toBe(401);
    expect((await send(s.port, 'GET', '/phone/check.js', { Host: NAME })).status).toBe(401);
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, { 'Tailscale-User-Login': null })).status).toBe(401);
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, { 'Tailscale-User-Login': 'someone.else@example.com' })).status).toBe(401);
  });

  it('the printed password works in place of the identity, for the page and for the check', async () => {
    const s = await serve(true);
    const key: Headers = { 'Tailscale-User-Login': null, Authorization: basicOf(s.handle.key) };
    expect((await send(s.port, 'GET', '/phone/check', { Host: NAME, Authorization: basicOf(s.handle.key) })).status).toBe(200);
    const a = await phonePost(s.port, CHECK_BEGIN_PATH, {}, key);
    expect(a.status).toBe(200);
    const challenge = a.json['challenge'] as string;
    const done = await phonePost(s.port, CHECK_FINISH_PATH, fieldsOfAssertion(challenge, s.phone.assertion(bytesOf(challenge))), key);
    expect(done.json).toMatchObject({ ok: true, decided: false });
  });

  it('a Host that is not allowed is refused before the route', async () => {
    const s = await serve(true);
    const key = basicOf(s.handle.key);
    expect((await send(s.port, 'GET', '/phone/check', { Host: OTHER_NAME, Authorization: key })).status).toBe(403);
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, { Host: OTHER_NAME, 'Tailscale-User-Login': null, Authorization: key })).status).toBe(403);
  });

  it('the other-site rule still applies to the phone paths', async () => {
    const s = await serve(true);
    expect((await send(s.port, 'GET', '/phone/check.js', { ...ownerGet(), 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Dest': 'script' })).status).toBe(403);
    expect((await send(s.port, 'GET', '/phone/check.js', { ...ownerGet(), 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Dest': 'script' })).status).toBe(200);
  });
});

describe('the POST guard: each refusal differs from a passing request in one respect', () => {
  it('the passing request', async () => {
    const s = await serve(true);
    const a = await phonePost(s.port, CHECK_BEGIN_PATH, {});
    expect(a.status).toBe(200);
    expect(a.reply.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(Object.keys(a.json).sort()).toEqual(['challenge', 'credentialId', 'ok']);
    expect(bytesOf(a.json['challenge'] as string).length).toBe(32);
    expect(a.json['credentialId']).toBe(b64(s.phone.credentialId));
  });

  it.each([
    ['no Origin', { Origin: null }],
    ['the Origin of another machine', { Origin: `https://${OTHER_NAME}` }],
    ['an http Origin', { Origin: `http://${NAME}` }],
    ['an Origin with a port', { Origin: `${ORIGIN}:443` }],
    ['an Origin with a trailing slash', { Origin: `${ORIGIN}/` }],
    ['the Origin null', { Origin: 'null' }],
    ['two Origin headers, both right', { Origin: [ORIGIN, ORIGIN] }],
    ['two Origin headers, one right', { Origin: [ORIGIN, `https://${OTHER_NAME}`] }],
    ['Sec-Fetch-Site none', { 'Sec-Fetch-Site': 'none' }],
    ['Sec-Fetch-Site same-site', { 'Sec-Fetch-Site': 'same-site' }],
    ['Sec-Fetch-Site cross-site', { 'Sec-Fetch-Site': 'cross-site' }],
    ['Sec-Fetch-Site twice', { 'Sec-Fetch-Site': ['same-origin', 'same-origin'] }],
    ['no content type', { 'Content-Type': null }],
    ['a form content type', { 'Content-Type': 'application/x-www-form-urlencoded' }],
    ['a text content type', { 'Content-Type': 'text/plain' }],
    ['a JSON content type in another charset', { 'Content-Type': 'application/json; charset=latin1' }],
    ['a content type that only starts like JSON', { 'Content-Type': 'application/jsonp' }],
  ] as const)('%s is refused with 403, by the password sign-in, where only this guard can refuse it', async (_name, over) => {
    const s = await serve(true);
    // The password sign-in is used so the other-site rule (which applies to the identity sign-in) cannot be what refuses.
    const key: Headers = { 'Tailscale-User-Login': null, Authorization: basicOf(s.handle.key) };
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, key)).status).toBe(200);
    const a = await phonePost(s.port, CHECK_BEGIN_PATH, {}, { ...key, ...over });
    expect(a.status).toBe(403);
    expect(a.reply.body).toBe('Forbidden');
    // The same refusal by the identity sign-in.
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, over)).status).toBe(403);
  });

  it('Sec-Fetch-Site may be absent; a JSON content type may name utf-8', async () => {
    const s = await serve(true);
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, { 'Sec-Fetch-Site': null })).status).toBe(200);
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, { 'Content-Type': 'application/json; charset=utf-8' })).status).toBe(200);
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, { 'Content-Type': 'Application/JSON;charset=UTF-8' })).status).toBe(200);
  });

  it('the Host may be the name alone or the name with :443, and no other port (PR131-07)', async () => {
    const s = await serve(true);
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, { Host: NAME })).status).toBe(200);
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, { Host: `${NAME}:443` })).status).toBe(200);
    // With :443 on the Host, the Origin is still the name with no port: a browser leaves the default port out.
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, { Host: `${NAME}:443`, Origin: `${ORIGIN}:443` })).status).toBe(403);
    // Any other form is refused. By the password sign-in the Host rule is what refuses it (403); by the identity sign-in the
    // identity is not taken for such a Host at all, so the answer is the sign-in's (401). Neither reaches the route.
    const key: Headers = { 'Tailscale-User-Login': null, Authorization: basicOf(s.handle.key) };
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, { ...key, Host: `${NAME}:443` })).status).toBe(200);
    for (const host of [`${NAME}:80`, `${NAME}:8443`, `${NAME}:${s.port}`, `${NAME}:`, `${NAME}.`]) {
      expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, { ...key, Host: host })).status, host).toBe(403);
      expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, { Host: host })).status, host).toBe(401);
    }
    // A whole check with the :443 form.
    const challenge = (await phonePost(s.port, CHECK_BEGIN_PATH, {}, { Host: `${NAME}:443` })).json['challenge'] as string;
    const done = await phonePost(s.port, CHECK_FINISH_PATH, fieldsOfAssertion(challenge, s.phone.assertion(bytesOf(challenge))), { Host: `${NAME}:443` });
    expect(done.json).toMatchObject({ ok: true, decided: false });
  });

  it('two Content-Type headers are refused, whichever comes first, sent as raw bytes on the socket (PK1-G3)', async () => {
    const s = await serve(true);
    const body = '{}';
    const request = (types: readonly string[]): string =>
      ['POST /phone/check/begin HTTP/1.1', `Host: ${NAME}`, `Tailscale-User-Login: ${OWNER}`, `Origin: ${ORIGIN}`, 'Sec-Fetch-Site: same-origin', ...types.map((t) => `Content-Type: ${t}`), `Content-Length: ${body.length}`, 'Connection: close', '', body].join('\r\n');
    // One header, sent the same raw way, passes: so a refusal below is for the second header and nothing else.
    expect((await rawRequest(s.port, request(['application/json']), 5_000)).status).toBe(200);
    for (const types of [
      ['application/json', 'text/plain'],
      ['text/plain', 'application/json'],
      ['application/json', 'application/json'],
      ['application/json', 'application/x-www-form-urlencoded'],
    ]) {
      const answered = await rawRequest(s.port, request(types), 5_000);
      expect(answered.status, types.join(' + ')).toBe(403);
      expect(answered.ms).toBeLessThan(3_000);
    }
    expect((await rawRequest(s.port, request([]), 5_000)).status).toBe(403);
  });

  it('the loopback form of the Host is refused for a phone POST, though the page answers to it with the password', async () => {
    const s = await serve(true);
    const key = basicOf(s.handle.key);
    expect((await send(s.port, 'GET', '/phone/check', { Host: `127.0.0.1:${s.port}`, Authorization: key })).status).toBe(200);
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, { Host: NAME, 'Tailscale-User-Login': null, Authorization: key })).status).toBe(200);
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, { Host: `127.0.0.1:${s.port}`, 'Tailscale-User-Login': null, Authorization: key })).status).toBe(403);
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, { Host: `127.0.0.1:${s.port}`, 'Tailscale-User-Login': null, Authorization: key, Origin: `http://127.0.0.1:${s.port}` })).status).toBe(403);
  });

  it('a body of exactly 16 KiB is read; one byte more is refused', async () => {
    const s = await serve(true);
    expect(MAX_PHONE_JSON_BYTES).toBe(16 * 1024);
    const wrap = '{"pad":""}'.length;
    const exact = `{"pad":"${'a'.repeat(MAX_PHONE_JSON_BYTES - wrap)}"}`;
    expect(Buffer.byteLength(exact)).toBe(MAX_PHONE_JSON_BYTES);
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, {}, exact)).status).toBe(200);
    const over = `{"pad":"${'a'.repeat(MAX_PHONE_JSON_BYTES - wrap + 1)}"}`;
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, {}, over)).status).toBe(403);
  });

  it.each([
    ['text that is not JSON', 'challenge=abc'],
    ['a JSON list', '[]'],
    ['a JSON string', '"begin"'],
    ['JSON null', 'null'],
    ['an empty body', ''],
    ['bytes that are not UTF-8', Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d])],
  ] as const)('%s is refused', async (_name, raw) => {
    const s = await serve(true);
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, {}, '{}')).status).toBe(200);
    expect((await phonePost(s.port, CHECK_BEGIN_PATH, {}, {}, raw)).status).toBe(403);
  });

  it('a refusal by the guard comes BEFORE the body is read: it does not wait for a body that never arrives', async () => {
    const s = await serve(true);
    const lines = (origin: string): string => ['POST /phone/check/begin HTTP/1.1', `Host: ${NAME}`, `Tailscale-User-Login: ${OWNER}`, `Origin: ${origin}`, 'Sec-Fetch-Site: same-origin', 'Content-Type: application/json', 'Content-Length: 100', '', ''].join('\r\n');
    const refused = await rawRequest(s.port, lines(`https://${OTHER_NAME}`), 5_000);
    expect(refused.status).toBe(403);
    expect(refused.ms).toBeLessThan(3_000);
    // The passing headers, with the same missing body, get no answer in that time: that request IS waiting for its body.
    const waiting = await rawRequest(s.port, lines(ORIGIN), 1_500);
    expect(waiting.status).toBe(0);
  });

  it('a body that stops arriving is given up after the read time limit', async () => {
    const s = await serve(true);
    const text = ['POST /phone/check/begin HTTP/1.1', `Host: ${NAME}`, `Tailscale-User-Login: ${OWNER}`, `Origin: ${ORIGIN}`, 'Content-Type: application/json', 'Content-Length: 100', '', '{"a":'].join('\r\n');
    const late = await rawRequest(s.port, text, 20_000);
    expect(late.status).toBe(403);
    expect(late.ms).toBeGreaterThan(8_000);
  });
});

describe('the check', () => {
  it('a phone that holds the key is verified, nothing is decided, and the page is told what the phone reported', async () => {
    const s = await serve(true);
    const challenge = await begin(s.port);
    const done = await phonePost(s.port, CHECK_FINISH_PATH, fieldsOfAssertion(challenge, s.phone.assertion(bytesOf(challenge))));
    expect(done.status).toBe(200);
    expect(done.json).toEqual({ ok: true, decided: false, userVerified: true, backupEligible: true, backupState: true, counterZero: true });
  });

  it('a device-bound key reports no backup, and a counter that is not zero', async () => {
    const phone = new SoftPhone(NAME, UP | UV);
    phone.signCount = 4;
    const s = await serve(true, sharedWorld(), phone);
    const challenge = await begin(s.port);
    const done = await phonePost(s.port, CHECK_FINISH_PATH, fieldsOfAssertion(challenge, phone.assertion(bytesOf(challenge))));
    expect(done.json).toEqual({ ok: true, decided: false, userVerified: true, backupEligible: false, backupState: false, counterZero: false });
  });

  it('the counter must rise once it is not zero; the last value is kept in memory only', async () => {
    const phone = new SoftPhone();
    const s = await serve(true, sharedWorld(), phone);
    const go = async (count: number): Promise<Record<string, unknown>> => {
      const challenge = await begin(s.port);
      return (await phonePost(s.port, CHECK_FINISH_PATH, fieldsOfAssertion(challenge, phone.assertion(bytesOf(challenge), { signCount: count })))).json;
    };
    expect(await go(0)).toMatchObject({ ok: true, counterZero: true });
    expect(await go(5)).toMatchObject({ ok: true, counterZero: false });
    expect(await go(5)).toEqual({ ok: false, problem: 'counter' });
    expect(await go(0)).toEqual({ ok: false, problem: 'counter' });
    expect(await go(6)).toMatchObject({ ok: true });
  });

  it('a challenge is answered once: the same answer sent again is refused', async () => {
    const s = await serve(true);
    const challenge = await begin(s.port);
    const fields = fieldsOfAssertion(challenge, s.phone.assertion(bytesOf(challenge)));
    expect((await phonePost(s.port, CHECK_FINISH_PATH, fields)).json).toMatchObject({ ok: true });
    const again = await phonePost(s.port, CHECK_FINISH_PATH, fields);
    expect(again.status).toBe(400);
    expect(again.json).toEqual({ ok: false, problem: 'challenge' });
  });

  it('a challenge is spent BEFORE verification: after a failed answer, a good answer to the same challenge is refused', async () => {
    const s = await serve(true);
    const challenge = await begin(s.port);
    const bad = await phonePost(s.port, CHECK_FINISH_PATH, fieldsOfAssertion(challenge, s.phone.assertion(bytesOf(challenge), { signWith: new SoftPhone().privateKey })));
    expect(bad.json).toEqual({ ok: false, problem: 'signature' });
    const good = await phonePost(s.port, CHECK_FINISH_PATH, fieldsOfAssertion(challenge, s.phone.assertion(bytesOf(challenge))));
    expect(good.json).toEqual({ ok: false, problem: 'challenge' });
  });

  it('a challenge the computer did not make is refused, though the phone signed it', async () => {
    const s = await serve(true);
    await begin(s.port);
    const own = Buffer.alloc(32, 0x42);
    const done = await phonePost(s.port, CHECK_FINISH_PATH, fieldsOfAssertion(b64(own), s.phone.assertion(own)));
    expect(done.json).toEqual({ ok: false, problem: 'challenge' });
  });

  it('a challenge is made on POST only: a GET of the begin path makes none', async () => {
    const s = await serve(true);
    const got = await send(s.port, 'GET', CHECK_BEGIN_PATH, ownerGet());
    expect(got.status).toBe(404);
    expect(got.body).not.toContain('challenge');
  });

  it('a restart loses every waiting challenge', async () => {
    const world = checkoutWithInbox();
    const phone = new SoftPhone();
    const first = await serve(true, world, phone);
    const challenge = await begin(first.port);
    await first.handle.close();
    const second = await serve(true, world, phone);
    const done = await phonePost(second.port, CHECK_FINISH_PATH, fieldsOfAssertion(challenge, phone.assertion(bytesOf(challenge))));
    expect(done.json).toEqual({ ok: false, problem: 'challenge' });
  });

  it('at most eight challenges wait: a ninth drops the oldest, which is then refused', async () => {
    const s = await serve(true);
    const made: string[] = [];
    for (let i = 0; i < 9; i += 1) made.push(await begin(s.port));
    expect(new Set(made).size).toBe(9);
    const answer = async (c: string): Promise<Record<string, unknown>> => (await phonePost(s.port, CHECK_FINISH_PATH, fieldsOfAssertion(c, s.phone.assertion(bytesOf(c))))).json;
    expect(await answer(made[0] as string)).toEqual({ ok: false, problem: 'challenge' });
    expect(await answer(made[1] as string)).toMatchObject({ ok: true });
    expect(await answer(made[8] as string)).toMatchObject({ ok: true });
  });

  it('a challenge lives two minutes', () => {
    const phone = new SoftPhone();
    const clock = { t: 5_000_000 };
    const routes = createPhoneCheck(phone.record(), { clock: () => clock.t });
    const go = (after: number): Record<string, unknown> => {
      const challenge = routes.post(CHECK_BEGIN_PATH, {}).json['challenge'] as string;
      clock.t += after;
      return routes.post(CHECK_FINISH_PATH, fieldsOfAssertion(challenge, phone.assertion(bytesOf(challenge)))).json;
    };
    expect(go(119_999)).toMatchObject({ ok: true });
    expect(go(120_000)).toEqual({ ok: false, problem: 'challenge' });
  });

  it('a challenge made for enrolment is not accepted by the check, and the check label is its own', () => {
    const phone = new SoftPhone();
    const check = createPhoneCheck(phone.record());
    const enrol = createPhoneEnrol(NAME);
    const foreign = enrol.routes.post(ENROL_BEGIN_PATH, {}).json['challenge'] as string;
    expect(check.post(CHECK_FINISH_PATH, fieldsOfAssertion(foreign, phone.assertion(bytesOf(foreign)))).json).toEqual({ ok: false, problem: 'challenge' });
  });

  it.each([
    ['another origin', { origin: `https://${OTHER_NAME}` }, 'origin'],
    ['the type of a create', { type: 'webauthn.create' }, 'type'],
    ['crossOrigin true', { crossOrigin: true }, 'cross-origin'],
    ['a topOrigin', { topOrigin: ORIGIN }, 'top-origin'],
    ['another credential id', { credentialId: Buffer.alloc(20, 1) }, 'credential-id'],
    ['the hash of another name', { rpId: OTHER_NAME }, 'rp-id'],
    ['user present clear', { flags: UV | 0x08 | 0x10 }, 'user-present'],
    ['user verified clear', { flags: UP | 0x08 | 0x10 }, 'user-verified'],
    ['backup eligible unlike the record', { flags: UP | UV }, 'backup-eligible'],
    ['the attested flag set', { flags: UP | UV | 0x08 | 0x10 | 0x40 }, 'attested-flag'],
    ['a byte after the 37', { trailing: Buffer.from([1]) }, 'auth-data-length'],
  ] as const)('over the wire, %s is refused and named', async (_name, tweak, problem) => {
    const s = await serve(true);
    const challenge = await begin(s.port);
    const done = await phonePost(s.port, CHECK_FINISH_PATH, fieldsOfAssertion(challenge, s.phone.assertion(bytesOf(challenge), tweak)));
    expect(done.status).toBe(400);
    expect(done.json).toEqual({ ok: false, problem });
  });

  it('the key of another phone is refused', async () => {
    const s = await serve(true);
    const thief = new SoftPhone();
    const challenge = await begin(s.port);
    const done = await phonePost(s.port, CHECK_FINISH_PATH, fieldsOfAssertion(challenge, thief.assertion(bytesOf(challenge), { credentialId: s.phone.credentialId })));
    expect(done.json).toEqual({ ok: false, problem: 'signature' });
  });

  it.each([
    ['a missing field', (f: Record<string, string>) => ({ ...f, signature: undefined })],
    ['a field that is not text', (f: Record<string, string>) => ({ ...f, signature: 7 })],
    ['a padded field', (f: Record<string, string>) => ({ ...f, clientDataJSON: `${f['clientDataJSON'] ?? ''}=` })],
    ['a signature over its cap', (f: Record<string, string>) => ({ ...f, signature: b64(Buffer.alloc(129, 1)) })],
    ['client data over its cap', (f: Record<string, string>) => ({ ...f, clientDataJSON: b64(Buffer.alloc(2049, 0x20)) })],
    ['authenticator data over its cap', (f: Record<string, string>) => ({ ...f, authenticatorData: b64(Buffer.alloc(2049, 1)) })],
    ['a challenge that is not 32 bytes or fewer', (f: Record<string, string>) => ({ ...f, challenge: b64(Buffer.alloc(33, 1)) })],
  ] as const)('%s is refused as a size problem, and the challenge is not spent by it', async (_name, change) => {
    const s = await serve(true);
    const challenge = await begin(s.port);
    const fields = fieldsOfAssertion(challenge, s.phone.assertion(bytesOf(challenge)));
    const bad = await phonePost(s.port, CHECK_FINISH_PATH, change(fields) as Record<string, unknown>);
    expect(bad.status).toBe(400);
    expect(bad.json).toEqual({ ok: false, problem: 'size' });
    expect((await phonePost(s.port, CHECK_FINISH_PATH, fields)).json).toMatchObject({ ok: true });
  });

  it('no answer of the check carries the fingerprint, the key or the login', async () => {
    const s = await serve(true);
    const challenge = await begin(s.port);
    const bodies = [
      (await send(s.port, 'GET', '/', ownerGet())).body,
      (await send(s.port, 'GET', '/phone/check', ownerGet())).body,
      (await phonePost(s.port, CHECK_FINISH_PATH, fieldsOfAssertion(challenge, s.phone.assertion(bytesOf(challenge))))).reply.body,
    ].join('\n');
    for (const secret of [fingerprintDigits(s.phone.spki), fingerprintShown(s.phone.spki), b64(s.phone.spki), OWNER, s.file]) expect(bodies).not.toContain(secret);
  });
});
