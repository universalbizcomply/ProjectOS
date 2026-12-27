'use strict';
/*
 * ts-ast: the one TypeScript syntax-tree reader the validators share (contract F20, slice 1).
 * Results: ok (definitive), not-found (functionBody only), unsupported (outside the rule, or not a node of a parsed text),
 * unreadable (cause: input | syntax | loader | internal). Only status 'ok' with the expected answer is a pass.
 * BINDING RULE: every declaration of a name is collected (var, let, const, parameters, functions, classes, function and class
 * expression names, enums, namespaces, imports, import-equals, catch, type parameters, type aliases, interfaces). Regions:
 * var -> function body / module block / source file; let, const, class, function, enum, namespace, import -> the block
 * container; parameter -> its function; named expression -> the expression. A binding is ok only when the file has no `with`,
 * no direct eval, no block-level function of the name, no two regions of the name that nest or coincide, and the identifier is
 * a value reference. Otherwise unsupported. Syntactic only: no type checking, no program, no alias or cross-function analysis.
 */const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..", "..", "..");
const SUPPORTED_MAJOR = 5;
const VERSION = /^(\d+)\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const CACHE_MAX_ENTRIES = 32;
const CACHE_MAX_CHARS = 8000000;
const KINDS = { ".ts": "TS", ".tsx": "TSX", ".js": "JS", ".cjs": "JS", ".mjs": "JS" };
const COMPOUND = ["PlusEqualsToken", "MinusEqualsToken", "AsteriskEqualsToken", "AsteriskAsteriskEqualsToken", "SlashEqualsToken",
  "PercentEqualsToken", "LessThanLessThanEqualsToken", "GreaterThanGreaterThanEqualsToken", "GreaterThanGreaterThanGreaterThanEqualsToken",
  "AmpersandEqualsToken", "BarEqualsToken", "CaretEqualsToken"];
const LOGICAL = ["AmpersandAmpersandEqualsToken", "BarBarEqualsToken", "QuestionQuestionEqualsToken"];
const DECLARATION_FORMS = new Set(["declaration", "destructuring-declaration", "for-binding", "parameter-default"]);
const ENCLOSING_KINDS = new Set(["function", "loop", "try", "finally", "labelled", "block"]);
const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*$/u;
const KEY_UNKNOWN = {};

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
  const key = path.resolve(root);
  if (!loaded.has(key)) loaded.set(key, guard(() => loadNow(key)));
  return loaded.get(key);
}
const within = (outer, inner) => inner.startsWith(outer + path.sep);
const majorOf = (v) => {
  const m = typeof v === "string" ? VERSION.exec(v) : null;
  return m ? Number(m[1]) : null;
};

const real = (p) => {
  try {
    return fs.realpathSync(p);
  } catch (e) {
    return null;
  }
};
function loadNow(root) {
  const hint = 'run "npm ci" in projectos/agent (the validators read the TypeScript parser from there)';
  const fail = (why) => unreadable("loader", why, 0);
  const realRoot = real(root);
  if (!realRoot) return fail("the repository root cannot be read");
  const realBase = real(path.join(realRoot, "projectos", "agent", "node_modules"));
  const realPkg = realBase && real(path.join(realBase, "typescript"));
  if (!realPkg) return fail(`typescript is not installed at projectos/agent/node_modules/typescript; ${hint}`);
  if (!within(realRoot, realBase)) return fail("projectos/agent/node_modules resolves outside the repository; refused");
  if (!within(realBase, realPkg)) return fail("projectos/agent/node_modules/typescript resolves outside its folder; refused");
  let meta = null;
  try {
    meta = JSON.parse(fs.readFileSync(path.join(realPkg, "package.json"), "utf8"));
  } catch (e) {
    meta = null;
  }
  if (!meta || majorOf(meta.version) !== SUPPORTED_MAJOR) {
    return fail(`the typescript package is not readable or not major ${SUPPORTED_MAJOR} (${meta ? JSON.stringify(meta.version) : "no metadata"}); ${hint}`);
  }
  const entry = real(path.join(realPkg, typeof meta.main === "string" ? meta.main : "lib/typescript.js"));
  if (!entry) return fail(`the typescript entry file is missing; ${hint}`);
  if (!within(realPkg, entry)) return fail("the typescript entry file resolves outside its folder; refused");
  let ts = null;
  try {
    ts = require(entry);
  } catch (e) {
    return fail(`typescript failed to load: ${e && e.message ? e.message : e}`);
  }
  if (!ts || typeof ts.createSourceFile !== "function" || !ts.ScriptKind || !ts.SyntaxKind || majorOf(ts.version) !== SUPPORTED_MAJOR) {
    return fail("the loaded module is not a TypeScript 5 compiler");
  }
  // A broken source must come back as diagnostics in a list, or every 'unreadable' answer would be a lie.
  const probe = ts.createSourceFile("probe.ts", "let = ;\n", ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  if (!Array.isArray(probe.parseDiagnostics) || probe.parseDiagnostics.length === 0) return fail("the parser does not report syntax errors as diagnostics; refused");
  return { ok: true, status: "ok", ts, version: ts.version };
}



// ---- the memoised parse ----
const memo = new Map();
let memoChars = 0;
function remember(key, entry) {
  memo.set(key, entry);
  memoChars += entry.chars;
  while (memo.size > 0 && (memo.size > CACHE_MAX_ENTRIES || memoChars > CACHE_MAX_CHARS)) {
    const oldest = memo.keys().next().value;
    memoChars -= memo.get(oldest).chars;
    memo.delete(oldest);
  }
}

function parse(text, fileName) {
  return parseFromRoot(ROOT, text, fileName);
}

/** The parse with the parser loaded from `root`. Exported for the self-test only: validators call parse(). */
function parseFromRoot(root, text, fileName) {
  return guard(() => {
    if (typeof text !== "string") return unreadable("input", "the text is not a string, so it cannot be read", 0);
    const ext = typeof fileName === "string" ? path.extname(fileName).toLowerCase() : "";
    if (!Object.prototype.hasOwnProperty.call(KINDS, ext)) return unreadable("input", `unsupported file kind "${ext}"`, 0);
    const L = loadTypeScript(root);
    if (!L.ok) return L;
    const kind = KINDS[ext];
    const key = kind + ":" + crypto.createHash("sha256").update(text, "utf16le").digest("hex");
    const hit = memo.get(key);
    if (hit && hit.text === text) {
      memo.delete(key);
      memo.set(key, hit);
      return hit.result;
    }
    if (hit) {
      memoChars -= hit.chars;
      memo.delete(key);
    }
    const ts = L.ts;
    const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind[kind]);
    const result = resultOfSourceFile(ts, sf, kind);
    remember(key, { text, result, chars: text.length });
    return result;
  });
}

/** A parsed source file as a result: any parse diagnostic is unreadable (syntax); a non-list diagnostic field is internal. */
function resultOfSourceFile(ts, sf, kind) {
  const diags = sf.parseDiagnostics;
  if (!Array.isArray(diags)) return unreadable("internal", "the parser did not report its diagnostics as a list", 0);
  if (diags.length > 0) return unreadable("syntax", ts.flattenDiagnosticMessageText(diags[0].messageText, "\n"), diags[0].start || 0);
  return { ok: true, status: "ok", sf, ts, kind };
}

/** A parse result that can be queried: an ok parse result, or the unreadable/unsupported result to return. */
const need = (p) => {
  if (!p || typeof p !== "object") return unreadable("input", "no parsed text was given", 0);
  if (p.status !== "ok") return unreadable(p.cause || "input", p.why || "the text was not parsed", p.at || 0);
  if (!p.sf || !p.ts || typeof p.ts.SyntaxKind !== "object") return unreadable("input", "the argument is not a parse result", 0);
  return p;
};

/** The node a query was given, checked: a parse result or any non-node is refused before the walk. */
function nodeIn(node) {
  const L = loadTypeScript();
  if (!L.ok) return L;
  const ts = L.ts;
  if (node && typeof node === "object" && node.status !== undefined) {
    return node.status === "ok" ? unsupported("a parse result is not a node; pass its sf") : need(node);
  }
  if (!node || typeof node !== "object" || typeof node.kind !== "number" || typeof node.pos !== "number") return unsupported("not a node");
  const sf = sourceOf(node);
  if (!ts.isSourceFile(sf)) return unsupported("not a node of a parsed text");
  return { ok: true, ts, sf };
}

const sourceOf = (node) => {
  let n = node;
  while (n.parent) n = n.parent;
  return n;
};
const contains = (outer, node) => {
  for (let n = node; n; n = n.parent) if (n === outer) return true;
  return false;
};

// ---- node classes ----
const isFunctionLike = (ts, n) => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) ||
  ts.isMethodDeclaration(n) || ts.isConstructorDeclaration(n) || ts.isGetAccessorDeclaration(n) || ts.isSetAccessorDeclaration(n) ||
  ts.isClassStaticBlockDeclaration(n);
const isLoop = (ts, n) => ts.isForStatement(n) || ts.isForInStatement(n) || ts.isForOfStatement(n) || ts.isWhileStatement(n) || ts.isDoStatement(n);
const unparen = (ts, n) => {
  let e = n;
  while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isTypeAssertionExpression(e) || ts.isSatisfiesExpression(e)) {
    e = e.expression;
  }
  return e;
};
const ambientNode = (ts, n) => (n.flags & ts.NodeFlags.Ambient) !== 0 || sourceOf(n).isDeclarationFile === true;

// Identifiers bound by a binding name: { id, viaDefault } (viaDefault: a default value on the path to it).
function boundNames(ts, name, out = [], viaDefault = false) {
  if (ts.isIdentifier(name)) out.push({ id: name, viaDefault });
  else if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
    for (const el of name.elements) if (ts.isBindingElement(el)) boundNames(ts, el.name, out, viaDefault || !!el.initializer);
  }
  return out;
}

// The block-like container a statement or declaration sits in (a case clause's container is its case block).
function containerOf(ts, n) {
  let p = n.parent;
  if (p && (ts.isCaseClause(p) || ts.isDefaultClause(p))) p = p.parent;
  return p;
}
// The var boundary: the function body (or the function itself with no block body), a module block, or the source file.
function varRegion(ts, n) {
  for (let a = n.parent; a; a = a.parent) {
    if (isFunctionLike(ts, a)) return a.body && ts.isBlock(a.body) ? a.body : a;
    if (ts.isSourceFile(a) || ts.isModuleBlock(a)) return a;
  }
  return null;
}
// A function declared directly in a function body, a module block or a source file is not sloppy block hoisting.
const plainFunctionSite = (ts, f) => {
  const p = f.parent;
  return ts.isSourceFile(p) || ts.isModuleBlock(p) || (ts.isBlock(p) && !!p.parent && isFunctionLike(ts, p.parent) && p.parent.body === p);
};

/** Every declaration the node itself introduces, as add(name, identifierNode, kind, region). */
function declareOf(ts, n, add) {
  const names = (name, kind, region) => boundNames(ts, name).forEach((b) => add(b.id.text, b.id, kind, region));
  const id = (x, kind, region) => add(x.text, x, kind, region);
  if (ts.isVariableDeclaration(n) && ts.isCatchClause(n.parent)) return names(n.name, "catch", n.parent);
  if (ts.isVariableDeclaration(n)) {
    const list = n.parent;
    const scoped = list.flags & ts.NodeFlags.BlockScoped;
    const kind = scoped ? (list.flags & ts.NodeFlags.Const ? "const" : "let") : "var";
    const region = !scoped ? varRegion(ts, n) : ts.isVariableStatement(list.parent) ? containerOf(ts, list.parent) : list.parent;
    return names(n.name, kind, region);
  }
  if (ts.isParameter(n)) return names(n.name, "param", n.parent);
  if (ts.isFunctionDeclaration(n) && n.name) return id(n.name, "function", containerOf(ts, n));
  if (ts.isClassDeclaration(n) && n.name) return id(n.name, "class", containerOf(ts, n));
  if (ts.isFunctionExpression(n) && n.name) return id(n.name, "named-function-expression", n);
  if (ts.isClassExpression(n) && n.name) return id(n.name, "named-class-expression", n);
  if (ts.isEnumDeclaration(n)) {
    id(n.name, "enum", containerOf(ts, n));
    for (const m of n.members) if (ts.isIdentifier(m.name)) id(m.name, "enum-member", n);
    return undefined;
  }
  if (ts.isModuleDeclaration(n) && ts.isIdentifier(n.name)) return id(n.name, "namespace", containerOf(ts, n));
  if (ts.isImportDeclaration(n) && n.importClause) {
    const ic = n.importClause;
    const nb = ic.namedBindings;
    const where = containerOf(ts, n);
    if (ic.name) id(ic.name, "import", where);
    if (nb && ts.isNamespaceImport(nb)) id(nb.name, "import", where);
    if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) id(el.name, "import", where);
    return undefined;
  }
  if (ts.isImportEqualsDeclaration(n)) return id(n.name, "import-equals", containerOf(ts, n));
  if (ts.isTypeAliasDeclaration(n)) return id(n.name, "type", containerOf(ts, n));
  if (ts.isInterfaceDeclaration(n)) return id(n.name, "interface", containerOf(ts, n));
  if (ts.isTypeParameterDeclaration(n)) return id(n.name, "typeparam", n.parent);
  return undefined;
}


/**
 * The declaration table of one parsed file, built once: byName (every declaration of each name), blockerAll (a reason no
 * name can be answered), blockers (name -> reason), conflict (name -> reason when two of its regions nest or coincide).
 */
const tables = new WeakMap();
function tableOf(ts, sf) {
  if (tables.has(sf)) return tables.get(sf);
  const t = { byName: new Map(), blockerAll: null, blockers: new Map(), conflict: new Map() };
  const add = (name, id, kind, region) => {
    if (!t.byName.has(name)) t.byName.set(name, []);
    t.byName.get(name).push({ id, kind, region, start: id.getStart(sf) });
  };
  const visit = (n) => {
    if (ts.isWithStatement(n)) t.blockerAll = t.blockerAll || "a with statement makes the binding of every name unknowable";
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "eval") t.blockerAll = t.blockerAll || "a direct eval can declare names at run time";
    if (ts.isFunctionDeclaration(n) && n.name && !plainFunctionSite(ts, n)) {
      t.blockers.set(n.name.text, `function ${n.name.text} is declared in a block, so sloppy-mode hoisting is not decided`);
    }
    declareOf(ts, n, add);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  for (const [name, list] of t.byName) {
    const pair = list.find((a, i) => list.slice(i + 1).some((b) => contains(a.region, b.region) || contains(b.region, a.region)));
    if (pair) {
      const other = list.find((b) => b !== pair && (contains(pair.region, b.region) || contains(b.region, pair.region)));
      t.conflict.set(name, `${name} is declared at offset ${pair.start} and at offset ${other.start} in nested or overlapping scopes`);
    }
  }
  tables.set(sf, t);
  return t;
}


// A position where an identifier is a value reference (or a declaration of its own name, checked by the caller).
function valueReference(ts, id) {
  const p = id.parent;
  if (!p) return false;
  const memberName = (ts.isPropertyAccessExpression(p) || ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) ||
    ts.isPropertyDeclaration(p) || ts.isGetAccessorDeclaration(p) || ts.isSetAccessorDeclaration(p) ||
    ts.isPropertySignature(p) || ts.isMethodSignature(p) || ts.isEnumMember(p)) && p.name === id;
  if (memberName || ts.isQualifiedName(p) || ts.isMetaProperty(p) || ts.isLabeledStatement(p) || ts.isBreakStatement(p) ||
    ts.isContinueStatement(p) || ts.isExportSpecifier(p) || ts.isJsxAttribute(p) || (ts.isBindingElement(p) && p.propertyName === id)) {
    return false;
  }
  for (let a = p; a; a = a.parent) if (ts.isTypeNode(a)) return false;
  return true;
}

/** The declaration a value reference reaches: { ok, decl } (decl null when none reaches it), or unsupported. */
function resolve(ts, sf, id) {
  const t = tableOf(ts, sf);
  const name = id.text;
  if (t.blockerAll) return unsupported(t.blockerAll);
  if (t.blockers.has(name)) return unsupported(t.blockers.get(name));
  const list = t.byName.get(name) || [];
  const own = list.find((d) => d.id === id);
  if (!own && !valueReference(ts, id)) return unsupported(`${name} at offset ${id.getStart(sf)} is not a value reference`);
  if (t.conflict.has(name)) return unsupported(t.conflict.get(name));
  if (own) return { ok: true, decl: own };
  const hit = list.find((d) => contains(d.region, id));
  return { ok: true, decl: hit || null };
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

/** Every executable write to the plain identifier `name` inside `scope` (default: the whole file), each with its `binds`. */
function writesTo(parsed, name, scope) {
  return guard(() => {
    const p = need(parsed);
    if (p.status !== "ok") return p;
    const { ts, sf } = p;
    if (typeof name !== "string" || !IDENTIFIER.test(name)) return unsupported("the name is not a plain identifier");
    if (scope && (typeof scope !== "object" || sourceOf(scope) !== sf)) return unsupported("the scope is not a node of this text");
    const t = tableOf(ts, sf);
    if (t.blockerAll) return unsupported(t.blockerAll);
    if (t.blockers.has(name)) return unsupported(t.blockers.get(name));
    const forms = assignForms(ts);
    const found = new Map();
    const record = (id, form) => {
      if (!found.has(id)) found.set(id, form);
    };
    const visit = (n) => {
      if (ts.isBinaryExpression(n) && forms.has(n.operatorToken.kind)) {
        targetsOf(ts, n.left, forms.get(n.operatorToken.kind), name, record);
      } else if ((ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) &&
        (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken)) {
        targetsOf(ts, n.operand, "update", name, record);
      } else if ((ts.isForInStatement(n) || ts.isForOfStatement(n)) && !ts.isVariableDeclarationList(n.initializer)) {
        targetsOf(ts, n.initializer, "for-in-of", name, record);
      } else if (ts.isVariableDeclaration(n) && !ambientNode(ts, n)) {
        const inFor = ts.isVariableDeclarationList(n.parent) && n.parent.parent && (ts.isForInStatement(n.parent.parent) || ts.isForOfStatement(n.parent.parent));
        for (const b of boundNames(ts, n.name)) {
          if (b.id.text !== name) continue;
          if (inFor) record(b.id, "for-binding");
          else if (n.initializer || b.viaDefault) record(b.id, ts.isIdentifier(n.name) ? "declaration" : "destructuring-declaration");
        }
      } else if (ts.isParameter(n) && !ambientNode(ts, n)) {
        for (const b of boundNames(ts, n.name)) {
          if (b.id.text === name && (n.initializer || b.viaDefault)) record(b.id, "parameter-default");
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
    const bounds = scope ? { pos: scope.getStart(sf), end: scope.end } : null;
    const writes = [];
    for (const [id, form] of found) {
      const start = id.getStart(sf);
      if (bounds && (start < bounds.pos || id.end > bounds.end)) continue;
      const r = resolve(ts, sf, id);
      if (r.status) return r;
      const d = r.decl;
      writes.push({
        node: id,
        start,
        end: id.end,
        form,
        declaration: DECLARATION_FORMS.has(form),
        binds: d ? { node: d.id, kind: d.kind, start: d.start } : null,
      });
    }
    writes.sort((a, b) => a.start - b.start);
    return ok({ writes });
  });
}

/** The declaration an identifier node reaches: { status:'ok', decl:{node,kind,start} | null }. */
function bindingOf(parsed, idNode) {
  return guard(() => {
    const p = need(parsed);
    if (p.status !== "ok") return p;
    if (!idNode || typeof idNode !== "object" || !p.ts.isIdentifier(idNode) || sourceOf(idNode) !== p.sf) {
      return unsupported("not an identifier of this text");
    }
    const r = resolve(p.ts, p.sf, idNode);
    if (r.status) return r;
    return ok({ decl: r.decl ? { node: r.decl.id, kind: r.decl.kind, start: r.decl.start } : null });
  });
}

/** The one function named `name` that has a body. Refused when a second candidate could be it (see the notes in the body). */
function functionBody(parsed, name) {
  return guard(() => {
    const p = need(parsed);
    if (p.status !== "ok") return p;
    const { ts } = p;
    if (typeof name !== "string") return unsupported("the name is not a string");
    const hits = [];
    const other = [];
    let unknownKey = false;
    // A member key: its text when written directly (identifier, string, number, or a computed literal), null for Symbol.x, KEY_UNKNOWN otherwise.
    const keyText = (k) => {
      if (ts.isIdentifier(k) || ts.isStringLiteral(k) || ts.isNumericLiteral(k)) return k.text;
      if (ts.isPrivateIdentifier(k)) return null;
      if (ts.isComputedPropertyName(k)) {
        const e = unparen(ts, k.expression);
        if (ts.isStringLiteral(e) || ts.isNumericLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
        if (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === "Symbol") return null;
      }
      return KEY_UNKNOWN;
    };
    const fnInit = (init) => {
      if (!init) return null;
      const e = unparen(ts, init);
      return ts.isArrowFunction(e) || ts.isFunctionExpression(e) ? e : null;
    };
    const visit = (n) => {
      if (ts.isFunctionDeclaration(n) && n.name && n.name.text === name && n.body) hits.push(n);
      else if (ts.isFunctionExpression(n) && n.name && n.name.text === name) other.push(n);
      else if ((ts.isMethodDeclaration(n) || ts.isGetAccessorDeclaration(n) || ts.isSetAccessorDeclaration(n)) && n.body) {
        const kt = keyText(n.name);
        if (kt === KEY_UNKNOWN) unknownKey = true;
        else if (kt === name) hits.push(n);
      } else if ((ts.isPropertyDeclaration(n) || ts.isPropertyAssignment(n)) && fnInit(n.initializer)) {
        const kt = keyText(n.name);
        if (kt === KEY_UNKNOWN) unknownKey = true;
        else if (kt === name) other.push(n);
      } else if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name && fnInit(n.initializer)) {
        hits.push(fnInit(n.initializer));
      }
      ts.forEachChild(n, visit);
    };
    visit(p.sf);
    if (unknownKey) return unsupported(`a computed member name that cannot be read could be ${name}`);
    if (other.length > 0) return unsupported(`${name} is also a class field, object property or named function expression`);
    if (hits.length === 0) return notFound(`no function named ${name} with a body`);
    if (hits.length > 1) return unsupported(`${hits.length} functions are named ${name}`);
    return ok({ fn: hits[0], body: hits[0].body });
  });
}

/**
 * The nearest ancestor of `node` of a kind, not crossing a function boundary. Kinds: 'function', 'loop', 'try' (a try block),
 * 'finally' (a finally block; the node is the TryStatement), 'labelled', 'block'. Any other kind is unsupported before the walk.
 */
function enclosing(node, kind) {
  return guard(() => {
    if (!ENCLOSING_KINDS.has(kind)) return unsupported(`unknown kind ${String(kind)}`);
    const q = nodeIn(node);
    if (!q.ok) return q;
    const { ts } = q;
    for (let a = node.parent, prev = node; a; prev = a, a = a.parent) {
      if (kind === "function") {
        if (isFunctionLike(ts, a)) return ok({ node: a });
        continue;
      }
      if (isFunctionLike(ts, a)) break;
      let hit;
      if (kind === "loop") hit = isLoop(ts, a);
      else if (kind === "try") hit = ts.isTryStatement(a) && a.tryBlock === prev;
      else if (kind === "finally") hit = ts.isTryStatement(a) && a.finallyBlock === prev;
      else if (kind === "labelled") hit = ts.isLabeledStatement(a);
      else hit = ts.isBlock(a);
      if (hit) return ok({ node: a });
    }
    return notFound(`no enclosing ${kind}`);
  });
}

/**
 * The return, throw, break and continue statements inside `node`, not inside a nested function. label is null when unlabelled.
 * A class static block inside `node` (outside any nested function) runs synchronously and is not traversed: unsupported.
 */
function exits(node) {
  return guard(() => {
    const q = nodeIn(node);
    if (!q.ok) return q;
    const { ts, sf } = q;
    const out = [];
    let staticBlock = false;
    const visit = (n) => {
      if (n !== node && isFunctionLike(ts, n)) {
        if (ts.isClassStaticBlockDeclaration(n)) staticBlock = true;
        return;
      }
      const at = (keyword, label) => out.push({ keyword, label, node: n, start: n.getStart(sf) });
      if (ts.isReturnStatement(n)) at("return", null);
      else if (ts.isThrowStatement(n)) at("throw", null);
      else if (ts.isBreakStatement(n)) at("break", n.label ? n.label.text : null);
      else if (ts.isContinueStatement(n)) at("continue", n.label ? n.label.text : null);
      ts.forEachChild(n, visit);
    };
    visit(node);
    if (staticBlock) return unsupported("a class static block runs synchronously here and is not traversed");
    return ok({ exits: out });
  });
}

/** The direct statements of a block, source file, module block or case/default clause, in order. */
function statements(node) {
  return guard(() => {
    const q = nodeIn(node);
    if (!q.ok) return q;
    const { ts } = q;
    if (ts.isBlock(node) || ts.isSourceFile(node) || ts.isModuleBlock(node) || ts.isCaseClause(node) || ts.isDefaultClause(node)) {
      return ok({ statements: node.statements.slice() });
    }
    return unsupported("not a statement list");
  });
}

/**
 * Calls whose callee text is exactly `calleeText`: identifiers, this., super., dotted names, and string-literal element
 * access (sys["writeText"]). `computedCallees` counts calls (and tagged templates) whose callee has no such text, so a zero
 * count is never a proof on its own.
 */
function callsTo(node, calleeText) {
  return guard(() => {
    if (typeof calleeText !== "string" || calleeText === "") return unsupported("the callee text is not a string");
    const q = nodeIn(node);
    if (!q.ok) return q;
    const { ts, sf } = q;
    const textOf = (e0) => {
      const e = unparen(ts, e0);
      if (ts.isIdentifier(e)) return e.text;
      if (e.kind === ts.SyntaxKind.ThisKeyword) return "this";
      if (e.kind === ts.SyntaxKind.SuperKeyword) return "super";
      const dotted = ts.isPropertyAccessExpression(e);
      const bracketed = ts.isElementAccessExpression(e) && (ts.isStringLiteral(e.argumentExpression) || ts.isNoSubstitutionTemplateLiteral(e.argumentExpression));
      if (!dotted && !bracketed) return null;
      const left = textOf(e.expression);
      if (left === null) return null;
      return `${left}.${dotted ? e.name.text : e.argumentExpression.text}`;
    };
    const calls = [];
    let computedCallees = 0;
    const visit = (n) => {
      if (ts.isCallExpression(n)) {
        const t = textOf(n.expression);
        if (t === null) computedCallees++;
        else if (t === calleeText) calls.push({ node: n, start: n.getStart(sf) });
      } else if (ts.isTaggedTemplateExpression(n) && textOf(n.tag) === null) computedCallees++;
      ts.forEachChild(n, visit);
    };
    visit(node);
    return ok({ count: calls.length, calls, computedCallees });
  });
}

/** Every identifier node named `name` inside `node`: a call, a property, a declaration or a label alike; never a string or comment. */
function identifierNodes(node, name) {
  return guard(() => {
    if (typeof name !== "string") return unsupported("the name is not a string");
    const q = nodeIn(node);
    if (!q.ok) return q;
    const { ts, sf } = q;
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
 * The simple structural sense only. `from`, `to` and `guardStmt` must be three different statements of ONE statement list,
 * in the order from < guard < to. Answers guarded:true when no return, throw, or break/continue that leaves the range sits in
 * a statement from `from` up to (not including) the guard. A guard that comes before `from` or after `to` is guarded:false.
 * Any other shape (different lists, the guard being the start or the operation, a static block in the range) is unsupported.
 */
function guardedBetween(from, to, guardStmt) {
  return guard(() => {
    const q = nodeIn(from);
    if (!q.ok) return q;
    const qt = nodeIn(to);
    if (!qt.ok) return qt;
    const qg = nodeIn(guardStmt);
    if (!qg.ok) return qg;
    const ts = q.ts;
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
    if (iT <= iF) return unsupported("the operation does not come after its start");
    if (iG === iF || iG === iT) return unsupported("the guard is the start or the operation itself");
    if (iG < iF || iG > iT) return ok({ guarded: false, why: "the guard does not come between the start and the operation" });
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
  ROOT,
  loadTypeScript,
  parse,
  parseFromRoot,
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
