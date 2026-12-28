import { describe, expect, it } from 'vitest';
import { redactSecrets } from '../src/context/index.js';

// The pattern before the anchor was added, kept here as the reference for the
// differential check below. Do not change it.
const ORIGINAL_URL_PASSWORD = /([a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)[^\s@/]+@/gi;
const REPLACEMENT = '$1[REDACTED]@';

describe('URL password redaction: equivalence table', () => {
  it.each([
    ['a user:pass URL', 'postgres://bob:hunter2@db.test/app', 'postgres://bob:[REDACTED]@db.test/app'],
    ['a port with no credentials stays', 'https://a.test:8080/p@v2', 'https://a.test:8080/p@v2'],
    ['an upper-case scheme and host', 'HTTPS://Bob:Secret@Host.Example/', 'HTTPS://Bob:[REDACTED]@Host.Example/'],
    ['an empty user stays', 'redis://:onlypass@cache:6379', 'redis://:onlypass@cache:6379'],
    ['a mixed-case scheme', 'hTtP://u:pw@h', 'hTtP://u:[REDACTED]@h'],
    ['a mixed-case run after its first letter', 'aBc://u:pw@h', 'aBc://u:[REDACTED]@h'],
    ['a scheme after punctuation', '"postgres://bob:hunter2@db.test"', '"postgres://bob:[REDACTED]@db.test"'],
    ['a scheme after a letter-run prefix', 'xpostgres://bob:hunter2@db.test', 'xpostgres://bob:[REDACTED]@db.test'],
    ['a scheme after digits', '1http://u:hunter2@h', '1http://u:[REDACTED]@h'],
    ['a scheme with digits in front of its letters', 'a1http://u:pw@h', 'a1http://u:[REDACTED]@h'],
    ['a scheme with a letter after digits', '1a2b://u:pw@h', '1a2b://u:[REDACTED]@h'],
    ['a scheme after +', '+http://u:hunter2@h', '+http://u:[REDACTED]@h'],
    ['a scheme after .', '.http://u:hunter2@h', '.http://u:[REDACTED]@h'],
    ['a scheme after -', '-http://u:hunter2@h', '-http://u:[REDACTED]@h'],
    ['a scheme that starts with digits and + . -', '9+.-s://u:p@h', '9+.-s://u:[REDACTED]@h'],
    ['a scheme with + in it', 'git+ssh://me:tok3n@github.test/repo', 'git+ssh://me:[REDACTED]@github.test/repo'],
    ['a scheme with . and -', 'x.y+z-w://u:pw@h', 'x.y+z-w://u:[REDACTED]@h'],
    ['several URLs in one string', 'ftp://u:p@h and http://v:q@k', 'ftp://u:[REDACTED]@h and http://v:[REDACTED]@k'],
    ['a URL at the very start', 'http://u:pw@h tail', 'http://u:[REDACTED]@h tail'],
    ['a URL at the very end', 'tail http://u:pw@h', 'tail http://u:[REDACTED]@h'],
    ['two credential URLs with nothing between them', 'ftp://u:p@1http://v:q@k', 'ftp://u:[REDACTED]@1http://v:[REDACTED]@k'],
    ['a Kelvin sign before a scheme is not a scheme letter', '\u212Ahttp://u:p@h', '\u212Ahttp://u:[REDACTED]@h'],
    ['a long s before a scheme is not a scheme letter', '\u017Fhttp://u:p@h', '\u017Fhttp://u:[REDACTED]@h'],
  ])('%s', (_, input, expected) => {
    expect(redactSecrets(input)).toBe(expected);
  });
});

describe('URL password redaction: differential against the original pattern', () => {
  // Seeded generator (mulberry32), so every run sees the same strings.
  const rng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const ALPHABET = 'a1+.-:/@ uZ';

  it('gives the same output as the original pattern on deterministic random strings', () => {
    // Its only letters are a, u and Z, and it has no '_', '=', quotes or "eyJ", so no other rule in
    // redactSecrets can fire. For these inputs redactSecrets is the URL step alone, and it must
    // equal the original pattern applied to the same string.
    const next = rng(0x5eed43);
    let changed = 0;
    for (let i = 0; i < 4000; i++) {
      const length = Math.floor(next() * 41);
      let s = '';
      const pick = (chars: string, n: number) => {
        let out = '';
        for (let k = 0; k < n; k++) out += chars[Math.floor(next() * chars.length)];
        return out;
      };
      while (s.length < length) {
        if (next() < 0.35) {
          // A URL-shaped fragment built from the alphabet: scheme, "://", user, ":", password, "@".
          s += pick('au', 1) + pick('a1+.-u', Math.floor(next() * 3)) + '://' + pick('a1.-+u', 1 + Math.floor(next() * 3))
            + ':' + pick('a1+.-u:', 1 + Math.floor(next() * 3)) + '@';
        } else {
          s += ALPHABET[Math.floor(next() * ALPHABET.length)];
        }
      }
      const original = s.replace(ORIGINAL_URL_PASSWORD, REPLACEMENT);
      if (original !== s) changed++;
      expect(redactSecrets(s), `input ${JSON.stringify(s)}`).toBe(original);
    }
    // The check only means something if many inputs actually hit the pattern.
    expect(changed).toBeGreaterThan(300);
  });
});

describe('URL password redaction: work bound', () => {
  // The original pattern cost about 1.2 s at 40k characters and grows quadratically;
  // the anchored pattern takes about a millisecond. The bound is generous so the
  // test does not depend on machine speed.
  const BOUND_MS = 2000;

  it.each([
    ['a run of letters', 'a'.repeat(200_000)],
    ['a run of hex', 'abcdef0123456789'.repeat(12_500)],
    ['a run of upper-case letters', 'A'.repeat(200_000)],
    // Runs of digits and + . -, alone and mixed with letters. These pin the cost on those shapes; in Node today they do not fail if the
    // lookahead in front of the lookbehind is removed (the engine skips non-letters itself), so they are not a proof that it is needed.
    ['a run of digits', '1'.repeat(200_000)],
    ['a run of + . - and digits', '+.-1'.repeat(50_000)],
    ['long digit runs each ended by a letter', ('1'.repeat(1_000) + 'a').repeat(200)],
    ['letters and digits alternating', 'a1'.repeat(100_000)],
  ])('redacts %s of 200,000 characters within the bound', (_, input) => {
    const started = performance.now();
    const output = redactSecrets(input);
    const elapsed = performance.now() - started;
    expect(output).toBe(input);
    expect(elapsed).toBeLessThan(BOUND_MS);
  });
});
