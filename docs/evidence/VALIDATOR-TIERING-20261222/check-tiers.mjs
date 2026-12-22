// Checks tiers.json against the validator registry in projectos/validators/validate-all.cjs.
// Fails (exit 1) unless every registered validator appears exactly once, nothing extra appears,
// and each entry has the fields the proposal relies on. Prints totals per tier.
// Usage: node docs/evidence/VALIDATOR-TIERING-20261222/check-tiers.mjs   (from the repository root)
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..", "..");
const registrySource = readFileSync(resolve(repoRoot, "projectos/validators/validate-all.cjs"), "utf8");
const timingSource = JSON.parse(readFileSync(resolve(here, "timing-source.json"), "utf8"));
const tiers = JSON.parse(readFileSync(resolve(here, "tiers.json"), "utf8"));

const problems = [];

// 1. The registered set: the strings inside the MODULES array, with // comments removed.
const start = registrySource.indexOf("const MODULES = [");
const end = registrySource.indexOf("];", start);
if (start < 0 || end < 0) {
  console.error("check-tiers: cannot find the MODULES array in validate-all.cjs");
  process.exit(1);
}
const body = registrySource
  .slice(start, end)
  .split("\n")
  .map((line) => line.replace(/\/\/.*$/, ""))
  .join("\n");
const registered = [...body.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const registeredSet = new Set(registered);
if (registeredSet.size !== registered.length) problems.push("the registry lists a validator more than once");

// 2. The tiers file: names, duplicates, extras, missing.
const TIER_NAMES = new Set(["critical-always", "affected-module", "full-only"]);
const names = tiers.map((t) => t.name);
const nameSet = new Set(names);
if (nameSet.size !== names.length) {
  const dup = names.filter((n, i) => names.indexOf(n) !== i);
  problems.push("tiers.json lists more than once: " + [...new Set(dup)].join(", "));
}
const missing = registered.filter((n) => !nameSet.has(n));
const extra = names.filter((n) => !registeredSet.has(n));
if (missing.length) problems.push("registered but missing from tiers.json: " + missing.join(", "));
if (extra.length) problems.push("in tiers.json but not registered: " + extra.join(", "));

// 3. Field checks per entry.
const timing = new Map(timingSource.map((t) => [t.validator, t.ms]));
for (const t of tiers) {
  const where = t.name || "(no name)";
  if (typeof t.name !== "string" || !t.name) problems.push(where + ": no name");
  if (!TIER_NAMES.has(t.tier)) problems.push(where + ": tier '" + t.tier + "' is not one of the three tiers");
  if (typeof t.guards !== "string" || t.guards.trim().length < 10) problems.push(where + ": guards is missing or too short");
  if (t.tier === "affected-module") {
    if (!Array.isArray(t.paths) || t.paths.length === 0) problems.push(where + ": affected-module needs paths");
    else for (const p of t.paths) {
      if (typeof p !== "string" || /^[A-Za-z]:|^\//.test(p) || p.includes("\\")) problems.push(where + ": path is not repository-relative: " + p);
    }
  } else if (t.paths !== null) {
    problems.push(where + ": paths should be null outside affected-module");
  }
  if (!(t.measuredMs === null || (Number.isFinite(t.measuredMs) && t.measuredMs >= 0))) problems.push(where + ": measuredMs must be a number or null");
  if (typeof t.timingSource !== "string" || !t.timingSource) problems.push(where + ": timingSource missing");
  if (t.measuredMs !== null && timing.has(t.name) && timing.get(t.name) !== t.measuredMs) problems.push(where + ": measuredMs differs from timing-source.json");
  if (t.measuredMs === null && timing.has(t.name)) problems.push(where + ": timing exists in timing-source.json but measuredMs is null");
}

if (problems.length) {
  for (const p of problems) console.error("check-tiers FAIL: " + p);
  console.error("check-tiers: " + problems.length + " problem(s)");
  process.exit(1);
}

// 4. Totals per tier.
const sum = (xs) => xs.reduce((s, x) => s + (x.measuredMs || 0), 0);
const fmt = (ms) => (ms / 1000).toFixed(1) + " s (" + (ms / 60000).toFixed(1) + " min)";
console.log("check-tiers: registry " + registered.length + " validators; tiers.json " + tiers.length + " entries; coverage exact, no duplicates");
for (const tier of ["critical-always", "affected-module", "full-only"]) {
  const xs = tiers.filter((t) => t.tier === tier);
  const measured = xs.filter((t) => t.measuredMs !== null);
  console.log(
    tier.padEnd(16) + " count " + String(xs.length).padStart(3) +
    "  measured " + String(measured.length).padStart(3) +
    "  unmeasured " + String(xs.length - measured.length).padStart(2) +
    "  total " + fmt(sum(xs))
  );
}
const all = tiers;
console.log("all tiers".padEnd(16) + " count " + String(all.length).padStart(3) + "  measured " + String(all.filter((t) => t.measuredMs !== null).length).padStart(3) + "  total " + fmt(sum(all)));

const crit = tiers.filter((t) => t.tier === "critical-always");
const fast = crit.filter((t) => t.measuredMs < 5000);
const heavy = crit.filter((t) => t.measuredMs >= 5000);
console.log("critical-always split: under 5 s each " + fast.length + " (" + fmt(sum(fast)) + "); 5 s or more each " + heavy.length + " (" + fmt(sum(heavy)) + ")");
