/**
 * The Costs section (UI-6a): the AI work and the metered ledger as recorded, on the real files and through the real page.
 * Every failure has its own fixed wording and is tested. A subscription call never has a money figure, zero included. Money
 * is only what the ledger records, in US dollars. "Today" is the page's own clock (NOW, set by the fixed System).
 */
import { linkSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { System } from '../src/system.js';
import { createPage } from '../src/ui/page.js';
import { renderPage, type PageView } from '../src/ui/render.js';
import { Budget, DEFAULT_LIMITS, uiSystem } from '../src/ui/narrow.js';
import { startUiServer } from '../src/ui/server.js';
import {
  AMOUNT_NOT_SHOWN,
  CAPS_ABSENT,
  CAPS_INEXACT,
  CAPS_LINK,
  CAPS_NOT_CHECKED,
  CAPS_NOT_ENABLED,
  CAPS_VERSION,
  LEDGER_TOO_GREAT,
  CAPS_TOO_LARGE,
  CAPS_UNREADABLE,
  type CapsRead,
  type CostsProject,
  type LedgerRead,
  CONFIG_PATH,
  costsBlock,
  costsIncomplete,
  costsSectionOf,
  costsTile,
  LEDGER_ABSENT,
  LEDGER_INEXACT,
  LEDGER_LINK,
  LEDGER_MALFORMED,
  LEDGER_PATH,
  LEDGER_TOO_LARGE,
  LEDGER_UNREADABLE,
  NO_METERED_TODAY,
  NO_USAGE_FILES,
  NOT_BOUND,
  NOT_REAL_CHECKOUT,
  NOT_REGISTERED,
  parseAmountsExact,
  parseLedgerText,
  usdOf,
  type CostsSection,
} from '../src/ui/costs.js';
import { deriveIdentity, type Identity } from '../src/ui/identity.js';
import { rootOfProject } from '../src/ui/snapshot.js';
import { usageSectionOf, USAGE_LINES_PER_FILE, type UsageSection, type UsageTarget } from '../src/ui/usage.js';
import { projectKeyOf } from '../src/usage/location.js';
import { USAGE_RECORD_SCHEMA, type UsageRole } from '../src/usage/record.js';
import { GATEKEEPER_CONFIG_REL, GATEKEEPER_LEDGER_REL } from '../src/loop/gatekeeperConfig.js';
import {
  canonicalPath,
  cleanupScratch,
  confirmInstallation,
  fixedClock,
  git,
  makeCheckout,
  makeInstallation,
  makeProjectCheckout,
  NOW,
  PROJECT,
  REPOSITORY,
  scratch,
  TENANT,
  writeProjectConfig,
  type Installation,
} from './support/uiWorld.js';

type IdentityOk = Extract<Identity, { ok: true }>;

vi.setConfig({ testTimeout: 60_000 });
afterAll(cleanupScratch);

const TODAY_MS = Date.parse(NOW);
const KEY = projectKeyOf(TENANT, PROJECT);
const OTHER = 'other-checkout';
const OTHER_REPO = 'github.com/example/other-checkout';

/** One usage line, as the writer writes it (the fields the reader reads are the ones that vary here). */
interface Row {
  readonly ts: string;
  readonly role?: UsageRole;
  readonly costClass?: 'subscription' | 'metered';
  readonly inputTokens?: number | null;
  readonly outputTokens?: number | null;
  readonly turns?: number | null;
  readonly key?: string;
}
const usageLine = (r: Row): string =>
  JSON.stringify({
    schema: USAGE_RECORD_SCHEMA,
    ts: r.ts,
    projectKey: r.key ?? KEY,
    phaseId: 'p1',
    sessionId: null,
    role: r.role ?? 'implementer',
    workerId: 'w1',
    kind: 'claude-code',
    costClass: r.costClass ?? 'subscription',
    inputTokens: r.inputTokens === undefined ? 10 : r.inputTokens,
    cachedInputTokens: 4,
    outputTokens: r.outputTokens === undefined ? 2 : r.outputTokens,
    thinkingTokens: null,
    turns: r.turns === undefined ? 1 : r.turns,
    wallMs: 5,
    exit: 0,
    ok: true,
    round: null,
  });

/** A state folder with one project's day file holding the given records. */
function stateWithUsage(rows: readonly Row[], day = '2026-12-27'): string {
  const stateDir = scratch('costs-state');
  const dir = join(stateDir, 'usage', KEY);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${day}.jsonl`), `${rows.map(usageLine).join('\n')}\n`);
  return stateDir;
}

const EMPTY_STATE = (): string => scratch('costs-empty');

/** A checkout root with the given files (relative paths, text). */
function rootWith(files: Record<string, string>): string {
  const root = scratch('costs-root');
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(root, ...rel.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
  return root;
}

const LEDGER = GATEKEEPER_LEDGER_REL;
const CONFIG = GATEKEEPER_CONFIG_REL;

interface EntrySpec {
  readonly requestId: string;
  readonly at: string;
  readonly cost: number;
  readonly projectId?: string;
  readonly unresolved?: boolean;
}
const entryOf = (e: EntrySpec): Record<string, unknown> => ({
  requestId: e.requestId,
  projectId: e.projectId ?? PROJECT,
  phaseId: 'p1',
  model: 'fixture-model',
  usage: { inputTokens: 100, outputTokens: 20 },
  costMicroUsd: e.cost,
  at: e.at,
  ...(e.unresolved === true ? { unresolved: true } : {}),
});
const ledgerText = (entries: readonly EntrySpec[]): string => JSON.stringify({ entries: entries.map(entryOf) });

const CAPS = JSON.stringify({
  schemaVersion: '1.0.0',
  enabled: true,
  budget: { warnAtMicroUsd: 1_000_000, hardStopAtMicroUsd: 240_000_000, phaseHardStopAtMicroUsd: 50_000_000, dayHardStopAtMicroUsd: 10_000_000 },
});

/** The Costs section for the bound project, as the gather builds it: the usage read, then the ledger and the configuration. */
function costsOf(root: string, stateDir: string, over: { readonly sys?: System; readonly budget?: Budget; readonly targets?: readonly UsageTarget[] } = {}): CostsSection {
  const sys = over.sys ?? fixedClock();
  const budget = over.budget ?? new Budget();
  const targets = over.targets ?? [{ projectId: PROJECT, unread: null }];
  const usage = usageSectionOf(sys, stateDir, targets, TENANT, TODAY_MS, budget);
  const nar = uiSystem(sys, [root], budget);
  return costsSectionOf({
    targets,
    usage,
    nowMs: TODAY_MS,
    budget,
    bound: PROJECT,
    rootOf: (p) => (p === PROJECT ? { ok: true, nar, root } : { ok: false, reason: NOT_REGISTERED }),
  });
}

/** The page's Costs section, cut out of the page. */
function costsHtml(html: string): string {
  const start = html.indexOf('<section id="costs">');
  if (start < 0) return '';
  return html.slice(start, html.indexOf('</section>', start) + '</section>'.length);
}

/** A page view with the given Costs section, as the page is built (no other section's data). */
function pageWith(costs: CostsSection | undefined, over: Partial<PageView> = {}): string {
  const view: PageView = {
    asOf: NOW,
    hour: 10,
    stop: { kind: 'absent', path: '/state/platform-stop.json' },
    checkout: { ok: true, tenant: TENANT, project: PROJECT },
    integrity: { ok: true },
    cards: [],
    projects: [],
    ownProjects: { ok: true, projects: [], total: 0 },
    run: { kind: 'absent' },
    notes: { ok: true, newest: [], total: 0 },
    ...(costs === undefined ? {} : { costs }),
    ...over,
  };
  return renderPage(view);
}

/** The two facts of one project's ledger read, for the tests that need a whole ledger. */
const wholeLedgerRoot = (): string =>
  rootWith({
    [LEDGER]: ledgerText([
      { requestId: 'GKREQ-aaa001', at: '2026-12-03T09:00:00Z', cost: 1_000_000 },
      { requestId: 'GKREQ-bbb002', at: '2026-12-27T08:05:00Z', cost: 2_660_000 },
    ]),
    [CONFIG]: CAPS,
  });

describe('money is only what the ledger records, in US dollars, exact', () => {
  it('formats micro-USD exactly, with at least two decimals and no rounding', () => {
    expect(usdOf(3_660_000)).toBe('$3.66');
    expect(usdOf(0)).toBe('$0.00');
    expect(usdOf(41_234)).toBe('$0.041234');
    expect(usdOf(1_000_000_000)).toBe('$1,000.00');
    expect(usdOf(1_500_000)).toBe('$1.50');
  });

  it('formats the largest exact amounts digit for digit (UI6A-G1: no fraction is ever computed)', () => {
    expect(usdOf(Number.MAX_SAFE_INTEGER)).toBe('$9,007,199,254.740991');
    expect(usdOf(999_999_999_999)).toBe('$999,999.999999');
    expect(usdOf(8_999_999_999_999_999)).toBe('$8,999,999,999.999999');
    expect(usdOf(1_000_000)).toBe('$1.00');
    expect(usdOf(999_999)).toBe('$0.999999');
  });

  it.each([1.5, 0.1, -1, Number.NaN, Number.POSITIVE_INFINITY, 1e21, 2 ** 53, 1e300])('an amount that is not a whole exact number (%s) is never printed as money', (bad) => {
    expect(usdOf(bad)).toBe(AMOUNT_NOT_SHOWN);
    expect(usdOf(bad)).not.toMatch(/[$\u221ee]\d|\d/);
  });
});

describe('the ledger reader is strict: whole, absent, or not read with a fixed reason', () => {
  it('a whole ledger: entries, first and last entry, the recorded total, and today (UTC)', () => {
    const s = costsOf(wholeLedgerRoot(), EMPTY_STATE());
    if (!s.ok) throw new Error('section not ok');
    const p = s.projects[0];
    expect(p?.ledger).toMatchObject({ kind: 'read', entries: 2, repeats: 0, unresolved: 0, totalMicro: 3_660_000, todayMicro: 2_660_000, todayEntries: 1 });
    const html = costsBlock(s);
    expect(html).toContain('Recorded history of the metered route, not a running cost.');
    expect(html).toContain('2 entries (each request counted once). First entry: 3 Dec 2026, 09:00 UTC. Last entry: 27 Dec 2026, 08:05 UTC. Recorded total: $3.66.');
    expect(html).toContain('Dated today (UTC): $2.66 over 1 entry.');
    expect(html).toContain('Hard stops written in .projectops/gatekeeper.json as it is on disk: total $240.00, per phase $50.00, per day $10.00.');
    // The page says what it did not check, beside the figures (UI6A-G3), and does not call an enabled file "not enabled".
    expect(html).toContain(`<p>${CAPS_NOT_CHECKED}</p>`);
    expect(html).not.toContain(CAPS_NOT_ENABLED);
  });

  it('a repeated request id with a different amount: the first entry is the one counted, as the gatekeeper counts it', () => {
    const root = rootWith({
      [LEDGER]: ledgerText([
        { requestId: 'GKREQ-dif001', at: '2026-12-27T08:00:00Z', cost: 700_000 },
        { requestId: 'GKREQ-dif001', at: '2026-12-27T09:00:00Z', cost: 900_000 },
      ]),
    });
    const s = costsOf(root, EMPTY_STATE());
    if (!s.ok) throw new Error('section not ok');
    expect(s.projects[0]?.ledger).toMatchObject({ kind: 'read', entries: 1, repeats: 1, totalMicro: 700_000, todayMicro: 700_000 });
    const html = costsBlock(s);
    expect(html).toContain('Recorded total: $0.70.');
    expect(html).not.toContain('$0.90');
    expect(html).not.toContain('$1.60');
  });

  it('amounts that add up past the exact range give no amount at all (UI6A-G1)', () => {
    const root = rootWith({
      [LEDGER]: ledgerText([
        { requestId: 'GKREQ-big001', at: '2026-12-27T08:00:00Z', cost: Number.MAX_SAFE_INTEGER },
        { requestId: 'GKREQ-big002', at: '2026-12-26T08:00:00Z', cost: 1 },
      ]),
    });
    const s = costsOf(root, EMPTY_STATE());
    const html = costsBlock(s);
    expect(html).toContain(`Not read: ${LEDGER_TOO_GREAT}.`);
    expect(html).not.toContain('Recorded total');
    expect(html).not.toContain('$');
    expect(costsTile(s)).toContain(`Not read: ${LEDGER_TOO_GREAT}.`);
    expect(costsTile(s)).not.toContain('$');
  });

  it('the largest exact amount on its own is read, and printed digit for digit', () => {
    const root = rootWith({ [LEDGER]: ledgerText([{ requestId: 'GKREQ-max001', at: '2026-12-27T08:00:00Z', cost: Number.MAX_SAFE_INTEGER }]) });
    const html = costsBlock(costsOf(root, EMPTY_STATE()));
    expect(html).toContain('Recorded total: $9,007,199,254.740991.');
  });

  it('"today" is the UTC day of the page clock: 23:59 UTC today counts, and 00:00 UTC tomorrow does not', () => {
    const root = rootWith({
      [LEDGER]: ledgerText([
        { requestId: 'GKREQ-late01', at: '2026-12-27T23:59:59Z', cost: 100_000 },
        { requestId: 'GKREQ-next01', at: '2026-12-28T00:00:00Z', cost: 200_000 },
        { requestId: 'GKREQ-prev01', at: '2026-12-26T23:00:00Z', cost: 400_000 },
      ]),
    });
    const s = costsOf(root, EMPTY_STATE());
    if (!s.ok) throw new Error('section not ok');
    // Only the 23:59:59Z entry is dated today; the 26 December entry is yesterday (UI6A-G9: offsets are in the block below).
    expect(s.projects[0]?.ledger).toMatchObject({ kind: 'read', entries: 3, todayMicro: 100_000, todayEntries: 1 });
  });

  it('with no entry dated today the section and the tile say so in the fixed words', () => {
    const root = rootWith({ [LEDGER]: ledgerText([{ requestId: 'GKREQ-old001', at: '2026-12-01T10:00:00Z', cost: 500_000 }]) });
    const s = costsOf(root, EMPTY_STATE());
    expect(costsBlock(s)).toContain(`${NO_METERED_TODAY}.`);
    expect(costsTile(s)).toContain(`<strong class="word">${NO_METERED_TODAY}</strong>`);
    expect(costsTile(s)).not.toMatch(/\$/);
  });

  it('a repeated request id is counted once, and the repeat is said', () => {
    const root = rootWith({
      [LEDGER]: ledgerText([
        { requestId: 'GKREQ-dup001', at: '2026-12-27T08:00:00Z', cost: 700_000 },
        { requestId: 'GKREQ-dup001', at: '2026-12-27T08:00:00Z', cost: 700_000 },
      ]),
    });
    const s = costsOf(root, EMPTY_STATE());
    if (!s.ok) throw new Error('section not ok');
    expect(s.projects[0]?.ledger).toMatchObject({ kind: 'read', entries: 1, repeats: 1, totalMicro: 700_000 });
    expect(costsBlock(s)).toContain('1 repeated entry counted once.');
  });

  it('an entry still marked unresolved is counted, and the section says so', () => {
    const root = rootWith({ [LEDGER]: ledgerText([{ requestId: 'GKREQ-unr001', at: '2026-12-27T08:00:00Z', cost: 300_000, unresolved: true }]) });
    const html = costsBlock(costsOf(root, EMPTY_STATE()));
    expect(html).toContain('1 entry is marked unresolved (a call started and no answer was recorded); its amount is counted.');
  });

  it('ledger absent: the fixed words, and no money figure', () => {
    const s = costsOf(rootWith({}), EMPTY_STATE());
    expect(costsBlock(s)).toContain(LEDGER_ABSENT);
    expect(costsTile(s)).toContain('<strong class="word">No ledger</strong>');
  });

  it('ledger exists but cannot be read: the fixed words (a read that fails, not an absent file)', () => {
    const base = fixedClock();
    // The file is there (statWithin says so) but its text cannot be read: the read returns nothing.
    const sys: System = { ...base, readText: (p) => (p.endsWith('gatekeeper-ledger.json') ? null : base.readText(p)) };
    const s = costsOf(wholeLedgerRoot(), EMPTY_STATE(), { sys });
    expect(costsBlock(s)).toContain(`Not read: ${LEDGER_UNREADABLE}.`);
    expect(costsBlock(s)).not.toContain(LEDGER_ABSENT);
    expect(costsTile(s)).toContain('<strong class="word">Not read</strong>');
  });

  it.each([
    ['not JSON', 'this is not json'],
    ['no entries list', JSON.stringify({ rows: [] })],
    ['an entry with a missing field', JSON.stringify({ entries: [{ requestId: 'GKREQ-bad001', at: '2026-12-27T08:00:00Z', costMicroUsd: 1 }] })],
    ['an entry with a cost that is not a whole number', JSON.stringify({ entries: [entryOf({ requestId: 'GKREQ-frc001', at: '2026-12-27T08:00:00Z', cost: 1.5 })] })],
    ['an entry with a cost past the exact range', JSON.stringify({ entries: [entryOf({ requestId: 'GKREQ-hug001', at: '2026-12-27T08:00:00Z', cost: 2 ** 53 })] })],
    ['an entry with a cost written as an exponent', `{"entries":[${JSON.stringify(entryOf({ requestId: 'GKREQ-exp001', at: '2026-12-27T08:00:00Z', cost: 7 })).replace('"costMicroUsd":7', '"costMicroUsd":1e300')}]}`],
    ['an entry with a cost no number holds', `{"entries":[${JSON.stringify(entryOf({ requestId: 'GKREQ-inf001', at: '2026-12-27T08:00:00Z', cost: 7 })).replace('"costMicroUsd":7', '"costMicroUsd":1e999')}]}`],
    ['an entry with a negative cost', JSON.stringify({ entries: [{ ...entryOf({ requestId: 'GKREQ-neg001', at: '2026-12-27T08:00:00Z', cost: -5 }) }] })],
    ['an entry with an unreadable time', JSON.stringify({ entries: [entryOf({ requestId: 'GKREQ-time01', at: '27/12/2026', cost: 5 })] })],
  ])('ledger malformed (%s): the fixed words, and no amount at all', (_name, text) => {
    const root = rootWith({ [LEDGER]: text });
    const s = costsOf(root, EMPTY_STATE());
    const html = costsBlock(s);
    expect(html).toContain(`Not read: ${LEDGER_MALFORMED}.`);
    expect(html).not.toContain('Recorded total');
    expect(html).not.toContain('$');
    expect(html).not.toMatch(/\u221e|e\+\d/);
    expect(costsTile(s)).toContain(`Not read: ${LEDGER_MALFORMED}.`);
  });

  it('a ledger that is a folder, not a file: the link wording', () => {
    const root = rootWith({ [`${LEDGER}/inside.txt`]: 'x' });
    expect(costsBlock(costsOf(root, EMPTY_STATE()))).toContain(`Not read: ${LEDGER_LINK}.`);
  });

  it('a ledger over the read size: the too-large wording, never a partial total', () => {
    const root = rootWith({ [LEDGER]: 'x'.repeat(1024 * 1024 + 1) });
    const html = costsBlock(costsOf(root, EMPTY_STATE()));
    expect(html).toContain(`Not read: ${LEDGER_TOO_LARGE}.`);
    expect(html).not.toContain('Recorded total');
  });
});

describe('the gatekeeper configuration: the three hard stops, or the fixed wording', () => {
  it('absent: the fixed words', () => {
    const root = rootWith({ [LEDGER]: ledgerText([{ requestId: 'GKREQ-caps01', at: '2026-12-27T08:00:00Z', cost: 1 }]) });
    expect(costsBlock(costsOf(root, EMPTY_STATE()))).toContain(CAPS_ABSENT);
  });

  it.each([
    ['not JSON', 'not json'],
    ['not an object', JSON.stringify(['1.0.0'])],
    ['no budget object', JSON.stringify({ schemaVersion: '1.0.0', policy: {} })],
    ['a stop that is not a number', JSON.stringify({ schemaVersion: '1.0.0', budget: { hardStopAtMicroUsd: '240', phaseHardStopAtMicroUsd: 1, dayHardStopAtMicroUsd: 1 } })],
    ['a stop missing', JSON.stringify({ schemaVersion: '1.0.0', budget: { hardStopAtMicroUsd: 1, phaseHardStopAtMicroUsd: 1 } })],
    ['a stop that is not a whole number', JSON.stringify({ schemaVersion: '1.0.0', budget: { hardStopAtMicroUsd: 1.5, phaseHardStopAtMicroUsd: 1, dayHardStopAtMicroUsd: 1 } })],
    ['a stop past the exact range', JSON.stringify({ schemaVersion: '1.0.0', budget: { hardStopAtMicroUsd: 1, phaseHardStopAtMicroUsd: 2 ** 53, dayHardStopAtMicroUsd: 1 } })],
    ['a stop no number holds', '{"schemaVersion":"1.0.0","budget":{"hardStopAtMicroUsd":1,"phaseHardStopAtMicroUsd":1,"dayHardStopAtMicroUsd":1e999}}'],
  ])('unreadable (%s): the fixed words, and no hard stop is shown', (_name, text) => {
    const root = rootWith({ [LEDGER]: ledgerText([{ requestId: 'GKREQ-capu01', at: '2026-12-27T08:00:00Z', cost: 1 }]), [CONFIG]: text });
    const html = costsBlock(costsOf(root, EMPTY_STATE()));
    expect(html).toContain(`Not read: ${CAPS_UNREADABLE}.`);
    expect(html).not.toContain('Hard stops written in');
    expect(html).not.toContain(CAPS_NOT_CHECKED);
    // A configuration that is unreadable does not hide the ledger (each part fails on its own).
    expect(html).toContain('Recorded total: $0.000001.');
  });

  it.each([
    ['no version', { enabled: true }],
    ['another version', { schemaVersion: '2.0.0', enabled: true }],
    ['a version that is a number', { schemaVersion: 1, enabled: true }],
  ])('a configuration the gatekeeper would refuse for its version (%s) shows no hard stop (UI6A-G3)', (_name, head) => {
    const budget = { warnAtMicroUsd: 1, hardStopAtMicroUsd: 240_000_000, phaseHardStopAtMicroUsd: 50_000_000, dayHardStopAtMicroUsd: 10_000_000 };
    const root = rootWith({ [CONFIG]: JSON.stringify({ ...head, budget }) });
    const s = costsOf(root, EMPTY_STATE());
    const html = costsBlock(s);
    expect(html).toContain(`Not read: ${CAPS_VERSION}.`);
    expect(html).not.toContain('$240.00');
    expect(html).not.toContain('Hard stops written in');
    expect(costsIncomplete(s)).toBe(true);
  });

  it.each([
    ['false', false],
    ['absent', undefined],
    ['the word "true"', 'true'],
  ])('a configuration that is not enabled (%s) shows its stops and says the gatekeeper is not enabled in that file (UI6A-G3)', (_name, enabled) => {
    const budget = { hardStopAtMicroUsd: 240_000_000, phaseHardStopAtMicroUsd: 50_000_000, dayHardStopAtMicroUsd: 10_000_000 };
    const root = rootWith({ [CONFIG]: JSON.stringify({ schemaVersion: '1.0.0', ...(enabled === undefined ? {} : { enabled }), budget }) });
    const html = costsBlock(costsOf(root, EMPTY_STATE()));
    expect(html).toContain('total $240.00, per phase $50.00, per day $10.00.');
    expect(html).toContain(`<p>${CAPS_NOT_ENABLED}</p><p>${CAPS_NOT_CHECKED}</p>`);
  });

  it('a configuration shared with another name (a hard link) is not read', () => {
    const root = rootWith({ [CONFIG]: CAPS });
    linkSync(join(root, ...CONFIG_PATH), join(root, '.projectops', 'second-name.json'));
    const html = costsBlock(costsOf(root, EMPTY_STATE()));
    expect(html).toContain(`Not read: ${CAPS_LINK}.`);
    expect(html).not.toContain('$240.00');
  });

  it.each([
    ['the ledger', 'gatekeeper-ledger.json', 'Recorded total'],
    ['the configuration', 'gatekeeper.json', 'Hard stops written in'],
  ])('an allowance that runs out WHILE %s is being read: "not read in full", and none of its figures (UI6A-G5)', (_name, file, figure) => {
    const base = fixedClock();
    const budget = new Budget();
    // The file is read, and the allowance is spent by the time the read returns (as a slow read would leave it).
    const sys: System = {
      ...base,
      readText: (p) => {
        const text = base.readText(p);
        if (p.endsWith(file)) budget.admitRead(DEFAULT_LIMITS.readBytes + 1);
        return text;
      },
    };
    const html = costsBlock(costsOf(wholeLedgerRoot(), EMPTY_STATE(), { sys, budget }));
    expect(html).toContain('Not read in full: the page ran out of its allowance');
    expect(html).not.toContain(figure);
  });

  it.each([
    ['the ledger', 'gatekeeper-ledger.json', 'Recorded total', LEDGER_ABSENT],
    ['the configuration', 'gatekeeper.json', 'Hard stops written in', CAPS_ABSENT],
  ])('an allowance that runs out while %s is being looked for: "not read in full", never "absent" (UI6A-G5)', (_name, file, figure, absent) => {
    const base = fixedClock();
    const budget = new Budget();
    const stat = base.statWithin;
    if (stat === undefined) throw new Error('the fixture System has no statWithin');
    const sys: System = {
      ...base,
      statWithin: (within, p) => {
        const st = stat(within, p);
        if (p.endsWith(file)) budget.admitRead(DEFAULT_LIMITS.readBytes + 1);
        return st;
      },
    };
    // No file of that name at all: without the check after the look, this would read as "absent".
    const html = costsBlock(costsOf(rootWith({}), EMPTY_STATE(), { sys, budget }));
    expect(html).toContain('Not read in full: the page ran out of its allowance');
    expect(html).not.toContain(figure);
    expect(html).not.toContain(absent);
  });

  it('the caps reader names its own not-read wording (not the ledger one)', () => {
    const root = rootWith({ [CONFIG]: 'not json' });
    const html = costsBlock(costsOf(root, EMPTY_STATE()));
    expect(html).toContain(CAPS_UNREADABLE);
    expect(html).not.toContain(LEDGER_UNREADABLE);
  });
});

describe('each part fails on its own, with a stated reason: no usage files, and the budget', () => {
  it('no usage folder: the fixed words, and no AI figure', () => {
    const html = costsBlock(costsOf(wholeLedgerRoot(), EMPTY_STATE()));
    expect(html).toContain(NO_USAGE_FILES);
    expect(html).not.toContain('Builder:');
  });

  it('a usage folder with only names that are not day files says the names are outside the reading scope, not "no files" (UI6A-G6, UI6D-F1)', () => {
    const stateDir = scratch('costs-ignored');
    const dir = join(stateDir, 'usage', KEY);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'not-a-day.jsonl'), '');
    const one = costsBlock(costsOf(wholeLedgerRoot(), stateDir));
    expect(one).toContain(`${NO_USAGE_FILES} 1 name in its usage folder is not a day file of today or earlier; this page reads day files only.`);
    expect(one).not.toContain('not read');
    writeFileSync(join(dir, '2999-01-01.jsonl'), '');
    const two = costsBlock(costsOf(wholeLedgerRoot(), stateDir));
    expect(two).toContain(`${NO_USAGE_FILES} 2 names in its usage folder are not day files of today or earlier; this page reads day files only.`);
  });

  it.each([
    [1, '1 name in its usage folder is not a day file of today or earlier; this page reads day files only.', ['not-a-day.jsonl']],
    [2, '2 names in its usage folder are not day files of today or earlier; this page reads day files only.', ['not-a-day.jsonl', 'also-not.jsonl']],
  ])('a day file read in full beside %i name(s) that are not day files: the figures, the plain line, no lower bound, costsIncomplete false (UI6D-F1, PR140-01)', (_n, sentence, names) => {
    const stateDir = stateWithUsage([{ ts: '2026-12-27T08:00:00Z', costClass: 'subscription' }]);
    for (const name of names) writeFileSync(join(stateDir, 'usage', KEY, name), '');
    const section = costsOf(wholeLedgerRoot(), stateDir);
    const html = costsBlock(section);
    expect(html).toContain('1 subscription');
    expect(html).toContain(sentence);
    expect(html).not.toContain('lower bound');
    // costsIncomplete is Costs' own check. It does not flag these names; the page's pill is a different rule (FU2-F1).
    expect(costsIncomplete(section)).toBe(false);
    // Positive control: the same folder with one day file over the line bound does say it is a lower bound.
    writeFileSync(join(stateDir, 'usage', KEY, '2026-12-26.jsonl'), 'x\n'.repeat(USAGE_LINES_PER_FILE + 1));
    const bounded = costsBlock(costsOf(wholeLedgerRoot(), stateDir));
    expect(bounded).toContain('Not read in full, so every figure is a lower bound.');
    expect(bounded).toContain(sentence);
  });

  it('a usage folder holding only a name the usage read does not count (".jsonl") still says only what is true: no day file (PR133-03)', () => {
    const stateDir = scratch('costs-dotname');
    const dir = join(stateDir, 'usage', KEY);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '.jsonl'), 'x');
    writeFileSync(join(dir, 'notes.txt'), 'x');
    const html = costsBlock(costsOf(wholeLedgerRoot(), stateDir));
    expect(html).toContain('<p>No usage day file is recorded for this project.</p>');
    expect(NO_USAGE_FILES).toBe('No usage day file is recorded for this project.');
    expect(html).not.toMatch(/No usage files/);
  });

  it('a usage section that could not be read says "Not read" once, with the usage reader\'s own reason (UI6A-G4)', () => {
    const root = wholeLedgerRoot();
    const budget = new Budget();
    const targets: UsageTarget[] = [{ projectId: PROJECT, unread: null }];
    // The real usage read, with no state folder: its own reason already begins "not read".
    const usage = usageSectionOf(fixedClock(), null, targets, TENANT, TODAY_MS, budget);
    expect(usage.ok).toBe(false);
    const nar = uiSystem(fixedClock(), [root], budget);
    const html = costsBlock(costsSectionOf({ targets, usage, nowMs: TODAY_MS, budget, bound: PROJECT, rootOf: () => ({ ok: true, nar, root }) }));
    expect(html).toContain('<p>Not read: no installation state folder can be established.</p>');
    expect(html).not.toMatch(/not read: not read/i);
  });

  it('a spent allowance before the ledger is read: "not read in full", with the budget reason, and no absent claim', () => {
    const budget = new Budget();
    budget.admitRead(DEFAULT_LIMITS.readBytes + 1);
    const s = costsOf(wholeLedgerRoot(), EMPTY_STATE(), { budget });
    const html = costsBlock(s);
    expect(html).toContain('Not read in full: the page ran out of its allowance');
    expect(html).not.toContain(LEDGER_ABSENT);
    expect(html).not.toContain('Recorded total');
    expect(costsTile(s)).toContain('Not read in full');
  });

  it('an allowance that runs out before the ledger is read: the ledger is not shown as whole', () => {
    const budget = new Budget();
    // Nearly every byte of the one gather is spent before the ledger is looked at.
    budget.admitRead(DEFAULT_LIMITS.readBytes - 10);
    const s = costsOf(wholeLedgerRoot(), EMPTY_STATE(), { budget });
    expect(costsBlock(s)).toMatch(/Not read in full: the page ran out of its allowance/);
    expect(costsBlock(s)).not.toContain('Recorded total');
  });
});

describe('AI work, as recorded: calls split by role and cost class, with no price on a subscription call', () => {
  it('counts Builder and Reviewer calls, subscription and metered, with turns and tokens where recorded', () => {
    const stateDir = stateWithUsage([
      { ts: '2026-12-27T08:00:00Z', role: 'implementer', costClass: 'subscription', inputTokens: 100, turns: 2 },
      { ts: '2026-12-27T09:00:00Z', role: 'implementer', costClass: 'metered', inputTokens: null, turns: 3 },
      { ts: '2026-12-27T10:00:00Z', role: 'reviewer', costClass: 'subscription', inputTokens: 50, turns: null },
    ]);
    const s = costsOf(wholeLedgerRoot(), stateDir);
    const html = costsBlock(s);
    expect(html).toContain('Builder: 2 calls, 1 subscription and 1 metered. Turns 5. Input tokens 100 (1 call without an input count). Output tokens 4.');
    expect(html).toContain('Reviewer: 1 call, 1 subscription and 0 metered. Turns 0 (1 call without a turn count). Input tokens 50. Output tokens 2.');
    expect(html).toContain('Subscription calls have no price, so no money figure is shown for them.');
  });

  it('a subscription-only project prints no "$" and no "£" anywhere in the costs section, and no ledger means no figure', () => {
    const stateDir = stateWithUsage([
      { ts: '2026-12-27T08:00:00Z', costClass: 'subscription' },
      { ts: '2026-12-26T08:00:00Z', costClass: 'subscription' },
    ]);
    const s = costsOf(rootWith({}), stateDir);
    const html = costsBlock(s);
    expect(html).toContain('Subscription calls have no price');
    expect(html).not.toMatch(/[$£]/);
    expect(costsTile(s)).not.toMatch(/[$£]/);
    expect(html).toContain(LEDGER_ABSENT);
  });

  it('a subscription call never shows a money figure, even next to a ledger with money in it', () => {
    const stateDir = stateWithUsage([{ ts: '2026-12-27T08:00:00Z', costClass: 'subscription' }]);
    const html = costsBlock(costsOf(wholeLedgerRoot(), stateDir));
    const aiPart = html.slice(html.indexOf('Builder:'), html.indexOf('Metered spend, as recorded'));
    expect(aiPart).toContain('1 subscription');
    expect(aiPart).not.toMatch(/\$/);
  });

  it('lines the usage read could not read in full say so first, and every figure is a lower bound', () => {
    const stateDir = stateWithUsage([{ ts: '2026-12-27T08:00:00Z', costClass: 'subscription' }]);
    const big = join(stateDir, 'usage', KEY, '2026-12-26.jsonl');
    writeFileSync(big, 'x\n'.repeat(USAGE_LINES_PER_FILE + 1));
    const html = costsBlock(costsOf(wholeLedgerRoot(), stateDir));
    expect(html).toContain('Not read in full, so every figure is a lower bound.');
  });
});

describe('the page: the section, the tile, the sidebar link, the pill, and the phone copy', () => {
  it('the section sits after Status and before My projects, and the sidebar Costs item is an in-page link', () => {
    const html = pageWith(costsOf(wholeLedgerRoot(), EMPTY_STATE()));
    expect(html).toContain('<li class="live"><a href="#costs">Costs</a></li>');
    const at = (s: string) => html.indexOf(s);
    // Each anchor is there (a missing one would be -1 and pass a "less than" on its own: PR133-05).
    for (const id of ['id="status"', 'id="costs"', 'id="projects"']) expect(at(id)).toBeGreaterThan(-1);
    expect(at('id="status"')).toBeLessThan(at('id="costs"'));
    expect(at('id="costs"')).toBeLessThan(at('id="projects"'));
  });

  it('the tile shows today\'s metered amount of this project, from a whole ledger', () => {
    const html = pageWith(costsOf(wholeLedgerRoot(), EMPTY_STATE()));
    expect(html).toContain('<strong>$2.66</strong><span>running cost today</span>');
    expect(html).not.toContain('<em>Not wired yet</em>');
  });

  it('the phone copy shows the same "running cost today" tile as the owner\'s page (UI6A-G7)', () => {
    const s = costsOf(wholeLedgerRoot(), EMPTY_STATE());
    const owner = pageWith(s);
    const phone = pageWith(s, { readOnlyName: 'fixture-desk.example-tailnet.ts.net' });
    expect(costsTile(s)).toContain('<strong>$2.66</strong><span>running cost today</span>');
    expect(owner).toContain(costsTile(s));
    expect(phone).toContain(costsTile(s));
  });

  it('the phone copy shows the same Costs section, word for word', () => {
    const s = costsOf(wholeLedgerRoot(), stateWithUsage([{ ts: '2026-12-27T08:00:00Z', costClass: 'subscription' }]));
    const owner = pageWith(s);
    const phone = pageWith(s, { readOnlyName: 'fixture-desk.example-tailnet.ts.net' });
    expect(costsHtml(phone)).not.toBe('');
    expect(costsHtml(phone)).toBe(costsHtml(owner));
    expect(phone).toContain('<li class="live"><a href="#costs">Costs</a></li>');
  });

  it('a section that could not be read says so, and the tile says "Not read"', () => {
    const html = pageWith(undefined);
    expect(html).toContain('<p class="muted">Not read: this page could not identify its checkout.</p>');
    expect(html).toContain('<strong class="word">Not read</strong><span>running cost today</span>');
  });

  it('a malformed ledger turns the page pill amber, not green', () => {
    const malformed = costsOf(rootWith({ [LEDGER]: 'not json' }), EMPTY_STATE());
    expect(costsIncomplete(malformed)).toBe(true);
    expect(pageWith(malformed)).toContain('Not everything could be read');
    expect(pageWith(malformed)).not.toContain('Emergency stop is off');
    // An absent ledger and an absent configuration are recorded states, not a read that failed: the page stays as it was.
    const absent = costsOf(rootWith({}), EMPTY_STATE());
    expect(costsIncomplete(absent)).toBe(false);
    expect(pageWith(absent)).toContain('Emergency stop is off');
  });

  it('hostile text in a project name is escaped in the section', () => {
    const section: CostsSection = {
      ok: true,
      omittedProjects: 0,
      projects: [{ projectId: '<img src=x onerror=alert(1)>', bound: true, ai: { kind: 'unread', reason: 'not read: x' }, ledger: { kind: 'absent' }, caps: { kind: 'absent' } }],
    };
    const html = costsBlock(section);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('the costs section names no sample figure and no pound sign for any state of the page', () => {
    const states: CostsSection[] = [
      costsOf(wholeLedgerRoot(), EMPTY_STATE()),
      costsOf(rootWith({}), EMPTY_STATE()),
      costsOf(rootWith({ [LEDGER]: 'x' }), EMPTY_STATE()),
      { ok: false, reason: 'not read: the page clock could not be read' },
    ];
    for (const s of states) expect(costsBlock(s)).not.toContain('£');
    // The only dollar figures are the ones the fixture's files hold (PR133-05): the whole ledger's total and today's
    // amount, and the three stops. Every other state prints no dollar sign at all.
    const figures = (s: CostsSection): string[] => costsBlock(s).match(/\$[0-9][0-9,.]*[0-9]/g) ?? [];
    expect(figures(states[0] as CostsSection)).toEqual(['$3.66', '$2.66', '$240.00', '$50.00', '$10.00']);
    // The pattern above needs two digits, so an invented "$5" would slip past it: the dollar signs are counted too (PR133-07).
    expect((costsBlock(states[0] as CostsSection).match(/\$/g) ?? []).length).toBe(5);
    for (const s of states.slice(1)) expect(costsBlock(s)).not.toContain('$');
  });

  it('the tile is a figure only when the ledger was read whole', () => {
    expect(costsTile(costsOf(rootWith({ [LEDGER]: '{' }), EMPTY_STATE()))).not.toMatch(/\$/);
    expect(costsTile(costsOf(wholeLedgerRoot(), EMPTY_STATE()))).toContain('$2.66');
  });
});

describe('clause coverage: each field the ledger reader requires, each branch of the readers', () => {
  const valid = { requestId: 'GKREQ-fld001', at: '2026-12-27T08:00:00Z', cost: 5 };
  const base = (): Record<string, unknown> => entryOf(valid);
  const without = (key: string): Record<string, unknown> => {
    const e = base();
    if (key === 'usage.inputTokens' || key === 'usage.outputTokens') {
      const usage = { ...(e['usage'] as Record<string, unknown>) };
      delete usage[key.slice('usage.'.length)];
      return { ...e, usage };
    }
    delete e[key];
    return e;
  };

  it.each(['requestId', 'projectId', 'phaseId', 'at', 'costMicroUsd', 'usage', 'usage.inputTokens', 'usage.outputTokens'])(
    'a ledger entry without %s is malformed, and no total is given',
    (key) => {
      const root = rootWith({ [LEDGER]: JSON.stringify({ entries: [without(key)] }) });
      const html = costsBlock(costsOf(root, EMPTY_STATE()));
      expect(html).toContain(`Not read: ${LEDGER_MALFORMED}.`);
      expect(html).not.toContain('Recorded total');
    },
  );

  it('a ledger with an entry of the wrong shape (not an object) is malformed', () => {
    expect(parseLedgerText(JSON.stringify({ entries: ['x'] }), TODAY_MS)).toMatchObject({ kind: 'unread', reason: LEDGER_MALFORMED });
  });

  it('the first and the last entry are the earliest and the latest, whatever the order in the file', () => {
    const root = rootWith({
      [LEDGER]: ledgerText([
        { requestId: 'GKREQ-ord001', at: '2026-12-27T08:05:00Z', cost: 1 },
        { requestId: 'GKREQ-ord002', at: '2026-12-03T09:00:00Z', cost: 1 },
      ]),
    });
    const s = costsOf(root, EMPTY_STATE());
    const html = costsBlock(s);
    expect(html).toContain('First entry: 3 Dec 2026, 09:00 UTC. Last entry: 27 Dec 2026, 08:05 UTC.');
  });

  it('a ledger with an empty entries list says that no metered spend is recorded (not a total)', () => {
    const root = rootWith({ [LEDGER]: JSON.stringify({ entries: [] }) });
    const s = costsOf(root, EMPTY_STATE());
    const html = costsBlock(s);
    expect(html).toContain('The ledger holds no entries, so no metered spend is recorded.');
    expect(html).not.toContain('Recorded total');
    expect(html).toContain(`${NO_METERED_TODAY}.`);
    expect(costsTile(s)).toContain(`<strong class="word">${NO_METERED_TODAY}</strong>`);
  });

  it('a gatekeeper configuration that is a folder is not read (the link wording)', () => {
    const root = rootWith({ [`${CONFIG}/inside.txt`]: 'x' });
    expect(costsBlock(costsOf(root, EMPTY_STATE()))).toContain(`Not read: ${CAPS_LINK}.`);
  });

  it('a gatekeeper configuration over the read size is not read (the too-large wording)', () => {
    const root = rootWith({ [CONFIG]: 'x'.repeat(1024 * 1024 + 1) });
    expect(costsBlock(costsOf(root, EMPTY_STATE()))).toContain(`Not read: ${CAPS_TOO_LARGE}.`);
  });

  it('a gatekeeper configuration that exists but cannot be read gives the unreadable wording', () => {
    const base = fixedClock();
    const sys: System = { ...base, readText: (p) => (p.endsWith('gatekeeper.json') ? null : base.readText(p)) };
    const root = rootWith({ [CONFIG]: CAPS });
    expect(costsBlock(costsOf(root, EMPTY_STATE(), { sys }))).toContain(`Not read: ${CAPS_UNREADABLE}.`);
  });

  it('a ledger whose folder is bound to no registered project is "not read", with the binding reason, and no figure', () => {
    const root = rootWith({ [LEDGER]: ledgerText([{ requestId: 'GKREQ-nb0001', at: '2026-12-27T08:00:00Z', cost: 1 }]) });
    const s = costsSectionOf({
      targets: [{ projectId: PROJECT, unread: null }, { projectId: OTHER, unread: null }],
      usage: usageSectionOf(fixedClock(), EMPTY_STATE(), [{ projectId: PROJECT, unread: null }, { projectId: OTHER, unread: null }], TENANT, TODAY_MS, new Budget()),
      nowMs: TODAY_MS,
      budget: new Budget(),
      bound: PROJECT,
      rootOf: (p) => (p === PROJECT ? { ok: true, nar: uiSystem(fixedClock(), [root], new Budget()), root } : { ok: false, reason: NOT_REGISTERED }),
    });
    const html = costsBlock(s);
    expect(html).toContain('Not read: no project of that name is registered for this tenant.');
    expect(html).toContain('Recorded total: $0.000001.');
  });

  it('a target the usage read did not list is "not read" in the AI part, and a project with no checkout to read is "not read" in the metered part', () => {
    const targets: UsageTarget[] = [{ projectId: PROJECT, unread: null }, { projectId: 'ghost', unread: 'no project of that name is registered for this tenant' }];
    const budget = new Budget();
    const root = wholeLedgerRoot();
    // The ghost has a folder that WOULD be read if the page were to try: the page must not try (its target is unread).
    const usage = usageSectionOf(fixedClock(), EMPTY_STATE(), [{ projectId: PROJECT, unread: null }], TENANT, TODAY_MS, budget);
    const s = costsSectionOf({ targets, usage, nowMs: TODAY_MS, budget, bound: PROJECT, rootOf: () => ({ ok: true, nar: uiSystem(fixedClock(), [root], budget), root }) });
    if (!s.ok) throw new Error('section not ok');
    const ghost = s.projects.find((p) => p.projectId === 'ghost');
    expect(ghost?.ai).toEqual({ kind: 'unread', reason: 'not read: no project of that name is registered for this tenant' });
    expect(ghost?.ledger).toEqual({ kind: 'unread', reason: 'not read: no project of that name is registered for this tenant' });
  });

  it('a usage section that is not available gives the AI part its reason, and the metered part is still read', () => {
    const root = wholeLedgerRoot();
    const budget = new Budget();
    const nar = uiSystem(fixedClock(), [root], budget);
    const targets: UsageTarget[] = [{ projectId: PROJECT, unread: null }];
    const none = costsSectionOf({ targets, usage: undefined, nowMs: TODAY_MS, budget, bound: PROJECT, rootOf: () => ({ ok: true, nar, root }) });
    const failed = costsSectionOf({ targets, usage: { ok: false, reason: 'not read: the usage folder could not be listed' }, nowMs: TODAY_MS, budget, bound: PROJECT, rootOf: () => ({ ok: true, nar, root }) });
    if (!none.ok || !failed.ok) throw new Error('section not ok');
    expect(none.projects[0]?.ai).toEqual({ kind: 'unread', reason: 'not read: this page could not identify its checkout' });
    expect(failed.projects[0]?.ai).toEqual({ kind: 'unread', reason: 'not read: the usage folder could not be listed' });
    expect(none.projects[0]?.ledger).toMatchObject({ kind: 'read', totalMicro: 3_660_000 });
    expect(failed.projects[0]?.ledger).toMatchObject({ kind: 'read', totalMicro: 3_660_000 });
  });

  it('a page clock that cannot be read gives one not-read section, and no figure', () => {
    const s = costsSectionOf({ targets: [{ projectId: PROJECT, unread: null }], usage: undefined, nowMs: Number.NaN, budget: new Budget(), bound: PROJECT, rootOf: () => ({ ok: false, reason: NOT_REGISTERED }) });
    expect(s).toEqual({ ok: false, reason: 'not read: the page clock could not be read' });
    expect(costsBlock(s)).toContain('Not read: the page clock could not be read.');
  });

  it('costsIncomplete is true for a section not read, an unread ledger, an unread configuration, or a project left out; false for absent files', () => {
    const project = (ledger: LedgerRead, caps: CapsRead): CostsProject => ({
      projectId: PROJECT,
      bound: true,
      ai: { kind: 'unread', reason: 'not read: x' },
      ledger,
      caps,
    });
    const absent = { kind: 'absent' } as const;
    expect(costsIncomplete({ ok: false, reason: 'x' })).toBe(true);
    expect(costsIncomplete({ ok: true, projects: [project(absent, absent)], omittedProjects: 1 })).toBe(true);
    expect(costsIncomplete({ ok: true, projects: [project({ kind: 'unread', reason: 'x' }, absent)], omittedProjects: 0 })).toBe(true);
    expect(costsIncomplete({ ok: true, projects: [project(absent, { kind: 'unread', reason: 'x' })], omittedProjects: 0 })).toBe(true);
    expect(costsIncomplete({ ok: true, projects: [project(absent, absent)], omittedProjects: 0 })).toBe(false);
    expect(costsIncomplete(undefined)).toBe(false);
  });

  it('a subscription-only project says it has no price; a metered-only project does not say it (the price line is only for subscription calls)', () => {
    const metered = stateWithUsage([{ ts: '2026-12-27T08:00:00Z', costClass: 'metered' }]);
    const html = costsBlock(costsOf(wholeLedgerRoot(), metered));
    expect(html).toContain('Builder: 1 call, 0 subscription and 1 metered.');
    expect(html).not.toContain('Subscription calls have no price');
    const subscription = costsBlock(costsOf(wholeLedgerRoot(), stateWithUsage([{ ts: '2026-12-27T08:00:00Z', costClass: 'subscription' }])));
    expect(subscription).toContain('Reviewer: no calls recorded in the files read.');
  });

  it('a record whose output count is not recorded is counted as unrecorded, not as zero', () => {
    const stateDir = stateWithUsage([
      { ts: '2026-12-27T08:00:00Z', outputTokens: 7 },
      { ts: '2026-12-27T09:00:00Z', outputTokens: null },
    ]);
    expect(costsBlock(costsOf(wholeLedgerRoot(), stateDir))).toContain('Output tokens 7 (1 call without an output count).');
  });

  it('the tile shows the bound project\'s ledger, not the first project listed', () => {
    const other: CostsProject = {
      projectId: OTHER,
      bound: false,
      ai: { kind: 'unread', reason: 'not read: x' },
      ledger: { kind: 'read', entries: 1, repeats: 0, unresolved: 0, totalMicro: 9_000_000, firstMs: TODAY_MS, lastMs: TODAY_MS, todayMicro: 9_000_000, todayEntries: 1 },
      caps: { kind: 'absent' },
    };
    const bound: CostsProject = { projectId: PROJECT, bound: true, ai: { kind: 'unread', reason: 'not read: x' }, ledger: { kind: 'absent' }, caps: { kind: 'absent' } };
    expect(costsTile({ ok: true, projects: [other, bound], omittedProjects: 0 })).toContain('<strong class="word">No ledger</strong>');
  });

  it('the tile shows no figure when no project is the bound one', () => {
    expect(costsTile({ ok: true, projects: [], omittedProjects: 0 })).toContain('<strong class="word">Not read</strong>');
  });

  it('a ledger that is shared with another name (a second link to the same file) is not read', () => {
    const root = wholeLedgerRoot();
    const elsewhere = scratch('costs-shared');
    linkSync(join(root, ...LEDGER_PATH), join(elsewhere, 'shared-ledger.json'));
    expect(costsBlock(costsOf(root, EMPTY_STATE()))).toContain(`Not read: ${LEDGER_LINK}.`);
  });

  it('an allowance that runs out while the ledger is being read gives "not read in full", not the unreadable wording', () => {
    const budget = new Budget();
    // Almost every byte is spent, so the ledger's own read is the one that runs out (the allowance was not spent before it).
    budget.admitRead(DEFAULT_LIMITS.readBytes - 10);
    const html = costsBlock(costsOf(wholeLedgerRoot(), EMPTY_STATE(), { budget }));
    expect(html).toContain('Not read in full: the page ran out of its allowance');
    expect(html).not.toContain(LEDGER_UNREADABLE);
  });

  it('a registered project the usage read did not return is "not read" in the AI part, with its own reason', () => {
    const budget = new Budget();
    const usage: UsageSection = { ok: true, projects: [], omittedProjects: 0 };
    const s = costsSectionOf({ targets: [{ projectId: PROJECT, unread: null }], usage, nowMs: TODAY_MS, budget, bound: PROJECT, rootOf: () => ({ ok: false, reason: NOT_REGISTERED }) });
    if (!s.ok) throw new Error('section not ok');
    expect(s.projects[0]?.ai).toEqual({ kind: 'unread', reason: 'not read: its usage was not read' });
  });

  it('an allowance already spent when the files are looked for: no file is claimed absent', () => {
    const budget = new Budget();
    budget.admitRead(DEFAULT_LIMITS.readBytes + 1);
    const html = costsBlock(costsOf(rootWith({}), EMPTY_STATE(), { budget }));
    expect(html).not.toContain(LEDGER_ABSENT);
    expect(html).not.toContain(CAPS_ABSENT);
    expect(html).toContain('Not read in full: the page ran out of its allowance');
  });

  it('a budget refused before the usage read is "not read in full" in the AI part of the section too', () => {
    const budget = new Budget();
    budget.admitRead(DEFAULT_LIMITS.readBytes + 1);
    const html = costsBlock(costsOf(wholeLedgerRoot(), EMPTY_STATE(), { budget }));
    const aiPart = html.slice(html.indexOf('AI work, as recorded'), html.indexOf('Metered spend, as recorded'));
    expect(aiPart).toContain('Not read in full: the page ran out of its allowance');
    expect(aiPart).not.toContain(NO_USAGE_FILES);
  });

  it('a registered folder that is not its own real checkout is not read at all, and the section says so', async () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: '.projectops/current-state.json' });
    // A plain folder with a config and a ledger, but no git folder of its own: the page must not read it.
    const plain = scratch('costs-plain');
    mkdirSync(join(plain, '.projectops'), { recursive: true });
    writeFileSync(join(plain, ...LEDGER_PATH), ledgerText([{ requestId: 'GKREQ-pln001', at: '2026-12-27T07:00:00Z', cost: 2_000_000 }]));
    const inst: Installation = makeInstallation([
      { projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) },
      { projectId: OTHER, tenant: TENANT, governedRoot: canonicalPath(plain), repository: OTHER_REPO },
    ]);
    confirmInstallation(inst);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2031-05-05T12:00:00Z'));
    try {
      const page = createPage({ sys: fixedClock(), root, source: { installRoot: inst.root, stateDir: inst.stateDir }, refreshMs: 0, statusFor: [OTHER] });
      const h = await startUiServer({ port: 0, app: page });
      let html: string;
      try {
        html = await (await fetch(h.url, { headers: { Authorization: `Basic ${Buffer.from(`owner:${h.key}`, 'utf8').toString('base64')}` } })).text();
      } finally {
        await h.close();
      }
      const section = costsHtml(html);
      expect(section).toContain(`<h3>${OTHER}</h3>`);
      expect(section).toContain('Not read: its folder is not its own real checkout, so it is not read.');
      expect(section).not.toContain('Recorded total: $2.00.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a bound-folder project whose registry line does not match its repository is "not read", with the binding reason', async () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: '.projectops/current-state.json' });
    const other = makeCheckout();
    writeProjectConfig(other, OTHER);
    const cfgPath = join(other, '.projectops', 'project-config.json');
    writeFileSync(cfgPath, readFileSync(cfgPath, 'utf8').replace(REPOSITORY, OTHER_REPO));
    git(other, ['remote', 'add', 'origin', `https://${OTHER_REPO}.git`]);
    // The same ledger as the bound case below shows as "$1.50": here it must not be read (UI6A-G7).
    writeFileSync(join(other, ...LEDGER_PATH), ledgerText([{ requestId: 'GKREQ-oth001', at: '2026-12-27T07:00:00Z', cost: 1_500_000 }]));
    const inst: Installation = makeInstallation([
      { projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) },
      { projectId: OTHER, tenant: TENANT, governedRoot: canonicalPath(other), repository: 'github.com/example/elsewhere' },
    ]);
    confirmInstallation(inst);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2031-05-05T12:00:00Z'));
    try {
      const page = createPage({ sys: fixedClock(), root, source: { installRoot: inst.root, stateDir: inst.stateDir }, refreshMs: 0, statusFor: [OTHER] });
      const h = await startUiServer({ port: 0, app: page });
      let html: string;
      try {
        html = await (await fetch(h.url, { headers: { Authorization: `Basic ${Buffer.from(`owner:${h.key}`, 'utf8').toString('base64')}` } })).text();
      } finally {
        await h.close();
      }
      const section = costsHtml(html);
      expect(section).toContain(`<h3>${OTHER}</h3>`);
      expect(section).toContain('Not read: its checkout is not bound to this project in the registry (the repository does not match), so it is not read.');
      expect(section).not.toContain('Recorded total: $1.50.');
      expect(section).not.toContain('$1.50');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the folder of a --status project: the allowance is said before "not bound" or "not a real checkout" (UI6A-G2)', () => {
  /** Two registered projects of one tenant, and the page's identity for the first. */
  function world(otherFolder: 'checkout' | 'plain'): { readonly root: string; readonly other: string; readonly inst: Installation } {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: '.projectops/current-state.json' });
    let other: string;
    if (otherFolder === 'plain') {
      other = scratch('costs-plain');
      mkdirSync(join(other, '.projectops'), { recursive: true });
    } else {
      other = makeCheckout();
      writeProjectConfig(other, OTHER);
      const cfgPath = join(other, '.projectops', 'project-config.json');
      writeFileSync(cfgPath, readFileSync(cfgPath, 'utf8').replace(REPOSITORY, OTHER_REPO));
      git(other, ['remote', 'add', 'origin', `https://${OTHER_REPO}.git`]);
    }
    const inst: Installation = makeInstallation([
      { projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) },
      { projectId: OTHER, tenant: TENANT, governedRoot: canonicalPath(other), repository: OTHER_REPO },
    ]);
    confirmInstallation(inst);
    return { root, other: canonicalPath(other), inst };
  }
  const identityOf = (sys: System, w: { readonly root: string; readonly inst: Installation }): IdentityOk => {
    const id = deriveIdentity({ sys, root: w.root, source: { installRoot: w.inst.root, stateDir: w.inst.stateDir } }, new Budget());
    if (!id.ok) throw new Error(`no identity: ${id.reason}`);
    return id;
  };

  it('with the allowance whole, the bound folder is given', () => {
    const w = world('checkout');
    const sys = fixedClock();
    const got = rootOfProject(sys, identityOf(sys, w), w.root, OTHER, new Budget());
    expect(got).toMatchObject({ ok: true, root: w.other });
  });

  it('an allowance already spent is said at once: the folder is not looked at, so it is not called "not a real checkout"', () => {
    const w = world('plain');
    const sys = fixedClock();
    const id = identityOf(sys, w);
    // With the allowance whole, this plain folder is refused as not a real checkout.
    expect(rootOfProject(sys, id, w.root, OTHER, new Budget())).toEqual({ ok: false, reason: NOT_REAL_CHECKOUT });
    const spent = new Budget();
    spent.admitRead(DEFAULT_LIMITS.readBytes + 1);
    const got = rootOfProject(sys, id, w.root, OTHER, spent);
    expect(got.ok).toBe(false);
    if (got.ok) throw new Error('unreachable');
    expect(got.reason).toMatch(/^not read in full: the page ran out of its allowance/);
  });

  it('an allowance that runs out on the git read that binds the folder is said, never "not bound" (UI6A-G2)', () => {
    const w = world('checkout');
    const base = fixedClock();
    const id = identityOf(base, w);
    // The budget's clock moves an hour on the first System `exec` call, and on no other call. `exec` is what bindCheckout makes
    // (realRegisteredFolder only looks at the file system), so the look runs whole and the allowance is spent by the binding:
    // the check after bindCheckout is the one that fires.
    let now = 1_000;
    const seen: string[] = [];
    let trippedOn: string | null = null;
    const sys = new Proxy(base, {
      get(target, prop, receiver): unknown {
        const value: unknown = Reflect.get(target, prop, receiver);
        if (typeof value !== 'function') return value;
        const name = String(prop);
        return (...args: unknown[]): unknown => {
          seen.push(name);
          if (name === 'exec' && trippedOn === null) {
            trippedOn = name;
            now += 60 * 60 * 1000;
          }
          return Reflect.apply(value, target, args);
        };
      },
    });
    const budget = new Budget(DEFAULT_LIMITS, () => now);
    const got = rootOfProject(sys, id, w.root, OTHER, budget);
    // Positive controls: the look ran before the binding's exec, and it was exec that tripped the clock.
    const execAt = seen.indexOf('exec');
    expect(execAt).toBeGreaterThan(0);
    expect(seen.slice(0, execAt).length).toBeGreaterThan(0);
    expect(trippedOn).toBe('exec');
    expect(got.ok).toBe(false);
    if (got.ok) throw new Error('unreachable');
    expect(got.reason).toMatch(/^not read in full: the page ran out of its time allowance/);
    expect(got.reason).not.toBe(NOT_BOUND);
    expect(got.reason).not.toBe(NOT_REAL_CHECKOUT);
  });

  it('an allowance that runs out DURING the real-folder look is said, never "not a real checkout" (UI6A-G8)', () => {
    const w = world('plain');
    const base = fixedClock();
    const id = identityOf(base, w);
    // The same trip as above, spent by the first System call that names the other folder: that call is the real-folder look itself.
    // The look of a plain folder answers "not a real checkout" when it is not refused, so the answer alone cannot show the clock.
    // The one clock both the System proxy and the budget read: the proxy moves it an hour on the first System call that names
    // the other folder, which is the real-folder look (the folder is not bound or looked at before it).
    const clock = { now: 1_000 };
    let tripped = false;
    const inOther = (v: unknown): boolean => typeof v === 'string' && v.toLowerCase().replace(/\\/g, '/').includes(w.other.toLowerCase().replace(/\\/g, '/'));
    const tripping = new Proxy(base, {
      get(target, prop, receiver): unknown {
        const value: unknown = Reflect.get(target, prop, receiver);
        if (typeof value !== 'function') return value;
        return (...args: unknown[]): unknown => {
          if (args.some((a) => inOther(a) || (Array.isArray(a) && a.some(inOther)))) {
            tripped = true;
            clock.now += 60 * 60 * 1000;
          }
          return Reflect.apply(value, target, args);
        };
      },
    });
    // Positive control: the same folder with the clock whole is refused as not a real checkout, and no trip happens.
    expect(rootOfProject(base, id, w.root, OTHER, new Budget(DEFAULT_LIMITS, () => 1_000))).toEqual({ ok: false, reason: NOT_REAL_CHECKOUT });
    // The clock is spent during the look: the allowance's reason, and neither the folder sentence nor "not bound".
    const budget = new Budget(DEFAULT_LIMITS, () => clock.now);
    const got = rootOfProject(tripping, id, w.root, OTHER, budget);
    expect(tripped).toBe(true);
    expect(got.ok).toBe(false);
    if (got.ok) throw new Error('unreachable');
    expect(got.reason).toMatch(/^not read in full: the page ran out of its time allowance/);
    expect(got.reason).not.toBe(NOT_REAL_CHECKOUT);
    expect(got.reason).not.toBe(NOT_BOUND);
  });
});

describe('the paths the page reads are the gatekeeper paths (a drift in either fails here)', () => {
  it('the ledger and the configuration are read from the same files the gatekeeper writes and reads', () => {
    expect(LEDGER_PATH.join('/')).toBe(GATEKEEPER_LEDGER_REL);
    expect(CONFIG_PATH.join('/')).toBe(GATEKEEPER_CONFIG_REL);
  });
});

describe('an amount is checked on its own characters in the file, not only on its value (PR133-01)', () => {
  /** A ledger whose one amount is written with exactly these characters (hand-written text: JSON.stringify cannot write them). */
  const rawLedger = (chars: string): string => `{"entries":[${JSON.stringify(entryOf({ requestId: 'GKREQ-raw001', at: '2026-12-27T08:00:00Z', cost: 7 })).replace('"costMicroUsd":7', `"costMicroUsd":${chars}`)}]}`;
  const rawCaps = (field: string, chars: string): string =>
    JSON.stringify({ schemaVersion: '1.0.0', enabled: true, budget: { hardStopAtMicroUsd: 7, phaseHardStopAtMicroUsd: 8, dayHardStopAtMicroUsd: 9 } }).replace(new RegExp(`"${field}":[0-9]`), `"${field}":${chars}`);

  it('the fixtures are what they say: the JSON reader turns each of these into a whole exact number', () => {
    for (const chars of ['9007199254740990.5', '1e-400', '1.0', '1e3', '-0', '2.0E0', '0.0000000000000000000001e22']) {
      expect(rawLedger(chars)).toContain(`"costMicroUsd":${chars}`);
      const value = (JSON.parse(rawLedger(chars)) as { entries: { costMicroUsd: number }[] }).entries[0]?.costMicroUsd;
      expect(Number.isSafeInteger(value)).toBe(true);
    }
  });

  it.each(['9007199254740990.5', '1e-400', '1.0', '1e3', '-0', '2.0E0', '0.0000000000000000000001e22', '1000000.0'])(
    'a ledger amount written as %s gives no amount at all, though its value reads as a whole number',
    (chars) => {
      const s = costsOf(rootWith({ [LEDGER]: rawLedger(chars), [CONFIG]: CAPS }), EMPTY_STATE());
      const html = costsBlock(s);
      expect(html).toContain(`Not read: ${LEDGER_INEXACT}.`);
      expect(html).not.toContain('Recorded total');
      expect(html).not.toContain('Dated today');
      // The configuration is still read on its own; no ledger figure is anywhere.
      expect(html.match(/\$[0-9][0-9,.]*[0-9]/g)).toEqual(['$240.00', '$50.00', '$10.00']);
      expect(costsTile(s)).toContain(`Not read: ${LEDGER_INEXACT}.`);
      expect(costsTile(s)).not.toContain('$');
      expect(costsIncomplete(s)).toBe(true);
    },
  );

  it.each(['7', '0', '1000000', '9007199254740991'])('a ledger amount written as plain digits (%s) is read', (chars) => {
    const s = costsOf(rootWith({ [LEDGER]: rawLedger(chars) }), EMPTY_STATE());
    if (!s.ok) throw new Error('section not ok');
    expect(s.projects[0]?.ledger).toMatchObject({ kind: 'read', totalMicro: Number(chars) });
  });

  it('one amount that is not plain digits among good ones refuses the whole ledger', () => {
    const good = JSON.stringify(entryOf({ requestId: 'GKREQ-ok0001', at: '2026-12-27T08:00:00Z', cost: 5 }));
    const bad = JSON.stringify(entryOf({ requestId: 'GKREQ-bad002', at: '2026-12-26T08:00:00Z', cost: 7 })).replace('"costMicroUsd":7', '"costMicroUsd":7.0');
    const html = costsBlock(costsOf(rootWith({ [LEDGER]: `{"entries":[${good},${bad}]}` }), EMPTY_STATE()));
    expect(html).toContain(`Not read: ${LEDGER_INEXACT}.`);
    expect(html).not.toContain('$');
  });

  it('a repeated amount key in one entry: the amount read is the last one, and its characters are the ones checked', () => {
    const twice = (first: string, last: string): string => rawLedger(`${first},"costMicroUsd":${last}`);
    const bad = costsBlock(costsOf(rootWith({ [LEDGER]: twice('5', '6.0') }), EMPTY_STATE()));
    expect(bad).toContain(`Not read: ${LEDGER_INEXACT}.`);
    expect(bad).not.toContain('$');
    const good = costsOf(rootWith({ [LEDGER]: twice('5.5', '6') }), EMPTY_STATE());
    if (!good.ok) throw new Error('section not ok');
    expect(good.projects[0]?.ledger).toMatchObject({ kind: 'read', totalMicro: 6 });
  });

  it.each([
    ['hardStopAtMicroUsd', '9007199254740990.5'],
    ['hardStopAtMicroUsd', '7.0'],
    ['phaseHardStopAtMicroUsd', '8e0'],
    ['phaseHardStopAtMicroUsd', '1e-400'],
    ['dayHardStopAtMicroUsd', '9.0'],
    ['dayHardStopAtMicroUsd', '-0'],
  ])('a hard stop (%s) written as %s shows no hard stop, though its value reads as a whole number', (field, chars) => {
    const text = rawCaps(field, chars);
    expect(text).toContain(`"${field}":${chars}`);
    const s = costsOf(rootWith({ [CONFIG]: text }), EMPTY_STATE());
    const html = costsBlock(s);
    expect(html).toContain(`Not read: ${CAPS_INEXACT}.`);
    expect(html).not.toContain('Hard stops written in');
    expect(html).not.toContain('$');
    expect(costsIncomplete(s)).toBe(true);
  });

  it('when the runtime hands over no characters for a number, no amount is shown (the check fails closed)', () => {
    const real = JSON.parse.bind(JSON);
    type Reviver = (this: unknown, key: string, value: unknown) => unknown;
    // The same reader, with the third argument (the characters) withheld from the caller's function.
    const spy = vi.spyOn(JSON, 'parse').mockImplementation((text: string, reviver?: Reviver) =>
      real(text, reviver === undefined ? undefined : function (this: unknown, key: string, value: unknown) {
        return reviver.call(this, key, value);
      }),
    );
    try {
      expect(parseAmountsExact('{"costMicroUsd":7}')).toEqual({ value: { costMicroUsd: 7 }, exact: false });
      expect(parseLedgerText(ledgerText([{ requestId: 'GKREQ-nch001', at: '2026-12-27T08:00:00Z', cost: 7 }]), TODAY_MS)).toEqual({ kind: 'unread', reason: LEDGER_INEXACT });
    } finally {
      spy.mockRestore();
    }
    expect(parseAmountsExact('{"costMicroUsd":7}')).toEqual({ value: { costMicroUsd: 7 }, exact: true });
  });

  it('only numbers under an amount key are checked: other numbers may be written any way', () => {
    expect(parseAmountsExact('{"usage":{"inputTokens":1.0e2},"costMicroUsd":12}')).toEqual({ value: { usage: { inputTokens: 100 }, costMicroUsd: 12 }, exact: true });
    expect(parseAmountsExact('{"deep":[{"dayHardStopAtMicroUsd":1.0}]}')?.exact).toBe(false);
    expect(parseAmountsExact('{"costMicroUsd":01}')).toBeNull();
    expect(parseAmountsExact('{"costMicroUsd":"7.0"}')?.exact).toBe(true);
  });

  it.each([
    ['the ledger', 'gatekeeper-ledger.json', LEDGER_TOO_LARGE, 'Recorded total'],
    ['the configuration', 'gatekeeper.json', CAPS_TOO_LARGE, 'Hard stops written in'],
  ])('%s replaced by a larger file between the look and the read is refused as too large (PR133-02)', (_name, file, words, figure) => {
    const base = fixedClock();
    // The look sees the small file on disk; the read returns a valid document padded past the limit.
    const pad = ' '.repeat(1024 * 1024 + 1);
    const sys: System = { ...base, readText: (p) => (p.endsWith(file) ? `${base.readText(p) ?? ''}${pad}` : base.readText(p)) };
    const html = costsBlock(costsOf(wholeLedgerRoot(), EMPTY_STATE(), { sys }));
    expect(html).toContain(`Not read: ${words}.`);
    expect(html).not.toContain(figure);
  });
});

describe('the ledger reader as a pure function', () => {
  it('parseLedgerText refuses a document that is not an object with an entries list', () => {
    expect(parseLedgerText('[]', TODAY_MS)).toMatchObject({ kind: 'unread' });
    expect(parseLedgerText('null', TODAY_MS)).toMatchObject({ kind: 'unread' });
  });
});

describe('the ledger dates are read by the strict helper, as Activity reads its times (UI6A-G9)', () => {
  // The ledger is hand-written raw JSON text, as a damaged or hand-edited file would be. `atToken` is the raw JSON token of `at`.
  const entryWith = (requestId: string, atToken: string): string =>
    `{"requestId":"${requestId}","projectId":"${PROJECT}","phaseId":"p1","model":"fixture-model","usage":{"inputTokens":100,"outputTokens":20},"costMicroUsd":500000,"at":${atToken}}`;
  const ledgerWithAt = (atToken: string): string => `{"entries":[${entryWith('GKREQ-tm0001', atToken)}]}`;
  // Each form is an unreadable time: the ledger is malformed as a whole, as an entry with an invalid field is today.
  const unreadableTimes: ReadonlyArray<readonly [string, string]> = [
    ['an impossible day, 30 February', '"2026-02-30T08:00:00Z"'],
    ['an impossible day, 31 April', '"2026-04-31T08:00:00Z"'],
    ['an impossible month', '"2026-13-01T08:00:00Z"'],
    ['the hour 24', '"2026-01-01T24:00:00Z"'],
    ['no Z', '"2026-01-01T08:00:00"'],
    ['an offset', '"2026-01-01T08:00:00+02:00"'],
    ['no seconds', '"2026-01-01T08:00Z"'],
    ['a lower-case z', '"2026-01-01T08:00:00z"'],
    ['four fraction digits', '"2026-01-01T08:00:00.1234Z"'],
    ['a number', '1767254400000'],
    ['null', 'null'],
  ];
  it.each(unreadableTimes)('%s: the ledger is not read, and no amount is shown', (_what, atToken) => {
    expect(parseLedgerText(ledgerWithAt(atToken), TODAY_MS)).toEqual({ kind: 'unread', reason: LEDGER_MALFORMED });
  });

  it('an impossible time on a REPEATED request is still malformed: every entry is checked, not only the one kept (the repeat is not dropped first)', () => {
    const repeated = `{"entries":[${entryWith('GKREQ-tm0002', '"2026-01-01T08:00:00Z"')},${entryWith('GKREQ-tm0002', '"2026-02-30T08:00:00Z"')}]}`;
    expect(parseLedgerText(repeated, TODAY_MS)).toEqual({ kind: 'unread', reason: LEDGER_MALFORMED });
    // Positive control: the same two entries with a readable repeat are read, and the repeat is counted once.
    const readable = `{"entries":[${entryWith('GKREQ-tm0002', '"2026-01-01T08:00:00Z"')},${entryWith('GKREQ-tm0002', '"2026-01-02T08:00:00Z"')}]}`;
    expect(parseLedgerText(readable, TODAY_MS)).toMatchObject({ kind: 'read', entries: 1, repeats: 1 });
  });

  it('the same impossible day, through the page: the ledger line says malformed, and no total or amount is shown', () => {
    const root = rootWith({ [LEDGER]: ledgerWithAt('"2026-02-30T08:00:00Z"') });
    const html = costsBlock(costsOf(root, EMPTY_STATE()));
    expect(html).toContain(`Not read: ${LEDGER_MALFORMED}.`);
    expect(html).not.toContain('Recorded total');
    expect(html).not.toContain('$');
  });

  it('the readable forms are read, each at its own instant: a whole second, a fraction of one to three digits, 28 February, and a leap day', () => {
    for (const [token, iso] of [
      ['"2026-02-28T08:00:00Z"', '2026-02-28T08:00:00Z'],
      ['"2026-01-01T08:00:00.5Z"', '2026-01-01T08:00:00.5Z'],
      ['"2028-02-29T08:00:00.123Z"', '2028-02-29T08:00:00.123Z'],
    ] as const) {
      const r = parseLedgerText(ledgerWithAt(token), TODAY_MS);
      expect(r).toMatchObject({ kind: 'read', entries: 1, firstMs: Date.parse(iso), lastMs: Date.parse(iso) });
    }
  });
});

describe('through the real gather: a --status project is read from its bound folder only', () => {
  it('a named project bound to its registered folder has its ledger shown; the page names its figures under its own name', async () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: '.projectops/current-state.json' });
    // The second project has its own repository: the registry refuses two projects on one repository.
    const other = makeCheckout();
    writeProjectConfig(other, OTHER);
    const cfgPath = join(other, '.projectops', 'project-config.json');
    writeFileSync(cfgPath, readFileSync(cfgPath, 'utf8').replace(REPOSITORY, OTHER_REPO));
    git(other, ['remote', 'add', 'origin', `https://${OTHER_REPO}.git`]);
    writeFileSync(join(other, ...LEDGER_PATH), ledgerText([{ requestId: 'GKREQ-oth001', at: '2026-12-27T07:00:00Z', cost: 1_500_000 }]));
    const inst: Installation = makeInstallation([
      { projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) },
      { projectId: OTHER, tenant: TENANT, governedRoot: canonicalPath(other), repository: OTHER_REPO },
    ]);
    confirmInstallation(inst);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2031-05-05T12:00:00Z'));
    try {
      const page = createPage({ sys: fixedClock(), root, source: { installRoot: inst.root, stateDir: inst.stateDir }, refreshMs: 0, statusFor: [OTHER] });
      const h = await startUiServer({ port: 0, app: page });
      let html: string;
      try {
        html = await (await fetch(h.url, { headers: { Authorization: `Basic ${Buffer.from(`owner:${h.key}`, 'utf8').toString('base64')}` } })).text();
      } finally {
        await h.close();
      }
      const section = costsHtml(html);
      expect(section).toContain(`<h3>${OTHER}</h3>`);
      expect(section).toContain('Recorded total: $1.50.');
      // The bound project has no ledger in this fixture, so its line says so.
      expect(section).toContain(LEDGER_ABSENT);
      expect(html).toContain('<strong class="word">No ledger</strong>');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a named project whose allowance runs out is "not read in full", never "not bound" (UI6A-G2)', async () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: '.projectops/current-state.json' });
    const other = makeCheckout();
    writeProjectConfig(other, OTHER);
    const cfgPath = join(other, '.projectops', 'project-config.json');
    writeFileSync(cfgPath, readFileSync(cfgPath, 'utf8').replace(REPOSITORY, OTHER_REPO));
    git(other, ['remote', 'add', 'origin', `https://${OTHER_REPO}.git`]);
    writeFileSync(join(other, ...LEDGER_PATH), ledgerText([{ requestId: 'GKREQ-oth001', at: '2026-12-27T07:00:00Z', cost: 1_500_000 }]));
    const inst: Installation = makeInstallation([
      { projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) },
      { projectId: OTHER, tenant: TENANT, governedRoot: canonicalPath(other), repository: OTHER_REPO },
    ]);
    confirmInstallation(inst);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2031-05-05T12:00:00Z'));
    try {
      const base = fixedClock();
      const otherRoot = canonicalPath(other);
      // The page's time allowance runs out the first time anything inside the named project's folder is read.
      let tripped = false;
      const trip = (p: string): void => {
        if (!tripped && canonicalPath(p).startsWith(otherRoot)) {
          tripped = true;
          vi.setSystemTime(Date.now() + 60 * 60 * 1000);
        }
      };
      const sys: System = {
        ...base,
        readText: (p) => {
          trip(p);
          return base.readText(p);
        },
      };
      const page = createPage({ sys, root, source: { installRoot: inst.root, stateDir: inst.stateDir }, refreshMs: 0, statusFor: [OTHER] });
      const h = await startUiServer({ port: 0, app: page });
      let html: string;
      try {
        html = await (await fetch(h.url, { headers: { Authorization: `Basic ${Buffer.from(`owner:${h.key}`, 'utf8').toString('base64')}` } })).text();
      } finally {
        await h.close();
      }
      expect(tripped).toBe(true);
      const section = costsHtml(html);
      const card = section.slice(section.indexOf(`<h3>${OTHER}</h3>`));
      expect(card).toContain('Not read in full: the page ran out of its time allowance');
      expect(card).not.toContain('not bound');
      expect(card).not.toContain('$1.50');
    } finally {
      vi.useRealTimers();
    }
  });
});
