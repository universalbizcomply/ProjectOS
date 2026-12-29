/**
 * Secret redaction — the daemon's hard guarantee that no token is ever logged or synced.
 *
 * Pure and defensive: applied to every log line's message + fields and to every value that
 * enters the dashboard cache. Matches on known token *shapes* (not just names) so an
 * accidentally-embedded value is caught even under an innocent-looking key.
 */

const REDACTED = '[REDACTED]';

/**
 * Token value patterns. Ordered longest/most-specific first. Each matches a *value* shape,
 * so redaction works even when the surrounding key is missing or misleading.
 *
 * The JWT shape is NOT in this list. It was the last element, and as a regular expression it is
 * quadratic on `'eyJ-'.repeat(k)`: the hyphen is not a word character, so `\b` holds before every
 * `eyJ`, and each start scans to the end of the dot-free run before it fails. It is applied by
 * `redactJwtShapes` below, at the same point in the order, with the same output.
 */
const VALUE_PATTERNS: readonly RegExp[] = [
  /\bsbp_[A-Za-z0-9]{20,}\b/g, // Supabase PAT
  /\bsb_secret_[A-Za-z0-9_-]{15,}\b/g, // Supabase service key
  /\bsb_publishable_[A-Za-z0-9_-]{15,}\b/g, // Supabase publishable (public, but avoid echoing)
  /\bvcp_[A-Za-z0-9]{20,}\b/g, // Vercel token
  /\bgh[posru]_[A-Za-z0-9]{20,}\b/g, // GitHub token (ghp_/gho_/ghs_/ghr_/ghu_)
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, // GitHub fine-grained PAT
  /\b[sr]k_(?:live|test)_[A-Za-z0-9]{20,}\b/g, // Stripe secret/restricted key
  /\bre_[A-Za-z0-9]{20,}\b/g, // Resend API key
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

/*
 * LINEAR KEY-VALUE SCAN. Same output as the expression it replaces, which was (flags gi)
 *
 *   ((?:service_role|access_token|api[_-]?key|secret|password|token|private[_-]?key)\s*["']?\s*[:=]\s*["']?)([^\s"',]{6,})
 *
 * replaced by its group 1 followed by `[REDACTED]`. Read as a grammar, the expression is: a keyword at the
 * scan position (ASCII case-insensitive); then whitespace, at most one quote, whitespace, `:` or `=`,
 * whitespace, at most one quote; then a value run of at least six characters that are not JavaScript
 * whitespace, a double or single quote, or a comma, taken to its maximal end. Each step is forced: the
 * quote is consumed when present, because the value class excludes quotes, and the whitespace is taken whole,
 * because the value class excludes whitespace. Only one alternative can match at a given position. So the
 * match at a position is unique, and a scan that advances one position at each failure is the leftmost scan
 * `replace` performs. Each keyword's scan stops at the first character that breaks the grammar, and a
 * successful match is skipped over, so no character is scanned again beyond a constant number of times.
 */

/** JavaScript's `\s`: ASCII whitespace plus the Unicode space and line separators. */
const isJsWhitespace = (c: number): boolean =>
  c === 32 ||
  (c >= 9 && c <= 13) ||
  c === 0xa0 ||
  c === 0x1680 ||
  (c >= 0x2000 && c <= 0x200a) ||
  c === 0x2028 ||
  c === 0x2029 ||
  c === 0x202f ||
  c === 0x205f ||
  c === 0x3000 ||
  c === 0xfeff;

const isQuoteCode = (c: number): boolean => c === 34 || c === 39;
/** The complement of the value class `[^\s"',]`. */
const isValueStopCode = (c: number): boolean => isJsWhitespace(c) || isQuoteCode(c) || c === 44;
const MIN_KEY_VALUE_CHARS = 6;

/** ASCII lower-casing only, as the `i` flag does without `u`: non-ASCII never folds to ASCII. */
const lowerCode = (c: number): number => (c >= 65 && c <= 90 ? c + 32 : c);

/** The end of `lit` (lower-case ASCII) matched case-insensitively at `p`, or -1. */
function literalEndAt(text: string, p: number, lit: string): number {
  if (p + lit.length > text.length) return -1;
  for (let k = 0; k < lit.length; k += 1) {
    if (lowerCode(text.charCodeAt(p + k)) !== lit.charCodeAt(k)) return -1;
  }
  return p + lit.length;
}

/** `api[_-]?key` and `private[_-]?key`: head, an optional `_` or `-`, then tail. */
const SEPARATED_KEYWORDS: ReadonlyArray<readonly [string, string]> = [
  ['api', 'key'],
  ['private', 'key'],
];
const PLAIN_KEYWORDS: readonly string[] = ['service_role', 'access_token', 'secret', 'password', 'token'];

/** The end of the keyword that starts at `p`, or -1. */
function keywordEndAt(text: string, p: number): number {
  for (const keyword of PLAIN_KEYWORDS) {
    const end = literalEndAt(text, p, keyword);
    if (end >= 0) return end;
  }
  for (const [head, tail] of SEPARATED_KEYWORDS) {
    const headEnd = literalEndAt(text, p, head);
    if (headEnd < 0) continue;
    let at = headEnd;
    const sep = text.charCodeAt(at);
    if (sep === 95 || sep === 45) at += 1;
    const end = literalEndAt(text, at, tail);
    if (end >= 0) return end;
  }
  return -1;
}

/** Skips JavaScript whitespace from `i`. */
function skipWhitespace(text: string, i: number): number {
  let j = i;
  while (j < text.length && isJsWhitespace(text.charCodeAt(j))) j += 1;
  return j;
}

/**
 * The value that follows the keyword ending at `k`, as `[valueStart, valueEnd)`, or null when the
 * grammar does not complete.
 */
function assignedValueAfter(text: string, k: number): readonly [number, number] | null {
  let i = skipWhitespace(text, k);
  if (i < text.length && isQuoteCode(text.charCodeAt(i))) i += 1;
  i = skipWhitespace(text, i);
  if (i >= text.length) return null;
  const op = text.charCodeAt(i);
  if (op !== 58 && op !== 61) return null; // `:` or `=`
  i = skipWhitespace(text, i + 1);
  if (i < text.length && isQuoteCode(text.charCodeAt(i))) i += 1;
  const valueStart = i;
  let j = i;
  while (j < text.length && !isValueStopCode(text.charCodeAt(j))) j += 1;
  return j - valueStart >= MIN_KEY_VALUE_CHARS ? [valueStart, j] : null;
}

/** Redacts the value of every key-named assignment, as the expression above did. */
function redactKeyValueAssignments(text: string): string {
  let out = '';
  let last = 0;
  let p = 0;
  while (p < text.length) {
    const k = keywordEndAt(text, p);
    const value = k >= 0 ? assignedValueAfter(text, k) : null;
    if (value !== null) {
      const [valueStart, valueEnd] = value;
      out += text.slice(last, valueStart) + REDACTED;
      last = valueEnd;
      p = valueEnd;
    } else {
      p += 1;
    }
  }
  return last === 0 ? text : out + text.slice(last);
}

/** Redact a single string. */
export function redact(input: string): string {
  let out = input;
  for (const pat of VALUE_PATTERNS) {
    out = out.replace(pat, REDACTED);
  }
  out = redactJwtShapes(out);
  out = redactKeyValueAssignments(out);
  return out;
}

/** True if a string still contains a recognisable secret shape (post-redaction check). */
export function containsSecret(input: string): boolean {
  if (hasJwtShape(input)) return true;
  return VALUE_PATTERNS.some((pat) => {
    pat.lastIndex = 0;
    return pat.test(input);
  });
}

/**
 * Deeply redact any JSON-serialisable value. Strings are scrubbed; objects/arrays are
 * walked; other primitives pass through. Returns a new value (immutability).
 */
export function redactValue(value: unknown): unknown {
  if (typeof value === 'string') return redact(value);
  if (Array.isArray(value)) return value.map((v) => redactValue(v));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactValue(v);
    }
    return out;
  }
  return value;
}
