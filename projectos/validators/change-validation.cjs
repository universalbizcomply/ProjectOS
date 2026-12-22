"use strict";
// validate:change — runs the validators a change needs, in one process, the way validate-all does.
//
// Selection (see docs/evidence/VALIDATOR-TIERING-B-20261222/README.md):
//   - every `critical-fast` validator runs on every change (its reason is `always`);
//   - every `critical-heavy` or `affected` validator runs when a changed file is inside one of its read
//     paths (its reason is `touched: <changed file>`);
//   - `full-only` validators run only in the full suite;
//   - FAIL SAFE: if the registry and tiers.json disagree, or a changed file is inside no heavy or affected
//     validator's read paths, or the base commit cannot be found, the FULL suite runs (reason `full fallback`).
//
// `npm run validate` (validate-all.cjs with no arguments) stays the authority and is the full suite.
// This runner never changes what a validator checks, only which ones run.

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..", "..");
const TIERS_PATH = path.join(__dirname, "tiers.json");
const REGISTRY_PATH = path.join(__dirname, "validate-all.cjs");
const TIER_NAMES = ["critical-fast", "critical-heavy", "affected", "full-only"];

/** The registered validator names: the strings inside the MODULES array, `//` comments removed. */
function registeredNames(source) {
  const start = source.indexOf("const MODULES = [");
  const end = source.indexOf("];", start);
  if (start < 0 || end < 0) throw new Error("cannot find the MODULES array in validate-all.cjs");
  const body = source
    .slice(start, end)
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, ""))
    .join("\n");
  return [...body.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

function normalisePath(p) {
  return String(p).replace(/\\/g, "/").replace(/\/+$/, "");
}

/**
 * Whether a read path covers a repository-relative file. A directory covers everything under it.
 * `.` covers only the files directly in the repository root: the one-time trace records a read of a
 * top-level file as `.` and a read inside a folder as that folder, so `.` is never a whole-tree read.
 */
function covers(readPath, file) {
  const p = normalisePath(readPath);
  if (p === "" || p === ".") return file.indexOf("/") === -1;
  return file === p || file.startsWith(p + "/");
}

/** Everything that makes the registry and tiers.json disagree, or makes a tier entry unusable. */
function registryProblems(registered, tiers) {
  const problems = [];
  const regSet = new Set(registered);
  if (regSet.size !== registered.length) problems.push("the registry lists a validator more than once");
  const names = tiers.map((t) => t.name);
  if (new Set(names).size !== names.length) problems.push("tiers.json lists a validator more than once");
  for (const n of registered) if (!names.includes(n)) problems.push("registered but missing from tiers.json: " + n);
  for (const n of names) if (!regSet.has(n)) problems.push("in tiers.json but not registered: " + n);
  for (const t of tiers) {
    const where = String(t.name);
    if (!TIER_NAMES.includes(t.tier)) {
      problems.push(where + ": tier '" + t.tier + "' is not one of " + TIER_NAMES.join(", "));
      continue;
    }
    const hasPaths = Array.isArray(t.paths) && t.paths.length > 0;
    if (t.tier === "critical-heavy" || t.tier === "affected") {
      if (!hasPaths) problems.push(where + ": " + t.tier + " needs a non-empty paths list");
      else if (t.paths.some((p) => typeof p !== "string" || /^[A-Za-z]:|^\//.test(p))) {
        problems.push(where + ": paths must be repository-relative strings");
      }
    } else if (t.paths !== null) {
      problems.push(where + ": " + t.tier + " must have paths null");
    }
  }
  return problems;
}

/**
 * Which validators to run for `changed` (repository-relative file paths).
 * Returns { mode: 'selective' | 'full', reasons: string[], selected: [{ name, tier, reason }] }.
 * `selected` is in registry order, so the output reads like validate-all's.
 */
function selectValidators(registered, tiers, changed) {
  const problems = registryProblems(registered, tiers);
  if (problems.length) return fullSelection(registered, problems);

  const byName = new Map(tiers.map((t) => [t.name, t]));
  const mapped = tiers.filter((t) => t.tier === "critical-heavy" || t.tier === "affected");
  const unmapped = changed.filter((f) => !mapped.some((t) => t.paths.some((p) => covers(p, f))));
  if (unmapped.length) {
    return fullSelection(registered, ["changed file is inside no validator's read paths: " + unmapped.join(", ")]);
  }

  const selected = [];
  for (const name of registered) {
    const t = byName.get(name);
    if (t.tier === "critical-fast") {
      selected.push({ name, tier: t.tier, reason: "always" });
    } else if (t.tier === "critical-heavy" || t.tier === "affected") {
      const hit = changed.find((f) => t.paths.some((p) => covers(p, f)));
      if (hit !== undefined) selected.push({ name, tier: t.tier, reason: "touched: " + hit });
    }
  }
  return { mode: "selective", reasons: [], selected };
}

function fullSelection(registered, reasons) {
  return {
    mode: "full",
    reasons,
    selected: registered.map((name) => ({ name, tier: null, reason: "full fallback" })),
  };
}

function git(args) {
  const r = spawnSync("git", ["-C", ROOT, ...args], { encoding: "utf8" });
  if (r.error || r.status !== 0) {
    const msg = (r.stderr || (r.error && r.error.message) || "").trim();
    throw new Error("git " + args.join(" ") + " failed: " + msg);
  }
  return r.stdout;
}

function lines(text) {
  return text.split("\n").map((l) => normalisePath(l.trim())).filter((l) => l !== "");
}

/** Committed since base, staged, unstaged and untracked, as one sorted unique list. */
function changedFiles(base) {
  const files = new Set([
    ...lines(git(["diff", "--name-only", "--no-renames", base, "HEAD"])),
    ...lines(git(["diff", "--cached", "--name-only", "--no-renames"])),
    ...lines(git(["diff", "--name-only", "--no-renames"])),
    ...lines(git(["ls-files", "--others", "--exclude-standard"])),
  ]);
  return [...files].sort();
}

/** Resolves the base commit: `--base <ref>`, else the merge-base with origin/main. */
function resolveBase(explicit) {
  if (explicit !== null) {
    try {
      return git(["rev-parse", "--verify", "-q", explicit + "^{commit}"]).trim();
    } catch (e) {
      throw new Error("--base " + explicit + " does not name a commit");
    }
  }
  try {
    return git(["merge-base", "HEAD", "origin/main"]).trim();
  } catch (e) {
    throw new Error("cannot find a merge-base with origin/main; pass --base <ref>");
  }
}

function parseArgs(argv) {
  const out = { base: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--base") {
      if (i + 1 >= argv.length) throw new Error("--base needs a ref");
      out.base = argv[++i];
    } else if (a.startsWith("--base=")) {
      out.base = a.slice("--base=".length);
    } else {
      throw new Error("unknown argument: " + a);
    }
  }
  return out;
}

function loadInputs() {
  const registered = registeredNames(fs.readFileSync(REGISTRY_PATH, "utf8"));
  const tiers = JSON.parse(fs.readFileSync(TIERS_PATH, "utf8"));
  return { registered, tiers };
}

function main(argv) {
  const started = Date.now();
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    console.error("validate:change: " + e.message);
    return 2;
  }
  let base, changed;
  try {
    base = resolveBase(args.base);
    changed = changedFiles(base);
  } catch (e) {
    console.error("validate:change: " + e.message);
    return 2;
  }

  const { registered, tiers } = loadInputs();
  const sel = selectValidators(registered, tiers, changed);
  const count = (tier) => sel.selected.filter((s) => s.tier === tier).length;

  console.log("validate:change: base " + base.slice(0, 12) + "; " + changed.length + " changed file(s)");
  if (sel.mode === "full") {
    console.log("validate:change: FULL SUITE, because: " + sel.reasons.join("; "));
  } else if (changed.length === 0) {
    console.log("validate:change: no changed files; only the always-run validators");
  }
  for (const s of sel.selected) console.log("  run  " + s.name + "  (" + s.reason + ")");
  const notRun = registered.length - sel.selected.length;
  console.log("validate:change: running " + sel.selected.length + " of " + registered.length + " registered; not run " + notRun);

  const argsForChild = [REGISTRY_PATH];
  if (sel.mode === "selective") argsForChild.push("--only=" + sel.selected.map((s) => s.name).join(","));
  const child = spawnSync(process.execPath, argsForChild, { cwd: ROOT, stdio: "inherit", env: process.env });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (child.error) {
    console.error("validate:change: could not start the validator runner: " + child.error.message);
    return 1;
  }
  const passed = child.status === 0;
  const breakdown = sel.mode === "full"
    ? "full suite"
    : count("critical-fast") + " always, " + count("critical-heavy") + " critical-heavy, " + count("affected") + " affected";
  console.log(
    "validate:change: " + (passed ? "PASS" : "FAIL") + "; " + sel.selected.length + " validator(s) (" +
    breakdown + "); wall clock " + seconds + " s"
  );
  return passed ? 0 : 1;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  registeredNames,
  registryProblems,
  covers,
  selectValidators,
  changedFiles,
  loadInputs,
  TIER_NAMES,
};
