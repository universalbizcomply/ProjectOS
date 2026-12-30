"use strict";
/**
 * D11 — ROLE-SEPARATED INDEPENDENT REVIEW — PROJECTOS-KERNEL-ROLE-REVIEW1A.
 *
 * The tests prove today's behaviour; this pins the SHAPE of each rule, because every way of undoing
 * one reads reasonably in a diff:
 *
 *   RR-1 "a review is a review, whoever names it"     — and the implementer certifies itself again
 *   RR-2 "pass the worker's list straight through"    — and RR-1 is bypassed at its only call site
 *   RR-3 "any configured worker may review"           — and the implementer reviews its own work
 *   RR-4 "the reviewer's word is enough"              — and a stale, forged or tree-moving review counts
 *   RR-5 "no review declared, nothing outstanding"    — and a self-review-only plan closes again
 *   RR-6 "approval need not look at reviews"          — and such a plan is approved in the first place
 *   RR-7 "the gatekeeper can be asked first"          — and the reviewer's record is not in what it reads
 *   RR-8 "the reviewer can double as the default"     — and the same worker implements and reviews
 *
 * Added after the independent reviews (ECC SECURITY H1/H2/M4/M5, Agency IAM F1/F2):
 *
 *   RR-10 "a rejection is just a HIGH finding"        — and the gatekeeper approves past the reviewer
 *   RR-11 "no stop means done"                         — and a decoy finding skips the review entirely
 *   RR-12 "any review name is the reviewer's"          — and a worker satisfies an owner review
 *   RR-13 "the grant is the next argument"             — and `--allowedTools Read Bash` grants a shell
 *   RR-14 "the reviewer reads what it is given"        — and the candidate arms or steers the reviewer
 *   RR-15 "closure can trust the worker's list"        — and G4-9 credits the self-claim the loop refuses
 *   RR-16 "close enough is the same grant"             — and `Read((x) Bash(*)` is a shell to the CLI
 *   RR-17 "review what fits, trust what it says"       — and part of the change, a rewritten brief or a
 *                                                         reviewer that read nothing passes as reviewed
 *   RR-18 the rule BODIES behind the call sites above (ECC CODE M2): each is pinned and mutated, because
 *         a pin on a call site survives the function it calls being gutted
 *
 * Each rule has a NAMED MUTATION below; `selfTest` applies it in memory and counts it killed only when
 * THAT rule fires. Comments are stripped first. Reads files; runs nothing, calls no provider.
 *
 * RR-15 closes D11-C1. `closure prepare` (commands/closure.ts) was protected in plan v1.17; the owner
 * approved this change on 2026-10-29 in the words "go for it".
 */
/*
 * What a pin here promises (contract 6, issue #14; residual C6-R1). A text pin catches an edit written in the source's own
 * style: the surrounding file's formatting and its direct-assignment form. Spelling variants that defeat a text pin
 * (unusual whitespace such as `break ;` or `a=b`, or an equivalent rewrite through a helper or alias) are NOT promised;
 * the test suite and the independent review of every governed change are what stand behind those. A conditional
 * assignment is in the promise. Follow-up F18 moves the single-assignment guarantees to a structural check.
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const ROLES_REL = "projectos/agent/src/loop/reviewRoles.ts";
const REVIEW_REL = "projectos/agent/src/loop/independentReview.ts";
const RUNNER_REL = "projectos/agent/src/loop/runner.ts";
const OUTCOME_REL = "projectos/agent/src/loop/outcome.ts";
const APPROVAL_REL = "projectos/agent/src/planApproval.ts";
const WORKERS_REL = "projectos/agent/src/loop/workers.ts";
const ADAPTER_REL = "projectos/agent/src/loop/adapters/claudeCodeCli.ts";
const CLOSURE_REL = "projectos/agent/src/commands/closure.ts";
const SOURCES = [ROLES_REL, REVIEW_REL, RUNNER_REL, OUTCOME_REL, APPROVAL_REL, WORKERS_REL, ADAPTER_REL, CLOSURE_REL];

const TESTS = {
  "projectos/agent/test/kernelRoleReview.test.ts": [
    "never credits an independent review from the implementer's own claim",
    "refuses a missing reviewer, the implementer as reviewer, and a reviewer with write grants",
    "refuses a record about other bytes, another nonce, or by the implementer",
    "materialisePlan refuses a draft whose phase has only a worker self-review",
    "credits nothing from a REJECT or from a review that found something CRITICAL or HIGH (ECC SECURITY H1)",
    "never credits a reviewer worker with an owner, gatekeeper or maintainer review (ECC SECURITY M4)",
    "sees every grant form the CLI accepts: variadic, space-separated, repeated and bare (ECC M5, IAM F1)",
    "names a candidate that changes files the reviewer CLI loads as its own configuration",
    "refuses a grant the CLI could read as several, and authority loaded from outside the config (ECC N1)",
    "refuses more findings than one verdict carries, rather than dropping the tail (ECC N6)",
    "is anchored, so a name that merely mentions a self-review is not one (ECC CODE L7)",
    "treats only reviews BY the owner, gatekeeper or a maintainer as theirs (ECC CODE M4)",
    "skips R5 for a closed-history phase, and still refuses a new one beside it",
    "a closed id carrying CHANGED reviews is judged by R5 again, not waived",
    "counts a phase only when it is in the active plan AND its COMMITTED record says closed",
    "a record that says closed only in the working tree is not history (only HEAD is read)",
  ],
  "projectos/agent/test/loopRunner.test.ts": [
    "[R2] a worker that NAMES the independent reviews itself does not get past REVIEW_OUTSTANDING without a reviewer",
    "[R4] a reviewer record PLANTED by the worker credits nothing",
    "[R2+R4] an approving reviewer satisfies the reviews, and the loop writes a record bound to the candidate and its nonce",
    "[R2] a REJECT from the reviewer leaves the review outstanding, a stop no verdict can approve past",
    "[H2] a reviewer that answered without reading anything has not reviewed",
    "[N3] a reviewer that tried tools it was denied is treated as steered, not as a review",
  ],
  "projectos/agent/test/loopOutcome.test.ts": [
    "stops a phase whose only review is a self-review, even with that review recorded",
  ],
  "projectos/agent/test/continuationEndToEnd.test.ts": [
    "[D11-C1] credits the independent review from the bound reviewer record, with the worker claiming nothing",
    "[D11-C1] REFUSES a reviewer record edited after the run (a REJECT rewritten to APPROVE)",
    "[D11-C1] a run that bound no reviewer record does not satisfy G4-9 on the worker\\'s own claim",
  ],
};

/** Named mutations: each must make its own rule fire. */
const MUTATIONS = [
  { name: "credit-any-claim", rule: "RR-1", rel: ROLES_REL,
    from: "isSelfReview(r) ? implementerClaims.includes(r) : reviewable.includes(r) && performed.includes(r)",
    to: "implementerClaims.includes(r) || performed.includes(r)" },
  { name: "raw-worker-list", rule: "RR-2", rel: RUNNER_REL,
    from: "reviewsRecorded: creditedReviews(required, findings.value.reviews, null),",
    to: "reviewsRecorded: findings.value.reviews," },
  { name: "implementer-may-review", rule: "RR-3", rel: ROLES_REL,
    from: "if (reviewer.workerId === implementer.workerId) {", to: "if (false) {" },
  { name: "reviewer-may-write", rule: "RR-3", rel: ROLES_REL,
    from: "const grants = [...new Set([...ambiguousGrants(reviewer.args), ...argvGrants(reviewer.args).filter((g) => !READ_ONLY_GRANT.test(g))])];", to: "const grants: string[] = [];" },
  { name: "ignore-tree-drift", rule: "RR-4", rel: REVIEW_REL,
    from: "reviewedDigest(after.identity.entries, input.sessionId) !== subject.candidateDigest", to: "false" },
  { name: "fixed-nonce", rule: "RR-4", rel: REVIEW_REL,
    from: "const nonce = input.nonce ?? randomBytes(16).toString('hex');", to: "const nonce = input.nonce ?? '0';" },
  { name: "no-independent-required", rule: "RR-5", rel: OUTCOME_REL,
    from: "if (independentReviews(input.brief.phase.requiredReviews).length === 0) {", to: "if (false) {" },
  { name: "approval-skips-reviews", rule: "RR-6", rel: APPROVAL_REL,
    from: "if (!isHistory) problems.push(...planReviewProblems(id, arrOfStrings(c['requiredReviews'])));", to: "" },
  { name: "history-skips-every-phase", rule: "RR-6", rel: APPROVAL_REL,
    from: "if (!isHistory) problems", to: "if (false) problems" },
  { name: "history-ignores-changed-reviews", rule: "RR-6", rel: APPROVAL_REL,
    from: "const isHistory = approvedReviews !== undefined && sameReviews(arrOfStrings(c['requiredReviews']), approvedReviews);", to: "const isHistory = approvedReviews !== undefined;" },
  { name: "history-ignores-last-transition", rule: "RR-6", rel: APPROVAL_REL,
    from: "if (history.length === 0 || history[history.length - 1]?.['to'] !== 'closed') continue;", to: "" },
  { name: "history-from-working-tree", rule: "RR-6", rel: APPROVAL_REL,
    from: "const record = readCommittedJson(sys, root, `.projectops/phases/${id}.json`);", to: "const record = readJson(sys, `${root}/.projectops/phases/${id}.json`);" },
  { name: "history-any-status", rule: "RR-6", rel: APPROVAL_REL,
    from: "if (record === null || record['phaseId'] !== id || record['status'] !== 'closed') continue;", to: "if (record === null) continue;" },
  { name: "history-beyond-active-plan", rule: "RR-6", rel: APPROVAL_REL,
    from: "const phases = Array.isArray(activePlan['phases']) ? (activePlan['phases'] as Record<string, unknown>[]) : [];", to: "const phases = Array.isArray(input) ? input : [];" },
  { name: "history-path-shaped-id", rule: "RR-6", rel: APPROVAL_REL,
    from: "if (id === null || !isSafePhaseId(id)) continue;", to: "if (id === null) continue;" },
  { name: "gatekeeper-not-shown-record", rule: "RR-7", rel: RUNNER_REL,
    from: "independentReview: reviewerRecord !== null", to: "unrelated: reviewerRecord !== null" },
  { name: "reviewer-is-default", rule: "RR-8", rel: WORKERS_REL,
    from: "if (declaredReviewer !== null && declaredReviewer === declaredDefault) {", to: "if (false) {" },
  { name: "credit-a-rejection", rule: "RR-10", rel: ROLES_REL,
    from: "record === null || !reviewPassed(record)", to: "record === null" },
  { name: "complete-without-review", rule: "RR-11", rel: RUNNER_REL,
    from: "if (stop === null && (unreviewed.length > 0 || independentReviews(brief.phase.requiredReviews).length === 0)) {",
    to: "if (false) {" },
  { name: "worker-gives-owner-review", rule: "RR-12", rel: ROLES_REL,
    from: ": reviewable.includes(r) && performed.includes(r)", to: ": performed.includes(r)" },
  { name: "next-argument-only", rule: "RR-13", rel: WORKERS_REL,
    from: "for (let j = i + 1; j < args.length && !(args[j] as string).startsWith('-'); j += 1) add(args[j] as string);",
    to: "if (args[i + 1] !== undefined) add(args[i + 1] as string);" },
  { name: "bare-grant-invisible", rule: "RR-13", rel: WORKERS_REL,
    from: "/^(Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell|Task|Agent)\\s*(\\(|$)/i", to: "/^(Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell|Task|Agent)\\s*\\(/i" },
  { name: "reviewer-loads-candidate-config", rule: "RR-14", rel: REVIEW_REL,
    from: "const armed = reviewerConfigPaths(paths);", to: "const armed: string[] = [];" },
  { name: "closure-credits-worker-list", rule: "RR-15", rel: CLOSURE_REL,
    from: "reviewsComplete: independentReviews(required).length > 0 && required.every((r) => credited.includes(r)),",
    to: "reviewsComplete: required.every((r) => recorded.reviews.includes(r))," },
  { name: "closure-ignores-reviewer-binding", rule: "RR-15", rel: CLOSURE_REL,
    from: "sha256(reviewerText) !== recordedReviewer", to: "false" },
  { name: "runner-binds-no-reviewer-digest", rule: "RR-15", rel: RUNNER_REL,
    from: "store.writeEvidence(sys, root, {\n          ...evidence,\n          reviewerSha256: reviewed.recordSha256,\n          ...(turnFacts.acceptedLow.length > 0 ? { acceptedLowFindings: turnFacts.acceptedLow } : {}),\n        });", to: "" },
  { name: "ambiguous-grant-allowed", rule: "RR-16", rel: WORKERS_REL,
    from: "for (const grant of ambiguousGrants(args)) {", to: "for (const grant of [] as string[]) {" },
  { name: "partial-review", rule: "RR-17", rel: REVIEW_REL,
    from: "if (paths.length > REVIEW_PATHS_SHOWN) {", to: "if (false) {" },
  { name: "brief-not-reverified", rule: "RR-17", rel: REVIEW_REL,
    from: "if (!briefIsTheLoops()) {", to: "if (false) {" },
  { name: "brief-moved-not-rechecked", rule: "RR-17", rel: REVIEW_REL,
    from: "    if (!briefIsTheLoops()) return 'the brief on disk is no longer the one the loop wrote';", to: "    if (false) return 'the brief on disk is no longer the one the loop wrote';" },
  { name: "brief-guard-polarity-flipped", rule: "RR-17", rel: REVIEW_REL,
    from: "if (!briefIsTheLoops()) {\n    return { ok: false, problems: ['the brief on disk is not the one", to: "if (briefIsTheLoops()) {\n    return { ok: false, problems: ['the brief on disk is not the one" },
  { name: "brief-guard-refusal-passes", rule: "RR-17", rel: REVIEW_REL,
    from: "if (!briefIsTheLoops()) {\n    return { ok: false, problems: ['the brief on disk is not the one", to: "if (!briefIsTheLoops()) {\n    return { ok: true, problems: ['the brief on disk is not the one" },
  { name: "brief-moved-guard-refusal-passes", rule: "RR-17", rel: REVIEW_REL,
    from: "    if (!briefIsTheLoops()) return 'the brief on disk is no longer the one the loop wrote';", to: "    if (!briefIsTheLoops()) return null;" },
  { name: "brief-moved-guard-polarity-flipped", rule: "RR-17", rel: REVIEW_REL,
    from: "    if (!briefIsTheLoops()) return 'the brief on disk is no longer the one the loop wrote';", to: "    if (briefIsTheLoops()) return 'the brief on disk is no longer the one the loop wrote';" },
  { name: "brief-link-not-refused", rule: "RR-17", rel: REVIEW_REL,
    from: "(sys.regularFileWithin?.(root, input.brief.records.briefPath) ?? true) && sys.readText", to: "(sys.regularFileWithin?.(root, input.brief.records.briefPath) ?? true) || sys.readText" },
  { name: "denials-not-refused", rule: "RR-17", rel: REVIEW_REL,
    from: "    if (denials > 0) {", to: "    if (denials > 99) {" },
  { name: "turns-fail-open", rule: "RR-17", rel: REVIEW_REL,
    from: "if (turns === null || turns < 2) {", to: "if (turns === 1) {" },
  { name: "pass-any-verdict", rule: "RR-18", rel: ROLES_REL,
    from: "return record.verdict !== 'REJECT' && !record.findings.some((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH');", to: "return true;" },
  { name: "plan-review-no-op", rule: "RR-18", rel: ROLES_REL,
    from: "if (independentReviews(required).length > 0) return [];", to: "if (true) return [];" },
  { name: "independent-passthrough", rule: "RR-18", rel: ROLES_REL,
    from: "return required.filter((r) => !isSelfReview(r));", to: "return required;" },
  { name: "external-filter-removed", rule: "RR-18", rel: ROLES_REL,
    from: "return independentReviews(required).filter((r) => !EXTERNAL_REVIEW.test(r));", to: "return independentReviews(required);" },
  { name: "reviewer-deny-list-emptied", rule: "RR-18", rel: ADAPTER_REL,
    from: "'Bash,PowerShell,Write,Edit,MultiEdit,NotebookEdit,Task,Agent,WebFetch,WebSearch',", to: "''," },
  { name: "authority-flags-ignored", rule: "RR-18", rel: WORKERS_REL,
    from: "if (AUTHORITY_FLAGS.test(arg))", to: "if (false)" },
  { name: "unsafe-modes-ignored", rule: "RR-18", rel: WORKERS_REL,
    from: "if (arg === '--permission-mode' && UNSAFE_PERMISSION_MODES.includes(args[i + 1] ?? '')) {", to: "if (false) {" },
  { name: "reviewer-picked-as-implementer", rule: "RR-18", rel: WORKERS_REL,
    from: "const implementers = loaded.workers.filter((w) => w.workerId !== loaded.reviewerWorkerId && !loaded.reviewerWorkerIds.includes(w.workerId));", to: "const implementers = loaded.workers;" },
  { name: "closure-ignores-session-and-base", rule: "RR-18", rel: CLOSURE_REL,
    from: "read.value.sessionId !== sessionId || read.value.baseHead !== base ||", to: "false ||" },
  { name: "closure-ignores-self-review", rule: "RR-18", rel: CLOSURE_REL,
    from: "read.value.reviewerWorkerId === read.value.implementerWorkerId", to: "false" },
  { name: "guard-reads-required", rule: "RR-18", rel: RUNNER_REL,
    from: "creditedAtLastDecision = turnFacts.reviewsRecorded;", to: "creditedAtLastDecision = required;" },
  { name: "seal-entries-not-from-the-seal", rule: "RR-18", rel: RUNNER_REL,
    from: "const sealedEntries = reviewerRecord === null ? null : sealedReviewedEntries(sys, root, reviewerRecord);", to: "const sealedEntries = reviewerRecord === null ? null : [];" },
  { name: "no-seal-check", rule: "RR-18", rel: RUNNER_REL,
    from: "if (reviewerRecord !== null && (sealedEntries === null || (reviewOnly !== null && verifyExecutionContext(sys, root, context).observed.head !== brief.repository.head))) {", to: "if (false) {" },
  { name: "seal-candidate-side-removed", rule: "RR-18", rel: RUNNER_REL,
    from: "(sealedEntries === null || (reviewOnly !== null", to: "(false || (reviewOnly !== null" },
  { name: "seal-review-only-side-removed", rule: "RR-18", rel: RUNNER_REL,
    from: "(sealedEntries === null || (reviewOnly !== null && verifyExecutionContext(sys, root, context).observed.head !== brief.repository.head))) {",
    to: "(sealedEntries === null)) {" },
  { name: "verdict-parsed-from-raw-stdout", rule: "RR-4", rel: REVIEW_REL,
    from: "const text = reviewerText(outcome.stdout);", to: "const text = outcome.stdout;" },
  { name: "verdict-not-bound-to-nonce", rule: "RR-4", rel: REVIEW_REL,
    from: "const parsed = parseReviewerVerdict(text, nonce, { delta });", to: "const parsed = parseReviewerVerdict(text, '', { delta });" },
  { name: "nonzero-exit-accepted", rule: "RR-18", rel: REVIEW_REL,
    from: "if (outcome.exitCode !== 0) return", to: "if (false) return" },
  { name: "reviewer-not-denied", rule: "RR-14", rel: ADAPTER_REL,
    from: "[...worker.args, ...REVIEWER_DENIED, ...OUTPUT_ARGS, '-p', instruction]", to: "[...worker.args, ...OUTPUT_ARGS, '-p', instruction]" },
];

function read(rel) {
  const abs = path.join(ROOT, ...rel.split("/"));
  return fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null;
}

/**
 * Strip comments outside strings — the same walk `val-projectos-boot-continue1a` uses. CRLF is folded to LF first (contract 7),
 * as the other validators do, so an anchor or a pin reads the same on a CRLF checkout.
 */
function code(source) {
  const text = source.replace(/\r\n/g, "\n");
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (c === "/" && n === "*") {
      const end = text.indexOf("*/", i + 2);
      out += " ";
      i = end < 0 ? text.length : end + 2;
      continue;
    }
    if (c === "/" && n === "/" && text[i - 1] !== ":") {
      const end = text.indexOf("\n", i);
      i = end < 0 ? text.length : end;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== c) {
        if (text[j] === "\\") j += 1;
        else if (c !== "`" && text[j] === "\n") break;
        j += 1;
      }
      out += text.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

/** The rules, over a map of rel → raw text. Returns `[rule, message]` pairs. */
function check(raw) {
  const errors = [];
  const E = (rule, msg) => errors.push([rule, `${rule}: ${msg}`]);
  const src = {};
  for (const rel of SOURCES) {
    if (raw[rel] === null || raw[rel] === undefined) {
      E("RR-0", `${rel} is missing`);
      return errors;
    }
    src[rel] = code(raw[rel]);
  }
  const roles = src[ROLES_REL];
  const review = src[REVIEW_REL];
  const runner = src[RUNNER_REL];

  if (!/isSelfReview\(r\) \? implementerClaims\.includes\(r\) : [^;]*performed\.includes\(r\)/.test(roles)) {
    E("RR-1", "creditedReviews no longer limits the implementer's claims to self-reviews");
  }
  if (!runner.includes("reviewsRecorded: creditedReviews(required, findings.value.reviews, null),") ||
      /reviewsRecorded:\s*findings\.value\.reviews\b/.test(runner)) {
    E("RR-2", "the runner passes the worker's own review list to the decision instead of creditedReviews");
  }
  if (!roles.includes("if (reviewer.workerId === implementer.workerId) {") ||
      !roles.includes("const grants = [...new Set([...ambiguousGrants(reviewer.args), ...argvGrants(reviewer.args).filter((g) => !READ_ONLY_GRANT.test(g))])];")) {
    E("RR-3", "roleBindingProblems no longer refuses the implementer as reviewer, or a reviewer with write grants");
  }
  if (!review.includes("reviewedDigest(after.identity.entries, input.sessionId) !== subject.candidateDigest") ||
      !review.includes("const nonce = input.nonce ?? randomBytes(16).toString('hex');") ||
      !/const text = reviewerText\(outcome\.stdout\);\s*const parsed = parseReviewerVerdict\(text, nonce, \{ delta \}\);/.test(review) ||
      !review.includes("reviewerRecordProblems(record, subject, nonce)")) {
    E("RR-4", "the review is no longer bound to a fresh nonce, the unchanged candidate and a checked record");
  }
  const outcome = src[OUTCOME_REL];
  const r5 = outcome.indexOf("if (independentReviews(input.brief.phase.requiredReviews).length === 0) {");
  if (r5 < 0 || r5 > outcome.indexOf("const outstanding = outstandingReviews(")) {
    E("RR-5", "decideContinuation no longer stops a phase with no independent review before certification");
  }
  const approval = src[APPROVAL_REL];
  const historyPins = [
    "if (!isHistory) problems.push(...planReviewProblems(id, arrOfStrings(c['requiredReviews'])));",
    "closedHistory: closedHistoryPhases(sys, root, activePlan),",
    "const phases = Array.isArray(activePlan['phases']) ? (activePlan['phases'] as Record<string, unknown>[]) : [];",
    "if (id === null || !isSafePhaseId(id)) continue;",
    "const record = readCommittedJson(sys, root, `.projectops/phases/${id}.json`);",
    "if (record === null || record['phaseId'] !== id || record['status'] !== 'closed') continue;",
    "if (history.length === 0 || history[history.length - 1]?.['to'] !== 'closed') continue;",
    "const isHistory = approvedReviews !== undefined && sameReviews(arrOfStrings(c['requiredReviews']), approvedReviews);",
  ];
  if (!historyPins.every((p) => approval.includes(p))) {
    E("RR-6", "materialisePlan no longer refuses a phase with no independent review, except one in the active plan closed by its COMMITTED record");
  }
  const dispatched = runner.indexOf("runIndependentReview(sys, root, {");
  const asked = runner.indexOf("const answered = applyReviewerAnswer(decision.reason, evidenceFor(decision.reason, {");
  if (dispatched < 0 || asked < 0 || dispatched > asked ||
      !runner.includes("independentReview: reviewerRecord !== null") ||
      !runner.includes("{ independentReview: parts.independentReview }")) {
    E("RR-7", "the reviewer is not dispatched before the gatekeeper is asked, or its record is not in the evidence");
  }
  if (!src[WORKERS_REL].includes("if (declaredReviewer !== null && declaredReviewer === declaredDefault) {")) {
    E("RR-8", "the configured reviewer may also be the default implementer");
  }
  if (!roles.includes("record === null || !reviewPassed(record)")) {
    E("RR-10", "creditedReviews credits a rejected review, so the stop becomes one the gatekeeper may approve past");
  }
  if (!runner.includes("if (stop === null && (unreviewed.length > 0 || independentReviews(brief.phase.requiredReviews).length === 0)) {")) {
    E("RR-11", "the run may end COMPLETE with an independent review outstanding");
  }
  if (!roles.includes(": reviewable.includes(r) && performed.includes(r)")) {
    E("RR-12", "a reviewer worker may be credited with an owner, gatekeeper or maintainer review");
  }
  const workers = src[WORKERS_REL];
  if (!workers.includes("for (let j = i + 1; j < args.length && !(args[j] as string).startsWith('-'); j += 1) add(args[j] as string);") ||
      !workers.includes("/^(Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell|Task|Agent)\\s*(\\(|$)/i")) {
    E("RR-13", "argvGrants reads only the next argument, or a bare write-capable tool name is not seen");
  }
  if (!review.includes("const armed = reviewerConfigPaths(paths);") ||
      !src[ADAPTER_REL].includes("[...worker.args, ...REVIEWER_DENIED, ...OUTPUT_ARGS, '-p', instruction]") ||
      !roles.includes("UNTRUSTED DATA WRITTEN BY THE IMPLEMENTER")) {
    E("RR-14", "the reviewer may load candidate-written configuration, is not deny-listed, or is not told the repository is untrusted");
  }
  if (!workers.includes("for (const grant of ambiguousGrants(args)) {") ||
      !roles.includes("...ambiguousGrants(reviewer.args)")) {
    E("RR-16", "a grant with nested or unbalanced parentheses is not refused for implementers and reviewers");
  }
  if (!review.includes("if (paths.length > REVIEW_PATHS_SHOWN) {") ||
      !/const briefIsTheLoops = \(\): boolean =>\s*\(sys\.regularFileWithin\?\.\(root, input\.brief\.records\.briefPath\) \?\? true\) && sys\.readText\(input\.brief\.records\.briefPath\) === `\$\{JSON\.stringify\(input\.brief, null, 2\)\}\\n`;/.test(review) ||
      !review.includes("if (!briefIsTheLoops()) {\n    return { ok: false, problems: ['the brief on disk is not the one the loop wrote for this run, so the reviewer would judge against other criteria'] };") ||
      !review.includes("if (!briefIsTheLoops()) return 'the brief on disk is no longer the one the loop wrote';") ||
      (review.match(/briefIsTheLoops\(\)/g) || []).length !== 2 ||
      !review.includes("if (turns === null || turns < 2) {") ||
      !review.includes("const denials = reviewerDenials(outcome.stdout);\n    if (denials > 0) {")) {
    E("RR-17", "the review may cover part of the change, read a rewritten brief, or pass without evidence of reading");
  }
  const BODIES = [
    [ROLES_REL, "return record.verdict !== 'REJECT' && !record.findings.some((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH');"],
    [ROLES_REL, "if (independentReviews(required).length > 0) return [];"],
    [ROLES_REL, "return required.filter((r) => !isSelfReview(r));"],
    [ROLES_REL, "return independentReviews(required).filter((r) => !EXTERNAL_REVIEW.test(r));"],
    [ADAPTER_REL, "'Bash,PowerShell,Write,Edit,MultiEdit,NotebookEdit,Task,Agent,WebFetch,WebSearch',"],
    [WORKERS_REL, "if (AUTHORITY_FLAGS.test(arg))"],
    [WORKERS_REL, "if (arg === '--permission-mode' && UNSAFE_PERMISSION_MODES.includes(args[i + 1] ?? '')) {"],
    [WORKERS_REL, "const implementers = loaded.workers.filter((w) => w.workerId !== loaded.reviewerWorkerId && !loaded.reviewerWorkerIds.includes(w.workerId));"],
    [CLOSURE_REL, "read.value.sessionId !== sessionId || read.value.baseHead !== base ||"],
    [CLOSURE_REL, "read.value.reviewerWorkerId === read.value.implementerWorkerId"],
    [RUNNER_REL, "creditedAtLastDecision = turnFacts.reviewsRecorded;"],
    [RUNNER_REL, "const sealedEntries = reviewerRecord === null ? null : sealedReviewedEntries(sys, root, reviewerRecord);"],
    [RUNNER_REL, "if (reviewerRecord !== null && (sealedEntries === null || (reviewOnly !== null && verifyExecutionContext(sys, root, context).observed.head !== brief.repository.head))) {"],
    [REVIEW_REL, "if (outcome.exitCode !== 0) return"],
  ];
  for (const [rel, text] of BODIES) {
    if (!src[rel].includes(text)) E("RR-18", `${rel} no longer contains the rule body \`${text}\``);
  }
  const closure = src[CLOSURE_REL];
  if (!closure.includes("const credited = creditedReviews(required, recorded.reviews, reviewer);") ||
      !closure.includes("reviewsComplete: independentReviews(required).length > 0 && required.every((r) => credited.includes(r)),") ||
      !closure.includes("sha256(reviewerText) !== recordedReviewer") ||
      !runner.includes("store.writeEvidence(sys, root, {\n          ...evidence,\n          reviewerSha256: reviewed.recordSha256,\n          ...(turnFacts.acceptedLow.length > 0 ? { acceptedLowFindings: turnFacts.acceptedLow } : {}),\n        });")) {
    E("RR-15", "closure G4-9 credits the worker's own list, or a reviewer record not bound by the runner's reviewerSha256");
  }
  return errors;
}

/** The rule ids that fail on the given check output: the F17 baseline. */
function ruleSet(problems) {
  return new Set(problems.map(([rule]) => rule));
}

/**
 * Every named mutation must be killed by its own rule (F17). The anchor is checked FIRST, always, against the CRLF-folded
 * pristine text: a stale or duplicate anchor is an error whether or not the tree is green. A mutation whose rule already
 * fails on the pristine tree (`rules`) is not run and not credited: "not exercised". Only the mutation's own rule is
 * compared with what fires: a rule that already fails was skipped above, so no other red rule can change the answer.
 */
function selfTestDetail(raw, table, rules) {
  const errors = [];
  const killed = [];
  const notExercised = [];
  let stale = 0;
  for (const m of table) {
    // A missing file reads as the text "null", which holds no anchor.
    const text = String(raw[m.rel]).replace(/\r\n/g, "\n");
    const occurrences = text.split(m.from).length - 1;
    if (occurrences !== 1) {
      stale += 1;
      errors.push(`RR-M: mutation '${m.name}' no longer applies exactly once to ${m.rel} (occurs ${occurrences} times); update the mutation with the rule`);
      continue;
    }
    if (rules.has(m.rule)) {
      notExercised.push(m.name);
      continue;
    }
    const fired = [...ruleSet(check({ ...raw, [m.rel]: text.replace(m.from, () => m.to) }))];
    if (!fired.includes(m.rule)) errors.push(`RR-M: mutation '${m.name}' survived; ${m.rule} did not fire`);
    else killed.push(m.name);
  }
  return { errors, killed, notExercised, stale };
}

/** The named mutations, checked against the pristine tree's own baseline. */
function selfTest(raw) {
  return selfTestDetail(raw, MUTATIONS, ruleSet(check(raw))).errors;
}

/**
 * F17 proof, inside the self-test, on an in-memory copy (no file is changed). (i) A rule made to fail by an edit (a probe that
 * hands the worker's own review list to the decision makes RR-2 fail) must leave its own mutation NOT credited; (ii) a stale
 * anchor must be reported; (iii) a mutation of an unrelated rule must still be killed.
 */
function proofF17(raw) {
  const probes = [
    MUTATIONS.find((m) => m.name === "raw-worker-list"),
    MUTATIONS.find((m) => m.name === "no-independent-required"),
    { name: "proof-stale-anchor", rule: "RR-1", rel: ROLES_REL, from: "no such text occurs in the roles module", to: "" },
    // A stale anchor on a rule that already fails is reported too: the anchor check runs before the baseline skip.
    { name: "proof-stale-anchor-on-red-rule", rule: "RR-2", rel: RUNNER_REL, from: "no such text occurs in the runner module", to: "" },
    // A duplicate anchor (it occurs twice in the roles module) is reported; the edit is a no-op so nothing else can answer.
    { name: "proof-duplicate-anchor", rule: "RR-1", rel: ROLES_REL, from: "  readonly phaseId: string;", to: "  readonly phaseId: string;" },
  ];
  PROOF_RAN = true;
  if (probes.some((p) => p === undefined)) return ["RR-PROOF: a probe mutation is no longer in the table"];
  const red = { ...raw, [RUNNER_REL]: raw[RUNNER_REL].replace(/\r\n/g, "\n") + "\nconst probeReviews = { reviewsRecorded: findings.value.reviews };\n" };
  const rules = ruleSet(check(red));
  const d = selfTestDetail(red, probes, rules);
  const problems = [];
  if (!rules.has("RR-2")) problems.push("the probe does not make RR-2 fail");
  // The probes read the real tree, so one of them may already be stale there; that is reported by the self-test itself.
  if (!d.errors.some((e) => e.includes("'proof-stale-anchor'") && e.includes("exactly once"))) problems.push("a stale anchor is not reported");
  if (!d.errors.some((e) => e.includes("'proof-stale-anchor-on-red-rule'"))) problems.push("a stale anchor on a failing rule is not reported");
  if (!d.errors.some((e) => e.includes("'proof-duplicate-anchor'") && e.includes("exactly once"))) problems.push("a duplicate anchor is not reported");
  if (d.killed.includes("raw-worker-list")) problems.push("a mutation of the failing rule is credited as killed");
  if (!d.killed.includes("no-independent-required") && !d.errors.some((e) => e.includes("'no-independent-required'") && e.includes("no longer applies"))) {
    problems.push("a mutation of an unrelated rule is not killed");
  }
  // A probe that survives, or runs although its rule already fails, is a proof failure too (its own line names it).
  problems.push(...d.errors.filter((e) => e.includes(" survived;")));
  return problems.map((p) => `RR-PROOF: ${p}`);
}

/** Set on a red tree: the one-line summary the self-test prints after its findings. */
let RED_SUMMARY = null;
/** Set by the F17 proof when it runs, so run() can say when it did not. */
let PROOF_RAN = false;

function run() {
  const raw = {};
  for (const rel of SOURCES) raw[rel] = read(rel);
  const problems = check(raw);
  // F17: the self-test runs on a red tree too; its anchor checks and its proof are not skipped.
  const d = selfTestDetail(raw, MUTATIONS, ruleSet(problems));
  const hasMissing = problems.some(([rule]) => rule === "RR-0");
  PROOF_RAN = false;
  const errors = [...problems.map(([, msg]) => msg), ...d.errors, ...(hasMissing ? [] : proofF17(raw))];
  if (!hasMissing && !PROOF_RAN) errors.push("RR-PROOF: the F17 proof did not run");
  // CRLF (contract 7): the same sources with CRLF line ends must give the same check and self-test answers as LF.
  if (!hasMissing) {
    const crlf = {};
    for (const rel of SOURCES) crlf[rel] = raw[rel].replace(/\r\n/g, "\n").replace(/\n/g, "\r\n");
    const crlfProblems = check(crlf);
    const crlfSelf = selfTestDetail(crlf, MUTATIONS, ruleSet(crlfProblems));
    if (JSON.stringify(crlfProblems) !== JSON.stringify(problems) || JSON.stringify(crlfSelf.errors) !== JSON.stringify(d.errors)) {
      errors.push("RR-CRLF: a CRLF copy of the sources gives a different answer from LF; the pins and the anchors must read CRLF as LF");
    }
  }
  if (problems.length > 0) {
    RED_SUMMARY = `val-projectos-kernel-role-review1a: self-test on a red tree: ${d.killed.length} mutations killed, ${d.notExercised.length} not exercised (rule already failing), ${d.stale} stale anchors`;
  }
  for (const [rel, needles] of Object.entries(TESTS)) {
    const t = read(rel);
    if (t === null) {
      errors.push(`RR-9: ${rel} is missing`);
      continue;
    }
    const folded = t.replace(/\r\n/g, "\n");
    for (const n of needles) if (!folded.includes(n)) errors.push(`RR-9: ${rel} no longer proves "${n}"`);
  }
  return errors;
}

if (require.main === module) {
  const e = run();
  if (e.length) {
    e.forEach((x) => console.error("FAIL: " + x));
    if (RED_SUMMARY !== null) console.error(RED_SUMMARY);
    console.error("val-projectos-kernel-role-review1a: " + e.length + " error(s)");
    process.exit(1);
  }
  console.log(`val-projectos-kernel-role-review1a: PASS (${MUTATIONS.length} named mutations killed)`);
}

module.exports = { run, check, selfTest, MUTATIONS, TESTS };
