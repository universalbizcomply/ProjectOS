/**
 * `projectos usage summary`: the sums, the MET / OVER / INCOMPLETE check against the Card 8 targets, the filters,
 * the two output formats, and the refusals. In-memory records only; no model, no worker, no write.
 */
import { describe, it, expect } from 'vitest';
import { judge, parseUsageLine, readUsageRecords, summarise, renderMarkdown, renderJson, TARGETS, type ParsedRecord } from '../src/usage/summary.js';
import { USAGE_RECORD_SCHEMA } from '../src/usage/record.js';
import { usage } from '../src/commands/usage.js';
import type { System } from '../src/system.js';

const rec = (over: Partial<ParsedRecord> & { readonly phaseId?: string | null; readonly role?: ParsedRecord['role'] }): ParsedRecord => ({
  ts: '2026-12-22T09:00:00.000Z',
  projectKey: 'K',
  phaseId: 'PH-A',
  role: 'reviewer',
  costClass: 'subscription',
  inputTokens: 100,
  cachedInputTokens: 80,
  outputTokens: 10,
  turns: 1,
  ...over,
});

/** Six reviewer calls of 100 input and 80 cached: 600 input, 120 uncached, 6 turns. Within every target. */
const WITHIN = Array.from({ length: 6 }, () => rec({}));

describe('judge', () => {
  it('is MET at the limit, OVER above it, and INCOMPLETE when a count is missing and the bound is under the limit', () => {
    expect(judge(1_000_000, 1_000_000, true)).toBe('MET');
    expect(judge(1_000_001, 1_000_000, true)).toBe('OVER');
    expect(judge(999_999, 1_000_000, false)).toBe('INCOMPLETE');
    // A lower bound already above the limit is OVER whatever is still unknown.
    expect(judge(1_000_001, 1_000_000, false)).toBe('OVER');
  });
});

describe('summarise: sums and the check', () => {
  it('sums input, cached, uncached, output and turns per role, and the reviewer turns', () => {
    const [phase] = summarise([...WITHIN, rec({ role: 'implementer', inputTokens: 50, cachedInputTokens: 0, outputTokens: 5, turns: 2 })]);
    expect(phase?.phase).toBe('K / PH-A');
    expect(phase?.total).toEqual({ calls: 7, input: 650, cached: 480, uncached: 170, output: 65, turns: 8 });
    expect(phase?.reviewerTurns).toBe(6);
    const reviewer = phase?.roles.find((r) => r.role === 'reviewer');
    expect(reviewer).toMatchObject({ calls: 6, input: 600, cached: 480, uncached: 120, turns: 6 });
    expect(reviewer?.cost).toBe('subscription (no metered cost)');
  });

  it('is MET when every total is within target, and at exactly the target', () => {
    const [phase] = summarise(WITHIN);
    expect(phase?.check).toEqual({ input: 'MET', uncached: 'MET', reviewerTurns: 'MET', verdict: 'MET' });
    const atLimit = [rec({ inputTokens: TARGETS.inputTokens, cachedInputTokens: TARGETS.inputTokens - TARGETS.uncachedInputTokens, turns: 6 })];
    expect(summarise(atLimit)[0]?.check.verdict).toBe('MET');
  });

  it('is OVER on the seventh reviewer turn, and on too many uncached tokens or input tokens', () => {
    const seven = Array.from({ length: 7 }, () => rec({}));
    expect(summarise(seven)[0]?.check).toMatchObject({ reviewerTurns: 'OVER', verdict: 'OVER' });
    const uncached = [rec({ inputTokens: 200_000, cachedInputTokens: 0, turns: 1 })];
    expect(summarise(uncached)[0]?.check).toMatchObject({ uncached: 'OVER', input: 'MET', verdict: 'OVER' });
    const input = [rec({ inputTokens: 1_000_001, cachedInputTokens: 1_000_001, turns: 1 })];
    expect(summarise(input)[0]?.check).toMatchObject({ input: 'OVER', verdict: 'OVER' });
  });

  it('is INCOMPLETE, not MET, when a count is null and the known total is within target', () => {
    const phase = summarise([rec({ inputTokens: null, cachedInputTokens: null, turns: 1 })])[0];
    expect(phase?.check.input).toBe('INCOMPLETE');
    expect(phase?.check.uncached).toBe('INCOMPLETE');
    expect(phase?.check.verdict).toBe('INCOMPLETE');
    expect(phase?.roles[0]?.unknown).toEqual({ input: 1, cached: 1, output: 0, turns: 0 });
  });

  it('a null reviewer turn makes the turns check INCOMPLETE', () => {
    const phase = summarise([rec({ turns: null })])[0];
    expect(phase?.check.reviewerTurns).toBe('INCOMPLETE');
  });

  it('marks a metered record as not priced, and never invents a price', () => {
    const phase = summarise([rec({ costClass: 'metered' })])[0];
    expect(phase?.roles[0]?.cost).toBe('metered (not priced here)');
  });
});

describe('summarise: filters', () => {
  const mixed = [rec({ phaseId: 'PH-A', ts: '2026-12-20T09:00:00.000Z' }), rec({ phaseId: 'PH-B', ts: '2026-12-22T09:00:00.000Z' }), rec({ phaseId: null, role: 'researcher', ts: '2026-12-22T10:00:00.000Z' })];

  it('--phase keeps one phase', () => {
    expect(summarise(mixed, { phase: 'PH-B' }).map((p) => p.phase)).toEqual(['K / PH-B']);
  });

  it('--since keeps records written on or after the date', () => {
    expect(summarise(mixed, { since: '2026-12-22' }).flatMap((p) => p.roles).reduce((s, r) => s + r.calls, 0)).toBe(2);
  });

  it('a record with no phase is shown as (no phase)', () => {
    expect(summarise(mixed).map((p) => p.phase)).toEqual(['K / (no phase)', 'K / PH-A', 'K / PH-B']);
  });
});

describe('parsing usage lines', () => {
  const good = JSON.stringify({ schema: USAGE_RECORD_SCHEMA, ts: '2026-12-22T09:00:00.000Z', projectKey: 'no-tenant__PH-A', phaseId: 'PH-A', role: 'reviewer', costClass: 'subscription', inputTokens: 5, cachedInputTokens: null, outputTokens: 1, turns: 1 });

  it('reads a record of this schema', () => {
    expect(parseUsageLine(good)).toMatchObject({ phaseId: 'PH-A', role: 'reviewer', inputTokens: 5, cachedInputTokens: null });
  });

  it('refuses another schema, a bad role, a bad count, a bad cost class and text that is not JSON', () => {
    expect(parseUsageLine(JSON.stringify({ schema: 'other/1' }))).toBeNull();
    expect(parseUsageLine(good.replace('"reviewer"', '"boss"'))).toBeNull();
    expect(parseUsageLine(good.replace('"inputTokens":5', '"inputTokens":-5'))).toBeNull();
    expect(parseUsageLine(good.replace('"subscription"', '"free"'))).toBeNull();
    expect(parseUsageLine('not json')).toBeNull();
  });
});

/** An in-memory System: one project folder with one day file of records and one junk line, under a usage root. */
function usageSystem(lines: readonly string[]): { sys: System; root: string } {
  const root = 'C:/state/ProjectOS/installation-state/usage';
  const files = new Map<string, string>([[`${root}/no-tenant__PH-A/2026-12-22.jsonl`, `${lines.join('\n')}\nthis line is junk\n`]]);
  const sys = {
    cwd: () => root,
    now: () => '2026-12-22T12:00:00.000Z',
    readText: (p: string) => files.get(p) ?? null,
    writeText: () => undefined,
    exists: (p: string) => files.has(p),
    listDir: (d: string) => [...new Set([...files.keys()].filter((k) => k.startsWith(`${d}/`)).map((k) => (k.slice(d.length + 1).split('/')[0] as string)))],
    renameFile: () => false,
    createExclusive: () => false,
    removeFile: () => false,
    exec: () => ({ code: 1, stdout: '', stderr: '' }),
  } as unknown as System;
  return { sys, root };
}

const LINES = WITHIN.map((r) => JSON.stringify({ schema: USAGE_RECORD_SCHEMA, ts: r.ts, projectKey: 'no-tenant__PH-A', phaseId: r.phaseId, role: r.role, costClass: r.costClass, inputTokens: r.inputTokens, cachedInputTokens: r.cachedInputTokens, outputTokens: r.outputTokens, turns: r.turns }));

describe('readUsageRecords and the command', () => {
  it('reads every day file and counts the junk line as skipped', () => {
    const { sys, root } = usageSystem(LINES);
    const read = readUsageRecords(sys, root);
    expect(read).toMatchObject({ files: 1, skipped: 1 });
    expect(read.records).toHaveLength(6);
  });

  it('prints a Markdown table and the verdict, with the targets stated', () => {
    const { sys, root } = usageSystem(LINES);
    const out = usage({ sys, root }, {}, ['summary'], root);
    expect(out.code).toBe(0);
    const text = out.lines.join('\n');
    expect(text).toContain('| reviewer | 6 | 600 | 480 | 120 | 60 | 6 | subscription (no metered cost) |');
    expect(text).toContain('**MET**');
    expect(text).toContain('input <= 1,000,000');
    expect(text).toContain('reviewer turns <= 6');
  });

  it('prints JSON with the same figures when asked', () => {
    const { sys, root } = usageSystem(LINES);
    const out = usage({ sys, root }, { format: 'json', phase: 'PH-A' }, ['summary'], root);
    const doc = JSON.parse(out.lines.join('\n')) as { phases: { phase: string; check: { verdict: string } }[]; skipped: number };
    expect(doc.phases).toHaveLength(1);
    expect(doc.phases[0]?.check.verdict).toBe('MET');
    expect(doc.skipped).toBe(1);
  });

  it('refuses a bad format, a bad date, a bare --phase, and any other subcommand', () => {
    const { sys, root } = usageSystem(LINES);
    expect(usage({ sys, root }, { format: 'csv' }, ['summary'], root).code).toBe(2);
    expect(usage({ sys, root }, { since: '22/12/2026' }, ['summary'], root).code).toBe(2);
    expect(usage({ sys, root }, { phase: true }, ['summary'], root).code).toBe(2);
    expect(usage({ sys, root }, {}, [], root).code).toBe(2);
    expect(usage({ sys, root }, {}, ['write'], root).code).toBe(2);
  });

  it('prints a plain message when no record matches', () => {
    const { sys, root } = usageSystem(LINES);
    const out = usage({ sys, root }, { phase: 'NOPE' }, ['summary'], root);
    expect(out.lines.join('\n')).toContain('No usage records match.');
  });

  it('renderers are pure: the same input gives the same output', () => {
    const phases = summarise(WITHIN);
    const meta = { files: 1, records: 6, skipped: 0 };
    expect(renderMarkdown(phases, meta)).toEqual(renderMarkdown(phases, meta));
    expect(renderJson(phases, meta)).toEqual(renderJson(phases, meta));
  });
});
