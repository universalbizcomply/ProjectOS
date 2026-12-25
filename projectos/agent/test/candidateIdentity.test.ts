/**
 * Naming the exact bytes a commit would record — against a real repository, not a fixture.
 *
 * WHAT THESE PROVE. A gatekeeper decision binds project, phase, `subjectCommit` and `requestDigest`,
 * and `subjectCommit` is HEAD: the BASE the work sits on. The work is uncommitted, so HEAD names none
 * of it, and until the candidate identity existed an approval to commit was an approval of bytes the
 * reviewer had never seen. These tests are the difference between "the reviewer read a summary of the
 * run" and "the decision is about these bytes".
 *
 * REAL GIT, REAL TEMPORARY REPOSITORIES. A stub would prove the encoding agrees with itself. What has
 * to be true is that git and this module agree about what changed, including the cases that are easy
 * to miss — a file that appears, a file that disappears, a rename that is really a delete and an add.
 *
 * Created in PROJECTOS-AUTOMATIC-TECHNICAL-CONTINUATION1A.
 */
import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, renameSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { nodeSystem, resolveBoundGit } from '../src/system.js';
import { computeCandidateIdentity, candidateDigest, describeCandidateDrift } from '../src/loop/candidateIdentity.js';

const sys = nodeSystem;
const GIT = resolveBoundGit(process.env);

function git(root: string, ...args: string[]): void {
  execFileSync(GIT as string, ['-C', root, ...args], { stdio: 'pipe' });
}

/** A repository with one commit, so there is a base for a candidate to sit on. */
function repo(): string {
  const root = mkdtempSync(join(tmpdir(), 'projectos-candidate-'));
  git(root, 'init', '--quiet', '--initial-branch=work');
  git(root, 'config', 'user.email', 'test@example.invalid');
  git(root, 'config', 'user.name', 'ProjectOS Test');
  writeFileSync(join(root, 'base.txt'), 'base\n');
  git(root, 'add', '--', 'base.txt');
  git(root, 'commit', '--quiet', '-m', 'base');
  return root;
}

function digestOf(root: string): string {
  const r = computeCandidateIdentity(sys, root);
  if (!r.ok) throw new Error(`identity refused: ${r.problems.join('; ')}`);
  return r.identity.digest;
}

describe('the candidate is named at all', () => {
  it('gives a clean tree a real, stable identity rather than an unknown one', () => {
    const root = repo();
    const first = computeCandidateIdentity(sys, root);
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error('unreachable');
    expect(first.identity.entries).toEqual([]);
    expect(first.identity.digest).toBe(candidateDigest([]));
    // "Nothing to commit" and "the candidate is unknown" must stay different answers.
    expect(digestOf(root)).toBe(first.identity.digest);
    rmSync(root, { recursive: true, force: true });
  });

  it('is deterministic: naming the same unchanged candidate twice gives the same digest', () => {
    const root = repo();
    writeFileSync(join(root, 'base.txt'), 'base\nchanged\n');
    expect(digestOf(root)).toBe(digestOf(root));
    rmSync(root, { recursive: true, force: true });
  });

  it('records the git blob id of the working-tree content, not a hash of its own invention', () => {
    const root = repo();
    writeFileSync(join(root, 'base.txt'), 'base\nchanged\n');
    const r = computeCandidateIdentity(sys, root);
    if (!r.ok) throw new Error('unreachable');
    const entry = r.identity.entries.find((e) => e.path === 'base.txt');
    const fromGit = execFileSync(GIT as string, ['-C', root, 'hash-object', '--', 'base.txt'], { encoding: 'utf8' }).trim();
    expect(entry?.blob).toBe(fromGit);
    rmSync(root, { recursive: true, force: true });
  });
});

describe('every material change to the candidate changes its identity', () => {
  it('ONE BYTE of a modified file', () => {
    const root = repo();
    writeFileSync(join(root, 'base.txt'), 'base\nreviewed\n');
    const reviewed = digestOf(root);
    writeFileSync(join(root, 'base.txt'), 'base\nreviewee\n'); // one byte, same length
    expect(digestOf(root)).not.toBe(reviewed);
    rmSync(root, { recursive: true, force: true });
  });

  it('a file ADDED after review', () => {
    const root = repo();
    writeFileSync(join(root, 'base.txt'), 'base\nreviewed\n');
    const reviewed = digestOf(root);
    writeFileSync(join(root, 'extra.txt'), 'snuck in\n');
    expect(digestOf(root)).not.toBe(reviewed);
    rmSync(root, { recursive: true, force: true });
  });

  it('a file DELETED after review', () => {
    const root = repo();
    writeFileSync(join(root, 'base.txt'), 'base\nreviewed\n');
    writeFileSync(join(root, 'second.txt'), 'second\n');
    const reviewed = digestOf(root);
    rmSync(join(root, 'second.txt'));
    expect(digestOf(root)).not.toBe(reviewed);
    rmSync(root, { recursive: true, force: true });
  });

  it('a TRACKED file deleted from the working tree', () => {
    const root = repo();
    const before = digestOf(root);
    rmSync(join(root, 'base.txt'));
    const r = computeCandidateIdentity(sys, root);
    if (!r.ok) throw new Error('unreachable');
    expect(r.identity.digest).not.toBe(before);
    const entry = r.identity.entries.find((e) => e.path === 'base.txt');
    expect(entry?.state).toBe('deleted');
    expect(entry?.blob).toBeNull();
    rmSync(root, { recursive: true, force: true });
  });

  it('a RENAME, which is a delete and an add', () => {
    const root = repo();
    writeFileSync(join(root, 'a.txt'), 'content\n');
    git(root, 'add', '--', 'a.txt');
    git(root, 'commit', '--quiet', '-m', 'add a');
    const reviewed = digestOf(root);
    renameSync(join(root, 'a.txt'), join(root, 'b.txt'));
    const r = computeCandidateIdentity(sys, root);
    if (!r.ok) throw new Error('unreachable');
    expect(r.identity.digest).not.toBe(reviewed);
    expect(r.identity.entries.map((e) => e.path).sort()).toEqual(['a.txt', 'b.txt']);
    rmSync(root, { recursive: true, force: true });
  });

  // THE CASE THAT FOUND A REAL DEFECT. Plain `git status --porcelain` collapses a wholly-untracked
  // directory to `deep/`, so the candidate named a directory it could not hash and every file beneath
  // it was invisible. `-uall` is what makes the entries below individual paths.
  it('a file in a NESTED untracked directory, so the boundary is not only the top level', () => {
    const root = repo();
    mkdirSync(join(root, 'deep', 'deeper'), { recursive: true });
    writeFileSync(join(root, 'deep', 'deeper', 'x.txt'), 'one\n');
    const first = computeCandidateIdentity(sys, root);
    if (!first.ok) throw new Error(`identity refused: ${first.problems.join('; ')}`);
    expect(first.identity.entries.map((e) => e.path)).toEqual(['deep/deeper/x.txt']);

    writeFileSync(join(root, 'deep', 'deeper', 'x.txt'), 'two\n');
    expect(digestOf(root)).not.toBe(first.identity.digest);

    // A SECOND file in the same untracked directory must also be its own entry — the collapsed form
    // would have reported one unchanged path for two different worlds.
    const two = digestOf(root);
    writeFileSync(join(root, 'deep', 'deeper', 'y.txt'), 'sibling\n');
    expect(digestOf(root)).not.toBe(two);
    rmSync(root, { recursive: true, force: true });
  });

  // THE BOUNDARY IS PART OF THE IDENTITY, which is why unrelated drift needs no separate check: a
  // path joining or leaving the changed set moves the sorted list and therefore the digest.
  it('content moved between two candidate files, leaving both sets the same size', () => {
    const root = repo();
    writeFileSync(join(root, 'one.txt'), 'alpha\n');
    writeFileSync(join(root, 'two.txt'), 'beta\n');
    const reviewed = digestOf(root);
    writeFileSync(join(root, 'one.txt'), 'beta\n');
    writeFileSync(join(root, 'two.txt'), 'alpha\n');
    expect(digestOf(root)).not.toBe(reviewed);
    rmSync(root, { recursive: true, force: true });
  });
});

describe('a refusal can say what drifted', () => {
  it('names the added, changed and removed paths rather than printing two hex strings', () => {
    const root = repo();
    writeFileSync(join(root, 'kept.txt'), 'kept\n');
    writeFileSync(join(root, 'goes.txt'), 'goes\n');
    const before = computeCandidateIdentity(sys, root);
    if (!before.ok) throw new Error('unreachable');
    writeFileSync(join(root, 'kept.txt'), 'kept differently\n');
    rmSync(join(root, 'goes.txt'));
    writeFileSync(join(root, 'arrives.txt'), 'arrives\n');
    const after = computeCandidateIdentity(sys, root);
    if (!after.ok) throw new Error('unreachable');

    const drift = describeCandidateDrift(before.identity.entries, after.identity.entries).join(' | ');
    expect(drift).toContain('content changed since review: kept.txt');
    expect(drift).toContain('added since review: arrives.txt');
    // `goes.txt` is still a candidate path — it is now a DELETION, which is itself a change.
    expect(drift).toContain('goes.txt');
    rmSync(root, { recursive: true, force: true });
  });
});

describe('naming fails closed', () => {
  it('refuses rather than returning a partial identity when the checkout cannot be read', () => {
    const notARepo = mkdtempSync(join(tmpdir(), 'projectos-candidate-none-'));
    const r = computeCandidateIdentity(sys, notARepo);
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error('unreachable');
    expect(r.problems.join(' ')).toContain('the working tree could not be read');
    rmSync(notARepo, { recursive: true, force: true });
  });
});

/**
 * D: the records the ordering fix moved writes AHEAD of must still be INSIDE the candidate.
 *
 * The fix for candidate drift was to make the lifecycle write happen before the freeze -- NOT to
 * exclude the records from the reviewed subject. If they ever leave the candidate, a phase record
 * or a declared current-state could change between review and commit without refusal, which is the
 * failure the drift check exists to prevent. This pins the membership the fix relies on.
 */
const NL = String.fromCharCode(10);

describe('phase and current-state records remain part of the reviewed candidate', () => {
  it('a phase record change moves the digest', () => {
    const root = repo();
    mkdirSync(join(root, '.projectops', 'phases'), { recursive: true });
    writeFileSync(join(root, '.projectops', 'phases', 'validation-cache.json'), '{"status":"validating"}' + NL);
    const before = digestOf(root);
    writeFileSync(join(root, '.projectops', 'phases', 'validation-cache.json'), '{"status":"awaiting_review"}' + NL);
    expect(digestOf(root)).not.toBe(before);
    rmSync(root, { recursive: true, force: true });
  });

  it('a declared current-state change moves the digest', () => {
    const root = repo();
    mkdirSync(join(root, '.projectops'), { recursive: true });
    writeFileSync(join(root, '.projectops', 'current-state-abc123.json'), '{"activePhase":null}' + NL);
    const before = digestOf(root);
    writeFileSync(join(root, '.projectops', 'current-state-abc123.json'), '{"activePhase":"validation-cache"}' + NL);
    expect(digestOf(root)).not.toBe(before);
    rmSync(root, { recursive: true, force: true });
  });
});

/* ------------------------------------------------------------------------------------------------
 * Contract 5, LOSSLESS-NAMING: every name exactly as Git holds it, against a real Git.
 * --------------------------------------------------------------------------------------------- */

function gitOut(root: string, ...args: string[]): string {
  return execFileSync(GIT as string, ['-C', root, ...args], { stdio: 'pipe', encoding: 'utf8' });
}

function named(root: string) {
  const r = computeCandidateIdentity(sys, root);
  if (!r.ok) throw new Error(`identity refused: ${r.problems.join('; ')}`);
  return r.identity;
}

/**
 * How main named a candidate before contract 5, for names Git does not escape: the newline form, trimmed, a rename read
 * from its arrow. Kept here only as the yardstick for N3 (an already-nameable candidate keeps its entries and digest).
 */
function namedAsBefore(root: string): { digest: string; entries: { path: string; state: string; blob: string | null; mode: string }[] } {
  const paths = new Set<string>();
  for (const raw of gitOut(root, 'status', '--porcelain', '--untracked-files=all').split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (line.trim() === '') continue;
    const rest = line.slice(2).trim();
    if (/[RC]/.test(line.slice(0, 2)) && rest.includes(' -> ')) for (const side of rest.split(' -> ')) paths.add(side);
    else paths.add(rest);
  }
  const sorted = [...paths].sort();
  const modes = new Map<string, string>();
  for (const record of gitOut(root, 'ls-files', '--stage', '-z', '--', ...sorted).split('\0')) {
    const tab = record.indexOf('\t');
    if (tab !== -1) modes.set(record.slice(tab + 1), record.slice(0, record.indexOf(' ')));
  }
  const entries = sorted.map((path) => {
    const present = sys.exists(`${root}/${path}`);
    return { path, state: present ? 'present' : 'deleted', blob: present ? gitOut(root, 'hash-object', '-t', 'blob', '--', path).trim() : null, mode: modes.get(path) ?? '100644' };
  });
  return { digest: candidateDigest(entries as never), entries };
}

describe('[contract 5] a name is carried exactly, whatever it holds', () => {
  it('a name outside ASCII, with Git told to escape such names: named as it is, and its bytes are the identity\u2019s', () => {
    const root = repo();
    git(root, 'config', 'core.quotePath', 'true');
    writeFileSync(join(root, 'caf\u00e9 \u65e5\u672c.txt'), 'one\n');
    // What the old form printed for this file is the escaped spelling the candidate could not be named from.
    expect(gitOut(root, 'status', '--porcelain', '--untracked-files=all')).toContain('\\303\\251');
    const first = named(root);
    expect(first.entries.map((e) => e.path)).toEqual(['caf\u00e9 \u65e5\u672c.txt']);
    expect(first.entries[0]?.state).toBe('present');
    expect(first.entries[0]?.blob).toBe(gitOut(root, 'hash-object', '-t', 'blob', '--', 'caf\u00e9 \u65e5\u672c.txt').trim());
    writeFileSync(join(root, 'caf\u00e9 \u65e5\u672c.txt'), 'two\n');
    expect(named(root).digest).not.toBe(first.digest);
    rmSync(root, { recursive: true, force: true });
  });

  it('a tracked name outside ASCII keeps the mode the index records, and a deletion of it is named', () => {
    const root = repo();
    writeFileSync(join(root, 'r\u00e9sum\u00e9.sh'), 'echo\n');
    git(root, 'add', '--', 'r\u00e9sum\u00e9.sh');
    git(root, 'update-index', '--chmod=+x', '--', 'r\u00e9sum\u00e9.sh');
    git(root, 'commit', '--quiet', '-m', 'tracked');
    writeFileSync(join(root, 'r\u00e9sum\u00e9.sh'), 'echo changed\n');
    expect(named(root).entries).toEqual([expect.objectContaining({ path: 'r\u00e9sum\u00e9.sh', state: 'present', mode: '100755' })]);
    rmSync(join(root, 'r\u00e9sum\u00e9.sh'));
    expect(named(root).entries).toEqual([{ path: 'r\u00e9sum\u00e9.sh', state: 'deleted', blob: null, mode: '100755' }]);
    rmSync(root, { recursive: true, force: true });
  });

  it('a name with spaces inside and at the front is not trimmed', () => {
    const root = repo();
    writeFileSync(join(root, ' lead and middle.txt'), 'x\n');
    expect(named(root).entries.map((e) => e.path)).toEqual([' lead and middle.txt']);
    rmSync(root, { recursive: true, force: true });
  });

  it.skipIf(process.platform === 'win32')('names this platform cannot hold on Windows: a quote, a backslash, a star, a trailing space, a newline', () => {
    const root = repo();
    const names = ['a"b.txt', 'a\\b.txt', '*.txt', 'trail.txt ', 'two\nlines.txt'];
    for (const n of names) writeFileSync(join(root, n), `${n}\n`);
    const id = named(root);
    expect(id.entries.map((e) => e.path)).toEqual([...names].sort());
    expect(id.entries.every((e) => e.state === 'present' && e.blob !== null)).toBe(true);
    rmSync(root, { recursive: true, force: true });
  });

  it('a name that is also a pattern names one file: the mode of the file the pattern would match is not taken', () => {
    const root = repo();
    writeFileSync(join(root, 'a1.txt'), 'the file a pattern would match\n');
    writeFileSync(join(root, 'a[1].txt'), 'the file that is named\n');
    git(root, 'add', '--', 'a1.txt', ':(literal)a[1].txt');
    // The NAMED file is the executable one, so its own record must be the one read: the default mode would be wrong.
    git(root, '--literal-pathspecs', 'update-index', '--chmod=+x', '--', 'a[1].txt');
    git(root, 'commit', '--quiet', '-m', 'two files');
    writeFileSync(join(root, 'a[1].txt'), 'changed\n');
    expect(named(root).entries).toEqual([expect.objectContaining({ path: 'a[1].txt', state: 'present', mode: '100755' })]);
    rmSync(root, { recursive: true, force: true });
  });

  it('a STAGED rename is one record with two names, and both are entries', () => {
    const root = repo();
    writeFileSync(join(root, 'old name.txt'), 'a line\nanother line\nand a third\n');
    git(root, 'add', '--', 'old name.txt');
    git(root, 'commit', '--quiet', '-m', 'file');
    git(root, 'mv', '--', 'old name.txt', 'n\u00e9w name.txt');
    expect(gitOut(root, 'status', '--porcelain', '-z')).toMatch(/^R  /);
    expect(named(root).entries.map((e) => `${e.path}:${e.state}`)).toEqual(['n\u00e9w name.txt:present', 'old name.txt:deleted']);
    rmSync(root, { recursive: true, force: true });
  });

  it('a STAGED copy is one record with two names, and both are entries', () => {
    const root = repo();
    git(root, 'config', 'status.renames', 'copies');
    const body = Array.from({ length: 40 }, (_v, i) => `line ${i}\n`).join('');
    writeFileSync(join(root, 'source.txt'), body);
    git(root, 'add', '--', 'source.txt');
    git(root, 'commit', '--quiet', '-m', 'source');
    writeFileSync(join(root, 'copy.txt'), body);
    writeFileSync(join(root, 'source.txt'), `${body}one more line\n`);
    git(root, 'add', '--', 'copy.txt', 'source.txt');
    expect(gitOut(root, 'status', '--porcelain', '-z').split('\0').some((f) => f.startsWith('C  '))).toBe(true);
    expect(named(root).entries.map((e) => `${e.path}:${e.state}`)).toEqual(['copy.txt:present', 'source.txt:present']);
    rmSync(root, { recursive: true, force: true });
  });

  it('an UNMERGED path has no one recorded mode, so the candidate is not named', () => {
    const root = repo();
    git(root, 'checkout', '--quiet', '-b', 'other');
    writeFileSync(join(root, 'base.txt'), 'theirs\n');
    git(root, 'commit', '--quiet', '-am', 'theirs');
    git(root, 'checkout', '--quiet', 'work');
    writeFileSync(join(root, 'base.txt'), 'ours\n');
    git(root, 'commit', '--quiet', '-am', 'ours');
    try {
      git(root, 'merge', '--quiet', 'other');
    } catch {
      // The conflict is the point.
    }
    expect(gitOut(root, 'status', '--porcelain', '-z')).toMatch(/^UU base\.txt\0/);
    const r = computeCandidateIdentity(sys, root);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problems.join(' ')).toContain('an unmerged path');
    rmSync(root, { recursive: true, force: true });
  });

  it('[N3] a candidate that could be named before is named the same: entries and digest', () => {
    const root = repo();
    mkdirSync(join(root, 'src', 'deep'), { recursive: true });
    writeFileSync(join(root, 'src', 'kept.ts'), 'kept\n');
    writeFileSync(join(root, 'src', 'gone.ts'), 'gone\n');
    writeFileSync(join(root, 'src', 'moved.ts'), 'moved one\nmoved two\nmoved three\n');
    writeFileSync(join(root, 'run.sh'), 'echo\n');
    git(root, 'add', '--', 'src', 'run.sh');
    git(root, 'update-index', '--chmod=+x', '--', 'run.sh');
    git(root, 'commit', '--quiet', '-m', 'files');
    writeFileSync(join(root, 'src', 'kept.ts'), 'kept, changed\n');
    writeFileSync(join(root, 'run.sh'), 'echo changed\n');
    rmSync(join(root, 'src', 'gone.ts'));
    git(root, 'mv', '--', 'src/moved.ts', 'src/arrived.ts');
    writeFileSync(join(root, 'src', 'deep', 'new.ts'), 'new\n');
    writeFileSync(join(root, 'staged.txt'), 'staged\n');
    git(root, 'add', '--', 'staged.txt');
    const now = named(root);
    const before = namedAsBefore(root);
    expect(now.entries).toEqual(before.entries);
    expect(now.digest).toBe(before.digest);
    expect(now.entries.map((e) => e.path)).toEqual(['run.sh', 'src/arrived.ts', 'src/deep/new.ts', 'src/gone.ts', 'src/kept.ts', 'src/moved.ts', 'staged.txt']);
    rmSync(root, { recursive: true, force: true });
  });
});

describe('[C5-CODEX-F02] a drift line shows an unusual name quoted', () => {
  it.each<[string, string]>([
    ['src/plain.ts', 'added since review: src/plain.ts'],
    ['src/two\nlines.ts', 'added since review: "src/two\\nlines.ts"'],
    ['src/my file.ts', 'added since review: "src/my file.ts"'],
    ['src/caf\u00e9.ts', 'added since review: "src/caf\u00e9.ts"'],
    ['src/a\u001b[31m.ts', 'added since review: "src/a\\u001b[31m.ts"'],
  ])('%j', (path, line) => {
    expect(describeCandidateDrift([], [{ path, state: 'present', blob: 'a'.repeat(40), mode: '100644' }])).toEqual([line]);
  });
});
