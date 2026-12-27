/**
 * The page's own reads are safe (UI-1 items B, C, E), proven against real git and real files:
 *
 *   C  a repository whose configuration and attributes would run a clean filter, an fsmonitor, a hook and a textconv,
 *      each writing a marker file, is served on every route: no marker appears. A control run of plain git in the same
 *      repository DOES write its marker, so the canary is live and the zero is not an accident.
 *   B  a junction, a hard-linked record and a traversal name are never followed, and show as unavailable.
 *   E  a record that changes between two reads, or is corrupt, shows as unavailable with zero cards.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { nodeSystem, type System } from '../src/system.js';
import { auditDir, cardDir } from '../src/inboxStore.js';
import { createPage } from '../src/ui/page.js';
import { uiSystem } from '../src/ui/narrow.js';
import { commitInbox, makeCheckout, removeCheckout, seedCard, STANDARD_CARDS, PROJECT, TENANT } from './support/uiWorld.js';
import { startUiServer } from '../src/ui/server.js';

const made: string[] = [];
const scratch = (label: string): string => {
  const d = mkdtempSync(join(tmpdir(), `ui1-${label}-`));
  made.push(d);
  return d;
};
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

/** A checkout with the standard genuine records, committed. */
function checkoutWithCards(): string {
  const root = makeCheckout();
  made.push(root);
  for (const spec of STANDARD_CARDS) seedCard(root, spec);
  commitInbox(root);
  return root;
}

const page = (root: string, sys: System = nodeSystem, stateDir?: string) =>
  createPage({ sys, root, stateDir: stateDir ?? scratch('state'), identity: () => ({ tenant: TENANT, project: PROJECT }), installRoot: join(root, 'no-registry'), refreshMs: 0 });

const cardFolder = (root: string, id: string) => cardDir(root, TENANT, id);

describe('C: repository-controlled programs never run (canary)', () => {
  it('a control run of plain git DOES write the filter marker, so the canary is live', () => {
    const root = checkoutWithCards();
    const markers = scratch('markers');
    const hit = join(markers, 'FILTER');
    execFileSync('git', ['-C', root, 'config', 'filter.canary.clean', `sh -c 'echo x >> ${hit.replace(/\\/g, '/')}; cat'`]);
    execFileSync('git', ['-C', root, 'config', 'filter.canary.smudge', 'cat']);
    writeFileSync(join(root, '.gitattributes'), '* filter=canary\n');
    const record = join(root, '.projectops', 'inbox', TENANT, 'cards');
    const first = readdirSync(record)[0] as string;
    const file = join(record, first, '0001.json');
    execFileSync('git', ['-C', root, 'hash-object', '--', file.slice(root.length + 1).replace(/\\/g, '/')]);
    expect(existsSync(hit)).toBe(true);
  });

  it('serving every route with a clean filter, an fsmonitor, a hook and a textconv configured runs none of them', async () => {
    const root = checkoutWithCards();
    const markers = scratch('canary');
    const m = (name: string) => join(markers, name).replace(/\\/g, '/');
    // The hostile repository: configuration and attributes that would each write a marker.
    execFileSync('git', ['-C', root, 'config', 'filter.canary.clean', `sh -c 'echo x >> ${m('FILTER_CLEAN')}; cat'`]);
    execFileSync('git', ['-C', root, 'config', 'filter.canary.smudge', `sh -c 'echo x >> ${m('FILTER_SMUDGE')}; cat'`]);
    execFileSync('git', ['-C', root, 'config', 'core.fsmonitor', `sh -c 'echo x >> ${m('FSMONITOR')}; echo'`]);
    execFileSync('git', ['-C', root, 'config', 'diff.canary.textconv', `sh -c 'echo x >> ${m('TEXTCONV')}; cat'`]);
    execFileSync('git', ['-C', root, 'config', 'diff.external', `sh -c 'echo x >> ${m('EXTDIFF')}'`]);
    writeFileSync(join(root, '.gitattributes'), '* filter=canary\n*.json diff=canary\n');
    mkdirSync(join(root, '.git', 'hooks'), { recursive: true });
    for (const hook of ['post-index-change', 'pre-commit']) {
      writeFileSync(join(root, '.git', 'hooks', hook), `#!/bin/sh\necho x >> '${m(`HOOK_${hook}`)}'\n`);
    }
    // Attributes and config are in place; the page must still read the store correctly through them.
    const p = page(root);
    const html = await p.html();
    expect(html).toContain('Pay the supplier invoice');
    expect(html).not.toContain('THE INBOX IS UNAVAILABLE');
    const h = await startUiServer({ port: 0, html: () => p.html() });
    try {
      for (const method of ['GET', 'HEAD', 'POST']) {
        await fetch(`http://127.0.0.1:${h.port}/`, { method, headers: { Host: `127.0.0.1:${h.port}` } }).catch(() => undefined);
      }
    } finally {
      await h.close();
    }
    for (const name of ['FILTER_CLEAN', 'FILTER_SMUDGE', 'FSMONITOR', 'TEXTCONV', 'EXTDIFF', 'HOOK_post-index-change', 'HOOK_pre-commit']) {
      expect(existsSync(join(markers, name)), name).toBe(false);
    }
  });

  it('the narrowed git call refuses every subcommand outside its read list, and never forwards a write', () => {
    const root = checkoutWithCards();
    const forwarded: string[][] = [];
    const spy = { ...nodeSystem, exec: (cmd: string, args: readonly string[], o?: unknown) => { if (cmd === 'git') forwarded.push([...args]); return nodeSystem.exec(cmd, args, o as never); } } as System;
    const narrow = uiSystem(spy, root).sys;
    for (const args of [
      ['-C', root, 'commit', '-m', 'x'],
      ['-C', root, 'checkout', 'main'],
      ['-C', root, 'status'],
      ['-C', root, 'hash-object', '-w', 'x'],
      ['-C', root, 'hash-object', '--stdin'],
      ['-C', root, 'config', 'core.fsmonitor', 'x'],
      ['-C', '/elsewhere', 'log'],
      ['log'],
    ]) {
      const r = narrow.exec('git', args);
      expect(r.code, args.join(' ')).not.toBe(0);
    }
    expect(forwarded.some((a) => a.includes('commit') || a.includes('checkout') || a.includes('status') || a.includes('-w') || a.includes('config'))).toBe(false);
  });

  it('a read is forwarded with the safe flags: no fsmonitor, no external diff, no textconv, no credential helper', () => {
    const root = checkoutWithCards();
    const forwarded: string[][] = [];
    const spy = { ...nodeSystem, exec: (cmd: string, args: readonly string[], o?: unknown) => { if (cmd === 'git') forwarded.push([...args]); return nodeSystem.exec(cmd, args, o as never); } } as System;
    uiSystem(spy, root).sys.exec('git', ['-C', root, 'diff', '--name-status', 'HEAD', '--', '.projectops/inbox']);
    const argv = forwarded.find((a) => a.includes('diff')) ?? [];
    expect(argv.join(' ')).toContain('core.fsmonitor=false');
    expect(argv.join(' ')).toContain('credential.helper=');
    expect(argv).toContain('--no-ext-diff');
    expect(argv).toContain('--no-textconv');
    expect(argv.indexOf('diff')).toBeGreaterThan(argv.indexOf('-C'));
  });

  it('the page writes no index and no object: the index file and the object store are byte-identical after serving', async () => {
    const root = checkoutWithCards();
    const digest = (): string => execFileSync('git', ['-C', root, 'ls-files', '--stage'], { encoding: 'utf8' }) + execFileSync('git', ['-C', root, 'count-objects', '-v'], { encoding: 'utf8' });
    const before = digest();
    await page(root).html();
    expect(digest()).toBe(before);
  });
});

describe('B: filesystem containment', () => {
  it('a card folder that is a junction to a folder outside the checkout is never followed: the page is unavailable, zero cards', async () => {
    const root = checkoutWithCards();
    const outside = scratch('outside');
    cpSync(cardFolder(root, 'card_aaaaaa1'), join(outside, 'card_aaaaaa1'), { recursive: true });
    rmSync(cardFolder(root, 'card_aaaaaa1'), { recursive: true, force: true });
    symlinkSync(join(outside, 'card_aaaaaa1'), cardFolder(root, 'card_aaaaaa1'), 'junction');
    const reads: string[] = [];
    const spy = { ...nodeSystem, readText: (p: string) => { reads.push(p); return nodeSystem.readText(p); } } as System;
    const html = await page(root, spy).html();
    expect(html).toContain('THE INBOX IS UNAVAILABLE');
    expect(html).not.toContain('Pay the supplier invoice');
    expect(html).not.toContain('Reply to a client');
    expect(reads.some((p) => p.startsWith(outside))).toBe(false);
  });

  it('a version that is a hard link to a file elsewhere is refused, not read through the link', async () => {
    const root = checkoutWithCards();
    const outside = scratch('hardlink');
    const target = join(outside, 'elsewhere.json');
    copyFileSync(join(cardFolder(root, 'card_bbbbbb2'), '0001.json'), target);
    rmSync(join(cardFolder(root, 'card_bbbbbb2'), '0001.json'));
    linkSync(target, join(cardFolder(root, 'card_bbbbbb2'), '0001.json'));
    const html = await page(root).html();
    expect(html).toContain('THE INBOX IS UNAVAILABLE');
    expect(html).not.toContain('Reply to a client');
  });

  it('a folder on the way that is a junction is not listed: the listing itself is refused', () => {
    const root = checkoutWithCards();
    const outside = scratch('outside-audit');
    writeFileSync(join(outside, '000001.json'), '{}');
    const audit = auditDir(root, TENANT);
    rmSync(audit, { recursive: true, force: true });
    symlinkSync(outside, audit, 'junction');
    expect(() => uiSystem(nodeSystem, root).sys.listDir(audit)).toThrow(/UNREADABLE/);
  });

  it('the narrowed reads refuse traversal: a path outside the checkout reads as absent and lists as refused', () => {
    const root = checkoutWithCards();
    const narrow = uiSystem(nodeSystem, root).sys;
    expect(narrow.readText(join(root, '..', 'secret.txt'))).toBeNull();
    expect(narrow.readText('/etc/hosts')).toBeNull();
    expect(() => narrow.listDir(join(root, '..'))).toThrow(/UNREADABLE/);
  });
});

describe('E: unavailable, never an empty inbox', () => {
  it('a record that changes between two reads makes the second read unavailable, with zero cards', async () => {
    const root = checkoutWithCards();
    const p = page(root);
    expect((await p.html())).toContain('Pay the supplier invoice');
    // The owner's record is altered on disk between two reads (a second writer, or tampering).
    const versionPath = join(cardFolder(root, 'card_aaaaaa1'), '0001.json');
    const altered = readFileAsText(versionPath).replace('Pay the supplier invoice', 'Pay somebody else');
    writeFileSync(versionPath, altered);
    const second = await p.html();
    expect(second).toContain('THE INBOX IS UNAVAILABLE');
    expect(second).not.toContain('Pay somebody else');
    expect(second).not.toContain('Reply to a client');
    expect(second).not.toContain('Nothing needs you');
  });

  it('a corrupt card record shows unavailable, never an empty inbox', async () => {
    const root = checkoutWithCards();
    writeFileSync(join(cardFolder(root, 'card_bbbbbb2'), '0001.json'), '{ corrupt');
    const html = await page(root).html();
    expect(html).toContain('THE INBOX IS UNAVAILABLE');
    expect(html).not.toContain('Nothing needs you');
  });

  it('a broken audit chain shows unavailable, with zero cards', async () => {
    const root = checkoutWithCards();
    const audit = auditDir(root, TENANT);
    const first = readdirSync(audit).sort()[0] as string;
    writeFileSync(join(audit, first), JSON.stringify({ seq: 1, tampered: true }));
    const html = await page(root).html();
    expect(html).toContain('THE INBOX IS UNAVAILABLE');
    expect(html).not.toContain('Pay the supplier invoice');
  });

  it('a checkout that the registry does not name shows that, with zero cards', async () => {
    const root = checkoutWithCards();
    const p = createPage({
      sys: nodeSystem,
      root,
      stateDir: scratch('state2'),
      identity: () => ({ problem: 'the installation tenant registry does not name this checkout' }),
      installRoot: join(root, 'none'),
      refreshMs: 0,
    });
    const html = await p.html();
    expect(html).toContain('does not name this checkout');
    expect(html).not.toContain('Pay the supplier invoice');
  });
});

function readFileAsText(path: string): string {
  return readFileSync(path, "utf8");
}
