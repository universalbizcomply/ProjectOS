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
      reasons.push(`requested path ${JSON.stringify(requested)} is not a repository-relative path`);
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

/**
 * The paths an amendment instruction refers to, as ProjectOS reads them.
 *
 * DELIBERATELY LITERAL. It extracts repository-relative path-shaped tokens and nothing else; it does
 * not interpret the sentence around them. Whatever it finds is then checked against the maximum, so
 * a wrong extraction can only ever produce a refusal, never an authorisation.
 *
 * IT ONLY RECOGNISES THESE EXTENSIONS: .ts .tsx .js .cjs .mjs .json .md. A correction aimed at any
 * other kind of file - a .yml, a .sql, a .css - is not extracted, so it is not requested, so it is
 * refused for naming nothing. That is the safe direction and it is also a real limitation, stated
 * here because it was invisible to callers: raised as CORR-EXTENSION-WHITELIST-INVISIBLE by the live
 * reviewer. Widening it is a governed decision, not a convenience.
 */
export function pathsNamedIn(instruction: string): readonly string[] {
  // EXTRACT GENEROUSLY, AUTHORISE STRICTLY (Codex rounds 2 to 5, COR-01). This function does not
  // decide what a glob is; every attempt to recognise one here was a way to trim a pattern down to the
  // plain path inside it (`*notes.md`, `notes.md*`, `notes.md?`, `*(notes.md)`). It returns every
  // token that MENTIONS an allowed extension, whole, and `authoriseCorrection` refuses any token that
  // is not a plain path by its character allow-list. A wrong token can only lead to a refusal.
  //
  // Tokens split on whitespace, quotes, backticks, `,`, `;`, `<`, `>` and `=` only. Not on `|` or
  // brackets, which are glob syntax. Only sentence punctuation is trimmed: trailing `.`, `:`, `!`, a
  // `:line` suffix, and a bracket that opens the token or closes it. A bracket preceded by anything
  // stays, so `*(notes.md)` reaches the allow-list as `*(notes.md`.
  const out = new Set<string>();
  for (const raw of globAwareTokens(instruction)) {
    // Sentence punctuation is trimmed only where it cannot be part of a path: a `.`, `:` or `!` right
    // after a letter, digit or closing bracket. A dot after a dot or a slash (`notes.md/..`,
    // `notes.md/.`) is a path segment and stays, so the request is refused (Codex round 6, COR-01).
    const trimEnd = (v: string): string => {
      let cur = v;
      for (;;) {
        // After `*` or `_` too: the wildcard stays in the token, so trimming cannot make it plain.
        const next = cur.replace(/([A-Za-z0-9)\]}*_])[.:!]$/, '$1').replace(/\)$/, '');
        if (next === cur) return cur;
        cur = next;
      }
    };
    let t = trimEnd(raw);
    t = trimEnd(t.replace(/:\d+(?::\d+)?$/, '')).replace(/^\(+/, '').replace(/^\.\//, '');
    if (t === '') continue;
    const mentionsExtension = /\.(ts|tsx|js|cjs|mjs|json|md)(?![A-Za-z0-9])/.test(t);
    // ANY PATH-LIKE GLOB is returned too, extension or not (Codex round 8, COR-01): `src/**` beside
    // `docs/notes.md` must refuse the whole amendment, not leave the permitted file to be dispatched alone.
    // Path-like: a bracket or brace group, an extended-glob group, or `*`/`?` together with a `/` or `.`.
    // Markdown emphasis on plain words (`**Fix the bug**`) has none of these and is ignored.
    const pathLikeGlob = /[[\]{}]/.test(t) || /[*?+@!]\(/.test(t) || (/[*?]/.test(t) && /[/.]/.test(t));
    if (mentionsExtension || pathLikeGlob) out.add(t);
  }
  return [...out];
}

/**
 * Split an instruction into tokens WITHOUT EVER SPLITTING A GLOB (Codex round 7, COR-01). Separators are
 * whitespace, ASCII and typographic quotes, backticks, `,`, `;`, `<`, `>` and `=`, but only outside a
 * glob group: nothing inside `{...}`, `[...]` or an extended-glob group (`*(`, `?(`, `+(`, `@(`, `!(`)
 * is split, so `{foo,notes.md,bar}` stays one token and is refused. A group closes only on its own
 * bracket; an unclosed group runs to the end of the text, which can only make a longer, refused token.
 */
function globAwareTokens(text: string): string[] {
  const closers: Record<string, string> = { '{': '}', '[': ']', '(': ')' };
  const tokens: string[] = [];
  const stack: string[] = [];
  let cur = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    const opensGroup = ch === '{' || ch === '[' || (ch === '(' && i > 0 && /[*?+@!]/.test(text[i - 1]!));
    if (opensGroup) {
      stack.push(closers[ch]!);
      cur += ch;
      continue;
    }
    if (stack.length > 0) {
      if (ch === stack[stack.length - 1]) stack.pop();
      cur += ch;
      continue;
    }
    if (/[\s,;<>"'`=\u2018\u2019\u201C\u201D]/.test(ch)) {
      if (cur !== '') tokens.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur !== '') tokens.push(cur);
  return tokens;
}

/**
 * The implementation paths a phase scope names, for the EXCLUSION list. FAIL-CLOSED, unlike
 * `pathsNamedIn`: any path-shaped token counts, so a scope naming `src/internal.css`, a `.yml`, a
 * `.sql`, a bare `src/loop/` directory or a glob is never missed. A token is path-shaped when it contains
 * a `/` or ends in a file extension. Quotes, backticks, brackets and trailing punctuation are stripped,
 * `./` and a trailing `/**` or `/` are normalised away, a `:line` suffix is removed, and a glob keeps only
 * the directory before its first wildcard. Over-inclusion is harmless here: it can only exclude more.
 *
 * `pathsNamedIn` stays strict on purpose: it reads what an amendment ASKS to change, and widening that is
 * a governed decision (see its comment).
 */
export function implementationPathsNamedIn(scope: string): readonly string[] {
  const out = new Set<string>();
  // Brackets, braces, parentheses and `|` are NOT separators: they are wildcard syntax (`[0-9]`,
  // `{a,b}`, `@(src|lib)`), and splitting on them left a plain fragment such as `src/worker` or `lib/x.ts`
  // with the rest of the pattern lost (Codex rounds 3 and 5). A bracket that only wraps a token is
  // removed first; one left inside it marks the token as a glob.
  for (const raw of scope.split(/[\s,;<>"'`=\u2018\u2019\u201C\u201D]+/)) {
    // As in `pathsNamedIn`, a trailing `?` is kept: it is a wildcard, and here a glob only excludes more.
    // Only PARENTHESES that wrap a token are stripped as prose. A square bracket or brace is always glob
    // syntax here: stripping `[ab]` to `ab` dropped a pattern that covers `a` (Codex round 8, SEC-01).
    let t = raw.replace(/\\/g, '/').replace(/[.:!]+$/, '').replace(/^\(+/, '').replace(/\)+$/, '');
    t = t.replace(/:\d+(?::\d+)?$/, '').replace(/[.:!]+$/, '');
    // `./src` and `/src` are written as paths: kept even as one segment (Codex round 5, SEC-01).
    const explicitlyRelative = /^(\.\/|\/)/.test(t);
    t = t.replace(/^\.\//, '').replace(/^\/+/, '');
    const cut = t.search(/[*?[\]{}()|]/);
    // A GLOB EXCLUDES ITS WHOLE PARENT DIRECTORY (Codex round 3, SEC-01). Cutting at the wildcard
    // left `src/worker*.ts` as `src/worker`, which does not overlap `src/workerA.ts`. The literal part
    // is now cut back to the last `/` before the wildcard: `src/worker*.ts` excludes `src`, and a glob
    // with no directory in front of it (`src*`, `*.ts`) excludes everything.
    if (cut >= 0) t = t.slice(0, t.lastIndexOf('/', cut) + 1);
    // Written as a directory (`src/`) or a glob: kept even when it is a single segment, which the
    // path-shape test below would otherwise drop (Codex round 2, SEC-01).
    const directoryShaped = cut >= 0 || explicitlyRelative || /\/$/.test(t);
    t = t.replace(/\/+$/, '');
    // A glob with no literal directory in front of it (`**/*.ts`) could name any file: keep it as a token
    // that overlaps everything, which `overlaps` treats as the whole repository.
    if (t === '' && cut >= 0) {
      out.add('**');
      continue;
    }
    if (t === '') continue;
    if (!directoryShaped && !t.includes('/') && !/\.[A-Za-z0-9]+$/.test(t)) continue;
    out.add(t);
  }
  // EVERY RUN OF PLAIN PATH CHARACTERS in the scope is a name as well (Codex rounds 6 and 7, SEC-01).
  // This needs no separators at all: a quote of any kind, a location suffix (`#L10`, `:10-20`), a
  // non-ASCII letter or any other character simply ends a run, so no spelling around a path can hide it.
  // Runs that are not path-shaped (no `/`, no extension, not written `./x` or `x/`) are ignored.
  for (const m of scope.split(String.fromCharCode(92)).join('/').matchAll(/[A-Za-z0-9._\-/]+/g)) {
    const run = m[0];
    const relative = /^(\.\/|\/)/.test(run);
    let p = run.replace(/^\.\//, '').replace(/^\/+/, '');
    const directoryMarked = /\/$/.test(p);
    p = p.replace(/\.+$/, '').replace(/\/+$/, '');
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
