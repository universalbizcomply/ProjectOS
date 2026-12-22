/**
 * Decision inbox store (docs/decision-inbox-design.md §3, §7, §10 Phase 2).
 *
 * Append-only, tenant-scoped persistence under `.projectops/inbox/<tenant>/`:
 *
 *   cards/<cardId>/0001.json, 0002.json, ...   every version of one card, oldest first
 *   audit/000001.json, 000002.json, ...        the tenant's audit chain, one record a file
 *
 * NOTHING IS EVER OVERWRITTEN. Every file is written with `createExclusive`, which the filesystem decides
 * in one step, so a version or an audit record that already exists cannot be replaced, and two writers
 * cannot both take the same number. A change of state is a new version; the old one stays readable for
 * ever. This is how the design's "one file per card, append-only history" is held mechanically: one
 * directory per card, one file per version.
 *
 * EVERY READ IS CHECKED. A card's versions must keep the same content (only `state` and `decision`
 * move), its payload must still hash to its `payloadHash`, and every version must be named by exactly one
 * audit record whose hash it matches. The audit chain itself must verify. A store that fails any of this
 * is reported as tampered and nothing is decided or carried out from it.
 *
 * ONE WRITER AT A TIME, AND THE WHOLE STORE IS CHECKED BEFORE ANY WRITE. Every change takes the tenant's
 * `write.lock` (create-only, so two writers cannot both hold it), and re-reads and checks every card and the
 * whole audit chain before it writes: a store damaged anywhere decides, voids and records nothing
 * (Codex review F2, F6).
 *
 * WHAT THE OWNER IS SHOWN IS THE WHOLE THING. A card's exact payload must fit what a terminal prompt shows in
 * full (`payloadShowProblem`); a card that would need cutting is refused at entry (Codex review F4).
 *
 * TENANT ISOLATION (D4). The tenant is a parameter the command takes from the installation registry,
 * never from a flag or a card; the path is built from it, and a card that names another tenant is refused.
 */
import { inbox as core, isTenantId } from '@projectos/core';
import type { System } from './system.js';
import { join, projectopsDir } from './context.js';

type DecisionCard = core.DecisionCard;
type ExactPayload = core.ExactPayload;
type InboxAuditRecord = core.InboxAuditRecord;
type DecisionAction = core.DecisionAction;

export type StoreResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };
const ok = <T>(value: T): StoreResult<T> => ({ ok: true, value });
const err = <T = never>(error: string): StoreResult<T> => ({ ok: false, error });

export const CARD_ID = /^card_[0-9a-z]{6,48}$/;
const VERSION_FILE = /^(\d{4})\.json$/;
const AUDIT_FILE = /^(\d{6})\.json$/;
const MAX_VERSIONS = 9999;
const MAX_AUDIT = 999999;

/** What a terminal prompt shows in full. A payload past any of these is refused at entry, never cut on screen. */
export const PAYLOAD_LIMITS = Object.freeze({ body: 4000, summary: 2000, lines: 60, display: 120, channel: 60, detailKey: 40, detailValue: 200, details: 20 });

const lineCount = (text: string): number => text.split(/\r\n|\r|\n/).length;

/** Why this payload cannot be shown to the owner in full, or null when it can. */
export function payloadShowProblem(p: ExactPayload): string | null {
  const L = PAYLOAD_LIMITS;
  if (p.body !== undefined && (p.body.length > L.body || lineCount(p.body) > L.lines)) return `the exact message must fit on screen in full: at most ${L.body} characters and ${L.lines} lines`;
  if (p.summary !== undefined && (p.summary.length > L.summary || lineCount(p.summary) > L.lines)) return `the exact change must fit on screen in full: at most ${L.summary} characters and ${L.lines} lines`;
  const lines: readonly (readonly [string, string | undefined, number])[] = [
    ['channel', p.channel, L.channel],
    ['recipientDisplay', p.recipientDisplay, L.display],
    ['payeeDisplay', p.payeeDisplay, L.display],
  ];
  for (const [name, value, max] of lines) {
    if (value !== undefined && (value.length > max || lineCount(value) > 1)) return `${name} must be one line of at most ${max} characters`;
  }
  const details = Object.entries(p.details ?? {});
  if (details.length > L.details) return `at most ${L.details} details`;
  for (const [k, v] of details) {
    if (k.length === 0 || k.length > L.detailKey || lineCount(k) > 1) return `a detail name must be one line of at most ${L.detailKey} characters`;
    if (String(v).length > L.detailValue || lineCount(String(v)) > 1) return `the detail ${k} must be one line of at most ${L.detailValue} characters`;
  }
  return null;
}

/** The fields that never change after a card is created. Only `state` and `decision` move. */
const FIXED_FIELDS: readonly (keyof DecisionCard)[] = [
  'schemaVersion', 'id', 'tenantId', 'project', 'employee', 'category', 'kind', 'what', 'why', 'cost', 'risk',
  'reversible', 'exactPayload', 'payloadHash', 'sourceRef', 'createdAt', 'expiresAt', 'supersedes',
];

export function inboxDir(root: string, tenantId: string): string {
  return join(projectopsDir(root), 'inbox', tenantId);
}
export function cardDir(root: string, tenantId: string, cardId: string): string {
  return join(inboxDir(root, tenantId), 'cards', cardId);
}
export function auditDir(root: string, tenantId: string): string {
  return join(inboxDir(root, tenantId), 'audit');
}

function tenantProblem(tenantId: string): string | null {
  return isTenantId(tenantId) ? null : 'the tenant this checkout is governed as is not a valid tenant id';
}

/**
 * EVERY NUMBER IS WRITTEN AS A WHOLE NUMBER (Codex review round 9, F1). `JSON.parse` rounds as it reads, so
 * `1.0000000000000001` arrives as the whole number 1 and would pass every later check. The text itself is
 * read first, for every file the inbox reads (Codex review round 10, F3): a number written with a fraction or an exponent, anywhere outside a string, is refused.
 */
export function inexactNumberIn(text: string): string | null {
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] as string;
    if (inString) {
      if (ch === '\\') i += 1;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      let j = i;
      while (j < text.length && /[-+0-9.eE]/.test(text[j] as string)) j += 1;
      const token = text.slice(i, j);
      if (/[.eE]/.test(token)) return token.slice(0, 40);
      i = j - 1;
    }
  }
  return null;
}

/**
 * NOTHING NESTS DEEPER THAN AN INBOX FILE CAN (Codex review round 14, F1). A card is at most a few levels deep;
 * text nested past this is refused before it is parsed or fingerprinted, so it can never exhaust the stack.
 */
export const MAX_JSON_DEPTH = 16;

export function nestingDepthOf(text: string): number {
  let inString = false;
  let depth = 0;
  let deepest = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] as string;
    if (inString) {
      if (ch === '\\') i += 1;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') deepest = Math.max(deepest, (depth += 1));
    else if (ch === '}' || ch === ']') depth -= 1;
  }
  return deepest;
}

function parse<T>(text: string | null): T | null {
  if (text === null) return null;
  if (nestingDepthOf(text) > MAX_JSON_DEPTH) return null;
  // A stored file with a number that is not whole was not written by the inbox, and would round as it is read.
  if (inexactNumberIn(text) !== null) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

const serialize = (value: unknown): string => JSON.stringify(value, null, 2) + '\n';

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/**
 * THE COMMITTED HISTORY IS THE ANCHOR (Codex review round 2, F3). Inside the store, removing the newest audit
 * record together with the newest card version leaves a chain that still verifies: a rollback. The inbox is
 * versioned state, so git holds what was recorded: every inbox file is only ever ADDED, so any committed inbox
 * file that is now changed or gone is tampering, and nothing is read, decided or carried out. Git that cannot
 * answer is a refusal too. A ROLLBACK THAT WAS ITSELF COMMITTED (Codex review round 5, F2) is caught the same
 * way, one level down: no commit in the history may change or remove an inbox file, so a commit that deleted
 * the newest record and version is refused even though the tree now matches HEAD. STATED LIMITS: records
 * added since the last commit have no anchor but the chain itself, and a rewrite of the git history itself
 * (a force push) is caught by the shared remote and its pull-request review, not here.
 */
/** Files hashed per `git hash-object` call, so the command line stays short on Windows. */
const HASH_BATCH = 100;

export function committedHistoryProblem(sys: System, root: string): string | null {
  const r = sys.exec('git', ['-C', root, 'diff', '--no-renames', '--name-status', 'HEAD', '--', '.projectops/inbox']);
  if (r.code !== 0) return 'the committed inbox history could not be checked (git did not answer), so the inbox is not read';
  const changed = r.stdout.split('\n').map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('A'));
  if (changed.length > 0) return `a committed inbox record was changed or removed (${changed[0]?.slice(0, 160) ?? ''}); records are only ever added, so the inbox is not read`;
  // `--diff-filter=a` keeps every change that is NOT an addition: any commit it names changed or removed a record.
  // `--full-history -m` (Codex review round 6, F3): no history simplification, and every merge is compared with
  // each of its parents, so a merge that kept a parent's tree without committed records is named too.
  const past = sys.exec('git', ['-C', root, 'log', '--full-history', '-m', '--no-renames', '--diff-filter=a', '--format=%H', '--', '.projectops/inbox']);
  if (past.code !== 0) return 'the committed inbox history could not be checked (git did not answer), so the inbox is not read';
  const commit = past.stdout.split('\n').map((l) => l.trim()).find((l) => l !== '');
  if (commit !== undefined) return `commit ${commit.slice(0, 12)} changed or removed a committed inbox record; records are only ever added, so the inbox is not read`;
  // EVERY COMMITTED RECORD IS ON DISK, BYTE FOR BYTE (Codex review round 8 F2, round 9 F2). A sparse checkout
  // or a skip-worktree flag leaves a committed record out of the tree, and an assume-unchanged flag hides an
  // edit from `git diff`; neither is reported as changed. So the check does not rest on the index: every file
  // HEAD holds under the inbox must be readable here, and its content (hashed by `git hash-object`, which
  // applies the checkout's line-ending rules and ignores index flags) must equal the committed blob.
  const tree = sys.exec('git', ['-C', root, 'ls-tree', '-r', 'HEAD', '--', '.projectops/inbox']);
  if (tree.code !== 0) return 'the committed inbox history could not be checked (git did not answer), so the inbox is not read';
  const committed: { path: string; blob: string }[] = [];
  for (const line of tree.stdout.split('\n')) {
    const m = /^\d+ blob ([0-9a-f]{40,64})\t(.+)$/.exec(line.trim());
    if (line.trim() === '') continue;
    if (m === null) return 'the committed inbox history could not be read (git listed something that is not a record), so the inbox is not read';
    committed.push({ blob: m[1] as string, path: m[2] as string });
  }
  const absent = committed.find((c) => sys.readText(join(root, c.path)) === null);
  if (absent !== undefined) return `the committed inbox record ${absent.path.slice(0, 160)} is not in this checkout, so the inbox is not read`;
  for (let i = 0; i < committed.length; i += HASH_BATCH) {
    const batch = committed.slice(i, i + HASH_BATCH);
    const hashed = sys.exec('git', ['-C', root, 'hash-object', '--', ...batch.map((c) => c.path)]);
    const got = hashed.stdout.split('\n').map((l) => l.trim()).filter((l) => l !== '');
    if (hashed.code !== 0 || got.length !== batch.length) return 'the committed inbox history could not be checked (git did not answer), so the inbox is not read';
    const changed = batch.find((c, k) => got[k] !== c.blob);
    if (changed !== undefined) return `the committed inbox record ${changed.path.slice(0, 160)} differs from what was committed; records are only ever added, so the inbox is not read`;
  }
  return null;
}

/** The tenant's audit chain, verified. */
export function readAudit(sys: System, root: string, tenantId: string): StoreResult<readonly InboxAuditRecord[]> {
  const bad = tenantProblem(tenantId);
  if (bad !== null) return err(bad);
  const rolledBack = committedHistoryProblem(sys, root);
  if (rolledBack !== null) return err(rolledBack);
  const dir = auditDir(root, tenantId);
  const names = sys.listDir(dir);
  if (names.some((n) => !AUDIT_FILE.test(n))) return err('the inbox audit folder holds a file that is not an audit record');
  const records: InboxAuditRecord[] = [];
  for (const name of [...names].sort()) {
    const r = parse<InboxAuditRecord>(sys.readText(join(dir, name)));
    if (r === null) return err(`audit record ${name} cannot be read`);
    if (`${String(r.seq).padStart(6, '0')}.json` !== name) return err(`audit record ${name} holds record ${String(r.seq)}`);
    records.push(r);
  }
  const verified = core.verifyAuditChain(records, tenantId);
  return verified.ok ? ok(records) : err(verified.error);
}

/** Every card id the tenant holds, sorted. */
export function listCardIds(sys: System, root: string, tenantId: string): readonly string[] {
  if (tenantProblem(tenantId) !== null) return [];
  return sys.listDir(join(inboxDir(root, tenantId), 'cards')).filter((n) => CARD_ID.test(n)).sort();
}

export interface CardHistory {
  readonly versions: readonly DecisionCard[];
  readonly current: DecisionCard;
}

/** The legal moves of a card (design §3.1). A version that makes any other move is refused on read. */
const NEXT_STATES: Readonly<Record<core.CardState, readonly core.CardState[]>> = {
  waiting: ['approved', 'rejected', 'returned', 'expired', 'void'],
  approved: ['done', 'failed', 'void', 'expired'],
  done: [],
  failed: [],
  rejected: [],
  returned: [],
  expired: [],
  void: [],
};
const DECIDED: Readonly<Partial<Record<core.CardState, core.DecisionAction>>> = { approved: 'approve', rejected: 'not-approve', returned: 'feedback' };

/** Who may write a decision: only the owner's terminal path (`inbox decide`). */
export const OWNER_DECIDER = 'owner-terminal';

/**
 * PROVENANCE AND LEGAL MOVES (Codex review round 4, F1). Every version must be a legal move from the one before;
 * a decision appears only on the move out of `waiting` into approved, rejected or returned, names the owner's
 * terminal as its author, binds the card's own fingerprint, and never changes after. STATED LIMIT: this
 * refuses anything the store's own writers could not have produced; a person with raw file access who forges
 * a whole consistent chain is caught only by the committed history (`committedHistoryProblem`) and by the
 * commit's author, not by the store.
 */
function movesProblem(versions: readonly DecisionCard[], cardId: string): string | null {
  for (let i = 1; i < versions.length; i += 1) {
    const prev = versions[i - 1] as DecisionCard;
    const v = versions[i] as DecisionCard;
    const at = `card ${cardId} version ${i + 1}`;
    // ONE LATE OUTCOME (Codex review round 12, F2): after an approval lapsed, the executor's report of what it had
    // already done is kept as one more `expired` version, straight after the lapse and only once.
    const lateOutcome = prev.state === 'expired' && v.state === 'expired' && prev.decision?.action === 'approve' && versions[i - 2]?.state === 'approved';
    if (!lateOutcome && !NEXT_STATES[prev.state]?.includes(v.state)) return `${at} moves from ${prev.state} to ${v.state}, which no inbox step does`;
    const action = DECIDED[v.state];
    if (prev.state === 'waiting' && action !== undefined) {
      const d = v.decision;
      if (d === null || d.action !== action || d.by !== OWNER_DECIDER || d.payloadHashApproved !== v.payloadHash || Number.isNaN(Date.parse(d.at))) {
        return `${at} carries a decision the owner's terminal did not make`;
      }
    } else if (core.canonicalJson(v.decision) !== core.canonicalJson(prev.decision)) {
      return `${at} changes or adds a decision outside a decision step`;
    }
  }
  return null;
}

/** The checks a card's own versions must pass, without the audit chain. */
function versionsProblem(versions: readonly DecisionCard[], tenantId: string, cardId: string): string | null {
  const first = versions[0];
  if (first === undefined) return `card ${cardId} has no versions`;
  for (const [i, v] of versions.entries()) {
    const at = `card ${cardId} version ${i + 1}`;
    if (v.schemaVersion !== 1) return `${at} is not schema version 1`;
    if (v.id !== cardId) return `${at} names another card`;
    if (v.tenantId !== tenantId) return `${at} belongs to another tenant`;
    if (core.hashPayload(v.exactPayload) !== v.payloadHash) return `${at}: the exact thing shown no longer matches its fingerprint`;
    for (const field of FIXED_FIELDS) {
      if (core.canonicalJson(v[field]) !== core.canonicalJson(first[field])) return `${at} changed its ${field}; only the state and the decision may change`;
    }
  }
  if (first.state !== 'waiting' || first.decision !== null) return `card ${cardId} did not start as waiting`;
  // Times are exact UTC instants on read too (Codex review round 7): a card written with any other form is refused.
  if (core.utcInstantMs(first.createdAt) === null || core.utcInstantMs(first.expiresAt) === null) return `card ${cardId} has a time that is not an exact UTC instant`;
  return movesProblem(versions, cardId);
}

/** A card's whole history, checked against itself and against the audit chain. */
export function loadCardHistory(sys: System, root: string, tenantId: string, cardId: string, audit?: readonly InboxAuditRecord[]): StoreResult<CardHistory> {
  const bad = tenantProblem(tenantId);
  if (bad !== null) return err(bad);
  if (!CARD_ID.test(cardId)) return err(`'${cardId.slice(0, 64)}' is not a card id`);
  const dir = cardDir(root, tenantId, cardId);
  const names = sys.listDir(dir);
  if (names.length === 0) return err(`there is no card ${cardId}`);
  if (names.some((n) => !VERSION_FILE.test(n))) return err(`card ${cardId} holds a file that is not a version`);
  const sorted = [...names].sort();
  const versions: DecisionCard[] = [];
  for (const [i, name] of sorted.entries()) {
    if (name !== `${String(i + 1).padStart(4, '0')}.json`) return err(`card ${cardId} is missing version ${i + 1}`);
    const v = parse<DecisionCard>(sys.readText(join(dir, name)));
    if (v === null) return err(`card ${cardId} version ${i + 1} cannot be read`);
    versions.push(v);
  }
  const problem = versionsProblem(versions, tenantId, cardId);
  if (problem !== null) return err(problem);
  const chain = audit === undefined ? readAudit(sys, root, tenantId) : ok(audit);
  if (!chain.ok) return err(chain.error);
  const named = chain.value.filter((r) => r.cardId === cardId);
  if (named.length !== versions.length) return err(`card ${cardId} has ${versions.length} versions but ${named.length} audit records`);
  for (const [i, v] of versions.entries()) {
    const r = named[i];
    const decisionStep = i > 0 && versions[i - 1]?.state === 'waiting' && DECIDED[v.state] !== undefined;
    if (r === undefined || r.cardVersion !== i + 1 || r.cardHash !== core.cardVersionHash(v) || r.event !== core.auditEventForState(v.state) || r.payloadHash !== v.payloadHash || (decisionStep && r.by !== OWNER_DECIDER)) {
      return err(`card ${cardId} version ${i + 1} does not match its audit record`);
    }
  }
  const current = versions[versions.length - 1] as DecisionCard;
  return ok({ versions, current });
}

/** Every card the tenant holds, each checked; the first problem stops the read. */
export function loadAllCards(sys: System, root: string, tenantId: string): StoreResult<readonly DecisionCard[]> {
  const audit = readAudit(sys, root, tenantId);
  if (!audit.ok) return err(audit.error);
  const ids = listCardIds(sys, root, tenantId);
  const cards: DecisionCard[] = [];
  for (const id of ids) {
    const h = loadCardHistory(sys, root, tenantId, id, audit.value);
    if (!h.ok) return err(h.error);
    cards.push(h.value.current);
  }
  const unknown = audit.value.find((r) => !ids.includes(r.cardId));
  if (unknown !== undefined) return err(`audit record ${String(unknown.seq)} names card ${unknown.cardId}, which is missing`);
  return ok(cards);
}

// ---------------------------------------------------------------------------
// Writing: one new version, then its audit record, both create-only
// ---------------------------------------------------------------------------

/**
 * Append `next` as the card's next version and record it in the audit chain. `expectedVersion` is the
 * number of versions the caller read: if another writer got there first, the create fails and nothing
 * is written.
 */
function appendVersion(sys: System, root: string, next: DecisionCard, expectedVersion: number, by: string, at: string, detail: string | null): StoreResult<DecisionCard> {
  const version = expectedVersion + 1;
  if (version > MAX_VERSIONS) return err(`card ${next.id} has too many versions`);
  // THE WHOLE STORE, not only this card: damage anywhere stops every write (Codex review F2).
  const whole = loadAllCards(sys, root, next.tenantId);
  if (!whole.ok) return err(whole.error);
  const audit = readAudit(sys, root, next.tenantId);
  if (!audit.ok) return err(audit.error);
  const prev = audit.value[audit.value.length - 1] ?? null;
  if (prev !== null && prev.seq >= MAX_AUDIT) return err('the inbox audit chain is full');
  // THE LAST CLOCK READ IS JUST BEFORE THE WRITE (Codex review round 8, F1). The checks above take time, so
  // an approval or a carried-out outcome is written only if the card has still not expired now.
  const writtenAt = sys.now();
  // Every decision too (Codex review round 10, F2): not-approve and feedback are also decisions on a live card.
  if ((next.state === 'approved' || next.state === 'rejected' || next.state === 'returned' || next.state === 'done' || next.state === 'failed') && core.isExpired(next, writtenAt)) {
    return err(`card ${next.id} expired at ${core.expiryShown(next)} while this was being written; nothing was written`);
  }
  const versionPath = join(cardDir(root, next.tenantId, next.id), `${String(version).padStart(4, '0')}.json`);
  if (!sys.createExclusive(versionPath, serialize(next))) {
    return err(`card ${next.id} changed while this was being decided; nothing was written. Look at it again.`);
  }
  const record = core.nextAuditRecord(prev, {
    tenantId: next.tenantId,
    cardId: next.id,
    cardVersion: version,
    cardHash: core.cardVersionHash(next),
    event: core.auditEventForState(next.state),
    by,
    at,
    payloadHash: next.payloadHash,
    detail,
  });
  const recordPath = join(auditDir(root, next.tenantId), `${String(record.seq).padStart(6, '0')}.json`);
  if (!sys.createExclusive(recordPath, serialize(record))) {
    // The version is written but its record is not: the store now fails its own check, loudly, rather
    // than carrying an unrecorded change. Removing the version again is the only safe repair.
    sys.removeFile(versionPath);
    return err('another inbox change was recorded at the same moment; nothing was written. Try again.');
  }
  return ok(next);
}

/**
 * ONE WRITER AT A TIME (Codex review F6). The tenant's `write.lock` is created only if absent, which the
 * filesystem decides in one step, so the dedupe check and the write that follows it cannot interleave with
 * another writer's. A lock left by a crash is reported, never broken silently.
 */
/**
 * THE TIME IS READ AFTER THE CHECKS (Codex review round 5 F3, round 6 F2). A caller's time was read before
 * the lock was taken and the store verified, so it can be stale: under the lock, once the whole store has
 * been read and checked, the clock is read again and the later of the two is used for every expiry test and
 * every record. Waiting on the lock or on the checks never lets a card be decided or carried out after its
 * expiry; only the few steps between this read and the write remain.
 */
function timeAfterChecks(sys: System, at: string): string {
  const now = sys.now();
  const a = Date.parse(at);
  return Number.isNaN(a) || Date.parse(now) > a ? now : at;
}

function locked<T>(sys: System, root: string, tenantId: string, fn: () => StoreResult<T>): StoreResult<T> {
  const bad = tenantProblem(tenantId);
  if (bad !== null) return err(bad);
  const path = join(inboxDir(root, tenantId), 'write.lock');
  if (!sys.createExclusive(path, serialize({ at: sys.now() }))) {
    return err(`another inbox change is in progress; if none is running, remove ${path}`);
  }
  try {
    return fn();
  } finally {
    sys.removeFile(path);
  }
}

function sameSource(a: DecisionCard, b: core.CreateCardInput): boolean {
  return core.canonicalJson(a.sourceRef) === core.canonicalJson(b.sourceRef);
}

const LAPSED = 'the approval lapsed at the card expiry before it was carried out; nothing was done';

export interface SubmitOutcome {
  readonly card: DecisionCard;
  /** True when an identical waiting card was already there, so nothing new was written (design §4). */
  readonly deduplicated: boolean;
}

/**
 * A producer submits a card. It is checked (plain English, exact payload, money rules) by the core,
 * and deduplicated: a waiting card with the same source and the same payload fingerprint is returned
 * as it is, so the owner never sees two cards for one decision.
 */
export function submitCard(sys: System, root: string, input: core.CreateCardInput, by: string): StoreResult<SubmitOutcome> {
  const bad = tenantProblem(input.tenantId);
  if (bad !== null) return err(bad);
  if (!CARD_ID.test(input.id)) return err(`'${input.id.slice(0, 64)}' is not a card id`);
  const made = core.createCard(input);
  if (!made.ok) return err(made.error);
  const unshowable = payloadShowProblem(made.value.exactPayload);
  if (unshowable !== null) return err(unshowable);
  return locked(sys, root, input.tenantId, () => submitLocked(sys, root, input, made.value, by));
}

function submitLocked(sys: System, root: string, input: core.CreateCardInput, card: DecisionCard, by: string): StoreResult<SubmitOutcome> {
  const all = loadAllCards(sys, root, input.tenantId);
  if (!all.ok) return err(all.error);
  const twin = all.value.find((c) => core.isDecidable(c, input.createdAt) && c.payloadHash === card.payloadHash && sameSource(c, input));
  if (twin !== undefined) return ok({ card: twin, deduplicated: true });
  if (all.value.some((c) => c.id === input.id)) return err(`card ${input.id} already exists`);
  const written = appendVersion(sys, root, card, 0, by, input.createdAt, null);
  return written.ok ? ok({ card: written.value, deduplicated: false }) : err(written.error);
}

/**
 * THE ISSUE, NOT THE PAYLOAD (design §4). Two cards are about the same decision when they have the same kind,
 * project, source phase and source rule. A producer that re-raises an issue either finds its waiting card,
 * identical in payload and source, and leaves it, or the card is voided and one new card is issued. Both
 * happen under one lock, so a re-raise can never leave two waiting cards for one issue.
 */
function issueKeyOf(c: { readonly kind: string; readonly project: string; readonly sourceRef: { readonly phaseId?: string; readonly ruleId?: string } }): string {
  return core.canonicalJson({ kind: c.kind, project: c.project, phaseId: c.sourceRef.phaseId ?? null, ruleId: c.sourceRef.ruleId ?? null });
}

export interface RaiseOutcome {
  readonly card: DecisionCard;
  /** True when an identical waiting card was already there, so nothing new was written. */
  readonly deduplicated: boolean;
  /** Waiting cards of the same issue that were voided because what they described changed. */
  readonly voided: readonly string[];
}

/**
 * A producer raises an issue. Identical waiting card: returned, nothing written. Changed waiting card of the
 * same issue: voided (`void` is recorded, with the reason), then the new card is issued. VOID FIRST, THEN ISSUE:
 * a failure between the two leaves no waiting card for the issue, and the next raise issues it again; the
 * other order could leave two waiting cards for one decision.
 */
export function raiseCard(sys: System, root: string, input: core.CreateCardInput, by: string): StoreResult<RaiseOutcome> {
  const bad = tenantProblem(input.tenantId);
  if (bad !== null) return err(bad);
  if (!CARD_ID.test(input.id)) return err(`'${input.id.slice(0, 64)}' is not a card id`);
  const made = core.createCard(input);
  if (!made.ok) return err(made.error);
  const unshowable = payloadShowProblem(made.value.exactPayload);
  if (unshowable !== null) return err(unshowable);
  return locked(sys, root, input.tenantId, () => raiseLocked(sys, root, input, made.value, by));
}

function raiseLocked(sys: System, root: string, input: core.CreateCardInput, card: DecisionCard, by: string): StoreResult<RaiseOutcome> {
  const all = loadAllCards(sys, root, input.tenantId);
  if (!all.ok) return err(all.error);
  const issue = issueKeyOf(card);
  const same = all.value.filter((c) => c.state === 'waiting' && core.isDecidable(c, input.createdAt) && issueKeyOf(c) === issue);
  const twin = same.find((c) => c.payloadHash === card.payloadHash && sameSource(c, input));
  if (twin !== undefined) return ok({ card: twin, deduplicated: true, voided: [] });
  if (all.value.some((c) => c.id === input.id)) return err(`card ${input.id} already exists`);
  const voided: string[] = [];
  for (const old of same) {
    const history = loadCardHistory(sys, root, input.tenantId, old.id);
    if (!history.ok) return err(history.error);
    const next = core.voidCard(old);
    if (!next.ok) return err(next.error);
    const written = appendVersion(sys, root, next.value, history.value.versions.length, by, input.createdAt, 'replaced: what this card described changed');
    if (!written.ok) return err(written.error);
    voided.push(old.id);
  }
  const written = appendVersion(sys, root, card, 0, by, input.createdAt, null);
  return written.ok ? ok({ card: written.value, deduplicated: false, voided }) : err(written.error);
}

/** Move every waiting card past its expiry to `expired`. Nothing else happens: silence is not approval. */
export function expireDueCards(sys: System, root: string, tenantId: string, nowIso: string, by: string): StoreResult<readonly DecisionCard[]> {
  return locked(sys, root, tenantId, () => expireLocked(sys, root, tenantId, nowIso, by));
}

function expireLocked(sys: System, root: string, tenantId: string, askedAt: string, by: string): StoreResult<readonly DecisionCard[]> {
  const all = loadAllCards(sys, root, tenantId);
  if (!all.ok) return err(all.error);
  const nowIso = timeAfterChecks(sys, askedAt);
  const expired: DecisionCard[] = [];
  for (const c of all.value) {
    if ((c.state !== 'waiting' && c.state !== 'approved') || !core.isExpired(c, nowIso)) continue;
    const history = loadCardHistory(sys, root, tenantId, c.id);
    if (!history.ok) return err(history.error);
    const approved = c.state === 'approved';
    const next = approved ? core.lapseApproval(c, nowIso) : core.expireCard(c, nowIso);
    if (!next.ok) return err(next.error);
    const written = appendVersion(sys, root, next.value, history.value.versions.length, by, nowIso, approved ? LAPSED : 'expired with no decision; nothing was done');
    if (!written.ok) return err(written.error);
    expired.push(written.value);
  }
  return ok(expired);
}

export interface StoredDecision {
  readonly cardId: string;
  readonly action: DecisionAction;
  /** The card version the decider was shown: if the card moved since, nothing is decided. */
  readonly shownVersion: number;
  /** The payload fingerprint the decider was shown. */
  readonly shownPayloadHash: string;
  /** The hash of the whole card version the decider was shown. */
  readonly shownCardHash: string;
  readonly by: string;
  readonly at: string;
  readonly opts?: core.DecideCardOptions;
}

/**
 * Decide one card. Exactly one: there is no bulk path, so money is never decided in a batch. An expired
 * card is recorded as expired and refused. The decision binds to the version and the fingerprint that
 * were shown.
 *
 * TRUST BOUNDARY (Codex review round 5, F1): this is an in-process seam, not an authorisation. The owner is
 * proved by `inbox decide` (an interactive terminal, the retyped code, the second confirmations), and that
 * command is the only module allowed to import this function (a test holds it). Code running inside this
 * process could equally write the store's files, so a check here that trusts what the caller passes would
 * add nothing; a forged decision is caught by the provenance checks on read and by the committed history.
 */
export function decideStoredCard(sys: System, root: string, tenantId: string, d: StoredDecision): StoreResult<DecisionCard> {
  return locked(sys, root, tenantId, () => decideLocked(sys, root, tenantId, d));
}

function decideLocked(sys: System, root: string, tenantId: string, asked: StoredDecision): StoreResult<DecisionCard> {
  const whole = loadAllCards(sys, root, tenantId);
  if (!whole.ok) return err(whole.error);
  const history = loadCardHistory(sys, root, tenantId, asked.cardId);
  if (!history.ok) return err(history.error);
  const d: StoredDecision = { ...asked, at: timeAfterChecks(sys, asked.at) };
  const { current, versions } = history.value;
  if (versions.length !== d.shownVersion || current.payloadHash !== d.shownPayloadHash || core.cardVersionHash(current) !== d.shownCardHash) {
    return err(`card ${d.cardId} changed after it was shown; nothing was decided. Look at it again.`);
  }
  if (current.state === 'waiting' && core.isExpired(current, d.at)) {
    const expired = core.expireCard(current, d.at);
    if (expired.ok) appendVersion(sys, root, expired.value, versions.length, 'inbox', d.at, 'expired with no decision; nothing was done');
    return err(`card ${d.cardId} has expired; nothing was done`);
  }
  const decided = core.decideCard(current, d.action, d.by, d.at, d.opts ?? {});
  if (!decided.ok) return err(decided.error);
  const detail = d.action === 'feedback' ? 'returned with feedback' : null;
  return appendVersion(sys, root, decided.value, versions.length, d.by, d.at, detail);
}

/**
 * THE EXECUTION CHECK (design §3.2, §11 Exactness). An executor calls this with the payload it is about
 * to carry out, before it does anything. It passes only for an approved card whose approved fingerprint
 * equals the fingerprint of that payload. On a mismatch the card is voided, recorded, and refused: it
 * is never carried out, and a new card must be issued.
 */
/** Any failure while comparing (Codex review round 14, F1) is a mismatch: the card is voided, never left standing. */
function safeCheck(card: DecisionCard, payload: ExactPayload): StoreResult<unknown> {
  try {
    return core.checkExecutable(card, payload);
  } catch {
    return err('what was about to be carried out could not be compared with what was approved; it is not carried out');
  }
}

/** What the executor holds: the exact payload, or the reason it could not be read exactly (a mismatch). */
/**
 * THE MARKER IS A SYMBOL (Codex review round 13, F1): no JSON file can carry a symbol key, so a payload an
 * executor supplies can never pass itself off as "could not be read", whatever keys it holds.
 */
export const UNREADABLE: unique symbol = Symbol('inbox-unreadable-payload');
export type HeldPayload = ExactPayload | { readonly [UNREADABLE]: string };
export const unreadablePayload = (reason: string): HeldPayload => ({ [UNREADABLE]: String(reason).slice(0, 300) });

export function executionCheck(sys: System, root: string, tenantId: string, cardId: string, payload: HeldPayload, by: string, at: string): StoreResult<DecisionCard> {
  return locked(sys, root, tenantId, () => executionLocked(sys, root, tenantId, cardId, payload, by, at));
}

function executionLocked(sys: System, root: string, tenantId: string, cardId: string, payload: HeldPayload, by: string, askedAt: string): StoreResult<DecisionCard> {
  const whole = loadAllCards(sys, root, tenantId);
  if (!whole.ok) return err(whole.error);
  const history = loadCardHistory(sys, root, tenantId, cardId);
  if (!history.ok) return err(history.error);
  const at = timeAfterChecks(sys, askedAt);
  const { current, versions } = history.value;
  // AN APPROVAL DOES NOT OUTLIVE ITS CARD (Codex review F1, design §8): past its expiry an approved card is
  // not carried out, whatever the payload. Nothing is written; the owner decides a new card.
  if (core.isExpired(current, at)) {
    const refusal = `card ${cardId} expired at ${core.expiryShown(current)} before it was carried out; nothing was done. A new card must be issued.`;
    if (current.state !== 'approved') return err(refusal);
    // The lapse is RECORDED, not only refused (Codex review round 2, F2).
    const lapsed = core.lapseApproval(current, at);
    if (!lapsed.ok) return err(refusal);
    const written = appendVersion(sys, root, lapsed.value, versions.length, by, at, LAPSED);
    return err(written.ok ? refusal : `${refusal} (and recording the lapse failed: ${written.error})`);
  }
  const checked = typeof payload !== 'object' || payload === null || Array.isArray(payload)
    ? ({ ok: false, error: 'what was about to be carried out is not a payload; it is not carried out' } as const)
    : UNREADABLE in payload ? ({ ok: false, error: `${String(payload[UNREADABLE])}; it is not carried out` } as const) : safeCheck(current, payload as ExactPayload);
  if (checked.ok) return ok(current);
  if (current.state === 'approved' && current.decision !== null) {
    const voided = core.voidCard(current);
    if (voided.ok) {
      const written = appendVersion(sys, root, voided.value, versions.length, by, at, 'what was about to be carried out is not what was approved');
      if (!written.ok) return err(`${checked.error} (and recording the void failed: ${written.error})`);
    }
  }
  return err(checked.error);
}

/** Record what happened when an approved card was carried out. A failure is recorded, never retried here. */
export function recordStoredExecution(sys: System, root: string, tenantId: string, cardId: string, succeeded: boolean, receipt: string, by: string, at: string): StoreResult<DecisionCard> {
  return locked(sys, root, tenantId, () => recordLocked(sys, root, tenantId, cardId, succeeded, receipt, by, at));
}

function recordLocked(sys: System, root: string, tenantId: string, cardId: string, succeeded: boolean, receipt: string, by: string, askedAt: string): StoreResult<DecisionCard> {
  const whole = loadAllCards(sys, root, tenantId);
  if (!whole.ok) return err(whole.error);
  const history = loadCardHistory(sys, root, tenantId, cardId);
  if (!history.ok) return err(history.error);
  const at = timeAfterChecks(sys, askedAt);
  // AN OUTCOME REPORTED AFTER THE APPROVAL LAPSED (Codex review round 3, F2) does not mark the card done: the
  // lapse is recorded, and what the executor reported is kept in that record, so a real send is never erased.
  const current = history.value.current;
  if (current.state === 'approved' && core.isExpired(current, at)) {
    const lapsed = core.lapseApproval(current, at);
    if (!lapsed.ok) return err(lapsed.error);
    // The lapse and the late outcome are TWO versions (Codex review round 13, F2), the same shape as when the
    // sweep lapsed it first, so a second, contradictory outcome is refused either way.
    const lapse = appendVersion(sys, root, lapsed.value, history.value.versions.length, by, at, LAPSED);
    if (!lapse.ok) return err(lapse.error);
    const detail = `an outcome was reported after the approval lapsed (${succeeded ? 'done' : 'failed'}): ${receipt}`.slice(0, 500);
    const written = appendVersion(sys, root, lapse.value, history.value.versions.length + 1, by, at, detail);
    if (!written.ok) return err(written.error);
    return err(`card ${cardId} expired at ${core.expiryShown(current)} before this was recorded; the approval lapsed and the reported outcome is kept in its record`);
  }
  // THE SWEEP GOT THERE FIRST (Codex review round 12, F2): the approval already lapsed, but the executor reports
  // what it did (its check passed before the expiry). The report is kept, once, as the lapsed card's record.
  const versions = history.value.versions;
  if (current.state === 'expired' && current.decision?.action === 'approve') {
    if (versions[versions.length - 2]?.state !== 'approved') return err(`card ${cardId} already has an outcome recorded after its approval lapsed`);
    const detail = `an outcome was reported after the approval lapsed (${succeeded ? 'done' : 'failed'}): ${receipt}`.slice(0, 500);
    const written = appendVersion(sys, root, current, versions.length, by, at, detail);
    if (!written.ok) return err(written.error);
    return err(`card ${cardId} expired at ${core.expiryShown(current)} before this was recorded; the approval lapsed and the reported outcome is kept in its record`);
  }
  const next = core.recordExecution(history.value.current, succeeded);
  if (!next.ok) return err(next.error);
  const recorded = appendVersion(sys, root, next.value, history.value.versions.length, by, at, receipt.slice(0, 500));
  // THE EXPIRY PASSED DURING THE WRITE'S OWN CHECKS (Codex review round 14, F2): the outcome is not dropped. The
  // lapse and the reported outcome are recorded as when the expiry had passed before, so nothing real is erased.
  if (!recorded.ok && current.state === 'approved' && core.isExpired(current, sys.now())) {
    const late = sys.now();
    const lapsed = core.lapseApproval(current, late);
    if (!lapsed.ok) return err(lapsed.error);
    const lapse = appendVersion(sys, root, lapsed.value, versions.length, by, late, LAPSED);
    if (!lapse.ok) return err(`${recorded.error} (and recording the lapse failed: ${lapse.error})`);
    const detail = `an outcome was reported after the approval lapsed (${succeeded ? 'done' : 'failed'}): ${receipt}`.slice(0, 500);
    const kept = appendVersion(sys, root, lapse.value, versions.length + 1, by, late, detail);
    if (!kept.ok) return err(`${recorded.error} (and keeping the reported outcome failed: ${kept.error})`);
    return err(`card ${cardId} expired at ${core.expiryShown(current)} while this was being recorded; the approval lapsed and the reported outcome is kept in its record`);
  }
  return recorded;
}

/** A producer voids a waiting card whose underlying thing changed; a new card must be issued. */
export function voidStoredCard(sys: System, root: string, tenantId: string, cardId: string, reason: string, by: string, at: string): StoreResult<DecisionCard> {
  return locked(sys, root, tenantId, () => voidLocked(sys, root, tenantId, cardId, reason, by, at));
}

function voidLocked(sys: System, root: string, tenantId: string, cardId: string, reason: string, by: string, askedAt: string): StoreResult<DecisionCard> {
  const whole = loadAllCards(sys, root, tenantId);
  if (!whole.ok) return err(whole.error);
  const history = loadCardHistory(sys, root, tenantId, cardId);
  if (!history.ok) return err(history.error);
  const at = timeAfterChecks(sys, askedAt);
  const next = core.voidCard(history.value.current);
  if (!next.ok) return err(next.error);
  return appendVersion(sys, root, next.value, history.value.versions.length, by, at, reason.slice(0, 500));
}
