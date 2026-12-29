/**
 * The world the note tests run in: a real governed checkout with the standard cards, an installation confirmed by an owner
 * receipt, a page served on 127.0.0.1 (port 0), and a clock the test moves by hand. Nothing is stubbed in the reads; the
 * write is the real one. The key is never printed: tests read it from the handle and send it in a header.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { nodeSystem, type System } from '../../src/system.js';
import { createPage, type Page } from '../../src/ui/page.js';
import { startUiServer, type UiHandle } from '../../src/ui/server.js';
import { canonicalPath, commitInbox, confirmInstallation, makeInstallation, makeProjectCheckout, NOW, receiptPathOf, seedCard, STANDARD_CARDS, TENANT, type Installation } from './uiWorld.js';

export const START_MS = Date.parse(NOW);

export interface NoteWorld {
  readonly root: string;
  readonly inst: Installation;
  readonly clock: { t: number };
  readonly sys: System;
  readonly page: Page;
  readonly handle: UiHandle;
  readonly port: number;
  readonly key: string;
  readonly tenant: string;
  /** The notes folder of this tenant, in the checkout. */
  readonly notesDir: string;
  close(): Promise<void>;
}

const iso = (ms: number): string => new Date(ms).toISOString();

/** The project the fixture checkout is registered as. The desk (owner-desk) is the only project whose notes are written (UI-2a M2). */
export const DESK_FIXTURE = 'owner-desk';

/**
 * `overrides` replace members of the page's System (the real one otherwise). Used only by tests that inject a failing write.
 */
export async function noteWorld(project: string = DESK_FIXTURE, overrides: Partial<System> = {}, tailnetName?: string): Promise<NoteWorld> {
  const root = makeProjectCheckout(project, { currentStatePath: '.projectops/current-state.json' });
  writeFileSync(join(root, '.projectops', 'current-state.json'), `${JSON.stringify({ projectId: project, currentStatus: 'IN EXECUTION', activePhase: 'p1', lastUpdated: NOW }, null, 2)}\n`);
  for (const spec of STANDARD_CARDS) seedCard(root, spec);
  commitInbox(root);
  const inst = makeInstallation([{ projectId: project, tenant: TENANT, governedRoot: canonicalPath(root) }]);
  confirmInstallation(inst);
  const clock = { t: START_MS };
  const sys: System = { ...nodeSystem, now: () => iso(clock.t), ...overrides };
  const page = createPage({
    sys,
    root,
    source: { installRoot: inst.root, stateDir: inst.stateDir },
    refreshMs: 0,
    clock: () => clock.t,
    readOnlyName: tailnetName,
  });
  const handle = await startUiServer({ port: 0, app: page, clock: () => clock.t, tailnetName });
  return {
    root,
    inst,
    clock,
    sys,
    page,
    handle,
    port: handle.port,
    key: handle.key,
    tenant: TENANT,
    notesDir: join(root, '.projectops', 'notes', TENANT),
    close: () => handle.close(),
  };
}

export const basicOf = (key: string): string => `Basic ${Buffer.from(`owner:${key}`, 'utf8').toString('base64')}`;

export interface Reply {
  readonly status: number;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body: string;
}

export interface Sent {
  /** The key to send. Omitted when undefined: the request then carries no Authorization header. */
  readonly key?: string;
  /** The Host header. Defaults to 127.0.0.1:<port>. Omitted when null. */
  readonly host?: string | null;
  /** The Origin header. Defaults to http://127.0.0.1:<port>. Omitted when null. */
  readonly origin?: string | null;
  /** The Sec-Fetch-Site header. Omitted when undefined. */
  readonly fetchSite?: string;
  /** The content type. Defaults to application/x-www-form-urlencoded. Omitted when null. */
  readonly contentType?: string | null;
  /** A raw Authorization value, sent as it is (for a malformed or wrongly-schemed credential). Wins over `key`. */
  readonly authorization?: string;
}

/** A request with the headers a real browser form would send, unless the test overrides one. */
export function request(port: number, method: string, path: string, body: string | Buffer | null, sent: Sent = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {};
    const host = sent.host === undefined ? `127.0.0.1:${port}` : sent.host;
    if (host !== null) headers['Host'] = host;
    const origin = sent.origin === undefined ? `http://127.0.0.1:${port}` : sent.origin;
    if (origin !== null) headers['Origin'] = origin;
    if (sent.fetchSite !== undefined) headers['Sec-Fetch-Site'] = sent.fetchSite;
    const type = sent.contentType === undefined ? 'application/x-www-form-urlencoded' : sent.contentType;
    if (type !== null) headers['Content-Type'] = type;
    if (sent.authorization !== undefined) headers['Authorization'] = sent.authorization;
    else if (sent.key !== undefined) headers['Authorization'] = basicOf(sent.key);
    if (body !== null) headers['Content-Length'] = String(Buffer.byteLength(body));
    const req = httpRequest({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', () => undefined);
    });
    req.on('error', reject);
    req.end(body ?? undefined);
  });
}

/** A form POST with the owner's key, as the browser sends it after the sign-in. */
export function post(w: NoteWorld, path: string, fields: Record<string, string>, extra: Partial<Sent> = {}): Promise<Reply> {
  return request(w.port, 'POST', path, new URLSearchParams(fields).toString(), { key: w.key, ...extra });
}

/** The page, with the owner's key. */
export function getPage(w: NoteWorld): Promise<Reply> {
  return request(w.port, 'GET', '/', null, { key: w.key });
}

/** The one-time token on a review page, or null when the page has none. */
export function tokenOf(html: string): string | null {
  return /name="token" value="([^"]+)"/.exec(html)?.[1] ?? null;
}

/** Every file under a folder, with its content hash: a before-and-after fingerprint of the bytes. A missing folder is its own value. */
export function treeBytes(dir: string): string {
  const out: string[] = [];
  const walk = (d: string): void => {
    let names: string[];
    try {
      names = readdirSync(d).sort();
    } catch {
      out.push(`${d} missing`);
      return;
    }
    for (const name of names) {
      const p = join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) {
        out.push(`${p} dir`);
        walk(p);
      } else {
        out.push(`${p} ${createHash('sha256').update(readFileSync(p)).digest('hex')}`);
      }
    }
  };
  walk(dir);
  return createHash('sha256').update(out.join('\n')).digest('hex');
}

/** Every byte the page may write: the notes folder and the inbox folder of this checkout. */
export function writableBytes(w: NoteWorld): string {
  return `${treeBytes(join(w.root, '.projectops', 'notes'))}|${treeBytes(join(w.root, '.projectops', 'inbox'))}`;
}

export function receiptOf(w: NoteWorld): string {
  return receiptPathOf(w.inst);
}
