/**
 * "Workers" on the owner's page (UI-6c, first slice): the workers listed in THIS checkout's project configuration AS THE FILE
 * IS ON DISK, each with the calls recorded for it in the usage day files the page already reads. READ-ONLY. The configuration
 * is read through the page's narrowed System and the shared Budget, and nothing is written.
 *
 * WHAT IS READ, AND NO MORE. `.projectops/project-config.json`, and of it only three things under `execution`: `workers`, which must
 * be an array (each entry an object with a string `workerId` and a string `kind`; any other entry is counted as unreadable), and
 * `defaultWorkerId` and `reviewerWorkerId`, each read only when it is a string (otherwise no role is shown for it). No other field
 * of the file is read or judged, and the page claims nothing about the rest of it (the gatekeeper's and the worker loader's own
 * checks are not run here). The file is read with its own checks: a plain file with one name, at most MAX_READ_BYTES, the
 * allowance checked before the look, after the look and after the read, and a throw from the look or the read is not shown. A
 * file that is not JSON, or not an object, is not read. A repeated key is read as JSON reads it (the last one). The workers' calls
 * come from the usage read of the same gather (usage.ts), which is not read a second time. This is NOT the committed copy: a
 * change made and not yet committed shows here.
 *
 * WHAT IS NEVER SHOWN. A worker's `command`, `args` and `notes`, any file name, and any error text. A worker id is shown only
 * when it matches ID_SHAPE; a kind likewise. No money figure, no model name, and no word that says whether a worker is working,
 * available or in use: no liveness record exists, so none is claimed.
 *
 * WHAT THE FIGURES PROMISE. A call figure counts the records of this project's day files that carry a strict UTC start time.
 * "Last recorded call" is the latest such start; its outcome is the record's own `ok`, and "how it ended is not recorded" when
 * the record does not say. Calls made outside a project (research calls) are not in these files, and the page always says so.
 */
import { configPath } from '../context.js';
import { MAX_READ_BYTES, type Budget, type NarrowedSystem } from './narrow.js';
import { shown } from './text.js';
import { utcStamp, WORKER_IDS_TRACKED, type UsageProject, type UsageSection } from './usage.js';

/** The cards the page shows, at most. Listed workers past this are left out and counted. */
export const WORKER_CARDS = 20;
/** A worker id or kind the page will print. Anything else is not printed. */
const ID_SHAPE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;

/** The fixed sentences. Each is the whole of its reason; none carries file text or an error. */
export const INTRO =
  "The workers listed in this checkout's project configuration, as the file is on disk, with the calls recorded for each one in the usage day files this page reads. Nothing here says whether a worker is working now: no record of that is kept where this page can read it.";
export const NO_CONFIG = 'No project configuration file is recorded in this checkout.';
export const CONFIG_LINK = 'The project configuration could not be confirmed as a plain file with one name (it may be a link, a junction, a folder or shared with another name), so it is not read.';
export const CONFIG_TOO_LARGE = 'The project configuration is larger than this page reads, so it is not read.';
export const CONFIG_UNREADABLE = 'The project configuration could not be read, so its workers are not shown.';
export const CONFIG_NOT_JSON = 'The project configuration is not JSON, or is not an object, so its workers are not shown.';
export const NO_LIST = 'The project configuration holds no workers list.';
export const NONE_LISTED = 'No worker is listed in the project configuration.';
export const ID_HIDDEN = 'a worker whose id this page cannot show';
export const KIND_HIDDEN = 'a kind this page cannot show';
export const DEFAULT_ROLE = 'Default builder in this file.';
export const REVIEWER_ROLE = 'Configured reviewer in this file.';
export const NO_ROLE = 'No role is set for it in this file.';
export const NO_CALL = 'No call recorded in the day files read.';
export const NO_DAY_FILES = 'No usage day file was read for this project.';
export const NO_CALL_IN_PART = 'No call was found in the part that was read.';
export const LOWER_BOUND = 'Day files not read in full, so every call figure is a lower bound.';
export const TOO_MANY_IDS = `More than ${WORKER_IDS_TRACKED} worker ids appear in the day files, so per-worker figures are not shown.`;
export const FIGURES_NOT_SHOWN = 'Per-worker call figures are not shown (see the note above the cards).';
export const OUTSIDE_PROJECT = 'Calls made outside a project (research calls) are not in these files.';
export const NOT_IDENTIFIED_LINE = 'Not read: this page could not identify its checkout.';

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
/**
 * The configuration's allowance sentence. The prefix names the part, and the reason is the allowance's own (never a path).
 * A look that threw is never given this sentence: that is checked only against the allowance, which is the one reason here.
 */
const configInFull = (why: string): string => `Project configuration not read in full: ${why}.`;
/**
 * A usage reason, as one failure line that names its part ("Calls not read: ..."). The usage read's reasons begin "not read"
 * (with or without "in full"), and that leading phrase is taken off here, so the line is never doubled.
 */
const callsFailLine = (reason: string): string => {
  const full = reason.startsWith('not read in full: ');
  const rest = reason.replace(/^not read( in full)?: /, '');
  return `Calls not read${full ? ' in full' : ''}: ${rest}${rest.endsWith('.') ? '' : '.'}`;
};

/** One listed worker: its id and kind as the file gives them (both strings; their shape is judged when shown). */
export interface ListedWorker {
  readonly workerId: string;
  readonly kind: string;
}

/** The configuration as the page read it: its list and roles, or why it is not read. */
export type ConfigRead =
  | {
      readonly kind: 'read';
      /** Entries that are objects with a string workerId and a string kind, in file order. */
      readonly workers: readonly ListedWorker[];
      /** Entries that are not such objects: counted, and not shown. */
      readonly unreadable: number;
      /** Every entry of the list, as the file holds it. */
      readonly declared: number;
      readonly defaultId: string | null;
      readonly reviewerId: string | null;
    }
  | { readonly kind: 'nolist' }
  | { readonly kind: 'absent' }
  | { readonly kind: 'unread'; readonly sentence: string };

/** The usage of this project, as the usage read of the same gather gave it, or the one plain reason it is not read. */
export type AiRead = { readonly kind: 'usage'; readonly project: UsageProject } | { readonly kind: 'unread'; readonly sentence: string };

export interface WorkersSection {
  readonly config: ConfigRead;
  readonly ai: AiRead;
}

export interface WorkersInput {
  /** The page's own checkout, through its narrowed System. */
  readonly nar: NarrowedSystem;
  readonly root: string;
  readonly projectId: string;
  readonly budget: Budget;
  /** The usage section of the same gather (undefined when the page could not identify its checkout). */
  readonly usage: UsageSection | undefined;
}

const unreadAt = (sentence: string): ConfigRead => ({ kind: 'unread', sentence });
const spentReason = (budget: Budget): string | null => {
  budget.checkTime();
  return budget.spentReason();
};
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const textOf = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** The configuration text, judged. Strict: not JSON, or not an object, is not read. A repeated key is read as JSON reads it. */
function judgeConfig(text: string): ConfigRead {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return unreadAt(CONFIG_NOT_JSON);
  }
  if (!isObject(parsed)) return unreadAt(CONFIG_NOT_JSON);
  const block = parsed['execution'];
  if (!isObject(block)) return { kind: 'nolist' };
  const list = block['workers'];
  if (!Array.isArray(list)) return { kind: 'nolist' };
  const workers: ListedWorker[] = [];
  let unreadable = 0;
  for (const item of list) {
    const id = isObject(item) ? textOf(item['workerId']) : null;
    const kind = isObject(item) ? textOf(item['kind']) : null;
    if (id === null || kind === null) unreadable += 1;
    else workers.push({ workerId: id, kind });
  }
  return { kind: 'read', workers, unreadable, declared: list.length, defaultId: textOf(block['defaultWorkerId']), reviewerId: textOf(block['reviewerWorkerId']) };
}

/**
 * The configuration file of this checkout, read within the allowance. Each check is its own line: the allowance before the look,
 * after the look and after the read; then the file's shape. Absent is "recorded nowhere" only when the look itself completed and
 * the allowance was not spent. A throw from the look or the read is never shown: it is the allowance's sentence when the allowance
 * is spent, and otherwise the fixed unreadable sentence.
 */
export function configOf(nar: NarrowedSystem, root: string, budget: Budget): ConfigRead {
  try {
    return readConfig(nar, root, budget);
  } catch {
    // The fallback reads the allowance, which reads the clock: if that throws too, the fixed unreadable sentence stands.
    try {
      const why = spentReason(budget);
      return unreadAt(why === null ? CONFIG_UNREADABLE : configInFull(why));
    } catch {
      return unreadAt(CONFIG_UNREADABLE);
    }
  }
}

function readConfig(nar: NarrowedSystem, root: string, budget: Budget): ConfigRead {
  const before = spentReason(budget);
  if (before !== null) return unreadAt(configInFull(before));
  const path = configPath(root);
  const st = nar.fileState(path);
  const afterLook = spentReason(budget);
  if (afterLook !== null) return unreadAt(configInFull(afterLook));
  if (st.kind === 'nothing') return { kind: 'absent' };
  if (st.kind !== 'file' || st.links !== 1) return unreadAt(CONFIG_LINK);
  if (st.size > MAX_READ_BYTES) return unreadAt(CONFIG_TOO_LARGE);
  const text = nar.sys.readText(path);
  const afterRead = spentReason(budget);
  if (afterRead !== null) return unreadAt(configInFull(afterRead));
  if (text === null) return unreadAt(CONFIG_UNREADABLE);
  // The size was checked before the read; a file replaced by a larger one in between is refused here.
  if (Buffer.byteLength(text, 'utf8') > MAX_READ_BYTES) return unreadAt(CONFIG_TOO_LARGE);
  return judgeConfig(text);
}

/** This project's usage from the usage read of the gather, or the reason it is not read (as the costs section takes it). */
export function aiOf(usage: UsageSection | undefined, projectId: string): AiRead {
  if (usage === undefined) return { kind: 'unread', sentence: callsFailLine('not read: this page could not identify its checkout') };
  if (!usage.ok) return { kind: 'unread', sentence: callsFailLine(usage.reason) };
  const found = usage.projects.find((p) => p.projectId === projectId);
  if (found === undefined) return { kind: 'unread', sentence: callsFailLine('not read: its usage was not read') };
  return { kind: 'usage', project: found };
}

/** The Workers section for this checkout. Each part fails on its own: the configuration and the usage are read separately. */
export function workersSectionOf(input: WorkersInput): WorkersSection {
  return { config: configOf(input.nar, input.root, input.budget), ai: aiOf(input.usage, input.projectId) };
}

/** True when the page cannot show every worker in full: the configuration is not read, an entry is unreadable, cards are left out, or the usage is not read in full. */
export function workersIncomplete(section: WorkersSection | undefined): boolean {
  if (section === undefined) return false;
  const c = section.config;
  if (c.kind === 'unread') return true;
  if (c.kind !== 'read') return false;
  if (c.unreadable > 0 || c.workers.length > WORKER_CARDS) return true;
  const a = section.ai;
  if (a.kind === 'unread') return true;
  const p = a.project;
  return p.state === 'unread' || p.workerIdsOver || p.unreadFiles + p.skipped + p.capped + p.ignored > 0;
}

/** The lines about this worker's calls, as recorded in the day files read. No money, and no figure the usage read did not give. */
function callLinesOf(id: string, ai: AiRead): string[] {
  if (ai.kind === 'unread') return [ai.sentence];
  const p = ai.project;
  if (p.state === 'unread') return [callsFailLine(p.reason)];
  if (p.workerIdsOver) return [FIGURES_NOT_SHOWN];
  // No day file was read (no usage folder, or no day file in it): the card says that, and not that the files held no call.
  if (p.state === 'absent' || p.dayFiles === 0) return [NO_DAY_FILES];
  const partial = p.unreadFiles + p.skipped + p.capped + p.ignored > 0;
  const lead = partial ? [LOWER_BOUND] : [];
  const t = p.workers.find((w) => w.workerId === id);
  if (t === undefined) return [...lead, partial ? NO_CALL_IN_PART : NO_CALL];
  const how = t.lastOk === true ? 'it ended without an error' : t.lastOk === false ? 'it ended with an error' : 'how it ended is not recorded';
  return [...lead, `${plural(t.calls, 'call', 'calls')} recorded in the day files read.`, `Last recorded call started ${utcStamp(t.lastAt)}; ${how}.`];
}

/** One card. The id and the kind are printed only in their own shape; every other field of the file is not printed at all. */
function cardOf(w: ListedWorker, c: Extract<ConfigRead, { kind: 'read' }>, ai: AiRead): string {
  const heading = ID_SHAPE.test(w.workerId) ? w.workerId : ID_HIDDEN;
  const kind = ID_SHAPE.test(w.kind) ? w.kind : KIND_HIDDEN;
  const roles = [w.workerId === c.defaultId ? DEFAULT_ROLE : null, w.workerId === c.reviewerId ? REVIEWER_ROLE : null].filter((r): r is string => r !== null);
  const lines = [`Kind: ${kind}, as listed in the project configuration on disk.`, ...(roles.length > 0 ? roles : [NO_ROLE]), ...callLinesOf(w.workerId, ai)];
  return `<article class="card"><h3>${shown(heading)}</h3>${lines.map((l) => `<p>${shown(l)}</p>`).join('')}</article>`;
}

/** The lines under the cards: what was left out, and the calls under no listed id (counted only when every tally is kept). */
function notesOf(c: Extract<ConfigRead, { kind: 'read' }>, ai: AiRead): string[] {
  const out: string[] = [];
  const ids = new Map<string, number>();
  for (const w of c.workers) ids.set(w.workerId, (ids.get(w.workerId) ?? 0) + 1);
  const repeated = [...ids.values()].filter((n) => n > 1).length;
  if (c.unreadable > 0) out.push(`${plural(c.unreadable, 'entry', 'entries')} in the workers list could not be read and ${c.unreadable === 1 ? 'is' : 'are'} not shown.`);
  if (repeated > 0) out.push(`${plural(repeated, 'worker id', 'worker ids')} ${repeated === 1 ? 'is' : 'are'} listed more than once in this file.`);
  const left = c.workers.length - WORKER_CARDS;
  if (left > 0) out.push(`${plural(left, 'worker', 'workers')} listed past the limit of ${WORKER_CARDS} ${left === 1 ? 'is' : 'are'} left out.`);
  if (ai.kind === 'usage' && ai.project.state === 'read' && !ai.project.workerIdsOver) {
    const p = ai.project;
    if (p.unreadFiles + p.skipped + p.capped + p.ignored > 0) out.push(LOWER_BOUND);
    const listed = new Set(c.workers.map((w) => w.workerId));
    const unlisted = p.workers.filter((w) => !listed.has(w.workerId)).reduce((n, w) => n + w.calls, 0);
    if (unlisted > 0) out.push(`${plural(unlisted, 'call', 'calls')} in the day files read ${unlisted === 1 ? 'is' : 'are'} recorded under a worker id that this file does not list.`);
    // A record that names no worker id is under no id at all: it is counted on its own line, not as an id the file does not list.
    if (p.noWorkerId > 0) out.push(`${plural(p.noWorkerId, 'call', 'calls')} in the day files read ${p.noWorkerId === 1 ? 'names' : 'name'} no worker id.`);
  }
  return out;
}

/** The Workers section. Its words are the same on the owner's page and the phone copy: the page has no other branch for it. */
export function workersBlock(section: WorkersSection | undefined): string {
  const head = '<section id="workers"><h2>Workers</h2>';
  const intro = `<p class="muted">${shown(INTRO)}</p>`;
  if (section === undefined) return `${head}${intro}<p class="muted">${shown(NOT_IDENTIFIED_LINE)}</p></section>`;
  const c = section.config;
  const para = (text: string, cls: 'muted' | 'warn'): string => `<p class="${cls}">${shown(text)}</p>`;
  let body: string;
  if (c.kind === 'absent') body = para(NO_CONFIG, 'muted');
  else if (c.kind === 'unread') body = para(c.sentence, 'warn');
  else if (c.kind === 'nolist') body = para(NO_LIST, 'muted');
  else if (c.declared === 0) body = para(NONE_LISTED, 'muted');
  else {
    const over = section.ai.kind === 'usage' && section.ai.project.workerIdsOver ? para(TOO_MANY_IDS, 'muted') : '';
    const cards = c.workers
      .slice(0, WORKER_CARDS)
      .map((w) => cardOf(w, c, section.ai))
      .join('');
    body = `${over}${cards}${notesOf(c, section.ai).map((l) => para(l, 'muted')).join('')}`;
  }
  return `${head}${intro}${body}${para(OUTSIDE_PROJECT, 'muted')}</section>`;
}
