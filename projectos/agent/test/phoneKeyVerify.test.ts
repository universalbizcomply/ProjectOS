/**
 * PK-1: the pure verifier, the challenge table, the fingerprint and the record, with a software authenticator. Every refusal
 * here starts from an input that PASSES and changes exactly one thing, so the named check is the one that refuses it.
 */
import { createPublicKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import { posix, win32 } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ChallengeTable, challengeBytes, CHALLENGE_LIFE_MS, CHALLENGES_WAITING_MAX, PURPOSE_CHECK, PURPOSE_ENROL_CREATE, PURPOSE_ENROL_PROOF } from '../src/phoneKey/challenges.js';
import { fingerprintDigits, fingerprintMatches, fingerprintShown } from '../src/phoneKey/fingerprint.js';
import { parsePhoneKeyRecord, phoneKeyPathProblem, phoneKeyRecordText } from '../src/phoneKey/record.js';
import { MAX_AUTH_DATA_BYTES, MAX_CLIENT_DATA_BYTES, MAX_CREDENTIAL_ID_BYTES, MAX_SIGNATURE_BYTES, p256KeyOf, strictBase64Url, verifyAssertion, verifyCreation, type AssertionExpectation } from '../src/phoneKey/verify.js';
import { AT, b64, BE, BS, ED, NAME, OTHER_NAME, SoftPhone, UP, UV, type Tweak } from './support/phoneWorld.js';

const challenge = challengeBytes(PURPOSE_CHECK, Buffer.alloc(32, 7));

function wantOf(phone: SoftPhone, over: Partial<AssertionExpectation> = {}): AssertionExpectation {
  return { publicKeySpki: phone.spki, credentialId: phone.credentialId, rpId: NAME, challenge, backupEligible: phone.backupEligible, lastSignCount: 0, ...over };
}
const problemOf = (phone: SoftPhone, t: Tweak, over: Partial<AssertionExpectation> = {}): string => {
  const r = verifyAssertion(wantOf(phone, over), phone.assertion(challenge, t));
  return r.ok ? 'ok' : r.problem;
};

describe('a get result is verified in full', () => {
  const phone = new SoftPhone();

  it('a phone that answers honestly is accepted, and what it reported is returned', () => {
    const r = verifyAssertion(wantOf(phone), phone.assertion(challenge));
    expect(r).toEqual({ ok: true, facts: { userVerified: true, backupEligible: true, backupState: true, signCount: 0 } });
  });

  it('a device-bound key (no backup flags) is accepted when the record says so', () => {
    const bound = new SoftPhone(NAME, UP | UV);
    expect(problemOf(bound, {})).toBe('ok');
  });

  it.each([
    ['client data over the cap', { clientDataRaw: Buffer.concat([Buffer.from('{"pad":"'), Buffer.alloc(MAX_CLIENT_DATA_BYTES, 0x61), Buffer.from('"}')]) }, 'size'],
    ['authenticator data over the cap', { flags: UP | UV | BE | BS | ED, trailing: Buffer.alloc(MAX_AUTH_DATA_BYTES) }, 'size'],
    ['a signature over the cap', { signature: Buffer.alloc(MAX_SIGNATURE_BYTES + 1, 1) }, 'size'],
    ['a credential id over the cap', { credentialId: Buffer.alloc(MAX_CREDENTIAL_ID_BYTES + 1, 1) }, 'size'],
    ['another credential id', { credentialId: Buffer.alloc(20, 9) }, 'credential-id'],
    ['client data that is not JSON', { clientDataRaw: Buffer.from('not json') }, 'client-data'],
    ['client data that is not UTF-8', { clientDataRaw: Buffer.from([0x7b, 0xff, 0x7d]) }, 'client-data'],
    ['client data that is a list', { clientDataRaw: Buffer.from('[]') }, 'client-data'],
    ['the type of a create', { type: 'webauthn.create' }, 'type'],
    ['another challenge', { challengeText: b64(challengeBytes(PURPOSE_CHECK, Buffer.alloc(32, 8))) }, 'challenge'],
    ['a padded challenge', { challengeText: `${b64(challenge)}=` }, 'challenge'],
    ['a challenge in the other base64 alphabet', { challengeText: Buffer.alloc(32, 0xfb).toString('base64') }, 'challenge'],
    ['an http origin', { origin: `http://${NAME}` }, 'origin'],
    ['an origin with a port', { origin: `https://${NAME}:443` }, 'origin'],
    ['an origin with a trailing slash', { origin: `https://${NAME}/` }, 'origin'],
    ['an origin in upper case', { origin: `https://${NAME.toUpperCase()}` }, 'origin'],
    ['another machine on the same network', { origin: `https://${OTHER_NAME}` }, 'origin'],
    ['crossOrigin true', { crossOrigin: true }, 'cross-origin'],
    ['a topOrigin', { topOrigin: `https://${OTHER_NAME}` }, 'top-origin'],
    ['a byte after the 37 with no extension flag', { trailing: Buffer.from([0]) }, 'auth-data-length'],
    ['the attested flag set', { flags: UP | UV | BE | BS | AT }, 'attested-flag'],
    ['the hash of another name', { rpId: OTHER_NAME }, 'rp-id'],
    ['user present clear', { flags: UV | BE | BS }, 'user-present'],
    ['user verified clear', { flags: UP | BE | BS }, 'user-verified'],
    ['a signature by another key', { signWith: generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey }, 'signature'],
    ['a signature that is not DER', { signature: Buffer.alloc(64, 1) }, 'signature'],
  ] as const)('%s is refused', (_name, tweak, problem) => {
    expect(problemOf(phone, {})).toBe('ok');
    expect(problemOf(phone, tweak)).toBe(problem);
  });

  it('the challenge in the client data is the one that decides: the challenge used in the check above is not the wrong-alphabet one', () => {
    // The wrong-alphabet case above must fail for its alphabet, so the same bytes in base64url must pass when expected.
    const odd = Buffer.alloc(32, 0xfb);
    const r = verifyAssertion(wantOf(phone, { challenge: odd }), phone.assertion(odd));
    expect(r.ok).toBe(true);
    const bad = verifyAssertion(wantOf(phone, { challenge: odd }), phone.assertion(odd, { challengeText: odd.toString('base64') }));
    expect(bad).toEqual({ ok: false, problem: 'challenge' });
  });

  it('client data is read as strict UTF-8: one bad byte inside an extra field is refused, though the rest is in order and signed', () => {
    const good = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: b64(challenge), origin: `https://${NAME}`, crossOrigin: false, other: 'x' }), 'utf8');
    expect(problemOf(phone, { clientDataRaw: good })).toBe('ok');
    const bad = Buffer.from(good);
    bad[good.lastIndexOf('x')] = 0xff;
    expect(problemOf(phone, { clientDataRaw: bad })).toBe('client-data');
  });

  it('a compressed or otherwise non-canonical form of the same key is refused', () => {
    // The same point, compressed: a real P-256 key in a form the platform reads, but not the one canonical 91-byte form.
    const jwk = createPublicKey({ key: phone.spki, format: 'der', type: 'spki' }).export({ format: 'jwk' });
    const x = Buffer.from(jwk.x as string, 'base64url');
    const y = Buffer.from(jwk.y as string, 'base64url');
    const compressed = Buffer.concat([Buffer.from('3039301306072a8648ce3d020106082a8648ce3d030107032200', 'hex'), Buffer.from([0x02 | ((y[31] as number) & 1)]), x]);
    expect(createPublicKey({ key: compressed, format: 'der', type: 'spki' }).asymmetricKeyType).toBe('ec');
    expect(p256KeyOf(compressed)).toBeNull();
    expect(problemOf(phone, {}, { publicKeySpki: compressed })).toBe('public-key');
    expect(p256KeyOf(generateKeyPairSync('ec', { namedCurve: 'secp384r1' }).publicKey.export({ format: 'der', type: 'spki' }) as Buffer)).toBeNull();
  });

  it('fewer than 37 bytes of authenticator data is refused', () => {
    const a = phone.assertion(challenge);
    const r = verifyAssertion(wantOf(phone), { ...a, authenticatorData: a.authenticatorData.subarray(0, 36) });
    expect(r).toEqual({ ok: false, problem: 'auth-data-length' });
  });

  it('bytes after the 37 are allowed only with the extension flag', () => {
    expect(problemOf(phone, { flags: UP | UV | BE | BS | ED, trailing: Buffer.from([0xa0]) })).toBe('ok');
  });

  it('the extension flag with NO bytes after the 37 is refused, though the phone signed it (PK1-G6)', () => {
    expect(problemOf(phone, { flags: UP | UV | BE | BS | ED, trailing: Buffer.from([0xa0]) })).toBe('ok');
    expect(problemOf(phone, { flags: UP | UV | BE | BS | ED })).toBe('auth-data-length');
  });

  it('crossOrigin may be left out or be exactly false; null and the text "false" are refused, though signed (PR131-07)', () => {
    const raw = (extra: string): Buffer => Buffer.from(`{"type":"webauthn.get","challenge":"${b64(challenge)}","origin":"https://${NAME}"${extra}}`, 'utf8');
    expect(problemOf(phone, { noCrossOrigin: true })).toBe('ok');
    expect(problemOf(phone, { clientDataRaw: raw('') })).toBe('ok');
    expect(problemOf(phone, { clientDataRaw: raw(',"crossOrigin":false') })).toBe('ok');
    expect(problemOf(phone, { clientDataRaw: raw(',"crossOrigin":null') })).toBe('cross-origin');
    expect(problemOf(phone, { clientDataRaw: raw(',"crossOrigin":"false"') })).toBe('cross-origin');
    expect(problemOf(phone, { clientDataRaw: raw(',"crossOrigin":0') })).toBe('cross-origin');
  });

  it('client data that starts with a byte order mark is refused, though signed: stricter than the standard (PR131-07)', () => {
    const plain = phone.clientData('webauthn.get', challenge, {});
    expect(problemOf(phone, { clientDataRaw: plain })).toBe('ok');
    expect(problemOf(phone, { clientDataRaw: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), plain]) })).toBe('client-data');
  });

  it('backed up without backup eligible is refused, whatever the record says', () => {
    const bound = new SoftPhone(NAME, UP | UV);
    expect(problemOf(bound, {})).toBe('ok');
    expect(problemOf(bound, { flags: UP | UV | BS })).toBe('backup-state');
  });

  it('backup eligible must equal the record, in both directions', () => {
    const synced = new SoftPhone(NAME, UP | UV | BE);
    expect(problemOf(synced, {})).toBe('ok');
    expect(problemOf(synced, { flags: UP | UV })).toBe('backup-eligible');
    const bound = new SoftPhone(NAME, UP | UV);
    expect(problemOf(bound, { flags: UP | UV | BE })).toBe('backup-eligible');
  });

  it('a changed byte of the signed authenticator data breaks the signature', () => {
    const a = phone.assertion(challenge, { flags: UP | UV | BE | BS | ED, trailing: Buffer.from([0xa0]) });
    expect(verifyAssertion(wantOf(phone), a).ok).toBe(true);
    const changed = Buffer.from(a.authenticatorData);
    changed[37] = 0xa1;
    expect(verifyAssertion(wantOf(phone), { ...a, authenticatorData: changed })).toEqual({ ok: false, problem: 'signature' });
  });

  it('a changed byte of the signed client data breaks the signature (the raw bytes are what is signed)', () => {
    const a = phone.assertion(challenge);
    const spaced = Buffer.from(a.clientDataJSON.toString('utf8').replace('{', '{ '), 'utf8');
    expect(verifyAssertion(wantOf(phone), { ...a, clientDataJSON: spaced })).toEqual({ ok: false, problem: 'signature' });
  });

  it('a public key that is not the canonical 91 bytes is refused', () => {
    expect(problemOf(phone, {}, { publicKeySpki: phone.spki.subarray(0, 90) })).toBe('public-key');
    expect(problemOf(phone, {}, { publicKeySpki: new SoftPhone().spki })).toBe('signature');
  });

  it.each([
    [0, 0, 'ok'],
    [0, 3, 'ok'],
    [5, 6, 'ok'],
    [5, 5, 'counter'],
    [5, 4, 'counter'],
    [5, 0, 'counter'],
  ] as const)('the counter rule: last %i, now %i is %s', (last, now, verdict) => {
    expect(problemOf(phone, { signCount: now }, { lastSignCount: last })).toBe(verdict);
  });
});

describe('a create result is verified', () => {
  const phone = new SoftPhone();
  const made = challengeBytes(PURPOSE_ENROL_CREATE, Buffer.alloc(32, 3));
  const createOf = (t: Tweak): string => {
    const r = verifyCreation({ rpId: NAME, challenge: made }, phone.creation(made, t));
    return r.ok ? `ok ${String(r.backupEligible)}` : r.problem;
  };

  it('an honest phone is accepted, and its backup eligible flag is returned', () => {
    expect(createOf({})).toBe('ok true');
    const bound = new SoftPhone(NAME, UP | UV);
    expect(verifyCreation({ rpId: NAME, challenge: made }, bound.creation(made))).toEqual({ ok: true, backupEligible: false });
  });

  it.each([
    ['the type of a get', { type: 'webauthn.get' }, 'type'],
    ['another challenge', { challengeText: b64(Buffer.alloc(32, 1)) }, 'challenge'],
    ['another origin', { origin: `https://${OTHER_NAME}` }, 'origin'],
    ['crossOrigin true', { crossOrigin: true }, 'cross-origin'],
    ['a topOrigin', { topOrigin: `https://${NAME}` }, 'top-origin'],
    ['the hash of another name', { rpId: OTHER_NAME }, 'rp-id'],
    ['user present clear', { flags: UV | BE | BS | AT }, 'user-present'],
    ['user verified clear', { flags: UP | BE | BS | AT }, 'user-verified'],
    ['backed up without backup eligible', { flags: UP | UV | BS | AT }, 'backup-state'],
    ['the attested flag clear', { flags: UP | UV | BE | BS }, 'attested-flag'],
    ['another credential id inside the attested data', { attestedId: Buffer.alloc(20, 4) }, 'credential-id'],
    ['a credential id of another length inside the attested data', { attestedId: Buffer.alloc(21, 4) }, 'credential-id'],
    ['a public key that is not P-256', { publicKey: generateKeyPairSync('ec', { namedCurve: 'secp384r1' }).publicKey.export({ format: 'der', type: 'spki' }) as Buffer }, 'public-key'],
    ['a public key cut short', { publicKey: Buffer.alloc(91, 1) }, 'public-key'],
    ['a credential id over the cap', { credentialId: Buffer.alloc(MAX_CREDENTIAL_ID_BYTES + 1, 1) }, 'size'],
  ] as const)('%s is refused', (_name, tweak, problem) => {
    expect(createOf(tweak)).toBe(problem);
  });

  it('attested data cut short is refused', () => {
    const c = phone.creation(made);
    expect(verifyCreation({ rpId: NAME, challenge: made }, { ...c, authenticatorData: c.authenticatorData.subarray(0, 37 + 10) })).toEqual({ ok: false, problem: 'auth-data-length' });
  });

  describe('the credential id inside the attested data (PK1-G2, PR131-05)', () => {
    const cut = (bytes: number): string => {
      const c = phone.creation(made);
      const r = verifyCreation({ rpId: NAME, challenge: made }, { ...c, authenticatorData: c.authenticatorData.subarray(0, bytes) });
      return r.ok ? 'ok' : r.problem;
    };
    // The head is 37 bytes, then 16 of model id and 2 of length: the id starts at byte 55 and is 20 bytes long.
    const ID_START = 37 + 18;

    it('the software phone writes a real ES256 key after the id', () => {
      const c = phone.creation(made);
      const key = c.authenticatorData.subarray(ID_START + 20);
      expect(key.length).toBe(77);
      expect(key.subarray(0, 10).toString('hex')).toBe('a5010203262001215820');
      expect(Buffer.concat([key.subarray(10, 42), key.subarray(45, 77)]).equals(phone.spki.subarray(27))).toBe(true);
      expect(c.authenticatorData.length).toBe(ID_START + 20 + 77);
    });

    it('cut inside the id is refused as a length, not compared', () => {
      expect(cut(ID_START + 20 + 77)).toBe('ok');
      expect(cut(ID_START + 12)).toBe('auth-data-length');
    });

    it('the whole id with not one byte of key after it is refused; one byte of key is enough to reach the comparison', () => {
      expect(cut(ID_START + 20)).toBe('auth-data-length');
      expect(cut(ID_START + 21)).toBe('ok');
    });

    it('a stated length larger than what is there is refused as a length', () => {
      // 20 bytes of id and 77 of key are there: a stated 97 leaves no byte of key, and a stated 98 runs past the end.
      expect(createOf({ attestedIdLength: 96 })).toBe('credential-id');
      expect(createOf({ attestedIdLength: 97 })).toBe('auth-data-length');
      expect(createOf({ attestedIdLength: 98 })).toBe('auth-data-length');
      // The attack the check is for: the id sent is the id PLUS everything after it, so a read to the end would compare equal.
      const c = phone.creation(made, { attestedIdLength: 97 });
      const padded = c.authenticatorData.subarray(ID_START);
      expect(padded.length).toBe(97);
      expect(verifyCreation({ rpId: NAME, challenge: made }, { ...c, credentialId: padded })).toEqual({ ok: false, problem: 'auth-data-length' });
    });

    it('a stated length smaller than the real id does not match the id sent', () => {
      expect(createOf({ attestedIdLength: 19 })).toBe('credential-id');
    });

    it('a stated length of zero is refused as a length', () => {
      expect(createOf({ attestedIdLength: 0 })).toBe('auth-data-length');
    });

    it('a stated length over 1023 is refused as a length, though every byte of it is there', () => {
      const long = Buffer.alloc(MAX_CREDENTIAL_ID_BYTES + 1, 9);
      expect(createOf({ attestedId: long })).toBe('auth-data-length');
      // One byte shorter is a length an id can have: it reaches the comparison, and does not match the id sent.
      expect(createOf({ attestedId: long.subarray(1) })).toBe('credential-id');
      const whole = phone.creation(made, { attestedId: long.subarray(1), credentialId: long.subarray(1) });
      expect(verifyCreation({ rpId: NAME, challenge: made }, whole)).toEqual({ ok: true, backupEligible: true });
    });
  });
});

describe('the purpose label', () => {
  it('the same nonce gives different challenge bytes for each purpose', () => {
    const nonce = Buffer.alloc(32, 5);
    const all = [PURPOSE_CHECK, PURPOSE_ENROL_CREATE, PURPOSE_ENROL_PROOF, 'projectos-phone-decide-v1'].map((p) => challengeBytes(p, nonce).toString('hex'));
    expect(new Set(all).size).toBe(4);
    expect(PURPOSE_CHECK).toBe('projectos-phone-check-v1');
  });

  it('a signature made for a check does not verify against the challenge another purpose would make from the same nonce', () => {
    const phone = new SoftPhone();
    const nonce = randomBytes(32);
    const check = challengeBytes(PURPOSE_CHECK, nonce);
    const other = challengeBytes('projectos-phone-decide-v1', nonce);
    const signed = phone.assertion(check);
    expect(verifyAssertion(wantOf(phone, { challenge: check }), signed).ok).toBe(true);
    expect(verifyAssertion(wantOf(phone, { challenge: other }), signed)).toEqual({ ok: false, problem: 'challenge' });
  });

  it('a challenge made for one purpose cannot be spent for another, and is gone after the try', () => {
    const table = new ChallengeTable();
    const c = table.mint(PURPOSE_CHECK);
    expect(table.spend(c, PURPOSE_ENROL_PROOF)).toBe(false);
    expect(table.spend(c, PURPOSE_CHECK)).toBe(false);
    const d = table.mint(PURPOSE_ENROL_CREATE);
    expect(table.spend(d, PURPOSE_CHECK)).toBe(false);
  });
});

describe('the challenge table', () => {
  it('a challenge is spent once', () => {
    const table = new ChallengeTable();
    const c = table.mint(PURPOSE_CHECK);
    expect(c.length).toBe(32);
    expect(table.spend(c, PURPOSE_CHECK)).toBe(true);
    expect(table.spend(c, PURPOSE_CHECK)).toBe(false);
  });

  it('a challenge nobody made is refused', () => {
    expect(new ChallengeTable().spend(randomBytes(32), PURPOSE_CHECK)).toBe(false);
  });

  it('a challenge lives two minutes: good one millisecond before, gone at the two minutes', () => {
    expect(CHALLENGE_LIFE_MS).toBe(120_000);
    const clock = { t: 1_000_000 };
    const table = new ChallengeTable({ clock: () => clock.t });
    const early = table.mint(PURPOSE_CHECK);
    const late = table.mint(PURPOSE_CHECK);
    clock.t += CHALLENGE_LIFE_MS - 1;
    expect(table.spend(early, PURPOSE_CHECK)).toBe(true);
    clock.t += 1;
    expect(table.spend(late, PURPOSE_CHECK)).toBe(false);
  });

  it('at most eight wait: the ninth drops the OLDEST, and the other eight still work', () => {
    expect(CHALLENGES_WAITING_MAX).toBe(8);
    const table = new ChallengeTable();
    const made = Array.from({ length: 9 }, () => table.mint(PURPOSE_CHECK));
    expect(table.size()).toBe(8);
    expect(table.spend(made[0] as Buffer, PURPOSE_CHECK)).toBe(false);
    for (const c of made.slice(1)) expect(table.spend(c, PURPOSE_CHECK)).toBe(true);
  });

  it('expired challenges make room before a waiting one is dropped', () => {
    const clock = { t: 0 };
    const table = new ChallengeTable({ clock: () => clock.t });
    for (let i = 0; i < 8; i += 1) table.mint(PURPOSE_CHECK);
    clock.t = CHALLENGE_LIFE_MS;
    const fresh = table.mint(PURPOSE_CHECK);
    expect(table.size()).toBe(1);
    expect(table.spend(fresh, PURPOSE_CHECK)).toBe(true);
  });

  it('a new table knows nothing of an old one: a restart loses every waiting challenge', () => {
    const c = new ChallengeTable().mint(PURPOSE_CHECK);
    expect(new ChallengeTable().spend(c, PURPOSE_CHECK)).toBe(false);
  });

  it('the random source is the only source of the nonce', () => {
    const table = new ChallengeTable({ random: (n) => Buffer.alloc(n, 9) });
    expect(table.mint(PURPOSE_CHECK).equals(challengeBytes(PURPOSE_CHECK, Buffer.alloc(32, 9)))).toBe(true);
  });
});

describe('strict base64url', () => {
  it.each([['', 8], ['ab=', 8], ['a+b', 8], ['a/b', 8], ['a b', 8], ['a', 8], ['abcde', 8], ['AB', 8], ['AAAAAAAAAAAA', 8]] as const)('%j is refused', (text, cap) => {
    expect(strictBase64Url(text, cap)).toBeNull();
  });
  it('one string per byte string: a non-canonical tail is refused and the canonical one is read', () => {
    expect(strictBase64Url('AA', 8)?.equals(Buffer.from([0]))).toBe(true);
    expect(strictBase64Url('AB', 8)).toBeNull();
    expect(strictBase64Url(123, 8)).toBeNull();
  });
});

describe('the fingerprint', () => {
  const phone = new SoftPhone();
  it('is sixteen digits in four groups, and depends on the key', () => {
    expect(fingerprintShown(phone.spki)).toMatch(/^\d{4} \d{4} \d{4} \d{4}$/);
    expect(fingerprintDigits(phone.spki)).toMatch(/^\d{16}$/);
    expect(fingerprintShown(new SoftPhone().spki)).not.toBe(fingerprintShown(phone.spki));
  });
  it('what is typed may have spaces or hyphens, or none; anything else is no match', () => {
    const digits = fingerprintDigits(phone.spki);
    expect(fingerprintMatches(fingerprintShown(phone.spki), phone.spki)).toBe(true);
    expect(fingerprintMatches(digits, phone.spki)).toBe(true);
    expect(fingerprintMatches(` ${digits.slice(0, 8)}-${digits.slice(8)}\t`, phone.spki)).toBe(true);
    const wrong = `${digits.slice(0, 15)}${digits[15] === '0' ? '1' : '0'}`;
    expect(fingerprintMatches(wrong, phone.spki)).toBe(false);
    expect(fingerprintMatches(digits.slice(0, 15), phone.spki)).toBe(false);
    expect(fingerprintMatches(`${digits}0`, phone.spki)).toBe(false);
    expect(fingerprintMatches('', phone.spki)).toBe(false);
    expect(fingerprintMatches(digits, new SoftPhone().spki)).toBe(false);
  });
});

describe('the candidate record', () => {
  const phone = new SoftPhone();
  const good = JSON.parse(phoneKeyRecordText(phone.record())) as Record<string, unknown>;
  const read = (over: Record<string, unknown>, drop: readonly string[] = []): boolean => {
    const d: Record<string, unknown> = { ...good, ...over };
    for (const k of drop) delete d[k];
    return parsePhoneKeyRecord(JSON.stringify(d)).ok;
  };

  it('a record reads back as it was written, and holds public material only', () => {
    const back = parsePhoneKeyRecord(phoneKeyRecordText(phone.record()));
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.record.publicKeySpki.equals(phone.spki)).toBe(true);
    expect(back.record.credentialId.equals(phone.credentialId)).toBe(true);
    expect(Object.keys(good).sort()).toEqual(['backupEligible', 'createdAt', 'credentialId', 'publicKeySpki', 'rpId', 'status', 'version']);
    expect(good['status']).toBe('candidate');
  });

  it.each([
    ['a status other than candidate', { status: 'active' }, []],
    ['another version', { version: 2 }, []],
    ['an extra field', { authority: true }, []],
    ['a missing field', {}, ['backupEligible']],
    ['a public key on another curve', { publicKeySpki: b64(generateKeyPairSync('ec', { namedCurve: 'secp384r1' }).publicKey.export({ format: 'der', type: 'spki' }) as Buffer) }, []],
    ['a public key cut short', { publicKeySpki: b64(phone.spki.subarray(0, 90)) }, []],
    ['a public key that is not a point on the curve', { publicKeySpki: b64(Buffer.concat([phone.spki.subarray(0, 27), Buffer.alloc(64, 0xff)])) }, []],
    ['a padded credential id', { credentialId: `${b64(phone.credentialId)}=` }, []],
    ['a name that is not a Tailscale name', { rpId: 'desk-pc.example.com' }, []],
    ['a backup flag that is not a boolean', { backupEligible: 'yes' }, []],
    ['a time that is not a time', { createdAt: 'yesterday' }, []],
  ] as const)('%s is refused', (_name, over, drop) => {
    expect(read({})).toBe(true);
    expect(read(over, drop)).toBe(false);
  });

  it('text that is not a record is refused', () => {
    for (const text of ['', 'null', '[]', '"candidate"', '{']) expect(parsePhoneKeyRecord(text).ok).toBe(false);
  });

  it('the canonical key check takes only the one 91-byte form', () => {
    expect(p256KeyOf(phone.spki)).not.toBeNull();
    expect(p256KeyOf(Buffer.concat([phone.spki, Buffer.from([0])]))).toBeNull();
  });

  describe('the path rule on the spelling (PK1-G1, PR131-01)', () => {
    const ROOT = 'C:\\work\\checkout';
    const INSIDE = '--phone-key-file must be outside this checkout: the file names your private network name and must never be committed';
    const NETWORK = '--phone-key-file must be an ordinary path on a drive, not a network or device path';

    it('a folder inside the checkout whose name begins with two dots is INSIDE', () => {
      expect(phoneKeyPathProblem('C:\\work\\checkout\\..private\\key.json', ROOT, win32)).toBe(INSIDE);
      expect(phoneKeyPathProblem('/work/checkout/..private/key.json', '/work/checkout', posix)).toBe(INSIDE);
    });

    it('a folder beside the checkout is outside', () => {
      expect(phoneKeyPathProblem('C:\\work\\keys\\phone.json', ROOT, win32)).toBeNull();
      expect(phoneKeyPathProblem('C:\\work\\checkout-keys\\phone.json', ROOT, win32)).toBeNull();
      expect(phoneKeyPathProblem('/work/keys/phone.json', '/work/checkout', posix)).toBeNull();
    });

    it('PK1-G7: a step up a folder is refused wherever it stands, inside or outside the checkout', () => {
      const STEP_UP = '--phone-key-file must be spelt without a step up a folder (..): give the full path of the file itself';
      // The reproduction: /keys/door is a link into the checkout; the spelling collapses to /keys/phone.json, POSIX writes inside.
      expect(phoneKeyPathProblem('/keys/door/../phone.json', '/work/checkout', posix)).toBe(STEP_UP);
      expect(phoneKeyPathProblem('/work/checkout/../keys/phone.json', '/work/checkout', posix)).toBe(STEP_UP);
      expect(phoneKeyPathProblem('/work/checkout/..', '/work/checkout', posix)).toBe(STEP_UP);
      expect(phoneKeyPathProblem('C:\\work\\checkout\\..\\keys\\phone.json', ROOT, win32)).toBe(STEP_UP);
      expect(phoneKeyPathProblem('C:\\work\\checkout\\..\\checkout\\key.json', ROOT, win32)).toBe(STEP_UP);
      expect(phoneKeyPathProblem('C:/keys/door/../phone.json', ROOT, win32)).toBe(STEP_UP);
      // A name that only begins with, ends with or contains two dots is not a step up.
      expect(phoneKeyPathProblem('C:\\keys\\..private\\a..b\\phone..json', ROOT, win32)).toBeNull();
      expect(phoneKeyPathProblem('/keys/..private/phone.json', '/work/checkout', posix)).toBeNull();
    });

    it('another drive is outside', () => {
      expect(phoneKeyPathProblem('D:\\keys\\phone.json', ROOT, win32)).toBeNull();
      expect(phoneKeyPathProblem('D:\\work\\checkout\\phone.json', ROOT, win32)).toBeNull();
      // The same drive in the other letter case is the same drive.
      expect(phoneKeyPathProblem('c:\\WORK\\Checkout\\phone.json', ROOT, win32)).toBe(INSIDE);
    });

    it('a network or device spelling is refused outright, for the file and for the checkout', () => {
      for (const bad of ['\\\\?\\C:\\work\\checkout\\phone.json', '\\\\?\\C:\\keys\\phone.json', '//server/share/phone.json', '\\\\server\\share\\phone.json', '\\\\.\\C:\\keys\\phone.json']) {
        expect(phoneKeyPathProblem(bad, ROOT, win32), bad).toBe(NETWORK);
      }
      expect(phoneKeyPathProblem('C:\\keys\\phone.json', '\\\\?\\C:\\work\\checkout', win32)).toBe(NETWORK);
      expect(phoneKeyPathProblem('//server/share/phone.json', '/work/checkout', posix)).toBe(NETWORK);
      expect(phoneKeyPathProblem('C:\\keys\\phone.json', ROOT, win32)).toBeNull();
    });
  });

  it('the file path must be a full path outside the checkout, and the reason never repeats the path', () => {
    const root = process.platform === 'win32' ? 'C:\\work\\checkout' : '/work/checkout';
    const inside = process.platform === 'win32' ? 'C:\\work\\checkout\\keys\\phone.json' : '/work/checkout/keys/phone.json';
    const outside = process.platform === 'win32' ? 'C:\\keys\\phone.json' : '/keys/phone.json';
    expect(phoneKeyPathProblem(outside, root)).toBeNull();
    for (const bad of [inside, root, 'phone.json', '', true, undefined]) {
      const why = phoneKeyPathProblem(bad, root);
      expect(why).not.toBeNull();
      if (typeof bad === 'string' && bad.length > 0) expect(why).not.toContain(bad);
    }
  });
});
