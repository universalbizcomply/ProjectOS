/**
 * Decision inbox Phase 2: the store and the `inbox` command (docs/decision-inbox-design.md §10 Phase 2, §11).
 *
 * Exit criterion: the owner can clear a seeded day's cards from the terminal. Around it: the batch order,
 * dedupe, plain English at entry, tenant isolation, owner-only decisions at a terminal bound to the card
 * shown, second confirmations, expiry, the execution check voiding a changed payload, the outcome record,
 * and an append-only store whose every read is checked.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { inbox as core } from '@projectos/core';
import { HELP, readOnlyUnderPlatformStop, run as cli } from '../src/cli.js';
import type { CommandContext, CommandResult } from '../src/context.js';
import { inbox, inboxDecisionClaimOf, newCardId, type InboxCommandDeps } from '../src/commands/inbox.js';
import { auditDir, cardDir, decideStoredCard, executionCheck, inexactNumberIn, loadAllCards, nestingDepthOf, recordStoredExecution, loadCardHistory, readAudit, submitCard } from '../src/inboxStore.js';
import type { OwnerTerminal } from '../src/memory/ownerTerminalVerifier.js';
import type { System } from '../src/system.js';

const ROOT = '/work/rbt';
const T0 = Date.UTC(2026, 11, 21, 9, 0, 0);

interface World {
  readonly files: Map<string, string>;
  readonly writes: string[];
  readonly sys: System;
  readonly ctx: CommandContext;
  readonly clock: { ms: number };
  /** What `git diff --name-status HEAD -- .projectops/inbox` answers; null: git fails. */
  readonly git: { status: string | null; log: string | null; tree: string | null };
}

/** The id git gives a file's content (a blob), as `git hash-object` reports it for LF text. */
const gitBlob = (content: string): string => createHash('sha1').update(`blob ${Buffer.byteLength(content)}\0`).update(content).digest('hex');
/** What `git ls-tree -r HEAD` lists for these committed paths, with the content each had when committed. */
const committedTree = (w: World, paths: readonly string[], content: (p: string) => string = (p) => w.files.get(`${ROOT}/${p}`) ?? ''): string =>
  paths.map((p) => `100644 blob ${gitBlob(content(p))}\t${p}\n`).join('');

function world(): World {
  const files = new Map<string, string>();
  const writes: string[] = [];
  const clock = { ms: T0 };
  const git: World['git'] = { status: '', log: '', tree: '' };
  const children = (path: string): readonly string[] => {
    const prefix = `${path}/`;
    return [...new Set([...files.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length).split('/')[0] ?? ''))].filter((n) => n !== '');
  };
  const sys: System = {
    cwd: () => ROOT,
    now: () => new Date(clock.ms).toISOString(),
    readText: (p) => files.get(p) ?? null,
    writeText: (p, c) => {
      writes.push(p);
      files.set(p, c);
    },
    exists: (p) => files.has(p) || children(p).length > 0,
    listDir: (p) => children(p),
    renameFile: () => false,
    createExclusive: (p, c) => {
      if (files.has(p)) return false;
      writes.push(p);
      files.set(p, c);
      return true;
    },
    removeFile: (p) => {
      writes.push(`rm ${p}`);
      files.delete(p);
      return true;
    },
    exec: (cmd, args) => {
      if (cmd === 'git' && args.includes('hash-object')) {
        const paths = args.slice(args.indexOf('--') + 1);
        return { code: 0, stdout: paths.map((p) => gitBlob(files.get(`${ROOT}/${p}`) ?? '')).join('\n') + '\n', stderr: '' };
      }
      if (cmd !== 'git' || !args.includes('.projectops/inbox')) return { code: 1, stdout: '', stderr: 'no other exec in this test' };
      const answer = args.includes('--name-status') ? git.status : args.includes('log') && args.includes('--diff-filter=a') ? git.log : args.includes('ls-tree') ? git.tree : undefined;
      if (answer === undefined) return { code: 1, stdout: '', stderr: 'no other git call in this test' };
      return answer === null ? { code: 128, stdout: '', stderr: 'not a git repository' } : { code: 0, stdout: answer, stderr: '' };
    },
  };
  return { files, writes, sys, ctx: { sys, root: ROOT } as unknown as CommandContext, clock, git };
}

/** A terminal that answers each prompt with the code it shows, or with what a test scripts. */
function terminal(answers: ((prompt: string) => string | null)[] = []): OwnerTerminal & { prompts: string[] } {
  const prompts: string[] = [];
  return {
    stdinIsTTY: true,
    stdoutIsTTY: true,
    prompts,
    ask: (prompt: string) => {
      prompts.push(prompt);
      const next = answers.shift();
      return next === undefined ? retypeCode(prompt) : next(prompt);
    },
  };
}
const retypeCode = (prompt: string): string | null => /Retype the code ([0-9a-f]{12}) exactly/.exec(prompt)?.[1] ?? null;
const NO_TERMINAL: OwnerTerminal = { stdinIsTTY: false, stdoutIsTTY: true, ask: () => 'anything' };

let ids = 0;
function deps(tenant = 'rbt', term: OwnerTerminal = terminal()): Partial<InboxCommandDeps> {
  return {
    identity: () => ({ tenant, project: 'jd-testing' }),
    terminal: () => term,
    newId: () => `card_${String((ids += 1)).padStart(8, '0')}`,
  };
}

const run = (w: World, argv: readonly string[], d: Partial<InboxCommandDeps> = deps()): CommandResult => {
  const positionals = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && (argv[i - 1] ?? '').startsWith('--') && !(argv[i - 1] ?? '').startsWith('--history')));
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i] as string;
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[a.slice(2)] = next;
      i += 1;
    } else flags[a.slice(2)] = true;
  }
  return inbox(w.ctx, flags, positionals, d);
};
const text = (r: CommandResult): string => r.lines.join('\n');

const message = (n: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  project: 'jd-testing',
  employee: 'jd-testing-coordinator',
  category: 'client',
  kind: 'send-message',
  what: `Send this reply to client ${n} about Thursday.`,
  why: 'They asked to move the test this morning.',
  cost: { amountPence: 0, display: '£0' },
  risk: 'low',
  reversible: true,
  exactPayload: { type: 'message', channel: 'whatsapp', recipientDisplay: `Client ${n}`, body: `Hi, no problem moving Thursday (${n}).` },
  sourceRef: { ruleId: 'jd-rule-4', evidenceRefs: [`thread-${n}`] },
  ...over,
});
const payment = (pence: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  project: 'jd-testing',
  employee: 'jd-testing-bookkeeper',
  category: 'money',
  kind: 'payment',
  what: 'Pay the venue for the December tests.',
  why: 'The invoice is due on Friday.',
  cost: { amountPence: pence, display: core.formatPounds(pence) },
  risk: 'medium',
  reversible: false,
  exactPayload: { type: 'payment', amountPence: pence, payeeDisplay: 'Venue Ltd' },
  sourceRef: { evidenceRefs: [`invoice-${pence}`] },
  ...over,
});
const internal = (n: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  project: 'projectos',
  employee: 'projectos-steward',
  category: 'internal',
  kind: 'action',
  what: `Restart the signed-out work seat number ${n}.`,
  why: 'Work is paused until it is signed in again.',
  cost: { amountPence: 0, display: '£0' },
  risk: 'low',
  reversible: true,
  exactPayload: { type: 'action', summary: `Sign in seat ${n} again and resume the paused work.` },
  sourceRef: { evidenceRefs: [`seat-${n}`] },
  ...over,
});

function seed(w: World, cards: readonly Record<string, unknown>[], d: Partial<InboxCommandDeps> = deps()): CommandResult {
  w.files.set(`${ROOT}/cards.json`, JSON.stringify(cards));
  return run(w, ['create', '--file', 'cards.json'], d);
}
const idsIn = (r: CommandResult): string[] => [...text(r).matchAll(/(?:ADDED|SAME AS) (card_[0-9a-z]+)/g)].map((m) => m[1] as string);

describe('the CLI knows the inbox', () => {
  it('lists it in help and lets only its reads through an emergency stop', () => {
    expect(HELP.some((l) => l.includes('inbox [list|show|create|decide|expire|check|record|observe]'))).toBe(true);
    for (const sub of [undefined, 'list', 'show']) expect(readOnlyUnderPlatformStop('inbox', sub === undefined ? [] : [sub], {})).toBe(true);
    for (const sub of ['create', 'decide', 'expire', 'check', 'record', 'observe']) expect(readOnlyUnderPlatformStop('inbox', [sub], {})).toBe(false);
  });

  it('refuses a checkout the tenant registry does not name, and reads nothing', () => {
    const w = world();
    const r = run(w, ['list'], { ...deps(), identity: () => ({ cause: 'not-registered' }) });
    expect(r.code).toBe(2);
    expect(text(r)).toContain('does not name this checkout');
    expect(w.writes).toEqual([]);
  });

  it('refuses an unknown subcommand with the usage', () => {
    const r = run(world(), ['erase']);
    expect(r.code).toBe(1);
    expect(text(r)).toContain('Usage:');
  });

  it('makes card ids sortable by time', () => {
    const a = newCardId(new Date(T0).toISOString());
    const b = newCardId(new Date(T0 + 1000).toISOString());
    expect(a).toMatch(/^card_[0-9a-z]+$/);
    expect(a.slice(0, 15) < b.slice(0, 15)).toBe(true);
  });
});

describe('creating cards (a producer)', () => {
  it('adds cards, and the batch is money first (largest first), then client, then internal, with one plain header', () => {
    const w = world();
    const r = seed(w, [internal(1), message(1), payment(9000), message(2), payment(15000)]);
    expect(r.code).toBe(0);
    expect(text(r)).toContain('5 of 5 accepted.');
    const list = run(w, ['list']);
    expect(list.code).toBe(0);
    const out = text(list);
    expect(out).toContain('5 decisions. 2 payments totalling £240.00. About 4 minutes.');
    const order = [...out.matchAll(/^\d+\. (Payment|Message to a client|Internal): (.*)$/gm)].map((m) => `${m[1]}`);
    expect(order).toEqual(['Payment', 'Payment', 'Message to a client', 'Message to a client', 'Internal']);
    expect(out.indexOf('£150.00')).toBeLessThan(out.indexOf('£90.00'));
    expect(out).toContain('This cannot be undone.');
    expect(out).toContain('Payments are decided one at a time.');
  });

  it('dedupes: the same card raised ten times is one waiting card (design §11 Dedupe)', () => {
    const w = world();
    for (let i = 0; i < 10; i += 1) seed(w, [internal(7)]);
    const all = loadAllCards(w.sys, ROOT, 'rbt');
    expect(all.ok && all.value.length).toBe(1);
  });

  it('refuses jargon at entry, and the card never reaches the owner (design §11 Plain English)', () => {
    const w = world();
    const r = seed(w, [message(1, { what: 'Retry the webhook payload for the client.' })]);
    expect(r.code).toBe(2);
    expect(text(r)).toMatch(/jargon "webhook"|jargon "payload"/);
    expect(run(w, ['list']).lines).toContain('Nothing needs you today.');
  });

  it('refuses a payment that is not a money card, a card for another tenant, and unknown fields', () => {
    const w = world();
    const r = seed(w, [
      message(1, { exactPayload: { type: 'payment', amountPence: 100, payeeDisplay: 'X' } }),
      message(2, { tenantId: 'someone-else' }),
      message(3, { secretField: 'x' }),
      message(4, { exactPayload: { type: 'message', body: 'hi', script: 'x' } }),
    ]);
    expect(text(r)).toContain('0 of 4 accepted.');
    expect(text(r)).toContain('never bundled into another category');
    expect(text(r)).toContain('cards never cross tenants');
    expect(text(r)).toContain('fields the inbox does not know: secretField');
    expect(text(r)).toContain('exactPayload has fields the inbox does not know: script');
  });

  it('keeps tenants apart: another tenant sees none of these cards and cannot open one (D4)', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    expect(text(run(w, ['list'], deps('other-tenant')))).toContain('Nothing needs you today.');
    const show = run(w, ['show', '--id', id as string], deps('other-tenant'));
    expect(show.code).toBe(2);
    expect(text(show)).toContain(`there is no card ${id as string}`);
  });
});

describe('deciding: the owner, at a terminal, one card', () => {
  it('refuses with no terminal, and writes nothing', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    const before = w.writes.length;
    const r = run(w, ['decide', '--id', id as string, '--action', 'approve'], deps('rbt', NO_TERMINAL));
    expect(r.code).toBe(2);
    expect(text(r)).toContain('interactive terminal');
    expect(w.writes.length).toBe(before);
  });

  it('refuses a wrong code, and writes nothing', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    const before = w.writes.length;
    const r = run(w, ['decide', '--id', id as string, '--action', 'approve'], deps('rbt', terminal([() => 'not-the-code'])));
    expect(r.code).toBe(2);
    expect(text(r)).toContain('not the code for this card');
    expect(w.writes.length).toBe(before);
  });

  it('shows the exact message in full before asking, and approval binds to its fingerprint', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    const term = terminal();
    const r = run(w, ['decide', '--id', id as string, '--action', 'approve'], deps('rbt', term));
    expect(r.code).toBe(0);
    expect(term.prompts[0]).toContain('| Hi, no problem moving Thursday (1).');
    expect(term.prompts[0]).toContain('APPROVE THIS (owner only, one card)');
    const h = loadCardHistory(w.sys, ROOT, 'rbt', id as string);
    expect(h.ok).toBe(true);
    if (!h.ok) return;
    expect(h.value.versions.length).toBe(2);
    expect(h.value.current.state).toBe('approved');
    expect(h.value.current.decision?.payloadHashApproved).toBe(h.value.current.payloadHash);
    expect(h.value.current.decision?.by).toBe('owner-terminal');
    expect(text(r)).toContain('not who it was');
  });

  it('binds the code to the action: a code for approve does not decide not-approve', () => {
    const claimFor = (action: 'approve' | 'not-approve') =>
      inboxDecisionClaimOf({ action, tenant: 'rbt', project: 'jd-testing', root: ROOT, cardId: 'card_x00001', cardVersion: 1, payloadHash: 'sha256:x', cardHash: 'sha256:y', feedbackText: null });
    expect(claimFor('approve').claimHash).not.toBe(claimFor('not-approve').claimHash);
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    const approveCode = inboxDecisionClaimOf({ action: 'approve', tenant: 'rbt', project: 'jd-testing', root: ROOT, cardId: id as string, cardVersion: 1, payloadHash: (loadCardHistory(w.sys, ROOT, 'rbt', id as string) as { ok: true; value: { current: { payloadHash: string } } }).value.current.payloadHash, cardHash: core.cardVersionHash((loadCardHistory(w.sys, ROOT, 'rbt', id as string) as { ok: true; value: { current: core.DecisionCard } }).value.current), feedbackText: null }).claimHash.slice(0, 12);
    const r = run(w, ['decide', '--id', id as string, '--action', 'not-approve'], deps('rbt', terminal([() => approveCode])));
    expect(r.code).toBe(2);
  });

  it('asks a payment to be confirmed by retyping the amount (design §3.3)', () => {
    const w = world();
    const [id] = idsIn(seed(w, [payment(75000)]));
    const wrong = run(w, ['decide', '--id', id as string, '--action', 'approve'], deps('rbt', terminal([retypeCode, () => '7500.00'])));
    expect(wrong.code).toBe(2);
    expect(text(wrong)).toContain('second confirmation was not given');
    const term = terminal([retypeCode, () => '750.00', () => 'cannot be undone']);
    const right = run(w, ['decide', '--id', id as string, '--action', 'approve'], deps('rbt', term));
    expect(right.code).toBe(0);
    expect(term.prompts[1]).toContain('Approve paying £750.00?');
    expect(term.prompts[2]).toContain('This cannot be undone.');
  });

  it('asks an irreversible card to be confirmed in words (design §3.4)', () => {
    const w = world();
    const [id] = idsIn(seed(w, [internal(1, { reversible: false })]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve'], deps('rbt', terminal([retypeCode, () => 'yes']))).code).toBe(2);
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve'], deps('rbt', terminal([retypeCode, () => 'cannot be undone']))).code).toBe(0);
  });

  it('records not-approve, and feedback with its words; a decided card cannot be decided again', () => {
    const w = world();
    const [a, b] = idsIn(seed(w, [message(1), message(2)]));
    expect(run(w, ['decide', '--id', a as string, '--action', 'not-approve']).code).toBe(0);
    expect(run(w, ['decide', '--id', b as string, '--action', 'feedback']).code).toBe(1);
    expect(run(w, ['decide', '--id', b as string, '--action', 'feedback', '--feedback', 'Offer Friday morning instead.']).code).toBe(0);
    const hb = loadCardHistory(w.sys, ROOT, 'rbt', b as string);
    expect(hb.ok && hb.value.current.state).toBe('returned');
    expect(hb.ok && hb.value.current.decision?.feedbackText).toBe('Offer Friday morning instead.');
    const again = run(w, ['decide', '--id', a as string, '--action', 'approve']);
    expect(again.code).toBe(2);
    expect(text(again)).toContain('is rejected; only waiting cards are decided');
  });

  it('refuses a decision on a card that moved after it was shown', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    const h = loadCardHistory(w.sys, ROOT, 'rbt', id as string);
    if (!h.ok) throw new Error(h.error);
    const stale = decideStoredCard(w.sys, ROOT, 'rbt', { cardId: id as string, action: 'approve', shownVersion: 2, shownPayloadHash: h.value.current.payloadHash, shownCardHash: core.cardVersionHash(h.value.current), by: 'owner-terminal', at: new Date(T0).toISOString() });
    expect(stale.ok).toBe(false);
  });
});

describe('expiry: silence is not approval (design §11 Expiry)', () => {
  it('drops an expired card from the batch, refuses to decide it, and records it as expired when swept', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    w.clock.ms = T0 + 25 * 3_600_000; // a client card lives 24 hours
    expect(text(run(w, ['list']))).toContain('Nothing needs you today.');
    const d = run(w, ['decide', '--id', id as string, '--action', 'approve']);
    expect(d.code).toBe(2);
    expect(text(d)).toContain('has expired; nothing was done');
    const sweep = run(w, ['expire']);
    expect(text(sweep)).toContain(`EXPIRED ${id as string}: nothing was done.`);
    expect(text(run(w, ['expire']))).toContain('No card has reached its expiry.');
    const audit = readAudit(w.sys, ROOT, 'rbt');
    expect(audit.ok && audit.value.map((r) => r.event)).toEqual(['created', 'expired']);
    expect(text(run(w, ['check', '--id', id as string, '--payload', 'p.json']))).toContain('no file');
  });
});

describe('the execution check (design §3.2, §11 Exactness)', () => {
  function approved(w: World): string {
    const [id] = idsIn(seed(w, [message(1)]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(0);
    return id as string;
  }

  it('clears exactly what was approved', () => {
    const w = world();
    const id = approved(w);
    w.files.set(`${ROOT}/p.json`, JSON.stringify(message(1)['exactPayload']));
    const r = run(w, ['check', '--id', id, '--payload', 'p.json']);
    expect(r.code).toBe(0);
    expect(text(r)).toContain(`CLEAR ${id}`);
  });

  it('refuses a changed payload, voids the card and records why; it can never be carried out after', () => {
    const w = world();
    const id = approved(w);
    w.files.set(`${ROOT}/p.json`, JSON.stringify({ ...(message(1)['exactPayload'] as object), body: 'Hi, the price is now £900.' }));
    const r = run(w, ['check', '--id', id, '--payload', 'p.json']);
    expect(r.code).toBe(2);
    expect(text(r)).toContain('changed after approval; refusing to carry it out');
    const h = loadCardHistory(w.sys, ROOT, 'rbt', id);
    expect(h.ok && h.value.current.state).toBe('void');
    w.files.set(`${ROOT}/p.json`, JSON.stringify(message(1)['exactPayload']));
    expect(run(w, ['check', '--id', id, '--payload', 'p.json']).code).toBe(2);
    const audit = readAudit(w.sys, ROOT, 'rbt');
    expect(audit.ok && audit.value.map((x) => x.event)).toEqual(['created', 'approved', 'void']);
  });

  it('refuses a card that is not approved', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    w.files.set(`${ROOT}/p.json`, JSON.stringify(message(1)['exactPayload']));
    expect(run(w, ['check', '--id', id as string, '--payload', 'p.json']).code).toBe(2);
  });

  it('records done or failed once, and only for an approved card', () => {
    const w = world();
    const id = approved(w);
    expect(run(w, ['record', '--id', id, '--outcome', 'done', '--receipt', 'message 4417 sent']).code).toBe(0);
    expect(run(w, ['record', '--id', id, '--outcome', 'failed', '--receipt', 'again']).code).toBe(2);
    const audit = readAudit(w.sys, ROOT, 'rbt');
    expect(audit.ok && audit.value[2]?.detail).toBe('message 4417 sent');
  });
});

describe('the store is append-only, and every read is checked (design §7)', () => {
  function decidedWorld(): { w: World; id: string } {
    const w = world();
    const [id] = idsIn(seed(w, [message(1), internal(2)]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'not-approve']).code).toBe(0);
    return { w, id: id as string };
  }

  it('never overwrites: a version or an audit record that exists cannot be written again', () => {
    const { w, id } = decidedWorld();
    expect(w.sys.createExclusive(`${cardDir(ROOT, 'rbt', id)}/0001.json`, '{}')).toBe(false);
    expect(w.sys.createExclusive(`${auditDir(ROOT, 'rbt')}/000001.json`, '{}')).toBe(false);
  });

  it('refuses everything when a stored payload is edited', () => {
    const { w, id } = decidedWorld();
    const path = `${cardDir(ROOT, 'rbt', id)}/0001.json`;
    const card = JSON.parse(w.files.get(path) as string) as Record<string, unknown>;
    w.files.set(path, JSON.stringify({ ...card, exactPayload: { type: 'message', body: 'something else' } }));
    const r = run(w, ['list']);
    expect(r.code).toBe(2);
    expect(text(r)).toContain('no longer matches its fingerprint');
  });

  it('refuses when a decision is rewritten in place (state changed without its record)', () => {
    const { w, id } = decidedWorld();
    const path = `${cardDir(ROOT, 'rbt', id)}/0002.json`;
    const card = JSON.parse(w.files.get(path) as string) as Record<string, unknown>;
    w.files.set(path, JSON.stringify({ ...card, state: 'approved' }));
    expect(text(run(w, ['list']))).toMatch(/does not match its audit record|a decision the owner's terminal did not make/);
  });

  it('refuses when an audit record is removed, or a version is removed', () => {
    const a = decidedWorld();
    a.w.files.delete(`${auditDir(ROOT, 'rbt')}/000002.json`);
    expect(run(a.w, ['list']).code).toBe(2);
    const b = decidedWorld();
    b.w.files.delete(`${cardDir(ROOT, 'rbt', b.id)}/0002.json`);
    expect(text(run(b.w, ['list']))).toContain('versions but');
  });

  it('refuses a changed fixed field in a later version', () => {
    const { w, id } = decidedWorld();
    const path = `${cardDir(ROOT, 'rbt', id)}/0002.json`;
    const card = JSON.parse(w.files.get(path) as string) as Record<string, unknown>;
    w.files.set(path, JSON.stringify({ ...card, what: 'Something the owner never saw.' }));
    expect(text(run(w, ['list']))).toContain('changed its what');
  });

  it('shows a card with its whole history', () => {
    const { w, id } = decidedWorld();
    const out = text(run(w, ['show', '--id', id]));
    expect(out).toContain('State: rejected (version 2)');
    expect(out).toMatch(/000001 .* created by producer:jd-testing-coordinator/);
    expect(out).toMatch(/000003 .* rejected by owner-terminal/);
  });

  it('a store write that loses the race writes nothing', () => {
    const w = world();
    const input: core.CreateCardInput = {
      id: 'card_race00001', tenantId: 'rbt', project: 'p', employee: 'e', category: 'internal', kind: 'action',
      what: 'Check the paused work.', why: 'It stopped this morning.', cost: { amountPence: 0, display: '£0' }, risk: 'low', reversible: true,
      exactPayload: { type: 'action', summary: 'Look at the paused work.' }, sourceRef: { evidenceRefs: [] }, createdAt: new Date(T0).toISOString(),
    };
    w.files.set(`${auditDir(ROOT, 'rbt')}/000001.json`, 'taken');
    expect(submitCard(w.sys, ROOT, input, 'producer').ok).toBe(false);
    expect([...w.files.keys()].some((k) => k.includes('card_race00001'))).toBe(false);
  });
});

describe('Codex review round 1 findings, each pinned', () => {
  it('F1 (and round 2 F2): an approved card past its expiry is not carried out, whatever the payload, and the lapse is recorded once', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(0);
    w.clock.ms = T0 + 25 * 3_600_000;
    w.files.set(`${ROOT}/p.json`, JSON.stringify(message(1)['exactPayload']));
    const r = run(w, ['check', '--id', id as string, '--payload', 'p.json']);
    expect(r.code).toBe(2);
    expect(text(r)).toContain('before it was carried out; nothing was done');
    expect(run(w, ['check', '--id', id as string, '--payload', 'p.json']).code).toBe(2);
    const after = readAudit(w.sys, ROOT, 'rbt');
    expect(after.ok && after.value.map((x) => x.event)).toEqual(['created', 'approved', 'expired']);
    expect(after.ok && after.value[2]?.detail).toContain('the approval lapsed');
    const h = loadCardHistory(w.sys, ROOT, 'rbt', id as string);
    expect(h.ok && h.value.current.state).toBe('expired');
    expect(h.ok && h.value.current.decision?.action).toBe('approve');
  });

  it('F2: damage to ANOTHER card stops decisions, checks and records on every card', () => {
    const w = world();
    const [a, b] = idsIn(seed(w, [message(1), message(2)]));
    expect(run(w, ['decide', '--id', b as string, '--action', 'approve']).code).toBe(0);
    w.files.delete(`${cardDir(ROOT, 'rbt', b as string)}/0002.json`);
    const snapshot = (): string => JSON.stringify([...w.files.entries()].sort());
    const before = snapshot();
    const d = run(w, ['decide', '--id', a as string, '--action', 'approve']);
    expect(d.code).toBe(2);
    expect(text(d)).toContain(`card ${b as string} has 1 versions but 2 audit records`);
    expect(snapshot()).toBe(before);
    w.files.set(`${ROOT}/p.json`, JSON.stringify(message(2)['exactPayload']));
    const afterSeed = snapshot();
    expect(run(w, ['check', '--id', b as string, '--payload', 'p.json']).code).toBe(2);
    expect(run(w, ['record', '--id', b as string, '--outcome', 'done', '--receipt', 'r']).code).toBe(2);
    expect(snapshot()).toBe(afterSeed);
    expect(before).not.toContain(`${a as string}/0002.json`);
  });

  it('F3: an irreversible payment is asked the amount AND the words; the amount alone decides nothing', () => {
    const w = world();
    const [id] = idsIn(seed(w, [payment(1000)]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve'], deps('rbt', terminal([retypeCode, () => '10.00', () => 'yes']))).code).toBe(2);
    const h = loadCardHistory(w.sys, ROOT, 'rbt', id as string);
    expect(h.ok && h.value.current.state).toBe('waiting');
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve'], deps('rbt', terminal([retypeCode, () => '10.00', () => 'cannot be undone']))).code).toBe(0);
  });

  it('F4: a payload that cannot be shown in full is refused at entry', () => {
    const w = world();
    const long = 'x'.repeat(4001);
    const tall = Array.from({ length: 61 }, (_, i) => `line ${i}`).join('\n');
    const r = seed(w, [
      message(1, { exactPayload: { type: 'message', body: long } }),
      message(2, { exactPayload: { type: 'message', body: tall } }),
      internal(1, { exactPayload: { type: 'action', summary: 'Do it.', details: { note: 'y'.repeat(201) } } }),
      message(3, { exactPayload: { type: 'message', body: 'Hi.', recipientDisplay: 'Two\nlines' } }),
    ]);
    expect(text(r)).toContain('0 of 4 accepted.');
    expect(text(r)).toContain('must fit on screen in full');
    expect(text(r)).toContain('the detail note must be one line');
    expect(text(r)).toContain('recipientDisplay must be one line');
  });

  it('F5: an expiry that is not a time is refused at entry', () => {
    const w = world();
    const r = seed(w, [message(1, { expiresAt: 'next tuesday' })]);
    expect(text(r)).toContain('expiresAt is not a valid time');
  });

  it('F6: one writer at a time; a held lock refuses the second writer and writes nothing, and no lock is left behind', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    expect([...w.files.keys()].some((k) => k.endsWith('write.lock'))).toBe(false);
    const lock = `${ROOT}/.projectops/inbox/rbt/write.lock`;
    w.files.set(lock, '{}');
    const r = seed(w, [message(2)]);
    expect(text(r)).toContain('another inbox change is in progress');
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(2);
    w.files.delete(lock);
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(0);
    expect(w.files.has(lock)).toBe(false);
  });
});

describe('Codex review round 2 findings, each pinned', () => {
  it('F1/F4: a reversible payment of £500 or less needs only the code; above £500 it needs the amount too (design §3.3)', () => {
    const w = world();
    const [small, large] = idsIn(seed(w, [payment(50000, { reversible: true }), payment(50001, { reversible: true, exactPayload: { type: 'payment', amountPence: 50001, payeeDisplay: 'Venue Ltd' } })]));
    const t1 = terminal();
    expect(run(w, ['decide', '--id', small as string, '--action', 'approve'], deps('rbt', t1)).code).toBe(0);
    expect(t1.prompts.length).toBe(1);
    expect(run(w, ['decide', '--id', large as string, '--action', 'approve'], deps('rbt', terminal([retypeCode, () => 'wrong']))).code).toBe(2);
    const t2 = terminal([retypeCode, () => '500.01']);
    expect(run(w, ['decide', '--id', large as string, '--action', 'approve'], deps('rbt', t2)).code).toBe(0);
    expect(t2.prompts[1]).toContain('Approve paying £500.01?');
  });

  it('F2: the sweep records a lapsed approval as expired, and it can no longer be carried out', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(0);
    w.clock.ms = T0 + 25 * 3_600_000;
    expect(text(run(w, ['expire']))).toContain(`EXPIRED ${id as string}`);
    const audit = readAudit(w.sys, ROOT, 'rbt');
    expect(audit.ok && audit.value.map((x) => x.event)).toEqual(['created', 'approved', 'expired']);
    w.files.set(`${ROOT}/p.json`, JSON.stringify(message(1)['exactPayload']));
    expect(run(w, ['check', '--id', id as string, '--payload', 'p.json']).code).toBe(2);
    expect(run(w, ['record', '--id', id as string, '--outcome', 'done', '--receipt', 'r']).code).toBe(2);
  });

  it('F3: a rollback of committed records (the newest record and version both removed) is refused, as is a git that cannot answer', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'not-approve']).code).toBe(0);
    w.files.delete(`${auditDir(ROOT, 'rbt')}/000002.json`);
    w.files.delete(`${cardDir(ROOT, 'rbt', id as string)}/0002.json`);
    w.git.status = `D\t.projectops/inbox/rbt/audit/000002.json\nD\t.projectops/inbox/rbt/cards/${id as string}/0002.json\n`;
    const list = run(w, ['list']);
    expect(list.code).toBe(2);
    expect(text(list)).toContain('a committed inbox record was changed or removed');
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(2);
    w.git.status = 'M\t.projectops/inbox/rbt/audit/000001.json\n';
    expect(run(w, ['list']).code).toBe(2);
    w.git.status = 'A\t.projectops/inbox/rbt/audit/000003.json\n';
    expect(run(w, ['list']).code).toBe(0);
    w.git.status = null;
    expect(text(run(w, ['list']))).toContain('could not be checked');
  });
});

describe('Codex review round 3 findings, each pinned', () => {
  it('F1: a list where text is expected is refused, so a payment cannot hide inside one', () => {
    const w = world();
    const r = seed(w, [
      payment(90000, { category: ['money'] }),
      message(1, { exactPayload: { type: ['payment'], amountPence: 90000, payeeDisplay: 'X' } }),
      message(2, { risk: ['low'] }),
      message(3, { exactPayload: { type: 'message', body: ['Hi'] } }),
      message(4, { sourceRef: { evidenceRefs: [], extra: 'x' } }),
    ]);
    expect(text(r)).toContain('0 of 5 accepted.');
  });

  it('F2: an outcome reported after the approval lapsed is not marked done; the lapse is recorded and keeps the report', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(0);
    w.clock.ms = T0 + 25 * 3_600_000;
    const r = run(w, ['record', '--id', id as string, '--outcome', 'done', '--receipt', 'message 4417 sent']);
    expect(r.code).toBe(2);
    expect(text(r)).toContain('the approval lapsed and the reported outcome is kept in its record');
    const audit = readAudit(w.sys, ROOT, 'rbt');
    expect(audit.ok && audit.value.map((x) => x.event)).toEqual(['created', 'approved', 'expired', 'expired']);
    expect(audit.ok && audit.value[3]?.detail).toContain('reported after the approval lapsed (done): message 4417 sent');
  });

  it('F4: the decision is bound to the whole card shown; a card hash that differs decides nothing', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    const h = loadCardHistory(w.sys, ROOT, 'rbt', id as string);
    if (!h.ok) throw new Error(h.error);
    const base = { cardId: id as string, action: 'approve' as const, shownVersion: 1, shownPayloadHash: h.value.current.payloadHash, by: 'owner-terminal', at: new Date(T0).toISOString() };
    expect(decideStoredCard(w.sys, ROOT, 'rbt', { ...base, shownCardHash: 'sha256:other' }).ok).toBe(false);
    expect(decideStoredCard(w.sys, ROOT, 'rbt', { ...base, shownCardHash: core.cardVersionHash(h.value.current) }).ok).toBe(true);
    const claim = (cardHash: string) => inboxDecisionClaimOf({ action: 'approve', tenant: 'rbt', project: 'p', root: ROOT, cardId: id as string, cardVersion: 1, payloadHash: 'sha256:x', cardHash, feedbackText: null });
    expect(claim('sha256:a').claimHash).not.toBe(claim('sha256:b').claimHash);
  });
});

describe('Codex review round 4 findings, each pinned', () => {
  it('F2: an amount past exact whole numbers is refused, so two different amounts can never share a fingerprint', () => {
    const w = world();
    const big = 9007199254740993;
    const r = seed(w, [payment(big)]);
    expect(text(r)).toContain('0 of 1 accepted.');
    const made = core.createCard({ id: 'card_big0000001', tenantId: 'rbt', project: 'p', employee: 'e', category: 'money', kind: 'payment', what: 'Pay the venue.', why: 'It is due.', cost: { amountPence: 2 ** 53, display: 'x' }, risk: 'low', reversible: true, exactPayload: { type: 'payment', amountPence: 2 ** 53, payeeDisplay: 'V' }, sourceRef: { evidenceRefs: [] }, createdAt: new Date(T0).toISOString() });
    expect(made.ok).toBe(false);
  });

  /** Forge the next version and a matching audit record directly in the files, as a raw writer would. */
  function forge(w: World, id: string, next: (prev: core.DecisionCard) => core.DecisionCard, by: string): void {
    const h = loadCardHistory(w.sys, ROOT, 'rbt', id);
    if (!h.ok) throw new Error(h.error);
    const v = next(h.value.current);
    const audit = readAudit(w.sys, ROOT, 'rbt');
    if (!audit.ok) throw new Error(audit.error);
    const n = h.value.versions.length + 1;
    w.files.set(`${cardDir(ROOT, 'rbt', id)}/${String(n).padStart(4, '0')}.json`, JSON.stringify(v));
    const rec = core.nextAuditRecord(audit.value[audit.value.length - 1] ?? null, { tenantId: 'rbt', cardId: id, cardVersion: n, cardHash: core.cardVersionHash(v), event: core.auditEventForState(v.state), by, at: new Date(T0).toISOString(), payloadHash: v.payloadHash, detail: null });
    w.files.set(`${auditDir(ROOT, 'rbt')}/${String(rec.seq).padStart(6, '0')}.json`, JSON.stringify(rec));
  }
  const approval = (c: core.DecisionCard, by: string): core.DecisionCard => ({ ...c, state: 'approved', decision: { action: 'approve', by, at: new Date(T0).toISOString(), feedbackText: null, feedbackAudioRef: null, payloadHashApproved: c.payloadHash } });

  it('F1: a forged approval not made by the owner terminal is refused, and nothing clears', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    forge(w, id as string, (c) => approval(c, 'an-agent'), 'an-agent');
    w.files.set(`${ROOT}/p.json`, JSON.stringify(message(1)['exactPayload']));
    const r = run(w, ['check', '--id', id as string, '--payload', 'p.json']);
    expect(r.code).toBe(2);
    expect(text(r)).toContain("a decision the owner's terminal did not make");
  });

  it('F1: an approval whose audit record names another writer is refused', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    forge(w, id as string, (c) => approval(c, 'owner-terminal'), 'an-agent');
    expect(text(run(w, ['list']))).toContain('does not match its audit record');
  });

  it('F1: an illegal move (rejected to approved) is refused even with a consistent chain', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'not-approve']).code).toBe(0);
    forge(w, id as string, (c) => approval({ ...c, decision: null }, 'owner-terminal'), 'owner-terminal');
    expect(text(run(w, ['list']))).toContain('moves from rejected to approved, which no inbox step does');
  });

  it('F1: a decision changed after it was made is refused', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(0);
    forge(w, id as string, (c) => ({ ...c, state: 'done', decision: c.decision === null ? null : { ...c.decision, at: new Date(T0 + 1).toISOString() } }), 'executor');
    expect(text(run(w, ['list']))).toContain('changes or adds a decision outside a decision step');
  });
});

describe('Codex review round 5 findings, each pinned', () => {
  it('F1: only the inbox command imports the decision seam; no producer or other command can decide', () => {
    const src = resolve(dirname(fileURLToPath(import.meta.url)), '../src');
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.ts') ? [join(d, e.name)] : []));
    const users = walk(src).filter((f) => /\bdecideStoredCard\b/.test(readFileSync(f, 'utf8'))).map((f) => relative(src, f).split(sep).join('/'));
    expect(users.sort()).toEqual(['commands/inbox.ts', 'inboxStore.ts']);
  });

  it('F2: a rollback that was itself committed (a past commit removed a record) is refused, as is a git log that cannot answer', () => {
    const w = world();
    seed(w, [message(1)]);
    w.git.log = '0123456789abcdef0123456789abcdef01234567\n';
    const r = run(w, ['list']);
    expect(r.code).toBe(2);
    expect(text(r)).toContain('commit 0123456789ab changed or removed a committed inbox record');
    w.git.log = null;
    expect(text(run(w, ['list']))).toContain('could not be checked');
    w.git.log = '';
    expect(run(w, ['list']).code).toBe(0);
  });

  it('F3: a time read before the lock cannot decide, clear or record a card after its expiry', () => {
    const w = world();
    const [a, b] = idsIn(seed(w, [message(1), message(2)]));
    const stale = new Date(T0).toISOString();
    const shown = (id: string) => {
      const h = loadCardHistory(w.sys, ROOT, 'rbt', id);
      if (!h.ok) throw new Error(h.error);
      return { cardId: id, action: 'approve' as const, shownVersion: h.value.versions.length, shownPayloadHash: h.value.current.payloadHash, shownCardHash: core.cardVersionHash(h.value.current), by: 'owner-terminal', at: stale };
    };
    expect(decideStoredCard(w.sys, ROOT, 'rbt', shown(b as string)).ok).toBe(true);
    const decideA = shown(a as string);
    w.clock.ms = T0 + 25 * 3_600_000;
    const late = decideStoredCard(w.sys, ROOT, 'rbt', decideA);
    expect(late.ok).toBe(false);
    expect(!late.ok && late.error).toContain('has expired');
    const cleared = executionCheck(w.sys, ROOT, 'rbt', b as string, message(2)['exactPayload'] as core.ExactPayload, 'executor', stale);
    expect(cleared.ok).toBe(false);
    expect(!cleared.ok && cleared.error).toContain('before it was carried out');
    const audit = readAudit(w.sys, ROOT, 'rbt');
    expect(audit.ok && audit.value.map((x) => x.event)).toEqual(['created', 'created', 'approved', 'expired', 'expired']);
  });

  it('F4: show and the decision prompt check every card, so damage to another card refuses them too', () => {
    const w = world();
    const [a, b] = idsIn(seed(w, [message(1), message(2)]));
    w.files.set(`${cardDir(ROOT, 'rbt', b as string)}/0001.json`, '{"broken": true}');
    expect(run(w, ['show', '--id', a as string]).code).toBe(2);
    const term = terminal();
    expect(run(w, ['decide', '--id', a as string, '--action', 'approve'], deps('rbt', term)).code).toBe(2);
    expect(term.prompts).toEqual([]);
  });
});

describe('Codex review round 6 findings, each pinned', () => {
  it('F2: the clock is read again after the store is checked, so time spent checking cannot let an expired card through', () => {
    const w = world();
    const [a, b] = idsIn(seed(w, [message(1), message(2)]));
    const h = loadCardHistory(w.sys, ROOT, 'rbt', a as string);
    if (!h.ok) throw new Error(h.error);
    const shownAt = new Date(T0).toISOString();
    // The clock jumps past the expiry while the store is being read under the lock.
    let locked = false;
    const slow: System = {
      ...w.sys,
      createExclusive: (path, c) => {
        if (path.endsWith('write.lock')) locked = true;
        return w.sys.createExclusive(path, c);
      },
      readText: (path) => {
        if (locked) w.clock.ms = T0 + 25 * 3_600_000;
        return w.sys.readText(path);
      },
    };
    const r = decideStoredCard(slow, ROOT, 'rbt', { cardId: a as string, action: 'approve', shownVersion: 1, shownPayloadHash: h.value.current.payloadHash, shownCardHash: core.cardVersionHash(h.value.current), by: 'owner-terminal', at: shownAt });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain('has expired');
    const c = executionCheck(slow, ROOT, 'rbt', b as string, message(2)['exactPayload'] as core.ExactPayload, 'executor', shownAt);
    expect(c.ok).toBe(false);
  });

  it('F3: the committed-history check asks git for the full history with every merge compared with each parent', () => {
    const w = world();
    seed(w, [message(1)]);
    const calls: (readonly string[])[] = [];
    const watched: System = { ...w.sys, exec: (cmd, args, o) => (calls.push(args), w.sys.exec(cmd, args, o)) };
    expect(readAudit(watched, ROOT, 'rbt').ok).toBe(true);
    const log = calls.find((a) => a.includes('log'));
    expect(log).toBeDefined();
    expect(log).toEqual(expect.arrayContaining(['--full-history', '-m', '--diff-filter=a']));
  });

  it('F4: a detail is shown with its type, so the text "1" and the number 1 never look the same', () => {
    const w = world();
    const [a, b] = idsIn(seed(w, [internal(1, { exactPayload: { type: 'action', summary: 'Do it.', details: { seats: 1, paid: true } } }), internal(2, { exactPayload: { type: 'action', summary: 'Do it.', details: { seats: '1' } } })]));
    const one = text(run(w, ['show', '--id', a as string]));
    const two = text(run(w, ['show', '--id', b as string]));
    expect(one).toContain('seats (number): 1');
    expect(one).toContain('paid (yes/no): true');
    expect(two).toContain('seats (text): 1');
  });
});

describe('Codex review round 7 findings, each pinned', () => {
  it('F1 and F2: an expiry with no zone, an offset or loose text is refused at entry, and the refusal shows no raw control text', () => {
    const w = world();
    const r = seed(w, [message(1, { expiresAt: '2026-12-22T09:00:00' }), message(2, { expiresAt: '2026-12-22T10:00:00+01:00' }), message(3, { expiresAt: 'Tue Dec 22 2026 09:00:00 GMT (\u001b[2J)' })]);
    expect(text(r)).toContain('0 of 3 accepted.');
    expect(text(r)).not.toContain('\u001b');
  });

  it('a stored card whose time is not an exact UTC instant is refused on read', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    const path = `${cardDir(ROOT, 'rbt', id as string)}/0001.json`;
    const v = JSON.parse(w.files.get(path) as string) as core.DecisionCard;
    w.files.set(path, JSON.stringify({ ...v, expiresAt: v.expiresAt.replace('Z', '') }));
    expect(text(run(w, ['list']))).toContain('not an exact UTC instant');
  });
});

describe('Codex review round 8 findings, each pinned', () => {
  it('F1: an approval is not written when the card expires while the checks run, however late in the checks', () => {
    const w = world();
    const [a] = idsIn(seed(w, [message(1)]));
    const h = loadCardHistory(w.sys, ROOT, 'rbt', a as string);
    if (!h.ok) throw new Error(h.error);
    // The clock passes the expiry only during the second whole-store read (the one inside the write).
    let reads = 0;
    const slow: System = {
      ...w.sys,
      listDir: (path) => {
        if (path.endsWith('/cards') && (reads += 1) === 2) w.clock.ms = T0 + 25 * 3_600_000;
        return w.sys.listDir(path);
      },
    };
    const r = decideStoredCard(slow, ROOT, 'rbt', { cardId: a as string, action: 'approve', shownVersion: 1, shownPayloadHash: h.value.current.payloadHash, shownCardHash: core.cardVersionHash(h.value.current), by: 'owner-terminal', at: new Date(T0).toISOString() });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain('while this was being written; nothing was written');
    const audit = readAudit(w.sys, ROOT, 'rbt');
    expect(audit.ok && audit.value.map((x) => x.event)).toEqual(['created']);
  });

  it('F2: a committed record missing from this checkout (a sparse checkout) is refused, as is a tree git cannot list', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    const paths = [`.projectops/inbox/rbt/cards/${id as string}/0001.json`, '.projectops/inbox/rbt/audit/000001.json'];
    w.git.tree = committedTree(w, paths);
    expect(run(w, ['list']).code).toBe(0);
    w.git.tree += committedTree(w, ['.projectops/inbox/rbt/audit/000002.json'], () => '{}');
    const r = run(w, ['list']);
    expect(r.code).toBe(2);
    expect(text(r)).toContain('is not in this checkout');
    w.git.tree = null;
    expect(text(run(w, ['list']))).toContain('could not be checked');
  });

  it('F3: a decimal detail number is refused at entry and by the core, so two decimals can never share a fingerprint', () => {
    const w = world();
    const r = seed(w, [internal(1, { exactPayload: { type: 'action', summary: 'Do it.', details: { rate: 0.1 } } })]);
    expect(text(r)).toContain('holds the number 0.1, which is not a whole number');
    const made = core.createCard({ id: 'card_dec0000001', tenantId: 'rbt', project: 'p', employee: 'e', category: 'internal', kind: 'action', what: 'Set the rate.', why: 'It changed.', cost: { amountPence: 0, display: '£0' }, risk: 'low', reversible: true, exactPayload: { type: 'action', summary: 'Set it.', details: { rate: 0.1 } }, sourceRef: { evidenceRefs: [] }, createdAt: new Date(T0).toISOString() });
    expect(made.ok).toBe(false);
    expect(!made.ok && made.error).toContain('must be a whole number');
  });
});

describe('Codex review round 9 findings, each pinned', () => {
  it('F1: a number written with a fraction or an exponent is refused before it is read, at entry and at the execution check', () => {
    const w = world();
    w.files.set(`${ROOT}/cards.json`, JSON.stringify([internal(1, { exactPayload: { type: 'action', summary: 'Do it.', details: { seats: 1 } } })]).replace('"seats":1', '"seats":1.0000000000000001'));
    const r = run(w, ['create', '--file', 'cards.json']);
    expect(r.code).toBe(2);
    expect(text(r)).toContain('holds the number 1.0000000000000001, which is not a whole number');
    const [id] = idsIn(seed(w, [internal(2, { exactPayload: { type: 'action', summary: 'Do it.', details: { seats: 1 } } })]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(0);
    w.files.set(`${ROOT}/p.json`, '{"type":"action","summary":"Do it.","details":{"seats":1e0}}');
    expect(text(run(w, ['check', '--id', id as string, '--payload', 'p.json']))).toContain('not a whole number');
    w.files.set(`${ROOT}/p.json`, '{"type":"action","summary":"Do it. 1.5 and 2e3 in text are fine","details":{"seats":1}}');
    expect(inexactNumberIn(w.files.get(`${ROOT}/p.json`) as string)).toBeNull();
  });

  it('F2: a committed record whose content was changed (hidden from git diff by an index flag) is refused', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    const versionPath = `.projectops/inbox/rbt/cards/${id as string}/0001.json`;
    w.git.tree = committedTree(w, [versionPath, '.projectops/inbox/rbt/audit/000001.json']);
    expect(run(w, ['list']).code).toBe(0);
    // git diff reports nothing (assume-unchanged), but the bytes on disk are not the committed blob.
    w.files.set(`${ROOT}/${versionPath}`, (w.files.get(`${ROOT}/${versionPath}`) as string) + ' ');
    const r = run(w, ['list']);
    expect(r.code).toBe(2);
    expect(text(r)).toContain('differs from what was committed');
  });
});

describe('Codex review round 10 findings, each pinned', () => {
  it('F1: a payload that cannot be read exactly is a mismatch: the approved card is voided and recorded, not left standing', () => {
    const w = world();
    const [id] = idsIn(seed(w, [internal(1, { exactPayload: { type: 'action', summary: 'Do it.', details: { seats: 1 } } })]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(0);
    w.files.set(`${ROOT}/p.json`, '{"type":"action","summary":"Do it.","details":{"seats":1.0000000000000001}}');
    const r = run(w, ['check', '--id', id as string, '--payload', 'p.json']);
    expect(r.code).toBe(2);
    expect(text(r)).toContain('not a whole number');
    const audit = readAudit(w.sys, ROOT, 'rbt');
    expect(audit.ok && audit.value.map((x) => x.event)).toEqual(['created', 'approved', 'void']);
    w.files.set(`${ROOT}/p.json`, '{"type":"action","summary":"Do it.","details":{"seats":1}}');
    expect(run(w, ['check', '--id', id as string, '--payload', 'p.json']).code).toBe(2);
  });

  it('F2: not-approve and feedback are not written when the card expires during the checks', () => {
    for (const action of ['not-approve', 'feedback'] as const) {
      const w = world();
      const [a] = idsIn(seed(w, [message(1)]));
      const h = loadCardHistory(w.sys, ROOT, 'rbt', a as string);
      if (!h.ok) throw new Error(h.error);
      let reads = 0;
      const slow: System = { ...w.sys, listDir: (path) => ((path.endsWith('/cards') && (reads += 1) === 2 ? (w.clock.ms = T0 + 25 * 3_600_000) : 0), w.sys.listDir(path)) };
      const r = decideStoredCard(slow, ROOT, 'rbt', { cardId: a as string, action, shownVersion: 1, shownPayloadHash: h.value.current.payloadHash, shownCardHash: core.cardVersionHash(h.value.current), by: 'owner-terminal', at: new Date(T0).toISOString(), opts: action === 'feedback' ? { feedbackText: 'Later.' } : {} });
      expect(r.ok, action).toBe(false);
      expect(!r.ok && r.error).toContain('nothing was written');
    }
  });

  it('F3: a stored record with a number that is not whole is refused on read, before it can round to the original', () => {
    const w = world();
    const [id] = idsIn(seed(w, [internal(1, { exactPayload: { type: 'action', summary: 'Do it.', details: { seats: 1 } } })]));
    const path = `${cardDir(ROOT, 'rbt', id as string)}/0001.json`;
    w.files.set(path, (w.files.get(path) as string).replace('"seats": 1', '"seats": 1.0000000000000001'));
    expect((w.files.get(path) as string).includes('1.0000000000000001')).toBe(true);
    expect(run(w, ['list']).code).toBe(2);
  });
});

describe('Codex review round 11 finding, pinned', () => {
  it('F1: a payload file that is a bare value (text, number, yes/no, list or null) is a mismatch: voided, never a crash', () => {
    for (const bare of ['"x"', '5', 'true', '[]', 'null']) {
      const w = world();
      const [id] = idsIn(seed(w, [message(1)]));
      expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(0);
      w.files.set(`${ROOT}/p.json`, bare);
      const r = run(w, ['check', '--id', id as string, '--payload', 'p.json']);
      expect(r.code, bare).toBe(2);
      const audit = readAudit(w.sys, ROOT, 'rbt');
      expect(audit.ok && audit.value.map((x) => x.event), bare).toEqual(['created', 'approved', 'void']);
    }
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(0);
    expect(executionCheck(w.sys, ROOT, 'rbt', id as string, 'x' as unknown as core.ExactPayload, 'executor', new Date(T0).toISOString()).ok).toBe(false);
  });
});

describe('Codex review round 12 findings, each pinned', () => {
  it('F2: an outcome reported after the sweep lapsed the approval is kept, once, in the record', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(0);
    w.files.set(`${ROOT}/p.json`, JSON.stringify(message(1)['exactPayload']));
    expect(run(w, ['check', '--id', id as string, '--payload', 'p.json']).code).toBe(0);
    w.clock.ms = T0 + 25 * 3_600_000;
    expect(run(w, ['expire']).code).toBe(0);
    const r = run(w, ['record', '--id', id as string, '--outcome', 'done', '--receipt', 'message 4417 sent']);
    expect(r.code).toBe(2);
    expect(text(r)).toContain('the reported outcome is kept in its record');
    const audit = readAudit(w.sys, ROOT, 'rbt');
    expect(audit.ok && audit.value.map((x) => x.event)).toEqual(['created', 'approved', 'expired', 'expired']);
    expect(audit.ok && audit.value[3]?.detail).toContain('reported after the approval lapsed (done): message 4417 sent');
    expect(run(w, ['list']).code).toBe(0);
    expect(text(run(w, ['record', '--id', id as string, '--outcome', 'done', '--receipt', 'again']))).toContain('already has an outcome recorded');
  });

  it('F2: an expired card that was never approved cannot take a late outcome', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    w.clock.ms = T0 + 25 * 3_600_000;
    expect(run(w, ['expire']).code).toBe(0);
    expect(run(w, ['record', '--id', id as string, '--outcome', 'done', '--receipt', 'r']).code).toBe(2);
    const audit = readAudit(w.sys, ROOT, 'rbt');
    expect(audit.ok && audit.value.map((x) => x.event)).toEqual(['created', 'expired']);
  });

  it('F3: show describes a card by its state, so a carried-out payment past its expiry never says nothing was done', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(0);
    expect(run(w, ['record', '--id', id as string, '--outcome', 'done', '--receipt', 'sent']).code).toBe(0);
    w.clock.ms = T0 + 25 * 3_600_000;
    const shown = text(run(w, ['show', '--id', id as string]));
    expect(shown).toContain('This was carried out.');
    expect(shown).not.toContain('Nothing was done');
  });
});

describe('Codex review round 13 findings, each pinned', () => {
  it('F1: a payload file with an "unreadable" key is an ordinary payload: a mismatch, voided, never a crash', () => {
    for (const body of ['{"unreadable":{"toString":1}}', '{"unreadable":"x"}']) {
      const w = world();
      const [id] = idsIn(seed(w, [message(1)]));
      expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(0);
      w.files.set(`${ROOT}/p.json`, body);
      expect(run(w, ['check', '--id', id as string, '--payload', 'p.json']).code, body).toBe(2);
      const audit = readAudit(w.sys, ROOT, 'rbt');
      expect(audit.ok && audit.value.map((x) => x.event), body).toEqual(['created', 'approved', 'void']);
    }
  });

  it('F2: when the record itself lapses the approval, a second, contradictory outcome is refused', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(0);
    w.clock.ms = T0 + 25 * 3_600_000;
    expect(text(run(w, ['record', '--id', id as string, '--outcome', 'done', '--receipt', 'sent']))).toContain('kept in its record');
    expect(text(run(w, ['record', '--id', id as string, '--outcome', 'failed', '--receipt', 'not sent']))).toContain('already has an outcome recorded');
    const audit = readAudit(w.sys, ROOT, 'rbt');
    expect(audit.ok && audit.value.map((x) => x.event)).toEqual(['created', 'approved', 'expired', 'expired']);
    expect(run(w, ['list']).code).toBe(0);
  });
});

describe('Codex review round 14 findings, each pinned', () => {
  it('F1: a payload nested past any card is a mismatch: voided and recorded, never a stack overflow', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(0);
    w.files.set(`${ROOT}/p.json`, `{"type":"message","body":"Hi","details":${'{"a":'.repeat(200000)}1${'}'.repeat(200000)}}`);
    const r = run(w, ['check', '--id', id as string, '--payload', 'p.json']);
    expect(r.code).toBe(2);
    expect(text(r)).toContain('nests deeper than any payload can');
    const audit = readAudit(w.sys, ROOT, 'rbt');
    expect(audit.ok && audit.value.map((x) => x.event)).toEqual(['created', 'approved', 'void']);
    w.files.set(`${ROOT}/cards.json`, `[${'['.repeat(40)}${']'.repeat(40)}]`);
    expect(text(run(w, ['create', '--file', 'cards.json']))).toContain('nests deeper than any card can');
    expect(nestingDepthOf('{"a":"{{{{[[["}')).toBe(1);
  });

  it('F2: an outcome whose write crosses the expiry is kept with the lapse, not dropped', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    expect(run(w, ['decide', '--id', id as string, '--action', 'approve']).code).toBe(0);
    // The clock passes the expiry during the second whole-store read (the one inside the write).
    let reads = 0;
    const slow: System = { ...w.sys, listDir: (path) => ((path.endsWith('/cards') && (reads += 1) === 2 ? (w.clock.ms = T0 + 25 * 3_600_000) : 0), w.sys.listDir(path)) };
    const r = recordStoredExecution(slow, ROOT, 'rbt', id as string, true, 'message 4417 sent', 'executor', new Date(T0).toISOString());
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain('the reported outcome is kept in its record');
    const audit = readAudit(w.sys, ROOT, 'rbt');
    expect(audit.ok && audit.value.map((x) => x.event)).toEqual(['created', 'approved', 'expired', 'expired']);
    expect(audit.ok && audit.value[3]?.detail).toContain('(done): message 4417 sent');
  });
});

describe('Codex review round 15 finding, pinned', () => {
  it('F1: a checkout reassigned while the owner was confirming decides nothing', () => {
    const w = world();
    const [id] = idsIn(seed(w, [message(1)]));
    let tenant = 'rbt';
    const term = terminal([(p) => { const code = retypeCode(p); tenant = 'other'; return code; }]);
    const d: Partial<InboxCommandDeps> = { ...deps('rbt', term), identity: () => ({ tenant, project: 'jd-testing' }) };
    const r = run(w, ['decide', '--id', id as string, '--action', 'approve'], d);
    expect(r.code).toBe(2);
    expect(text(r)).toContain('changed while you were confirming, so nothing was decided');
    const audit = readAudit(w.sys, ROOT, 'rbt');
    expect(audit.ok && audit.value.map((x) => x.event)).toEqual(['created']);
  });
});

describe('exit criterion: a seeded day cleared from the terminal (design §10 Phase 2)', () => {
  it('seven cards, decided one at a time, leave "Nothing needs you today." and a verified audit chain', () => {
    const w = world();
    const created = seed(w, [payment(24000), message(1), message(2), internal(1), internal(2), message(3), internal(3)]);
    expect(text(created)).toContain('7 of 7 accepted.');
    const first = text(run(w, ['list']));
    expect(first).toContain('7 decisions. 1 payment totalling £240.00. About 5 minutes.');
    const order = [...first.matchAll(/Card (card_[0-9a-z]+)\./g)].map((m) => m[1] as string);
    expect(order.length).toBe(7);
    for (const [i, id] of order.entries()) {
      const action = i === 2 ? 'not-approve' : i === 4 ? 'feedback' : 'approve';
      const extra = action === 'feedback' ? ['--feedback', 'Wait until Monday.'] : [];
      const answers = i === 0 ? [retypeCode, () => '240.00', () => 'cannot be undone'] : [];
      const r = run(w, ['decide', '--id', id, '--action', action, ...extra], deps('rbt', terminal(answers)));
      expect(r.code, text(r)).toBe(0);
    }
    expect(run(w, ['list']).lines).toContain('Nothing needs you today.');
    const audit = readAudit(w.sys, ROOT, 'rbt');
    expect(audit.ok && audit.value.length).toBe(14);
    expect(audit.ok && core.verifyAuditChain(audit.value, 'rbt').ok).toBe(true);
    const all = loadAllCards(w.sys, ROOT, 'rbt');
    expect(all.ok && all.value.map((c) => c.state).sort()).toEqual(['approved', 'approved', 'approved', 'approved', 'approved', 'rejected', 'returned']);
  });

  it('is reachable through the real CLI entry, which asks the platform stop first', () => {
    const w = world();
    const r = cli({ ...w.ctx, platformStopStateDir: null } as Parameters<typeof cli>[0], ['inbox', 'create', '--file', 'cards.json']);
    expect(r.code).toBe(2);
    expect(text(r)).toContain('PLATFORM_STOP');
    expect(w.writes).toEqual([]);
  });
});
