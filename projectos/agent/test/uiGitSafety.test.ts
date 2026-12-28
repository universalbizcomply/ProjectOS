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
import { chmodSync, existsSync, linkSync, mkdirSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { engagePlatformStop } from '../src/loop/platformStop.js';
import { nodeSystem, type System } from '../src/system.js';
import { serveUi } from '../src/commands/ui.js';
import { readStopContained } from '../src/ui/stop.js';
import { ctxFor, confirmInstallation, canonicalPath, commitInbox, fileDigest, git, makeCheckout, makeInstallation, makeProjectCheckout, PROJECT, scratch, seedCard, STANDARD_CARDS, TENANT, treeDigest, cleanupScratch, AGENT_ROOT, NOW, fixedClock } from './support/uiWorld.js';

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

/** A tracked file that really changes: a committed note, then a change of a different length (so git cannot mistake it). */
function changeTracked(root: string): void {
  writeFileSync(join(root, 'note.txt'), 'one\n');
  git(root, ['add', 'note.txt']);
  git(root, ['-c', 'user.name=test', '-c', 'user.email=test@test.invalid', 'commit', '-q', '--no-verify', '-m', 'note']);
  writeFileSync(join(root, 'note.txt'), 'two, changed in length\n');
}

/** Replace a folder by a junction to the same content, moved out of the way. */
function junctionOver(path: string): void {
  const target = join(scratch('junction-target'), 'target');
  renameSync(path, target);
  symlinkSync(target, path, 'junction');
}

/** The first committed inbox version on disk, relative to the checkout, for a plain `hash-object` control. */
function firstRecordPath(root: string): string {
  const cards = join(root, '.projectops', 'inbox', TENANT, 'cards');
  return posix(join(cards, readdirSync(cards)[0] as string, '0001.json').slice(root.length + 1));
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
  if (served.handle === undefined) throw new Error(`the page did not start: ${served.lines.join(' | ').replace(/this password: \S+/, 'this password: [masked]')}`);
  try {
    const response = await fetch(served.handle.url, { headers: { Authorization: `Basic ${Buffer.from(`owner:${served.handle.key}`, 'utf8').toString('base64')}` } });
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
    // The fsmonitor canary is proven live by the same run, not assumed: a plain status refreshes the index through it.
    expect(exists(c.marks.fsmonitor), 'the fsmonitor canary is live').toBe(true);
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

    expect(page.html).toContain("The owner's emergency stop is engaged");
    expect(markers(c)).toEqual([]);
    expect(treeDigest(inst.stateDir)).toBe(stateBefore);
    expect(treeDigest(root)).toBe(checkoutBefore);
  });

  it('control: plain git follows a configuration include into a diff program, under piped output (the include canary is live)', () => {
    const { root } = governed();
    const outside = scratch('include-control');
    const mark = join(outside, 'included.mark');
    writeFileSync(join(outside, 'extra.gitconfig'), `[diff]\n\texternal = ${canaryScript(outside, 'included-diff.sh', mark)}\n`);
    git(root, ['config', 'include.path', posix(join(outside, 'extra.gitconfig'))]);
    changeTracked(root);
    plain(root, ['diff', 'HEAD']);
    expect(existsSync(mark), 'the included external diff program ran for a plain git diff').toBe(true);
  });

  it('a configuration include is refused by name, and the included diff program never runs', async () => {
    const { root, inst } = governed();
    const outside = scratch('include');
    const mark = join(outside, 'included.mark');
    writeFileSync(join(outside, 'extra.gitconfig'), `[diff]\n\texternal = ${canaryScript(outside, 'included-diff.sh', mark)}\n`);
    git(root, ['config', 'include.path', posix(join(outside, 'extra.gitconfig'))]);
    changeTracked(root);
    const page = await servedPage(root, inst);
    expect(page.html).toContain('The inbox is unavailable');
    expect(page.html).toContain('includes another file');
    expect(page.html).not.toContain('Pay the supplier invoice');
    expect(existsSync(mark)).toBe(false);
  });

  it('a configuration that sets core.worktree is refused by name: the page does not read a worktree it was not given', async () => {
    const { root, inst } = governed();
    const elsewhere = scratch('worktree');
    git(root, ['config', 'core.worktree', posix(elsewhere)]);
    const page = await servedPage(root, inst);
    expect(page.html).toContain('sets its worktree');
    expect(page.html).not.toContain('Pay the supplier invoice');
  });

  // WHAT THIS REACHES (stated, not hidden): the real entry derives its installation and state folder from the host account
  // (no override exists, by design: see nodeRuntimeRoot.ts), so a temporary installation cannot be put in front of it without
  // changing bin/projectos.js. The checkout here is therefore NOT registered, and the gather stops at the identity step.
  // The inbox, status and own-project reads are covered through serveUi in the tests above.
  it('the real bin entry fires no canary in an unregistered checkout, and stops at identity (async dispatch through bin/projectos.js)', async () => {
    const root = makeProjectCheckout(PROJECT);
    const c = plantCanaries(root);
    signedHead(root);
    const bin = resolve(AGENT_ROOT, 'bin', 'projectos.js');
    expect(existsSync(bin)).toBe(true);
    const child = spawn(process.execPath, [bin, 'ui', 'serve', '--port', '0'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    try {
      const { url, key } = await new Promise<{ url: string; key: string }>((resolveUrl, reject) => {
        let out = '';
        const timer = setTimeout(() => reject(new Error(`no URL printed: ${out.replace(/this password: \S+/, 'this password: [masked]')}`)), 60_000);
        child.stdout.on('data', (chunk: Buffer) => {
          out += chunk.toString('utf8');
          const m = /ProjectOS decision inbox: (http:\/\/127\.0\.0\.1:\d+\/)/.exec(out);
          const k = /this password: (\S+)/.exec(out);
          if (m !== null && k !== null) {
            clearTimeout(timer);
            resolveUrl({ url: m[1] as string, key: k[1] as string });
          }
        });
        child.on('exit', (code) => reject(new Error(`the server exited early with ${String(code)}: ${out.replace(/this password: \S+/, 'this password: [masked]')}`)));
      });
      const response = await fetch(url, { headers: { Authorization: `Basic ${Buffer.from(`owner:${key}`, 'utf8').toString('base64')}` } });
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(html).toContain('<title>ProjectOS decision inbox</title>');
      // The child reaches the identity step and no further: its banner says the checkout is not set up, and no card is shown.
      expect(html).toContain('This checkout is not set up for the inbox');
      expect(html).not.toContain('Pay the supplier invoice');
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

/**
 * A repository that enables worktree configuration, with a clean filter in `.git/config.worktree` that marks when it runs.
 * The filter value is QUOTED in the file: git config reads an unquoted `;` as a comment, which would cut the command short.
 */
function worktreeCanary(root: string): string {
  const mark = join(scratch('worktree-canary'), 'worktree.mark');
  git(root, ['config', 'core.repositoryformatversion', '1']);
  git(root, ['config', 'extensions.worktreeConfig', 'true']);
  writeFileSync(join(root, '.gitattributes'), '* filter=wtcanary\n');
  writeFileSync(join(root, '.git', 'config.worktree'), `[filter "wtcanary"]\n\tclean = "sh -c 'echo HIT >> \\"${posix(mark)}\\"; cat'"\n`);
  return mark;
}

describe('R1: worktree configuration and attributes files are refused by name, and their canary never fires', () => {
  it('control: under extensions.worktreeConfig, plain git reads .git/config.worktree and runs its clean filter on a committed record', () => {
    const { root } = governed();
    const mark = worktreeCanary(root);
    plain(root, ['hash-object', '--', firstRecordPath(root)]);
    expect(existsSync(mark), 'the worktree-file clean filter ran for a plain git read').toBe(true);
  });

  it('the served page refuses the repository by name, and the worktree canary does not fire', async () => {
    const { root, inst } = governed();
    const mark = worktreeCanary(root);
    const page = await servedPage(root, inst);
    // The worktree configuration file is judged first, so it is the reason named here; either refusal is a refusal.
    expect(page.html).toMatch(/has a worktree configuration file \(\.git\/config\.worktree\)|enables worktree-specific configuration/);
    expect(page.html).toContain('This checkout is not set up for the inbox');
    expect(page.html).not.toContain('Pay the supplier invoice');
    expect(existsSync(mark)).toBe(false);
  });

  it('extensions.worktreeConfig alone (no worktree file) is refused by name, from the configuration read', async () => {
    const { root, inst } = governed();
    git(root, ['config', 'core.repositoryformatversion', '1']);
    git(root, ['config', 'extensions.worktreeConfig', 'true']);
    const page = await servedPage(root, inst);
    expect(page.html).toContain('enables worktree-specific configuration');
    expect(page.html).not.toContain('Pay the supplier invoice');
  });

  it('a worktree configuration file alone (without the extension) is refused too', async () => {
    const { root, inst } = governed();
    writeFileSync(join(root, '.git', 'config.worktree'), '[core]\n\tbare = false\n');
    const page = await servedPage(root, inst);
    expect(page.html).toContain('it has a worktree configuration file (.git/config.worktree)');
    expect(page.html).not.toContain('Pay the supplier invoice');
  });

  it('core.attributesFile is refused by name, and the page reads nothing through it', async () => {
    const { root, inst } = governed();
    const attributes = join(scratch('attributes'), 'attributes');
    writeFileSync(attributes, '* filter=wtcanary\n');
    git(root, ['config', 'core.attributesFile', posix(attributes)]);
    const page = await servedPage(root, inst);
    expect(page.html).toContain('sets an attributes file');
    expect(page.html).not.toContain('Pay the supplier invoice');
  });
});

describe('R2: the .git shape is checked before any git run: a pointer, a junction or a shared name is refused', () => {
  it('a registered sibling whose .git is a pointer file to ANOTHER repository is not read: its branch is never shown', async () => {
    const root = makeProjectCheckout(PROJECT, { currentStatePath: '.projectops/current-state.json' });
    writeFileSync(join(root, '.projectops', 'current-state.json'), `${JSON.stringify({ projectId: PROJECT, currentStatus: 'IN EXECUTION', activePhase: 'p1', lastUpdated: NOW })}\n`);
    for (const spec of STANDARD_CARDS) seedCard(root, spec);
    commitInbox(root);
    const sibling = makeProjectCheckout('other', 'none');
    const foreign = makeCheckout();
    git(foreign, ['checkout', '-q', '-b', 'foreign-branch']);
    rmSync(join(sibling, '.git'), { recursive: true, force: true });
    writeFileSync(join(sibling, '.git'), `gitdir: ${posix(join(foreign, '.git'))}\n`);
    const inst = makeInstallation([
      { projectId: PROJECT, tenant: TENANT, governedRoot: canonicalPath(root) },
      { projectId: 'other', tenant: TENANT, repository: 'github.com/universalbizcomply/other', governedRoot: canonicalPath(sibling) },
    ]);
    confirmInstallation(inst);
    const page = await servedPage(root, inst);
    expect(page.html).toContain('Pay the supplier invoice');
    expect(page.html).toContain('not its own real checkout');
    expect(page.html).not.toContain('foreign-branch');
  });

  it('a served checkout whose .git is a junction is refused by name, and no card is shown', async () => {
    const { root, inst } = governed();
    junctionOver(join(root, '.git'));
    const page = await servedPage(root, inst);
    expect(page.html).toContain('its .git is a file, a link or a junction');
    expect(page.html).not.toContain('Pay the supplier invoice');
  });

  it('a .git/config with a second name (a hard link) is refused by name, and no card is shown', async () => {
    const { root, inst } = governed();
    linkSync(join(root, '.git', 'config'), join(scratch('config-second-name'), 'config-copy'));
    const page = await servedPage(root, inst);
    expect(page.html).toContain('has another name (a hard link)');
    expect(page.html).not.toContain('Pay the supplier invoice');
  });

  it('a .git/config that is a symbolic link is refused by name, and the link is never followed', async () => {
    const { root, inst } = governed();
    const elsewhere = join(scratch('config-target'), 'config');
    renameSync(join(root, '.git', 'config'), elsewhere);
    symlinkSync(elsewhere, join(root, '.git', 'config'), 'file');
    const page = await servedPage(root, inst);
    expect(page.html).toContain('its .git/config is a link, a junction or has another name');
    expect(page.html).not.toContain('Pay the supplier invoice');
  });
});

describe('R3: a git run that does not complete is a refusal, never "no matches" (ChatGPT D03)', () => {
  // The fault is injected at the System boundary, where a real run reports its failure: the same ExecResult shape
  // nodeSystem.exec returns when the bound is reached, or the output is over its limit.
  const failing = (failure: 'timeout' | 'output-overflow', matches: (args: readonly string[]) => boolean): System => ({
    ...fixedClock(),
    exec: (cmd, args, options) => (cmd === 'git' && matches(args) ? { code: 1, stdout: '', stderr: '', failure } : nodeSystem.exec(cmd, args, options)),
  });
  for (const failure of ['timeout', 'output-overflow'] as const) {
    it(`a configuration scan that ends with ${failure} refuses the repository, and no card is shown`, async () => {
      const { root, inst } = governed();
      const page = await servedPage(root, inst, failing(failure, (args) => args.some((a) => a.startsWith('^(include'))));
      expect(page.html).toContain('did not finish');
      expect(page.html).not.toContain('Pay the supplier invoice');
    });
    it(`a filter-driver scan that ends with ${failure} is not read as "no filters": the inbox is unavailable`, async () => {
      const { root, inst } = governed();
      const page = await servedPage(root, inst, failing(failure, (args) => args.some((a) => a.startsWith('^filter'))));
      expect(page.html).toContain('The inbox is unavailable');
      expect(page.html).not.toContain('Pay the supplier invoice');
    });
  }
});

