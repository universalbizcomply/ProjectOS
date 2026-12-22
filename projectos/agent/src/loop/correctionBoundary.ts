/**
 * What a bounded correction worker may touch — derived by ProjectOS, requested as data, checked entry by entry.
 *
 * THE PROBLEM THIS SOLVES, OBSERVED FOR REAL. On 2026-08-18 the live loop ran three correction
 * attempts against an unresolved HIGH. Each time the reviewer asked for a source fix; each time the
 * worker answered "BLOCKED: write permission denied", because its tool grants permit writing only
 * its own findings and effects records. A correction cycle that cannot correct is not a correction cycle.
 *
 * WHY THE AUTHORITY IS STRUCTURED, NOT PROSE (owner Card 23). Eleven review rounds found a spelling that a
 * prose extractor missed, each time widening a correction or hiding an exclusion. Authority is therefore
 * taken only from data the runtime can check exactly:
 *
 *   approved phase writePaths                     the grant the owner approved (`writePathGrants`)
 *     minus every entry overlapping              ProjectOS machinery (CORRECTION_PROTECTED_PATHS)
 *     minus every entry overlapping              the phase's own correctionExcludedPaths, if the owner approved a list
 *   = the CORRECTION MAXIMUM
 *
 *   gatekeeper decision.correctionPaths           an array of exact file paths, judged ONE ENTRY AT A TIME
 *     any entry that is malformed, excluded or outside the maximum refuses the WHOLE amendment
 *
 * Free text confers no authority and determines no exclusion. Nothing in an instruction, a scope or a
 * phase description is read to decide what may be written.
 *
 * COMMIT AND PUSH ARE ABSENT, NOT DISCOURAGED. The grants this produces are `Edit(...)`/`Write(...)`
 * over specific paths. No `Bash(...)` grant is ever emitted, and `toolGrantProblems` in `workers.ts`
 * refuses a write-capable grant outside the permitted set.
 *
 * Created in PROJECTOS-AUTONOMOUS-GATEKEEPER-LOOP1A. Rebuilt on the structured design in owner Card 23.
 */
import { posix } from 'node:path';
import type { LedgerEntry } from '@projectos/core';

/**
 * ProjectOS's own machinery: nothing a correction worker may ever write, whatever a phase approves.
 *
 * FAIL-CLOSED BY AREA, NOT BY FILE (structured review round 1, SEC-02). An earlier list named the loop,
 * the commands and three plan modules, and missed `governedContext.ts`, which loads the plan and
 * authorises phases. Every module of the ProjectOS product can sit on the path that bounds a worker
 * (plan loading, closure gates, the model broker, the Host, credentials, validators), so the whole
 * product tree is protected, together with the files that configure, build, check or instruct it:
 *   - `projectos/**`            the ProjectOS product: agent, core, Host, validators, security, schemas, speed, ...
 *   - `.projectops/**`          plan memory, configuration, trust roots and run records
 *   - `.github/**`              CI workflows that run every check on a change
 *   - `.claude/**`, `.cursorrules`  agent instructions and permission settings read by workers
 *   - `tools/**`                repository tooling
 *   - `package.json`, `rust-toolchain.toml`, `.gitignore`, `.gitattributes`   build and repository configuration
 *   - `docs/projectos-finish-phases.json`  the activated plan: a plan source, changed only by the owner
 *
 * On ProjectOS's own repository this leaves gatekeeper-directed correction only ordinary documentation.
 * That is deliberate: the machinery is repaired by the implementer (retries keep its approved grant),
 * never by a correction the gatekeeper ordered. A client repository has none of these paths.
 *
 * This is the one list. The governed lists in `workers.ts` guard the implementer's grant and are not
 * read here, so there is no second copy to drift.
 */
export const CORRECTION_PROTECTED_PATHS: readonly string[] = [
  'projectos/**',
  '.projectops/**',
  '.github/**',
  '.claude/**',
  '.cursorrules',
  'tools/**',
  'package.json',
  'rust-toolchain.toml',
  '.gitignore',
  '.gitattributes',
  'docs/projectos-finish-phases.json',
];

/**
 * THE ONE GRAMMAR FOR A STORED EXCLUSION ENTRY (structured review round 1, SEC-01). Forward slashes only,
 * plain path characters, an optional trailing `/**` for a directory, and already canonical: no `.` or
 * `..` segment, no leading `./` or `/`, no empty segment, no trailing `/`. A backslash is NOT
 * converted: an entry that would need converting is malformed. The plan check (`planApproval.ts`), the
 * plan schema and `correctionMaximumOf` all use this, so an entry the matcher cannot read is refused at
 * approval and, failing that, makes the whole list malformed at run time (an empty maximum), never a
 * silently ineffective exclusion.
 */
export function isCanonicalExclusionPath(entry: unknown): boolean {
  if (typeof entry !== 'string') return false;
  const base = entry.endsWith('/**') ? entry.slice(0, -3) : entry;
  if (!/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(base)) return false;
  if (base.split('/').some((seg) => seg === '.' || seg === '..')) return false;
  // A SEGMENT ENDING IN A DOT is the same name as without it on Windows (`src/private.` is `src/private`), so an
  // exclusion spelled that way could miss the file it means (structured review round 5, SEC-01).
  if (base.split('/').some((seg) => seg.endsWith('.'))) return false;
  return posix.normalize(base) === base;
}

/** A correction the runtime has authorised, ready to become worker tool grants. */
export interface AuthorisedCorrection {
  /** The exact spellings granted, root files anchored (`./name`) as `writePathGrants` anchors them. */
  readonly paths: readonly string[];
  readonly grants: readonly string[];
  readonly attemptsRemaining: number;
}

export interface CorrectionRequest {
  /**
   * The decision's `correctionPaths`, exactly as the decision carries it. `undefined` means the decision has
   * no such list. Every entry is judged on its own, as given: never trimmed, never converted.
   */
  readonly requestedPaths: readonly unknown[] | undefined;
  readonly projectId: string;
  readonly phaseId: string;
  readonly subjectCommit: string;
  /** The decision that asked for this correction. */
  readonly decisionId: string;
}

export interface CorrectionContext {
  /** The correction maximum for this phase, from `correctionMaximumOf`. */
  readonly maximumPaths: readonly string[];
  /** Approved entries withheld from correction, reported when a request names one. */
  readonly withheldPaths: readonly string[];
  /** Every path the correction may never touch: CORRECTION_PROTECTED_PATHS and the phase's own list. */
  readonly excludedPaths: readonly string[];
  /**
   * The worker's own path rules for one concrete path (`writePathGrants` in `workers.ts`), or null when the
   * path passes. Supplied by the runner, which holds the checkout and the governed list. Absent only in unit
   * tests of the boundary itself; the runner always supplies it.
   */
  readonly pathProblem?: (path: string) => string | null;
  readonly projectId: string;
  readonly phaseId: string;
  readonly subjectCommit: string;
  /** Decisions already spent. A correction may not run twice on one decision. */
  readonly consumedDecisionIds: readonly string[];
  /**
   * What remains of the GATEKEEPER-DIRECTED correction budget (MAX_CORRECTION_ATTEMPTS decisions). It is separate from
   * the ordinary retry budget by design, unchanged from main: the gatekeeper is consulted for CORRECTION_EXHAUSTED
   * precisely because the ordinary retries are spent, so a shared budget would leave no amendment ever possible.
   * Each amendment is also bound to its decision and refused on replay.
   */
  readonly attemptsRemaining: number;
}

export type CorrectionVerdict =
  | { readonly ok: true; readonly correction: AuthorisedCorrection }
  | { readonly ok: false; readonly reasons: readonly string[] };

/**
 * Case-exact, separators as written. The one normalisation authority uses: `posix.normalize`, the
 * leading `./` and trailing slashes, applied to governed entries (the maximum) and to requests that have
 * already passed `canonicalProblem`. A request is never normalised into an approved path.
 */
function normExact(p: string): string {
  if (p === '') return '';
  const n = posix.normalize(p).replace(/^\.\//, '').replace(/\/+$/, '');
  return n === '.' ? '' : n;
}

/** Case-folded, FOR THE EXCLUSION TEST ONLY, where matching more is the safe direction. */
function norm(p: string): string {
  return normExact(p).toLowerCase();
}

/**
 * The spelling a correction grant is issued under. A file at the repository root is ANCHORED (`./name`),
 * exactly as `writePathGrants` does in `workers.ts`, so the rule cannot match the same name deeper down.
 */
function grantSpelling(canonical: string): string {
  return canonical.includes('/') ? canonical : `./${canonical}`;
}

/**
 * Is `candidate` inside `boundary`? Authority, so STRICT and CASE-EXACT.
 *
 * ONLY A DIRECTORY ENTRY REACHES BENEATH ITSELF. A directory entry is `dir/**`, the form `writePathGrants`
 * emits for an approved directory: it contains every path strictly under the directory, and not the
 * directory itself. Any other entry is a FILE and matches exactly that path (COR-01). Segment-wise, so
 * `projectos/agent-secrets` is never inside `projectos/agent/**`.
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
 * Could these two entries name a common path? REPOSITORY-ROOTED and SEGMENT-AWARE, case-folded, and
 * FAIL-CLOSED: used for the exclusion only, where matching more withholds more.
 *
 * Each side is reduced to its base (a trailing `/**` removed). They overlap when one base is the other or
 * lies beneath it, in EITHER direction: an approved `src/**` contains a protected `src/loop/x.ts`, and a
 * protected `src/loop/**` contains an approved `src/loop`. An empty base names everything. This is NOT an
 * authority test; `within` is.
 */
export function overlaps(a: string, b: string): boolean {
  const x = norm(a).replace(/\/\*\*$/, '');
  const y = norm(b).replace(/\/\*\*$/, '');
  if (everything(x) || everything(y)) return true;
  return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`);
}

/**
 * Why one entry of a correction request is not a canonical repository-relative path, or `null` when it is.
 *
 * CANONICAL ONLY, AS WRITTEN. Forward slashes; no leading `./`, `/` or `~`; no trailing `/`; no `.` or `..`
 * segment, no empty segment; and `posix.normalize` leaves it unchanged. The allow-list then excludes every
 * character that could change what a permission rule matches (backslash, space, wildcard, quote, bracket,
 * parenthesis, `#`, `:`). Nothing is trimmed, converted or repaired.
 */
export function canonicalProblem(v: unknown): string | null {
  if (typeof v !== 'string') return `is not a string (it is ${typeof v})`;
  if (v === '') return 'is empty';
  if (!/^[A-Za-z0-9._\-/]+$/.test(v)) {
    return 'contains a character outside A-Z, a-z, 0-9, ".", "_", "-" and "/" (no backslash, space, wildcard, quote or other punctuation)';
  }
  if (v.startsWith('/')) return 'is absolute; a path must be repository-relative';
  if (v.endsWith('/')) return 'ends with "/", so it names a directory; a correction names exact files';
  const segments = v.split('/');
  if (segments.includes('..')) return 'contains a ".." segment';
  if (segments.includes('.')) return 'contains a "." segment, such as a leading "./"; write the path without it';
  if (segments.includes('')) return 'contains an empty segment ("//")';
  if (segments.some((seg) => seg.endsWith('.'))) return 'has a segment ending in ".", which Windows treats as the same name without it';
  if (posix.normalize(v) !== v) return 'is not in canonical form';
  return null;
}

/**
 * The correction maximum for a phase, and what it withholds. PURE, and the only place the maximum is built.
 *
 * - `legacy`: the phase declares NO `correctionExcludedPaths`. It runs normally, but nothing is correctable by
 *   an amendment: the owner has not approved an exclusion list for it, so the maximum is EMPTY.
 * - `declared`: the phase declares a list (even `[]`). The maximum is the approved entries minus every entry
 *   overlapping the protected list or the phase's list. The removed entries are returned as `withheld`.
 * - `malformed`: the declared list is not a list of non-empty strings. Read as declared nothing, so the
 *   maximum is empty. The run is not refused for it.
 */
export interface CorrectionMaximum {
  readonly state: 'legacy' | 'declared' | 'malformed';
  readonly maximum: readonly string[];
  readonly withheld: readonly string[];
  readonly excluded: readonly string[];
}

export function correctionMaximumOf(approved: readonly string[], phaseExcluded: unknown): CorrectionMaximum {
  if (phaseExcluded === undefined) {
    return { state: 'legacy', maximum: [], withheld: [...approved], excluded: [...CORRECTION_PROTECTED_PATHS] };
  }
  if (!Array.isArray(phaseExcluded) || !phaseExcluded.every((x) => isCanonicalExclusionPath(x))) {
    return { state: 'malformed', maximum: [], withheld: [...approved], excluded: [...CORRECTION_PROTECTED_PATHS] };
  }
  const excluded = [...CORRECTION_PROTECTED_PATHS, ...(phaseExcluded as string[])];
  const withheld = approved.filter((a) => excluded.some((e) => overlaps(a, e)));
  return {
    state: 'declared',
    maximum: approved.filter((a) => !withheld.includes(a)),
    withheld,
    excluded,
  };
}

/** Correction attempts left, given the bound and what has been spent. */
export function attemptsRemaining(maxAttempts: number, spent: number): number {
  return Math.max(0, maxAttempts - spent);
}

/**
 * Authorise a correction, or refuse it. EVERY ENTRY IS JUDGED, AND ONE BAD ENTRY REFUSES THE WHOLE LIST.
 *
 * Each refusal names its kind and, for an entry, its index and the value JSON-quoted, so the owner sees the
 * exact spelling that was refused. Kinds: missing, invalid syntax, excluded, outside maximum, binding,
 * replay, budget.
 *
 * EVERY REFUSAL HAPPENS BEFORE THE WORKER STARTS. Once a worker is running with a grant, the grant is the
 * boundary; the only place to be strict is here.
 */
export function authoriseCorrection(request: CorrectionRequest, context: CorrectionContext): CorrectionVerdict {
  const reasons: string[] = [];

  // BINDING. The correction is about this project, phase, subject and decision, and no other.
  if (request.projectId !== context.projectId) {
    reasons.push(`[binding] the correction is for project '${request.projectId}', not '${context.projectId}'`);
  }
  if (request.phaseId !== context.phaseId) {
    reasons.push(`[binding] the correction is for phase '${request.phaseId}', not '${context.phaseId}'`);
  }
  // AN UNBOUND CORRECTION IS NOT A BOUND ONE. '' on both sides would compare EQUAL, so the subject binding
  // would pass by being absent (SEC-EMPTY-SUBJECT-COMMIT). The same for the decision id.
  if (request.subjectCommit.trim() === '' || context.subjectCommit.trim() === '') {
    reasons.push('[binding] the correction names no subject commit, so it is bound to nothing and cannot be authorised');
  }
  if (request.decisionId.trim() === '') {
    reasons.push('[binding] the correction names no decision, so nothing authorised it');
  }
  if (request.subjectCommit !== context.subjectCommit) {
    reasons.push(
      `[binding] the correction was authorised against ${request.subjectCommit.slice(0, 7)}, but this run's subject ` +
        `is ${context.subjectCommit.slice(0, 7)}; a correction for other bytes is stale`,
    );
  }
  // REPLAY. A decision drives at most one correction.
  if (context.consumedDecisionIds.includes(request.decisionId)) {
    reasons.push(`[replay] decision ${request.decisionId} has already driven a correction and cannot drive another`);
  }
  // BUDGET. The gatekeeper-directed correction budget (see `attemptsRemaining`). Nothing here can add to it.
  if (context.attemptsRemaining <= 0) {
    reasons.push('[budget] the correction allowance for this objective is exhausted; the loop stops rather than retrying');
  }

  // MISSING. No list, or an empty one, authorises nothing.
  const list = request.requestedPaths;
  if (list === undefined) {
    reasons.push('[missing] the decision has no correctionPaths list, so it names no file and nothing is authorised');
    return { ok: false, reasons };
  }
  if (!Array.isArray(list)) {
    reasons.push(`[invalid syntax] correctionPaths is not a list (it is ${typeof list}), so nothing is authorised`);
    return { ok: false, reasons };
  }
  if (list.length === 0) {
    reasons.push('[missing] correctionPaths is empty, so the decision names no file and nothing is authorised');
    return { ok: false, reasons };
  }

  // THE ENTRY RULE. Each raw entry is judged on its own, in order, and reported by index.
  const approved: string[] = [];
  for (const [i, raw] of list.entries()) {
    const at = `correctionPaths[${i}] ${JSON.stringify(raw) ?? String(raw)}`;
    const syntax = canonicalProblem(raw);
    if (syntax !== null) {
      reasons.push(`${at} is [invalid syntax]: ${syntax}`);
      continue;
    }
    const path = raw as string;
    // EXCLUSIONS FIRST: a path that overlaps protected machinery or the phase's own list is never correctable.
    const excludedBy = context.excludedPaths.find((e) => overlaps(path, e));
    if (excludedBy !== undefined) {
      reasons.push(`${at} is [excluded]: it overlaps '${excludedBy}', which ProjectOS protects or this phase excludes from correction`);
      continue;
    }
    // THEN THE MAXIMUM. A file approved on its own stays correctable even when a broader approved directory that
    // also holds it was withheld (structured review round 2, COR-01). The withheld entry only explains a refusal
    // of a path that no maximum entry covers.
    if (!context.maximumPaths.some((max) => within(path, max))) {
      const withheldBy = context.withheldPaths.find((w) => within(path, w));
      if (withheldBy !== undefined) {
        reasons.push(`${at} is [excluded]: it lies inside '${withheldBy}', which is approved but withheld from correction`);
        continue;
      }
      reasons.push(
        `${at} is [outside maximum]: it is not inside this phase's correction maximum ` +
          `(${context.maximumPaths.join(', ') || 'none'}); the decision may narrow the maximum and never widen it`,
      );
      continue;
    }
    // THE WORKER'S PATH RULES. Within the maximum is necessary, not sufficient: the path must also pass the rules
    // the implementer's own grant applies (agent instruction files, git control files, links, case).
    const ruleProblem = context.pathProblem?.(path) ?? null;
    if (ruleProblem !== null) {
      reasons.push(`${at} is [worker rule]: ${ruleProblem}`);
      continue;
    }
    // Granted under the spelling that was checked, anchored when it is a root file.
    if (!approved.includes(grantSpelling(path))) approved.push(grantSpelling(path));
  }

  // THE LIST IS ONE SET OF FILES (structured review round 4, COR-02). Two entries where one is a path segment
  // prefix of the other (`src/new` and `src/new/file.ts`) cannot both be files, so the whole amendment is refused.
  const named = list.filter((raw): raw is string => canonicalProblem(raw) === null);
  for (const [i, a] of named.entries()) {
    // Compared ignoring case: on a case-insensitive checkout `src/New` and `src/new/file.ts` collide too (round 5, COR-01).
    const beneath = named.find((b, j) => j !== i && b.toLowerCase().startsWith(`${a.toLowerCase()}/`));
    if (beneath !== undefined) {
      reasons.push(`correctionPaths names '${a}' and '${beneath}', which cannot both be files: [conflicting]`);
    }
    const sameName = named.find((b, j) => j > i && b !== a && b.toLowerCase() === a.toLowerCase());
    if (sameName !== undefined) {
      reasons.push(`correctionPaths names '${a}' and '${sameName}', which differ only in case: [conflicting]`);
    }
  }

  // ONE SPELLING PER DIRECTORY (round 8, COR-01). `src/New/a.ts` and `src/new/b.ts` name one directory two ways,
  // which cannot both exist on a case-insensitive checkout.
  const directorySpelling = new Map<string, string>();
  for (const entry of named) {
    const segments = entry.split('/');
    for (let k = 1; k < segments.length; k += 1) {
      const exact = segments.slice(0, k).join('/');
      const prior = directorySpelling.get(exact.toLowerCase());
      if (prior === undefined) {
        directorySpelling.set(exact.toLowerCase(), exact);
      } else if (prior !== exact) {
        reasons.push(`correctionPaths spells one directory as '${prior}' and as '${exact}': [conflicting]`);
        break;
      }
    }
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
 * The paths a free-text instruction appears to name. INFORMATIONAL ONLY.
 *
 * Nothing that grants or excludes depends on this. Authority comes from the decision's `correctionPaths`
 * (`authoriseCorrection`) and exclusion from the approved lists (`correctionMaximumOf`). It survives only
 * where a path list is shown as evidence, the workforce's `scopePaths`, and it is not used to authorise.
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
    const unified = raw.split(String.fromCharCode(92)).join('/');
    if (/(^|\/)\.\.(\/|$)/.test(unified) || /^\/\S/.test(unified) || /^~/.test(unified) || /^[A-Za-z]:/.test(unified)) out.add(raw);
    let t = trimEnd(raw);
    t = trimEnd(t.replace(/:\d+(?::\d+)?$/, '')).replace(/^\(+/, '').replace(/^\.\//, '');
    if (t !== '' && /\.(ts|tsx|js|cjs|mjs|json|md)$/.test(t)) out.add(t);
  }
  return [...out];
}

/** The authority-free suffix of the `CorrectionLedgerEntry` import, kept referenced for future spend binding. */
export type CorrectionLedgerEntry = LedgerEntry;
