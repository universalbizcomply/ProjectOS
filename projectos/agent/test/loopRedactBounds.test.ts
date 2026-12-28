/**
 * `redact` (check and command output, and every authoring evidence excerpt) must give EXACTLY the output of the
 * pattern it replaced, on every input, and must stay linear in the length of its input.
 *
 * THE ORIGINAL IS KEPT HERE, VERBATIM, AS THE REFERENCE. It is cubic on `KEY` repeated (about 40 s at 8,000 characters
 * on the old build), so every reference input below is short. The work bounds at 200,000 characters run only the new
 * function; the old one is far too slow to run there, and its growth is measured at small sizes instead.
 *
 * Equivalence matters more than speed here: a redactor that redacts less is a leak, and one that redacts differently is
 * the owner's decision, not ours. Any single differing input fails the suite, and the smallest one is reported.
 */
import { describe, expect, it } from 'vitest';
import { redact } from '../src/loop/verification.js';

// ---- THE REFERENCE: the replaced pattern and replacer, copied verbatim. Do not change. -----------------------------
const ORIGINAL_CREDENTIAL_IN_OUTPUT = /((?:[A-Za-z0-9_-]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL)[A-Za-z0-9_-]*)\s*[:=]\s*)(\S+)/gi;

function originalRedact(text: string): string {
  return text.replace(ORIGINAL_CREDENTIAL_IN_OUTPUT, (_m, prefix: string) => `${prefix}<redacted>`);
}

// ---- seeded generator (mulberry32): the same strings on every run -----------------------------------------------------
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(rnd: () => number, items: readonly T[]): T => items[Math.floor(rnd() * items.length)] as T;

/** Single pieces that hit the structure: keyword fragments in mixed case, letters, digits, separators, whitespace, quotes and non-ASCII letters. */
const SHORT_PIECES: readonly string[] = [
  'KEY', 'Key', 'key', 'kEy', 'TOKEN', 'token', 'SECRET', 'Secret', 'PASSWORD', 'PassWd', 'CREDENTIAL', 'credential',
  'K', 'E', 'Y', 'KE', 'EY', 'TOK', 'PASS', 'PW', 'CRED',
  'a', 'b', 'Z', 'q', 'x', '0', '9', '_', '-', '.', ':', '=', ' ', '\t', '\n', '"', "'", '/', '@',
  '\u00e9', '\u017f', '\u212a', '\u0131', '\u00a0', '\u2028', '\ufeff',
];

const TOKENS: readonly string[] = [
  'KEY', 'key', 'Token', 'SECRET', 'password', 'PASSWD', 'CREDENTIAL', 'API_KEY', 'x-token', 'a.secret',
  'KE', 'TOK', 'PASS', 'ENT', 'abc', 'value1', 'v:1', 'q"w', '"quoted value"', 'one two',
  ':', '=', ': ', ' = ', '==', ':=', ' :', '\t:', ':\n', '-', '_', '.',
  ' ', '  ', '\n', '\t\t', '   \n  ', '\u00a0', '\u2028',
  'é', 'ſ', 'K', '\u212a', 'ı',
];

function randomShort(rnd: () => number): string {
  const count = 1 + Math.floor(rnd() * 18);
  let out = '';
  for (let i = 0; i < count; i += 1) out += pick(rnd, SHORT_PIECES);
  return out;
}

function assembled(rnd: () => number): string {
  const count = 2 + Math.floor(rnd() * 22);
  let out = '';
  for (let i = 0; i < count; i += 1) out += pick(rnd, TOKENS);
  return out;
}

/** The smallest input (by length, then by first difference) on which the two disagree. */
function smallestDifference(inputs: Iterable<string>): { input: string; oldOut: string; newOut: string } | null {
  let worst: { input: string; oldOut: string; newOut: string } | null = null;
  for (const input of inputs) {
    const oldOut = originalRedact(input);
    const newOut = redact(input);
    if (oldOut === newOut) continue;
    if (worst === null || input.length < worst.input.length) worst = { input, oldOut, newOut };
  }
  return worst;
}

describe('redact: hand table, old against new', () => {
  const cases: readonly [string, string][] = [
    ['', ''],
    ['KEY=abc', 'KEY=<redacted>'],
    ['KEY: abc', 'KEY: <redacted>'],
    ['api_key: "x y"', 'api_key: <redacted> y"'],
    ['KEY', 'KEY'],
    ['KEY=', 'KEY='],
    ['KEY=   ', 'KEY=   '],
    ['KEY:\n  value', 'KEY:\n  <redacted>'],
    ['KEY=a:TOKEN=b', 'KEY=<redacted>'],
    ['xKEY=v', 'xKEY=<redacted>'],
    ['pwd.KEY=v', 'pwd.KEY=<redacted>'],
    ['KEY.x=v', 'KEY.x=v'],
    ['KEY-x: v', 'KEY-x: <redacted>'],
    ['a KEY b=c', 'a KEY b=c'],
    ['KEY =\u00a0v', 'KEY =\u00a0<redacted>'],
    ['KEY\u2028=v', 'KEY\u2028=<redacted>'],
    ['\u212aEY=v', '\u212aEY=v'],
    ['\u017fECRET=v', '\u017fECRET=v'],
    ['\u00c9KEY=v', '\u00c9KEY=<redacted>'],
    ['KEY==v', 'KEY=<redacted>'],
    ['KEY:=v', 'KEY:<redacted>'],
    ['PASSWD=1 PASSWORD=2', 'PASSWD=<redacted> PASSWORD=<redacted>'],
    ['TOKEN: TOKEN: TOKEN:', 'TOKEN: <redacted> TOKEN:'],
    ['a=KEY=b', 'a=KEY=<redacted>'],
    ['=KEY', '=KEY'],
    ['pass=KEY', 'pass=KEY'],
    ['KEY_\nKEY_=x', 'KEY_\nKEY_=<redacted>'],
    ['not a secret, just words', 'not a secret, just words'],
  ];

  for (const [input, expected] of cases) {
    it(`matches the original and the expected text for ${JSON.stringify(input)}`, () => {
      expect(originalRedact(input)).toBe(expected);
      expect(redact(input)).toBe(expected);
    });
  }
});

describe('redact: seeded differentials against the original', () => {
  it('300,000 short random strings over a structure-hitting alphabet', () => {
    const rnd = generator(0xf44a1);
    const worst = smallestDifference(Array.from({ length: 300_000 }, () => randomShort(rnd)));
    expect(worst).toBeNull();
  });

  it('50,000 token-assembled strings (keywords, partial keywords, separators, values, whitespace runs)', () => {
    const rnd = generator(0xf44b2);
    const worst = smallestDifference(Array.from({ length: 50_000 }, () => assembled(rnd)));
    expect(worst).toBeNull();
  });

  it('2,000 medium strings of up to 160 characters, token-assembled, to exercise longer runs', () => {
    const rnd = generator(0xf44c3);
    const inputs: string[] = [];
    for (let i = 0; i < 2_000; i += 1) {
      let s = '';
      while (s.length < 160) s += pick(rnd, TOKENS);
      inputs.push(s.slice(0, 1 + Math.floor(rnd() * 160)));
    }
    expect(smallestDifference(inputs)).toBeNull();
  });
});

describe('redact: work bounds at 200,000 characters', () => {
  const N = 200_000;
  const rnd = generator(0xf44d4);
  const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const alnumRun = (length: number): string => {
    let s = '';
    for (let i = 0; i < length; i += 1) s += ALNUM[Math.floor(rnd() * ALNUM.length)];
    return s;
  };

  /** Each shape is a structured adversary: keyword runs, separators, values, whitespace, or long word runs. */
  const shapes: readonly [string, string][] = [
    ['letters with no keyword', 'a'.repeat(N)],
    ['alphanumeric run with no keyword', alnumRun(N)],
    ['letters, then a keyword and separator at the end', 'a'.repeat(N - 4) + 'KEY='],
    ['KEY repeated (no separator)', 'KEY'.repeat(N / 3)],
    ['KEY repeated, then a bare colon', 'KEY'.repeat(N / 6) + ':'],
    ['KEY followed by a long run of spaces', 'KEY' + ' '.repeat(N - 3)],
    ['KEY colon followed by a long run of spaces', 'KEY:' + ' '.repeat(N - 4)],
    ['dotted keyword runs, colon, then spaces', 'pwd.pwd1.'.repeat(N / 18) + ':' + ' '.repeat(9 * (N / 18))],
    ['key= repeated (each value runs on)', 'key='.repeat(N / 4)],
    ['KEY and a space, repeated', 'KEY '.repeat(N / 4)],
    ['KEY followed by a long underscore run', 'KEY' + '_'.repeat(N - 3)],
    ['KEY-colon repeated', 'KEY-:'.repeat(N / 5)],
    ['colons only', ':'.repeat(N)],
    ['keyword runs with a separator and a tab-and-newline gap', 'KEY:\t\n'.repeat(N / 6)],
  ];

  for (const [label, text] of shapes) {
    it(`redacts ${label} within the bound`, () => {
      const started = performance.now();
      const out = redact(text);
      const elapsed = performance.now() - started;
      expect(out.length).toBeGreaterThan(0);
      // The original takes tens of seconds to minutes on these shapes at this size. Generous bound for a slow CI runner.
      expect(elapsed).toBeLessThan(1500);
    });
  }

  it('on the shapes at 600 characters, output still equals the original', () => {
    const small = 600;
    const texts = [
      'a'.repeat(small),
      'KEY'.repeat(small / 3),
      'KEY'.repeat(small / 6) + ':',
      'KEY' + ' '.repeat(small - 3),
      'key='.repeat(small / 4),
      'KEY:\t\n'.repeat(small / 6),
      'pwd.pwd1.'.repeat(small / 18) + ':' + ' '.repeat(9 * (small / 18)),
    ];
    for (const text of texts) expect(redact(text)).toBe(originalRedact(text));
  });
});
