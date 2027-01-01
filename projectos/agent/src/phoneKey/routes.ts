/**
 * PK-1: what the phone key routes do with a request the HTTP layer let through (src/ui/server.ts holds the request order and
 * the POST guard). Two sets of routes, never served together:
 *
 *   THE CHECK (`ui serve` with a phone key file): the phone signs a fresh challenge and the computer verifies it against the
 *   candidate record. It decides nothing, writes nothing, and reaches no inbox function. Its challenge carries its own purpose
 *   label, so nothing a check produces could be accepted by a later, different purpose.
 *
 *   ENROLMENT (`ui enrol-phone` only): the phone makes a key, the computer checks what the phone reports, then asks for an
 *   immediate signature over a second challenge to prove the phone holds the key. Nothing is written here: the proved
 *   candidate is handed to the command, which writes it only after the owner types the fingerprint at the computer.
 *
 * Every answer is a small JSON object with fixed keys. A refusal names a fixed word for the check that failed, never a value.
 */
import type { PhoneAsset, PhoneReply, PhoneRoutes } from '../ui/server.js';
import { ChallengeTable, PURPOSE_CHECK, PURPOSE_ENROL_CREATE, PURPOSE_ENROL_PROOF } from './challenges.js';
import { fingerprintShown } from './fingerprint.js';
import { CHECK_PAGE, CHECK_SCRIPT, ENROL_PAGE, ENROL_SCRIPT } from './pages.js';
import type { PhoneKeyRecord } from './record.js';
import {
  MAX_AUTH_DATA_BYTES,
  MAX_CLIENT_DATA_BYTES,
  MAX_CREDENTIAL_ID_BYTES,
  MAX_SIGNATURE_BYTES,
  SPKI_P256_BYTES,
  strictBase64Url,
  verifyAssertion,
  verifyCreation,
} from './verify.js';

export const CHECK_PAGE_PATH = '/phone/check';
export const CHECK_SCRIPT_PATH = '/phone/check.js';
export const CHECK_BEGIN_PATH = '/phone/check/begin';
export const CHECK_FINISH_PATH = '/phone/check/finish';

export const ENROL_PAGE_PATH = '/phone/enrol';
export const ENROL_SCRIPT_PATH = '/phone/enrol.js';
export const ENROL_BEGIN_PATH = '/phone/enrol/begin';
export const ENROL_CREATED_PATH = '/phone/enrol/created';
export const ENROL_PROVED_PATH = '/phone/enrol/proved';

const CHALLENGE_BYTES = 32;
const text = (bytes: Buffer): string => bytes.toString('base64url');
const refused = (problem: string, status = 400): PhoneReply => ({ status, json: { ok: false, problem } });

export interface PhoneRouteClock {
  readonly clock?: () => number;
  readonly random?: (bytes: number) => Buffer;
}

/** The base64url fields of a body, each within its cap, or null when any is missing, not text, not strict, or too large. */
function fieldsOf<K extends string>(body: Readonly<Record<string, unknown>>, caps: Readonly<Record<K, number>>): Record<K, Buffer> | null {
  const out = {} as Record<K, Buffer>;
  for (const name of Object.keys(caps) as K[]) {
    const bytes = strictBase64Url(body[name], caps[name]);
    if (bytes === null || bytes.length === 0) return null;
    out[name] = bytes;
  }
  return out;
}

/**
 * THE CHECK. `begin` makes a challenge (on POST only) and says which credential to use. `finish` reads the five fields; a body
 * with a missing, malformed or oversized field is refused there and spends nothing (it names no usable challenge). Otherwise
 * the challenge is spent BEFORE anything is verified, whatever the verification then says. The last counter seen is held in
 * memory only, so it is lost on restart, like the challenges.
 */
export function createPhoneCheck(record: PhoneKeyRecord, opts: PhoneRouteClock = {}): PhoneRoutes {
  const table = new ChallengeTable({ ...(opts.clock ? { clock: opts.clock } : {}), ...(opts.random ? { random: opts.random } : {}) });
  let lastSignCount = 0;
  return {
    asset(path: string): PhoneAsset | undefined {
      if (path === CHECK_PAGE_PATH) return { kind: 'page', body: CHECK_PAGE };
      if (path === CHECK_SCRIPT_PATH) return { kind: 'script', body: CHECK_SCRIPT };
      return undefined;
    },
    takesPost: (path: string): boolean => path === CHECK_BEGIN_PATH || path === CHECK_FINISH_PATH,
    post(path: string, body: Readonly<Record<string, unknown>>): PhoneReply {
      if (path === CHECK_BEGIN_PATH) {
        return { status: 200, json: { ok: true, challenge: text(table.mint(PURPOSE_CHECK)), credentialId: text(record.credentialId) } };
      }
      if (path !== CHECK_FINISH_PATH) return refused('route', 404);
      const got = fieldsOf(body, {
        challenge: CHALLENGE_BYTES,
        credentialId: MAX_CREDENTIAL_ID_BYTES,
        clientDataJSON: MAX_CLIENT_DATA_BYTES,
        authenticatorData: MAX_AUTH_DATA_BYTES,
        signature: MAX_SIGNATURE_BYTES,
      });
      if (got === null) return refused('size');
      // Spent before anything is verified: a well-formed answer uses its challenge up, whatever the answer turns out to be.
      if (!table.spend(got.challenge, PURPOSE_CHECK)) return refused('challenge');
      const result = verifyAssertion(
        { publicKeySpki: record.publicKeySpki, credentialId: record.credentialId, rpId: record.rpId, challenge: got.challenge, backupEligible: record.backupEligible, lastSignCount },
        got,
      );
      if (!result.ok) return refused(result.problem);
      lastSignCount = result.facts.signCount;
      return {
        status: 200,
        json: {
          ok: true,
          decided: false,
          userVerified: result.facts.userVerified,
          backupEligible: result.facts.backupEligible,
          backupState: result.facts.backupState,
          counterZero: result.facts.signCount === 0,
        },
      };
    },
  };
}

/** A key the phone made and proved it holds. Not yet a record: nothing is written until the owner types the fingerprint. */
export interface ProvedCandidate {
  readonly credentialId: Buffer;
  readonly publicKeySpki: Buffer;
  readonly backupEligible: boolean;
}

export interface PhoneEnrol {
  readonly routes: PhoneRoutes;
  /** The proved candidate, once there is one. ONE enrolment: after it, every enrol POST is refused. */
  proved(): ProvedCandidate | undefined;
}

/**
 * ENROLMENT. `begin` makes the create challenge. `created` spends it, checks what the client reports about the new key, holds
 * the key as PENDING and makes the proof challenge. `proved` spends that, verifies a signature by the pending key over it, and
 * only then is there a candidate: a public key a client supplied and proved it holds the private key for. The fingerprint goes
 * back to that client, which is where the owner reads it.
 *
 * In both, as in the check: a body with a missing, malformed or oversized field is refused first and spends nothing; otherwise
 * the challenge is spent BEFORE anything is verified.
 *
 * PR131-06: an accepted `created` drops EVERY proof challenge still waiting before it makes its own. So at any moment the
 * only proof challenge that can be spent is the one made for the key that is pending now; a proof challenge handed out for an
 * earlier key is dead, whoever holds it.
 */
export function createPhoneEnrol(rpId: string, opts: PhoneRouteClock & { readonly onProved?: (candidate: ProvedCandidate) => void } = {}): PhoneEnrol {
  const table = new ChallengeTable({ ...(opts.clock ? { clock: opts.clock } : {}), ...(opts.random ? { random: opts.random } : {}) });
  let pending: ProvedCandidate | undefined;
  let done: ProvedCandidate | undefined;
  const routes: PhoneRoutes = {
    asset(path: string): PhoneAsset | undefined {
      if (path === ENROL_PAGE_PATH) return { kind: 'page', body: ENROL_PAGE };
      if (path === ENROL_SCRIPT_PATH) return { kind: 'script', body: ENROL_SCRIPT };
      return undefined;
    },
    takesPost: (path: string): boolean => path === ENROL_BEGIN_PATH || path === ENROL_CREATED_PATH || path === ENROL_PROVED_PATH,
    post(path: string, body: Readonly<Record<string, unknown>>): PhoneReply {
      // One enrolment per run: once a key is proved, nothing further is taken.
      if (done !== undefined) return refused('closed', 409);
      if (path === ENROL_BEGIN_PATH) {
        return { status: 200, json: { ok: true, challenge: text(table.mint(PURPOSE_ENROL_CREATE)) } };
      }
      if (path === ENROL_CREATED_PATH) {
        const got = fieldsOf(body, {
          challenge: CHALLENGE_BYTES,
          credentialId: MAX_CREDENTIAL_ID_BYTES,
          clientDataJSON: MAX_CLIENT_DATA_BYTES,
          authenticatorData: MAX_AUTH_DATA_BYTES,
          publicKey: SPKI_P256_BYTES,
        });
        if (got === null) return refused('size');
        if (!table.spend(got.challenge, PURPOSE_ENROL_CREATE)) return refused('challenge');
        const result = verifyCreation(
          { rpId, challenge: got.challenge },
          { credentialId: got.credentialId, clientDataJSON: got.clientDataJSON, authenticatorData: got.authenticatorData, publicKeySpki: got.publicKey },
        );
        if (!result.ok) return refused(result.problem);
        pending = { credentialId: got.credentialId, publicKeySpki: got.publicKey, backupEligible: result.backupEligible };
        table.dropAll(PURPOSE_ENROL_PROOF);
        return { status: 200, json: { ok: true, challenge: text(table.mint(PURPOSE_ENROL_PROOF)), credentialId: text(got.credentialId) } };
      }
      if (path !== ENROL_PROVED_PATH) return refused('route', 404);
      const got = fieldsOf(body, {
        challenge: CHALLENGE_BYTES,
        credentialId: MAX_CREDENTIAL_ID_BYTES,
        clientDataJSON: MAX_CLIENT_DATA_BYTES,
        authenticatorData: MAX_AUTH_DATA_BYTES,
        signature: MAX_SIGNATURE_BYTES,
      });
      if (got === null) return refused('size');
      if (!table.spend(got.challenge, PURPOSE_ENROL_PROOF)) return refused('challenge');
      if (pending === undefined) return refused('no-key');
      const result = verifyAssertion(
        { publicKeySpki: pending.publicKeySpki, credentialId: pending.credentialId, rpId, challenge: got.challenge, backupEligible: pending.backupEligible, lastSignCount: 0 },
        got,
      );
      if (!result.ok) return refused(result.problem);
      done = pending;
      pending = undefined;
      opts.onProved?.(done);
      return { status: 200, json: { ok: true, fingerprint: fingerprintShown(done.publicKeySpki) } };
    },
  };
  return { routes, proved: () => done };
}
