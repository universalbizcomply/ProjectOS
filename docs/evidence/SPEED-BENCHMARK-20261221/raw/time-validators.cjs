"use strict";
// Usage: node time-validators.cjs <repoRoot> <outJson>
// Runs every validator in the cached runner's MODULES order, in this one process (as the cached
// runner does), and records wall time and pass/fail per validator.
const path = require("path");
const fs = require("fs");
const [root, out] = process.argv.slice(2);
const { MODULES } = require(path.join(root, "projectos/speed/cached-runner.cjs"));
const { buildInputMap } = require(path.join(root, "projectos/speed/input-map.cjs"));
const scratch = require(path.join(root, "projectos/validators/lib/scratch.cjs"));
const map = buildInputMap();
const rows = [];
for (const m of MODULES) {
  const t0 = Date.now();
  let passed = false;
  try {
    const errs = require(path.join(root, "projectos/validators", m + ".cjs")).run();
    passed = Array.isArray(errs) && errs.length === 0;
  } catch (e) {
    passed = false;
  }
  scratch.cleanupAll();
  const ms = Date.now() - t0;
  rows.push({ name: m, ms, passed, declared: (map[m] || []).length > 0 });
  console.log(`${String(ms).padStart(8)}ms ${passed ? "PASS" : "FAIL"} ${(map[m] || []).length > 0 ? "decl" : "NONE"} ${m}`);
  fs.writeFileSync(out, JSON.stringify(rows, null, 1));
}
const sum = (f) => rows.filter(f).reduce((a, r) => a + r.ms, 0);
console.log(`TOTAL ${sum(() => true)}ms; declared ${sum((r) => r.declared)}ms; undeclared(${rows.filter((r) => !r.declared).length}) ${sum((r) => !r.declared)}ms`);
