/**
 * "Latest AI work" on the owner's page (UI-3b): the last RECORDED model call per role, and the calls recorded today (UTC),
 * for the page's own project and each `--status` project of the SAME tenant. READ-ONLY: it lists and reads the named usage
 * folders through the page's narrowed System, and writes nothing and starts no process.
 *
 * WHAT IS READ, AND THE BOUNDS. For each project, its usage folder `<tenant>__<project>` under the installation state
 * folder: the newest USAGE_DAY_FILES day files (names that are a real calendar date, not after today in UTC), at most
 * USAGE_LINES_PER_FILE lines of each file, and a file of at most 1 MiB. Every byte is charged to the page's one read
 * allowance for the refresh, and the allowance is checked before any filesystem claim. At most USAGE_PROJECTS projects are
 * read. No other tenant's folder is listed or read, and nothing outside the usage root is.
 *
 * WHAT IS NOT SAID. A record is the START time of a call (a strict UTC instant) and whether it ended without an error, as
 * the record says. Research calls are recorded without a project and are not in any folder read here. Anything not read
 * in full is said first, and every figure for that project is a lower bound.
 */
import { join } from 'node:path';
import { inbox as core } from '@projectos/core';
import type { System } from '../system.js';
import { NO_PROJECT, USAGE_SUBDIR, projectKeyOf } from '../usage/location.js';
import type { UsageRole } from '../usage/record.js';
import { parseUsageLine, type ParsedRecord } from '../usage/summary.js';
import { Budget, folderState, MAX_READ_BYTES, uiSystem, type NarrowedSystem } from './narrow.js';
import { shown } from './text.js';

/** Day files read per project: the newest seven. */
export const USAGE_DAY_FILES = 7;
/** Non-empty lines parsed per file. A line past this is counted as past the bound and never parsed. */
export const USAGE_LINES_PER_FILE = 20_000;
/** Projects read on the page: the bound project and up to five `--status` projects. */
export const USAGE_PROJECTS = 6;

const ROLES: readonly { readonly role: UsageRole; readonly label: string }[] = [
  { role: 'implementer', label: 'Builder' },
  { role: 'reviewer', label: 'Reviewer' },
];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const JSONL = /^(.+)\.jsonl$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A project to read, or why it is not read (a project not registered for this tenant). */
export interface UsageTarget {
  readonly projectId: string;
  readonly unread: string | null;
}

export interface RoleLast {
  readonly label: string;
  /** The start time of the newest recorded call of this role (UTC milliseconds); null when none was found. */
  readonly at: number | null;
  readonly ok: boolean | null;
}

/** What the records in the day files read say about one role: calls, cost class, turns and tokens as recorded (UI-6a). */
export interface RoleTotals {
  readonly label: string;
  /** Records of this project with a strict UTC time, read from the day files. */
  readonly calls: number;
  /** Of those calls, the ones recorded as subscription calls (no price) and as metered calls. */
  readonly subscription: number;
  readonly metered: number;
  /** Sums over the records that carry the count; `...Unrecorded` counts the records that do not. */
  readonly turns: number;
  readonly turnsUnrecorded: number;
  readonly inputTokens: number;
  readonly inputUnrecorded: number;
  readonly outputTokens: number;
  readonly outputUnrecorded: number;
}

/** Distinct worker ids tracked per project (UI-6c). Past this, the page shows no per-worker figures at all. */
export const WORKER_IDS_TRACKED = 50;

/** What the records in the day files read say about one worker id of this project (UI-6c): calls, and the latest call. */
export interface WorkerTally {
  readonly workerId: string;
  /** Records of this project with a strict UTC time that name this worker id. */
  readonly calls: number;
  /** The start time of the latest of those calls (UTC milliseconds). */
  readonly lastAt: number;
  /** The `ok` of that latest call as the record says: true, false, or null when the record does not say. */
  readonly lastOk: boolean | null;
}

export interface UsageProject {
  readonly projectId: string;
  /** `read`: its folder was read. `absent`: no usage folder yet. `unread`: not read in full, for `reason`. */
  readonly state: 'read' | 'absent' | 'unread';
  readonly reason: string;
  readonly last: readonly RoleLast[];
  /** The Builder and Reviewer totals over the day files read (UI-6a). */
  readonly totals: readonly RoleTotals[];
  /** Per worker id, at most WORKER_IDS_TRACKED ids, in order of first appearance (UI-6c). */
  readonly workers: readonly WorkerTally[];
  /** True when more than WORKER_IDS_TRACKED distinct ids appear: then `workers` is not a full list and is not shown. */
  readonly workerIdsOver: boolean;
  /** Calls with a strict time whose id was not tracked (only when `workerIdsOver`): counted here so the totals stay true. */
  readonly workersOther: number;
  /** Calls with a strict time that name no usable worker id (absent, or not a string). */
  readonly noWorkerId: number;
  /** Day files selected for reading (at most USAGE_DAY_FILES). Zero when the folder holds no usage day file. */
  readonly dayFiles: number;
  /** Calls whose start time is on today's UTC date. Counts only lines with a strict UTC time. */
  readonly today: number;
  /** Lines that are not usage records, or whose time is not a strict UTC instant: skipped, and counted once. */
  readonly skipped: number;
  /** Non-empty lines past USAGE_LINES_PER_FILE: not read, and not claimed as unreadable. */
  readonly capped: number;
  /** Records in this folder that name another project: left out, and counted apart. */
  readonly leftOut: number;
  /** Day files that could not be read in full: unreadable, a link, over 1 MiB, or over 1 MiB once read. */
  readonly unreadFiles: number;
  /** Day files selected that were read in full: `dayFiles` less `unreadFiles` (UI-6c repair, PR137-04). */
  readonly filesRead: number;
  /** `.jsonl` names that are not a real day file up to today (in UTC): counted, not read. */
  readonly ignored: number;
}

/** The reason a project's usage is not read when the read itself fails (a throw, or the allowance). Never the exception's text. */
export const USAGE_UNREADABLE = 'its usage could not be read, so it is not read';

/** Research calls read from the no-project folder (UI-6d): the records of role `researcher` with a strict UTC start time. */
export interface ResearchTally {
  readonly calls: number;
  readonly lastAt: number | null;
  readonly lastOk: boolean | null;
}
/** The running tally of the research read. Only the research read passes one; a project's read never does. */
interface ResearchCollector {
  calls: number;
  lastAt: number | null;
  lastOk: boolean | null;
}

export type UsageSection =
  | { readonly ok: true; readonly projects: readonly UsageProject[]; readonly omittedProjects: number }
  | { readonly ok: false; readonly reason: string };

type Tally = { -readonly [K in keyof RoleTotals]: RoleTotals[K] };
const zeroTally = (label: string): Tally => ({
  label,
  calls: 0,
  subscription: 0,
  metered: 0,
  turns: 0,
  turnsUnrecorded: 0,
  inputTokens: 0,
  inputUnrecorded: 0,
  outputTokens: 0,
  outputUnrecorded: 0,
});

/** Add one record to its role's tally. A count the record does not carry is counted as unrecorded, never as zero. */
function addToTally(t: Tally, r: ParsedRecord): void {
  t.calls += 1;
  if (r.costClass === 'subscription') t.subscription += 1;
  else t.metered += 1;
  if (r.turns === null) t.turnsUnrecorded += 1;
  else t.turns += r.turns;
  if (r.inputTokens === null) t.inputUnrecorded += 1;
  else t.inputTokens += r.inputTokens;
  if (r.outputTokens === null) t.outputUnrecorded += 1;
  else t.outputTokens += r.outputTokens;
}

/**
 * The usage folder's look did not confirm a plain folder. The look returns the same `no` for a link, a junction, a file and a
 * look that threw, so the page says only what it established (PR137-07): it could not confirm a plain folder.
 */
export const USAGE_FOLDER_NOT_PLAIN = 'the usage folder could not be confirmed as a plain folder (it may be a link, a junction or not a folder), so it is not read';

const emptyProject = (projectId: string, state: UsageProject['state'], reason = ''): UsageProject => ({
  projectId,
  state,
  reason,
  last: ROLES.map(({ label }) => ({ label, at: null, ok: null })),
  totals: ROLES.map(({ label }) => zeroTally(label)),
  workers: [],
  workerIdsOver: false,
  workersOther: 0,
  noWorkerId: 0,
  dayFiles: 0,
  today: 0,
  skipped: 0,
  capped: 0,
  leftOut: 0,
  unreadFiles: 0,
  filesRead: 0,
  ignored: 0,
});

/** The reason the shared allowance is spent, or null. Checked before any filesystem claim. */
function spentReason(budget: Budget): string | null {
  budget.checkTime();
  return budget.spentReason();
}

/** A day file name: a real calendar date, not after today, both in UTC. Anything else is ignored. */
function isDayFile(date: string, today: string): boolean {
  if (!DAY.test(date)) return false;
  const ms = Date.parse(`${date}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === date && date <= today;
}

/** The newest day files to read, and how many other `.jsonl` names there are (counted, never read). */
function dayFilesOf(names: readonly string[], today: string): { readonly days: readonly string[]; readonly ignored: number } {
  const days: string[] = [];
  let ignored = 0;
  for (const name of names) {
    const m = name.match(JSONL);
    if (m === null) continue;
    if (isDayFile(m[1] ?? '', today)) days.push(name);
    else ignored += 1;
  }
  return { days: days.sort().reverse().slice(0, USAGE_DAY_FILES), ignored };
}

/** One project's usage folder, read within the bounds. A spent allowance makes the project unread, never partial. */
function readProject(nar: NarrowedSystem, dir: string, projectId: string, tenant: string | null, today: string, budget: Budget, research?: ResearchCollector): UsageProject {
  const key = projectKeyOf(tenant, projectId);
  const unread = (why: string): UsageProject => emptyProject(projectId, 'unread', why);
  const stop = spentReason(budget);
  if (stop !== null) return unread(`not read in full: ${stop}`);
  const st = nar.fileState(dir);
  const afterStat = spentReason(budget);
  if (afterStat !== null) return unread(`not read in full: ${afterStat}`);
  if (st.kind === 'nothing') return emptyProject(projectId, 'absent');
  if (st.kind !== 'dir') return unread(USAGE_FOLDER_NOT_PLAIN);
  let names: readonly string[];
  try {
    names = nar.sys.listDir(dir);
  } catch {
    return unread(spentReason(budget) ?? 'its usage folder could not be listed');
  }
  const { days, ignored } = dayFilesOf(names, today);
  let skipped = 0;
  let capped = 0;
  let leftOut = 0;
  let unreadFiles = 0;
  let todayCount = 0;
  const latest = new Map<UsageRole, { readonly at: number; readonly ok: boolean | null }>();
  const tallies = new Map<UsageRole, Tally>(ROLES.map(({ role, label }) => [role, zeroTally(label)] as const));
  const perWorker = new Map<string, { calls: number; at: number; ok: boolean | null }>();
  let workersOther = 0;
  let noWorkerId = 0;
  let workerIdsOver = false;
  for (const name of days) {
    const again = spentReason(budget);
    if (again !== null) return unread(`not read in full: ${again}`);
    const path = join(dir, name);
    const file = nar.fileState(path);
    // The allowance is checked after the look and after the read, as costs.ts does (UI-6c repair, PR137-05).
    const afterLook = spentReason(budget);
    if (afterLook !== null) return unread(`not read in full: ${afterLook}`);
    if (file.kind !== 'file' || file.links !== 1 || file.size > MAX_READ_BYTES) {
      unreadFiles += 1;
      continue;
    }
    const text = nar.sys.readText(path);
    const afterRead = spentReason(budget);
    if (afterRead !== null) return unread(`not read in full: ${afterRead}`);
    if (text === null) {
      unreadFiles += 1;
      continue;
    }
    // The size was checked before the read. A text over the bound after it is excluded whole, and the file is counted as unread.
    if (Buffer.byteLength(text, 'utf8') > MAX_READ_BYTES) {
      unreadFiles += 1;
      continue;
    }
    let lines = 0;
    for (const line of text.split(/\r?\n/)) {
      if (line.trim() === '') continue;
      lines += 1;
      if (lines > USAGE_LINES_PER_FILE) {
        capped += 1;
        continue;
      }
      const rec = parseUsageLine(line);
      if (rec === null) {
        skipped += 1;
        continue;
      }
      if (rec.projectKey !== key) {
        leftOut += 1;
        continue;
      }
      const ms = core.utcInstantMs(rec.ts);
      if (ms === null) {
        skipped += 1;
        continue;
      }
      if (new Date(ms).toISOString().slice(0, 10) === today) todayCount += 1;
      // Research calls (UI-6d): the same record and the same strict time. A later start replaces; an equal start keeps the first met
      // (the newest day file is read first). Only the research read passes a collector.
      if (research !== undefined && rec.role === 'researcher') {
        research.calls += 1;
        if (research.lastAt === null || ms > research.lastAt) {
          research.lastAt = ms;
          research.lastOk = rec.ok ?? null;
        }
      }
      const prior = latest.get(rec.role);
      if (prior === undefined || ms > prior.at) latest.set(rec.role, { at: ms, ok: rec.ok ?? null });
      const tally = tallies.get(rec.role);
      if (tally !== undefined) addToTally(tally, rec);
      // Per worker id (UI-6c): the same record, the same strict time. A tracked id is counted; past the bound the call is
      // counted as other, and the project is marked as over, so no per-worker figure is shown for it.
      // An absent, empty or non-text id is no usable id (UI-6c repair, PR137-08): the call is counted under no id.
      const id = rec.workerId === undefined || rec.workerId === null || rec.workerId === '' ? null : rec.workerId;
      if (id === null) noWorkerId += 1;
      else {
        const w = perWorker.get(id);
        if (w !== undefined) {
          w.calls += 1;
          if (ms > w.at) {
            w.at = ms;
            w.ok = rec.ok ?? null;
          }
        } else if (perWorker.size < WORKER_IDS_TRACKED) perWorker.set(id, { calls: 1, at: ms, ok: rec.ok ?? null });
        else {
          workersOther += 1;
          workerIdsOver = true;
        }
      }
    }
  }
  const end = spentReason(budget);
  if (end !== null) return unread(`not read in full: ${end}`);
  return {
    projectId,
    state: 'read',
    reason: '',
    last: ROLES.map(({ role, label }) => {
      const l = latest.get(role);
      return { label, at: l?.at ?? null, ok: l?.ok ?? null };
    }),
    totals: ROLES.map(({ role, label }) => tallies.get(role) ?? zeroTally(label)),
    workers: [...perWorker].map(([workerId, w]) => ({ workerId, calls: w.calls, lastAt: w.at, lastOk: w.ok })),
    workerIdsOver,
    workersOther,
    noWorkerId,
    dayFiles: days.length,
    today: todayCount,
    skipped,
    capped,
    leftOut,
    unreadFiles,
    filesRead: days.length - unreadFiles,
    ignored,
  };
}

/** The targets, each once, registered ones first. The usage read and the costs section both take their projects from this order. */
export function orderedTargetsOf(targets: readonly UsageTarget[]): UsageTarget[] {
  const unique = [...new Map(targets.map((t) => [t.projectId, t] as const)).values()];
  return [...unique.filter((t) => t.unread === null), ...unique.filter((t) => t.unread !== null)];
}

/**
 * The reason a read that FAILED is not read: the allowance's reason when the allowance is spent, otherwise the fixed sentence. The
 * allowance is read here through a guard, so a clock that throws again still gives the fixed sentence (UI-6c repair, PR137-01).
 */
function failureOf(budget: Budget): string {
  let why: string | null;
  try {
    why = spentReason(budget);
  } catch {
    return USAGE_UNREADABLE;
  }
  return why === null ? USAGE_UNREADABLE : `not read in full: ${why}`;
}

/**
 * The usage section for the given targets, judged against `nowMs` (the page's own clock, as UTC milliseconds). Duplicate
 * targets are read once; registered projects come before unregistered names; at most USAGE_PROJECTS are read, and the rest
 * are counted as omitted. A spent allowance is checked before every filesystem claim. UI-6c repair (PR137-01): a throw from the
 * System or the clock inside the read is caught per project and for the section as a whole, and the outcome is the explicit unread
 * reason above, never the exception's text. Before the repair a throw reached gatherSnapshot, and page.ts replaced the whole page.
 */
export function usageSectionOf(sys: System, stateDir: string | null, targets: readonly UsageTarget[], tenant: string, nowMs: number, budget: Budget): UsageSection {
  if (stateDir === null) return { ok: false, reason: 'not read: no installation state folder can be established' };
  if (Number.isNaN(nowMs)) return { ok: false, reason: 'not read: the page clock could not be read' };
  try {
    const today = new Date(nowMs).toISOString().slice(0, 10);
    const ordered = orderedTargetsOf(targets);
    const usageRoot = join(stateDir, USAGE_SUBDIR);
    const nar = uiSystem(sys, [usageRoot], budget);
    const projects = ordered.slice(0, USAGE_PROJECTS).map((t): UsageProject => {
      try {
        return projectUsageOf(sys, nar, usageRoot, tenant, today, t, budget);
      } catch {
        return emptyProject(t.projectId, 'unread', failureOf(budget));
      }
    });
    return { ok: true, projects, omittedProjects: ordered.length - projects.length };
  } catch {
    const why = failureOf(budget);
    return { ok: false, reason: why.startsWith('not read') ? why : `not read: ${why}` };
  }
}

/** One project's usage, as the section reads it. Unchanged in its reasons; the boundary above catches what it throws. */
function projectUsageOf(sys: System, nar: NarrowedSystem, usageRoot: string, tenant: string, today: string, t: UsageTarget, budget: Budget): UsageProject {
  if (t.unread !== null) return emptyProject(t.projectId, 'unread', t.unread);
  const stop = spentReason(budget);
  if (stop !== null) return emptyProject(t.projectId, 'unread', `not read in full: ${stop}`);
  const root = folderState(sys, usageRoot);
  const afterRoot = spentReason(budget);
  if (afterRoot !== null) return emptyProject(t.projectId, 'unread', `not read in full: ${afterRoot}`);
  if (root.kind === 'nothing') return emptyProject(t.projectId, 'absent');
  if (root.kind !== 'dir') return emptyProject(t.projectId, 'unread', USAGE_FOLDER_NOT_PLAIN);
  return readProject(nar, join(usageRoot, projectKeyOf(tenant, t.projectId)), t.projectId, tenant, today, budget);
}

/** The research read: the no-project folder's own figures and its research tally, or why it is not read (UI-6d). */
export type ResearchUsage = { readonly ok: true; readonly project: UsageProject; readonly research: ResearchTally } | { readonly ok: false; readonly reason: string };

const NO_RESEARCH: ResearchTally = { calls: 0, lastAt: null, lastOk: null };

/**
 * Research calls (UI-6d). They are recorded without a project and without a tenant, in the folder keyed `no-tenant__no-project`,
 * so this reads that one folder with the same bounded reader as a project's folder. The gather calls it LAST (snapshot.ts), after
 * every other section has taken its share of the allowance, so it can only use what is left: it never makes another section "not
 * read in full". Its root checks are the same as a project's (projectUsageOf), in the same order.
 */
export function researchUsageOf(sys: System, stateDir: string | null, nowMs: number, budget: Budget): ResearchUsage {
  if (stateDir === null) return { ok: false, reason: 'not read: no installation state folder can be established' };
  if (Number.isNaN(nowMs)) return { ok: false, reason: 'not read: the page clock could not be read' };
  try {
    const today = new Date(nowMs).toISOString().slice(0, 10);
    const usageRoot = join(stateDir, USAGE_SUBDIR);
    const nar = uiSystem(sys, [usageRoot], budget);
    const collector: ResearchCollector = { calls: 0, lastAt: null, lastOk: null };
    let project: UsageProject;
    try {
      project = researchFolderOf(sys, nar, usageRoot, today, budget, collector);
    } catch {
      project = emptyProject(NO_PROJECT, 'unread', failureOf(budget));
    }
    return { ok: true, project, research: project.state === 'read' ? { ...collector } : NO_RESEARCH };
  } catch {
    const why = failureOf(budget);
    return { ok: false, reason: why.startsWith('not read') ? why : `not read: ${why}` };
  }
}

/** The no-project folder, with the same checks in the same order as projectUsageOf. */
function researchFolderOf(sys: System, nar: NarrowedSystem, usageRoot: string, today: string, budget: Budget, collector: ResearchCollector): UsageProject {
  const stop = spentReason(budget);
  if (stop !== null) return emptyProject(NO_PROJECT, 'unread', `not read in full: ${stop}`);
  const root = folderState(sys, usageRoot);
  const afterRoot = spentReason(budget);
  if (afterRoot !== null) return emptyProject(NO_PROJECT, 'unread', `not read in full: ${afterRoot}`);
  if (root.kind === 'nothing') return emptyProject(NO_PROJECT, 'absent');
  if (root.kind !== 'dir') return emptyProject(NO_PROJECT, 'unread', USAGE_FOLDER_NOT_PLAIN);
  return readProject(nar, join(usageRoot, projectKeyOf(null, NO_PROJECT)), NO_PROJECT, null, today, budget, collector);
}

/**
 * True when the usage section is not read in full: it is not ok, a project is unread, a day file is unread, lines were
 * skipped or are past the bound, a `.jsonl` name was ignored, or projects were left out. The page's pill turns amber on it.
 * An absent section (not identified, so the page is not read at all) is judged by the page's own checks, not here.
 */
export function usageIncomplete(section: UsageSection | undefined): boolean {
  if (section === undefined) return false;
  if (!section.ok) return true;
  return (
    section.omittedProjects > 0 ||
    section.projects.some((p) => p.state === 'unread' || p.unreadFiles > 0 || p.skipped > 0 || p.capped > 0 || p.ignored > 0)
  );
}

/** A recorded time as the owner reads it, in UTC, with the year: "27 Dec 2026, 08:05 UTC". */
export function utcStamp(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hh}:${mm} UTC`;
}

const outcomeWord = (ok: boolean | null): string => (ok === true ? 'ended without an error' : ok === false ? 'ended with an error' : 'outcome not recorded');

/** The text the tile always carries: what the figures are, and what they are not. */
export const USAGE_HONESTY =
  'This shows the last recorded call, not whether anything is working now. Only calls made through ProjectOS are recorded. Times are when a call started. Only the newest 7 day files of each project are looked at; anything that could not be read is listed above. Research calls are recorded without a project, so they are not shown here.';

function projectBlock(p: UsageProject): string {
  const name = `<b>${shown(p.projectId)}</b>`;
  if (p.state === 'unread') return `<span>${name}: not read (${shown(p.reason)})</span>`;
  const partial = p.unreadFiles + p.skipped + p.capped + p.ignored > 0;
  const roles = p.last.map((r) => {
    if (r.at === null) return `${r.label}: ${partial ? 'none found in what was read' : 'not recorded'}`;
    return `${r.label}: ${partial ? 'latest found' : 'last recorded call'} ${utcStamp(r.at)} (${outcomeWord(r.ok)})`;
  });
  const facts = [
    p.unreadFiles > 0 ? `${p.unreadFiles} record file(s) could not be read in full (unreadable, a link, or over 1 MiB)` : '',
    p.skipped > 0 ? `${p.skipped} line(s) skipped: not a usage record, or no UTC time` : '',
    p.capped > 0 ? `${p.capped} line(s) past the ${USAGE_LINES_PER_FILE}-line bound, not read` : '',
    p.ignored > 0 ? `${p.ignored} file(s) ignored: not a day file up to today` : '',
    p.leftOut > 0 ? `${p.leftOut} line(s) left out: they name no project of this name` : '',
  ].filter((f) => f !== '');
  const lead = partial ? ['Not read in full, so every figure is a lower bound.'] : [];
  const today = `Calls recorded today (UTC): ${partial ? 'at least ' : ''}${p.today}`;
  return `<span>${name}<br>${[...lead, ...roles, today, ...facts].map((l) => shown(l)).join('<br>')}</span>`;
}

/** The page's "Latest AI work" tile. Absent section: the page could not identify its checkout, so nothing is read. */
export function usageTile(section: UsageSection | undefined): string {
  let body: string;
  if (section === undefined) body = shown('not read: this page could not identify its checkout');
  else if (!section.ok) body = shown(section.reason);
  else {
    const blocks = section.projects.map(projectBlock).join('<br><br>');
    const omitted = section.omittedProjects > 0 ? `<br>${shown(`${section.omittedProjects} project(s) past the limit of ${USAGE_PROJECTS} were left out`)}` : '';
    body = blocks + omitted;
  }
  return `<div class="tile"><strong class="word">Latest AI work</strong><span>${body}</span><span>${shown(USAGE_HONESTY)}</span></div>`;
}
