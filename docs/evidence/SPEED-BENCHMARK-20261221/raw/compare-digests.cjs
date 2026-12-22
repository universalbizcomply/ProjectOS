// usage: node compare-digests.cjs <repoRoot>
// Tests the final directory-digest rules of projectos/speed/validation-cache.cjs on scratch trees:
// a change inside any directory named target (with or without Cargo's marker files), inside a
// nested .git, or inside a node_modules other than the four package install directories changes the
// digest; a change inside projectos/core/node_modules does not.
const path = require("path"), fs = require("fs"), os = require("os");
const vc = require(path.join(process.argv[2], "projectos/speed/validation-cache.cjs"));
const changes = (setup, rel) => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), "digest-"));
  try {
    setup(t);
    const f = path.join(t, ...rel.split("/"));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, "a");
    const before = vc.hashDirectory(t);
    fs.writeFileSync(f, "b");
    return before !== null && before !== vc.hashDirectory(t);
  } finally {
    fs.rmSync(t, { recursive: true, force: true });
  }
};
console.log("plain target/src hashed:", changes(() => {}, "target/src/z.ts"));
console.log("Cargo-marked target/src hashed:", changes((t) => {
  fs.mkdirSync(path.join(t, "target"));
  fs.writeFileSync(path.join(t, "target", "CACHEDIR.TAG"), "x");
  fs.writeFileSync(path.join(t, "Cargo.toml"), "[package]");
}, "target/src/z.ts"));
console.log("nested .git hashed:", changes(() => {}, "src/.git/x.js"));
console.log("node_modules outside the package install dirs hashed:", changes(() => {}, "node_modules/p/index.js"));
// The four package install directories are excluded by path; their digest is unchanged by an edit inside.
const dep = path.join(process.argv[2], "projectos", "core", "node_modules");
if (fs.existsSync(dep)) {
  const probe = path.join(dep, ".digest-rule-probe");
  const before = vc.hashDirectory(path.join(process.argv[2], "projectos", "core"));
  fs.writeFileSync(probe, "x");
  try { console.log("projectos/core/node_modules contents not read:", before === vc.hashDirectory(path.join(process.argv[2], "projectos", "core"))); }
  finally { fs.rmSync(probe, { force: true }); }
}
{
  const t = fs.mkdtempSync(path.join(os.tmpdir(), "digest-"));
  fs.mkdirSync(path.join(t, "a", "b"), { recursive: true });
  console.log("a tree of only empty directories gives no digest:", vc.hashDirectory(t) === null);
  fs.rmSync(t, { recursive: true, force: true });
}
