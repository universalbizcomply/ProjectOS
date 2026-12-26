"use strict";
/**
 * SAFE CONTINUATION ACROSS APPROVED PHASES — PROJECTOS-BOOT-CONTINUE1A.
 *
 * The unit and end-to-end tests prove today's behaviour; this pins the SHAPE of each new rule, because
 * every way of undoing one reads reasonably in a diff:
 *
 *   - "a prose gate is just documentation"            — and a plan's reservation stops binding
 *   - "no run evidence, assume no effect"             — and G4-11 fails open again
 *   - "checks run until they finish"                  — and one hung suite holds a run for ever
 *   - "delete the stale question"                     — and a planted answer can be revived
 *   - "a selection stop is a refusal"                 — and a finished phase reads as a broken run
 *   - "let continue pass an identity through"         — and the router becomes an authority
 *   - "prepare may as well commit"                    — and closure evidence commits itself
 *   - "the scope grant can be a directory"            — and governance files ride along with it
 *   - "keep the source-grant record as a fallback"    — and there are two grant routes again
 *
 * PROJECTOS-FINISH-WRITEPATHS1A adds section (10):
 *
 *   - "the scope sentence names the paths anyway"      — and prose is a grant route again
 *   - "a bad entry can just be skipped"                — and a grant quietly differs from the list
 *   - "the validator in the tree is the validator"     — and a worker grades its own work
 *   - "pinning can be optional"                         — and one call site runs the tree's copy
 *
 * PROJECTOS-FINISH-MULTIPROJECT1A adds section (11):
 *
 *   - "closure is for projectos"                       — and no other project's phase can ever close
 *   - "while we are committing, take the rest too"     — and unreviewed work rides a records commit
 *   - "the owner gate is only for the work"            — and a reserved phase commits behind the owner
 *   - "the decision is a record like the others"       — and ProjectOS commits its own closure decision
 *
 * PROJECTOS-FINISH-API-GATEKEEPER1A adds section (12):
 *
 *   - "the broker is just another transport"           — and a configured Host route is bypassed
 *   - "the agent may as well resolve it"               — and the key enters the agent process
 *   - "allowlist everything while we are here"         — and the credential pays for any project
 *
 * PROJECTOS-KERNEL-TRUTH1A adds section (15), five truth fixes carried from plan v1.15:
 *
 *   - "the stop line can say closure is never continued" — and it denies the close that follows it
 *   - "the broker is whatever carries no stamp"        — and the route is inferred, never recorded (D9)
 *   - "a dry run may as well write the brief"         — and the owner deletes run records by hand (D5)
 *   - "one funding sentence fits every receipt"        — and it is false for a receipt naming closure (D3)
 *   - "the route line already pins closurePrepared"     — and its clean-tree condition goes silently
 *   - "a test list may name a file twice"              — and the first list's needles are never checked
 *   - "the helper exists, so the sentence is fixed"     — and closure.ts keeps the hard-coded line unnoticed
 *
 * PROJECTOS-KERNEL-FOLLOWUP1A finishes D9 and D3 on the closure route, in rules ZT-4 and TR-7:
 *
 *   - "the closure turn can leave the broker unstamped" — and resume infers the route from silence again
 *   - "an unstamped wait is probably the broker's"     — and a legacy wait is committed by ProjectOS
 *   - "the old sentence was close enough"              — and the funding line misdescribes the receipt
 *
 * Each section (15) rule, and each of those ZT-4 and TR-7 cases, has a NAMED MUTATION; `selfTest` applies
 * it in memory and counts it killed only when THAT rule, and no other rule in this validator, fires.
 *
 * Every rule names one file and one construct. Comments are stripped first, so prose describing a rule
 * can neither satisfy nor break it. Reads files; runs nothing, calls no provider, mutates nothing.
 */
/*
 * What a pin here promises (contract 6, issue #14; residual C6-R1). A text pin catches an edit written in the source's own
 * style: the surrounding file's formatting and its direct-assignment form. Spelling variants that defeat a text pin
 * (unusual whitespace such as `break ;` or `a=b`, or an equivalent rewrite through a helper or alias) are NOT promised;
 * the test suite and the independent review of every governed change are what stand behind those. A conditional
 * assignment is in the promise. Follow-up F18 moves the single-assignment guarantees to a structural check.
 * Contract 7: the write counts of the BC-8n grant flags are token-level (lib/source-scan.cjs), and a mutation may carry
 * several edits, moved as one (`edits`), with every anchor checked against the pristine text first.
 */

const fs = require("fs");
const path = require("path");
const { writesTo, executableIndexOf, stripped } = require("./lib/source-scan.cjs");

const ROOT = path.resolve(__dirname, "..", "..");

const BRIEF_REL = "projectos/agent/src/loop/brief.ts";
const CLOSURE_GATE_REL = "projectos/agent/src/closureGate.ts";
const VERIFICATION_REL = "projectos/agent/src/loop/verification.ts";
const HANDOFF_REL = "projectos/agent/src/loop/gatekeeperHandoff.ts";
const CONTINUATION_REL = "projectos/agent/src/loop/programmeContinuation.ts";
const RUN_REL = "projectos/agent/src/commands/run.ts";
const CLOSURE_REL = "projectos/agent/src/commands/closure.ts";
const WORKERS_REL = "projectos/agent/src/loop/workers.ts";
const RUNNER_REL = "projectos/agent/src/loop/runner.ts";
const CONFIG_REL = ".projectops/project-config.json";
const RETIRED_GRANT_REL = ".projectops/authority/worker-source-grant.json";
const RECONCILE_REL = "projectos/agent/src/commands/reconcile.ts";
const PINNED_REL = "projectos/agent/src/loop/pinnedValidators.ts";
const PLAN_APPROVAL_REL = "projectos/agent/src/planApproval.ts";
const ENGINE_REL = "projectos/validators/plan-discovery-engine.cjs";
const SCHEMA_REL = "projectos/schemas/project-plan.schema.json";
const FINISH_PLAN_REL = "docs/projectos-finish-phases.json";
const TECHNICAL_REL = "projectos/agent/src/loop/technicalContinuation.ts";
const ELIGIBILITY_REL = "projectos/core/src/closureEligibility.ts";
const ALLOWLIST_REL = "projectos/security/installation-project-allowlist.json";
const CORE_AUTHORITY_REL = "projectos/core/src/closureAuthority.ts";
const CORE_TRANSPORT_REL = "projectos/core/src/closureTransport.ts";
const CLOSURE_WAIT_REL = "projectos/agent/src/closureWait.ts";
const CLOSURE_TURN_REL = "projectos/agent/src/loop/closureTurn.ts";
const GK_CONFIG_REL = "projectos/agent/src/loop/gatekeeperConfig.ts";
const CLOSURE_RESPONSES_REL = "projectos/agent/src/loop/transports/closureResponses.ts";
const GK_TURN_REL = "projectos/agent/src/loop/gatekeeperTurn.ts";
const RECEIPTS_REL = "projectos/agent/src/loop/ownerGateReceipts.ts";
const CORE_MODE_REL = "projectos/core/src/gatekeeperMode.ts";
const SELF_REL = "projectos/validators/val-projectos-boot-continue1a.cjs";

/** The proofs. A pinned shape whose behaviour nobody runs is a shape, not a protection. */
const TESTS = {
  "projectos/agent/test/ownerGateClassification.test.ts": ["FAIL CLOSED"],
  "projectos/agent/test/protectedEffectsEvidence.test.ts": ["rewritten", "PLANTED evidence record", "EVERY run counts"],
  "projectos/agent/test/checkTimeout.test.ts": ["timedOut"],
  "projectos/agent/test/staleInteractiveRequest.test.ts": ["already answered and acted on"],
  "projectos/agent/test/continuationEndToEnd.test.ts": [
    "prose owner gate",
    "AWAITING_CLOSURE",
    "HANDS OFF to the existing closure route",
    "closure prepare generates the closure records from the run",
    "SUBJECT_NOT_FROM_RUN",
    "FINDINGS_NOT_BOUND",
    "GIT-IGNORED content under its grant",
    "NESTED REPOSITORY under its grant",
    "with no writePaths, grants the worker-owned records only",
    "BASE-COMMIT validator, never the copy the run itself rewrote",
    "a FILE grant made into a directory",
    "ProjectOS commits and pushes EXACTLY those three, and G4 accepts",
    "without a proven technical delegation, closure prepare only GENERATES the three records",
    "the run's own records are committed and pushed, and the tree holds none",
    // PROJECTOS-FINISH-CONTINUE-INTEGRITY1A.
    "one continue carries on from a preparation that committed its records",
    "a preparation that only GENERATES its records (no technical delegation) stops there",
    "that BREAKS it fails on the phase copy",
    "CHANGES it and keeps it passing runs BOTH copies, in the run and in closure preparation",
    // PROJECTOS-KERNEL-TRUTH1A.
    "continue --dry-run on a phase with work left writes no execution brief or other run record",
    "route to the request only on a clean tree; one untracked file routes back to prepare",
  ],
  "projectos/agent/test/closureEndToEnd.test.ts": ["waits, boundedly, for the owner commit", "projectos continue routes on recorded state"],
  "projectos/agent/test/loopToolGrants.test.ts": ["passes through a link", "differs in case", "the retired source grant", "the execution records directory", "a star glob", "a sentence as an entry", "git-ignored output", "the closure delegation", "governed files", "the list alone decides", "not a non-empty path string", "Every plan v1.9 phase carries writePaths", "an agent instruction file", "flags a hook or settings directory", "FILE grant the worker made into a directory"],
  "projectos/agent/test/loopRunner.test.ts": ["a gatekeeper-directed dispatch gets only its released subset", "a dry run writes NOTHING — not even the brief — and starts nothing"],
  // PROJECTOS-FINISH-WRITEPATHS1A.
  "projectos/agent/test/pinnedValidators.test.ts": [
    "does NOT change the check result",
    "the child a pinned validator spawns is pinned too",
    "still judges the WORKER's tree",
    "a validator the worker ADDED cannot judge the phase",
    "outside the checkout and is removed afterwards",
    "reached through a JUNCTION still judges from the base commit",
    "leaves no directory behind",
    "removes the pin even when the work it wraps throws",
  ],
  "projectos/agent/test/loopOutcome.test.ts": ["a validator absent from the base commit cannot judge the phase", "never run unpinned"],
  "projectos/agent/test/planAuthoring.test.ts": ["writePaths are projected exactly, absent stays absent, and a malformed list is refused"],
  // PROJECTOS-FINISH-MULTIPROJECT1A.
  "projectos/agent/test/ownRecordsCommit.test.ts": [
    "commits and pushes EXACTLY the records",
    "when any uncommitted path is not one of the records",
    "when the phase reserves commit or push, or when no technical delegation is proven",
    "a head the remote does not already hold",
    "an unreadable owner-gate list reserves every technical action",
  ],
  "projectos/core/test/closure-eligibility.test.ts": ["a governed project other than projectos satisfies G4-1", "a plan for another project, or an unknown project, refuses"],
  // PROJECTOS-FINISH-API-GATEKEEPER1A.
  "projectos/agent/test/hostReviewPath.e2e.test.ts": ["NO broker opt-in, nothing is composed", "the trusted BROKER is composed in the pre-hybrid shape", "refused before dispatch: nothing posted, no ledger", "reaches the broker exactly once", "refused as ambiguous"],
  "projectos/agent/test/hybridClosureReconcile.test.ts": ["closure composes the trusted broker only on the committed opt-in with no Host route; reconcile composes none", "on the broker opt-in, a project the installation does not allowlist is refused before the closure request", "ProjectOS commits the decision, the phase closes and the close is persisted", "an INTERACTIVE answer is never committed by ProjectOS, grant or not", "without the grant the owner commit is required exactly as before, and a ProjectOS-identity commit is refused", "a delegation ProjectOS committed itself grants nothing", "a wait whose provenance was stripped is not an answer produced in the call", "with the grant but no technical delegation, nothing is committed",
    // PROJECTOS-KERNEL-FOLLOWUP1A.
    "the answer is stamped InstallationBrokerProviderAnswer with its response id, and ProjectOS commits and closes under the grant",
    "a broker-stamped wait is an answer produced in the call: a ProjectOS commit of it is accepted",
    "an UNSTAMPED broker-route wait fails closed",
    "the funding line is derived from the committed receipt scope, never the hard-coded sentence",
    "a receipt that records no scope is said to record none"],
  "projectos/core/test/gatekeeper-mode.test.ts": ["names the installation broker as an evidence class of its own, which no mode produces"],
  // PROJECTOS-FINISH-CONTINUE-INTEGRITY1A.
  "projectos/agent/test/continueIntegrity.test.ts": ["is added for a required validator the write paths name exactly", "is NOT added when the write paths do not cover the validator", "never turns an unsafe validator name into a path", "a phase copy that changes the checkout while it runs FAILS", "reads the checkout picture with a buffer large enough for a real checkout"],
  // PROJECTOS-FINISH-ZERO-TOUCH-CLOSURE1A.
  "projectos/agent/test/zeroTouchClosure.test.ts": ["with the grant, commits and pushes exactly the closure decision", "without the grant — absent, refused or judged invalid — commits nothing", "the grant never lifts a reserved commit or push", "with the grant, every other implementer-shaped or foreign identity is still refused"],
  "projectos/agent/test/closureTurn.test.ts": [
    "an invented decision time",
    "the request actually sent names the time of the question",
    // PROJECTOS-KERNEL-FOLLOWUP1A.
    "stamps an accepted closure broker answer InstallationBrokerProviderAnswer, with the provider response id",
    "stamps nothing for the pre-hybrid direct closure route",
    "stamps nothing for a closure rehearsal answer, even with a broker configured",
    "a Host-attested closure answer stays Host-stamped even when a broker is also composed",
  ],
  "projectos/core/test/closure-transport.test.ts": ["refuses the invented time the live agency closure carried", "an interactive answer saved while an earlier run waited has no lower bound"],
  // PROJECTOS-KERNEL-TRUTH1A.
  "projectos/agent/test/programmeContinuation.test.ts": ["never that closure is not continued through"],
  "projectos/agent/test/gatekeeperTurn.test.ts": ["stamps an accepted broker answer InstallationBrokerProviderAnswer, with the provider response id", "stamps nothing for the pre-hybrid direct route", "stamps nothing for a rehearsal answer, even with a broker configured"],
  "projectos/agent/test/hybridGatekeeper.test.ts": ["a Host-attested answer stays Host-stamped even when a broker is also configured"],
  "projectos/agent/test/gatekeeperDecisionEvidence.test.ts": ["writes the class and the response id, and refuses to relabel it"],
  "projectos/agent/test/ownerGateReceipts.test.ts": ["reads questionKinds as a closed, non-empty list", "says a receipt covers closure questions only when its scope names them"],
};

/** In-memory replacements for named files, set only while `selfTest` applies one named mutation. */
let MUTATED = null;
/** The rules that `check` found unreadable by the scanner in the text it last checked (contract 7, C7-05). */
let UNREADABLE_RULES = new Set();
/** The scanner's reason for each source that stripped() cannot read, keyed by its path (contract 9, C9-01): reported as BC-READ. */
let FILE_WHY = new Map();

function read(rel) {
  if (MUTATED !== null && Object.prototype.hasOwnProperty.call(MUTATED, rel)) return MUTATED[rel];
  const abs = path.join(ROOT, ...rel.split("/"));
  return fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null;
}

/**
 * Strip comments, so a rule is never satisfied — or broken — by prose describing it.
 *
 * Contract 9 (FU-3): the comments are blanked by the scanner's stripped(), which keeps every offset of the text, so the offsets read from this
 * text and from the scanner's lookups agree. Contract 9 (C9-01, C9-03): when stripped() fails for a source (an unterminated comment, or valid
 * code the scanner fails closed on, such as a regex statement after a closing brace), that is a FILE-LEVEL unreadability, whether or not any
 * scanner lookup reads the file. The text is then "" (never the raw text, where a commented-out check still satisfies a pin), the file is
 * reported as BC-READ on the real tree, and no mutation of it is credited as a kill in the mutation harness.
 */
function code(rel, text) {
  const blanked = stripped(text);
  if (blanked.ok) return blanked.text;
  FILE_WHY.set(rel, blanked.why);
  UNREADABLE_RULES.add(`file:${rel}`);
  return "";
}

/** The body of one top-level function, from its signature to the next top-level declaration. */
function fnBody(src, name) {
  const start = src.search(new RegExp(`(?:export )?function ${name}\\b`));
  if (start < 0) return null;
  const rest = src.slice(start + 1);
  const next = rest.search(/\n(?:export )?(?:function|const|interface|type) /);
  return next < 0 ? src.slice(start) : src.slice(start, start + 1 + next);
}

/**
 * Token-level write sites of one identifier (contract 7). Exactly `count` executable writes to `name` must exist, and
 * each expected site (exact text, executable, found once) must begin at one of them. Null when that holds; otherwise
 * the reason. A scanner failure is reported as a reason, never read as zero writes.
 */
function writeSitesProblem(text, name, count, sites) {
  const w = writesTo(text, name);
  if (!w.ok) return { problem: `the scanner cannot read the writes to ${name} (${w.why})`, unreadable: true };
  if (w.writes.length !== count) return { problem: `${w.writes.length} writes to ${name} as code, expected ${count}`, unreadable: false };
  for (const site of sites) {
    const found = executableIndexOf(text, site);
    if (!found.ok) return { problem: `the scanner cannot locate "${site}" (${found.why})`, unreadable: true };
    if (found.offsets.length !== 1) return { problem: `"${site}" occurs ${found.offsets.length} times as code, expected once`, unreadable: false };
    const at = found.offsets[0] + site.indexOf(name);
    if (!w.writes.some((x) => x.start === at)) return { problem: `"${site}" is not a write to ${name} as code`, unreadable: false };
  }
  return { problem: null, unreadable: false };
}

/**
 * The offset of a snippet that occurs exactly once AS CODE, or -1. The snippet is trimmed to its first token: the scanner takes
 * token-bounded snippets only. Ordering pins compare these offsets, so a string or a comment cannot stand in for a statement.
 * Contract 8 (N4): when the scanner cannot read the text, `rule` is marked unreadable. The -1 is then never read as "not
 * found": check() reports the rule as unreadable, and a mutation that makes it so is an error, never a kill.
 */
function codeOffset(text, snippet, rule) {
  const found = executableIndexOf(text, snippet.trimStart());
  if (!found.ok) {
    UNREADABLE_RULES.add(rule);
    return -1;
  }
  return found.offsets.length === 1 ? found.offsets[0] : -1;
}

/** The code offset of a snippet that occurs as code exactly once where the text at that offset starts with `prefix`, or -1 (see codeOffset). */
function codeOffsetWhere(text, snippet, prefix, rule) {
  const found = executableIndexOf(text, snippet.trimStart());
  if (!found.ok) {
    UNREADABLE_RULES.add(rule);
    return -1;
  }
  const at = found.offsets.filter((o) => text.startsWith(prefix, o));
  return at.length === 1 ? at[0] : -1;
}

/**
 * The text from the code offset of `from` up to the code offset of `to`, or null when either boundary is missing or they are not
 * in that order (contract 8, B1: BC-5 and TR-1 slice only between two code boundaries, both read as code, the first before the second).
 */
function codeSlice(text, from, to, rule) {
  const a = codeOffset(text, from, rule);
  const b = codeOffset(text, to, rule);
  return a >= 0 && b > a ? text.slice(a, b) : null;
}

/**
 * An UNINTERRUPTED executable sequence (contract 9, C9-02, C9-04; the form of PS-20 in the platform-stop validator): the first part occurs
 * once as code, and every later part follows the one before it with whitespace only between. The text is comment-blanked (code()). Returns
 * the offset of each part, or null. A scanner failure marks `rule` unreadable.
 */
function sequenceAt(text, parts, rule) {
  const first = codeOffset(text, parts[0], rule);
  if (first < 0) return null;
  const escape = (s) => s.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^${parts.map((p) => `(${escape(p)})`).join("\\s*")}`, "d");
  const m = pattern.exec(text.slice(first));
  if (m === null) return null;
  return m.indices.slice(1).map((ix) => first + ix[0]);
}

/**
 * MP-2c's parts (contract 9, C9-02, C9-04; GC9-02). ONE uninterrupted sequence, from the fully qualified remote ref through the fetch, the
 * ahead-behind count, its parse, the unreadable-or-unparsed refusal, the ahead-or-behind guard, its refusal, the closing brace and the statement
 * after it. Each part begins where the one before ends (whitespace only between) on the comment-blanked text, so a string's content is matched
 * too: the ref, the `HEAD...${upstream}` range, the rev-list flags and the parse regex are pinned exactly, as written. The first part is code
 * (no string token), so the sequence is anchored by executableIndexOf; the parts after it may hold template literals.
 */
const MP2C_PARTS = [
  "const upstream =",
  "`refs/remotes/${expectedRemote}/${expectedBranch}`;",
  "const fetched = git(sys, root, ['fetch', '--quiet', expectedRemote]);",
  "if (!fetched.ok) return refuseNow([`the remote '${expectedRemote}' could not be reached`]);",
  "const counts = git(sys, root, ['rev-list', '--left-right', '--count', `HEAD...${upstream}`]);",
  "const m = /^(\\d+)\\s+(\\d+)$/.exec(counts.out);",
  "if (!counts.ok || m === null) return refuseNow([`the relationship between HEAD and '${upstream}' could not be established`]);",
  "if (m[1] !== '0' || m[2] !== '0') {",
  "return refuseNow([`HEAD is ${m[1]} ahead and ${m[2]} behind '${upstream}'; ProjectOS commits its records only on a pushed, reconciled head`]);",
  "}",
  "const stoppedBeforeRecordsCommit = platformStopRefusal(sys, request.platformStopStateDir, STOP_BEFORE_ACT);",
];

/** F17. The edits of a mutation: its `edits` when it has them (a multi-edit move), else its single `from`/`to`. */
function editsOf(m) {
  return m.edits ? m.edits.map((e) => [e.from, e.to]) : [[m.from, m.to]];
}

/**
 * Applies the edits to the PRISTINE text (F17). Each anchor must occur exactly once in it, and no two edits may overlap.
 * Returns { text } or { problem }.
 */
function applyEdits(text, edits) {
  const spans = [];
  for (const [from, to] of edits) {
    if (typeof from !== "string" || from === "") return { problem: "an anchor is not a non-empty string" };
    const occurrences = text.split(from).length - 1;
    if (occurrences !== 1) return { problem: `an anchor occurs ${occurrences} times` };
    const start = text.indexOf(from);
    spans.push({ start, end: start + from.length, to });
  }
  spans.sort((a, b) => a.start - b.start);
  for (let k = 1; k < spans.length; k++) {
    if (spans[k].start < spans[k - 1].end) return { problem: "two edits overlap" };
  }
  let out = "";
  let at = 0;
  for (const s of spans) {
    out += text.slice(at, s.start) + s.to;
    at = s.end;
  }
  return { text: out + text.slice(at) };
}

/** The rule ids that fail on the given check output: the F17 baseline. */
function ruleSet(problems) {
  return new Set(problems.map((e) => e.split(":")[0]));
}

function check() {
  UNREADABLE_RULES = new Set();
  FILE_WHY = new Map();
  const errors = [];
  const E = (m) => errors.push(m);
  const files = {};
  for (const rel of [BRIEF_REL, CLOSURE_GATE_REL, VERIFICATION_REL, HANDOFF_REL, CONTINUATION_REL, RUN_REL, CLOSURE_REL, WORKERS_REL, RUNNER_REL, RECONCILE_REL, PINNED_REL, PLAN_APPROVAL_REL, ENGINE_REL, TECHNICAL_REL, ELIGIBILITY_REL]) {
    const raw = read(rel);
    if (raw === null) {
      E(`${rel} is missing`);
      return errors;
    }
    files[rel] = code(rel, raw.replace(/\r\n/g, "\n"));
  }

  // (1) PROSE OWNER GATES BIND. The brief carries the classified gates, an unclassifiable reservation
  // reserves every delegable technical action, and the brief is checked against a re-derivation.
  const brief = files[BRIEF_REL];
  if (!/requiredOwnerGates: classifyOwnerGates\(/.test(brief)) E("BC-1a: the brief no longer classifies the plan's owner gates");
  const classify = fnBody(brief, "classifyOwnerGates") || "";
  if (!/TECHNICAL_ACTIONS/.test(classify)) E("BC-1b: an unclassifiable owner gate no longer reserves every technical action");
  if (!/for \(const \[pattern, token\] of PROSE_ACTION_TOKENS\) \{\s*if \(pattern\.test\(gate\)\) gates\.add\(token\);\s*\}\s*reserveEveryTechnicalAction = true;/.test(classify)) {
    E("BC-1d: a prose owner gate can reserve less than every technical action");
  }
  if ((brief.match(/classifyOwnerGates\(declaredOwnerGates\(phase\['requiredOwnerGates'\]\)\)/g) || []).length !== 2) {
    E("BC-1e: a malformed owner-gate declaration can read as no gates");
  }
  if (!/ownerGateDerivationProblems\(/.test(fnBody(brief, "briefProvenanceProblems") || "")) {
    E("BC-1c: the brief's owner gates are no longer checked against a re-derivation from the plan");
  }

  // (2) G4-11 FAILS CLOSED on EVERY bound runner-recorded run of this phase.
  const gate = files[CLOSURE_GATE_REL];
  const effects = fnBody(gate, "protectedEffectOccurred") || "";
  const attested = fnBody(gate, "runAttestedNoEffect") || "";
  const runs = fnBody(gate, "phaseRunEvidence") || "";
  // Owner Card 28a: sessions are judged by their attempt ledger, and a session run before the ledger by its evidence (`phaseSessionsJudged`).
  const judgedSessions = fnBody(gate, "phaseSessionsJudged") || "";
  if (!/if \(sessions\.length === 0\) return true;/.test(effects)) E("BC-2a: absent run evidence no longer counts as a protected effect");
  if (!/digest\('hex'\) !== recorded\) return false;/.test(attested)) E("BC-2b: a rewritten effects attestation is no longer refused");
  if (!/PROTECTED_EFFECT_FIELDS\.every\(\(field\) => \(effects as Record<string, unknown>\)\[field\] === false\)/.test(attested)) {
    E("BC-2c: a protected effect field that is not exactly false is no longer an effect");
  }
  if (/projectos-v3\.session\.json/.test(gate)) E("BC-2d: the closure gate reads the retired V3 session file again");
  if (!/return !sessions\.every\(\(s\) => s\.established\);/.test(effects) || !/const sessions = phaseSessionsJudged\(sys, root, phaseId\);/.test(effects) ||
      !/for \(const run of phaseRunEvidence\(sys, root, phaseId\)\) \{/.test(judgedSessions) || !/: runAttestedNoEffect\(sys, root, run\)\);/.test(judgedSessions)) {
    E("BC-2e: G4-11 no longer judges every run of the phase; a later clean run can hide an earlier effect");
  }
  if (!/if \(name !== `\$\{sessionId\}\.evidence\.json`\) continue;/.test(runs) || !/session\['phaseId'\] !== phaseId/.test(runs)) {
    E("BC-2f: run evidence is no longer bound to the runner's session record, so a planted record counts as a run");
  }
  if (!/catch \{\s*return true;\s*\}/.test(effects)) E("BC-2g: G4-11 can throw instead of failing closed");
  const verificationSrc = files[VERIFICATION_REL];
  if (!/findingsSha256: findingsText === null \? null : createHash\('sha256'\)/.test(verificationSrc)) {
    E("BC-2h: the runner no longer records the digest of the findings it collected");
  }

  // (3) EVERY CHECK IS BOUNDED, AND A TIMEOUT IS NOT A PASS.
  const verification = files[VERIFICATION_REL];
  const runCheck = fnBody(verification, "runCheck") || "";
  if (!/timeoutMs,\s*\}\);/.test(runCheck)) E("BC-3a: a check is no longer run under a timeout");
  if (!/passed: r\.code === 0 && !timedOut,/.test(runCheck)) E("BC-3b: a check that timed out can pass");
  if (!/MAX_CHECK_TIMEOUT_MINUTES = 240;/.test(verification)) E("BC-3c: the check timeout ceiling changed");

  // (4) A STALE QUESTION IS ARCHIVED, NEVER DELETED, AND AN ACTED-ON ONE IS NEVER REVIVED.
  const handoff = files[HANDOFF_REL];
  const supersede = fnBody(handoff, "nodeInteractivePort") || "";
  if (!/consumed/.test(supersede) || !/already answered and acted on/.test(handoff)) E("BC-4a: superseding no longer refuses a consumed question");
  if (!/renameFile\(/.test(supersede) || /removeFile\(/.test(supersede)) E("BC-4b: a stale question is deleted rather than archived");

  // (5) A SELECTION STOP IS A RESULT, AND NONE OF THEM CONTINUES.
  const continuation = files[CONTINUATION_REL];
  const may = fnBody(continuation, "mayContinueAfter") || "";
  // Contract 8 (B1): the slice runs between two CODE boundaries, in order; a missing or unreadable one leaves it empty (BC-5a).
  const selBranch = codeSlice(may, "if (sel !== null)", "if (!attempt.ok)", "BC-5") || "";
  if (selBranch.length === 0) E("BC-5a: selection stops are no longer answered before the refusal branch");
  if (/continue: true/.test(selBranch)) E("BC-5b: a selection stop can continue the programme");
  if (!/sel\.phaseStatus === 'awaiting_closure'/.test(selBranch)) E("BC-5c: AWAITING_CLOSURE is no longer limited to a phase recorded awaiting_closure");
  if (!/const ownersStop = sel\.code === 'OWNER_DECISION_REQUIRED' \|\| sel\.code === 'PHASE_BLOCKED';/.test(selBranch) ||
      !/end: ownersStop \? 'STOPPED' : 'REFUSED',/.test(selBranch)) {
    E("BC-5d: a defect-class selection stop no longer ends REFUSED (non-zero) under --continue");
  }

  // (6) `continue` IS A ROUTER: it forwards waits and recovery choices, never an identity or authority.
  const runCmd = files[RUN_REL];
  if (!/const CONTINUE_FORWARDED_FLAGS = \['gate-wait-minutes', 'owner-wait-minutes', 'supersede-stale-request', 'worker'\] as const;/.test(runCmd)) {
    E("BC-6a: the flags `continue` forwards are no longer exactly its four waits and recovery choices");
  }
  const prepared = fnBody(runCmd, "closurePrepared") || "";
  if (!/evidence\['validatorsPass'\] !== true \|\| evidence\['checksPass'\] !== true/.test(prepared) ||
      !/since\.isAncestor && since\.substantive\.length === 0/.test(prepared)) {
    E("BC-6c: continue routes to the closure request on stale or failing closure records");
  }
  if (!/if \(route\.kind === 'defect'\) return fail\(1, /.test(fnBody(runCmd, "continueCommand") || "")) {
    E("BC-6e: projectos continue exits 0 on a defect-class selection stop");
  }
  if (!/supersedeStale: flags\['supersede-stale-request'\] === true,/.test(files[RECONCILE_REL])) {
    E("BC-6d: reconcile ignores --supersede-stale-request, the recovery the shared refusal names");
  }
  const cont = fnBody(runCmd, "continueCommand") || "";
  if (/delegated|'as'|identity|decidedBy/.test(cont) || /delegated|identity/.test(fnBody(runCmd, "handToClosure") || "")) {
    E("BC-6b: the continuation router passes an authority or identity to the command it routes to");
  }

  // (7) PREPARE GENERATES AND COMMITS NOTHING, FROM A RUN BOUND TO THE SUBJECT.
  const closure = files[CLOSURE_REL];
  const prepareFns = ["closurePrepare", "boundRun", "preparationTreeAnswer", "writePreparedRecords", "dirtyPaths", "aheadBehind"].map(
    (n) => fnBody(closure, n) || "",
  );
  if (prepareFns.some((b) => /'commit'|'push'|'add'/.test(b))) E("BC-7a: closure prepare runs a git commit, add or push");
  const writes = prepareFns.reduce((n, b) => n + (b.match(/sys\.writeText\(/g) || []).length, 0);
  if (writes !== 3 || (prepareFns[3].match(/sys\.writeText\(/g) || []).length !== 3) {
    E(`BC-7b: closure prepare writes ${writes} file(s), not exactly its three closure-tail records`);
  }
  if (!/workingTreeCleanAtRunStart: true/.test(prepareFns[3]) || !/if \(!git\.clean\)/.test(prepareFns[2])) {
    E("BC-7c: the validation record can claim a clean tree that was not checked");
  }
  const [prepare, bound] = prepareFns;
  for (const [id, re, what] of [
    ["BC-7f", /if \(suites\.problems\.length > 0\) \{\s*return fail\(2, \['REFUSED \(BAD_CHECK_CONFIG\)/, "a check configuration problem is silently dropped"],
    ["BC-7g", /REFUSED \(CHECK_SET_CHANGED\)/, "a check the run ran can vanish from the subject's checks"],
    ["BC-7h", /if \(after\.head !== subject \|\| !after\.reconciled\)/, "the subject is not re-pinned after the checks"],
  ]) {
    if (!re.test(prepare)) E(`${id}: closure prepare no longer refuses when ${what}`);
  }
  if (!/REFUSED \(FINDINGS_NOT_BOUND\)/.test(bound) || !/sha256\(findingsText\) !== recordedFindings/.test(bound)) {
    E("BC-7i: findings edited after the run are accepted as closure evidence");
  }
  if (!/REFUSED \(SUBJECT_NOT_FROM_RUN\)/.test(bound) || !/!isRunRecordPath\(l\) && !changed\.has\(l\)\);/.test(bound)) {
    E("BC-7j: the subject may carry changes the run did not make");
  }
  if (!/reviewsSource: 'worker-attested/.test(prepareFns[3])) E("BC-7k: the review claim is no longer labelled as the worker's");
  const wait = fnBody(closure, "awaitOwnerCommit") || "";
  if (!/for \(let i = 0; i < polls && !\(observed\.committed && observed\.matchesPresented\); i \+= 1\)/.test(wait)) {
    E("BC-7d: the owner-commit wait is no longer bounded by polls, or accepts something other than the presented commit");
  }
  if (!/MAX_OWNER_WAIT_MINUTES = 240;/.test(closure)) E("BC-7e: the owner-commit wait ceiling changed");

  // (8) THE IMPLEMENTER'S GRANT IS THE APPROVED writePaths, AND THE OLD ROUTES ARE GONE.
  const workers = files[WORKERS_REL];
  if (/WORKER_SOURCE_GRANTS|committedSourceGrants|worker-source-grant/.test(workers)) E("BC-8a: the retired source-grant route is back in the worker seam");
  if (!/export function toolGrantProblems\(args: readonly string\[\]\): readonly string\[\]/.test(workers)) {
    E("BC-8b: configuration may again be widened by a second grant source");
  }
  const judge = fnBody(workers, "judgeWritePath") || "";
  for (const [id, re, what] of [
    ["BC-8c", /rel\.startsWith\('\/'\) \|\| \/\^\[A-Za-z\]:\/\.test\(rel\)/, "absolute paths and drive letters"],
    ["BC-8d", /rel\.includes\(':'\)/, "alternate data streams"],
    ["BC-8e", /seg === '' \|\| seg === '\.' \|\| seg === '\.\.'/, "empty, dot and dot-dot segments"],
    ["BC-8f", /seg\.includes\('~'\)/, "8.3 short names"],
    ["BC-8g", /isSymbolicLink\(\)/, "links and junctions"],
    ["BC-8h", /differs in case from/, "case variants"],
    ["BC-8i", /if \(directory && FILE_ONLY_ROOTS\.some\(\(r\) => underOrEqual\(lower, r\) \|\| underOrEqual\(r, lower\)\)\) \{/, "directories that are, are inside, or contain governance roots"],
    ["BC-8j", /startsWith\(`\$\{absRoot\}\$\{sep\}`\)/, "paths that resolve outside the checkout"],
    ["BC-8q", /if \(!PATH_WORD\.test\(word\)\)/, "globs and characters outside the path alphabet"],
    ["BC-8s", /if \(!rel\.includes\('\/'\) && !word\.startsWith\('\.\/'\) && !statedDirectory\) \{\s*return fail\(`is a bare filename/, "bare filenames that may match at any depth"],
    ["BC-8t", /PROJECTOPS_DECLARABLE\.some\(/, "runtime records under .projectops"],
  ]) {
    if (!re.test(judge)) E(`${id}: the write grant no longer refuses ${what}`);
  }
  if (!/const PATH_WORD = \/\^\[A-Za-z0-9_\.\\-\/\\\\\]\+\$\/;/.test(workers)) {
    E("BC-8v: the path alphabet widened; a glob or lookalike can become part of a grant");
  }
  if (!/FILE_ONLY_ROOTS: readonly string\[\] = \['\.projectops', 'projectos\/validators', 'knowledge\/reports'\];/.test(workers)) {
    E("BC-8k: the file-only write roots changed");
  }
  if (!workers.includes("const NEVER_WRITABLE_SEGMENT = /^(?:\\.git.*|\\.claude|\\.husky|\\.vscode|con|prn|aux|nul|com\\d|lpt\\d)(?:\\..*)?$/i;") ||
      !/segments\.some\(\(seg\) => NEVER_WRITABLE_SEGMENT\.test\(seg\)\)/.test(judge)) {
    E("BC-8l: a repository database, hook or settings directory, or device name is writable by scope at some depth");
  }
  if (!/if \(isClosureTailPath\(rel, governed\)\) \{\s*return fail\(/.test(judge)) E("BC-8w: a closure record or the plan's governed state is grantable by scope");
  if (!/const PROJECTOPS_DECLARABLE: readonly string\[\] = \['\.projectops\/proof\/'\];/.test(workers)) {
    E("BC-8x: a governance trust root under .projectops is declarable by scope");
  }
  if (!/const inspected = inspectDirectory\(rel\);\s*if \(inspected === null\) return fail\(/.test(judge) || !/if \(inspected\.ignored\) \{\s*return fail\(/.test(judge) || !/if \(directory && inspected\.packageRoot\) \{\s*return fail\(/.test(judge)) {
    E("BC-8y: a directory grant can reach git-ignored output or a package root, or is granted when git cannot describe it");
  }
  const grantFn = fnBody(workers, "writePathGrants") || "";
  if (!/for \(const \[i, word\] of entries\.entries\(\)\) \{\s*if \(typeof word !== 'string' \|\| word === ''\) \{\s*problems\.push\(/.test(grantFn) ||
      !/const judged = judgeWritePath\(root, word, inspectDirectory, governed\);/.test(grantFn)) {
    E("BC-8z: a writePaths entry is no longer judged exactly as written, or a non-string entry is skipped instead of refused");
  }
  const declarable = (/const PROJECTOPS_DECLARABLE: readonly string\[\] = \[([\s\S]*?)\];/.exec(workers) || [])[1] || "";
  if (/execution|closure|validation|phases|gatekeeper-ledger|gatekeeper-decisions|gatekeeper-interactive|work\.v1|current-state/.test(declarable)) {
    E("BC-8u: a record the runtime writes is declarable by scope");
  }
  const runner = files[RUNNER_REL];
  if (!/const declaredWritePaths = phaseWritePaths\(context\.plan, phaseId\);/.test(runner) ||
      !/const governedForGrant: readonly string\[\] = \[\s*\.\.\.\(memory\?\.planPath === undefined/.test(runner) ||
      !/const grantInspector = gitDirectoryInspector\(sys, root\);\s*const writeGrant = writePathGrants\(root, declaredWritePaths\.entries, grantInspector, governedForGrant\);/.test(runner) ||
      !/const correctionPathProblem = \(path: string\): string \| null =>\s*correctionFileProblem\(root, path, grantInspector, governedForGrant\);/.test(runner) ||
      !/\.\.\.\(memory\?\.currentStatePath === undefined \? \[\] : \[memory\.currentStatePath\]\)/.test(runner) ||
      !/const grantProblems = \[\.\.\.declaredWritePaths\.problems, \.\.\.writeGrant\.problems\];\s*if \(grantProblems\.length > 0\) \{\s*return refused\(/.test(runner) ||
      !/REFUSED \(WRITE_PATHS_REFUSED\)/.test(runner)) {
    E("BC-8m: the runner no longer derives the grant from the approved writePaths, or no longer refuses on a bad list");
  }
  // N7: new git-ignored content under a grant ends the run for the owner.
  if (!/const ignoredBefore = gitIgnoredUnder\(sys, root, attemptGranted\);/.test(runner) ||
      !/const ignoredAfter = gitIgnoredUnder\(sys, root, attemptGranted\);/.test(runner) ||
      !/if \(createdIgnored === null \|\| createdIgnored\.length > 0\) \{\s*stop = \{\s*code: 'SCOPE_DECISION',/.test(runner)) {
    E("BC-8aa: a worker can create git-ignored content under its grant without the run stopping");
  }
  if (!/const attemptGranted = grantedPaths\(argvGrants\(attemptWorker\.args\)\);/.test(runner)) {
    E("BC-8ab: the hidden-content snapshot no longer covers every write grant the worker holds");
  }
  if (!/if \(ignoredBefore === null\) \{[\s\S]{0,400}?code: 'SCOPE_DECISION',[\s\S]{0,300}?break;/.test(runner)) {
    E("BC-8ac: a worker is dispatched when git cannot take the before-picture");
  }
  const hidden = fnBody(workers, "gitIgnoredUnder") || "";
  if (!/l\.startsWith\('\?\? '\) && path\.endsWith\('\/'\)/.test(hidden) || !/path\.split\('\/'\)\.some\(\(seg\) => \/\^\\\.git\/i\.test\(seg\)\)/.test(hidden)) {
    E("BC-8ad: a nested repository or a new .git* file under a grant is no longer hidden content");
  }

  if (!/if \(directory && governed\.some\(\(g\) => underOrEqual\(/.test(judge)) E("BC-8af: a directory over a governed file is grantable");
  if (!/itself\.failure !== undefined/.test(fnBody(workers, "gitDirectoryInspector") || "")) {
    E("BC-8ag: a check-ignore that timed out or never started reads as 'not ignored'");
  }
  // BC-8n, as reworded for owner Card 20a (22 Dec 2026, "a retry keeps the worker's write permission for the
  // phase's own approved files"). The implementer's approved write grant reaches the FIRST dispatch, every
  // ORDINARY correction retry (each one counted against the objective's budget, which is where
  // `approvedGrantOnRetry` is set), and the one dispatch right after an independent reviewer's rejection (RC-1,
  // owner 2026-10-30). A gatekeeper-directed correction carries only the subset `authoriseCorrection` released,
  // and never sets the flag. The approved grant is named exactly four times in code: the composition, the budget
  // guard, the one post-rejection re-grant, and the powerless-phase test of the consult-first block.
  // The write counts are token-level now (contract 7). Today `writeGrantSpent` has two executable writes: its declaration
  // (`= false`) and the composition's `= true`. `approvedGrantOnRetry` has three: its declaration (`= false`), the
  // composition's reset (`= false`), and the one ordinary-retry `= true` that sits right before `attempts = decision.attempt`.
  // Every other form (unspaced, compound, logical, destructured) is a write too, so each one is counted, not spelt.
  // The `writeGrant.grants` mention count (4) is not a write count and stays a text count.
  const runnerRaw = read(RUNNER_REL).replace(/\r\n/g, "\n");
  for (const [name, count, sites] of [
    ["writeGrantSpent", 2, ["let writeGrantSpent = false;", "writeGrantSpent = true;"]],
    ["approvedGrantOnRetry", 3, ["let approvedGrantOnRetry = false;", "writeGrantSpent = true;\n    approvedGrantOnRetry = false;", "approvedGrantOnRetry = true;\n    attempts = decision.attempt;"]],
  ]) {
    const outcome = writeSitesProblem(runnerRaw, name, count, sites);
    if (outcome.unreadable) UNREADABLE_RULES.add("BC-8n");
    if (outcome.problem !== null) E(`BC-8n: the grant flag ${name} is written other than the approved way: ${outcome.problem}`);
  }
  if (!/const approvedDue = !writeGrantSpent \|\| approvedGrantOnRetry;\s*const attemptGrants = \[\.\.\.\(approvedDue \? writeGrant\.grants : \[\]\), \.\.\.correctionGrants\];\s*writeGrantSpent = true;\s*approvedGrantOnRetry = false;/.test(runner) ||
      !/approvedGrantOnRetry = true;\s*attempts = decision\.attempt;/.test(runner) ||
      (runner.match(/writeGrant\.grants/g) || []).length !== 4 ||
      !/if \(attempts < MAX_CORRECTION_ATTEMPTS && writeGrant\.grants\.length > 0 && reviewOnly === null\) \{[\s\S]{0,900}?attempts \+= 1;[\s\S]{0,300}?correctionGrants = writeGrant\.grants;/.test(runner) ||
      (runner.match(/correctionGrants = writeGrant\.grants;/g) || []).length !== 1 ||
      !/correctionGrants = authorised\.correction\.grants;/.test(runner)) {
    E("BC-8n: a correction dispatch can carry the implementer's write grant other than the first dispatch, an ordinary retry or the one owner-approved dispatch after an independent rejection (RC-1), or the first dispatch lost it");
  }
  if (read(RETIRED_GRANT_REL) !== null) E(`BC-8o: the retired ${RETIRED_GRANT_REL} is present again`);
  // THE WORKER ARGS ONLY: the Speed benchmark CHECK legitimately names its own script.
  let workerArgs = "";
  try {
    const cfg = JSON.parse(read(CONFIG_REL) || "{}");
    workerArgs = JSON.stringify(((cfg.execution || {}).workers || []).map((w) => w.args || []));
  } catch {
    E("BC-8p: the project configuration is not readable JSON");
  }
  if (/projectos\/speed|docs\/speed|validate-speed-/.test(workerArgs)) E("BC-8p: the worker configuration still carries the retired Speed grants");

  // (10) WRITE GRANTS ARE DATA; VALIDATORS JUDGE FROM THE BASE COMMIT — PROJECTOS-FINISH-WRITEPATHS1A.
  // FW-1: prose is no grant route. The negation list, the path-word parser and the scope reader are gone
  // from the worker seam, and the list reader reads `writePaths` alone.
  if (/\bNEGATION\b|scopePathWords|scopeWriteGrants|BARE_FILE/.test(workers)) E("FW-1a: a prose grant route (negation list, path-word parser or scope reader) is back in the worker seam");
  const listFn = fnBody(workers, "phaseWritePaths") || "";
  if (!/const raw = phase\?\.\['writePaths'\];/.test(listFn) || /scope/i.test(listFn) || /scope/i.test(grantFn)) {
    E("FW-1b: the write grant reads something other than the phase's writePaths");
  }
  if (!/if \(!Array\.isArray\(raw\)\) return \{ entries: \[\], problems: \[`phase \$\{phaseId\} declares writePaths that is not a list`\] \};/.test(listFn)) {
    E("FW-1c: a writePaths that is not a list reads as no paths instead of refusing");
  }
  if (/phaseScopeText\(context\.plan, phaseId\), gitDirectoryInspector/.test(runner)) E("FW-1d: the runner builds a grant from the scope text again");
  // FW-2: every validator check is built from a pin, and there is no unpinned way to build one.
  const checksFn = fnBody(verification, "checksFor") || "";
  if (!/configured: readonly ConfiguredCheck\[\],\s*pin: ValidatorPin,\s*\): readonly CheckSpec\[\]/.test(checksFn)) E("FW-2a: checksFor no longer requires a validator pin");
  if (!/args: \['--require', pin\.loader, script\],/.test(checksFn) || (checksFn.match(/args: \[script\]/g) || []).length !== 0) {
    E("FW-2b: a validator check can run the working tree's copy instead of the pinned one");
  }
  if (!/if \(!pin\.ok\) \{[\s\S]{0,300}?unrunnable:/.test(checksFn) || !/if \(!pin\.files\.has\(`\$\{PINNED_VALIDATOR_ROOT\}\/\$\{name\}\.cjs`\)\) \{[\s\S]{0,400}?unrunnable:/.test(checksFn)) {
    E("FW-2c: a validator absent from the base commit, or an unpinnable base, no longer makes the check unrunnable");
  }
  if (!/pin: ValidatorPin,\s*\): readonly CheckSpec\[\] \{\s*return checksFor\(sys, root, brief\.phase\.requiredValidators, configured, pin\);/.test(fnBody(verification, "requiredChecks") || "")) {
    E("FW-2d: requiredChecks no longer passes its pin through");
  }
  // FW-3: both call sites pin — the run to the brief's base commit, closure preparation to the run's.
  // (PROJECTOS-FINISH-CONTINUE-INTEGRITY1A adds the phase copy beside the pinned checks; CI-3 pins that.)
  if (!/withPinnedValidators\(sys, root, String\(brief\.repository\.head\), \(pin\) => \[\s*\.\.\.runChecks\(sys, root, requiredChecks\(sys, root, brief, suites\.checks, pin\)\),/.test(runner)) {
    E("FW-3a: the loop's checks are no longer pinned to the brief's base commit");
  }
  const prepareFn = fnBody(files[CLOSURE_REL], "closurePrepare") || "";
  if (!/const base = typeof run\['baseHead'\] === 'string' \? run\['baseHead'\] : '';\s*if \(!\/\^\[0-9a-f\]\{40\}\$\/\.test\(base\)\) \{\s*return fail\(2, \['REFUSED \(RUN_BASE_UNKNOWN\)/.test(prepareFn) ||
      !/withPinnedValidators\(sys, root, base, \(pin\) => \{[\s\S]{0,400}?const pinnedSpecs = checksFor\(sys, root, names\('requiredValidators'\), suites\.checks, pin\);/.test(prepareFn)) {
    E("FW-3b: closure preparation no longer runs the validators from the run's base commit");
  }
  // FW-4: the pin itself — what is pinned, from where, and that it cannot leak into the checkout.
  const pinned = files[PINNED_REL];
  if (!/export const PINNED_VALIDATOR_ROOT = 'projectos\/validators';/.test(pinned) || !/const PINNED_CODE = \/\\\.\(\?:js\|cjs\|json\)\$\/i;/.test(pinned)) {
    E("FW-4a: the pinned code set changed");
  }
  const pinFn = fnBody(pinned, "pinValidators") || "";
  if (!/if \(!\/\^\[0-9a-f\]\{40\}\$\/\.test\(commit\)\) return fail\(/.test(pinFn) || !/mkdtempSync\(join\(tmpdir\(\), 'projectos-pinned-'\)\)/.test(pinFn)) {
    E("FW-4b: the pin accepts a movable revision, or is written somewhere other than a fresh directory outside the checkout");
  }
  if (!/if \(blob\.code !== 0 \|\| blob\.failure !== undefined\) \{[\s\S]{0,200}?return fail\(/.test(pinFn)) E("FW-4c: a validator file git cannot show is skipped instead of failing the pin");
  // The loader is a template whose own lines start with `const`, so it is sliced to the next export.
  const loaderAt = pinned.indexOf("export function pinnedLoaderSource");
  const loaderSrc = loaderAt < 0 ? "" : pinned.slice(loaderAt, pinned.indexOf("export function pinValidators", loaderAt));
  if (!/Module\._extensions\[".js"\] = function/.test(loaderSrc) || !/Module\._extensions\[".json"\] = function/.test(loaderSrc) ||
      !/process\.env\.NODE_OPTIONS = /.test(loaderSrc) || !/is not in the phase's base commit/.test(loaderSrc) ||
      !/const p = pinnedPath\(filename\);\s*if \(p === null\) \{[\s\S]{0,240}?return js\(module, filename\);\s*\}\s*module\._compile\(fs\.readFileSync\(p, "utf8"\)/.test(loaderSrc) ||
      !/const p = pinnedPath\(filename\);\s*if \(p === null\) return json\(module, filename\);\s*module\.exports = JSON\.parse\(fs\.readFileSync\(p, "utf8"\)/.test(loaderSrc)) {
    E("FW-4d: the loader no longer compiles every pinned code file from the base commit, or no longer pins child processes");
  }
  // FW-4e (ECC SECURITY H1): a root reached through a junction or link still pins, and validator code the
  // loader cannot place under the root — or an entry it did not pin — refuses instead of loading the tree's copy.
  if (!/try \{ ROOTS\.push\(fs\.realpathSync\.native\(CFG\.root\)\); \} catch/.test(loaderSrc) ||
      !/if \(rel === null\) \{\s*if \(\/\[\\\\\\\\\/\]projectos\[\\\\\\\\\/\]validators\[\\\\\\\\\/\]\/i\.test\(abs\)\) \{\s*throw new Error\(/.test(loaderSrc) ||
      !/if \(p === null\) \{\s*if \(module\.id === "\."\) throw new Error\(/.test(loaderSrc)) {
    E("FW-4e: a governed root reached through a junction, or an unpinnable validator entry, falls through to the working tree's copy");
  }
  if (!/for \(const ext of Object\.keys\(Module\._extensions\)\) \{\s*if \(ext === "\.js" \|\| ext === "\.json"\) continue;[\s\S]{0,400}?throw new Error\(/.test(loaderSrc)) {
    E("FW-4f: validator code of another registered extension loads from the working tree instead of refusing");
  }
  if (!/\} catch \{\s*removeDir\(dir\);\s*return fail\('the pinned validators could not be written outside the checkout'\);/.test(pinFn)) {
    E("FW-4g: a pin that cannot be written throws out of the run, or leaves its directory behind");
  }
  // FW-7 (ECC SECURITY M3, M4): what a worker creates beneath a grant is held to the entry rules.
  const hiddenFn = fnBody(workers, "gitIgnoredUnder") || "";
  if (!/\.some\(\(seg\) => NEVER_WRITABLE_SEGMENT\.test\(seg\)\) \|\|\s*AGENT_INSTRUCTION_FILE\.test\(/.test(hiddenFn)) {
    E("FW-7a: a hook or settings directory or an agent instruction file created beneath a directory grant no longer stops the run");
  }
  if (!/if \(AGENT_INSTRUCTION_FILE\.test\(segments\[segments\.length - 1\] \?\? ''\)\) \{\s*return fail\(/.test(judge) ||
      !/const AGENT_INSTRUCTION_FILE = \/\^\(\?:CLAUDE\|AGENTS\|GEMINI\)\(\?:\\\.local\)\?\\\.md\$\/i;/.test(workers)) {
    E("FW-7b: an agent instruction file is grantable as a write path");
  }
  if (!/\.\.\.ignoredAfter\.filter\(\(p\) => !ignoredBefore\.includes\(p\)\), \.\.\.fileGrantsNotFiles\(root, argvGrants\(attemptWorker\.args\)\)\]/.test(runner) ||
      !/if \(!lstatSync\(resolvePath\(root, .*\.isFile\(\)\) out\.push\(rel\);/.test(fnBody(workers, "fileGrantsNotFiles") || "")) {
    E("FW-7c: a file grant the worker made into a directory no longer stops the run");
  }
  // FW-5: the plan carries writePaths exactly — engine, approval and schema.
  if (!/\.\.\.\(p\.writePaths === undefined \? \{\} : \{ writePaths: Array\.isArray\(p\.writePaths\) \? p\.writePaths\.slice\(\) : p\.writePaths \}\),/.test(files[ENGINE_REL])) {
    E("FW-5a: the plan engine no longer carries writePaths exactly as stated");
  }
  if (!/problems\.push\(`phase \$\{id\} declares writePaths that is not a list of non-empty path strings`\);/.test(files[PLAN_APPROVAL_REL])) {
    E("FW-5b: plan approval accepts a writePaths list the runtime could not use as written");
  }
  try {
    const schema = JSON.parse(read(SCHEMA_REL) || "{}");
    const wp = (((schema.properties || {}).phases || {}).items || {}).properties || {};
    if (!wp.writePaths || wp.writePaths.type !== "array" || (wp.writePaths.items || {}).minLength !== 1) E("FW-5c: the plan schema no longer types writePaths as a list of non-empty strings");
  } catch {
    E("FW-5c: the plan schema is not readable JSON");
  }
  // FW-6: the plan v1.9 phases themselves carry writePaths.
  try {
    const finish = JSON.parse(read(FINISH_PLAN_REL) || "{}");
    const phases = Array.isArray(finish.phases) ? finish.phases : [];
    if (phases.length === 0 || phases.some((p) => !Array.isArray(p.writePaths) || p.writePaths.length === 0)) E("FW-6: a plan v1.9 phase carries no writePaths");
  } catch {
    E("FW-6: the plan v1.9 source is not readable JSON");
  }

  // (11) CLOSURE FOR ANY GOVERNED PROJECT; ONE OWNER COMMIT PER PHASE — PROJECTOS-FINISH-MULTIPROJECT1A.
  const eligibility = files[ELIGIBILITY_REL];
  if (!/check\(\s*'G4-1',\s*facts\.governedProjectId\.trim\(\) !== '' && facts\.planProjectId === facts\.governedProjectId,/.test(eligibility) ||
      /=== 'projectos'/.test(eligibility)) {
    E("MP-1: G4-1 no longer judges the governed project by its own id, or is scoped to one project again");
  }
  const technical = files[TECHNICAL_REL];
  const ownFn = fnBody(technical, "commitOwnRecords") || "";
  if (!/const ownerOnly = enforcedOwnerOnlyActions\(request\.phaseOwnerGates, technicalDelegationCondition\(request\.delegation\)\)/.test(ownFn) ||
      !/const reserved = \['commit', 'push'\]\.filter\(\(a\) => ownerOnly\.includes\(a\)\);\s*if \(reserved\.length > 0\) \{\s*return \{ kind: 'RESERVED'/.test(ownFn)) {
    E("MP-2a: ProjectOS commits its records when the phase or the constitutional floor reserves commit or push");
  }
  // Contract 8 (B1): CODE offsets. The filter, its refusal and the staging statement are read from their executable prefixes
  // (the full snippets hold string tokens, which the scanner does not match); `staged` is the executable anchor for 'add'.
  const stagedAt = (rule) => codeOffsetWhere(ownFn, "const staged = sys.exec(", "const staged = sys.exec('git', ['--literal-pathspecs', '-C', root, 'add', '--', ...dirty]);", rule);
  const foreignAt = codeOffsetWhere(ownFn, "const foreign = dirty.filter((p) => p.endsWith(", "const foreign = dirty.filter((p) => p.endsWith('/') || !request.isOwnRecord(p));", "MP-2b");
  const foreignIfAt = codeOffsetWhere(ownFn, "if (foreign.length > 0) {", "if (foreign.length > 0) {\n    return refuseNow(", "MP-2b");
  const addAt = stagedAt("MP-2b");
  if (foreignAt < 0 || foreignIfAt < foreignAt || addAt < 0 || foreignIfAt > addAt) E("MP-2b: a records commit can carry a path that is not one of the caller's records");
  // Contract 9 (C9-02, C9-04, F22): MP-2c is ONE uninterrupted executable sequence, the form PS-20 takes in the platform-stop validator: the
  // the remote ref, the fetch, the ahead-behind count and its parse, the guard's refusal, the guard header, its refusal, the guard's closing
  // brace and the statement after it, each beginning where the one before ends (whitespace only between; comments are blanked, string contents
  // are not). Removing the fetch, an ahead-behind range that names the local branch, a parse that reads a fixed '0 0', or a statement inserted
  // between the count and the guard breaks it, as does a refusal moved into another guard, an emptied guard, an `else if` after an empty branch,
  // or a guard inside an enclosing conditional. The sequence starts at the code statement `const upstream =`.
  const records2c = sequenceAt(ownFn, MP2C_PARTS, "MP-2c");
  const addAtFor2c = stagedAt("MP-2c");
  if (records2c === null || addAtFor2c < 0 || addAtFor2c <= records2c[records2c.length - 1]) E("MP-2c: a records commit can be made on a head the remote does not already hold");
  if (!/const parent = git\(sys, root, \['rev-parse', 'HEAD~1'\]\);\s*if \(!parent\.ok \|\| parent\.out !== head\.out\) \{/.test(ownFn) ||
      !/const upstream = `refs\/remotes\/\$\{expectedRemote\}\/\$\{expectedBranch\}`;/.test(ownFn)) {
    E("MP-2f: the records push can carry a commit other than the records commit, or reads a shadowable remote ref");
  }
  if (!/p\.endsWith\('\/'\) \|\| !request\.isOwnRecord\(p\)/.test(ownFn) || (ownFn.match(/'--literal-pathspecs'/g) || []).length < 3) {
    E("MP-2g: a directory entry can be a record, or a record path is read as a pathspec pattern");
  }
  // MP-7 (ECC SECURITY M1): every ProjectOS commit carries the implementer identity the owner check refuses.
  // The identity is named once; PROJECTOS-FINISH-ZERO-TOUCH-CLOSURE1A exports it for the grant's exact match.
  if (!/export const PROJECTOS_COMMIT_NAME = 'ProjectOS implementer';/.test(technical) ||
      !/export const PROJECTOS_COMMIT_EMAIL = 'projectos-implementer@projectos\.invalid';/.test(technical) ||
      !/const PROJECTOS_COMMIT_IDENTITY: readonly string\[\] = \['-c', `user\.name=\$\{PROJECTOS_COMMIT_NAME\}`, '-c', `user\.email=\$\{PROJECTOS_COMMIT_EMAIL\}`\];/.test(technical) ||
      (technical.match(/\.\.\.PROJECTOS_COMMIT_IDENTITY, /g) || []).length !== 2 ||
      // Contract 5: the technical continuation commits one checked tree (`commit-tree`), the records commit is `commit`;
      // each is made under the identity, and there is no third.
      (technical.match(/'commit', '-m'/g) || []).length !== 1 ||
      !/\[\.\.\.PROJECTOS_COMMIT_IDENTITY, '--literal-pathspecs', '-C', root, 'commit', '-m', message, '--', \.\.\.dirty\]/.test(technical) ||
      (technical.match(/'commit-tree'/g) || []).length !== 1 ||
      !/\[\.\.\.PROJECTOS_COMMIT_IDENTITY, '-C', root, 'commit-tree', treeId, '-p', base, '-m', message\]/.test(technical)) {
    E("MP-7: a ProjectOS commit can carry the checkout's (owner's) identity");
  }
  if (/--all|--force|-A'|'\.'/.test(ownFn) || !/\['--literal-pathspecs', '-C', root, 'add', '--', \.\.\.dirty\]/.test(ownFn) ||
      !/\[\.\.\.PROJECTOS_COMMIT_IDENTITY, '--literal-pathspecs', '-C', root, 'commit', '-m', message, '--', \.\.\.dirty\]/.test(ownFn)) {
    E("MP-2d: the records commit stages or commits anything but the exact record paths");
  }
  if (!/return classifyOwnerGates\(malformed \? \[\.\.\.read, 'the declared owner gates could not be read'\] : read\);/.test(fnBody(technical, "ownerGatesOfPlanPhase") || "")) {
    E("MP-2e: an unreadable owner-gate list no longer reserves every technical action");
  }
  const prepareCommit = fnBody(files[CLOSURE_REL], "closurePrepare") || "";
  if (!/const tail = new Set\(\[`\.projectops\/validation\/\$\{subject\}\.json`, `\.projectops\/closure\/\$\{id\}\.json`, closureReportRelPath\(id\)\]\);\s*const committed = commitOwnRecordsFor\(sys, root, gc\.context, id, 'closure-tail', \(p\) => tail\.has\(p\)\);/.test(prepareCommit)) {
    E("MP-3: closure prepare commits something other than exactly its three closure-tail records");
  }
  const run = files[RUN_REL];
  // MP-4 (ECC SECURITY H1, ECC CODE M1): the fold runs only after an approved technical continuation —
  // no stop, not degraded, HEAD moved — and carries only the writers' own record shapes.
  if (!/if \(!result\.ok \|\| dryRun \|\| result\.stop !== null \|\| result\.degraded !== undefined\) return result;/.test(run) ||
      !/if \(!\/\^\[0-9a-f\]\{40\}\$\/\.test\(headAfter\) \|\| headAfter === headBefore\) return result;\s*return foldRunRecords\(ctx, result\);/.test(run) ||
      !/commitOwnRecordsFor\(ctx\.sys, ctx\.root, gc\.context, result\.phaseId, 'run-records', \(p\) => isFoldableRunRecord\(p, result\.phaseId, stateTail\)\)/.test(fnBody(run, "foldRunRecords") || "")) {
    E("MP-4: the run's records are folded after a stopped, degraded or commit-less run, or by a classifier other than the exact record shapes");
  }
  // MP-5: the fold classifier admits neither worker-written bytes nor any closure or authority record.
  const foldable = fnBody(run, "isFoldableRunRecord") || "";
  if (foldable === "" || /findings|effects|degraded|closure|decision|gates|authority/i.test(foldable.replace(/GATEKEEPER_DECISIONS_REL/g, "")) ||
      !foldable.includes("inFlat('.projectops/execution', /^[A-Za-z0-9_.-]{1,200}\\.(?:brief|session|evidence|invocation)\\.json$/)") ||
      !/if \(p\.includes\('\.\.'\) \|\| p\.endsWith\('\/'\)\) return false;/.test(foldable)) {
    E("MP-5: the fold classifier admits worker-written findings or effects, a degraded-use record, a closure or authority record, or a directory");
  }
  // MP-6: closure PREPARE commits only its closure-tail records, and only when every check passed. Request and
  // resume commit only the grant-gated kinds (ZT-2) — request the closure decision, resume the persisted close
  // (PROJECTOS-FINISH-ZERO-TOUCH-CLOSURE1A); without the owner's grant both commit nothing.
  const closureSrc = files[CLOSURE_REL];
  const kindsIn = (fn) => ((fnBody(closureSrc, fn) || "").match(/commitOwnRecordsFor\([^)]*?'[a-z-]+'/g) || []).map((m) => m.slice(m.lastIndexOf("'", m.length - 2) + 1, -1));
  if ((closureSrc.match(/commitOwnRecordsFor\(/g) || []).length !== 3 ||
      JSON.stringify(kindsIn("closureRequest")) !== JSON.stringify(["closure-decision"]) ||
      JSON.stringify(kindsIn("closureResume")) !== JSON.stringify(["post-close"]) ||
      !/if \(!results\.every\(\(r\) => r\.passed\)\) return written;\s*const tail = new Set/.test(prepareCommit)) {
    E("MP-6: a closure step other than prepare commits, or prepare commits a failing record");
  }

  // (12) THE GATEKEEPER ANSWERS WITHOUT A RELAY THROUGH THE TRUSTED BROKER — PROJECTOS-FINISH-API-GATEKEEPER1A.
  // AG-1: the run composes the broker ONLY on the committed opt-in, in the pre-hybrid shape (no `mode`,
  // which means Host-attested); otherwise `mode: 'unattended'` with the Host route or nothing. Both at
  // once refuses. The agent's own resolver refuses by construction.
  const compose = fnBody(run, "composeGatekeeper") || "";
  if (!/const brokerRoute = brokerRouteOptedIn\(ctx\.sys, ctx\.root\);\s*if \(brokerRoute && hostReview !== undefined\) \{\s*return \{\s*ok: false,/.test(compose) ||
      !/\.\.\.\(brokerRoute\s*\?\s*\{ broker: trustedBroker\(ctx\.sys, ctx\.root, governedProjectId\(ctx\)\) \}\s*:\s*\{ mode: 'unattended' as const, \.\.\.\(hostReview === undefined \? \{\} : \{ hostReview \}\) \}\),/.test(compose) ||
      !/resolver: unprovisionedResolver\(/.test(compose)) {
    E("AG-1: the run composes the broker without the committed opt-in, beside a Host route, in Host-attested mode, or with a resolver that can resolve a credential");
  }
  // AG-2: one broker composition — the trusted installation transport, asked about THIS project first.
  const brokerFn = fnBody(run, "trustedBroker") || "";
  if (!/transport: nodeBrokeredTransport\(sys, nodeProjectosRuntime\(\)\),/.test(brokerFn) ||
      !/governedRoot: root,/.test(brokerFn) ||
      !/installationAllows: \(\) => installationAllowsProject\(sys, nodeProjectosRuntime\(\), root, projectId\),/.test(brokerFn) ||
      /process\.env|apiKey|Authorization|Bearer/i.test(brokerFn)) {
    E("AG-2: the broker is not the trusted installation transport asked about this project first, or reads a credential itself");
  }
  // AG-6 (ECC SECURITY M2): the opt-in is the COMMITTED configuration AND the working copy, exactly.
  const optIn = fnBody(run, "brokerRouteOptedIn") || "";
  if (!/sys\.exec\('git', \['-C', root, 'show', 'HEAD:\.\/\.projectops\/gatekeeper\.json'\]\)/.test(optIn) ||
      !/committed\.code === 0 &&\s*routeOf\(committed\.stdout\) === INSTALLATION_BROKER_ROUTE &&\s*routeOf\(sys\.readText\(join\(root, '\.projectops', 'gatekeeper\.json'\)\)\) === INSTALLATION_BROKER_ROUTE/.test(optIn) ||
      !/export const INSTALLATION_BROKER_ROUTE = 'installation-broker';/.test(run)) {
    E("AG-6: the broker route no longer needs the owner's committed opt-in in both the commit and the working copy");
  }
  // AG-3: closure uses the same opt-in and the same broker, never beside a Host route.
  const closureSrc12 = files[CLOSURE_REL];
  const closureDeps = fnBody(closureSrc12, "productionClosureDeps") || "";
  if (!/\.\.\.\(args\.hostReview === undefined && brokerRouteOptedIn\(sys, root\)\s*\?\s*\{ broker: trustedBroker\(sys, root, args\.projectId\) \}\s*:\s*\{ mode: 'unattended' as const, \.\.\.\(args\.hostReview === undefined \? \{\} : \{ hostReview: args\.hostReview \}\) \}\),/.test(closureDeps) ||
      !/resolver: unprovisionedResolver\(/.test(closureDeps) || /process\.env|apiKey|Bearer|nodeBrokeredTransport/i.test(closureDeps) ||
      !/if \(hostClosureReview !== undefined && brokerRouteOptedIn\(sys, root\)\) \{\s*return fail\(2, \[/.test(closureSrc12)) {
    E("AG-3: closure composes the broker without the opt-in, beside a Host route, in Host-attested mode, by its own transport, or with a resolver that can resolve a credential");
  }
  // AG-4: degraded-mode reconciliation composes no paid route of any kind.
  if (/nodeBrokeredTransport|installationAllowsProject|trustedBroker|brokerRouteOptedIn|\bbroker\b/.test(files[RECONCILE_REL])) {
    E("AG-4: degraded-mode reconciliation now composes a paid route");
  }
  // AG-5: the installation allowlist is exactly ProjectOS (the temporary agency entry was retired by
  // PROJECTOS-COMPLETION1A; a future tenant is granted explicitly, never left over from a proof).
  try {
    const allow = JSON.parse(read(ALLOWLIST_REL) || "{}");
    const ids = (allow.projects || []).map((p) => `${p.projectId}@${p.repository}@${p.governedRoot}`).sort();
    const want = ["projectos@github.com/universalbizcomply/ProjectOS@C:/dev/ProjectOS"];
    if (JSON.stringify(ids) !== JSON.stringify(want)) E(`AG-5: the installation allowlist is not exactly ProjectOS (${ids.join(", ")})`);
  } catch {
    E("AG-5: the installation allowlist is not readable JSON");
  }

  // (13) ZERO-TOUCH CLOSURE — PROJECTOS-FINISH-ZERO-TOUCH-CLOSURE1A.
  const zt = {};
  for (const rel of [CORE_AUTHORITY_REL, CORE_TRANSPORT_REL, CLOSURE_WAIT_REL, CLOSURE_TURN_REL, GK_CONFIG_REL, CORE_MODE_REL]) {
    const raw = read(rel);
    zt[rel] = raw === null ? "" : code(rel, raw.replace(/\r\n/g, "\n"));
    if (raw === null) E(`ZT: ${rel} is missing`);
  }
  // ZT-1: the owner's grant is a delegable scope that is NOT a closure scope, so on its own it closes nothing.
  const authority = zt[CORE_AUTHORITY_REL];
  const closureScopes = /export const CLOSURE_SCOPES[^;]*;/.exec(authority);
  if (!/export const CLOSURE_DECISION_COMMIT_SCOPE = 'closure-decision-commit';/.test(authority) ||
      !/DELEGABLE_SCOPES: readonly DelegableScope\[\] = \[[^\]]*CLOSURE_DECISION_COMMIT_SCOPE,?\s*\]/.test(authority) ||
      closureScopes === null || /closure-decision-commit|CLOSURE_DECISION_COMMIT_SCOPE/.test(closureScopes[0])) {
    E("ZT-1: closure-decision-commit is not a delegable scope outside the closure scopes");
  }
  // ZT-2: the closure kinds are committed only with the grant, on top of commit and push, and the grant
  // is read only for those kinds, from the committed delegation by the one reader.
  const technical13 = files[TECHNICAL_REL];
  const ownRecords = fnBody(technical13, "commitOwnRecords") || "";
  // Contract 8 (B1): both positions are CODE offsets, so a string copy of either statement cannot stand in for it.
  const reservedAt = codeOffset(ownRecords, "if (reserved.length > 0)", "ZT-2");
  const grantAt = codeOffset(ownRecords, "if (CLOSURE_COMMIT_KINDS.includes(request.kind) && request.closureCommit?.granted !== true) {", "ZT-2");
  if (reservedAt < 0 || grantAt < reservedAt || !/const CLOSURE_COMMIT_KINDS: readonly OwnRecordsKind\[\] = \['closure-decision', 'post-close'\];/.test(technical13) ||
      !/closureCommit\?\.granted !== true\) \{\s*return \{\s*kind: 'RESERVED',/.test(ownRecords) ||
      !/\.\.\.\(CLOSURE_COMMIT_KINDS\.includes\(kind\) \? \{ closureCommit: resolveClosureCommitDelegation\(sys, root, programme\) \} : \{\}\),/.test(fnBody(technical13, "commitOwnRecordsFor") || "")) {
    E("ZT-2: ProjectOS can commit a closure decision without the owner's grant, or before the commit and push reservation");
  }
  // ...and counts only when the OWNER made the last commit to the delegation (ECC SECURITY H1): judged by
  // the owner-commit rule with no exception passed, so a delegation ProjectOS committed grants nothing.
  const zeroTouchGrantFn = fnBody(zt[GK_CONFIG_REL], "resolveClosureCommitDelegation") || "";
  if (!/const judged = resolveDelegatedDecider\(sys, root, programmeId, CLOSURE_DECISION_COMMIT_SCOPE\);\s*if \(!judged\.ok\) return \{ granted: false, problems: judged\.problems \};/.test(zeroTouchGrantFn) ||
      !/const authored = ownerCommitIdentityProblems\(commitIdentityOf\(sys, root, CLOSURE_DELEGATION_REL\), owner, null\);\s*if \(authored\.length > 0\) \{\s*return \{\s*granted: false,/.test(zeroTouchGrantFn) ||
      !/const CLOSURE_DELEGATION_REL = '\.projectops\/authority\/closure-delegation\.json';/.test(zt[GK_CONFIG_REL])) {
    E("ZT-2: the grant is not judged from the committed delegation by the one reader, or counts without the owner's own commit of it");
  }
  // ZT-3: the one non-owner identity the commit check accepts is exactly the one passed, name AND email,
  // and only when passed; every other implementer-shaped identity is still refused after it.
  const identityFn = fnBody(zt[CLOSURE_WAIT_REL], "ownerCommitIdentityProblems") || "";
  // Contract 8 (B1): both positions are CODE offsets (a string copy of the exception cannot stand in for it).
  const exceptionAt = codeOffset(identityFn, "if (delegatedCommitter !== null && identity.name === delegatedCommitter.name && identity.email === delegatedCommitter.email) {", "ZT-3");
  const implementerAt = codeOffset(identityFn, "if (isImplementerName(identity.name) || isImplementerName(identity.email)) {", "ZT-3");
  if (exceptionAt < 0 || implementerAt < exceptionAt || !/delegatedCommitter: DelegatedCommitter \| null = null,/.test(identityFn)) {
    E("ZT-3: the owner-commit check accepts a non-owner identity other than exactly the granted ProjectOS one");
  }
  // ZT-4: closure passes that identity only under the grant and never for an interactive wait; ProjectOS
  // self-commits only an UNATTENDED answer (ECC SECURITY C1), and only the presented bundle and the exact
  // post-close records (ECC SECURITY M2: the two path sets are pinned whole).
  // PROJECTOS-KERNEL-FOLLOWUP1A (D9): the broker answer is a core class, STAMPED by the closure turn with
  // the run loop's route precedence and persisted with its response id; resume tests for it BY NAME, still
  // under the opt-in, and an unstamped wait is never read as the broker's (the transitional rule fails closed).
  const closure13 = files[CLOSURE_REL];
  const resume13 = fnBody(closure13, "closureResume") || "";
  const request13 = fnBody(closure13, "closureRequest") || "";
  const takeTurn13 = fnBody(zt[CLOSURE_TURN_REL], "takeClosureTurn") || "";
  const provenances13 = /export const GATEKEEPER_PROVENANCES = \[([^\]]*)\] as const;/.exec(zt[CORE_MODE_REL]);
  if (provenances13 === null || !provenances13[1].includes("'InstallationBrokerProviderAnswer'") ||
      !/const viaBroker = hosted === null && !rehearsed && deps\.broker !== undefined;/.test(takeTurn13) ||
      !/: viaBroker\s*\? \{ kind: INSTALLATION_BROKER_PROVENANCE, providerResponseId: outcome\.providerResponseId \}\s*: undefined;/.test(takeTurn13) ||
      !/\.\.\.\(obtained\.provenance === INSTALLATION_BROKER_PROVENANCE \? \{ providerResponseId: safeProviderResponseId\(obtained\.providerResponseId\) \} : \{\}\),/.test(fnBody(closure13, "closureWaitFrom") || "") ||
      /waiting\.provenance === undefined/.test(resume13) ||
      !/const answeredInCall =\s*committedMode\.ok &&\s*committedMode\.mode === 'unattended' &&\s*\(waiting\.provenance === 'HostIndependentProviderAttestation' \|\|\s*\(waiting\.provenance === INSTALLATION_BROKER_PROVENANCE && brokerRouteOptedIn\(sys, root\)\)\);/.test(resume13) ||
      !/const committedMode = resolveGatekeeperMode\(sys, root\);/.test(resume13) ||
      !/const delegatedCommitter = grant\.granted && answeredInCall \? \{ name: PROJECTOS_COMMIT_NAME, email: PROJECTOS_COMMIT_EMAIL \} : null;/.test(resume13) ||
      !/observeOwnerCommit\(sys, root, waiting, planOwner\(gc\.context\.plan\), delegatedCommitter\)/.test(resume13) ||
      !/const tail = new Set\(\[closureDecisionRelPath\(id\), `\.projectops\/phases\/\$\{id\}\.json`, DEFAULT_STATE_REL, \.\.\.programmeStateTailPaths\(gc\.context\)\]\);/.test(resume13) ||
      !/const persisted = grant\.granted\s*\?\s*ownRecordsLines\(commitOwnRecordsFor\(sys, root, gc\.context, id, 'post-close', \(p\) => tail\.has\(p\)\), 'post-close'\)/.test(resume13) ||
      !/if \(modeResolution\.mode !== 'unattended' \|\| !closureCommitGrant\(sys, root, gc\.context\)\.granted\) \{\s*return ok\(\[\.\.\.trace, '', \.\.\.ownerAskLines\(wait\)\]\);/.test(request13) ||
      !/const bundlePaths = new Set\(bundle\.entries\.map\(\(b\) => b\.path\)\);/.test(request13) ||
      !/commitOwnRecordsFor\(sys, root, gc\.context, id, 'closure-decision', \(p\) => bundlePaths\.has\(p\)\)/.test(request13) ||
      !/const DEFAULT_STATE_REL = '\.projectops\/current-state\.json';/.test(closure13)) {
    E("ZT-4: closure commits or accepts a ProjectOS closure commit without the owner's grant, for an interactive or unstamped answer, or beyond the presented bundle and the post-close records; or the closure route no longer stamps and keeps the broker's class");
  }
  // ZT-6: the closure prompt tells the authority the time of the question, in the priced and the sent body alike.
  const responses13 = read(CLOSURE_RESPONSES_REL);
  const respCode = responses13 === null ? "" : code(CLOSURE_RESPONSES_REL, responses13.replace(/\r\n/g, "\n"));
  if (!/instructions: closureSystemInstruction\(request, config\.askedAt\),/.test(respCode) ||
      !/at or just after \$\{askedAt\}, the time this question was asked/.test(respCode) ||
      ((zt[CLOSURE_TURN_REL].match(/^\s*askedAt: input\.at,[ \t]*$/gm) || []).length !== 2)) {
    E("ZT-6: the closure prompt no longer tells the authority when the question was asked, or the priced and sent bodies differ");
  }
  // ZT-5: a closure answer's decidedAt is judged against the window of its question, and an answer
  // produced in the call is held to the lower bound.
  if (!/const when = decidedAtProblem\(decidedAt, expect\.decidedAtWindow\);/.test(fnBody(zt[CORE_TRANSPORT_REL], "checkClosureResponse") || "") ||
      !/if \(window\.answeredInCall && decided < asked - DECIDED_AT_SKEW_MS\) \{/.test(zt[CORE_TRANSPORT_REL])) {
    E("ZT-5: a closure answer's decidedAt is no longer judged against the window of its question");
  }
  const turn13 = zt[CLOSURE_TURN_REL];
  if (!/decidedAtWindow: \{ askedAt: input\.at, answeredInCall \},/.test(turn13) ||
      !/checkClosureResponse\(record, closureExpectations\(input, request, deps\.consumedDecisionIds, true\)\)/.test(fnBody(turn13, "takeClosureTurn") || "") ||
      !/checkClosureResponse\(record, closureExpectations\(input, request, deps\.consumedDecisionIds, false\)\)/.test(fnBody(turn13, "takeInteractiveClosureTurn") || "")) {
    E("ZT-5: the closure turn no longer gives the decision-time window, or marks the wrong route as answered in the call");
  }

  // (14) ONE CONTINUE REACHES CLOSED; A PHASE CANNOT GRADE ITS OWN NEW CHECK WITH THE OLD ONE —
  // PROJECTOS-FINISH-CONTINUE-INTEGRITY1A.
  // CI-1 (D7): a preparation that committed its records carries on into the request, once; a failed
  // preparation, or records left uncommitted, stops as before.
  const dispatch14 = fnBody(files[RUN_REL], "dispatchContinueRoute") || "";
  if (!/const prepared = closurePrepare\(ctx, \{ id: route\.phaseId \}\);\s*if \(prepared\.code !== 0\) return prepared;\s*const next = closureRouteFor\(ctx, route\.phaseId\);\s*if \(next\.kind === 'refused'\) return \{ code: prepared\.code, lines: \[\.\.\.prepared\.lines, '', \.\.\.next\.lines\] \};\s*if \(next\.kind !== 'closure-request'\) return prepared;\s*const asked = closureRequest\(ctx, continueForwarded\(flags, \{ id: next\.phaseId, execute: true \}\)\);/.test(dispatch14) ||
      // "Committed" is what the route's own clean-tree requirement means (ECC SECURITY round 1, L2).
      !/return closurePrepared\(ctx, gc\.context, phaseId\) \? \{ kind: 'closure-request', phaseId \} : \{ kind: 'closure-prepare', phaseId \};/.test(files[RUN_REL])) {
    E("CI-1: continue no longer carries a committed preparation into the closure request, or carries one that failed or was not committed");
  }
  // CI-2 (D8): the phase copy is selected only for a SAFE required validator name its write paths cover,
  // and runs the subject's file without the pin loader, under its own id.
  const phaseCopy = fnBody(files[VERIFICATION_REL], "phaseCopyChecks") || "";
  if (!/\.filter\(\(name\) => SAFE_VALIDATOR_NAME\.test\(name\) && covered\(`projectos\/validators\/\$\{name\}\.cjs`\)\)/.test(phaseCopy) ||
      !/id: `\$\{name\}\$\{PHASE_COPY_SUFFIX\}`,/.test(phaseCopy) ||
      !/args: \[script\],/.test(phaseCopy) || /--require/.test(phaseCopy) ||
      // The pinned node runner and a short bound (ECC SECURITY round 1, M1 and M2); an exact-file match only.
      !/command: VALIDATOR_RUNNER,/.test(phaseCopy) || !/timeoutMs: PHASE_COPY_TIMEOUT_MS,/.test(phaseCopy) ||
      !phaseCopy.includes("const covered = (rel: string): boolean => paths.some((p) => p.replace(/\\\\/g, '/').replace(/^\\.[/]/, '') === rel);") ||
      !/export const PHASE_COPY_SUFFIX = '@phase-copy';/.test(files[VERIFICATION_REL]) ||
      !/export const PHASE_COPY_TIMEOUT_MS = 10 \* 60_000;/.test(files[VERIFICATION_REL])) {
    E("CI-2: the phase copy of a granted validator is selected wrongly, run with the pin, unbounded, by another runner, or reported under the base copy's id");
  }
  // CI-3 (D8): it is ADDED to the pinned checks, in the run and in closure preparation alike, through the
  // runner that fails a copy which changed the checkout (ECC SECURITY round 1, M1).
  const copyRunner = fnBody(files[VERIFICATION_REL], "runPhaseCopyChecks") || "";
  if (!/\.\.\.runPhaseCopyChecks\(sys, root, phaseCopyChecks\(sys, root, brief\.phase\.requiredValidators, writeGrant\.paths\)\),/.test(files[RUNNER_REL]) ||
      !/const writePaths = phaseWritePaths\(gc\.context\.plan, id\)\.entries\.filter\(\(p\): p is string => typeof p === 'string'\);/.test(fnBody(files[CLOSURE_REL], "closurePrepare") || "") ||
      !/const copySpecs = phaseCopyChecks\(sys, root, names\('requiredValidators'\), writePaths\);/.test(fnBody(files[CLOSURE_REL], "closurePrepare") || "") ||
      !/return \[\.\.\.runChecks\(sys, root, pinnedSpecs\), \.\.\.runPhaseCopyChecks\(sys, root, copySpecs\)\];/.test(fnBody(files[CLOSURE_REL], "closurePrepare") || "") ||
      !/'status', '--porcelain', '--ignored', '--untracked-files=all'\], \{\s*maxOutputBytes: PHASE_COPY_PICTURE_MAX_BYTES,\s*\}\)/.test(copyRunner) ||
      !/export const PHASE_COPY_PICTURE_MAX_BYTES = 256 \* 1024 \* 1024;/.test(files[VERIFICATION_REL]) ||
      !/if \(before !== null && after !== null && before === after\) return result;\s*return \{\s*\.\.\.result,\s*passed: false,/.test(copyRunner)) {
    E("CI-3: the phase copy is not added to the pinned checks in both the run and closure preparation, or a copy that changed the checkout can pass");
  }

  // (15) TRUTH FIXES CARRIED FROM PLAN v1.15 — PROJECTOS-KERNEL-TRUTH1A.
  const tr = {};
  for (const rel of [GK_TURN_REL, GK_CONFIG_REL, RECEIPTS_REL]) {
    const raw = read(rel);
    tr[rel] = raw === null ? "" : code(rel, raw.replace(/\r\n/g, "\n"));
    if (raw === null) E(`TR: ${rel} is missing`);
  }
  // TR-1: the awaiting-closure line is true whether or not the closure route carries on and closes the phase.
  const may15 = fnBody(files[CONTINUATION_REL], "mayContinueAfter") || "";
  const sel15 = codeSlice(may15, "if (sel !== null)", "if (!attempt.ok)", "TR-1") || "";
  if (/never continued through/.test(files[CONTINUATION_REL]) ||
      !sel15.includes("'the programme loop does not close it itself: the next step is the existing closure route, whose own gates decide whether closure carries on or stops for the owner',")) {
    E("TR-1: the awaiting-closure line denies the closure that the closure route may carry on to");
  }
  // TR-2 (D9): the route that made the call stamps a broker answer as its own class, with the response id,
  // and the evidence writer keeps both.
  const turn15 = tr[GK_TURN_REL];
  const writer15 = fnBody(tr[GK_CONFIG_REL], "recordGatekeeperDecisionEvidence") || "";
  if (!/export const INSTALLATION_BROKER_PROVENANCE = 'InstallationBrokerProviderAnswer';/.test(turn15) ||
      !/const viaBroker = hosted === null && !rehearsed && deps\.broker !== undefined;/.test(turn15) ||
      !/: viaBroker\s*\? \{ kind: INSTALLATION_BROKER_PROVENANCE, providerResponseId: outcome\.providerResponseId \}\s*: undefined;/.test(turn15) ||
      !/provenance\.kind === INSTALLATION_BROKER_PROVENANCE\s*\? \{ provenance: provenance\.kind, providerResponseId: provenance\.providerResponseId \}/.test(writer15)) {
    E("TR-2: a broker answer is no longer recorded as its own provenance class with the provider response id");
  }
  // TR-3 (D5): a dry run writes no brief, and returns before the invocation record is written.
  const runner15 = files[RUNNER_REL];
  // Contract 7 (C7-04): every position is a CODE offset. A comment or a string copy of a statement is not the statement,
  // so it cannot stand in for it (a text search would take the first copy it finds).
  const dryAt = codeOffsetWhere(runner15, "if (dryRun) {", "if (dryRun) {\n    lines.push('DRY RUN: nothing was written and no worker was started.');", "TR-3");
  // The invocation record is written inside the `reviewOnly !== null ? ... : writeInvocation(...)` ternary now.
  const invocationAt = codeOffset(runner15, "writeInvocation(sys, root, {", "TR-3");
  // Owner Card 28a: the brief is written again before every dispatch, naming that attempt's own account; a dry run returns long before.
  const dispatchBriefAt = codeOffset(runner15, "store.writeBrief(sys, root, sessionId, brief);\n    }", "TR-3");
  // The brief-write guard carries `reviewOnly === null` (a review-only pass writes no brief); the order is pinned:
  // definition < guarded brief write < dry-run return < invocation write. The write count is a code count too.
  const defAt = codeOffset(runner15, "const dryRun = options.dryRun === true;", "TR-3");
  const briefGuardAt = codeOffset(runner15, "if (!dryRun && reviewOnly === null) store.writeBrief(sys, root, sessionId, brief);", "TR-3");
  const briefWrites = executableIndexOf(runner15, "store.writeBrief(");
  // Root-cause correction D4(f): a TR-3 lookup the scanner cannot read marks TR-3 unreadable (an error, never a kill).
  if (!briefWrites.ok || !executableIndexOf(runner15, "const dryRun = options.dryRun === true;").ok) UNREADABLE_RULES.add("TR-3");
  if (!briefWrites.ok || briefWrites.offsets.length !== 2 || dispatchBriefAt < 0 || dispatchBriefAt < invocationAt ||
      dryAt < 0 || invocationAt < 0 || dryAt > invocationAt ||
      defAt < 0 || briefGuardAt < 0 || briefGuardAt < defAt || dryAt < briefGuardAt) {
    E("TR-3: a dry run writes the brief, or no longer returns before the invocation record is written");
  }
  // TR-4 (D3): the receipt's question scope is a closed list read from the committed, approving receipt,
  // and the funding line claims closure coverage only when that list names closure.
  const receipts15 = tr[RECEIPTS_REL];
  const funding15 = fnBody(receipts15, "closureFundingLine") || "";
  if (!/export const RECEIPT_QUESTION_KINDS = \['technical', 'closure'\] as const;/.test(receipts15) ||
      !/if \(known === undefined \|\| kinds\.includes\(known\)\) return null;/.test(fnBody(receipts15, "receiptQuestionScope") || "") ||
      !/if \(!ownerApprovedSecretsHandling\(sys, root, phaseId\)\) return null;\s*return receiptQuestionScope\(readCommittedReceipt\(sys, root, phaseId, 'secrets-handling'\)\);/.test(fnBody(receipts15, "secretsHandlingReceiptScope") || "") ||
      !/return scope\.questionKinds\.includes\('closure'\)\s*\? `\$\{lead\}, whose recorded scope \(\$\{named\}\) covers closure questions`/.test(funding15) ||
      (funding15.match(/covers closure questions/g) || []).length !== 1 || /did not when it was written/.test(receipts15)) {
    E("TR-4: the closure funding-line helper (advisory only: not wired into closure.ts, not enforced by the broker) is no longer derived from the receipt's question scope");
  }
  // TR-7 (D3), FLIPPED in PROJECTOS-KERNEL-FOLLOWUP1A: closure.ts prints the DERIVED line, from the committed
  // receipt's scope, for a broker answer only, and the hard-coded sentence is gone. Still advisory: the broker
  // does not enforce questionKinds, and nothing here claims it does.
  const closure15 = files[CLOSURE_REL];
  const request15 = fnBody(closure15, "closureRequest") || "";
  if (!request15.includes("turn.provenance === INSTALLATION_BROKER_PROVENANCE ? [closureFundingLine(id, secretsHandlingReceiptScope(sys, root, id))] : [];") ||
      !request15.includes("...fundedBy,") ||
      /did not when it was written|that receipt now also/.test(closure15)) {
    E("TR-7: closure.ts no longer derives its funding line from the committed receipt's scope for a broker answer, or the hard-coded D3 sentence is back");
  }
  // TR-6: no test file is named twice in TESTS. A second key silently replaces the first in a JS object
  // literal, so the first list's needles would never be checked; only the source can show the repeat.
  const self15 = read(SELF_REL);
  const testsBlock = self15 === null ? "" : (/\nconst TESTS = \{([\s\S]*?)\n\};/.exec(self15.replace(/\r\n/g, "\n")) || [])[1] || "";
  const keys15 = [...testsBlock.matchAll(/^\s*"(projectos\/[^"]+)": \[/gm)].map((m) => m[1]);
  const repeated = keys15.filter((k, i) => keys15.indexOf(k) !== i);
  if (keys15.length === 0 || repeated.length > 0) {
    E(`TR-6: TESTS names ${repeated.length > 0 ? repeated.join(", ") : "no test file"} more than once or not at all; a repeated key hides the first list`);
  }
  // TR-5: the clean-tree condition inside closurePrepared, pinned on its own (CI-1 pins only the route line).
  if (!/^function closurePrepared\(ctx: CommandContext, context: GovernedContext, phaseId: string\): boolean \{\s*if \(!gitFacts\(ctx\.sys, ctx\.root\)\.clean\) return false;/.test(fnBody(files[RUN_REL], "closurePrepared") || "")) {
    E("TR-5: closurePrepared no longer requires a clean tree before routing to the closure request");
  }

  // (9) PROVEN.
  for (const [rel, needles] of Object.entries(TESTS)) {
    const raw = read(rel);
    if (raw === null) {
      E(`BC-9: ${rel} is missing`);
      continue;
    }
    // Contract 9 (C9-01): the needles are checked against the comment-blanked test file; an unreadable one is BC-READ, never a pass.
    const t = code(rel, raw.replace(/\r\n/g, "\n"));
    for (const n of needles) if (!t.includes(n)) E(`BC-9: ${rel} no longer proves "${n}"`);
  }
  // Contract 8 (N4): a rule whose lookup the scanner could not read is an error in its own right, never a silent -1.
  for (const [rel, why] of FILE_WHY) E(`BC-READ: ${rel} is unreadable: the scanner cannot read the source (${why}), so no pin is checked against its unstripped text; an error, never a pass`);
  for (const rule of UNREADABLE_RULES) {
    if (rule.startsWith("file:")) continue;
    E(`${rule}: the scanner cannot read the source for this rule, so it is not judged`);
  }
  return errors;
}

// Anchors shared by several mutations (contract 7). Each occurs exactly once in runner.ts; the self-test checks that.
const BRIEF_GUARD_LINE = "  if (!dryRun && reviewOnly === null) store.writeBrief(sys, root, sessionId, brief);";
const DRY_RETURN_BLOCK = "  if (dryRun) {\n    lines.push('DRY RUN: nothing was written and no worker was started.');\n    return { ok: true, lines, phaseId, sessionId, stop: null, attempts: 0 };\n  }\n";
const INVOCATION_LINE = "    : `Invocation: ${invocation.invocationId} (pid ${facts.pid}, parent ${facts.ppid})`);";
// The composition's reset of the retry flag, the line after `writeGrantSpent = true;`. Mutations insert after it.
const GRANT_RESET = "    approvedGrantOnRetry = false;\n";

/** Section (15)'s named mutations. Each must make its own rule fire, and no other. */
const TRUTH_MUTATIONS = [
  // TR-1
  { name: "awaiting-closure-denies-continuation", rule: "TR-1", rel: CONTINUATION_REL,
    from: "'the programme loop does not close it itself: the next step is the existing closure route, whose own gates decide whether closure carries on or stops for the owner',",
    to: "'closure is never continued through: it goes to the existing closure route, and the owner-only floor still decides it'," },
  // TR-2
  { name: "broker-answer-unstamped", rule: "TR-2", rel: GK_TURN_REL,
    from: "      : viaBroker\n        ? { kind: INSTALLATION_BROKER_PROVENANCE, providerResponseId: outcome.providerResponseId }\n        : undefined;",
    to: "      : undefined;" },
  { name: "broker-evidence-drops-response-id", rule: "TR-2", rel: GK_CONFIG_REL,
    from: "? { provenance: provenance.kind, providerResponseId: provenance.providerResponseId }",
    to: "? { provenance: provenance.kind }" },
  { name: "broker-stamp-ignores-route-precedence", rule: "TR-2", rel: GK_TURN_REL,
    from: "  const viaBroker = hosted === null && !rehearsed && deps.broker !== undefined;",
    to: "  const viaBroker = deps.broker !== undefined;" },
  // TR-3
  { name: "dry-run-writes-brief", rule: "TR-3", rel: RUNNER_REL,
    from: "  if (!dryRun && reviewOnly === null) store.writeBrief(sys, root, sessionId, brief);",
    to: "  if (reviewOnly === null) store.writeBrief(sys, root, sessionId, brief);" },
  { name: "review-only-writes-brief", rule: "TR-3", rel: RUNNER_REL,
    from: "  if (!dryRun && reviewOnly === null) store.writeBrief(sys, root, sessionId, brief);",
    to: "  if (!dryRun) store.writeBrief(sys, root, sessionId, brief);" },
  { name: "dry-run-does-not-return", rule: "TR-3", rel: RUNNER_REL,
    from: "  if (dryRun) {\n    lines.push('DRY RUN: nothing was written and no worker was started.');",
    to: "  if (dryRun && false) {\n    lines.push('DRY RUN: nothing was written and no worker was started.');" },
  { name: "dry-run-reaches-the-dispatch-brief", rule: "TR-3", rel: RUNNER_REL,
    from: "  if (!dryRun && reviewOnly === null) store.writeBrief(sys, root, sessionId, brief);",
    to: "  if (!dryRun && reviewOnly === null) store.writeBrief(sys, root, sessionId, brief);\n  if (dryRun) store.writeBrief(sys, root, sessionId, brief);" },
  { name: "dry-run-definition-inverted", rule: "TR-3", rel: RUNNER_REL,
    from: "  const dryRun = options.dryRun === true;",
    to: "  const dryRun = options.dryRun === undefined;" },
  // Contract 7: the three ordering mutations below are TRUE MOVES (edits to the pristine text: the statement is cut from
  // where it is and pasted elsewhere), not duplicates. A moved statement that reads a name before the line that declares
  // it is a use-before-declaration error on every run that reaches it. That run-time error is the behaviour change for an
  // ordering clause, and the reason the move is a behaviour change at all.
  { name: "dry-run-definition-below-brief-guard", rule: "TR-3", rel: RUNNER_REL, edits: [
    { from: "  const dryRun = options.dryRun === true;\n", to: "" },
    { from: BRIEF_GUARD_LINE + "\n", to: BRIEF_GUARD_LINE + "\n  const dryRun = options.dryRun === true;\n" },
  ] },
  // The dry-run return moved above the brief-write guard: `lines` is not declared yet there, so it is a use before declaration.
  { name: "dry-run-return-above-brief-guard", rule: "TR-3", rel: RUNNER_REL, edits: [
    { from: DRY_RETURN_BLOCK, to: "" },
    { from: BRIEF_GUARD_LINE + "\n", to: DRY_RETURN_BLOCK + BRIEF_GUARD_LINE + "\n" },
  ] },
  // The dry-run return moved below the invocation record: a dry run now writes the invocation before it returns. Behaviour
  // changes (a dry run writes a record); the name keeps the mutation's original meaning.
  { name: "invocation-written-before-dry-run-return", rule: "TR-3", rel: RUNNER_REL, edits: [
    { from: DRY_RETURN_BLOCK, to: "" },
    { from: INVOCATION_LINE + "\n", to: INVOCATION_LINE + "\n" + DRY_RETURN_BLOCK },
  ] },
  // TR-4
  { name: "funding-line-always-covers-closure", rule: "TR-4", rel: RECEIPTS_REL,
    from: "  return scope.questionKinds.includes('closure')\n",
    to: "  return true\n" },
  { name: "unknown-question-kind-skipped", rule: "TR-4", rel: RECEIPTS_REL,
    from: "    if (known === undefined || kinds.includes(known)) return null;",
    to: "    if (known === undefined || kinds.includes(known)) continue;" },
  // TR-5
  { name: "closure-prepared-ignores-dirty-tree", rule: "TR-5", rel: RUN_REL,
    from: "  if (!gitFacts(ctx.sys, ctx.root).clean) return false;\n",
    to: "" },
  // TR-6. Spelt in two halves so this definition is not itself a key line the rule would count.
  { name: "tests-key-repeated", rule: "TR-6", rel: SELF_REL,
    from: '  "projectos/agent/test/programmeContinuation' + '.test.ts": [',
    to: '  "projectos/agent/test/ownerGateReceipts' + '.test.ts": [' },
  // TR-7 (flipped in PROJECTOS-KERNEL-FOLLOWUP1A)
  { name: "closure-funding-sentence-hard-coded", rule: "TR-7", rel: CLOSURE_REL,
    from: "turn.provenance === INSTALLATION_BROKER_PROVENANCE ? [closureFundingLine(id, secretsHandlingReceiptScope(sys, root, id))] : [];",
    to: "turn.provenance === INSTALLATION_BROKER_PROVENANCE ? [`this call is funded by the committed secrets-handling receipt for ${id}; that receipt now also covers closure questions, which it did not when it was written`] : [];" },
  { name: "closure-funding-scope-from-working-tree", rule: "TR-7", rel: CLOSURE_REL,
    from: "closureFundingLine(id, secretsHandlingReceiptScope(sys, root, id))",
    to: "closureFundingLine(id, receiptQuestionScope(readJson(sys, join(root, '.projectops', 'gates', `${id}.secrets-handling.json`))))" },
  // ZT-4 (PROJECTOS-KERNEL-FOLLOWUP1A, D9)
  { name: "closure-broker-answer-unstamped", rule: "ZT-4", rel: CLOSURE_TURN_REL,
    from: "      : viaBroker\n        ? { kind: INSTALLATION_BROKER_PROVENANCE, providerResponseId: outcome.providerResponseId }\n        : undefined;",
    to: "      : undefined;" },
  { name: "closure-resume-infers-broker-from-undefined", rule: "ZT-4", rel: CLOSURE_REL,
    from: "(waiting.provenance === INSTALLATION_BROKER_PROVENANCE && brokerRouteOptedIn(sys, root))",
    to: "(waiting.provenance === undefined && brokerRouteOptedIn(sys, root))" },
  { name: "unstamped-legacy-wait-accepted", rule: "ZT-4", rel: CLOSURE_REL,
    from: "(waiting.provenance === INSTALLATION_BROKER_PROVENANCE && brokerRouteOptedIn(sys, root))",
    to: "((waiting.provenance === INSTALLATION_BROKER_PROVENANCE || waiting.provenance === undefined) && brokerRouteOptedIn(sys, root))" },
  { name: "closure-wait-drops-broker-response-id", rule: "ZT-4", rel: CLOSURE_REL,
    from: "    ...(obtained.provenance === INSTALLATION_BROKER_PROVENANCE ? { providerResponseId: safeProviderResponseId(obtained.providerResponseId) } : {}),\n",
    to: "" },
  // Contract 7 (C7-04): a STRING copy of the brief guard sits above the dry-run return, and the real guard is moved below it.
  // The scanned text keeps string literals (only comments are blanked), so a text search takes the copy and passes; the
  // code-token offsets do not match inside a string, so they find the real guard after the return. The executable write count is still 2.
  { name: "brief-guard-string-decoy-before-dry-return", rule: "TR-3", rel: RUNNER_REL, edits: [
    { from: BRIEF_GUARD_LINE + "\n", to: "" },
    { from: DRY_RETURN_BLOCK, to: "  const guardNote = 'if (!dryRun && reviewOnly === null) store.writeBrief(sys, root, sessionId, brief);';\n" + DRY_RETURN_BLOCK + BRIEF_GUARD_LINE + "\n" },
  ] },
  // BC-8n (owner, 2026-10-30: "Yes, reword it (Recommended)")
  { name: "approved-grant-reaches-gatekeeper-correction", rule: "BC-8n", rel: RUNNER_REL,
    from: "correctionGrants = authorised.correction.grants;",
    to: "correctionGrants = [...authorised.correction.grants, ...writeGrant.grants];" },
  { name: "rejection-regrant-outside-the-budget", rule: "BC-8n", rel: RUNNER_REL,
    from: "if (attempts < MAX_CORRECTION_ATTEMPTS && writeGrant.grants.length > 0 && reviewOnly === null) {",
    to: "if (writeGrant.grants.length > 0 && reviewOnly === null) {" },
  // V5: the count of `writeGrant.grants` is unchanged (4); the added `&& reviewOnly === null` is what makes the
  // rejection re-grant a correction dispatch that carries the write grant. Dropping it keeps the count and lets a
  // review-only pass's rejection dispatch a worker with the write grant.
  { name: "rejection-regrant-in-review-only", rule: "BC-8n", rel: RUNNER_REL,
    from: "if (attempts < MAX_CORRECTION_ATTEMPTS && writeGrant.grants.length > 0 && reviewOnly === null) {",
    to: "if (attempts < MAX_CORRECTION_ATTEMPTS && writeGrant.grants.length > 0) {" },
  // Contract 7 (F8, root-cause correction D4(e)): count-preserving SITE changes that change behaviour. Each keeps the write
  // count, so only the site loop can catch it. The first makes the first dispatch look already spent, so it loses the approved
  // write grant. The second leaves the declaration without a value and sets the flag right after the composition's reset, so
  // the next dispatch carries an approved grant no retry earned.
  { name: "grant-declaration-starts-spent", rule: "BC-8n", rel: RUNNER_REL,
    from: "  let writeGrantSpent = false;", to: "  let writeGrantSpent = true;" },
  { name: "retry-flag-set-after-reset-declaration-emptied", rule: "BC-8n", rel: RUNNER_REL, edits: [
    { from: "  let approvedGrantOnRetry = false;", to: "  let approvedGrantOnRetry: boolean | undefined;" },
    { from: GRANT_RESET, to: GRANT_RESET + "    approvedGrantOnRetry = true;\n" },
  ] },
  // Contract 7: extra writes to the two grant flags, in every token form, inserted after the composition's reset. Each one
  // changes the next dispatch's grant (the flag left true re-issues the approved grant; `writeGrantSpent` cleared makes the
  // next dispatch a first one again), on a path every correction loop reaches. None touches the text the other BC-8n checks
  // read, so the scanner clause is the one that fires.
  { name: "approved-grant-flag-set-unspaced", rule: "BC-8n", rel: RUNNER_REL, from: GRANT_RESET,
    to: GRANT_RESET + "    approvedGrantOnRetry=true;\n" },
  { name: "approved-grant-flag-set-logical", rule: "BC-8n", rel: RUNNER_REL, from: GRANT_RESET,
    to: GRANT_RESET + "    approvedGrantOnRetry ||= true;\n" },
  { name: "approved-grant-flag-set-destructured", rule: "BC-8n", rel: RUNNER_REL, from: GRANT_RESET,
    to: GRANT_RESET + "    [approvedGrantOnRetry] = [true];\n" },
  { name: "write-grant-spent-cleared-unspaced", rule: "BC-8n", rel: RUNNER_REL, from: GRANT_RESET,
    to: GRANT_RESET + "    writeGrantSpent=false;\n" },
  { name: "write-grant-spent-cleared-logical", rule: "BC-8n", rel: RUNNER_REL, from: GRANT_RESET,
    to: GRANT_RESET + "    writeGrantSpent &&= false;\n" },
  // Contract 7 fix batch: forms the first scanner missed (a parenthesised target, a prefix update after a control head).
  { name: "approved-grant-flag-set-parenthesised-logical", rule: "BC-8n", rel: RUNNER_REL, from: GRANT_RESET,
    to: GRANT_RESET + "    (approvedGrantOnRetry) ||= true;\n" },
  { name: "write-grant-spent-cleared-parenthesised-logical", rule: "BC-8n", rel: RUNNER_REL, from: GRANT_RESET,
    to: GRANT_RESET + "    (writeGrantSpent) &&= false;\n" },
  { name: "write-grant-spent-cleared-destructured", rule: "BC-8n", rel: RUNNER_REL, from: GRANT_RESET,
    to: GRANT_RESET + "    [writeGrantSpent] = [false];\n" },
  { name: "broker-class-not-in-core", rule: "ZT-4", rel: CORE_MODE_REL,
    from: "  'InstallationBrokerProviderAnswer',\n] as const;",
    to: "] as const;" },
  // Contract 8 (B1). Each decoy mutation removes or moves the REAL statement and leaves a string copy where the old text search
  // found it. Each survives the pre-change validator (checked by its own probe) and is killed by its own rule once the check
  // reads code offsets. Runtime difference named in each comment.
  // ZT-2: the reservation block moves below the commit and the push (the decoy string stays above the closure grant). Reachable:
  // the state where the owner gates reserve commit (commit reserved by the owner) and the committed delegation grants
  // closure-decision-commit (request.closureCommit.granted), with records to commit. Before: the grant check passes and the
  // reservation check returns RESERVED before any commit, so nothing is committed. After: ProjectOS commits and pushes the
  // records, and only then answers RESERVED.
  { name: "reserved-check-after-push-string-decoy", rule: "ZT-2", rel: TECHNICAL_REL, edits: [
    { from: "  const reserved = ['commit', 'push'].filter((a) => ownerOnly.includes(a));\n  if (reserved.length > 0) {\n    return { kind: 'RESERVED', reasons: [`${reserved.join(' and ')} stay with the owner for ${request.phaseId}, so ProjectOS commits none of its records`] };\n  }\n",
      to: "  const reservedNote = 'if (reserved.length > 0)';\n" },
    { from: "  return {\n    kind: 'DONE',\n    head: after.out,\n",
      to: "  const reserved = ['commit', 'push'].filter((a) => ownerOnly.includes(a));\n  if (reserved.length > 0) {\n    return { kind: 'RESERVED', reasons: [`${reserved.join(' and ')} stay with the owner for ${request.phaseId}, so ProjectOS commits none of its records`] };\n  }\n  return {\n    kind: 'DONE',\n    head: after.out,\n" },
  ] },
  // ZT-3: the one granted exception is removed (a string copy of its condition stays above the implementer rejection). Reachable:
  // the closure decision committed under the granted ProjectOS identity (name and email exactly as passed). Before: accepted
  // (no problems). After: refused as implementer-shaped, so the owner-commit check does not stand in for the owner.
  { name: "granted-committer-exception-removed-string-decoy", rule: "ZT-3", rel: CLOSURE_WAIT_REL, edits: [
    { from: "  if (delegatedCommitter !== null && identity.name === delegatedCommitter.name && identity.email === delegatedCommitter.email) {\n    return [];\n  }\n",
      to: "  const exceptionNote = 'if (delegatedCommitter !== null && identity.name === delegatedCommitter.name && identity.email === delegatedCommitter.email) {';\n" },
  ] },
  // MP-2b: the refusal for a path that is not a record is removed (a template copy of the filter and its refusal stays above the
  // staging, which keeps MP-2g's filter text). Reachable: an uncommitted non-record change in the checkout when the records commit
  // is attempted. Before: refused, nothing staged. After: that path is staged and committed with the records.
  { name: "foreign-path-refusal-removed-string-decoy", rule: "MP-2b", rel: TECHNICAL_REL, edits: [
    { from: "  const foreign = dirty.filter((p) => p.endsWith('/') || !request.isOwnRecord(p));\n  if (foreign.length > 0) {\n    return refuseNow([`the checkout holds uncommitted changes that are not ${label.refusal}, so ProjectOS commits nothing`, ...foreign.map((p) => `  ${p}`)]);\n  }\n",
      to: "  const foreignNote = `const foreign = dirty.filter((p) => p.endsWith('/') || !request.isOwnRecord(p));\n  if (foreign.length > 0) {\n    return refuseNow(`;\n" },
  ] },
  // MP-2c: the ahead-or-behind refusal is removed (a template copy of its condition stays above the staging). Reachable: a local
  // HEAD that is ahead of its remote branch (commits not pushed). Before: refused, nothing staged or committed. After: the records
  // are committed on that unpushed head.
  { name: "ahead-behind-refusal-removed-string-decoy", rule: "MP-2c", rel: TECHNICAL_REL, edits: [
    { from: "  if (m[1] !== '0' || m[2] !== '0') {\n    return refuseNow([`HEAD is ${m[1]} ahead and ${m[2]} behind '${upstream}'; ProjectOS commits its records only on a pushed, reconciled head`]);\n  }\n",
      to: "  const aheadNote = `if (m[1] !== '0' || m[2] !== '0') {`;\n" },
  ] },
  // MP-2c, body emptied (contract 9, FU-1, F22): the header of the ahead-or-behind guard is kept and its refusal statement is removed.
  // Reachable: local HEAD ahead of, or behind, its upstream when the records commit is attempted. Before: refused, nothing staged or
  // committed. After: the guard is empty, so the records are staged and committed on that unreconciled head.
  { name: "ahead-behind-body-emptied", rule: "MP-2c", rel: TECHNICAL_REL, from: "  if (m[1] !== '0' || m[2] !== '0') {\n    return refuseNow([`HEAD is ${m[1]} ahead and ${m[2]} behind '${upstream}'; ProjectOS commits its records only on a pushed, reconciled head`]);\n  }\n", to: "  if (m[1] !== '0' || m[2] !== '0') {\n  }\n" },
  // MP-2c (contract 9, C9-02): the refusal moved into an EARLIER `&&` guard, and the `||` guard emptied under its own header. Reachable: local
  // HEAD ahead of its upstream but not behind it (or the reverse) when the records commit is attempted. Before: refused, nothing staged or
  // committed. After: the `&&` guard refuses only when both counts differ, and the `||` guard is empty, so the records are staged and committed
  // on the unreconciled head. Compiler-accepted. (The old header-only check took the empty `||` guard's slice as "" and stayed green.)
  { name: "ahead-behind-refusal-moved-into-and-guard", rule: "MP-2c", rel: TECHNICAL_REL, from: "  if (m[1] !== '0' || m[2] !== '0') {\n    return refuseNow([`HEAD is ${m[1]} ahead and ${m[2]} behind '${upstream}'; ProjectOS commits its records only on a pushed, reconciled head`]);\n  }\n", to: "  if (m[1] !== '0' && m[2] !== '0') {\n    return refuseNow([`HEAD is ${m[1]} ahead and ${m[2]} behind '${upstream}'; ProjectOS commits its records only on a pushed, reconciled head`]);\n  }\n  if (m[1] !== '0' || m[2] !== '0') {\n  }\n" },
  // MP-2c (contract 9, C9-04): the guard becomes an `else if` after an EMPTY `run-records` branch. Reachable: a run-records commit (the run's own
  // records) on a head ahead of or behind its upstream. Before: refused. After: the guard is skipped for run-records, which are committed on the
  // unreconciled head. Compiler-accepted ('run-records' is an OwnRecordsKind).
  { name: "ahead-behind-guard-else-if-after-empty-run-records", rule: "MP-2c", rel: TECHNICAL_REL, from: "  if (m[1] !== '0' || m[2] !== '0') {\n    return refuseNow([`HEAD is ${m[1]} ahead and ${m[2]} behind '${upstream}'; ProjectOS commits its records only on a pushed, reconciled head`]);\n  }\n", to: "  if (request.kind === 'run-records') {\n  } else if (m[1] !== '0' || m[2] !== '0') {\n    return refuseNow([`HEAD is ${m[1]} ahead and ${m[2]} behind '${upstream}'; ProjectOS commits its records only on a pushed, reconciled head`]);\n  }\n" },
  // MP-2c (contract 9, C9-04): the guard inside an enclosing conditional that exempts the closure decision. Reachable: a closure-decision commit
  // (carrying the owner's grant) on a head ahead of or behind its upstream. Before: refused. After: the guard is not reached for that kind, so the
  // decision is committed on the unreconciled head. Compiler-accepted ('closure-decision' is an OwnRecordsKind).
  { name: "ahead-behind-guard-inside-enclosing-conditional", rule: "MP-2c", rel: TECHNICAL_REL, from: "  if (m[1] !== '0' || m[2] !== '0') {\n    return refuseNow([`HEAD is ${m[1]} ahead and ${m[2]} behind '${upstream}'; ProjectOS commits its records only on a pushed, reconciled head`]);\n  }\n", to: "  if (request.kind !== 'closure-decision') {\n  if (m[1] !== '0' || m[2] !== '0') {\n    return refuseNow([`HEAD is ${m[1]} ahead and ${m[2]} behind '${upstream}'; ProjectOS commits its records only on a pushed, reconciled head`]);\n  }\n  }\n" },
  // MP-2c (GC9-02, reviewer's reproduction): the ahead-behind range compares local HEAD with the local branch of the same name, not with the
  // fetched remote ref. Reachable: one local commit never pushed, plus dirty ProjectOS records. Before: REFUSED, nothing staged. After: HEAD...HEAD
  // counts 0 0, the refusal never fires, and the records commit is made and pushed together with the unpushed commit. Compiler-accepted.
  { name: "ahead-behind-range-compares-local-branch", rule: "MP-2c", rel: TECHNICAL_REL, from: "`HEAD...${upstream}`", to: "`HEAD...${expectedBranch}`" },
  // MP-2c (GC9-02, fetch skipped): the fetch is replaced by a local no-op. Reachable: the remote moved since the last fetch, so the remote ref is
  // stale. Before: the counts reflect the fetched remote and a behind head is refused. After: the stale ref is compared, a behind head passes, and
  // the records are committed on it. Compiler-accepted (both are GitResult).
  { name: "fetch-skipped-stale-remote-ref", rule: "MP-2c", rel: TECHNICAL_REL, from: "  const fetched = git(sys, root, ['fetch', '--quiet', expectedRemote]);\n", to: "  const fetched = git(sys, root, ['rev-parse', 'HEAD']);\n" },
  // MP-2c (GC9-02, fetch made conditional): the fetch runs only for run-records. Reachable: the same state for every other kind (a closure-tail or
  // post-close commit on a head that is behind a remote that moved). Before: fetched and refused. After: the stale ref is compared and the commit
  // is made. Compiler-accepted ('run-records' is an OwnRecordsKind).
  { name: "fetch-made-conditional", rule: "MP-2c", rel: TECHNICAL_REL, from: "  const fetched = git(sys, root, ['fetch', '--quiet', expectedRemote]);\n", to: "  const fetched = request.kind === 'run-records' ? git(sys, root, ['fetch', '--quiet', expectedRemote]) : git(sys, root, ['rev-parse', 'HEAD']);\n" },
  // MP-2c (GC9-02, parse fixed): the count is parsed from a constant, so both counts read '0' whatever git said. Reachable: the same state as the
  // range mutation (one local commit never pushed). Before: REFUSED. After: both counts read 0, the guard is not taken, and the records are committed
  // on the unpushed head. Compiler-accepted (exec takes a string).
  { name: "parse-reads-fixed-zero-counts", rule: "MP-2c", rel: TECHNICAL_REL, from: "  const m = /^(\\d+)\\s+(\\d+)$/.exec(counts.out);\n", to: "  const m = /^(\\d+)\\s+(\\d+)$/.exec('0 0');\n" },
  // MP-2c (GC9-02, adjacency): a behaviour-neutral block that shadows `upstream` (no second `const upstream =`, so only adjacency is at stake) is inserted between the count's parse and the guard. Nothing it does
  // changes the counts or the guard, so only the sequence's adjacency can catch it. Before: no statement between the parse and the guard. After:
  // the statement sits there, and a later edit could reassign what the guard reads. Compiler-accepted (block scope).
  { name: "statement-inserted-between-parse-and-guard", rule: "MP-2c", rel: TECHNICAL_REL, from: "  if (!counts.ok || m === null) return refuseNow([`the relationship between HEAD and '${upstream}' could not be established`]);\n", to: "  { let upstream = 'refs/remotes/origin/main'; void upstream; }\n  if (!counts.ok || m === null) return refuseNow([`the relationship between HEAD and '${upstream}' could not be established`]);\n" },
  // BC-5: the programme-continue answer of every OTHER selection stop (owner decision, blocked phase, defect) gains `continue: true`
  // after a string copy of the refusal boundary, which ends the inspected slice early. The copy is a reasons line, so it is printed too.
  // Reachable: a selection stop other than AWAITING_CLOSURE and PROGRAMME_COMPLETE (for instance PHASE_BLOCKED). Before: the programme
  // stops (STOPPED or REFUSED). After: the programme runs the next phase. The stop is then not an owner stop.
  { name: "selection-stop-continues-string-decoy", rule: "BC-5b", rel: CONTINUATION_REL, edits: [
    { from: "      continue: false,\n      end: ownersStop ? 'STOPPED' : 'REFUSED',\n      reasons: [\n        `selection stopped: ${sel.code}`,\n        sel.detail,\n        'the programme does not continue past a stop; it is either the owner\\'s decision or a defect',\n      ],\n",
      to: "      end: ownersStop ? 'STOPPED' : 'REFUSED',\n      reasons: [\n        `selection stopped: ${sel.code}`,\n        sel.detail,\n        'the programme does not continue past a stop; it is either the owner\\'s decision or a defect',\n        'if (!attempt.ok)',\n      ],\n      continue: true,\n" },
  ] },
];

/**
 * Every named mutation must be killed by its own rule, and only by it (F17). The anchors are checked FIRST, always: a
 * stale or duplicate anchor, or overlapping edits, is an error whether or not the tree is green. A mutation whose rule
 * already fails on the pristine tree (`rules`) is not run and not credited: it is "not exercised". Other rules that
 * fail are subtracted before the fired set is compared, so an unrelated red rule cannot make a mutation look wrong.
 */
function selfTestDetail(table, rules, baseUnreadable = new Set()) {
  const errors = [];
  const killed = [];
  const notExercised = [];
  let stale = 0;
  for (const m of table) {
    const raw = read(m.rel);
    const text = raw === null ? null : raw.replace(/\r\n/g, "\n");
    const applied = text === null ? { problem: "the file is missing" } : applyEdits(text, editsOf(m));
    if (applied.problem !== undefined) {
      stale += 1;
      errors.push(`TR-M: mutation '${m.name}' no longer applies exactly once to ${m.rel} (${applied.problem}); update the mutation with the rule`);
      continue;
    }
    if (rules.has(m.rule)) {
      notExercised.push(m.name);
      continue;
    }
    const saved = MUTATED;
    MUTATED = { ...(saved ?? {}), [m.rel]: applied.text };
    let fired;
    let unreadable;
    try {
      const outcome = check();
      fired = [...ruleSet(outcome)].filter((r) => !rules.has(r));
      // Contract 8 (C8-07, N4): NEWLY unreadable = unreadable after the mutation and not unreadable on the baseline. Baseline rule
      // failures are not subtracted here: a rule that already fails for a readable reason is still reported when the mutation makes
      // its source unreadable. Each converted rule reads exactly one source, so a rule is a (rule, source) pair in this harness.
      unreadable = [...UNREADABLE_RULES].filter((r) => !baseUnreadable.has(r));
    } finally {
      MUTATED = saved;
    }
    if (unreadable.length > 0) {
      errors.push(`TR-M: mutation '${m.name}' made the source unreadable to the scanner (${unreadable.map((r) => (r.startsWith("file:") ? `file ${r.slice(5)}` : r)).join(", ")}); that is an error, never a kill`);
      continue;
    }
    if (!fired.includes(m.rule)) errors.push(`TR-M: mutation '${m.name}' survived; ${m.rule} did not fire`);
    else if (fired.length !== 1) errors.push(`TR-M: mutation '${m.name}' is killed by more than ${m.rule}: ${fired.join(", ")}`);
    else killed.push(m.name);
  }
  return { errors, killed, notExercised, stale };
}

/** The named mutations, checked against the pristine tree's own baseline. */
function selfTest(table = TRUTH_MUTATIONS) {
  const rules = ruleSet(check());
  return selfTestDetail(table, rules, new Set(UNREADABLE_RULES)).errors;
}

/** Set by proofF17 when it runs, so run() can tell a proof that did not run from one that passed. */
let PROOF_RAN = false;
/** The files the proof's probes edit. A missing one is reported, never a crash (F11). */
// Contract 8 (FU-2): every file a probe edits is listed, so a missing one is reported by the proof, never read as an unrun proof.
const PROOF_SOURCES = [WORKERS_REL, CONTINUATION_REL, RUNNER_REL, CLOSURE_WAIT_REL, TECHNICAL_REL];

/**
 * F17 proof, inside the self-test, on an in-memory copy (no file is changed). (i) A rule made to fail by an edit (a second
 * committed-grant name in the workers seam makes BC-8a fail) must leave its own mutation NOT credited; (ii) a stale anchor,
 * on a red rule too, and a duplicate anchor must be reported; (iii) a mutation of an unrelated rule must still be killed;
 * (iv) a mutated source the scanner cannot read is an error, not a kill; (v) overlapping edits are refused and two edits
 * are applied together.
 */
function proofF17() {
  PROOF_RAN = true;
  const probes = [
    { name: "proof-red-rule-mutation", rule: "BC-8a", rel: WORKERS_REL, from: "export function toolGrantProblems(", to: "export function toolGrantProblems(" },
    TRUTH_MUTATIONS.find((m) => m.name === "awaiting-closure-denies-continuation"),
    { name: "proof-stale-anchor", rule: "TR-1", rel: CONTINUATION_REL, from: "no such text occurs in the continuation module", to: "" },
    { name: "proof-stale-anchor-on-red-rule", rule: "BC-8a", rel: WORKERS_REL, from: "no such text occurs in the workers seam", to: "" },
    { name: "proof-duplicate-anchor", rule: "TR-3", rel: RUNNER_REL, from: "store.writeBrief(sys, root, sessionId, brief);", to: "" },
    // The write scan alone cannot classify this (an assignment inside an array literal); the text still lexes, so only BC-8n's own flag can report it.
    { name: "proof-unreadable-write-scan", rule: "BC-8n", rel: RUNNER_REL, from: GRANT_RESET, to: GRANT_RESET + "    const probeList = [writeGrantSpent = false];\n" },
    // Contract 8 (N4): a converted ZT-3 lookup the scanner cannot read is reported as unreadable, through ZT-3's own flag, while BC-8a is failing.
    { name: "proof-unreadable-converted-rule", rule: "ZT-3", rel: CLOSURE_WAIT_REL, from: "): readonly string[] {\n  if (identity === null) {", to: "): readonly string[] {\n  const unreadableConverted = 'open;\n  if (identity === null) {" },
    // Contract 9 (FU-3, F22): an UNTERMINATED block comment at the end of runner.ts (after its last comment closer). Before: code() cut the
    // rest of the text at the opener, so TR-3 read a clean source and was not reported (only BC-8n's raw read was). After: stripped() fails,
    // the scanner cannot read the text for TR-3, so TR-3 is named as unreadable, and the probe is reported and never credited.
    { name: "proof-unterminated-comment", rule: "TR-3", rel: RUNNER_REL, from: "  return { ok: true, lines, phaseId, sessionId, stop, attempts, degraded: degradedOutcome };\n}\n", to: "  return { ok: true, lines, phaseId, sessionId, stop, attempts, degraded: degradedOutcome };\n}\n/* open\n" },
    // Contract 8 (N4): an unreadable lookup made by codeOffsetWhere (MP-2b's executable prefix) is reported through its rule's own flag.
    { name: "proof-unreadable-where-lookup", rule: "MP-2b", rel: TECHNICAL_REL, from: "  const foreign = dirty.filter((p) => p.endsWith('/') || !request.isOwnRecord(p));", to: "  const unreadableWhere = 'open;\n  const foreign = dirty.filter((p) => p.endsWith('/') || !request.isOwnRecord(p));" },
    // Contract 9 (C9-03, the residual): an UNTERMINATED comment at the END of technicalContinuation.ts, after the last function any rule reads. Before:
    // no lookup reached the comment, so the file read clean and the probe was silent. After: the file is BC-READ on its own and the probe is
    // reported as unreadable, never credited.
    { name: "proof-unterminated-comment-technical-end", rule: "MP-2c", rel: TECHNICAL_REL, from: "    platformStopStateDir,\n  });\n}\n", to: "    platformStopStateDir,\n  });\n}\n/* open\n" },
    // Contract 9 (C9-01, C9-03): a COMPILING edit the scanner fails closed on (a regex statement after a closing brace) in workers.ts, which no
    // scanner lookup reads. Before: the raw text was used. After: the file is BC-READ on its own, and the probe is reported, never credited.
    { name: "proof-unstrippable-workers-source", rule: "BC-8x", rel: WORKERS_REL, from: "export function toolGrantProblems(", to: "if (false) {\n}\n/^x$/.test('x');\nexport function toolGrantProblems(" },
    { name: "proof-unreadable-source", rule: "TR-3", rel: RUNNER_REL, from: "if (dryRun) {\n    lines.push('DRY RUN", to: "const unreadableProbe = 'open;\n  if (dryRun) {\n    lines.push('DRY RUN" },
  ];
  // The unreadable probe runs FIRST: it leaves its flag set until the next check() resets it, so a reset that is missing
  // makes the probes after it report an unreadable source that is not theirs.
  probes.unshift(probes.pop());
  const saved = MUTATED;
  MUTATED = { ...(saved ?? {}), [WORKERS_REL]: read(WORKERS_REL).replace(/\r\n/g, "\n") + "\nconst committedSourceGrants = [];\n" };
  try {
    const rules = ruleSet(check());
    const baseUnreadable = new Set(UNREADABLE_RULES);
    if (!rules.has("BC-8a")) return ["TR-PROOF: the edited copy does not make BC-8a fail, so the proof has no red rule"];
    const d = selfTestDetail(probes, rules, baseUnreadable);
    const problems = [];
    // Contract 9 (C9-03, the residual, C9-01): the two file-level probes are reported as unreadable on the red tree, and never credited.
    for (const name of ["proof-unterminated-comment-technical-end", "proof-unstrippable-workers-source"]) {
      if (d.killed.includes(name)) problems.push(`'${name}' is credited as killed while BC-8a is failing`);
      if (!d.notExercised.includes(name) && !d.errors.some((e) => e.includes(`'${name}'`) && e.includes("made the source unreadable"))) problems.push(`'${name}' is not reported as unreadable while BC-8a is failing`);
    }
    // The probes read the real tree, so one of them may already be stale there; that is reported by the self-test itself.
    const reported = (name, text) => d.errors.some((e) => e.includes(`'${name}'`) && e.includes(text));
    if (!reported("proof-stale-anchor", "exactly once")) problems.push("a stale anchor is not reported");
    if (!reported("proof-stale-anchor-on-red-rule", "exactly once")) problems.push("a stale anchor on a failing rule is not reported");
    if (!reported("proof-duplicate-anchor", "exactly once")) problems.push("a duplicate anchor is not reported");
    if (d.killed.includes("proof-red-rule-mutation")) problems.push("a mutation of the failing rule is credited as killed");
    if (d.killed.includes("proof-unreadable-source")) problems.push("a mutated source the scanner cannot read is credited as killed");
    if (!reported("proof-unreadable-source", "made the source unreadable")) problems.push("an unreadable mutated source is not reported");
    if (d.killed.includes("proof-unreadable-write-scan")) problems.push("a write scan that fails closed is credited as killed");
    if (!reported("proof-unreadable-write-scan", "made the source unreadable")) problems.push("a write scan that fails closed is not reported");
    if (d.killed.includes("proof-unreadable-where-lookup")) problems.push("an unreadable codeOffsetWhere lookup is credited as killed while BC-8a is failing");
    if (!reported("proof-unreadable-where-lookup", "made the source unreadable") || !reported("proof-unreadable-where-lookup", TECHNICAL_REL)) problems.push("an unreadable codeOffsetWhere lookup is not reported as MP-2b while BC-8a is failing");
    // Contract 9 (FU-3): the unterminated comment is reported as unreadable BY TR-3 (its own read of the runner), never credited.
    if (d.killed.includes("proof-unterminated-comment")) problems.push("an unterminated block comment is credited as killed while BC-8a is failing");
    if (!d.errors.some((e) => e.includes("'proof-unterminated-comment'") && e.includes("made the source unreadable") && e.includes(RUNNER_REL))) {
      problems.push("an unterminated block comment is not reported as unreadable (runner.ts) while BC-8a is failing");
    }
    if (d.killed.includes("proof-unreadable-converted-rule")) problems.push("an unreadable converted ZT-3 lookup is credited as killed while BC-8a is failing");
    if (!reported("proof-unreadable-converted-rule", "made the source unreadable")) problems.push("an unreadable converted ZT-3 lookup is not reported while BC-8a is failing");
    if (!d.killed.includes("awaiting-closure-denies-continuation") && !reported("awaiting-closure-denies-continuation", "no longer applies")) {
      problems.push("a mutation of an unrelated rule is not killed");
    }
    if (applyEdits("abcdef", [["abc", "X"], ["cde", "Y"]]).problem === undefined) problems.push("overlapping edits are not refused");
    if (applyEdits("abcdef", [["ab", "X"], ["ef", "Y"]]).text !== "XcdY") problems.push("two edits are not applied to the pristine text together");
    // A probe that survives is a proof failure too (its own line names it).
    problems.push(...d.errors.filter((e) => e.includes(" survived;")));
    // Root-cause correction D4(f): with BC-8n already failing (an extra write to a grant flag), an unreadable TR-3
    // mutation must still be reported as unreadable, through TR-3's own flag, and never credited.
    MUTATED = { ...(saved ?? {}), [RUNNER_REL]: read(RUNNER_REL).replace(/\r\n/g, "\n").replace(GRANT_RESET, GRANT_RESET + "    approvedGrantOnRetry=true;\n") };
    const redGrant = ruleSet(check());
    const redGrantUnreadable = new Set(UNREADABLE_RULES);
    if (!redGrant.has("BC-8n") || redGrant.has("TR-3")) problems.push("the second edited copy does not make BC-8n alone fail");
    else {
      const d2 = selfTestDetail([probes[0]], redGrant, redGrantUnreadable);
      if (d2.killed.includes("proof-unreadable-source")) problems.push("an unreadable TR-3 mutation is credited as killed while BC-8n is failing");
      if (!d2.errors.some((e) => e.includes("'proof-unreadable-source'") && e.includes("made the source unreadable"))) {
        problems.push("an unreadable TR-3 mutation is not reported while BC-8n is failing");
      }
    }
    // Contract 8 (C8-07, N4): a mutation that makes a source NEWLY unreadable is never credited, even when the rules that report
    // unreadability already fail on the baseline for a readable reason. The baseline edits ZT-2, MP-2b and MP-2c so that each fails
    // while the scanner still reads the file. The probe (rule MP-2a) turns the reservation line of the same function into an
    // unterminated string: ZT-2, MP-2b and MP-2c become unreadable, and MP-2a is the one rule that fails for a readable reason.
    const C07_BASE = [
      ["const CLOSURE_COMMIT_KINDS: readonly OwnRecordsKind[] = ['closure-decision', 'post-close'];", "const CLOSURE_COMMIT_KINDS: readonly OwnRecordsKind[] = ['closure-decision'];"],
      ["  if (foreign.length > 0) {\n    return refuseNow(", "  if (foreign.length > 1) {\n    return refuseNow("],
      ["  if (m[1] !== '0' || m[2] !== '0') {", "  if (m[1] !== '0' || m[2] !== '1') {"],
    ];
    const technicalPristine = read(TECHNICAL_REL).replace(/\r\n/g, "\n");
    const c07Edited = applyEdits(technicalPristine, C07_BASE);
    if (c07Edited.text === undefined) {
      problems.push(`the C8-07 baseline edits do not apply: ${c07Edited.problem}`);
    } else {
      MUTATED = { ...(saved ?? {}), [TECHNICAL_REL]: c07Edited.text };
      const c07Rules = ruleSet(check());
      const c07Unreadable = new Set(UNREADABLE_RULES);
      if (c07Unreadable.size !== 0 || !["ZT-2", "MP-2b", "MP-2c"].every((r) => c07Rules.has(r)) || c07Rules.has("MP-2a")) {
        problems.push("the C8-07 baseline does not make ZT-2, MP-2b and MP-2c fail for a readable reason, with MP-2a green");
      } else {
        const newlyUnreadable = { name: "proof-newly-unreadable-red-reporters", rule: "MP-2a", rel: TECHNICAL_REL,
          from: "  const reserved = ['commit', 'push'].filter((a) => ownerOnly.includes(a));", to: "  const reserved = 'open;" };
        const d3 = selfTestDetail([newlyUnreadable], c07Rules, c07Unreadable);
        if (d3.killed.includes(newlyUnreadable.name)) problems.push("a mutation that makes a source newly unreadable is credited as killed while its reporting rules already fail");
        if (!d3.errors.some((e) => e.includes(`'${newlyUnreadable.name}'`) && e.includes("made the source unreadable"))) {
          problems.push("a mutation that makes a source newly unreadable is not reported while its reporting rules already fail");
        }
      }
      // The converse (the existing treatment, kept): an unreadable PRISTINE source does not make an unrelated mutation unreadable.
      MUTATED = { ...(saved ?? {}), [CLOSURE_WAIT_REL]: read(CLOSURE_WAIT_REL).replace(/\r\n/g, "\n").replace("): readonly string[] {\n  if (identity === null) {", "): readonly string[] {\n  const unreadableBase = 'open;\n  if (identity === null) {") };
      const baseRules = ruleSet(check());
      const baseUnreadable = new Set(UNREADABLE_RULES);
      if (!baseUnreadable.has(`file:${CLOSURE_WAIT_REL}`)) problems.push("the unreadable baseline edit does not make its file unreadable");
      else {
        const unrelated = TRUTH_MUTATIONS.find((m) => m.name === "awaiting-closure-denies-continuation");
        const d4 = selfTestDetail([unrelated], baseRules, baseUnreadable);
        if (!d4.killed.includes(unrelated.name)) problems.push("an unrelated mutation is not killed while an unreadable pristine source is in the baseline");
      }
    }
    // Contract 9 (C9-01, C9-03, the residual): on the PRISTINE tree the two file-level probes are reported as unreadable and never credited.
    MUTATED = saved;
    const quietProbes = probes.filter((p) => p.name === "proof-unterminated-comment-technical-end" || p.name === "proof-unstrippable-workers-source");
    // A source the scanner cannot strip is a BC-READ failure of the check itself, not only a refusal of the probe.
    MUTATED = { ...(saved ?? {}), [WORKERS_REL]: read(WORKERS_REL).replace(/\r\n/g, "\n") + "\nif (false) {\n}\n/^x$/.test('x');\n" };
    const directBcRead = check();
    MUTATED = saved;
    if (!directBcRead.some((e) => e.startsWith(`BC-READ: ${WORKERS_REL} is unreadable`))) problems.push("a source the scanner cannot strip is not a BC-READ failure of the check");
    const quietRules = ruleSet(check());
    const quietUnreadable = new Set(UNREADABLE_RULES);
    const dq = selfTestDetail(quietProbes, quietRules, quietUnreadable);
    for (const p of quietProbes) {
      if (dq.killed.includes(p.name)) problems.push(`'${p.name}' is credited as killed on the pristine tree`);
      if (!dq.notExercised.includes(p.name) && !dq.errors.some((e) => e.includes(`'${p.name}'`) && e.includes("made the source unreadable") && e.includes(p.rel))) problems.push(`'${p.name}' is not reported as unreadable on the pristine tree`);
    }
    MUTATED = saved;
    return problems.map((p) => `TR-PROOF: ${p}`);
  } finally {
    MUTATED = saved;
  }
}

/** The F17 proof, or one line when a probe's source is missing (the proof cannot run on it). */
function proofF17Gated() {
  const missing = PROOF_SOURCES.filter((rel) => read(rel) === null);
  if (missing.length > 0) return [`TR-PROOF: the proof cannot run: ${missing.join(", ")} is missing`];
  return proofF17();
}

/** Set on a red tree: the one-line summary the self-test prints after its findings. */
let RED_SUMMARY = null;

function run() {
  const problems = check();
  const d = selfTestDetail(TRUTH_MUTATIONS, ruleSet(problems), new Set(UNREADABLE_RULES));
  if (problems.length > 0) {
    RED_SUMMARY = `val-projectos-boot-continue1a: self-test on a red tree: ${d.killed.length} mutations killed, ${d.notExercised.length} not exercised (rule already failing), ${d.stale} stale anchors`;
  }
  PROOF_RAN = false;
  const proof = proofF17Gated();
  const hasMissing = PROOF_SOURCES.some((rel) => read(rel) === null);
  const didNotRun = !hasMissing && !PROOF_RAN ? ["TR-PROOF: the F17 proof did not run"] : [];
  // F11: a missing probe source is one reported line, never a throw.
  const missingCase = [];
  for (const rel of PROOF_SOURCES) {
    const saved = MUTATED;
    MUTATED = { ...(saved ?? {}), [rel]: null };
    try {
      if (!proofF17Gated().some((e) => e.includes("is missing"))) missingCase.push(`TR-PROOF: a missing ${rel} is not reported by the proof`);
    } catch (err) {
      missingCase.push(`TR-PROOF: the proof threw on a missing ${rel}: ${err.message}`);
    } finally {
      MUTATED = saved;
    }
  }
  return [...problems, ...d.errors, ...proof, ...didNotRun, ...missingCase];
}

if (require.main === module) {
  const e = run();
  if (e.length) {
    e.forEach((x) => console.error("FAIL: " + x));
    if (RED_SUMMARY !== null) console.error(RED_SUMMARY);
    console.error("val-projectos-boot-continue1a: " + e.length + " error(s)");
    process.exit(1);
  }
  console.log(`val-projectos-boot-continue1a: PASS (${TRUTH_MUTATIONS.length} named mutations killed)`);
}

module.exports = { run, check, selfTest, TESTS, TRUTH_MUTATIONS };
