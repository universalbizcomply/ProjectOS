/**
 * "Latest AI work" on the owner's page (UI-3b): the last RECORDED model call per role, and the calls recorded today, for
 * the page's own project and each `--status` project of the SAME tenant. READ-ONLY: it lists and reads the named usage
 * folders through the page's narrowed System, and writes nothing and starts no process.
 *
 * WHAT IS READ, AND THE BOUNDS. For each project, its usage folder `<tenant>__<project>` under the installation state
 * folder: the newest USAGE_DAY_FILES day files (dated files by name, newest first), at most USAGE_LINES_PER_FILE lines of
 * each file, and a file of at most 1 MiB. Every byte is charged to the page's one read allowance for the refresh. At most
 * USAGE_PROJECTS projects are read. No other tenant's folder is listed or read, and nothing outside the usage root is.
 *
 * WHAT IS NOT SAID. A record is the START time of a call and whether it succeeded, as the record says. Only calls made
 * through ProjectOS are recorded, so the tile never claims that nothing is working now. Lines that are not usage records,
 * or that lie past the line bound, are counted as skipped; a file that cannot be read is counted; nothing is guessed.
 */
import { join } from 'node:path';
import type { System } from '../system.js';
import { USAGE_SUBDIR, projectKeyOf } from '../usage/location.js';
import type { UsageRole } from '../usage/record.js';
import { parseUsageLine } from '../usage/summary.js';
import { Budget, folderState, MAX_READ_BYTES, uiSystem, type NarrowedSystem } from './narrow.js';
import { shown } from './text.js';

/** Day files read per project: the newest seven. */
export const USAGE_DAY_FILES = 7;
/** Lines parsed per file. A line past this is counted as skipped, never parsed. */
export const USAGE_LINES_PER_FILE = 20_000;
/** Projects read on the page: the bound project and up to five `--status` projects. */
export const USAGE_PROJECTS = 6;

const ROLES: readonly { readonly role: UsageRole; readonly label: string }[] = [
  { role: 'implementer', label: 'Builder' },
  { role: 'reviewer', label: 'Reviewer' },
  { role: 'researcher', label: 'Researcher' },
];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.jsonl$/;

/** A project to read, or why it is not read (a project not registered for this tenant). */
export interface UsageTarget {
  readonly projectId: string;
  readonly unread: string | null;
}

export interface RoleLast {
  readonly label: string;
  /** The start time of the newest recorded call of this role, as the record has it; null when none is recorded. */
  readonly at: string | null;
  readonly ok: boolean | null;
}

export interface UsageProject {
  readonly projectId: string;
  /** `read`: its folder was read. `absent`: no usage folder yet. `unread`: not read in full, for `reason`. */
  readonly state: 'read' | 'absent' | 'unread';
  readonly reason: string;
  readonly last: readonly RoleLast[];
  readonly today: number;
  /** Lines that are not usage records, or lie past the line bound: skipped and counted. */
  readonly skipped: number;
  /** Records in these folders that name no project of this name: left out and counted. */
  readonly leftOut: number;
  readonly unreadFiles: number;
}

export type UsageSection = { readonly ok: true; readonly projects: readonly UsageProject[] } | { readonly ok: false; readonly reason: string };

const emptyProject = (projectId: string, state: UsageProject['state'], reason = ''): UsageProject => ({
  projectId,
  state,
  reason,
  last: ROLES.map(({ label }) => ({ label, at: null, ok: null })),
  today: 0,
  skipped: 0,
  leftOut: 0,
  unreadFiles: 0,
});

/** The day files to read, newest first: dated files by name (a date sorts as text), then the undated file. */
function dayFilesNewestFirst(names: readonly string[]): string[] {
  const dated = names.filter((n) => DAY_FILE.test(n)).sort().reverse();
  return [...dated, ...names.filter((n) => n === 'undated.jsonl')].slice(0, USAGE_DAY_FILES);
}

/** One project's usage folder, read within the bounds. A spent allowance makes the project unread, never partial. */
function readProject(nar: NarrowedSystem, usageRoot: string, projectId: string, tenant: string, today: string, budget: Budget): UsageProject {
  const key = projectKeyOf(tenant, projectId);
  const dir = join(usageRoot, key);
  const st = nar.fileState(dir);
  if (st.kind === 'nothing') return emptyProject(projectId, 'absent');
  if (st.kind !== 'dir') return emptyProject(projectId, 'unread', 'its usage folder is a link, a junction or not a folder, so it is not read');
  let names: readonly string[];
  try {
    names = nar.sys.listDir(dir);
  } catch {
    return emptyProject(projectId, 'unread', budget.spentReason() ?? 'its usage folder could not be listed');
  }
  let skipped = 0;
  let leftOut = 0;
  let unreadFiles = 0;
  let todayCount = 0;
  const latest = new Map<UsageRole, { readonly at: number; readonly iso: string; readonly ok: boolean | null }>();
  for (const name of dayFilesNewestFirst(names)) {
    const path = join(dir, name);
    const file = nar.fileState(path);
    if (file.kind !== 'file' || file.links !== 1 || file.size > MAX_READ_BYTES) {
      unreadFiles += 1;
      continue;
    }
    const text = nar.sys.readText(path);
    if (text === null) {
      unreadFiles += 1;
      continue;
    }
    let lines = 0;
    for (const line of text.split(/\r?\n/)) {
      if (line.trim() === '') continue;
      lines += 1;
      const rec = lines > USAGE_LINES_PER_FILE ? null : parseUsageLine(line);
      if (rec === null) {
        skipped += 1;
        continue;
      }
      if (rec.projectKey !== key) {
        leftOut += 1;
        continue;
      }
      if (rec.ts.slice(0, 10) === today) todayCount += 1;
      const at = Date.parse(rec.ts);
      const prior = latest.get(rec.role);
      if (!Number.isNaN(at) && (prior === undefined || at > prior.at)) latest.set(rec.role, { at, iso: rec.ts, ok: rec.ok ?? null });
    }
  }
  budget.checkTime();
  const spent = budget.spentReason();
  if (spent !== null) return emptyProject(projectId, 'unread', `not read in full: ${spent}`);
  return {
    projectId,
    state: 'read',
    reason: '',
    last: ROLES.map(({ role, label }) => {
      const l = latest.get(role);
      return { label, at: l?.iso ?? null, ok: l?.ok ?? null };
    }),
    today: todayCount,
    skipped,
    leftOut,
    unreadFiles,
  };
}

/**
 * The usage section for the given targets. The usage root is judged once; a root that is absent means nothing is recorded,
 * and a root that is a link or a junction means nothing under it is read. Targets past USAGE_PROJECTS are not read.
 */
export function usageSectionOf(sys: System, stateDir: string | null, targets: readonly UsageTarget[], tenant: string, nowMs: number, budget: Budget): UsageSection {
  if (stateDir === null) return { ok: false, reason: 'not read: no installation state folder can be established' };
  const usageRoot = join(stateDir, USAGE_SUBDIR);
  const root = folderState(sys, usageRoot);
  const nar = uiSystem(sys, [usageRoot], budget);
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const projects = targets.slice(0, USAGE_PROJECTS).map((t): UsageProject => {
    if (t.unread !== null) return emptyProject(t.projectId, 'unread', t.unread);
    if (root.kind === 'nothing') return emptyProject(t.projectId, 'absent');
    if (root.kind !== 'dir') return emptyProject(t.projectId, 'unread', 'the usage folder is a link, a junction or not a folder, so it is not read');
    return readProject(nar, usageRoot, t.projectId, tenant, today, budget);
  });
  return { ok: true, projects };
}

/** A recorded time as the owner reads it, in UTC: "26 Dec, 22:36 UTC". */
export function utcStamp(iso: string): string {
  const d = new Date(iso);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${hh}:${mm} UTC`;
}

const outcomeWord = (ok: boolean | null): string => (ok === true ? 'succeeded' : ok === false ? 'failed' : 'outcome not recorded');

/** The text the tile always carries: what the figures are, and what they are not. */
export const USAGE_HONESTY =
  'This shows the last recorded call, not whether anything is working now. Only calls made through ProjectOS are recorded. Times are when a call started. The newest 7 days of records are read for each project.';

function projectBlock(p: UsageProject): string {
  if (p.state === 'unread') return `<span><b>${shown(p.projectId)}</b>: not read (${shown(p.reason)})</span>`;
  const lines = [
    ...p.last.map((r) => (r.at === null ? `${shown(r.label)}: not recorded` : `${shown(r.label)}: last recorded call ${utcStamp(r.at)} (${outcomeWord(r.ok)})`)),
    `Calls recorded today: ${p.today}`,
    ...(p.skipped > 0 ? [`${p.skipped} line(s) could not be read and were skipped`] : []),
    ...(p.unreadFiles > 0 ? [`${p.unreadFiles} record file(s) could not be read`] : []),
    ...(p.leftOut > 0 ? [`${p.leftOut} line(s) left out: they name no project of this name`] : []),
  ];
  return `<span><b>${shown(p.projectId)}</b><br>${lines.join('<br>')}</span>`;
}

/** The page's "Latest AI work" tile. Absent section: the page could not identify its checkout, so nothing is read. */
export function usageTile(section: UsageSection | undefined): string {
  const body =
    section === undefined
      ? 'not read: this page could not identify its checkout'
      : !section.ok
        ? shown(section.reason)
        : section.projects.map(projectBlock).join('<br><br>');
  return `<div class="tile"><strong class="word">Latest AI work</strong><span>${body}</span><span>${USAGE_HONESTY}</span></div>`;
}
