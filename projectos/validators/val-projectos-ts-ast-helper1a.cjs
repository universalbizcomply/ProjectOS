// Validator: PROJECTOS-TS-AST-HELPER1A (contract F20, slice 1, part one)
//
// Self-test of lib/ts-ast.cjs, the shared TypeScript syntax-tree reader. Every binding case asserts WHICH declaration is
// reached (its start offset and kind), not just that some declaration exists, so a wrong target cannot pass. Named cases
// reproduce each snippet the review seats found wrong; each must now come back `unsupported` or the correct answer.
// Reads files and creates owned scratch directories only (junctions for the loader's escape tests). Calls no provider.
"use strict";
const fs = require("fs");
const path = require("path");
const A = require("./lib/ts-ast.cjs");
const { withScratch } = require("./lib/scratch.cjs");

const ROOT = path.resolve(__dirname, "..", "..");
const cases = [];
const add = (name, fn) => cases.push([name, fn]);

// ---- helpers ----
const P = (src, file = "fixture.ts") => A.parse(src, file);
// The offset of the nth occurrence of `snippet` in `src`, plus `within` (to point at a name inside the snippet).
const at = (src, snippet, within = 0, nth = 0) => {
  let i = -1;
  for (let k = 0; k <= nth; k++) i = src.indexOf(snippet, i + 1);
  if (i < 0) throw new Error(`snippet not in source: ${snippet}`);
  return i + within;
};
const W = (src, name, file) => A.writesTo(P(src, file), name);
// Expected rows [start, form, bindKind, bindStart]; bindKind null means the write binds to no declaration in the file.
const rowsOf = (r) => r.writes.map((w) => [w.start, w.form, w.binds ? w.binds.kind : null, w.binds ? w.binds.start : null]);
const expectRows = (r, rows) => {
  if (!r || r.status !== "ok") return `status ${r && r.status}: ${r && r.why}`;
  const got = JSON.stringify(rowsOf(r));
  const want = JSON.stringify(rows);
  return got === want ? null : `got ${got}, want ${want}`;
};
const expectStatus = (r, status) => (r && r.status === status ? null : `expected ${status}, got ${r && r.status}: ${r && r.why}`);
const expectUnreadable = (r, cause) => {
  if (!r || r.ok !== false || r.status !== "unreadable") return `expected unreadable, got ${r && r.status}: ${r && r.why}`;
  return cause === undefined || r.cause === cause ? null : `expected cause ${cause}, got ${r.cause}`;
};
const expectBinds = (r, kind, start) => {
  if (!r || r.status !== "ok") return `status ${r && r.status}: ${r && r.why}`;
  if (!r.decl) return `expected a declaration (${kind}@${start}), got none`;
  if (r.decl.kind !== kind || r.decl.start !== start) return `expected ${kind}@${start}, got ${r.decl.kind}@${r.decl.start}`;
  return null;
};
const expectNoDecl = (r) => (r && r.status === "ok" && r.decl === null ? null : `expected ok with no declaration, got ${r && r.status}: ${r && JSON.stringify(r.decl || r.why)}`);
const identsNamed = (p, name) => {
  const r = A.identifierNodes(p.sf, name);
  return r.status === "ok" ? r.nodes.map((n) => n.node) : [];
};
const bodyStmts = (p, fnIndex = 0) => p.sf.statements[fnIndex].body.statements;
const tail = (p, i) => identsNamed(p, "x")[i];

// ---- loader (C1) ----
const stubPackage = (dir, version, main = "lib/typescript.js", libSource = "module.exports = {};\n") => {
  fs.mkdirSync(path.join(dir, "lib"), { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "typescript", version, main }));
  fs.writeFileSync(path.join(dir, "lib", "typescript.js"), libSource);
};
// A compiler stub that passes the version and entry checks, so the test reaches the parser-version and probe checks.
const COMPILER_STUB = (version, diagnostics) =>
  `module.exports = { version: ${JSON.stringify(version)}, ScriptKind: { TS: 3 }, SyntaxKind: {}, ScriptTarget: { Latest: 99 },
  createSourceFile: () => ({ parseDiagnostics: ${diagnostics} }) };\n`;
const junction = (target, link) => {
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.symlinkSync(target, link, "junction");
};

add("loader: the agent's TypeScript loads from projectos/agent/node_modules and is major 5", () => {
  const r = A.loadTypeScript(A.ROOT);
  if (!r.ok) return `not loaded: ${r.why}`;
  return /^5\.\d+\.\d+/.test(r.version) ? null : `version ${r.version} is not major 5`;
});
add("loader: a root with no node_modules is unreadable (loader), with an actionable message", () =>
  withRoot((root) => {
    const r = A.parseFromRoot(root, "const x = 1;", "a.ts");
    return expectUnreadable(r, "loader") || (/npm ci/.test(r.why) ? null : `no install hint: ${r.why}`);
  }));
add("loader: projectos/agent/node_modules as a junction to an outside folder is refused (GF20-01)", () =>
  withScratch("ts-ast", (base) => {
    const outside = path.join(base, "outside", "node_modules");
    stubPackage(path.join(outside, "typescript"), "5.9.3");
    const repo = path.join(base, "repo");
    junction(outside, path.join(repo, "projectos", "agent", "node_modules"));
    const r = A.parseFromRoot(repo, "const x = 1;", "a.ts");
    return expectUnreadable(r, "loader") || (/outside/.test(r.why) ? null : `refusal does not name the escape: ${r.why}`);
  }));
add("loader: a projectos folder that is a junction to outside the repository is refused", () =>
  withScratch("ts-ast", (base) => {
    const elsewhere = path.join(base, "elsewhere", "projectos");
    stubPackage(path.join(elsewhere, "agent", "node_modules", "typescript"), "5.9.3");
    const repo = path.join(base, "repo");
    fs.mkdirSync(repo, { recursive: true });
    junction(elsewhere, path.join(repo, "projectos"));
    const r = A.parseFromRoot(repo, "const x = 1;", "a.ts");
    return expectUnreadable(r, "loader");
  }));
add("loader: the typescript package as a junction to outside its folder is refused", () =>
  withScratch("ts-ast", (base) => {
    const outsidePkg = path.join(base, "outside-pkg");
    stubPackage(outsidePkg, "5.9.3");
    const repo = path.join(base, "repo");
    const nm = path.join(repo, "projectos", "agent", "node_modules");
    fs.mkdirSync(nm, { recursive: true });
    junction(outsidePkg, path.join(nm, "typescript"));
    const r = A.parseFromRoot(repo, "const x = 1;", "a.ts");
    return expectUnreadable(r, "loader") || (/outside/.test(r.why) ? null : `refusal does not name the escape: ${r.why}`);
  }));
add("loader: a compiler entry that resolves outside its package is refused", () =>
  withScratch("ts-ast", (base) => {
    const repo = path.join(base, "repo");
    const pkg = path.join(repo, "projectos", "agent", "node_modules", "typescript");
    stubPackage(pkg, "5.9.3", path.relative(pkg, path.join(base, "escape.js")).split(path.sep).join("/"));
    fs.writeFileSync(path.join(base, "escape.js"), "module.exports = {};\n");
    const r = A.parseFromRoot(repo, "const x = 1;", "a.ts");
    return expectUnreadable(r, "loader") || (/outside/.test(r.why) ? null : `refusal does not name the escape: ${r.why}`);
  }));
add("loader: package version '5e0' is refused (only a plain major-5 form passes)", () =>
  withScratch("ts-ast", (base) => {
    const repo = path.join(base, "repo");
    stubPackage(path.join(repo, "projectos", "agent", "node_modules", "typescript"), "5e0");
    const r = A.parseFromRoot(repo, "const x = 1;", "a.ts");
    return expectUnreadable(r, "loader") || (/major 5/.test(r.why) ? null : `refused for another reason: ${r.why}`);
  }));
add("loader: package version 6.0.0 is refused", () =>
  withScratch("ts-ast", (base) => {
    const repo = path.join(base, "repo");
    stubPackage(path.join(repo, "projectos", "agent", "node_modules", "typescript"), "6.0.0");
    const r = A.parseFromRoot(repo, "const x = 1;", "a.ts");
    return expectUnreadable(r, "loader") || (/major 5/.test(r.why) ? null : `refused for another reason: ${r.why}`);
  }));

// A root with no node_modules at all (a fresh empty folder).
function withRoot(fn) {
  return withScratch("ts-ast", (base) => {
    const root = path.join(base, "empty-root");
    fs.mkdirSync(root, { recursive: true });
    return fn(root);
  });
}

// ---- parse and input (C2) ----
add("parse: a syntax error is unreadable (syntax), never a partial tree", () => expectUnreadable(P("let = ;"), "syntax"));
add("parse: an unterminated string is unreadable (syntax)", () => expectUnreadable(P('const s = "unterminated'), "syntax"));
add("parse: a non-string text is unreadable (input)", () => expectUnreadable(A.parse(42, "a.ts"), "input"));
add("parse: an unsupported file kind is unreadable (input)", () => expectUnreadable(A.parse("let x;", "a.py"), "input"));
add("input: a PARSE RESULT given where a node is expected is unsupported, never ok with zero results (seat G2)", () => {
  const p = P("sys.writeText(1);");
  return expectStatus(A.callsTo(p, "sys.writeText"), "unsupported");
});
add("input: an unreadable parse result given to callsTo is unreadable, never ok 0 (seat G2)", () =>
  expectUnreadable(A.callsTo(P('const s = "unterminated'), "sys.writeText"), "syntax"));
add("input: an unreadable parse result given to identifierNodes is unreadable (seat G2)", () =>
  expectUnreadable(A.identifierNodes(P('const s = "unterminated'), "x"), "syntax"));
add("input: a parse result given to bindingOf instead of an identifier is unsupported", () =>
  expectStatus(A.bindingOf(P("let x = 0; x;"), P("let x = 0; x;")), "unsupported"));
add("input: a plain object is not a node for exits, enclosing, statements and guardedBetween", () => {
  const fake = { foo: 1 };
  return expectStatus(A.exits(fake), "unsupported") || expectStatus(A.enclosing(fake, "loop"), "unsupported") ||
    expectStatus(A.statements(fake), "unsupported") || expectStatus(A.guardedBetween(fake, fake, fake), "unsupported");
});
add("input: enclosing with an unknown kind is unsupported before the walk (seat G-11)", () => {
  const p = P("const f = () => x;");
  return expectStatus(A.enclosing(identsNamed(p, "x")[0], "bogus"), "unsupported");
});
add("input: writesTo with a scope that is not a node of this text is unsupported", () =>
  expectStatus(A.writesTo(P("x = 1;"), "x", { kind: 1, pos: 0, end: 1 }), "unsupported"));
add("input: functionBody of an unreadable parse is unreadable", () => expectUnreadable(A.functionBody(P("function f() {"), "f"), "syntax"));

// ---- memo (C7) ----
add("memo: two texts that differ only in an isolated surrogate never share a tree (seat GF20-11)", () => {
  const t1 = "const s = '" + String.fromCharCode(0xd800) + "';";
  const t2 = "const s = '" + String.fromCharCode(0xd801) + "';";
  const a = P(t1);
  const b = P(t2);
  if (a.sf.text !== t1) return "first parse does not hold its own text";
  if (b.sf.text !== t2) return "second parse returned the first text's tree";
  return a.sf !== b.sf ? null : "two texts share one tree";
});
add("memo: a one-character edit is a different text and gets its own tree", () => {
  const t1 = "let x = 1;\nx = 2;\n";
  const t2 = "let x = 1;\nx = 3;\n";
  const a = P(t1);
  const b = P(t2);
  return b.sf.text === t2 && a.sf.text === t1 && a.sf !== b.sf ? null : "an edited text got the pristine tree";
});
add("memo: an identical text returns the same parse (the cache is used)", () => {
  const t = "let memoSame = 1;";
  return P(t).sf === P(t).sf ? null : "identical text was re-parsed";
});
add("memo: bounded by entry count and by characters after 40 distinct texts", () => {
  for (let i = 0; i < 40; i++) P(`const bound${i} = ${i};`);
  const s = A.cacheStats();
  if (s.entries > s.maxEntries) return `entries ${s.entries} exceed ${s.maxEntries}`;
  if (s.chars > s.maxChars) return `chars ${s.chars} exceed ${s.maxChars}`;
  return null;
});

// ---- ambient (C3) ----
add("ambient: `declare const x = 1;` is not an executable write", () => expectRows(W("declare const x = 1;", "x"), []));
add("ambient: `declare namespace N { var x = 1; }` is not an executable write", () => expectRows(W("declare namespace N { var x = 1; }", "x"), []));
add("ambient: `declare module \"m\" { var x = 1; }` is not an executable write", () => expectRows(W('declare module "m" { var x = 1; }', "x"), []));
add("ambient: a declaration file's `declare const x` is not a write", () => expectRows(W("declare const x = 1;", "x", "types.d.ts"), []));
add("ambient: an ordinary `let x = 1;` in the same file is still a write", () =>
  expectRows(W("declare const y = 1; let x = 1;", "x"), [[at("declare const y = 1; let x = 1;", "x = 1", 0), "declaration", "let", at("declare const y = 1; let x = 1;", "x = 1", 0)]]));

// ---- writes: forms (named phantoms and each form) ----
add("forms: every write form the helper promises, one per statement", () => {
  const src = "let x; x = 1; x += 2; x ||= 3; x++; --x; [x] = [4]; ({ x } = o); for (x of a) {}";
  const r = W(src, "x");
  const got = r.writes.map((w) => w.form).sort().join(",");
  const want = ["assign", "compound", "destructuring-assign", "destructuring-assign", "for-in-of", "logical", "update", "update"].sort().join(",");
  return r.status !== "ok" ? `status ${r.status}: ${r.why}` : got === want ? null : `forms ${got}`;
});
add("forms: a parameter default is a parameter-default write (its own file, no other x)", () => {
  const src = "function g(x = 1) {}";
  return expectRows(W(src, "x"), [[at(src, "x = 1"), "parameter-default", "param", at(src, "x = 1")]]);
});
add("forms: a declaration without an initialiser is not a write", () => expectRows(W("let x; var y;", "x"), []));
add("forms: a destructuring default in a declaration is a destructuring-declaration write", () => {
  const src = "const { x = 1 } = o;";
  return expectRows(W(src, "x"), [[at(src, "x = 1"), "destructuring-declaration", "const", at(src, "x = 1")]]);
});
add("forms: a for-of loop declaration is a for-binding write", () => {
  const src = "for (const x of a) {}";
  return expectRows(W(src, "x"), [[at(src, "x of"), "for-binding", "const", at(src, "x of")]]);
});
add("phantom: comments, strings and template text are never writes (C7-D7, C7-R1)", () =>
  expectRows(W('// x = 1\nconst s = "x = 2"; /* x = 3 */ const t = `x = 4`;', "x"), []));
add("phantom: a property write or an object key is not a write to x", () => expectRows(W("o.x = 1; const k = { x: 2 };", "x"), []));
add("phantom: a type position is not a write", () => expectRows(W("type T = { x: number }; let y: T;", "x"), []));

// ---- writes: ordering (kills the source-order sort mutation) ----
add("order: writes come back in source order when a later target is found first (kills the sort mutation)", () => {
  const src = "let x=0; const a=[0,0]; [a[x=1], x]=[2,3];";
  const r = W(src, "x");
  if (r.status !== "ok") return `status ${r.status}: ${r.why}`;
  const starts = r.writes.map((w) => w.start);
  const sorted = starts.slice().sort((p, q) => p - q);
  if (JSON.stringify(starts) !== JSON.stringify(sorted)) return `not in source order: ${JSON.stringify(starts)}`;
  return JSON.stringify(r.writes.map((w) => w.form)) === JSON.stringify(["declaration", "assign", "destructuring-assign"]) ? null : `forms ${JSON.stringify(r.writes.map((w) => w.form))}`;
});

// ---- binding: the declaration reached (start offset asserted) ----
add("binding: a var in a nested block of a function is hoisted to the function (asserted, not inferred)", () => {
  const src = "function f() { { var x = 1; } x = 2; }";
  const declAt = at(src, "x = 1", 0);
  return expectRows(W(src, "x"), [
    [declAt, "declaration", "var", declAt],
    [at(src, "x = 2"), "assign", "var", declAt],
  ]);
});
add("binding: a let in a block does not reach a write after the block (global, binds null)", () => {
  const src = "function f() { if (a) { let x = 1; } x = 2; }";
  return expectRows(W(src, "x"), [
    [at(src, "x = 1"), "declaration", "let", at(src, "x = 1")],
    [at(src, "x = 2"), "assign", null, null],
  ]);
});
add("binding: a parameter default does not see a body declaration (single declaration, ok)", () => {
  const src = "function f(a = (x = 1)) { let x = 2; }";
  return expectRows(W(src, "x"), [
    [at(src, "x = 1"), "assign", null, null],
    [at(src, "x = 2"), "declaration", "let", at(src, "x = 2")],
  ]);
});
add("binding: a parameter default write binds to the outer declaration when the body has none (ok)", () => {
  const src = "let x = 0; function f(a = (x = 1)) { return a; }";
  return expectRows(W(src, "x"), [
    [at(src, "x = 0"), "declaration", "let", at(src, "x = 0")],
    [at(src, "x = 1"), "assign", "let", at(src, "x = 0")],
  ]);
});
add("seat GF20-06: `let x=0; function f(a=(x=1)) { var x=2; }` is unsupported, not bound to the body var", () =>
  expectStatus(W("let x = 0; function f(a = (x = 1)) { var x = 2; }", "x"), "unsupported"));
add("seat GF20-06: `let x=0; function f(p=(x=1)){ let x=2; return p; }` is unsupported", () =>
  expectStatus(W("let x = 0; function f(p = (x = 1)) { let x = 2; return p; }", "x"), "unsupported"));
add("seat: named function expression shadows the outer name (`function x`) -> unsupported", () =>
  expectStatus(W("let x = 0; const f = function x() { x = 1; };", "x"), "unsupported"));
add("seat: named class expression shadows the outer name (`class x`) -> unsupported", () =>
  expectStatus(W("let x = 0; const C = class x { m() { x = 1; } };", "x"), "unsupported"));
add("binding: a named function expression alone binds its own name (asserted start)", () => {
  const src = "const f = function x() { x = 1; };";
  const r = bindingWrite(src, "x", 0);
  return expectBinds(r, "named-function-expression", at(src, "x()")) ;
});
add("binding: a named class expression alone binds its own name (asserted start)", () => {
  const src = "const C = class x { m() { x = 1; } };";
  return expectBinds(bindingWrite(src, "x", 0), "named-class-expression", at(src, "x {"));
});
add("seat GF20-07: `namespace Outer { let x; namespace Inner { var x; x = 2; } }` -> unsupported", () =>
  expectStatus(W("namespace Outer { let x = 0; namespace Inner { var x = 1; x = 2; } }", "x"), "unsupported"));
add("seat GF20-07: `var x=0; namespace N { var x=1; x=2; } x=3;` -> unsupported", () =>
  expectStatus(W("var x = 0; namespace N { var x = 1; x = 2; } x = 3;", "x"), "unsupported"));
add("binding: a namespace var does not reach the top level (asserted: global, binds null)", () => {
  const src = "namespace N { var x = 1; } x = 2;";
  return expectRows(W(src, "x"), [
    [at(src, "x = 1"), "declaration", "var", at(src, "x = 1")],
    [at(src, "x = 2"), "assign", null, null],
  ]);
});
add("seat GF20-03: `import type { x }` shadowing a value `let x` -> unsupported (the erased import is not the binding)", () =>
  expectStatus(W('import type { x } from "./t"; let x: x = 1; x = 2;', "x"), "unsupported"));
add("binding: a type-only import alone is a declaration the write reaches (asserted)", () => {
  const src = 'import type { x } from "./t"; x = 2;';
  return expectBinds(bindingWrite(src, "x", 1), "import", at(src, "x }"));
});
add("seat: a sloppy block function of the name refuses writes and bindings (`if (a) { function x() {} } x;`)", () => {
  const src = "let x = 0; if (a) { function x() {} } x;";
  const p = P(src);
  return expectStatus(A.writesTo(p, "x"), "unsupported") || expectStatus(A.bindingOf(p, identsNamed(p, "x").pop()), "unsupported");
});
add("seat GF20-04: `function f(flag){ if(flag){ function x(){} } return x; }` bindingOf is unsupported", () => {
  const p = P("function f(flag) { if (flag) { function x() {} } return x; }");
  return expectStatus(A.bindingOf(p, identsNamed(p, "x").pop()), "unsupported");
});
add("seat GF20-04: `var x=0; with({x:1}){ x=2; }` writes and bindingOf are unsupported", () => {
  const p = P("var x = 0; with ({ x: 1 }) { x = 2; }");
  return expectStatus(A.writesTo(p, "x"), "unsupported") || expectStatus(A.bindingOf(p, identsNamed(p, "x")[0]), "unsupported");
});
add("binding: a with statement makes an unrelated name unsupported too (refuse the file, not the name)", () => {
  const p = P("let y = 0; with (o) { y; }");
  return expectStatus(A.bindingOf(p, identsNamed(p, "y")[1]), "unsupported");
});
add("seat GF20-05: `const kept=true; const result={kept:false}; if(result.kept){}` property name is unsupported", () => {
  const p = P("const kept = true; const result = { kept: false }; if (result.kept) {}");
  const ids = identsNamed(p, "kept");
  return expectStatus(A.bindingOf(p, ids[1]), "unsupported") || expectStatus(A.bindingOf(p, ids[2]), "unsupported");
});
add("seat: a property access `obj.x` is not a binding reference (unsupported)", () => {
  const p = P("let x = 0;\nconst y = obj.x;");
  return expectStatus(A.bindingOf(p, identsNamed(p, "x")[1]), "unsupported");
});
add("seat: a label is not a binding reference (unsupported)", () => {
  const p = P("let x = 0; x: for (;;) { break x; }");
  return expectStatus(A.bindingOf(p, identsNamed(p, "x")[1]), "unsupported");
});
add("seat: a type reference is not a binding reference (unsupported)", () => {
  const p = P("let x = 0; type T = x;");
  return expectStatus(A.bindingOf(p, identsNamed(p, "x")[1]), "unsupported");
});
add("binding: a shorthand property value is a value reference (binds the let, asserted)", () => {
  const src = "let x = 0; const o = { x };";
  const p = P(src);
  return expectBinds(A.bindingOf(p, identsNamed(p, "x")[1]), "let", at(src, "x = 0"));
});
add("binding: the reference in a for loop binds the loop's let, not an outer name (asserted)", () => {
  const src = "function f() { for (let i = 0; i < 1; i++) { i; } }";
  const p = P(src);
  return expectBinds(A.bindingOf(p, identsNamed(p, "i")[2]), "let", at(src, "i = 0"));
});
add("binding: a catch parameter binds the catch (asserted)", () => {
  const src = "try {} catch (e) { e; }";
  const p = P(src);
  return expectBinds(A.bindingOf(p, identsNamed(p, "e")[1]), "catch", at(src, "e)"));
});
add("binding: a destructured const binds to its element name, not its property name (asserted)", () => {
  const src = "const { a: x, b = 2 } = o; x;";
  const p = P(src);
  return expectBinds(A.bindingOf(p, identsNamed(p, "x")[1]), "const", at(src, "x, b"));
});
add("binding: a class declaration binds its name (asserted)", () => {
  const src = "class C {} C;";
  const p = P(src);
  return expectBinds(A.bindingOf(p, identsNamed(p, "C")[1]), "class", at(src, "C {"));
});
add("binding: an enum member reference binds to the member (asserted)", () => {
  const src = "enum E { a = 1, b = a }";
  const p = P(src);
  return expectBinds(A.bindingOf(p, identsNamed(p, "a")[1]), "enum-member", at(src, "a = 1"));
});
add("seat: an enum member that shares a name with an outer let -> unsupported", () =>
  expectStatus(A.bindingOf(P("let x = 0; enum E { x = 1, y = x }"), identsNamed(P("let x = 0; enum E { x = 1, y = x }"), "x")[2]), "unsupported"));
add("binding: a parameter reached through the body is that parameter (asserted)", () => {
  const src = "function f<T>(v: T) { return v; }";
  const p = P(src);
  return expectBinds(A.bindingOf(p, identsNamed(p, "v")[1]), "param", at(src, "v: T"));
});
add("binding: a type parameter in a type position is unsupported (not a value reference)", () => {
  const src = "function f<T>(v: T) { return v; }";
  const p = P(src);
  return expectStatus(A.bindingOf(p, identsNamed(p, "T")[1]), "unsupported");
});
add("binding: an import-equals name binds (asserted)", () => {
  const src = "import a = N.b; a;";
  const p = P(src);
  return expectBinds(A.bindingOf(p, identsNamed(p, "a")[1]), "import-equals", at(src, "a = N"));
});
add("binding: a namespace name binds (asserted)", () => {
  const src = "namespace N { export const v = 1; } N;";
  const p = P(src);
  return expectBinds(A.bindingOf(p, identsNamed(p, "N")[1]), "namespace", at(src, "N {"));
});
add("binding: a reference with no declaration anywhere is ok with no declaration (global)", () => {
  const p = P("y = 1;");
  return expectNoDecl(A.bindingOf(p, identsNamed(p, "y")[0]));
});
add("binding: a non-identifier passed to bindingOf is unsupported", () => expectStatus(A.bindingOf(P("x;"), A.parse("x;", "a.ts").sf.statements[0]), "unsupported"));
add("binding: the writes' own binds name the declaration (identity asserted on a shadow-free file)", () => {
  const src = "let k = 0;\nk = 1;";
  return expectRows(W(src, "k"), [
    [at(src, "k = 0"), "declaration", "let", at(src, "k = 0")],
    [at(src, "k = 1"), "assign", "let", at(src, "k = 0")],
  ]);
});
add("binding: a single declaration reached only from inside its own function (identity asserted)", () => {
  const src = "function f() { let q = 1; q = 2; }";
  return expectRows(W(src, "q"), [
    [at(src, "q = 1"), "declaration", "let", at(src, "q = 1")],
    [at(src, "q = 2"), "assign", "let", at(src, "q = 1")],
  ]);
});
add("seat: `namespace N { function x() {} x = 1 as any; }` binds the write to the namespace's function (plain site, ok)", () => {
  const src = "namespace N { function x() {} x = 1 as any; }";
  return expectRows(W(src, "x"), [[at(src, "x = 1"), "assign", "function", at(src, "x() {}")]]);
});
add("shadowing: a nested declaration with the same name -> unsupported (the cut-down rule)", () =>
  expectStatus(W("let x = 0; { let x = 1; x = 2; }", "x"), "unsupported"));
add("shadowing: a for-loop let next to an outer let -> unsupported", () =>
  expectStatus(W("let x = 0; for (let x = 0; x < 1; x++) {}", "x"), "unsupported"));
add("shadowing: a catch parameter that reuses an outer name -> unsupported", () =>
  expectStatus(W("let e = 0; try {} catch (e) { e = 1; }", "e"), "unsupported"));

// bindingOf-based write lookup: the write at the nth occurrence of the name, with its binds.
function bindingWrite(src, name, nth) {
  const p = P(src);
  const ids = identsNamed(p, name);
  return A.bindingOf(p, ids[nth]);
}

// ---- functionBody (C4) ----
const bodyOf = (src, name) => A.functionBody(P(src), name);
add("seat GF20-09: `class A{check(){}} class B{[\"check\"](){}}` is unsupported (2 functions)", () =>
  expectStatus(bodyOf('class A { check() {} } class B { ["check"]() {} }', "check"), "unsupported"));
add("functionBody: a single declaration is found with its body's identity (asserted)", () => {
  const src = "function check() { return 1; }";
  const r = bodyOf(src, "check");
  return r.status === "ok" && r.body.getStart(r.fn.getSourceFile()) === at(src, "{ return") ? null : `status ${r.status}: ${r.why}`;
});
add("functionBody: an arrow bound to a const is found (asserted)", () => {
  const r = bodyOf("const check = () => 1;", "check");
  return r.status === "ok" ? null : `status ${r.status}: ${r.why}`;
});
add("functionBody: an overload signature without a body is ignored (one function, ok)", () => {
  const r = bodyOf("function check(a: number): void; function check(a: any) {}", "check");
  return r.status === "ok" ? null : `status ${r.status}: ${r.why}`;
});
add("functionBody: a name with no function is not-found", () => expectStatus(bodyOf("function other() {}", "check"), "not-found"));
add("seat GF20-09 variant: a class field arrow with the same name -> unsupported", () =>
  expectStatus(bodyOf("function check() {} class C { check = () => {}; }", "check"), "unsupported"));
add("seat: an object property arrow with the same name -> unsupported", () =>
  expectStatus(bodyOf("function f() {} const o = { f: () => 1 };", "f"), "unsupported"));
add("seat: a named function expression with the same name -> unsupported", () =>
  expectStatus(bodyOf("function g() {} arr.map(function g() {});", "g"), "unsupported"));
add("functionBody: a computed method whose key cannot be read could be the name -> unsupported", () =>
  expectStatus(bodyOf("class A { [k]() {} check() {} }", "check"), "unsupported"));
add("functionBody: a Symbol-keyed method cannot be the name (ok, one function)", () => {
  const r = bodyOf("class A { [Symbol.iterator]() {} check() {} }", "check");
  return r.status === "ok" ? null : `status ${r.status}: ${r.why}`;
});

// ---- enclosing, exits, statements (C2, C5) ----
add("enclosing: a loop encloses a statement in its body (asserted kind)", () => {
  const src = "for (;;) { a(); }";
  const p = P(src);
  const r = A.enclosing(p.sf.statements[0].statement.statements[0], "loop");
  return r.status === "ok" && r.node.kind === p.ts.SyntaxKind.ForStatement ? null : `status ${r.status}: ${r.why}`;
});
add("enclosing: a function does not let a loop outside it count (crosses no function boundary)", () => {
  const p = P("for (;;) { const f = () => { a(); }; }");
  const inner = identsNamed(p, "a")[0];
  return expectStatus(A.enclosing(inner, "loop"), "not-found");
});
add("enclosing: a finally block is found, a try block is not (asserted)", () => {
  const p = P("try { } finally { a(); }");
  const id = identsNamed(p, "a")[0];
  return expectStatus(A.enclosing(id, "try"), "not-found") || (A.enclosing(id, "finally").status === "ok" ? null : "finally not found");
});
add("exits: return, throw, break and continue are listed with labels (asserted)", () => {
  const p = P("function f() { lbl: for (;;) { break lbl; continue; } return 1; throw e; }");
  const body = p.sf.statements[0].body;
  const r = A.exits(body);
  const kw = r.exits.map((e) => `${e.keyword}:${e.label || ""}`).join("|");
  return kw === "break:lbl|continue:|return:|throw:" ? null : `got ${kw}`;
});
add("exits: a nested function's return is not an exit of the outer block", () => {
  const p = P("function f() { const g = () => { return 1; }; }");
  const r = A.exits(p.sf.statements[0].body);
  return r.status === "ok" && r.exits.length === 0 ? null : `got ${r.status}`;
});
add("statements: a block's statements in order (asserted count and first)", () => {
  const p = P("{ a(); b(); }");
  const r = A.statements(p.sf.statements[0]);
  return r.status === "ok" && r.statements.length === 2 && /a\(\)/.test(r.statements[0].getText()) ? null : `status ${r.status}`;
});

// guardedBetween (C5)
const gb = (src) => {
  const p = P(src);
  const s = bodyStmts(p);
  return { p, s };
};
add("guard: a guard between the start and the operation is guarded (ok true)", () => {
  const { s } = gb("function f() { a(); g(); b(); }");
  const r = A.guardedBetween(s[0], s[2], s[1]);
  return r.status === "ok" && r.guarded === true ? null : `got ${r.status} ${r.guarded}`;
});
add("seat GF20-10: guard === from (`guardedBetween(s[0], s[1], s[0])`) is unsupported, never guarded", () => {
  const { s } = gb("function f() { if (c) return; b(); }");
  return expectStatus(A.guardedBetween(s[0], s[1], s[0]), "unsupported");
});
add("guard: a guard that comes after the operation is not guarding (ok false)", () => {
  const { s } = gb("function f() { a(); b(); g(); }");
  const r = A.guardedBetween(s[0], s[1], s[2]);
  return r.status === "ok" && r.guarded === false ? null : `got ${r.status} ${r.guarded}`;
});
add("guard: a guard before the start is not guarding (ok false)", () => {
  const { s } = gb("function f() { g(); a(); b(); }");
  const r = A.guardedBetween(s[1], s[2], s[0]);
  return r.status === "ok" && r.guarded === false ? null : `got ${r.status} ${r.guarded}`;
});
add("guard: a return in the range skips the guard (ok false)", () => {
  const { s } = gb("function f() { a(); if (c) return; g(); b(); }");
  const r = A.guardedBetween(s[0], s[3], s[2]);
  return r.status === "ok" && r.guarded === false ? null : `got ${r.status} ${r.guarded}`;
});
add("guard: a break inside a loop in the range stays inside it (guarded ok true)", () => {
  const { s } = gb("function f() { a(); for (;;) { break; } g(); b(); }");
  const r = A.guardedBetween(s[0], s[3], s[2]);
  return r.status === "ok" && r.guarded === true ? null : `got ${r.status} ${r.guarded}`;
});
add("seat GF20-08 (C5): a class static block that throws in the range -> unsupported", () => {
  const { s } = gb("function f() { a(); class C { static { throw new Error('skip'); } } guard(); b(); }");
  return expectStatus(A.guardedBetween(s[0], s[3], s[2]), "unsupported");
});
add("guard: statements in different lists are unsupported", () => {
  const p = P("function f() { a(); } function g() { b(); c(); }");
  const x = bodyStmts(p, 0)[0];
  const y = bodyStmts(p, 1)[0];
  return expectStatus(A.guardedBetween(x, y, y), "unsupported");
});
add("kills the !L mutation: three unbraced if statements are unsupported, not an internal error", () => {
  const p = P("function f(a, b, c) { if (a) s1(); if (b) s2(); if (c) s3(); }");
  const st = bodyStmts(p);
  const t1 = st[0].thenStatement;
  const t2 = st[1].thenStatement;
  const t3 = st[2].thenStatement;
  return expectStatus(A.guardedBetween(t1, t3, t2), "unsupported");
});

// callsTo (C6)
add("calls: this. and super. callees are recognised (asserted count, not zero)", () => {
  const p = P("class C { m() { this.w(1); super.w(2); } }");
  const a = A.callsTo(p.sf, "this.w");
  const b = A.callsTo(p.sf, "super.w");
  return a.count === 1 && b.count === 1 ? null : `this.w ${a.count}, super.w ${b.count}`;
});
add("calls: a string-literal element access matches the dotted name (sys[\"writeText\"])", () => {
  const p = P('sys["writeText"](1); sys.writeText(2);');
  const r = A.callsTo(p.sf, "sys.writeText");
  return r.count === 2 ? null : `count ${r.count}`;
});
add("calls: computed callees are counted, so a zero is never a proof on its own (C6)", () => {
  const p = P("f()(); a[k](); sys.writeText(1);");
  const r = A.callsTo(p.sf, "sys.writeText");
  return r.count === 1 && r.computedCallees === 2 ? null : `count ${r.count}, computedCallees ${r.computedCallees}`;
});
add("calls: a parenthesised callee and an optional call are recognised", () => {
  const p = P("(sys.writeText)(1); sys?.writeText(2);");
  return A.callsTo(p.sf, "sys.writeText").count === 2 ? null : "missed a call";
});
add("identifiers: every occurrence is listed, property and key included (documented, not a binding)", () => {
  const p = P("let x; obj.x; const o = { x: 1 };");
  return A.identifierNodes(p.sf, "x").nodes.length === 3 ? null : `count ${A.identifierNodes(p.sf, "x").nodes.length}`;
});

// ---- reformatting: expected forms, not answer-equals-answer ----
add("reformatting: the same write forms and reached declarations under spacing and line changes", () => {
  const variants = ["let x=0;x=1;", "let   x = 0 ;\n\n  x = 1 ;", "let x = (0);\nx=1"];
  for (const v of variants) {
    const r = W(v, "x");
    const rows = rowsOf(r);
    const declStart = v.indexOf("x");
    const assignStart = v.lastIndexOf("x");
    const want = [[declStart, "declaration", "let", declStart], [assignStart, "assign", "let", declStart]];
    if (JSON.stringify(rows) !== JSON.stringify(want)) return `${JSON.stringify(v)} gave ${JSON.stringify(rows)}`;
  }
  return null;
});

// ---- loader and parser checks, each with a stub that passes every earlier check ----
add("loader: a package that says 5 whose compiler reports version 6 is refused (the parser's own version)", () =>
  withScratch("ts-ast", (base) => {
    const repo = path.join(base, "repo");
    stubPackage(path.join(repo, "projectos", "agent", "node_modules", "typescript"), "5.0.0", "lib/typescript.js", COMPILER_STUB("6.0.0", "[{}]"));
    const r = A.parseFromRoot(repo, "const x = 1;", "a.ts");
    return expectUnreadable(r, "loader") || (/not a TypeScript 5 compiler/.test(r.why) ? null : `refused for another reason: ${r.why}`);
  }));
add("loader: a compiler that reports no syntax diagnostics at all is refused (the probe)", () =>
  withScratch("ts-ast", (base) => {
    const repo = path.join(base, "repo");
    stubPackage(path.join(repo, "projectos", "agent", "node_modules", "typescript"), "5.0.0", "lib/typescript.js", COMPILER_STUB("5.0.0", "[]"));
    const r = A.parseFromRoot(repo, "const x = 1;", "a.ts");
    return expectUnreadable(r, "loader") || (/syntax errors as diagnostics/.test(r.why) ? null : `refused for another reason: ${r.why}`);
  }));
// ---- parse and input ----
add("input: a fake parse result (status ok, no tree) given to writesTo is unreadable (input), not an internal error", () =>
  expectUnreadable(A.writesTo({ status: "ok" }, "x"), "input"));
add("input: a fake node (a SourceFile kind with no position) is not a node (unsupported, never ok with zero results)", () => {
  const ts = A.loadTypeScript().ts;
  return expectStatus(A.callsTo({ kind: ts.SyntaxKind.SourceFile }, "x"), "unsupported");
});
add("input: a detached node (no source file above it) is unsupported", () => {
  const ts = A.loadTypeScript().ts;
  return expectStatus(A.identifierNodes(ts.factory.createIdentifier("x"), "x"), "unsupported");
});
add("input: writesTo with a name that is not an identifier is unsupported (not ok with no writes)", () =>
  expectStatus(A.writesTo(P("x = 1;"), "a.b"), "unsupported"));
add("input: a bogus name passed to functionBody is unsupported", () => expectStatus(A.functionBody(P("function f() {}"), 42), "unsupported"));
// ---- memo bound by characters (the entry-count bound alone does not cover it) ----
add("memo: a single text longer than the character bound is not kept in the memo", () => {
  A.clearCache();
  const big = "/*" + "a".repeat(8000001) + "*/ const z = 1;";
  const r = P(big);
  const s = A.cacheStats();
  if (r.status !== "ok") return `status ${r.status}: ${r.why}`;
  return s.chars <= s.maxChars ? null : `memo holds ${s.chars} characters against a bound of ${s.maxChars}`;
});
// ---- ambient, blockers, and reference positions ----
add("ambient: a parameter default inside `declare function` is not an executable write", () => expectRows(W("declare function f(x = 1): void;", "x"), []));
add("blocker: a direct eval refuses writes and bindings for the whole file", () => {
  const p = P('eval("var x = 2"); let x = 0; x = 1;');
  return expectStatus(A.writesTo(p, "x"), "unsupported") || expectStatus(A.bindingOf(p, identsNamed(p, "x")[2]), "unsupported");
});
add("valueReference: a qualified-name left part (N in N.b) is not a value reference", () => {
  const p = P("let N = 0; import a = N.b;");
  return expectStatus(A.bindingOf(p, identsNamed(p, "N")[1]), "unsupported");
});
add("valueReference: a binding element's property name (a in {a: x}) is not a value reference", () => {
  const p = P("let a = 1; const { a: x } = o; x;");
  return expectStatus(A.bindingOf(p, identsNamed(p, "a")[1]), "unsupported");
});
add("writes: a prefix ! and typeof and unary minus on x are not writes", () =>
  expectRows(W("let x = 0; !x; typeof x; -x;", "x"), [[at("let x = 0; !x; typeof x; -x;", "x = 0"), "declaration", "let", at("let x = 0; !x; typeof x; -x;", "x = 0")]]));
add("guard: a throw inside a loop in the range skips the guard (ok false)", () => {
  const { s } = gb("function f() { a(); for (;;) { throw e; } g(); b(); }");
  const r = A.guardedBetween(s[0], s[3], s[2]);
  return r.status === "ok" && r.guarded === false ? null : `got ${r.status} ${r.guarded}`;
});

add("ambient: the parser flags every node of a declaration file (why the file test is redundant under this compiler)", () => {
  const ts = A.loadTypeScript().ts;
  const sf = P("var x = 1; function g(a = 1) { let q = 2; }", "types.d.ts").sf;
  let unflagged = 0;
  const visit = (n) => {
    if (!(n.flags & ts.NodeFlags.Ambient)) unflagged++;
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return unflagged === 0 ? null : `${unflagged} nodes of a declaration file are not flagged ambient`;
});

// ---- added after the mutation table: each kills a mutation that survived the first cases ----
add("sloppy-only: a block function with no other declaration still refuses the name (single declaration)", () => {
  const p = P("if (a) { function x() {} } x;");
  return expectStatus(A.bindingOf(p, identsNamed(p, "x").pop()), "unsupported") || expectStatus(A.writesTo(p, "x"), "unsupported");
});
add("scope: writesTo with a scope reports only the writes inside it", () => {
  const src = "function f() { x = 1; } x = 2;";
  const p = P(src);
  const r = A.writesTo(p, "x", p.sf.statements[0]);
  return r.status === "ok" && r.writes.length === 1 && r.writes[0].start === at(src, "x = 1") ? null : `got ${r.status} ${JSON.stringify(rowsOf(r))}`;
});
add("case block: a let in one case clause is visible in another (CaseBlock region)", () => {
  const src = "switch (a) { case 1: let x = 1; break; case 2: x = 2; }";
  return expectRows(W(src, "x"), [
    [at(src, "x = 1"), "declaration", "let", at(src, "x = 1")],
    [at(src, "x = 2"), "assign", "let", at(src, "x = 1")],
  ]);
});
add("var in a body is not visible in a parameter default (var region is the body)", () => {
  const src = "function f(a = (x = 1)) { var x = 2; }";
  return expectRows(W(src, "x"), [
    [at(src, "x = 1"), "assign", null, null],
    [at(src, "x = 2"), "declaration", "var", at(src, "x = 2")],
  ]);
});
add("named function expression does not leak to a sibling of its enclosing declaration", () => {
  const p = P("const a = [function x() {}, x];");
  return expectNoDecl(A.bindingOf(p, identsNamed(p, "x")[1]));
});
add("enclosing 'function' returns the nearest function-like ancestor (asserted kind)", () => {
  const p = P("function f() { a(); }");
  const r = A.enclosing(identsNamed(p, "a")[0], "function");
  return r.status === "ok" && r.node.kind === p.ts.SyntaxKind.FunctionDeclaration ? null : `status ${r.status}`;
});
add("calls: a tagged template with a computed tag counts as a computed callee", () => {
  const r = A.callsTo(P("a[k]`x`;").sf, "sys.w");
  return r.count === 0 && r.computedCallees === 1 ? null : `count ${r.count}, computedCallees ${r.computedCallees}`;
});
add("guard: from after the operation (iT <= iF) is unsupported", () => {
  const { s } = gb("function f() { a(); b(); g(); }");
  return expectStatus(A.guardedBetween(s[1], s[0], s[2]), "unsupported");
});
add("guard: the guard equal to the operation is unsupported", () => {
  const { s } = gb("function f() { a(); g(); b(); }");
  return expectStatus(A.guardedBetween(s[0], s[2], s[2]), "unsupported");
});
add("guard: a throw in the range skips the guard (ok false)", () => {
  const { s } = gb("function f() { a(); if (c) throw e; g(); b(); }");
  const r = A.guardedBetween(s[0], s[3], s[2]);
  return r.status === "ok" && r.guarded === false ? null : `got ${r.status} ${r.guarded}`;
});
add("guard: a labelled break whose target is inside the range does not skip the guard (ok true)", () => {
  const { s } = gb("function f() { a(); out: for (;;) { break out; } g(); b(); }");
  const r = A.guardedBetween(s[0], s[3], s[2]);
  return r.status === "ok" && r.guarded === true ? null : `got ${r.status} ${r.guarded}`;
});
add("memo: the least recently used entry is evicted, not the one just reused", () => {
  A.clearCache();
  const keep = "const keepLru = 1;";
  const first = P(keep).sf;
  for (let i = 0; i < 31; i++) P(`const lru${i} = ${i};`);
  P(keep);
  for (let i = 0; i < 3; i++) P(`const more${i} = ${i};`);
  return P(keep).sf === first ? null : "the reused entry was evicted (first in, first out, not least recently used)";
});
add("forms: a destructuring parameter default is a parameter-default write (param binding asserted)", () => {
  const src = "function g({ x = 2 }) {}";
  return expectRows(W(src, "x"), [[at(src, "x = 2"), "parameter-default", "param", at(src, "x = 2")]]);
});
add("forms: a spread target, an object spread target and a parenthesised target are writes", () => {
  const a = W("let x; [...x] = a;", "x");
  const b = W("let x; ({ ...x } = o);", "x");
  const c = W("let x; (x) = 1;", "x");
  const fa = a.writes ? a.writes.map((w) => w.form).join(",") : a.status;
  const fb = b.writes ? b.writes.map((w) => w.form).join(",") : b.status;
  const fc = c.writes ? c.writes.map((w) => w.form).join(",") : c.status;
  return fa === "destructuring-assign" && fb === "destructuring-assign" && fc === "assign" ? null : `forms ${fa} | ${fb} | ${fc}`;
});
add("bindingOf: a non-identifier node is unsupported, not a declaration of undefined", () => {
  const p = P("x;");
  return expectStatus(A.bindingOf(p, p.sf.statements[0]), "unsupported");
});

// ---- real sources (kept) ----
add("real sources: every agent TypeScript file parses (a single unreadable file fails the case)", () => {
  const dir = path.join(ROOT, "projectos", "agent", "src");
  const files = fs.readdirSync(dir, { recursive: true }).filter((f) => /\.tsx?$/.test(f) && !/\.d\.ts$/.test(f));
  if (files.length === 0) return "no agent sources found";
  const bad = files.filter((f) => A.parse(fs.readFileSync(path.join(dir, f), "utf8"), f).status !== "ok");
  return bad.length === 0 ? null : `${bad.length} did not parse: ${bad.slice(0, 3).join(", ")}`;
});

// ---- runner ----
function runCases() {
  const results = [];
  for (const [name, fn] of cases) {
    let problem;
    try {
      problem = fn();
    } catch (e) {
      problem = `threw: ${e && e.message ? e.message : e}`;
    }
    results.push({ name, problem });
  }
  return results;
}

function run() {
  const errors = [];
  for (const r of runCases()) if (r.problem) errors.push(`TS-AST: ${r.name}: ${r.problem}`);
  return errors;
}

module.exports = { run };

if (require.main === module) {
  const results = runCases();
  let failed = 0;
  for (const r of results) {
    if (r.problem) {
      failed++;
      console.log(`FAIL ${r.name}: ${r.problem}`);
    } else console.log(`PASS ${r.name}`);
  }
  console.log(`val-projectos-ts-ast-helper1a: ${failed === 0 ? "PASS" : "FAIL"} (${results.length - failed} of ${results.length} cases)`);
  if (failed) process.exit(1);
}
