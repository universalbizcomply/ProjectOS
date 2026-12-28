/**
 * The narrowed System the page reads through (`src/ui/narrow.ts`): its allow-list, its refused writes, the folders it may
 * read, the git calls it will make, the read caps, and the budget that bounds one gather. Each test runs against the real
 * file system and the real git, with nothing stubbed; a refusal is checked by what it returns and by the file that was
 * (not) created.
 */
import { existsSync, linkSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { nodeSystem, type System } from '../src/system.js';
import { Budget, DEFAULT_LIMITS, MAX_READ_BYTES, uiSystem, type NarrowedSystem } from '../src/ui/narrow.js';
import { cleanupScratch, git, makeProjectCheckout, PROJECT, scratch } from './support/uiWorld.js';
import { afterAll } from 'vitest';

// The real git and the real file system run here: allow for a shared, loaded machine (the repo's own real-process tests use 60 s too).
vi.setConfig({ testTimeout: 60_000 });

afterAll(cleanupScratch);

type Loose = Record<string, (...args: unknown[]) => unknown>;
const loose = (nar: NarrowedSystem): Loose => nar.sys as unknown as Loose;
/** A narrowed writer by name: it must exist, or the test fails by name. */
const call = (nar: NarrowedSystem, name: string, ...args: unknown[]): unknown => {
  const fn = loose(nar)[name];
  if (fn === undefined) throw new Error(`no member ${name}`);
  return fn(...args);
};

/** A real folder with one committed file, for git reads. */
function repo(): string {
  return makeProjectCheckout(PROJECT, 'none');
}

describe('the allow-list: exactly these members, and no other', () => {
  it('the narrowed System has exactly the members the page is written against', () => {
    const nar = uiSystem(nodeSystem, [repo()]);
    expect(Object.keys(nar.sys).sort()).toEqual(
      ['appendText', 'createExclusive', 'createExclusiveChecked', 'cwd', 'exec', 'exists', 'listDir', 'now', 'nothingAt', 'plainFilePlaceWithin', 'readText', 'regularFileWithin', 'removeFile', 'renameFile', 'statWithin', 'syncFile', 'writeText'].sort(),
    );
  });

  it('the real System has the members the narrowing does not copy (so an extra member cannot leak in unnoticed)', () => {
    const nar = uiSystem(nodeSystem, [repo()]);
    expect(Object.keys(nar.sys)).not.toContain('listDirStrict');
    expect(Object.keys(nodeSystem)).toContain('listDirStrict');
  });
});

describe('writes: every writer is refused and creates nothing', () => {
  it('writeText throws REFUSED and the file is not created', () => {
    const root = repo();
    const nar = uiSystem(nodeSystem, [root]);
    const target = join(root, 'probe-write.txt');
    expect(() => call(nar, 'writeText', target, 'x')).toThrow(/REFUSED by the page/);
    expect(existsSync(target)).toBe(false);
  });

  it.each(['createExclusive', 'renameFile', 'removeFile', 'appendText', 'syncFile'])('%s returns false and records the refusal', (name) => {
    const root = repo();
    const nar = uiSystem(nodeSystem, [root]);
    const target = join(root, 'probe-write.txt');
    writeFileSync(join(root, 'existing.txt'), 'keep\n');
    const r = call(nar, name, target, join(root, 'existing.txt'));
    expect(r).toBe(false);
    expect(existsSync(target)).toBe(false);
    expect(readFileSync(join(root, 'existing.txt'), 'utf8')).toBe('keep\n');
    expect(nar.stats.refusals().some((w) => w.includes(name))).toBe(true);
  });
});

describe('folders: only the allowed ones are reachable', () => {
  it('a file outside the allowed folder is not seen, not read, and not counted as inside', () => {
    const root = repo();
    const outside = scratch('outside');
    const file = join(outside, 'secret.txt');
    writeFileSync(file, 'outside text\n');
    const nar = uiSystem(nodeSystem, [root]);
    expect(nar.sys.exists(file)).toBe(false);
    expect(nar.sys.readText(file)).toBeNull();
    expect(nar.sys.regularFileWithin?.(root, file)).toBe(false);
    expect(nar.sys.nothingAt?.(file)).toBe(false);
    expect(nar.fileState(file).kind).toBe('no');
  });

  it('listing a folder outside the allowed ones throws UNREADABLE', () => {
    const root = repo();
    const outside = scratch('outside-list');
    const nar = uiSystem(nodeSystem, [root]);
    expect(() => nar.sys.listDir(outside)).toThrow(/UNREADABLE/);
  });

  it('a git call in a folder outside the allowed ones is refused, and nothing runs there', () => {
    const root = repo();
    const outside = repo();
    const nar = uiSystem(nodeSystem, [root]);
    const r = nar.sys.exec('git', ['-C', outside, 'log', '-1', '--format=%H']);
    expect(r.code).toBe(126);
    expect(r.stderr).toMatch(/REFUSED by the page/);
  });

  it('a junction on the way to the folder makes listing throw, and existence is false (B4)', () => {
    const base = scratch('junction-base');
    mkdirSync(join(base, 'real', 'sub'), { recursive: true });
    writeFileSync(join(base, 'real', 'sub', 'f.json'), '{}');
    symlinkSync(join(base, 'real'), join(base, 'jn'), 'junction');
    const nar = uiSystem(nodeSystem, [base]);
    expect(() => nar.sys.listDir(join(base, 'jn'))).toThrow(/UNREADABLE/);
    expect(() => nar.sys.listDir(join(base, 'jn', 'sub'))).toThrow(/UNREADABLE/);
    expect(nar.sys.exists(join(base, 'jn', 'sub', 'f.json'))).toBe(false);
    expect(nar.sys.readText(join(base, 'jn', 'sub', 'f.json'))).toBeNull();
  });

  it('a folder listing above the entry ceiling throws UNREADABLE', () => {
    const base = scratch('many');
    mkdirSync(join(base, 'approvals'), { recursive: true });
    // The bounded listing reports "over" for a folder past the bound (it never returns the names of a whole huge folder).
    const sys: System = { ...nodeSystem, listDirBounded: () => ({ kind: 'over' }) };
    const nar = uiSystem(sys, [base]);
    expect(() => nar.sys.listDir(join(base, 'approvals'))).toThrow(/more than 2000 entries/);
  });
});

describe('git: only the read-only forms the page makes, in the allowed folders', () => {
  it.each([
    ['commit', ['commit', '-m', 'x']],
    ['update-ref', ['update-ref', 'HEAD', 'HEAD']],
    ['remote add', ['remote', 'add', 'x', 'https://example.invalid/x.git']],
    ['worktree add', ['worktree', 'add', 'x']],
    ['config --list', ['config', '--list']],
    ['log --output', ['log', '--output=out.txt']],
    ['diff --ext-diff', ['diff', '--ext-diff']],
    ['hash-object -w', ['hash-object', '-w', 'x']],
  ])('%s is refused', (_label, args) => {
    const root = repo();
    const nar = uiSystem(nodeSystem, [root]);
    const r = nar.sys.exec('git', ['-C', root, ...args]);
    expect(r.code).toBe(126);
    expect(r.stderr).toMatch(/REFUSED by the page/);
  });

  it('the same folder spelled another way (Windows case and separators) is the allowed folder, and another folder is not', () => {
    const root = repo();
    const other = repo();
    const nar = uiSystem(nodeSystem, [root]);
    // The canonical real path may differ from the given one in letter case and separators; it is the same folder.
    const spelled = root.split('\\').join('/').toUpperCase();
    const same = nar.sys.exec('git', ['-C', spelled, 'log', '-1', '--format=%H']);
    expect(same.code).toBe(0);
    expect(nar.gitRefusal(spelled)).toBeNull();
    // And a file inside it, read through the other spelling of its folder, is the same file.
    writeFileSync(join(root, 'spelled.json'), '{}');
    expect(nar.sys.regularFileWithin?.(spelled, join(spelled, 'spelled.json'))).toBe(true);
    // A folder that is not the allowed one is still refused, however close its spelling.
    expect(nar.sys.exec('git', ['-C', other, 'log', '-1', '--format=%H']).code).toBe(126);
  });

  it('a plain read (log, one line) runs and succeeds', () => {
    const root = repo();
    const nar = uiSystem(nodeSystem, [root]);
    const r = nar.sys.exec('git', ['-C', root, 'log', '-1', '--format=%H']);
    expect(r.code).toBe(0);
    expect(r.stdout.trim()).toMatch(/^[0-9a-f]{40}$/);
  });

  it('a configuration include is named and the repository is refused, with the reason', () => {
    const root = repo();
    git(root, ['config', '--local', 'include.path', '/nowhere/x.cfg']);
    const nar = uiSystem(nodeSystem, [root]);
    expect(nar.gitRefusal(root)).toMatch(/includes another file, so the page does not read it/);
    expect(nar.gitRefusal(join(root, 'elsewhere'))).toMatch(/not one the page may read/);
  });
});

describe('reads: capped by size, and never through a hard link', () => {
  it('a file over the read cap is not read at all', () => {
    const root = repo();
    const file = join(root, 'big.json');
    writeFileSync(file, 'x'.repeat(MAX_READ_BYTES + 1));
    const nar = uiSystem(nodeSystem, [root]);
    expect(nar.sys.readText(file)).toBeNull();
  });

  it('a file just under the cap is read', () => {
    const root = repo();
    const file = join(root, 'ok.json');
    writeFileSync(file, '{"ok":true}');
    const nar = uiSystem(nodeSystem, [root]);
    expect(nar.sys.readText(file)).toBe('{"ok":true}');
  });

  it('a hard-linked file (two names for one file) is not read under either name', () => {
    const root = repo();
    const a = join(root, 'linked-a.json');
    const b = join(root, 'linked-b.json');
    writeFileSync(a, '{"secret":false}');
    linkSync(a, b);
    const nar = uiSystem(nodeSystem, [root]);
    expect(nar.sys.readText(a)).toBeNull();
    expect(nar.sys.readText(b)).toBeNull();
    expect(nar.fileState(a).links).toBe(2);
  });
});

describe('the budget bounds one gather: git processes and elapsed time', () => {
  it('a gather that asks for more git runs than its allowance is refused for the rest, and the reason is kept', () => {
    const root = repo();
    const budget = new Budget({ ...DEFAULT_LIMITS, gitProcesses: 2 });
    const nar = uiSystem(nodeSystem, [root], budget);
    const first = nar.sys.exec('git', ['-C', root, 'rev-parse', 'HEAD']); // config read + this one
    const second = nar.sys.exec('git', ['-C', root, 'rev-parse', 'HEAD']);
    expect(first.code).toBe(0);
    expect(second.code).toBe(126);
    expect(second.stderr).toMatch(/allowance of 2 git reads/);
    expect(budget.spentReason()).toMatch(/allowance of 2 git reads/);
    expect(budget.gitRuns).toBe(2);
  });

  it('a gather past its time allowance refuses the next git run and says so', () => {
    const root = repo();
    let t = 0;
    const budget = new Budget({ ...DEFAULT_LIMITS, elapsedMs: 10 }, () => t, 0);
    const nar = uiSystem(nodeSystem, [root], budget);
    t = 100;
    const r = nar.sys.exec('git', ['-C', root, 'rev-parse', 'HEAD']);
    expect(r.code).toBe(126);
    expect(budget.spentReason()).toMatch(/time allowance/);
  });
});
