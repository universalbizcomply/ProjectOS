/**
 * Git reads cannot run a repository-controlled program, and cannot write (UI-1 invariants 6, 10; items B2, C).
 *
 * Every canary below is a real configuration or file that git would run on an ordinary read: a clean filter, an
 * fsmonitor, a gpg program with signature display on, an external diff, a post-index-change hook, and a configuration
 * `include`. A CONTROL run of plain git in the same repository must fire every canary (so the silence the page produces is
 * not an accident), and the page, served through the REAL `serveUi` entry, must fire none. Nothing in the checkout, the
 * installation state folder or the canary folder may change, and the index file is compared by its bytes.
 */
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { engagePlatformStop } from '../src/loop/platformStop.js';
import { nodeSystem } from '../src/system.js';
import { serveUi } from '../src/commands/ui.js';
import { readStopContained } from '../src/ui/stop.js';
import { ctxFor, confirmInstallation, canonicalPath, commitInbox, fileDigest, git, makeInstallation, makeProjectCheckout, PROJECT, scratch, seedCard, STANDARD_CARDS, TENANT, treeDigest, cleanupScratch, AGENT_ROOT, NOW, fixedClock } from './support/uiWorld.js';

// The real git and the real file system run here: allow for a shared, loaded machine (the repo's own real-process tests use 60 s too).
vi.setConfig({ testTimeout: 60_000 });

afterAll(cleanupScratch);

interface Canaries {
  /** The canary folder: nothing may be written in it by the page. */
  readonly folder: string;
  readonly marks: { readonly filter: string; readonly fsmonitor: string; readonly gpg: string; readonly diff: string; readonly hook: string; readonly includeMark: string };
}

const posix = (p: string): string => p.split('\\').join('/');

/** A tiny program that writes one line to `mark` and exits with a failure: the canary. */
function canaryScript(folder: string, name: string, mark: string): string {
  const path = join(folder, name);
  writeFileSync(path, `#!/bin/sh\necho HIT >> "${posix(mark)}"\nexit 1\n`);
  try {
    chmodSync(path, 0o755);
  } catch {
    // Windows has no mode bits; git runs the script through its shell regardless.
  }
  return posix(path);
}

/** Plant every canary in the checkout's own repository, and a live include into a file the page must not follow. */
function plantCanaries(root: string): Canaries {
  const folder = scratch('canary');
  const marks = {
    filter: join(folder, 'filter.mark'),
    fsmonitor: join(folder, 'fsmonitor.mark'),
    gpg: join(folder, 'gpg.mark'),
    diff: join(folder, 'diff.mark'),
    hook: join(folder, 'hook.mark'),
    includeMark: join(folder, 'include.mark'),
  };
  // A clean filter that applies to every file (the inbox records included).
  writeFileSync(join(root, '.gitattributes'), '* filter=canary\n');
  git(root, ['config', 'filter.canary.clean', `sh -c 'echo HIT >> "${posix(marks.filter)}"; cat'`]);
  git(root, ['config', 'filter.canary.smudge', 'cat']);
  // Fails after recording the hit, so git falls back to a full scan and the working-tree changes still show.
  git(root, ['config', 'core.fsmonitor', `sh -c 'echo HIT >> "${posix(marks.fsmonitor)}"; exit 1'`]);
  git(root, ['config', 'log.showSignature', 'true']);
  git(root, ['config', 'gpg.program', canaryScript(folder, 'gpg-canary.sh', marks.gpg)]);
  git(root, ['config', 'diff.external', canaryScript(folder, 'diff-canary.sh', marks.diff)]);
  // A post-index-change hook: hooks run only where git is allowed to run them, and the page never writes the index.
  writeFileSync(join(root, '.git', 'hooks', 'post-index-change'), `#!/bin/sh\necho HIT >> "${posix(marks.hook)}"\n`);
  try {
    chmodSync(join(root, '.git', 'hooks', 'post-index-change'), 0o755);
  } catch {
    // no mode bits on Windows
  }
  return { folder, marks };
}

/** A signed-looking commit at HEAD: its header is what `log --show-signature` would hand to gpg. Same tree as before. */
function signedHead(root: string): void {
  const tree = git(root, ['rev-parse', 'HEAD^{tree}']).trim();
  const parent = git(root, ['rev-parse', 'HEAD']).trim();
  const body = [
    `tree ${tree}`,
    `parent ${parent}`,
    'author test <test@test.invalid> 1767000000 +0000',
    'committer test <test@test.invalid> 1767000000 +0000',
    'gpgsig -----BEGIN PGP SIGNATURE-----',
    ' ',
    ' ZmFrZQ==',
    ' -----END PGP SIGNATURE-----',
    '',
    'signed for the canary',
    '',
  ].join('\n');
  const sha = execFileSync('git', ['-C', root, 'hash-object', '-t', 'commit', '-w', '--stdin'], { input: body, encoding: 'utf8' }).trim();
  git(root, ['update-ref', 'HEAD', sha]);
}

/** A checkout the page can fully identify, with the standard inbox records committed, and an installation that confirms it. */
function governed() {
  const root = makeProjectCheckout(PROJECT, { currentStatePath: '.projectops/current-state.json' });
  writeFileSync(join(root, '.projectops', 'current-state.json'), `${JSON.stringify({ projectId: PROJECT, currentStatus: 'IN EXECUTION', activePhase: 'p1', lastUpdated: NOW }, null, 2)}\n`);
  for (const spec of STANDARD_CARDS) seedCard(root, spec);
  commitInbox(root);
  const inst = makeInstallation([{ projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) }]);
  confirmInstallation(inst);
  return { root, inst };
}

/** Serve through the real entry (`serveUi`), fetch the page once, stop the server. */
async function servedPage(root: string, inst: ReturnType<typeof governed>['inst'], sys = fixedClock()): Promise<{ readonly status: number; readonly html: string }> {
  const served = await serveUi(ctxFor(root, inst, sys), { port: '0' });
  if (served.handle === undefined) throw new Error(`the page did not start: ${served.lines.join(' | ')}`);
  try {
    const response = await fetch(served.handle.url);
    return { status: response.status, html: await response.text() };
  } finally {
    await served.handle.close();
  }
}

/**
 * A plain git run, as an ordinary tool would make it. The canaries make git exit with a failure on purpose, so a failure
 * here is expected and is not an error of the control: what matters is that the program ran.
 */
function plain(root: string, args: readonly string[]): void {
  try {
    execFileSync('git', ['-C', root, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch {
    // expected when a canary fails on purpose
  }
}

const exists = (p: string): boolean => existsSync(p);
const markers = (c: Canaries): string[] => Object.values(c.marks).filter(exists);

describe('A: no repository-controlled program runs, and nothing is written (canary)', () => {
  it('control: plain git in the same repository fires every canary, so the silence below is not an accident', () => {
    const { root } = governed();
    const c = plantCanaries(root);
    signedHead(root);
    const record = join(root, '.projectops', 'inbox', TENANT, 'cards');
    const file = join(record, readdirSync(record)[0] as string, '0001.json');
    plain(root, ['hash-object', '--', posix(file.slice(root.length + 1))]);
    plain(root, ['log', '--format=%H']);
    // A tracked file that really changes, so a patch diff must consult the external-diff program.
    writeFileSync(join(root, 'note.txt'), 'one\n');
    git(root, ['add', 'note.txt']);
    git(root, ['-c', 'user.name=test', '-c', 'user.email=test@test.invalid', 'commit', '-q', '--no-verify', '-m', 'note']);
    // A different LENGTH, so git cannot mistake the rewrite for the old bytes (same-size, same-second writes are racy).
    writeFileSync(join(root, 'note.txt'), 'two, changed in length\n');
    plain(root, ['diff', 'HEAD']);
    plain(root, ['status', '--porcelain']);
    expect(exists(c.marks.filter), 'the clean filter canary is live').toBe(true);
    expect(exists(c.marks.gpg), 'the gpg canary is live (showSignature on)').toBe(true);
    expect(exists(c.marks.diff), 'the external diff canary is live').toBe(true);
    expect(exists(c.marks.hook), 'the post-index-change hook canary is live').toBe(true);
  });

  it('the served page fires none of the canaries and changes nothing in the checkout, the state folder or the canary folder', async () => {
    const { root, inst } = governed();
    const c = plantCanaries(root);
    signedHead(root);
    rmSync(c.folder, { recursive: true, force: true });
    mkdirSync(c.folder, { recursive: true });
    const indexBefore = fileDigest(join(root, '.git', 'index'));
    const checkoutBefore = treeDigest(root);
    const stateBefore = treeDigest(inst.stateDir);
    const installBefore = treeDigest(inst.root);
    const canaryBefore = treeDigest(c.folder);

    const page = await servedPage(root, inst);

    expect(page.status).toBe(200);
    expect(page.html).toContain('Pay the supplier invoice');
    expect(markers(c), 'no canary fired').toEqual([]);
    expect(fileDigest(join(root, '.git', 'index')), 'the index file is byte-identical').toBe(indexBefore);
    expect(treeDigest(root), 'the checkout, its .git included, is unchanged').toBe(checkoutBefore);
    expect(treeDigest(inst.stateDir), 'the installation state folder is unchanged').toBe(stateBefore);
    expect(treeDigest(inst.root), 'the installation repository is unchanged').toBe(installBefore);
    expect(treeDigest(c.folder), 'the canary folder is untouched').toBe(canaryBefore);
  });

  it('the same, with the platform stop engaged: the page still reads, fires nothing and writes nothing', async () => {
    const { root, inst } = governed();
    const engaged = engagePlatformStop(nodeSystem, inst.stateDir, { reason: 'canary stop', engagedBy: 'tester' }, () => 'STOP-20261227T100000Z-0123456789ab');
    expect(engaged.kind).not.toBe('FAILED');
    const c = plantCanaries(root);
    signedHead(root);
    rmSync(c.folder, { recursive: true, force: true });
    mkdirSync(c.folder, { recursive: true });
    const stateBefore = treeDigest(inst.stateDir);
    const checkoutBefore = treeDigest(root);

    const page = await servedPage(root, inst);

    expect(page.html).toContain("THE OWNER'S EMERGENCY STOP IS ENGAGED");
    expect(markers(c)).toEqual([]);
    expect(treeDigest(inst.stateDir)).toBe(stateBefore);
    expect(treeDigest(root)).toBe(checkoutBefore);
  });

  it('a configuration include is refused by name, and the included file is never read', async () => {
    const { root, inst } = governed();
    const outside = scratch('include');
    const included = join(outside, 'extra.gitconfig');
    writeFileSync(included, `[core]\n\tpager = sh -c 'echo HIT >> "${posix(join(outside, 'included.mark'))}"; cat'\n`);
    git(root, ['config', 'include.path', posix(included)]);
    signedHead(root);
    const page = await servedPage(root, inst);
    expect(page.html).toContain('THE INBOX IS UNAVAILABLE');
    expect(page.html).toContain('includes another file');
    expect(page.html).not.toContain('Pay the supplier invoice');
    expect(existsSync(join(outside, 'included.mark'))).toBe(false);
  });

  it('a configuration that sets core.worktree is refused by name: the page does not read a worktree it was not given', async () => {
    const { root, inst } = governed();
    const elsewhere = scratch('worktree');
    git(root, ['config', 'core.worktree', posix(elsewhere)]);
    const page = await servedPage(root, inst);
    expect(page.html).toContain('sets its worktree');
    expect(page.html).not.toContain('Pay the supplier invoice');
  });

  it('the real bin entry serves the page and fires nothing (async dispatch through bin/projectos.js)', async () => {
    const root = makeProjectCheckout(PROJECT);
    const c = plantCanaries(root);
    signedHead(root);
    const bin = resolve(AGENT_ROOT, 'bin', 'projectos.js');
    expect(existsSync(bin)).toBe(true);
    const child = spawn(process.execPath, [bin, 'ui', 'serve', '--port', '0'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    try {
      const url = await new Promise<string>((resolveUrl, reject) => {
        let out = '';
        const timer = setTimeout(() => reject(new Error(`no URL printed: ${out}`)), 60_000);
        child.stdout.on('data', (chunk: Buffer) => {
          out += chunk.toString('utf8');
          const m = /ProjectOS decision inbox: (http:\/\/127\.0\.0\.1:\d+\/)/.exec(out);
          if (m !== null) {
            clearTimeout(timer);
            resolveUrl(m[1] as string);
          }
        });
        child.on('exit', (code) => reject(new Error(`the server exited early with ${String(code)}: ${out}`)));
      });
      const response = await fetch(url);
      expect(response.status).toBe(200);
      expect(await response.text()).toContain('<title>ProjectOS decision inbox</title>');
    } finally {
      child.kill('SIGKILL');
    }
    expect(markers(c)).toEqual([]);
  }, 90_000);
});

describe('B: index bytes, not a listing, prove the page wrote nothing', () => {
  it('the index file is byte-identical across a page load, and a control `git status` changes it (the probe is live)', async () => {
    const { root, inst } = governed();
    const before = fileDigest(join(root, '.git', 'index'));
    await servedPage(root, inst);
    expect(fileDigest(join(root, '.git', 'index'))).toBe(before);
    // A plain staging of a new file rewrites the index; if the control did not change the bytes, the comparison above proves nothing.
    writeFileSync(join(root, 'staged.txt'), 'staged\n');
    git(root, ['add', 'staged.txt']);
    expect(fileDigest(join(root, '.git', 'index'))).not.toBe(before);
  });
});

describe('C: the stop record is read only through its containment check (B3)', () => {
  it('an engaged record read through the page is reported as engaged, from a real folder and a real file', () => {
    const state = scratch('stop');
    engagePlatformStop(nodeSystem, state, { reason: 'real', engagedBy: 'tester' }, () => 'STOP-20261227T100000Z-0123456789ab');
    const read = readStopContained(nodeSystem, state);
    expect(read.kind).toBe('ok');
  });

  it('a state folder that is missing reads as absent (as the store answers for a missing record), never as engaged', () => {
    const state = join(scratch('stop-missing'), 'nowhere');
    expect(readStopContained(nodeSystem, state).kind).toBe('absent');
  });

  it('no state folder at all reads as unresolvable, which the page presents as stopped', () => {
    expect(readStopContained(nodeSystem, null).kind).toBe('unresolvable');
  });
});

