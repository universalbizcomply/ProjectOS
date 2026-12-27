/**
 * KEPT SECTIONS (contract 4, issue #14).
 *
 * A sectioned independent review is several reviewer sessions. Until now a section that completed lived only in memory, so
 * anything that ended a later section threw every earlier one away, and a complete review of a large candidate became
 * unlikely for reasons that had nothing to do with the candidate.
 *
 * A section that completed VALIDLY is now kept: one small record, outside the checkout, bound to exactly what it reviewed.
 * A later review-only pass of the SAME candidate reads it back and does not ask for that section again.
 *
 * What this never does:
 *   - it keeps nothing of a section that was refused, denied, incomplete or unreadable (K1, K2);
 *   - it believes nothing whose bindings are not, each one, the ones of the review now being made (K3);
 *   - it never replaces a kept result that reads back whole: a kept rejection stays a rejection (K4);
 *   - it is never a review: only the complete record the loop writes at the end satisfies anything (K5);
 *   - it writes nothing inside the checkout, so the candidate is not changed by being reviewed (K7).
 */
import { createHash } from 'node:crypto';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { System } from '../system.js';
import type { ReviewFinding } from './outcome.js';
import type { ReviewSection, ReviewVerdict, SectionRecord } from './reviewRoles.js';

export const KEPT_SECTION_SCHEMA = '1';

/** Everything a kept section is bound to. Two reviews with one differing field share nothing. */
export interface SectionBinding {
  readonly schema: string;
  readonly sessionId: string;
  readonly phaseId: string;
  readonly baseHead: string;
  /** The candidate as a review names it, and everything the review was assigned to read (entries and text). */
  readonly candidateDigest: string;
  readonly assignedDigest: string;
  readonly briefSha256: string;
  readonly implementerWorkerId: string;
  readonly implementerKind: string;
  readonly reviewerWorkerId: string;
  readonly reviewerKind: string;
  readonly reviewsRequested: readonly string[];
  /** The whole ordered plan: every section's key, kind and paths. A section is kept as a part of THIS plan only. */
  readonly planSha256: string;
  readonly sectionKey: string;
  readonly sectionIndex: number;
  readonly sectionTotal: number;
  /**
   * The instruction the section was given, with its nonce taken out. It carries the brief's place, the subject, the
   * section's paths and sizes, the reviews asked for and every earlier finding, so any of those changing changes this.
   */
  readonly instructionSha256: string;
}

export interface KeptSection {
  readonly record: SectionRecord;
  readonly findings: readonly ReviewFinding[];
}

const sha = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

export function planSha256(sections: readonly ReviewSection[]): string {
  return sha(JSON.stringify(sections.map((s) => ({ key: s.key, kind: s.kind, paths: s.paths }))));
}

/** The binding as one line of text, its fields in a fixed order. */
export function bindingText(b: SectionBinding): string {
  return JSON.stringify([
    b.schema,
    b.sessionId,
    b.phaseId,
    b.baseHead,
    b.candidateDigest,
    b.assignedDigest,
    b.briefSha256,
    b.implementerWorkerId,
    b.implementerKind,
    b.reviewerWorkerId,
    b.reviewerKind,
    b.reviewsRequested,
    b.planSha256,
    b.sectionKey,
    b.sectionIndex,
    b.sectionTotal,
    b.instructionSha256,
  ]);
}

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/;

/** Where a section with this binding is kept, or null when its names do not make a safe file name. */
export function keptSectionPath(dir: string, b: SectionBinding): string | null {
  if (!SAFE_NAME.test(b.sessionId) || !SAFE_NAME.test(b.sectionKey)) return null;
  return `${dir}/${b.sessionId}/${b.sectionKey}.${sha(bindingText(b)).slice(0, 32)}.json`;
}

const VERDICTS: ReadonlySet<string> = new Set<ReviewVerdict>(['APPROVE', 'CONCERNS', 'REJECT']);
const SEVERITIES: ReadonlySet<string> = new Set(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

function body(binding: SectionBinding, kept: KeptSection, recordedAt: string): Record<string, unknown> {
  return { schemaVersion: KEPT_SECTION_SCHEMA, binding: bindingText(binding), record: kept.record, findings: kept.findings, recordedAt };
}

export type KeptRead =
  | { readonly kind: 'none' }
  /** A file is there and nothing could be read from it. It may be a kept rejection; the caller does not ask again. */
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'kept'; readonly section: KeptSection }
  /** Something is there and it is not a whole kept section of this binding: it earns nothing, and the section is asked for. */
  | { readonly kind: 'unusable'; readonly why: string };

/**
 * A kept section for exactly this binding and this section, or the reason there is none to use.
 *
 * Believed only when: the file is one JSON object; its own digest is the digest of everything else in it; its binding is,
 * character for character, the binding of the review now being made; its record is of this section, with its paths; and
 * its verdict, findings and finding ids hold together. The final record is still validated whole by the loop afterwards.
 */
export function readKeptSection(sys: System, dir: string, binding: SectionBinding, section: ReviewSection): KeptRead {
  const path = keptSectionPath(dir, binding);
  if (path === null) return { kind: 'none' };
  const text = sys.readText(path);
  // ABSENT IS NOT THE SAME AS UNREAD (critic finding C4-C02): a read that fails gives nothing, exactly as no file does.
  if (text === null) return sys.exists(path) ? { kind: 'unreadable' } : { kind: 'none' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { kind: 'unusable', why: 'it is not valid JSON' };
  }
  if (!isObject(parsed)) return { kind: 'unusable', why: 'it is not a record' };
  const { sha256: recorded, ...rest } = parsed;
  if (typeof recorded !== 'string' || recorded !== sha(JSON.stringify(rest))) return { kind: 'unusable', why: 'it is not the record its own digest names' };
  if (Object.keys(rest).sort().join(',') !== 'binding,findings,record,recordedAt,schemaVersion') return { kind: 'unusable', why: 'it does not have the fields of a kept section' };
  if (rest['schemaVersion'] !== KEPT_SECTION_SCHEMA || rest['binding'] !== bindingText(binding)) return { kind: 'unusable', why: 'it is bound to another review' };
  const record = rest['record'];
  const findings = rest['findings'];
  if (!isObject(record) || !Array.isArray(findings)) return { kind: 'unusable', why: 'it holds no section record' };
  if (record['key'] !== section.key || record['kind'] !== section.kind || JSON.stringify(record['paths']) !== JSON.stringify(section.paths)) {
    return { kind: 'unusable', why: 'its record is of another section' };
  }
  if (typeof record['nonce'] !== 'string' || !/^[0-9a-f]{32}$/.test(record['nonce'])) return { kind: 'unusable', why: 'its record names no dispatch' };
  if (typeof record['verdict'] !== 'string' || !VERDICTS.has(record['verdict'])) return { kind: 'unusable', why: 'its verdict is not one a review gives' };
  if (!isStrings(record['reviewsPerformed']) || !isStrings(record['findingIds']) || !Array.isArray(record['dispositions'])) return { kind: 'unusable', why: 'its record is not whole' };
  const wellFormed = findings.every(
    (f) => isObject(f) && typeof f['id'] === 'string' && typeof f['severity'] === 'string' && SEVERITIES.has(f['severity']) && typeof f['summary'] === 'string' && f['summary'].trim() !== '',
  );
  if (!wellFormed || JSON.stringify(findings.map((f) => (f as Record<string, unknown>)['id'])) !== JSON.stringify(record['findingIds'])) {
    return { kind: 'unusable', why: 'its findings are not the ones its record names' };
  }
  return { kind: 'kept', section: { record: record as unknown as SectionRecord, findings: findings as unknown as readonly ReviewFinding[] } };
}

/** Where the candidate digest and the section key sit in the binding text (`bindingText`, in that order). */
const BINDING_CANDIDATE_AT = 4;
const BINDING_SECTION_KEY_AT = 13;

/** The answer of `staleKeptAnswer`: none; an answer of this candidate and section under another binding; or a file that cannot be classified. */
export type StaleKept = { readonly kind: 'none' } | { readonly kind: 'stale' } | { readonly kind: 'unclassified'; readonly path: string };

/**
 * GC11-06: is there a kept answer of THIS candidate and THIS section under a different binding (an earlier build's instruction, or
 * another set of earlier findings)? Each kept file holds its binding text, so the candidate and the section are read from the file
 * itself, and no hash is needed.
 *
 * CARD 101 (C11D-06): FAIL CLOSED. A file of this section that is there and cannot be read, or cannot be classified (it does not parse,
 * its digest does not hold, or its binding cannot be read), may be a kept rejection, so it is reported as `unclassified` with its path
 * and the caller stops. A file that reads back whole and names ANOTHER candidate is not this candidate's answer and is passed over.
 */
export function staleKeptAnswer(sys: System, dir: string, binding: SectionBinding): StaleKept {
  const none: StaleKept = { kind: 'none' };
  if (!SAFE_NAME.test(binding.sessionId) || !SAFE_NAME.test(binding.sectionKey)) return none;
  const folder = `${dir}/${binding.sessionId}`;
  const current = keptSectionPath(dir, binding);
  for (const name of sys.listDir(folder)) {
    if (!name.startsWith(`${binding.sectionKey}.`) || !name.endsWith('.json')) continue;
    const path = `${folder}/${name}`;
    if (path === current) continue;
    const unclassified: StaleKept = { kind: 'unclassified', path };
    const text = sys.readText(path);
    if (text === null) {
      if (sys.exists(path)) return unclassified;
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return unclassified;
    }
    if (!isObject(parsed)) return unclassified;
    const { sha256: recorded, ...rest } = parsed;
    if (typeof recorded !== 'string' || recorded !== sha(JSON.stringify(rest))) return unclassified;
    if (typeof rest['binding'] !== 'string') return unclassified;
    let fields: unknown;
    try {
      fields = JSON.parse(rest['binding']);
    } catch {
      return unclassified;
    }
    if (!Array.isArray(fields)) return unclassified;
    if (fields[BINDING_CANDIDATE_AT] === binding.candidateDigest && fields[BINDING_SECTION_KEY_AT] === binding.sectionKey) return { kind: 'stale' };
  }
  return none;
}

export type KeepResult =
  | { readonly kind: 'kept' }
  /** A whole kept section of this binding was already there. It stands; the caller uses IT and not its own result (K4). */
  | { readonly kind: 'existing'; readonly section: KeptSection }
  | { readonly kind: 'not-kept'; readonly why: string };

/**
 * Keep a section that completed validly.
 *
 * NOTHING THAT IS THERE IS EVER REPLACED (K4; critic finding C4-C01). The record is created at its name by the file
 * system's own exclusive create: of two passes that finish the same section, one creates it and the other is told a
 * file is there. Whoever finds one there reads it: a whole kept section is handed back for the caller to use in place of
 * its own answer; anything else is left exactly as it is and this section is simply not kept. Nothing is moved over a
 * name and nothing is removed, so no order of events turns a kept rejection into an approval.
 */
export function keepSection(sys: System, dir: string, binding: SectionBinding, kept: KeptSection, recordedAt: string): KeepResult {
  const path = keptSectionPath(dir, binding);
  if (path === null) return { kind: 'not-kept', why: 'its names do not make a safe file name' };
  const rest = body(binding, kept, recordedAt);
  const text = `${JSON.stringify({ ...rest, sha256: sha(JSON.stringify(rest)) }, null, 1)}\n`;
  let created = false;
  try {
    created = sys.createExclusive(path, text);
  } catch {
    created = false;
  }
  const there = readKeptSection(sys, dir, binding, { key: kept.record.key, kind: kept.record.kind, paths: kept.record.paths });
  if (created) return there.kind === 'kept' ? { kind: 'kept' } : { kind: 'not-kept', why: 'it did not read back whole after it was written' };
  if (there.kind === 'kept') return { kind: 'existing', section: there.section };
  return { kind: 'not-kept', why: there.kind === 'none' ? 'the record could not be created' : 'a file that is not a whole kept section is at its name, and is left as it is' };
}

/**
 * Is this folder an absolute path that is neither the checkout nor inside it (K7; critic finding G-01)?
 *
 * WORKED OUT BY THE PLATFORM'S OWN PATH RULES, NOT BY HAND (delta verification): the folder and the checkout are both
 * resolved, so repeated separators, either kind of separator, `.` and `..`, a trailing separator and, on Windows, letter
 * case are all read as the file system reads them, and the folder is outside only if the way from the checkout to it
 * leads out. A path that names a host is refused. What this does not see is a link or junction on the way; the folder
 * is ProjectOS's own installation state, which the owner places.
 */
export function outsideCheckout(root: string, dir: string): boolean {
  if (root.trim() === '' || dir.trim() === '' || !isAbsolute(dir)) return false;
  if (/^[\\/]{2}/.test(dir)) return false;
  // Rule 7 decision (both seats): a namespaced or UNC ROOT is another NAME of a place, and names are all this compares.
  if (/^[\\/]{2}/.test(root)) return false;
  const from = resolve(root);
  const to = resolve(dir);
  const way = relative(from, to);
  if (way === '') return false;
  return way === '..' || way.startsWith(`..${sep}`) || isAbsolute(way);
}

/** The one file that says a pass is at work on this session's kept sections. */
export function passLockPath(dir: string, sessionId: string): string | null {
  return SAFE_NAME.test(sessionId) ? `${dir}/${sessionId}/pass.lock` : null;
}

/**
 * ONE PASS AT A TIME ON A SESSION'S KEPT SECTIONS (delta verification, the root of C4-C01). Two passes at once could each
 * finish the same section, and however the record is written there is a moment in which one of them sees a file that is
 * not yet whole. So there are never two: the pass creates this file exclusively before it reads or keeps anything and
 * removes it when it ends, and a pass that finds it there does not run. A pass that died leaves it behind; that is said,
 * with its place, and the owner removes it. It is never taken over by guessing that the other pass is gone.
 */
export function takePassLock(sys: System, dir: string, sessionId: string, at: string): boolean {
  const path = passLockPath(dir, sessionId);
  if (path === null) return false;
  try {
    return sys.createExclusive(path, `${JSON.stringify({ takenAt: at })}\n`);
  } catch {
    return false;
  }
}

export function releasePassLock(sys: System, dir: string, sessionId: string): void {
  const path = passLockPath(dir, sessionId);
  if (path === null) return;
  try {
    sys.removeFile(path);
  } catch {
    // Left behind, it stops the next pass and says where it is. Nothing is credited either way.
  }
}

/** How large the local record of refused commands may grow before nothing more is added to it. */
export const REFUSED_LOG_MAX_BYTES = 64 * 1024;

/**
 * One line, for a person, about a reviewer session that reached for something it was denied: which rules fired (a closed
 * list) and the first few refused commands as the adapter screened them. Local, outside the checkout, bounded; it is
 * never read back by the loop, never shown to a model and never part of gate evidence (K8).
 */
export function noteRefusedCommands(sys: System, dir: string, sessionId: string, note: { readonly at: string; readonly nonce: string; readonly denied: readonly string[]; readonly commands: readonly string[] }): void {
  if (!SAFE_NAME.test(sessionId) || sys.appendText === undefined) return;
  const path = `${dir}/${sessionId}/refused-commands.jsonl`;
  try {
    const have = sys.readText(path);
    const line = `${JSON.stringify(note)}\n`;
    // The line about to be added counts too (critic follow-up C4-F03): the record never grows past its bound.
    if (Buffer.byteLength(have ?? '', 'utf8') + Buffer.byteLength(line, 'utf8') > REFUSED_LOG_MAX_BYTES) return;
    if (have === null) sys.writeText(path, '');
    sys.appendText(path, line);
  } catch {
    // A note that cannot be written is not written. Nothing depends on it.
  }
}
