// SPDX-License-Identifier: MIT
// Ported-From: hermes-agent https://github.com/NousResearch/hermes-agent
// Source-Path: agent/redact.py
// Source-Commit: d3e586881eacb132595edcbe4c170be8381e40c5
// Source-Copyright: Copyright (c) 2025 Nous Research
// Port-Strategy: TRANSLATE
// Modified-By: ProjectOS 2026-11-02: modified for ProjectOS. CHANGED: translated from Python to TypeScript; a short list of the prefix, assignment, header, key-block and JWT patterns only, leaving out every passage upstream marks as ported from elsewhere; a quoted value is taken whole; hidden characters are removed before redaction, so one cannot split a secret past it
// Modified-By: ProjectOS 2026-11-02: modified for ProjectOS. CHANGED: configured values, JSON fields and passwords in any URL added for the summariser; the assignment and header patterns no longer judge a draft
// Notice: full licence text in THIRD_PARTY_NOTICES
/**
 * What must not reach a summariser, or survive into a summary.
 *
 * A summary replays into every later turn and goes to whichever model writes it, so a key that reaches one has
 * reached that model and every prompt after it. This is a pattern list: a credential of no known shape passes,
 * and the agent's own vocabulary is still run by whoever wires this in.
 *
 * TWO LISTS, FOR TWO COSTS. Redacting a turn for the summariser costs a value it did not need, so that pass is
 * broad. Refusing a summary costs the compaction, and `PASS=12` or `TOKEN_LIMIT=4096` is honest text, so a draft
 * is held only to the shapes that are a credential on their face: a known prefix, a key block, a JWT. Pure.
 */
import { foldMemoryLines } from '../memory/store.js';

const REDACTED = '[REDACTED]';
const SECRET_PREFIXES = [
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
const PREFIXED = new RegExp(`(?<![A-Za-z0-9_-])(?:${SECRET_PREFIXES.join('|')})`, 'g');
const SECRET_NAMES = 'API_?KEY|KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASS|PW|CREDENTIAL|AUTH';
const ASSIGNED = new RegExp(String.raw`(?<![A-Z0-9_])((?:[A-Z0-9_]{0,50}_)?(?:${SECRET_NAMES})(?:_[A-Z0-9_]{0,50})?\s*=\s*)(?:"[^"\n]*"|'[^'\n]*'|\S+)`, 'g');
// CONFIGURED is applied by redactConfigured below. Its original pattern, kept as the reference the
// differential test compares against, was (?<![A-Za-z])(KEYWORD(?:[_.-][A-Za-z0-9_.-]*)?\s*:\s*)VALUE
// with the gi flags. The tail run after a keyword is the same for every keyword in that run, and
// the unanchored pattern rescanned it from each keyword (quadratic).
const CONFIGURED_KEYWORD = /(?<![A-Za-z])(?:password|passwd|pwd|passphrase|secret|credential|token|api[ _.-]?key)/gi;
const CONFIGURED_RUN = /[A-Za-z0-9_.-]*/iy;
const CONFIGURED_SEPARATOR_VALUE = /(\s*:\s*)(?:"[^"\n]*"|'[^'\n]*'|\S+)/iy;
// The first lookahead checks, once per opening quote, that a run of key characters is closed by a
// quote; the second that a keyword lies inside it. The original rescanned the run's tail from each
// keyword before it failed on the missing quote, which made it quadratic. Same captured text.
export const JSON_FIELD = /("(?=[A-Za-z0-9_.-]*")(?=[A-Za-z0-9_.-]*?(?:api_?key|token|secret|password|passwd|credential)[A-Za-z0-9_.-]*")[A-Za-z0-9_.-]*"\s*:\s*)"(?:[^"\\\n]|\\.)*"/gi;
// The anchor lets a match start only at the first letter of a scheme run (a maximal run of
// [A-Za-z0-9+.-]). Every letter in the run reaches the same "://", so the unanchored form
// rescanned the run from each letter (quadratic). The anchor must not be the simpler
// (?<![a-z0-9+.-]): that refuses runs starting with a digit or + . -, e.g. "1http://u:p@h",
// and stops redacting them.
// The (?=[a-z]) in front keeps the lookbehind from running at non-letters, so the linear bound
// does not rest on the engine skipping those positions by itself. Measured in Node today the
// pattern is as fast without it; it is kept so that stays true by construction.
const URL_PASSWORD = /(?=[a-z])(?<![a-z][0-9+.-]*)([a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)[^\s@/]+@/gi;
const AUTH_HEADER = /((?:Proxy-)?Authorization:\s*)([A-Za-z][\w.+-]*\s+)?[^\s"']+/gi;
const PRIVATE_KEY = /-----BEGIN[A-Z ]*PRIVATE KEY-----[\s\S]*?-----END[A-Z ]*PRIVATE KEY-----/g;
// Every END occurrence, overlapping ones included. Used to find where the last block can end.
const PRIVATE_KEY_END = /(?=(-----END[A-Z ]*PRIVATE KEY-----))/g;
const JWT = /eyJ[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_=-]{4,}){0,2}/g;
/** Everything memory calls invisible, and a broken surrogate. A newline and a tab are ordinary text. */
const HIDDEN = /(?![\n\t])[\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}]/gu;

/**
 * PRIVATE_KEY, applied to the text up to the end of the last END marker. A block that starts after that
 * point has no END and cannot match, so the lazy pattern never scans past it. Its match is the same, so
 * is the output: every match ends at an END marker, and no match can start after the last one.
 */
export function redactPrivateKeyBlocks(text: string): string {
  let stop = -1;
  for (const m of text.matchAll(PRIVATE_KEY_END)) stop = Math.max(stop, m.index + (m[1] ?? '').length);
  if (stop < 0) return text;
  return text.slice(0, stop).replace(PRIVATE_KEY, REDACTED) + text.slice(stop);
}

/**
 * CONFIGURED, as a scan. Keyword occurrences are visited in order. A keyword's tail ends at the end of
 * its class run, so the run is scanned once and the keywords in it share that end. The separator check
 * (`\s*:\s*VALUE`) is made at one position, the keyword's end or its run's end, and its result is kept
 * per position for the whole call, so no later check can displace it. A keyword whose separator fails is
 * passed over, as the pattern passes over it.
 *
 * LINEAR BY CONSTRUCTION. Let n be the length of the text.
 * - Keyword search: each search starts where the last one left off (`pos`), so the scanned spans overlap
 *   by at most one keyword length. Keywords never start inside one another (every keyword begins with a
 *   letter that a lookbehind forbids after a letter), so afterKeyword strictly increases.
 * - Run scan: a run is scanned only when a keyword ends outside the cached run. Each new scan starts after
 *   the previous run's end, so run scans are disjoint.
 * - Separator check at position e: computed once per distinct e. Every such e is a keyword end or a run
 *   end, and the character before it is not whitespace (a letter or a class character). So the whitespace
 *   scanned from e is a maximal whitespace run, and distinct e give distinct runs. The colon after such a
 *   run is also unique to one e, so the whitespace after colons is disjoint too.
 * - Value scan after a colon: a successful value is consumed, and the search resumes after it. A quoted
 *   alternative that fails (no closing quote before the line ends) has no quote of its kind after its
 *   opener on that line, so at most one failing scan of each kind covers any character.
 * Each character is therefore examined by a bounded number of scans, and the total is O(n).
 */
export function redactConfigured(text: string): string {
  const keyword = new RegExp(CONFIGURED_KEYWORD.source, 'gi');
  let out = '';
  let last = 0;
  let pos = 0;
  let runStart = -1;
  let runEnd = -1;
  const separatorAt = new Map<number, RegExpExecArray | null>();
  const checkAt = (end: number): RegExpExecArray | null => {
    if (separatorAt.has(end)) return separatorAt.get(end) ?? null;
    CONFIGURED_SEPARATOR_VALUE.lastIndex = end;
    const found = CONFIGURED_SEPARATOR_VALUE.exec(text);
    separatorAt.set(end, found);
    return found;
  };
  for (;;) {
    keyword.lastIndex = pos;
    const m = keyword.exec(text);
    if (m === null) break;
    const start = m.index;
    const afterKeyword = start + m[0].length;
    pos = start + 1;
    let end = afterKeyword;
    const next = text[afterKeyword];
    if (next === '_' || next === '.' || next === '-') {
      if (runStart >= 0 && afterKeyword >= runStart && afterKeyword <= runEnd) {
        end = runEnd;
      } else {
        CONFIGURED_RUN.lastIndex = afterKeyword;
        end = afterKeyword + (CONFIGURED_RUN.exec(text) as RegExpExecArray)[0].length;
        runStart = afterKeyword;
        runEnd = end;
      }
    }
    const checked = checkAt(end);
    if (checked !== null) {
      out += text.slice(last, start) + text.slice(start, end) + checked[1] + REDACTED;
      last = end + checked[0].length;
      pos = last;
    }
  }
  return out + text.slice(last);
}

/** The shapes that are a credential on their face. */
function redactShapes(text: string): string {
  return redactPrivateKeyBlocks(text).replace(JWT, REDACTED).replace(PREFIXED, REDACTED);
}

export function redactSecrets(text: string): string {
  const shaped = redactShapes(text)
    .replace(AUTH_HEADER, `$1$2${REDACTED}`)
    .replace(ASSIGNED, `$1${REDACTED}`)
    .replace(JSON_FIELD, `$1"${REDACTED}"`);
  return redactConfigured(shaped).replace(URL_PASSWORD, `$1${REDACTED}@`);
}

/** What a draft is held to. The broader patterns are for input only. */
export function holdsSecretShape(text: string): boolean {
  return redactShapes(text) !== text;
}

/** A turn as a summariser may read it. */
export function cleanForSummariser(text: string): string {
  return redactSecrets(foldMemoryLines(text).replace(HIDDEN, ''));
}
