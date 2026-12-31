/**
 * The review evidence record (reviewEvidence.ts): where it is written, once, and what happens when it cannot be.
 * Each invariant the change promises has a test here or beside the review tests it touches (see the file's header).
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WITHHELD, reviewEvidenceFolder, writeReviewEvidence, type ReviewEvidenceData } from '../src/loop/reviewEvidence.js';
import { nodeSystem, type System } from '../src/system.js';

const ROOT = 'C:/dev/candidate';
const STATE = 'C:/state/projectos';
const SESSION = 'PROJECTOS-DEMO-PHASE1A-3e057cd17b03-ae26b4a8';
const KEY = 'ab'.repeat(16);
const AT = '2026-12-24T01:00:00Z';
const FOLDER = `${STATE}/review-evidence/${SESSION}`;
const PATH = `${FOLDER}/${KEY}.json`;

const data: ReviewEvidenceData = {
  authority: 'evidence-only',
  sessionId: SESSION,
  outcome: 'not-obtained',
  problems: ["section 'files-1' (2 of 3) was not obtained"],
  denials: [{ count: 1, denied: ['Bash'] }],
  refusedCommands: [{ rule: 'unc-path', command: 'other: \\\\server\\share\\x' }],
  refusedCommandsDropped: 0,
  sections: [
    {
      key: 'records-1',
      kind: 'records',
      paths: [{ path: '.projectops/execution/old.json', state: 'present', bytes: 10, lines: 1 }],
      verdict: 'REJECT',
      source: 'live',
      reviewsPerformed: ['ECC SECURITY review'],
      findings: [{ id: 'records-1:ECC-01', severity: 'HIGH', category: 'c', summary: 'a finding' }],
    },
  ],
};

/** A file system with only the parts the writer uses; `links` names the paths a link is found at. */
function fakeSystem(opts: { links?: readonly string[]; files?: Record<string, string>; withStat?: boolean; withChecked?: 'created' | 'exists' | 'partial'; exclusiveThrows?: boolean; exclusiveAnswer?: boolean; removeAnswer?: boolean } = {}) {
  const files: Record<string, string> = { ...(opts.files ?? {}) };
  const created: string[] = [];
  const removed: string[] = [];
  const stat = (path: string) => {
    if ((opts.links ?? []).some((l) => path === l || path.startsWith(`${l}/`))) return { kind: 'no' as const, size: 0, links: 0 };
    if (files[path] !== undefined) return { kind: 'file' as const, size: files[path].length, links: 1 };
    if (Object.keys(files).some((f) => f.startsWith(`${path}/`))) return { kind: 'dir' as const, size: 0, links: 1 };
    return { kind: 'nothing' as const, size: 0, links: 0 };
  };
  const sys = {
    cwd: () => ROOT,
    now: () => AT,
    readText: (p: string) => files[p] ?? null,
    writeText: (p: string, t: string) => { files[p] = t; },
    exists: (p: string) => files[p] !== undefined,
    listDir: () => [],
    removeFile: (p: string) => { removed.push(p); if (opts.removeAnswer === false) return false; delete files[p]; return true; },
    renameFile: () => false,
    createExclusive: (p: string, t: string) => {
      if (opts.exclusiveThrows === true) throw new Error('disk gone');
      if (opts.exclusiveAnswer === false) return false;
      if (files[p] !== undefined) return false;
      created.push(p);
      files[p] = t;
      return true;
    },
    exec: () => ({ code: 1, stdout: '', stderr: '' }),
    ...(opts.withStat === false ? {} : { statWithin: (_root: string, p: string) => stat(p) }),
    ...(opts.withChecked === undefined
      ? {}
      : {
          createExclusiveChecked: (p: string, t: string) => {
            if (opts.withChecked === 'exists') return 'exists' as const;
            if (opts.withChecked === 'partial') { files[p] = t; return 'partial' as const; }
            if (files[p] !== undefined) return 'exists' as const;
            files[p] = t;
            return 'created' as const;
          },
        }),
  } as unknown as System;
  return { sys, files, created, removed };
}

describe('review evidence: where it goes and that it is written once', () => {
  it('writes one record, exclusively, under the state folder, and names where it went in one line', () => {
    const f = fakeSystem();
    const line = writeReviewEvidence(f.sys, ROOT, STATE, SESSION, KEY, data, AT);
    expect(line).toBe(`  review evidence written to ${FOLDER}`);
    expect(f.created).toEqual([PATH]);
    const record = JSON.parse(f.files[PATH] as string) as Record<string, unknown>;
    expect(record['authority']).toBe('evidence-only');
    expect(record['outcome']).toBe('not-obtained');
    expect(record['recordedAt']).toBe(AT);
    expect(record['sections']).toEqual(data.sections);
  });

  it('[exclusive create] a record already at its name is not replaced, and the line says so', () => {
    const f = fakeSystem({ files: { [PATH]: 'earlier record' } });
    const line = writeReviewEvidence(f.sys, ROOT, STATE, SESSION, KEY, data, AT);
    expect(line).toContain('already there; it is not replaced');
    expect(f.files[PATH]).toBe('earlier record');
    expect(f.created).toEqual([]);
  });

  it('[exclusive create] the checked create is used where the system has it, and a record it reports as existing is left alone', () => {
    const f = fakeSystem({ withChecked: 'exists' });
    expect(writeReviewEvidence(f.sys, ROOT, STATE, SESSION, KEY, data, AT)).toContain('already there');
  });

  it('[exclusive create] a partial write is removed and said, never left as a half record', () => {
    const f = fakeSystem({ withChecked: 'partial' });
    expect(writeReviewEvidence(f.sys, ROOT, STATE, SESSION, KEY, data, AT)).toContain('was removed');
    expect(f.removed).toEqual([PATH]);
    expect(f.files[PATH]).toBeUndefined();
  });

  it('[no links] a link on the way (the folder, or the session folder beneath it) is refused and nothing is created', () => {
    for (const link of [`${STATE}/review-evidence`, FOLDER]) {
      const f = fakeSystem({ links: [link] });
      const line = writeReviewEvidence(f.sys, ROOT, STATE, SESSION, KEY, data, AT);
      expect(line).toContain('is not a plain folder');
      expect(f.created).toEqual([]);
    }
  });

  it('[no links, state folder] a state folder that is itself a link or junction is refused, and nothing is created', () => {
    const f = fakeSystem({ links: [STATE] });
    expect(writeReviewEvidence(f.sys, ROOT, STATE, SESSION, KEY, data, AT)).toContain('the state folder itself is not a plain folder');
    expect(f.created).toEqual([]);
  });

  it('[junction, real file system] a state folder that is a junction is refused, and nothing lands in its target; a plain folder is written', () => {
    const dir = mkdtempSync(join(tmpdir(), 'evidence-junction-'));
    try {
      const root = join(dir, 'candidate').replace(/\\/g, '/');
      mkdirSync(join(dir, 'candidate'));
      const target = join(dir, 'elsewhere');
      mkdirSync(target);
      const junction = join(dir, 'state');
      symlinkSync(target, junction, 'junction');
      const line = writeReviewEvidence(nodeSystem, root, junction.replace(/\\/g, '/'), SESSION, KEY, data, AT);
      expect(line).toContain('the state folder itself is not a plain folder');
      expect(readdirSync(target)).toEqual([]);
      const plain = join(dir, 'plain-state');
      mkdirSync(plain);
      expect(writeReviewEvidence(nodeSystem, root, plain.replace(/\\/g, '/'), SESSION, KEY, data, AT)).toContain('review evidence written to');
      expect(existsSync(join(plain, 'review-evidence', SESSION, `${KEY}.json`))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('[screened] a denial name, a problem line and a finding summary that the credential screen fails are withheld, and the record says so', () => {
    const f = fakeSystem();
    const screenedData: ReviewEvidenceData = {
      ...data,
      problems: ['the reviewer attempted tools it was denied (see the api_key note)'],
      denials: [{ count: 1, denied: ['see the api_key note', 'Bash'] }],
      sections: [{ ...data.sections[0]!, findings: [{ id: 'records-1:ECC-01', severity: 'HIGH', category: 'c', summary: 'see the api_key note' }] }],
    };
    expect(writeReviewEvidence(f.sys, ROOT, STATE, SESSION, KEY, screenedData, AT)).toContain('written to');
    const record = JSON.parse(f.files[PATH] as string) as Record<string, unknown>;
    const text = JSON.stringify(record);
    expect(text).not.toContain('api_key note');
    expect(record['problems']).toEqual([WITHHELD]);
    expect(record['denials']).toEqual([{ count: 1, denied: [WITHHELD, 'Bash'] }]);
    expect((record['sections'] as { findings: { summary: string }[] }[])[0]?.findings[0]?.summary).toBe(WITHHELD);
  });

  it('[partial write] a partial write that cannot be removed says so, and a removed one says it was removed', () => {
    const stuck = fakeSystem({ withChecked: 'partial', removeAnswer: false });
    const line = writeReviewEvidence(stuck.sys, ROOT, STATE, SESSION, KEY, data, AT);
    expect(line).toContain('could not be completed and could not be removed');
    expect(line).not.toContain('was removed');
    const gone = fakeSystem({ withChecked: 'partial' });
    expect(writeReviewEvidence(gone.sys, ROOT, STATE, SESSION, KEY, data, AT)).toContain('could not be completed and was removed');
  });

  it('[no links] a system that cannot tell a link from a folder writes nothing', () => {
    const f = fakeSystem({ withStat: false });
    expect(writeReviewEvidence(f.sys, ROOT, STATE, SESSION, KEY, data, AT)).toContain('cannot check that the place is plain');
    expect(f.created).toEqual([]);
  });

  it('[skip with one line] no state folder configured: nothing is written and one line says so', () => {
    for (const none of [null, undefined]) {
      const f = fakeSystem();
      expect(writeReviewEvidence(f.sys, ROOT, none, SESSION, KEY, data, AT)).toBe('  review evidence not written: no state folder is configured for this run');
      expect(f.created).toEqual([]);
    }
  });

  it('[outside the checkout] a state folder inside the checkout is not used', () => {
    const f = fakeSystem();
    expect(writeReviewEvidence(f.sys, ROOT, `${ROOT}/state`, SESSION, KEY, data, AT)).toContain('not usable outside the checkout');
    expect(f.created).toEqual([]);
  });

  it('[failure changes nothing] a create that throws, or refuses, is one line and never an exception', () => {
    const thrown = fakeSystem({ exclusiveThrows: true });
    expect(() => writeReviewEvidence(thrown.sys, ROOT, STATE, SESSION, KEY, data, AT)).not.toThrow();
    expect(writeReviewEvidence(thrown.sys, ROOT, STATE, SESSION, KEY, data, AT)).toContain('could not be written');
    const refused = fakeSystem({ exclusiveAnswer: false });
    expect(writeReviewEvidence(refused.sys, ROOT, STATE, SESSION, KEY, data, AT)).toContain('could not be created');
  });

  it('[names] a session or a key that does not make a safe file name is refused', () => {
    const f = fakeSystem();
    expect(writeReviewEvidence(f.sys, ROOT, STATE, '../escape', KEY, data, AT)).toContain('safe file names');
    expect(writeReviewEvidence(f.sys, ROOT, STATE, SESSION, '../x', data, AT)).toContain('safe file names');
    expect(f.created).toEqual([]);
    expect(reviewEvidenceFolder(STATE, '../escape')).toBeNull();
  });
});
