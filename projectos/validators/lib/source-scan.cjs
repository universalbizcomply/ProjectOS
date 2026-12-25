'use strict';
/*
 * source-scan: a token-level reader for the TypeScript sources the validators pin.
 *
 * WHY. Validators used to count assignments with regexes such as /(?<![\w.])evidence = /g. Those miss `evidence=1`,
 * depend on spelling, and strip comments with a weak regex. This file lexes the source as TypeScript is written in
 * this repository, keeps every token at its offset in the ORIGINAL text, and answers "where is this identifier
 * written" from the tokens.
 *
 * CONTRACT. Dependency-free CommonJS. `require` runs nothing; `node projectos/validators/lib/source-scan.cjs` runs the
 * self-test. Where a construct cannot be classified with certainty, the answer is { ok: false, why, at } (fail closed),
 * never a guess. Offsets index the text exactly as given, so CRLF and LF inputs both work.
 *
 * NOT SEEN THROUGH: aliases, helper functions, Object.assign, eval, dynamic property writes.
 */

const LINE_END = /[\n\r\u2028\u2029]/;
const KEYWORDS = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'enum',
  'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'null',
  'return', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'var', 'void', 'while', 'with',
]);
// A keyword that ends an operand: a slash after it divides. Every other keyword is followed by an operand.
const VALUE_KEYWORDS = new Set(['this', 'super', 'null', 'true', 'false']);
// Identifiers after which a slash starts a regular expression (the rest are operands).
const OPERAND_WORDS = new Set(['yield', 'await']);
// A `(` after one of these opens an expression, never a parameter list.
const EXPRESSION_HEADS = new Set([
  'if', 'while', 'for', 'switch', 'catch', 'with', 'return', 'typeof', 'throw', 'case', 'void', 'delete', 'new', 'in',
  'instanceof', 'do', 'else', 'yield', 'await',
]);
const CONTROL_HEADS = new Set(['if', 'while', 'for', 'with']);
const EXIT_WORDS = new Set(['break', 'continue', 'return', 'throw']);
const COMPOUND = new Set(['+=', '-=', '*=', '/=', '%=', '**=', '<<=', '>>=', '>>>=', '&=', '|=', '^=']);
const LOGICAL = new Set(['&&=', '||=', '??=']);
// Longest first within the lookup: 4, 3, 2, then 1 character.
const PUNCTUATORS = [
  '>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=',
  '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=',
  '**', '<<', '>>',
  '{', '}', '(', ')', '[', ']', ';', ',', '<', '>', '+', '-', '*', '/', '%', '&', '|', '^', '!', '~', '?', ':', '=',
  '.', '@',
];
const NUMBER = /0[xX][0-9a-fA-F_]+n?|0[oO][0-7_]+n?|0[bB][01_]+n?|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?n?/y;

/** A construct the scanner will not classify. Thrown internally; the public API turns it into { ok: false }. */
class Fail {
  constructor(why, at) {
    this.why = why;
    this.at = at;
  }
}
function bail(why, at) {
  throw new Fail(why, at);
}
function bailAt(T, j, why) {
  const t = T[j];
  bail(why, t ? t.start : T.length ? T[T.length - 1].end : 0);
}
function guard(fn) {
  try {
    return fn();
  } catch (e) {
    if (e instanceof Fail) return { ok: false, why: e.why, at: e.at };
    throw e;
  }
}

/** Length in UTF-16 units of the identifier character at j (0 if none). `start` selects the first-character set. */
function identLength(text, j, start) {
  const cp = text.codePointAt(j);
  if (cp === undefined) return 0;
  const ch = String.fromCodePoint(cp);
  const ok = start ? /[\p{ID_Start}$_]/u.test(ch) : /[\p{ID_Continue}$\u200c\u200d]/u.test(ch);
  return ok ? ch.length : 0;
}

/** Whether a `/` after this token starts a regular expression. null when it cannot be known (a `/` after `}`). */
function regexAllowed(tokens, ctrlClose) {
  const k = tokens.length - 1;
  if (k < 0) return true;
  const t = tokens[k];
  switch (t.kind) {
    case 'punct':
      if (t.value === '}') return null;
      if (t.value === ')') return ctrlClose.has(k);
      if (t.value === ']' || t.value === '++' || t.value === '--') return false;
      // `x!` is a TypeScript non-null assertion (a binary `!` does not exist), so the slash after it divides
      if (t.value === '!') return !(k > 0 && endsOperand(tokens[k - 1]));
      return true;
    case 'keyword':
      return !VALUE_KEYWORDS.has(t.value);
    case 'identifier':
      return OPERAND_WORDS.has(t.value);
    case 'template':
      return t.value.endsWith('${');
    default:
      return false; // number, string, regex, closed template
  }
}

/**
 * Lex the text. Returns the tokens ({ kind, value, start, end }; kinds: identifier, keyword, number, string, template,
 * regex, punct), the comments ({ start, end }) and the indices of `)` tokens that close an if/while/for/with head.
 * Template chunks include their delimiters: "`a${" , "}b${" , "}c`" or a whole "`d`".
 */
function lex(text) {
  const n = text.length;
  const tokens = [];
  const comments = [];
  const ctrlClose = new Set();
  const parens = [];
  const substitutions = []; // one counter per open `${`: unmatched `{` inside it
  let i = 0;

  const emit = (kind, start, end) => {
    tokens.push({ kind, value: text.slice(start, end), start, end });
    i = end;
  };

  // `from` is the opening backtick, or the `}` that closes a substitution.
  const readTemplate = (from) => {
    let j = from + 1;
    for (;;) {
      if (j >= n) bail('unterminated template literal', from);
      const ch = text[j];
      if (ch === '\\') {
        j += 2;
        continue;
      }
      if (ch === '`') return emit('template', from, j + 1);
      if (ch === '$' && text[j + 1] === '{') {
        substitutions.push(0);
        return emit('template', from, j + 2);
      }
      j++;
    }
  };

  const readString = () => {
    const q = text[i];
    let j = i + 1;
    for (;;) {
      if (j >= n) bail('unterminated string literal', i);
      const ch = text[j];
      if (ch === '\\') {
        j += text[j + 1] === '\r' && text[j + 2] === '\n' ? 3 : 2;
        continue;
      }
      if (ch === q) return emit('string', i, j + 1);
      if (ch === '\n' || ch === '\r') bail('unterminated string literal', i);
      j++;
    }
  };

  const readRegex = () => {
    let j = i + 1;
    let inClass = false;
    for (;;) {
      if (j >= n || LINE_END.test(text[j])) bail('unterminated regular expression', i);
      const ch = text[j];
      if (ch === '\\') {
        if (j + 1 >= n || LINE_END.test(text[j + 1])) bail('unterminated regular expression', i);
        j += 2;
        continue;
      }
      if (inClass) {
        if (ch === ']') inClass = false;
      } else if (ch === '[') {
        inClass = true;
      } else if (ch === '/') {
        break;
      }
      j++;
    }
    j++;
    for (let l; (l = identLength(text, j, false)) > 0; j += l);
    return emit('regex', i, j);
  };

  const readNumber = () => {
    NUMBER.lastIndex = i;
    const m = NUMBER.exec(text);
    if (!m) bail('a number this scanner cannot read', i);
    const end = i + m[0].length;
    if (identLength(text, end, false) > 0) bail('a number followed by a letter', i);
    return emit('number', i, end);
  };

  while (i < n) {
    const c = text[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '/') {
      let j = i + 2;
      while (j < n && !LINE_END.test(text[j])) j++;
      comments.push({ start: i, end: j });
      i = j;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      const e = text.indexOf('*/', i + 2);
      if (e < 0) bail('unterminated block comment', i);
      comments.push({ start: i, end: e + 2 });
      i = e + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      readString();
      continue;
    }
    if (c === '`') {
      readTemplate(i);
      continue;
    }
    if (c === '}' && substitutions.length && substitutions[substitutions.length - 1] === 0) {
      substitutions.pop();
      readTemplate(i);
      continue;
    }
    if (c === '/') {
      const regex = regexAllowed(tokens, ctrlClose);
      if (regex === null) bail('a slash after a closing brace is ambiguous between division and a regular expression', i);
      if (regex) {
        readRegex();
        continue;
      }
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(text[i + 1] || ''))) {
      readNumber();
      continue;
    }
    const hashed = c === '#' ? 1 : 0; // a private name is one identifier token: "#x", never "x"
    if (identLength(text, i + hashed, true) > 0) {
      let j = i + hashed + identLength(text, i + hashed, true);
      for (let l; (l = identLength(text, j, false)) > 0; j += l);
      const word = text.slice(i, j);
      emit(!hashed && KEYWORDS.has(word) ? 'keyword' : 'identifier', i, j);
      continue;
    }
    let p = PUNCTUATORS.find((cand) => text.startsWith(cand, i));
    if (p === '?.' && /[0-9]/.test(text[i + 2] || '')) p = '?';
    if (p === undefined) bail('a character that is not TypeScript source here', i);
    if (p === '{' && substitutions.length) substitutions[substitutions.length - 1]++;
    if (p === '}' && substitutions.length) substitutions[substitutions.length - 1]--;
    if (p === '(') {
      const last = tokens[tokens.length - 1];
      parens.push(last !== undefined && last.kind === 'keyword' && CONTROL_HEADS.has(last.value));
    }
    if (p === ')' && parens.pop()) ctrlClose.add(tokens.length);
    emit('punct', i, i + p.length);
  }
  if (substitutions.length) bail('unterminated template substitution', n);
  return { tokens, comments, ctrlClose };
}

// ---------------------------------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------------------------------

/** Tokens of the text, or { ok: false, why, at }. Also returns the comment ranges. */
function scan(text) {
  return guard(() => {
    const { tokens, comments } = lex(text);
    return { ok: true, tokens, comments };
  });
}

/** The text with every comment replaced by spaces (line breaks kept). Same length, same offsets. */
function stripped(text) {
  return guard(() => {
    const { comments } = lex(text);
    const chars = text.split('');
    for (const c of comments) {
      for (let k = c.start; k < c.end; k++) if (!LINE_END.test(text[k])) chars[k] = ' ';
    }
    return { ok: true, text: chars.join('') };
  });
}

/**
 * Offsets where `snippet` occurs in `text` such that it starts and ends on token boundaries, covers only executable
 * tokens (no string, template text or regex literal), and does not overlap a comment. Exact text match: whitespace
 * is not normalised.
 */
function executableIndexOf(text, snippet) {
  return guard(() => {
    if (typeof snippet !== 'string' || snippet === '') return { ok: true, offsets: [] };
    const { tokens, comments } = lex(text);
    const byStart = new Map();
    const byEnd = new Map();
    tokens.forEach((t, idx) => {
      byStart.set(t.start, idx);
      byEnd.set(t.end, idx);
    });
    const offsets = [];
    for (let at = text.indexOf(snippet); at >= 0; at = text.indexOf(snippet, at + 1)) {
      const end = at + snippet.length;
      const a = byStart.get(at);
      const b = byEnd.get(end);
      if (a === undefined || b === undefined || a > b) continue;
      let executable = true;
      for (let k = a; k <= b; k++) {
        const kind = tokens[k].kind;
        if (kind === 'string' || kind === 'template' || kind === 'regex') executable = false;
      }
      if (!executable) continue;
      if (comments.some((c) => c.start < end && c.end > at)) continue;
      offsets.push(at);
    }
    return { ok: true, offsets };
  });
}

/** Every break, continue, return and throw keyword token whose span lies within [start, end). */
function exitKeywordsIn(text, start, end) {
  return guard(() => {
    const T = lex(text).tokens;
    const exits = [];
    T.forEach((t, k) => {
      if (t.kind !== 'keyword' || !EXIT_WORDS.has(t.value) || t.start < start || t.end > end) return;
      if (isMemberAccess(T[k - 1])) return; // x.return
      if (isP(T[k + 1], ':')) return; // { return: 1 }
      if (isP(T[k + 1], '(')) {
        const q = matchingClose(T, k + 1);
        if (isP(T[q + 1], '{')) return; // a method named return(...) { ... }
      }
      exits.push({ keyword: t.value, start: t.start });
    });
    return { ok: true, exits };
  });
}

/**
 * Every executable write to the plain identifier `name`, as { start, end, form } where [start, end) is the identifier
 * token itself. Forms:
 *   assign                  name = v
 *   compound                name += v (and the other arithmetic and bitwise compound operators)
 *   logical                 name &&= v, name ||= v, name ??= v
 *   update                  name++, name--, ++name, --name
 *   declaration             const|let|var name = v (typed or not)
 *   destructuring-declaration  const {..name..} = v, const [name] = v
 *   destructuring-assign    [name] = v, ({ k: name } = v), for ([name] of xs)
 *   for-binding             for (const|let|var name of|in ...) and destructuring forms of that
 *   for-in-of               for (name of|in ...)
 *   parameter-default       a default value on a parameter: (name = v) => ..., function f(name = v)
 *                           Reported separately so the caller can decide; it declares a parameter, not a write
 *                           to an outer variable.
 * Not writes: member access (x.name = v, this.name = v), declarations without an initialiser, object keys, type
 * positions, comparisons, arrows, generic parameter defaults.
 */
function writesTo(text, name) {
  return guard(() => {
    if (typeof name !== 'string' || !/^[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*$/u.test(name)) {
      bail('the name is not a plain identifier', 0);
    }
    const T = lex(text).tokens;
    const cx = { text, T, name, writes: [], consumed: new Set() };
    for (let k = 0; k < T.length; k++) {
      if (!(isKw(T[k], 'const') || isKw(T[k], 'let') || isKw(T[k], 'var'))) continue;
      // `x as const`, `y satisfies const`-style assertions and `<const T>` type parameters declare nothing.
      if (isWord(T[k - 1], 'as') || isWord(T[k - 1], 'satisfies') || isP(T[k - 1], '<')) continue;
      if (isKw(T[k + 1], 'enum')) continue; // const enum
      declaration(cx, k);
    }
    forHeads(cx);
    // Outermost patterns first: an outer pattern's own `=` comes after its inner patterns, so reverse order consumes
    // each inner default exactly once.
    for (let k = T.length - 1; k >= 0; k--) {
      if (isP(T[k], '=') && !cx.consumed.has(k)) patternAssignment(cx, k);
    }
    for (let k = 0; k < T.length; k++) simpleTarget(cx, k);
    const byStart = new Map();
    for (const w of cx.writes) byStart.set(w.start, w);
    const writes = [...byStart.values()].sort((a, b) => a.start - b.start);
    return { ok: true, writes };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Classifier (token level). `cx` = { text, T, name, writes, consumed }; `consumed` holds the indices of `=` tokens
// already accounted for by a declaration or a pattern, so the simple rules do not count them twice.
// ---------------------------------------------------------------------------------------------------------------

const isP = (t, v) => t !== undefined && t.kind === 'punct' && t.value === v;
const isKw = (t, v) => t !== undefined && t.kind === 'keyword' && t.value === v;
const isWord = (t, v) => t !== undefined && t.kind === 'identifier' && t.value === v;
const isName = (t) => t !== undefined && t.kind === 'identifier';
const isOpener = (t) => isP(t, '(') || isP(t, '[') || isP(t, '{');
const isCloser = (t) => isP(t, ')') || isP(t, ']') || isP(t, '}');
const isMemberAccess = (t) => isP(t, '.') || isP(t, '?.');

/** Tokens that can end an operand (so that a following line break may end a statement). */
function endsOperand(t) {
  return (
    t.kind === 'identifier' || t.kind === 'number' || t.kind === 'string' || t.kind === 'regex' ||
    (t.kind === 'template' && !t.value.endsWith('${')) ||
    (t.kind === 'keyword' && VALUE_KEYWORDS.has(t.value)) ||
    isP(t, ')') || isP(t, ']') || isP(t, '}') || isP(t, '++') || isP(t, '--')
  );
}
/** Tokens that begin a statement or declaration and cannot continue an expression. */
function startsStatement(t) {
  if (t.kind === 'keyword') return t.value !== 'in' && t.value !== 'instanceof';
  if (t.kind === 'identifier') return !['of', 'as', 'satisfies'].includes(t.value);
  return t.kind === 'number' || t.kind === 'string' || isP(t, '++') || isP(t, '--');
}
/** Automatic semicolon insertion before token j: a line break, then a token that starts a new statement. */
function asiBefore(cx, j) {
  const prev = cx.T[j - 1];
  const cur = cx.T[j];
  return j > 0 && cur !== undefined && endsOperand(prev) && startsStatement(cur) &&
    LINE_END.test(cx.text.slice(prev.end, cur.start));
}

function matchingClose(T, o) {
  let depth = 0;
  for (let j = o; j < T.length; j++) {
    if (isOpener(T[j])) depth++;
    else if (isCloser(T[j]) && --depth === 0) return j;
  }
  bailAt(T, o, 'unbalanced bracket');
  return -1;
}
function matchingOpen(T, c) {
  let depth = 0;
  for (let j = c; j >= 0; j--) {
    if (isCloser(T[j])) depth++;
    else if (isOpener(T[j]) && --depth === 0) return j;
  }
  bailAt(T, c, 'unbalanced bracket');
  return -1;
}
/** Index of the innermost bracket opened before token idx and not yet closed, or -1. */
function innermostOpen(T, idx) {
  let depth = 0;
  for (let j = idx - 1; j >= 0; j--) {
    if (isCloser(T[j])) depth++;
    else if (isOpener(T[j])) {
      if (depth === 0) return j;
      depth--;
    }
  }
  return -1;
}

/**
 * The `<` at j opens type arguments only if a matching `>` follows and then `(`, a template, or a delimiter. Returns
 * the index of that `>`, or -1 (it is a less-than comparison).
 */
const GENERIC_PUNCT = new Set(['<', '>', '>>', '>>>', ',', '[', ']', '(', ')', ':', '|', '&', '?', '=>', '{', '}', '.']);
function genericEnd(T, j) {
  let angle = 0;
  let braces = 0; // `;` separates members of an object type inside the arguments, and ends a statement elsewhere
  for (let k = j; k < T.length; k++) {
    const t = T[k];
    if (t.kind === 'punct') {
      if (t.value === ';') {
        if (braces === 0) return -1;
        continue;
      }
      if (!GENERIC_PUNCT.has(t.value)) return -1;
      if (t.value === '{') braces++;
      else if (t.value === '}') braces--;
      if (t.value === '<') angle++;
      else if (t.value === '>') angle--;
      else if (t.value === '>>') angle -= 2;
      else if (t.value === '>>>') angle -= 3;
      if (angle < 0) return -1;
      if (angle === 0) {
        const next = T[k + 1];
        const callLike = isP(next, '(') || (next !== undefined && next.kind === 'template') || isP(next, ')') ||
          isP(next, ']') || isP(next, ',') || isP(next, ';');
        return callLike ? k : -1;
      }
    } else if (!['identifier', 'keyword', 'string', 'number'].includes(t.kind)) {
      return -1;
    }
  }
  return -1;
}

/** Index of the token that ends an initialiser starting at j: `,` or `;` at depth 0, a closer, or a statement break. */
function skipExpr(cx, j) {
  const T = cx.T;
  let depth = 0;
  while (j < T.length) {
    const t = T[j];
    if (depth === 0 && (asiBefore(cx, j) || isP(t, ',') || isP(t, ';'))) return j;
    if (isP(t, '<') && (isName(T[j - 1]) || isP(T[j - 1], '=') || isP(T[j - 1], '(') || isP(T[j - 1], ',') ||
        isP(T[j - 1], ':') || isKw(T[j - 1], 'return'))) {
      const close = genericEnd(T, j);
      if (close >= 0) {
        j = close + 1;
        continue;
      }
    }
    if (isOpener(t)) depth++;
    else if (isCloser(t)) {
      if (depth === 0) return j;
      depth--;
    }
    j++;
  }
  return j;
}

/** Index just past a type annotation that starts at j: at `=` (initialiser), `,` / `;` or a statement break. */
function skipType(cx, j, stopAtArrow = false) {
  const T = cx.T;
  let depth = 0;
  let angle = 0;
  while (j < T.length) {
    const t = T[j];
    if (depth === 0 && angle === 0 && asiBefore(cx, j)) return j;
    if (stopAtArrow && depth === 0 && angle === 0 && isP(t, '=>')) return j;
    if (t.kind === 'punct') {
      const v = t.value;
      if (v === '(' || v === '[' || v === '{') depth++;
      else if (v === ')' || v === ']' || v === '}') {
        if (depth === 0) return j;
        depth--;
      } else if (v === '<') angle++;
      else if (v === '>') angle--;
      else if (v === '>>') angle -= 2;
      else if (v === '>>>') angle -= 3;
      else if (v === '>=' || v === '>>=' || v === '>>>=') {
        // `Map<K, V>= v`: the `>` closes the type arguments and the `=` that follows starts the initialiser. Only
        // when exactly those arguments are open; anything else is not a declaration this scanner can read.
        const closes = v === '>=' ? 1 : v === '>>=' ? 2 : 3;
        if (depth === 0 && angle === closes) return j;
        bailAt(T, j, 'a type argument that runs into an initialiser is ambiguous');
      } else if (depth === 0 && angle === 0 && (v === '=' || v === ',' || v === ';')) return j;
      if (angle < 0) bailAt(T, j, 'unbalanced type arguments');
    }
    j++;
  }
  return j;
}

/** Records the identifier tokens at the given indices that are spelled `name`. */
function record(cx, idxs, form) {
  for (const idx of idxs) {
    const t = cx.T[idx];
    if (t.value === cx.name) cx.writes.push({ start: t.start, end: t.end, form });
  }
}
function push(cx, tok, form) {
  cx.writes.push({ start: tok.start, end: tok.end, form });
}

/**
 * Parses a binding or assignment pattern that starts at j (`[` or `{`). Pushes the index of every identifier it binds
 * (or assigns) into out. In 'assign' mode a member target (x.y, x[0], f()) binds nothing. Returns the index after
 * the closing bracket. Defaults (`= v`) are consumed.
 */
function parsePattern(cx, j, mode, out) {
  const T = cx.T;
  if (isP(T[j], '[')) {
    let k = j + 1;
    for (;;) {
      if (k >= T.length) bailAt(T, j, 'unterminated array pattern');
      if (isP(T[k], ']')) return k + 1;
      if (isP(T[k], ',')) {
        k++;
        continue;
      }
      if (isP(T[k], '...')) k++;
      k = parseElement(cx, k, mode, out);
      if (isP(T[k], ',')) k++;
      else if (!isP(T[k], ']')) bailAt(T, k, 'array pattern not understood');
    }
  }
  if (isP(T[j], '{')) {
    let k = j + 1;
    for (;;) {
      if (k >= T.length) bailAt(T, j, 'unterminated object pattern');
      if (isP(T[k], '}')) return k + 1;
      if (isP(T[k], '...')) {
        k = parseElement(cx, k + 1, mode, out);
      } else if (isP(T[k], '[')) {
        // computed key: `[expr]: target`. The key is an expression, not a binding.
        k = matchingClose(T, k) + 1;
        if (!isP(T[k], ':')) bailAt(T, k, 'computed key without a target');
        k = parseElement(cx, k + 1, mode, out);
      } else if (isP(T[k + 1], ':') && (isName(T[k]) || T[k].kind === 'keyword' || T[k].kind === 'string' || T[k].kind === 'number')) {
        // `key: target`. The key is not a binding, whatever its spelling.
        k = parseElement(cx, k + 2, mode, out);
      } else if (isName(T[k])) {
        // shorthand `name` or `name = default`
        out.push(k);
        k++;
        if (isP(T[k], '=')) {
          cx.consumed.add(k);
          k = skipExpr(cx, k + 1);
        }
      } else {
        bailAt(T, k, 'object pattern property not understood');
      }
      if (isP(T[k], ',')) k++;
      else if (!isP(T[k], '}')) bailAt(T, k, 'object pattern not understood');
    }
  }
  bailAt(T, j, 'a pattern was expected');
  return -1;
}

/** One element of a pattern: a target with an optional default. */
function parseElement(cx, j, mode, out) {
  const T = cx.T;
  if (isName(T[j])) {
    if (mode === 'assign' && (isMemberAccess(T[j + 1]) || isP(T[j + 1], '[') || isP(T[j + 1], '('))) {
      j = skipMemberTarget(cx, j);
    } else {
      out.push(j);
      j++;
    }
  } else if (isP(T[j], '[') || isP(T[j], '{')) {
    j = parsePattern(cx, j, mode, out);
  } else {
    bailAt(T, j, 'a destructuring element this scanner cannot classify');
  }
  if (isP(T[j], '=')) {
    cx.consumed.add(j);
    j = skipExpr(cx, j + 1);
  }
  return j;
}

/** Skips a member or call target inside an assignment pattern, to its `,`, `=` or closing bracket. */
function skipMemberTarget(cx, j) {
  const T = cx.T;
  let depth = 0;
  for (let k = j; k < T.length; k++) {
    const t = T[k];
    if (depth === 0 && (isP(t, ',') || isP(t, '=') || isCloser(t))) return k;
    if (isOpener(t)) depth++;
    else if (isCloser(t)) depth--;
  }
  bailAt(T, j, 'unterminated destructuring element');
  return -1;
}

/**
 * The context of the bracket at index o (or -1 for none): 'top', 'expr' (a call, a grouping or a control head),
 * 'param' (a parameter list), 'block' (a statement block or function body), 'array', 'object', or 'ambiguous'
 * (class, interface and enum bodies, type literals, typed or ternary forms that cannot be told apart).
 */
function contextOf(cx, o) {
  const T = cx.T;
  if (o < 0) return 'top';
  const t = T[o];
  const prev = T[o - 1];
  if (isP(t, '[')) return 'array';
  if (isP(t, '(')) {
    if (prev !== undefined && (prev.kind === 'keyword' || prev.kind === 'identifier') && EXPRESSION_HEADS.has(prev.value)) {
      return 'expr';
    }
    const q = matchingClose(T, o);
    const after = T[q + 1];
    if (isP(after, '=>')) return 'param';
    if (isKw(prev, 'function')) return 'param';
    if (isName(prev) && isKw(T[o - 2], 'function')) return 'param';
    if (isP(prev, '*') && isKw(T[o - 2], 'function')) return 'param';
    if (isName(prev) && isP(T[o - 2], '*') && isKw(T[o - 3], 'function')) return 'param';
    if (isName(prev) && isP(after, '{') && !LINE_END.test(cx.text.slice(T[q].end, after.start))) return 'param'; // method
    if (isP(after, ':')) {
      // `(a = 1): R => ...` is a parameter list. A call-like name before `(` (`f(a = 1): R {`, `c ? f(a = 1) : y`) is
      // not told apart from a method or a ternary, so it fails closed. A ternary branch `c ? (a = 1) : y` is an
      // expression, and `c ? (a = 1) : (y) => z` fails closed.
      if (isName(prev) || isP(prev, '>')) return 'ambiguous';
      if (isP(T[skipType(cx, q + 2, true)], '=>')) return isP(prev, '?') ? 'ambiguous' : 'param';
      return 'expr';
    }
    if (isP(prev, '>')) return 'ambiguous'; // f<T>(...) and similar
    return 'expr';
  }
  // '{'
  if (prev === undefined) return 'block';
  if (isName(prev) || (prev.kind === 'keyword' && !TYPE_STOP.has(prev.value)) || isP(prev, ']') || isP(prev, '>') ||
      isP(prev, '|') || isP(prev, '&')) {
    if (returnTypeBody(cx, o)) return 'block';
  }
  if (isKw(prev, 'else') || isKw(prev, 'do') || isKw(prev, 'try') || isKw(prev, 'finally')) return 'block';
  if (isP(prev, '=>') || isP(prev, ')') || isP(prev, ';') || isP(prev, '}')) return 'block';
  if (isWord(prev, 'static')) return 'block';
  // `label: {` inside a block is a labelled block (runner.ts: `work: {`). After a colon anywhere else it is an
  // object value, a case clause or a type, and the caller decides from the context of the colon.
  if (isP(prev, ':')) {
    const c = contextOf(cx, innermostOpen(T, o - 1));
    return c === 'block' || c === 'top' ? 'block' : 'ambiguous';
  }
  if (isP(prev, '=') || isP(prev, '(') || isP(prev, ',') || isP(prev, '[') || isP(prev, '?') || isP(prev, '||') ||
      isP(prev, '&&') || isP(prev, '??') || isP(prev, '...') || isP(prev, '!') || isKw(prev, 'return')) {
    return 'object';
  }
  return 'ambiguous'; // class, interface or enum bodies, labelled or typed forms
}

/** A plain `=`, or the `=` ending a token that closes type arguments (`>=`, `>>=`, `>>>=`). */
const isEqualsLike = (t) => t !== undefined && t.kind === 'punct' && ['=', '>=', '>>=', '>>>='].includes(t.value);

/** A declaration's binding list: `const|let|var` then one or more declarators. */
function declaration(cx, k) {
  const T = cx.T;
  let j = k + 1;
  for (;;) {
    const start = j;
    const out = [];
    if (isName(T[j])) {
      out.push(j);
      j++;
    } else if (isP(T[j], '[') || isP(T[j], '{')) {
      j = parsePattern(cx, j, 'decl', out);
    } else {
      bailAt(T, j, 'a declaration this scanner cannot classify');
    }
    const direct = isName(T[start]) && j === start + 1;
    let hasInit = false;
    if (isP(T[j], ':')) j = skipType(cx, j + 1);
    if (isEqualsLike(T[j])) {
      cx.consumed.add(j);
      hasInit = true;
      j = skipExpr(cx, j + 1);
    }
    if (isKw(T[j], 'in') || isWord(T[j], 'of')) {
      record(cx, out, 'for-binding');
      return j;
    }
    if (hasInit) record(cx, out, direct ? 'declaration' : 'destructuring-declaration');
    if (isP(T[j], ',')) {
      j++;
      continue;
    }
    return j;
  }
}

/** `for ( ... of | in ...)` heads whose target is not a declaration (declarations are handled by declaration()). */
function forHeads(cx) {
  const T = cx.T;
  for (let k = 0; k < T.length; k++) {
    if (!isKw(T[k], 'for')) continue;
    let o = k + 1;
    if (isWord(T[o], 'await')) o++;
    if (!isP(T[o], '(')) continue;
    const q = matchingClose(T, o);
    let depth = 0;
    let found = -1;
    for (let m = o + 1; m < q; m++) {
      const t = T[m];
      if (isOpener(t)) depth++;
      else if (isCloser(t)) depth--;
      else if (depth === 0 && isP(t, ';')) break;
      else if (depth === 0 && (isWord(t, 'of') || isKw(t, 'in'))) {
        found = m;
        break;
      }
    }
    if (found < 0) continue;
    const lhs = o + 1;
    const first = T[lhs];
    if (isKw(first, 'const') || isKw(first, 'let') || isKw(first, 'var')) continue; // handled by declaration()
    if (found === lhs + 1 && isName(first)) {
      if (first.value === cx.name) push(cx, first, 'for-in-of');
      continue;
    }
    if (isP(first, '[') || isP(first, '{')) {
      const out = [];
      const end = parsePattern(cx, lhs, 'assign', out);
      if (end !== found) bailAt(T, lhs, 'a for-loop target this scanner cannot classify');
      record(cx, out, 'destructuring-assign');
      continue;
    }
    for (let m = lhs; m < found; m++) {
      if (isWord(T[m], cx.name)) bailAt(T, m, 'a for-loop target this scanner cannot classify');
    }
  }
}

const TYPE_STOP = new Set(['class', 'interface', 'enum', 'namespace', 'extends', 'implements', 'if', 'else', 'for',
  'while', 'do', 'switch', 'try', 'catch', 'finally', 'return', 'const', 'let', 'var', 'new', 'function']);
/**
 * Whether the `{` at o is a function body after a return type: walking back over the type reaches the `)` of the
 * parameter list and then a `:`. A statement boundary, a class heritage clause or a call's `)` without `:` says no.
 */
function returnTypeBody(cx, o) {
  const T = cx.T;
  let depth = 0;
  for (let j = o - 1; j >= 0; j--) {
    const t = T[j];
    if (isCloser(t)) {
      if (depth === 0 && isP(t, ')')) return isP(T[j + 1], ':');
      depth++;
    } else if (isOpener(t)) {
      if (depth === 0) return false;
      depth--;
    } else if (depth === 0) {
      const typeToken = isName(t) || (t.kind === 'keyword' && !TYPE_STOP.has(t.value)) ||
        (t.kind === 'punct' && ['|', '&', '<', '>', '>>', '>>>', '.', '?', ':', '[', ']'].includes(t.value)) ||
        t.kind === 'string' || t.kind === 'number';
      if (!typeToken) return false;
    }
  }
  return false;
}

/** Whether the bracket at m sits inside a parameter's type annotation (`(p: A & {...} = {})`): a `:` comes first. */
function inParamTypeAnnotation(T, m) {
  let depth = 0;
  for (let j = m - 1; j >= 0; j--) {
    const t = T[j];
    if (isCloser(t)) depth++;
    else if (isOpener(t)) {
      if (depth === 0) return false;
      depth--;
    } else if (depth === 0 && isP(t, ',')) return false;
    else if (depth === 0 && isP(t, ':')) return true;
  }
  return false;
}

/** `[...] = v` and `{...} = v` assignment patterns, where the `=` is not already consumed. */
function patternAssignment(cx, k) {
  const T = cx.T;
  const prev = T[k - 1];
  if (!isP(prev, ']') && !isP(prev, '}')) return;
  const m = matchingOpen(T, k - 1);
  const before = T[m - 1];
  if (before !== undefined) {
    // `if (c) [a] = b` and `while (c) [a] = b` start a statement; a call or an index does not.
    if (isP(before, ')')) {
      const head = T[matchingOpen(T, m - 1) - 1];
      if (!(head !== undefined && head.kind === 'keyword' && CONTROL_HEADS.has(head.value))) return;
    } else if (isP(before, '}')) {
      // a block ends a statement, so a pattern may follow it; an object literal or a type does not
      if (contextOf(cx, matchingOpen(T, m - 1)) !== 'block') return;
    } else if (isName(before) || isP(before, ']') || isKw(before, 'this') || isKw(before, 'super') ||
        isP(before, '!') || before.kind === 'string' || before.kind === 'number' || before.kind === 'template' ||
        before.kind === 'regex') {
      return; // member access, index, call or non-null assertion: not a pattern
    }
  }
  if (contextOf(cx, innermostOpen(T, m)) === 'param' && inParamTypeAnnotation(T, m)) return;
  if (isP(before, ':')) {
    // `x: {a: T} = v` is a typed class field or parameter, whose `=` is not a pattern; a case clause is one.
    const c = contextOf(cx, innermostOpen(T, m - 1));
    if (c === 'param' || c === 'ambiguous') return;
    if (c !== 'block' && c !== 'top') bailAt(T, m, 'a pattern after a colon this scanner does not classify');
  }
  const out = [];
  const end = parsePattern(cx, m, 'assign', out);
  if (end !== k) bailAt(T, m, 'an assignment target this scanner cannot classify');
  cx.consumed.add(k);
  const form = contextOf(cx, innermostOpen(T, m)) === 'param' ? 'parameter-default' : 'destructuring-assign';
  record(cx, out, form);
}

/** `name = v` (plain identifier target), and the other single-identifier forms. */
function simpleTarget(cx, k) {
  const T = cx.T;
  const t = T[k];
  const name = cx.name;
  if (isName(t) && t.value === name && isP(T[k + 1], ':') && !isMemberAccess(T[k - 1]) &&
      contextOf(cx, innermostOpen(T, k)) === 'param') {
    // `(name: Type = v)`: a typed parameter with a default. The type may hold `=` only inside `<...>`.
    const j = skipType(cx, k + 2);
    if (isP(T[j], '=')) {
      cx.consumed.add(j);
      push(cx, t, 'parameter-default');
    }
    return;
  }
  if (isP(t, '=') && !cx.consumed.has(k)) {
    const prev = T[k - 1];
    if (isP(prev, '!') && isName(T[k - 2]) && T[k - 2].value === name && !isMemberAccess(T[k - 3])) {
      push(cx, T[k - 2], 'assign'); // `name! = v`
      return;
    }
    if (isName(prev) && prev.value === name && !isMemberAccess(T[k - 2])) classifyEquals(cx, k);
    else if (isP(prev, ')')) parenthesisedTarget(cx, k);
    return;
  }
  if (t.kind === 'punct' && (COMPOUND.has(t.value) || LOGICAL.has(t.value))) {
    const prev = T[k - 1];
    if (isName(prev) && prev.value === name && !isMemberAccess(T[k - 2])) {
      push(cx, prev, COMPOUND.has(t.value) ? 'compound' : 'logical');
    }
    return;
  }
  if (isP(t, '++') || isP(t, '--')) update(cx, k);
}

/** `name = v` with the `=` at k: which context decides whether this is a write or a parameter default. */
function classifyEquals(cx, k) {
  const T = cx.T;
  const nameTok = T[k - 1];
  const pk = T[k - 2];
  if (isKw(pk, 'import')) bailAt(T, k - 1, 'an import alias is a declaration this scanner does not classify');
  if (isP(pk, '<')) return; // a type-parameter default: declares a type, writes nothing
  const ctx = contextOf(cx, innermostOpen(T, k - 1));
  if (ctx === 'param') {
    // `(x: name = 1)`: `name` is a type here, not a value, and the `=` belongs to parameter x.
    if (isP(pk, ':')) return;
    return push(cx, nameTok, 'parameter-default');
  }
  if (ctx === 'top' || ctx === 'block' || ctx === 'expr') {
    if (ctx === 'top' && isP(pk, ',')) bailAt(T, k - 1, 'a comma before an assignment with no enclosing bracket');
    return push(cx, nameTok, 'assign');
  }
  bailAt(T, k - 1, `an assignment inside a ${ctx} context this scanner does not classify`);
}

/** `(name) = v`, also through nested parentheses. */
function parenthesisedTarget(cx, k) {
  const T = cx.T;
  let open = matchingOpen(T, k - 1);
  let inner = [open + 1, k - 2];
  while (inner[1] - inner[0] >= 2 && isP(T[inner[0]], '(') && matchingClose(T, inner[0]) === inner[1]) {
    inner = [inner[0] + 1, inner[1] - 1];
  }
  if (inner[1] === inner[0] && isName(T[inner[0]]) && T[inner[0]].value === cx.name) {
    push(cx, T[inner[0]], 'assign');
    return;
  }
  for (let j = inner[0]; j <= inner[1]; j++) {
    if (isWord(T[j], cx.name)) bailAt(T, j, 'a parenthesised target this scanner does not classify');
  }
}

/** `name++`, `name--`, `++name`, `--name`. A postfix operator must sit on the same line as its operand. */
function update(cx, k) {
  const T = cx.T;
  const prev = T[k - 1];
  const postfix = prev !== undefined && endsOperand(prev) && !LINE_END.test(cx.text.slice(prev.end, T[k].start));
  if (postfix) {
    if (isName(prev) && prev.value === cx.name && !isMemberAccess(T[k - 2])) push(cx, prev, 'update');
    return;
  }
  const target = T[k + 1];
  const after = T[k + 2];
  if (isName(target) && target.value === cx.name && !isMemberAccess(after) && !isP(after, '[') && !isP(after, '(')) {
    push(cx, target, 'update');
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Self-test (runs only when this file is executed directly)
// ---------------------------------------------------------------------------------------------------------------

module.exports = { scan, writesTo, executableIndexOf, exitKeywordsIn, stripped };

/** Checks every table case (each one also as CRLF when it spans lines) and the real-file facts. */
function runSelfTest() {
  const fails = [];
  let cases = 0;
  const expect = (label, got, want) => {
    cases++;
    const g = JSON.stringify(got);
    const w = JSON.stringify(want);
    if (g !== w) fails.push(`${label}: got ${g}, want ${w}`);
  };
  const variants = (src) => (src.includes('\n') ? [src, src.replace(/\n/g, '\r\n')] : [src]);
  const formsOf = (src, name) => {
    const r = writesTo(src, name);
    if (!r.ok) return 'FAIL';
    for (const w of r.writes) if (src.slice(w.start, w.end) !== name) return 'BADSPAN';
    return r.writes.map((w) => w.form);
  };
  const tokenInvariant = (src) => {
    const r = scan(src);
    if (!r.ok) return 'FAIL';
    let prevEnd = 0;
    for (const t of r.tokens) {
      if (src.slice(t.start, t.end) !== t.value || t.start < prevEnd) return 'BADTOKEN';
      prevEnd = t.end;
    }
    return 'OK';
  };
  const idx = (text, sub) => text.indexOf(sub);

  // --- writesTo: [label, name, source, expected forms | 'FAIL'] -------------------------------------------------
  const W = [
    ['unspaced a=b', 'evidence', 'evidence=1;', ['assign']],
    ['spaced', 'evidence', 'evidence = 1;', ['assign']],
    ['block comment between target and =', 'evidence', 'evidence /* c */ = 1;', ['assign']],
    ['line comment between target and =', 'evidence', 'evidence // c\n = 1;', ['assign']],
    ['write inside // comment', 'evidence', '// evidence = 1\nx;', []],
    ['write inside /* */ comment', 'evidence', '/* evidence = 1 */ x;', []],
    ['write inside double-quoted string', 'evidence', 'const s = "evidence = 1";', []],
    ['write inside single-quoted string', 'evidence', "const s = 'evidence = 1';", []],
    ['write inside template text', 'evidence', 'const s = `evidence = 1`;', []],
    ['write inside template substitution', 'evidence', 'const s = `a ${ evidence = 1 } b`;', ['assign']],
    ['nested template substitution', 'evidence', 'const s = `a ${ `b ${ evidence = 2 }` } c`;', ['assign']],
    ['string in substitution, later substitution counted', 'evidence', 'const s = `x ${ "evidence = 1" } ${ evidence = 2 }`;', ['assign']],
    ['regex with = and / in a class', 'evidence', 'const r = /[=/]evidence = 1/;', []],
    ['regex class then a real write', 'evidence', 'const r = /[=/]/; evidence = 1;', ['assign']],
    ['division is not a regex', 'evidence', 'const x = o.afterMs / 1000; evidence = 1;', ['assign']],
    ['division chain', 'evidence', 'const y = a / b / c; evidence = 2;', ['assign']],
    ['regex after an opening paren', 'evidence', 'f(/\\/\\*\\*$/); evidence = 1;', ['assign']],
    ['== is not a write', 'evidence', 'if (evidence == 1) {}', []],
    ['=== is not a write', 'evidence', 'if (evidence === 1) {}', []],
    ['=> is not a write', 'evidence', 'const f = evidence => 1;', []],
    ['member write x.evidence', 'evidence', 'x.evidence = 1;', []],
    ['member write this.evidence', 'evidence', 'this.evidence = 1;', []],
    ['optional member read', 'evidence', 'x?.evidence;', []],
    ['object literal key', 'evidence', 'const o = { evidence: 1 };', []],
    ['object shorthand read', 'evidence', 'const o = { evidence };', []],
    ['typed declaration with initialiser', 'evidence', 'let evidence: ExecutionEvidence = make();', ['declaration']],
    ['typed declaration without initialiser', 'evidence', 'let evidence: ExecutionEvidence;', []],
    ['untyped declaration without initialiser', 'evidence', 'let evidence;', []],
    ['type with <> and typeof', 'evidence', 'let evidence: Some<Type<typeof f>> = x;', ['declaration']],
    ['type with braces and union', 'evidence', 'let evidence: { a: Array<number> } | null = null;', ['declaration']],
    ['type with an arrow', 'evidence', 'let evidence: (a: number) => void = () => {};', ['declaration']],
    ['>>= closing a type is an initialiser', 'evidence', 'let evidence: Record<string, Map<string, number>>= new Map();', ['declaration']],
    ['>= closing a type is an initialiser', 'evidence', 'let evidence: Map<string, number>= new Map();', ['declaration']],
    ['>= closing a type with no open arguments fails closed', 'evidence', 'let a: X>= evidence;', 'FAIL'],
    ['second declarator', 'evidence', 'const a = 1, evidence = 2;', ['declaration']],
    ['typed declarator without initialiser after an initialised one', 'evidence', 'let a: number = 1, evidence: X;', []],
    ['generic call then comma then declarator', 'evidence', 'const b = new Map<string, number>(), evidence = 2;', ['declaration']],
    ['less-than then comma then declarator', 'evidence', 'const b = x < y, evidence = 2;', ['declaration']],
    ['+= compound', 'evidence', 'evidence += 1;', ['compound']],
    ['-= compound', 'evidence', 'evidence -= 1;', ['compound']],
    ['**= compound', 'evidence', 'evidence **= 2;', ['compound']],
    ['>>>= compound', 'evidence', 'evidence >>>= 1;', ['compound']],
    ['??= logical', 'evidence', 'evidence ??= x;', ['logical']],
    ['&&= logical', 'evidence', 'evidence &&= x;', ['logical']],
    ['||= logical', 'evidence', 'evidence ||= x;', ['logical']],
    ['postfix ++', 'evidence', 'evidence++;', ['update']],
    ['postfix --', 'evidence', 'evidence--;', ['update']],
    ['prefix ++', 'evidence', '++evidence;', ['update']],
    ['prefix --', 'evidence', '--evidence;', ['update']],
    ['member ++ and prefix member', 'evidence', 'x.evidence++; ++x.evidence;', []],
    ['parenthesised target', 'evidence', '(evidence) = 1;', ['assign']],
    ['doubly parenthesised target', 'evidence', '((evidence)) = 1;', ['assign']],
    ['for-of plain', 'evidence', 'for (evidence of xs) {}', ['for-in-of']],
    ['for-in plain', 'evidence', 'for (evidence in o) {}', ['for-in-of']],
    ['for-of const', 'evidence', 'for (const evidence of xs) {}', ['for-binding']],
    ['for-in let', 'evidence', 'for (let evidence in o) {}', ['for-binding']],
    ['classic for body write', 'evidence', 'for (let i = 0; i < n; i++) { evidence = i; }', ['assign']],
    ['array target', 'evidence', '[evidence] = arr;', ['destructuring-assign']],
    ['array target with default', 'evidence', '[a, evidence = 1] = arr;', ['destructuring-assign']],
    ['object shorthand target', 'evidence', '({ evidence } = obj);', ['destructuring-assign']],
    ['object key-to-target', 'evidence', '({ k: evidence } = obj);', ['destructuring-assign']],
    ['object name is key, target other', 'evidence', '({ evidence: other } = obj);', []],
    ['nested target in arrays and objects', 'evidence', '({ k: { deep: [evidence] } } = obj);', ['destructuring-assign']],
    ['nested name is key, target other', 'evidence', '({ k: { evidence: other } } = obj);', []],
    ['rest target', 'evidence', '[...evidence] = arr;', ['destructuring-assign']],
    ['const object shorthand', 'evidence', 'const { evidence } = obj;', ['destructuring-declaration']],
    ['const object key-to-target', 'evidence', 'const { k: evidence } = obj;', ['destructuring-declaration']],
    ['const object name is key, target other', 'evidence', 'const { evidence: other } = obj;', []],
    ['const array target', 'evidence', 'const [evidence] = arr;', ['destructuring-declaration']],
    ['const name is key with nested pattern', 'evidence', 'const { evidence: { deep } } = o;', []],
    ['member target in a pattern', 'evidence', '[x.evidence] = arr;', []],
    ['base object of a member target in a pattern', 'evidence', '[evidence.y] = arr;', []],
    ['arrow parameter default', 'evidence', 'const f = (evidence = 1) => evidence;', ['parameter-default']],
    ['function parameter default', 'evidence', 'function f(evidence = 1) {}', ['parameter-default']],
    ['method parameter default', 'evidence', 'class A { m(evidence = 1) {} }', ['parameter-default']],
    ['pattern parameter default, name is a later parameter', 'evidence', 'function f({ a } = {}, evidence = 1) {}', ['parameter-default']],
    ['arrow parameter without default', 'evidence', 'const x = (evidence) => evidence;', []],
    ['class field fails closed', 'evidence', 'class A { evidence = 1; }', 'FAIL'],
    ['ternary alternative is an assignment', 'evidence', 'c ? x : evidence = 1;', ['assign']],
    ['type-parameter default', 'evidence', 'function f<evidence = string>() {}', []],
    ['name as a type annotation', 'evidence', 'let x: evidence = 1;', []],
    ['read in a default', 'evidence', 'const f = (a = evidence) => a;', []],
    ['read only', 'evidence', 'foo(evidence);', []],
    ['chained assignment', 'evidence', 'a = evidence = 1;', ['assign']],
    ['unicode escape in identifier fails closed', 'evidence', '\\u0065vidence = 1;', 'FAIL'],
    ['unicode escape in identifier tail fails closed', 'evidence', 'ev\\u0069dence = 1;', 'FAIL'],
    ['no nested block comments in JS', 'evidence', '/* a /* b */ evidence = 1;', ['assign']],
    ['write before a trailing comment that repeats it', 'evidence', 'evidence = 1; // evidence = 2', ['assign']],
    ['ASI between declarations', 'evidence', 'let a = 1\nlet evidence = 2', ['declaration']],
    ['arrow block body', 'evidence', 'const f = () => { evidence = 1 }', ['assign']],
    ['if block', 'evidence', 'if (x) { evidence = 1 }', ['assign']],
    ['if condition', 'evidence', 'if (evidence = read()) {}', ['assign']],
    ['while double parenthesis', 'evidence', 'while ((evidence = next()) !== null) {}', ['assign']],
    ['call argument', 'evidence', 'foo(evidence = 1)', ['assign']],
    ['object value assignment fails closed', 'evidence', 'const o = { k: evidence = 1 };', 'FAIL'],
    ['array literal assignment fails closed', 'evidence', 'const a = [evidence = 1];', 'FAIL'],
    ['async arrow block', 'evidence', 'const f = async () => { evidence = 1; };', ['assign']],
    ['prefix after a line break', 'evidence', 'a\n++evidence', ['update']],
    ['postfix on the next line is a prefix of the next statement', 'evidence', 'evidence\n++b', []],
    ['index target on the next line is a member write', 'evidence', 'y\n[evidence] = z', []],
    ['read in a pattern default', 'evidence', 'const { a = evidence } = b;', []],
    ['const array with default', 'evidence', 'const [a, evidence = 1] = b;', ['destructuring-declaration']],
    ['const object with default', 'evidence', 'const { evidence = 1 } = b;', ['destructuring-declaration']],
    ['comment inside a pattern', 'evidence', 'const { /* c */ evidence } = b;', ['destructuring-declaration']],
    ['assignment pattern element with default', 'evidence', '[evidence = 1] = arr;', ['destructuring-assign']],
    ['object assignment pattern with default', 'evidence', '({ evidence = 1 } = obj);', ['destructuring-assign']],
    ['for-of array assignment pattern', 'evidence', 'for ([evidence] of xs) {}', ['destructuring-assign']],
    ['for-of const array', 'evidence', 'for (const [a, evidence] of xs) {}', ['for-binding']],
    ['for-of const object key', 'evidence', 'for (const { k: evidence } of xs) {}', ['for-binding']],
    ['export const', 'evidence', 'export const evidence = 1;', ['declaration']],
    ['var', 'evidence', 'var evidence = 1;', ['declaration']],
    ['read in a later declarator', 'evidence', 'let evidence = 1, other = evidence;', ['declaration']],
    ['async function parameter default', 'evidence', 'async function f(evidence = 1) {}', ['parameter-default']],
    ['generator parameter default', 'evidence', 'function* g(evidence = 1) {}', ['parameter-default']],
    ['object method parameter default', 'evidence', 'const o = { m(evidence = 1) { return 1; } };', ['parameter-default']],
    ['typed parameter default', 'evidence', 'const g = (x: number, evidence: T = 1): void => {};', ['parameter-default']],
    ['typed parameter without default', 'evidence', 'const g = (x: number, evidence: T): void => {};', []],
    ['function parameter with a return type', 'evidence', 'function f(evidence: T = 1): R {}', ['parameter-default']],
    ['method parameter with a return type fails closed', 'evidence', 'class A { m(evidence = 1): void {} }', 'FAIL'],
    ['ternary branch assignment', 'evidence', 'x = c ? (evidence = 1) : y;', ['assign']],
    ['ternary branch with an arrow fails closed', 'evidence', 'x = c ? (evidence = 1) : (y) => z;', 'FAIL'],
    ['as const is not a declaration', 'evidence', 'const k = ({ kind: "none" } as const); evidence = 1;', ['assign']],
    ['typed function parameter default', 'evidence', 'function f(evidence: Map<string, number> = new Map()) {}', ['parameter-default']],
    ['shorthand read in an object pattern default', 'evidence', 'function f({ a = evidence } = {}) {}', []],
    ['assignment inside a switch case', 'evidence', "switch (x) { case 1: evidence = 2; break; }", ['assign']],
    ['assignment to a name that also appears as a type', 'evidence', 'let p: evidence = 1; evidence = 2;', ['assign']],
    ['name inside a template of a type-only position', 'evidence', 'const s = `${typeof evidence}`;', []],
    ['compound inside a template substitution', 'evidence', 'const s = `${ evidence += 1 }`;', ['compound']],
    ['unterminated string fails closed', 'evidence', 'const s = "abc', 'FAIL'],
    ['newline in a string fails closed', 'evidence', "const s = 'a\nb';", 'FAIL'],
    ['unterminated template fails closed', 'evidence', 'const s = `abc', 'FAIL'],
    ['unterminated substitution fails closed', 'evidence', 'const s = `a ${ b', 'FAIL'],
    ['unterminated block comment fails closed', 'evidence', '/* x', 'FAIL'],
    ['unterminated regex fails closed', 'evidence', 'const r = /abc', 'FAIL'],
    ['stray character fails closed', 'evidence', 'evidence § 1', 'FAIL'],
    ['digit followed by a letter fails closed', 'evidence', 'const n = 1px; evidence = 2;', 'FAIL'],
    ['slash after a closing brace fails closed', 'evidence', 'function f() {}\n/ 2; evidence = 1;', 'FAIL'],
    ['backslash outside a string fails closed', 'evidence', 'a \\ b; evidence = 1;', 'FAIL'],
    ['generic arrow in an initialiser keeps its declarator', 'evidence', 'const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T; evidence = 1;', ['assign']],
    ['block after a return type', 'evidence', 'function f(x: number): string | null { evidence = 1; return null; }', ['assign']],
    ['class body after a function with a return type fails closed', 'evidence', 'function g(): T { return 1; } class A { evidence = 1; }', 'FAIL'],
    ['non-null assertion before a slash divides', 'evidence', 'const n = TARGETS[id]! / 10; evidence = 1;', ['assign']],
    ['non-null assertion before an index', 'evidence', "(e as any)['x']!['y'] = 1; evidence = 2;", ['assign']],
    ['non-null assignment target', 'evidence', 'evidence! = 1;', ['assign']],
    ['cast in parentheses as a target fails closed', 'evidence', '(evidence as any) = 1;', 'FAIL'],
    ['typed class field with an object array type', 'evidence', 'class A { items: { a: number }[] = []; }\nevidence = 1;', ['assign']],
    ['parameter type with an optional key of the name', 'evidence', 'function f(p: A & { evidence?: number } = {}) {}', []],
    ['destructuring declaration with a type annotation', 'a', 'const { a = 1 }: { a: number } = obj;', ['destructuring-declaration']],
    ['arrow argument then assignment argument', 'evidence', 'foo(<T,>(v: T) => v, evidence = 1);', ['assign']],
    ['as const then assignment', 'evidence', 'x = y as const; evidence = 1;', ['assign']],
    ['labelled block', 'evidence', 'work: { evidence = 1; }', ['assign']],
    ['pattern statement after an if head', 'evidence', 'if (ok) [evidence] = list;', ['destructuring-assign']],
    ['pattern statement after a block', 'evidence', 'if (c) { x() } [evidence] = list;', ['destructuring-assign']],
    ['pattern statement after else', 'evidence', 'if (c) x(); else [evidence] = list;', ['destructuring-assign']],
    ['index on an object literal is a read', 'evidence', 'x = {}[evidence] = 1;', []],
    ['name that is not an identifier', 'a b', 'a b = 1;', 'FAIL'],
  ];
  for (const [label, name, src, want] of W) {
    for (const v of variants(src)) {
      const tag = v.includes('\r\n') ? ' [CRLF]' : '';
      expect(`writesTo ${label}${tag}`, formsOf(v, name), want);
    }
  }

  // --- scan: token shapes, the token invariant, and fail-closed inputs -----------------------------------------
  const kindsOf = (src) => {
    const r = scan(src);
    return r.ok ? r.tokens.map((t) => t.kind) : 'FAIL';
  };
  const S = [
    ['template chunks and substitution', 'a = `x${b}y`', ['identifier', 'punct', 'template', 'identifier', 'template']],
    ['regex with a slash in a class', '/[=/]/', ['regex']],
    ['division after a number', 'a = 1 / 2 / 3', ['identifier', 'punct', 'number', 'punct', 'number', 'punct', 'number']],
    ['regex after =', 'x = /\\/\\*\\*$/.test(s)', ['identifier', 'punct', 'regex', 'punct', 'identifier', 'punct', 'identifier', 'punct']],
    ['private name is one identifier', '#x', ['identifier']],
    ['escaped backtick in a template', 'a = `x\\`b`', ['identifier', 'punct', 'template']],
    ['?. before a digit is ? then .5', 'a?.5:1', ['identifier', 'punct', 'number', 'punct', 'number']],
    ['spread token', '...rest', ['punct', 'identifier']],
    ['regex after return', 'return /x/', ['keyword', 'regex']],
    ['division after a parenthesis', 'a = (b) / c', ['identifier', 'punct', 'punct', 'identifier', 'punct', 'punct', 'identifier']],
    ['regex after an if head', 'if (a) /x/.test(b)', ['keyword', 'punct', 'identifier', 'punct', 'regex', 'punct', 'identifier', 'punct', 'identifier', 'punct']],
    ['hex bigint', '0x1Fn', ['number']],
    ['BOM is whitespace', '\ufeffa', ['identifier']],
  ];
  for (const [label, src, want] of S) expect(`scan ${label}`, kindsOf(src), want);
  for (const src of ['const s = "abc', '`abc', '`a ${ b', '/* x', 'const r = /abc', '\\u0061 = 1', 'a § b', '1px',
    '{}\n/ 2', "'a\nb'", 'a \\ b']) {
    expect(`scan fails closed: ${JSON.stringify(src)}`, kindsOf(src), 'FAIL');
  }
  for (const [label, src] of [['template', 'a = `x${b}y` + `${c}`'], ['regex', '/[=/]/g'], ['comment', '/* a */ // b\n'], ['mixed', 'x = `${ "a" + /b/ }` // c']]) {
    expect(`scan token invariant ${label}`, tokenInvariant(src), 'OK');
  }

  // --- executableIndexOf: [label, text, snippet, expected offsets] --------------------------------------------
  const t1 = 'evidence = 1; // evidence = 2\nconst s = "evidence = 3";';
  const t2 = 'x = `evidence = 1 ${ evidence = 2 }`;';
  const t3 = 'a = 1;\na = 1;';
  const E = [
    ['code occurrence', t1, 'evidence = 1', [0]],
    ['comment occurrence', t1, 'evidence = 2', []],
    ['string occurrence', t1, 'evidence = 3', []],
    ['exact a=b', 'a=b;', 'a=b', [0]],
    ['starts mid-token', 'xa=b;', 'a=b', []],
    ['whitespace is not normalised', 'a = 1', 'a=1', []],
    ['spans a comment', 'a /* x */ = 1;', 'a /* x */ = 1', []],
    ['substitution is code', t2, 'evidence = 2', [idx(t2, 'evidence = 2')]],
    ['template text is not code', t2, 'evidence = 1', []],
    ['a template chunk is not code', 'x = `x`;', '`x`', []],
    ['two code occurrences', t3, 'a = 1', [0, 7]],
  ];
  for (const [label, text, snippet, want] of E) {
    for (const v of variants(text)) {
      const r = executableIndexOf(v, snippet);
      expect(`executableIndexOf ${label}${v.includes('\r\n') ? ' [CRLF]' : ''}`, r.ok ? r.offsets : 'FAIL', want.map((o) => (v === text ? o : o + (text.slice(0, o).match(/\n/g) || []).length)));
    }
  }

  // --- exitKeywordsIn ---------------------------------------------------------------------------------------
  const X = [
    ['all four', 'return x; break; continue outer; throw e;', ['return', 'break', 'continue', 'throw']],
    ['member and key excluded', 'o.return(1); const q = { return: 1 }; throw e;', ['throw']],
    ['method named return excluded', 'class A { return() {} }', []],
    ['without a value', 'if (a) return;', ['return']],
    ['in a string or comment', '"return"; // break\n', []],
    ['break at the end', 'x = y ? z : w; break;', ['break']],
  ];
  for (const [label, text, want] of X) {
    const r = exitKeywordsIn(text, 0, text.length);
    expect(`exitKeywordsIn ${label}`, r.ok ? r.exits.map((e) => e.keyword) : 'FAIL', want);
  }
  const xr = exitKeywordsIn('return a; throw b;', 0, 9);
  expect('exitKeywordsIn honours the range', xr.ok ? xr.exits.map((e) => e.keyword) : 'FAIL', ['return']);

  // --- stripped: same length, same newlines, comments only ----------------------------------------------------
  const st1 = 'a // x\nb /* y */c';
  const st2 = 'const r = /\\/\\//; // c';
  const st3 = 'x = `/* not */`; /* yes */';
  const st4 = 'a // x\r\nb';
  const STR = [
    ['line and block comments', st1, 'a' + ' '.repeat(5) + '\nb' + ' '.repeat(8) + 'c'],
    ['string kept', 'const s = "// no";', 'const s = "// no";'],
    ['regex kept', st2, st2.slice(0, st2.indexOf('// c')) + '    '],
    ['template text kept', st3, st3.slice(0, st3.indexOf('/* yes')) + ' '.repeat('/* yes */'.length)],
    ['CRLF newlines kept', st4, 'a' + ' '.repeat(5) + '\r\nb'],
  ];
  for (const [label, text, want] of STR) expect(`stripped ${label}`, stripped(text).text, want);
  expect('stripped fails closed on an unterminated string', stripped('const s = "abc').ok, false);

  // --- real files --------------------------------------------------------------------------------------------
  const root = require('path').resolve(__dirname, '..', '..', '..');
  const fs = require('fs');
  const REAL = [
    'projectos/agent/src/loop/runner.ts',
    'projectos/agent/src/loop/independentReview.ts',
    'projectos/agent/src/loop/reviewRoles.ts',
    'projectos/agent/src/loop/adapters/codexCli.ts',
    'projectos/agent/src/commands/run.ts',
  ];
  const lineOf = (text, off) => text.slice(0, off).split('\n').length;
  const realText = {};
  for (const rel of REAL) {
    const file = require('path').join(root, ...rel.split('/'));
    const text = fs.readFileSync(file, 'utf8');
    realText[rel] = text;
    expect(`real file scans: ${rel}`, scan(text).ok, true);
    const s = stripped(text);
    expect(`real file stripped keeps length: ${rel}`, s.ok && s.text.length === text.length, true);
    const newlines = (t) => [...t.matchAll(/\n/g)].map((m) => m.index);
    expect(`real file stripped keeps newlines: ${rel}`, s.ok && JSON.stringify(newlines(s.text)) === JSON.stringify(newlines(text)), true);
  }
  const runner = realText['projectos/agent/src/loop/runner.ts'];
  const lines = (name) => {
    const r = writesTo(runner, name);
    return r.ok ? r.writes.map((w) => `${lineOf(runner, w.start)}:${w.form}`) : 'FAIL';
  };
  expect('runner.ts precheckCandidate writes', lines('precheckCandidate'), ['2247:assign', '2526:assign']);
  expect('runner.ts checkedCandidate writes', lines('checkedCandidate'), ['2248:assign', '2536:assign']);
  expect('runner.ts evidence writes', lines('evidence'), ['2249:assign', '2585:assign']);
  expect('runner.ts checks writes', lines('checks'), ['2245:assign', '2529:assign']);
  expect('runner.ts correctionGrants writes', lines('correctionGrants'), ['1041:declaration', '2097:assign', '2307:assign', '2877:assign']);
  expect('runner.ts writeGrantSpent writes', lines('writeGrantSpent'), ['2228:declaration', '2287:assign']);
  expect('runner.ts approvedGrantOnRetry writes', lines('approvedGrantOnRetry'), ['2230:declaration', '2288:assign', '3043:assign']);

  return { cases, fails };
}

if (require.main === module) {
  const { cases, fails } = runSelfTest();
  if (fails.length) {
    for (const f of fails) console.log(`FAIL: ${f}`);
    console.log(`source-scan: FAIL (${fails.length} of ${cases} cases)`);
    process.exitCode = 1;
  } else {
    console.log(`source-scan: PASS (${cases} cases)`);
  }
}
