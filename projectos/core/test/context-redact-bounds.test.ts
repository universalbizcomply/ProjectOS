import { describe, expect, it } from 'vitest';
import {
  JSON_FIELD,
  cleanForSummariser,
  holdsSecretShape,
  redactConfigured,
  redactPrivateKeyBlocks,
  redactSecrets,
} from '../src/context/redact.js';
import { foldMemoryLines } from '../src/memory/store.js';

// The patterns before the CONFIGURED, JSON_FIELD and PRIVATE_KEY changes, copied verbatim as the
// reference. Do not change them. The URL_PASSWORD reference is the pre-anchor pattern, so the
// composed check below compares against the original redactor as a whole.
const R = '[REDACTED]';
const ORIG_PREFIXED_SOURCE = [
  String.raw`sk-[A-Za-z0-9_-](?:\.?[A-Za-z0-9_-]){9,}`,
  String.raw`ghp_[A-Za-z0-9]{10,}`,
  String.raw`github_pat_[A-Za-z0-9_]{10,}`,
  String.raw`gh[ousr]_[A-Za-z0-9]{10,}`,
  String.raw`xapp-\d+-[A-Za-z0-9-]{10,}`,
  String.raw`xox[baprs]-[A-Za-z0-9-]{10,}`,
  String.raw`AIza[A-Za-z0-9_-]{30,}`,
  String.raw`AKIA[A-Z0-9]{16}`,
  String.raw`(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}`,
  String.raw`SG\.[A-Za-z0-9_-]{10,}`,
  String.raw`hf_[A-Za-z0-9]{10,}`,
  String.raw`npm_[A-Za-z0-9]{10,}`,
  String.raw`pypi-[A-Za-z0-9_-]{10,}`,
];
const ORIG_PREFIXED = new RegExp(`(?<![A-Za-z0-9_-])(?:${ORIG_PREFIXED_SOURCE.join('|')})`, 'g');
const ORIG_SECRET_NAMES = 'API_?KEY|KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASS|PW|CREDENTIAL|AUTH';
const ORIG_ASSIGNED = new RegExp(String.raw`(?<![A-Z0-9_])((?:[A-Z0-9_]{0,50}_)?(?:${ORIG_SECRET_NAMES})(?:_[A-Z0-9_]{0,50})?\s*=\s*)(?:"[^"\n]*"|'[^'\n]*'|\S+)`, 'g');
const ORIG_CONFIGURED = /(?<![A-Za-z])((?:password|passwd|pwd|passphrase|secret|credential|token|api[ _.-]?key)(?:[_.-][A-Za-z0-9_.-]*)?\s*:\s*)(?:"[^"\n]*"|'[^'\n]*'|\S+)/gi;
const ORIG_JSON_FIELD = /("[A-Za-z0-9_.-]*(?:api_?key|token|secret|password|passwd|credential)[A-Za-z0-9_.-]*"\s*:\s*)"(?:[^"\\\n]|\\.)*"/gi;
const ORIG_URL_PASSWORD = /([a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)[^\s@/]+@/gi;
const ORIG_AUTH_HEADER = /((?:Proxy-)?Authorization:\s*)([A-Za-z][\w.+-]*\s+)?[^\s"']+/gi;
const ORIG_PRIVATE_KEY = /-----BEGIN[A-Z ]*PRIVATE KEY-----[\s\S]*?-----END[A-Z ]*PRIVATE KEY-----/g;
const ORIG_JWT = /eyJ[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_=-]{4,}){0,2}/g;
const ORIG_HIDDEN = /(?![\n\t])[\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}]/gu;

function originalShapes(text: string): string {
  return text.replace(ORIG_PRIVATE_KEY, R).replace(ORIG_JWT, R).replace(ORIG_PREFIXED, R);
}
function originalRedactSecrets(text: string): string {
  return originalShapes(text)
    .replace(ORIG_AUTH_HEADER, `$1$2${R}`)
    .replace(ORIG_ASSIGNED, `$1${R}`)
    .replace(ORIG_JSON_FIELD, `$1"${R}"`)
    .replace(ORIG_CONFIGURED, `$1${R}`)
    .replace(ORIG_URL_PASSWORD, `$1${R}@`);
}
function originalHoldsSecretShape(text: string): boolean {
  return originalShapes(text) !== text;
}
function originalCleanForSummariser(text: string): string {
  return originalRedactSecrets(foldMemoryLines(text).replace(ORIG_HIDDEN, ''));
}

// Seeded generator (mulberry32). Every run sees the same strings.
function rng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function generate(next: () => number, atoms: string[], maxAtoms: number, maxLength: number): string {
  const count = Math.floor(next() * (maxAtoms + 1));
  let s = '';
  for (let i = 0; i < count; i++) s += atoms[Math.floor(next() * atoms.length)];
  return s.length > maxLength ? s.slice(0, maxLength) : s;
}

const CONFIGURED_ATOMS = ['token', 'password', 'passwd', 'pwd', 'passphrase', 'secret', 'credential', 'api', 'key', 'API', 'KEY',
  'Token', 'PASSWORD', '_', '.', '-', ':', ' ', '\n', '\t', '"', "'", 'x', '1', 'a', 'Z', '=', '\u017Fecret', 'K', 'pass', 'word',
  ': ', ':"', '"v"', 'p', 'wd', 'e', 'y'];
const CHARACTERS = 'tokenpsdwrdaiKEYHT_.-:"\'\n\t x1\\=/\u017F'.split('');
const JSON_ATOMS = ['"', '"', '\\', '\n', ':', ' ', 'token', 'secret', 'api_key', 'Api.Key', 'passwd', 'credential', 'password',
  'a', 'x', '.', '-', '_', '1', 'tok', 'en', '\\"', '\\\\', ': "', '": "', '"v"', '"tok": "a"', '\t', '\u017Fecret', 'K'];
const PRIVATE_KEY_ATOMS = ['-----BEGIN ', '-----END ', 'PRIVATE KEY-----', 'RSA ', 'EC ', 'PRIVATE KEY', '-----', '-', '--', 'A', 'x',
  '\n', ' ', 'BEGIN', 'END', 'PRIVATE', 'KEY-----', 'ED ', 'ab1'];
const COMPOSED_ATOMS = [...CONFIGURED_ATOMS, ...JSON_ATOMS, ...PRIVATE_KEY_ATOMS,
  'postgres://bob:hunter2@db.test', 'sk-abcdefghij1234', 'ghp_abcdefghij12', 'Authorization: Bearer abc', 'API_KEY=zz',
  'eyJabcdefghijk.abcd.abcd', '\u200B', 'token.', 'token:', 'password: ', '"token": "v"', 'https://u:p@h', 'npm_abcdefghij'];

describe('CONFIGURED: equivalence table (checked against the original pattern)', () => {
  it.each([
    ['a keyword with a colon', 'password: hunter2', 'password: [REDACTED]'],
    ['an underscore suffix', 'my_token: x', 'my_token: [REDACTED]'],
    ['a quoted value is taken whole', 'x.token:  "a b"', 'x.token:  [REDACTED]'],
    ['api key with a space', 'api key: zz', 'api key: [REDACTED]'],
    ['no colon, so the keyword rule does not fire', 'api-key 1', 'api-key 1'],
    ['keywords joined by dots', 'token.token.token:v', 'token.token.token:[REDACTED]'],
    ['keyword after a dot', 'a.token: x', 'a.token: [REDACTED]'],
    ['keyword after a dot, value is a dot', '.token:.', '.token:[REDACTED]'],
    ['letter before the keyword blocks it', 'xtoken: y', 'xtoken: y'],
    ['a space in the tail blocks it', 'token.abc def: z', 'token.abc def: z'],
    ['a dotted tail before the colon', 'secret.key.x: v', 'secret.key.x: [REDACTED]'],
    ['the separator spans a newline', 'password:\n  x', 'password:\n  [REDACTED]'],
    ['the first keyword in a run takes the match', 'token.password: v', 'token.password: [REDACTED]'],
    ['a keyword in the value of another', 'password: token: v', 'password: [REDACTED] v'],
    ['a long s before the keyword is not s', '\u017Fecret: x', '\u017Fecret: x'],
    ['no value, no match', 'token:', 'token:'],
    ['an unclosed quote takes the bare run', 'password: "abc', 'password: [REDACTED]'],
  ])('%s', (_, input, expected) => {
    expect(originalRedactSecrets(input)).toBe(expected);
    expect(redactSecrets(input)).toBe(expected);
  });
});

describe('JSON_FIELD: equivalence table (checked against the original pattern)', () => {
  it.each([
    ['a token field', '{"token": "abc"}', '{"token": "[REDACTED]"}'],
    ['a key with a suffix', '{"api_key_v2": "x"}', '{"api_key_v2": "[REDACTED]"}'],
    ['a key without a keyword', '{"name": "abc"}', '{"name": "abc"}'],
    ['an escaped quote in the value', '{"password": "a\\"b"}', '{"password": "[REDACTED]"}'],
    ['an unclosed key', '"token token', '"token token'],
    ['a dotted key', '{"a.token.b": "v"}', '{"a.token.b": "[REDACTED]"}'],
    ['a space in the key', '{"my token": "v"}', '{"my token": "v"}'],
    ['a hyphen breaks the keyword', '{"API-KEY": "v"}', '{"API-KEY": "v"}'],
    ['a newline in the value', '{"token": "a\nb"}', '{"token": "a\nb"}'],
  ])('%s', (_, input, expected) => {
    expect(originalRedactSecrets(input)).toBe(expected);
    expect(redactSecrets(input)).toBe(expected);
  });
});

describe('PRIVATE_KEY: equivalence table (checked against the original pattern)', () => {
  it.each([
    ['a PEM block', '-----BEGIN RSA PRIVATE KEY-----\nMII\n-----END RSA PRIVATE KEY-----', '[REDACTED]'],
    ['a block with no END stays', '-----BEGIN PRIVATE KEY-----\nabc', '-----BEGIN PRIVATE KEY-----\nabc'],
    ['an END that overlaps the BEGIN does not close it', '-----BEGIN PRIVATE KEY-----END PRIVATE KEY-----',
      '-----BEGIN PRIVATE KEY-----END PRIVATE KEY-----'],
    ['a complete block then an unterminated one', 'A -----BEGIN PRIVATE KEY-----x-----END PRIVATE KEY----- B -----BEGIN PRIVATE KEY-----y',
      'A [REDACTED] B -----BEGIN PRIVATE KEY-----y'],
    ['a label with letters', '-----BEGIN EC PRIVATE KEY-----\nx\n-----END EC PRIVATE KEY-----', '[REDACTED]'],
    ['text after the last END stays', '-----BEGIN PRIVATE KEY-----x-----END PRIVATE KEY----- tail', '[REDACTED] tail'],
  ])('%s', (_, input, expected) => {
    expect(originalRedactSecrets(input)).toBe(expected);
    expect(redactSecrets(input)).toBe(expected);
  });
});

describe('pattern-level differential against the original patterns', () => {
  const N_SHORT = 200_000;
  const N_LONG = 20_000;
  const N_CHARS = 60_000;

  it('CONFIGURED: redactConfigured equals the original pattern', () => {
    const next = rng(0xc0f1);
    let changed = 0;
    const check = (s: string) => {
      const expected = s.replace(ORIG_CONFIGURED, `$1${R}`);
      if (expected !== s) changed++;
      expect(redactConfigured(s), `input ${JSON.stringify(s)}`).toBe(expected);
    };
    for (let i = 0; i < N_SHORT; i++) check(generate(next, CONFIGURED_ATOMS, 12, 40));
    for (let i = 0; i < N_CHARS; i++) check(generate(next, CHARACTERS, 40, 40));
    for (let i = 0; i < N_LONG; i++) check(generate(next, CONFIGURED_ATOMS, 120, 4000));
    expect(changed).toBeGreaterThan(5000);
  });

  it('JSON_FIELD: the new pattern equals the original pattern', () => {
    const next = rng(0x75a1);
    let changed = 0;
    const check = (s: string) => {
      const expected = s.replace(ORIG_JSON_FIELD, `$1"${R}"`);
      if (expected !== s) changed++;
      expect(s.replace(JSON_FIELD, `$1"${R}"`), `input ${JSON.stringify(s)}`).toBe(expected);
    };
    for (let i = 0; i < N_SHORT; i++) check(generate(next, JSON_ATOMS, 12, 40));
    for (let i = 0; i < N_CHARS; i++) check(generate(next, CHARACTERS, 40, 40));
    for (let i = 0; i < N_LONG; i++) check(generate(next, JSON_ATOMS, 120, 4000));
    expect(changed).toBeGreaterThan(2000);
  });

  it('PRIVATE_KEY: redactPrivateKeyBlocks equals the original pattern', () => {
    const next = rng(0x9e1b);
    let changed = 0;
    const check = (s: string) => {
      const expected = s.replace(ORIG_PRIVATE_KEY, R);
      if (expected !== s) changed++;
      expect(redactPrivateKeyBlocks(s), `input ${JSON.stringify(s)}`).toBe(expected);
    };
    for (let i = 0; i < N_SHORT; i++) check(generate(next, PRIVATE_KEY_ATOMS, 12, 40));
    for (let i = 0; i < N_CHARS; i++) check(generate(next, CHARACTERS, 40, 40));
    for (let i = 0; i < N_LONG; i++) check(generate(next, PRIVATE_KEY_ATOMS, 120, 4000));
    expect(changed).toBeGreaterThan(500);
  });
});

describe('composed differential: the whole redactor against the original redactor', () => {
  it('redactSecrets, holdsSecretShape and cleanForSummariser give the same output on 125,000+ strings', () => {
    const next = rng(0xc0de43);
    let changed = 0;
    const check = (s: string) => {
      const expected = originalRedactSecrets(s);
      if (expected !== s) changed++;
      expect(redactSecrets(s), `redactSecrets ${JSON.stringify(s)}`).toBe(expected);
      expect(holdsSecretShape(s), `holdsSecretShape ${JSON.stringify(s)}`).toBe(originalHoldsSecretShape(s));
    };
    for (let i = 0; i < 120_000; i++) check(generate(next, COMPOSED_ATOMS, 12, 200));
    for (let i = 0; i < 5_000; i++) check(generate(next, COMPOSED_ATOMS, 120, 3000));
    for (let i = 0; i < 20_000; i++) {
      const s = generate(next, COMPOSED_ATOMS, 12, 200);
      expect(cleanForSummariser(s), `cleanForSummariser ${JSON.stringify(s)}`).toBe(originalCleanForSummariser(s));
    }
    expect(changed).toBeGreaterThan(20_000);
  });
});

describe('work bound on adversarial inputs (200,000 characters)', () => {
  // The original patterns took about 3.4 s, 3.6 s and 0.23 s at 200k on the same shapes. The bound
  // is generous so the test does not depend on machine speed.
  const BOUND_MS = 2000;
  const N = 200_000;
  it.each([
    ['CONFIGURED: a keyword every six characters', 'token.'.repeat(N / 6)],
    ['JSON_FIELD: an open key quote then keywords, no closing quote', '"' + 'token'.repeat(N / 5)],
    ['PRIVATE_KEY: BEGIN markers with no END', '-----BEGIN PRIVATE KEY-----'.repeat(N / 27)],
  ])('%s', (_, input) => {
    const started = performance.now();
    const output = redactSecrets(input);
    const elapsed = performance.now() - started;
    expect(output).toBe(input);
    expect(elapsed).toBeLessThan(BOUND_MS);
  });

  it('CONFIGURED with a value at the end still redacts within the bound', () => {
    const input = 'token.'.repeat(N / 6) + ': hunter2';
    const started = performance.now();
    const output = redactSecrets(input);
    expect(performance.now() - started).toBeLessThan(BOUND_MS);
    expect(output).toBe('token.'.repeat(N / 6) + ': [REDACTED]');
  });
});
