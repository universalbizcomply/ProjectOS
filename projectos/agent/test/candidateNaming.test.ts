/**
 * NAMING THE CANDIDATE FROM `git status` (contract 3, critic findings C3-CODEX-03 and C3-CODEX-04).
 *
 * A fake git, because each case is about exactly what one command printed or failed to print.
 */
import { describe, expect, it } from 'vitest';
import { computeCandidateIdentity, statusPaths } from '../src/loop/candidateIdentity.js';
import type { ExecResult, System } from '../src/system.js';

const ROOT = '/repo';
const BS = String.fromCharCode(92);

function sysWith(status: string, over: { present?: readonly string[]; stage?: ExecResult } = {}): System {
  const present = new Set((over.present ?? []).map((p) => `${ROOT}/${p}`));
  return {
    exists: (p: string) => present.has(p.split(BS).join('/')),
    exec: (_cmd: string, args: readonly string[]): ExecResult => {
      const key = args.join(' ');
      if (key.includes('status --porcelain')) return { code: 0, stdout: status, stderr: '' };
      if (key.includes('hash-object')) return { code: 0, stdout: args.slice(args.indexOf('--') + 1).map((p) => `${'a'.repeat(39)}${p.length % 10}\n`).join(''), stderr: '' };
      if (key.includes('ls-files --stage')) return over.stage ?? { code: 0, stdout: '', stderr: '' };
      return { code: 1, stdout: '', stderr: `unexpected: ${key}` };
    },
  } as unknown as System;
}

describe('the paths a status names', () => {
  it.each<[string, string, readonly string[], number]>([
    ['a modified file', ' M src/a.ts', ['src/a.ts'], 0],
    ['an untracked file', '?? src/new.ts', ['src/new.ts'], 0],
    ['a name with a space, which Git quotes and does not escape', ' M "src/my file.ts"', ['src/my file.ts'], 0],
    ['a rename: both the name that arrived and the name that left', 'R  src/old.ts -> src/new.ts', ['src/old.ts', 'src/new.ts'], 0],
    ['a copy: both names', 'C  src/a.ts -> src/b.ts', ['src/a.ts', 'src/b.ts'], 0],
    ['a rename between quoted names', 'R  "src/old name.ts" -> "src/new name.ts"', ['src/old name.ts', 'src/new name.ts'], 0],
    ['a quoted name that holds an arrow, on a line that is not a rename', ' M "src/a -> b.ts"', ['src/a -> b.ts'], 0],
    ['a name outside ASCII, as Git prints it by default', ` M "src/caf${BS}303${BS}251.ts"`, [`src/caf/303/251.ts`], 1],
    ['a name that holds a quote', `?? "src/a${BS}"b.ts"`, [`src/a/"b.ts`], 1],
    ['a renamed file whose new name is escaped', `R  src/a.ts -> "src/${BS}303${BS}251.ts"`, ['src/a.ts', 'src//303/251.ts'], 1],
  ])('%s', (_name, line, paths, escaped) => {
    const read = statusPaths(`${line}\n`);
    expect(read.paths).toEqual(paths);
    expect(read.escaped).toHaveLength(escaped);
  });
});

describe('a candidate that cannot be named exactly is not named', () => {
  it('[C3-CODEX-03] a changed file whose name Git escapes: no identity, rather than one that calls the file absent', () => {
    const r = computeCandidateIdentity(sysWith(` M src/a.ts\n M "src/caf${BS}303${BS}251.ts"\n`, { present: ['src/a.ts', 'src/caf\u00e9.ts'] }), ROOT);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problems.join(' ')).toContain('have a name Git reports in escaped form');
    expect(!r.ok && r.problems.join(' ')).toContain('so the candidate cannot be named');
  });

  it('[C3-CODEX-03] a staged rename names both files: which file left is part of the identity', () => {
    const one = computeCandidateIdentity(sysWith('R  src/one.ts -> src/new.ts\n', { present: ['src/new.ts', 'src/two.ts'] }), ROOT);
    const two = computeCandidateIdentity(sysWith('R  src/two.ts -> src/new.ts\n', { present: ['src/new.ts', 'src/one.ts'] }), ROOT);
    expect(one.ok && two.ok).toBe(true);
    if (!one.ok || !two.ok) return;
    expect(one.identity.entries.map((e) => `${e.path}:${e.state}`)).toEqual(['src/new.ts:present', 'src/one.ts:deleted']);
    expect(two.identity.entries.map((e) => `${e.path}:${e.state}`)).toEqual(['src/new.ts:present', 'src/two.ts:deleted']);
    expect(one.identity.digest).not.toBe(two.identity.digest);
  });

  it('[C3-CODEX-04] the modes could not be read: no identity, rather than every file at the default mode', () => {
    const r = computeCandidateIdentity(sysWith(' M src/run.sh\n', { present: ['src/run.sh'], stage: { code: 1, stdout: '', stderr: 'fatal: index file corrupt' } }), ROOT);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problems.join(' ')).toContain('the modes Git records for the changed paths could not be read');
  });

  it('[C3-CODEX-04] the modes that were read are the identity\u2019s: an executable file is not the same candidate as a plain one', () => {
    const stage = (mode: string): ExecResult => ({ code: 0, stdout: `${mode} ${'b'.repeat(40)} 0\tsrc/run.sh\0`, stderr: '' });
    const plain = computeCandidateIdentity(sysWith(' M src/run.sh\n', { present: ['src/run.sh'], stage: stage('100644') }), ROOT);
    const exe = computeCandidateIdentity(sysWith(' M src/run.sh\n', { present: ['src/run.sh'], stage: stage('100755') }), ROOT);
    expect(plain.ok && exe.ok && plain.identity.digest !== exe.identity.digest).toBe(true);
  });
});
