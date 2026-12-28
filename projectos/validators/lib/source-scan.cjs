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
 * FAILS CLOSED ON: a slash after a closing brace (division or regex is not decidable from tokens); a cast or type
 * assertion around the target of a write that names the target; an assignment inside an object or array literal
 * (`{ k: x = v }`, `[x = v]` outside a pattern target); class, interface or enum property initialisers that look like
 * a write; a type-parameter default that is not in a closed generic list; a name followed by a typed default in a
 * body whose kind cannot be told apart; unicode escapes and characters that are not TypeScript source. A safety net in
 * writesTo fails closed on any occurrence of the name that looks write-like and was neither recorded nor positively
 * classified as a non-write.
 *
 * WHAT IS PROMISED (contract 7, residual C7-R1, agreed after two failed review cycles). This is a token scanner, not a
 * parser, and it is not complete for TypeScript. The promise is one-sided: it must not MISS a write to a pinned
 * identifier or an exit keyword in a pinned gap. An answer in the other direction turns a validator red on a harmless
 * edit, and a person looks; that is accepted: a write or exit reported where there is none (a phantom), a fail-closed
 * answer, or an internal error (always turned into { ok: false, why: 'internal error: ...' }). Under doubt the scanner
 * reports or fails closed; it does not stay silent. Known phantoms, left as they are: a second defaulted type parameter
 * in a nested generic function (`function f<T = string, x = number>()`) is reported as a write to x; so is a typed
 * method parameter whose parenthesised type names the target (`class A { m(p: (x) = v) {} }`).
 *
 * NOT SEEN THROUGH: aliases, helper functions, Object.assign, eval, dynamic property writes.
 *
 * Checked against the TypeScript compiler's own parse (a differential oracle kept outside the repository): token,
 * comment, write and exit answers agree on every TypeScript file of the repository and on generated programs.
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
/** The one constructor of a classification context, so no entry point can leave a field out (contract 7, D2). */
function newContext(text, lexed, name) {
  return { text, T: lexed.tokens, name, writes: [], consumed: new Set(), ctrl: lexed.ctrlClose, known: new Set() };
}
function guard(fn) {
  try {
    return fn();
  } catch (e) {
    if (e instanceof Fail) return { ok: false, why: e.why, at: e.at };
    // Contract 7, D2: an internal error is never anything but a fail-closed answer (a caller reports it; it is not a kill).
    return { ok: false, why: `internal error: ${e && e.message ? e.message : String(e)}`, at: 0 };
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
      // `x!` is a TypeScript non-null assertion (a binary `!` does not exist), so the slash after it divides. The
      // `!` after the `)` of a control head (`if (c) !/re/.test(s)`) is a prefix operator, so a regex follows it.
      if (t.value === '!') {
        const p = k > 0 ? tokens[k - 1] : undefined;
        return !(p !== undefined && endsOperand(p) && !(isP(p, ')') && ctrlClose.has(k - 1)));
      }
      return true;
    case 'keyword':
      return !VALUE_KEYWORDS.has(t.value);
    case 'identifier':
      // `of` inside a for head (`for (const m of /re/.exec(s))`) is the keyword; elsewhere it is a name
      if (t.forOf) return true;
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
function lexRaw(text) {
  const n = text.length;
  const tokens = [];
  const comments = [];
  const ctrlClose = new Set();
  const parens = [];
  const substitutions = []; // one counter per open `${`: unmatched `{` inside it
  let i = 0;
  // S0-3: a hashbang line (`#!`) is accepted at offset 0 only. It is read as a comment, so stripped() blanks it and
  // keeps its length. A `#!` anywhere else is still not TypeScript source.
  if (text.startsWith('#!')) {
    let e = 2;
    while (e < n && !LINE_END.test(text[e])) e++;
    comments.push({ start: 0, end: e });
    i = e;
  }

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
      if (!hashed && word === 'of' && parens.length && parens[parens.length - 1].forHead) {
        tokens[tokens.length - 1].forOf = true;
      }
      continue;
    }
    let p = PUNCTUATORS.find((cand) => text.startsWith(cand, i));
    if (p === '?.' && /[0-9]/.test(text[i + 2] || '')) p = '?';
    if (p === undefined) bail('a character that is not TypeScript source here', i);
    if (p === '{' && substitutions.length) substitutions[substitutions.length - 1]++;
    if (p === '}' && substitutions.length) substitutions[substitutions.length - 1]--;
    if (p === '(') {
      // `(` after if/while/for/with, or after `for await`, opens a head whose closing `)` ends a statement head
      const last = tokens[tokens.length - 1];
      const before = tokens[tokens.length - 2];
      const forHead = (last !== undefined && last.kind === 'keyword' && last.value === 'for') ||
        (last !== undefined && last.kind === 'identifier' && last.value === 'await' &&
          before !== undefined && before.kind === 'keyword' && before.value === 'for');
      const ctrl = forHead || (last !== undefined && last.kind === 'keyword' && CONTROL_HEADS.has(last.value));
      parens.push({ ctrl, forHead });
    }
    if (p === ')') {
      const top = parens.pop();
      if (top && top.ctrl) ctrlClose.add(tokens.length);
    }
    emit('punct', i, i + p.length);
  }
  if (substitutions.length) bail('unterminated template substitution', n);
  return { tokens, comments, ctrlClose };
}

// The lex of the most recent texts, so the validators' repeated calls on one large source lex it once. A failed lex
// throws and is not cached. The result is read-only to every caller.
const LEX_CACHE = new Map();
const LEX_CACHE_MAX = 8;
function lex(text) {
  let hit = LEX_CACHE.get(text);
  if (hit === undefined) {
    hit = lexRaw(text);
    if (LEX_CACHE.size >= LEX_CACHE_MAX) LEX_CACHE.delete(LEX_CACHE.keys().next().value);
    LEX_CACHE.set(text, hit);
  }
  return hit;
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
    const lexed = lex(text);
    const T = lexed.tokens;
    const cx = newContext(text, lexed, '');
    const exits = [];
    T.forEach((t, k) => {
      if (t.kind !== 'keyword' || !EXIT_WORDS.has(t.value) || t.start < start || t.end > end) return;
      if (isMemberAccess(T[k - 1])) return; // x.return
      if (isP(T[k + 1], ':')) return; // { return: 1 }
      if (isP(T[k + 1], '(')) {
        const q = matchingClose(T, k + 1);
        // a method named return(...) { ... } inside a class or object body; in a statement block it is an exit
        // Contract 7, D3: under doubt the keyword is REPORTED. It is skipped only in an object literal or in a class,
        // interface or enum body; a body of unknown kind reports the exit.
        const open = innermostOpen(T, k);
        const bodyCtx = contextOf(cx, open);
        const memberBody = bodyCtx === 'object' || (isP(T[open], '{') && declarationBody(cx, open) !== null);
        if (isP(T[q + 1], '{') && memberBody) return;
        // a method signature with a return type (`return(): void`) in a type literal or member body, never in a statement block
        if (isP(T[q + 1], ':') && bodyCtx !== 'block' && bodyCtx !== 'top') return;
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
    const lexed = lex(text);
    const T = lexed.tokens;
    // known: token indices positively classified as not writes (type positions, type aliases, type parameters)
    const cx = newContext(text, lexed, name);
    for (let k = 0; k < T.length; k++) {
      if (!(isKw(T[k], 'const') || isKw(T[k], 'let') || isKw(T[k], 'var'))) continue;
      // `x as const`, `y satisfies const`-style assertions and `<const T>` type parameters declare nothing.
      if (isWord(T[k - 1], 'as') || isWord(T[k - 1], 'satisfies') || isP(T[k - 1], '<')) continue;
      if (isKw(T[k + 1], 'enum')) continue; // const enum
      declaration(cx, k);
    }
    // `type Name = ...` declares a type: its name is not a value
    for (let k = 0; k + 1 < T.length; k++) if (isWord(T[k], 'type') && isName(T[k + 1])) cx.known.add(k + 1);
    forHeads(cx);
    // Outermost patterns first: an outer pattern's own `=` comes after its inner patterns, so reverse order consumes
    // each inner default exactly once.
    for (let k = T.length - 1; k >= 0; k--) {
      if (isP(T[k], '=') && !cx.consumed.has(k)) patternAssignment(cx, k);
    }
    for (let k = 0; k < T.length; k++) simpleTarget(cx, k);
    unclassifiedWriteCheck(cx);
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

// Type operators that take a type after them, and `extends` that continues a conditional type on the next line.
const TYPE_OPERATORS = new Set(['readonly', 'keyof', 'unique', 'infer', 'asserts', 'typeof', 'new', 'abstract', 'extends']);
/** A line break inside a type does not end it when the previous token is a type operator or the next is `extends`. */
function typeContinues(prev, cur) {
  if (prev !== undefined && (prev.kind === 'identifier' || prev.kind === 'keyword') && TYPE_OPERATORS.has(prev.value)) return true;
  return isKw(cur, 'extends');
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

/** skipType that answers -1 instead of failing closed: for a guess about the shape of a paren group. */
function softSkipType(cx, j, stopAtArrow = false) {
  try {
    return skipType(cx, j, stopAtArrow);
  } catch (e) {
    if (e instanceof Fail) return -1;
    throw e;
  }
}

/** Index just past a type annotation that starts at j: at `=` (initialiser), `,` / `;` or a statement break. */
function skipType(cx, j, stopAtArrow = false) {
  const T = cx.T;
  let depth = 0;
  let angle = 0;
  while (j < T.length) {
    const t = T[j];
    if (depth === 0 && angle === 0 && asiBefore(cx, j) && !typeContinues(T[j - 1], t)) return j;
    if (stopAtArrow && depth === 0 && angle === 0 && isP(t, '=>')) return j;
    if (isName(t)) cx.known.add(j); // a name inside a type is not a value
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
      const arrowAt = softSkipType(cx, q + 2, true);
      if (arrowAt >= 0 && isP(T[arrowAt], '=>')) return isP(prev, '?') ? 'ambiguous' : 'param';
      return 'expr';
    }
    if (isP(prev, '>')) return 'ambiguous'; // f<T>(...) and similar
    return 'expr';
  }
  // '{'
  if (prev === undefined) return 'block';
  if (isName(prev) || (prev.kind === 'keyword' && !TYPE_STOP.has(prev.value)) || isP(prev, ']') || isP(prev, '>') ||
      isP(prev, '|') || isP(prev, '&') || prev.kind === 'string' || prev.kind === 'number') {
    if (returnTypeBody(cx, o)) return 'block';
  }
  if (isKw(prev, 'else') || isKw(prev, 'do') || isKw(prev, 'try') || isKw(prev, 'finally') || isKw(prev, 'catch')) return 'block';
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
      // a `)` followed by `=>` closes a parameter list of a function type inside the return type
      if (depth === 0 && isP(t, ')') && !isP(T[j + 1], '=>')) return isP(T[j + 1], ':');
      depth++;
    } else if (isOpener(t)) {
      if (depth === 0) return false;
      depth--;
    } else if (depth === 0) {
      const typeToken = (isName(t) && !TYPE_STOP.has(t.value)) || (t.kind === 'keyword' && !TYPE_STOP.has(t.value)) ||
        (t.kind === 'punct' && ['|', '&', '<', '>', '>>', '>>>', '.', '?', ':', '[', ']', '=>'].includes(t.value)) ||
        t.kind === 'string' || t.kind === 'number';
      if (!typeToken) return false;
    }
  }
  return false;
}

/**
 * Whether the name token at idx sits in a parameter's type annotation, possibly inside a parenthesised group of the
 * type (`(x: (name) = v)`): walking back to the parameter list's own `(`, a `:` comes before any `,`.
 */
function inParamAnnotationOf(cx, idx) {
  const T = cx.T;
  let o = innermostOpen(T, idx);
  while (o >= 0 && isP(T[o], '(') && contextOf(cx, o) !== 'param') o = innermostOpen(T, o);
  if (o < 0 || !isP(T[o], '(') || contextOf(cx, o) !== 'param') return false;
  let depth = 0;
  for (let j = idx - 1; j > o; j--) {
    const t = T[j];
    if (isCloser(t)) depth++;
    else if (isOpener(t)) {
      if (depth > 0) depth--; // otherwise we leave a parenthesised group of the annotation
    } else if (depth === 0 && isP(t, ',')) return false;
    else if (depth === 0 && isP(t, ':')) return true;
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
      // a block, or a class, interface or enum body of a statement, ends a statement, so a pattern may follow it. An
      // object literal or a class expression continues as a member access (`{}[x] = v`). Other forms fail closed when
      // the pattern names the target.
      const open = matchingOpen(T, m - 1);
      const decl = declarationBody(cx, open);
      const ctx = decl === 'decl' ? 'block' : decl === 'expr' ? 'object' : contextOf(cx, open);
      if (ctx === 'ambiguous') {
        for (let j = m; j < k; j++) {
          if (isWord(T[j], cx.name)) bailAt(T, m, 'a pattern after a body this scanner cannot classify');
        }
        return;
      }
      if (ctx !== 'block') return;
    } else if (isName(before) || isP(before, ']') || isKw(before, 'this') || isKw(before, 'super') ||
        isP(before, '!') || before.kind === 'string' || before.kind === 'number' ||
        (before.kind === 'template' && !before.value.endsWith('${')) || before.kind === 'regex') {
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

const isAssignOp = (t) => isP(t, '=') || (t !== undefined && t.kind === 'punct' && (COMPOUND.has(t.value) || LOGICAL.has(t.value)));

/**
 * The identifier token that is the whole left-hand side of an assignment or update operator whose operator token is at
 * k (after non-null `!` and parentheses), or -1 when the target is a member, index, call or pattern. A parenthesised
 * group that names the target through a cast (`(x as T) = v`, `(<T>x) = v`) fails closed.
 */
function leftTarget(cx, k) {
  const T = cx.T;
  let e = k - 1;
  while (e >= 0 && isP(T[e], '!')) e--;
  if (e < 0) return -1;
  if (isName(T[e])) return isMemberAccess(T[e - 1]) ? -1 : e;
  if (!isP(T[e], ')')) return -1;
  const o = matchingOpen(T, e);
  let a = o + 1;
  let b = e - 1;
  for (;;) {
    while (b >= a && isP(T[b], '!')) b--;
    if (b > a && isP(T[a], '(') && matchingClose(T, a) === b) {
      a++;
      b--;
      continue;
    }
    break;
  }
  if (a === b && isName(T[a])) {
    if (callLike(cx, o)) return -1;
    return a;
  }
  let mentions = false;
  let cast = isP(T[a], '<');
  for (let j = a; j <= b; j++) {
    if (isWord(T[j], cx.name)) mentions = true;
    if (isWord(T[j], 'as') || isWord(T[j], 'satisfies')) cast = true;
  }
  if (mentions && cast) bailAt(T, a, 'a type assertion around an assignment target this scanner does not classify');
  return -1;
}

/** A `(` at o that follows a name, `)` (not a control head), `]`, `>` or a template: a call, not a grouping. */
function callLike(cx, o) {
  const T = cx.T;
  const prev = T[o - 1];
  if (prev === undefined) return false;
  if (isName(prev) || isP(prev, ']') || isP(prev, '>') || prev.kind === 'template' && !prev.value.endsWith('${')) return true;
  return isP(prev, ')') && !cx.ctrl.has(o - 1);
}

/** Whether the token at k (a `name` occurrence) is followed or preceded by a write-like form. Used by the safety net. */
function writeLike(cx, k) {
  const T = cx.T;
  const text = cx.text;
  // a name followed by a colon, a question mark, a member, an index, a call or an arrow is not a write target
  const nx = T[k + 1];
  if (isP(nx, ':') || isP(nx, '?') || isP(nx, '.') || isP(nx, '?.') || isP(nx, '[') || isP(nx, '(') || isP(nx, '=>')) {
    return false;
  }
  let j = k + 1;
  let closesHead = false;
  while (isP(T[j], ')') || isP(T[j], '!')) {
    if (isP(T[j], ')') && cx.ctrl.has(j)) closesHead = true;
    j++;
  }
  // `if (name) ++x`: the name is a condition, and the `++` begins the statement under the head
  if (closesHead) return false;
  if (isAssignOp(T[j])) return true;
  // a postfix operator must be on the operand's line (a line break ends the statement before it)
  if ((isP(T[j], '++') || isP(T[j], '--')) && !LINE_END.test(text.slice(T[k].end, T[j].start))) return true;
  let p = k - 1;
  while (isP(T[p], '(')) p--;
  if ((isP(T[p], '++') || isP(T[p], '--')) && !LINE_END.test(text.slice(T[p].end, T[k].start))) return true;
  // an element or key of a pattern: `[name] = v`, `{ k: name } = v`, `[a, name] = v`; a default value is a read
  const prev = T[k - 1];
  // a computed key (`{ [name]: target } = v`) is read, whatever encloses it
  const open = innermostOpen(T, k);
  if (isP(T[open], '[') && isP(T[matchingClose(T, open) + 1], ':')) return false;
  if (isP(prev, '[') || isP(prev, '{') || isP(prev, ',') || isP(prev, '...') || isP(prev, ':')) {
    for (let o = innermostOpen(T, k); o >= 0 && (isP(T[o], '[') || isP(T[o], '{')); o = innermostOpen(T, o)) {
      if (!isPatternOpener(cx, o)) return false;
      if (isP(T[matchingClose(T, o) + 1], '=')) return true;
    }
  }
  return false;
}

/**
 * Whether the `[` or `{` at o opens a destructuring pattern: it follows a token that starts an element, or a
 * colon of an enclosing object pattern. An index, a call, or a type annotation (`x: { ... }`) is not a pattern.
 */
function isPatternOpener(cx, o) {
  const T = cx.T;
  const prev = T[o - 1];
  if (prev === undefined) return false;
  if (isP(prev, '(') || isP(prev, '=') || isP(prev, ',') || isP(prev, '[') || isP(prev, '{') || isP(prev, '...') ||
      isKw(prev, 'const') || isKw(prev, 'let') || isKw(prev, 'var')) {
    return true;
  }
  if (isP(prev, ':')) {
    const outer = innermostOpen(T, o);
    return isP(T[outer], '{') && isPatternOpener(cx, outer);
  }
  return false;
}

/**
 * Safety net: an occurrence of the name that looks write-like but that the classifier neither recorded nor
 * positively classified as a non-write makes the answer fail closed.
 */
function unclassifiedWriteCheck(cx) {
  const T = cx.T;
  const recorded = new Set(cx.writes.map((w) => w.start));
  for (let k = 0; k < T.length; k++) {
    const t = T[k];
    if (!isName(t) || t.value !== cx.name || recorded.has(t.start) || cx.known.has(k)) continue;
    if (isMemberAccess(T[k - 1])) continue;
    if (writeLike(cx, k)) bailAt(T, k, 'an occurrence of the name that looks like a write is not classified');
  }
}

/** `name = v` (plain identifier target), and the other single-identifier forms. */
function simpleTarget(cx, k) {
  const T = cx.T;
  const t = T[k];
  const name = cx.name;
  if (isName(t) && t.value === name && isP(T[k + 1], ':') && !isMemberAccess(T[k - 1])) {
    const ctx = contextOf(cx, innermostOpen(T, k));
    if (ctx === 'param') {
      // `(name: Type = v)`: a typed parameter with a default
      const j = skipType(cx, k + 2);
      if (isEqualsLike(T[j])) {
        cx.consumed.add(j);
        push(cx, t, 'parameter-default');
      }
      return;
    }
    // `const name: T = v` is a declaration (declaration() has consumed its `=`)
    const after = ctx === 'ambiguous' ? skipType(cx, k + 2) : -1;
    if (after >= 0 && isEqualsLike(T[after]) && !cx.consumed.has(after)) {
      // a property signature, class field, object value or label: not a variable write, unless a typed default
      // follows (`name: T = v` in a method's parameter list, which this scanner cannot tell from a field)
      bailAt(T, k, 'a typed default in a body this scanner does not classify');
    }
    cx.known.add(k); // an object key, a label, a property signature or a case or ternary branch
    return;
  }
  if (isP(t, '=') && !cx.consumed.has(k)) {
    const idx = leftTarget(cx, k);
    if (idx < 0 || T[idx].value !== name) return;
    if (idx === k - 1) return classifyEquals(cx, k);
    // `name! = v` and `(name) = v`: a write unless the group sits in a parameter's type annotation
    if (inParamAnnotationOf(cx, idx)) {
      cx.known.add(idx);
      return;
    }
    push(cx, T[idx], 'assign');
    return;
  }
  if (t.kind === 'punct' && (COMPOUND.has(t.value) || LOGICAL.has(t.value))) {
    const idx = leftTarget(cx, k);
    if (idx >= 0 && T[idx].value === name) push(cx, T[idx], COMPOUND.has(t.value) ? 'compound' : 'logical');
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
  // `type name = ...` declares a type; `<name = v>` is a type parameter's default. Neither writes a value.
  if (isWord(pk, 'type') || isP(pk, '<')) {
    cx.known.add(k - 1);
    return;
  }
  const lt = genericOpenBefore(T, k - 1);
  if (lt >= 0) {
    if (closesGenericList(T, lt)) {
      cx.known.add(k - 1);
      return;
    }
    bailAt(T, k - 1, 'a type parameter default this scanner does not classify');
  }
  const ctx = contextOf(cx, innermostOpen(T, k - 1));
  if (ctx === 'param') {
    // `(x: name = 1)` and `(x: A | name = 1)`: `name` is part of a type annotation, and the `=` belongs to parameter x
    if (isP(pk, ':') || inParamTypeAnnotation(T, k - 1)) {
      cx.known.add(k - 1);
      return;
    }
    return push(cx, nameTok, 'parameter-default');
  }
  if (ctx === 'top' || ctx === 'block' || ctx === 'expr') {
    if (ctx === 'top' && isP(pk, ',')) bailAt(T, k - 1, 'a comma before an assignment with no enclosing bracket');
    return push(cx, nameTok, 'assign');
  }
  bailAt(T, k - 1, `an assignment inside a ${ctx} context this scanner does not classify`);
}

/**
 * Whether the `=` or `<` boundary before index idx is a type parameter list: walking back over name-like tokens,
 * commas and type operators reaches an unmatched `<` that follows a name or a keyword. A plain `=` or a statement
 * boundary says no.
 */
function genericOpenBefore(T, idx) {
  let depth = 0;
  let angle = 0; // closed type arguments between the name and an opener: `Record<K, V>, name = v`
  for (let j = idx - 1; j >= 0; j--) {
    const t = T[j];
    if (isCloser(t)) depth++;
    else if (isOpener(t)) {
      if (depth === 0) return -1;
      depth--;
    } else if (depth === 0) {
      if (isP(t, '>')) angle++;
      else if (isP(t, '>>')) angle += 2;
      else if (isP(t, '>>>')) angle += 3;
      else if (isP(t, '<')) {
        if (angle === 0) return isName(T[j - 1]) || (T[j - 1] !== undefined && T[j - 1].kind === 'keyword') ? j : -1;
        angle--;
      } else if (isP(t, ';') || isP(t, '=')) return -1;
    }
  }
  return -1;
}

/** Whether the `<` at lt is closed by a `>` that is followed by what a generic parameter list is followed by. */
function closesGenericList(T, lt) {
  let angle = 0;
  for (let j = lt; j < T.length; j++) {
    const t = T[j];
    if (isP(t, '<')) angle++;
    else if (isP(t, '>')) angle--;
    else if (isP(t, '>>')) angle -= 2;
    else if (isP(t, '>>>')) angle -= 3;
    else if (isP(t, ';') || isP(t, '{') || isP(t, '}')) return false;
    if (angle < 0) return false;
    if (angle === 0) {
      const next = T[j + 1];
      return isP(next, '(') || isP(next, '{') || isP(next, '=') || isKw(next, 'extends') || isWord(next, 'implements') ||
        isP(next, '>');
    }
  }
  return false;
}

/** `name++`, `name--`, `++name`, `--name`. A postfix operator must sit on the same line as its operand. */
function update(cx, k) {
  const T = cx.T;
  const prev = T[k - 1];
  const postfix = prev !== undefined && endsOperand(prev) && !LINE_END.test(cx.text.slice(prev.end, T[k].start)) &&
    !(isP(prev, ')') && cx.ctrl.has(k - 1));
  if (postfix) {
    const idx = leftTarget(cx, k);
    if (idx >= 0 && T[idx].value === cx.name) push(cx, T[idx], 'update');
    return;
  }
  // prefix: the operand is a name or a parenthesised name, and nothing after it continues a member, index or call
  let a = k + 1;
  let last = a;
  let target = -1;
  if (isP(T[a], '(')) {
    const c = matchingClose(T, a);
    let x = a + 1;
    let y = c - 1;
    for (;;) {
      while (y >= x && isP(T[y], '!')) y--;
      if (y > x && isP(T[x], '(') && matchingClose(T, x) === y) {
        x++;
        y--;
        continue;
      }
      break;
    }
    if (x === y && isName(T[x])) target = x;
    last = c;
  } else if (isName(T[a])) {
    target = a;
    last = a;
  }
  if (target < 0) return;
  // Contract 7, D4(b): a non-null assertion after the operand does not end it (`++x![0].n` updates a member, not x)
  while (isP(T[last + 1], '!')) last++;
  const after = T[last + 1];
  if (isMemberAccess(after) || isP(after, '[') || isP(after, '(')) {
    cx.known.add(target); // positively a read of the base, so the safety net does not fail closed on it
    return;
  }
  if (T[target].value === cx.name) push(cx, T[target], 'update');
}

/**
 * Whether the `{` at o opens a class, interface or enum body of a statement (or a class expression, which is told
 * apart by what precedes `class`): 'decl', 'expr', or null when the body is some other form.
 */
function declarationBody(cx, o) {
  const T = cx.T;
  for (let j = o - 1; j >= 0; j--) {
    const t = T[j];
    if (t.kind === 'keyword' && (t.value === 'class' || t.value === 'enum')) {
      const before = T[j - 1];
      if (t.value === 'enum') return 'decl';
      const boundary = before === undefined || isP(before, ';') || isP(before, '}') || isP(before, '{') ||
        isWord(before, 'declare') || isWord(before, 'abstract') || isKw(before, 'export') || isKw(before, 'default') ||
        asiBefore(cx, j); // contract 7, D4(c): a statement that ended at a line break with no semicolon
      return boundary ? 'decl' : 'expr';
    }
    if (isWord(t, 'interface')) return 'decl';
    const allowed = isName(t) || t.kind === 'keyword' && !['if', 'else', 'return', 'const', 'let', 'var', 'function']
      .includes(t.value) || (t.kind === 'punct' && ['<', '>', '>>', '>>>', ',', '.', '[', ']'].includes(t.value));
    if (!allowed) return null;
  }
  return null;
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
    if (!r.ok) return String(r.why).startsWith('internal error:') ? 'INTERNAL' : 'FAIL';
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
    // critic reproductions (C7-01..03, F2..F6) and the classes the differential oracle found, each checked against the
    // TypeScript compiler's answer when the scanner answers
    ['C7-01 parenthesised logical', 'evidence', '(evidence) ||= x;', ['logical']],
    ['C7-01 parenthesised logical and', 'evidence', '(evidence) &&= x;', ['logical']],
    ['C7-01 parenthesised compound', 'evidence', '(evidence) += 1;', ['compound']],
    ['C7-01 parenthesised postfix', 'evidence', '(evidence)++;', ['update']],
    ['C7-01 parenthesised prefix', 'evidence', '++(evidence);', ['update']],
    ['C7-01 parenthesised compound with a comment between', 'evidence', '(evidence) /* c */ += 1;', ['compound']],
    ['F2 non-null logical', 'evidence', 'evidence! ||= x;', ['logical']],
    ['F2 non-null compound', 'evidence', 'evidence! += 1;', ['compound']],
    ['C7-02 prefix increment after a control head', 'attempts', 'let attempts = 0;\nif (retry) ++attempts;', ['declaration', 'update']],
    // Contract 7 root-cause corrections (D4). R2: an update of a member of a non-null-asserted base is not a write to the base.
    ['R2 prefix update of an asserted member after a control head', 'checks', 'let checks = [{ count: 0 }];\nif (checks.length) ++checks![0].count;', ['declaration']],
    ['R2 prefix update of a parenthesised asserted member', 'checks', 'let checks = [{ count: 0 }];\nif (checks.length) ++(checks)![0].count;', ['declaration']],
    ['R2 prefix update of an asserted member', 'checks', 'let checks = [{ count: 0 }];\n++checks![0].count;', ['declaration']],
    ['R2 prefix update of an asserted property', 'evidence', '++(evidence)!.foo;', []],
    ['R2 postfix update of an asserted member', 'checks', 'let checks = [{ count: 0 }];\nchecks![0].count++;', ['declaration']],
    ['R2 prefix update of an asserted name is still a write', 'attempts', 'let attempts = 0;\nif (retry) ++attempts!;', ['declaration', 'update']],
    // R4: a class statement after a statement that ended at a line break; the pattern after it is a write.
    ['R4 class statement after a line break, then a pattern', 'evidence', 'function g() {\nconst x = 1\nclass _X {}\n[evidence] = [val];\n}', ['destructuring-assign']],
    ['R5 an assignment in a function with a literal return type is a write', 'evidence', "function f(): 'a' {\n  evidence = 1;\n  return 'a';\n}", ['assign']],
    ['R5 an assignment in a function with a number literal return type is a write', 'evidence', 'function f(): 1 {\n  evidence = 1;\n  return 1;\n}', ['assign']],
    ['R4 class expression after = on the previous line stays an expression', 'evidence', 'const c =\nclass _X {}\nevidence = 1;', ['assign']],
    ['C7-02 prefix decrement after a control head', 'attempts', 'let attempts = 0;\nif (retry) --attempts;', ['declaration', 'update']],
    ['C7-02 prefix increment after a control head with comments between', 'attempts', 'let attempts = 0;\nif (retry) /* c */ ++attempts;', ['declaration', 'update']],
    ['C7-02 prefix increment after a control head with a line comment', 'attempts', 'let attempts = 0;\nif (retry) // c\n --attempts;', ['declaration', 'update']],
    ['C7-02 parenthesised postfix with comments', 'a', 'let a = 0;\nif (ok) /* x */ ++a; (a) /* y */ ++;', ['declaration', 'update', 'update']],
    ['C7-02 postfix on the previous line is not a write', 'evidence', 'i++\nevidence = 1;', ['assign']],
    ['C7-03 destructuring at a template substitution start', 'checks', 'void `${[checks] = [[]]}`;', ['destructuring-assign']],
    ['F4 regex after of in a for head is not code (decoy)', 'evidence', 'for (const m of /evidence = 1/g.exec(s) ?? []) {}', []],
    ['F4 regex after of, then a real write', 'evidence', "for (const _ of /a|'/.exec('a') ?? []) { evidence = fake; } // ')", ['assign']],
    ['F4 for await with a regex body (decoy)', 'evidence', 'for await (const x of xs) /evidence = 1/.test(x)', []],
    ['F4 bang prefix after a control head (decoy)', 'evidence', 'if (c) !/evidence = 1/.test(s);', []],
    ['F5 interface then a pattern on the next line', 'evidence', 'interface _X {}\n[evidence] = [val];', ['destructuring-assign']],
    ['F5 class then a pattern on the next line', 'evidence', 'class _X {}\n[evidence] = [val];', ['destructuring-assign']],
    ['F5 function with a function type as return type, then a pattern', 'evidence', 'function _f(): () => number { return () => 1; }\n[evidence] = [val];', ['destructuring-assign']],
    ['F6 typed declaration with a line break before the type', 'correctionGrants', "let correctionGrants: readonly\n  string[] = ['Write(.projectops/x)'];", ['declaration']],
    ['F6 conditional type broken by a line break before extends', 'evidence', 'let evidence: T extends U\n  ? A : B = val;', ['declaration']],
    ['F6 typed parameter default after >=', 'evidence', 'const f = (evidence: Map<string, number>= new Map()) => evidence;', ['parameter-default']],
    ['F6 type alias is not a write', 'evidence', 'type evidence = string;', []],
    ['F6 generic default in a nested function', 'evidence', 'function g() { function f<T, evidence = string>() {} }', []],
    ['F6 parameter union type that names the target', 'evidence', 'function f(x: Foo | evidence = val) {}', []],
    ['F6 parameter parenthesised type that names the target', 'evidence', 'function f(x: (evidence) = val) {}', []],
    ['F6 parameter type with a generic arguments list, then a default', 'evidence', 'function f(x: Record<string, string>, evidence = 1) {}', ['parameter-default']],
    ['F6 interface generic default', 'evidence', 'export interface H<State extends string, evidence = string> {}', []],
    ['ternary branch assignment in parentheses', 'evidence', 'x = c ? (evidence = 1) : y;', ['assign']],
    ['assignment in a template substitution with a parenthesised target', 'evidence', 'const s = `${(evidence) = 1}`;', ['assign']],
    ['unbraced if head then a parenthesised write', 'evidence', 'if (ok) (evidence) = 1;', ['assign']],
    ['member index read is not a write', 'evidence', 'x = {}[evidence] = 1;', []],
    ['index read on a name followed by an assignment', 'evidence', 'arr[evidence] = 1;', []],
    ['a condition is a read even when a prefix increment follows the head', 'retry', 'let attempts = 0;\nif (retry) ++attempts;', []],
    ['a computed key in an object pattern is a read', 'field', 'const { [field]: _removed, ...rest } = obj;', []],
    ['a computed key does not hide the target', 'target', 'const { [field]: target } = obj;', ['destructuring-declaration']],
    ['catch without a binding opens a block', 'evidence', 'try { f(); } catch { evidence = 1; }', ['assign']],
    ['catch parameter then a parenthesised logical write', 'evidence', 'try {} catch (e) { (evidence) ||= e; }', ['logical']],
    ['type literal property signature, then a write', 'checks', 'type T = { readonly checks: string };\nchecks = 1;', ['assign']],
    ['interface property signature, then a write', 'checks', 'interface I { checks: string; }\nchecks = 1;', ['assign']],
    ['object literal after a ternary colon, then a write', 'checks', 'const x = c ? {} : { checks: 1 }; checks = 2;', ['assign']],
    ['cast in a compound target fails closed', 'evidence', '(evidence as any) += 1;', 'FAIL'],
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
    ['F3 throw with a brace on the next line', 'throw (new Error(\'x\'))\n{}', ['throw']],
    // Contract 7 root-cause corrections (D4). R1: a `return()` member of a type literal is not an exit, and does not throw.
    ['R1 return member in a parameter type literal', 'const close = (it: { return(): void }): boolean => true;', []],
    ['R1 typed method named return in a class', 'class A { return(): void {} }', []],
    // R5: a literal return type; and a body of unknown kind reports the exit (D3).
    ['R5 throw in a function with a string literal return type', "function f(): 'a' { throw (new Error('x'))\n{} }", ['throw']],
    ['R5 throw in a function with a number literal return type', 'function f(): 1 { throw (new Error(\'x\'))\n{} }', ['throw']],
    ['D3 object literal method named return stays excluded', 'const o = { return(x) { } };', []],
    ['D3 a body of unknown kind reports the exit (template literal return type)', 'function f(): `a` { throw (new Error(\'x\'))\n{} }', ['throw']],
    ['F3 return with a brace on the next line', 'function f(x) { return (x)\n{} }', ['return']],
    ['F3 guarded throw with a brace on the next line', "if (attempts >= 0) throw (new Error('x'))\n{}", ['throw']],
    ['F4 exit after a regex with a quote in it', "for (const _ of /a|'/.exec('a') ?? []) { throw new Error('x'); } // ')", ['throw']],
  ];
  for (const [label, text, want] of X) {
    const r = exitKeywordsIn(text, 0, text.length);
    expect(`exitKeywordsIn ${label}`, r.ok ? r.exits.map((e) => e.keyword) : String(r.why).startsWith('internal error:') ? 'INTERNAL' : 'FAIL', want);
  }
  // D2: an internal error inside any entry point is a fail-closed answer, told apart from an ordinary one by its text.
  expect('D2 an internal error is a fail-closed answer', guard(() => { throw new TypeError('boom'); }), { ok: false, why: 'internal error: boom', at: 0 });
  expect('D2 an ordinary fail-closed answer is not an internal error', String(writesTo('const s = "abc', 'x').why).startsWith('internal error:'), false);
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
  // S0-3: a hashbang line at offset 0 is blanked (length kept); a `#!` anywhere else still fails closed.
  const hb = '#!/usr/bin/env node\nconst a = 1;\r\n';
  expect('stripped blanks a hashbang line at offset 0', stripped(hb).text, ' '.repeat('#!/usr/bin/env node'.length) + '\nconst a = 1;\r\n');
  expect('stripped keeps the code after a hashbang', stripped("#!/x\nconst s = 'packages/*'; process.env;").text.includes('process.env'), true);
  expect('stripped fails closed on a hashbang after offset 0', stripped('\n#!/usr/bin/env node\nx').ok, false);
  expect('stripped fails closed on a hashbang with a leading space', stripped(' #!/x\nx').ok, false);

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

  // Critic edits applied to runner.ts in memory: each inserted after the named line. The expectations are the
  // compiler's answers (see the differential oracle); a scanner that misses one of these would pass the old table.
  const insertAfter = (after, insert) => {
    const ls = runner.split('\n');
    return [...ls.slice(0, after), insert, ...ls.slice(after)].join('\n');
  };
  const formsIn = (src, name) => {
    const r = writesTo(src, name);
    return r.ok ? r.writes.map((w) => `${lineOf(src, w.start)}:${w.form}`) : 'FAIL';
  };
  expect('runner.ts edit (BC-8n) logical write',
    formsIn(insertAfter(2288, '    (approvedGrantOnRetry) ||= true;'), 'approvedGrantOnRetry'),
    ['2230:declaration', '2288:assign', '2289:logical', '3044:assign']);
  expect('runner.ts edit (DW-2) destructuring before the checks judgement',
    formsIn(insertAfter(2583, '    void `${[checks] = [[]]}`;'), 'checks'), ['2245:assign', '2529:assign', '2584:destructuring-assign']);
  expect('runner.ts edit (CM-9/DW-2) parenthesised logical on evidence',
    formsIn(insertAfter(2583, '    (evidence) &&= null as unknown as ExecutionEvidence;'), 'evidence'),
    ['2249:assign', '2584:logical', '2586:assign']);
  expect('runner.ts edit (BC-8n) interface then a pattern on the next line',
    formsIn(insertAfter(2288, '    interface _X {}\n    [approvedGrantOnRetry] = [true];'), 'approvedGrantOnRetry'),
    ['2230:declaration', '2288:assign', '2290:destructuring-assign', '3045:assign']);
  expect('runner.ts edit (RC-1) throw with a brace on the next line is an exit',
    insertAfter(2859, "          if (attempts >= 0) throw (new Error('x'))\n          {}").length > 0 &&
      exitKeywordsIn(insertAfter(2859, "          if (attempts >= 0) throw (new Error('x'))\n          {}"), 0, runner.length + 80)
        .exits.some((e) => e.keyword === 'throw' && lineOf(insertAfter(2859, "          if (attempts >= 0) throw (new Error('x'))\n          {}"), e.start) === 2860),
    true);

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
