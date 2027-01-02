/**
 * The page's DATA, gathered once from the checkout and the installation, and nothing else. Every source that cannot be
 * read becomes an explicit "unavailable" or "not recorded" answer; none becomes an empty list (UI-1 item E, invariants 7,
 * 9, 11). Every read goes through a narrowed System (narrow.ts) and every identity fact through identity.ts.
 *
 * The page renders a snapshot; it reads nothing itself. Card decisions and expiry are the store's and the core's; this
 * module only passes them on.
 */
import { inbox as core, parseProjectConfig } from '@projectos/core';
import { configPath, join } from '../context.js';
import type { TenantSource } from '../installation/tenantRegistry.js';
import type { InstallationRegistries } from '../governedContext.js';
import { loadAllCards } from '../inboxStore.js';
import type { System } from '../system.js';
import { Budget, DEFAULT_LIMITS, folderState, gitIn, uiSystem, type GatherLimits, type NarrowedSystem } from './narrow.js';
import { deriveIdentity, realRegisteredFolder, type Identity } from './identity.js';
import { bindCheckout } from '../governedContext.js';
import { runOf, type RunOutcome } from './run.js';
import { inertPlain } from './text.js';
import { researchUsageOf, usageSectionOf, type UsageSection, type UsageTarget } from './usage.js';
import { costsSectionOf, NOT_BOUND, NOT_REAL_CHECKOUT, NOT_REGISTERED, OTHER_TENANT, type CostsSection, type RootOf } from './costs.js';
import { activitySectionOf, type ActivitySection } from './activity.js';
import { workersSectionOf, type WorkersSection } from './workers.js';
import { connectorsSectionOf, type ConnectorsSection } from './connectors.js';
import { researchSectionOf, type ResearchSection } from './research.js';
import { newestNotes, NOTES_UNREADABLE, NoteTail, readNotes, type NoteRecord, type NotesRead } from '../notes/noteStore.js';

type IdentityOk = Extract<Identity, { readonly ok: true }>;

/** Own-tenant projects written out on the page. Kept as a name for the tests and the page; the limit lives in narrow.ts. */
export const MAX_OWN_PROJECTS = DEFAULT_LIMITS.ownProjects;
const MAX_BLOCKERS = 20;
/** An approval record is a few lines. A file this large is not one the page reads. */
const APPROVAL_BYTES = 64 * 1024;
const APPROVAL_STATES: ReadonlySet<string> = new Set(['pending', 'approved', 'rejected']);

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
  /** The recorded `lastUpdated`, validated as an instant, or null: shown as "not recorded" and never replaced by an invented time. */
  readonly since: string | null;
  readonly blockers: readonly string[];
  /** Pending approvals the owner MUST decide (gated or prohibited), up to the page's limit. */
  readonly waiting: readonly PendingApproval[];
  readonly waitingTotal: number;
  /** Pending approvals that are neither gated nor prohibited: pending, but not waiting for the owner. Up to the limit. */
  readonly pendingOther: readonly PendingApproval[];
  readonly pendingOtherTotal: number;
  /** What could not be read, in plain words. Never silently dropped. */
  readonly problems: readonly string[];
  /** Why the status is what it is, in plain words, when it is not a plain reading of the state file. */
  readonly note: string;
  /** True for a project the owner ASKED for with --status (UI-2a N13, M11): an unread one makes the page amber. */
  readonly requested?: boolean;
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

export type OwnProjectsResult = { readonly ok: true; readonly projects: readonly OwnProject[]; readonly total: number } | { readonly ok: false; readonly reason: string };

/** The owner's notes as the page reads them: the newest, or the one plain line when the store cannot be read in full. */
export type NotesOutcome = { readonly ok: true; readonly newest: readonly NoteRecord[]; readonly total: number } | { readonly ok: false; readonly reason: string };

export interface UiSnapshot {
  readonly checkout: { readonly ok: true; readonly tenant: string; readonly project: string } | { readonly ok: false; readonly reason: string };
  readonly integrity: { readonly ok: true } | { readonly ok: false; readonly reason: string };
  /** Every card of the tenant, as the store returned them; empty whenever the store is not readable. */
  readonly cards: readonly core.DecisionCard[];
  readonly projects: readonly ProjectStatus[];
  readonly ownProjects: OwnProjectsResult;
  /** The current run, from the work record, or why it is not shown. Never a status of the state file. */
  readonly run: RunOutcome;
  /** The owner's notes, read through the same read-only path. Never counted as decisions (UI-2a N8). */
  readonly notes: NotesOutcome;
  /** The latest recorded AI work per role, for the page's project and its same-tenant status projects (UI-3b). */
  readonly usage?: UsageSection;
  /** The Costs section (UI-6a): the AI work and the metered ledger as recorded, per project. Absent when not identified. */
  readonly costs?: CostsSection;
  /** The Activity section (UI-6b): the decision, run start and note records of this checkout as recorded. Absent when not identified. */
  readonly activity?: ActivitySection;
  /** The Workers section (UI-6c): the workers of this checkout's configuration on disk, with their recorded calls. */
  readonly workers?: WorkersSection;
  /** The Connectors section (UI-6d): the connectors of this checkout's connector registry, as the file is on disk. */
  readonly connectors?: ConnectorsSection;
  /** The Research Centre section (UI-6d): the research call records read from the no-project usage folder, last in the gather. */
  readonly research?: ResearchSection;
}

export interface GatherInput {
  /** The raw System. Used only through the narrowed Systems and read-only folder checks. */
  readonly sys: System;
  /** The checkout this page is served for. Never taken from a request. */
  readonly root: string;
  /** The installation folder (committed registries) and the state folder (owner receipt, platform stop). */
  readonly source: TenantSource;
  /** Limits for this gather. Tests lower them; the page uses the defaults. */
  readonly limits?: Partial<GatherLimits>;
  /** The clock the gather's time allowance is measured by. The page passes its own; the default is the process clock. */
  readonly clock?: () => number;
  /**
   * Other projects of THIS checkout's tenant whose status the page also reads, from their registered folders (UI-2a N13).
   * Read-only, bounded, on the one request budget. A project of another tenant, or one without a plain real folder, is
   * never read. Empty by default.
   */
  readonly statusFor?: readonly string[];
  /** The tail of the note store this page has seen (UI-2a M3). The page passes its own; absent, a fresh one is used. */
  readonly noteTail?: NoteTail;
}

function objectOf(text: string | null): Record<string, unknown> | null {
  if (text === null) return null;
  try {
    const v: unknown = JSON.parse(text);
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

interface ReadApproval {
  readonly id: string;
  readonly state: string;
  readonly gated: boolean;
  readonly prohibited: boolean;
  readonly requestedAt: string | null;
  readonly what: string;
}

/** An approval record, judged: the fields the page relies on must have their types. Anything else is unreadable. */
function approvalOf(name: string, obj: Record<string, unknown> | null): ReadApproval | null {
  if (obj === null) return null;
  const state = obj['state'];
  if (typeof state !== 'string' || !APPROVAL_STATES.has(state)) return null;
  const gated = obj['gated'];
  const prohibited = obj['prohibited'];
  if (typeof gated !== 'boolean' || typeof prohibited !== 'boolean') return null;
  const requestedAt = typeof obj['requestedAt'] === 'string' && core.utcInstantMs(obj['requestedAt']) !== null ? obj['requestedAt'] : null;
  const what = typeof obj['action'] === 'string' ? obj['action'] : typeof obj['summary'] === 'string' ? obj['summary'] : 'an approval request';
  const id = typeof obj['id'] === 'string' ? obj['id'] : name;
  return { id, state, gated, prohibited, requestedAt, what };
}

/** The configured current-state record, or the reason it is not recorded. `state` is null whenever it could not be read. */
interface CurrentState {
  readonly state: Record<string, unknown> | null;
  readonly note: string;
}

function currentStateOf(nar: NarrowedSystem, root: string, project: string, limits: GatherLimits, problems: string[]): CurrentState {
  const none = (note: string, problem?: string): CurrentState => {
    if (problem !== undefined) problems.push(problem);
    return { state: null, note };
  };
  const cfgJson = objectOf(nar.sys.readText(configPath(root)));
  const cfg = cfgJson === null ? null : parseProjectConfig(cfgJson);
  if (cfg === null || !cfg.ok) return none('not recorded: the project configuration could not be read');
  const declared = cfg.value.planMemory?.currentStatePath;
  if (declared === undefined) return none('not recorded: this project declares no current-state file');
  const parts = declared.split(/[\\/]/);
  if (parts.some((p) => p === '' || p === '.' || p === '..' || p.includes(':'))) {
    return none('not recorded: the declared current-state path is not a path inside the project');
  }
  const statePath = join(root, ...parts);
  const st = nar.fileState(statePath);
  if (st.kind === 'nothing') return none('not recorded: the declared current-state file does not exist');
  if (st.kind !== 'file' || st.links !== 1) {
    return none('not recorded: the declared current-state file is a link, a junction or shared with another name', 'the current-state file could not be read');
  }
  if (st.size > limits.stateBytes) return none('not recorded: the declared current-state file is larger than this page reads', 'the current-state file is too large to read');
  const state = objectOf(nar.sys.readText(statePath));
  if (state === null) return none('not recorded: the declared current-state file could not be read', 'the current-state file is not a readable record');
  if (state['projectId'] !== project) return none('not recorded: the declared current-state file names another project');
  return { state, note: '' };
}

interface ReadApprovals {
  readonly read: readonly ReadApproval[];
  /** False when the folder or a file of it could not be read in full: then nothing can say nothing waits for the owner. */
  readonly complete: boolean;
  readonly unreadable: number;
}

/**
 * Every approval of this project that can be read. Read whatever the state of the current-state file: a missing or
 * unreadable state file does not hide readable pending approvals (UI-1 item R5).
 */
function approvalsOf(nar: NarrowedSystem, root: string, limits: GatherLimits, problems: string[]): ReadApprovals {
  const dir = join(root, '.projectops', 'approvals');
  let complete = true;
  let names: string[] = [];
  try {
    names = [...nar.sys.listDir(dir)].sort();
  } catch {
    complete = false;
    problems.push('the approvals folder could not be read');
  }
  const files = names.filter((n) => n.endsWith('.json'));
  if (complete && files.length > limits.approvalFiles) {
    complete = false;
    problems.push(`the approvals folder holds ${files.length} files, more than this page reads (${limits.approvalFiles})`);
  }
  const read: ReadApproval[] = [];
  let unreadable = 0;
  if (complete) {
    for (const name of files) {
      const path = join(dir, name);
      const s = nar.fileState(path);
      const a = s.kind === 'file' && s.links === 1 && s.size <= APPROVAL_BYTES ? approvalOf(name, objectOf(nar.sys.readText(path))) : null;
      if (a === null) unreadable += 1;
      else read.push(a);
    }
  }
  if (unreadable > 0) problems.push(`${unreadable} approval file(s) could not be read`);
  return { read, complete, unreadable };
}

/** A project status that says the page could not read it, with the plain reason. Never a status the page did not read. */
function unreadStatus(project: string, note: string): ProjectStatus {
  return { projectId: project, status: 'unknown', rawStatus: null, since: null, blockers: [], waiting: [], waitingTotal: 0, pendingOther: [], pendingOtherTotal: 0, problems: [], note };
}

/** The checkout's project status, from the CONFIGURED current-state file only (never by comparing timestamps across files). */
export function projectStatusOf(nar: NarrowedSystem, root: string, project: string, limits: GatherLimits = DEFAULT_LIMITS): ProjectStatus {
  const problems: string[] = [];
  const current = currentStateOf(nar, root, project, limits, problems);
  const approvals = approvalsOf(nar, root, limits, problems);

  const pending = approvals.read.filter((a) => a.state === 'pending');
  const waiting = pending.filter((a) => a.gated || a.prohibited);
  const other = pending.filter((a) => !(a.gated || a.prohibited));
  const entry = (a: ReadApproval): PendingApproval => ({ id: a.id, requestedAt: a.requestedAt, what: a.what });
  const listed = {
    waiting: waiting.slice(0, limits.pendingShown).map(entry),
    waitingTotal: waiting.length,
    pendingOther: other.slice(0, limits.pendingShown).map(entry),
    pendingOtherTotal: other.length,
    problems,
  };

  const state = current.state;
  if (state === null) {
    // No readable current state: the status is not recorded, whatever the approvals say. The approvals are still shown.
    return { projectId: project, status: 'unknown', rawStatus: null, since: null, blockers: [], ...listed, note: current.note };
  }

  const rawStatus = typeof state['currentStatus'] === 'string' ? state['currentStatus'] : null;
  const since = typeof state['lastUpdated'] === 'string' && core.utcInstantMs(state['lastUpdated']) !== null ? state['lastUpdated'] : null;
  const blockers = [...strings(state['blockedPhases']), ...strings(state['currentBlockers'])].slice(0, MAX_BLOCKERS);
  const active = typeof state['activePhase'] === 'string' ? state['activePhase'] : null;
  let status: ProjectStatusKey;
  let note = '';
  if (rawStatus !== null && /^(complete|completed|done)$/i.test(rawStatus)) status = 'done';
  else if (blockers.length > 0) status = 'blocked';
  else if (waiting.length > 0) status = 'waiting';
  else if (active !== null || rawStatus === 'IN EXECUTION') status = 'in-flight';
  else {
    status = 'unknown';
    note = rawStatus === null ? 'not recorded: the state file gives no status' : 'the state file gives a status but no active phase';
  }
  // Without every approval read, nothing can say that nothing waits for the owner: so a status that would say so is not shown.
  if (!approvals.complete || approvals.unreadable > 0) {
    if (status === 'done' || status === 'in-flight' || status === 'unknown') {
      status = 'unknown';
      note = 'not recorded: approvals could not all be read, so whether anything waits for the owner is not known';
    }
  }
  return { projectId: project, status, rawStatus, since, blockers, ...listed, note };
}

/** One of this tenant's projects, read as far as the page can read it. Never a project of another tenant. */
function ownProjectOf(sys: System, p: { readonly projectId: string; readonly domain: string; readonly governedRoot: string }, budget: Budget): OwnProject {
  const base = { projectId: p.projectId, domain: p.domain, governedRoot: p.governedRoot };
  const folder = folderState(sys, p.governedRoot);
  if (folder.kind === 'nothing') return { ...base, rootPresent: false, head: null, headNote: 'the folder is not on this computer' };
  if (folder.kind !== 'dir') return { ...base, rootPresent: false, head: null, headNote: 'the folder is a link, a junction or not a folder, so it is not read' };
  if (!realRegisteredFolder(sys, p.governedRoot)) {
    return { ...base, rootPresent: true, head: null, headNote: 'the folder is not its own real checkout (a second spelling, a link, a pointer, or no plain git folder), so it is not read' };
  }
  const r = gitIn(uiSystem(sys, [p.governedRoot], budget), p.governedRoot, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (r.code === 0 && r.failure === undefined && r.stdout.trim() !== '') return { ...base, rootPresent: true, head: r.stdout.trim().slice(0, 120), headNote: 'read from git' };
  return { ...base, rootPresent: true, head: null, headNote: budget.spentReason() ?? 'git did not answer' };
}

function ownProjectsOf(sys: System, registries: InstallationRegistries, tenant: string, budget: Budget, limits: GatherLimits): OwnProjectsResult {
  // ONLY THE CHECKOUT'S OWN TENANT. Every other tenant's entries are dropped here, before anything is read. The registries
  // are the ones the identity check read and judged for this gather: they are not read a second time.
  const mine = registries.registry.projects.filter((e) => e.tenant === tenant);
  const projects = mine.slice(0, limits.ownProjects).map((p) => ownProjectOf(sys, p, budget));
  return { ok: true, projects, total: mine.length };
}

/**
 * The owner's notes, read through the checkout's narrowed (read-only) System. Any failure, a spent allowance included, is the
 * one plain line; a partial list is never returned (UI-2a N8).
 */
function notesSection(nar: NarrowedSystem, root: string, tenant: string, budget: Budget, tail: NoteTail): NotesOutcome {
  const unread: NotesOutcome = { ok: false, reason: NOTES_UNREADABLE };
  if (budget.spentReason() !== null) return unread;
  let read: NotesRead;
  try {
    read = readNotes(nar.sys, root, tenant, tail);
  } catch {
    return unread;
  }
  budget.checkTime();
  if (budget.spentReason() !== null) return unread;
  // The refusal's own line: a fixed phrase, or a broken file's name in the closed NNNNNN.json shape (UI-2a M4).
  return read.ok ? { ok: true, newest: newestNotes(read.notes), total: read.notes.length } : { ok: false, reason: read.reason };
}

/**
 * The status of OTHER projects of this checkout's tenant (N13), each from its registered folder. A project of another tenant is
 * dropped before anything is read; a folder that is not a plain real checkout is said to be not read, never read.
 */
function extraStatusSection(sys: System, id: IdentityOk, extra: readonly string[], limits: GatherLimits, budget: Budget): ProjectStatus[] {
  return extra.map((project) => ({ ...targetStatusOf(sys, id, project, limits, budget), requested: true }));
}

/**
 * The projects whose usage the page reads: the bound project, then each `--status` project. A project of ANOTHER tenant is
 * left out entirely (not read, not named), as its status row is; a project that is not registered is named as not read.
 */
function usageTargetsOf(id: IdentityOk, statusFor: readonly string[]): UsageTarget[] {
  const targets: UsageTarget[] = [{ projectId: id.project, unread: null }];
  for (const project of statusFor.filter((p) => p !== id.project)) {
    const named = id.registries.registry.projects.find((p) => p.projectId === project);
    if (named === undefined) targets.push({ projectId: project, unread: 'no project of that name is registered for this tenant' });
    else if (named.tenant === id.tenant) targets.push({ projectId: project, unread: null });
  }
  return targets;
}

/**
 * One requested project, read from its registered folder only after that folder is bound to its registry line (UI-2a M11):
 * the same binding the page makes for its own checkout (`bindCheckout`: the registry line, the repository and the tenant)
 * must hold before one byte of the project is read. A folder that does not bind is "not read", never read.
 */
function targetStatusOf(sys: System, id: IdentityOk, project: string, limits: GatherLimits, budget: Budget): ProjectStatus {
  const named = id.registries.registry.projects.find((p) => p.projectId === project);
  // A project of ANOTHER tenant is not read and not named on the page: its row says only that it belongs elsewhere.
  if (named !== undefined && named.tenant !== id.tenant) return unreadStatus('a project of another tenant', 'not read: it belongs to another tenant');
  if (named === undefined) return unreadStatus(project, 'not recorded: no project of that name is registered for this tenant');
  const before = budget.spentReason();
  if (before !== null) return unreadStatus(project, `not recorded: ${before}`);
  if (!realRegisteredFolder(sys, named.governedRoot)) return unreadStatus(project, 'not read: its folder is not its own real checkout, so it is not read');
  const target = uiSystem(sys, [named.governedRoot], budget);
  const bound = bindCheckout(target.sys, named.governedRoot, project, id.registries);
  if (!bound.ok || bound.binding.tenant !== id.tenant || bound.binding.projectId !== project) {
    return unreadStatus(project, 'not read: its checkout is not bound to this project in the registry (the repository does not match), so it is not read');
  }
  let status: ProjectStatus;
  try {
    status = projectStatusOf(target, named.governedRoot, project, limits);
  } catch {
    status = unreadStatus(project, 'not recorded: the project state could not be read');
  }
  budget.checkTime();
  const after = budget.spentReason();
  return after === null ? status : unreadStatus(project, `not recorded: ${after}`);
}

/** Gather the whole snapshot. Never throws: every failure is an explicit state in the result. */
export function gatherSnapshot(input: GatherInput): UiSnapshot {
  const limits: GatherLimits = { ...DEFAULT_LIMITS, ...(input.limits ?? {}) };
  const now = input.clock ?? (() => Date.now());
  const budget = new Budget(limits, now);
  const id = deriveIdentity({ sys: input.sys, root: input.root, source: input.source }, budget);
  if (!id.ok) {
    return {
      checkout: { ok: false, reason: inertPlain(id.reason).slice(0, 300) },
      integrity: { ok: false, reason: 'the inbox is not read because this checkout is not identified' },
      cards: [],
      projects: [],
      ownProjects: { ok: false, reason: id.registries === null ? inertPlain(id.reason).slice(0, 300) : 'not read: this checkout is not identified' },
      run: { kind: 'unavailable', reason: 'not read: this checkout is not identified' },
      notes: { ok: false, reason: NOTES_UNREADABLE },
    };
  }

  let integrity: UiSnapshot['integrity'] = { ok: true };
  let cards: readonly core.DecisionCard[] = [];
  try {
    const all = loadAllCards(id.checkout.sys, input.root, id.tenant);
    if (all.ok) cards = all.value;
    else integrity = { ok: false, reason: inertPlain(all.error).slice(0, 400) };
  } catch (error) {
    integrity = { ok: false, reason: `the inbox could not be read (${inertPlain((error as Error)?.message ?? 'unknown').slice(0, 160)})` };
  }
  // The elapsed-time allowance is checked when the inbox section completes (UI-1c C9, F6). A read the budget refused, anywhere in
  // the inbox, or a section that ran past the allowance, makes the inbox unavailable whatever the store answered: a partial
  // inbox is never shown as whole, and the reason says the allowance ran out, not that a record is damaged (UI-1 item R4, R8).
  budget.checkTime();
  const spent = budget.spentReason();
  if (spent !== null) integrity = { ok: false, reason: `the inbox could not be read in full: ${spent}` };
  if (!integrity.ok) cards = [];

  const own = statusSection(id.checkout, input.root, id.project, limits, budget);
  const extra = extraStatusSection(input.sys, id, (input.statusFor ?? []).filter((p) => p !== id.project), limits, budget);
  const run = runSection(id.checkout, input.root, id.project, limits, budget);
  const ownProjects = ownSection(input.sys, id.registries, id.tenant, limits, budget);
  const notes = notesSection(id.checkout, input.root, id.tenant, budget, input.noteTail ?? new NoteTail());
  const nowMs = Date.parse(input.sys.now());
  const targets = usageTargetsOf(id, input.statusFor ?? []);
  const usage = usageSectionOf(input.sys, input.source.stateDir, targets, id.tenant, nowMs, budget);
  const costs = costsSectionOf({
    targets,
    usage,
    nowMs,
    budget,
    bound: id.project,
    rootOf: (project) => rootOfProject(input.sys, id, input.root, project, budget),
  });
  // Activity is computed LAST, after costs (UI-6b): it takes the notes outcome above as read, and reads only this checkout.
  const activity = activitySectionOf({ nar: id.checkout, root: input.root, projectId: id.project, budget, notes });
  // Workers is computed LAST, after activity (UI-6c): it reads this checkout's configuration and takes the usage read above.
  const workers = workersSectionOf({ nar: id.checkout, root: input.root, projectId: id.project, budget, usage });
  // Connectors is computed after Workers (UI-6d): it takes the installation registries read above.
  const connectors = connectorsSectionOf({ nar: id.checkout, root: input.root, budget, registries: { actions: id.registries.actions, tenants: id.registries.registry } });
  // Research is computed LAST (UI-6d, PR139-02): it reads the no-project folder, so it takes only the allowance the sections above left,
  // and it can never make Costs, Activity, Workers or Connectors "not read in full".
  const research = researchSectionOf(researchUsageOf(input.sys, input.source.stateDir, nowMs, budget));

  return {
    checkout: { ok: true, tenant: id.tenant, project: id.project },
    integrity,
    cards,
    projects: [...own, ...extra],
    ownProjects,
    run,
    notes,
    usage,
    costs,
    activity,
    workers,
    connectors,
    research,
  };
}

/**
 * The folder the Costs section reads a project's ledger and configuration from. The page's own checkout is the narrowed System
 * it already has. Any other project is read only from its registered folder, after that folder is bound to its registry line
 * (the same binding as `targetStatusOf`, and the same reasons). A project of another tenant, or one not registered, is not read.
 * The binding reads files within the shared allowance: when the allowance is spent, before or during it, the answer is the
 * allowance's reason, never "not bound" (UI6A-G2: a folder that was not read has not been shown to be unbound).
 * Exported for its tests only; the gather is its one caller.
 */
export const rootOfProject: (sys: System, id: IdentityOk, root: string, project: string, budget: Budget) => ReturnType<RootOf> = (sys, id, root, project, budget) => {
  if (project === id.project) return { ok: true, nar: id.checkout, root };
  const spent = (): string | null => {
    budget.checkTime();
    return budget.spentReason();
  };
  const before = spent();
  if (before !== null) return { ok: false, reason: `not read in full: ${before}` };
  const named = id.registries.registry.projects.find((p) => p.projectId === project);
  if (named === undefined) return { ok: false, reason: NOT_REGISTERED };
  if (named.tenant !== id.tenant) return { ok: false, reason: OTHER_TENANT };
  const real = realRegisteredFolder(sys, named.governedRoot);
  // UI6A-G8: the allowance is checked right after the look, before its answer is judged. A look that ran past the allowance
  // may return "not a real checkout" for a reason of the clock, so the allowance's reason is said first.
  const looked = spent();
  if (looked !== null) return { ok: false, reason: `not read in full: ${looked}` };
  if (!real) return { ok: false, reason: NOT_REAL_CHECKOUT };
  const target = uiSystem(sys, [named.governedRoot], budget);
  const bound = bindCheckout(target.sys, named.governedRoot, project, id.registries);
  const after = spent();
  if (after !== null) return { ok: false, reason: `not read in full: ${after}` };
  if (!bound.ok || bound.binding.tenant !== id.tenant || bound.binding.projectId !== project) return { ok: false, reason: NOT_BOUND };
  return { ok: true, nar: target, root: named.governedRoot };
};

/**
 * The project status section. A section that starts with the allowance spent, or that runs past it, is unavailable and says so
 * (UI-1c F6): it is never reported as a missing file.
 */
function statusSection(nar: NarrowedSystem, root: string, project: string, limits: GatherLimits, budget: Budget): ProjectStatus[] {
  const before = budget.spentReason();
  if (before !== null) return [unreadStatus(project, `not recorded: ${before}`)];
  let status: ProjectStatus;
  try {
    status = projectStatusOf(nar, root, project, limits);
  } catch {
    status = unreadStatus(project, 'not recorded: the project state could not be read');
  }
  budget.checkTime();
  const after = budget.spentReason();
  return [after === null ? status : unreadStatus(project, `not recorded: ${after}`)];
}

/**
 * The current run section: its own failure boundary, separate from the status section (UI-1c F6). The allowance is checked on
 * EVERY exit, here and not in runOf, so no early return there can skip it (UI-1 item R1): a spent allowance is the row's reason,
 * never "absent" and never a file reason.
 */
function runSection(nar: NarrowedSystem, root: string, project: string, limits: GatherLimits, budget: Budget): RunOutcome {
  let outcome: RunOutcome;
  try {
    outcome = runOf(nar, root, project, budget, limits);
  } catch {
    outcome = { kind: 'unavailable', reason: 'the work record could not be read' };
  }
  budget.checkTime();
  const spent = budget.spentReason();
  return spent === null ? outcome : { kind: 'unavailable', reason: spent };
}

/**
 * The own-projects section. A section that starts with the allowance spent is refused, and no project of it is read (so no
 * "not on this computer" can be claimed from an unread folder). A section whose final check reports the allowance spent is
 * unavailable, whatever it read before (UI-1c C9, UI-1 item R2). The reason shown is the budget reason.
 */
function ownSection(sys: System, registries: InstallationRegistries, tenant: string, limits: GatherLimits, budget: Budget): OwnProjectsResult {
  const before = budget.spentReason();
  if (before !== null) return { ok: false, reason: `not read in full: ${before}` };
  let result: OwnProjectsResult;
  try {
    result = ownProjectsOf(sys, registries, tenant, budget, limits);
  } catch {
    result = { ok: false, reason: 'the installation tenant registry could not be read' };
  }
  budget.checkTime();
  const after = budget.spentReason();
  if (after !== null) return { ok: false, reason: `not read in full: ${after}` };
  return result;
}
