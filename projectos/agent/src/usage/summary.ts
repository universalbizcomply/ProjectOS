/**
 * `projectos usage summary`: tokens, turns and cost per phase and role, from the usage records. READ-ONLY. It makes
 * no model call, starts no worker, spends nothing and writes nothing.
 *
 * THE CHECK AGAINST THE APPROVED TARGETS (Card 8, 22 Dec 2026), per governed PR. A phase stands in for a PR, because
 * a record names its phase, not its PR number:
 *   - total input tokens, all seats: at most 1,000,000;
 *   - total uncached input (input minus cached), all seats: at most 150,000;
 *   - reviewer turns: at most 6.
 *
 * MET or OVER, as approved. A third word, INCOMPLETE, is used where the answer cannot yet be known: a count is null,
 * so a sum is only a lower bound. A lower bound already above the limit is still OVER. A lower bound under the limit
 * with a missing count is INCOMPLETE, never MET, because MET would claim a total that was not measured.
 *
 * COST. Seats are subscription seats with no metered price, so the cost column says so, with the token counts beside
 * it. A record marked `metered` is not priced here: no committed rate card reaches the usage records, and this
 * command does not guess a price.
 */
import type { System } from '../system.js';
import { USAGE_RECORD_SCHEMA, type UsageRole } from './record.js';

export const TARGETS = { inputTokens: 1_000_000, uncachedInputTokens: 150_000, reviewerTurns: 6 } as const;
export const SUBSCRIPTION_COST = 'subscription (no metered cost)';
export const METERED_UNPRICED_COST = 'metered (not priced here)';
export const NO_PHASE = '(no phase)';

const ROLES: readonly UsageRole[] = ['implementer', 'reviewer', 'researcher'];
const FILE_NAME = /^(\d{4}-\d{2}-\d{2}|undated)\.jsonl$/;

export interface ParsedRecord {
  readonly ts: string;
  /** The project folder the record was read from (a tenant and project key; never a path). */
  readonly projectKey: string;
  readonly phaseId: string | null;
  readonly role: UsageRole;
  readonly costClass: 'subscription' | 'metered';
  readonly inputTokens: number | null;
  readonly cachedInputTokens: number | null;
  readonly outputTokens: number | null;
  readonly turns: number | null;
  /** Whether the call succeeded, as the record says. Null when the record does not say (older or partial records). */
  readonly ok?: boolean | null;
  /** The worker id the record names, or null when the record carries none (or not a string). Optional: a record without it is still read. */
  readonly workerId?: string | null;
  /** The worker kind the record names, or null when absent. Optional, as workerId. */
  readonly kind?: string | null;
}

const isCount = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0);

/** One line of a usage file, or null if it is not a record this version reads. Nothing else is kept. */
export function parseUsageLine(line: string): ParsedRecord | null {
  let row: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(line);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    row = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  if (row['schema'] !== USAGE_RECORD_SCHEMA) return null;
  if (typeof row['ts'] !== 'string') return null;
  if (typeof row['projectKey'] !== 'string') return null;
  if (row['phaseId'] !== null && typeof row['phaseId'] !== 'string') return null;
  if (!ROLES.includes(row['role'] as UsageRole)) return null;
  if (row['costClass'] !== 'subscription' && row['costClass'] !== 'metered') return null;
  if (!isCount(row['inputTokens']) || !isCount(row['cachedInputTokens']) || !isCount(row['outputTokens']) || !isCount(row['turns'])) return null;
  return {
    ts: row['ts'],
    projectKey: row['projectKey'],
    phaseId: row['phaseId'] as string | null,
    role: row['role'] as UsageRole,
    costClass: row['costClass'],
    inputTokens: row['inputTokens'] as number | null,
    cachedInputTokens: row['cachedInputTokens'] as number | null,
    outputTokens: row['outputTokens'] as number | null,
    turns: row['turns'] as number | null,
    ok: typeof row['ok'] === 'boolean' ? row['ok'] : null,
    workerId: typeof row['workerId'] === 'string' ? row['workerId'] : null,
    kind: typeof row['kind'] === 'string' ? row['kind'] : null,
  };
}

/**
 * Every record in every day file of every project folder under the usage root. A line that is not a record is counted
 * and skipped. Nothing is read outside the usage root.
 */
export function readUsageRecords(sys: System, usageRoot: string): { readonly records: readonly ParsedRecord[]; readonly files: number; readonly skipped: number } {
  const records: ParsedRecord[] = [];
  let files = 0;
  let skipped = 0;
  for (const project of [...sys.listDir(usageRoot)].sort()) {
    const dir = `${usageRoot}/${project}`;
    for (const name of sys.listDir(dir).filter((n) => FILE_NAME.test(n)).slice().sort()) {
      files += 1;
      const text = sys.readText(`${dir}/${name}`) ?? '';
      for (const line of text.split(/\r?\n/)) {
        if (line.trim() === '') continue;
        const rec = parseUsageLine(line);
        if (rec === null) skipped += 1;
        else records.push(rec);
      }
    }
  }
  return { records, files, skipped };
}

export interface SummaryFilter {
  readonly phase?: string | undefined;
  /** A date, YYYY-MM-DD. Records written on or after it are kept. */
  readonly since?: string | undefined;
}

export type Verdict = 'MET' | 'OVER' | 'INCOMPLETE';

export interface RoleRow {
  readonly role: UsageRole;
  readonly calls: number;
  readonly input: number;
  readonly cached: number;
  readonly uncached: number;
  readonly output: number;
  readonly turns: number;
  readonly cost: string;
  /** Calls whose count is null, per field. A non-zero number means the sums above are lower bounds. */
  readonly unknown: { readonly input: number; readonly cached: number; readonly output: number; readonly turns: number };
}

export interface PhaseSummary {
  readonly phase: string;
  readonly roles: readonly RoleRow[];
  readonly total: { readonly calls: number; readonly input: number; readonly cached: number; readonly uncached: number; readonly output: number; readonly turns: number };
  readonly reviewerTurns: number;
  readonly check: { readonly input: Verdict; readonly uncached: Verdict; readonly reviewerTurns: Verdict; readonly verdict: Verdict };
}

/** Judge a lower bound against a limit. Over is certain once the bound passes the limit; met needs every count. */
export function judge(bound: number, limit: number, complete: boolean): Verdict {
  if (bound > limit) return 'OVER';
  return complete ? 'MET' : 'INCOMPLETE';
}

function rowFor(role: UsageRole, recs: readonly ParsedRecord[]): RoleRow {
  let input = 0;
  let cached = 0;
  let uncached = 0;
  let output = 0;
  let turns = 0;
  const unknown = { input: 0, cached: 0, output: 0, turns: 0 };
  for (const r of recs) {
    if (r.inputTokens === null) unknown.input += 1;
    else input += r.inputTokens;
    if (r.cachedInputTokens === null) unknown.cached += 1;
    else cached += r.cachedInputTokens;
    if (r.inputTokens !== null && r.cachedInputTokens !== null) uncached += r.inputTokens - r.cachedInputTokens;
    if (r.outputTokens === null) unknown.output += 1;
    else output += r.outputTokens;
    if (r.turns === null) unknown.turns += 1;
    else turns += r.turns;
  }
  const metered = recs.some((r) => r.costClass === 'metered');
  return { role, calls: recs.length, input, cached, uncached, output, turns, cost: metered ? METERED_UNPRICED_COST : SUBSCRIPTION_COST, unknown };
}

/** Group by phase, then role. A row exists only for a role that has records in that phase. */
export function summarise(records: readonly ParsedRecord[], filter: SummaryFilter = {}): PhaseSummary[] {
  const kept = records.filter((r) => (filter.phase === undefined || (r.phaseId ?? NO_PHASE) === filter.phase) && (filter.since === undefined || r.ts.slice(0, 10) >= filter.since));
  const byPhase = new Map<string, ParsedRecord[]>();
  for (const r of kept) {
    const key = `${r.projectKey} / ${r.phaseId ?? NO_PHASE}`;
    const list = byPhase.get(key) ?? [];
    list.push(r);
    byPhase.set(key, list);
  }
  return [...byPhase.keys()].sort().map((phase) => {
    const recs = byPhase.get(phase) ?? [];
    const roles = ROLES.map((role) => rowFor(role, recs.filter((r) => r.role === role))).filter((row) => row.calls > 0);
    const sum = (f: (row: RoleRow) => number): number => roles.reduce((s, row) => s + f(row), 0);
    const total = { calls: sum((r) => r.calls), input: sum((r) => r.input), cached: sum((r) => r.cached), uncached: sum((r) => r.uncached), output: sum((r) => r.output), turns: sum((r) => r.turns) };
    const reviewer = roles.find((r) => r.role === 'reviewer');
    const reviewerTurns = reviewer?.turns ?? 0;
    // A count is incomplete when any call in the phase lacks it. Uncached needs both the input and the cached count.
    const inputComplete = recs.every((r) => r.inputTokens !== null);
    const uncachedComplete = recs.every((r) => r.inputTokens !== null && r.cachedInputTokens !== null);
    const turnsComplete = recs.every((r) => r.role !== 'reviewer' || r.turns !== null);
    const check = {
      input: judge(total.input, TARGETS.inputTokens, inputComplete),
      uncached: judge(total.uncached, TARGETS.uncachedInputTokens, uncachedComplete),
      reviewerTurns: judge(reviewerTurns, TARGETS.reviewerTurns, turnsComplete),
      verdict: 'MET' as Verdict,
    };
    const verdicts = [check.input, check.uncached, check.reviewerTurns];
    const overall: Verdict = verdicts.includes('OVER') ? 'OVER' : verdicts.includes('INCOMPLETE') ? 'INCOMPLETE' : 'MET';
    return { phase, roles, total, reviewerTurns, check: { ...check, verdict: overall } };
  });
}

const fmt = (n: number): string => n.toLocaleString('en-US');

/** A markdown report: one table of roles per phase, and one check table. Plain ASCII. */
export function renderMarkdown(phases: readonly PhaseSummary[], meta: { readonly files: number; readonly records: number; readonly skipped: number }): string[] {
  const lines: string[] = [];
  lines.push('# Usage summary');
  lines.push('');
  lines.push(`Records read: ${meta.records} in ${meta.files} file(s). Lines skipped as not a usage record: ${meta.skipped}.`);
  lines.push(`Targets per governed PR (Card 8): input <= ${fmt(TARGETS.inputTokens)}; uncached input <= ${fmt(TARGETS.uncachedInputTokens)}; reviewer turns <= ${TARGETS.reviewerTurns}.`);
  lines.push('A phase stands in for a PR. Null counts make a sum a lower bound, shown as INCOMPLETE where it cannot pass.');
  lines.push('');
  if (phases.length === 0) {
    lines.push('No usage records match.');
    return lines;
  }
  for (const p of phases) {
    lines.push(`## ${p.phase}`);
    lines.push('');
    lines.push('| Role | Calls | Input | Cached | Uncached | Output | Turns | Cost |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|---|');
    for (const r of p.roles) {
      lines.push(`| ${r.role} | ${fmt(r.calls)} | ${fmt(r.input)} | ${fmt(r.cached)} | ${fmt(r.uncached)} | ${fmt(r.output)} | ${fmt(r.turns)} | ${r.cost} |`);
    }
    lines.push(`| **total** | ${fmt(p.total.calls)} | ${fmt(p.total.input)} | ${fmt(p.total.cached)} | ${fmt(p.total.uncached)} | ${fmt(p.total.output)} | ${fmt(p.total.turns)} | |`);
    lines.push('');
    lines.push(`Check: input ${p.check.input} (${fmt(p.total.input)} / ${fmt(TARGETS.inputTokens)}); uncached ${p.check.uncached} (${fmt(p.total.uncached)} / ${fmt(TARGETS.uncachedInputTokens)}); reviewer turns ${p.check.reviewerTurns} (${p.reviewerTurns} / ${TARGETS.reviewerTurns}). **${p.check.verdict}**`);
    lines.push('');
  }
  return lines;
}

/** The same figures as JSON, with the targets and the verdicts. */
export function renderJson(phases: readonly PhaseSummary[], meta: { readonly files: number; readonly records: number; readonly skipped: number }): Record<string, unknown> {
  return { schema: 'projectos.usage-summary/1', targets: TARGETS, records: meta.records, files: meta.files, skipped: meta.skipped, phases };
}
