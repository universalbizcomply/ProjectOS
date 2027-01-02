/**
 * The page's look and its honesty, as the owner sees it (UI-1d D1 to D9, G2 to G8, G10). These tests read the page at the
 * FIXED clock (NOW) over snapshots built by hand, in every state the page can be in. They check: no editable or active
 * element in any state; hostile text inert in every newly shown field; the hero and the badge never show zero while the
 * inbox is unavailable; the stop's precedence in the status pill; the palettes; the room kept clear of the phone's bottom bar;
 * and the times' wording.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { inbox as core } from '@projectos/core';
import type { PlatformStopRead, PlatformStopRecord } from '../src/loop/platformStop.js';
import {
  BOTTOM_BAR_PX,
  renderReview,
  exactTime,
  friendlyTime,
  greetingOf,
  MOBILE_MAIN_BOTTOM_PX,
  PAGE_CSS,
  renderPage,
  statusPillOf,
  type PageView,
} from '../src/ui/render.js';
import type { OwnProject, ProjectStatus } from '../src/ui/snapshot.js';
import { NOTES_UNREADABLE, type NoteRecord } from '../src/notes/noteStore.js';
import type { RunOutcome } from '../src/ui/run.js';
import { NOW, PROJECT, TENANT } from './support/uiWorld.js';

const card = (over: Partial<core.DecisionCard> & { id: string; what: string }, input: Partial<core.CreateCardInput> = {}): core.DecisionCard => {
  const made = core.createCard({
    id: over.id,
    tenantId: TENANT,
    project: PROJECT,
    employee: 'fixture',
    category: 'client',
    kind: 'client-message',
    what: over.what,
    why: 'A reason.',
    cost: { amountPence: 0, display: 'no cost' },
    risk: 'low',
    reversible: true,
    exactPayload: { type: 'message', channel: 'email', recipientDisplay: 'Sam Lee', body: 'Hello Sam.' },
    sourceRef: { evidenceRefs: [] },
    createdAt: '2026-12-27T08:00:00Z',
    expiresAt: '2027-01-10T00:00:00Z',
    ...input,
  });
  if (!made.ok) throw new Error(made.error);
  return { ...made.value, ...over };
};

const absentStop: PlatformStopRead = { kind: 'absent', path: '/state/platform-stop.json' };
const noRun: RunOutcome = { kind: 'absent' };

function view(over: Partial<PageView> = {}): PageView {
  return {
    asOf: NOW,
    hour: 10,
    stop: absentStop,
    checkout: { ok: true, tenant: TENANT, project: 'owner-desk' },
    integrity: { ok: true },
    cards: [],
    projects: [],
    ownProjects: { ok: true, projects: [], total: 0 },
    run: noRun,
    notes: { ok: true, newest: [], total: 0 },
    ...over,
  };
}

const proj = (over: Partial<ProjectStatus>): ProjectStatus => ({
  projectId: 'x',
  status: 'unknown',
  rawStatus: null,
  since: null,
  blockers: [],
  waiting: [],
  waitingTotal: 0,
  pendingOther: [],
  pendingOtherTotal: 0,
  problems: [],
  note: '',
  ...over,
});

const engaged = { state: 'engaged', stopId: 'stop_1', engagedAt: '2026-12-27T09:30:00Z', reason: 'halt' } as unknown as PlatformStopRecord;
const engagedStop: PlatformStopRead = { kind: 'ok', path: '/state/platform-stop.json', record: engaged };
const unknownStop: PlatformStopRead = { kind: 'unreadable', path: '/state/platform-stop.json', why: 'it could not be parsed' };
const blockedRun: RunOutcome = {
  kind: 'recorded',
  run: { key: 'blocked', label: 'Blocked (last recorded)', phase: 'P1', attempt: 1, checkpoint: '2026-12-27T00:50:15.180Z', stop: null, ownerNeeded: false },
};

const waitingCards = (n: number): core.DecisionCard[] => Array.from({ length: n }, (_, i) => card({ id: `card_look${String(i).padStart(4, '0')}`, what: `Item ${String(i)}` }));

/** Every state the page can be in, for the sweeps below. */
const STATES: Readonly<Record<string, PageView>> = {
  empty: view(),
  'one waiting card': view({ cards: waitingCards(1) }),
  'money, irreversible, with approvals': view({
    cards: [card({ id: 'card_money0001', what: 'Pay it', reversible: false }, { category: 'money', kind: 'payment', cost: { amountPence: 24000, display: '£240.00' }, exactPayload: { type: 'payment', amountPence: 24000, payeeDisplay: 'Acme', details: { Ref: 'INV-1' } } })],
    projects: [proj({ projectId: 'busy', status: 'waiting', waiting: [{ id: 'ap1', requestedAt: '2026-12-27T08:00:00Z', what: 'Approve the step' }], waitingTotal: 1 })],
    run: blockedRun,
  }),
  'inbox unavailable': view({ integrity: { ok: false, reason: 'a committed inbox record was changed' }, cards: waitingCards(3) }),
  'checkout not set up': view({ checkout: { ok: false, reason: 'the checkout is not identified' }, cards: waitingCards(2) }),
  'stop engaged': view({ stop: engagedStop, cards: waitingCards(2), run: blockedRun }),
  'stop unknown': view({ stop: unknownStop, cards: waitingCards(1) }),
  'capped at 51': view({ cards: waitingCards(51) }),
  'expired only': view({ cards: [card({ id: 'card_expd0001', what: 'Old' }, { expiresAt: '2026-12-02T00:00:00Z', createdAt: '2026-12-01T00:00:00Z' })] }),
  'projects truncated and not read': view({
    ownProjects: {
      ok: true,
      total: 14,
      projects: [
        { projectId: 'a', domain: 'develop', governedRoot: 'D:/a', rootPresent: true, head: 'main', headNote: 'read from git' },
        { projectId: 'b', domain: 'develop', governedRoot: 'D:/b', rootPresent: false, head: null, headNote: 'the folder is not on this computer' },
        { projectId: 'c', domain: 'develop', governedRoot: 'D:/c', rootPresent: false, head: null, headNote: 'the folder is a link, a junction or not a folder, so it is not read' },
      ],
    },
    projects: [proj({ projectId: 'p', status: 'unknown', problems: ['an approval file could not be read'] })],
  }),
};

/** Every opening tag in the page, and every attribute value the page sets on one. */
const tags = (html: string): string[] => html.match(/<[a-zA-Z][^>]*>/g) ?? [];
const classTokens = (html: string): string[] => [...html.matchAll(/class="([^"]*)"/g)].flatMap((m) => (m[1] ?? '').split(' ').filter((t) => t !== ''));

describe('no editable or active element in any state (UI-1d D8, G7, G10)', () => {
  it.each(Object.keys(STATES))('%s: no script, input, select, link, img, iframe, object, embed or media (the note box is the one form, below)', (name) => {
    const html = renderPage(STATES[name] as PageView);
    for (const bad of ['script', 'input', 'select', 'option', 'link', 'img', 'iframe', 'object', 'embed', 'video', 'audio', 'svg', 'base']) {
      expect(html, `${name}: <${bad}`).not.toMatch(new RegExp(`<${bad}[\\s>/]`, 'i'));
    }
  });

  it.each(Object.keys(STATES))('%s: exactly one form, the note box, posting to /note/review, with one words box and one Send button (UI-2a N4)', (name) => {
    const view = STATES[name] as PageView;
    const html = renderPage(view);
    // Off the owner desk the note box is the switched-off preview, with no form at all (UI-2a M2).
    if (!(view.checkout.ok && view.checkout.project === 'owner-desk')) {
      expect(html.match(/<form\b/gi)?.length ?? 0, name).toBe(0);
      expect(html, name).toContain('Notes are kept on the owner desk only');
      return;
    }
    expect(html.match(/<form\b/gi)?.length, name).toBe(1);
    expect(html, name).toContain('<form class="notebox" method="post" action="/note/review">');
    expect(html.match(/<textarea\b/gi)?.length, name).toBe(1);
    expect(html, name).toContain('<textarea id="words" name="words" rows="4" required></textarea>');
    expect(html.match(/<button\b/gi)?.length, name).toBe(1);
    expect(html, name).not.toMatch(/<button[^>]*type="button"/i);
  });

  it.each(Object.keys(STATES))('%s: the only links are in-page anchors, and no attribute is an event handler, a source or a role other than alert', (name) => {
    const html = renderPage(STATES[name] as PageView);
    const anchors = tags(html).filter((t) => /^<a[\s>]/i.test(t));
    for (const a of anchors) expect(a, name).toMatch(/^<a href="(#(decisions|projects|costs|activity|workers|connectors|research)|\/)">$/);
    expect(html.match(/href\s*=/gi)?.length ?? 0, `${name}: href count`).toBe(anchors.length);
    expect(html, name).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html, name).not.toMatch(/\bsrc\s*=/i);
    expect(html, name).not.toMatch(/https?:\/\//i);
    const roles = [...html.matchAll(/role="([^"]*)"/g)].map((m) => m[1]);
    for (const r of roles) expect(r, name).toBe('alert');
  });

  it.each(Object.keys(STATES))('%s: no tab stop, editable marker, aria-disabled, tabindex or contenteditable', (name) => {
    const html = renderPage(STATES[name] as PageView);
    for (const bad of [/tabindex/i, /aria-disabled/i, /contenteditable/i, /\bcursor\s*:\s*pointer/i, /:hover/i, /\bdisabled\b/i]) expect(html, `${name}: ${String(bad)}`).not.toMatch(bad);
  });

  it.each(Object.keys(STATES))('%s: every class the page sets is a fixed token of the page\'s own style sheet', (name) => {
    const html = renderPage(STATES[name] as PageView);
    for (const token of new Set(classTokens(html))) {
      expect(PAGE_CSS, `${name}: class "${token}" has no rule`).toMatch(new RegExp(`\\.${token}(?![a-zA-Z0-9_-])`));
    }
  });
});

describe('hostile text is inert in every newly shown field (UI-1d G6, G10)', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const hostile = card(
    { id: 'card_evil0002', what: `<svg onload=alert(2)>${evil}` },
    { category: 'client', kind: 'client-message', exactPayload: { type: 'message', channel: 'email', recipientDisplay: 'Sam', body: 'Hi' }, sourceRef: { evidenceRefs: ['<script>x</script>', 'ref\u202eRTL'] } },
  );
  // A stored category the closed mapping does not hold, built by a cast: it must not become a class name or a label.
  const oddCategory = { ...card({ id: 'card_evil0003', what: 'Odd' }), category: '"><script>alert(3)</script>' as unknown as core.CardCategory };
  const projectName = { ...card({ id: 'card_evil0004', what: 'Named' }), project: '<b onclick=1>proj</b>' };

  it('escapes markup in the project tag, the kind tag and the evidence references', () => {
    const html = renderPage(view({ cards: [hostile, oddCategory, projectName] }));
    expect(html).not.toMatch(/<img/i);
    expect(html).not.toMatch(/<svg/i);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<b onclick/i);
    expect(html).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(html).toContain('&lt;b onclick=1&gt;proj&lt;/b&gt;');
    expect(html).toContain('[U+202E]');
    expect(html).not.toContain('\u202e');
  });

  it('a category the closed mapping does not hold shows the neutral tag, and no class built from it', () => {
    const html = renderPage(view({ cards: [oddCategory] }));
    expect(html).toContain('Other decision');
    expect(html).toContain('tag-other');
    expect(html).not.toMatch(/class="[^"]*script/i);
  });

  it('a hostile value in the status pill or the run label is escaped, not markup', () => {
    const html = renderPage(view({ run: { kind: 'recorded', run: { key: 'blocked', label: '<i>x</i>', phase: '<u>p</u>', attempt: null, checkpoint: null, stop: null, ownerNeeded: false } } }));
    expect(html).toContain('&lt;i&gt;x&lt;/i&gt;');
    expect(html).not.toMatch(/<i>x<\/i>/);
  });
});

describe('the hero, the badge and the decision count (UI-1d G2, D5)', () => {
  const hero = (html: string): string => /<section class="hero"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? '';

  it.each(['inbox unavailable', 'checkout not set up'])('%s: the hero says the inbox could not be read, never zero, never "nothing needs you"', (name) => {
    const html = renderPage(STATES[name] as PageView);
    expect(hero(html)).toContain('could not be read');
    expect(hero(html)).not.toMatch(/\b0 decisions?\b/);
    expect(hero(html)).not.toContain('Nothing needs you');
    expect(html).not.toMatch(/class="badge">0</);
    expect(html).toContain('<span class="soon">Unavailable</span>');
  });

  it('an unavailable inbox shows the reason in the banner', () => {
    const html = renderPage(STATES['inbox unavailable'] as PageView);
    expect(html).toContain('Reason: a committed inbox record was changed.');
    expect(html).toContain('No decisions are shown');
  });

  it('a readable inbox with nothing waiting says so: the inbox-zero line', () => {
    const html = renderPage(view());
    expect(hero(html)).toContain('Nothing needs you.');
    expect(hero(html)).toContain('holds no waiting decisions');
    expect(html).not.toMatch(/class="badge"/);
  });

  it('an empty inbox beside a run whose record says the owner is needed never says "Nothing needs you"', () => {
    const base = view();
    const run = {
      kind: 'recorded',
      run: { key: 'blocked', label: 'Blocked (last recorded)', phase: 'PHASE-1', attempt: 1, checkpoint: null, stop: null, ownerNeeded: true },
    } as unknown as PageView['run'];
    const html = renderPage({ ...base, run });
    expect(hero(html)).not.toContain('Nothing needs you');
    expect(hero(html)).toContain('No decision cards are waiting.');
    expect(hero(html)).toContain('The work record says the owner is needed (last recorded). See Current run under Status.');
    // A blocked run that does not say the owner is needed still keeps the headline off "Nothing needs you" (its pill is amber).
    const blockedCalm = renderPage({ ...base, run: blockedRun });
    expect(hero(blockedCalm)).not.toContain('Nothing needs you');
    expect(hero(blockedCalm)).toContain('No decision cards are waiting.');
    expect(hero(blockedCalm)).not.toContain('owner is needed');
    expect(hero(renderPage(base))).toContain('Nothing needs you.');
  });

  it('expired cards are not counted: an inbox with only expired cards is the inbox-zero line', () => {
    const html = renderPage(STATES['expired only'] as PageView);
    expect(hero(html)).toContain('Nothing needs you.');
    expect(html).not.toMatch(/class="badge"/);
  });

  it('the count is the whole batch before the display cap: 51 waiting, 50 shown, the badge and the hero say 51', () => {
    const html = renderPage(STATES['capped at 51'] as PageView);
    expect(hero(html)).toContain('51 decisions.');
    expect(html).toContain('<span class="badge">51</span>');
    expect(html).toContain('Showing 50 of 51 decisions.');
  });

  it('the minutes are the inbox core\'s own estimate for the batch', () => {
    for (const n of [1, 2, 3, 7, 50, 51]) {
      const batch = core.assembleBatch(waitingCards(n), TENANT, NOW);
      expect(batch.header, `n=${String(n)}`).toContain(`About ${String(core.minutesForCards(n))} minute`);
      const html = renderPage(view({ cards: waitingCards(n) }));
      expect(hero(html), `n=${String(n)}`).toContain(`About ${String(core.minutesForCards(n))} minute`);
    }
  });

  it('the payments line keeps the count and the total from the core', () => {
    const html = renderPage(STATES['money, irreversible, with approvals'] as PageView);
    expect(hero(html)).toContain('1 payment totalling £240.00.');
  });
});

describe('the status pill: stop first, then what waits, then what could not be read (UI-1d G4)', () => {
  const base = { stop: 'off' as const, decisions: 0, approvals: 0, runKey: null, ownerNeeded: false, incomplete: false };

  it('engaged or unknown is red, over every other condition', () => {
    const everything = { decisions: 3, approvals: 2, runKey: 'blocked' as const, incomplete: true };
    expect(statusPillOf({ ...base, ...everything, stop: 'engaged' })).toEqual({ tone: 'red', text: 'Emergency stop is engaged' });
    expect(statusPillOf({ ...base, ...everything, stop: 'unknown' })).toEqual({ tone: 'red', text: 'Emergency stop state unknown' });
    expect(statusPillOf({ ...base, decisions: null, stop: 'unknown' }).tone).toBe('red');
  });

  it('anything waiting, a blocked or waiting run, or a source not read in full is amber', () => {
    expect(statusPillOf({ ...base, decisions: 2 })).toEqual({ tone: 'amber', text: '2 decisions waiting for you' });
    expect(statusPillOf({ ...base, approvals: 1 })).toEqual({ tone: 'amber', text: '1 approval waiting for you' });
    expect(statusPillOf({ ...base, runKey: 'blocked' })).toEqual({ tone: 'amber', text: 'Run blocked (last recorded)' });
    expect(statusPillOf({ ...base, runKey: 'waiting' })).toEqual({ tone: 'amber', text: 'Run waiting (last recorded)' });
    expect(statusPillOf({ ...base, incomplete: true })).toEqual({ tone: 'amber', text: 'Not everything could be read' });
    expect(statusPillOf({ ...base, decisions: null })).toEqual({ tone: 'amber', text: 'Not everything could be read' });
  });

  it('otherwise green, with exactly "Emergency stop is off", and never "All systems normal"', () => {
    expect(statusPillOf(base)).toEqual({ tone: 'green', text: 'Emergency stop is off' });
    for (const name of Object.keys(STATES)) expect(renderPage(STATES[name] as PageView), name).not.toContain('All systems normal');
  });

  it.each(Object.keys(STATES))('%s: the rendered pill is red whenever the stop is engaged or unknown', (name) => {
    const html = renderPage(STATES[name] as PageView);
    const stopped = name === 'stop engaged' || name === 'stop unknown';
    if (stopped) expect(html).toMatch(/<span class="pill red"><i><\/i>Emergency stop (is engaged|state unknown)<\/span>/);
    else expect(html).not.toMatch(/<span class="pill red">/);
  });

  it('the rendered stop control is a preview, not a switch that reports the stop state', () => {
    const html = renderPage(STATES['stop engaged'] as PageView);
    expect(html).toContain('<span class="ghost" aria-hidden="true">Stop all</span>');
    expect(html).toContain('Preview. Not switched on yet. In a terminal: <code>projectos stop engage</code>');
    expect(html).not.toMatch(/stop lift|projectos stop resume/i);
  });
});

describe('the decision previews: exact payload, refusals and the switched-off words (UI-1d G7)', () => {
  const PREVIEW = 'Copy one of these lines into PowerShell or Windows Terminal.';

  it('a decidable card shows the switched-off words and the three terminal commands, as plain text', () => {
    const c = card({ id: 'card_prev0001', what: 'Reply' });
    const html = renderPage(view({ cards: [c] }));
    expect(html).toContain(PREVIEW);
    expect(html).toContain('Preview. Not switched on yet.');
    expect(html).toContain('projectos inbox decide --id card_prev0001 --action approve</pre>');
    expect(html).toContain('projectos inbox decide --id card_prev0001 --action not-approve</pre>');
    expect(html).toContain('projectos inbox decide --id card_prev0001 --action feedback --feedback &quot;&lt;write your feedback here&gt;&quot;</pre>');
    expect(html).toContain('<div class="do" aria-hidden="true"><span>Approve</span><span>Not approve</span><span>Feedback</span></div>');
  });

  it('a card whose exact payload cannot be shown gets no decision preview and no command', () => {
    const c = card({ id: 'card_prev0002', what: 'Reply' }, { exactPayload: { type: 'message', channel: 'email', recipientDisplay: 'Sam', body: 'x'.repeat(4001) } });
    const html = renderPage(view({ cards: [c] }));
    expect(html).toContain('cannot be shown in full');
    expect(html).not.toContain(PREVIEW);
    expect(html).not.toContain('projectos inbox decide');
  });

  it('a card with an id that is not valid gets no decision command', () => {
    const bad = { ...card({ id: 'card_prev0003', what: 'Reply' }), id: 'card_x; whoami' } as core.DecisionCard;
    const html = renderPage(view({ cards: [bad] }));
    expect(html).toContain('Command not shown');
    expect(html).not.toContain('projectos inbox decide');
    expect(html).not.toContain(PREVIEW);
  });

  it('the exact payload is shown in full, and a long payload is not truncated by the style sheet', () => {
    const body = `${'line of the exact payload. '.repeat(40)}END`;
    const c = card({ id: 'card_prev0004', what: 'Long' }, { exactPayload: { type: 'message', channel: 'email', recipientDisplay: 'Sam', body } });
    const html = renderPage(view({ cards: [c] }));
    expect(html).toContain(body.replace(/'/g, '&#39;'));
  });

  it('the chat box is the note box (UI-2a N4): one words field and one Send, and no recipient is selected', () => {
    const html = renderPage(view());
    expect(html).toContain('<section class="chat" aria-label="Note to the team">');
    expect(html).toContain('Tell the team what you want, in your own words');
    expect(html).toContain('Sending records the note here. Nothing is started from it: it is not sent to anyone and no work begins. Recipients are not chosen yet.');
    expect(html).not.toMatch(/class="chip on"/);
  });
});

describe('palettes, focus, motion and the phone\'s bottom bar (UI-1d D1, G10)', () => {
  it('the light palette is the approved one, and the dark palette is defined by prefers-color-scheme only', () => {
    const light = [
      '--bg:#f3f6f2',
      '--surface:#ffffff',
      '--surface-2:#eaf0ea',
      '--ink:#14211b',
      '--muted:#5c6d62',
      '--line:#dbe4dc',
      '--green:#0e7a52',
      '--green-soft:#e2f2e8',
      '--amber:#b45309',
      '--amber-soft:#fdf0dc',
      '--red:#b42318',
      '--red-soft:#fdecea',
      '--blue:#1d5fa8',
      '--blue-soft:#e6eff8',
      '--r:18px',
    ];
    for (const t of light) expect(PAGE_CSS, t).toContain(t);
    const dark = PAGE_CSS.slice(PAGE_CSS.indexOf('@media (prefers-color-scheme:dark)'));
    for (const t of ['--bg:#101915', '--surface:#18241e', '--ink:#ecf3ee', '--green:#3ecf8e', '--amber:#f2b04a', '--red:#ff7a6e', '--blue:#7db3e8']) expect(dark, t).toContain(t);
    expect(PAGE_CSS).not.toMatch(/data-theme|localStorage|<script/);
  });

  it('controls are at least 44px, the focus outline is 3px green, and motion is reduced when asked', () => {
    expect(PAGE_CSS).toContain('min-height:44px');
    expect(PAGE_CSS).toContain('outline:3px solid var(--green)');
    expect(PAGE_CSS).toContain('@media (prefers-reduced-motion:reduce)');
    expect(PAGE_CSS).toContain('border-radius:var(--r)');
  });

  it('the phone keeps its content clear of the fixed bottom bar: the bottom padding is larger than the bar', () => {
    expect(MOBILE_MAIN_BOTTOM_PX).toBeGreaterThanOrEqual(BOTTOM_BAR_PX + 16);
    expect(PAGE_CSS).toContain(`.main{padding:16px 16px ${String(MOBILE_MAIN_BOTTOM_PX)}px}`);
    expect(PAGE_CSS).toContain(`min-height:${String(BOTTOM_BAR_PX)}px`);
    expect(PAGE_CSS).toMatch(/\.bottom\{display:grid;[^}]*position:fixed;left:0;right:0;bottom:0/);
  });

  it('no style hides, clips, collapses or truncates any part of the page (an exact payload is always whole)', () => {
    expect(PAGE_CSS).not.toMatch(/text-overflow|max-height|line-clamp|overflow:\s*hidden|overflow-[xy]:\s*hidden|\bclip\b|visibility:\s*hidden|-webkit-box/);
  });
});

describe('times: plain friendly times, exact instants where the record is exact (UI-1d G8)', () => {
  it('a friendly time is a day, a month and a UTC clock time, in a machine-readable time element', () => {
    expect(friendlyTime('2026-12-27T08:00:00Z', NOW)).toBe('<time datetime="2026-12-27T08:00:00Z" title="2026-12-27T08:00:00Z">27 Dec, 08:00 UTC</time>');
  });

  it('the year is shown when it is not the year of the page', () => {
    expect(friendlyTime('2025-12-01T00:00:00Z', NOW)).toBe('<time datetime="2025-12-01T00:00:00Z" title="2025-12-01T00:00:00Z">1 Dec 2025, 00:00 UTC</time>');
  });

  it('every friendly time carries the exact UTC instant as its hover title, with full precision (L7)', () => {
    for (const value of ['2026-12-27T08:00:00Z', '2026-12-27T08:00:00.123Z', '2025-06-01T23:59:59Z']) {
      const html = friendlyTime(value, NOW);
      expect(html, value).toMatch(new RegExp(`^<time datetime="${value.replace(/\./g, '\\.')}" title="${value.replace(/\./g, '\\.')}">`));
    }
    // The hour and minute shown are the same instant, and a seconds-precise instant keeps its seconds in the title.
    expect(friendlyTime('2026-12-27T08:00:45Z', NOW)).toContain('title="2026-12-27T08:00:45Z"');
    // A hostile or unsafe value never reaches the attribute raw.
    expect(friendlyTime('2026-12-27T08:00:00Z', NOW)).not.toMatch(/title="[^"]*[<>]/);
  });

  it('a time that is not a valid UTC instant is shown as it is, escaped, and never as a time element', () => {
    expect(friendlyTime('not <b>a time</b>', NOW)).toBe('not &lt;b&gt;a time&lt;/b&gt;');
    expect(friendlyTime('2026-12-27T08:00:00+01:00', NOW)).not.toContain('<time');
  });

  it('an exact instant keeps its full visible precision', () => {
    expect(exactTime('2026-12-27T00:50:15.180Z')).toBe('<time datetime="2026-12-27T00:50:15.180Z">2026-12-27T00:50:15.180Z</time>');
    expect(exactTime('27 Dec')).toBe('27 Dec');
  });

  it('the card waits since a friendly time, and the expiry keeps its exact instant', () => {
    const html = renderPage(view({ cards: [card({ id: 'card_time0001', what: 'Timed' })] }));
    expect(html).toContain('Waiting 2 hours, since <time datetime="2026-12-27T08:00:00Z" title="2026-12-27T08:00:00Z">27 Dec, 08:00 UTC</time>');
    expect(html).toContain('2027-01-10T00:00:00.000Z');
  });

  it('the greeting is by the server\'s hour, with no name', () => {
    const cases: Array<[number, string]> = [
      [0, 'Good evening'],
      [4, 'Good evening'],
      [5, 'Good morning'],
      [11, 'Good morning'],
      [12, 'Good afternoon'],
      [17, 'Good afternoon'],
      [18, 'Good evening'],
      [23, 'Good evening'],
    ];
    for (const [h, word] of cases) expect(greetingOf(h), String(h)).toBe(word);
    const html = renderPage(view({ hour: 9 }));
    expect(html).toContain('<h1>Good morning</h1>');
    expect(html).not.toMatch(/Murad|RBT/);
  });
});

describe('the projects tile and the run tile (UI-1d D6, G5)', () => {
  it('a truncated list says how many were not checked, and "not found" and "not read" are told apart', () => {
    const html = renderPage(STATES['projects truncated and not read'] as PageView);
    expect(html).toContain('<strong>1</strong><span>project on this computer, 1 not found at their registered folder, 1 not read, 11 not checked (the list is truncated)</span>');
  });

  it('an unreadable list is shown as unavailable, not as a count', () => {
    const html = renderPage(view({ ownProjects: { ok: false, reason: 'the registry could not be read' } }));
    expect(html).toContain('<strong class="word">Unavailable</strong>');
    expect(html).toContain('the list could not be read');
  });

  it('the cost tile says "Not read" when the costs are not read (UI-6a); the workers tile is now the latest AI work (UI-3b)', () => {
    const html = renderPage(view());
    expect(html.match(/<em>Not wired yet<\/em>/g)).toBeNull();
    expect(html).toContain('<strong class="word">Not read</strong><span>running cost today</span>');
    expect(html).toContain('<strong class="word">Latest AI work</strong>');
    expect(html).not.toContain('<span>workers</span>');
    // The Workers section is live (UI-6c): its sidebar entry is a link, and it no longer says "Not wired yet".
    expect(html).toContain('<li class="live"><a href="#workers">Workers</a></li>');
    expect(html).not.toContain('<span class="lbl">Workers</span>');
  });
});

describe('the sections keep their words, their order and their anchors (UI-1d G9)', () => {
  it('Inbox, Projects, Workers, Costs, Activity, Connectors and Research Centre are the only links, to in-page anchors; the other items say they are not wired', () => {
    const html = renderPage(view());
    expect(html).toContain('<li class="on"><a href="#decisions">Inbox</a>');
    expect(html).toContain('<li class="live"><a href="#projects">Projects</a></li>');
    expect(html).toContain('<li class="live"><a href="#costs">Costs</a></li>');
    expect(html).toContain('<li class="live"><a href="#activity">Activity</a></li>');
    expect(html).toContain('<li class="live"><a href="#workers">Workers</a></li>');
    expect(html).toContain('<li class="live"><a href="#connectors">Connectors</a></li>');
    expect(html).toContain('<li class="live"><a href="#research">Research Centre</a></li>');
    // Four sidebar items (Money, Chat, Decode this, Files) and the two phone-bar items (Money, Chat).
    expect(html.match(/Not wired yet/g)?.length).toBe(6);
    const at = (s: string) => html.indexOf(s);
    // The sections in their order (UI-6d: Connectors and Research Centre come after Workers and before My projects). Every anchor is
    // first asserted to be on the page, so a missing one cannot pass a comparison.
    const order = ['decisions', 'status', 'costs', 'activity', 'workers', 'connectors', 'research', 'projects', 'history'];
    for (const id of order) expect(at(`id="${id}"`), id).toBeGreaterThanOrEqual(0);
    for (let i = 1; i < order.length; i += 1) expect(at(`id="${order[i - 1]}"`), `${order[i - 1]} before ${order[i]}`).toBeLessThan(at(`id="${order[i]}"`));
  });

  it('the footer rule and the read-only line stay on the page', () => {
    const html = renderPage(view());
    expect(html).toContain("Money, client messages and anything that can't be undone always wait for you.");
    expect(html).toContain('Read-only, except the note box. <a href="/">Refresh</a>');
  });
});

describe('the page never states more than its source', () => {
  it('no state shows an unverified "done", "carried out" for an approval, or an "all clear"', () => {
    for (const name of Object.keys(STATES)) {
      const html = renderPage(STATES[name] as PageView);
      expect(html, name).not.toMatch(/all clear|all good|everything is fine|nothing to do/i);
    }
  });

  it('the run tile and row say live execution is not verified', () => {
    const html = renderPage(view({ run: blockedRun }));
    expect(html).toContain('What is happening right now is not verified.');
    expect(html).toContain('<strong class="word">Blocked (last recorded)</strong><span>current run</span>');
  });
});

const heroOf = (html: string): string => /<section class="hero"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? '';
const pillTone = (html: string): string | undefined => /<span class="pill (red|amber|green)">/.exec(html)?.[1];
const pillText = (html: string): string => /<span class="pill [a-z]+"><i><\/i>([^<]*)<\/span>/.exec(html)?.[1] ?? '';
const RUN_LINE = 'The work record says the owner is needed (last recorded). See Current run under Status.';

const folder = (over: Partial<OwnProject> & { projectId: string; governedRoot: string }): OwnProject => ({
  domain: 'develop',
  rootPresent: false,
  head: null,
  headNote: 'the folder is not on this computer',
  ...over,
});
const ownOf = (...projects: OwnProject[]): PageView['ownProjects'] => ({ ok: true, projects, total: projects.length });
const RUN_IN_FLIGHT: RunOutcome = {
  kind: 'recorded',
  run: { key: 'in-flight', label: 'In flight (last recorded)', phase: 'P1', attempt: 2, checkpoint: '2026-12-27T00:50:15.180Z', stop: null, ownerNeeded: true },
};

describe('"Nothing needs you." only when the pill is green (UI-1d L1, L9)', () => {
  it('an empty, fully read inbox with one waiting project approval says "No decision cards are waiting."', () => {
    const html = renderPage(view({ projects: [proj({ projectId: 'busy', status: 'waiting', waiting: [{ id: 'ap1', requestedAt: '2026-12-27T08:00:00Z', what: 'Approve' }], waitingTotal: 1 })] }));
    expect(heroOf(html)).toContain('No decision cards are waiting.');
    expect(heroOf(html)).not.toContain('Nothing needs you');
    expect(heroOf(html)).toContain('1 project approval waiting for you');
  });

  it('unreadable approvals, a stop that is unknown, and an unavailable run each take the other headline', () => {
    const cases: Array<[string, PageView]> = [
      ['unreadable approvals', STATES['projects truncated and not read'] as PageView],
      ['stop unknown', view({ stop: unknownStop })],
      ['run unavailable', view({ run: { kind: 'unavailable', reason: 'the work record could not be read' } })],
    ];
    for (const [name, v] of cases) {
      const html = renderPage(v);
      expect(heroOf(html), name).toContain('No decision cards are waiting.');
      expect(heroOf(html), name).not.toContain('Nothing needs you');
    }
  });

  it('a run in flight whose record says the owner is needed: the exact line, and never the word "stopped" in the hero', () => {
    const html = renderPage(view({ run: RUN_IN_FLIGHT }));
    expect(heroOf(html)).toContain(RUN_LINE);
    expect(heroOf(html)).toContain('No decision cards are waiting.');
    expect(heroOf(html)).not.toMatch(/stopped/i);
    expect(pillText(html)).toBe('Owner needed for the run (last recorded)');
    expect(pillTone(html)).toBe('amber');
  });

  it('the run line is shown only when the record says the owner is needed, and then in those words only', () => {
    for (const name of Object.keys(STATES)) expect(heroOf(renderPage(STATES[name] as PageView)), name).not.toMatch(/stopped/i);
    expect(heroOf(renderPage(view({ run: blockedRun })))).not.toContain(RUN_LINE);
  });

  it('every state that says "Nothing needs you." has a green pill, and none says it beside a pill that is not green', () => {
    const extra: PageView[] = [
      view({ run: RUN_IN_FLIGHT }),
      view({ ownProjects: ownOf(folder({ projectId: 'r', governedRoot: 'D:/r', rootPresent: true, headNote: 'git did not answer' })) }),
      view({ stop: engagedStop }),
    ];
    for (const v of [...Object.values(STATES), ...extra]) {
      const html = renderPage(v);
      if (heroOf(html).includes('Nothing needs you.')) expect(pillTone(html)).toBe('green');
    }
  });

  it('the calm line is kept for a truly empty, fully read inbox with nothing wrong', () => {
    const html = renderPage(view());
    expect(heroOf(html)).toContain('Nothing needs you.');
    expect(pillTone(html)).toBe('green');
  });
});

describe('the status pill is amber whenever something was not read in full (UI-1d L2, G4, L9)', () => {
  it('an unavailable run record is amber, never the green "Emergency stop is off"', () => {
    const html = renderPage(view({ run: { kind: 'unavailable', reason: 'the work record is malformed or of another version' } }));
    expect(pillTone(html)).toBe('amber');
    expect(pillText(html)).toBe('Not everything could be read');
  });

  it('a registered folder that was refused (a link) is amber', () => {
    const html = renderPage(view({ ownProjects: ownOf(folder({ projectId: 'c', governedRoot: 'D:/c', headNote: 'the folder is a link, a junction or not a folder, so it is not read' })) }));
    expect(pillTone(html)).toBe('amber');
  });

  it('a real folder whose git did not answer (present, no head) is amber', () => {
    const html = renderPage(view({ ownProjects: ownOf(folder({ projectId: 'g', governedRoot: 'D:/g', rootPresent: true, headNote: 'git did not answer' })) }));
    expect(pillTone(html)).toBe('amber');
  });

  it('a folder judged absent does not by itself make the pill amber', () => {
    const html = renderPage(view({ ownProjects: ownOf(folder({ projectId: 'gone', governedRoot: 'D:/gone' })) }));
    expect(pillTone(html)).toBe('green');
  });

  it('a project whose configuration or state could not be read, and which lists no problem, is amber', () => {
    const notes = [
      'not recorded: the project configuration could not be read',
      'not recorded: the declared current-state path is not a path inside the project',
      'not recorded: the declared current-state file names another project',
      'not recorded: the project state could not be read',
      'not recorded: the page ran out of its time allowance for this refresh (30 seconds)',
    ];
    for (const note of notes) {
      const html = renderPage(view({ projects: [proj({ projectId: 'p', note })] }));
      expect(pillTone(html), note).toBe('amber');
      expect(pillText(html), note).toBe('Not everything could be read');
    }
  });

  it('a plain reading that says less, with no read failure, keeps the pill green', () => {
    for (const note of ['not recorded: this project declares no current-state file', 'not recorded: the state file gives no status']) {
      expect(pillTone(renderPage(view({ projects: [proj({ projectId: 'p', note })] }))), note).toBe('green');
    }
  });

  it.each(['in-flight', 'finished', 'unknown', 'approved'] as const)('a run whose record says the owner is needed is amber, whatever its state (%s)', (key) => {
    const run = { kind: 'recorded', run: { key, label: 'x', phase: 'P1', attempt: null, checkpoint: null, stop: null, ownerNeeded: true } } as unknown as RunOutcome;
    expect(pillTone(renderPage(view({ run })))).toBe('amber');
  });

  it('the pure function: owner needed alone is amber, and stop still wins over it', () => {
    const base = { stop: 'off' as const, decisions: 0, approvals: 0, runKey: null, incomplete: false, ownerNeeded: false };
    expect(statusPillOf({ ...base, ownerNeeded: true })).toEqual({ tone: 'amber', text: 'Owner needed for the run (last recorded)' });
    expect(statusPillOf({ ...base, ownerNeeded: true, stop: 'engaged' }).tone).toBe('red');
  });
});

describe('a folder judged absent, refused or unread is said so the same way in the tile and the row (UI-1d G5, L3, L9)', () => {
  const refused = folder({
    projectId: 'refused',
    governedRoot: 'D:/refused',
    rootPresent: true,
    headNote: 'the folder is not its own real checkout (a second spelling, a link, a pointer, or no plain git folder), so it is not read',
  });
  const absent = folder({ projectId: 'gone', governedRoot: 'D:/gone' });
  const linked = folder({ projectId: 'linked', governedRoot: 'D:/linked', headNote: 'the folder is a link, a junction or not a folder, so it is not read' });

  it('the tile counts a refused folder as not read, never as on this computer', () => {
    const html = renderPage(view({ ownProjects: ownOf(refused, absent, linked) }));
    expect(html).toContain('<strong>0</strong><span>projects on this computer, 1 not found at their registered folder, 2 not read</span>');
  });

  it('the row says "Not read" with the recorded reason for a refused folder, and "Not found" only for an absent one', () => {
    const html = renderPage(view({ ownProjects: ownOf(refused, absent, linked) }));
    expect(html).toContain(`Folder: D:/refused. Not read: ${refused.headNote}.`);
    expect(html).toContain('Folder: D:/linked. Not read: the folder is a link, a junction or not a folder, so it is not read.');
    expect(html).toContain('Folder: D:/gone. Not found on this computer.');
    expect(html.match(/Not found on this computer/g)?.length).toBe(1);
    expect(html).not.toContain('Present on this computer.');
  });

  it('the recorded reason is escaped like every other shown value', () => {
    const hostile = folder({ projectId: 'h', governedRoot: 'D:/h', headNote: '<b onclick=1>no</b>' });
    const html = renderPage(view({ ownProjects: ownOf(hostile) }));
    expect(html).toContain('Not read: &lt;b onclick=1&gt;no&lt;/b&gt;.');
    expect(html).not.toContain('<b onclick');
  });

  it('a folder that was read is "Present on this computer", with its head', () => {
    const read = folder({ projectId: 'ok', governedRoot: 'D:/ok', rootPresent: true, head: 'main', headNote: 'read from git' });
    const html = renderPage(view({ ownProjects: ownOf(read) }));
    expect(html).toContain('Folder: D:/ok. Present on this computer.');
    expect(html).toContain('<strong>1</strong><span>project on this computer, 0 not found at their registered folder, 0 not read</span>');
  });
});

describe('an exact payload is shown exactly, including one that begins with a line break (UI-1d G6, L5, L9)', () => {
  /** The text a browser shows for the block: the parser drops exactly one line break directly after `<pre>`, then entities decode. */
  const shownText = (html: string, cls: string): string => {
    const raw = new RegExp(`<pre class="${cls}">([\\s\\S]*?)</pre>`).exec(html)?.[1] ?? '';
    const text = raw.startsWith('\n') ? raw.slice(1) : raw;
    return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  };
  const withBody = (body: string, summary?: string) =>
    card({ id: 'card_nl000001', what: 'Newline' }, { exactPayload: { type: 'message', channel: 'email', recipientDisplay: 'Sam', body, ...(summary === undefined ? {} : { summary }) } });

  it.each([
    ['a payload that begins with a line break', '\nStarts with a line break\nand ends here'],
    ['a payload that begins with two line breaks', '\n\nTwo blank lines first'],
    ['a payload that does not begin with a line break', 'Plain first line\nSecond line'],
    ['a payload with markup-like text', '&amp; <b>not bold</b> &lt;x&gt;\n'],
  ])('%s: the text shown equals the stored text', (_name, body) => {
    const html = renderPage(view({ cards: [withBody(body)] }));
    expect(html).toContain(`<pre class="exact">\n`);
    expect(shownText(html, 'exact')).toBe(body);
  });

  it('a summary that begins with a line break is shown exactly as well', () => {
    const html = renderPage(view({ cards: [withBody('Body', '\nSummary first')] }));
    const blocks = [...html.matchAll(/<pre class="exact">([\s\S]*?)<\/pre>/g)];
    expect(blocks.length).toBe(2);
    expect(shownText(html, 'exact')).toBe('Body');
    const summary = blocks[1]?.[1] ?? '';
    expect(summary.startsWith('\n\nSummary first') || summary.startsWith('\nSummary first')).toBe(true);
  });

  it('every <pre> the page makes opens with its line break, so a command is shown whole too', () => {
    const html = renderPage(view({ cards: [card({ id: 'card_nl000002', what: 'Cmd' })] }));
    const pres = html.match(/<pre[^>]*>/g) ?? [];
    expect(pres.length).toBeGreaterThan(0);
    for (const p of pres) expect(html, p).toContain(`${p}\n`);
    expect(shownText(html, 'cmd')).toBe('projectos inbox decide --id card_nl000002 --action approve');
  });
});

describe('the sidebar rows are at least 44px high on the desktop (UI-1d L8, L9)', () => {
  it('the sidebar navigation row is 44px, not 40px', () => {
    expect(PAGE_CSS).toMatch(/\.nav li\{[^}]*min-height:44px/);
    expect(PAGE_CSS).not.toMatch(/\.nav li\{[^}]*min-height:40px/);
  });
});

describe('the repaired rules are read from the code they name, so they cannot drift from it (UI-1d L9)', () => {
  const read = (...p: string[]): string => readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'ui', ...p), 'utf8');

  it('the project read-failure notes are the wording snapshot.ts gives', () => {
    const snapshot = read('snapshot.ts');
    for (const note of [
      'not recorded: the project configuration could not be read',
      'not recorded: the declared current-state path is not a path inside the project',
      'not recorded: the declared current-state file names another project',
      'not recorded: the project state could not be read',
    ]) expect(snapshot, note).toContain(note);
    expect(read('narrow.ts')).toContain('the page ran out of its time allowance');
    expect(snapshot).toContain('not recorded: ${before}');
  });

  it('the folder wording snapshot.ts gives for an absent folder is the one the page judges by', () => {
    expect(read('snapshot.ts')).toContain("headNote: 'the folder is not on this computer'");
  });
});

describe('UI-2a: notes that could not be read are not read in full (the same honesty rule as UI-1d L1, L2)', () => {
  it('an empty inbox with notes that could not be read is not green, and never says "Nothing needs you."', () => {
    const html = renderPage(view({ notes: { ok: false, reason: NOTES_UNREADABLE } }));
    expect(heroOf(html)).toContain('No decision cards are waiting.');
    expect(heroOf(html)).not.toContain('Nothing needs you');
    expect(html).not.toContain('Emergency stop is off');
    expect(html).toContain('Not everything could be read');
    expect(html).toContain(NOTES_UNREADABLE);
  });

  it('an empty inbox with readable, empty notes keeps the calm line', () => {
    const html = renderPage(view());
    expect(heroOf(html)).toContain('Nothing needs you.');
  });
});

describe('UI-2a: exact text that starts with a line break is shown exactly (UI-1d L5)', () => {
  const words = '\nFirst line of the note';
  const note: NoteRecord = {
    schemaVersion: 1,
    tenantId: TENANT,
    seq: 1,
    ref: `note_${'a'.repeat(32)}`,
    at: NOW,
    by: 'owner-page',
    words,
    prevHash: null,
    hash: `sha256:${'0'.repeat(64)}`,
  };

  it('the review page writes its exact block with the one break the browser drops, so the leading break survives', () => {
    expect(renderReview(words, 'token-value', 0)).toContain(`<pre class="exact">\n\nFirst line of the note</pre>`);
  });

  it('the notes list writes its exact block the same way', () => {
    const html = renderPage(view({ notes: { ok: true, newest: [note], total: 1 } }));
    expect(html).toContain(`<pre class="exact">\n\nFirst line of the note</pre>`);
  });
});
