/**
 * LINEAR REDACTION, PROVEN AGAINST THE EXPRESSION IT REPLACED (F49b).
 *
 * The JWT shape in `src/daemon/redact.ts` was the last element of the pattern list, and as a regular expression
 * it is quadratic on `'eyJ-'.repeat(k)`. It is now applied by a linear scanner at the same point in the order.
 * The ORIGINAL expression is kept here verbatim, and every check compares the exported `redact` and
 * `containsSecret` against a reference pipeline rebuilt from the original list.
 *
 * WHAT IS PROVEN HERE. A hand table; seeded differentials of 200,000 JWT-alphabet strings and 200,000 mixed
 * provider-key strings (so the order of the list around the JWT step is exercised); work bounds (200,000
 * characters against 100,000 under 3x) for the adversarial shapes; and an adversarial shape search over
 * generated repeated units with a generous fixed bound.
 */
import { describe, expect, test } from 'vitest';

import { containsSecret, redact } from '../src/daemon/redact.js';

const REDACTED = '[REDACTED]';

// ---- the ORIGINAL pattern list (main 85d31de9), verbatim, in its original order ------------------------------

const ORIGINAL_PATTERNS: readonly RegExp[] = [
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
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g,
];

/** The original `redact`. */
function referenceRedact(input: string): string {
  let out = input;
  for (const pat of ORIGINAL_PATTERNS) out = out.replace(pat, REDACTED);
  return out;
}

/** The original `containsSecret`. */
function referenceContainsSecret(input: string): boolean {
  return ORIGINAL_PATTERNS.some((pat) => {
    pat.lastIndex = 0;
    return pat.test(input);
  });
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

const A = 'a'.repeat(10);
const B = 'b'.repeat(10);
const C = 'c'.repeat(5);
const JWT = `eyJ${A}.${B}.${C}`;

const HAND_CASES: readonly string[] = [
  '',
  'ordinary text, nothing to see',
  JWT,
  `${JWT} tail`,
  `x-${JWT}`,
  `x-${JWT}-`,
  `xeyJ${A}.${B}.${C}`,
  `_${JWT}`,
  `.${JWT}`,
  `eyJ${'a'.repeat(9)}.${B}.${C}`,
  `eyJ${A}.${'b'.repeat(9)}.${C}`,
  `eyJ${A}.${B}.${'c'.repeat(4)}`,
  `eyJ${A}.${B}.cccc-`,
  `eyJ${A}.${B}.---a`,
  `eyJ${A}.${B}.ccccc.dd`,
  `eyJ${'a-'.repeat(5)}.${B}.${C}`,
  `${JWT} ${JWT}`,
  `${JWT}-${JWT}`,
  `eyJeyJ${A}.${B}.${C}`,
  `eyJ-eyJ-eyJ-${A}.${B}.${C}`,
  `EYJ${A}.${B}.${C}`,
  `eyJ${A}.${B}.ccccé`,
  `éeyJ${A}.${B}.${C}`,
  `eyJ${A}\n.${B}.${C}`,
  `"${JWT}"`,
  `eyJ${A}.${B}`,
  'eyJ',
  'eyJ-'.repeat(50),
  'eyJa.'.repeat(50),
  `eyJ${'a'.repeat(200)}`,
  'sk-ant-abcdefghijklmnopqrstuvwxyz0123',
  'sk-proj-abcdefghijklmnopqrstuvwxyz0123 and sbp_abcdefghijklmnopqrstu',
  `token=${JWT} ghp_abcdefghijklmnopqrstuvwxyz0123`,
  'AKIAABCDEFGHIJKLMNOP',
  '-----BEGIN PRIVATE KEY-----',
];

describe('redact and containsSecret agree with the original pattern list', () => {
  test('hand table: every case agrees, value for value', () => {
    for (const text of HAND_CASES) {
      expect(redact(text), JSON.stringify(text)).toBe(referenceRedact(text));
      expect(containsSecret(text), JSON.stringify(text)).toBe(referenceContainsSecret(text));
    }
    expect(redact(`x-${JWT}`)).toBe(`x-${REDACTED}`);
  });

  test('seeded differential: 200,000 JWT-alphabet strings', () => {
    // Alphabet from the brief: e, y, J, ., -, _, a, 9, space, /. Half are drawn character by character (near-misses
    // are common); half are a JWT-shaped core with noise on either side (matches are common).
    const rnd = mulberry32(0xf49b);
    const alphabet = ['e', 'y', 'J', '.', '-', '_', 'a', '9', ' ', '/'];
    const runAlphabet = ['a', '9', '-', '_', 'e', 'y', 'J'];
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
    let matches = 0;
    for (let i = 0; i < 200_000; i += 1) {
      let text = '';
      if (i % 2 === 0) {
        const len = Math.floor(rnd() * 61);
        for (let k = 0; k < len; k += 1) text += pick(rnd, alphabet);
      } else {
        text = noise() + 'eyJ' + segment(7) + '.' + segment(7) + '.' + segment(2) + noise();
      }
      const expected = referenceRedact(text);
      if (expected !== text) matches += 1;
      expect(redact(text), JSON.stringify(text)).toBe(expected);
      expect(containsSecret(text), JSON.stringify(text)).toBe(referenceContainsSecret(text));
    }
    expect(matches).toBeGreaterThan(5_000);
  });

  test('seeded differential: 200,000 mixed provider-key strings', () => {
    // Provider-key fragments and JWT fragments together, so the JWT step is exercised with the other patterns
    // on both sides of it, and with `[REDACTED]` text produced by an earlier step.
    const rnd = mulberry32(0x4c3);
    const pieces = [
      'eyJ', 'eyJ-', 'eyJaaaaaaaaaa', 'bbbbbbbbbb', '.', '-', '_', ' ', 'a', '9', 'x',
      'sk-ant-', 'sk-proj-', 'sk-', 'sbp_', 'ghp_', 'AKIA', 're_', 'sk_live_', '[REDACTED]',
      'abcdefghijklmnopqrstuvwxyz0123', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', '\n', '"',
    ];
    let matches = 0;
    for (let i = 0; i < 200_000; i += 1) {
      let text = '';
      const len = 1 + Math.floor(rnd() * 16);
      for (let k = 0; k < len; k += 1) text += pick(rnd, pieces);
      const expected = referenceRedact(text);
      if (expected !== text) matches += 1;
      expect(redact(text), JSON.stringify(text)).toBe(expected);
      expect(containsSecret(text), JSON.stringify(text)).toBe(referenceContainsSecret(text));
    }
    expect(matches).toBeGreaterThan(5_000);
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

/** The adversarial shapes for the JWT step. */
const ADVERSARIAL_SHAPES: ReadonlyArray<readonly [string, (n: number) => string]> = [
  ["'eyJ-' repeated", (n) => 'eyJ-'.repeat(n / 4)],
  ["'eyJ' followed by a long word run", (n) => `eyJ${'a'.repeat(n)}`],
  ["'eyJa.' repeated", (n) => 'eyJa.'.repeat(n / 5)],
  ["'eyJeyJ' with no separator", (n) => 'eyJ'.repeat(n / 3)],
  ["'eyJ-' repeated with a long tail", (n) => `${'eyJ-'.repeat(n / 4)}${'a'.repeat(40)}`],
  ["'eyJ-' repeated and a dot", (n) => 'eyJ-'.repeat(n / 5) + '.'.repeat(n / 5)],
];

describe('work bounds: 200,000 characters take under 3x the time of 100,000', () => {
  for (const [name, shape] of ADVERSARIAL_SHAPES) {
    test(name, () => {
      const small = shape(100_000);
      const large = shape(200_000);
      redact(small); // warm the JIT so the first measurement is not a compile
      const tSmall = bestOf(() => redact(small));
      const tLarge = bestOf(() => redact(large));
      expect(tLarge / Math.max(tSmall, 5), `${name}: ${tSmall.toFixed(2)} ms -> ${tLarge.toFixed(2)} ms`).toBeLessThan(3);
    });
  }
});

describe('adversarial shape search', () => {
  test('no generated repeated unit takes longer than 1,000 ms on 60,000 characters', () => {
    const rnd = mulberry32(0x5eed);
    const alphabet = ['e', 'y', 'J', '.', '-', '_', 'a', '9', ' ', '/', 'k', 'p', '"', '\n'];
    const units: string[] = [];
    for (const a of alphabet) for (const b of alphabet) units.push(a + b);
    for (let i = 0; i < 300; i += 1) {
      const len = 1 + Math.floor(rnd() * 8);
      let unit = '';
      for (let k = 0; k < len; k += 1) unit += pick(rnd, alphabet);
      units.push(unit);
    }
    units.push('eyJ-', 'eyJ', 'eyJa.', 'eyJ-.', 'sk-ant-', 'sk-proj-a');
    const bound = 1_000;
    for (const unit of units) {
      const text = unit.repeat(Math.ceil(60_000 / unit.length));
      const t0 = performance.now();
      redact(text);
      containsSecret(text);
      const ms = performance.now() - t0;
      expect(ms, `unit ${JSON.stringify(unit)} took ${ms.toFixed(1)} ms`).toBeLessThan(bound);
    }
    expect(units.length).toBeGreaterThan(500);
  });
});
