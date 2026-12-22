"use strict";
// PROJECTOS-VALIDATOR-TIERING-B1A — the validate:change selection rules, proved on the real registry and tiers
// and on small fixtures. Checks: every registered validator is in exactly one tier; a docs-only change selects
// the fast set plus the validators that read docs; an unmapped file and a registry/tiers disagreement each fall
// back to the full suite; an empty change runs only the always-run set. It selects; it never runs a validator.
const fs = require("fs");
const path = require("path");
const sel = require("./change-validation.cjs");

const ROOT = path.resolve(__dirname, "..", "..");

function run() {
  const errors = [];
  const registered = sel.registeredNames(fs.readFileSync(path.join(__dirname, "validate-all.cjs"), "utf8"));
  const tiers = JSON.parse(fs.readFileSync(path.join(__dirname, "tiers.json"), "utf8"));

  // 1. The real registry and the real tiers agree, and every registered validator is in exactly one tier.
  const real = sel.registryProblems(registered, tiers);
  for (const p of real) errors.push("registry vs tiers.json: " + p);
  const tierOf = new Map();
  for (const t of tiers) {
    if (tierOf.has(t.name)) errors.push(t.name + " is in more than one tier");
    tierOf.set(t.name, t.tier);
  }
  for (const n of registered) {
    if (!tierOf.has(n)) errors.push(n + " is registered but in no tier");
  }
  if (registered.length !== tiers.length) errors.push("registry has " + registered.length + " validators, tiers.json has " + tiers.length);

  // 2. A docs-only change: the whole fast set, plus only validators whose read paths cover the docs file.
  const docsFile = "docs/validator-tiering-proposal.md";
  const docs = sel.selectValidators(registered, tiers, [docsFile]);
  if (docs.mode !== "selective") errors.push("a docs-only change fell back to the full suite: " + docs.reasons.join("; "));
  const docsSet = new Set(docs.selected.map((s) => s.name));
  for (const t of tiers) {
    if (t.tier === "critical-fast" && !docsSet.has(t.name)) errors.push("docs-only change did not select always-run " + t.name);
    if (t.tier === "full-only" && docsSet.has(t.name)) errors.push("docs-only change selected full-only " + t.name);
  }
  for (const s of docs.selected) {
    if (docs.mode !== "selective" || s.tier === "critical-fast") continue;
    const t = tiers.find((x) => x.name === s.name);
    if (!t || !t.paths || !t.paths.some((p) => sel.covers(p, docsFile))) errors.push("docs-only change selected " + s.name + " though no read path covers docs");
    if (s.reason !== "touched: " + docsFile) errors.push(s.name + " has the wrong reason for a docs change: " + s.reason);
  }
  if (!docs.selected.some((s) => s.tier === "affected" || s.tier === "critical-heavy")) {
    errors.push("no docs-mapped validator was selected for a docs-only change");
  }
  if (docsSet.size >= registered.length) errors.push("a docs-only change selected the whole registry");

  // 3. No change: the always-run set only, selective mode.
  const none = sel.selectValidators(registered, tiers, []);
  if (none.mode !== "selective") errors.push("an empty change fell back to the full suite");
  if (none.selected.some((s) => s.tier !== "critical-fast")) errors.push("an empty change selected a non-always validator");
  if (none.selected.length !== tiers.filter((t) => t.tier === "critical-fast").length) errors.push("an empty change did not select exactly the always-run set");

  // 4. A file inside no read path falls back to the full suite (fixture: nothing covers src/).
  const fixtureRegistry = ["a-fast", "b-affected"];
  const fixtureTiers = [
    { name: "a-fast", tier: "critical-fast", paths: null },
    { name: "b-affected", tier: "affected", paths: ["docs"] },
  ];
  const unmapped = sel.selectValidators(fixtureRegistry, fixtureTiers, ["src/x.ts"]);
  if (unmapped.mode !== "full") errors.push("an unmapped file did not trigger the full fallback");
  if (unmapped.selected.length !== fixtureRegistry.length) errors.push("the full fallback did not select the whole registry");
  const mapped = sel.selectValidators(fixtureRegistry, fixtureTiers, ["docs/a.md"]);
  if (mapped.mode !== "selective" || mapped.selected.some((s) => s.name === "b-affected") !== true) {
    errors.push("a mapped file did not select its affected validator");
  }

  // 5. A registry change that tiers.json does not know about falls back to the full suite.
  const missing = sel.selectValidators(fixtureRegistry.concat("c-new"), fixtureTiers, ["docs/a.md"]);
  if (missing.mode !== "full") errors.push("a registered validator missing from tiers.json did not trigger the full fallback");
  const extra = sel.selectValidators(fixtureRegistry, fixtureTiers.concat({ name: "d-extra", tier: "affected", paths: ["docs"] }), ["docs/a.md"]);
  if (extra.mode !== "full") errors.push("a tiers.json entry that is not registered did not trigger the full fallback");
  const badTier = sel.selectValidators(fixtureRegistry, [{ name: "a-fast", tier: "critical-fast", paths: null }, { name: "b-affected", tier: "sometimes", paths: ["docs"] }], ["docs/a.md"]);
  if (badTier.mode !== "full") errors.push("an unknown tier name did not trigger the full fallback");
  const realPlus = sel.selectValidators(registered.concat("val-not-registered-anywhere"), tiers, ["docs/a.md"]);
  if (realPlus.mode !== "full") errors.push("the real tiers did not fall back when one registry name was added");

  // 6. Path matching: a directory covers its files, never a sibling with the same prefix.
  if (!sel.covers("docs", "docs/a.md")) errors.push("docs does not cover docs/a.md");
  if (sel.covers("docs", "docsx/a.md")) errors.push("docs covers docsx/a.md");
  if (!sel.covers("THIRD_PARTY_NOTICES", "THIRD_PARTY_NOTICES")) errors.push("a file path does not cover itself");
  if (!sel.covers(".", "README.md")) errors.push(". does not cover a file in the repository root");
  if (sel.covers(".", "docs/a.md")) errors.push(". covers a file below the root");

  // 7. The real tiers: a file under no read path (a deep path nothing names) falls back to the full suite.
  const deep = sel.selectValidators(registered, tiers, ["zz-unmapped-folder/deep/file.bin"]);
  if (deep.mode !== "full") errors.push("an unmapped file under the real tiers did not trigger the full fallback");

  // The root is only used to locate the real files above; the check itself reads no git state.
  if (!fs.existsSync(path.join(ROOT, "projectos", "validators", "validate-all.cjs"))) errors.push("validate-all.cjs not found under the repository root");
  return errors;
}

if (require.main === module) {
  const e = run();
  if (e.length) { e.forEach((x) => console.error("FAIL: " + x)); console.error("val-projectos-validate-change1a: " + e.length + " error(s)"); process.exit(1); }
  console.log("val-projectos-validate-change1a: PASS");
}
module.exports = { run };
