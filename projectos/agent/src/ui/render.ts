/**
 * The page, as a PURE function of a view: data in, one HTML string out. No I/O, no clock read (the time is the view's
 * `asOf`, and the greeting's hour is the view's `hour`), no script, and no link to anything but an in-page anchor, and no
 * external asset (UI-1 invariant 8; UI-1d D8, D10). The note box is the one form on the page, and only on the owner desk (UI-2a
 * N4); any other checkout gets the switched-off preview, which has no form, field or button. The page's fonts are served by
 * this page's own server, from fixed paths (server.ts).
 *
 * Every value that came from a card, a project file or the registry goes through `shown()` (made visible, then escaped).
 * An EXACT value that cannot be shown as it is written is refused (`exactShowProblem`): the page then prints no decision
 * command for that card, only the instruction to inspect it in a terminal. The three decision commands are built from a
 * CARD_ID-validated id and fixed words. The decision controls are PREVIEWS: static, not switched on, and they decide nothing.
 */
import { inbox as core } from '@projectos/core';
import type { PlatformStopRead } from '../loop/platformStop.js';
import { CARD_ID, payloadShowProblem } from '../inboxStore.js';
import { DEFAULT_LIMITS } from './narrow.js';
import type { OwnProject, ProjectStatus, ProjectStatusKey, PendingApproval, NotesOutcome, UiSnapshot } from './snapshot.js';
import { DESK_PROJECT, NOTE_RECORDED_LINE, NOTES_UNREADABLE, type NoteRecord } from '../notes/noteStore.js';
import { OWNER_NEEDED, RUN_PROVENANCE, RUN_PROVENANCE_NO_RECORD, type RunKey, type RunOutcome } from './run.js';
import { normalisedLineBreaks, shown, UNSAFE_MULTI_TEST, UNSAFE_SINGLE_TEST } from './text.js';
import { usageIncomplete, usageTile } from './usage.js';
import { costsBlock, costsIncomplete, costsTile } from './costs.js';
import { activityBlock, activityIncomplete } from './activity.js';
import { workersBlock, workersIncomplete } from './workers.js';
import { connectorsBlock, connectorsIncomplete } from './connectors.js';
import { researchBlock, researchIncomplete } from './research.js';

/** A snapshot with the page's clock and the stop state read for this request. */
export interface PageView extends Omit<UiSnapshot, 'notes'> {
  readonly asOf: string;
  readonly stop: PlatformStopRead;
  /** The server's local hour (0 to 23) of `asOf`, for the greeting. Absent: the UTC hour of `asOf`. */
  readonly hour?: number;
  /** The one-time confirmation line, taken by the page for this request. Null when there is none. */
  readonly notice?: string | null;
  /** Refused requests since start (UI-2a N12). */
  readonly refused?: number;
  /** The notes, when the view carries them. Absent reads as "could not be read": no partial list is ever shown. */
  readonly notes?: NotesOutcome;
  /** UI-4: set only in a read-only instance, to the tailnet name it answers to. Absent: the ordinary page, unchanged. */
  readonly readOnlyName?: string | undefined;
  /** UI-5b: true only on a read-only instance that takes owner sign-in by Tailscale identity. Never the login itself. */
  readonly ownerSignIn?: boolean;
  /** PK-1: the phone copy shows one plain link to the phone key check. Absent or false: the page is byte for byte what it was. */
  readonly phoneKeyCheck?: boolean;
}

/** Why a note was not saved, or not kept, in the owner's words. Each is one plain sentence. */
export type OutcomeKind = 'busy' | 'identity' | 'stop' | 'limit' | 'duplicate' | 'store-full' | 'unreadable' | 'not-saved' | 'uncertain' | 'full' | 'words';
export interface Outcome {
  readonly kind: OutcomeKind;
  /** The reason for an identity or words refusal, shown after the fixed sentence. Escaped like any text. */
  readonly reason?: string;
}

const OUTCOME_TEXT: Readonly<Record<OutcomeKind, string>> = {
  busy: 'Another note is being recorded. Nothing was saved.',
  identity: 'The desk is not confirmed for notes, so nothing was saved.',
  stop: "The owner's emergency stop is engaged, or its state is unknown. This note was not saved.",
  limit: 'The limit of 20 notes an hour has been reached. This note was not saved.',
  duplicate: 'The same words were sent a moment ago. Nothing was saved.',
  'store-full': 'The notes folder already holds the most notes the page reads (2,000). This note was not saved.',
  unreadable: 'Notes could not be read, so this note was not saved.',
  'not-saved': 'This note was not saved.',
  uncertain: 'It cannot be told whether this note was saved. Look under Your notes on the front page before sending again.',
  full: 'Too many notes are waiting to be sent. Nothing was kept.',
  words: 'This note was not kept.',
};

/** The line every page ends with: how many requests were refused since start. No detail. */
export const refusedLine = (n: number): string => `refused requests since start: ${n}`;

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

/** The card kind of an approved backup copy. Same value as BACKUP_CARD_KIND in rbt/backupScan.ts (a test keeps them in step). */
const BACKUP_KIND = 'backup-copy';
const DAY_MS = 86_400_000;
/**
 * An approval past its time. THE CARD'S STATE CANNOT SAY WHETHER THE WORK WAS CARRIED OUT (a carry-out may finish after the
 * expiry, and its outcome is then kept in the card's history, not in its state), so the line says only that.
 */
const LAPSED_APPROVAL = 'approval expired; the card state does not show whether it was carried out';

/** Soonest expiry first. A card whose expiry cannot be read sorts last. Equal expiries keep their order. */
const expiryMs = (c: core.DecisionCard): number => core.utcInstantMs(c.expiresAt) ?? Number.POSITIVE_INFINITY;
const bySoonestExpiry = (a: core.DecisionCard, b: core.DecisionCard): number => {
  const x = expiryMs(a);
  const y = expiryMs(b);
  return x === y ? 0 : x < y ? -1 : 1;
};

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

/** The height of the phone's fixed bottom bar, and the bottom padding the phone page keeps clear of it (UI-1d G10). */
export const BOTTOM_BAR_PX = 64;
export const MOBILE_MAIN_BOTTOM_PX = 96;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/**
 * The page's style, in full. The light palette is the approved one (UI-1d D1); the dark palette is the same set through
 * `prefers-color-scheme` only, with no script and no toggle. The fonts are this page's own (server.ts), and the fallback
 * is the system font when they are missing.
 */
export const PAGE_CSS = `
@font-face{font-family:"Public Sans";font-style:normal;font-weight:400;font-display:swap;src:url("/fonts/public-sans-400.woff2") format("woff2")}
@font-face{font-family:"Public Sans";font-style:normal;font-weight:600;font-display:swap;src:url("/fonts/public-sans-600.woff2") format("woff2")}
@font-face{font-family:"Public Sans";font-style:normal;font-weight:700;font-display:swap;src:url("/fonts/public-sans-700.woff2") format("woff2")}
@font-face{font-family:"Public Sans";font-style:normal;font-weight:800;font-display:swap;src:url("/fonts/public-sans-800.woff2") format("woff2")}
@font-face{font-family:"IBM Plex Mono";font-style:normal;font-weight:400;font-display:swap;src:url("/fonts/ibm-plex-mono-400.woff2") format("woff2")}
@font-face{font-family:"IBM Plex Mono";font-style:normal;font-weight:500;font-display:swap;src:url("/fonts/ibm-plex-mono-500.woff2") format("woff2")}
:root{color-scheme:light dark;--bg:#f3f6f2;--surface:#ffffff;--surface-2:#eaf0ea;--ink:#14211b;--muted:#5c6d62;--line:#dbe4dc;--green:#0e7a52;--green-soft:#e2f2e8;--amber:#b45309;--amber-soft:#fdf0dc;--red:#b42318;--red-soft:#fdecea;--blue:#1d5fa8;--blue-soft:#e6eff8;--r:18px;--sans:"Public Sans",system-ui,-apple-system,"Segoe UI",sans-serif;--mono:"IBM Plex Mono",ui-monospace,Consolas,monospace}
@media (prefers-color-scheme:dark){:root{--bg:#101915;--surface:#18241e;--surface-2:#22322a;--ink:#ecf3ee;--muted:#a3b5aa;--line:#2e4037;--green:#3ecf8e;--green-soft:#1d3d2e;--amber:#f2b04a;--amber-soft:#3b2e14;--red:#ff7a6e;--red-soft:#43221f;--blue:#7db3e8;--blue-soft:#1d2f44}}
*{box-sizing:border-box}
html{background:var(--bg)}
body{margin:0;color:var(--ink);font:15px/1.5 var(--sans);overflow-wrap:anywhere;-webkit-text-size-adjust:100%}
a{color:inherit}
a:focus-visible{outline:3px solid var(--green);outline-offset:2px;border-radius:4px}
section{scroll-margin-top:12px}
h1{font-size:20px;font-weight:700;letter-spacing:-.015em;margin:0}
h2{font-size:17px;font-weight:700;margin:28px 0 12px}
h3{font-size:18px;font-weight:700;letter-spacing:-.015em;line-height:1.25;margin:0 0 12px}
h4{font-size:15px;font-weight:700;margin:12px 0 4px}
ul{padding-left:1.2rem;margin:.3rem 0}
.shell{display:grid;grid-template-columns:216px minmax(0,1fr);min-height:100vh}
.side{background:var(--surface);border-right:1px solid var(--line);padding:22px 14px;display:flex;flex-direction:column}
.brand{font-weight:800;font-size:18px;letter-spacing:-.02em;padding:0 10px}
.nav{list-style:none;margin:22px 0 0;padding:0}
.nav li{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:4px 8px;min-height:44px;padding:0 10px;border-radius:10px;font-weight:600;font-size:14.5px;color:var(--muted)}
.nav li.on{background:var(--green-soft);color:var(--green)}
.nav li.live{color:var(--ink)}
.nav a{text-decoration:none}
.nav .lbl{white-space:nowrap}
.nav .soon{margin-left:auto}
.badge{background:var(--red);color:var(--surface);font-size:12px;font-weight:700;min-width:22px;height:22px;border-radius:11px;display:inline-grid;place-items:center;padding:0 6px}
.soon{font-size:11px;font-weight:600;color:var(--muted);background:var(--surface-2);border-radius:999px;padding:1px 8px;white-space:nowrap}
.rule{margin-top:auto;font-size:12.5px;color:var(--muted);border-top:1px solid var(--line);padding:14px 10px 0}
.main{padding:22px 34px 60px;min-width:0}
.appbar{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.appbar h1{margin-right:auto}
.pill{display:inline-flex;align-items:center;gap:8px;min-height:36px;padding:0 14px;border-radius:999px;font-weight:700;font-size:13.5px}
.pill i{width:9px;height:9px;border-radius:50%;background:currentColor}
.pill.red{background:var(--red-soft);color:var(--red)}
.pill.amber{background:var(--amber-soft);color:var(--amber)}
.pill.green{background:var(--green-soft);color:var(--green)}
.read-line{margin:6px 0 0;font-size:13.5px}
.stop-preview{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.stop-preview p{margin:0;font-size:13px;color:var(--muted)}
.ghost{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 16px;border:2px dashed var(--muted);border-radius:12px;font-weight:700;font-size:14px;color:var(--muted)}
.hero{margin:26px 0 20px}
.hero h2{font-size:clamp(28px,4.6vw,44px);font-weight:800;letter-spacing:-.03em;line-height:1.08;margin:0}
.hero p{margin:10px 0 0;color:var(--muted);max-width:60ch}
.tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:0 0 18px}
.tile{background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:16px 18px;min-width:0}
.tile strong{display:block;font:500 26px/1.1 var(--mono);letter-spacing:-.02em;overflow-wrap:anywhere}
.tile strong.word{font:700 16px/1.3 var(--sans)}
.tile span{display:block;font-size:13.5px;color:var(--muted)}
.tile em{display:block;font-style:normal;font-size:12px;font-weight:600;color:var(--amber);margin-top:6px}
.chat{background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:16px 18px;margin:0 0 6px}
.who{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px}
.chip{font-size:13px;font-weight:700;padding:5px 12px;border-radius:999px;background:var(--surface-2);color:var(--muted)}
.ghostbox{display:flex;gap:8px;align-items:center;border:2px dashed var(--line);border-radius:14px;padding:6px 6px 6px 14px;flex-wrap:wrap}
.ghostbox .ph{flex:1 1 200px;color:var(--muted);font-size:15px;padding:6px 0}
.chat .note{margin:10px 0 0;font-size:12.5px;color:var(--muted)}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:14px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:20px;min-width:0}
.tags{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}
.tag{font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px}
.tag-money{background:var(--amber-soft);color:var(--amber)}
.tag-client{background:var(--blue-soft);color:var(--blue)}
.tag-internal{background:var(--green-soft);color:var(--green)}
.tag-other,.tag-project{background:var(--surface-2);color:var(--muted)}
.cannot{background:var(--red-soft);color:var(--red);font-weight:700;border:2px solid var(--red);border-radius:12px;padding:10px 12px;margin:0 0 12px}
dl.facts{margin:0 0 12px;display:grid;grid-template-columns:minmax(84px,auto) minmax(0,1fr);gap:7px 12px;font-size:14.5px}
dl.facts dt{color:var(--muted);font-weight:600}
dl.facts dd{margin:0;min-width:0}
.ev{margin:12px 0 0;font-size:13px;color:var(--blue);font-weight:700}
.ev code{font:500 12.5px var(--mono);color:var(--muted);margin-left:6px;overflow-wrap:anywhere}
.preview-group{margin-top:14px;border-top:1px solid var(--line);padding-top:4px}
.do{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 0}
.do span{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border:2px dashed var(--line);border-radius:12px;color:var(--muted);font-weight:700;font-size:14px}
.preview-note{font-size:12.5px;color:var(--muted);margin:8px 0 0}
.refused,.warn{background:var(--amber-soft);color:var(--ink);padding:8px 10px;border-radius:10px}
.exact{white-space:pre-wrap;overflow-wrap:anywhere}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--surface-2);color:var(--ink);padding:10px;border-radius:10px;margin:.3rem 0;font:14px/1.4 var(--mono)}
pre.cmd{white-space:pre-wrap;word-break:break-all}
code{font:14px/1.4 var(--mono);overflow-wrap:anywhere;word-break:break-word}
.fp{font:13px var(--mono);overflow-wrap:anywhere;color:var(--muted)}
.muted{color:var(--muted)}
.ok{color:var(--green);font-weight:700}
.label{font-weight:700}
.banner{border-radius:14px;padding:14px 16px;margin:12px 0}
.banner p{margin:4px 0}
.banner.stop{background:var(--red);color:var(--surface)}
.banner.warn{background:var(--amber-soft);color:var(--ink)}
.foot{margin-top:28px;font-size:12.5px}
.bottom{display:none}
@media (max-width:760px){
.shell{grid-template-columns:minmax(0,1fr)}
.side{display:none}
.main{padding:16px 16px ${MOBILE_MAIN_BOTTOM_PX}px}
.appbar h1{flex-basis:100%}
.tiles{grid-template-columns:repeat(2,minmax(0,1fr))}
.cards{grid-template-columns:minmax(0,1fr)}
.bottom{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));position:fixed;left:0;right:0;bottom:0;z-index:1;background:var(--surface);border-top:1px solid var(--line)}
.bottom a,.bottom span{min-height:${BOTTOM_BAR_PX}px;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:4px;font-size:12.5px;font-weight:700;color:var(--muted);text-decoration:none;text-align:center}
.bottom small{font-size:10px;font-weight:600}
.bottom .on{color:var(--green)}
}
.notebox{display:grid;gap:10px;margin:0}
.notebox.preview{opacity:.6}
.notebox .do{margin:0;align-items:center}
.notebox textarea{font:15px/1.5 var(--sans);color:var(--ink);background:var(--surface-2);border:2px solid var(--line);border-radius:14px;padding:10px 12px;width:100%;min-height:96px;resize:vertical}
.notebox textarea:focus-visible{outline:3px solid var(--green);outline-offset:2px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 18px;border:0;border-radius:12px;background:var(--green);color:var(--surface);font:700 14px var(--sans)}
.linkbtn{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;font-weight:700}
.banner.ok{background:var(--green-soft);color:var(--ink)}
.refusedline{margin:24px 0 0;font-size:12.5px;color:var(--muted)}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important;scroll-behavior:auto!important}}
`;

/** The stop as the page may state it: engaged, unknown (treated as engaged), or off. */
export type StopState = 'off' | 'engaged' | 'unknown';

export function stopStateOf(stop: PlatformStopRead): StopState {
  if (stop.kind === 'ok') return stop.record.state === 'lifted' ? 'off' : 'engaged';
  if (stop.kind === 'absent') return 'off';
  return 'unknown';
}

function stopBanner(stop: PlatformStopRead): string {
  const state = stopStateOf(stop);
  if (stop.kind === 'ok' && state === 'engaged') {
    const r = stop.record;
    return `<div class="banner stop" role="alert"><p><strong>The owner's emergency stop is engaged.</strong></p><p>ProjectOS does nothing while it is engaged. This page only reads.</p><p>Stop ${shown(r.stopId)}, engaged since ${exactTime(r.engagedAt)}. Reason as given: ${shown(r.reason)}.</p></div>`;
  }
  if (state === 'off') return '<p class="ok">Emergency stop: not engaged.</p>';
  if (stop.kind === 'unreadable') {
    return `<div class="banner stop" role="alert"><p><strong>Emergency stop state unknown.</strong></p><p>The stop record at ${shown(stop.path)} cannot be read (${shown(stop.why)}). It is treated as stopped until it is checked and repaired by hand.</p></div>`;
  }
  return '<div class="banner stop" role="alert"><p><strong>Emergency stop state unknown.</strong></p><p>The state folder for the stop could not be found. It is treated as stopped.</p></div>';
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

/**
 * A `<pre>` block. The line break written straight after the opening tag is the one the HTML parser drops (it drops exactly
 * one leading line break in `pre`), so the text that follows is shown exactly as stored, even when it starts with a line
 * break (UI-1d G6). Every `<pre>` on the page is made here.
 */
function preBlock(cls: string, text: string, multiline = false): string {
  return `<pre class="${cls}">\n${shown(text, multiline)}</pre>`;
}

/**
 * A recorded instant, at full visible precision: the exact UTC instant as it is written, in a machine-readable `<time>`
 * (UI-1d G8). Text that is not a valid instant is shown as it is, escaped, and never as a time.
 */
export function exactTime(value: string): string {
  return core.utcInstantMs(value) === null ? shown(value) : `<time datetime="${shown(value)}">${shown(value)}</time>`;
}

/**
 * A time as a plain day and UTC clock time, such as "27 Dec, 08:00 UTC", in a machine-readable `<time>`. The year is shown
 * when it is not the year of the page's clock (UI-1d G8). Text that is not a valid instant is shown as it is, escaped.
 */
export function friendlyTime(value: string, asOf: string): string {
  const ms = core.utcInstantMs(value);
  if (ms === null) return shown(value);
  const d = new Date(ms);
  const now = Date.parse(asOf);
  const year = Number.isNaN(now) || new Date(now).getUTCFullYear() === d.getUTCFullYear() ? '' : ` ${d.getUTCFullYear()}`;
  const clock = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  // The exact UTC instant is also the hover title, so the friendly words never hide the instant (UI-1d G8, L7).
  return `<time datetime="${shown(value)}" title="${shown(value)}">${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year}, ${clock} UTC</time>`;
}

/** The payload, written out in full, or the refusal to decide it here. */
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
  if (p.body !== undefined) rows.push(preBlock('exact', p.body, true));
  if (p.summary !== undefined) rows.push(preBlock('exact', p.summary, true));
  for (const [k, v] of Object.entries(p.details ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const kind = typeof v === 'string' ? 'text' : typeof v === 'number' ? 'number' : 'yes/no';
    rows.push(`<p><span class="exact">${shown(k)}</span> (${kind}): <span class="exact">${shown(String(v))}</span></p>`);
  }
  rows.push(`<p class="fp">fingerprint: ${shown(card.payloadHash)}</p>`);
  return { exact: true, html: rows.join('') };
}

/**
 * The three decisions, as switched-off previews, with the terminal command that makes each one today (UI-1d D8, G7). The
 * words say the controls are not switched on; the commands are plain selectable text; nothing here can be pressed.
 */
function decisionPreview(id: string): string {
  const base = `projectos inbox decide --id ${id}`;
  return [
    '<div class="preview-group">',
    '<h4>Decide it in a terminal</h4>',
    '<p class="preview-note">Preview. Not switched on yet. Copy one of these lines into PowerShell or Windows Terminal.</p>',
    '<div class="do" aria-hidden="true"><span>Approve</span><span>Not approve</span><span>Feedback</span></div>',
    preBlock('cmd', `${base} --action approve`),
    preBlock('cmd', `${base} --action not-approve`),
    preBlock('cmd', `${base} --action feedback --feedback "<write your feedback here>"`),
    '</div>',
  ].join('');
}

/** The kind tag for a stored category: a closed mapping, with a neutral fallback. Never a class built from stored text (UI-1d G6). */
const KIND_CLASS: Readonly<Record<core.CardCategory, string>> = { money: 'tag-money', client: 'tag-client', internal: 'tag-internal' };

function kindTagOf(category: unknown): { readonly cls: string; readonly label: string } {
  if (typeof category === 'string' && Object.prototype.hasOwnProperty.call(KIND_CLASS, category)) {
    const known = category as core.CardCategory;
    return { cls: KIND_CLASS[known], label: core.categoryLabel(known) };
  }
  return { cls: 'tag-other', label: 'Other decision' };
}

function cardBlock(card: core.DecisionCard, asOf: string, phone: boolean): string {
  const waited = waitingText(card.createdAt, asOf);
  const waiting = waited === 'not recorded' ? 'Waiting time: not recorded' : `Waiting ${shown(waited)}, since ${friendlyTime(card.createdAt, asOf)}`;
  const status = cardStatusOf(card, asOf);
  const payload = payloadBlock(card);
  const refs = card.sourceRef.evidenceRefs;
  const evidence = refs.length === 0 ? '' : `<p class="ev">Evidence recorded, not opened or verified: ${refs.map((r) => `<code>${shown(r)}</code>`).join(' ')}</p>`;
  // No decision preview for a card whose exact thing cannot be shown in full (UI-1 item B9), and none for a card whose id is not valid.
  // The phone copy names the card and sends the reader to the computer; it never shows a terminal command.
  const commands = !payload.exact
    ? ''
    : CARD_ID.test(card.id)
      ? phone
        ? `<p class="muted">Decide at your computer: card ${shown(card.id)}</p>`
        : decisionPreview(card.id)
      : '<p class="muted">Command not shown: the card id is not in the expected form.</p>';
  const kind = kindTagOf(card.category);
  return [
    '<article class="card">',
    `<div class="tags"><span class="tag ${kind.cls}">${shown(kind.label)}</span><span class="tag tag-project">${shown(card.project)}</span></div>`,
    `<h3>${shown(card.what)}</h3>`,
    card.reversible ? '' : `<p class="cannot">${shown(core.IRREVERSIBLE_BANNER)}</p>`,
    '<dl class="facts">',
    `<dt>Why</dt><dd>${shown(card.why)}</dd>`,
    `<dt>Cost</dt><dd><strong>${shown(core.formatPounds(card.cost.amountPence))}</strong></dd>`,
    `<dt>Risk</dt><dd>${shown(card.risk)}</dd>`,
    `<dt>Can be undone</dt><dd>${card.reversible ? 'yes' : 'no'}</dd>`,
    '</dl>',
    `<p>${waiting}</p>`,
    `<p>${shown(expiryText(card, asOf))}</p>`,
    `<p class="muted">Status: ${shown(status.label)}</p>`,
    evidence,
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
    '<article class="card">',
    `<h3>${shown(p.projectId)}</h3>`,
    `<p class="label">${shown(PROJECT_LABEL[p.status])}${p.rawStatus === null ? '' : ` (the project's status file says: ${shown(p.rawStatus)})`}</p>`,
    `<p>${p.since === null ? 'Status file last updated: not recorded' : `Status file last updated: ${exactTime(p.since)}`}</p>`,
    p.blockers.length === 0 ? '' : `<p>Blocked by:</p><ul>${p.blockers.map((b) => `<li>${shown(b)}</li>`).join('')}</ul>`,
    p.waitingTotal === 0 ? '' : `<p>Waiting for your approval:</p><ul>${approvalItems(p.waiting, asOf)}</ul>${more(p.waiting.length, p.waitingTotal)}`,
    p.pendingOtherTotal === 0 ? '' : `<p>Pending, not required from you:</p><ul>${approvalItems(p.pendingOther, asOf)}</ul>${more(p.pendingOther.length, p.pendingOtherTotal)}`,
    p.problems.length === 0 ? '' : `<p class="warn">Could not be read: ${p.problems.map((x) => shown(x)).join('; ')}.</p>`,
    p.note === '' ? '' : `<p class="muted">${shown(p.note)}</p>`,
    '</article>',
  ].join('');
}

/**
 * "Approved, no outcome recorded" (UI-5a): approved cards that have not expired. The heading states the record, not what happened. Absent when there are none. A backup copy
 * shows its carry-out command on the ordinary page only; the phone copy says it is carried out at the computer.
 */
/** The approved cards that have not expired, soonest first. An unreadable clock makes every card expired, so none is listed. */
const liveApprovedOf = (cards: readonly core.DecisionCard[], asOf: string): core.DecisionCard[] =>
  cards.filter((c) => c.state === 'approved' && !core.isExpired(c, asOf)).sort(bySoonestExpiry);

function approvedBlock(live: readonly core.DecisionCard[], asOf: string, phone: boolean): string {
  if (live.length === 0) return '';
  const items = live.map((c) => {
    let command = '';
    if (c.kind === BACKUP_KIND) {
      command = phone
        ? CARD_ID.test(c.id)
          ? `<p class="muted">Carry out at your computer: card ${shown(c.id)}</p>`
          : '<p class="muted">Carry out at your computer.</p>'
        : CARD_ID.test(c.id)
          ? preBlock('cmd', `projectos inbox carry-out --id ${c.id}`)
          : '<p class="muted">Command not shown: the card id is not in the expected form.</p>';
    }
    return `<article class="card"><h3>${shown(c.what)}</h3><p class="muted">Project: ${shown(c.project)}</p><p>${shown(expiryText(c, asOf))}</p>${command}</article>`;
  });
  return `<section id="approved"><h2>Approved, no outcome recorded</h2><p class="muted">Only unexpired approvals with no recorded outcome are shown. The work may already have been carried out.</p><div class="cards">${items.join('')}</div></section>`;
}

/** What the newest backup-copy card says of itself, in words that never claim a backup is current (UI-5a). */
function backupStateText(c: core.DecisionCard, asOf: string): string {
  switch (cardStatusOf(c, asOf).key) {
    case 'done':
      return 'done. No carry-out time is recorded on the card';
    case 'approved':
      return 'approved; no outcome recorded on the card';
    // A lapsed approval. Never "done", never "carried out", never "not carried out": the state cannot show which.
    case 'approved-expired':
      return LAPSED_APPROVAL;
    case 'expired':
      return c.decision?.action === 'approve' ? LAPSED_APPROVAL : 'expired with no approval';
    case 'failed':
      return 'failed';
    case 'waiting':
      return 'waiting for your decision';
    case 'rejected':
      return 'not approved';
    case 'returned':
      return 'sent back with feedback';
    case 'void':
      return 'withdrawn';
    default:
      return 'state not recognised';
  }
}

/** The sentence under the backup line when a backup-copy card was read (UI-5a). */
const BACKUP_CARD_NOTE = "This is the card's recorded state only. It does not show whether a copy was made, and it is not a check of the backup itself.";
/** UI-5d: the same place when there is no backup-copy card among the checkout's cards. It names no card. */
const NO_BACKUP_CARD_NOTE = 'There is no safety-copy card to read. This does not show whether a copy was made, and it is not a check of the backup itself.';

/**
 * The one backup line, for the newest backup-copy card by its parsed instant (an unreadable time sorts oldest; equal instants
 * are decided by id). `cards` are the checkout's own cards. Cards only: it is not a check of the backup itself (UI-5a).
 */
function backupLineOf(cards: readonly core.DecisionCard[], inboxOk: boolean, asOf: string): string {
  if (!inboxOk) return '<p class="muted">Safety copy: not read, because the inbox is unavailable.</p>';
  const instant = (c: core.DecisionCard): number => core.utcInstantMs(c.createdAt) ?? Number.NEGATIVE_INFINITY;
  const newest = cards
    .filter((c) => c.kind === BACKUP_KIND)
    .reduce<core.DecisionCard | null>((best, c) => {
      if (best === null) return c;
      const [x, y] = [instant(c), instant(best)];
      return x > y || (x === y && c.id > best.id) ? c : best;
    }, null);
  // With no readable clock no expiry can be judged, so no state is stated (the page's usual unreadable-time wording).
  const said = Number.isNaN(Date.parse(asOf)) ? 'the time could not be read' : newest === null ? 'none recorded' : backupStateText(newest, asOf);
  // UI-5d: with no backup-copy card there is no card state to speak of, so the second sentence does not name one.
  const note = newest === null ? NO_BACKUP_CARD_NOTE : BACKUP_CARD_NOTE;
  return `<p>Safety copy, last recorded: ${shown(said)}.</p><p class="muted">${note}</p>`;
}

/**
 * The current run row (UI-1c). Every line is a fixed phrase or a checked value; the provenance line is always shown. A run
 * that is absent or unreadable says so in plain words and never shows a status.
 */
function runBlock(run: RunOutcome): string {
  // The provenance line is on every outcome, absent and unavailable included (UI-1c C7, UI-1 item R3).
  const provenance = `<p class="muted">${shown(RUN_PROVENANCE)}</p>`;
  // No record, or a record that could not be read: no "last recorded checkpoint" wording, since there is no checkpoint to show.
  const noRecordProvenance = `<p class="muted">${shown(RUN_PROVENANCE_NO_RECORD)}</p>`;
  if (run.kind === 'absent') {
    return `<article class="card"><h3>Current run</h3><p>Not recorded: this checkout has no work record.</p>${noRecordProvenance}</article>`;
  }
  if (run.kind === 'unavailable') {
    return `<article class="card"><h3>Current run</h3><p class="warn">Not recorded: the work record could not be read. ${shown(run.reason)}.</p>${noRecordProvenance}</article>`;
  }
  const r = run.run;
  return [
    '<article class="card">',
    '<h3>Current run</h3>',
    `<p class="label">${shown(r.label)}</p>`,
    `<p>Phase: ${shown(r.phase)}</p>`,
    r.attempt === null ? '' : `<p>Attempt: ${shown(String(r.attempt))}</p>`,
    `<p>${r.checkpoint === null ? 'Last checkpoint: not recorded' : `Last checkpoint: ${exactTime(r.checkpoint)}`}</p>`,
    r.stop === null ? '' : `<p>Last recorded stop: ${shown(r.stop)}</p>`,
    r.ownerNeeded ? `<p>${shown(OWNER_NEEDED)}</p>` : '',
    provenance,
    '</article>',
  ].join('');
}

/** The greeting for an hour of the server's clock. No name: nothing the page reads holds one (UI-1d G4). */
export function greetingOf(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export interface AttentionInput {
  readonly stop: StopState;
  /** The decisions the page could read and counted, or null when the inbox could not be read. */
  readonly decisions: number | null;
  /** Project approvals waiting for the owner. */
  readonly approvals: number;
  readonly runKey: RunKey | null;
  /** True when the run record says the owner is needed, whatever its state (UI-1d G4). */
  readonly ownerNeeded: boolean;
  /** True when a source could not be read in full. */
  readonly incomplete: boolean;
}

/**
 * The status pill, from the facts the page has (UI-1d G4). Red over everything for a stop that is engaged or unknown; amber
 * when anything waits for the owner, a run is recorded as blocked or waiting or says the owner is needed, or a source was
 * not read in full; otherwise green, and the words are exactly "Emergency stop is off". The page never says that everything
 * is normal.
 */
export function statusPillOf(i: AttentionInput): { readonly tone: 'red' | 'amber' | 'green'; readonly text: string } {
  if (i.stop === 'engaged') return { tone: 'red', text: 'Emergency stop is engaged' };
  if (i.stop === 'unknown') return { tone: 'red', text: 'Emergency stop state unknown' };
  if (i.decisions !== null && i.decisions > 0) return { tone: 'amber', text: `${plural(i.decisions, 'decision')} waiting for you` };
  if (i.approvals > 0) return { tone: 'amber', text: `${plural(i.approvals, 'approval')} waiting for you` };
  if (i.runKey === 'blocked') return { tone: 'amber', text: 'Run blocked (last recorded)' };
  if (i.runKey === 'waiting') return { tone: 'amber', text: 'Run waiting (last recorded)' };
  if (i.ownerNeeded) return { tone: 'amber', text: 'Owner needed for the run (last recorded)' };
  if (i.incomplete || i.decisions === null) return { tone: 'amber', text: 'Not everything could be read' };
  return { tone: 'green', text: 'Emergency stop is off' };
}

/** The note snapshot.ts gives when it reads that a folder does not exist (its exact wording). */
const NOT_ON_THIS_COMPUTER = 'the folder is not on this computer';

/**
 * What the page may say of a registered folder (UI-1d G5, L3): absent ("not found"), read (its git head was read), or not
 * read (refused, a link, not its own checkout, or git did not answer). A folder that is not read is never counted as present.
 */
export type FolderJudgement = 'absent' | 'read' | 'not-read';

export function folderJudgementOf(p: OwnProject): FolderJudgement {
  if (!p.rootPresent) return p.headNote === NOT_ON_THIS_COMPUTER ? 'absent' : 'not-read';
  return p.head === null ? 'not-read' : 'read';
}

/**
 * The notes snapshot.ts gives a project whose state or configuration could not be read, and which carry no problem entry
 * (its exact wording; a test reads snapshot.ts to keep these in step). A budget that ran out is the other kind.
 */
const PROJECT_READ_FAILURE_NOTES: readonly string[] = [
  'not recorded: the project configuration could not be read',
  'not recorded: the declared current-state path is not a path inside the project',
  'not recorded: the declared current-state file names another project',
  'not recorded: the project state could not be read',
];
const PAGE_RAN_OUT_NOTE = 'not recorded: the page ran out of ';

export function projectNoteIsReadFailure(note: string): boolean {
  return PROJECT_READ_FAILURE_NOTES.includes(note) || note.startsWith(PAGE_RAN_OUT_NOTE);
}

function projectsTile(view: PageView): string {
  const own = view.ownProjects;
  if (!own.ok) return '<div class="tile"><strong class="word">Unavailable</strong><span>projects on this computer: the list could not be read</span></div>';
  const list = own.projects;
  const judged = list.map(folderJudgementOf);
  const present = judged.filter((j) => j === 'read').length;
  const notFound = judged.filter((j) => j === 'absent').length;
  const notRead = judged.filter((j) => j === 'not-read').length;
  const notChecked = own.total - list.length;
  // "not found" only for folders judged absent; "not read" for folders the page refused to read (UI-1d G5).
  const parts = [`${notFound} not found at their registered folder`, `${notRead} not read`];
  if (notChecked > 0) parts.push(`${notChecked} not checked (the list is truncated)`);
  return `<div class="tile"><strong>${present}</strong><span>project${present === 1 ? '' : 's'} on this computer, ${parts.join(', ')}</span></div>`;
}

function runTile(run: RunOutcome): string {
  if (run.kind === 'absent') return '<div class="tile"><strong class="word">Not recorded</strong><span>current run</span></div>';
  if (run.kind === 'unavailable') return '<div class="tile"><strong class="word">Not read</strong><span>current run: the work record could not be read</span></div>';
  return `<div class="tile"><strong class="word">${shown(run.run.label)}</strong><span>current run</span></div>`;
}


/**
 * "Your notes" (UI-2a N8): the newest notes, each shown exactly. A note is never under "Needs your decision" and is never
 * counted in the headline, the badge or the minutes. When the store cannot be read in full, the one line is all that shows.
 */
function noteItem(n: NoteRecord): string {
  return `<article class="card"><p class="fp">${exactTime(n.at)}, ${shown(n.ref)}</p>${preBlock('exact', n.words, true)}</article>`;
}

function notesBlock(notes: NotesOutcome): string {
  const head = '<section id="notes"><h2>Your notes</h2>';
  if (!notes.ok) return `${head}<p class="warn">${shown(notes.reason)}</p></section>`;
  if (notes.total === 0) return `${head}<p class="muted">No notes yet.</p></section>`;
  // The recorded line is said only beside a listed note (UI-2a M9): never on an empty or unreadable store.
  const more = notes.total > notes.newest.length ? `<p class="muted">Showing ${notes.newest.length} of ${notes.total} notes, newest first.</p>` : '';
  return `${head}<p class="muted">${shown(NOTE_RECORDED_LINE)}</p><div class="cards">${notes.newest.map(noteItem).join('')}</div>${more}</section>`;
}

/**
 * The note box (UI-2a N4, M2). On the owner desk it is the real form, and the only thing on the page that writes. On any other
 * checkout it is the switched-off preview: a box with the words, no form, no field, nothing to post.
 */
function noteBoxOf(view: PageView): string {
  // UI-4: a read-only instance shows no note form. Its refusal of every note POST is in the server, not here.
  if (view.readOnlyName !== undefined) {
    return '<div class="notebox preview"><p class="muted">This page is read-only on your phone. To add a note, use the ordinary page on your computer.</p></div>';
  }
  if (view.checkout.ok && view.checkout.project === DESK_PROJECT) {
    return [
      '<form class="notebox" method="post" action="/note/review">',
      '<label for="words">Tell the team what you want, in your own words</label>',
      '<textarea id="words" name="words" rows="4" required></textarea>',
      '<div class="do"><button type="submit" class="btn">Send</button><span class="ghost" aria-hidden="true">Talk</span></div>',
      '</form>',
      '<p class="note">Sending records the note here. Nothing is started from it: it is not sent to anyone and no work begins. Recipients are not chosen yet.</p>',
    ].join('');
  }
  return '<div class="notebox preview"><p class="muted">Notes are kept on the owner desk only. This checkout is not the owner desk, so no note can be sent from here.</p><div class="do"><span class="ghost" aria-hidden="true">Send</span><span class="ghost" aria-hidden="true">Talk</span></div></div>';
}

/** The plain shell for the pages that are not the inbox: the same look, the same headers, no script. */
function shellOf(title: string, body: string, refused: number): string {
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="referrer" content="same-origin">',
    '<meta name="color-scheme" content="light dark">',
    `<title>${shown(title)}</title>`,
    `<style>${PAGE_CSS}</style>`,
    '</head>',
    '<body>',
    '<main class="main" style="margin:0 auto;max-width:720px">',
    body,
    `<p class="refusedline">${shown(refusedLine(refused))}</p>`,
    '</main>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

/** The review page: the words exactly, and the one button that sends them. The token is the only thing the send carries. */
export function renderReview(words: string, token: string, refused: number): string {
  const body = [
    '<h1>Check your note</h1>',
    '<p>Nothing has been recorded yet. These are your words, exactly as they will be kept:</p>',
    preBlock('exact', words, true),
    '<div class="do">',
    `<form method="post" action="/note/send"><input type="hidden" name="token" value="${shown(token)}"><button type="submit" class="btn">Send this</button></form>`,
    '<a class="linkbtn" href="/">Go back</a>',
    '</div>',
  ].join('');
  return shellOf('ProjectOS: check your note', body, refused);
}

/** A plain outcome page: one fixed sentence, the reason when there is one, and a way back. */
export function renderNoteOutcome(outcome: Outcome, refused: number): string {
  const reason = outcome.reason === undefined ? '' : ` ${shown(outcome.reason)}.`;
  const body = [
    `<h1>${shown(OUTCOME_TEXT[outcome.kind])}</h1>`,
    reason === '' ? '' : `<p>${reason.trim()}</p>`,
    '<p><a class="linkbtn" href="/">Go back</a></p>',
  ].join('');
  return shellOf('ProjectOS: note', body, refused);
}

/** The footer's first sentence. The ordinary page keeps its wording; a read-only instance says what is true for it (UI-4). */
function footerSentenceOf(view: PageView): string {
  if (view.readOnlyName === undefined) return 'Only this computer can open this page.';
  const base = `Served on this computer only. This copy is read-only and also answers to the name ${shown(view.readOnlyName)}.`;
  // UI-5b: one sentence, only when owner sign-in by identity is on. It names no login.
  if (view.ownerSignIn !== true) return base;
  return `${base} Devices signed in to Tailscale as the owner open it without a password; the printed password also works.`;
}

/** The whole page. `view.asOf` is the only clock. */
export function renderPage(view: PageView): string {
  const asOf = view.asOf;
  // The phone copy is the read-only instance (UI-4): it has no terminal commands, refreshes itself, and reads the time first.
  const phone = view.readOnlyName !== undefined;
  const stop = stopStateOf(view.stop);
  const banners: string[] = [stopBanner(view.stop)];
  if (!view.integrity.ok) {
    banners.push(`<div class="banner stop" role="alert"><p><strong>The inbox is unavailable.</strong></p><p>Reason: ${shown(view.integrity.reason)}.</p><p>No decisions are shown, because the inbox cannot be trusted right now.</p></div>`);
  }
  if (!view.checkout.ok) {
    banners.push(`<div class="banner warn"><p>This checkout is not set up for the inbox: ${shown(view.checkout.reason)}.</p></div>`);
  }

  // The decisions: one count, taken before the display cap (UI-1d G2). Absent when the inbox cannot be read in full.
  let batch: core.InboxBatch | null = null;
  if (view.checkout.ok && view.integrity.ok) {
    const waiting = view.cards.filter((c) => c.state === 'waiting' && core.isDecidable(c, asOf));
    batch = core.assembleBatch(waiting, view.checkout.tenant, asOf);
  }
  const cap = DEFAULT_LIMITS.cardsShown;
  // The approved and backup sections read the same gate and tenant as the decisions batch (UI-5a).
  const checkoutTenant = view.checkout.ok ? view.checkout.tenant : null;
  const ownCards = checkoutTenant !== null && view.integrity.ok ? view.cards.filter((c) => c.tenantId === checkoutTenant) : [];
  const liveApproved = liveApprovedOf(ownCards, asOf);
  const approvals = view.projects.reduce((n, p) => n + p.waitingTotal, 0);
  const runKey: RunKey | null = view.run.kind === 'recorded' ? view.run.run.key : null;
  // The owner is needed when the run record says so, in any state (UI-1d G4). Stated as "last recorded" wherever it is shown.
  const runNeedsOwner = view.run.kind === 'recorded' && view.run.run.ownerNeeded;
  // Anything not read in full makes the pill amber, never green (UI-1d G4, G5): the run, a refused or unread folder, a
  // truncated list, and a project whose state or configuration could not be read.
  const ownNotRead = view.ownProjects.ok && view.ownProjects.projects.some((p) => folderJudgementOf(p) === 'not-read');
  const truncated = view.ownProjects.ok && view.ownProjects.total > view.ownProjects.projects.length;
  const incomplete =
    !view.checkout.ok ||
    !view.integrity.ok ||
    !view.ownProjects.ok ||
    truncated ||
    ownNotRead ||
    view.run.kind === 'unavailable' ||
    // Notes that could not be read in full (or not given at all) are not read: never green, never "Nothing needs you." (UI-2a).
    view.notes?.ok !== true ||
    // A project the owner asked for (--status) that could not be read is never green (UI-2a M11).
    view.projects.some((p) => p.problems.length > 0 || projectNoteIsReadFailure(p.note) || (p.requested === true && p.status === 'unknown')) ||
    // The latest AI work is not read in full (a file unreadable, lines skipped or past the bound, a name ignored, a project left out).
    usageIncomplete(view.usage) ||
    // The Costs section: a ledger or a configuration not read in full, or a project left out (UI-6a).
    costsIncomplete(view.costs) ||
    // The Activity section: a source (decisions, run starts or notes) not read in full (UI-6b).
    activityIncomplete(view.activity) ||
    // The Workers section (UI-6c): the configuration not read, an entry unreadable, cards left out, or the usage not read in full.
    workersIncomplete(view.workers) ||
    // The Connectors section (UI-6d): the registry not read, or a connector left out or not shown (the section says which).
    connectorsIncomplete(view.connectors) ||
    // The Research Centre (UI-6d): the usage read not in full for the no-project folder, or a research count not read in full.
    researchIncomplete(view.research);
  const pill = statusPillOf({ stop, decisions: batch === null ? null : batch.cards.length, approvals, runKey, ownerNeeded: runNeedsOwner, incomplete });

  let hero: string;
  if (batch === null) {
    hero = '<h2>The inbox could not be read.</h2><p>No decision count is shown, because the count cannot be trusted right now.</p>';
  } else if (batch.cards.length === 0) {
    // "Nothing needs you." is said only when the status pill is green (UI-1d L1). The pill is green only when no approval waits,
    // the stop is off, no run is blocked or waiting, the run record is readable and does not say the owner is needed, and
    // every source was read in full (statusPillOf and the inputs above). Otherwise the headline states only the count.
    const calm = pill.tone === 'green';
    // With an approved card that has no outcome recorded, the calm headline says no decision is needed and names that card (UI-5a).
    const headline = calm
      ? liveApproved.length > 0
        ? `<h2>Nothing needs a decision.</h2><p>${shown(plural(liveApproved.length, 'approved card'))} with no outcome recorded on the card.</p>`
        : '<h2>Nothing needs you.</h2><p>The inbox was read in full and holds no waiting decisions.</p>'
      : '<h2>No decision cards are waiting.</h2><p>The inbox was read in full and holds no waiting decisions.</p>';
    const runLine = runNeedsOwner ? '<p>The work record says the owner is needed (last recorded). See Current run under Status.</p>' : '';
    hero = `${headline}${runLine}${approvals > 0 ? `<p>${shown(plural(approvals, 'project approval'))} waiting for you, listed under Status.</p>` : ''}`;
  } else {
    const n = batch.cards.length;
    const payments = batch.paymentCount > 0 ? `${plural(batch.paymentCount, 'payment')} totalling ${shown(core.formatPounds(batch.moneyTotalPence))}. ` : '';
    // The count of waiting decisions that expire within 24 hours (UI-5a): a line only when there is one. Inclusive at 24 hours.
    const nowMs = Date.parse(asOf);
    const expiringSoon = batch.cards.filter((c) => expiryMs(c) - nowMs <= DAY_MS).length;
    const soonLine = expiringSoon > 0 ? `<p>${shown(plural(expiringSoon, 'decision'))} ${expiringSoon === 1 ? 'expires' : 'expire'} within 24 hours.</p>` : '';
    hero = `<h2>${plural(n, 'decision')}. About ${plural(core.minutesForCards(n), 'minute')}.</h2><p>${payments}These cards wait for your decision. This page cannot decide them.</p>${soonLine}${approvals > 0 ? `<p>${shown(plural(approvals, 'project approval'))} also waiting for you, listed under Status.</p>` : ''}`;
  }

  let decisions: string;
  if (batch === null) {
    decisions = '<p class="muted">Decisions cannot be shown while the inbox is unavailable.</p>';
  } else if (batch.cards.length === 0) {
    decisions = '<p class="muted">No decision cards are waiting.</p>';
  } else {
    // The core batch order, unchanged (UI-5a): the count shown is the one count taken before the display cap.
    const listed = batch.cards.slice(0, cap);
    const more = batch.cards.length > listed.length ? `<p class="muted">Showing ${listed.length} of ${batch.cards.length} decisions.</p>` : '';
    decisions = `<div class="cards">${listed.map((c) => cardBlock(c, asOf, phone)).join('')}</div>${more}`;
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
        (p) => {
          // The folder line and the tile use the same judgement (UI-1d L3): absent is "Not found", a refused or unread folder
          // is "Not read" with the recorded reason.
          const judgement = folderJudgementOf(p);
          const folder =
            judgement === 'absent' ? 'Not found on this computer.' : judgement === 'read' ? 'Present on this computer.' : `Not read: ${shown(p.headNote)}.`;
          const git = p.head === null ? 'not read' : `${shown(p.head)} (${shown(p.headNote)})`;
          // The status line is true per card: shown above when the Status section holds this project, and otherwise the rule for
          // which projects the Status section holds (the started-in project, plus any named with --status).
          const statusLine = view.projects.some((s) => s.projectId === p.projectId)
            ? 'Status: shown above, in the Status section.'
            : view.checkout.ok
              ? 'Status: not recorded here. Status is shown above for the project this page was started in, and for any project named when it was started.'
              : 'Status: not recorded here. This page could not tell which project it was started in, so no project status is shown above.';
          return `<article class="card"><h3>${shown(p.projectId)}</h3><p>Area: ${shown(p.domain)}</p><p>Folder: ${shown(p.governedRoot)}. ${folder}</p><p>Git: ${git}</p><p class="muted">${statusLine}</p></article>`;
        },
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
          const decided = c.decision === null ? '' : ` Decided ${exactTime(c.decision.at)} by ${shown(c.decision.by)}.`;
          return `<li><strong>${shown(s.label)}</strong> ${shown(core.categoryLabel(c.category))}: ${shown(c.what)}.${decided}</li>`;
        })
        .join('')
    : '';
  const historyBlock = !view.integrity.ok
    ? '<p class="muted">History cannot be shown while the inbox is unavailable.</p>'
    : history === ''
      ? '<p class="muted">No decisions or cards are recorded yet.</p>'
      : `<ul>${history}</ul>`;

  const hour = view.hour ?? new Date(asOf).getUTCHours();
  const badge =
    batch === null
      ? '<span class="soon">Unavailable</span>'
      : batch.cards.length > 0
        ? `<span class="badge">${batch.cards.length}</span>`
        : '';
  // Costs (UI-6a), Activity (UI-6b), Workers (UI-6c), Connectors and Research Centre (UI-6d) are live in-page links. The others are not wired yet.
  const notWired = (label: string): string => `<li><span class="lbl">${label}</span><span class="soon">Not wired yet</span></li>`;
  const sideItems = [
    '<li class="live"><a href="#workers">Workers</a></li>',
    ...['Money'].map(notWired),
    '<li class="live"><a href="#costs">Costs</a></li>',
    ...['Chat', 'Decode this'].map(notWired),
    '<li class="live"><a href="#research">Research Centre</a></li>',
    ...['Files'].map(notWired),
    '<li class="live"><a href="#connectors">Connectors</a></li>',
    '<li class="live"><a href="#activity">Activity</a></li>',
  ].join('');
  const bottomItems = ['<a href="#workers">Workers</a>', ...['Money', 'Chat'].map((label) => `<span>${label}<small>Not wired yet</small></span>`)].join('');

  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="referrer" content="same-origin">',
    '<meta name="color-scheme" content="light dark">',
    // The phone copy reloads itself every 60 seconds (a meta refresh, not a script; the page CSP does not govern it).
    ...(phone ? ['<meta http-equiv="refresh" content="60">'] : []),
    '<meta name="apple-mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-title" content="ProjectOS">',
    '<title>ProjectOS decision inbox</title>',
    `<style>${PAGE_CSS}</style>`,
    '</head>',
    '<body>',
    '<div class="shell">',
    '<aside class="side">',
    '<div class="brand">ProjectOS</div>',
    '<ul class="nav">',
    `<li class="on"><a href="#decisions">Inbox</a>${badge}</li>`,
    '<li class="live"><a href="#projects">Projects</a></li>',
    sideItems,
    '</ul>',
    '<p class="rule">Money, client messages and anything that can\'t be undone always wait for you.</p>',
    '</aside>',
    '<main class="main">',
    phone ? `<p class="muted read-line">Page read at ${exactTime(asOf)}.</p>` : '',
    `<header class="appbar"><h1>${greetingOf(hour)}</h1><span class="pill ${pill.tone}"><i></i>${shown(pill.text)}</span>`,
    // UI-5d (PR124-05): the phone copy cannot run a terminal command, so it names the computer and shows no command.
    phone
      ? '<div class="stop-preview"><span class="ghost" aria-hidden="true">Stop all</span><p>Preview. Not switched on yet. Stop everything at your computer.</p></div>'
      : '<div class="stop-preview"><span class="ghost" aria-hidden="true">Stop all</span><p>Preview. Not switched on yet. In a terminal: <code>projectos stop engage</code></p></div>',
    '</header>',
    `<p class="muted read-line">${view.readOnlyName === undefined ? 'Read-only, except the note box.' : 'Read-only. Notes cannot be sent from this copy.'} <a href="/">Refresh</a></p>`,
    // PK-1: one plain link, no script. Only on the phone copy, and only when the check routes are served.
    ...(view.readOnlyName !== undefined && view.phoneKeyCheck === true ? ['<p class="muted read-line"><a href="/phone/check">Check my phone key</a></p>'] : []),
    view.notice && view.notes?.ok === true && view.notes.newest.length > 0 ? `<p class="banner ok" role="status">${shown(view.notice)}</p>` : '',
    banners.join(''),
    `<section class="hero" aria-label="Summary">${hero}</section>`,
    `<div class="tiles">${projectsTile(view)}${runTile(view.run)}${costsTile(view.costs)}${usageTile(view.usage)}</div>`,
    '<section class="chat" aria-label="Note to the team">',
    '<div class="who"><span class="chip">Builder</span><span class="chip">Reviewer</span><span class="chip">Coordinator</span><span class="chip">Monitor</span><span class="chip">Researcher</span></div>',
    noteBoxOf(view),
    '</section>',
    '<section id="decisions"><h2>Needs your decision</h2>',
    decisions,
    '</section>',
    approvedBlock(liveApproved, asOf, phone),
    notesBlock(view.notes ?? { ok: false, reason: NOTES_UNREADABLE }),
    '<section id="status"><h2>Status</h2>',
    projects,
    backupLineOf(ownCards, view.checkout.ok && view.integrity.ok, asOf),
    runBlock(view.run),
    '</section>',
    costsBlock(view.costs),
    activityBlock(view.activity),
    workersBlock(view.workers),
    connectorsBlock(view.connectors),
    researchBlock(view.research),
    '<section id="projects"><h2>My projects</h2>',
    own,
    '</section>',
    '<section id="history"><h2>Recent decisions</h2>',
    historyBlock,
    '</section>',
    `<footer class="foot"><p class="muted">${phone ? '' : `Page read at ${exactTime(asOf)}. `}${footerSentenceOf(view)}</p><p class="muted">${shown(refusedLine(view.refused ?? 0))}</p></footer>`,
    '</main>',
    '</div>',
    '<nav class="bottom" aria-label="Main">',
    '<a href="#decisions">Inbox</a>',
    '<a href="#projects">Projects</a>',
    bottomItems,
    '</nav>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
