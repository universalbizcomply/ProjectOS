'use strict';
/*
 * ts-ast: the one TypeScript syntax-tree reader the validators share (contract F20, slice 1).
 *
 * WHY. The validators pinned loop sources with text and token scans (lib/source-scan.cjs). Those cannot place a statement
 * inside its block, cannot tell a type position from a write (C7-R1, C7-D7), and miss forms. This file parses the source
 * with the TypeScript parser the agent already uses (projectos/agent/node_modules/typescript) and answers structure
 * questions on the tree.
 *
 * CONTRACT. CommonJS, no dependency of its own, and `require` runs nothing. Every query returns a result whose `status` is:
 *   ok           the answer is definitive (for guardedBetween: `guarded` true or false)
 *   not-found    the named thing does not exist in the text
 *   unsupported  the question is outside what this file decides (ambiguous shadowing, two functions of one name, a shape
 *                beyond the simple sense defined below). Never a pass.
 *   unreadable   the text did not parse, the parser is unavailable, or an internal error occurred. `cause` says which:
 *                'input' (not a string, or an unknown file kind), 'syntax' (parse diagnostics), 'loader', 'internal'.
 * A caller takes only `status: 'ok'` with the expected answer as a pass. Nothing throws past this boundary.
 *
 * PARSE. ts.createSourceFile with an explicit ScriptKind for .ts .tsx .js .cjs .mjs (a shebang line is trivia). Any parse
 * diagnostic is unreadable (cause 'syntax'), never a partial tree. Parses are memoised by (kind, sha256 of the text), so a
 * mutated text is a different key and a pristine parse is never returned for it. The memo is bounded by entry count and by
 * total characters, evicting the least recently used.
 *
 * WHAT IS PROMISED. Syntactic, not semantic: no type checking (no program), no aliases, helper functions or dynamic writes.
 * Writes are classified from the tree, so comments, strings, property writes, object keys, type positions and type-parameter
 * defaults are never writes by construction. Shadowing is resolved per scope; `binds` names the declaration a write reaches.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..", "..", "..");
const SUPPORTED_MAJOR = 5;
const CACHE_MAX_ENTRIES = 32;
const CACHE_MAX_CHARS = 8000000;
const KINDS = { ".ts": "TS", ".tsx": "TSX", ".js": "JS", ".cjs": "JS", ".mjs": "JS" };
const COMPOUND = ["PlusEqualsToken", "MinusEqualsToken", "AsteriskEqualsToken", "AsteriskAsteriskEqualsToken", "SlashEqualsToken",
  "PercentEqualsToken", "LessThanLessThanEqualsToken", "GreaterThanGreaterThanEqualsToken", "GreaterThanGreaterThanGreaterThanEqualsToken",
  "AmpersandEqualsToken", "BarEqualsToken", "CaretEqualsToken"];
const LOGICAL = ["AmpersandAmpersandEqualsToken", "BarBarEqualsToken", "QuestionQuestionEqualsToken"];
const DECLARATION_FORMS = new Set(["declaration", "destructuring-declaration", "for-binding", "parameter-default"]);

const ok = (o) => Object.assign({ status: "ok" }, o);
const notFound = (why) => ({ status: "not-found", why });
const unsupported = (why) => ({ status: "unsupported", why });
const unreadable = (cause, why, at) => ({ ok: false, status: "unreadable", cause, why, at });

function guard(fn) {
  try {
    return fn();
  } catch (e) {
    return unreadable("internal", `internal error: ${e && e.message ? e.message : e}`, 0);
  }
}

// ---- the confined loader ----
const loaded = new Map();
function loadTypeScript(root = ROOT) {
  if (!loaded.has(root)) loaded.set(root, guard(() => loadNow(root)));
  return loaded.get(root);
}

function loadNow(root) {
  const hint = 'run "npm ci" in projectos/agent (the validators read the TypeScript parser from there)';
  const fail = (why) => unreadable("loader", why, 0);
  const base = path.join(root, "projectos", "agent", "node_modules");
  let realBase;
  let realPkg;
  try {
    realBase = fs.realpathSync(base);
    realPkg = fs.realpathSync(path.join(base, "typescript"));
  } catch (e) {
    return fail(`typescript is not installed at projectos/agent/node_modules/typescript; ${hint}`);
  }
  if (!realPkg.startsWith(realBase + path.sep)) return fail("projectos/agent/node_modules/typescript resolves outside its folder; refused");
  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(path.join(realPkg, "package.json"), "utf8"));
  } catch (e) {
    return fail(`the typescript package.json cannot be read; ${hint}`);
  }
  if (Number(String(meta.version).split(".")[0]) !== SUPPORTED_MAJOR) {
    return fail(`typescript ${meta.version} is not supported (need major ${SUPPORTED_MAJOR}); ${hint}`);
  }
  let entry;
  try {
    entry = fs.realpathSync(path.join(realPkg, meta.main || "lib/typescript.js"));
  } catch (e) {
    return fail(`the typescript entry file is missing; ${hint}`);
  }
  if (!entry.startsWith(realPkg + path.sep)) return fail("the typescript entry file resolves outside its folder; refused");
  let ts;
  try {
    ts = require(entry);
  } catch (e) {
    return fail(`typescript failed to load: ${e && e.message ? e.message : e}`);
  }
  if (!ts || typeof ts.createSourceFile !== "function" || !ts.ScriptKind || !ts.SyntaxKind) return fail("the loaded module is not a TypeScript compiler");
  // The parser must report a broken source as diagnostics in a list, or every "unreadable" answer would be a lie.
  const probe = ts.createSourceFile("probe.ts", "let = ;\n", ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  if (!Array.isArray(probe.parseDiagnostics) || probe.parseDiagnostics.length === 0) return fail("the parser does not report syntax errors as diagnostics; refused");
  return { ok: true, status: "ok", ts, version: ts.version };
}

const tsOrNull = () => {
  const L = loadTypeScript();
  return L.ok ? L.ts : null;
};

// ---- the memoised parse ----
const memo = new Map();
let memoChars = 0;
function remember(key, result, chars) {
  memo.set(key, { result, chars });
  memoChars += chars;
  while (memo.size > 0 && (memo.size > CACHE_MAX_ENTRIES || memoChars > CACHE_MAX_CHARS)) {
    const oldest = memo.keys().next().value;
    memoChars -= memo.get(oldest).chars;
    memo.delete(oldest);
  }
}

function parse(text, fileName) {
  return parseFromRoot(ROOT, text, fileName);
}

/** The parse, with the parser loaded from `root`. Exported for the self-test only: validators call parse(), which uses the repository root. */
function parseFromRoot(root, text, fileName) {
  return guard(() => {
    if (typeof text !== "string") return unreadable("input", "the text is not a string, so it cannot be read", 0);
    const ext = typeof fileName === "string" ? path.extname(fileName).toLowerCase() : "";
    if (!Object.prototype.hasOwnProperty.call(KINDS, ext)) return unreadable("input", `unsupported file kind "${ext}"`, 0);
    const L = loadTypeScript(root);
    if (!L.ok) return L;
    const kind = KINDS[ext];
    const key = kind + ":" + crypto.createHash("sha256").update(text, "utf8").digest("hex");
    if (memo.has(key)) {
      const hit = memo.get(key);
      memo.delete(key);
      memo.set(key, hit);
      return hit.result;
    }
    const ts = L.ts;
    const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind[kind]);
    const result = resultOfSourceFile(ts, sf, kind);
    remember(key, result, text.length);
    return result;
  });
}

/** A parsed source file as a result: any parse diagnostic is unreadable (syntax), a non-list is unreadable (internal). */
function resultOfSourceFile(ts, sf, kind) {
  const diags = sf.parseDiagnostics;
  if (!Array.isArray(diags)) return unreadable("internal", "the parser did not report its diagnostics as a list", 0);
  if (diags.length > 0) return unreadable("syntax", ts.flattenDiagnosticMessageText(diags[0].messageText, "\n"), diags[0].start || 0);
  return { ok: true, status: "ok", sf, ts, kind };
}

const need = (p) => {
  if (!p || typeof p !== "object") return unreadable("input", "no parsed text was given", 0);
  if (p.status !== "ok") return unreadable(p.cause || "input", p.why || "the text was not parsed", p.at || 0);
  return p;
};

const sourceOf = (node) => {
  let n = node;
  while (n.parent) n = n.parent;
  return n;
};

// ---- node classes ----
const isFunctionLike = (ts, n) => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) ||
  ts.isMethodDeclaration(n) || ts.isConstructorDeclaration(n) || ts.isGetAccessorDeclaration(n) || ts.isSetAccessorDeclaration(n) ||
  ts.isClassStaticBlockDeclaration(n);
const isScopeNode = (ts, n) => isFunctionLike(ts, n) || ts.isSourceFile(n) || ts.isBlock(n) || ts.isCaseBlock(n) ||
  ts.isModuleBlock(n) || ts.isForStatement(n) || ts.isForInStatement(n) || ts.isForOfStatement(n) || ts.isCatchClause(n);
const unparen = (ts, n) => {
  let e = n;
  while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isTypeAssertionExpression(e) || ts.isSatisfiesExpression(e)) {
    e = e.expression;
  }
  return e;
};

// Identifiers bound by a binding name: { id, viaDefault } (viaDefault: a default value on the path to it).
function boundNames(ts, name, out = [], viaDefault = false) {
  if (ts.isIdentifier(name)) out.push({ id: name, viaDefault });
  else if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
    for (const el of name.elements) if (ts.isBindingElement(el)) boundNames(ts, el.name, out, viaDefault || !!el.initializer);
  }
  return out;
}

// The declarations a scope introduces, as a Map name -> { node, kind, scope }. Var declarations hoist to the function.
function declaredIn(ts, scope, cache) {
  if (cache.has(scope)) return cache.get(scope);
  const m = new Map();
  const add = (list, kind) => {
    for (const b of list) if (!m.has(b.id.text)) m.set(b.id.text, { node: b.id, kind, scope });
  };
  const lexical = (statements) => {
    for (const s of statements) {
      if (ts.isVariableStatement(s) && s.declarationList.flags & ts.NodeFlags.BlockScoped) {
        const kind = s.declarationList.flags & ts.NodeFlags.Const ? "const" : "let";
        for (const d of s.declarationList.declarations) add(boundNames(ts, d.name), kind);
      } else if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isEnumDeclaration(s)) && s.name) {
        add([{ id: s.name }], ts.isFunctionDeclaration(s) ? "function" : "class");
      } else if (ts.isImportDeclaration(s) && s.importClause) {
        const ic = s.importClause;
        if (ic.name) add([{ id: ic.name }], "import");
        const nb = ic.namedBindings;
        if (nb && ts.isNamespaceImport(nb)) add([{ id: nb.name }], "import");
        if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) add([{ id: el.name }], "import");
      }
    }
  };
  if (isFunctionLike(ts, scope) || ts.isSourceFile(scope)) {
    for (const p of scope.parameters || []) add(boundNames(ts, p.name), "param");
    const visitVars = (n) => {
      if (n !== scope && isFunctionLike(ts, n)) return;
      if (ts.isVariableDeclarationList(n) && !(n.flags & ts.NodeFlags.BlockScoped)) {
        for (const d of n.declarations) add(boundNames(ts, d.name), "var");
      }
      ts.forEachChild(n, visitVars);
    };
    ts.forEachChild(scope, visitVars);
    if (scope.body && ts.isBlock(scope.body)) lexical(scope.body.statements);
    if (ts.isSourceFile(scope)) lexical(scope.statements);
  } else if (ts.isBlock(scope) || ts.isModuleBlock(scope)) lexical(scope.statements);
  else if (ts.isCaseBlock(scope)) for (const c of scope.clauses) lexical(c.statements);
  else if (ts.isForStatement(scope) || ts.isForInStatement(scope) || ts.isForOfStatement(scope)) {
    const init = scope.initializer;
    if (init && ts.isVariableDeclarationList(init) && init.flags & ts.NodeFlags.BlockScoped) {
      const kind = init.flags & ts.NodeFlags.Const ? "const" : "let";
      for (const d of init.declarations) add(boundNames(ts, d.name), kind);
    }
  } else if (ts.isCatchClause(scope) && scope.variableDeclaration) add(boundNames(ts, scope.variableDeclaration.name), "catch");
  cache.set(scope, m);
  return m;
}

// The declaration an identifier node reaches, or null when no scope in the file declares it.
function bindingOfNode(ts, id, cache) {
  const name = id.text;
  for (let a = id.parent; a; a = a.parent) {
    if (!isScopeNode(ts, a)) continue;
    const hit = declaredIn(ts, a, cache).get(name);
    if (hit) return hit;
  }
  return null;
}

// Assignment operator kind -> form. `=` is an assignment, the logical forms and the compound forms as named.
function assignForms(ts) {
  const m = new Map([[ts.SyntaxKind.EqualsToken, "assign"]]);
  for (const n of COMPOUND) m.set(ts.SyntaxKind[n], "compound");
  for (const n of LOGICAL) m.set(ts.SyntaxKind[n], "logical");
  return m;
}

// Records the write targets of an assignment left-hand side (or a for-in/of head) into `record(identifier, form)`.
function targetsOf(ts, n, form, name, record) {
  const e = unparen(ts, n);
  if (ts.isIdentifier(e)) {
    if (e.text === name) record(e, form);
  } else if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    targetsOf(ts, e.left, "destructuring-assign", name, record);
  } else if (ts.isArrayLiteralExpression(e)) {
    for (const el of e.elements) {
      if (ts.isOmittedExpression(el)) continue;
      targetsOf(ts, ts.isSpreadElement(el) ? el.expression : el, "destructuring-assign", name, record);
    }
  } else if (ts.isObjectLiteralExpression(e)) {
    for (const p of e.properties) {
      if (ts.isShorthandPropertyAssignment(p)) {
        if (p.name.text === name) record(p.name, "destructuring-assign");
      } else if (ts.isPropertyAssignment(p)) targetsOf(ts, p.initializer, "destructuring-assign", name, record);
      else if (ts.isSpreadAssignment(p)) targetsOf(ts, p.expression, "destructuring-assign", name, record);
    }
  }
}

// ---- queries ----

/** Every executable write to the plain identifier `name` inside `scope` (default: the whole file). */
function writesTo(parsed, name, scope) {
  return guard(() => {
    const p = need(parsed);
    if (p.status !== "ok") return p;
    const { ts, sf } = p;
    if (typeof name !== "string" || !/^[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*$/u.test(name)) return unsupported("the name is not a plain identifier");
    if (scope && sourceOf(scope) !== sf) return unsupported("the scope is not a node of this text");
    const forms = assignForms(ts);
    const found = new Map();
    const record = (id, form) => {
      if (!found.has(id)) found.set(id, form);
    };
    let blocker = null;
    const visit = (n) => {
      if (ts.isWithStatement(n)) blocker = "a with statement makes the binding of every name unknowable";
      if (ts.isFunctionDeclaration(n) && n.name && n.name.text === name && !(ts.isSourceFile(n.parent) || (ts.isBlock(n.parent) && isFunctionLike(ts, n.parent.parent)))) {
        blocker = "a function declaration of this name in a block (sloppy hoisting) is not decided";
      }
      if (ts.isBinaryExpression(n) && forms.has(n.operatorToken.kind)) {
        targetsOf(ts, n.left, forms.get(n.operatorToken.kind), name, record);
      } else if ((ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) &&
        (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken)) {
        targetsOf(ts, n.operand, "update", name, record);
      } else if ((ts.isForInStatement(n) || ts.isForOfStatement(n)) && !ts.isVariableDeclarationList(n.initializer)) {
        targetsOf(ts, n.initializer, "for-in-of", name, record);
      } else if (ts.isVariableDeclaration(n)) {
        const inFor = ts.isVariableDeclarationList(n.parent) && n.parent.parent && (ts.isForInStatement(n.parent.parent) || ts.isForOfStatement(n.parent.parent));
        for (const b of boundNames(ts, n.name)) {
          if (b.id.text !== name) continue;
          if (inFor) record(b.id, "for-binding");
          else if (n.initializer || b.viaDefault) record(b.id, ts.isIdentifier(n.name) ? "declaration" : "destructuring-declaration");
        }
      } else if (ts.isParameter(n)) {
        for (const b of boundNames(ts, n.name)) {
          if (b.id.text === name && (n.initializer || b.viaDefault)) record(b.id, "parameter-default");
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
    if (blocker) return unsupported(blocker);
    const bounds = scope ? { pos: scope.getStart(sf), end: scope.end } : null;
    const cache = new Map();
    const writes = [];
    for (const [id, form] of found) {
      const start = id.getStart(sf);
      if (bounds && (start < bounds.pos || id.end > bounds.end)) continue;
      const b = bindingOfNode(ts, id, cache);
      writes.push({
        node: id,
        start,
        end: id.end,
        form,
        declaration: DECLARATION_FORMS.has(form),
        binds: b ? { node: b.node, kind: b.kind, start: b.node.getStart(sf) } : null,
      });
    }
    writes.sort((a, b) => a.start - b.start);
    return ok({ writes });
  });
}

/** The declaration an identifier node reaches: { status:'ok', decl:{node,kind,start} } or not-found. */
function bindingOf(parsed, idNode) {
  return guard(() => {
    const p = need(parsed);
    if (p.status !== "ok") return p;
    if (!idNode || !p.ts.isIdentifier(idNode) || sourceOf(idNode) !== p.sf) return unsupported("not an identifier of this text");
    const b = bindingOfNode(p.ts, idNode, new Map());
    if (!b) return notFound("no declaration in the file");
    return ok({ decl: { node: b.node, kind: b.kind, start: b.node.getStart(p.sf) } });
  });
}

/** The one function (declaration, method, accessor or `const f = () =>`) named `name` that has a body. */
function functionBody(parsed, name) {
  return guard(() => {
    const p = need(parsed);
    if (p.status !== "ok") return p;
    const { ts } = p;
    const hits = [];
    const visit = (n) => {
      if (ts.isFunctionDeclaration(n) && n.name && n.name.text === name && n.body) hits.push(n);
      else if ((ts.isMethodDeclaration(n) || ts.isGetAccessorDeclaration(n) || ts.isSetAccessorDeclaration(n)) && n.body &&
        n.name && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name)) && n.name.text === name) hits.push(n);
      else if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name && n.initializer) {
        const init = unparen(ts, n.initializer);
        if ((ts.isArrowFunction(init) || ts.isFunctionExpression(init)) && init.body) hits.push(init);
      }
      ts.forEachChild(n, visit);
    };
    visit(p.sf);
    if (hits.length === 0) return notFound(`no function named ${name} with a body`);
    if (hits.length > 1) return unsupported(`${hits.length} functions are named ${name}`);
    return ok({ fn: hits[0], body: hits[0].body });
  });
}

/**
 * The nearest ancestor of `node` of a kind, not crossing a function boundary. Kinds: 'function', 'loop', 'try' (a try block),
 * 'finally' (a finally block; the node is the TryStatement, read its finallyBlock), 'labelled', 'block'.
 */
function enclosing(node, kind) {
  return guard(() => {
    const ts = tsOrNull();
    if (!ts || !node || typeof node.kind !== "number") return unsupported("not a node");
    let prev = node;
    for (let a = node.parent; a; prev = a, a = a.parent) {
      if (kind === "function" && isFunctionLike(ts, a)) return ok({ node: a });
      if (isFunctionLike(ts, a)) break;
      const hit = kind === "function" ? false : kind === "loop" ? (ts.isForStatement(a) || ts.isForInStatement(a) || ts.isForOfStatement(a) || ts.isWhileStatement(a) || ts.isDoStatement(a))
        : kind === "try" ? ts.isTryStatement(a) && a.tryBlock === prev
          : kind === "finally" ? ts.isTryStatement(a) && a.finallyBlock === prev
            : kind === "labelled" ? ts.isLabeledStatement(a)
              : kind === "block" ? ts.isBlock(a) : null;
      if (hit === null) return unsupported(`unknown kind ${kind}`);
      if (hit) return ok({ node: a });
    }
    return notFound(`no enclosing ${kind}`);
  });
}

/** The return, throw, break and continue statements inside `node`, not inside a nested function. label is null when unlabelled. */
function exits(node) {
  return guard(() => {
    const ts = tsOrNull();
    if (!ts || !node || typeof node.kind !== "number") return unsupported("not a node");
    const sf = sourceOf(node);
    const out = [];
    const visit = (n) => {
      if (n !== node && isFunctionLike(ts, n)) return;
      const at = (keyword, label) => out.push({ keyword, label, node: n, start: n.getStart(sf) });
      if (ts.isReturnStatement(n)) at("return", null);
      else if (ts.isThrowStatement(n)) at("throw", null);
      else if (ts.isBreakStatement(n)) at("break", n.label ? n.label.text : null);
      else if (ts.isContinueStatement(n)) at("continue", n.label ? n.label.text : null);
      ts.forEachChild(n, visit);
    };
    visit(node);
    return ok({ exits: out });
  });
}

/** The direct statements of a block, source file, module block or case/default clause, in order. */
function statements(node) {
  return guard(() => {
    const ts = tsOrNull();
    if (!ts || !node) return unsupported("not a node");
    if (ts.isBlock(node) || ts.isSourceFile(node) || ts.isModuleBlock(node) || ts.isCaseClause(node) || ts.isDefaultClause(node)) {
      return ok({ statements: node.statements.slice() });
    }
    return unsupported("not a statement list");
  });
}

/** Calls whose callee text is exactly `calleeText` (identifiers and dotted property names, optional calls included). */
function callsTo(node, calleeText) {
  return guard(() => {
    const ts = tsOrNull();
    if (!ts || !node || typeof calleeText !== "string") return unsupported("not a node or a callee text");
    const sf = sourceOf(node);
    const textOf = (e0) => {
      const e = unparen(ts, e0);
      if (ts.isIdentifier(e)) return e.text;
      if (ts.isPropertyAccessExpression(e)) {
        const left = textOf(e.expression);
        return left === null ? null : `${left}.${e.name.text}`;
      }
      return null;
    };
    const calls = [];
    const visit = (n) => {
      if (ts.isCallExpression(n) && textOf(n.expression) === calleeText) calls.push({ node: n, start: n.getStart(sf) });
      ts.forEachChild(n, visit);
    };
    visit(node);
    return ok({ count: calls.length, calls });
  });
}

/** Every identifier node named `name` inside `node` (a call, a property, a declaration or a label alike; never a string or comment). */
function identifierNodes(node, name) {
  return guard(() => {
    const ts = tsOrNull();
    if (!ts || !node) return unsupported("not a node");
    const sf = sourceOf(node);
    const nodes = [];
    const visit = (n) => {
      if (ts.isIdentifier(n) && n.text === name) nodes.push({ node: n, start: n.getStart(sf) });
      ts.forEachChild(n, visit);
    };
    visit(node);
    return ok({ nodes });
  });
}

// Does an exit inside statement `stmt` (a member of the range) skip the guard? A return and a throw always do. A break or
// continue does not when its target is itself inside `stmt`.
function exitSkipsGuard(ts, e, stmt) {
  if (e.keyword === "return" || e.keyword === "throw") return true;
  const stop = stmt.parent;
  for (let a = e.node.parent; a && a !== stop; a = a.parent) {
    if (e.label !== null) {
      if (ts.isLabeledStatement(a) && a.label.text === e.label) return false;
    } else if (ts.isIterationStatement(a, false) || (e.keyword === "break" && ts.isSwitchStatement(a))) return false;
  }
  return true;
}

/**
 * The simple structural sense only: `from`, `to` and `guard` are statements of ONE statement list, and the guard comes
 * after `from` and before `to`. Answers guarded:true when no return, throw, or break/continue that leaves the range sits
 * in a statement from `from` up to (not including) the guard. Any other shape (different lists, a guard in a condition) is
 * unsupported. The guard's own contents do not matter here.
 */
function guardedBetween(from, to, guardStmt) {
  return guard(() => {
    const ts = tsOrNull();
    if (!ts || !from || !to || !guardStmt) return unsupported("not statements");
    const listOf = (s) => {
      const p = s.parent;
      if (p && (ts.isBlock(p) || ts.isSourceFile(p) || ts.isModuleBlock(p) || ts.isCaseClause(p) || ts.isDefaultClause(p))) return p.statements;
      return null;
    };
    const L = listOf(from);
    if (!L || listOf(to) !== L || listOf(guardStmt) !== L) return unsupported("the three statements are not in one statement list");
    const iF = L.indexOf(from);
    const iG = L.indexOf(guardStmt);
    const iT = L.indexOf(to);
    if (!(iF >= 0 && iG >= 0 && iT >= 0)) return unsupported("a statement is not in its list");
    if (!(iF <= iG && iG < iT)) return ok({ guarded: false, why: "the guard does not come between the start and the operation" });
    for (let k = iF; k < iG; k++) {
      const found = exits(L[k]);
      if (found.status !== "ok") return found;
      for (const e of found.exits) {
        if (exitSkipsGuard(ts, e, L[k])) return ok({ guarded: false, why: `a ${e.keyword} at offset ${e.start} skips the guard` });
      }
    }
    return ok({ guarded: true, why: "" });
  });
}

// ---- memo introspection, for the self-test ----
const cacheStats = () => ({ entries: memo.size, chars: memoChars, maxEntries: CACHE_MAX_ENTRIES, maxChars: CACHE_MAX_CHARS });
const clearCache = () => {
  memo.clear();
  memoChars = 0;
};

module.exports = {
  loadTypeScript,
  parse,
  parseFromRoot,
  resultOfSourceFile,
  writesTo,
  bindingOf,
  functionBody,
  enclosing,
  exits,
  statements,
  callsTo,
  identifierNodes,
  guardedBetween,
  cacheStats,
  clearCache,
};
