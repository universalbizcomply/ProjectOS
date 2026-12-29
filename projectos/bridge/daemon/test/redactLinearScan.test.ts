/**
 * LINEAR REDACTION, PROVEN AGAINST THE EXPRESSIONS IT REPLACED (F49b).
 *
 * Two expressions in `src/utils/redact.ts` are quadratic on ordinary-looking input and are now applied by
 * linear scanners: the JWT shape (last element of the value list, applied by `redactJwtShapes`) and the
 * key-value assignment (`KEY_VALUE_PATTERN`, applied by `redactKeyValueAssignments`). The ORIGINAL
 * expressions are kept here verbatim, in their original order, as the reference. Every check compares the
 * exported functions `redact`, `containsSecret` and `redactValue` against a reference pipeline rebuilt from
 * those originals.
 *
 * WHAT IS PROVEN HERE. A hand table of edge cases; seeded differentials of 200,000 JWT-alphabet strings and
 * 200,000 key-value-alphabet strings, each compared on `redact` and `containsSecret`; `redactValue` on nested
 * values; work bounds (200,000 characters against 100,000 under 3x) for the adversarial shapes that made the
 * originals slow; and an adversarial shape search over generated repeated units with a generous fixed bound.
 */
import { describe, expect, test } from 'vitest';

import { containsSecret, redact, redactValue } from '../src/utils/redact.js';

const REDACTED = '[REDACTED]';

// ---- the ORIGINAL patterns (main 85d31de9), verbatim, in their original order --------------------------------

const ORIGINAL_VALUE_PATTERNS: readonly RegExp[] = [
  /\bsbp_[A-Za-z0-9]{20,}\b/g,
  /\bsb_secret_[A-Za-z0-9_-]{15,}\b/g,
  /\bsb_publishable_[A-Za-z0-9_-]{15,}\b/g,
  /\bvcp_[A-Za-z0-9]{20,}\b/g,
  /\bgh[posru]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\b[sr]k_(?:live|test)_[A-Za-z0-9]{20,}\b/g,
  /\bre_[A-Za-z0-9]{20,}\b/g,
  /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g,
  /\bsk-proj-[A-Za-z0-9_-]{20,}\b/g,
  /\bsk-svcacct-[A-Za-z0-9_-]{20,}\b/g,
  /\bsk-admin-[A-Za-z0-9_-]{20,}\b/g,
  /\bsk-[A-Za-z0-9]{40,}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g, // JWT
];

const ORIGINAL_KEY_VALUE_PATTERN =
  /((?:service_role|access_token|api[_-]?key|secret|password|token|private[_-]?key)\s*["']?\s*[:=]\s*["']?)([^\s"',]{6,})/gi;

/** The original `redact`: the value list in order, then the key-value expression. */
function referenceRedact(input: string): string {
  let out = input;
  for (const pat of ORIGINAL_VALUE_PATTERNS) {
    out = out.replace(pat, REDACTED);
  }
  out = out.replace(ORIGINAL_KEY_VALUE_PATTERN, (_m, prefix: string) => `${prefix}${REDACTED}`);
  return out;
}

/** The original `containsSecret`. */
function referenceContainsSecret(input: string): boolean {
  return ORIGINAL_VALUE_PATTERNS.some((pat) => {
    pat.lastIndex = 0;
    return pat.test(input);
  });
}

/** The original `redactValue`, over the original `redact`. */
function referenceRedactValue(value: unknown): unknown {
  if (typeof value === 'string') return referenceRedact(value);
  if (Array.isArray(value)) return value.map((v) => referenceRedactValue(v));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = referenceRedactValue(v);
    }
    return out;
  }
  return value;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(rnd: () => number, items: readonly T[]): T => items[Math.floor(rnd() * items.length)] as T;

// ---- hand table ----------------------------------------------------------------------------------------------

const JWT_A = 'a'.repeat(10);
const JWT_B = 'b'.repeat(10);
const JWT_C = 'c'.repeat(5);
const JWT_TOKEN = `eyJ${JWT_A}.${JWT_B}.${JWT_C}`;

const HAND_CASES: readonly string[] = [
  '',
  'plain text with nothing to redact',
  // JWT shape
  JWT_TOKEN,
  `${JWT_TOKEN} trailing`,
  `x-${JWT_TOKEN}`,
  `x-${JWT_TOKEN}-`,
  `xeyJ${JWT_A}.${JWT_B}.${JWT_C}`,
  `_${JWT_TOKEN}`,
  `.${JWT_TOKEN}`,
  `eyJ${'a'.repeat(9)}.${JWT_B}.${JWT_C}`,
  `eyJ${JWT_A}.${'b'.repeat(9)}.${JWT_C}`,
  `eyJ${JWT_A}.${JWT_B}.${'c'.repeat(4)}`,
  `eyJ${JWT_A}.${JWT_B}.cccc-`,
  `eyJ${JWT_A}.${JWT_B}.---a`,
  `eyJ${JWT_A}.${JWT_B}.ccccc.dd`,
  `eyJ${'a-'.repeat(5)}.${JWT_B}.${JWT_C}`,
  `${JWT_TOKEN} ${JWT_TOKEN}`,
  `${JWT_TOKEN}-${JWT_TOKEN}`,
  `eyJeyJ${JWT_A}.${JWT_B}.${JWT_C}`,
  `eyJ-eyJ-eyJ-${JWT_A}.${JWT_B}.${JWT_C}`,
  `EYJ${JWT_A}.${JWT_B}.${JWT_C}`,
  `eyJ${JWT_A}.${JWT_B}.ccccé`,
  `éeyJ${JWT_A}.${JWT_B}.${JWT_C}`,
  `eyJ${JWT_A}\n.${JWT_B}.${JWT_C}`,
  `"${JWT_TOKEN}"`,
  `eyJ${JWT_A}.${JWT_B}`,
  'eyJ',
  'eyJ-'.repeat(50),
  'eyJa.'.repeat(50),
  `eyJ${'a'.repeat(200)}`,
  // key-value assignments
  'token=abcdefgh',
  'token=abcde',
  'token = "abcdefgh"',
  "token = 'abcdefgh'",
  'token: abcdefgh',
  'token:"abcdefgh",',
  "'api_key': 'abcdefgh'",
  'API-KEY:abcdefg',
  'Private_Key=abcdefgh',
  'SECRET\t:\n\tabcdefg',
  'mytoken=abcdefgh',
  'token==abcdefgh',
  'token: : abcdefgh',
  'token=abc,defghi',
  'token=abcdef token=ghijkl',
  `token${' '.repeat(50)}x`,
  `token:${' '.repeat(50)}`,
  `token${' '.repeat(50)}:${' '.repeat(50)}abcdefgh`,
  'token:\u00a0abcdefgh',
  'token:\u2028abcdefgh',
  'token:\ufeffabcdefgh',
  'token:\u3000abcdefgh',
  'ſecret=abcdefgh',
  'api\u212aey=abcdefgh',
  'service_role = "eyJnotajwt"',
  'access_token=abcdefgh',
  'password:abc\'defgh',
  'token="abcdef"x',
  'token: "abcdef\'',
  'Token: ABCDEFGH',
  'tokens=abcdefgh',
  'token=[REDACTED]',
  // both at once, and value-list feeding the key-value pass
  `token=${JWT_TOKEN}`,
  `password=${JWT_TOKEN}`,
  'token=sk-ant-abcdefghijklmnopqrstuvwxyz0123',
  'sbp_abcdefghijklmnopqrstu token=abcdefgh',
  'sk-proj-abcdefghijklmnopqrstuvwxyz ghp_abcdefghijklmnopqrstuvwxyz0123',
  'eyJabcdefghij.abcdefghij.abcde token: abcdefgh',
];

describe('redact and containsSecret agree with the original expressions', () => {
  test('hand table: every case agrees, value for value', () => {
    for (const text of HAND_CASES) {
      expect(redact(text), JSON.stringify(text)).toBe(referenceRedact(text));
      expect(containsSecret(text), JSON.stringify(text)).toBe(referenceContainsSecret(text));
    }
    expect(redact(`x-${JWT_TOKEN}`)).toBe(`x-${REDACTED}`);
    expect(redact('token=abcdefgh')).toBe(`token=${REDACTED}`);
  });

  test('redactValue agrees on nested values', () => {
    const value = {
      a: 'token=abcdefgh',
      b: [JWT_TOKEN, { c: 'x-eyJ-eyJ-eyJ-' }, 42, null, true],
      d: { e: `password : ${' '.repeat(20)}secret1` },
      f: undefined,
    };
    expect(redactValue(value)).toEqual(referenceRedactValue(value));
  });

  test('seeded differential: 200,000 JWT-alphabet strings', () => {
    // Alphabet from the brief: e, y, J, ., -, _, a, 9, space, /. Half the strings are drawn character by
    // character, which makes near-misses common; half are assembled from `eyJ`, class runs and dots, which
    // makes matches common.
    const rnd = mulberry32(0xf49b);
    const alphabet = ['e', 'y', 'J', '.', '-', '_', 'a', '9', ' ', '/'];
    const runAlphabet = ['a', '9', '-', '_', 'e', 'y', 'J'];
    let matches = 0;
    for (let i = 0; i < 200_000; i += 1) {
      let text = '';
      if (i % 2 === 0) {
        const len = Math.floor(rnd() * 61);
        for (let k = 0; k < len; k += 1) text += pick(rnd, alphabet);
      } else {
        // A JWT-shaped core with random noise on either side: `eyJ`, then three segments split by dots.
        const segment = (min: number): string => {
          let s = '';
          const run = min + Math.floor(rnd() * 8);
          for (let r = 0; r < run; r += 1) s += pick(rnd, runAlphabet);
          return s;
        };
        const noise = (): string => {
          let s = '';
          const k = Math.floor(rnd() * 3);
          for (let r = 0; r < k; r += 1) s += pick(rnd, ['-', ' ', '.', 'x', '/', 'e', 'eyJ', '_']);
          return s;
        };
        text = noise() + 'eyJ' + segment(7) + '.' + segment(7) + '.' + segment(2) + noise();
      }
      const expected = referenceRedact(text);
      if (expected !== text) matches += 1;
      expect(redact(text), JSON.stringify(text)).toBe(expected);
      expect(containsSecret(text), JSON.stringify(text)).toBe(referenceContainsSecret(text));
    }
    expect(matches).toBeGreaterThan(5_000);
  });

  test('seeded differential: 200,000 key-value-alphabet strings', () => {
    // The pattern's real keywords, `=`, `:`, spaces, tabs, quotes, newlines, a few value characters, and the
    // characters that only the Unicode `\s` and the `i` flag treat specially (long s, Kelvin sign, NBSP,
    // line separator, BOM, ideographic space).
    const rnd = mulberry32(0x4b1);
    const keywords = [
      'token', 'TOKEN', 'Token', 'secret', 'SECRET', 'password', 'PassWord', 'api_key', 'API-KEY', 'apikey',
      'api-key', 'private_key', 'private-key', 'service_role', 'access_token', 'ACCESS_TOKEN', 'tokens', 'ſecret',
      'api\u212aey', 'pass', 'key',
    ];
    const pieces = [
      '=', ':', '==', '::', ' ', '  ', '\t', '\n', '\r', '"', "'", ',', '\u00a0', '\u2028', '\ufeff', '\u3000',
      'abc', 'abcdef', 'abcdefgh', '1234567', 'x', '/', '-', '_', '.', '[REDACTED]',
    ];
    let matches = 0;
    for (let i = 0; i < 200_000; i += 1) {
      let text = '';
      const len = 1 + Math.floor(rnd() * 14);
      for (let k = 0; k < len; k += 1) {
        text += rnd() < 0.45 ? pick(rnd, keywords) : pick(rnd, pieces);
      }
      const expected = referenceRedact(text);
      if (expected !== text) matches += 1;
      expect(redact(text), JSON.stringify(text)).toBe(expected);
      expect(containsSecret(text), JSON.stringify(text)).toBe(referenceContainsSecret(text));
    }
    expect(matches).toBeGreaterThan(20_000);
  });
});

// ---- work bounds ---------------------------------------------------------------------------------------------

/** The best of `reps` runs, in milliseconds, so one slow scheduling slice does not decide the ratio. */
function bestOf(fn: () => void, reps = 5): number {
  let best = Number.POSITIVE_INFINITY;
  for (let r = 0; r < reps; r += 1) {
    const t0 = performance.now();
    fn();
    best = Math.min(best, performance.now() - t0);
  }
  return best;
}

/** The adversarial shapes that made the original expressions quadratic. */
const ADVERSARIAL_SHAPES: ReadonlyArray<readonly [string, (n: number) => string]> = [
  ['keyword followed by a long whitespace run, no terminator', (n) => `token${' '.repeat(n)}`],
  ['keyword followed by a long whitespace run, then a word', (n) => `token${' '.repeat(n)}x`],
  ['keyword and whitespace repeated', (n) => 'token '.repeat(n / 6)],
  ['keyword run', (n) => 'token'.repeat(n / 5)],
  ['keyword run with separators', (n) => 'api_key=='.repeat(n / 9)],
  ["'eyJ-' repeated", (n) => 'eyJ-'.repeat(n / 4)],
  ["'eyJ' followed by a long word run", (n) => `eyJ${'a'.repeat(n)}`],
  ["'eyJa.' repeated", (n) => 'eyJa.'.repeat(n / 5)],
  ['quote and colon after each keyword', (n) => 'token: " '.repeat(n / 9)],
];

describe('work bounds: 200,000 characters take under 3x the time of 100,000', () => {
  for (const [name, shape] of ADVERSARIAL_SHAPES) {
    test(name, () => {
      const small = shape(100_000);
      const large = shape(200_000);
      // Warm the JIT on the small input so the first measurement is not a compile.
      redact(small);
      const tSmall = bestOf(() => redact(small));
      const tLarge = bestOf(() => redact(large));
      expect(tLarge / Math.max(tSmall, 5), `${name}: ${tSmall.toFixed(2)} ms -> ${tLarge.toFixed(2)} ms`).toBeLessThan(3);
    });
  }
});

describe('adversarial shape search', () => {
  test('no generated repeated unit takes longer than 1,000 ms on 60,000 characters', () => {
    const rnd = mulberry32(0x5eed);
    const alphabet = ['e', 'y', 'J', '.', '-', '_', 'a', '9', ' ', '=', ':', '"', "'", '\n', 't', 'o', 'k', 'e', 'n'];
    const units: string[] = [];
    for (const a of alphabet) for (const b of alphabet) units.push(a + b);
    for (let i = 0; i < 300; i += 1) {
      const len = 1 + Math.floor(rnd() * 8);
      let unit = '';
      for (let k = 0; k < len; k += 1) unit += pick(rnd, alphabet);
      units.push(unit);
    }
    units.push('token', 'token ', 'token: ', 'eyJ-', 'eyJ', 'eyJa.', 'secret=', 'password : ', 'private_key\t=\t');
    const bound = 1_000;
    let worst = { unit: '', ms: 0 };
    for (const unit of units) {
      const text = unit.repeat(Math.ceil(60_000 / unit.length));
      const t0 = performance.now();
      redact(text);
      containsSecret(text);
      const ms = performance.now() - t0;
      if (ms > worst.ms) worst = { unit, ms };
      expect(ms, `unit ${JSON.stringify(unit)} took ${ms.toFixed(1)} ms`).toBeLessThan(bound);
    }
    expect(units.length).toBeGreaterThan(500);
    expect(worst.ms).toBeLessThan(bound);
  });
});
