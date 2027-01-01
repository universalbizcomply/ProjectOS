/**
 * The HTTP layer of `projectos ui serve`. It is the ONLY gate in front of the page and the note flow, and it judges every
 * request in this order, with nothing done before an earlier check passes:
 *
 *   1. THE OWNER'S IDENTITY (UI-5b), READ-ONLY INSTANCE ONLY: when the instance has a tailnet name AND an owner login, and the
 *      request has exactly one Host header, in the tailnet name form, and exactly one `tailscale-user-login` header whose value
 *      is that login, the request is accepted WITHOUT a key. Step 2 is skipped for it, and it is then judged by steps 3 to 5 as
 *      usual (a note POST is refused at step 4). Any other case falls through to step 2. A request accepted here never reaches
 *      the key guard, so it is never counted toward, or refused by, the lockout. The lockout is skipped ONLY on this path: a
 *      request to the loopback address of the same instance, from the owner's own computer, is a key request like any other.
 *      UI-5c: a request accepted here whose Fetch Metadata headers say it was made by ANOTHER site, and not as a top-level navigation, is
 *      refused with 403 at once (see crossSiteSubrequest). The key is not read for it, and it is not counted by the lockout.
 *   2. THE KEY (auth.ts, N1): `Authorization: Basic` with user `owner` and the process key, for EVERY request that step 1 did not
 *      accept. Missing or wrong: 401 with an empty body. Too many wrong keys: 429 for the rest of the minute.
 *   3. THE HOST (N2): exactly one Host header, exactly `127.0.0.1:<port>`. `localhost` is refused, for reads as well. UI-4: a
 *      READ-ONLY instance (started with a tailnet name) also takes exactly that name or that name with `:443`. The ordinary
 *      instance refuses, after the key, any request with a proxy header (x-forwarded-*, forwarded, via, tailscale-*). Both
 *      instances listen on 127.0.0.1 only. A read-only instance refuses every note POST before the note flow is reached.
 *   4. THE ROUTE: GET and HEAD on "/" and the six fixed font paths; POST only on the two fixed note paths; anything else 405.
 *   5. THE POST GUARD (N3), for the note paths only: `Origin` must be exactly `http://127.0.0.1:<port>` (absent or `null`
 *      refused); `Sec-Fetch-Site`, when sent, must be `same-origin`; content type `application/x-www-form-urlencoded` with
 *      an optional `charset=utf-8` and nothing else; the body is read to at most 32 KiB, cut off mid-stream, with a read
 *      time limit; the form has exactly the one field its path takes. Any failure: 403, nothing written, no detail.
 *   PK-1, THE PHONE KEY ROUTES: they exist ONLY when the instance was given phone routes, which needs a tailnet name AND an
 *      owner login (a read-only instance). They are reached after steps 1 to 3, never before. A GET or HEAD of one of the fixed
 *      phone paths answers a fixed page or a fixed script. A POST to one of the fixed phone paths passes its own guard BEFORE
 *      any body is read: the Host in the tailnet name form, exactly one `Origin` equal to `https://<tailnet name>`,
 *      `Sec-Fetch-Site` (when sent, once) exactly `same-origin`, exactly one JSON content type, then a body of at most 16 KiB with the
 *      read time limit, which must be one JSON object. Any failure: 403, nothing done. The phone routes write no file and
 *      reach no inbox function; what a route does with a passing request is in src/phoneKey. Without phone routes this file
 *      behaves exactly as before: a read-only instance has no script and refuses every POST.
 *
 * Every response carries `Cache-Control: no-store`. The key is never in a response, a redirect or a log line. UI-5c: every
 * response a READ-ONLY instance writes also carries `Cross-Origin-Resource-Policy: same-origin` (the ordinary instance is
 * unchanged). A reply Node itself writes before this file is reached (a request it cannot parse, headers too large, a request
 * that timed out) carries neither.
 * The app (page.ts) decides what a page or a note says; this file decides only whether a request may reach it.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { fontRouteFor } from './fontData.js';
import { KeyGuard, newUiKey, sameSecret } from './auth.js';

export const UI_HOST = '127.0.0.1';
export const NOTE_REVIEW_PATH = '/note/review';
export const NOTE_SEND_PATH = '/note/send';
/** The largest form the page reads. A bigger body is cut off as it streams (N3). */
export const MAX_FORM_BYTES = 32 * 1024;
/** How long a form body may take to arrive. */
export const FORM_READ_MS = 10_000;

/**
 * The headers every response carries (UI-1 invariant 8). No CORS header is ever sent. UI-2a N4: the one change to the policy
 * is `form-action 'self'` (was 'none'): the note box may post to this server and nowhere else. No script.
 */
export const UI_SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
});

/**
 * PK-1: the policy of a phone key page, and of nothing else. It allows scripts from this same origin (any path on it) and
 * same-origin calls from them. That there is only ONE script per page is not the policy's doing: the route table serves one
 * fixed script for each phone page and no other script path exists. No form may be posted, no image or font is loaded, and
 * the page may not be framed. The main page keeps UI_SECURITY_HEADERS unchanged and so stays free of script.
 */
export const PHONE_PAGE_CSP = "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
/** PK-1: the largest JSON body a phone route reads. */
export const MAX_PHONE_JSON_BYTES = 16 * 1024;
const JSON_TYPE = /^application\/json(?:\s*;\s*charset=utf-8)?$/i;

/** Pages that carry a form send `same-origin`, so the browser sends a real Origin on the POST (N3). Fonts keep no-referrer. */
export const FORM_PAGE_HEADERS: Readonly<Record<string, string>> = Object.freeze({ 'Referrer-Policy': 'same-origin' });

const AUTH_CHALLENGE = { 'WWW-Authenticate': 'Basic realm="ProjectOS", charset="UTF-8"' };
const FORM_TYPE = /^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/i;

/**
 * UI-4: the one tailnet name a READ-ONLY instance may answer to, given with `--tailnet-name`. Two labels before `ts.net`, each
 * 1 to 63 lower-case letters, digits or inner hyphens, starting and ending with a letter or digit. Checked again at start.
 */
export const TAILNET_NAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.ts\.net$/;

/** UI-5b: the longest owner login accepted (`--tailnet-owner`). A login is an email-style name: one `@`, non-empty sides. */
export const OWNER_LOGIN_MAX = 254;
/** The header Tailscale Serve sets to the signed-in user's login. It is read only on the read-only instance (UI-5b). */
export const TAILSCALE_LOGIN_HEADER = 'tailscale-user-login';

/**
 * UI-5c (PR126-02): the only characters a login may be made of: the visible ASCII characters, U+0021 to U+007E, without the
 * comma. So no space, no tab, no C0 or C1 control, no DEL, no comma (a comma is how two header values are joined), and nothing
 * outside ASCII. Nothing outside ASCII is taken because Node hands a header value over one byte per character, so a login with
 * such a character could never equal the header Tailscale sends for it, and could equal the header of a different login.
 */
const OWNER_LOGIN_CHARS = /^[\u0021-\u002b\u002d-\u007e]+$/;

/**
 * UI-5b: why a `--tailnet-owner` value is refused, or null when it is usable. Plain words, and no part of the value is echoed.
 * Refused: not a string, empty, longer than OWNER_LOGIN_MAX, any character outside OWNER_LOGIN_CHARS, and anything other than
 * exactly one `@` with a non-empty part on each side.
 */
export function ownerLoginProblem(value: unknown): string | null {
  if (typeof value !== 'string') return '--tailnet-owner needs a login, for example owner@example.com';
  if (value.length === 0) return '--tailnet-owner must not be empty';
  if (value.length > OWNER_LOGIN_MAX) return `--tailnet-owner must be at most ${OWNER_LOGIN_MAX} characters`;
  if (!OWNER_LOGIN_CHARS.test(value)) {
    return '--tailnet-owner must be made of plain visible characters only: no spaces, no commas, no control characters, and no accented or non-English letters';
  }
  const parts = value.split('@');
  if (parts.length !== 2 || (parts[0] ?? '') === '' || (parts[1] ?? '') === '') {
    return '--tailnet-owner must be a login with exactly one @, for example owner@example.com, with text on both sides';
  }
  return null;
}

/** UI-5c (PR128-01): what the start-up lines show when the masked form would carry the whole login. It names nothing. */
export const OWNER_LOGIN_NOT_SHOWN = 'the owner login (not shown)';

/**
 * UI-5b: the login as the start-up lines may show it, because start-up output may be logged. The first character, then three
 * stars, then the `@` and the domain part (for example `o***@example.com`). The whole login is never printed. UI-5c (PR126-01,
 * PR128-01): for a login with only one to four stars before the `@`, or already of the masked shape, that form would equal the login or
 * contain it whole (`***@example.com` would be shown as `****@example.com`). So whenever the masked form contains the login,
 * the fixed words OWNER_LOGIN_NOT_SHOWN are returned instead, and no part of the login is shown.
 */
export function maskedOwnerLogin(login: string): string {
  const at = login.indexOf('@');
  const masked = `${login.slice(0, 1)}***${at < 0 ? '' : login.slice(at)}`;
  return masked.includes(login) ? OWNER_LOGIN_NOT_SHOWN : masked;
}

/**
 * DNS rebinding defence: the Host header must be exactly this server's loopback address and port. A read-only instance (UI-4,
 * a tailnet name given) also accepts exactly that name, or that name with `:443`. Exact string compare: the Host header is not
 * lower-cased or trimmed, so `<NAME>` is refused.
 */
export function hostAllowed(header: string | undefined, port: number, tailnetName?: string): boolean {
  if (typeof header !== 'string') return false;
  if (header === `${UI_HOST}:${port}`) return true;
  return tailnetName !== undefined && (header === tailnetName || header === `${tailnetName}:443`);
}

/** What the app answers for a note request or the page. `location` is a redirect; `html` is a page. */
export interface AppReply {
  readonly status: number;
  readonly html?: string;
  readonly location?: string;
}

/** The page and the note flow, as the HTTP layer sees them. `refuse` counts a refused request. */
export interface UiApp {
  /** The page. `takeNotice` is true for a GET the owner is shown the page by, and false for a HEAD (UI-2a M7). */
  html(takeNotice: boolean): Promise<string>;
  review(words: string): Promise<AppReply>;
  send(token: string): Promise<AppReply>;
  refuse(): void;
}

/** PK-1: a fixed page or the fixed script of a phone route. The body is a constant: nothing from a request or a file is put in it. */
export interface PhoneAsset {
  readonly kind: 'page' | 'script';
  readonly body: string;
}

/** PK-1: what a phone POST answers. Always a small JSON object. */
export interface PhoneReply {
  readonly status: number;
  readonly json: Readonly<Record<string, unknown>>;
}

/**
 * PK-1: the phone key routes, as the HTTP layer sees them. The layer decides only whether a request may reach them; what
 * they check is in src/phoneKey. `post` is called only with a body that passed the POST guard and parsed as one JSON object.
 */
export interface PhoneRoutes {
  asset(path: string): PhoneAsset | undefined;
  takesPost(path: string): boolean;
  post(path: string, body: Readonly<Record<string, unknown>>): PhoneReply;
}

export interface UiServerOptions {
  readonly port: number;
  /** Only the loopback address is accepted; anything else is refused before a socket is opened. */
  readonly host?: string;
  readonly app: UiApp;
  /** UI-4: the tailnet name the page also answers to (`--tailnet-name`). Absent: loopback Host only. Checked against TAILNET_NAME_PATTERN. */
  readonly tailnetName?: string | undefined;
  /** UI-5b: the owner's login (`--tailnet-owner`). Valid only with tailnetName; checked by ownerLoginProblem. Absent: the key only. */
  readonly tailnetOwner?: string | undefined;
  /** PK-1: the phone key routes. Valid only with tailnetName AND tailnetOwner. Absent: no script, and every POST refused as before. */
  readonly phone?: PhoneRoutes | undefined;
  /** PK-1: serve the phone routes and NOTHING else (the enrol command). Valid only with `phone`. The page and fonts answer 404. */
  readonly phoneOnly?: boolean;
  /** The key. Tests pass one; the command makes a new one per process. */
  readonly key?: string;
  /** The clock the wrong-key window is measured by. */
  readonly clock?: () => number;
}

export interface UiHandle {
  readonly host: string;
  readonly port: number;
  readonly url: string;
  /** The process key. Held in memory only: the command prints it once, and nothing else reads it. */
  readonly key: string;
  close(): Promise<void>;
}

const TEXT = 'text/plain; charset=utf-8';

/** Every status the gate answers a refused request with. Each one is counted once, when it is written (UI-2a M10). */
const REFUSED_STATUSES: ReadonlySet<number> = new Set([401, 403, 404, 405, 429]);

/**
 * Count every refusal the server writes, whatever the route: no key, wrong key, locked, wrong host, wrong method, a write
 * guard, an unknown path. The count is taken as the status is written, so it is in place before the reply reaches anyone.
 */
function countRefusals(res: ServerResponse, app: UiApp): void {
  const original = res.writeHead.bind(res) as unknown as (status: number, ...rest: unknown[]) => ServerResponse;
  res.writeHead = ((status: number, ...rest: unknown[]) => {
    if (REFUSED_STATUSES.has(status)) app.refuse();
    return original(status, ...rest);
  }) as unknown as typeof res.writeHead;
}

/** The lower-cased header names, as the client sent them. req.rawHeaders keeps every copy, so a repeated name is seen. */
function rawNames(req: IncomingMessage): string[] {
  const names: string[] = [];
  for (let i = 0; i < req.rawHeaders.length; i += 2) names.push((req.rawHeaders[i] ?? '').toLowerCase());
  return names;
}

/**
 * UI-4 (R5): how many Host headers a request carries, counted from the raw header list (name, value, name, value, ...). The
 * name is compared without regard to case, so `host`, `HOST` and `hOsT` all count. The gate needs exactly one.
 */
export function countHostHeaders(rawHeaders: readonly string[]): number {
  let count = 0;
  for (let i = 0; i < rawHeaders.length; i += 2) {
    if ((rawHeaders[i] ?? '').toLowerCase() === 'host') count += 1;
  }
  return count;
}

function hostHeaderCount(req: IncomingMessage): number {
  return countHostHeaders(req.rawHeaders);
}

/**
 * UI-4 (R6): headers a proxy or a Tailscale client adds. The ordinary instance refuses any request that carries one. The
 * rule is fail-closed: every `x-forwarded-*` name (not only the three best known), `forwarded`, `via`, and every `tailscale-*`.
 */
const PROXY_HEADER_NAMES: ReadonlySet<string> = new Set(['forwarded', 'via']);
export function isProxyHeaderName(name: string): boolean {
  const n = name.toLowerCase();
  return PROXY_HEADER_NAMES.has(n) || n.startsWith('x-forwarded-') || n.startsWith('tailscale-');
}
function carriesProxyHeader(req: IncomingMessage): boolean {
  return rawNames(req).some((n) => isProxyHeaderName(n));
}

/**
 * UI-5b: the owner's identity, as Tailscale Serve reports it. It counts ONLY on the read-only instance, and only when ALL hold:
 * the Host is the tailnet name form (never the loopback form); there is exactly one Host header; there is exactly one raw
 * `tailscale-user-login` header, so a duplicate or a comma-joined value is refused; and its value equals the owner login
 * exactly, compared in constant time as the key is. Anything else is false, and the request goes on to the key check as before.
 */
function ownerSignedIn(req: IncomingMessage, ctx: Ctx): boolean {
  if (ctx.tailnetName === undefined || ctx.ownerLogin === undefined) return false;
  const host = req.headers.host;
  if (host !== ctx.tailnetName && host !== `${ctx.tailnetName}:443`) return false;
  if (hostHeaderCount(req) !== 1) return false;
  let seen = 0;
  let value: string | undefined;
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    if ((req.rawHeaders[i] ?? '').toLowerCase() === TAILSCALE_LOGIN_HEADER) {
      seen += 1;
      value = req.rawHeaders[i + 1];
    }
  }
  if (seen !== 1 || value === undefined) return false;
  return sameSecret(value, ctx.ownerLogin);
}

/**
 * UI-5c (UI5B-2): true when the request's Fetch Metadata headers say it was made by ANOTHER site and is not a top-level
 * navigation to the page. It reads three request headers and nothing else: it does not know, and does not try to tell, what
 * kind of client sent them. It is asked ONLY for a request the owner's identity has just accepted (step 1), so a request on
 * the key path is never refused by it, whatever these headers say. The exact rule is:
 *
 *   - `Sec-Fetch-Site` absent: false. Any request without the header, from any client, is judged as before UI-5c.
 *   - `Sec-Fetch-Site` exactly `same-origin` (the page's own fonts and its timed refresh) or exactly `none` (a typed address,
 *     a bookmark, a home-screen icon): false.
 *   - ANY other value (`cross-site`, `same-site`, a value repeated and so joined with a comma, an unknown word): true, UNLESS
 *     `Sec-Fetch-Mode` is exactly `navigate` AND `Sec-Fetch-Dest` is exactly `document`. That one exception is a link to the
 *     page followed from another site or another app, which opens it as the top-level page and must keep working.
 *
 * So, on the identity path, a request a browser sends for an image, script, style, fetch or frame that another site points
 * at this page, carrying these headers, gets 403 and builds nothing. A form on
 * another site that opens this page as the top-level page is a navigation, so it is NOT refused here: a GET gets the page,
 * which the other site cannot read, and a POST is refused by the later steps (405, or 403 for a note), as before UI-5c.
 * `same-site` is refused with `cross-site` because same site is not same origin: a browser may report a page served by
 * another machine on the tailnet as `same-site`. In a browser that sends these headers a page cannot change them. A client
 * that chooses its own headers can send any values or none, and this rule is not a defence against one (that is UI5B-R1).
 * A request refused here stays refused even when it also carries the right key: the key is not read for it.
 */
export function crossSiteSubrequest(req: IncomingMessage): boolean {
  const site = req.headers['sec-fetch-site'];
  if (site === undefined || site === 'same-origin' || site === 'none') return false;
  return !(req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document');
}

/** UI-5c: the one header a read-only instance adds to every response it writes. Another site cannot load the response as a resource. */
export const READ_ONLY_RESOURCE_POLICY: readonly [string, string] = ['Cross-Origin-Resource-Policy', 'same-origin'];

function reply(res: ServerResponse, status: number, type: string, body: string | Buffer, head: boolean, extra: Readonly<Record<string, string>> = {}): void {
  res.writeHead(status, { ...UI_SECURITY_HEADERS, 'Content-Type': type, 'Content-Length': Buffer.byteLength(body), ...extra });
  res.end(head ? undefined : body);
}

function replyApp(res: ServerResponse, app: AppReply, head: boolean): void {
  if (app.location !== undefined) {
    res.writeHead(app.status, { ...UI_SECURITY_HEADERS, ...FORM_PAGE_HEADERS, Location: app.location, 'Content-Length': 0 });
    res.end();
    return;
  }
  const body = app.html ?? '';
  res.writeHead(app.status, { ...UI_SECURITY_HEADERS, ...FORM_PAGE_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(head ? undefined : body);
}

/** One form field: its name and its value, each decoded from bytes. */
export type FormFields = readonly (readonly [string, string])[];

/**
 * A form field's bytes as text, or null when they are not valid UTF-8 (fatal: nothing is replaced). `ignoreBOM` keeps a
 * leading U+FEFF in the text instead of dropping it, so the words check sees every character the browser sent.
 */
function decodeField(bytes: Buffer): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * One field's escapes undone to BYTES: '+' is a space, '%XX' is one byte. A '%' that is not followed by two hex digits (a
 * truncated or malformed escape) makes the whole field null. Nothing is replaced (UI-2a F1).
 */
function unescapeField(raw: Buffer): Buffer | null {
  const out: number[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const b = raw[i] as number;
    if (b === 0x2b) {
      out.push(0x20);
    } else if (b === 0x25) {
      const hex = raw.subarray(i + 1, i + 3).toString('latin1');
      if (!/^[0-9A-Fa-f]{2}$/.test(hex)) return null;
      out.push(Number.parseInt(hex, 16));
      i += 2;
    } else {
      out.push(b);
    }
  }
  return Buffer.from(out);
}

/**
 * A urlencoded form body, parsed here and not by URLSearchParams (UI-2a F1): split on the ASCII '&' and '=' bytes (they never
 * sit inside a UTF-8 sequence), undo the escapes to bytes, and decode each name and value strictly. Any malformed escape or
 * invalid UTF-8 returns null: the request is refused, and no field is changed. An empty part is skipped, as before.
 */
export function parseForm(body: Buffer): FormFields | null {
  const parts: Buffer[] = [];
  let start = 0;
  for (let i = 0; i <= body.length; i += 1) {
    if (i === body.length || body[i] === 0x26) {
      parts.push(body.subarray(start, i));
      start = i + 1;
    }
  }
  const fields: (readonly [string, string])[] = [];
  for (const part of parts) {
    if (part.length === 0) continue;
    const eq = part.indexOf(0x3d);
    const nameBytes = unescapeField(eq < 0 ? part : part.subarray(0, eq));
    const valueBytes = unescapeField(eq < 0 ? Buffer.alloc(0) : part.subarray(eq + 1));
    if (nameBytes === null || valueBytes === null) return null;
    const name = decodeField(nameBytes);
    const value = decodeField(valueBytes);
    if (name === null || value === null) return null;
    fields.push([name, value]);
  }
  return fields;
}

/**
 * The form body, read as it streams. Past the size cap or the time limit the read stops and the result is null: the body is
 * never read further, and the request is refused. A body that does not parse strictly is null too.
 */
function readForm(req: IncomingMessage): Promise<FormFields | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const done = (value: FormFields | null): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onFail);
      req.removeListener('close', onFail);
      req.pause();
      resolve(value);
    };
    function onData(chunk: Buffer): void {
      size += chunk.length;
      if (size > MAX_FORM_BYTES) {
        done(null);
        return;
      }
      chunks.push(chunk);
    }
    function onEnd(): void {
      // UI-2a M8 and F1: a body with an invalid or malformed escape, or invalid UTF-8, is refused and never altered.
      done(parseForm(Buffer.concat(chunks)));
    }
    function onFail(): void {
      done(null);
    }
    timer = setTimeout(() => done(null), FORM_READ_MS);
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onFail);
    req.on('close', onFail);
    req.resume();
  });
}

interface Ctx {
  readonly app: UiApp;
  readonly guard: KeyGuard;
  readonly tailnetName?: string | undefined;
  readonly ownerLogin?: string | undefined;
  readonly phone?: PhoneRoutes | undefined;
  readonly phoneOnly: boolean;
}

/** Every raw value a request carries for one header name, whatever the case of the name, in the order sent. Nothing is joined. */
function rawHeaderValues(req: IncomingMessage, name: string): string[] {
  const values: string[] = [];
  for (let i = 0; i < req.rawHeaders.length; i += 2) if ((req.rawHeaders[i] ?? '').toLowerCase() === name) values.push(req.rawHeaders[i + 1] ?? '');
  return values;
}

/**
 * A request body of at most `max` bytes, read as it streams, or null: past the cap or the time limit the read stops and the
 * body is never read further.
 */
function readBody(req: IncomingMessage, max: number): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const done = (value: Buffer | null): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onFail);
      req.removeListener('close', onFail);
      req.pause();
      resolve(value);
    };
    function onData(chunk: Buffer): void {
      size += chunk.length;
      if (size > max) {
        done(null);
        return;
      }
      chunks.push(chunk);
    }
    function onEnd(): void {
      done(Buffer.concat(chunks));
    }
    function onFail(): void {
      done(null);
    }
    timer = setTimeout(() => done(null), FORM_READ_MS);
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onFail);
    req.on('close', onFail);
    req.resume();
  });
}

/** PK-1: one JSON object from body bytes (strict UTF-8), or null. An array, a string, a number or `null` is not an object. */
export function parseJsonObject(body: Buffer): Readonly<Record<string, unknown>> | null {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body);
  } catch {
    return null;
  }
  try {
    const data: unknown = JSON.parse(text);
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
    return data as Readonly<Record<string, unknown>>;
  } catch {
    return null;
  }
}

/**
 * PK-1, THE PHONE POST GUARD. Every check is made BEFORE any body is read, in this order: the Host is the tailnet name form
 * (never the loopback form); exactly one `Origin` header, equal to `https://<tailnet name>`; `Sec-Fetch-Site` sent at most
 * once and, when sent, exactly `same-origin`; exactly one content type header, and it JSON. Then the body: at most MAX_PHONE_JSON_BYTES, within the
 * read time limit, one JSON object. Any failure is 403 with no detail, and the route is not called.
 *
 * WHAT PASSING SHOWS: the request satisfies these checks on its headers and body. A browser sets `Origin` and
 * `Sec-Fetch-Site` itself and a page cannot forge them, so this stops other sites' pages. A client that is not a browser can
 * send any headers it likes; for that client the guard shows nothing, and what holds is the sign-in before it and the
 * signature check after it.
 */
async function postPhone(req: IncomingMessage, res: ServerResponse, path: string, phone: PhoneRoutes, tailnetName: string): Promise<void> {
  const refuse = (): void => {
    reply(res, 403, TEXT, 'Forbidden', false, { Connection: 'close' });
  };
  const host = req.headers.host;
  if (host !== tailnetName && host !== `${tailnetName}:443`) return refuse();
  const origins = rawHeaderValues(req, 'origin');
  if (origins.length !== 1) return refuse();
  if (origins[0] !== `https://${tailnetName}`) return refuse();
  const sites = rawHeaderValues(req, 'sec-fetch-site');
  if (sites.length > 1) return refuse();
  if (sites.length === 1 && sites[0] !== 'same-origin') return refuse();
  // PK1-G3: exactly one Content-Type, read from the raw headers like the two above (Node keeps only the first of several).
  const types = rawHeaderValues(req, 'content-type');
  if (types.length !== 1 || !JSON_TYPE.test((types[0] ?? '').trim())) return refuse();
  const bytes = await readBody(req, MAX_PHONE_JSON_BYTES);
  if (bytes === null) return refuse();
  const body = parseJsonObject(bytes);
  if (body === null) return refuse();
  const answered = phone.post(path, body);
  return reply(res, answered.status, 'application/json; charset=utf-8', JSON.stringify(answered.json), false);
}

async function postNote(req: IncomingMessage, res: ServerResponse, path: string, port: number, ctx: Ctx): Promise<void> {
  const refuse = (): void => {
    reply(res, 403, TEXT, 'Forbidden', false, { Connection: 'close' });
  };
  if (req.headers.origin !== `http://${UI_HOST}:${port}`) return refuse();
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') return refuse();
  const type = req.headers['content-type'];
  if (typeof type !== 'string' || !FORM_TYPE.test(type.trim())) return refuse();
  const form = await readForm(req);
  if (form === null) return refuse();
  // Exactly one field, with the name this route takes. A repeated field is two entries, so it is refused too.
  const keys = form.map(([name]) => name);
  const field = (name: string): string => form.find(([k]) => k === name)?.[1] ?? '';
  if (path === NOTE_REVIEW_PATH) {
    if (keys.length !== 1 || keys[0] !== 'words') return refuse();
    return replyApp(res, await ctx.app.review(field('words')), false);
  }
  if (keys.length !== 1 || keys[0] !== 'token') return refuse();
  return replyApp(res, await ctx.app.send(field('token')), false);
}

async function answer(server: Server, req: IncomingMessage, res: ServerResponse, ctx: Ctx): Promise<void> {
  const head = req.method === 'HEAD';
  // The port is the one the socket is bound to, read from the server. A socket with no address answers 503, never throws.
  const address = server.address();
  if (address === null || typeof address === 'string') return reply(res, 503, TEXT, 'Unavailable', head);
  const port = address.port;

  // 1. THE OWNER'S IDENTITY (UI-5b, read-only instance only). An accepted request skips the key guard entirely, so it is neither
  // counted nor refused by the lockout. Anything else falls through to the key, exactly as before.
  if (ownerSignedIn(req, ctx)) {
    // UI-5c: a request whose Fetch Metadata headers mark it as another site's subrequest is refused here (see crossSiteSubrequest). Nothing is built, the key is not read
    // (no key prompt is sent), and the key guard is not touched, so the refusal is not counted toward the lockout.
    if (crossSiteSubrequest(req)) return reply(res, 403, TEXT, 'Forbidden', head);
  } else {
    // 2. THE KEY, for every request. A refusal has no body and names no reason beyond the status.
    const verdict = ctx.guard.check(req.headers.authorization);
    if (verdict === 'locked') {
      return reply(res, 429, TEXT, 'Too many attempts. Wait a minute.', head, { 'Retry-After': '60' });
    }
    if (verdict === 'missing') return reply(res, 401, TEXT, '', head, AUTH_CHALLENGE);
    if (verdict === 'wrong') {
      return reply(res, 401, TEXT, '', head, AUTH_CHALLENGE);
    }
  }

  // 3. THE HOST: exactly one Host header, and it must be allowed. The ordinary instance also refuses any proxy header (UI-4).
  if (hostHeaderCount(req) !== 1 || !hostAllowed(req.headers.host, port, ctx.tailnetName)) {
    return reply(res, 403, TEXT, 'Forbidden', head);
  }
  if (ctx.tailnetName === undefined && carriesProxyHeader(req)) {
    return reply(res, 403, TEXT, 'Forbidden', head);
  }

  // 4. THE ROUTE.
  const path = (req.url ?? '').split('?')[0] ?? '';
  const method = req.method ?? '';
  // PK-1: the phone key routes, only on an instance that was given them (a tailnet name and an owner login are then set).
  if (ctx.phone !== undefined && ctx.tailnetName !== undefined) {
    if (method === 'POST' && ctx.phone.takesPost(path)) return postPhone(req, res, path, ctx.phone, ctx.tailnetName);
    if (method === 'GET' || method === 'HEAD') {
      const asset = ctx.phone.asset(path);
      if (asset !== undefined) {
        return asset.kind === 'script'
          ? reply(res, 200, 'text/javascript; charset=utf-8', asset.body, head)
          : reply(res, 200, 'text/html; charset=utf-8', asset.body, head, { 'Content-Security-Policy': PHONE_PAGE_CSP });
      }
      // The enrol command serves the phone routes and nothing else: no page, no font.
      if (ctx.phoneOnly) return reply(res, 404, TEXT, 'Not found', head);
    }
  }
  if (method === 'POST') {
    if (path !== NOTE_REVIEW_PATH && path !== NOTE_SEND_PATH) {
      return reply(res, 405, TEXT, 'Method Not Allowed', false, { Allow: 'GET, HEAD' });
    }
    // UI-4: a read-only instance takes no note at all. Refused here, before the note flow is reached, whatever the headers.
    if (ctx.tailnetName !== undefined) {
      return reply(res, 403, TEXT, 'Forbidden', false, { Connection: 'close' });
    }
    // 5. THE POST GUARD, inside postNote.
    return postNote(req, res, path, port, ctx);
  }
  if (method !== 'GET' && method !== 'HEAD') {
    return reply(res, 405, TEXT, 'Method Not Allowed', head, { Allow: 'GET, HEAD, POST' });
  }
  if (path === NOTE_REVIEW_PATH || path === NOTE_SEND_PATH) {
    return reply(res, 405, TEXT, 'Method Not Allowed', head, { Allow: 'POST' });
  }
  // The path is compared as the raw request target, before the query. A font is looked up by its exact path in a private table:
  // nothing is decoded, normalised or joined to a folder, and no gather or file read happens (UI-1d D2).
  const font = fontRouteFor(path);
  if (font !== undefined) return reply(res, 200, 'font/woff2', font.bytes, head);
  // "/" is the only page. Nothing in the path chooses data.
  if (path !== '/') return reply(res, 404, TEXT, 'Not found', head);
  try {
    const html = await ctx.app.html(!head);
    return reply(res, 200, 'text/html; charset=utf-8', html, head, FORM_PAGE_HEADERS);
  } catch {
    return reply(res, 500, TEXT, 'The page could not be built.', head);
  }
}

/** Start the page on 127.0.0.1. `port` 0 takes any free port (tests). Resolves once listening. */
export function startUiServer(opts: UiServerOptions): Promise<UiHandle> {
  const host = opts.host ?? UI_HOST;
  if (host !== UI_HOST) return Promise.reject(new Error(`the page binds 127.0.0.1 only; ${JSON.stringify(host)} is not a loopback address this page will serve on`));
  if (!Number.isInteger(opts.port) || opts.port < 0 || opts.port > 65535) return Promise.reject(new Error('the port must be a whole number from 0 to 65535'));
  if (opts.tailnetName !== undefined && !TAILNET_NAME_PATTERN.test(opts.tailnetName)) {
    return Promise.reject(new Error('--tailnet-name must be a Tailscale machine name in lower case, of the form <device>.<tailnet>.ts.net'));
  }
  if (opts.tailnetOwner !== undefined) {
    if (opts.tailnetName === undefined) return Promise.reject(new Error('--tailnet-owner is valid only together with --tailnet-name'));
    const problem = ownerLoginProblem(opts.tailnetOwner);
    if (problem !== null) return Promise.reject(new Error(problem));
  }
  if (opts.phone !== undefined && (opts.tailnetName === undefined || opts.tailnetOwner === undefined)) {
    return Promise.reject(new Error('the phone key routes are valid only together with --tailnet-name and --tailnet-owner'));
  }
  if (opts.phoneOnly === true && opts.phone === undefined) return Promise.reject(new Error('a phone-only instance needs the phone key routes'));
  const key = opts.key ?? newUiKey();
  const ctx: Ctx = {
    app: opts.app,
    guard: new KeyGuard(key, opts.clock ?? (() => Date.now())),
    tailnetName: opts.tailnetName,
    ownerLogin: opts.tailnetOwner,
    phone: opts.phone,
    phoneOnly: opts.phoneOnly === true,
  };
  const server: Server = createServer((req, res) => {
    // UI-5c: set before anything is judged, so every status this instance writes carries it, a refusal included.
    if (ctx.tailnetName !== undefined) res.setHeader(READ_ONLY_RESOURCE_POLICY[0], READ_ONLY_RESOURCE_POLICY[1]);
    countRefusals(res, ctx.app);
    answer(server, req, res, ctx).catch(() => {
      if (!res.headersSent) reply(res, 500, TEXT, 'The page could not be built.', false);
    });
  });
  return new Promise<UiHandle>((resolve, reject) => {
    server.once('error', reject);
    server.listen({ host: UI_HOST, port: opts.port, exclusive: true }, () => {
      server.removeListener('error', reject);
      const address = server.address();
      // R1: the bound address is read from the socket. Anything other than the loopback address is refused, and the server closed.
      if (address === null || typeof address === 'string' || address.address !== UI_HOST) {
        void server.close();
        reject(new Error('the page did not bind 127.0.0.1 only, so it will not serve'));
        return;
      }
      const port = address.port;
      resolve({
        host: address.address,
        port,
        url: `http://${address.address}:${port}/`,
        key,
        close: () =>
          new Promise<void>((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}
