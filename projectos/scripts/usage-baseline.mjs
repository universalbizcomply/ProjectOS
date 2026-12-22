#!/usr/bin/env node
// usage-baseline.mjs: deterministic token and turn baseline over recorded model-seat runs.
//
// Reads files only. Makes zero model, network or provider calls, and reads no
// environment variables. Output contains logical labels, never ids, prompts or
// absolute local paths.
//
// Usage:
//   node projectos/scripts/usage-baseline.mjs [--streams <dir>] [--usage <dir>] [--out <file>]
//   node projectos/scripts/usage-baseline.mjs --self-check
//
// --streams <dir>  folder of raw Codex/Claude event streams (not committed). Optional.
//                  Streams are read only through the STREAM_MANIFEST names below.
// --usage <dir>    the usage root: the installation state's `usage` folder, holding one folder per project
//                  (`<project key>/YYYY-MM-DD.jsonl`), one JSON line per model call, written by the agent's adapters
//                  (schema projectos.usage-record/1). Optional. Every line of every project folder is read; a line that
//                  is not such a record is skipped and counted. Null counts are read as 0 and counted in `liveRecords`.
// --out <file>     write JSON there instead of stdout.
// --self-check     run arithmetic checks on in-memory fixtures and exit.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "..", "..");
const TOOL_TYPES = new Set(["command_execution", "tool_call"]);
const USAGE_SCHEMA = "projectos.usage-record/1";
const USAGE_FILE = /^(\d{4}-\d{2}-\d{2}|undated)\.jsonl$/;
// A usage record's CLI kind, as the agent writes it, mapped to the seat label this baseline uses.
const KIND_SEAT = { "claude-code-cli": "claude", "codex-cli": "codex", "codex-implementer-cli": "codex", "antigravity-cli": "antigravity" };

// ---------------------------------------------------------------------------
// Manifest: every record counted. Anything not listed here is not counted.
// ---------------------------------------------------------------------------

const COMMITTED = [];
for (let n = 1; n <= 15; n++) {
  COMMITTED.push({
    file: `docs/evidence/INBOX-PHASE2-20261221/raw/codex-review-round${n}.json`,
    seat: "codex", phase: "decision inbox Phase 2", pr: "PR #30", category: "governed", round: n,
  });
}
COMMITTED.push(
  { file: "docs/evidence/A9G-POSTMERGE-REVIEW-20261221/raw/pr26-review-round4-APPROVE.json", seat: "codex", phase: "PR #26 review", pr: "PR #26", category: "governed", round: 4 },
  { file: "docs/evidence/A9G-POSTMERGE-REVIEW-20261221/raw/pr27-review-round6-APPROVE.json", seat: "codex", phase: "PR #27 review", pr: "PR #27", category: "governed", round: 6 },
);
const BOOTSTRAP = "docs/evidence/A9G-BOOTSTRAP-20261221/raw";
for (const [file, seat] of [
  ["codex-reviewer-elevated-relative-path.json", "codex"],
  ["codex-reviewer-without-elevated-mode.json", "codex"],
  ["extension-codex-seat-plain.json", "codex"],
  ["live-adapter-review-exec-wrapper-neutral.json", "codex"],
  ["live-adapter-review-fullpath-prompt.json", "codex"],
  ["live-configured-codex-reviewer.json", "codex"],
  ["standalone-codex-reviewer-argv-fullpath.json", "codex"],
  ["extension-claude-seat-plain.json", "claude"],
  ["extension-claude-resume.json", "claude"],
  ["extension-claude-reviewer-argv.json", "claude"],
  ["standalone-claude-reviewer-argv.json", "claude"],
  ["antigravity-seat-plain.json", "antigravity"],
]) {
  COMMITTED.push({ file: `${BOOTSTRAP}/${file}`, seat, phase: "A9G bootstrap seat tests", pr: "A9G bootstrap (no PR)", category: "bootstrap-experiment" });
}

// Raw streams, read from --streams. Names are local file names; output uses only the logical label.
const STREAM_MANIFEST = [];
const addStream = (file, seat, phase, pr, category, round) =>
  STREAM_MANIFEST.push({ file, seat, phase, pr, category, round });
addStream("review-pr26.jsonl", "codex", "PR #26 review", "PR #26", "governed", 1);
addStream("review-pr26-r2.jsonl", "codex", "PR #26 review", "PR #26", "governed", 2);
addStream("review-pr26-r3.jsonl", "codex", "PR #26 review", "PR #26", "governed", 3);
addStream("review-pr26-r4.jsonl", "codex", "PR #26 review", "PR #26", "governed", 4);
addStream("review-pr27.jsonl", "codex", "PR #27 review", "PR #27", "governed", 1);
for (let n = 2; n <= 6; n++) addStream(`review-pr27-r${n}.jsonl`, "codex", "PR #27 review", "PR #27", "governed", n);
for (let n = 1; n <= 6; n++) addStream(`review-cx-r${n}.jsonl`, "codex", "CODEX-REVIEWER-READ-EVENTS", "PR #31", "governed", n);
for (let n = 1; n <= 16; n++) addStream(`speed-review-${n}.jsonl`, "codex", "speed benchmark fix (branch, unmerged)", "speed branch (no merged PR)", "governed", n);
for (let n = 1; n <= 15; n++) addStream(`inbox-review-${n}.jsonl`, "codex", "decision inbox Phase 2", "PR #30", "governed", n);
for (const f of ["codex-review.jsonl", "codex-review-noelev.jsonl", "live-codex-review.jsonl", "live-codex-review-e.jsonl", "live-codex-review-g.jsonl", "standalone-codex-review.jsonl"]) {
  addStream(f, "codex", "unattributed Codex experiments", "unattributed", "ad-hoc", null);
}
addStream("claude-review.json", "claude", "unattributed Claude experiments", "unattributed", "ad-hoc", null);
addStream("standalone-claude-review.json", "claude", "unattributed Claude experiments", "unattributed", "ad-hoc", null);

// ---------------------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------------------

function num(v) { return typeof v === "number" && Number.isFinite(v) ? v : 0; }

// Normalise one usage object. Codex/OpenAI: input_tokens includes cached_input_tokens.
// Claude: input_tokens excludes cache_creation and cache_read, so the input total adds them.
// Antigravity: input_tokens assumed to include cache_read_tokens (not confirmed by the record).
export function normaliseUsage(seat, u) {
  if (seat === "claude") {
    const cacheWrite = num(u.cache_creation_input_tokens);
    const cached = num(u.cache_read_input_tokens);
    return {
      input: num(u.input_tokens) + cacheWrite + cached,
      cached,
      cacheWrite,
      output: num(u.output_tokens),
      reasoning: num(u.output_tokens_details?.thinking_tokens),
    };
  }
  const cached = u.cached_input_tokens !== undefined ? num(u.cached_input_tokens) : num(u.cache_read_tokens);
  const input = num(u.input_tokens);
  if (cached > input) throw new Error(`cached (${cached}) exceeds input (${input}) for seat ${seat}`);
  return {
    input,
    cached,
    cacheWrite: num(u.cache_write_input_tokens),
    output: num(u.output_tokens),
    reasoning: num(u.reasoning_output_tokens) || num(u.thinking_tokens),
  };
}

// Walk a parsed JSON value. Collect usage objects, turn.started markers and tool calls.
// A raw stream wraps tool calls as item.completed with an inner item; the inner item is
// counted once, from the wrapper, and not walked again.
function walk(node, acc) {
  if (Array.isArray(node)) { for (const x of node) walk(x, acc); return; }
  if (!node || typeof node !== "object") return;
  if (node.usage && typeof node.usage === "object") acc.usages.push(node.usage);
  if (node.type === "turn.started") acc.turnsStarted++;
  if (typeof node.num_turns === "number") acc.numTurns = node.num_turns;
  if (node.type === "item.completed" && node.item && typeof node.item === "object") {
    if (TOOL_TYPES.has(node.item.type)) acc.toolCalls++;
    for (const [k, v] of Object.entries(node)) if (k !== "item" && v && typeof v === "object") walk(v, acc);
    return;
  }
  // Sanitised committed records use a flat event type.
  if (TOOL_TYPES.has(node.type)) acc.toolCalls++;
  for (const v of Object.values(node)) if (v && typeof v === "object") walk(v, acc);
}

function emptyAcc() { return { usages: [], turnsStarted: 0, toolCalls: 0, numTurns: null }; }

function turnsFor(acc) {
  if (acc.numTurns !== null) return acc.numTurns;
  if (acc.turnsStarted > 0) return acc.turnsStarted;
  return acc.usages.length;
}

// Returns { calls: [{...}], note } for one committed JSON record, or null if no usage.
export function callsFromJsonRecord(text, entry) {
  const acc = emptyAcc();
  walk(JSON.parse(text), acc);
  if (acc.usages.length === 0) return null;
  // A record with several usage objects (multi-turn) is split into one call each; turns are
  // divided evenly only when the record states a single turn count.
  const turns = turnsFor(acc);
  return acc.usages.map((u, i) => ({
    ...entry,
    ...normaliseUsage(entry.seat, u),
    turns: acc.usages.length === 1 ? turns : 1,
    toolCalls: i === 0 ? acc.toolCalls : 0,
    _index: i,
  }));
}

// Parse a raw JSONL event stream. One usage object per turn.completed; turns from turn.started.
export function callsFromStream(text, entry) {
  const acc = emptyAcc();
  let badLines = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let ev;
    try { ev = JSON.parse(line); } catch { badLines++; continue; }
    walk(ev, acc);
  }
  if (acc.usages.length === 0) return { calls: [], badLines };
  const turns = acc.turnsStarted > 0 ? acc.turnsStarted : acc.usages.length;
  return {
    badLines,
    calls: acc.usages.map((u, i) => ({
      ...entry,
      ...normaliseUsage(entry.seat, u),
      turns: acc.usages.length === 1 ? turns : 1,
      toolCalls: i === 0 ? acc.toolCalls : 0,
      _index: i,
    })),
  };
}

// Usage records written by the agent. One JSON line per model call. Only the fields below are read.
// A null count is read as 0 and counted, never guessed. A record of an unknown kind is skipped and counted.
export function callsFromUsageLine(line, nowLabel) {
  let row;
  try { row = JSON.parse(line); } catch { return { call: null, reason: "not JSON" }; }
  if (row === null || typeof row !== "object" || Array.isArray(row) || row.schema !== USAGE_SCHEMA) return { call: null, reason: "not a usage record" };
  const seat = KIND_SEAT[row.kind];
  if (seat === undefined) return { call: null, reason: "unknown kind" };
  const count = (v) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);
  const role = row.role === "reviewer" ? "reviewer" : row.role === "researcher" ? "researcher" : "implementer";
  const phase = typeof row.phaseId === "string" ? row.phaseId : "(no phase)";
  const input = count(row.inputTokens);
  const cached = count(row.cachedInputTokens);
  const output = count(row.outputTokens);
  const thinking = count(row.thinkingTokens);
  const turns = count(row.turns);
  const nulls = [input, cached, output, turns].filter((v) => v === null).length;
  return {
    call: {
      label: `${phase} ${role} ${nowLabel}`,
      seat,
      pr: phase,
      phase,
      category: role === "reviewer" ? "governed" : "live-other",
      round: count(row.round),
      input: input ?? 0,
      cached: cached ?? 0,
      cacheWrite: 0,
      output: output ?? 0,
      reasoning: thinking ?? 0,
      turns: turns ?? 0,
      toolCalls: 0,
      source: "usage-record",
      nullCounts: nulls,
    },
    reason: null,
  };
}

// Every usage file under the folder, every line. Returns the calls and the counts.
export function readUsageDir(root) {
  const projects = fs.existsSync(root) ? fs.readdirSync(root).filter((n) => fs.statSync(path.join(root, n)).isDirectory()).sort() : [];
  const calls = [];
  let files = 0;
  let read = 0;
  let skipped = 0;
  let withNulls = 0;
  for (const project of projects) {
    const dir = path.join(root, project);
    const names = fs.readdirSync(dir).filter((n) => USAGE_FILE.test(n)).sort();
    for (const name of names) {
      files += 1;
      const lines = fs.readFileSync(path.join(dir, name), "utf8").split(/\r?\n/);
      lines.forEach((line, i) => {
        if (line.trim() === "") return;
        const { call } = callsFromUsageLine(line, `${project}/${name}:${i + 1}`);
        if (call === null) { skipped += 1; return; }
        read += 1;
        if (call.nullCounts > 0) withNulls += 1;
        const { nullCounts, ...rest } = call;
        calls.push(rest);
      });
    }
  }
  return { calls, files, read, skipped, withNulls };
}

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------

const TOKEN_KEYS = ["input", "cached", "cacheWrite", "output", "reasoning", "turns", "toolCalls"];

function sumRows(rows) {
  const t = { calls: rows.length };
  for (const k of TOKEN_KEYS) t[k] = rows.reduce((s, r) => s + (r[k] || 0), 0);
  t.uncachedInput = t.input - t.cached;
  t.cacheHitRatio = t.input > 0 ? Math.round((t.cached / t.input) * 10000) / 10000 : null;
  return t;
}

function groupBy(rows, keyFn) {
  const m = new Map();
  for (const r of rows) {
    const k = keyFn(r);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  const out = {};
  for (const k of [...m.keys()].sort()) out[k] = sumRows(m.get(k));
  return out;
}

function median(xs) {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

// Build the baseline document from calls plus a list of skipped and missing items.
export function buildBaseline(calls, meta) {
  const live = meta.live === undefined ? {} : { liveRecords: meta.live };
  const rows = calls.map((c) => ({
    label: c.label,
    seat: c.seat, pr: c.pr, phase: c.phase, category: c.category, round: c.round,
    input: c.input, cached: c.cached, cacheWrite: c.cacheWrite, output: c.output,
    reasoning: c.reasoning, turns: c.turns, toolCalls: c.toolCalls, source: c.source,
  }));
  const governed = rows.filter((r) => r.category === "governed");
  const reviewInputs = governed.map((r) => r.input);
  return {
    schema: "projectos.usage-baseline/1",
    scope: "SMART-HARNESS-20261222: recorded model-seat runs only; tokens and turns, no money",
    counting: {
      inputIncludesCached: "Codex/OpenAI: input_tokens includes cached_input_tokens. Claude: input = input_tokens + cache_creation + cache_read (cache is separate from input_tokens). Antigravity: input assumed to include cache_read_tokens.",
      output: "output_tokens as recorded; reasoning is reported separately and assumed to be inside output for Codex",
      uncachedInput: "input - cached: the part of the input the model had to take in fresh",
      cacheHitRatio: "cached / input, per the input convention above; null when input is 0",
      turns: "num_turns if the record states it; otherwise turn.started count; otherwise one per usage object",
      toolCalls: "command_execution/tool_call events (sanitised records) or item.completed with those item types (raw streams)",
    },
    totals: sumRows(rows),
    bySeat: groupBy(rows, (r) => r.seat),
    byPr: groupBy(rows, (r) => r.pr),
    byPhase: groupBy(rows, (r) => r.phase),
    byCategory: groupBy(rows, (r) => r.category),
    governedReviewInput: {
      reviews: reviewInputs.length,
      medianInputPerReview: median(reviewInputs),
      meanInputPerReview: reviewInputs.length ? Math.round(reviewInputs.reduce((a, b) => a + b, 0) / reviewInputs.length) : null,
      maxInputPerReview: reviewInputs.length ? Math.max(...reviewInputs) : null,
    },
    records: rows,
    inputsCounted: meta.counted,
    duplicatesSkipped: meta.duplicates,
    recordsWithoutUsage: meta.noUsage,
    missing: meta.missing,
    ...live,
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function run(streamsDir, usageDir = null) {
  const counted = [];
  const noUsage = [];
  const missing = [];
  const duplicates = [];
  const all = [];
  const seen = new Map();

  const keyOf = (c) => [c.seat, c.input, c.cached, c.output].join("|");

  const addCalls = (calls, sourceLabel, label) => {
    calls.forEach((c, i) => {
      const key = keyOf(c);
      if (seen.has(key)) { duplicates.push({ source: sourceLabel, duplicateOf: seen.get(key) }); return; }
      seen.set(key, sourceLabel);
      const suffix = calls.length > 1 ? `#${i + 1}` : "";
      all.push({ ...c, label: `${label}${suffix}`, source: sourceLabel });
    });
  };

  for (const e of COMMITTED) {
    const abs = path.join(REPO_ROOT, e.file);
    if (!fs.existsSync(abs)) { missing.push({ source: e.file, reason: "file not found" }); continue; }
    const calls = callsFromJsonRecord(fs.readFileSync(abs, "utf8"), e);
    if (!calls) { noUsage.push({ source: e.file, reason: "no usage object" }); continue; }
    counted.push({ source: e.file, calls: calls.length });
    addCalls(calls, `committed:${e.file}`, e.round ? `${e.pr} review ${e.round}` : path.basename(e.file, ".json"));
  }

  if (!streamsDir) {
    missing.push({ source: "raw event streams", reason: "no --streams directory given; stream-only rounds are not counted" });
  } else {
    for (const e of STREAM_MANIFEST) {
      const abs = path.join(streamsDir, e.file);
      if (!fs.existsSync(abs)) { missing.push({ source: `stream:${e.file}`, reason: "file not found in --streams" }); continue; }
      const text = fs.readFileSync(abs, "utf8");
      const res = e.file.endsWith(".json")
        ? { calls: callsFromJsonRecord(text, e) ?? [], badLines: 0 }
        : callsFromStream(text, e);
      if (res.calls.length === 0) { noUsage.push({ source: `stream:${e.file}`, reason: "no turn.completed usage" }); continue; }
      counted.push({ source: `stream:${e.file}`, calls: res.calls.length, badLines: res.badLines });
      addCalls(res.calls, `stream:${e.file}`, e.round ? `${e.pr} review ${e.round}` : e.file);
    }
  }

  const staticMissing = [
    { source: "author-side Claude Code session", reason: "tokens of the session that wrote each PR are not recorded in any committed record" },
    { source: "implementer seats", reason: "no recorded implementer run with usage was found among the inputs" },
    { source: "wall-clock per round", reason: "no timestamps in Codex streams or committed records" },
    { source: "Claude total_cost_usd", reason: "present in Claude records but excluded: this baseline counts tokens and turns only" },
  ];
  let live;
  if (usageDir) {
    const u = readUsageDir(usageDir);
    // Usage records are never deduplicated: two calls with the same null counts are two calls.
    u.calls.forEach((c, i) => all.push({ ...c, label: `${c.label} #${i + 1}` }));
    live = { files: u.files, read: u.read, skipped: u.skipped, withNullCounts: u.withNulls, reviewerRecords: u.calls.filter((c) => c.category === "governed").length };
  }
  const doc = buildBaseline(all, { counted, duplicates, noUsage, missing: [...staticMissing, ...missing], live });
  return doc;
}

// ---------------------------------------------------------------------------
// Self-check: arithmetic on in-memory fixtures. No files, no network.
// ---------------------------------------------------------------------------

function selfCheck() {
  // Codex usage: input includes cached.
  const codex = normaliseUsage("codex", { input_tokens: 100, cached_input_tokens: 80, output_tokens: 10, reasoning_output_tokens: 3 });
  assert.deepEqual(codex, { input: 100, cached: 80, cacheWrite: 0, output: 10, reasoning: 3 });
  // Claude usage: input total adds cache write and read.
  const claude = normaliseUsage("claude", { input_tokens: 2, cache_creation_input_tokens: 34029, cache_read_input_tokens: 17750, output_tokens: 9 });
  assert.equal(claude.input, 2 + 34029 + 17750);
  assert.equal(claude.cached, 17750);
  // Antigravity usage: cache_read_tokens maps to cached.
  const agy = normaliseUsage("antigravity", { input_tokens: 12554, cache_read_tokens: 0, output_tokens: 30, thinking_tokens: 25 });
  assert.deepEqual(agy, { input: 12554, cached: 0, cacheWrite: 0, output: 30, reasoning: 25 });
  assert.throws(() => normaliseUsage("codex", { input_tokens: 1, cached_input_tokens: 2 }));

  // Stream parsing: two turn.started, one turn.completed usage, two tool calls.
  const stream = [
    '{"type":"thread.started","thread_id":"x"}',
    '{"type":"turn.started"}',
    '{"type":"item.completed","item":{"id":"i0","type":"agent_message","text":"hi"}}',
    '{"type":"item.completed","item":{"id":"i1","type":"command_execution"}}',
    '{"type":"item.completed","item":{"id":"i2","type":"tool_call"}}',
    '{"type":"turn.completed","usage":{"input_tokens":1000,"cached_input_tokens":800,"output_tokens":50,"reasoning_output_tokens":0}}',
    "not json",
  ].join("\n");
  const parsed = callsFromStream(stream, { seat: "codex", phase: "p", pr: "PR #0", category: "governed", round: 1 });
  assert.equal(parsed.calls.length, 1);
  assert.equal(parsed.calls[0].turns, 1);
  assert.equal(parsed.calls[0].toolCalls, 2);
  assert.equal(parsed.badLines, 1);

  // Aggregation: duplicate skipped, sums and ratio correct.
  const a = { seat: "codex", phase: "p", pr: "PR #0", category: "governed", round: 1, input: 1000, cached: 800, cacheWrite: 0, output: 50, reasoning: 0, turns: 1, toolCalls: 2, source: "s1", _index: 0 };
  const b = { ...a, round: 2, input: 500, cached: 100, output: 20, source: "s2" };
  const doc = buildBaseline([a, b], { counted: [], duplicates: [], noUsage: [], missing: [] });
  assert.equal(doc.totals.input, 1500);
  assert.equal(doc.totals.cached, 900);
  assert.equal(doc.totals.output, 70);
  assert.equal(doc.totals.turns, 2);
  assert.equal(doc.totals.cacheHitRatio, 0.6);
  assert.equal(doc.governedReviewInput.medianInputPerReview, 750);
  const zero = sumRows([{ input: 0, cached: 0 }]);
  assert.equal(zero.cacheHitRatio, null);

  // A usage record: fields read, nulls read as 0 and counted, other schemas and kinds skipped.
  const good = JSON.stringify({ schema: USAGE_SCHEMA, kind: "codex-cli", role: "reviewer", phaseId: "PH-1", inputTokens: 500, cachedInputTokens: 400, outputTokens: 20, thinkingTokens: null, turns: 1, round: null });
  const got = callsFromUsageLine(good, "f:1").call;
  assert.equal(got.seat, "codex");
  assert.equal(got.category, "governed");
  assert.equal(got.input, 500);
  assert.equal(got.turns, 1);
  assert.equal(got.nullCounts, 0);
  const withNull = callsFromUsageLine(JSON.stringify({ schema: USAGE_SCHEMA, kind: "claude-code-cli", role: "reviewer", phaseId: "PH-1", inputTokens: null, cachedInputTokens: null, outputTokens: 5, thinkingTokens: null, turns: 1 }), "f:2").call;
  assert.equal(withNull.input, 0);
  assert.equal(withNull.nullCounts, 2);
  assert.equal(callsFromUsageLine(JSON.stringify({ schema: "other/1", kind: "codex-cli" }), "f:3").call, null);
  assert.equal(callsFromUsageLine(JSON.stringify({ schema: USAGE_SCHEMA, kind: "mystery" }), "f:4").call, null);
  console.log("usage-baseline self-check: PASS");
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--self-check")) { selfCheck(); return; }
  const get = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
  const streams = get("--streams");
  const usage = get("--usage");
  const out = get("--out");
  const doc = run(streams ? path.resolve(streams) : null, usage ? path.resolve(usage) : null);
  const text = JSON.stringify(doc, null, 2) + "\n";
  if (out) fs.writeFileSync(path.resolve(out), text, "utf8");
  else process.stdout.write(text);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
