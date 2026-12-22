"use strict";
// Usage: node trace-validator-reads.cjs <repoRoot> <outJson> [validator ...]
// Runs each named validator (default: every one the input map does not declare) in this process,
// with fs and child_process hooked, and records which repository paths it touched and which
// processes it started (with cwd and path-like arguments). Paths are reduced to repo-relative form.
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const [root, out, ...only] = process.argv.slice(2);
const ROOT = path.resolve(root);
const norm = (p) => {
  try {
    if (typeof p !== "string" && !(p instanceof URL) && !Buffer.isBuffer(p)) return null;
    const s = p instanceof URL ? p.pathname.replace(/^\/([A-Za-z]:)/, "$1") : String(p);
    const abs = path.resolve(s);
    const rel = path.relative(ROOT, abs).replace(/\\/g, "/");
    if (rel.startsWith("..") || path.isAbsolute(rel)) return "EXTERNAL:" + abs.replace(/\\/g, "/");
    return rel === "" ? "." : rel;
  } catch (_) {
    return null;
  }
};
let current = null;
const rec = {};
const note = (kind, p) => {
  if (current === null) return;
  const r = norm(p);
  if (r === null) return;
  (rec[current].paths[r] ||= new Set()).add(kind);
};
for (const fn of ["readFileSync", "readdirSync", "statSync", "lstatSync", "existsSync", "openSync", "opendirSync", "realpathSync", "accessSync", "readFile", "readdir", "stat", "copyFileSync", "cpSync"]) {
  const orig = fs[fn];
  if (typeof orig !== "function") continue;
  fs[fn] = function (p, ...rest) {
    note(fn, p);
    if ((fn === "copyFileSync" || fn === "cpSync") && rest.length) note(fn + ":dest", rest[0]);
    return orig.call(this, p, ...rest);
  };
}
for (const fn of ["spawnSync", "execFileSync", "execSync", "spawn", "execFile", "exec", "fork"]) {
  const orig = cp[fn];
  cp[fn] = function (cmd, a, b, ...rest) {
    if (current !== null) {
      const args = Array.isArray(a) ? a : [];
      const opts = Array.isArray(a) ? b : a;
      const cwd = opts && typeof opts === "object" && opts.cwd ? norm(opts.cwd) : norm(process.cwd());
      const pathArgs = args.filter((x) => typeof x === "string" && (/[\\/]/.test(x) || x.startsWith("."))).map((x) => {
        const r = norm(path.isAbsolute(x) ? x : path.resolve(opts && opts.cwd ? String(opts.cwd) : process.cwd(), x));
        return r;
      });
      rec[current].procs.push({ fn, cmd: path.basename(String(cmd)).slice(0, 60), cwd, pathArgs: pathArgs.slice(0, 12), argv0: args.slice(0, 4).map((x) => String(x).slice(0, 80)) });
    }
    return orig.call(this, cmd, a, b, ...rest);
  };
}
const { MODULES } = require(path.join(ROOT, "projectos/speed/cached-runner.cjs"));
const { buildInputMap } = require(path.join(ROOT, "projectos/speed/input-map.cjs"));
const scratch = require(path.join(ROOT, "projectos/validators/lib/scratch.cjs"));
const map = buildInputMap();
const targets = only.length ? only : MODULES.filter((m) => !(map[m] && map[m].length));
for (const m of targets) {
  rec[m] = { paths: {}, procs: [], ms: 0, passed: false };
  current = m;
  const t0 = Date.now();
  try {
    const errs = require(path.join(ROOT, "projectos/validators", m + ".cjs")).run();
    rec[m].passed = Array.isArray(errs) && errs.length === 0;
  } catch (e) {
    rec[m].passed = false;
    rec[m].crash = String(e && e.message).slice(0, 200);
  }
  current = null;
  scratch.cleanupAll();
  rec[m].ms = Date.now() - t0;
  const serial = {};
  for (const [k, v] of Object.entries(rec)) serial[k] = { ...v, paths: Object.fromEntries(Object.entries(v.paths).map(([p, s]) => [p, [...s]])) };
  fs.writeFileSync(out, JSON.stringify(serial));
  console.log(`${String(rec[m].ms).padStart(8)}ms ${rec[m].passed ? "PASS" : "FAIL"} ${m} paths=${Object.keys(rec[m].paths).length} procs=${rec[m].procs.length}`);
}
