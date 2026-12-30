import { describe, expect, it } from 'vitest';
import { normaliseEscapedText, sensitiveContentProblem } from '../src/search/sensitiveContent.js';

// THE ORACLE. Every shape of the original SECRET_SHAPES list, copied verbatim, with the original
// sensitiveContentProblem body. The JWT shape is the `\beyJ…` entry; the rest are here only so the oracle is the whole
// original function. Do not change them.
const ORIGINAL_SECRET_SHAPES: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]+-----/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{35}/,
  /\bAccountKey=[A-Za-z0-9+/]{40,}/,
  /\bgh[pousr]_[A-Za-z0-9]{36,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/,
  /\bsk-(?:proj|svcacct|admin|ant)-[A-Za-z0-9_-]{20,}/,
  /\bsk-[A-Za-z0-9]{40,}/,
  /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/,
  /\bwhsec_[A-Za-z0-9]{16,}/,
  /\bsbp_[a-f0-9]{40,}/,
  /\bnpm_[A-Za-z0-9]{36}/,
  /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/,
  /\bsb_secret_(?=[A-Za-z0-9_-]{0,64}\d)[A-Za-z0-9_-]{20,}/,
  /\bsb_publishable_(?=[A-Za-z0-9_-]{0,64}\d)[A-Za-z0-9_-]{20,}/,
  /\bvcp_(?=[A-Za-z0-9]{0,64}\d)[A-Za-z0-9]{20,}/,
  /\bre_(?=[A-Za-z0-9_]{0,64}\d)(?=[A-Za-z0-9_]{0,64}[A-Z])(?=[A-Za-z0-9_]{0,64}[a-z])[A-Za-z0-9_]{20,}/,
];

const ORIGINAL_JWT = /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/;

function originalSensitiveContentProblem(text: string): 'secret-content' | null {
  const decoded = normaliseEscapedText(text);
  return ORIGINAL_SECRET_SHAPES.some((shape) => shape.test(text) || (decoded !== text && shape.test(decoded)))
    ? 'secret-content'
    : null;
}

/** The caller-visible result: the reason, or null. Compared exactly, never as a boolean only. */
function sameAsOriginal(text: string): void {
  expect(sensitiveContentProblem(text)).toBe(originalSensitiveContentProblem(text));
}

// mulberry32: a small seeded generator, so every run tests the same strings.
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const JWT_HEAD = 'a'.repeat(20);
const JWT_TAIL = 'b'.repeat(10);
const jwt = (head = JWT_HEAD, tail = JWT_TAIL): string => `eyJ${head}.${tail}`;

describe('JWT shape: the one-pass check gives the answer of the original pattern', () => {
  // Each row: the text, and whether the ORIGINAL JWT pattern matches it. The expectation is written by hand and is
  // checked against the original pattern too, so a wrong row fails in both directions.
  const table: Array<[string, string, boolean]> = [
    ['minimum lengths 20 and 10', jwt(), true],
    ['first segment one short', jwt('a'.repeat(19)), false],
    ['second segment one short', jwt(JWT_HEAD, 'b'.repeat(9)), false],
    ['no second segment', `eyJ${JWT_HEAD}.`, false],
    ['no dot', `eyJ${JWT_HEAD}${JWT_TAIL}`, false],
    ['empty first segment', `eyJ.${JWT_TAIL}`, false],
    ['eyJ alone', 'eyJ', false],
    ['second segment longer, nothing after it', jwt(JWT_HEAD, 'b'.repeat(40)), true],
    ['no boundary needed after the last segment: underscore', jwt() + '_', true],
    ['no boundary needed after the last segment: letter', jwt() + 'z', true],
    ['no boundary needed after the last segment: non-ASCII', jwt() + 'é', true],
    ['no boundary needed after the last segment: dot', jwt() + '.', true],
    ['boundary before: space', ' ' + jwt(), true],
    ['boundary before: hyphen (not a word character)', '-' + jwt(), true],
    ['boundary before: slash', '/' + jwt(), true],
    ['boundary before: dot', '.' + jwt(), true],
    ['boundary before: non-ASCII letter (not \\w)', 'é' + jwt(), true],
    ['boundary before: start of text', jwt(), true],
    ['no boundary before: underscore', '_' + jwt(), false],
    ['no boundary before: digit', '9' + jwt(), false],
    ['no boundary before: letter a', 'a' + jwt(), false],
    ['no boundary before: capital Z', 'Z' + jwt(), false],
    ['case: EYJ is not the prefix', 'EYJ' + JWT_HEAD + '.' + JWT_TAIL, false],
    ['case: eyj is not the prefix', 'eyj' + JWT_HEAD + '.' + JWT_TAIL, false],
    ['case: eYJ is not the prefix', 'eYJ' + JWT_HEAD + '.' + JWT_TAIL, false],
    ['underscore and hyphen are segment characters', 'eyJ' + '_-'.repeat(10) + '.' + '-_'.repeat(5), true],
    ['underscore in the head counts toward the minimum', 'eyJ' + '_'.repeat(20) + '.' + JWT_TAIL, true],
    ['space in the head breaks the segment', 'eyJ' + 'a'.repeat(10) + ' ' + 'a'.repeat(10) + '.' + JWT_TAIL, false],
    ['non-ASCII in the head breaks the segment', 'eyJ' + 'a'.repeat(10) + 'é' + 'a'.repeat(10) + '.' + JWT_TAIL, false],
    ['non-ASCII right after a 20-long head is not a dot', 'eyJ' + JWT_HEAD + 'é' + '.' + JWT_TAIL, false],
    ['non-ASCII in the tail breaks the segment (too short)', jwt(JWT_HEAD, 'b'.repeat(5) + 'é' + 'b'.repeat(5)), false],
    ['non-ASCII in the tail after 10 characters is fine', jwt(JWT_HEAD, 'b'.repeat(10) + 'é'), true],
    ['double dot: second segment is empty', `eyJ${JWT_HEAD}..${JWT_TAIL}`, false],
    ['dot then dot then tail', `eyJ${JWT_HEAD}.` + '.' + JWT_TAIL, false],
    ['tail starts with a dot', `eyJ${JWT_HEAD}.` + '.' + 'b'.repeat(10), false],
    ['dots at both ends of the text', '.' + jwt() + '.', true],
    ['several candidates: a short one, then a valid one', 'eyJshort.' + ' ' + jwt(), true],
    ['several candidates: a short head, then a valid one', 'eyJ' + 'a'.repeat(19) + ' ' + jwt(), true],
    ['several candidates: two short heads, no match', 'eyJ' + 'a'.repeat(5) + '.' + 'b'.repeat(12) + ' eyJ' + 'a'.repeat(19) + '.' + 'b'.repeat(12), false],
    ['overlapping starts: eyJeyJ is one run, start at 0 is 30 long', 'eyJ'.repeat(10) + '.' + JWT_TAIL, true],
    ['overlapping starts: 18 characters before the dot, none long enough', 'eyJ'.repeat(6) + '.' + JWT_TAIL, false],
    ['overlapping starts: 18 characters after the prefix, none long enough', 'eyJ'.repeat(7) + '.' + JWT_TAIL, false],
    ['overlapping starts: 21 characters after the prefix, the first start is long enough', 'eyJ'.repeat(8) + '.' + JWT_TAIL, true],
    ['hyphen run as the head', 'eyJ-'.repeat(10) + '.' + JWT_TAIL, true],
    ['long word run, no dot', 'eyJ' + 'a'.repeat(1000), false],
    ['a long run with the valid shape at its end', 'a'.repeat(500) + ' eyJ' + JWT_HEAD + '.' + JWT_TAIL, true],
    ['a long run that ends before the dot', 'a'.repeat(500) + 'eyJ' + JWT_HEAD + ' .' + JWT_TAIL, false],
  ];

  it.each(table)('%s', (_label, text, expected) => {
    expect(ORIGINAL_JWT.test(text)).toBe(expected);
    expect(sensitiveContentProblem(text) !== null).toBe(expected);
    sameAsOriginal(text);
  });

  it('a JSON-escaped prefix is found after the escape is undone, as the original does', () => {
    const escaped = '\\u0065yJ' + JWT_HEAD + '.' + JWT_TAIL;
    expect(ORIGINAL_JWT.test(escaped)).toBe(false);
    expect(sensitiveContentProblem(escaped)).toBe('secret-content');
    sameAsOriginal(escaped);
  });

  it('the empty text and a text with no class character', () => {
    sameAsOriginal('');
    sameAsOriginal('. . . ');
    sameAsOriginal('é'.repeat(100));
  });
});

describe('seeded random differential against the original function', () => {
  const N = 100_000;
  const ALPHABET = ['e', 'y', 'J', '.', '-', '_', 'a', '9', ' ', '/', 'é'];

  it('200,000 strings: uniform from the alphabet (100,000) and token-built (100,000)', () => {
    const next = rng(0xf49a);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)] as T;
    let trues = 0;
    let checked = 0;

    // Half 1: uniform characters from the alphabet, length 0 to 60.
    for (let i = 0; i < N; i += 1) {
      const length = Math.floor(next() * 61);
      let text = '';
      for (let k = 0; k < length; k += 1) text += pick(ALPHABET);
      if (originalSensitiveContentProblem(text) !== null) trues += 1;
      sameAsOriginal(text);
      checked += 1;
    }

    // Half 2: built from pieces, so that `eyJ` followed by a long class run, and a dot after it, meet often enough to
    // match and to nearly match. The pieces are still drawn from the same characters.
    const CLASS_CHARS = ['a', '9', '-', '_', 'b', 'Z'];
    const TOKENS = ['e', 'y', 'J', '..', '-', '_', 'a', '9', ' ', 'é', '/'];
    const classRun = (max: number): string => {
      let run = '';
      const length = Math.floor(next() * (max + 1));
      for (let r = 0; r < length; r += 1) run += pick(CLASS_CHARS);
      return run;
    };
    for (let i = 0; i < N; i += 1) {
      const pieces = 1 + Math.floor(next() * 6);
      let text = '';
      for (let k = 0; k < pieces; k += 1) {
        const roll = next();
        if (roll < 0.4) text += 'eyJ' + classRun(30);
        else if (roll < 0.6) text += '.' + classRun(14);
        else if (roll < 0.7) text += classRun(14);
        else text += pick(TOKENS);
      }
      if (originalSensitiveContentProblem(text) !== null) trues += 1;
      sameAsOriginal(text);
      checked += 1;
    }

    expect(checked).toBe(200_000);
    // The differential is only worth something if both answers occur in quantity.
    expect(trues).toBeGreaterThan(5_000);
    expect(checked - trues).toBeGreaterThan(5_000);
  }, 120_000);
});

/** Best time per call, in milliseconds: the call is repeated until 30 ms have passed, three times, and the median kept. */
function timePerCall(fn: () => unknown): number {
  fn();
  const samples: number[] = [];
  for (let round = 0; round < 3; round += 1) {
    let calls = 0;
    const start = performance.now();
    let elapsed = 0;
    do {
      fn();
      calls += 1;
      elapsed = performance.now() - start;
    } while (elapsed < 30);
    samples.push(elapsed / calls);
  }
  samples.sort((a, b) => a - b);
  return samples[1] as number;
}

describe('work bounds: time grows linearly, not quadratically', () => {
  const shapes: Array<[string, (n: number) => string]> = [
    ["'eyJ-' repeated", (n) => 'eyJ-'.repeat(Math.ceil(n / 4)).slice(0, n)],
    ["'eyJ' then a long word run, no dot", (n) => 'eyJ' + 'a'.repeat(n - 3)],
    ["'eyJa.' repeated", (n) => 'eyJa.'.repeat(Math.ceil(n / 5)).slice(0, n)],
    ["'eyJa.b' repeated, no third segment", (n) => 'eyJa.b'.repeat(Math.ceil(n / 6)).slice(0, n)],
    ['long dot runs', (n) => '.'.repeat(n)],
    ["'eyJ-' repeated, then a valid tail", (n) => 'eyJ-'.repeat(Math.ceil((n - 11) / 4)).slice(0, n - 11) + '.' + 'b'.repeat(10)],
  ];

  it.each(shapes)('%s: time at 200,000 characters is under 3x the time at 100,000', (_label, make) => {
    const small = make(100_000);
    const large = make(200_000);
    // A linear pass doubles (a ratio of about 2); the original pattern quadruples. A busy machine can only make a measurement
    // slower, so each size is measured three times and its fastest time kept, and the ratio is taken once, of those two. The
    // smallest of several ratios is NOT used: a disturbed small-input measurement would make a quadratic shape look linear.
    let tSmall = Infinity;
    let tLarge = Infinity;
    for (let round = 0; round < 3; round += 1) {
      tSmall = Math.min(tSmall, timePerCall(() => sensitiveContentProblem(small)));
      tLarge = Math.min(tLarge, timePerCall(() => sensitiveContentProblem(large)));
    }
    expect(tLarge / tSmall).toBeLessThan(3);
  }, 120_000);
});

describe('adversarial shape search: every short unit repeated to 50,000 characters', () => {
  // Every unit of length 1 to 4 over a six-symbol alphabet: 6 + 36 + 216 + 1,296 = 1,554 units. Each one is repeated to
  // 50,000 characters and timed once. The bound is generous: a linear pass takes about a millisecond here, and the
  // original pattern takes tenths of a second on such strings at this size, so a quadratic shape fails the bound.
  const SYMBOLS = ['e', 'y', 'J', '.', '-', 'a'];
  const BOUND_MS = 250;

  function units(): string[] {
    const out: string[] = [];
    const build = (prefix: string, depth: number): void => {
      if (depth === 0) return;
      for (const symbol of SYMBOLS) {
        out.push(prefix + symbol);
        build(prefix + symbol, depth - 1);
      }
    };
    build('', 4);
    return out;
  }

  it('no unit takes more than the bound, and each short repeat agrees with the original', () => {
    const all = units();
    expect(all.length).toBe(1554);
    let worst = { unit: '', ms: 0 };
    for (const unit of all) {
      // Agreement at a size the original can afford: 300 characters.
      const short = unit.repeat(Math.ceil(300 / unit.length)).slice(0, 300);
      sameAsOriginal(short);

      const long = unit.repeat(Math.ceil(50_000 / unit.length)).slice(0, 50_000);
      const start = performance.now();
      sensitiveContentProblem(long);
      const ms = performance.now() - start;
      if (ms > worst.ms) worst = { unit, ms };
      expect(ms, `unit ${JSON.stringify(unit)} took ${ms.toFixed(1)} ms`).toBeLessThan(BOUND_MS);
    }
    expect(worst.ms).toBeLessThan(BOUND_MS);
  }, 300_000);
});
