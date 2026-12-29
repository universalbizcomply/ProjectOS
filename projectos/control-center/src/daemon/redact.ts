/**
 * Client-side redaction — defence in depth. The daemon already redacts before anything leaves
 * it; the UI scrubs again so a secret can never reach the DOM even if a future transport
 * carried one. Mirrors the daemon's value-shape patterns.
 */
const REDACTED = '[REDACTED]';

/**
 * The JWT shape is NOT in this list. It was the last element, and as a regular expression it is
 * quadratic on `'eyJ-'.repeat(k)`. It is applied by `redactJwtShapes` below, at the same point in the
 * order, with the same output.
 */
const PATTERNS: readonly RegExp[] = [
  /\bsbp_[A-Za-z0-9]{20,}\b/g,
  /\bsb_secret_[A-Za-z0-9_-]{15,}\b/g,
  /\bsb_publishable_[A-Za-z0-9_-]{15,}\b/g,
  /\bvcp_[A-Za-z0-9]{20,}\b/g,
  /\bgh[posru]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\b[sr]k_(?:live|test)_[A-Za-z0-9]{20,}\b/g,
  /\bre_[A-Za-z0-9]{20,}\b/g,
  // PROVIDER MODEL KEYS. Every shape above is underscore-delimited and both providers ProjectOS
  // actually spends with are hyphen-delimited, so none of the above came close to either. The three
  // prefixed OpenAI families and the Anthropic family are self-delimiting; the legacy bare OpenAI form
  // has no prefix to lean on and takes a 40-character floor (real keys are 48). The bare form cannot
  // reach a prefixed one: its body excludes the hyphen, so `sk-ant-` and `sk-proj-` both stop it after
  // three or four characters. Mirrors `credentials/credential-shapes.cjs`; drift is refused by
  // `val-projectos-provider-key-shapes1a`.
  /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g, // Anthropic (api03/admin01/sid01 - the variant tag is body, not pinned)
  /\bsk-proj-[A-Za-z0-9_-]{20,}\b/g, // OpenAI project key
  /\bsk-svcacct-[A-Za-z0-9_-]{20,}\b/g, // OpenAI service-account key
  /\bsk-admin-[A-Za-z0-9_-]{20,}\b/g, // OpenAI admin key
  /\bsk-[A-Za-z0-9]{40,}\b/g, // OpenAI legacy bare key
];

/*
 * LINEAR JWT-SHAPE SCAN. Same match semantics as the expression it replaces, which was
 * `\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b` with flag g, applied
 * leftmost and non-overlapping by `replace`. Copied from `projectos/agent/src/authoringEvidence.ts`
 * (`jwtShapeSpans`); this package does not depend on agent or core, so it carries its own copy.
 *
 * A match can only start at an `eyJ` whose `e` is not preceded by a word character (`\b`). For such a
 * start the first two segments end exactly where their class run ends, because the next character must
 * be a dot. The third segment is greedy and backtracks to its largest word boundary at or before the end
 * of its class run. Both are read from precomputed tables, so each start is decided in constant time and
 * each start is visited once. The hyphen is in the class and is not a word character, so `x-eyJ…` is a
 * candidate, as the expression finds it.
 */

const isWordCode = (c: number): boolean =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
/** `[A-Za-z0-9_-]`: a word character or a hyphen. */
const isJwtClassCode = (c: number): boolean => isWordCode(c) || c === 45;
const DOT_CODE = 46;

/** Every match of the JWT shape, as `[start, end)` spans, leftmost first and non-overlapping. */
function jwtShapeSpans(text: string): Array<readonly [number, number]> {
  const n = text.length;
  // classEnd[p]: the first index at or after p holding a character outside [A-Za-z0-9_-], or n.
  const classEnd = new Int32Array(n + 1);
  classEnd[n] = n;
  for (let p = n - 1; p >= 0; p -= 1) {
    classEnd[p] = isJwtClassCode(text.charCodeAt(p)) ? (classEnd[p + 1] as number) : p;
  }
  // lastBoundary[x]: the largest p <= x at which `\b` holds, or -1.
  const lastBoundary = new Int32Array(n + 1);
  let boundary = -1;
  for (let x = 0; x <= n; x += 1) {
    const before = x > 0 && isWordCode(text.charCodeAt(x - 1));
    const after = x < n && isWordCode(text.charCodeAt(x));
    if (before !== after) boundary = x;
    lastBoundary[x] = boundary;
  }
  /** The end of the match that starts at `s`, or -1 when none does. */
  const matchEndAt = (s: number): number => {
    if (s > 0 && isWordCode(text.charCodeAt(s - 1))) return -1;
    const afterPrefix = s + 3;
    const firstEnd = classEnd[afterPrefix] as number;
    if (firstEnd >= n || text.charCodeAt(firstEnd) !== DOT_CODE || firstEnd - afterPrefix < 10) return -1;
    const secondStart = firstEnd + 1;
    const secondEnd = classEnd[secondStart] as number;
    if (secondEnd >= n || text.charCodeAt(secondEnd) !== DOT_CODE || secondEnd - secondStart < 10) return -1;
    const thirdStart = secondEnd + 1;
    const end = lastBoundary[classEnd[thirdStart] as number] as number;
    return end >= thirdStart + 5 ? end : -1;
  };
  const spans: Array<readonly [number, number]> = [];
  let i = text.indexOf('eyJ');
  while (i !== -1) {
    const end = matchEndAt(i);
    if (end >= 0) {
      spans.push([i, end]);
      i = text.indexOf('eyJ', end);
    } else {
      i = text.indexOf('eyJ', i + 1);
    }
  }
  return spans;
}

/** The JWT shape replaced with `[REDACTED]`. */
function redactJwtShapes(text: string): string {
  const spans = jwtShapeSpans(text);
  if (spans.length === 0) return text;
  let out = '';
  let last = 0;
  for (const [start, end] of spans) {
    out += text.slice(last, start) + REDACTED;
    last = end;
  }
  return out + text.slice(last);
}

/** True if the JWT shape occurs in `text`. */
function hasJwtShape(text: string): boolean {
  return jwtShapeSpans(text).length > 0;
}

/** Scrub any token-shaped value from a string. */
export function redact(input: string): string {
  let out = input;
  for (const pat of PATTERNS) out = out.replace(pat, REDACTED);
  out = redactJwtShapes(out);
  return out;
}

/** True if a string still contains a recognisable secret shape. */
export function containsSecret(input: string): boolean {
  if (hasJwtShape(input)) return true;
  return PATTERNS.some((pat) => {
    pat.lastIndex = 0;
    return pat.test(input);
  });
}
