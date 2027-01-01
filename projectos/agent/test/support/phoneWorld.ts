/**
 * PK-1 test support: a software authenticator (node:crypto, P-256) that builds what a phone's browser sends, a checkout with
 * cards for the page, and a requester that can send any header list. Example names only.
 */
import { createHash, createSign, generateKeyPairSync, randomBytes, type KeyObject } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { connect as netConnect } from 'node:net';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CommandContext } from '../../src/context.js';
import type { PhoneKeyRecord } from '../../src/phoneKey/record.js';
import { canonicalPath, commitInbox, confirmInstallation, ctxFor, fixedClock, makeInstallation, makeProjectCheckout, NOW, scratch, seedCard, STANDARD_CARDS, TENANT, type Installation } from './uiWorld.js';

export const NAME = 'desk-pc.example-net.ts.net';
export const OTHER_NAME = 'other-pc.example-net.ts.net';
export const OWNER = 'desk.owner@example.com';
export const ORIGIN = `https://${NAME}`;

export const UP = 0x01;
export const UV = 0x04;
export const BE = 0x08;
export const BS = 0x10;
export const AT = 0x40;
export const ED = 0x80;

const sha = (b: Uint8Array | string): Buffer => createHash('sha256').update(b).digest();
export const b64 = (b: Buffer): string => b.toString('base64url');

/** What a test may change about one ceremony. Everything left out is what a real phone would send. */
export interface Tweak {
  readonly type?: string;
  readonly origin?: string;
  /** The challenge text put in the client data, in place of the unpadded base64url of the challenge. */
  readonly challengeText?: string;
  readonly crossOrigin?: boolean;
  readonly topOrigin?: string;
  /** The raw client data bytes, in place of the JSON. */
  readonly clientDataRaw?: Buffer;
  readonly rpId?: string;
  readonly flags?: number;
  readonly signCount?: number;
  /** Bytes put after the authenticator data (after the attested data, for a creation). */
  readonly trailing?: Buffer;
  readonly credentialId?: Buffer;
  /** Sign with this key in place of the phone's own. */
  readonly signWith?: KeyObject;
  readonly signature?: Buffer;
  /** The credential id written INSIDE the attested data (creation only). */
  readonly attestedId?: Buffer;
  /** The id length STATED inside the attested data, in place of the real length of the id written there (creation only). */
  readonly attestedIdLength?: number;
  /** Leave the `crossOrigin` field out of the client data. */
  readonly noCrossOrigin?: boolean;
  readonly publicKey?: Buffer;
}

export interface Assertion {
  readonly credentialId: Buffer;
  readonly clientDataJSON: Buffer;
  readonly authenticatorData: Buffer;
  readonly signature: Buffer;
}

export interface Creation {
  readonly credentialId: Buffer;
  readonly clientDataJSON: Buffer;
  readonly authenticatorData: Buffer;
  readonly publicKeySpki: Buffer;
}

export class SoftPhone {
  readonly privateKey: KeyObject;
  readonly spki: Buffer;
  readonly credentialId: Buffer = randomBytes(20);
  signCount = 0;

  constructor(readonly rpId: string = NAME, readonly baseFlags: number = UP | UV | BE | BS) {
    const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.privateKey = pair.privateKey;
    this.spki = pair.publicKey.export({ format: 'der', type: 'spki' }) as Buffer;
  }

  get backupEligible(): boolean {
    return (this.baseFlags & BE) !== 0;
  }

  clientData(type: string, challenge: Buffer, t: Tweak): Buffer {
    if (t.clientDataRaw !== undefined) return t.clientDataRaw;
    const data: Record<string, unknown> = { type: t.type ?? type, challenge: t.challengeText ?? b64(challenge), origin: t.origin ?? `https://${this.rpId}` };
    if (t.noCrossOrigin !== true) data['crossOrigin'] = t.crossOrigin ?? false;
    if (t.topOrigin !== undefined) data['topOrigin'] = t.topOrigin;
    return Buffer.from(JSON.stringify(data), 'utf8');
  }

  head(flags: number, t: Tweak): Buffer {
    const count = Buffer.alloc(4);
    count.writeUInt32BE(t.signCount ?? this.signCount);
    return Buffer.concat([sha(t.rpId ?? this.rpId), Buffer.from([t.flags ?? flags]), count]);
  }

  assertion(challenge: Buffer, t: Tweak = {}): Assertion {
    const clientDataJSON = this.clientData('webauthn.get', challenge, t);
    const authenticatorData = Buffer.concat([this.head(this.baseFlags, t), t.trailing ?? Buffer.alloc(0)]);
    const signature = t.signature ?? createSign('sha256').update(Buffer.concat([authenticatorData, sha(clientDataJSON)])).sign({ key: t.signWith ?? this.privateKey, dsaEncoding: 'der' });
    return { credentialId: t.credentialId ?? this.credentialId, clientDataJSON, authenticatorData, signature };
  }

  creation(challenge: Buffer, t: Tweak = {}): Creation {
    const clientDataJSON = this.clientData('webauthn.create', challenge, t);
    const id = t.attestedId ?? this.credentialId;
    const idLength = Buffer.alloc(2);
    idLength.writeUInt16BE(t.attestedIdLength ?? id.length);
    const attested = Buffer.concat([Buffer.alloc(16), idLength, id, this.coseKey()]);
    const authenticatorData = Buffer.concat([this.head(this.baseFlags | AT, t), attested, t.trailing ?? Buffer.alloc(0)]);
    return { credentialId: t.credentialId ?? this.credentialId, clientDataJSON, authenticatorData, publicKeySpki: t.publicKey ?? this.spki };
  }

  /**
   * The key as a phone writes it inside the attested data: a COSE key for ES256, 77 bytes. A CBOR map of five entries: key type
   * 2 (EC2), algorithm -7 (ES256), curve 1 (P-256), then X and Y as two 32-byte strings. The verifier does not read it.
   */
  coseKey(): Buffer {
    const x = this.spki.subarray(27, 59);
    const y = this.spki.subarray(59, 91);
    return Buffer.concat([Buffer.from('a5010203262001215820', 'hex'), x, Buffer.from('225820', 'hex'), y]);
  }

  record(): PhoneKeyRecord {
    return { version: 1, status: 'candidate', credentialId: this.credentialId, publicKeySpki: this.spki, rpId: this.rpId, backupEligible: this.backupEligible, createdAt: NOW };
  }
}

export interface Checkout {
  readonly root: string;
  readonly inst: Installation;
  readonly ctx: CommandContext;
  /** A folder OUTSIDE the checkout, for the phone key file. */
  readonly keyDir: string;
}

/** A checkout with the standard cards, registered and confirmed, as the other page tests use. */
export function checkoutWithInbox(project = 'owner-desk'): Checkout {
  const root = makeProjectCheckout(project, { currentStatePath: '.projectops/current-state.json' });
  writeFileSync(join(root, '.projectops', 'current-state.json'), `${JSON.stringify({ projectId: project, currentStatus: 'IN EXECUTION', activePhase: 'p1', lastUpdated: NOW }, null, 2)}\n`);
  for (const spec of STANDARD_CARDS) seedCard(root, spec);
  commitInbox(root);
  const inst = makeInstallation([{ projectId: project, tenant: TENANT, governedRoot: canonicalPath(root) }]);
  confirmInstallation(inst);
  const keyDir = scratch('phone-key');
  mkdirSync(keyDir, { recursive: true });
  return { root, inst, ctx: ctxFor(root, inst, fixedClock()), keyDir };
}

export interface Reply {
  readonly status: number;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body: string;
}

export type Headers = Record<string, string | readonly string[] | null>;

/** One request with exactly these headers. A null value leaves the header out; a list sends it more than once. */
export function send(port: number, method: string, path: string, headers: Headers, body: string | Buffer | null = null): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const out: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(headers)) if (v !== null) out[k] = typeof v === 'string' ? v : [...v];
    if (body !== null && out['Content-Length'] === undefined) out['Content-Length'] = String(Buffer.byteLength(body));
    const req = httpRequest({ host: '127.0.0.1', port, method, path, headers: out, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', () => undefined);
    });
    req.on('error', reject);
    req.end(body ?? undefined);
  });
}

/** The headers the owner's phone sends for a page: the tailnet name as Host, and the identity Tailscale Serve adds. */
export const ownerGet = (): Headers => ({ Host: NAME, 'Tailscale-User-Login': OWNER });

/** The headers of the phone script's own POST, as a browser sends it. */
export const ownerPost = (): Headers => ({ Host: NAME, 'Tailscale-User-Login': OWNER, Origin: ORIGIN, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' });

export interface Answer {
  readonly status: number;
  readonly json: Record<string, unknown>;
  readonly reply: Reply;
}

/** A phone POST. `over` replaces or removes headers; `raw` replaces the JSON body. */
export async function phonePost(port: number, path: string, body: Record<string, unknown>, over: Headers = {}, raw?: string | Buffer): Promise<Answer> {
  const reply = await send(port, 'POST', path, { ...ownerPost(), ...over }, raw ?? JSON.stringify(body));
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(reply.body) as Record<string, unknown>;
  } catch {
    json = {};
  }
  return { status: reply.status, json, reply };
}

export const fieldsOfAssertion = (challenge: string, a: Assertion): Record<string, string> => ({
  challenge,
  credentialId: b64(a.credentialId),
  clientDataJSON: b64(a.clientDataJSON),
  authenticatorData: b64(a.authenticatorData),
  signature: b64(a.signature),
});

export const fieldsOfCreation = (challenge: string, c: Creation): Record<string, string> => ({
  challenge,
  credentialId: b64(c.credentialId),
  clientDataJSON: b64(c.clientDataJSON),
  authenticatorData: b64(c.authenticatorData),
  publicKey: b64(c.publicKeySpki),
});

/** Raw bytes on a socket: for a request whose body never arrives. Resolves with the status and how long the answer took. */
export function rawRequest(port: number, text: string, waitMs: number): Promise<{ readonly status: number; readonly ms: number }> {
  return new Promise((resolve) => {
    const started = Date.now();
    const socket = netConnect({ host: '127.0.0.1', port });
    let got = '';
    const finish = (): void => {
      clearTimeout(timer);
      socket.destroy();
      resolve({ status: Number(/^HTTP\/1\.1 (\d{3})/.exec(got)?.[1] ?? 0), ms: Date.now() - started });
    };
    const timer = setTimeout(finish, waitMs);
    socket.on('data', (c: Buffer) => {
      got += c.toString('latin1');
      if (got.includes('\r\n\r\n')) finish();
    });
    socket.on('error', finish);
    socket.on('connect', () => socket.write(text));
  });
}
