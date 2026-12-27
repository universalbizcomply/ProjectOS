/**
 * The page's DATA, gathered once from the checkout and the installation, and nothing else. Every source that cannot
 * be read becomes an explicit "unavailable" (or "not recorded") answer; none becomes an empty list (UI-1 item E,
 * invariant 5, item D). Reads go only through `uiSystem` (containment and narrowed git, see narrow.ts).
 *
 * The page renders a snapshot; it never reads anything itself. Card decisions and expiry are the store's and the
 * core's; this module only passes them on.
 */
import { inbox as core, isProjectId } from '@projectos/core';
import { readPlatformStop, type PlatformStopRead } from '../loop/platformStop.js';
import { readInstallationRegistries } from '../governedContext.js';
import { loadAllCards } from '../inboxStore.js';
import type { System } from '../system.js';
import { join } from '../context.js';
import { uiSystem } from './narrow.js';
import { inertPlain } from './text.js';

export const MAX_OWN_PROJECTS = 12;
const MAX_BLOCKERS = 20;
const MAX_STATE_BYTES = 512 * 1024;

export type ProjectStatusKey = 'done' | 'in-flight' | 'blocked' | 'waiting' | 'unknown';

export interface PendingApproval {
  readonly id: string;
  readonly requestedAt: string | null;
  readonly what: string;
}

export interface ProjectStatus {
  readonly projectId: string;
  readonly status: ProjectStatusKey;
  /** The status as the state file records it, shown beside the plain label. Null when the file does not say. */
  readonly rawStatus: string | null;
  /** The recorded `lastUpdated`, or null: shown as "not recorded" and never replaced by an invented time. */
  readonly since: string | null;
  readonly blockers: readonly string[];
  readonly pending: readonly PendingApproval[];
  /** Why the status is what it is, in plain words, when it is not a plain reading of the file. */
  readonly note: string;
}

export interface OwnProject {
  readonly projectId: string;
  readonly domain: string;
  readonly governedRoot: string;
  readonly rootPresent: boolean;
  /** The branch or HEAD read from git, or null when it was not read. */
  readonly head: string | null;
  readonly headNote: string;
}

export interface UiSnapshot {
  readonly asOf: string;
  readonly stop: PlatformStopRead;
  readonly checkout: { readonly ok: true; readonly tenant: string; readonly project: string } | { readonly ok: false; readonly reason: string };
  readonly integrity: { readonly ok: true } | { readonly ok: false; readonly reason: string };
  /** Every card of the tenant, as the store returned them; empty whenever the store is not readable. */
  readonly cards: readonly core.DecisionCard[];
  readonly projects: readonly ProjectStatus[];
  readonly ownProjects: { readonly ok: true; readonly projects: readonly OwnProject[] } | { readonly ok: false; readonly reason: string };
}

export interface GatherInput {
  readonly sys: System;
  /** The checkout this page is served for. Never taken from a request. */
  readonly root: string;
  /** The platform-stop state directory, or null when it cannot be established. */
  readonly stateDir: string | null;
  /** The checkout's tenant and project, from the installation registry. */
  readonly identity: () => { readonly tenant: string; readonly project: string } | { readonly problem: string };
  /** The installation folder that holds the committed tenant registry. */
  readonly installRoot: string;
}

function parseObject(text: string | null): Record<string, unknown> | null {
  if (text === null || text.length > MAX_STATE_BYTES) return null;
  try {
    const v: unknown = JSON.parse(text);
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX_BLOCKERS) : []);

function listedOrNull(sys: System, dir: string, root: string): string[] | null {
  try {
    return [...uiSystem(sys, root).sys.listDir(dir)].sort();
  } catch {
    return null;
  }
}

/** The status of the checkout's project, from its machine-readable state files only. */
function projectStatuses(sys: System, root: string, project: string): ProjectStatus[] {
  const narrowed = uiSystem(sys, root).sys;
  const dir = join(root, '.projectops');
  const names = listedOrNull(sys, dir, root);
  if (names === null) {
    return [{ projectId: project, status: 'unknown', rawStatus: null, since: null, blockers: [], pending: [], note: 'not recorded: the project folder could not be read' }];
  }
  const states = names.filter((n) => /^current-state-.*\.json$/.test(n));
  let chosen: Record<string, unknown> | null = null;
  let unreadable = false;
  for (const name of states) {
    const obj = parseObject(narrowed.readText(join(dir, name)));
    if (obj === null) {
      unreadable = true;
      continue;
    }
    if (obj['projectId'] !== project) continue;
    const when = typeof obj['lastUpdated'] === 'string' ? obj['lastUpdated'] : '';
    const best = chosen === null ? '' : typeof chosen['lastUpdated'] === 'string' ? chosen['lastUpdated'] : '';
    if (chosen === null || when > best) chosen = obj;
  }
  const approvalNames = listedOrNull(sys, join(dir, 'approvals'), root) ?? [];
  const pending: PendingApproval[] = [];
  for (const name of approvalNames.filter((n) => n.endsWith('.json'))) {
    const a = parseObject(narrowed.readText(join(dir, 'approvals', name)));
    if (a === null || a['state'] !== 'pending') continue;
    const requestedAt = typeof a['requestedAt'] === 'string' && core.utcInstantMs(a['requestedAt']) !== null ? a['requestedAt'] : null;
    const what = typeof a['summary'] === 'string' ? a['summary'] : typeof a['action'] === 'string' ? a['action'] : 'an approval request';
    pending.push({ id: typeof a['id'] === 'string' ? a['id'] : name, requestedAt, what });
  }
  if (chosen === null) {
    return [
      {
        projectId: project,
        status: 'unknown',
        rawStatus: null,
        since: null,
        blockers: [],
        pending,
        note: unreadable ? 'not recorded: a state file could not be read' : 'not recorded: no state file names this project',
      },
    ];
  }
  const rawStatus = typeof chosen['currentStatus'] === 'string' ? chosen['currentStatus'] : null;
  const blockers = [...strings(chosen['blockedPhases']), ...strings(chosen['currentBlockers'])].slice(0, MAX_BLOCKERS);
  const since = typeof chosen['lastUpdated'] === 'string' && core.utcInstantMs(chosen['lastUpdated']) !== null ? chosen['lastUpdated'] : null;
  const active = typeof chosen['activePhase'] === 'string' ? chosen['activePhase'] : null;
  let status: ProjectStatusKey;
  let note = '';
  if (rawStatus !== null && /^(complete|completed|done)$/i.test(rawStatus)) status = 'done';
  else if (blockers.length > 0) status = 'blocked';
  else if (pending.length > 0) status = 'waiting';
  else if (active !== null) status = 'in-flight';
  else {
    status = 'unknown';
    note = rawStatus === null ? 'not recorded: the state file gives no status' : 'the state file gives a status but no active phase';
  }
  return [{ projectId: project, status, rawStatus, since, blockers, pending, note }];
}

function ownProjectsOf(sys: System, installRoot: string, tenant: string): { ok: true; projects: OwnProject[] } | { ok: false; reason: string } {
  // The committed registry is read through git (`committedBytes`), so the installation is read through the same narrowed
  // System as the checkout: the same read-only subcommands, no repository filters, no external programs.
  const reg = readInstallationRegistries(uiSystem(sys, installRoot).sys, installRoot);
  if (!reg.ok) return { ok: false, reason: 'the installation tenant registry could not be read' };
  const projects: OwnProject[] = [];
  // ONLY THE CHECKOUT'S OWN TENANT (D4). Every other tenant's entries are dropped here, before anything is read.
  for (const p of reg.registry.projects.filter((e) => e.tenant === tenant).slice(0, MAX_OWN_PROJECTS)) {
    const present = sys.exists(p.governedRoot);
    let head: string | null = null;
    let headNote = 'not read';
    if (present && sys.exists(join(p.governedRoot, '.git'))) {
      const r = uiSystem(sys, p.governedRoot).sys.exec('git', ['-C', p.governedRoot, 'rev-parse', '--abbrev-ref', 'HEAD']);
      if (r.code === 0 && r.stdout.trim() !== '') {
        head = r.stdout.trim().slice(0, 120);
        headNote = 'read from git';
      } else {
        headNote = 'git did not answer';
      }
    } else if (!present) {
      headNote = 'the folder is not on this computer';
    } else {
      headNote = 'the folder is not a git checkout';
    }
    projects.push({ projectId: p.projectId, domain: p.domain, governedRoot: p.governedRoot, rootPresent: present, head, headNote });
  }
  return { ok: true, projects };
}

/** Gather the whole snapshot. Never throws: every failure is an explicit state in the result. */
export function gatherSnapshot(input: GatherInput): UiSnapshot {
  const asOf = input.sys.now();
  const stop = readPlatformStop(input.sys, input.stateDir);
  let who: { tenant: string; project: string } | null = null;
  let checkout: UiSnapshot['checkout'];
  try {
    const found = input.identity();
    if ('problem' in found) checkout = { ok: false, reason: inertPlain(found.problem).slice(0, 300) };
    else if (typeof found.tenant === 'string' && typeof found.project === 'string' && isProjectId(found.project)) {
      who = { tenant: found.tenant, project: found.project };
      checkout = { ok: true, tenant: found.tenant, project: found.project };
    } else checkout = { ok: false, reason: 'this checkout is not identified by the installation' };
  } catch {
    checkout = { ok: false, reason: 'the checkout could not be identified' };
  }

  let integrity: UiSnapshot['integrity'] = { ok: true };
  let cards: readonly core.DecisionCard[] = [];
  let projects: readonly ProjectStatus[] = [];
  let ownProjects: UiSnapshot['ownProjects'] = { ok: false, reason: 'not read: this checkout is not identified' };

  if (who === null) {
    integrity = { ok: false, reason: 'the inbox is not read because this checkout is not identified' };
  } else {
    try {
      const all = loadAllCards(uiSystem(input.sys, input.root).sys, input.root, who.tenant);
      if (all.ok) cards = all.value;
      else integrity = { ok: false, reason: inertPlain(all.error).slice(0, 400) };
    } catch (error) {
      integrity = { ok: false, reason: `the inbox could not be read (${inertPlain((error as Error)?.message ?? 'unknown').slice(0, 160)})` };
    }
    try {
      projects = projectStatuses(input.sys, input.root, who.project);
    } catch {
      projects = [{ projectId: who.project, status: 'unknown', rawStatus: null, since: null, blockers: [], pending: [], note: 'not recorded: the project state could not be read' }];
    }
    try {
      ownProjects = ownProjectsOf(input.sys, input.installRoot, who.tenant);
    } catch {
      ownProjects = { ok: false, reason: 'the installation tenant registry could not be read' };
    }
  }

  // A store that is not readable shows NO cards. The cards already gathered are dropped, not shown beside the refusal.
  if (!integrity.ok) cards = [];
  return { asOf, stop, checkout, integrity, cards, projects, ownProjects };
}
