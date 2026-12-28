/**
 * The HTTP layer of `projectos ui serve`: thin, and nothing more than routing and headers. It binds 127.0.0.1 only,
 * checks the Host header, answers GET and HEAD on "/" and on the six fixed font paths (the query string is ignored, and a
 * path is never a choice of data), refuses every other method with 405, and sends the same security headers on every response.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { fontRouteFor } from './fontData.js';

export const UI_HOST = '127.0.0.1';

/** The headers every response carries (UI-1 invariant 8). No CORS header is ever sent. */
export const UI_SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  // The one addition to the old policy is `font-src 'self'`: the page's own fonts, from this server and nowhere else (UI-1d D2).
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
});

/** DNS rebinding defence: the Host header must name this server's own loopback address and port. */
export function hostAllowed(header: string | undefined, port: number): boolean {
  if (typeof header !== 'string') return false;
  const h = header.toLowerCase();
  return h === `${UI_HOST}:${port}` || h === `localhost:${port}`;
}

export interface UiServerOptions {
  readonly port: number;
  /** Only the loopback address is accepted; anything else is refused before a socket is opened. */
  readonly host?: string;
  /** The page for this request. Its failure is a plain 500 with no detail. */
  readonly html: () => Promise<string>;
}

export interface UiHandle {
  readonly host: string;
  readonly port: number;
  readonly url: string;
  close(): Promise<void>;
}

function reply(res: ServerResponse, status: number, type: string, body: string | Buffer, head: boolean, extra: Readonly<Record<string, string>> = {}): void {
  res.writeHead(status, { ...UI_SECURITY_HEADERS, 'Content-Type': type, 'Content-Length': Buffer.byteLength(body), ...extra });
  res.end(head ? undefined : body);
}

const TEXT = 'text/plain; charset=utf-8';

async function answer(server: Server, req: IncomingMessage, res: ServerResponse, html: () => Promise<string>): Promise<void> {
  const head = req.method === 'HEAD';
  // The port is the one the socket is bound to, read from the server. A socket with no address answers 503, never throws.
  const address = server.address();
  if (address === null || typeof address === 'string') return reply(res, 503, TEXT, 'Unavailable', head);
  const port = address.port;
  if (!hostAllowed(req.headers.host, port)) return reply(res, 403, TEXT, 'Forbidden', head);
  if (req.method !== 'GET' && req.method !== 'HEAD') return reply(res, 405, TEXT, 'Method Not Allowed', false, { Allow: 'GET, HEAD' });
  // The path is compared as the raw request target, before the query. A font is looked up by its exact path in a private table:
  // nothing is decoded, normalised or joined to a folder, and no gather or file read happens (UI-1d D2).
  const path = (req.url ?? '').split('?')[0] ?? '';
  const font = fontRouteFor(path);
  if (font !== undefined) return reply(res, 200, 'font/woff2', font.bytes, head);
  // "/" is the only page. Nothing in the path chooses data.
  if (path !== '/') return reply(res, 404, TEXT, 'Not found', head);
  try {
    return reply(res, 200, 'text/html; charset=utf-8', await html(), head);
  } catch {
    return reply(res, 500, TEXT, 'The page could not be built.', head);
  }
}

/** Start the page on 127.0.0.1. `port` 0 takes any free port (tests). Resolves once listening. */
export function startUiServer(opts: UiServerOptions): Promise<UiHandle> {
  const host = opts.host ?? UI_HOST;
  if (host !== UI_HOST) return Promise.reject(new Error(`the page binds 127.0.0.1 only; ${JSON.stringify(host)} is not a loopback address this page will serve on`));
  if (!Number.isInteger(opts.port) || opts.port < 0 || opts.port > 65535) return Promise.reject(new Error('the port must be a whole number from 0 to 65535'));
  const server: Server = createServer((req, res) => {
    void answer(server, req, res, opts.html);
  });
  return new Promise<UiHandle>((resolve, reject) => {
    server.once('error', reject);
    server.listen({ host: UI_HOST, port: opts.port, exclusive: true }, () => {
      server.removeListener('error', reject);
      const address = server.address();
      if (address === null || typeof address === 'string') {
        void server.close();
        reject(new Error('the page could not read the address it was bound to'));
        return;
      }
      const port = address.port;
      resolve({
        host: UI_HOST,
        port,
        url: `http://${UI_HOST}:${port}/`,
        close: () =>
          new Promise<void>((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}
