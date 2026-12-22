/**
 * What a bounded correction worker may touch — derived by ProjectOS, narrowed by the reviewer.
 *
 * THE PROBLEM THIS SOLVES, OBSERVED FOR REAL. On 2026-08-18 the live loop ran three correction
 * attempts against an unresolved HIGH. Each time the reviewer asked for a source fix; each time the
 * worker answered "BLOCKED: write permission denied", because its tool grants permit writing only
 * its own findings and effects records. The loop corrected nothing — it re-ran and re-reported. A
 * correction cycle that cannot correct is not a correction cycle.
 *
 * THE DIRECTION OF AUTHORITY IS THE WHOLE DESIGN:
 *
 *     approved phase scope  ->  ProjectOS derives the MAXIMUM writable boundary
 *                           ->  the reviewer's amendment requests a SUBSET
 *                           ->  ProjectOS validates the subset
 *                           ->  the worker receives exactly that subset
 *
 * The reviewer may NARROW. The reviewer may not EXPAND, and neither may the implementer. A path
 * named in model prose is not authorised by having been named — it is authorised only if ProjectOS
 * already permitted it. That is why the maximum comes from governed configuration and the request is
 * checked against it, rather than the request being taken as the boundary.
 *
 * COMMIT AND PUSH ARE ABSENT, NOT DISCOURAGED. The grants this produces are `Edit(...)`/`Write(...)`
 * over specific paths. No `Bash(...)` grant is ever emitted, and `toolGrantProblems` in `workers.ts`
 * refuses a write-capable grant outside the permitted set — so the correction worker has no shell at
 * all and cannot run git, however it is instructed.
 *
 * Created in PROJECTOS-AUTONOMOUS-GATEKEEPER-LOOP1A.
 */
import { posix } from 'node:path';
import type { LedgerEntry } from '@projectos/core';

/** A correction the runtime has authorised, ready to become worker tool grants. */
export interface AuthorisedCorrection {
  readonly paths: readonly string[];
  readonly grants: readonly string[];
  readonly attemptsRemaining: number;
}

export interface CorrectionRequest {
  /** Paths the amendment asks to change, as ProjectOS parsed them. Never free prose. */
  readonly requestedPaths: readonly string[];
  readonly projectId: string;
  readonly phaseId: string;
  readonly subjectCommit: string;
  /** The decision that asked for this correction. */
  readonly decisionId: string;
}

export interface CorrectionContext {
  /** The maximum ProjectOS permits for this phase. The ceiling, from governed configuration. */
  readonly maximumPaths: readonly string[];
  readonly projectId: string;
  readonly phaseId: string;
  readonly subjectCommit: string;
  /** Decisions already spent. A correction may not run twice on one decision. */
  readonly consumedDecisionIds: readonly string[];
  /** What remains of the objective's ONE correction allowance. */
  readonly attemptsRemaining: number;
}

export type CorrectionVerdict =
  | { readonly ok: true; readonly correction: AuthorisedCorrection }
  | { readonly ok: false; readonly reasons: readonly string[] };

/**
 * One spelling per path, CASE KEPT: separators unified, then `.` segments, repeated slashes and a
 * leading `./` removed by `posix.normalize`, so `src/./config.ts` and `src//config.ts` are
 * `src/config.ts` on both sides of every comparison (Codex round 4, SEC-02). A request containing
 * `..` is refused before it is normalised, so normalising never resolves one away.
 */
function normExact(p: string): string {
  const unified = p.trim().split(String.fromCharCode(92)).join('/');
  if (unified === '') return '';
  const n = posix.normalize(unified).replace(/^\.\//, '').replace(/\/+$/, '');
  return n === '.' ? '' : n;
}

/**
 * The spelling a correction grant is issued under. A file at the repository root is ANCHORED
 * (`./name`), exactly as `writePathGrants` does in `workers.ts`, so the rule cannot match the same
 * name deeper down (Codex round 4, SEC-01).
 */
function grantSpelling(p: string): string {
  const n = normExact(p);
  return n.includes('/') ? n : `./${n}`;
}

/**
 * Case-folded as well. FOR THE EXCLUSION LIST ONLY (`overlaps`), where matching more is the safe
 * direction. Authority (`within`) never folds case: approval for `src/config.ts` must not reach a
 * distinct `src/Config.ts` on a case-sensitive filesystem (Codex round 3, SEC-02).
 */
function norm(p: string): string {
  return normExact(p).toLowerCase();
}

/**
 * Is `candidate` inside `boundary`? Authority, so STRICT.
 *
 * ONLY A DIRECTORY ENTRY REACHES BENEATH ITSELF. A directory entry is `dir/**`, the form
 * `writePathGrants` emits for an approved directory: it contains every path strictly under the
 * directory, and not the directory itself. Any other entry is a FILE and matches exactly that path
 * (COR-01). Before this was split out, a file entry `src/config.ts` also matched
 * `src/config.ts/extra.ts`, because a prefix test was applied to files too.
 *
 * Segment-wise on both forms: `projectos/agent-secrets` is never inside `projectos/agent/**`.
 */
export function within(candidate: string, boundary: string): boolean {
  const c = normExact(candidate);
  const b = normExact(boundary);
  if (/\/\*\*$/.test(b)) return c.startsWith(`${b.replace(/\/\*\*$/, '')}/`);
  return c === b;
}

/** A base that names the whole repository rather than one place in it. */
function everything(base: string): boolean {
  return base === '' || base === '*' || base === '**';
}

/**
 * Could these two entries name a common path? FAIL-CLOSED, for the exclusion list only.
 *
 * Each side is reduced to its base path (a trailing `/**` removed). They overlap when one base is the
 * other or lies beneath it, in EITHER direction: an approved `src/**` contains a named `src/a.css`, and
 * a named `src/` directory contains an approved `src/a.ts`. An empty base names everything, so it
 * overlaps everything. Over-matching only shrinks what a correction may touch, which is the safe
 * direction for a list of excluded paths. This is NOT an authority test; `within` is.
 */
export function overlaps(a: string, b: string): boolean {
  const x = norm(a).replace(/^\/+/, '').replace(/\/\*\*$/, '');
  const y = norm(b).replace(/^\/+/, '').replace(/\/\*\*$/, '');
  if (everything(x) || everything(y)) return true;
  if (x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`)) return true;
  // A PATH IN A SCOPE MAY BE RELATIVE TO A PACKAGE, not to the repository: `src/loop/runner.ts` in a
  // phase about `projectos/agent`. Fail-closed, the two overlap when either one's segments, read from
  // any depth of the other, agree for as long as both last: the second may continue beneath the first,
  // or lie wholly inside it. Segment-aligned, so `agent` never matches `agent-secrets`.
  return alignedAnywhere(x.split('/'), y.split('/')) || alignedAnywhere(y.split('/'), x.split('/'));
}

/** Does `b`, started at some segment of `a`, agree with `a` for as long as both have segments? */
function alignedAnywhere(a: readonly string[], b: readonly string[]): boolean {
  for (let i = 1; i < a.length; i += 1) {
    const n = Math.min(a.length - i, b.length);
    let same = true;
    for (let k = 0; k < n; k += 1) {
      if (a[i + k] !== b[k]) {
        same = false;
        break;
      }
    }
    if (same) return true;
  }
  return false;
}

/**
 * Authorise a correction, or refuse it.
 *
 * EVERY REFUSAL HAPPENS BEFORE THE WORKER STARTS. Once a worker is running with a grant, the grant is
 * the boundary; the only place to be strict is here.
 */
export function authoriseCorrection(request: CorrectionRequest, context: CorrectionContext): CorrectionVerdict {
  const reasons: string[] = [];

  if (request.projectId !== context.projectId) {
    reasons.push(`the correction is for project '${request.projectId}', not '${context.projectId}'`);
  }
  if (request.phaseId !== context.phaseId) {
    reasons.push(`the correction is for phase '${request.phaseId}', not '${context.phaseId}'`);
  }
  // AN UNBOUND CORRECTION IS NOT A BOUND ONE. Both sides derive from `verification.observed.head ??
  // ''`, so a run whose HEAD could not be read produced '' on both sides and compared EQUAL - the
  // subject binding passed by being absent. Raised as SEC-EMPTY-SUBJECT-COMMIT by the live reviewer
  // against this file's own caller. Same for the decision id: '' deduplicates against '' in
  // `consumedDecisionIds`, so an unnamed decision could drive a second correction.
  if (request.subjectCommit.trim() === '' || context.subjectCommit.trim() === '') {
    reasons.push('the correction names no subject commit, so it is bound to nothing and cannot be authorised');
  }
  if (request.decisionId.trim() === '') {
    reasons.push('the correction names no decision, so nothing authorised it');
  }
  if (request.subjectCommit !== context.subjectCommit) {
    reasons.push(
      `the correction was authorised against ${request.subjectCommit.slice(0, 7)}, but this run's subject ` +
        `is ${context.subjectCommit.slice(0, 7)}; a correction for other bytes is stale`,
    );
  }
  if (context.consumedDecisionIds.includes(request.decisionId)) {
    reasons.push(`decision ${request.decisionId} has already driven a correction and cannot drive another`);
  }

  // THE BUDGET IS THE OBJECTIVE'S, NOT THE CORRECTION'S. Nothing here can add to it: not the
  // reviewer, not the worker, not a restart.
  if (context.attemptsRemaining <= 0) {
    reasons.push('the correction allowance for this objective is exhausted; the loop stops rather than retrying');
  }

  if (request.requestedPaths.length === 0) {
    reasons.push('the amendment named no path to correct, so there is nothing to authorise');
  }

  // THE SUBSET RULE. A path the reviewer asked for is authorised only if ProjectOS already permitted
  // it. Naming it is not authorising it.
  const approved: string[] = [];
  for (const requested of request.requestedPaths) {
    const clean = requested.trim();
    // A GLOB IS NOT A PATH. `pathsNamedIn` cannot produce one, but this function takes its input as
    // given, and a `dir/**` requested here would become a grant over the whole directory.
    // AN ALLOW-LIST, NOT A DENY-LIST (Codex round 4, design pass). The grant is written into a
    // permission rule, `Edit(<path>)`, where `(`, `)`, `!`, `#`, `~`, whitespace, wildcards and
    // look-alike characters can each change what the rule matches. Only plain path characters pass.
    const unified = clean.split(String.fromCharCode(92)).join('/');
    // CANONICAL ONLY (Codex round 6, COR-01). A request that would need normalising to become a path
    // (`src/./config.ts`, `notes.md/.`, `docs//a.md`, a trailing `/`) is refused, never normalised into an
    // approved one. One leading `./` is allowed: it only anchors a root file.
    const body = unified.replace(/^\.\//, '');
    const canonical = body !== '' && posix.normalize(body) === body && !body.endsWith('/');
    if (clean === '' || !canonical || unified.includes('..') || unified.startsWith('/') || !/^[A-Za-z0-9._\-/]+$/.test(unified)) {
      reasons.push(`requested path ${JSON.stringify(requested)} is not a plain repository-relative path (no wildcards, brackets, braces, question marks or markdown)`);
      continue;
    }
    if (!context.maximumPaths.some((max) => within(clean, max))) {
      reasons.push(
        `requested path '${clean}' is outside the boundary this phase permits ` +
          `(${context.maximumPaths.join(', ') || 'none'}); the reviewer may narrow the boundary and may never widen it`,
      );
      continue;
    }
    // Granted under the normalised spelling that was checked, never the raw request text, and
    // anchored when it is a root file.
    approved.push(grantSpelling(clean));
  }

  if (reasons.length > 0) return { ok: false, reasons };

  return {
    ok: true,
    correction: {
      paths: approved,
      // Edit and Write only. No Bash, so no git, so no commit and no push - structurally, not by rule.
      grants: approved.flatMap((p) => [`Edit(${p})`, `Write(${p})`]),
      attemptsRemaining: context.attemptsRemaining,
    },
  };
}

/** Wildcard or group syntax anywhere: `* ? [ ] { }`, or an extended-glob group (`+(`, `@(`, `!(`). */
const GLOB_SYNTAX = /[*?[\]{}]|[+@!]\(/;

/**
 * The paths an amendment instruction refers to, as ProjectOS reads them.
 *
 * NO GLOB SYNTAX ANYWHERE (Codex rounds 2 to 9, COR-01). Nine review rounds each found a spelling that
 * let a token-level parser trim a pattern down to the plain path inside it. So the rule is now about the
 * whole instruction, not its tokens: if a wildcard, bracket, brace, question mark or extended-glob group
 * appears ANYWHERE in it, every whitespace-separated chunk that contains one is returned as a requested
 * path, and `authoriseCorrection`'s allow-list refuses it, so the whole amendment is refused. The
 * gatekeeper is told to write plain text (`howToAskForACorrection`). Markdown emphasis is refused too:
 * the cost is a refusal the owner sees, never a grant nobody approved.
 *
 * Otherwise every token that ends in one of the extensions `.ts .tsx .js .cjs .mjs .json .md` is
 * returned whole. Tokens split on whitespace, ASCII and typographic quotes, backticks, `,`, `;`, `<`,
 * `>` and `=`; a `.`, `:` or `!` is trimmed only right after a letter, digit or `)`, then a `:line`
 * suffix and wrapping parentheses. A dot after a dot or slash is a path segment and stays.
 *
 * A correction aimed at another kind of file (a `.yml`, `.sql`, `.css`) names nothing and is refused
 * for naming nothing (CORR-EXTENSION-WHITELIST-INVISIBLE). Widening that is a governed decision.
 */
export function pathsNamedIn(instruction: string): readonly string[] {
  const out = new Set<string>();
  if (GLOB_SYNTAX.test(instruction)) {
    for (const chunk of instruction.split(/\s+/)) if (GLOB_SYNTAX.test(chunk)) out.add(chunk);
  }
  const trimEnd = (v: string): string => {
    let cur = v;
    for (;;) {
      const next = cur.replace(/([A-Za-z0-9)])[.:!]$/, '$1').replace(/\)$/, '');
      if (next === cur) return cur;
      cur = next;
    }
  };
  for (const raw of instruction.split(/[\s,;<>"'`=\u2018\u2019\u201C\u201D]+/)) {
    // A TRAVERSAL OR ABSOLUTE PATH anywhere refuses the whole amendment, extension or not (Codex round 10,
    // COR-01): `../private/config`, `/etc/x`, `~/x`, `C:/x`, `\\\\server\\x`. Returned whole, refused by the allow-list.
    const unified = raw.split(String.fromCharCode(92)).join('/');
    if (/(^|\/)\.\.(\/|$)/.test(unified) || /^\/\S/.test(unified) || /^~/.test(unified) || /^[A-Za-z]:/.test(unified)) out.add(raw);
    let t = trimEnd(raw);
    t = trimEnd(t.replace(/:\d+(?::\d+)?$/, '')).replace(/^\(+/, '').replace(/^\.\//, '');
    if (t !== '' && /\.(ts|tsx|js|cjs|mjs|json|md)$/.test(t)) out.add(t);
  }
  return [...out];
}

/**
 * The implementation paths a phase scope names, for the EXCLUSION list. FAIL-CLOSED, and read
 * CHARACTER BY CHARACTER, never token by token (Codex rounds 1 to 9, SEC-01):
 *
 * - Any wildcard or group syntax anywhere in the scope (`* ? [ ] { } |`, or an extended-glob group)
 *   excludes EVERYTHING (`**`). None of the plan's 58 phase scopes contains one, so this costs nothing
 *   today, and it leaves no glob spelling to parse.
 * - Every maximal run of plain path characters (`[A-Za-z0-9._-/]`, backslashes read as `/`) that is
 *   path-shaped is a name: it contains a `/`, ends in an extension, or is written `./x`, `/x` or `x/`.
 *   Quotes of any kind, location suffixes (`#L10`, `:10-20`), non-ASCII letters and every other
 *   character simply end a run, so nothing around a path can hide it.
 *
 * Over-inclusion is harmless: it can only exclude more. `excludedByScope` adds a second, parse-free test.
 */
export function implementationPathsNamedIn(scope: string): readonly string[] {
  const out = new Set<string>();
  const text = scope.split(String.fromCharCode(92)).join('/');
  if (/[*?[\]{}|]|[+@!]\(/.test(text)) out.add('**');
  for (const m of text.matchAll(/[A-Za-z0-9._\-/]+/g)) {
    const run = m[0];
    const relative = /^(\.\/|\/)/.test(run);
    // Sentence-ending dots are removed BEFORE the directory mark is read, so `Implement src/.` still
    // names the directory `src` (Codex round 10, SEC-01).
    let p = run.replace(/^\.\//, '').replace(/^\/+/, '').replace(/\.+$/, '');
    const directoryMarked = /\/$/.test(p);
    p = p.replace(/\/+$/, '');
    if (p === '') continue;
    if (!relative && !directoryMarked && !p.includes('/') && !/\.[A-Za-z0-9]+$/.test(p)) continue;
    out.add(p);
  }
  return [...out];
}

/**
 * Is this approved entry withheld from correction by the phase scope? FAIL-CLOSED. True when the entry
 * overlaps any path the scope names (`implementationPathsNamedIn`, `overlaps`), OR, for a FILE entry,
 * when its file name appears anywhere in the scope text as plain text, case-folded (Codex round 6).
 * The second test needs no parsing at all, so no spelling of a path in the scope can hide that file.
 * Over-matching only shrinks what a correction may touch.
 */
export function excludedByScope(entry: string, scopeText: string, scopeNames: readonly string[]): boolean {
  if (scopeNames.some((n) => overlaps(entry, n))) return true;
  const e = norm(entry);
  if (/\/\*\*$/.test(e)) return false;
  const base = e.slice(e.lastIndexOf('/') + 1);
  return base !== '' && scopeText.toLowerCase().includes(base);
}

/** Correction attempts left, given the bound and what has been spent. */
export function attemptsRemaining(maxAttempts: number, spent: number): number {
  return Math.max(0, maxAttempts - spent);
}

/** Unused import guard: keeps the ledger type referenced for future spend binding. */
export type CorrectionLedgerEntry = LedgerEntry;
