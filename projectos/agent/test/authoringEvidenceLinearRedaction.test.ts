/**
 * LINEAR REDACTION, PROVEN AGAINST THE PATTERNS IT REPLACED.
 *
 * Two regular expressions on the authoring-evidence path are quadratic on ordinary-looking input and are
 * now applied by linear scanners: the JWT shape (`redactJwtShapes`, `hasJwtShape`, `jwtShapeSpans`) inside
 * `redactSecrets` and `containsSecret`, and the credential-named assignment (`redact` in loop/verification)
 * that `redactSecrets` runs first. The ORIGINAL expressions are kept here, verbatim, as the reference, and
 * every test compares the new code against them.
 *
 * WHAT IS PROVEN HERE. The hand table below; seeded differentials of 300,000 random short strings and 50,000
 * token-assembled strings for each function; whole-function equality for `redactSecrets`, `containsSecret`
 * and the named-value `redact`; and work bounds at 200,000 characters that the original expressions exceed.
 * The exhaustive small-alphabet checks were run outside this file (see the phase report).
 */
import { describe, test, expect } from 'vitest';

import { containsSecret, hasJwtShape, jwtShapeSpans, normaliseEscapes, redactJwtShapes, redactSecrets } from '../src/authoringEvidence.js';
import { redact as redactCredentialAssignments } from '../src/loop/verification.js';

const REDACTED = '[REDACTED]';

// ---- the ORIGINAL patterns, verbatim, in their original order -----------------------------------------------

const ORIGINAL_PATTERNS: readonly RegExp[] = [
  /\bsbp_[A-Za-z0-9]{20,}\b/g,
  /\bsb_secret_[A-Za-z0-9_-]{15,}\b/g,
  /\bsb_publishable_[A-Za-z0-9_-]{15,}\b/g,
  /\bvcp_[A-Za-z0-9]{20,}\b/g,
  /\bgh[posru]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\b[sr]k_(?:live|test)_[A-Za-z0-9]{20,}\b/g,
  /\bre_[A-Za-z0-9]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g,
  /\bsk-proj-[A-Za-z0-9_-]{20,}\b/g,
  /\bsk-svcacct-[A-Za-z0-9_-]{20,}\b/g,
  /\bsk-admin-[A-Za-z0-9_-]{20,}\b/g,
  /\bsk-[A-Za-z0-9]{40,}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
];
const ORIGINAL_JWT = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g;
const ORIGINAL_CREDENTIAL_ASSIGNMENT = /((?:[A-Za-z0-9_-]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL)[A-Za-z0-9_-]*)\s*[:=]\s*)(\S+)/gi;

/** The original `redactSecrets`: normalised, then the original named-value pass, then the original pattern list. */
function referenceRedactSecrets(input: string): string {
  let out = normaliseEscapes(input).replace(ORIGINAL_CREDENTIAL_ASSIGNMENT, (_m, prefix: string) => `${prefix}<redacted>`);
  for (const pattern of ORIGINAL_PATTERNS) out = out.replace(pattern, REDACTED);
  return out;
}

/** The original `containsSecret`: each original pattern, on the text and on its normalised form. */
function referenceContains(input: string): boolean {
  const normalised = normaliseEscapes(input);
  return ORIGINAL_PATTERNS.some((pattern) => {
    pattern.lastIndex = 0;
    if (pattern.test(input)) return true;
    pattern.lastIndex = 0;
    return pattern.test(normalised);
  });
}

function originalSpans(text: string): Array<[number, number]> {
  return [...text.matchAll(ORIGINAL_JWT)].map((m) => [m.index ?? 0, (m.index ?? 0) + m[0].length]);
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

/** Weighted symbols for the structure: e y J, letters, digits, _ - . space newline quote, a non-ASCII letter. */
const SYMBOLS: ReadonlyArray<readonly [string, number]> = [
  ['e', 3], ['y', 3], ['J', 3], ['a', 2], ['Z', 2], ['0', 2], ['9', 2], ['_', 1], ['-', 3], ['.', 3],
  [' ', 1], ['\n', 1], ['"', 1], ['é', 1],
];
const SYMBOL_WEIGHT = SYMBOLS.reduce((sum, [, w]) => sum + w, 0);

function weightedString(rnd: () => number, maxLen: number): string {
  const len = Math.floor(rnd() * (maxLen + 1));
  let s = '';
  for (let i = 0; i < len; i += 1) {
    let r = rnd() * SYMBOL_WEIGHT;
    for (const [c, w] of SYMBOLS) {
      r -= w;
      if (r < 0) {
        s += c;
        break;
      }
    }
  }
  return s;
}

const TOKENS = [
  'eyJ', 'eyJ', 'eyJ-', 'e', 'y', 'J', 'eyJa', '-', '_', '.', 'a', 'aaaaaaaaaa', 'bbbbbbbbbbbb', 'ccccc', 'cccc-',
  '-----', '1234567890', ' ', '\n', '"', 'é', 'x-', '-eyJ', '.a.', 'ab.cd', 'Z', 'EYJ', '\u0301',
  'KEY', 'key', 'TOKEN', 'PASSWORD', 'CREDENTIAL', ':', '=', 'sk-ant-', 'AKIA', '-----BEGIN PRIVATE KEY-----',
];

function tokenString(rnd: () => number): string {
  const k = 1 + Math.floor(rnd() * 14);
  let s = '';
  for (let i = 0; i < k; i += 1) s += TOKENS[Math.floor(rnd() * TOKENS.length)];
  return s;
}

describe('JWT shape scanner against the original expression', () => {
  test('hand table: every case agrees with the original, span for span', () => {
    const a = 'a'.repeat(10);
    const b = 'b'.repeat(10);
    const c = 'c'.repeat(5);
    const cases: Array<[string, string]> = [
      ['plain', `eyJ${a}.${b}.${c}`],
      ['trailing space', `eyJ${a}.${b}.${c} x`],
      ['hyphen before', `x-eyJ${a}.${b}.${c}`],
      ['hyphen before, hyphen after', `x-eyJ${a}.${b}.${c}-`],
      ['word before (no match)', `xeyJ${a}.${b}.${c}`],
      ['underscore before (no match)', `_eyJ${a}.${b}.${c}`],
      ['dot before', `.eyJ${a}.${b}.${c}`],
      ['segment one 9 long (no match)', `eyJ${'a'.repeat(9)}.${b}.${c}`],
      ['segment two 9 long (no match)', `eyJ${a}.${'b'.repeat(9)}.${c}`],
      ['segment three 4 long (no match)', `eyJ${a}.${b}.${'c'.repeat(4)}`],
      ['segment three ends in hyphen', `eyJ${a}.${b}.cccc-`],
      ['segment three only hyphens', `eyJ${a}.${b}.-----`],
      ['segment three hyphens then word', `eyJ${a}.${b}.---a`],
      ['segment three hyphens then space', `eyJ${a}.${b}.------ x`],
      ['segment three with a dot inside', `eyJ${a}.${b}.ccccc.dd`],
      ['space inside segment one (no match)', `eyJ${'a'.repeat(4)} ${'a'.repeat(6)}.${b}.${c}`],
      ['hyphen inside segment one', `eyJ${'a-'.repeat(5)}.${b}.${c}`],
      ['two tokens', `eyJ${a}.${b}.${c} eyJ${a}.${b}.${c}`],
      ['two tokens joined by hyphen', `eyJ${a}.${b}.${c}-eyJ${a}.${b}.${c}`],
      ['eyJ inside eyJ', `eyJeyJ${a}.${b}.${c}`],
      ['eyJ-eyJ run', `eyJ-eyJ-eyJ-${a}.${b}.${c}`],
      ['uppercase EYJ (no match)', `EYJ${a}.${b}.${c}`],
      ['non-ASCII in segment three (no match)', `eyJ${a}.${b}.ccccé`],
      ['non-ASCII before', `éeyJ${a}.${b}.${c}`],
      ['newline inside segment one (no match)', `eyJ${a}\n.${b}.${c}`],
      ['quoted', `"eyJ${a}.${b}.${c}"`],
      ['segment three exactly 5 then word', `eyJ${a}.${b}.ccccc`],
      ['bare prefix', 'eyJ'],
      ['empty', ''],
      ['ends after segment two', `eyJ${a}.${b}`],
      ['nine-long segment one after hyphen (no match)', `x-eyJ${'a'.repeat(9)}.${b}.${c}`],
      ['digit before (no match)', `1eyJ${a}.${b}.${c}`],
      ['hyphen run before', `--eyJ${a}.${b}.${c}`],
    ];
    for (const [name, text] of cases) {
      expect(jwtShapeSpans(text), name).toEqual(originalSpans(text));
      expect(text.replace(ORIGINAL_JWT, REDACTED), name).toBe(redactJwtShapes(text));
      expect(hasJwtShape(text), name).toBe(originalSpans(text).length > 0);
    }
    expect(redactJwtShapes(`x-eyJ${a}.${b}.${c}`)).toBe(`x-${REDACTED}`);
  });

  test('seeded differential: 300,000 short random strings and 50,000 token-assembled strings', () => {
    const rnd = mulberry32(0x0f48);
    let withMatch = 0;
    for (let i = 0; i < 300000; i += 1) {
      const text = weightedString(rnd, 80);
      const expected = originalSpans(text);
      if (expected.length > 0) withMatch += 1;
      expect(jwtShapeSpans(text)).toEqual(expected);
    }
    const rnd2 = mulberry32(0x0f4801);
    for (let i = 0; i < 50000; i += 1) {
      const text = tokenString(rnd2);
      const expected = originalSpans(text);
      if (expected.length > 0) withMatch += 1;
      expect(jwtShapeSpans(text)).toEqual(expected);
      expect(redactJwtShapes(text)).toBe(text.replace(ORIGINAL_JWT, REDACTED));
    }
    expect(withMatch).toBeGreaterThan(0);
  }, 300000);
});

describe('whole-function equality with the original pipeline', () => {
  test('redactSecrets and containsSecret agree with the original pattern list and named-value pass', () => {
    const rnd = mulberry32(0x0f4802);
    const check = (text: string): void => {
      expect(redactSecrets(text)).toBe(referenceRedactSecrets(text));
      expect(containsSecret(text)).toBe(referenceContains(text));
    };
    for (let i = 0; i < 300000; i += 1) check(weightedString(rnd, 80));
    const rnd2 = mulberry32(0x0f4803);
    for (let i = 0; i < 50000; i += 1) check(tokenString(rnd2));
  }, 300000);

  test('the named-value pass agrees with the original expression, including non-ASCII and NBSP', () => {
    const rnd = mulberry32(0x0f4804);
    const symbols = ['K', 'E', 'Y', 'k', 'e', 'y', 'T', 'O', 'N', 'a', '0', '_', '-', ':', '=', ' ', '\n', '\t', '"', 'é', 'ſ', 'ı', '\u00a0', '.', 'S', 'P', 'A', 'W'];
    const tokens = ['KEY', 'key', 'TOKEN', 'PASSWORD', 'CREDENTIAL', 'SECRET', 'x', 'ab-', '_', '-', ':', '=', ' ', '\n', 'é', '\u00a0', 'v', '"', 'KEY:', ' = ', '.', 'sk-', 'PASSWD'];
    const ref = (t: string): string => t.replace(ORIGINAL_CREDENTIAL_ASSIGNMENT, (_m, p: string) => `${p}<redacted>`);
    for (let i = 0; i < 300000; i += 1) {
      const len = Math.floor(rnd() * 61);
      let s = '';
      for (let j = 0; j < len; j += 1) s += symbols[Math.floor(rnd() * symbols.length)];
      expect(redactCredentialAssignments(s)).toBe(ref(s));
    }
    for (let i = 0; i < 50000; i += 1) {
      const k = 1 + Math.floor(rnd() * 12);
      let s = '';
      for (let j = 0; j < k; j += 1) s += tokens[Math.floor(rnd() * tokens.length)];
      expect(redactCredentialAssignments(s)).toBe(ref(s));
    }
  }, 300000);

  test('the named-value pass: the hand table', () => {
    const cases = ['token: abc', 'TOKEN=abc', 'my_key = value', 'api-key:x', 'xKEYx:  y', 'KEY:', 'KEY: ', 'KEY :\n v',
      'KEY\t=\tv', 'KEY=', 'KEY==v', 'password:"a b"', 'PASSWD= s', 'CREDENTIALS: z', 'secre: t', 'secret : ',
      'a-b-KEY-c:d', 'key:val key2:val2', 'KEY_:v', '-KEY:v', 'KEY.x: v', 'KEY:v:w', 'é KEY:v', 'KEYé:v',
      'ſecret: v', '\u00a0KEY:\u00a0v', 'KEY:\u00a0', 'KEY ::v', 'KEY =  =v', '', 'KEY', 'xx KEY:a KEY:b', 'KEYKEY:v'];
    for (const text of cases) {
      expect(redactCredentialAssignments(text), JSON.stringify(text)).toBe(
        text.replace(ORIGINAL_CREDENTIAL_ASSIGNMENT, (_m, p: string) => `${p}<redacted>`),
      );
    }
  });
});

describe('work bounds at 200,000 characters', () => {
  // Measured on the development machine against the ORIGINAL code (the old build, before this change): redactSecrets on
  // 'eyJ-'.repeat(50000), 200,000 characters, took 68 s, and the named-value pass on 'a'.repeat(200000) took 60 s.
  // The linear scans take a few milliseconds at this size. The bound is a second, which the original exceeds by
  // more than sixty times on each of these inputs.
  const BOUND_MS = 1000;

  test('JWT shape on a 200,000-character dotless run of eyJ- prefixes', () => {
    const text = 'eyJ-'.repeat(50000);
    const t0 = performance.now();
    expect(jwtShapeSpans(text)).toEqual([]);
    expect(performance.now() - t0).toBeLessThan(BOUND_MS);
  });

  test('redactSecrets on 200,000 characters of JWT-shaped and name-shaped runs', () => {
    const text = 'eyJ-'.repeat(25000) + 'a'.repeat(100000) + ('eyJ' + 'a'.repeat(12) + '.').repeat(3000);
    const t0 = performance.now();
    redactSecrets(text);
    expect(performance.now() - t0).toBeLessThan(BOUND_MS);
  });

  test('containsSecret on 200,000 characters of dotted segments (each run a full match)', () => {
    const text = ('eyJ' + 'a'.repeat(12) + '.').repeat(10000);
    const t0 = performance.now();
    expect(containsSecret(text)).toBe(true);
    expect(performance.now() - t0).toBeLessThan(BOUND_MS);
  });

  test('the named-value pass on 200,000 characters of one name run', () => {
    const text = 'a'.repeat(200000);
    const t0 = performance.now();
    expect(redactCredentialAssignments(text)).toBe(text);
    expect(performance.now() - t0).toBeLessThan(BOUND_MS);
  });
});
