/**
 * The page, as a PURE function of a snapshot: data in, one HTML string out. No I/O, no clock read (the time is the
 * snapshot's `asOf`), no script, no external asset, no link built from data (UI-1 invariant 8, item D).
 *
 * Every value that came from a card, a project file or the registry goes through `shown()` (sanitised, then escaped).
 * The one command the page offers is built from a CARD_ID-validated id and fixed words, so a shell metacharacter in
 * data cannot reach it.
 */
import { inbox as core } from '@projectos/core';
import type { PlatformStopRead } from '../loop/platformStop.js';
import { CARD_ID, payloadShowProblem } from '../inboxStore.js';
import type { ProjectStatus, ProjectStatusKey, UiSnapshot } from './snapshot.js';
import { shown } from './text.js';

export interface CardStatus {
  readonly key: 'waiting' | 'approved' | 'done' | 'failed' | 'rejected' | 'returned' | 'expired' | 'void' | 'unknown';
  readonly label: string;
}

/** One plain status per stored state. An approval is never shown as carried out: the store has no such state. */
export function cardStatusOf(card: core.DecisionCard, asOf: string): CardStatus {
  const expired = core.isExpired(card, asOf);
  switch (card.state) {
    case 'waiting':
      return expired ? { key: 'expired', label: 'Expired. Nothing was done.' } : { key: 'waiting', label: 'Waiting for you' };
    case 'approved':
      return expired
        ? { key: 'expired', label: 'Approval lapsed; not carried out' }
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
.ok{color:#1d6b2f;font-weight:600}
.muted{color:#555}
.label{font-weight:600}
.irrev-note{color:#b00020;font-weight:700}
.refused{background:#fff3cd;color:#3d2b00;padding:8px;border-radius:6px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f0f0ee;color:#1b1b1b;padding:8px;border-radius:6px;margin:.3rem 0;font:14px/1.4 ui-monospace,Consolas,monospace}
code{font:14px/1.4 ui-monospace,Consolas,monospace;overflow-wrap:anywhere;word-break:break-word}
.fp{font:13px ui-monospace,Consolas,monospace;overflow-wrap:anywhere;color:#555}
ul{padding-left:1.2rem;margin:.3rem 0}
@media (prefers-color-scheme:dark){body{background:#151515;color:#eee}article{background:#1f1f1f;border-color:#333}pre{background:#2a2a2a;color:#eee}.muted{color:#aaa}.ok{color:#7fd38f}.fp{color:#aaa}}
`;

function stopBanner(stop: PlatformStopRead): string {
  if (stop.kind === 'ok') {
    const r = stop.record;
    if (r.state === 'lifted') return '<p class="ok">Emergency stop: not engaged.</p>';
    return `<div class="banner stop" role="alert"><p>THE OWNER'S EMERGENCY STOP IS ENGAGED.</p><p>ProjectOS does nothing while it is engaged. This page only reads.</p><p>Stop ${shown(r.stopId)}, engaged since ${shown(r.engagedAt)}. Reason as given: ${shown(r.reason)}.</p></div>`;
  }
  if (stop.kind === 'absent') return '<p class="ok">Emergency stop: not engaged.</p>';
  if (stop.kind === 'unreadable') {
    return `<div class="banner stop" role="alert"><p>EMERGENCY STOP STATE UNKNOWN.</p><p>The stop record at ${shown(stop.path)} cannot be read (${shown(stop.why)}). It is treated as STOPPED until it is repaired by hand.</p></div>`;
  }
  return '<div class="banner stop" role="alert"><p>EMERGENCY STOP STATE UNKNOWN.</p><p>The state folder for the stop could not be found. It is treated as STOPPED.</p></div>';
}

function payloadBlock(card: core.DecisionCard): string {
  const p = card.exactPayload;
  const refusal = payloadShowProblem(p);
  if (refusal !== null) {
    return `<p class="refused">The exact thing cannot be shown in full (${shown(refusal)}), so it cannot be decided from here.</p>`;
  }
  const rows: string[] = ['<h4>The exact thing you are deciding</h4>'];
  rows.push(`<p>kind: ${shown(p.type)}</p>`);
  if (p.channel !== undefined) rows.push(`<p>channel: ${shown(p.channel)}</p>`);
  if (p.recipientDisplay !== undefined) rows.push(`<p>to: ${shown(p.recipientDisplay)}</p>`);
  if (p.payeeDisplay !== undefined) rows.push(`<p>paid to: ${shown(p.payeeDisplay)}</p>`);
  if (p.amountPence !== undefined) rows.push(`<p>amount: ${shown(core.formatPounds(p.amountPence))}</p>`);
  if (p.body !== undefined) rows.push(`<pre>${shown(p.body, true)}</pre>`);
  if (p.summary !== undefined) rows.push(`<pre>${shown(p.summary, true)}</pre>`);
  for (const [k, v] of Object.entries(p.details ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const kind = typeof v === 'string' ? 'text' : typeof v === 'number' ? 'number' : 'yes/no';
    rows.push(`<p>${shown(k)} (${kind}): ${shown(String(v))}</p>`);
  }
  rows.push(`<p class="fp">fingerprint: ${shown(card.payloadHash)}</p>`);
  return rows.join('');
}

function commandLine(id: string): string {
  if (!CARD_ID.test(id)) return '<p class="muted">Command not shown: the card id is not in the expected form.</p>';
  return `<p>Decide it in a terminal: <code>projectos inbox decide --id ${id} --action approve|not-approve|feedback</code></p>`;
}

function cardBlock(card: core.DecisionCard, n: number, asOf: string): string {
  const waited = waitingText(card.createdAt, asOf);
  const waiting = waited === 'not recorded' ? 'Waiting time: not recorded' : `Waiting ${waited} (since ${card.createdAt})`;
  const status = cardStatusOf(card, asOf);
  return [
    `<article class="${card.reversible ? '' : 'irrev'}">`,
    `<h3>${n}. ${shown(core.categoryLabel(card.category))}: ${shown(card.what)}</h3>`,
    `<p><span class="label">Why:</span> ${shown(card.why)}</p>`,
    `<p>Cost: ${shown(core.formatPounds(card.cost.amountPence))}. Risk: ${shown(card.risk)}. Can be undone: ${card.reversible ? 'yes' : 'no'}.</p>`,
    card.reversible ? '' : `<p class="irrev-note">${shown(core.IRREVERSIBLE_BANNER)}</p>`,
    `<p>${shown(waiting)}</p>`,
    `<p>${shown(core.expiryLine(card, asOf))}</p>`,
    `<p class="muted">Status: ${shown(status.label)}</p>`,
    payloadBlock(card),
    commandLine(card.id),
    '</article>',
  ].join('');
}

function projectBlock(p: ProjectStatus, asOf: string): string {
  const pending = p.pending.map((a) => {
    const waited = a.requestedAt === null ? 'waiting time not recorded' : `waiting ${waitingText(a.requestedAt, asOf)}`;
    return `<li>${shown(a.what)} (${shown(a.id)}), ${shown(waited)}</li>`;
  });
  return [
    '<article>',
    `<h3>${shown(p.projectId)}</h3>`,
    `<p class="label">${shown(PROJECT_LABEL[p.status])}${p.rawStatus === null ? '' : ` (recorded as: ${shown(p.rawStatus)})`}</p>`,
    `<p>${p.since === null ? 'Since: not recorded' : `Since ${shown(p.since)}`}</p>`,
    p.blockers.length === 0 ? '' : `<p>Blocked by:</p><ul>${p.blockers.map((b) => `<li>${shown(b)}</li>`).join('')}</ul>`,
    pending.length === 0 ? '' : `<p>Waiting for your approval:</p><ul>${pending.join('')}</ul>`,
    p.note === '' ? '' : `<p class="muted">${shown(p.note)}</p>`,
    '</article>',
  ].join('');
}

/** The whole page. `snapshot.asOf` is the only clock. */
export function renderPage(snap: UiSnapshot): string {
  const asOf = snap.asOf;
  const banners: string[] = [stopBanner(snap.stop)];
  if (!snap.integrity.ok) {
    banners.push(`<div class="banner stop" role="alert"><p>THE INBOX IS UNAVAILABLE.</p><p>${shown(snap.integrity.reason)}.</p><p>No decisions are shown, because the inbox cannot be trusted right now.</p></div>`);
  }
  if (!snap.checkout.ok) {
    banners.push(`<div class="banner warn"><p>This checkout is not set up for the inbox: ${shown(snap.checkout.reason)}.</p></div>`);
  }

  let decisions: string;
  if (!snap.checkout.ok || !snap.integrity.ok) {
    decisions = '<p class="muted">Decisions cannot be shown while the inbox is unavailable.</p>';
  } else {
    const waiting = snap.cards.filter((c) => c.state === 'waiting' && core.isDecidable(c, asOf));
    const batch = core.assembleBatch(waiting, snap.checkout.tenant, asOf);
    decisions = `<p class="muted">${shown(batch.header)}</p>${batch.cards.map((c, i) => cardBlock(c, i + 1, asOf)).join('')}`;
  }

  let projects: string;
  if (snap.projects.length === 0) projects = '<p class="muted">No project state is read for this checkout.</p>';
  else projects = snap.projects.map((p) => projectBlock(p, asOf)).join('');

  let own: string;
  if (!snap.ownProjects.ok) own = `<p class="warn">${shown(snap.ownProjects.reason)}.</p>`;
  else if (snap.ownProjects.projects.length === 0) own = '<p class="muted">No projects are registered for this checkout\'s tenant.</p>';
  else {
    own = snap.ownProjects.projects
      .map(
        (p) =>
          `<article><h3>${shown(p.projectId)}</h3><p>Domain: ${shown(p.domain)}</p><p>Folder: ${shown(p.governedRoot)}. ${p.rootPresent ? 'Present on this computer.' : 'Not found on this computer.'}</p><p>Git: ${p.head === null ? shown(p.headNote) : `${shown(p.head)} (${shown(p.headNote)})`}</p></article>`,
      )
      .join('');
  }

  const history = snap.integrity.ok
    ? [...snap.cards]
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? -1 : 1))
        .slice(0, 20)
        .map((c) => {
          const s = cardStatusOf(c, asOf);
          const decided = c.decision === null ? '' : ` Decided ${shown(c.decision.at)} by ${shown(c.decision.by)}.`;
          return `<li><strong>${shown(s.label)}</strong> ${shown(core.categoryLabel(c.category))}: ${shown(c.what)}.${decided}</li>`;
        })
        .join('')
    : '';
  const historyBlock = !snap.integrity.ok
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
