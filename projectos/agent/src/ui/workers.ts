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
 * the record does not say. Two records of one worker with the SAME start time: the first one read is kept (the newest day file
 * is read first), so a tie keeps the first record met. A partial read (a day file not read in full) says "Latest call found in
 * the files read" instead. Calls made outside a project (research calls) are not in these files, and the page always says so.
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

/** One line of the section: its words, and whether it says something was not read in full or left out (the pill's rule). */
interface Line {
  readonly text: string;
  readonly incomplete: boolean;
}
const line = (text: string, incomplete = false): Line => ({ text, incomplete });

/** A usage part is partial when a day file was not read in full: unread, over the bound, or with lines skipped or capped. */
const partialOf = (p: UsageProject): boolean => p.unreadFiles + p.skipped + p.capped > 0;
/** Day files selected, none of which could be read. The one-file form is its own sentence. */
const noneSelected = (n: number): string => (n === 1 ? 'The one usage day file selected could not be read.' : `None of the ${n} usage day files selected could be read.`);
/** Names in the usage folder that are not day files, counted and not read (not a lower bound: no day file was cut short). */
const ignoredSentence = (n: number): string =>
  n === 1
    ? '1 name in its usage folder is not a day file of today or earlier; this page reads day files only.'
    : `${n} names in its usage folder are not day files of today or earlier; this page reads day files only.`;
const noIdSentence = (n: number): string =>
  n === 1 ? '1 call in the day files read carries no usable worker id (none, empty, or not text).' : `${n} calls in the day files read carry no usable worker id (none, empty, or not text).`;
const unlistedSentence = (n: number): string =>
  n === 1
    ? '1 call in the day files read is recorded under a worker id for which no readable worker entry was found in this file.'
    : `${n} calls in the day files read are recorded under a worker id for which no readable worker entry was found in this file.`;
/** The same calls when no configuration file was read (absent, or read with no list): there is no file to name. */
const unlistedNoFileSentence = (n: number): string =>
  n === 1
    ? '1 call in the day files read is recorded under a worker id, and no workers list was read for this checkout.'
    : `${n} calls in the day files read are recorded under a worker id, and no workers list was read for this checkout.`;

/**
 * The section-level usage lines, printed for EVERY configuration state (UI-6c repair, item A). The config state only decides
 * whether the unlisted count is printed: it is not printed while the configuration is not read, since no listed set is established.
 */
function callsPart(config: ConfigRead, ai: AiRead): Line[] {
  if (ai.kind === 'unread') return [line(ai.sentence, true)];
  const p = ai.project;
  if (p.state === 'unread') return [line(callsFailLine(p.reason), true)];
  const out: Line[] = [];
  if (p.state === 'absent' || p.dayFiles === 0) out.push(line(NO_DAY_FILES));
  else if (p.filesRead === 0) out.push(line(noneSelected(p.dayFiles), true));
  else if (partialOf(p)) out.push(line(LOWER_BOUND, true));
  if (p.workerIdsOver) out.push(line(TOO_MANY_IDS, true));
  if (p.ignored > 0) out.push(line(ignoredSentence(p.ignored)));
  if (p.noWorkerId > 0) out.push(line(noIdSentence(p.noWorkerId)));
  if (config.kind !== 'unread' && !p.workerIdsOver) {
    // The listed set is the entries read; with no read list it is empty, so every recorded call is under no listed id.
    const listed = new Set(config.kind === 'read' ? config.workers.map((w) => w.workerId) : []);
    const unlisted = p.workers.filter((w) => !listed.has(w.workerId)).reduce((n, w) => n + w.calls, 0);
    if (unlisted > 0) out.push(line(config.kind === 'read' ? unlistedSentence(unlisted) : unlistedNoFileSentence(unlisted)));
  }
  return out;
}

/** The lines about one worker's calls. Partial: the latest call is "found in the files read"; complete: "Last recorded call". */
function cardCallLines(id: string, ai: AiRead): Line[] {
  if (ai.kind === 'unread') return [line(ai.sentence, true)];
  const p = ai.project;
  if (p.state === 'unread') return [line(callsFailLine(p.reason), true)];
  if (p.workerIdsOver) return [line(FIGURES_NOT_SHOWN, true)];
  if (p.state === 'absent' || p.dayFiles === 0) return [line(NO_DAY_FILES)];
  if (p.filesRead === 0) return [line(noneSelected(p.dayFiles), true)];
  const partial = partialOf(p);
  const t = p.workers.find((w) => w.workerId === id);
  if (t === undefined) return [line(partial ? NO_CALL_IN_PART : NO_CALL)];
  const how = t.lastOk === true ? 'it ended without an error' : t.lastOk === false ? 'it ended with an error' : 'how it ended is not recorded';
  const lead = partial ? 'Latest call found in the files read started' : 'Last recorded call started';
  return [line(`${plural(t.calls, 'call', 'calls')} recorded in the day files read.`), line(`${lead} ${utcStamp(t.lastAt)}; ${how}.`)];
}

/** One card. The id and the kind are printed only in their own shape; every other field of the file is not printed at all. */
function cardOf(w: ListedWorker, c: Extract<ConfigRead, { kind: 'read' }>, ai: AiRead): { readonly html: string; readonly lines: Line[] } {
  const heading = ID_SHAPE.test(w.workerId) ? w.workerId : ID_HIDDEN;
  const kind = ID_SHAPE.test(w.kind) ? w.kind : KIND_HIDDEN;
  const roles = [w.workerId === c.defaultId ? DEFAULT_ROLE : null, w.workerId === c.reviewerId ? REVIEWER_ROLE : null].filter((r): r is string => r !== null);
  const lines = [line(`Kind: ${kind}, as listed in the project configuration on disk.`), ...(roles.length > 0 ? roles : [NO_ROLE]).map((r) => line(r)), ...cardCallLines(w.workerId, ai)];
  return { html: `<article class="card"><h3>${shown(heading)}</h3>${lines.map((l) => `<p>${shown(l.text)}</p>`).join('')}</article>`, lines };
}

/** The lines under the cards, for a configuration that is read: what was unreadable, repeated, or left out. */
function configNotesOf(c: Extract<ConfigRead, { kind: 'read' }>): Line[] {
  const out: Line[] = [];
  const ids = new Map<string, number>();
  for (const w of c.workers) ids.set(w.workerId, (ids.get(w.workerId) ?? 0) + 1);
  const repeated = [...ids.values()].filter((n) => n > 1).length;
  if (c.unreadable > 0) out.push(line(`${plural(c.unreadable, 'entry', 'entries')} in the workers list could not be read and ${c.unreadable === 1 ? 'is' : 'are'} not shown.`, true));
  if (repeated > 0) out.push(line(`${plural(repeated, 'worker id', 'worker ids')} ${repeated === 1 ? 'is' : 'are'} listed more than once among the entries read.`));
  const left = c.workers.length - WORKER_CARDS;
  if (left > 0) out.push(line(`${plural(left, 'worker', 'workers')} listed past the limit of ${WORKER_CARDS} ${left === 1 ? 'is' : 'are'} left out.`, true));
  return out;
}

/**
 * The whole Workers section, and whether it is incomplete. ONE function builds both, so the pill can never disagree with the
 * page: the section is incomplete exactly when a line it prints is flagged (a sentence that says something was not read in full
 * or left out). An absent section (the page did not identify its checkout) prints NOT_IDENTIFIED_LINE, flagged as not read, but
 * is not incomplete here: the page's own pill rule covers it (UI-6c repair, the spec's "not judged by the section" rule).
 */
function renderWorkers(section: WorkersSection | undefined): { readonly html: string; readonly incomplete: boolean } {
  const head = '<section id="workers"><h2>Workers</h2>';
  const intro = `<p class="muted">${shown(INTRO)}</p>`;
  const render = (l: Line): string => `<p class="${l.incomplete ? 'warn' : 'muted'}">${shown(l.text)}</p>`;
  const footer = render(line(OUTSIDE_PROJECT));
  if (section === undefined) {
    // The page did not identify its checkout, so it read nothing: the page's own pill rule covers that (as for the usage section),
    // and this section says so in its own line. The line is shown as not read, but is not counted here (see the spec).
    return { html: `${head}${intro}${render(line(NOT_IDENTIFIED_LINE, true))}${footer}</section>`, incomplete: false };
  }
  const c = section.config;
  const ai = section.ai;
  // The configuration's own state line, for the states with no cards. A read list has its cards and notes after the calls part.
  let stateLines: Line[];
  if (c.kind === 'absent') stateLines = [line(NO_CONFIG)];
  else if (c.kind === 'unread') stateLines = [line(c.sentence, true)];
  else if (c.kind === 'nolist') stateLines = [line(NO_LIST)];
  else if (c.declared === 0) stateLines = [line(NONE_LISTED)];
  else stateLines = [];
  const calls = callsPart(c, ai);
  let cards: { html: string; lines: Line[] }[] = [];
  let notes: Line[] = [];
  if (c.kind === 'read' && c.declared > 0) {
    cards = c.workers.slice(0, WORKER_CARDS).map((w) => cardOf(w, c, ai));
    notes = configNotesOf(c);
  }
  const all = [...stateLines, ...calls, ...cards.flatMap((k) => k.lines), ...notes];
  const body = [...stateLines, ...calls].map(render).join('') + cards.map((k) => k.html).join('') + notes.map(render).join('');
  return { html: `${head}${intro}${body}${footer}</section>`, incomplete: all.some((l) => l.incomplete) };
}

/** True when the Workers section says something was not read in full or left out (the page's amber pill). Same rule as the section's own text. */
export function workersIncomplete(section: WorkersSection | undefined): boolean {
  return renderWorkers(section).incomplete;
}

/** The Workers section. Its words are the same on the owner's page and the phone copy: the page has no other branch for it. */
export function workersBlock(section: WorkersSection | undefined): string {
  return renderWorkers(section).html;
}
