'use strict';
/*
 * code-text: the one place the validators turn a JS/TS source text into the text they judge (contract F20B slice 0).
 *
 * WHY. The validators used to blank comments with a regex, /\/\*[\s\S]*?\*\//g, which does not know strings. A string
 * such as 'packages/*' opened a block comment that ran to the next star-slash, so code after it was hidden from every
 * rule. Source files now go through stripped() from source-scan.cjs, which is string-aware.
 *
 * WHAT IS PROMISED. For a JS/TS source file the text judged is stripped(): comments (block and trailing line comments)
 * are blanked to spaces, the length and the line breaks are kept, string and template contents are not touched, and a
 * hashbang line at offset 0 is blanked. Inputs that are not JS/TS source (notices, manifests, Markdown, JSON, listing
 * keys) are never given to the lexer; the caller keeps its own handling for them.
 *
 * FAILS CLOSED. A .ts/.cjs/.mjs/.js file the lexer refuses has no code to judge (a .tsx/.jsx file is never given to the lexer). scanCode returns "" for it, and sourceRefusals
 * lists it, so the validator reports it as a failure naming the file and the reason. No rule falls back to a regex.
 * In a self-test, a mutant the lexer refuses is an error of the self-test, never a kill of the rule (see the
 * validators' selfTest).
 *
 * MEMOISED. A mutation loop re-reads the same texts many times, so the answer for a text is kept for the last few
 * hundred texts. The lexer itself is not changed.
 */

const { stripped } = require('./source-scan.cjs');

// THE ONE PLACE WHERE A FILE'S STRIPPER IS CHOSEN (contract F20B amendment 2, residual F20-R1). Chosen by extension up front,
// never as a fallback after a refusal:
//   'lexed'  .ts .cjs .mjs .js            source-scan's stripped() (string-aware). A refusal fails closed.
//   'jsx'    .tsx .jsx                    JSX source that source-scan cannot lex. These keep each validator's own old regex
//                                         stripper, exactly as before. The K1 hole stays open for them (residual F20-R1).
//   'other'  everything else (notices, listings, Markdown, JSON, pseudo-keys such as `@listing`): the old regex, as before.
const LEXED_FILE = /\.(?:[cm]?[jt]s)$/;
const JSX_FILE = /\.[tj]sx$/;
// The memo is keyed by the text itself (content, not identity), so an unchanged file is lexed once per process however often a
// mutation loop re-reads it. It is bounded by the characters it holds, not by a count: a product walk has hundreds of files,
// and a count bound evicts them on every pass (measured on port-context1a: 156,521 lexer calls for 801 distinct texts).
const MEMO = new Map();
const MEMO_BUDGET_CHARS = 64 * 1024 * 1024;
let memoChars = 0;

/** 'lexed' | 'jsx' | 'other' for a validator key. */
function scanKind(rel) {
  if (typeof rel !== 'string' || rel.startsWith('@')) return 'other';
  if (JSX_FILE.test(rel)) return 'jsx';
  if (LEXED_FILE.test(rel)) return 'lexed';
  return 'other';
}

/** Whether a validator key is a file the lexer reads (and fails closed on). Only 'lexed' keys. */
function isSourceFile(rel) {
  return scanKind(rel) === 'lexed';
}

/** Which stripper judges a key: 'scanner' (stripped()) or 'legacy' (the validator's own old regex). */
function stripperFor(rel) {
  return isSourceFile(rel) ? 'scanner' : 'legacy';
}

/** stripped(text), memoised per text. Returns { ok: true, text } or { ok: false, why, at }. */
function strippedOf(text) {
  let result = MEMO.get(text);
  if (result === undefined) {
    result = stripped(text);
    MEMO.set(text, result);
    memoChars += text.length;
    while (memoChars > MEMO_BUDGET_CHARS && MEMO.size > 1) {
      const oldest = MEMO.keys().next().value;
      memoChars -= oldest.length;
      MEMO.delete(oldest);
    }
  }
  return result;
}

/** The code of a JS/TS source text: comments blanked, length kept. "" when the lexer refuses it (see sourceRefusals). */
function scanCode(text) {
  const result = strippedOf(text);
  return result.ok ? result.text : '';
}

/**
 * The refusals among a validator's raw texts: [rel, reason] for each JS/TS source file the lexer cannot read. Only
 * source keys are read; a missing text (null) is the caller's own problem, not a refusal.
 */
function sourceRefusals(raw) {
  const out = [];
  for (const [rel, text] of Object.entries(raw)) {
    if (!isSourceFile(rel) || typeof text !== 'string') continue;
    const result = strippedOf(text);
    if (!result.ok) out.push([rel, `${result.why} (offset ${result.at})`]);
  }
  return out;
}

/** Whether a refusal reason came from the lexer, so a selfTest can count the mutant as an error, not a kill. */
function isRefusalRule(rule) {
  return typeof rule === 'string' && rule.endsWith('-SRC');
}

/**
 * The routing self-test every affected validator runs in its selfTest (contract F20B amendment 2). A .tsx input goes to the
 * old stripper, not the lexer, even when the lexer would refuse it; a refused .ts input is a refusal. Returns problems.
 */
function routingProblems() {
  const problems = [];
  const REFUSED = 'const s = "abc';
  if (stripperFor('x.tsx') !== 'legacy' || stripperFor('x.jsx') !== 'legacy') problems.push('a .tsx or .jsx input is not routed to the old stripper');
  if (stripperFor('x.ts') !== 'scanner' || stripperFor('x.cjs') !== 'scanner') problems.push('a .ts or .cjs input is not routed to the scanner');
  if (sourceRefusals({ 'x.tsx': REFUSED }).length !== 0) problems.push('a refused .tsx input is reported by the scanner');
  if (sourceRefusals({ 'x.ts': REFUSED }).length !== 1) problems.push('a refused .ts input is not reported by the scanner');
  if (stripperFor('@listing') !== 'legacy') problems.push('a pseudo-key is routed to the scanner');
  return problems;
}

module.exports = { scanKind, isSourceFile, stripperFor, strippedOf, scanCode, sourceRefusals, isRefusalRule, routingProblems };
