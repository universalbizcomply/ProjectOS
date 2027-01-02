/**
 * "Costs" on the owner's page (UI-6a): what the checkout's files RECORD, and nothing else. READ-ONLY. It reads the usage day
 * files the usage section already names (through the usage read) and, for each of the same projects, the gatekeeper ledger
 * and the gatekeeper configuration AS THEY ARE ON DISK, through the page's narrowed System and the shared Budget. It writes
 * nothing. The gatekeeper itself takes its limits from the committed copy; this page does not read git (UI6A-R1).
 *
 * WHAT IS SHOWN. For each project: the AI calls in the day files read (Builder and Reviewer, split into subscription and
 * metered calls, with turns and tokens where the record carries them), and the metered route's ledger as recorded (entries,
 * first and last entry, the recorded total, and the amount dated today in UTC), and the hard stops of the configuration.
 *
 * WHAT IS NEVER SHOWN. A subscription call has no price, so no money figure is printed for one, zero included. Money is
 * only what the ledger says, in US dollars. No conversion, no estimate, no sample figure, no running cost. A value the page
 * did not read is never shown: every failure is a fixed sentence that says what was not read.
 *
 * THE LEDGER READER IS HERE, NOT THE GATEKEEPER'S. `loop/gatekeeperConfig.ts` holds the writers of that file, and the page
 * may not reach them (uiStatic.test.ts). So this file reads the same two files with its OWN checks; a test keeps the two
 * paths in step, and nothing keeps the checks in step (UI6A-R2). The ledger check is the one of `readLedgerStrict` with two
 * rules stricter: an amount must be a whole number of micro-dollars that a number holds exactly, and a time must be one the
 * strict UTC helper reads (the gatekeeper's reader is lenient there: PF1-R1). The configuration check is
 * far NARROWER than `loadGatekeeperConfig` (the version, and the three stops), and the page says so beside the figures.
 *
 * WHAT A FIGURE PROMISES (UI6A-G1, PR133-01). A figure is shown only when the amount's OWN CHARACTERS in the file are plain
 * digits (no sign, fraction, exponent or leading zero) AND its value is a whole number in the exact range of a number. The
 * characters are checked because the JSON reader rounds before any check on the value can see it ("9007199254740990.5" reads
 * as a whole number). Every sum is checked to stay exact, and a figure is cut by whole-number division. A file that breaks
 * any of this gives no amount at all. If the runtime does not hand over the characters, no amount is shown either.
 *
 * WHAT THE SENTENCES PROMISE. Each says only what the read established: "could not be confirmed as a plain file" when the
 * look did not confirm one (it does not say which of a link, a folder or a failed look it was), and "no usage day file" when
 * no day file was found (whatever other names the folder holds).
 */
import { join } from 'node:path';
import { dedupeEntries, inbox as core, type LedgerEntry } from '@projectos/core';
import { Budget, MAX_READ_BYTES, type NarrowedSystem } from './narrow.js';
import { orderedTargetsOf, USAGE_PROJECTS, utcStamp, type UsageProject, type UsageSection, type UsageTarget } from './usage.js';
import { shown } from './text.js';

/** The ledger and the configuration: the same paths as GATEKEEPER_LEDGER_REL and GATEKEEPER_CONFIG_REL. */
export const LEDGER_PATH = ['.projectops', 'gatekeeper-ledger.json'] as const;
export const CONFIG_PATH = ['.projectops', 'gatekeeper.json'] as const;

/** The fixed sentences. Each is the whole of its reason; none carries file text. */
export const NO_USAGE_FILES = 'No usage day file is recorded for this project.';
export const LEDGER_ABSENT = 'Ledger absent: no metered spend is recorded in this checkout.';
export const LEDGER_UNREADABLE = 'the ledger file exists but could not be read, so no amount is shown';
export const LEDGER_LINK = 'the ledger could not be confirmed as a plain file with one name (it may be a link, a junction, a folder or shared with another name), so it is not read';
export const LEDGER_INEXACT = 'an amount in the ledger is not written as plain digits, or its characters could not be checked, so no amount is shown';
export const LEDGER_TOO_LARGE = 'the ledger is larger than this page reads, so no amount is shown';
export const LEDGER_MALFORMED = 'the ledger is malformed (not JSON, no entries list, or an entry with a missing or invalid field), so no amount is shown';
export const LEDGER_TOO_GREAT = 'the amounts in the ledger add up to more than this page can show exactly, so no amount is shown';
export const CAPS_ABSENT = 'No gatekeeper configuration file is recorded, so no hard stops are shown.';
export const CAPS_UNREADABLE = 'the gatekeeper configuration could not be read, so its hard stops are not shown';
export const CAPS_VERSION = 'the gatekeeper configuration is not version 1.0.0, so its hard stops are not shown';
export const CAPS_NOT_CHECKED =
  'This page checks only the version of that file and these three figures. The gatekeeper checks more, and takes its limits from the committed copy, so it may enforce other figures or refuse this file.';
export const CAPS_NOT_ENABLED = 'The gatekeeper is not enabled in that file.';
export const AMOUNT_NOT_SHOWN = 'amount not shown (not an exact figure)';
export const CAPS_LINK = 'the gatekeeper configuration could not be confirmed as a plain file with one name (it may be a link, a junction, a folder or shared with another name), so it is not read';
export const CAPS_INEXACT = 'a hard stop in the gatekeeper configuration is not written as plain digits, or its characters could not be checked, so its hard stops are not shown';
export const CAPS_TOO_LARGE = 'the gatekeeper configuration is larger than this page reads, so its hard stops are not shown';
export const NO_METERED_TODAY = 'No metered spend recorded today';
export const NO_CLOCK = 'not read: the page clock could not be read';
export const NO_IDENTITY = 'not read: this page could not identify its checkout';
export const NOT_BOUND = 'not read: its checkout is not bound to this project in the registry (the repository does not match), so it is not read';
export const NOT_REGISTERED = 'not read: no project of that name is registered for this tenant';
export const OTHER_TENANT = 'not read: it belongs to another tenant';
export const NOT_REAL_CHECKOUT = 'not read: its folder is not its own real checkout, so it is not read';

/** The ledger as the page reads it: whole, absent, or not read, with the reason. */
export type LedgerRead =
  | {
      readonly kind: 'read';
      /** Distinct requests in the ledger (each request counted once). */
      readonly entries: number;
      /** Entries that repeat a request id already counted: counted once, and said. */
      readonly repeats: number;
      /** Distinct entries marked unresolved: a call started and no answer was recorded. Their amounts are included. */
      readonly unresolved: number;
      readonly totalMicro: number;
      readonly firstMs: number | null;
      readonly lastMs: number | null;
      readonly todayMicro: number;
      readonly todayEntries: number;
    }
  | { readonly kind: 'absent' }
  | { readonly kind: 'unread'; readonly reason: string };

/** The hard stops as the configuration records them, or why they are not read. */
export type CapsRead =
  | { readonly kind: 'read'; readonly totalMicro: number; readonly phaseMicro: number; readonly dayMicro: number; /** `enabled` is exactly true in the file. */ readonly enabled: boolean }
  | { readonly kind: 'absent' }
  | { readonly kind: 'unread'; readonly reason: string };

export interface CostsProject {
  readonly projectId: string;
  /** True for the project this page was started in: its ledger is the one the tile shows. */
  readonly bound: boolean;
  /** The AI work: the usage read for this project, or why it is not read. */
  readonly ai: { readonly kind: 'usage'; readonly project: UsageProject } | { readonly kind: 'unread'; readonly reason: string };
  readonly ledger: LedgerRead;
  readonly caps: CapsRead;
}

export type CostsSection =
  | { readonly ok: true; readonly projects: readonly CostsProject[]; readonly omittedProjects: number }
  | { readonly ok: false; readonly reason: string };

/** The narrowed folder of one project, or why its records are not read. Supplied by the gather (snapshot.ts). */
export type RootOf = (projectId: string) => { readonly ok: true; readonly nar: NarrowedSystem; readonly root: string } | { readonly ok: false; readonly reason: string };

export interface CostsInput {
  readonly targets: readonly UsageTarget[];
  /** The usage section of the same gather, or undefined when the page could not identify its checkout. */
  readonly usage: UsageSection | undefined;
  /** The page's clock, as UTC milliseconds. */
  readonly nowMs: number;
  readonly budget: Budget;
  readonly rootOf: RootOf;
  /** The project this page was started in. */
  readonly bound: string;
}

const unread = (reason: string): { readonly kind: 'unread'; readonly reason: string } => ({ kind: 'unread', reason });

/** The allowance check, with the clock read first (as the usage reader does). Null when the gather may go on. */
function spentReason(budget: Budget): string | null {
  budget.checkTime();
  return budget.spentReason();
}

/**
 * A money figure from micro-USD, in US dollars, exact: "$3.66", "$0.041234". Never rounded, never converted. The figure is
 * cut by whole-number division, so no fraction is ever computed. An amount that is not a whole, exact, non-negative number
 * is not printed at all (no reader here passes one; this is the last line, not the check).
 */
export function usdOf(micro: number): string {
  if (!isCost(micro)) return AMOUNT_NOT_SHOWN;
  const all = BigInt(micro);
  const whole = (all / 1_000_000n).toString().replace(/\B(?=(\d{3})+$)/g, ',');
  const frac = (all % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '').padEnd(2, '0');
  return `$${whole}.${frac}`;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** An amount the page can show exactly: a whole number of micro-dollars, not negative, within the exact range of a number. */
function isCost(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

/** The fields that hold an amount. Their characters in the file are checked, wherever in the document they sit. */
const AMOUNT_KEYS: ReadonlySet<string> = new Set(['costMicroUsd', 'hardStopAtMicroUsd', 'phaseHardStopAtMicroUsd', 'dayHardStopAtMicroUsd']);
/** An amount as the gatekeeper writes one: plain digits, no leading zero, at most 16 of them. */
const PLAIN_AMOUNT = /^(0|[1-9][0-9]{0,15})$/;

/**
 * The document, with every amount's own characters checked (PR133-01). `exact` is false when any number under an amount key
 * is not written as plain digits, or when the runtime gave no characters for it: the value alone cannot show that, because
 * the JSON reader has already rounded it. Null when the text is not JSON.
 */
export function parseAmountsExact(text: string): { readonly value: unknown; readonly exact: boolean } | null {
  let exact = true;
  const check = (key: string, value: unknown, context?: { readonly source?: unknown }): unknown => {
    if (typeof value === 'number' && AMOUNT_KEYS.has(key)) {
      const source = context?.source;
      if (typeof source !== 'string' || !PLAIN_AMOUNT.test(source)) exact = false;
    }
    return value;
  };
  try {
    const value: unknown = JSON.parse(text, check);
    return { value, exact };
  } catch {
    return null;
  }
}

/** A ledger time as milliseconds: a string, read by the core's strict helper (as activity.ts reads its times), or null. */
function timeOf(at: unknown): number | null {
  return typeof at === 'string' ? core.utcInstantMs(at) : null;
}

/** One ledger entry, with the fields the page relies on: the checks of readLedgerStrict, with the amount held to isCost and the time to the strict UTC helper. */
function isEntry(e: unknown): e is LedgerEntry {
  if (!isObject(e)) return false;
  const usage = e['usage'];
  return (
    typeof e['requestId'] === 'string' &&
    typeof e['projectId'] === 'string' &&
    typeof e['phaseId'] === 'string' &&
    timeOf(e['at']) !== null &&
    isCost(e['costMicroUsd']) &&
    isObject(usage) &&
    typeof usage['inputTokens'] === 'number' &&
    typeof usage['outputTokens'] === 'number'
  );
}

/**
 * The ledger's text, read strictly. A file that is not JSON, has no entries list or holds one malformed entry is NOT read:
 * it gives no total at all. Repeated request ids are counted once, the first one kept (core's dedupe, the same rule as the
 * gatekeeper's totals). A sum that leaves the exact range of a number gives no total either.
 */
export function parseLedgerText(text: string, nowMs: number): LedgerRead {
  const doc = parseAmountsExact(text);
  if (doc === null) return unread(LEDGER_MALFORMED);
  const parsed = doc.value;
  const list = isObject(parsed) ? parsed['entries'] : undefined;
  if (!Array.isArray(list) || !list.every(isEntry)) return unread(LEDGER_MALFORMED);
  if (!doc.exact) return unread(LEDGER_INEXACT);
  const unique = dedupeEntries(list);
  const today = new Date(nowMs).toISOString().slice(0, 10);
  let totalMicro = 0;
  let firstMs: number | null = null;
  let lastMs: number | null = null;
  let todayMicro = 0;
  let todayEntries = 0;
  let unresolved = 0;
  for (const e of unique) {
    // isEntry has read every entry's time, so this null is not reached; it is checked so the type is a number.
    const ms = timeOf(e.at);
    if (ms === null) return unread(LEDGER_MALFORMED);
    totalMicro += e.costMicroUsd;
    if (!isCost(totalMicro)) return unread(LEDGER_TOO_GREAT);
    firstMs = firstMs === null || ms < firstMs ? ms : firstMs;
    lastMs = lastMs === null || ms > lastMs ? ms : lastMs;
    if (new Date(ms).toISOString().slice(0, 10) === today) {
      todayMicro += e.costMicroUsd;
      todayEntries += 1;
    }
    if (e['unresolved'] === true) unresolved += 1;
  }
  return { kind: 'read', entries: unique.length, repeats: list.length - unique.length, unresolved, totalMicro, firstMs, lastMs, todayMicro, todayEntries };
}

/** The ledger of one checkout, read through its narrowed System within the shared allowance. */
export function ledgerOf(nar: NarrowedSystem, root: string, budget: Budget, nowMs: number): LedgerRead {
  const before = spentReason(budget);
  if (before !== null) return unread(`not read in full: ${before}`);
  const path = join(root, ...LEDGER_PATH);
  const st = nar.fileState(path);
  const afterStat = spentReason(budget);
  if (afterStat !== null) return unread(`not read in full: ${afterStat}`);
  if (st.kind === 'nothing') return { kind: 'absent' };
  if (st.kind !== 'file' || st.links !== 1) return unread(LEDGER_LINK);
  if (st.size > MAX_READ_BYTES) return unread(LEDGER_TOO_LARGE);
  const text = nar.sys.readText(path);
  if (text === null) {
    const why = spentReason(budget);
    return unread(why === null ? LEDGER_UNREADABLE : `not read in full: ${why}`);
  }
  const afterRead = spentReason(budget);
  if (afterRead !== null) return unread(`not read in full: ${afterRead}`);
  // The size was checked before the read; a file replaced by a larger one in between is refused here (PR133-02).
  if (Buffer.byteLength(text, 'utf8') > MAX_READ_BYTES) return unread(LEDGER_TOO_LARGE);
  return parseLedgerText(text, nowMs);
}

/**
 * The hard stops of one checkout's configuration, read through its narrowed System: the file on disk, its version, and the
 * three stops the page shows. This is NOT the gatekeeper's acceptance (`loadGatekeeperConfig` checks the transport, the
 * prices, the owner's ceiling and the committed copy); the page prints CAPS_NOT_CHECKED beside the figures for that reason.
 */
export function capsOf(nar: NarrowedSystem, root: string, budget: Budget): CapsRead {
  const before = spentReason(budget);
  if (before !== null) return unread(`not read in full: ${before}`);
  const path = join(root, ...CONFIG_PATH);
  const st = nar.fileState(path);
  const afterStat = spentReason(budget);
  if (afterStat !== null) return unread(`not read in full: ${afterStat}`);
  if (st.kind === 'nothing') return { kind: 'absent' };
  if (st.kind !== 'file' || st.links !== 1) return unread(CAPS_LINK);
  if (st.size > MAX_READ_BYTES) return unread(CAPS_TOO_LARGE);
  const text = nar.sys.readText(path);
  if (text === null) {
    const why = spentReason(budget);
    return unread(why === null ? CAPS_UNREADABLE : `not read in full: ${why}`);
  }
  const afterRead = spentReason(budget);
  if (afterRead !== null) return unread(`not read in full: ${afterRead}`);
  if (Buffer.byteLength(text, 'utf8') > MAX_READ_BYTES) return unread(CAPS_TOO_LARGE);
  const doc = parseAmountsExact(text);
  if (doc === null) return unread(CAPS_UNREADABLE);
  const parsed = doc.value;
  if (!isObject(parsed)) return unread(CAPS_UNREADABLE);
  if (parsed['schemaVersion'] !== '1.0.0') return unread(CAPS_VERSION);
  const caps = parsed['budget'];
  if (!isObject(caps)) return unread(CAPS_UNREADABLE);
  const total = caps['hardStopAtMicroUsd'];
  const phase = caps['phaseHardStopAtMicroUsd'];
  const day = caps['dayHardStopAtMicroUsd'];
  if (!isCost(total) || !isCost(phase) || !isCost(day)) return unread(CAPS_UNREADABLE);
  if (!doc.exact) return unread(CAPS_INEXACT);
  return { kind: 'read', totalMicro: total, phaseMicro: phase, dayMicro: day, enabled: parsed['enabled'] === true };
}

/** The AI work of one target, from the usage read of the same gather. */
function aiOf(t: UsageTarget, usage: UsageSection | undefined): CostsProject['ai'] {
  if (t.unread !== null) return unread(`not read: ${t.unread}`);
  if (usage === undefined) return unread(NO_IDENTITY);
  // The usage section's own reason already begins "not read" (UI6A-G4): it is carried as it is, never prefixed again.
  if (!usage.ok) return unread(usage.reason);
  const found = usage.projects.find((p) => p.projectId === t.projectId);
  if (found === undefined) return unread('not read: its usage was not read');
  return { kind: 'usage', project: found };
}

/**
 * The costs section: one entry per project the usage section names (the same order, the same limit), each read on its own.
 * A project whose folder is not read gives its reason to both the AI part and the metered part; nothing is read for it.
 */
export function costsSectionOf(input: CostsInput): CostsSection {
  if (Number.isNaN(input.nowMs)) return { ok: false, reason: NO_CLOCK };
  const ordered = orderedTargetsOf(input.targets);
  const picked = ordered.slice(0, USAGE_PROJECTS);
  const projects = picked.map((t): CostsProject => {
    const ai = aiOf(t, input.usage);
    const bound = t.projectId === input.bound;
    if (t.unread !== null) return { projectId: t.projectId, bound, ai, ledger: unread(`not read: ${t.unread}`), caps: unread(`not read: ${t.unread}`) };
    const target = input.rootOf(t.projectId);
    if (!target.ok) return { projectId: t.projectId, bound, ai, ledger: unread(target.reason), caps: unread(target.reason) };
    return {
      projectId: t.projectId,
      bound,
      ai,
      ledger: ledgerOf(target.nar, target.root, input.budget, input.nowMs),
      caps: capsOf(target.nar, target.root, input.budget),
    };
  });
  return { ok: true, projects, omittedProjects: ordered.length - picked.length };
}

/** True when the costs are not read in full: the section, a ledger or a configuration is unread, or a project was left out. */
export function costsIncomplete(section: CostsSection | undefined): boolean {
  if (section === undefined) return false;
  if (!section.ok) return true;
  return section.omittedProjects > 0 || section.projects.some((p) => p.ledger.kind === 'unread' || p.caps.kind === 'unread');
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** A reason that was not read, as one sentence: "Not read: ..." (every reason here is a fixed wording or a not-read reason). */
const notReadLine = (reason: string): string => (reason.startsWith('not read') ? `${reason.charAt(0).toUpperCase()}${reason.slice(1)}.` : `Not read: ${reason}.`);

/**
 * The names in the usage folder that are not day files, counted and stated (UI6D-F1, PR140-01). Outside the reading scope: the
 * line is plain, not amber, and not a lower bound. Costs' own incomplete check does not flag it; the page's pill can still be amber
 * for it through the usage tile's rule (FU2-F1, usage.ts, unchanged).
 */
const ignoredLine = (n: number): string =>
  n === 1 ? '1 name in its usage folder is not a day file of today or earlier; this page reads day files only.' : `${n} names in its usage folder are not day files of today or earlier; this page reads day files only.`;

/** The AI work lines of one project, as recorded. No money figure appears here: a subscription call has no price. */
function aiLines(ai: CostsProject['ai']): string[] {
  if (ai.kind === 'unread') return [notReadLine(ai.reason)];
  const p = ai.project;
  if (p.state === 'absent') return [NO_USAGE_FILES];
  if (p.state === 'read' && p.dayFiles === 0) {
    // The sentence is about day files only, so it is true whatever else the folder holds (PR133-03). Names the usage read
    // counted as not a day file are said as well (UI6A-G6).
    if (p.ignored === 0) return [NO_USAGE_FILES];
    return [`${NO_USAGE_FILES} ${ignoredLine(p.ignored)}`];
  }
  if (p.state === 'unread') return [notReadLine(p.reason)];
  // Ignored names are outside the reading scope, so they do not make the figures a lower bound (UI6D-F1, as Workers).
  const partial = p.unreadFiles + p.skipped + p.capped > 0;
  const lines: string[] = partial ? ['Not read in full, so every figure is a lower bound.'] : [];
  for (const r of p.totals) {
    if (r.calls === 0) {
      lines.push(`${r.label}: no calls recorded in the files read.`);
      continue;
    }
    const unrecorded = (n: number, what: string): string => (n > 0 ? ` (${plural(n, 'call', 'calls')} without ${what})` : '');
    lines.push(
      `${r.label}: ${plural(r.calls, 'call', 'calls')}, ${r.subscription} subscription and ${r.metered} metered. ` +
        `Turns ${r.turns}${unrecorded(r.turnsUnrecorded, 'a turn count')}. ` +
        `Input tokens ${r.inputTokens.toLocaleString('en-US')}${unrecorded(r.inputUnrecorded, 'an input count')}. ` +
        `Output tokens ${r.outputTokens.toLocaleString('en-US')}${unrecorded(r.outputUnrecorded, 'an output count')}.`,
    );
  }
  if (p.totals.some((r) => r.subscription > 0)) lines.push('Subscription calls have no price, so no money figure is shown for them.');
  if (p.ignored > 0) lines.push(ignoredLine(p.ignored));
  return lines;
}

/** The metered lines of one project: the ledger as recorded, what is dated today, and the hard stops. */
function meteredLines(p: CostsProject): string[] {
  const out: string[] = [];
  const l = p.ledger;
  if (l.kind === 'absent') out.push(LEDGER_ABSENT);
  else if (l.kind === 'unread') out.push(notReadLine(l.reason));
  else {
    out.push('Recorded history of the metered route, not a running cost.');
    if (l.entries === 0) out.push('The ledger holds no entries, so no metered spend is recorded.');
    else {
      const first = l.firstMs === null ? 'not recorded' : utcStamp(l.firstMs);
      const last = l.lastMs === null ? 'not recorded' : utcStamp(l.lastMs);
      out.push(`${plural(l.entries, 'entry', 'entries')} (each request counted once). First entry: ${first}. Last entry: ${last}. Recorded total: ${usdOf(l.totalMicro)}.`);
    }
    if (l.repeats > 0) out.push(`${plural(l.repeats, 'repeated entry', 'repeated entries')} counted once.`);
    if (l.unresolved > 0) out.push(`${plural(l.unresolved, 'entry is', 'entries are')} marked unresolved (a call started and no answer was recorded); ${l.unresolved === 1 ? 'its amount is' : 'their amounts are'} counted.`);
    out.push(l.todayEntries === 0 ? `${NO_METERED_TODAY}.` : `Dated today (UTC): ${usdOf(l.todayMicro)} over ${plural(l.todayEntries, 'entry', 'entries')}.`);
  }
  const c = p.caps;
  if (c.kind === 'absent') out.push(CAPS_ABSENT);
  else if (c.kind === 'unread') out.push(notReadLine(c.reason));
  else {
    out.push(`Hard stops written in .projectops/gatekeeper.json as it is on disk: total ${usdOf(c.totalMicro)}, per phase ${usdOf(c.phaseMicro)}, per day ${usdOf(c.dayMicro)}.`);
    if (!c.enabled) out.push(CAPS_NOT_ENABLED);
    out.push(CAPS_NOT_CHECKED);
  }
  return out;
}

/** The Costs section. Its words are the same on the owner's page and the phone copy: the page has no other branch for it. */
export function costsBlock(section: CostsSection | undefined): string {
  const head = '<section id="costs"><h2>Costs</h2>';
  const intro =
    '<p class="muted">What the files in each checkout record. This is not a running cost. Amounts are US dollars, as the ledger records them. A subscription call has no price, so none is shown for it.</p>';
  if (section === undefined) return `${head}${intro}<p class="muted">${shown(notReadLine(NO_IDENTITY))}</p></section>`;
  if (!section.ok) return `${head}${intro}<p class="warn">${shown(notReadLine(section.reason))}</p></section>`;
  const cards = section.projects
    .map((p) => {
      const ai = aiLines(p.ai).map((l) => `<p>${shown(l)}</p>`).join('');
      const metered = meteredLines(p).map((l) => `<p>${shown(l)}</p>`).join('');
      return `<article class="card"><h3>${shown(p.projectId)}</h3><h4>AI work, as recorded</h4>${ai}<h4>Metered spend, as recorded</h4>${metered}</article>`;
    })
    .join('');
  const omitted = section.omittedProjects > 0 ? `<p class="warn">${shown(`${plural(section.omittedProjects, 'project', 'projects')} past the limit of ${USAGE_PROJECTS} left out`)}.</p>` : '';
  return `${head}${intro}${cards}${omitted}</section>`;
}

/**
 * The page's "running cost today" tile: today's metered amount for THIS project, from its ledger, only when the ledger was read
 * whole. Anything else says why, and shows no figure.
 */
export function costsTile(section: CostsSection | undefined): string {
  const tile = (value: string, word: boolean, note: string): string =>
    `<div class="tile"><strong${word ? ' class="word"' : ''}>${shown(value)}</strong><span>running cost today</span><span>${shown(note)}</span></div>`;
  if (section === undefined) return tile('Not read', true, notReadLine(NO_IDENTITY));
  if (!section.ok) return tile('Not read', true, notReadLine(section.reason));
  const p = section.projects.find((x) => x.bound);
  if (p === undefined) return tile('Not read', true, notReadLine(NO_IDENTITY));
  const l = p.ledger;
  if (l.kind === 'absent') return tile('No ledger', true, 'No ledger file in this checkout, so no metered spend is recorded.');
  if (l.kind === 'unread') return tile('Not read', true, notReadLine(l.reason));
  if (l.todayEntries === 0) return tile(NO_METERED_TODAY, true, 'The ledger was read in full, and has no entry dated today (UTC).');
  return tile(usdOf(l.todayMicro), false, "Metered, from this project's ledger, dated today (UTC). Recorded, not a running cost.");
}
