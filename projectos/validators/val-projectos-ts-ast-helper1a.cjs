// Validator: PROJECTOS-TS-AST-HELPER1A (contract F20, slice 1, part one)
//
// Self-test of lib/ts-ast.cjs, the shared TypeScript syntax-tree reader the validators will call. On fixtures written here it proves:
//  - the confined loader finds the agent's TypeScript, and fails closed with an actionable message when it is absent or unsupported;
//  - every write form the helper promises is reported, and every non-write is not (including the C7-R1 and C7-D7 phantoms);
//  - shadowing is resolved, and a `with` statement or an ambiguous declaration is `unsupported`, never a pass;
//  - every parse diagnostic is `unreadable`, and no unreadable input is read as empty text;
//  - the memo never returns a pristine parse for mutated text, stays bounded, and keeps unchanged siblings;
//  - the structure queries answer on the tree (functions, exits, enclosures, calls, identifiers, the guard-precedes sense, bindings);
//  - harmless reformatting gives identical answers, and the real agent sources all parse.
// Reads files and runs nothing else. Calls no provider.
"use strict";
const fs = require("fs");
const path = require("path");
const A = require("./lib/ts-ast.cjs");
const scratch = require("./lib/scratch.cjs");

const ROOT = path.resolve(__dirname, "..", "..");
const L = (...lines) => lines.join("\n");

// ---- helpers over the helper ----
const parseOf = (src, file = "fixture.ts") => A.parse(src, file);
const writesOf = (src, name, file) => A.writesTo(parseOf(src, file), name);
const formsOf = (src, name, file) => {
  const r = writesOf(src, name, file);
  if (r.status !== "ok") return `status ${r.status}: ${r.why}`;
  return r.writes.map((w) => w.form).sort().join(",");
};
const formsWant = (...list) => list.slice().sort().join(",");
const expectForms = (src, name, want, file) => {
  const got = formsOf(src, name, file);
  return got === want ? null : `got [${got}], want [${want}]`;
};
const expectUnreadable = (p, cause) => {
  if (!p || p.ok !== false || p.status !== "unreadable") return `expected unreadable, got ${JSON.stringify(p && p.status)}`;
  if (cause !== undefined && p.cause !== cause) return `expected cause ${cause}, got ${p.cause}`;
  return null;
};
const expectStatus = (r, status) => (r && r.status === status ? null : `expected status ${status}, got ${r && r.status}: ${r && r.why}`);
const rootOf = (p) => p.sf;
const bodyNamed = (p, name) => {
  const r = A.functionBody(p, name);
  return r.status === "ok" ? r.body : null;
};
const identNamed = (p, name, pick = 0) => {
  const r = A.identifierNodes(p.sf, name);
  return r.status === "ok" && r.nodes[pick] ? r.nodes[pick].node : null;
};
const exitsText = (r) => (r.exits || []).map((e) => `${e.keyword}:${e.label || ""}`).join("|");

// ---- the cases: each returns null (pass) or a problem string ----
const cases = [];
const add = (name, fn) => cases.push([name, fn]);

// Loader
add("loader: the agent's TypeScript (major 5) loads from projectos/agent/node_modules", () => {
  const r = A.loadTypeScript(ROOT);
  if (!r.ok) return `not loaded: ${r.why}`;
  return /^5\./.test(r.version) ? null : `version ${r.version} is not major 5`;
});
add("loader: an absent typescript folder fails closed with the install instruction", () =>
  scratch.withScratch("ts-ast-absent", (dir) => {
    const r = A.loadTypeScript(dir);
    if (r.ok !== false || r.status !== "unreadable" || r.cause !== "loader") return `expected loader unreadable, got ${JSON.stringify(r)}`;
    return /npm ci/.test(r.why) && /projectos\/agent/.test(r.why) ? null : `no actionable message: ${r.why}`;
  }));
add("loader: an unsupported major version fails closed", () =>
  scratch.withScratch("ts-ast-major", (dir) => {
    const pkg = path.join(dir, "projectos", "agent", "node_modules", "typescript");
    fs.mkdirSync(pkg, { recursive: true });
    fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "typescript", version: "4.9.5", main: "lib/typescript.js" }));
    const r = A.loadTypeScript(dir);
    if (r.ok !== false) return "a major-4 typescript was accepted";
    return /not supported/.test(r.why) ? null : `no version message: ${r.why}`;
  }));

// Parse: good sources and file kinds
add("parse: a .ts source with types parses", () => (parseOf("const x: number = 1;\nexport type T = string;").ok === true ? null : "rejected"));
add("parse: a .tsx source with JSX parses", () => (parseOf("const el = <div>{1}</div>;", "c.tsx").ok === true ? null : "rejected"));
add("parse: a .js source parses", () => (parseOf("let x = 0; x = 1;", "a.js").ok === true ? null : "rejected"));
add("parse: a .mjs file with a shebang parses", () => (parseOf("#!/usr/bin/env node\nexport const x = 1;\n", "host.mjs").ok === true ? null : "rejected"));
add("parse: a .cjs file with a shebang parses and its write is found", () =>
  expectForms("#!/usr/bin/env node\nlet x = 0; x = 1;", "x", formsWant("assign", "declaration"), "run.cjs"));
add("parse: empty text is a real, empty source (not unreadable)", () => (parseOf("").ok === true ? null : "empty text refused"));
add("parse: an unknown file kind is unreadable (input)", () => expectUnreadable(parseOf("let x = 1;", "a.py"), "input"));

// Parse: fail closed on every diagnostic
add("parse fails closed: unterminated string", () => expectUnreadable(parseOf('const s = "abc;\n'), "syntax"));
add("parse fails closed: unterminated template", () => expectUnreadable(parseOf("const s = `abc;\n"), "syntax"));
add("parse fails closed: unterminated block comment", () => expectUnreadable(parseOf("/* abc\nlet x = 1;\n"), "syntax"));
add("parse fails closed: unterminated regex", () => expectUnreadable(parseOf("const r = /abc\n"), "syntax"));
add("parse fails closed: a stray closing brace", () => expectUnreadable(parseOf("}\n"), "syntax"));
add("parse fails closed: a truncated statement", () => expectUnreadable(parseOf("const x = "), "syntax"));
add("parse: the diagnostic carries an offset", () => {
  const p = parseOf('let a = 1;\nconst s = "abc;\n');
  return p.ok === false && typeof p.at === "number" && p.at > 0 ? null : `no offset: ${JSON.stringify(p)}`;
});
add("parse: unreadable input is never read as empty text (not a string)", () => expectUnreadable(A.parse(null, "a.ts"), "input"));
add("parse: undefined text is unreadable (input)", () => expectUnreadable(A.parse(undefined, "a.ts"), "input"));
add("queries: writesTo on unreadable text is unreadable, never a list", () =>
  expectStatus(A.writesTo(parseOf('const s = "abc;\nlet x = 0; x = 1;'), "x"), "unreadable"));
add("queries: a bad name is unsupported, never a count", () => expectStatus(A.writesTo(parseOf("let x = 0;"), "1x"), "unsupported"));

// Write forms: positive
add("write form: plain assignment and declaration", () => expectForms("let x = 0;\nx = 1;", "x", formsWant("assign", "declaration")));
add("write form: all twelve compound operators", () =>
  expectForms(L("let x = 0;", "x += 1; x -= 1; x *= 1; x **= 1; x /= 1; x %= 1;", "x <<= 1; x >>= 1; x >>>= 1; x &= 1; x |= 1; x ^= 1;"), "x",
    formsWant(...Array(12).fill("compound"), "declaration")));
add("write form: logical assignment (&&= ||= ??=)", () => expectForms("let x = 0;\nx &&= 1; x ||= 2; x ??= 3;", "x", formsWant("logical", "logical", "logical", "declaration")));
add("write form: prefix and postfix ++ and --", () => expectForms("let x = 0;\nx++; ++x; x--; --x;", "x", formsWant(...Array(4).fill("update"), "declaration")));
add("write form: nested array destructuring, with a default and a rest", () =>
  expectForms("let x = 0;\n[x] = a;\n[[x = 1]] = b;\n[y, ...x] = c;", "x", formsWant(...Array(3).fill("destructuring-assign"), "declaration")));
add("write form: object destructuring, nested, shorthand with default, and rest", () =>
  expectForms("let x = 0;\n({ k: x } = o);\n({ x = 1 } = o);\n({ k: { x } } = o);\n({ ...x } = o);", "x", formsWant(...Array(4).fill("destructuring-assign"), "declaration")));
add("write form: parenthesised and asserted left-hand sides", () =>
  expectForms("let x = 0;\n(x) = 1;\n((x)) += 2;\n(x as number) = 3;", "x", formsWant("assign", "compound", "assign", "declaration")));
add("write form: for-in and for-of targets (plain and destructured)", () =>
  expectForms("let x: any = 0;\nfor (x of xs) {}\nfor (x in o) {}\nfor ([x] of ys) {}", "x", formsWant("for-in-of", "for-in-of", "destructuring-assign", "declaration")));
add("write form: for-of and for-in loop bindings are declarations", () =>
  expectForms("for (const x of xs) {}\nfor (let x in o) {}", "x", formsWant("for-binding", "for-binding")));
add("write form: a declaration initialiser is a declaration write", () => expectForms("const x = 1;", "x", formsWant("declaration")));
add("write form: a destructured declaration initialiser is a declaration write", () => expectForms("const { a: x } = o;", "x", formsWant("destructuring-declaration")));
add("write form: a parameter default is a declaration write", () => expectForms("function f(x = 1) {}", "x", formsWant("parameter-default")));
add("write form: a destructured parameter default is a declaration write", () => expectForms("function g({ x = 1 }) {}", "x", formsWant("parameter-default")));
add("write form: declaration writes are flagged apart from later writes", () => {
  const r = writesOf("let x = 0;\nx = 1;", "x");
  const flags = r.writes.map((w) => `${w.form}:${w.declaration}`).sort().join(",");
  return flags === "assign:false,declaration:true" ? null : `flags ${flags}`;
});

// Non-writes: must be zero
add("non-write: property writes (x.name, this.x, bracket with a string) are not writes", () =>
  expectForms(L("const o = { x: 1 };", "o.x = 2; this.x = 3; o.x++;", 'o["x"] = 4;'), "x", ""));
add("non-write: object-literal keys and a shorthand read are not writes", () =>
  expectForms("const q = { x };\nconst r = { x: 2 };", "x", ""));
add("non-write: type positions (type annotation, type alias name) are not writes", () =>
  expectForms("type x = number;\nlet y: x = 1 as x;\ninterface I { x: x }", "x", ""));
add("non-write (C7-D7 phantom): a second defaulted type parameter in a nested generic", () =>
  expectForms("function outer() {\n  function f<T = string, x = number>(): T { return null as any; }\n  return f;\n}", "x", ""));
add("non-write (C7-R1 phantom): a parenthesised parameter type naming the target", () =>
  expectForms("class A { m(p: (x) = v) {} }\ntype F = (p: (x)) => void;", "x", ""));
add("non-write: comments (line and block) are not writes", () => expectForms("// x = 1;\n/* x++; x += 2; */", "x", ""));
add("non-write: strings and templates are not writes", () => expectForms("const s = \"x = 1\";\nconst t = `x += 2`;\nconst u = 'x++';", "x", ""));
add("non-write: a regex literal after a closing brace is not a write", () => expectForms("function f() {}\n/x = 1/g.test(s);", "x", ""));
add("non-write: a declaration without an initialiser writes nothing", () => expectForms("let x;\nvar y;", "x", ""));
add("non-write: a read in a call or an operator is not a write", () => expectForms("f(x);\nconst z = x + 1;\nx.y = 1;", "x", ""));

// Shadowing and scope
add("shadowing: an inner write binds to the inner declaration, an outer write to the outer", () => {
  const src = L("let x = 0;", "function f() {", "  let x = 1;", "  x = 2;", "}", "x = 3;");
  const r = writesOf(src, "x");
  if (r.status !== "ok") return `status ${r.status}`;
  const inner = r.writes.find((w) => w.form === "assign" && w.start === src.indexOf("x = 2"));
  const outer = r.writes.find((w) => w.form === "assign" && w.start === src.indexOf("x = 3"));
  if (!inner || !outer) return "a write is missing";
  if (inner.binds === null || inner.binds.start !== src.indexOf("let x = 1") + 4) return "inner write does not bind to the inner declaration";
  if (outer.binds === null || outer.binds.start !== src.indexOf("let x = 0") + 4) return "outer write does not bind to the outer declaration";
  return null;
});
add("shadowing: a var in a nested block is hoisted to its function, so the outer write is undeclared", () => {
  const src = L("function f() { { var x = 1; } }", "x = 2;");
  const r = writesOf(src, "x");
  const outer = r.writes.find((w) => w.start === src.indexOf("x = 2"));
  return outer && outer.binds === null ? null : `outer write binds to ${outer && JSON.stringify(outer.binds)}`;
});
add("shadowing: a catch parameter shadows the outer name", () => {
  const src = "let x = 0;\ntry {} catch (x) { x = 1; }";
  const r = writesOf(src, "x");
  const inner = r.writes.find((w) => w.start === src.indexOf("x = 1"));
  return inner && inner.binds && inner.binds.kind === "catch" ? null : `binds ${inner && JSON.stringify(inner.binds)}`;
});
add("scope: a scope argument limits the writes to the function body", () => {
  const src = L("let x = 0;", "function f() {", "  let x = 1;", "  x = 2;", "}", "x = 3;");
  const p = parseOf(src);
  const body = bodyNamed(p, "f");
  const r = A.writesTo(p, "x", body);
  return r.status === "ok" && r.writes.length === 2 ? null : `got ${r.status} ${r.writes && r.writes.length}`;
});
add("unsupported: a with statement makes the binding unknowable", () => expectStatus(writesOf("with (o) { x = 1; }", "x"), "unsupported"));
add("unsupported: a function declaration in a block (sloppy hoisting) is not decided", () =>
  expectStatus(writesOf("if (a) { function x() {} }\nx = 1;", "x"), "unsupported"));
add("binding: an undeclared target has no binding (a global write)", () => {
  const r = writesOf("x = 1;", "x");
  return r.status === "ok" && r.writes.length === 1 && r.writes[0].binds === null ? null : "not a global write";
});

// Memo
add("memo: the same text and kind returns the same parse", () => {
  const t = "let memoA = 1;";
  return A.parse(t, "m.ts") === A.parse(t, "m.ts") ? null : "a fresh parse for identical text";
});
add("memo: the script kind is part of the key", () => {
  const t = "let memoK = 1;";
  return A.parse(t, "m.ts") !== A.parse(t, "m.js") ? null : "the kind is not in the key";
});
add("memo: a mutated text gets a fresh parse, and the pristine answer is unchanged afterwards", () => {
  const pristine = "let x = 0;\nx = 1;\n";
  const mutated = pristine + "x = 2;\n";
  const a = writesOf(pristine, "x");
  const b = writesOf(mutated, "x");
  const c = writesOf(pristine, "x");
  if (a.writes.length !== 2 || b.writes.length !== 3 || c.writes.length !== 2) return `counts ${a.writes.length},${b.writes.length},${c.writes.length}`;
  return null;
});
add("memo: a mutation that breaks the syntax is unreadable, never the pristine parse", () => {
  const pristine = "let x = 0;\nx = 1;\n";
  A.parse(pristine, "m.ts");
  return expectUnreadable(A.parse(pristine + '"abc\n', "m.ts"), "syntax");
});
add("memo: a mutated text in a sibling does not evict the unchanged siblings", () => {
  A.clearCache();
  const files = Array.from({ length: 14 }, (_, i) => `let f${i} = ${i};`);
  const first = files.map((t) => A.parse(t, "s.ts"));
  const again = files.map((t, i) => (i === 7 ? A.parse(t + " let m = 1;", "s.ts") : A.parse(t, "s.ts")));
  const kept = again.every((r, i) => (i === 7 ? r !== first[i] : r === first[i]));
  return kept ? null : "an unchanged sibling was re-parsed";
});
add("memo: the cache stays within its entry and size bounds", () => {
  A.clearCache();
  for (let i = 0; i < 60; i++) A.parse(`let a${i} = ${i};`, "b.ts");
  const s = A.cacheStats();
  return s.entries <= s.maxEntries && s.chars <= s.maxChars ? null : `entries ${s.entries}/${s.maxEntries}, chars ${s.chars}/${s.maxChars}`;
});

// Structure queries
add("structure: functionBody finds a declaration, a method and an arrow, and not-found when absent", () => {
  const p = parseOf(L("function a() { return 1; }", "class C { m() { return 2; } }", "const g = () => { return 3; };"));
  if (!bodyNamed(p, "a") || !bodyNamed(p, "m") || !bodyNamed(p, "g")) return "a function body is missing";
  return expectStatus(A.functionBody(p, "absent"), "not-found");
});
add("structure: functionBody counts only the implementation of an overloaded function", () =>
  expectStatus(A.functionBody(parseOf("function o(a: string): void;\nfunction o(a: any) {}"), "o"), "ok"));
add("structure: functionBody on two functions of one name is unsupported", () =>
  expectStatus(A.functionBody(parseOf("function d() {}\nfunction d() {}"), "d"), "unsupported"));
const ENCLOSE = L(
  "function outer() {",
  "  for (const i of xs) {",
  "    try {",
  "      step(i);",
  "    } catch (e) {",
  "      recover();",
  "    } finally {",
  "      cleanup();",
  "    }",
  "  }",
  "}",
);
add("structure: enclosing finds the loop, the try block and the function of a call in try", () => {
  const p = parseOf(ENCLOSE);
  const step = identNamed(p, "step");
  if (A.enclosing(step, "loop").status !== "ok") return "no loop";
  if (A.enclosing(step, "try").status !== "ok") return "no try";
  if (A.enclosing(step, "function").status !== "ok") return "no function";
  return expectStatus(A.enclosing(step, "finally"), "not-found");
});
add("structure: enclosing finds the finally block, and not a try, for a call in finally", () => {
  const p = parseOf(ENCLOSE);
  const cleanup = identNamed(p, "cleanup");
  if (A.enclosing(cleanup, "finally").status !== "ok") return "no finally";
  return expectStatus(A.enclosing(cleanup, "try"), "not-found");
});
add("structure: enclosing stops at a function boundary", () => {
  const p = parseOf("for (;;) { const f = () => x; }");
  return expectStatus(A.enclosing(identNamed(p, "x"), "loop"), "not-found");
});
add("structure: enclosing finds a labelled statement", () => {
  const p = parseOf("outer: for (;;) { break outer; }");
  const brk = identNamed(p, "outer", 1).parent;
  return expectStatus(A.enclosing(brk, "labelled"), "ok");
});
add("structure: exits lists return, throw, unlabelled and labelled break and continue, not a nested function's exits", () => {
  const p = parseOf(L(
    "function f() {",
    "  outer: for (const a of xs) {",
    "    for (const b of ys) {",
    "      if (b) break outer;",
    "      continue;",
    "    }",
    "    return 1;",
    "  }",
    "  const g = () => { throw new Error('x'); };",
    "  throw e;",
    "}",
  ));
  const r = A.exits(bodyNamed(p, "f"));
  const got = exitsText(r);
  return got === "break:outer|continue:|return:|throw:" ? null : `got ${got}`;
});
add("structure: exits of an arrow body are its own", () =>
  exitsText(A.exits(bodyNamed(parseOf("const g = () => { throw new Error('x'); };"), "g"))) === "throw:" ? null : "wrong exits"
);
add("structure: statements of a block are its direct statements in order", () => {
  const body = bodyNamed(parseOf("function f() { a(); b(); c(); }"), "f");
  const r = A.statements(body);
  return r.status === "ok" && r.statements.length === 3 ? null : `got ${r.status} ${r.statements && r.statements.length}`;
});
add("structure: callsTo counts a call by its callee text, not in strings or comments", () => {
  const p = parseOf(L(
    "sys.writeText(p);",
    'const s = "sys.writeText(p)";',
    "// sys.writeText(q)",
    "other.sys.writeText(z);",
    "sys.writeText?.(w);",
  ));
  const r = A.callsTo(rootOf(p), "sys.writeText");
  return r.status === "ok" && r.count === 2 ? null : `got ${r.status} ${r.count}`;
});
add("structure: identifierNodes counts the name as a call and a property, not in strings or comments", () => {
  const p = parseOf(L("write(a);", "obj.write(b);", 'const s = "write";', "// write", "const w = writeFile;"));
  const r = A.identifierNodes(rootOf(p), "write");
  return r.status === "ok" && r.nodes.length === 2 ? null : `got ${r.nodes && r.nodes.length}`;
});

// Guard-precedes-operation, the simple structural sense
const fnStmts = (src) => {
  const p = parseOf(src);
  return { p, s: A.statements(bodyNamed(p, "f")).statements };
};
add("guard: a guard between the start and the operation, in one list, passes", () => {
  const { p, s } = fnStmts("function f() {\n a();\n guard();\n b();\n}");
  const r = A.guardedBetween(s[0], s[2], s[1]);
  return p && r.status === "ok" && r.guarded === true ? null : `got ${JSON.stringify(r)}`;
});
add("guard: a guard that comes after the operation does not pass", () => {
  const { s } = fnStmts("function f() {\n guard();\n a();\n b();\n}");
  const r = A.guardedBetween(s[1], s[2], s[0]);
  return r.status === "ok" && r.guarded === false ? null : `got ${JSON.stringify(r)}`;
});
add("guard: a return between the start and the guard skips it and does not pass", () => {
  const { s } = fnStmts("function f() {\n a();\n if (c) return;\n guard();\n b();\n}");
  const r = A.guardedBetween(s[0], s[3], s[2]);
  return r.status === "ok" && r.guarded === false ? null : `got ${JSON.stringify(r)}`;
});
add("guard: an unlabelled break inside a loop in the range does not skip the guard", () => {
  const { s } = fnStmts("function f() {\n a();\n for (const x of xs) { break; }\n guard();\n b();\n}");
  const r = A.guardedBetween(s[0], s[3], s[2]);
  return r.status === "ok" && r.guarded === true ? null : `got ${JSON.stringify(r)}`;
});
add("guard: an unlabelled break out of the loop that holds the list skips the guard", () => {
  const p = parseOf("function f() {\n for (;;) {\n a();\n if (c) break;\n guard();\n b();\n }\n}");
  const s = A.statements(bodyNamed(p, "f")).statements[0];
  const inner = A.statements(s.statement).statements;
  const r = A.guardedBetween(inner[0], inner[3], inner[2]);
  return r.status === "ok" && r.guarded === false ? null : `got ${JSON.stringify(r)}`;
});
add("guard: a labelled break that leaves the range does not pass", () => {
  const p = parseOf("function f() { outer: for (;;) { a(); for (;;) { break outer; } guard(); b(); } }");
  const labelled = A.statements(bodyNamed(p, "f")).statements[0];
  const loopBody = A.statements(labelled.statement.statement).statements;
  const r = A.guardedBetween(loopBody[0], loopBody[3], loopBody[2]);
  return r.status === "ok" && r.guarded === false ? null : `got ${JSON.stringify(r)}`;
});
add("guard: a labelled break that stays inside the range passes", () => {
  const { s } = fnStmts("function f() { a(); inner: for (;;) { for (;;) { break inner; } } guard(); b(); }");
  const r = A.guardedBetween(s[0], s[3], s[2]);
  return r.status === "ok" && r.guarded === true ? null : `got ${JSON.stringify(r)}`;
});
add("guard: a guard wrapped in a condition the operation is outside of is unsupported", () => {
  const { s } = fnStmts("function f() {\n a();\n if (k) { guard(); }\n b();\n}");
  const guardStmt = s[1].thenStatement.statements[0];
  return expectStatus(A.guardedBetween(s[0], s[3], guardStmt), "unsupported");
});
add("guard (C9-R3 moved-block model): the binding of a condition's name exposes a redeclaration", () => {
  const moved = parseOf(L(
    "function sectioned(secs) {",
    "  let allKept = true;",
    "  for (const sec of secs) {",
    "    const kept = save(sec);",
    "    if (kept.kind === 'not-kept') { allKept = false; }",
    "  }",
    "  const kept = { kind: 'kept' };",
    "  if (kept.kind === 'not-kept') { allKept = false; }",
    "  if (allKept) return write(rec);",
    "}",
  ));
  // occurrences of `kept` in source order: [0] loop declaration, [1] loop condition, [2] redeclaration, [3] moved condition
  const occ = A.identifierNodes(rootOf(moved), "kept").nodes;
  if (occ.length !== 4) return `expected 4 occurrences, got ${occ.length}`;
  const b = A.bindingOf(moved, occ[3].node);
  return b.status === "ok" && b.decl.start === occ[2].start && b.decl.kind === "const"
    ? null
    : `the moved condition binds to ${JSON.stringify(b.decl && b.decl.start)}, not the redeclaration at ${occ[2].start}`;
});
add("binding: a condition's name binds to the declaration in its own loop", () => {
  const p = parseOf("for (const sec of secs) { const kept = save(sec); if (kept.kind === 'x') {} }");
  const k = A.identifierNodes(rootOf(p), "kept").nodes;
  const b = A.bindingOf(p, k[1].node);
  return b.status === "ok" && b.decl.kind === "const" ? null : `binding ${JSON.stringify(b)}`;
});

// Reformatting: harmless edits give identical answers
add("reformat: extra parentheses, spacing and a comment give the same writes", () => {
  const a = "let x = 0;\nx = 1;\nx += (2);";
  const b = "let   x=0 ;\n(( x )) =  1 ; // x = 9\nx  /* c */ += ( 2 ) ;";
  return formsOf(a, "x") === formsOf(b, "x") ? null : `${formsOf(a, "x")} vs ${formsOf(b, "x")}`;
});
add("reformat: quoting style of a string does not change the writes", () => {
  const a = "const s = 'x = 1'; let x = 0; x = 2;";
  const b = 'const s = "x = 1"; let x = 0; x = 2;';
  return formsOf(a, "x") === formsOf(b, "x") && formsOf(a, "x") === formsWant("assign", "declaration") ? null : "quoting changed the answer";
});

// Clauses the cases above do not reach on their own
add("loader: a symbolic link (junction) that leaves the node_modules folder is refused", () =>
  scratch.withScratch("ts-ast-escape", (dir) => {
    const base = path.join(dir, "projectos", "agent", "node_modules");
    fs.mkdirSync(base, { recursive: true });
    fs.symlinkSync(path.join(ROOT, "projectos", "agent", "node_modules", "typescript"), path.join(base, "typescript"), "junction");
    const r = A.loadTypeScript(dir);
    return r.ok === false && /outside its folder/.test(r.why) ? null : `not refused: ${r.why}`;
  }));
add("loader: an entry file that resolves outside the package is refused", () =>
  scratch.withScratch("ts-ast-entry", (dir) => {
    const base = path.join(dir, "projectos", "agent", "node_modules");
    const pkg = path.join(base, "typescript");
    fs.mkdirSync(pkg, { recursive: true });
    fs.writeFileSync(path.join(base, "evil.js"), "module.exports = {};");
    fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "typescript", version: "5.9.3", main: "../evil.js" }));
    const r = A.loadTypeScript(dir);
    return r.ok === false && /outside its folder/.test(r.why) ? null : `not refused: ${r.why}`;
  }));
add("loader: a missing entry file fails closed", () =>
  scratch.withScratch("ts-ast-noentry", (dir) => {
    const pkg = path.join(dir, "projectos", "agent", "node_modules", "typescript");
    fs.mkdirSync(pkg, { recursive: true });
    fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "typescript", version: "5.9.3", main: "lib/none.js" }));
    const r = A.loadTypeScript(dir);
    return r.ok === false && /entry file is missing/.test(r.why) ? null : `not refused: ${r.why}`;
  }));
add("parse: a parser result with no diagnostic list is unreadable (internal), not a tree", () => {
  const p = A.resultOfSourceFile(A.loadTypeScript().ts, { parseDiagnostics: null }, "TS");
  return expectUnreadable(p, "internal") || (/did not report its diagnostics as a list/.test(p.why) ? null : `why ${p.why}`);
});
add("parse: a parser result with no diagnostics is a tree; one diagnostic is a syntax failure at its offset", () => {
  const ts = A.loadTypeScript().ts;
  const good = A.resultOfSourceFile(ts, { parseDiagnostics: [] }, "TS");
  const bad = A.resultOfSourceFile(ts, { parseDiagnostics: [{ messageText: "bad", start: 3 }] }, "TS");
  if (good.status !== "ok") return "an empty list is not ok";
  return bad.status === "unreadable" && bad.cause === "syntax" && bad.at === 3 && bad.why === "bad" ? null : `bad result ${JSON.stringify(bad)}`;
});
add("queries: no parsed text at all is unreadable (input), never a list", () => expectUnreadable(A.writesTo(null, "x"), "input"));
add("queries: a scope taken from another text is unsupported", () => {
  const scope = bodyNamed(parseOf("function f() { x = 1; }"), "f");
  return expectStatus(A.writesTo(parseOf("x = 2;"), "x", scope), "unsupported");
});
add("queries: bindingOf on a node of another text is unsupported", () => {
  const other = identNamed(parseOf("let q = 1;"), "q");
  return expectStatus(A.bindingOf(parseOf("let x = 1;"), other), "unsupported");
});
add("shadowing: a parameter shadows the outer name", () => {
  const src = "let x = 0;\nfunction f(x) { x = 1; }";
  const r = writesOf(src, "x");
  const inner = r.writes.find((w) => w.start === src.indexOf("x = 1"));
  return inner && inner.binds && inner.binds.kind === "param" ? null : `binds ${inner && JSON.stringify(inner.binds)}`;
});
add("shadowing: a block-level let shadows the outer name only inside its block", () => {
  const src = "let x = 0;\n{ let x = 1; x = 2; }\nx = 3;";
  const r = writesOf(src, "x");
  const inBlock = r.writes.find((w) => w.start === src.indexOf("x = 2"));
  const after = r.writes.find((w) => w.start === src.indexOf("x = 3"));
  return inBlock.binds.kind === "let" && inBlock.binds.start === src.indexOf("let x = 1") + 4 && after.binds.start === src.indexOf("let x = 0") + 4
    ? null : "block shadow resolved wrongly";
});
add("shadowing: an import, a class and a for-loop let each shadow the name", () => {
  const imp = writesOf("import x from 'a';\nx = 1;", "x");
  const cls = writesOf("class x {}\nx = 1;", "x");
  const loop = writesOf("let x = 0;\nfor (let x = 0; x < 1; x++) {}", "x");
  const kinds = [imp, cls].map((r) => r.writes.find((w) => w.form === "assign").binds.kind);
  const forKind = loop.writes.find((w) => w.form === "update").binds.kind;
  return kinds.join(",") === "import,class" && forKind === "let" ? null : `kinds ${kinds.join(",")} / ${forKind}`;
});
add("shadowing: a var inside a nested function does not hoist into its parent", () => {
  const src = "function g() { x = 2; function h() { var x = 1; } }";
  const r = writesOf(src, "x");
  const w = r.writes.find((z) => z.form === "assign");
  return w && w.binds === null ? null : `binds ${w && JSON.stringify(w.binds)}`;
});
add("write form: a nested array default is found once, as destructuring", () =>
  expectForms("let x = 0;\n[[x = 1]] = b;", "x", formsWant("destructuring-assign", "declaration")));
add("write form: a declaration without an initialiser, nested, is not a write", () => expectForms("const { a: x } = o; let q = 1;\nlet z; let x2;", "x2", ""));
add("enclosing: an unknown kind is unsupported, never a guess", () => {
  const p = parseOf("for (;;) { a; }");
  return expectStatus(A.enclosing(identNamed(p, "a"), "bogus"), "unsupported");
});
add("statements: a node that is not a statement list is unsupported", () =>
  expectStatus(A.statements(identNamed(parseOf("a;"), "a")), "unsupported"));
add("guard: a guard that comes after the operation does not pass (guard after the operation)", () => {
  const p = parseOf("function f() {\n a();\n b();\n guard();\n}");
  const s = A.statements(bodyNamed(p, "f")).statements;
  const r = A.guardedBetween(s[0], s[1], s[2]);
  return r.status === "ok" && r.guarded === false ? null : `got ${JSON.stringify(r)}`;
});
add("guard: a continue or a break of a switch inside the range does not skip the guard", () => {
  const p = parseOf("function f() {\n a();\n for (const x of xs) { continue; }\n switch (k) { case 1: break; }\n guard();\n b();\n}");
  const s = A.statements(bodyNamed(p, "f")).statements;
  const r = A.guardedBetween(s[0], s[4], s[3]);
  return r.status === "ok" && r.guarded === true ? null : `got ${JSON.stringify(r)}`;
});
add("memo: a hit refreshes recency, so the entry touched last survives eviction", () => {
  A.clearCache();
  const texts = Array.from({ length: 32 }, (_, i) => `let r${i} = ${i};`);
  const first = texts.map((t) => A.parse(t, "r.ts"));
  A.parse(texts[0], "r.ts");
  for (let i = 0; i < 2; i++) A.parse(`let extra${i} = ${i};`, "r.ts");
  const survived = A.parse(texts[0], "r.ts") === first[0];
  const evicted = A.parse(texts[1], "r.ts") !== first[1];
  return survived && evicted ? null : `touched kept ${survived}, oldest evicted ${evicted}`;
});
add("memo: the character bound evicts when the total text is large", () => {
  A.clearCache();
  const big = (i) => `/*${"x".repeat(3000000)}*/ let big${i} = ${i};`;
  for (let i = 0; i < 3; i++) A.parse(big(i), "big.ts");
  const s = A.cacheStats();
  return s.chars <= s.maxChars && s.entries < 3 ? null : `chars ${s.chars}/${s.maxChars}, entries ${s.entries}`;
});

add("non-write: a parameter without a default is a declaration, not a write", () => expectForms("function f(x) {}", "x", ""));
add("non-write: unary and equality operators on the name are reads", () => expectForms("const q = !x;\nconst w = -x;\nconst e = x === 1;\nif (x < 2) {}", "x", ""));
add("shadowing: a function declaration at function level is not a sloppy-block case", () => {
  const r = writesOf("function g() { function x() {} x = 1; }", "x");
  const w = r.status === "ok" ? r.writes.find((z) => z.form === "assign") : null;
  return w && w.binds && w.binds.kind === "function" ? null : `got ${r.status} ${w && JSON.stringify(w.binds)}`;
});
add("shadowing: a case-clause let shadows the name inside its clause", () => {
  const src = "let x = 0;\nswitch (k) { case 1: let x = 1; x = 2; }";
  const r = writesOf(src, "x");
  const w = r.writes.find((z) => z.form === "assign");
  return w && w.binds && w.binds.kind === "let" && w.binds.start === src.indexOf("let x = 1") + 4 ? null : `binds ${w && JSON.stringify(w.binds)}`;
});
add("shadowing: an enum shadows the name", () => {
  const r = writesOf("enum x { A }\nx = 1;", "x");
  const w = r.status === "ok" ? r.writes.find((z) => z.form === "assign") : null;
  return w && w.binds && w.binds.kind === "class" ? null : `got ${r.status} ${w && JSON.stringify(w.binds)}`;
});
add("writes: the list is in source order", () => {
  const r = writesOf("let x = 0;\nx = 1;\n{ let x = 2; x = 3; }\nx = 4;", "x");
  const starts = r.writes.map((w) => w.start);
  return starts.every((s, i) => i === 0 || starts[i - 1] < s) ? null : `order ${starts.join(",")}`;
});
add("parse: a parser probe that reports no diagnostics makes the loader refuse (no real typescript needed)", () =>
  scratch.withScratch("ts-ast-noprobe", (dir) => {
    const pkg = path.join(dir, "projectos", "agent", "node_modules", "typescript");
    fs.mkdirSync(path.join(pkg, "lib"), { recursive: true });
    fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "typescript", version: "5.9.3", main: "lib/typescript.js" }));
    fs.writeFileSync(path.join(pkg, "lib", "typescript.js"),
      "module.exports = { version: '5.9.3', ScriptKind: { TS: 3 }, ScriptTarget: { Latest: 99 }, SyntaxKind: {}, createSourceFile: () => ({ parseDiagnostics: [] }) };");
    const r = A.loadTypeScript(dir);
    return r.ok === false && /does not report syntax errors/.test(r.why) ? null : `not refused: ${r.why}`;
  }));
add("memo: a single text larger than the bound is parsed and not kept", () => {
  A.clearCache();
  const r = A.parse(`/*${"y".repeat(9000000)}*/ let huge = 1;`, "huge.ts");
  const s = A.cacheStats();
  return r.status === "ok" && s.entries === 0 && s.chars === 0 ? null : `status ${r.status}, entries ${s.entries}, chars ${s.chars}`;
});

add("loader failure reaches the parse: no typescript under the root gives unreadable (loader), not a tree", () =>
  scratch.withScratch("ts-ast-parse-absent", (dir) => expectUnreadable(A.parseFromRoot(dir, "let x = 1;", "a.ts"), "loader")));
add("guard: an internal error inside a query is unreadable (internal), never a thrown exception", () => {
  const ts = A.loadTypeScript().ts;
  return expectUnreadable(A.writesTo({ status: "ok", ts, sf: null }, "x"), "internal");
});

add("loader: a module with no createSourceFile is refused as not a compiler", () =>
  scratch.withScratch("ts-ast-nocompiler", (dir) => {
    const pkg = path.join(dir, "projectos", "agent", "node_modules", "typescript");
    fs.mkdirSync(path.join(pkg, "lib"), { recursive: true });
    fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "typescript", version: "5.9.3", main: "lib/typescript.js" }));
    fs.writeFileSync(path.join(pkg, "lib", "typescript.js"), "module.exports = { version: '5.9.3', ScriptKind: { TS: 3 }, SyntaxKind: {} };");
    const r = A.loadTypeScript(dir);
    return r.ok === false && /not a TypeScript compiler/.test(r.why) ? null : `not refused: ${r.why}`;
  }));
add("loader: a module that exports nothing is refused as not a compiler", () =>
  scratch.withScratch("ts-ast-nullmodule", (dir) => {
    const pkg = path.join(dir, "projectos", "agent", "node_modules", "typescript");
    fs.mkdirSync(path.join(pkg, "lib"), { recursive: true });
    fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "typescript", version: "5.9.3", main: "lib/typescript.js" }));
    fs.writeFileSync(path.join(pkg, "lib", "typescript.js"), "module.exports = null;");
    const r = A.loadTypeScript(dir);
    return r.ok === false && /not a TypeScript compiler/.test(r.why) ? null : `not refused: ${r.why}`;
  }));
add("guard: a return inside a loop of the range still skips the guard", () => {
  const { s } = fnStmts("function f() {\n a();\n for (const x of xs) { return; }\n guard();\n b();\n}");
  const r = A.guardedBetween(s[0], s[3], s[2]);
  return r.status === "ok" && r.guarded === false ? null : `got ${JSON.stringify(r)}`;
});
add("writes: a for-of target with a plain identifier is a for-in-of write", () =>
  expectForms("let x = 0;\nfor (x of xs) {}", "x", formsWant("for-in-of", "declaration")));

// Real sources: every agent TypeScript file parses with zero diagnostics
add("real sources: every projectos/agent/src .ts file parses with no diagnostic", () => {
  const dir = path.join(ROOT, "projectos", "agent", "src");
  const files = fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(".ts"));
  if (files.length === 0) return "no agent sources found";
  const bad = files.filter((f) => A.parse(fs.readFileSync(path.join(dir, f), "utf8"), f).ok !== true);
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
