/**
 * The page, as a PURE function of a view: data in, one HTML string out. No I/O, no clock read (the time is the view's
 * `asOf`), no script, no external asset, no link built from data (UI-1 invariant 8).
 *
 * Every value that came from a card, a project file or the registry goes through `shown()` (made visible, then escaped).
 * An EXACT value that cannot be shown as it is written is refused (`exactShowProblem`): the page then prints no decision
 * command for that card, only the instruction to inspect it in a terminal. The three decision commands are built from a
 * CARD_ID-validated id and fixed words.
 */
import { inbox as core } from '@projectos/core';
import type { PlatformStopRead } from '../loop/platformStop.js';
import { CARD_ID, payloadShowProblem } from '../inboxStore.js';
import { DEFAULT_LIMITS } from './narrow.js';
import type { ProjectStatus, ProjectStatusKey, PendingApproval, UiSnapshot } from './snapshot.js';
import { OWNER_NEEDED, RUN_PROVENANCE, type RunOutcome } from './run.js';
import { normalisedLineBreaks, shown, UNSAFE_MULTI_TEST, UNSAFE_SINGLE_TEST } from './text.js';

/** A snapshot with the page's clock and the stop state read for this request. */
export interface PageView extends UiSnapshot {
  readonly asOf: string;
  readonly stop: PlatformStopRead;
}

export interface CardStatus {
  readonly key: 'waiting' | 'approved' | 'approved-expired' | 'done' | 'failed' | 'rejected' | 'returned' | 'expired' | 'void' | 'unknown';
  readonly label: string;
}

/** One plain status per stored state. An approval is never shown as carried out: the store has no such state. */
export function cardStatusOf(card: core.DecisionCard, asOf: string): CardStatus {
  const expired = core.isExpired(card, asOf);
  switch (card.state) {
    case 'waiting':
      return expired ? { key: 'expired', label: 'Expired. Nothing was done.' } : { key: 'waiting', label: 'Waiting for you' };
    case 'approved':
      // No outcome is recorded for an approval past its time, and the page says so and says nothing more (UI-1 item B8).
      return expired
        ? { key: 'approved-expired', label: 'Approval expired; execution outcome not recorded.' }
        : { key: 'approved', label: 'Approved; not yet recorded as carried out' };
    case 'done':
      return { key: 'done', label: 'Done' };
    case 'failed':
      return { key: 'failed', label: 'Failed' };
    case 'rejected':
      return { key: 'rejected', label: 'Not approved' };
    case 'returned':
      return { key: 'returned', label: 'Sent back with feedback' };
    case 'void':
      return { key: 'void', label: 'Withdrawn' };
    case 'expired':
      return { key: 'expired', label: 'Expired' };
    default:
      return { key: 'unknown', label: 'Unknown state' };
  }
}

/** The expiry line for a decision card (only waiting cards are decisions, so the approved wording never applies here). */
const expiryText = (card: core.DecisionCard, asOf: string): string => core.expiryLine(card, asOf);

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** How long a thing has waited, from its real time to the fixed clock. "not recorded" whenever either time is unusable. */
export function waitingText(since: string, asOf: string): string {
  const from = core.utcInstantMs(since);
  const now = Date.parse(asOf);
  if (from === null || Number.isNaN(now) || now < from) return 'not recorded';
  const mins = Math.floor((now - from) / 60_000);
  if (mins < 1) return 'less than a minute';
  if (mins < 60) return plural(mins, 'minute');
  const hours = Math.floor(mins / 60);
  if (hours < 48) return plural(hours, 'hour');
  return plural(Math.floor(hours / 24), 'day');
}

const PROJECT_LABEL: Readonly<Record<ProjectStatusKey, string>> = {
  done: 'Done',
  'in-flight': 'In flight',
  blocked: 'Blocked',
  waiting: 'Waiting on you',
  unknown: 'Not recorded',
};

const CSS = `
*{box-sizing:border-box}
:root{color-scheme:light dark}
body{margin:0;font:16px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;background:#f6f6f4;color:#1b1b1b;overflow-wrap:anywhere}
main{max-width:36rem;margin:0 auto;padding:12px}
h1{font-size:1.4rem;margin:.2rem 0}
h2{font-size:1.15rem;border-bottom:2px solid #c8c8c4;padding-bottom:4px;margin:1.4rem 0 .4rem}
h3{font-size:1.05rem;margin:.1rem 0 .4rem}
h4{font-size:.95rem;margin:.8rem 0 .2rem}
article{background:#fff;border:1px solid #d6d6d2;border-radius:10px;padding:12px;margin:10px 0}
article.irrev{border-left:6px solid #b00020}
.banner{border-radius:10px;padding:12px;margin:10px 0;font-weight:600}
.banner.stop{background:#b00020;color:#fff}
.banner.warn{background:#fff3cd;color:#3d2b00}
.warn{background:#fff3cd;color:#3d2b00;padding:8px;border-radius:6px;margin:8px 0}
.ok{color:#1d6b2f;font-weight:600}
.muted{color:#555}
.label{font-weight:600}
.irrev-note{color:#b00020;font-weight:700}
.refused{background:#fff3cd;color:#3d2b00;padding:8px;border-radius:6px}
.exact{white-space:pre-wrap;overflow-wrap:anywhere}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f0f0ee;color:#1b1b1b;padding:8px;border-radius:6px;margin:.3rem 0;font:14px/1.4 ui-monospace,Consolas,monospace}
pre.cmd{white-space:pre-wrap;word-break:break-all}
code{font:14px/1.4 ui-monospace,Consolas,monospace;overflow-wrap:anywhere;word-break:break-word}
.fp{font:13px ui-monospace,Consolas,monospace;overflow-wrap:anywhere;color:#555}
ul{padding-left:1.2rem;margin:.3rem 0}
@media (prefers-color-scheme:dark){body{background:#151515;color:#eee}article{background:#1f1f1f;border-color:#333}pre{background:#2a2a2a;color:#eee}.muted{color:#aaa}.ok{color:#7fd38f}.fp{color:#aaa}.warn,.refused,.banner.warn{background:#3a3000;color:#ffe9a6}}
`;

function stopBanner(stop: PlatformStopRead): string {
  if (stop.kind === 'ok') {
    const r = stop.record;
    if (r.state === 'lifted') return '<p class="ok">Emergency stop: not engaged.</p>';
    return `<div class="banner stop" role="alert"><p>THE OWNER'S EMERGENCY STOP IS ENGAGED.</p><p>ProjectOS does nothing while it is engaged. This page only reads.</p><p>Stop ${shown(r.stopId)}, engaged since ${shown(r.engagedAt)}. Reason as given: ${shown(r.reason)}.</p></div>`;
  }
  if (stop.kind === 'absent') return '<p class="ok">Emergency stop: not engaged.</p>';
  if (stop.kind === 'unreadable') {
    return `<div class="banner stop" role="alert"><p>EMERGENCY STOP STATE UNKNOWN.</p><p>The stop record at ${shown(stop.path)} cannot be read (${shown(stop.why)}). It is treated as STOPPED until it is checked and repaired by hand.</p></div>`;
  }
  return '<div class="banner stop" role="alert"><p>EMERGENCY STOP STATE UNKNOWN.</p><p>The state folder for the stop could not be found. It is treated as STOPPED.</p></div>';
}

/**
 * Why an exact value cannot be shown exactly, or null. A value too large for the screen is refused by the store's own
 * rule. A value with a control, a direction mark or an invisible character is refused rather than shown with a stand-in,
 * because a stand-in is not the value. A Windows line break is one line break.
 */
export function exactShowProblem(p: core.ExactPayload): string | null {
  const storeProblem = payloadShowProblem(p);
  if (storeProblem !== null) return storeProblem;
  const unshowable = 'it holds a character that cannot be shown exactly (a control, a direction mark or an invisible character)';
  // Every field that is ONE line on the page is tested with the single-line rule: a tab or a line break in it would be
  // shown as a stand-in, which is not the value (UI-1 item B9, Gemini delta finding 2). Only the two free-text fields may
  // hold line breaks, and their CRLF is read as one.
  const singleLine: string[] = [p.type, String(p.channel ?? ''), String(p.recipientDisplay ?? ''), String(p.payeeDisplay ?? '')];
  for (const [k, v] of Object.entries(p.details ?? {})) singleLine.push(k, String(v));
  for (const t of singleLine) if (UNSAFE_SINGLE_TEST.test(t)) return unshowable;
  for (const t of [p.body, p.summary]) if (typeof t === 'string' && UNSAFE_MULTI_TEST.test(normalisedLineBreaks(t))) return unshowable;
  return null;
}

/** The card's exact payload, written out in full, or the refusal to decide it here. */
function payloadBlock(card: core.DecisionCard): { readonly html: string; readonly exact: boolean } {
  const p = card.exactPayload;
  const refusal = exactShowProblem(p);
  if (refusal !== null) {
    const id = CARD_ID.test(card.id) ? card.id : 'card_<id>';
    return {
      exact: false,
      html: `<p class="refused">The exact thing cannot be shown in full (${shown(refusal)}), so it cannot be decided from here. Inspect it in a terminal, with <code>projectos inbox show --id ${shown(id)}</code>.</p>`,
    };
  }
  const rows: string[] = ['<h4>The exact thing you are deciding</h4>'];
  rows.push(`<p>kind: <span class="exact">${shown(p.type)}</span></p>`);
  if (p.channel !== undefined) rows.push(`<p>channel: <span class="exact">${shown(p.channel)}</span></p>`);
  if (p.recipientDisplay !== undefined) rows.push(`<p>to: <span class="exact">${shown(p.recipientDisplay)}</span></p>`);
  if (p.payeeDisplay !== undefined) rows.push(`<p>paid to: <span class="exact">${shown(p.payeeDisplay)}</span></p>`);
  if (p.amountPence !== undefined) rows.push(`<p>amount: <span class="exact">${shown(core.formatPounds(p.amountPence))}</span></p>`);
  if (p.body !== undefined) rows.push(`<pre class="exact">${shown(p.body, true)}</pre>`);
  if (p.summary !== undefined) rows.push(`<pre class="exact">${shown(p.summary, true)}</pre>`);
  for (const [k, v] of Object.entries(p.details ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const kind = typeof v === 'string' ? 'text' : typeof v === 'number' ? 'number' : 'yes/no';
    rows.push(`<p><span class="exact">${shown(k)}</span> (${kind}): <span class="exact">${shown(String(v))}</span></p>`);
  }
  rows.push(`<p class="fp">fingerprint: ${shown(card.payloadHash)}</p>`);
  return { exact: true, html: rows.join('') };
}

/** The three decision commands, each on its own, each copyable as it stands. The feedback text is the owner's to write. */
function decideCommands(id: string): string {
  const base = `projectos inbox decide --id ${id}`;
  return [
    '<h4>Decide it in a terminal</h4>',
    '<p class="muted">Copy one of these lines into PowerShell or Windows Terminal.</p>',
    `<pre class="cmd">${shown(`${base} --action approve`)}</pre>`,
    `<pre class="cmd">${shown(`${base} --action not-approve`)}</pre>`,
    `<pre class="cmd">${shown(`${base} --action feedback --feedback "<write your feedback here>"`)}</pre>`,
  ].join('');
}

function cardBlock(card: core.DecisionCard, n: number, asOf: string): string {
  const waited = waitingText(card.createdAt, asOf);
  const waiting = waited === 'not recorded' ? 'Waiting time: not recorded' : `Waiting ${waited} (since ${card.createdAt})`;
  const status = cardStatusOf(card, asOf);
  const payload = payloadBlock(card);
  // No decision command for a card whose exact thing cannot be shown in full (UI-1 item B9).
  const commands = !payload.exact
    ? ''
    : CARD_ID.test(card.id)
      ? decideCommands(card.id)
      : '<p class="muted">Command not shown: the card id is not in the expected form.</p>';
  return [
    `<article class="${card.reversible ? '' : 'irrev'}">`,
    `<h3>${n}. ${shown(core.categoryLabel(card.category))}: ${shown(card.what)}</h3>`,
    `<p><span class="label">Why:</span> ${shown(card.why)}</p>`,
    `<p>Cost: ${shown(core.formatPounds(card.cost.amountPence))}. Risk: ${shown(card.risk)}. Can be undone: ${card.reversible ? 'yes' : 'no'}.</p>`,
    card.reversible ? '' : `<p class="irrev-note">${shown(core.IRREVERSIBLE_BANNER)}</p>`,
    `<p>${shown(waiting)}</p>`,
    `<p>${shown(expiryText(card, asOf))}</p>`,
    `<p class="muted">Status: ${shown(status.label)}</p>`,
    payload.html,
    commands,
    '</article>',
  ].join('');
}

function approvalItems(list: readonly PendingApproval[], asOf: string): string {
  return list
    .map((a) => {
      const waited = a.requestedAt === null ? 'waiting time not recorded' : `waiting ${waitingText(a.requestedAt, asOf)}`;
      return `<li>${shown(a.what)} (${shown(a.id)}), ${shown(waited)}</li>`;
    })
    .join('');
}

function projectBlock(p: ProjectStatus, asOf: string): string {
  const more = (shownCount: number, total: number): string => (total > shownCount ? `<p class="muted">Showing ${shownCount} of ${total}.</p>` : '');
  return [
    '<article>',
    `<h3>${shown(p.projectId)}</h3>`,
    `<p class="label">${shown(PROJECT_LABEL[p.status])}${p.rawStatus === null ? '' : ` (recorded as: ${shown(p.rawStatus)})`}</p>`,
    `<p>${p.since === null ? 'Since: not recorded' : `Since ${shown(p.since)}`}</p>`,
    p.blockers.length === 0 ? '' : `<p>Blocked by:</p><ul>${p.blockers.map((b) => `<li>${shown(b)}</li>`).join('')}</ul>`,
    p.waitingTotal === 0 ? '' : `<p>Waiting for your approval:</p><ul>${approvalItems(p.waiting, asOf)}</ul>${more(p.waiting.length, p.waitingTotal)}`,
    p.pendingOtherTotal === 0 ? '' : `<p>Pending, not required from you:</p><ul>${approvalItems(p.pendingOther, asOf)}</ul>${more(p.pendingOther.length, p.pendingOtherTotal)}`,
    p.problems.length === 0 ? '' : `<p class="warn">Could not be read: ${p.problems.map((x) => shown(x)).join('; ')}.</p>`,
    p.note === '' ? '' : `<p class="muted">${shown(p.note)}</p>`,
    '</article>',
  ].join('');
}

/**
 * The current run row (UI-1c). Every line is a fixed phrase or a checked value; the provenance line is always shown. A run
 * that is absent or unreadable says so in plain words and never shows a status.
 */
function runBlock(run: RunOutcome): string {
  // The provenance line is on every outcome, absent and unavailable included (UI-1c C7, UI-1 item R3).
  const provenance = `<p class="muted">${shown(RUN_PROVENANCE)}</p>`;
  if (run.kind === 'absent') {
    return `<article><h3>Current run</h3><p>Not recorded: this checkout has no work record.</p>${provenance}</article>`;
  }
  if (run.kind === 'unavailable') {
    return `<article><h3>Current run</h3><p class="warn">Not recorded: the work record could not be read. ${shown(run.reason)}.</p>${provenance}</article>`;
  }
  const r = run.run;
  return [
    '<article>',
    '<h3>Current run</h3>',
    `<p class="label">${shown(r.label)}</p>`,
    `<p>Phase: ${shown(r.phase)}</p>`,
    r.attempt === null ? '' : `<p>Attempt: ${shown(String(r.attempt))}</p>`,
    `<p>${r.checkpoint === null ? 'Last checkpoint: not recorded' : `Last checkpoint: ${shown(r.checkpoint)}`}</p>`,
    r.stop === null ? '' : `<p>Last recorded stop: ${shown(r.stop)}</p>`,
    r.ownerNeeded ? `<p>${shown(OWNER_NEEDED)}</p>` : '',
    provenance,
    '</article>',
  ].join('');
}

/** The whole page. `view.asOf` is the only clock. */
export function renderPage(view: PageView): string {
  const asOf = view.asOf;
  const banners: string[] = [stopBanner(view.stop)];
  if (!view.integrity.ok) {
    banners.push(`<div class="banner stop" role="alert"><p>THE INBOX IS UNAVAILABLE.</p><p>${shown(view.integrity.reason)}.</p><p>No decisions are shown, because the inbox cannot be trusted right now.</p></div>`);
  }
  if (!view.checkout.ok) {
    banners.push(`<div class="banner warn"><p>This checkout is not set up for the inbox: ${shown(view.checkout.reason)}.</p></div>`);
  }

  let decisions: string;
  if (!view.checkout.ok || !view.integrity.ok) {
    decisions = '<p class="muted">Decisions cannot be shown while the inbox is unavailable.</p>';
  } else {
    const tenant = view.checkout.tenant;
    const waiting = view.cards.filter((c) => c.state === 'waiting' && core.isDecidable(c, asOf));
    const batch = core.assembleBatch(waiting, tenant, asOf);
    const cap = DEFAULT_LIMITS.cardsShown;
    const listed = batch.cards.slice(0, cap);
    const more = batch.cards.length > listed.length ? `<p class="muted">Showing ${listed.length} of ${batch.cards.length} decisions.</p>` : '';
    decisions = `<p class="muted">${shown(batch.header)}</p>${listed.map((c, i) => cardBlock(c, i + 1, asOf)).join('')}${more}`;
  }

  let projects: string;
  if (!view.checkout.ok) projects = '<p class="muted">No project state is read for this checkout.</p>';
  else if (view.projects.length === 0) projects = '<p class="muted">No project state is read for this checkout.</p>';
  else projects = view.projects.map((p) => projectBlock(p, asOf)).join('');

  let own: string;
  if (!view.ownProjects.ok) own = `<p class="warn">${shown(view.ownProjects.reason)}.</p>`;
  else if (view.ownProjects.projects.length === 0) own = '<p class="muted">No projects are registered for this checkout\'s tenant.</p>';
  else {
    const list = view.ownProjects.projects
      .map(
        (p) =>
          `<article><h3>${shown(p.projectId)}</h3><p>Domain: ${shown(p.domain)}</p><p>Folder: ${shown(p.governedRoot)}. ${p.rootPresent ? 'Present on this computer.' : 'Not found on this computer.'}</p><p>Git: ${p.head === null ? shown(p.headNote) : `${shown(p.head)} (${shown(p.headNote)})`}</p><p class="muted">Status: not recorded. The status page shows the project this checkout is.</p></article>`,
      )
      .join('');
    const total = view.ownProjects.total;
    const trunc = total > view.ownProjects.projects.length ? `<p class="warn">Showing ${view.ownProjects.projects.length} of ${total} projects. The list is truncated.</p>` : '';
    own = `${list}${trunc}`;
  }

  const history = view.integrity.ok
    ? [...view.cards]
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? -1 : 1))
        .slice(0, 20)
        .map((c) => {
          const s = cardStatusOf(c, asOf);
          const decided = c.decision === null ? '' : ` Decided ${shown(c.decision.at)} by ${shown(c.decision.by)}.`;
          return `<li><strong>${shown(s.label)}</strong> ${shown(core.categoryLabel(c.category))}: ${shown(c.what)}.${decided}</li>`;
        })
        .join('')
    : '';
  const historyBlock = !view.integrity.ok
    ? '<p class="muted">History cannot be shown while the inbox is unavailable.</p>'
    : history === ''
      ? '<p class="muted">No decisions or cards are recorded yet.</p>'
      : `<ul>${history}</ul>`;

  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="referrer" content="no-referrer">',
    '<meta http-equiv="refresh" content="30">',
    '<meta name="color-scheme" content="light dark">',
    '<meta name="apple-mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-title" content="ProjectOS">',
    '<title>ProjectOS decision inbox</title>',
    `<style>${CSS}</style>`,
    '</head>',
    '<body>',
    '<main>',
    '<header><h1>ProjectOS</h1><p class="muted">Read-only. This page refreshes every 30 seconds.</p></header>',
    banners.join(''),
    '<section id="decisions"><h2>Needs your decision</h2>',
    decisions,
    '</section>',
    '<section id="status"><h2>Status</h2>',
    projects,
    runBlock(view.run),
    '</section>',
    '<section id="projects"><h2>My projects</h2>',
    own,
    '</section>',
    '<section id="history"><h2>Recent decisions</h2>',
    historyBlock,
    '</section>',
    `<footer><p class="muted">Generated ${shown(asOf)}. Only this computer can open this page.</p></footer>`,
    '</main>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
