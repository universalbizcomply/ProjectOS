// Origin: original ProjectOS code
/**
 * A FILE THAT HOLDS A SECRET IS NOT INDEXED (PROJECTOS-PORT-SEARCH1A review round).
 *
 * An index copies text somewhere new and hands it back on request, so a credential in a document would be copied
 * and returned. These checks run at the index boundary, in `chunkRecordsOf`, so a caller that never used the walk
 * meets them too. The whole file is refused, and the report names the path and the reason and holds no secret.
 *
 * A false positive skips a document and says so, which is the safe way to be wrong.
 *
 * WHAT THIS CANNOT PROVE. It knows shapes and names. A password written as plain prose has neither, so it is indexed.
 * Pure.
 */

export type SensitiveReason = 'dot-segment' | 'credential-name' | 'secret-content';

/** A file or directory named for what it holds, bounded so `tokenizer` and `keyboard` do not match. */
const CREDENTIAL_NAME =
  /(?:^|[-_. ])(?:credentials?|creds|secrets?|passwords?|passwd|api[-_]?keys?|private[-_]?keys?|access[-_]?keys?|tokens?|id_(?:rsa|dsa|ecdsa|ed25519))(?:[-_. ]|$)/i;
const CREDENTIAL_EXTENSION = /\.(?:pem|key|p12|pfx|jks|keystore|kdbx)$/i;

/** What `SECRET_SHAPES` needs of a shape: `RegExp` has it, and so does the linear JWT check below. */
interface SecretShape {
  test(text: string): boolean;
}

/** `[A-Za-z0-9_-]`, the class of the JWT segments: a word character or a hyphen. */
const isWordCode = (c: number): boolean => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
const isJwtClassCode = (c: number): boolean => isWordCode(c) || c === 45;
const DOT_CODE = 46;
const JWT_PREFIX = 'eyJ';
const JWT_HEAD_MIN = 20;
const JWT_BODY_MIN = 10;

/** True when `count` characters of the JWT class start at `from`. */
function hasClassRun(text: string, from: number, count: number): boolean {
  for (let p = from; p < from + count; p += 1) {
    if (p >= text.length || !isJwtClassCode(text.charCodeAt(p))) return false;
  }
  return true;
}

/**
 * True when `/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/` matches somewhere in `text`. Only existence is asked of
 * it, so only existence is answered. The old pattern rescanned to the end of a run of the class at every `eyJ`, which
 * is quadratic on `eyJ-`.repeat(n). This is the same test in one pass:
 *
 * - A match starts at an `eyJ` whose `e` is not preceded by a word character, which is what `\b` requires. The `eyJ`
 *   is all class characters, so it lies in a maximal run of the class. A hyphen is not a word character, so `-eyJ`
 *   starts a match too.
 * - The first segment must end where its run ends: the next character must be a dot, and a dot is not in the class.
 *   So the segment is the run from the `eyJ` to the end of the run, and it needs 20 or more characters.
 * - The second segment needs 10 or more class characters after that dot. Nothing follows it, so no boundary is asked.
 *
 * Each run is scanned at most twice (as a run, and as the tail after a dot), so the whole check is linear.
 */
function hasJwtCredentialShape(text: string): boolean {
  const n = text.length;
  let runStart = 0;
  while (runStart < n) {
    if (!isJwtClassCode(text.charCodeAt(runStart))) {
      runStart += 1;
      continue;
    }
    let runEnd = runStart;
    while (runEnd < n && isJwtClassCode(text.charCodeAt(runEnd))) runEnd += 1;
    if (runEnd < n && text.charCodeAt(runEnd) === DOT_CODE && hasClassRun(text, runEnd + 1, JWT_BODY_MIN)) {
      // The `eyJ` at s has runEnd - (s + 3) characters before the dot, so s may be at most runEnd - 3 - JWT_HEAD_MIN.
      for (let s = runStart; s <= runEnd - JWT_PREFIX.length - JWT_HEAD_MIN; s += 1) {
        if (text.startsWith(JWT_PREFIX, s) && (s === 0 || !isWordCode(text.charCodeAt(s - 1)))) return true;
      }
    }
    runStart = runEnd;
  }
  return false;
}

const SECRET_SHAPES: readonly SecretShape[] = [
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
  // The JWT shape, as one pass (see hasJwtCredentialShape). Same answer as `/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/`.
  { test: hasJwtCredentialShape },
  // A token-like tail, not a name (final round, N2): 20 or more characters with a digit in the first 64. `sb_secret_rotation_policy`
  // is a name. The lookahead is bounded so it stays linear, and a Resend key must also mix upper and lower case.
  /\bsb_secret_(?=[A-Za-z0-9_-]{0,64}\d)[A-Za-z0-9_-]{20,}/,
  /\bsb_publishable_(?=[A-Za-z0-9_-]{0,64}\d)[A-Za-z0-9_-]{20,}/,
  /\bvcp_(?=[A-Za-z0-9]{0,64}\d)[A-Za-z0-9]{20,}/,
  /\bre_(?=[A-Za-z0-9_]{0,64}\d)(?=[A-Za-z0-9_]{0,64}[A-Z])(?=[A-Za-z0-9_]{0,64}[a-z])[A-Za-z0-9_]{20,}/,
];

/**
 * The one dot directory a store citation may open with (PROJECTOS-MEMORY-STORES1A). Plan memory, execution records and
 * findings live under `.projectops/`, and a citation names the real file, so the path cannot be renamed to hide the dot. Only
 * the first segment, only that name, and only for a `memory` or `sessions` source: a document may not claim it.
 */
const STORE_ROOT_SEGMENT = '.projectops';
const STORE_SOURCES: readonly string[] = ['memory', 'sessions'];

/** Why this project-relative path is not indexed, or null. Each segment is judged, so a directory counts. */
export function sensitivePathProblem(path: string, source?: string): SensitiveReason | null {
  const all = path.split('/');
  const segments = all[0] === STORE_ROOT_SEGMENT && source !== undefined && STORE_SOURCES.includes(source) ? all.slice(1) : all;
  if (segments.some((segment) => segment.startsWith('.'))) return 'dot-segment';
  return segments.some((segment) => CREDENTIAL_NAME.test(segment) || CREDENTIAL_EXTENSION.test(segment)) ? 'credential-name' : null;
}

/**
 * A secret spelled in escapes is the same secret (fix round 1, M3). A findings record is JSON, and `\u0073k-ant-...` is
 * `sk-ant-...` once anything decodes it, so every shape below is asked of the text AND of the text with its escapes undone.
 * Bounded passes undo an escape of an escape. The same decoding the agent's credential vocabulary applies, and it covers
 * `\u{...}` and `\x..` as well.
 */
const MAX_UNESCAPE_PASSES = 4;

function characterOf(hex: string, whole: string): string {
  const code = Number.parseInt(hex, 16);
  return Number.isInteger(code) && code >= 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
}

export function normaliseEscapedText(input: string): string {
  let text = input;
  for (let pass = 0; pass < MAX_UNESCAPE_PASSES; pass += 1) {
    const next = text
      .replace(/\\u\{([0-9a-fA-F]{1,6})\}/g, (whole, hex: string) => characterOf(hex, whole))
      .replace(/\\u([0-9a-fA-F]{4})/g, (whole, hex: string) => characterOf(hex, whole))
      .replace(/\\x([0-9a-fA-F]{2})/g, (whole, hex: string) => characterOf(hex, whole));
    if (next === text) return text;
    text = next;
  }
  return text;
}

export function sensitiveContentProblem(text: string): SensitiveReason | null {
  const decoded = normaliseEscapedText(text);
  return SECRET_SHAPES.some((shape) => shape.test(text) || (decoded !== text && shape.test(decoded))) ? 'secret-content' : null;
}
