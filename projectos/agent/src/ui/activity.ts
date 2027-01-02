/**
 * "Activity" on the owner's page (UI-6b, first slice): what the records in THIS checkout's files say, as the files are on
 * disk. READ-ONLY. Two folders are read through the page's narrowed System and the shared Budget, and nothing is written:
 *   * the gatekeeper decision records, `.projectops/gatekeeper-decisions/<id>.json`;
 *   * the governed run start records, `.projectops/execution/<session>.invocation.json` (other names there are other kinds,
 *     ignored silently, and are not failures).
 * The owner's notes are NOT read here: the gather passes in the notes outcome it already read (as costs takes the usage
 * section), so the notes folder is read once.
 *
 * WHAT IS SHOWN. One list, newest first, at most ACTIVITY_ROWS rows. Each row is a UTC time and one fixed sentence. Under
 * it: per source, how many files were read (or why the source was not read), and how many records were left out and why;
 * then a line when rows were left out by the limit.
 *
 * WHAT IS CHECKED IN A RECORD, AND NOTHING ELSE. A decision record must have schemaVersion equal to the core's decision schema
 * version, recordKind equal to 'gatekeeper-decision-evidence', and string values for decisionId, projectId, phaseId, decision,
 * reason, decidedBy and decidedAt; its projectId must be this page's project, and decidedAt must be a readable UTC time. A run
 * start record must have schemaVersion '1.0.0' and string values for invocationId, createdAt, projectId, phaseId, sessionId,
 * workerId and workerKind; its projectId must be this page's project, and createdAt must be a readable UTC time. A note's time
 * is the only part of a note read here (the gather checks the rest). No other field of a record is checked, and the record
 * is not checked against the full shape its writer gives it.
 *
 * WHAT IS SHOWN FROM A RECORD. Only the decision value, the phase id and the time of a decision; the phase id and the worker id
 * and the time of a run start; the time of a note. An identifier is shown only when it matches ID_SHAPE, otherwise fixed words
 * stand in. The record ids are used only to order rows that have the same time.
 *
 * WHAT IS NEVER SHOWN. No free text from a record: not a decision's reason, not a brief, not a note's words, not decidedBy,
 * and no file name or path. A record that fails a check above is not listed and is counted. A source that was not read IN FULL
 * contributes no rows at all, and says why. A source whose reading throws contributes no rows, and says so with a fixed
 * reason; the exception's text is never shown. Nothing here says how a run ended, or that any work was done.
 *
 * THE RECORD KINDS ARE READ HERE, NOT BY THE WRITERS. Importing a module that writes would break uiStatic.test.ts, so the run
 * start schema version and the decision record kind are mirrored here, and a test keeps each in step with its writer. The
 * decision verdicts and the decision schema version come from @projectos/core.
 */
import { join } from 'node:path';
import { GATEKEEPER_DECISION_SCHEMA_VERSION, GATEKEEPER_VERDICTS, inbox as core } from '@projectos/core';
import type { NoteRecord } from '../notes/noteStore.js';
import { NOTES_SHOWN } from '../notes/noteStore.js';
import { Budget, MAX_LISTING, MAX_READ_BYTES, type NarrowedSystem, OVER_LISTING_MESSAGE } from './narrow.js';
import { shown } from './text.js';
import { utcStamp } from './usage.js';

/** The rows the list shows, at most. */
export const ACTIVITY_ROWS = 30;
/** Run start records past this are not read: the source is not read in full. */
export const RUN_START_LIMIT = 400;

const DECISIONS_DIR = ['.projectops', 'gatekeeper-decisions'] as const;
const EXECUTION_DIR = ['.projectops', 'execution'] as const;
const DECISION_SUFFIX = '.json';
const RUN_START_SUFFIX = '.invocation.json';
/** Mirrors INVOCATION_SCHEMA_VERSION in loop/invocation.ts (a test keeps the two in step). */
const RUN_START_SCHEMA = '1.0.0';
/** The kind the decision writer (loop/gatekeeperConfig.ts, recordGatekeeperDecisionEvidence) always writes. A test keeps them in step. */
const DECISION_RECORD_KIND = 'gatekeeper-decision-evidence';
const ID_SHAPE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const ALLOWANCE = 'not read in full: ';

/** The source labels: each failure and count line names its source with one of these, and nothing else. */
export const DECISION_LABEL = 'Gatekeeper decision files';
export const RUN_LABEL = 'Run start files';
export const NOTES_LABEL = 'Owner notes';

/** The fixed sentences. Each is the whole of its reason; none carries file text. */
export const ACTIVITY_INTRO =
  'These are the records in the files of this checkout, as they are on disk. A run start record does not say how the run ended. A decision record does not say the work was done.';
export const NO_DECISIONS = 'No gatekeeper decision is recorded in this checkout.';
export const NO_RUNS = 'No governed run start is recorded in this checkout.';
export const NO_IDENTITY = 'this page could not identify its checkout';
export const NO_IDENTITY_LINE = `Not read: ${NO_IDENTITY}.`;
export const NOT_A_FOLDER = 'its folder could not be confirmed as a plain folder (it may be a link, a junction or not a folder), so it is not read';
export const NOT_LISTED = 'its folder could not be listed, so it is not read';
export const OVER_LIMIT = `its folder holds more than ${MAX_LISTING} entries, so it is not read`;
export const RUNS_OVER_LIMIT = `more than ${RUN_START_LIMIT} names in the execution folder end in .invocation.json, so none is read`;
export const FILE_NOT_READ = 'a record file is not confirmed as a plain file with one name, is larger than this page reads, or could not be read, so this source shows no rows';
/** A source whose reading threw: the exception's text is never printed, only this. */
export const FILES_FAILED = 'its files could not be read, so this source shows no rows';
/** The notes failure, whatever the gather said: the gather's reason can carry a file name from disk, so it is never printed. */
export const NOTES_FAILED = 'it could not be read; the reason is under "Your notes"';
export const NOTES_NOT_KEPT = `more notes are recorded than the ${NOTES_SHOWN} the page keeps, so none is listed`;
export const NOTES_COUNT_MISMATCH = 'the number of notes held does not match the recorded count, so none is listed';
export const UNKNOWN_VALUE = 'a value this page does not know';
export const UNKNOWN_ID = 'an id this page cannot show';
export const OWNER_NOTE = 'Owner note recorded.';
export const NOTHING_LISTED = 'No row is listed from the records read.';
export const INCOMPLETE = 'The list is not complete: a source was not read in full, and that source shows no rows.';

/** One row: the time it is about, the source, the record's own id (used only to order ties), and the fixed sentence. */
export interface ActivityRow {
  readonly ms: number;
  readonly source: 'decision' | 'note' | 'run';
  readonly id: string;
  readonly sentence: string;
}

/** The section: the rows shown (at most ACTIVITY_ROWS), the lines under them, and whether a source was not read in full. */
export interface ActivitySection {
  readonly rows: readonly ActivityRow[];
  readonly lines: readonly string[];
  readonly incomplete: boolean;
}

/** The owner's notes as the gather read them: the newest, or the one reason they could not be read in full. */
export type ActivityNotes = { readonly ok: true; readonly newest: readonly NoteRecord[]; readonly total: number } | { readonly ok: false; readonly reason: string };

export interface ActivityInput {
  /** The page's own checkout, through its narrowed System. */
  readonly nar: NarrowedSystem;
  readonly root: string;
  /** The project this page was started in: a record of another project is not listed. */
  readonly projectId: string;
  readonly budget: Budget;
  readonly notes: ActivityNotes;
}

/** The line for a source that was not read: "<source>: not read: <reason>." or, for the allowance, "... not read in full: ...". */
export const sourceLine = (label: string, reason: string): string =>
  reason.startsWith(ALLOWANCE) ? `${label}: not read in full: ${reason.slice(ALLOWANCE.length)}.` : `${label}: not read: ${reason}.`;

const idOf = (id: string): string => (ID_SHAPE.test(id) ? id : UNKNOWN_ID);
export const decisionSentence = (decision: string, phaseId: string): string =>
  `A gatekeeper decision record says ${(GATEKEEPER_VERDICTS as readonly string[]).includes(decision) ? decision : UNKNOWN_VALUE} for phase ${idOf(phaseId)}.`;
export const runSentence = (phaseId: string, workerId: string): string => `A run start record names phase ${idOf(phaseId)} and worker ${idOf(workerId)}.`;

type Source = ActivityRow['source'];
const ORDER: Readonly<Record<Source, number>> = { decision: 0, note: 1, run: 2 };

/** A record as judged: listed, or counted in the one way it is left out. */
type Judged = { readonly kind: 'row'; readonly row: ActivityRow } | { readonly kind: 'malformed' | 'other' | 'untimed' };
interface Tally {
  malformed: number;
  other: number;
  untimed: number;
}
/** One source's part of the section: its rows (listed only when read in full), its lines, and whether it is incomplete. */
interface SourceRead {
  readonly rows: readonly ActivityRow[];
  readonly lines: readonly string[];
  readonly incomplete: boolean;
}

const unread = (reason: string): { readonly kind: 'unread'; readonly reason: string } => ({ kind: 'unread', reason });
const full = (why: string): { readonly kind: 'unread'; readonly reason: string } => unread(`${ALLOWANCE}${why}`);
const notRead = (label: string, reason: string): SourceRead => ({ rows: [], lines: [sourceLine(label, reason)], incomplete: true });
const MALFORMED: Judged = { kind: 'malformed' };
const OTHER: Judged = { kind: 'other' };
const UNTIMED: Judged = { kind: 'untimed' };

/** The allowance's reason, checked now (the clock first, as every reader does), or null when the gather may go on. */
function spentReason(budget: Budget): string | null {
  budget.checkTime();
  return budget.spentReason();
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const hasStrings = (o: Record<string, unknown>, keys: readonly string[]): boolean => keys.every((k) => typeof o[k] === 'string');
/** A readable UTC time as milliseconds, or null. The strict helper of the core: the instant must exist and be written exactly. */
function timeOf(at: unknown): number | null {
  return typeof at === 'string' ? core.utcInstantMs(at) : null;
}
function parseObject(raw: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(raw);
    return isObject(v) ? v : null;
  } catch {
    return null;
  }
}

/** The string fields a decision record must carry (checked for type only; only decision and phaseId are shown). */
const DECISION_FIELDS = ['decisionId', 'projectId', 'phaseId', 'decision', 'reason', 'decidedBy', 'decidedAt'] as const;
/** The string fields a run start record must carry (checked for type only; only phaseId and workerId are shown). */
const RUN_FIELDS = ['invocationId', 'createdAt', 'projectId', 'phaseId', 'sessionId', 'workerId', 'workerKind'] as const;

/** One gatekeeper decision record: the schema version, the kind, the string fields, then the project, then the time. */
function judgeDecision(raw: string, projectId: string): Judged {
  const o = parseObject(raw);
  if (o === null || o['schemaVersion'] !== GATEKEEPER_DECISION_SCHEMA_VERSION || o['recordKind'] !== DECISION_RECORD_KIND || !hasStrings(o, DECISION_FIELDS)) return MALFORMED;
  if (o['projectId'] !== projectId) return OTHER;
  const ms = timeOf(o['decidedAt']);
  if (ms === null) return UNTIMED;
  const phaseId = String(o['phaseId']);
  const decision = String(o['decision']);
  return { kind: 'row', row: { ms, source: 'decision', id: String(o['decisionId']), sentence: decisionSentence(decision, phaseId) } };
}

/** One governed run start record: the schema version, the string fields, then the project, then the time. */
function judgeRun(raw: string, projectId: string): Judged {
  const o = parseObject(raw);
  if (o === null || o['schemaVersion'] !== RUN_START_SCHEMA || !hasStrings(o, RUN_FIELDS)) return MALFORMED;
  if (o['projectId'] !== projectId) return OTHER;
  const ms = timeOf(o['createdAt']);
  if (ms === null) return UNTIMED;
  return { kind: 'row', row: { ms, source: 'run', id: String(o['invocationId']), sentence: runSentence(String(o['phaseId']), String(o['workerId'])) } };
}

/** The lines that say what was left out of a source, each only when there is something to say. */
function countLines(t: Tally): string[] {
  const out: string[] = [];
  if (t.malformed > 0) out.push(t.malformed === 1 ? '1 record could not be read and is not listed.' : `${t.malformed} records could not be read and are not listed.`);
  if (t.other > 0) out.push(t.other === 1 ? '1 record of another project is not listed.' : `${t.other} records of another project are not listed.`);
  if (t.untimed > 0) out.push(t.untimed === 1 ? '1 record without a readable time is not listed.' : `${t.untimed} records without a readable time are not listed.`);
  return out;
}

/** Names of one folder's entries with the suffix, sorted. Absent is its own answer; a folder that cannot be read in full is unread. */
function namesIn(nar: NarrowedSystem, dir: string, suffix: string, budget: Budget): { readonly kind: 'names'; readonly names: readonly string[] } | { readonly kind: 'absent' } | { readonly kind: 'unread'; readonly reason: string } {
  const before = spentReason(budget);
  if (before !== null) return full(before);
  const st = nar.fileState(dir);
  const afterStat = spentReason(budget);
  if (afterStat !== null) return full(afterStat);
  if (st.kind === 'nothing') return { kind: 'absent' };
  if (st.kind !== 'dir') return unread(NOT_A_FOLDER);
  let listed: readonly string[];
  try {
    listed = nar.sys.listDir(dir);
  } catch (error) {
    const why = spentReason(budget);
    if (why !== null) return full(why);
    // Only the System's own listing-limit message means the limit; any other error that merely contains similar words does not.
    return unread((error as Error)?.message === OVER_LISTING_MESSAGE ? OVER_LIMIT : NOT_LISTED);
  }
  const afterList = spentReason(budget);
  if (afterList !== null) return full(afterList);
  return { kind: 'names', names: listed.filter((n) => n.endsWith(suffix)).sort() };
}

/** The text of every named file, each read within the allowance. One file that is not read in full makes the source unread. */
function textsOf(nar: NarrowedSystem, dir: string, names: readonly string[], budget: Budget): { readonly kind: 'texts'; readonly texts: readonly string[] } | { readonly kind: 'unread'; readonly reason: string } {
  const texts: string[] = [];
  for (const name of names) {
    const before = spentReason(budget);
    if (before !== null) return full(before);
    const path = join(dir, name);
    const st = nar.fileState(path);
    const afterLook = spentReason(budget);
    if (afterLook !== null) return full(afterLook);
    if (st.kind !== 'file' || st.links !== 1 || st.size > MAX_READ_BYTES) return unread(FILE_NOT_READ);
    const body = nar.sys.readText(path);
    const afterRead = spentReason(budget);
    if (afterRead !== null) return full(afterRead);
    if (body === null) return unread(FILE_NOT_READ);
    // The size was checked from the entry before the read; a file replaced by a larger one in between is refused here.
    if (Buffer.byteLength(body, 'utf8') > MAX_READ_BYTES) return unread(FILE_NOT_READ);
    texts.push(body);
  }
  return { kind: 'texts', texts };
}

/** The rows and counts of one folder's records, judged one by one. */
function sourceOf(label: string, texts: readonly string[], judge: (raw: string) => Judged): SourceRead {
  const tally: Tally = { malformed: 0, other: 0, untimed: 0 };
  const rows: ActivityRow[] = [];
  for (const raw of texts) {
    const j = judge(raw);
    if (j.kind === 'row') rows.push(j.row);
    else if (j.kind === 'malformed') tally.malformed += 1;
    else if (j.kind === 'other') tally.other += 1;
    else tally.untimed += 1;
  }
  return { rows, lines: [`${label}: ${texts.length} read.`, ...countLines(tally)], incomplete: false };
}

/**
 * Runs one source's reading. An exception from the System (a read, a look or a listing) never reaches the page: the source
 * shows no rows and says so in its own line. The allowance is checked first, so a refusal that was spent is the reason given.
 */
function guarded(label: string, budget: Budget, read: () => SourceRead): SourceRead {
  try {
    return read();
  } catch {
    // The allowance is read again here, and its clock may throw again: then the fixed words stand (PR135-09, as configOf).
    let why: string | null;
    try {
      why = spentReason(budget);
    } catch {
      why = null;
    }
    return notRead(label, why === null ? FILES_FAILED : `${ALLOWANCE}${why}`);
  }
}

function decisionsOf(nar: NarrowedSystem, root: string, projectId: string, budget: Budget): SourceRead {
  return guarded(DECISION_LABEL, budget, () => {
    const dir = join(root, ...DECISIONS_DIR);
    const names = namesIn(nar, dir, DECISION_SUFFIX, budget);
    if (names.kind === 'absent') return { rows: [], lines: [NO_DECISIONS], incomplete: false };
    if (names.kind === 'unread') return notRead(DECISION_LABEL, names.reason);
    const got = textsOf(nar, dir, names.names, budget);
    if (got.kind === 'unread') return notRead(DECISION_LABEL, got.reason);
    return sourceOf(DECISION_LABEL, got.texts, (raw) => judgeDecision(raw, projectId));
  });
}

function runsOf(nar: NarrowedSystem, root: string, projectId: string, budget: Budget): SourceRead {
  return guarded(RUN_LABEL, budget, () => {
    const dir = join(root, ...EXECUTION_DIR);
    const names = namesIn(nar, dir, RUN_START_SUFFIX, budget);
    if (names.kind === 'absent') return { rows: [], lines: [NO_RUNS], incomplete: false };
    if (names.kind === 'unread') return notRead(RUN_LABEL, names.reason);
    if (names.names.length > RUN_START_LIMIT) return notRead(RUN_LABEL, RUNS_OVER_LIMIT);
    const got = textsOf(nar, dir, names.names, budget);
    if (got.kind === 'unread') return notRead(RUN_LABEL, got.reason);
    return sourceOf(RUN_LABEL, got.texts, (raw) => judgeRun(raw, projectId));
  });
}

/**
 * The owner's notes, as the gather read them. Any failure the gather reports is the one fixed reason. The list is shown as
 * whole only when the gather holds every note it counted: the count line states the notes held, never the total.
 */
function notesOf(notes: ActivityNotes): SourceRead {
  if (!notes.ok) return notRead(NOTES_LABEL, NOTES_FAILED);
  if (notes.total > NOTES_SHOWN) return notRead(NOTES_LABEL, NOTES_NOT_KEPT);
  if (notes.total !== notes.newest.length) return notRead(NOTES_LABEL, NOTES_COUNT_MISMATCH);
  const rows: ActivityRow[] = [];
  let untimed = 0;
  for (const n of notes.newest) {
    const ms = timeOf(n.at);
    if (ms === null) untimed += 1;
    else rows.push({ ms, source: 'note', id: n.ref, sentence: OWNER_NOTE });
  }
  return { rows, lines: [`${NOTES_LABEL}: ${notes.newest.length} read.`, ...countLines({ malformed: 0, other: 0, untimed })], incomplete: false };
}

/** Newest first; ties by source, then by the record's id. The order is the same on every page. */
const byNewest = (a: ActivityRow, b: ActivityRow): number => b.ms - a.ms || ORDER[a.source] - ORDER[b.source] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The Activity section: the three sources read, judged, merged and limited. Each source fails on its own. */
export function activitySectionOf(input: ActivityInput): ActivitySection {
  const sources = [
    decisionsOf(input.nar, input.root, input.projectId, input.budget),
    runsOf(input.nar, input.root, input.projectId, input.budget),
    notesOf(input.notes),
  ];
  const all = sources.flatMap((s) => s.rows).sort(byNewest);
  const lines = sources.flatMap((s) => s.lines);
  const left = all.length - ACTIVITY_ROWS;
  if (left > 0) lines.push(`Showing ${ACTIVITY_ROWS} of ${all.length} rows. ${left} ${left === 1 ? 'row is' : 'rows are'} left out by the limit of ${ACTIVITY_ROWS}.`);
  const incomplete = sources.some((s) => s.incomplete);
  if (all.length === 0 && !incomplete) lines.push(NOTHING_LISTED);
  return { rows: all.slice(0, ACTIVITY_ROWS), lines, incomplete };
}

/** True when the list is not complete: a source was not read in full. Absent (not identified) is judged by the page's own checks. */
export function activityIncomplete(section: ActivitySection | undefined): boolean {
  return section === undefined ? false : section.incomplete;
}

/** The Activity section. Its words are the same on the owner's page and the phone copy: the page has no other branch for it. */
export function activityBlock(section: ActivitySection | undefined): string {
  const head = '<section id="activity"><h2>Activity</h2>';
  const intro = `<p class="muted">${shown(ACTIVITY_INTRO)}</p>`;
  if (section === undefined) return `${head}${intro}<p class="muted">${shown(NO_IDENTITY_LINE)}</p></section>`;
  const list = section.rows.length === 0 ? '' : `<ul>${section.rows.map((r) => `<li><span>${shown(utcStamp(r.ms))}</span> ${shown(r.sentence)}</li>`).join('')}</ul>`;
  const lines = section.lines.map((l) => `<p class="muted">${shown(l)}</p>`).join('');
  const warn = section.incomplete ? `<p class="warn">${shown(INCOMPLETE)}</p>` : '';
  return `${head}${intro}${list}${lines}${warn}</section>`;
}
