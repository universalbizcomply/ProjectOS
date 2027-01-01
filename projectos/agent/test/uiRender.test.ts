/**
 * The decision-inbox page is a pure function of a snapshot: data in, HTML string out (UI-1 structure).
 * These tests build snapshots by hand and read the page at a FIXED clock (NOW), so every waiting time,
 * expiry and ordering is exact.
 */
import { describe, expect, it } from 'vitest';
import { inbox as core } from '@projectos/core';
import type { PlatformStopRead, PlatformStopRecord } from '../src/loop/platformStop.js';
import { renderPage, cardStatusOf, waitingText, type PageView } from '../src/ui/render.js';
import type { ProjectStatus } from '../src/ui/snapshot.js';
import { NOW, PROJECT, TENANT } from './support/uiWorld.js';
import { BACKUP_CARD_KIND } from '../src/rbt/backupScan.js';

const card = (over: Partial<core.DecisionCard> & { id: string; what: string }, input: Partial<core.CreateCardInput> = {}): core.DecisionCard => {
  const made = core.createCard({
    id: over.id,
    tenantId: TENANT,
    project: PROJECT,
    employee: 'fixture',
    category: 'internal',
    kind: 'internal-change',
    what: over.what,
    why: 'A reason.',
    cost: { amountPence: 0, display: 'no cost' },
    risk: 'low',
    reversible: true,
    exactPayload: { type: 'change', summary: 'Update the notes' },
    sourceRef: { evidenceRefs: [] },
    createdAt: '2026-12-27T08:00:00Z',
    expiresAt: '2027-01-10T00:00:00Z',
    ...input,
  });
  if (!made.ok) throw new Error(made.error);
  return { ...made.value, ...over };
};

const absentStop: PlatformStopRead = { kind: 'absent', path: '/state/platform-stop.json' };

function snap(over: Partial<PageView> = {}): PageView {
  return {
    asOf: NOW,
    stop: absentStop,
    checkout: { ok: true, tenant: TENANT, project: 'owner-desk' },
    integrity: { ok: true },
    cards: [],
    projects: [],
    ownProjects: { ok: true, projects: [], total: 0 },
    run: { kind: 'absent' },
    ...over,
  };
}

describe('the page: structure, zero script, phone layout', () => {
  it('renders a phone-first page with no script, no external asset, and exactly one form: the note box (UI-2a N4)', () => {
    const html = renderPage(snap());
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    // No automatic refresh any more: a plain Refresh link instead (UI-2a N4).
    expect(html).not.toMatch(/http-equiv="refresh"/i);
    expect(html).toContain('href="/">Refresh</a>');
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<link\b/i);
    expect(html).not.toMatch(/<img\b/i);
    expect(html.match(/<form\b/gi)?.length).toBe(1);
    expect(html).toContain('<form class="notebox" method="post" action="/note/review">');
    expect(html).not.toMatch(/\son[a-z]+=/i);
    expect(html).toContain('<meta name="apple-mobile-web-app-capable" content="yes">');
    expect(html).toContain('max-width');
  });

  it('shows the sections in order, in plain English', () => {
    const html = renderPage(snap());
    const at = (s: string) => html.indexOf(s);
    expect(at('Needs your decision')).toBeGreaterThan(0);
    expect(at('Needs your decision')).toBeLessThan(at('Status'));
    expect(at('Status')).toBeLessThan(at('My projects'));
    expect(at('My projects')).toBeLessThan(at('Recent decisions'));
  });
});

describe('the banner: platform stop and store integrity', () => {
  it('shows an unmistakable banner when the emergency stop is engaged, with the reason inert', () => {
    const record = { state: 'engaged', stopId: 'stop_1', engagedAt: '2026-12-27T09:30:00Z', reason: '<b>halt</b>\u202e' } as unknown as PlatformStopRecord;
    const html = renderPage(snap({ stop: { kind: 'ok', path: '/state/platform-stop.json', record } }));
    expect(html).toContain('emergency stop is engaged');
    expect(html).toContain('stop_1');
    expect(html).toContain('&lt;b&gt;halt&lt;/b&gt;');
    expect(html).not.toContain('\u202e');
  });

  it('says the stop is not engaged only when it is absent or lifted', () => {
    expect(renderPage(snap({ stop: absentStop }))).toContain('Emergency stop: not engaged');
    const lifted = { state: 'lifted', stopId: 'stop_1', engagedAt: '2026-12-27T09:30:00Z', reason: 'x' } as unknown as PlatformStopRecord;
    expect(renderPage(snap({ stop: { kind: 'ok', path: '/p', record: lifted } }))).toContain('Emergency stop: not engaged');
  });

  it('shows an UNREADABLE stop as unknown and treated as stopped, never as inactive', () => {
    const html = renderPage(snap({ stop: { kind: 'unreadable', path: '/state/platform-stop.json', why: 'it could not be parsed' } }));
    expect(html).toContain('Emergency stop state unknown');
    expect(html).toContain('treated as stopped');
    expect(html).not.toContain('not engaged');
    const unresolved = renderPage(snap({ stop: { kind: 'unresolvable' } }));
    expect(unresolved).toContain('Emergency stop state unknown');
    expect(unresolved).not.toContain('not engaged');
  });

  it('a store integrity refusal shows the refusal banner and ZERO cards, never an empty inbox', () => {
    const c = card({ id: 'card_zzzzzz9', what: 'Pay the supplier invoice' }, { category: 'money', cost: { amountPence: 100, display: '£1.00' }, exactPayload: { type: 'payment', amountPence: 100, payeeDisplay: 'Acme' } });
    const html = renderPage(snap({ integrity: { ok: false, reason: 'a committed inbox record was changed' }, cards: [c] }));
    expect(html).toContain('The inbox is unavailable');
    expect(html).toContain('a committed inbox record was changed');
    expect(html).not.toContain('Pay the supplier invoice');
    expect(html).not.toContain('Nothing needs you');
    expect(html).not.toContain('projectos inbox decide');
  });
});

describe('injection: untrusted card text is inert', () => {
  const evil = card(
    { id: 'card_evil0001', what: '<script>alert(1)</script>', why: '"><img src=x onerror=1> \u202e\u001b[31mRED' },
    { exactPayload: { type: 'change', summary: 'ok; whoami' } },
  );

  it('escapes markup, strips bidi and ANSI controls, and never renders a script or attribute breakout', () => {
    const html = renderPage(snap({ cards: [evil] }));
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&quot;&gt;&lt;img src=x onerror=1&gt;');
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<img/i);
    expect(html).not.toContain('\u202e');
    expect(html).not.toContain('\u001b');
    expect(html).toContain('[U+202E]');
    expect(html).toContain('[U+001B]');
  });

  it('interpolates only CARD_ID-valid ids into the decide command, and quotes nothing from data', () => {
    const html = renderPage(snap({ cards: [evil] }));
    expect(html).toContain('projectos inbox decide --id card_evil0001 --action approve</pre>');
    expect(html).toContain('projectos inbox decide --id card_evil0001 --action not-approve</pre>');
    expect(html).toContain('projectos inbox decide --id card_evil0001 --action feedback --feedback &quot;&lt;write your feedback here&gt;&quot;</pre>');
    const bad = { ...evil, id: 'card_x; whoami' } as core.DecisionCard;
    const refused = renderPage(snap({ cards: [bad] }));
    expect(refused).not.toContain('--id card_x; whoami');
    expect(refused).not.toContain('projectos inbox decide --id');
    expect(refused).toContain('Command not shown');
  });

  it('escapes project names and paths in the projects sections', () => {
    const html = renderPage(
      snap({
        ownProjects: { ok: true, projects: [{ projectId: 'p<i>x', domain: 'develop', governedRoot: '/work/"><b>', rootPresent: false, head: null, headNote: 'not read' }], total: 1 },
      }),
    );
    expect(html).toContain('p&lt;i&gt;x');
    expect(html).toContain('/work/&quot;&gt;&lt;b&gt;');
    expect(html).not.toContain('<b>');
  });
});

function proj(over: Partial<ProjectStatus>): ProjectStatus {
  return { projectId: 'x', status: 'unknown', rawStatus: null, since: null, blockers: [], waiting: [], waitingTotal: 0, pendingOther: [], pendingOtherTotal: 0, problems: [], note: '', ...over };
}

describe('fixed-clock timing, ordering and status vocabulary', () => {
  it('waiting time is exact from createdAt and the fixed clock', () => {
    expect(waitingText('2026-12-27T08:00:00Z', NOW)).toBe('2 hours');
    expect(waitingText('2026-12-27T09:30:00Z', NOW)).toBe('30 minutes');
    expect(waitingText('2026-12-20T10:00:00Z', NOW)).toBe('7 days');
  });

  it('a waiting time is "not recorded" when createdAt is unreadable or after now, never invented', () => {
    expect(waitingText('not a time', NOW)).toBe('not recorded');
    expect(waitingText('2026-12-27T11:00:00Z', NOW)).toBe('not recorded');
    expect(waitingText(undefined as unknown as string, NOW)).toBe('not recorded');
  });

  it('orders the batch money first (largest first), then client, then internal; irreversible pinned on top of its category', () => {
    const money = (id: string, amount: number) =>
      card({ id, what: `Pay ${id}` }, { category: 'money', cost: { amountPence: amount, display: 'x' }, exactPayload: { type: 'payment', amountPence: amount, payeeDisplay: 'Acme' } });
    const html = renderPage(
      snap({
        cards: [
          card({ id: 'card_internal1', what: 'Internal one' }),
          card({ id: 'card_client0001', what: 'Client one' }, { category: 'client', exactPayload: { type: 'message', body: 'Hi', channel: 'email', recipientDisplay: 'Sam' } }),
          money('card_moneysmall', 1000),
          money('card_moneybig00', 90000),
        ],
      }),
    );
    const at = (s: string) => html.indexOf(s);
    expect(at('Pay card_moneybig00')).toBeLessThan(at('Pay card_moneysmall'));
    expect(at('Pay card_moneysmall')).toBeLessThan(at('Client one'));
    expect(at('Client one')).toBeLessThan(at('Internal one'));
    expect(html).toContain('2 payments totalling £910.00.');
  });

  it('shows the expiry line and the irreversible banner from the card state', () => {
    const irreversible = card({ id: 'card_irrev0001', what: 'Send the letter' }, { reversible: false, category: 'client', exactPayload: { type: 'message', body: 'Hi', channel: 'email', recipientDisplay: 'Sam' } });
    const html = renderPage(snap({ cards: [irreversible] }));
    expect(html).toContain('This cannot be undone.');
    expect(html).toContain('Can be undone</dt><dd>no');
    const expired = card({ id: 'card_expd0001', what: 'Old note', expiresAt: '2026-12-02T00:00:00Z', createdAt: '2026-12-01T00:00:00Z' });
    expect(renderPage(snap({ cards: [expired] }))).toContain('Expired. Nothing was done.');
  });

  it('maps every stored state to one plain status, and an approval is never shown as carried out', () => {
    const w = card({ id: 'card_stat0001', what: 'x' });
    expect(cardStatusOf(w, NOW).key).toBe('waiting');
    expect(cardStatusOf({ ...w, expiresAt: '2026-12-28T00:00:00Z' }, NOW).key).toBe('waiting');
    expect(cardStatusOf({ ...w, expiresAt: '2026-12-01T00:00:00Z' }, NOW).key).toBe('expired');
    const approved = { ...w, state: 'approved' as const, decision: { action: 'approve' as const, by: 'owner-terminal', at: '2026-12-27T09:00:00Z', feedbackText: null, feedbackAudioRef: null, payloadHashApproved: w.payloadHash } };
    const apStatus = cardStatusOf(approved, NOW);
    expect(apStatus.key).toBe('approved');
    expect(apStatus.label).toContain('not yet recorded as carried out');
    expect(cardStatusOf({ ...approved, state: 'done' }, NOW).label).toBe('Done');
    expect(cardStatusOf({ ...approved, state: 'failed' }, NOW).key).toBe('failed');
    expect(cardStatusOf({ ...w, state: 'rejected' }, NOW).key).toBe('rejected');
    expect(cardStatusOf({ ...w, state: 'void' }, NOW).key).toBe('void');
    expect(cardStatusOf({ ...w, state: 'something-else' as core.CardState }, NOW).key).toBe('unknown');
  });

  it('project status uses the vocabulary done / in flight / blocked / waiting / not recorded, with the raw recorded status', () => {
    const html = renderPage(
      snap({
        projects: [
          proj({ projectId: 'projectos', status: 'done', rawStatus: 'COMPLETE', since: '2026-12-20T00:00:00Z' }),
          proj({ projectId: 'alpha', status: 'blocked', rawStatus: 'ACTIVE', blockers: ['waiting on a key'] }),
          proj({ projectId: 'beta', status: 'unknown', note: 'not recorded: no state file' }),
        ],
      }),
    );
    expect(html).toContain('Done');
    expect(html).toContain("(the project's status file says: COMPLETE)");
    expect(html).toContain('Status file last updated: <time datetime="2026-12-20T00:00:00Z">2026-12-20T00:00:00Z</time>');
    expect(html).toContain('Status file last updated: not recorded');
    expect(html).not.toContain('Since');
    expect(html).toContain('Blocked');
    expect(html).toContain('waiting on a key');
    expect(html).toContain('Not recorded');
    expect(html).toContain('no state file');
  });

  it('an unreadable source is shown as unreadable, not as an empty list', () => {
    const html = renderPage(snap({ ownProjects: { ok: false, reason: 'the installation registry could not be read' } }));
    expect(html).toContain('the installation registry could not be read');
    expect(html).not.toContain('No projects');
  });
});

describe('payload: shown in full or refused, never truncated', () => {
  it('shows every field of a payload that fits', () => {
    const c = card({ id: 'card_full0001', what: 'Reply to Sam' }, { category: 'client', exactPayload: { type: 'message', channel: 'email', recipientDisplay: 'Sam Lee', body: 'Line one\nLine two' } });
    const html = renderPage(snap({ cards: [c] }));
    expect(html).toContain('Line one');
    expect(html).toContain('Line two');
    expect(html).toContain(`fingerprint: ${c.payloadHash}`);
  });

  it('refuses to show a payload that cannot be shown in full, and offers no decision for it', () => {
    const huge = 'x'.repeat(4001);
    const c = card({ id: 'card_huge0001', what: 'Long message' }, { category: 'client', exactPayload: { type: 'message', channel: 'email', recipientDisplay: 'Sam', body: huge } });
    const html = renderPage(snap({ cards: [c] }));
    expect(html).toContain('cannot be shown in full');
    expect(html).not.toContain(huge.slice(0, 50));
    expect(html).toContain('it cannot be decided from here');
    expect(html, 'no decide command for a payload that cannot be shown in full').not.toContain('projectos inbox decide');
  });
});

describe('R6: an exact payload is shown exactly, or no decision is offered for it (Gemini delta finding 2)', () => {
  const offered = (id: string): string => `projectos inbox decide --id ${id}`;

  it('a tab in a single-line recipient refuses the payload: no decide command, and no stand-in appears', () => {
    const c = card({ id: 'card_r6tab001', what: 'Reply' }, { category: 'client', exactPayload: { type: 'message', channel: 'email', recipientDisplay: 'Sam\tLee', body: 'Hi' } });
    const html = renderPage(snap({ cards: [c] }));
    expect(html).toContain('cannot be shown in full');
    expect(html).not.toContain(offered('card_r6tab001'));
    expect(html).not.toContain('[U+0009]');
  });

  it('a tab in a single-line payee refuses the payload', () => {
    const c = card({ id: 'card_r6tab002', what: 'Pay' }, { category: 'money', kind: 'payment', cost: { amountPence: 1000, display: core.formatPounds(1000) }, exactPayload: { type: 'payment', amountPence: 1000, payeeDisplay: 'Acme\tLtd' } });
    const html = renderPage(snap({ cards: [c] }));
    expect(html).not.toContain(offered('card_r6tab002'));
  });

  it('a line break in the single-line type refuses the payload', () => {
    // A type that is not one of the store's kinds, with a line break in it: the cast is the test's own, to build the bad value.
    const badType = 'change\nfake' as unknown as 'change';
    const c = card({ id: 'card_r6type01', what: 'Change' }, { category: 'internal', exactPayload: { type: badType, summary: 'Update notes' } });
    const html = renderPage(snap({ cards: [c] }));
    expect(html).not.toContain(offered('card_r6type01'));
    expect(html).not.toContain('[U+000A]');
  });

  it('a tab in a detail value refuses the payload (a detail is one line)', () => {
    const c = card({ id: 'card_r6det001', what: 'Reply' }, { category: 'client', exactPayload: { type: 'message', channel: 'email', recipientDisplay: 'Sam', body: 'Hi', details: { Ref: 'a\tb' } } });
    const html = renderPage(snap({ cards: [c] }));
    expect(html).not.toContain(offered('card_r6det001'));
  });

  it('a detail key keeps its exact spacing: it is rendered inside the exact span', () => {
    const c = card({ id: 'card_r6det002', what: 'Reply' }, { category: 'client', exactPayload: { type: 'message', channel: 'email', recipientDisplay: 'Sam', body: 'Hi', details: { 'two  spaces': 'v' } } });
    const html = renderPage(snap({ cards: [c] }));
    expect(html).toContain('<span class="exact">two  spaces</span>');
    expect(html).toContain(offered('card_r6det002'));
  });

  it('a tab inside the multi-line body is shown as it is, and its decision is offered', () => {
    const c = card({ id: 'card_r6body1', what: 'Reply' }, { category: 'client', exactPayload: { type: 'message', channel: 'email', recipientDisplay: 'Sam', body: 'col1\tcol2' } });
    const html = renderPage(snap({ cards: [c] }));
    expect(html).toContain('col1\tcol2');
    expect(html).toContain(offered('card_r6body1'));
  });
});

describe('history', () => {
  it('lists recent decisions from the store with their recorded decision', () => {
    const decided = { ...card({ id: 'card_hist0001', what: 'Old decision' }), state: 'rejected' as const, decision: { action: 'not-approve' as const, by: 'owner-terminal', at: '2026-12-26T09:00:00Z', feedbackText: null, feedbackAudioRef: null, payloadHashApproved: 'sha256:x' } };
    const html = renderPage(snap({ cards: [decided] }));
    expect(html).toContain('Old decision');
    expect(html).toContain('Not approved');
  });
});

describe('approvals, line endings, caps and truncation, as the owner reads them', () => {
  it('an approved card past its expiry says the approval expired and that no outcome is recorded (never "carried out")', () => {
    const w = card({ id: 'card_expap001', what: 'Send the invoice' });
    const approvedPast = {
      ...w,
      state: 'approved' as const,
      expiresAt: '2026-12-02T00:00:00Z',
      decision: { action: 'approve' as const, by: 'owner-terminal', at: '2026-12-01T09:00:00Z', feedbackText: null, feedbackAudioRef: null, payloadHashApproved: w.payloadHash },
    };
    expect(cardStatusOf(approvedPast, NOW).key).toBe('approved-expired');
    const html = renderPage(snap({ cards: [approvedPast] }));
    expect(html).toContain('Approval expired; execution outcome not recorded.');
    expect(html).not.toMatch(/carried out<\/|Done</);
  });

  it('a payload with CRLF line breaks is shown with LF, in full, and its command is offered', () => {
    const c = card({ id: 'card_crlf0001', what: 'Reply' }, { category: 'client', exactPayload: { type: 'message', channel: 'email', recipientDisplay: 'Sam', body: 'line one\r\nline two' } });
    const html = renderPage(snap({ cards: [c] }));
    expect(html).toContain('line one\nline two');
    expect(html).not.toContain('\r');
    expect(html).toContain('projectos inbox decide --id card_crlf0001 --action approve</pre>');
  });

  it('a payload with a bare carriage return cannot be shown in full, so no decision command is offered for it', () => {
    const c = card({ id: 'card_crlf0002', what: 'Reply' }, { category: 'client', exactPayload: { type: 'message', channel: 'email', recipientDisplay: 'Sam', body: 'a\rb' } });
    const html = renderPage(snap({ cards: [c] }));
    expect(html).not.toContain('projectos inbox decide --id card_crlf0002');
    expect(html).toContain('The exact thing cannot be shown in full');
  });

  it('more decisions than the page lists say how many are shown, of how many', () => {
    const many = Array.from({ length: 51 }, (_, i) => card({ id: `card_cap${String(i).padStart(5, '0')}`, what: `Item ${String(i)}` }));
    const html = renderPage(snap({ cards: many }));
    expect(html).toContain('Showing 50 of 51 decisions.');
  });

  it('a project with more waiting approvals than it lists says how many are shown, of how many', () => {
    const waiting = Array.from({ length: 20 }, (_, i) => ({ id: `ap${String(i)}`, requestedAt: '2026-12-27T08:00:00Z', what: `Step ${String(i)}` }));
    const html = renderPage(snap({ projects: [proj({ projectId: 'busy', status: 'waiting', waiting, waitingTotal: 25 })] }));
    expect(html).toContain('Showing 20 of 25.');
  });

  it('a list of own projects that is truncated says so, and each project says its status is not recorded here', () => {
    const projects = Array.from({ length: 12 }, (_, i) => ({ projectId: `p${String(i)}`, domain: 'develop', governedRoot: `/work/p${String(i)}`, rootPresent: false, head: null, headNote: 'not read' }));
    const html = renderPage(snap({ ownProjects: { ok: true, projects, total: 13 } }));
    expect(html).toContain('Showing 12 of 13 projects. The list is truncated.');
    // The Status section holds no card's project here, so each card says the status is not recorded here, and says which projects are shown.
    expect(html).toContain('Status: not recorded here. Status is shown above for the project this page was started in, and for any project named when it was started.');
    expect(html).toContain('Area: develop');
    expect(html).toContain('Git: not read');
    expect(html).not.toContain('Domain:');
    expect(html).not.toContain('Only the project');
    expect(html).not.toContain('this checkout is has');
  });

  it('a detached HEAD is shown as the value git gave, under the neutral Git label, never as a branch name', () => {
    const projects = [{ projectId: 'desk', domain: 'develop', governedRoot: '/work/desk', rootPresent: true, head: 'HEAD', headNote: 'read from git' }];
    const html = renderPage(snap({ ownProjects: { ok: true, projects, total: 1 } }));
    expect(html).toContain('<p>Git: HEAD (read from git)</p>');
    expect(html).not.toContain('Code branch');
  });

  it('a card whose project status is shown above says so, and does not say it is not recorded', () => {
    const projects = [{ projectId: 'shown', domain: 'develop', governedRoot: '/work/shown', rootPresent: true, head: 'main', headNote: 'read from git' }];
    const html = renderPage(snap({ projects: [proj({ projectId: 'shown', status: 'in-flight', rawStatus: 'IN EXECUTION' })], ownProjects: { ok: true, projects, total: 1 } }));
    expect(html).toContain('Status: shown above, in the Status section.');
    expect(html).not.toContain('Status: not recorded here');
  });
});

/** The text of one page section, from its opening tag to its closing tag. */
const sectionOf = (html: string, id: string): string => {
  const start = html.indexOf(`<section id="${id}">`);
  return start < 0 ? '' : html.slice(start, html.indexOf('</section>', start) + '</section>'.length);
};
/** The backup line's text, as the page states it (up to the first tag). */
const backupLineText = (html: string): string => {
  const m = /Safety copy[^<]*/.exec(html);
  return m === null ? '' : m[0];
};
/** An instant `hours` (and `minutes`) after the fixed clock, as UTC text. */
const at = (hours: number, minutes = 0): string => new Date(Date.parse(NOW) + hours * 3_600_000 + minutes * 60_000).toISOString().replace('.000Z', 'Z');
const PHONE = 'box.tail1234.ts.net';
const LAPSED = 'approval expired; the card state does not show whether it was carried out.';
const NO_APPROVAL = 'expired with no approval.';
const DECISION = { action: 'approve', by: 'owner', at: '2026-12-27T09:00:00Z', feedbackText: null, feedbackAudioRef: null, payloadHashApproved: 'x' } as core.CardDecision;

describe('UI-5a: approved section, backup line, order, phone copy', () => {
  const approved = (id: string, what: string, over: Partial<core.DecisionCard> = {}) => card({ id, what, state: 'approved', ...over });
  const backup = (id: string, state: core.CardState, createdAt: string, expiresAt: string, over: Partial<core.DecisionCard> = {}) =>
    card({ id, what: 'Copy the notes', state, createdAt, expiresAt, kind: BACKUP_CARD_KIND, ...over }, { kind: BACKUP_CARD_KIND });
  const liveBackup = (id: string) => backup(id, 'approved', '2026-12-26T08:00:00Z', at(30, 0));
  const lineFor = (cards: core.DecisionCard[], over: Partial<PageView> = {}) => backupLineText(renderPage(snap({ cards, ...over })));

  it('the backup-copy kind constant the page uses is the one the rbt module defines', () => {
    expect(BACKUP_CARD_KIND).toBe('backup-copy');
  });

  it('the approved section is absent when the inbox is unavailable or holds no approved card', () => {
    const unavailable = renderPage(snap({ integrity: { ok: false, reason: 'a record was changed' }, cards: [liveBackup('card_bkp00001')] }));
    expect(unavailable).not.toContain('Approved, no outcome recorded');
    expect(renderPage(snap({ cards: [] }))).not.toContain('Approved, no outcome recorded');
  });

  it('the approved section lists only approved cards that have not expired', () => {
    const html = renderPage(
      snap({
        cards: [
          approved('card_appr0001', 'Live approval', { expiresAt: at(30, 0) }),
          approved('card_appr0002', 'Lapsed approval', { expiresAt: at(-1, 0) }),
          card({ id: 'card_wait0001', what: 'Waiting item', expiresAt: at(30, 0) }),
          card({ id: 'card_done0001', what: 'Finished item', state: 'done', expiresAt: at(30, 0) }),
        ],
      }),
    );
    const section = sectionOf(html, 'approved');
    expect(section).toContain('Live approval');
    expect(section).not.toContain('Lapsed approval');
    expect(section).not.toContain('Waiting item');
    expect(section).not.toContain('Finished item');
    expect(section).toContain('Approved. It may be carried out until');
  });

  it('an approval whose expiry is exactly the fixed clock is not listed, and the backup line says it lapsed', () => {
    const edge = backup('card_bkp00001', 'approved', '2026-12-26T08:00:00Z', NOW, { decision: DECISION });
    expect(sectionOf(renderPage(snap({ cards: [edge] })), 'approved')).toBe('');
    expect(lineFor([edge])).toBe(`Safety copy, last recorded: ${LAPSED}`);
  });

  it('the approved section lists the soonest expiry first', () => {
    const html = renderPage(snap({ cards: [approved('card_appr0001', 'Late approval', { expiresAt: at(120, 0) }), approved('card_appr0002', 'Soon approval', { expiresAt: at(2, 0) })] }));
    const section = sectionOf(html, 'approved');
    expect(section.indexOf('Soon approval')).toBeLessThan(section.indexOf('Late approval'));
  });

  it('a backup copy shows the carry-out command on the ordinary page only, and says so at the computer on the phone', () => {
    const c = liveBackup('card_bkp00001');
    const ordinary = renderPage(snap({ cards: [c] }));
    expect(sectionOf(ordinary, 'approved')).toContain('projectos inbox carry-out --id card_bkp00001</pre>');
    const phone = renderPage(snap({ cards: [c], readOnlyName: PHONE }));
    expect(sectionOf(phone, 'approved')).toContain('Carry out at your computer: card card_bkp00001');
    expect(phone).not.toContain('carry-out');
    // An approval of any other kind has no command at all, on either copy.
    const other = approved('card_appr0009', 'Plain approval', { expiresAt: at(30, 0) });
    expect(sectionOf(renderPage(snap({ cards: [other] })), 'approved')).not.toContain('carry-out');
  });

  it('a backup copy whose id fails the CARD_ID guard gets no command on the ordinary page, and the plain sentence on the phone', () => {
    const bad = { ...liveBackup('card_ok00001'), id: 'card_x; whoami' } as core.DecisionCard;
    const ordinary = sectionOf(renderPage(snap({ cards: [bad] })), 'approved');
    expect(ordinary).toContain('Command not shown: the card id is not in the expected form.');
    expect(ordinary).not.toContain('carry-out --id');
    expect(ordinary).not.toContain('whoami');
    const phone = sectionOf(renderPage(snap({ cards: [bad], readOnlyName: PHONE })), 'approved');
    expect(phone).toContain('Carry out at your computer.');
    expect(phone).not.toContain('card_x; whoami');
    expect(phone).not.toContain('carry-out');
  });

  it('the backup line states the newest backup copy in each state, and never reads as done for an approved or expired card', () => {
    const cases: Array<[string, core.DecisionCard[], string]> = [
      ['none recorded', [], 'Safety copy, last recorded: none recorded.'],
      ['waiting live', [backup('card_bkp00001', 'waiting', '2026-12-26T08:00:00Z', at(30, 0))], 'Safety copy, last recorded: waiting for your decision.'],
      ['waiting expired', [backup('card_bkp00001', 'waiting', '2026-12-26T08:00:00Z', at(-1, 0))], `Safety copy, last recorded: ${NO_APPROVAL}`],
      ['approved live', [liveBackup('card_bkp00001')], 'Safety copy, last recorded: approved; no outcome recorded on the card.'],
      ['approved expired', [backup('card_bkp00001', 'approved', '2026-12-26T08:00:00Z', at(-1, 0), { decision: DECISION })], `Safety copy, last recorded: ${LAPSED}`],
      ['expired with an approval', [backup('card_bkp00001', 'expired', '2026-12-26T08:00:00Z', at(-1, 0), { decision: DECISION })], `Safety copy, last recorded: ${LAPSED}`],
      ['expired with no decision', [backup('card_bkp00001', 'expired', '2026-12-26T08:00:00Z', at(-1, 0))], `Safety copy, last recorded: ${NO_APPROVAL}`],
      ['failed', [backup('card_bkp00001', 'failed', '2026-12-26T08:00:00Z', at(30, 0))], 'Safety copy, last recorded: failed.'],
      ['done', [backup('card_bkp00001', 'done', '2026-12-26T08:00:00Z', at(30, 0))], 'Safety copy, last recorded: done. No carry-out time is recorded on the card.'],
      ['rejected', [backup('card_bkp00001', 'rejected', '2026-12-26T08:00:00Z', at(30, 0))], 'Safety copy, last recorded: not approved.'],
      ['returned', [backup('card_bkp00001', 'returned', '2026-12-26T08:00:00Z', at(30, 0))], 'Safety copy, last recorded: sent back with feedback.'],
      ['void', [backup('card_bkp00001', 'void', '2026-12-26T08:00:00Z', at(30, 0))], 'Safety copy, last recorded: withdrawn.'],
      ['unknown state', [backup('card_bkp00001', '<img src=x onerror=1>' as core.CardState, '2026-12-26T08:00:00Z', at(30, 0))], 'Safety copy, last recorded: state not recognised.'],
    ];
    for (const [name, cards, expected] of cases) expect([name, lineFor(cards)]).toEqual([name, expected]);
    for (const c of [liveBackup('card_bkp00001'), backup('card_bkp00001', 'approved', '2026-12-26T08:00:00Z', at(-1, 0))]) expect(lineFor([c])).not.toMatch(/done/);
    const html = renderPage(snap({ cards: [liveBackup('card_bkp00001')] }));
    expect(html).toContain("This is the card's recorded state only. It does not show whether a copy was made, and it is not a check of the backup itself.");
    expect(html).not.toMatch(/backups? (are|is) current/i);
  });

  it('a card that is not a backup copy never counts as the backup line', () => {
    expect(lineFor([card({ id: 'card_wait0002', what: 'Other' })])).toBe('Safety copy, last recorded: none recorded.');
  });

  it('the backup line picks the newest by parsed instant, and equal instants by id', () => {
    const older = backup('card_bkp00001', 'done', '2026-12-26T08:00:00Z', at(30, 0));
    const newerFraction = backup('card_bkp00002', 'failed', '2026-12-26T08:00:00.500Z', at(30, 0));
    expect(lineFor([older, newerFraction])).toBe('Safety copy, last recorded: failed.');
    const sameInstantA = backup('card_bkp00001', 'done', '2026-12-26T08:00:00.5Z', at(30, 0));
    const sameInstantB = backup('card_bkp00002', 'approved', '2026-12-26T08:00:00.500Z', at(30, 0));
    expect(lineFor([sameInstantA, sameInstantB])).toBe('Safety copy, last recorded: approved; no outcome recorded on the card.');
    const unreadable = backup('card_bkp00003', 'failed', '2026-12-26T08:00:00Z', at(30, 0), { createdAt: 'not-a-time' });
    expect(lineFor([unreadable, older])).toBe('Safety copy, last recorded: done. No carry-out time is recorded on the card.');
  });

  it('with an unreadable clock no expiry is asserted: the backup line says the time could not be read and no approved card is listed', () => {
    const c = liveBackup('card_bkp00001');
    const html = renderPage(snap({ asOf: 'not a time', cards: [c] }));
    expect(lineFor([c], { asOf: 'not a time' })).toBe('Safety copy, last recorded: the time could not be read.');
    expect(sectionOf(html, 'approved')).toBe('');
    expect(html).not.toContain('approved; no outcome recorded on the card');
  });

  it('the approved section and the backup line follow the decisions gate: a checkout that is not set up, or another tenant, is not read', () => {
    const c = liveBackup('card_bkp00001');
    const notSetUp = renderPage(snap({ checkout: { ok: false, reason: 'the checkout is not identified' }, cards: [c] }));
    expect(sectionOf(notSetUp, 'approved')).toBe('');
    expect(backupLineText(notSetUp)).toBe('Safety copy: not read, because the inbox is unavailable.');
    const otherTenant = { ...c, tenantId: 'other-tenant' };
    const foreign = renderPage(snap({ cards: [otherTenant] }));
    expect(sectionOf(foreign, 'approved')).toBe('');
    expect(backupLineText(foreign)).toBe('Safety copy, last recorded: none recorded.');
  });

  it('no wording on the page claims that an approved or lapsed backup copy was not carried out: the card state cannot show it', () => {
    const live = backup('card_bkp00001', 'approved', '2026-12-26T08:00:00Z', at(30, 0));
    const lapsed = backup('card_bkp00002', 'approved', '2026-12-26T09:00:00Z', at(-1, 0));
    for (const html of [renderPage(snap({ cards: [live] })), renderPage(snap({ cards: [lapsed] })), renderPage(snap({ cards: [live], readOnlyName: 'box.tail1234.ts.net' })), renderPage(snap({ cards: [lapsed], readOnlyName: 'box.tail1234.ts.net' }))]) {
      expect(html).not.toMatch(/not yet carried out|nothing was carried out|without being carried out|waiting to be carried out/);
    }
    // The section says what its filter is, and does not say how long a card stays (an expired approval leaves it with no outcome recorded).
    expect(sectionOf(renderPage(snap({ cards: [live] })), 'approved')).toContain('Only unexpired approvals with no recorded outcome are shown. The work may already have been carried out.');
    expect(renderPage(snap({ cards: [live] }))).not.toContain('A card stays here');
    expect(backupLineText(renderPage(snap({ cards: [live] })))).toBe('Safety copy, last recorded: approved; no outcome recorded on the card.');
    expect(backupLineText(renderPage(snap({ cards: [lapsed] })))).toBe('Safety copy, last recorded: approval expired; the card state does not show whether it was carried out.');
  });

  it('the backup line says the inbox is not read when the inbox fails its own check, with the checkout set up', () => {
    const newer = backup('card_bkp00002', 'approved', '2026-12-26T08:00:00Z', at(30, 0));
    expect(backupLineText(renderPage(snap({ integrity: { ok: false, reason: 'x' }, cards: [newer] })))).toBe('Safety copy: not read, because the inbox is unavailable.');
  });

  it('the waiting cards keep the core batch order, even when a later card expires sooner', () => {
    // A money card (first in the batch) expires in 120 hours; an internal card expires in 2 hours. The batch order stays.
    const money = card({ id: 'card_money0001', what: 'Money later' }, { category: 'money', cost: { amountPence: 100, display: '£1.00' }, exactPayload: { type: 'payment', amountPence: 100, payeeDisplay: 'Acme' }, expiresAt: at(120, 0) });
    const soon = card({ id: 'card_soon0001', what: 'Internal sooner', expiresAt: at(2, 0) });
    const html = renderPage(snap({ cards: [soon, money] }));
    const batch = core.assembleBatch([soon, money], TENANT, NOW).cards.map((c) => c.id);
    expect(batch).toEqual(['card_money0001', 'card_soon0001']);
    expect(html.indexOf('Money later')).toBeLessThan(html.indexOf('Internal sooner'));
    // The count line still counts the one that expires within 24 hours; it does not reorder.
    expect(html).toContain('1 decision expires within 24 hours.');
  });

  it('counts the waiting decisions that expire within 24 hours, inclusive at exactly 24 hours, and says nothing when none', () => {
    const wait = (id: string, expiresAt: string) => card({ id, what: `Item ${id}`, expiresAt });
    const exactly = renderPage(snap({ cards: [wait('card_edge0001', at(24, 0))] }));
    expect(exactly).toContain('1 decision expires within 24 hours.');
    const two = renderPage(snap({ cards: [wait('card_edge0001', at(1, 0)), wait('card_edge0002', at(24, 0)), wait('card_far00001', at(25, 0))] }));
    expect(two).toContain('2 decisions expire within 24 hours.');
    const justOver = renderPage(snap({ cards: [wait('card_edge0001', at(24, 1 / 60))] }));
    expect(justOver).not.toContain('within 24 hours');
    const nowExact = renderPage(snap({ cards: [wait('card_edge0001', NOW)] }));
    expect(nowExact).not.toContain('within 24 hours');
    expect(renderPage(snap({ cards: [] }))).not.toContain('within 24 hours');
  });

  it('when approvals wait and nothing else does, the calm headline says no decision is needed and names them', () => {
    const calm = renderPage(snap({ notes: { ok: true, newest: [], total: 0 }, cards: [liveBackup('card_bkp00001')] }));
    expect(calm).toContain('<h2>Nothing needs a decision.</h2><p>1 approved card with no outcome recorded on the card.</p>');
    expect(calm).not.toContain('Nothing needs you.');
    const none = renderPage(snap({ notes: { ok: true, newest: [], total: 0 } }));
    expect(none).toContain('<h2>Nothing needs you.</h2>');
  });

  it('escapes hostile card text in the approved section and in the backup line', () => {
    const hostile = backup('card_evil0002', 'approved', '2026-12-26T08:00:00Z', at(30, 0), { what: '<img src=x onerror=1>', project: '<b>p</b>' });
    const html = renderPage(snap({ cards: [hostile] }));
    const section = sectionOf(html, 'approved');
    expect(section).toContain('&lt;img src=x onerror=1&gt;');
    expect(section).toContain('&lt;b&gt;p&lt;/b&gt;');
    expect(section).not.toContain('<img');
    expect(section).not.toContain('<b>p');
    const hostileState = renderPage(snap({ cards: [backup('card_evil0003', '<img src=x onerror=1>' as core.CardState, '2026-12-26T08:00:00Z', at(30, 0))] }));
    expect(backupLineText(hostileState)).toBe('Safety copy, last recorded: state not recognised.');
    expect(hostileState).not.toContain('<img');
    expect(html).not.toMatch(/<script/i);
  });

  it('the phone copy has no terminal decide command, no form, a refresh, the corrected note sentence and the read time first', () => {
    const c = card({ id: 'card_phon0001', what: 'Reply to Sam' }, { exactPayload: { type: 'change', summary: 'Update the notes' } });
    const phone = renderPage(snap({ cards: [c], readOnlyName: PHONE }));
    expect(phone).not.toContain('inbox decide');
    expect(phone).not.toMatch(/<form\b/i);
    expect(phone).toContain('<meta http-equiv="refresh" content="60">');
    expect(phone).toContain('Decide at your computer: card card_phon0001');
    expect(phone).toContain('This page is read-only on your phone. To add a note, use the ordinary page on your computer.');
    expect(phone).not.toContain('Tailscale Serve');
    expect(phone.indexOf('Page read at')).toBeLessThan(phone.indexOf('<header class="appbar">'));
    expect(phone.match(/Page read at/g)?.length).toBe(1);
  });

  it('the phone copy gives no decide line for a card whose payload cannot be shown in full, and the ordinary page refuses it the same way', () => {
    const c = card({ id: 'card_nope0001', what: 'Odd item' }, { exactPayload: { type: 'change', summary: 'bad\u0007 bell' } });
    const phone = renderPage(snap({ cards: [c], readOnlyName: PHONE }));
    expect(phone).toContain('cannot be shown in full');
    expect(phone).not.toContain('Decide at your computer');
    expect(phone).not.toContain('inbox decide');
    const ordinary = renderPage(snap({ cards: [c] }));
    expect(ordinary).toContain('cannot be shown in full');
    expect(ordinary).not.toContain('projectos inbox decide --id card_nope0001');
  });

  it('the phone copy gives no decide line for a waiting card whose id fails the CARD_ID guard', () => {
    const bad = { ...card({ id: 'card_ok00001', what: 'Bad id' }), id: 'card_x; whoami' } as core.DecisionCard;
    const phone = renderPage(snap({ cards: [bad], readOnlyName: PHONE }));
    expect(phone).toContain('Command not shown');
    expect(phone).not.toContain('Decide at your computer');
    expect(phone).not.toContain('whoami');
  });

  it('the ordinary page keeps its decide commands, its note form and its footer read time, and has no refresh or phone wording', () => {
    const c = card({ id: 'card_ord00001', what: 'Reply to Sam' }, { exactPayload: { type: 'change', summary: 'Update the notes' } });
    const html = renderPage(snap({ cards: [c] }));
    expect(html).toContain('projectos inbox decide --id card_ord00001 --action approve</pre>');
    expect(html).toContain('<form class="notebox" method="post" action="/note/review">');
    expect(html).toContain('Page read at');
    expect(html).not.toMatch(/http-equiv="refresh"/i);
    expect(html).not.toContain('Decide at your computer');
    expect(html).not.toContain('This page is read-only on your phone.');
  });
});

describe('UI-5d: the stop hint on the phone copy, the backup line with no card, and the 24-hour edge to the millisecond', () => {
  const ORDINARY_STOP = '<div class="stop-preview"><span class="ghost" aria-hidden="true">Stop all</span><p>Preview. Not switched on yet. In a terminal: <code>projectos stop engage</code></p></div>';
  const PHONE_STOP = '<div class="stop-preview"><span class="ghost" aria-hidden="true">Stop all</span><p>Preview. Not switched on yet. Stop everything at your computer.</p></div>';
  const CARD_NOTE = "This is the card's recorded state only. It does not show whether a copy was made, and it is not a check of the backup itself.";
  const NO_CARD_NOTE = 'There is no safety-copy card to read. This does not show whether a copy was made, and it is not a check of the backup itself.';
  const backupCard = (state: core.CardState = 'approved') =>
    card({ id: 'card_bkp00009', what: 'Copy the notes', state, createdAt: '2026-12-26T08:00:00Z', expiresAt: at(30, 0), kind: BACKUP_CARD_KIND }, { kind: BACKUP_CARD_KIND });
  /** An instant `ms` milliseconds after the fixed clock, as UTC text with its milliseconds. */
  const atMs = (ms: number): string => new Date(Date.parse(NOW) + ms).toISOString();
  const DAY = 86_400_000;

  it('PR124-05: the phone copy names the computer for the stop and shows no terminal command for it', () => {
    const phone = renderPage(snap({ readOnlyName: PHONE }));
    expect(phone).toContain(PHONE_STOP);
    expect(phone).not.toContain('projectos stop engage');
    expect(phone).not.toContain('In a terminal');
    expect(phone.split('class="stop-preview"').length).toBe(2);
  });

  it('PR124-05: the ordinary page keeps its stop preview, command included, exactly as before', () => {
    const ordinary = renderPage(snap());
    expect(ordinary).toContain(ORDINARY_STOP);
    expect(ordinary).not.toContain('Stop everything at your computer.');
    expect(ordinary.split('class="stop-preview"').length).toBe(2);
  });

  it('with no safety-copy card the second sentence names no card, on both copies', () => {
    for (const over of [{}, { readOnlyName: PHONE }] as Array<Partial<PageView>>) {
      const html = renderPage(snap({ cards: [card({ id: 'card_wait0002', what: 'Other' })], ...over }));
      expect(backupLineText(html)).toBe('Safety copy, last recorded: none recorded.');
      expect(html).toContain(`<p>Safety copy, last recorded: none recorded.</p><p class="muted">${NO_CARD_NOTE}</p>`);
      expect(html).not.toContain("the card's recorded state");
      const empty = renderPage(snap({ cards: [], ...over }));
      expect(empty).toContain(NO_CARD_NOTE);
      expect(empty).not.toContain("the card's recorded state");
    }
  });

  it('with a safety-copy card the second sentence is the card wording, unchanged, in every state, on both copies', () => {
    for (const state of ['waiting', 'approved', 'done', 'failed', 'rejected', 'returned', 'void', 'expired'] as core.CardState[]) {
      for (const over of [{}, { readOnlyName: PHONE }] as Array<Partial<PageView>>) {
        const html = renderPage(snap({ cards: [backupCard(state)], ...over }));
        expect([state, html.includes(`.</p><p class="muted">${CARD_NOTE}</p>`)]).toEqual([state, true]);
        expect([state, html.includes('There is no safety-copy card to read.')]).toEqual([state, false]);
      }
    }
  });

  it('with no safety-copy card and an unreadable clock, no card is named either', () => {
    const html = renderPage(snap({ asOf: 'not a time', cards: [] }));
    expect(backupLineText(html)).toBe('Safety copy, last recorded: the time could not be read.');
    expect(html).toContain(NO_CARD_NOTE);
    expect(html).not.toContain("the card's recorded state");
  });

  it('with the inbox unavailable the line is the unavailable one, with neither second sentence', () => {
    const html = renderPage(snap({ integrity: { ok: false, reason: 'x' }, cards: [backupCard()] }));
    expect(backupLineText(html)).toBe('Safety copy: not read, because the inbox is unavailable.');
    expect(html).not.toContain(CARD_NOTE);
    expect(html).not.toContain(NO_CARD_NOTE);
  });

  it('the 24-hour count is inclusive at exactly 24 hours: one millisecond less counts, exactly 24 hours counts, one millisecond more does not', () => {
    const wait = (id: string, expiresAt: string) => card({ id, what: `Item ${id}`, expiresAt });
    const soon = (expiresAt: string): boolean => renderPage(snap({ cards: [wait('card_edge0001', expiresAt)] })).includes('1 decision expires within 24 hours.');
    const any = (expiresAt: string): boolean => renderPage(snap({ cards: [wait('card_edge0001', expiresAt)] })).includes('within 24 hours');
    expect(atMs(DAY - 1)).toBe('2026-12-28T09:59:59.999Z');
    expect(atMs(DAY)).toBe('2026-12-28T10:00:00.000Z');
    expect(atMs(DAY + 1)).toBe('2026-12-28T10:00:00.001Z');
    expect(soon(atMs(DAY - 1))).toBe(true);
    expect(soon(atMs(DAY))).toBe(true);
    expect(any(atMs(DAY + 1))).toBe(false);
    // One second either side, in the form without milliseconds, agrees.
    expect(soon('2026-12-28T09:59:59Z')).toBe(true);
    expect(soon('2026-12-28T10:00:00Z')).toBe(true);
    expect(any('2026-12-28T10:00:01Z')).toBe(false);
    // Three cards astride the edge: the two at or inside 24 hours are counted, the one a millisecond over is not.
    const three = renderPage(snap({ cards: [wait('card_edge0001', atMs(DAY - 1)), wait('card_edge0002', atMs(DAY)), wait('card_edge0003', atMs(DAY + 1))] }));
    expect(three).toContain('2 decisions expire within 24 hours.');
  });

  it('the near edge: a card one millisecond from expiry is still counted, and a card expiring at the page time itself is not', () => {
    const wait = (id: string, expiresAt: string) => card({ id, what: `Item ${id}`, expiresAt });
    expect(renderPage(snap({ cards: [wait('card_edge0001', atMs(1))] }))).toContain('1 decision expires within 24 hours.');
    expect(renderPage(snap({ cards: [wait('card_edge0001', atMs(0))] }))).not.toContain('within 24 hours');
  });
});
