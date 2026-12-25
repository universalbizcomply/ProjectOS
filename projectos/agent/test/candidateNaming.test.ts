/**
 * NAMING THE CANDIDATE FROM `git status` (contract 3, critic findings C3-CODEX-03 and C3-CODEX-04; contract 5,
 * LOSSLESS-NAMING).
 *
 * A fake git, because each case is about exactly what one command printed or failed to print - and because some of the
 * names here (a quote, a backslash, a newline) cannot exist on every platform's disk. The same module is run against a
 * real Git in `candidateIdentity.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { candidateStatusPaths, computeCandidateIdentity } from '../src/loop/candidateIdentity.js';
import { MAX_STATUS_PATHS } from '../src/context/contextStoreGuard.js';
import type { ExecResult, System } from '../src/system.js';

const ROOT = '/repo';
const BS = String.fromCharCode(92);
const NUL = '\0';

interface Seen {
  readonly calls: string[][];
}

function sysWith(status: string, over: { present?: readonly string[]; stage?: ExecResult; seen?: Seen } = {}): System {
  const present = new Set((over.present ?? []).map((p) => `${ROOT}/${p}`));
  return {
    exists: (p: string) => present.has(p),
    exec: (_cmd: string, args: readonly string[]): ExecResult => {
      over.seen?.calls.push([...args]);
      const key = args.join(' ');
      if (key.includes('status --porcelain')) return { code: 0, stdout: status, stderr: '' };
      if (key.includes('hash-object')) return { code: 0, stdout: args.slice(args.indexOf('--') + 1).map((p) => `${'a'.repeat(39)}${p.length % 10}\n`).join(''), stderr: '' };
      if (key.includes('ls-files --stage')) return over.stage ?? { code: 0, stdout: args.slice(args.indexOf('--') + 1).filter((p) => indexedIn(status).has(p)).map((p) => `100644 ${'b'.repeat(40)} 0\t${p}\0`).join(''), stderr: '' };
      return { code: 1, stdout: '', stderr: `unexpected: ${key}` };
    },
  } as unknown as System;
}

const z = (...records: string[]): string => records.map((r) => `${r}${NUL}`).join('');

/** The paths a well-formed status answer says have an index entry: what an honest Git would then answer about. */
function indexedIn(status: string): ReadonlySet<string> {
  const read = candidateStatusPaths(status);
  return new Set(read.ok ? read.paths.filter((p) => read.inIndex.get(p) !== false) : []);
}

describe('[contract 5] the paths a status names, exactly', () => {
  it.each<[string, string, readonly string[]]>([
    ['nothing changed', '', []],
    ['a modified file', z(' M src/a.ts'), ['src/a.ts']],
    ['an untracked file', z('?? src/new.ts'), ['src/new.ts']],
    ['a name with a space', z(' M src/my file.ts'), ['src/my file.ts']],
    ['a name with a space at each end, which is not trimmed', z('??  lead.ts', '?? trail.ts '), [' lead.ts', 'trail.ts ']],
    ['a rename: the name that arrived, then the name that left', z('R  src/new.ts', 'src/old.ts'), ['src/new.ts', 'src/old.ts']],
    ['a copy: both names', z('C  src/b.ts', 'src/a.ts'), ['src/b.ts', 'src/a.ts']],
    ['a rename seen in the worktree column', z(' R src/new.ts', 'src/old.ts'), ['src/new.ts', 'src/old.ts']],
    ['a name that holds an arrow, which is only a name', z(' M src/a -> b.ts'), ['src/a -> b.ts']],
    ['a name outside ASCII, as it is', z(' M src/caf\u00e9.ts'), ['src/caf\u00e9.ts']],
    ['a name that holds a quote', z('?? src/a"b.ts'), ['src/a"b.ts']],
    ['a name that holds a backslash, which stays a backslash', z(`?? src/a${BS}b.ts`), [`src/a${BS}b.ts`]],
    ['a name that holds a newline', z('?? src/a\nb.ts'), ['src/a\nb.ts']],
    ['a name that looks like the next record', z('?? a.ts\n M b.ts'), ['a.ts\n M b.ts']],
    ['an unmerged path', z('UU src/both.ts'), ['src/both.ts']],
    ['a type change', z(' T src/link'), ['src/link']],
  ])('%s', (_name, output, paths) => {
    expect(candidateStatusPaths(output)).toMatchObject({ ok: true, paths });
  });

  it.each<[string, string]>([
    ['an answer cut short, with no end to its last record', ' M src/a.ts'],
    ['the newline form, which is a different answer', ' M src/a.ts\n'],
    ['a record with no name', z(' M ')],
    ['a record too short to hold its letters', z('M')],
    ['a record whose third character is not the space', z(' M\tsrc/a.ts')],
    ['status letters Git does not print', z('ZZ src/a.ts')],
    ['two spaces where the letters go', z('   src/a.ts')],
    ['a lower-case letter', z(' m src/a.ts')],
    ['[C5-CODEX-03] an unmerged letter beside one that is not its pair', z('UM src/a.ts')],
    ['[C5-CODEX-03] an unmerged letter alone', z('U  src/a.ts')],
    ['[C5-CODEX-03] a rename on both sides, which one record cannot carry', z('RR src/new.ts', 'src/old.ts')],
    ['[C5-CODEX-03] a rename beside a copy', z('RC src/new.ts', 'src/old.ts')],
    ['[C5-CODEX-03, second round] deleted from the index and modified, which Git never prints', z('DM src/a.ts')],
    ['[C5-CODEX-03, second round] deleted from the index and renamed in the worktree', z('DR src/new.ts', 'src/old.ts')],
    ['[C5-CODEX-03, second round] changed in the index and added in the worktree', z('MA src/a.ts')],
    ['[C5-CODEX-03, second round] changed in the index and renamed in the worktree', z('MR src/new.ts', 'src/old.ts')],
    ['half of an untracked mark', z('?M src/a.ts')],
    ['a rename with no other side', z('R  src/new.ts')],
    ['a rename whose other side is empty', z('R  src/new.ts', '')],
    ['an empty record in the middle', z(' M a.ts', '', ' M b.ts')],
    ['a name that was not valid UTF-8 and was decoded with a replacement', z(' M src/caf\uFFFD.ts')],
    ['a renamed-from name that was not valid UTF-8', z('R  src/new.ts', 'src/\uFFFD.ts')],
  ])('refused: %s', (_name, output) => {
    const read = candidateStatusPaths(output);
    expect(read.ok).toBe(false);
    expect(!read.ok && read.why).not.toBe('');
  });

  it('a rename takes exactly one more field, so the record after it is still a record', () => {
    expect(candidateStatusPaths(z('R  b.ts', 'a.ts', ' M c.ts'))).toMatchObject({ ok: true, paths: ['b.ts', 'a.ts', 'c.ts'] });
    // The field after a rename is a NAME even when it is shaped like a record.
    expect(candidateStatusPaths(z('R  b.ts', ' M a.ts', ' M c.ts'))).toMatchObject({ ok: true, paths: ['b.ts', ' M a.ts', 'c.ts'] });
  });
});

describe('[contract 5] a candidate is named exactly, whatever its file names hold', () => {
  it('asks Git for the NUL-separated form, every untracked file, and literal path matching for the modes', () => {
    const seen: Seen = { calls: [] };
    computeCandidateIdentity(sysWith(z(' M src/a[1].ts'), { present: ['src/a[1].ts'], seen }), ROOT);
    const status = seen.calls.find((c) => c.includes('status'));
    expect(status).toEqual(['-C', ROOT, 'status', '--porcelain', '-z', '--untracked-files=all']);
    const stage = seen.calls.find((c) => c.includes('ls-files'));
    expect(stage).toEqual(['-C', ROOT, '--literal-pathspecs', 'ls-files', '--stage', '-z', '--', 'src/a[1].ts']);
    const hash = seen.calls.find((c) => c.includes('hash-object'));
    expect(hash?.slice(hash.indexOf('--') + 1)).toEqual(['src/a[1].ts']);
  });

  it('[was C3-CODEX-03] a changed file with a name outside ASCII is named, and is part of the identity', () => {
    const r = computeCandidateIdentity(sysWith(z(' M src/a.ts', ' M src/caf\u00e9.ts'), { present: ['src/a.ts', 'src/caf\u00e9.ts'] }), ROOT);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.identity.entries.map((e) => `${e.path}:${e.state}`)).toEqual(['src/a.ts:present', 'src/caf\u00e9.ts:present']);
    const without = computeCandidateIdentity(sysWith(z(' M src/a.ts'), { present: ['src/a.ts'] }), ROOT);
    expect(without.ok && without.identity.digest !== r.identity.digest).toBe(true);
  });

  it('two names that differ only by a backslash and a slash are two candidates', () => {
    const slash = computeCandidateIdentity(sysWith(z('?? src/a/b.ts'), { present: ['src/a/b.ts'] }), ROOT);
    const back = computeCandidateIdentity(sysWith(z(`?? src/a${BS}b.ts`), { present: [`src/a${BS}b.ts`] }), ROOT);
    expect(slash.ok && back.ok).toBe(true);
    if (!slash.ok || !back.ok) return;
    expect(back.identity.entries.map((e) => e.path)).toEqual([`src/a${BS}b.ts`]);
    expect(back.identity.entries[0]?.state).toBe('present');
    expect(slash.identity.digest).not.toBe(back.identity.digest);
  });

  it('two names that differ only by a space at the end are two candidates', () => {
    const plain = computeCandidateIdentity(sysWith(z('?? a.ts'), { present: ['a.ts'] }), ROOT);
    const spaced = computeCandidateIdentity(sysWith(z('?? a.ts '), { present: ['a.ts '] }), ROOT);
    expect(plain.ok && spaced.ok && plain.identity.digest !== spaced.identity.digest).toBe(true);
  });

  it('a status answer that is not well formed: no identity', () => {
    for (const bad of [' M src/a.ts\n', ' M src/a.ts', z('ZZ src/a.ts'), z(' M src/caf\uFFFD.ts')]) {
      const r = computeCandidateIdentity(sysWith(bad, { present: ['src/a.ts'] }), ROOT);
      expect(r.ok).toBe(false);
      expect(!r.ok && r.problems.join(' ')).toContain('could not be read exactly');
      expect(!r.ok && r.problems.join(' ')).toContain('so the candidate cannot be named');
    }
  });

  it('[C3-CODEX-03] a staged rename names both files: which file left is part of the identity', () => {
    const one = computeCandidateIdentity(sysWith(z('R  src/new.ts', 'src/one.ts'), { present: ['src/new.ts', 'src/two.ts'] }), ROOT);
    const two = computeCandidateIdentity(sysWith(z('R  src/new.ts', 'src/two.ts'), { present: ['src/new.ts', 'src/one.ts'] }), ROOT);
    expect(one.ok && two.ok).toBe(true);
    if (!one.ok || !two.ok) return;
    expect(one.identity.entries.map((e) => `${e.path}:${e.state}`)).toEqual(['src/new.ts:present', 'src/one.ts:deleted']);
    expect(two.identity.entries.map((e) => `${e.path}:${e.state}`)).toEqual(['src/new.ts:present', 'src/two.ts:deleted']);
    expect(one.identity.digest).not.toBe(two.identity.digest);
  });
});

describe('the modes Git records are read exactly, or the candidate is not named', () => {
  const stageOf = (...records: string[]): ExecResult => ({ code: 0, stdout: z(...records), stderr: '' });
  const record = (mode: string, path: string, stage = '0'): string => `${mode} ${'b'.repeat(40)} ${stage}\t${path}`;
  const named = (stage: ExecResult, status = z(' M src/run.sh'), present: readonly string[] = ['src/run.sh']) =>
    computeCandidateIdentity(sysWith(status, { present, stage }), ROOT);

  it('[C3-CODEX-04] the modes could not be read: no identity, rather than every file at the default mode', () => {
    const r = named({ code: 1, stdout: '', stderr: 'fatal: index file corrupt' });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problems.join(' ')).toContain('the modes Git records for the changed paths could not be read');
  });

  it('[C3-CODEX-04] the modes that were read are the identity\u2019s: an executable file is not the same candidate as a plain one', () => {
    const plain = named(stageOf(record('100644', 'src/run.sh')));
    const exe = named(stageOf(record('100755', 'src/run.sh')));
    expect(plain.ok && exe.ok && plain.identity.digest !== exe.identity.digest).toBe(true);
  });

  it('[contract 5] an untracked path has no record and takes the default mode', () => {
    const r = named(stageOf(), z('?? src/run.sh'));
    expect(r.ok && r.identity.entries[0]?.mode).toBe('100644');
  });

  it('[contract 5] a name is carried to its mode unaltered', () => {
    const name = `src/a${BS}b [1].sh`;
    const r = named(stageOf(record('100755', name)), z(` M ${name}`), [name]);
    expect(r.ok && r.identity.entries[0]?.mode).toBe('100755');
  });

  it('[contract 5] an answer cut short is not read as a shorter name that was also asked about', () => {
    const cut: ExecResult = { code: 0, stdout: record('100755', 'src/run.sh'), stderr: '' };
    const r = named(cut, z(' M src/run.sh', '?? src/run.s'), ['src/run.sh', 'src/run.s']);
    expect(r.ok).toBe(false);
  });

  it.each<[string, ExecResult]>([
    ['an answer cut short', { code: 0, stdout: record('100755', 'src/run.sh'), stderr: '' }],
    ['a record that is not a record', stageOf('garbage')],
    ['a record with no tab', stageOf(`100755 ${'b'.repeat(40)} 0 src/run.sh`)],
    ['a mode that is not six octal digits', stageOf(record('10075', 'src/run.sh'))],
    ['[C5-CODEX-04] a mode with a digit that is not octal', stageOf(record('100855', 'src/run.sh'))],
    ['[C5-CODEX-04] six octal digits that are not a mode Git records', stageOf(record('777777', 'src/run.sh'))],
    ['[C5-CODEX-04] an object id of 41 characters', stageOf(`100755 ${'b'.repeat(41)} 0\tsrc/run.sh`)],
    ['[C5-CODEX-04] an object id of 39 characters', stageOf(`100755 ${'b'.repeat(39)} 0\tsrc/run.sh`)],
    ['[C5-CODEX-04] an object id that is not hexadecimal', stageOf(`100755 ${'g'.repeat(40)} 0\tsrc/run.sh`)],
    ['[C5-CODEX-02] no record at all for a path the status calls tracked', stageOf()],
    ['an empty record in the middle', stageOf(record('100755', 'src/run.sh'), '', record('100644', 'src/run.sh'))],
    ['an unmerged path, which has a mode at each stage', stageOf(record('100644', 'src/run.sh', '1'), record('100755', 'src/run.sh', '2'), record('100644', 'src/run.sh', '3'))],
    ['a path at one stage of a merge only (added by one side)', stageOf(record('100644', 'src/run.sh', '2'))],
    ['a path that was not asked about', stageOf(record('100755', 'src/run.sh'), record('100755', 'src/other.sh'))],
    ['the same path twice', stageOf(record('100755', 'src/run.sh'), record('100644', 'src/run.sh'))],
  ])('[contract 5] refused: %s', (_name, stage) => {
    const r = named(stage);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problems.join(' ')).toContain('the modes Git records for the changed paths could not be read exactly');
  });
});

describe('[contract 5, fix batch] the index answer agrees with the status, and every answer is what it claims to be', () => {
  const record = (mode: string, path: string, id = 'b'.repeat(40)): string => `${mode} ${id} 0\t${path}`;
  const stageOf = (...records: string[]): ExecResult => ({ code: 0, stdout: z(...records), stderr: '' });

  it('[C5-CODEX-02] an answer short by one whole record: no identity, rather than a tracked executable at the default mode', () => {
    const r = computeCandidateIdentity(sysWith(z(' M a.sh', ' M b.sh'), { present: ['a.sh', 'b.sh'], stage: stageOf(record('100755', 'a.sh')) }), ROOT);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problems.join(' ')).toContain('does not agree with the list of changed paths');
  });

  it('[C5-CODEX-02] a record for a path the status calls untracked, or staged for deletion: no identity', () => {
    expect(computeCandidateIdentity(sysWith(z('?? a.sh'), { present: ['a.sh'], stage: stageOf(record('100755', 'a.sh')) }), ROOT).ok).toBe(false);
    expect(computeCandidateIdentity(sysWith(z('D  a.sh'), { stage: stageOf(record('100755', 'a.sh')) }), ROOT).ok).toBe(false);
  });

  it.each<[string, string, readonly string[], readonly [string, boolean | undefined][]]>([
    ['untracked: not in the index', z('?? a'), [], [['a', false]]],
    ['modified in the worktree: in the index', z(' M a'), [], [['a', true]]],
    ['deleted in the worktree only: still in the index', z(' D a'), [], [['a', true]]],
    ['staged for deletion: not in the index', z('D  a'), [], [['a', false]]],
    ['added, then deleted from the worktree: in the index', z('AD a'), [], [['a', true]]],
    ['a staged rename: the new name is in, the old name is out', z('R  new', 'old'), [], [['new', true], ['old', false]]],
    ['a staged copy: both are in', z('C  copy', 'source'), [], [['copy', true], ['source', true]]],
    ['a rename seen only in the worktree: its source is not settled', z(' R new', 'old'), [], [['new', true], ['old', undefined]]],
    ['unmerged: in the index, at stages the mode lookup refuses', z('UU a'), [], [['a', true]]],
    ['unmerged, both deleted: in the index all the same', z('DD a'), [], [['a', true]]],
    ['two records that disagree about one path: not settled', z('D  a', ' M a'), [], [['a', undefined]]],
  ])('what the status says about the index: %s', (_name, output, _unused, expected) => {
    const read = candidateStatusPaths(output);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    for (const [path, has] of expected) expect(read.inIndex.get(path)).toBe(has);
  });

  it.each(['UU', 'AA', 'DD', 'AU', 'UD', 'UA', 'DU'])('[C5-CODEX-02, second round] an unmerged path (%s) with no index record at all: no identity, not the default mode', (pair) => {
    const r = computeCandidateIdentity(sysWith(z(`${pair} a.sh`), { present: ['a.sh'], stage: stageOf() }), ROOT);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problems.join(' ')).toContain('does not agree with the list of changed paths');
  });

  it.each([' M', ' T', ' D', ' A', 'M ', 'MM', 'MT', 'MD', 'T ', 'A ', 'AM', 'AD', 'D ', '??', '!!'])('a pair Git does print is read: %j', (pair) => {
    expect(candidateStatusPaths(z(`${pair} a`)).ok).toBe(true);
  });

  it.each(['R ', 'RM', 'RD', 'C ', 'CM', ' R', ' C'])('a rename or copy pair Git does print is read with its other name: %j', (pair) => {
    expect(candidateStatusPaths(z(`${pair} new`, 'old'))).toMatchObject({ ok: true, paths: ['new', 'old'] });
  });

  it('a staged rename is named when the index answers for the new name only', () => {
    const r = computeCandidateIdentity(sysWith(z('R  new.sh', 'old.sh'), { present: ['new.sh'], stage: stageOf(record('100755', 'new.sh')) }), ROOT);
    expect(r.ok && r.identity.entries.map((e) => `${e.path}:${e.mode}`)).toEqual(['new.sh:100755', 'old.sh:100644']);
  });

  it('[C5-GEMINI-04] a tracked name that holds a newline keeps its mode, and a 64-character object id is an object id', () => {
    const name = 'src/a\nb.sh';
    const r = computeCandidateIdentity(sysWith(z(` M ${name}`), { present: [name], stage: stageOf(record('100755', name, 'd'.repeat(64))) }), ROOT);
    expect(r.ok && r.identity.entries).toEqual([expect.objectContaining({ path: name, mode: '100755' })]);
  });

  it.each<[string, string]>([
    ['a line that is not an object id', 'garbage\n'],
    ['an object id one character short', `${'a'.repeat(39)}\n`],
    ['an object id followed by other text', `${'a'.repeat(40)} src/a.ts\n`],
    ['a blank line before the id', `\n${'a'.repeat(40)}\n`],
    ['an extra blank line after the id', `${'a'.repeat(40)}\n\n`],
    ['nothing', ''],
  ])('[C5-CODEX-05] refused: the content hash answered with %s', (_name, answer) => {
    const base = sysWith(z(' M src/a.ts'), { present: ['src/a.ts'] });
    const sys = { ...base, exec: (cmd: string, args: readonly string[]) => (args.includes('hash-object') ? { code: 0, stdout: answer, stderr: '' } : base.exec(cmd, args)) } as unknown as System;
    const r = computeCandidateIdentity(sys, ROOT);
    expect(r.ok).toBe(false);
  });

  it('[C5-GEMINI-03] the limit on changed paths: exactly at it is named, one over is refused, and a rename that crosses it is refused', () => {
    const many = (n: number): string => Array.from({ length: n }, (_v, i) => `?? f${i}${NUL}`).join('');
    const at = candidateStatusPaths(many(MAX_STATUS_PATHS));
    expect(at.ok && at.paths.length).toBe(MAX_STATUS_PATHS);
    const over = candidateStatusPaths(many(MAX_STATUS_PATHS + 1));
    expect(!over.ok && over.why).toContain(`more than ${MAX_STATUS_PATHS} changed paths`);
    const crossing = candidateStatusPaths(`${many(MAX_STATUS_PATHS - 1)}${z('R  new', 'old')}`);
    expect(!crossing.ok && crossing.why).toContain(`more than ${MAX_STATUS_PATHS} changed paths`);
  });
});
