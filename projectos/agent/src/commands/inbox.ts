/**
 * `projectos inbox` — the decision inbox in the terminal (docs/decision-inbox-design.md §10 Phase 2).
 *
 *   projectos inbox [list] [--history]                 today's batch, in the fixed order (read-only)
 *   projectos inbox show --id <card>                   one card in full, with its history (read-only)
 *   projectos inbox create --file <cards.json>         a producer adds one card or a list of cards
 *   projectos inbox decide --id <card> --action approve|not-approve|feedback [--feedback "<words>"]
 *                                                      the owner, at a terminal, decides one card
 *   projectos inbox expire                             record every card past its expiry as expired
 *   projectos inbox check --id <card> --payload <file> the execution check: is this exactly what was approved?
 *   projectos inbox record --id <card> --outcome done|failed --receipt "<what happened>"
 *   projectos inbox observe --evidence <record.json>   a failed check or an unreadable record raises a card
 *   projectos inbox observe --seat <claude-code|codex> --output <file>   a sign-in or usage-cap failure raises a card
 *
 * WHOSE INBOX. The tenant and project come from the installation's tenant registry for this checkout
 * (`checkoutIdentityOf`), the same as `memory`; no flag names them, and a card that names another tenant
 * is refused (D4).
 *
 * ONLY THE OWNER DECIDES, AND ONLY AT A TERMINAL. `decide` asks for an interactive terminal first (standard
 * input and output both one; an agent has none), shows the card in full, and asks the person to retype a
 * code. The code is the start of a sha-256 over the action, the tenant, the project, the checkout, the
 * card id, the version shown and the payload fingerprint, so a code typed for anything else decides
 * nothing. Approving money or anything that cannot be undone asks a second time (design §3.3, §3.4):
 * money by retyping the amount. One card per decision: there is no bulk path at all.
 *
 * PRODUCERS. `create` takes a card a producer built. `observe` raises the internal cards of Phase 3 (failed
 * checks, missing check records, sign-in and usage-cap failures) from records that already exist; see inboxProducers.ts.
 *
 * WHAT IS NOT HERE. The Control Center screen (Phase 4) and the other executors (Phases 5–6) are later phases. `check` and `record` are the seams an executor calls; nothing in this command sends a
 * message or moves money. The one exception to "nothing outside `.projectops/inbox/`" is `carry-out`
 * (PROJECTOS-RBT-BACKUP-CHECK1A): for an approved backup-copy card, and no other kind, it writes git bundles
 * and a receipt into the backup folder the approved card names (see inboxExecutor.ts).
 *
 *   projectos inbox carry-out --id <card>              carry out one approved backup-copy card
 */
import { randomBytes } from 'node:crypto';
import { canonicalStringify, inbox as core, isProjectId, isTenantId, sha256Hex } from '@projectos/core';
import { checkoutIdentityOf } from '../context/contextCheckout.js';
import type { ContextCheckoutIdentity, ContextCheckoutProblem } from '../context/contextPorts.js';
import type { CommandContext, CommandResult } from '../context.js';
import { join } from '../context.js';
import { type Flags, str } from '../flags.js';
import {
  decideStoredCard,
  executionCheck,
  unreadablePayload,
  inexactNumberIn,
  MAX_JSON_DEPTH,
  nestingDepthOf,
  expireDueCards,
  loadAllCards,
  loadCardHistory,
  OWNER_DECIDER,
  payloadShowProblem,
  readAudit,
  recordStoredExecution,
  submitCard,
} from '../inboxStore.js';
import {
  OWNER_CONFIRMATION_STATEMENT,
  confirmationCodeOf,
  fencedStoredText,
  fencedWholeText,
  terminalAvailable,
  visibleText,
  type OwnerTerminal,
} from '../memory/ownerTerminalVerifier.js';
import { nodeTerminal } from './tenant.js';
import { observeEvidence, observeSeatOutput, type ObserveResult } from '../inboxProducers.js';
import { carryOutBackupCopy } from '../inboxExecutor.js';
import { BACKUP_LIMITS, fixedGitSystem, nodeBackupFiles, type BackupFiles, type BackupLimits } from '../rbt/backupScan.js';
import { PLATFORM_REFUSAL, SUPPORTED_PLATFORM } from './rbt.js';

type DecisionCard = core.DecisionCard;

export const INBOX_USAGE: readonly string[] = [
  'Usage:',
  '  projectos inbox [list] [--history]              today’s decisions, money first (read-only)',
  '  projectos inbox show --id <card>                one card in full, with its history (read-only)',
  '  projectos inbox create --file <cards.json>      add one card or a list of cards (a producer)',
  '  projectos inbox decide --id <card> --action approve|not-approve|feedback [--feedback "<words>"]',
  '                                                  decide one card: the owner, in a terminal',
  '  projectos inbox expire                          record cards past their expiry (nothing is done)',
  '  projectos inbox check --id <card> --payload <file>   is this exactly what was approved? (an executor)',
  '  projectos inbox record --id <card> --outcome done|failed --receipt "<what happened>"',
  '  projectos inbox observe --evidence <record.json>   raise cards for failed checks (pass is silence)',
  '  projectos inbox observe --seat <claude-code|codex> --output <file>   raise a card for a sign-in or usage-cap failure',
  '  projectos inbox carry-out --id <card>            carry out one approved backup-copy card (the only kind with an executor)',
];

/** The things this command reaches outside the process for. A test passes its own; production never passes any. */
export interface InboxCommandDeps {
  readonly identity: (ctx: CommandContext) => ContextCheckoutIdentity | ContextCheckoutProblem | null;
  readonly terminal: () => OwnerTerminal;
  /** A new card id, sortable by time. */
  readonly newId: (nowIso: string) => string;
  /** The file operations the backup-copy executor needs beyond the System. */
  readonly backupFiles: BackupFiles;
  /** The limits backup-check and carry-out share (PROJECTOS-RBT-BACKUP-CHECK1A). Production passes BACKUP_LIMITS. */
  readonly backupLimits: BackupLimits;
  /** The platform carry-out runs on (PROJECTOS-RBT-BACKUP-CHECK1A, F12). Production passes `process.platform`. */
  readonly platform: string;
}

export function newCardId(nowIso: string): string {
  const ms = Date.parse(nowIso);
  const time = (Number.isNaN(ms) ? 0 : ms).toString(36).padStart(10, '0');
  return `card_${time}${randomBytes(6).toString('hex')}`;
}

function nodeDeps(): InboxCommandDeps {
  return { identity: (ctx) => checkoutIdentityOf(ctx.sys, ctx.root), terminal: nodeTerminal, newId: newCardId, backupFiles: nodeBackupFiles, backupLimits: BACKUP_LIMITS, platform: process.platform };
}

/** No length limit: carry-out's output lines, paths included, are shown whole. */
const UNCUT = Number.MAX_SAFE_INTEGER;

const REFUSED_EXIT = 2;
const USAGE_EXIT = 1;
const OWNER = OWNER_DECIDER;

const refused = (reason: string, next?: string): CommandResult => ({
  code: REFUSED_EXIT,
  lines: [`REFUSED: ${visibleText(reason, 400)}`, ...(next === undefined ? [] : [`  next: ${next}`])],
});
const usage = (reason: string): CommandResult => ({ code: USAGE_EXIT, lines: [`REFUSED: ${reason}`, ...INBOX_USAGE] });
const withStatement = (r: CommandResult): CommandResult => ({ code: r.code, lines: [...r.lines, OWNER_CONFIRMATION_STATEMENT] });

type Who = { readonly tenant: string; readonly project: string };

function identityOf(ctx: CommandContext, deps: InboxCommandDeps): { ok: true; who: Who } | { ok: false; result: CommandResult } {
  let found: ContextCheckoutIdentity | ContextCheckoutProblem | null;
  try {
    found = deps.identity(ctx);
  } catch {
    found = null;
  }
  const { tenant, project } = (found ?? {}) as Partial<ContextCheckoutIdentity>;
  if (isTenantId(tenant) && isProjectId(project)) return { ok: true, who: { tenant, project } };
  const cause = found === null ? null : (found as ContextCheckoutProblem).cause;
  const why =
    cause === 'no-project-config'
      ? 'this directory names no project: it has no readable project configuration'
      : cause === 'registry-unreadable'
        ? 'the installation tenant registry could not be read'
        : cause === 'not-registered'
          ? 'the installation tenant registry does not name this checkout'
          : 'the installation could not say what this checkout is governed as';
  return { ok: false, result: refused(why, 'run `projectos tenant show`; the inbox only opens for a checkout the registry names') };
}

// ---------------------------------------------------------------------------
// Showing a card
// ---------------------------------------------------------------------------

function costLine(c: DecisionCard): string {
  return `Cost: ${core.formatPounds(c.cost.amountPence)}. Risk: ${c.risk}. Can be undone: ${c.reversible ? 'yes' : 'no'}.`;
}

/**
 * The exact thing being approved, in full, every field (design §2.1: never a summary of it). Null when any of
 * it could not be shown whole, and then nothing is asked (Codex review F4): an owner never confirms a
 * fingerprint over text they were not shown.
 */
function payloadLines(c: DecisionCard): readonly string[] | null {
  const p = c.exactPayload;
  if (payloadShowProblem(p) !== null) return null;
  const out: string[] = ['The exact thing you are deciding:'];
  out.push(`  kind: ${visibleText(p.type, 20)}`);
  if (p.channel !== undefined) out.push(`  channel: ${visibleText(p.channel, 60)}`);
  if (p.recipientDisplay !== undefined) out.push(`  to: ${visibleText(p.recipientDisplay, 120)}`);
  if (p.payeeDisplay !== undefined) out.push(`  paid to: ${visibleText(p.payeeDisplay, 120)}`);
  if (p.amountPence !== undefined) out.push(`  amount: ${core.formatPounds(p.amountPence)}`);
  if (p.body !== undefined) {
    const whole = fencedWholeText('the exact message', p.body, 4000);
    if (whole === null) return null;
    out.push(...whole);
  }
  if (p.summary !== undefined) {
    const whole = fencedWholeText('exactly what will happen', p.summary, 2000);
    if (whole === null) return null;
    out.push(...whole);
  }
  for (const [k, v] of Object.entries(p.details ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
    // THE TYPE IS SHOWN (Codex review round 6, F4): the text "1", the number 1 and yes/no are different
    // payloads with different fingerprints, so the owner is never shown two different things the same way.
    const kind = typeof v === 'string' ? 'text' : typeof v === 'number' ? 'number' : 'yes/no';
    out.push(`  ${visibleText(k, 40)} (${kind}): ${visibleText(String(v), 200)}`);
  }
  out.push(`  fingerprint: ${c.payloadHash}`);
  return out;
}

function cardLines(c: DecisionCard, nowIso: string, n?: number): readonly string[] {
  const label = core.categoryLabel(c.category);
  return [
    `${n === undefined ? '' : `${n}. `}${label}: ${visibleText(c.what, 240)}`,
    `   Why: ${visibleText(c.why, 240)}`,
    `   ${costLine(c)}`,
    ...(c.reversible ? [] : [`   ${core.IRREVERSIBLE_BANNER}`]),
    `   ${core.expiryLine(c, nowIso)}`,
    `   Card ${c.id}. Decide it: projectos inbox decide --id ${c.id} --action approve|not-approve|feedback`,
  ];
}

function listCommand(ctx: CommandContext, flags: Flags, who: Who): CommandResult {
  const all = loadAllCards(ctx.sys, ctx.root, who.tenant);
  if (!all.ok) return refused(all.error, 'the inbox store failed its own check; do not decide anything until it is looked at');
  const now = ctx.sys.now();
  if (flags['history'] === true) {
    const sorted = [...all.value].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));
    const lines = [`Decision inbox history for ${who.tenant} / ${who.project}: ${sorted.length} card${sorted.length === 1 ? '' : 's'}.`];
    for (const c of sorted) {
      const shown = c.state === 'waiting' && core.isExpired(c, now) ? 'expired (not yet recorded)' : c.state;
      lines.push(`  ${c.id}  ${shown.padEnd(9)}  ${core.categoryLabel(c.category)}: ${visibleText(c.what, 120)}`);
    }
    return { code: 0, lines };
  }
  const batch = core.assembleBatch(all.value, who.tenant, now);
  const lines = [`Decision inbox for ${who.tenant} / ${who.project}`, batch.header];
  batch.cards.forEach((c, i) => lines.push('', ...cardLines(c, now, i + 1)));
  if (batch.cards.some((c) => c.category === 'money')) lines.push('', 'Payments are decided one at a time. There is no way to approve them together.');
  return { code: 0, lines };
}

function showCommand(ctx: CommandContext, flags: Flags, who: Who): CommandResult {
  const id = str(flags, 'id');
  if (id === '') return usage('`inbox show` needs --id <card>');
  // EVERY READ CHECKS THE WHOLE STORE (Codex review round 5, F4): a damaged record of another card refuses here too.
  const whole = loadAllCards(ctx.sys, ctx.root, who.tenant);
  if (!whole.ok) return refused(whole.error);
  const audit = readAudit(ctx.sys, ctx.root, who.tenant);
  if (!audit.ok) return refused(audit.error);
  const h = loadCardHistory(ctx.sys, ctx.root, who.tenant, id, audit.value);
  if (!h.ok) return refused(h.error);
  const c = h.value.current;
  const now = ctx.sys.now();
  const lines = [...cardLines(c, now), '', ...(payloadLines(c) ?? ['The exact thing cannot be shown in full here, so it cannot be decided.']), '', `State: ${c.state} (version ${h.value.versions.length})`];
  if (c.decision !== null) {
    lines.push(`Decision: ${c.decision.action} by ${visibleText(c.decision.by, 60)} at ${c.decision.at}, for fingerprint ${c.decision.payloadHashApproved}`);
    if (c.decision.feedbackText !== null) lines.push(...fencedStoredText('feedback', c.decision.feedbackText, 2000));
  }
  lines.push('History:');
  for (const r of audit.value.filter((x) => x.cardId === c.id)) {
    lines.push(`  ${String(r.seq).padStart(6, '0')}  ${r.at}  ${r.event} by ${visibleText(r.by, 60)}${r.detail === null ? '' : `: ${visibleText(r.detail, 200)}`}`);
  }
  return { code: 0, lines };
}

// ---------------------------------------------------------------------------
// Producers: create
// ---------------------------------------------------------------------------

const CATEGORIES = ['money', 'client', 'internal'];
const RISKS = ['low', 'medium', 'high'];
const PAYLOAD_TYPES = ['message', 'payment', 'change', 'action'];
/** £100,000,000.00: far above any card, far below where whole numbers stop being exact. */
const MAX_PENCE = 10_000_000_000;
const INPUT_KEYS = ['tenantId', 'project', 'employee', 'category', 'kind', 'what', 'why', 'cost', 'risk', 'reversible', 'exactPayload', 'sourceRef', 'expiresAt', 'supersedes'];
const PAYLOAD_KEYS = ['type', 'channel', 'recipientDisplay', 'body', 'amountPence', 'payeeDisplay', 'summary', 'details'];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown, max = 4000): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;

/** One card as a producer sends it, checked for shape before the core checks its meaning. */
function parseInput(raw: unknown, i: number, who: Who, id: string, createdAt: string): { ok: true; input: core.CreateCardInput } | { ok: false; error: string } {
  const at = `card ${i + 1}`;
  if (!isObj(raw)) return { ok: false, error: `${at} is not an object` };
  const extra = Object.keys(raw).filter((k) => !INPUT_KEYS.includes(k));
  if (extra.length > 0) return { ok: false, error: `${at} has fields the inbox does not know: ${extra.join(', ')}` };
  if (raw['tenantId'] !== undefined && raw['tenantId'] !== who.tenant) return { ok: false, error: `${at} names another tenant; cards never cross tenants` };
  for (const k of ['project', 'employee', 'kind']) if (!isText(raw[k], 80)) return { ok: false, error: `${at} needs ${k}` };
  for (const k of ['what', 'why']) if (!isText(raw[k], 400)) return { ok: false, error: `${at} needs ${k}, one plain sentence` };
  // REAL STRINGS ONLY (Codex review round 3, F1): String(['money']) is 'money', so a list would pass a String() check.
  if (typeof raw['category'] !== 'string' || !CATEGORIES.includes(raw['category'])) return { ok: false, error: `${at}: category must be money, client or internal` };
  if (typeof raw['risk'] !== 'string' || !RISKS.includes(raw['risk'])) return { ok: false, error: `${at}: risk must be low, medium or high` };
  if (typeof raw['reversible'] !== 'boolean') return { ok: false, error: `${at}: reversible must be true or false` };
  const cost = raw['cost'];
  if (!isObj(cost) || !Number.isSafeInteger(cost['amountPence']) || (cost['amountPence'] as number) < 0 || (cost['amountPence'] as number) > MAX_PENCE || !isText(cost['display'], 40)) {
    return { ok: false, error: `${at}: cost needs amountPence (a whole number of pence) and display` };
  }
  const p = raw['exactPayload'];
  if (!isObj(p) || typeof p['type'] !== 'string' || !PAYLOAD_TYPES.includes(p['type'])) return { ok: false, error: `${at}: exactPayload needs a type of message, payment, change or action` };
  const pExtra = Object.keys(p).filter((k) => !PAYLOAD_KEYS.includes(k));
  if (pExtra.length > 0) return { ok: false, error: `${at}: exactPayload has fields the inbox does not know: ${pExtra.join(', ')}` };
  for (const k of ['channel', 'recipientDisplay', 'body', 'payeeDisplay', 'summary']) {
    if (p[k] !== undefined && typeof p[k] !== 'string') return { ok: false, error: `${at}: exactPayload.${k} must be text` };
  }
  if (p['amountPence'] !== undefined && (!Number.isSafeInteger(p['amountPence']) || (p['amountPence'] as number) < 0 || (p['amountPence'] as number) > MAX_PENCE)) {
    return { ok: false, error: `${at}: exactPayload.amountPence must be a whole number of pence, at most ${MAX_PENCE}` };
  }
  if (p['details'] !== undefined && isObj(p['details']) && Object.values(p['details']).some((v) => typeof v === 'number' && !Number.isSafeInteger(v))) {
    return { ok: false, error: `${at}: exactPayload.details numbers must be exact whole numbers (at most ${Number.MAX_SAFE_INTEGER}); write a decimal as text` };
  }
  if (p['details'] !== undefined && (!isObj(p['details']) || Object.values(p['details']).some((v) => !['string', 'number', 'boolean'].includes(typeof v)))) {
    return { ok: false, error: `${at}: exactPayload.details holds only text, numbers and true/false` };
  }
  const src = raw['sourceRef'];
  if (!isObj(src) || !Array.isArray(src['evidenceRefs']) || src['evidenceRefs'].some((r) => !isText(r, 300))) {
    return { ok: false, error: `${at}: sourceRef needs evidenceRefs, a list of references` };
  }
  const srcExtra = Object.keys(src).filter((k) => !['phaseId', 'ruleId', 'evidenceRefs'].includes(k));
  if (srcExtra.length > 0 || (src['phaseId'] !== undefined && !isText(src['phaseId'], 120)) || (src['ruleId'] !== undefined && !isText(src['ruleId'], 120))) {
    return { ok: false, error: `${at}: sourceRef holds only phaseId, ruleId (text) and evidenceRefs` };
  }
  for (const k of ['expiresAt', 'supersedes']) {
    if (raw[k] !== undefined && raw[k] !== null && !isText(raw[k], 80)) return { ok: false, error: `${at}: ${k} must be text` };
  }
  return {
    ok: true,
    input: {
      id,
      tenantId: who.tenant,
      project: raw['project'] as string,
      employee: raw['employee'] as string,
      category: raw['category'] as core.CardCategory,
      kind: raw['kind'] as string,
      what: raw['what'] as string,
      why: raw['why'] as string,
      cost: { amountPence: cost['amountPence'] as number, display: cost['display'] as string },
      risk: raw['risk'] as core.CardRisk,
      reversible: raw['reversible'],
      exactPayload: p as unknown as core.ExactPayload,
      sourceRef: src as unknown as core.CardSourceRef,
      createdAt,
      ...(typeof raw['expiresAt'] === 'string' ? { expiresAt: raw['expiresAt'] } : {}),
      ...(typeof raw['supersedes'] === 'string' ? { supersedes: raw['supersedes'] } : {}),
    },
  };
}

const MAX_CARDS_PER_FILE = 200;

// ---------------------------------------------------------------------------
// Producers: observe (Phase 3)
// ---------------------------------------------------------------------------

/**
 * THE PRODUCERS READ WHAT EXISTS (design §4, Phase 3). `observe` reads one check evidence record that a run
 * already wrote, or a seat's output the owner hands in, and raises cards through the inbox store. It runs no check and
 * no seat, and changes nothing the loop decides. Every line shown is cut and escaped, the same as any other output.
 */
function observeCommand(ctx: CommandContext, flags: Flags, who: Who, deps: InboxCommandDeps): CommandResult {
  const evidence = str(flags, 'evidence');
  const seat = str(flags, 'seat');
  if ((evidence === '') === (seat === '')) return usage('`inbox observe` needs one of --evidence <record.json> or --seat <claude-code|codex> --output <file>');
  const scope = { tenantId: who.tenant, project: who.project, newId: deps.newId };
  let observed: ObserveResult;
  if (evidence !== '') {
    observed = observeEvidence(ctx.sys, ctx.root, scope, evidence);
  } else {
    if (!Object.prototype.hasOwnProperty.call(core.SEAT_NAMES, seat)) return refused(`there is no seat ${visibleText(seat, 40)} this inbox knows`, 'use claude-code or codex');
    const output = str(flags, 'output');
    if (output === '') return usage('`inbox observe --seat` needs --output <file> holding the seat output');
    const text = ctx.sys.readText(/^([A-Za-z]:[\\/]|\/)/.test(output) ? output : join(ctx.root, output));
    if (text === null) return refused(`there is no file at ${visibleText(output, 120)}`);
    observed = observeSeatOutput(ctx.sys, ctx.root, scope, seat, text);
  }
  if (!observed.ok) return refused(observed.error);
  const refusedAny = observed.observations.some((o) => o.outcome === 'refused');
  return {
    code: refusedAny ? REFUSED_EXIT : 0,
    lines: observed.observations.map((o) => visibleText(o.line, 400)),
  };
}


function createCommand(ctx: CommandContext, flags: Flags, who: Who, deps: InboxCommandDeps): CommandResult {
  const file = str(flags, 'file');
  if (file === '') return usage('`inbox create` needs --file <cards.json>');
  const path = /^([A-Za-z]:[\\/]|\/)/.test(file) ? file : join(ctx.root, file);
  const text = ctx.sys.readText(path);
  if (text === null) return refused(`there is no file at ${file}`);
  if (nestingDepthOf(text) > MAX_JSON_DEPTH) return refused(`${file} nests deeper than any card can`);
  const inexact = inexactNumberIn(text);
  if (inexact !== null) return refused(`${file} holds the number ${inexact}, which is not a whole number; write amounts in whole pence and a decimal detail as text`);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return refused(`${file} is not readable as a card list`);
  }
  const list = Array.isArray(raw) ? raw : [raw];
  if (list.length === 0 || list.length > MAX_CARDS_PER_FILE) return refused(`a file holds 1 to ${MAX_CARDS_PER_FILE} cards`);
  const lines: string[] = [];
  let refusedCount = 0;
  for (const [i, item] of list.entries()) {
    const now = ctx.sys.now();
    const parsed = parseInput(item, i, who, deps.newId(now), now);
    if (!parsed.ok) {
      refusedCount += 1;
      lines.push(`REFUSED card ${i + 1}: ${visibleText(parsed.error, 300)}`);
      continue;
    }
    const by = `producer:${parsed.input.employee}`;
    const r = submitCard(ctx.sys, ctx.root, parsed.input, by);
    if (!r.ok) {
      refusedCount += 1;
      lines.push(`REFUSED card ${i + 1}: ${visibleText(r.error, 300)}`);
      continue;
    }
    lines.push(r.value.deduplicated ? `SAME AS ${r.value.card.id}: already waiting, nothing new added` : `ADDED ${r.value.card.id}: ${visibleText(r.value.card.what, 160)}`);
  }
  lines.push(`${list.length - refusedCount} of ${list.length} accepted.`);
  return { code: refusedCount === 0 ? 0 : REFUSED_EXIT, lines };
}

// ---------------------------------------------------------------------------
// The owner decides
// ---------------------------------------------------------------------------

const ACTIONS: readonly core.DecisionAction[] = ['approve', 'not-approve', 'feedback'];

/** What a decision is bound to. `claimHash` is a sha-256 over every other field. */
export interface InboxDecisionClaim {
  readonly action: core.DecisionAction;
  readonly tenant: string;
  readonly project: string;
  readonly root: string;
  readonly cardId: string;
  readonly cardVersion: number;
  readonly payloadHash: string;
  /** The hash of the whole card version shown (Codex review round 3, F4): any change to what was shown moves the code. */
  readonly cardHash: string;
  readonly feedbackText: string | null;
  readonly claimHash: string;
}

export function inboxDecisionClaimOf(fields: Omit<InboxDecisionClaim, 'claimHash'>): InboxDecisionClaim {
  return Object.freeze({ ...fields, claimHash: sha256Hex(canonicalStringify(fields)) });
}

const VERB: Readonly<Record<core.DecisionAction, string>> = {
  approve: 'APPROVE THIS',
  'not-approve': 'DO NOT APPROVE THIS',
  feedback: 'SEND THIS BACK WITH FEEDBACK',
};

/** Ask once; `true` only for the exact answer. Fails closed on anything else, including a throw. */
function asked(terminal: OwnerTerminal, lines: readonly string[], want: string, prompt: string): boolean {
  try {
    const typed = terminal.ask([...lines, '', prompt].join('\n'));
    return typed !== null && typed === want;
  } catch {
    return false;
  }
}

function decideCommand(ctx: CommandContext, flags: Flags, who: Who, deps: InboxCommandDeps): CommandResult {
  const id = str(flags, 'id');
  const action = str(flags, 'action') as core.DecisionAction;
  if (id === '' || !ACTIONS.includes(action)) return usage('`inbox decide` needs --id <card> and --action approve, not-approve or feedback');
  const feedbackRaw = str(flags, 'feedback');
  const feedbackText = feedbackRaw === '' ? null : feedbackRaw;
  if (action === 'feedback' && feedbackText === null) return usage('feedback needs words: --feedback "<what should change>"');
  if (feedbackText !== null && fencedWholeText('your feedback', feedbackText, 2000) === null) return usage('feedback is at most 2000 characters and 60 lines');
  // THE TERMINAL IS ASKED FIRST, and a refusal here reads and writes nothing: an agent cannot decide.
  let terminal: OwnerTerminal;
  try {
    terminal = deps.terminal();
  } catch {
    return withStatement(refused('no terminal could be opened'));
  }
  if (!terminalAvailable(terminal)) {
    return withStatement(refused('a card is decided by the owner in an interactive terminal, and this process has none', 'run this yourself in PowerShell or Windows Terminal; Git Bash, a pipe, a redirect and an agent give no terminal'));
  }
  const whole = loadAllCards(ctx.sys, ctx.root, who.tenant);
  if (!whole.ok) return withStatement(refused(whole.error));
  const h = loadCardHistory(ctx.sys, ctx.root, who.tenant, id);
  if (!h.ok) return withStatement(refused(h.error));
  const c = h.value.current;
  const now = ctx.sys.now();
  if (!core.isDecidable(c, now)) {
    return withStatement(refused(c.state === 'waiting' ? `card ${c.id} has expired; nothing was done` : `card ${c.id} is ${c.state}; only waiting cards are decided`));
  }
  const claim = inboxDecisionClaimOf({ action, tenant: who.tenant, project: who.project, root: ctx.root, cardId: c.id, cardVersion: h.value.versions.length, payloadHash: c.payloadHash, cardHash: core.cardVersionHash(c), feedbackText });
  const code = confirmationCodeOf(claim.claimHash);
  if (code === null) return withStatement(refused('the confirmation could not be prepared'));
  const payload = payloadLines(c);
  if (payload === null) return withStatement(refused(`card ${c.id} cannot be shown in full, so it is not asked about; nothing was decided`, 'do not approve it; have it issued again within the limits'));
  const shown = [
    `${VERB[action]} (owner only, one card)`,
    `  for ${visibleText(who.tenant, 64)} / ${visibleText(who.project, 64)}`,
    '',
    ...cardLines(c, now),
    '',
    ...payload,
    ...(feedbackText === null ? [] : ['', ...(fencedWholeText('your feedback', feedbackText, 2000) ?? [])]),
  ];
  if (!asked(terminal, shown, code, `Retype the code ${code} exactly to confirm, or anything else to stop: `)) {
    return withStatement(refused('what was typed is not the code for this card, so nothing was decided', 'run the command again and retype the code exactly as it is shown'));
  }
  let secondConfirmation = false;
  if (action === 'approve' && core.needsSecondConfirmation(c)) {
    // MONEY AND IRREVERSIBLE ARE SEPARATE QUESTIONS, and a card that is both is asked both (Codex review F3).
    const amount = core.formatPounds(c.cost.amountPence).slice(1);
    const moneyOk = c.category !== 'money' || asked(terminal, [`Approve paying ${core.formatPounds(c.cost.amountPence)}?`], amount, `Retype the amount ${amount} exactly to confirm: `);
    const second = moneyOk && (c.reversible || asked(terminal, [core.IRREVERSIBLE_BANNER], 'cannot be undone', 'Type the words  cannot be undone  to confirm: '));
    if (!second) return withStatement(refused('the second confirmation was not given, so nothing was decided'));
    secondConfirmation = true;
  }
  // THE CHECKOUT IS STILL WHAT IT WAS (Codex review round 15, F1): the prompts wait on a person, and the
  // registry can change meanwhile. The identity is asked again after the last answer; any change decides nothing.
  const still = identityOf(ctx, deps);
  if (!still.ok || still.who.tenant !== who.tenant || still.who.project !== who.project) {
    return withStatement(refused('what this checkout is governed as changed while you were confirming, so nothing was decided', 'run `projectos tenant show`, then decide the card again'));
  }
  const r = decideStoredCard(ctx.sys, ctx.root, who.tenant, {
    cardId: c.id,
    action,
    shownVersion: claim.cardVersion,
    shownPayloadHash: claim.payloadHash,
    shownCardHash: claim.cardHash,
    by: OWNER,
    at: ctx.sys.now(),
    opts: { feedbackText, secondConfirmation },
  });
  if (!r.ok) return withStatement(refused(r.error));
  const said =
    action === 'approve'
      ? `APPROVED ${c.id}. It will be carried out only exactly as shown (fingerprint ${c.payloadHash}).`
      : action === 'not-approve'
        ? `NOT APPROVED ${c.id}. Nothing will be done.`
        : `SENT BACK ${c.id} with your feedback. A revised card will come back as a new card.`;
  return withStatement({ code: 0, lines: [said] });
}

// ---------------------------------------------------------------------------
// Expiry, the execution check and the outcome
// ---------------------------------------------------------------------------

function expireCommand(ctx: CommandContext, who: Who): CommandResult {
  const r = expireDueCards(ctx.sys, ctx.root, who.tenant, ctx.sys.now(), 'inbox');
  if (!r.ok) return refused(r.error);
  return { code: 0, lines: r.value.length === 0 ? ['No card has reached its expiry.'] : r.value.map((c) => `EXPIRED ${c.id}: nothing was done. ${visibleText(c.what, 120)}`) };
}

function checkCommand(ctx: CommandContext, flags: Flags, who: Who): CommandResult {
  const id = str(flags, 'id');
  const file = str(flags, 'payload');
  if (id === '' || file === '') return usage('`inbox check` needs --id <card> and --payload <file>');
  const text = ctx.sys.readText(/^([A-Za-z]:[\\/]|\/)/.test(file) ? file : join(ctx.root, file));
  if (text === null) return refused(`there is no file at ${file}`);
  // A PAYLOAD THAT CANNOT BE READ EXACTLY IS A MISMATCH (Codex review round 10, F1): it goes to the execution
  // check like any other, so an approved card is voided and recorded, not left standing.
  const inexact = inexactNumberIn(text);
  let payload: core.ExactPayload | null = null;
  let unreadable: string | null =
    nestingDepthOf(text) > MAX_JSON_DEPTH ? 'what was about to be carried out nests deeper than any payload can'
    : inexact === null ? null : `what was about to be carried out holds the number ${inexact}, which is not a whole number`;
  if (unreadable === null) {
    try {
      const parsed: unknown = JSON.parse(text);
      // A payload is an object (Codex review round 11, F1): a bare string, number, list or null is a mismatch too.
      if (isObj(parsed)) payload = parsed as unknown as core.ExactPayload;
      else unreadable = 'what was about to be carried out is not a payload';
    } catch {
      unreadable = 'what was about to be carried out is not readable';
    }
  }
  const r = executionCheck(ctx.sys, ctx.root, who.tenant, id, payload === null ? unreadablePayload(unreadable ?? 'what was about to be carried out is not readable') : payload, 'executor', ctx.sys.now());
  if (!r.ok) return refused(r.error, 'do not carry it out; a new card must be issued and decided');
  return { code: 0, lines: [`CLEAR ${id}: this is exactly what was approved (fingerprint ${r.value.payloadHash}).`] };
}

function recordCommand(ctx: CommandContext, flags: Flags, who: Who): CommandResult {
  const id = str(flags, 'id');
  const outcome = str(flags, 'outcome');
  const receipt = str(flags, 'receipt');
  if (id === '' || (outcome !== 'done' && outcome !== 'failed') || receipt === '') {
    return usage('`inbox record` needs --id <card>, --outcome done|failed and --receipt "<what happened>"');
  }
  const r = recordStoredExecution(ctx.sys, ctx.root, who.tenant, id, outcome === 'done', receipt, 'executor', ctx.sys.now());
  if (!r.ok) return refused(r.error);
  return { code: 0, lines: [outcome === 'done' ? `DONE ${id}: recorded.` : `FAILED ${id}: recorded. It is not tried again; a new card says what happened.`] };
}

/**
 * THE ONE EXECUTOR (PROJECTOS-RBT-BACKUP-CHECK1A). Only backup-copy cards are carried out here; every other
 * kind is refused. See inboxExecutor.ts for what it checks before it writes anything.
 */
function carryOutCommand(ctx: CommandContext, flags: Flags, who: Who, deps: InboxCommandDeps): CommandResult {
  const id = str(flags, 'id');
  if (id === '') return usage('`inbox carry-out` needs --id <card>');
  const r = carryOutBackupCopy(ctx.sys, deps.backupFiles, ctx.root, who.tenant, id, deps.backupLimits);
  // EVERY LINE IN FULL (S4): a clean-up disclosure names its path whole, so no length limit applies here;
  // control characters are still shown escaped.
  return { code: r.code, lines: r.lines.map((l) => visibleText(l, UNCUT)) };
}

/**
 * THE DEPENDENCIES ARE A PARAMETER, AND PRODUCTION NEVER PASSES ONE. The CLI calls this with three
 * arguments; a test passes its own as the fourth, in the open (the same rule as `memory` and `tenant`).
 */
export function inbox(ctx: CommandContext, flags: Flags, positionals: readonly string[], overrides: Partial<InboxCommandDeps> = {}): CommandResult {
  const sub = positionals[0] ?? 'list';
  const known = ['list', 'show', 'create', 'decide', 'expire', 'check', 'record', 'observe', 'carry-out'];
  if (!known.includes(sub)) return usage(`there is no \`inbox ${visibleText(sub, 30)}\` command`);
  const deps: InboxCommandDeps = { ...nodeDeps(), ...overrides };
  // F12 (PROJECTOS-RBT-BACKUP-CHECK1A): CARRY-OUT RUNS ON WINDOWS ONLY. Off Windows it is refused after the
  // platform-stop gate in cli.ts, before the installation is asked anything, before any path the card names
  // is touched and before any git call.
  if (sub === 'carry-out') {
    if (str(flags, 'id') === '') return usage('`inbox carry-out` needs --id <card>');
    if (deps.platform !== SUPPORTED_PLATFORM) return refused(PLATFORM_REFUSAL);
  }
  // T10 / S2 (second read of PR #116): CARRY-OUT ASKS WHAT THE CHECKOUT IS THROUGH THE FIXED GIT WRAPPER, as the check
  // tool does, so the identity chain's git calls carry the fixed arguments, command-scope configuration, isolation and
  // time limit like every other git call of the command. The other inbox commands are unchanged.
  const found = identityOf(sub === 'carry-out' ? { ...ctx, sys: fixedGitSystem(ctx.sys) } : ctx, deps);
  if (!found.ok) return found.result;
  const { who } = found;
  switch (sub) {
    case 'list':
      return listCommand(ctx, flags, who);
    case 'show':
      return showCommand(ctx, flags, who);
    case 'create':
      return createCommand(ctx, flags, who, deps);
    case 'decide':
      return decideCommand(ctx, flags, who, deps);
    case 'expire':
      return expireCommand(ctx, who);
    case 'check':
      return checkCommand(ctx, flags, who);
    case 'observe':
      return observeCommand(ctx, flags, who, deps);
    case 'carry-out':
      return carryOutCommand(ctx, flags, who, deps);
    default:
      return recordCommand(ctx, flags, who);
  }
}
