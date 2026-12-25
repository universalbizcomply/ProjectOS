import { describe, expect, it } from 'vitest';
import type { System } from '../src/system.js';
import { KEPT_SECTION_SCHEMA, REFUSED_LOG_MAX_BYTES, bindingText, keepSection, keptSectionPath, noteRefusedCommands, outsideCheckout, passLockPath, planSha256, releasePassLock, takePassLock, readKeptSection, type KeptSection, type SectionBinding } from '../src/loop/reviewCheckpoints.js';
import { CHECKOUT_LEAVE_RULES, REFUSED_COMMAND_SHOWN, REFUSED_COMMAND_WITHHELD, REFUSED_COMMANDS_KEPT, checkoutLeaveRule, codexReviewEnvelope, commandLeavesCheckout, readCodexEvents, refusedCommandDiagnostic } from '../src/loop/adapters/codexCli.js';
import type { ReviewSection } from '../src/loop/reviewRoles.js';

const DIR = '/state/review-checkpoints';

function world(): { sys: System; files: Record<string, string>; writes: string[] } {
  const files: Record<string, string> = {};
  const writes: string[] = [];
  const sys = {
    readText: (p: string) => files[p] ?? null,
    writeText: (p: string, c: string) => {
      writes.push(p);
      files[p] = c;
    },
    exists: (p: string) => p in files,
    removeFile: (p: string) => {
      delete files[p];
      return true;
    },
    createExclusive: (p: string, c: string) => {
      if (p in files) return false;
      writes.push(p);
      files[p] = c;
      return true;
    },
    appendText: (p: string, c: string) => {
      files[p] = `${files[p] ?? ''}${c}`;
      return true;
    },
  } as unknown as System;
  return { sys, files, writes };
}

const SECTION: ReviewSection = { key: 'files-1', kind: 'files', paths: [{ path: 'src/a.ts', state: 'present', bytes: 10, lines: 2 }] } as unknown as ReviewSection;
const BINDING: SectionBinding = {
  schema: KEPT_SECTION_SCHEMA,
  sessionId: 'PHASE1A-aaaaaaaaaaaa-11111111',
  phaseId: 'PHASE1A',
  baseHead: 'a'.repeat(40),
  candidateDigest: `sha256:${'1'.repeat(64)}`,
  assignedDigest: '2'.repeat(64),
  briefSha256: '3'.repeat(64),
  implementerWorkerId: 'claude-local',
  implementerKind: 'claude-code-cli',
  reviewerWorkerId: 'codex-reviewer',
  reviewerKind: 'codex-cli',
  reviewsRequested: ['ECC SECURITY'],
  planSha256: planSha256([SECTION]),
  sectionKey: 'files-1',
  sectionIndex: 1,
  sectionTotal: 3,
  instructionSha256: '4'.repeat(64),
};
const finding = { id: 'files-1:F1', severity: 'HIGH', category: 'security', summary: 'the check is dropped', resolved: false };
const KEPT: KeptSection = {
  record: { key: 'files-1', kind: 'files', paths: SECTION.paths, nonce: 'b'.repeat(32), verdict: 'REJECT', reviewsPerformed: ['ECC SECURITY'], findingIds: ['files-1:F1'], dispositions: [] },
  findings: [finding],
} as unknown as KeptSection;

describe('kept sections (contract 4)', () => {
  it('a kept section reads back whole, under the same binding and section, and nowhere else was written', () => {
    const w = world();
    expect(keepSection(w.sys, DIR, BINDING, KEPT, '2026-12-25T00:00:00Z')).toEqual({ kind: 'kept' });
    const read = readKeptSection(w.sys, DIR, BINDING, SECTION);
    expect(read.kind).toBe('kept');
    expect(read.kind === 'kept' && read.section).toEqual(KEPT);
    expect(Object.keys(w.files)).toEqual([keptSectionPath(DIR, BINDING)]);
    expect(w.writes.every((p) => p.startsWith(`${DIR}/`))).toBe(true);
  });

  it.each(Object.keys(BINDING) as (keyof SectionBinding)[])('[K3] a review that differs in %s finds no kept section', (field) => {
    const w = world();
    keepSection(w.sys, DIR, BINDING, KEPT, 'now');
    const value = BINDING[field];
    const other = { ...BINDING, [field]: typeof value === 'number' ? value + 1 : Array.isArray(value) ? [...value, 'ECC CODE'] : `${String(value)}x` } as SectionBinding;
    expect(bindingText(other)).not.toBe(bindingText(BINDING));
    expect(readKeptSection(w.sys, DIR, other, SECTION).kind).toBe('none');
    // And a copy of the record placed under the other review's name is refused for its binding.
    const there = keptSectionPath(DIR, other);
    if (there !== null) {
      w.files[there] = w.files[keptSectionPath(DIR, BINDING) as string] as string;
      expect(readKeptSection(w.sys, DIR, other, SECTION)).toEqual({ kind: 'unusable', why: 'it is bound to another review' });
    }
  });

  it.each([
    ['text that is not JSON', () => 'not json', 'it is not valid JSON'],
    ['a list', () => '[]', 'it is not a record'],
    ['a changed verdict', (t: string) => t.replace('"REJECT"', '"APPROVE"'), 'it is not the record its own digest names'],
    ['a removed finding', (t: string) => t.replace('the check is dropped', 'nothing'), 'it is not the record its own digest names'],
    ['no digest', (t: string) => JSON.stringify({ ...(JSON.parse(t) as object), sha256: undefined }), 'it is not the record its own digest names'],
  ] as const)('[K3] a kept file that is %s earns nothing', (_n, change, why) => {
    const w = world();
    keepSection(w.sys, DIR, BINDING, KEPT, 'now');
    const path = keptSectionPath(DIR, BINDING) as string;
    w.files[path] = change(w.files[path] as string);
    expect(readKeptSection(w.sys, DIR, BINDING, SECTION)).toEqual({ kind: 'unusable', why });
  });

  it('[K3] a record that holds together but is of another section, or whose findings are not its own, earns nothing', () => {
    const forge = (kept: KeptSection): ReturnType<typeof readKeptSection> => {
      const w = world();
      keepSection(w.sys, DIR, BINDING, kept, 'now');
      return readKeptSection(w.sys, DIR, BINDING, SECTION);
    };
    expect(forge({ ...KEPT, record: { ...KEPT.record, kind: 'records' } } as KeptSection)).toEqual({ kind: 'unusable', why: 'its record is of another section' });
    expect(forge({ ...KEPT, record: { ...KEPT.record, paths: [] } } as KeptSection)).toEqual({ kind: 'unusable', why: 'its record is of another section' });
    expect(forge({ ...KEPT, record: { ...KEPT.record, nonce: 'short' } } as KeptSection)).toEqual({ kind: 'unusable', why: 'its record names no dispatch' });
    expect(forge({ ...KEPT, record: { ...KEPT.record, verdict: 'REVIEW_INCOMPLETE' } } as unknown as KeptSection)).toEqual({ kind: 'unusable', why: 'its verdict is not one a review gives' });
    expect(forge({ ...KEPT, findings: [] } as KeptSection)).toEqual({ kind: 'unusable', why: 'its findings are not the ones its record names' });
    expect(forge({ ...KEPT, findings: [{ ...finding, summary: ' ' }] } as unknown as KeptSection)).toEqual({ kind: 'unusable', why: 'its findings are not the ones its record names' });
    expect(forge({ ...KEPT, findings: [{ ...finding, severity: 'TRIVIAL' }] } as unknown as KeptSection)).toEqual({ kind: 'unusable', why: 'its findings are not the ones its record names' });
  });

  const approval = { record: { ...KEPT.record, verdict: 'APPROVE', findingIds: [] }, findings: [] } as unknown as KeptSection;

  it('[K4] a whole kept section is never replaced: the one that is there is handed back, and nothing is written', () => {
    const w = world();
    expect(keepSection(w.sys, DIR, BINDING, KEPT, 'now')).toEqual({ kind: 'kept' });
    const before = w.files[keptSectionPath(DIR, BINDING) as string];
    expect(keepSection(w.sys, DIR, BINDING, approval, 'later')).toEqual({ kind: 'existing', section: KEPT });
    expect(w.files[keptSectionPath(DIR, BINDING) as string]).toBe(before);
    expect(Object.keys(w.files)).toHaveLength(1);
  });

  it('[K4; critic C4-C01] of two passes finishing the same section at once, the first to create it stands: a rejection is not written over', () => {
    const w = world();
    const create = w.sys.createExclusive.bind(w.sys);
    let raced = false;
    // The other pass keeps its rejection in the instant before this pass's approval is created.
    w.sys.createExclusive = (path, content) => {
      if (!raced) {
        raced = true;
        expect(keepSection({ ...w.sys, createExclusive: create } as System, DIR, BINDING, KEPT, 'now')).toEqual({ kind: 'kept' });
      }
      return create(path, content);
    };
    expect(keepSection(w.sys, DIR, BINDING, approval, 'now')).toEqual({ kind: 'existing', section: KEPT });
    const read = readKeptSection(w.sys, DIR, BINDING, SECTION);
    expect(read.kind === 'kept' && read.section.record.verdict).toBe('REJECT');
  });

  it('[K4] a file at the name that is not a whole kept section is left exactly as it is, and the section is not kept', () => {
    const w = world();
    const path = keptSectionPath(DIR, BINDING) as string;
    w.files[path] = 'broken';
    const result = keepSection(w.sys, DIR, BINDING, approval, 'later');
    expect(result.kind).toBe('not-kept');
    expect(w.files[path]).toBe('broken');
    expect(Object.keys(w.files)).toEqual([path]);
  });

  it('[K4; critic C4-C02] a file that is there and gives nothing when read is unreadable, not absent', () => {
    const w = world();
    keepSection(w.sys, DIR, BINDING, KEPT, 'now');
    const path = keptSectionPath(DIR, BINDING) as string;
    const readText = w.sys.readText.bind(w.sys);
    w.sys.readText = (p) => (p === path ? null : readText(p));
    expect(readKeptSection(w.sys, DIR, BINDING, SECTION)).toEqual({ kind: 'unreadable' });
    delete w.files[path];
    expect(readKeptSection(w.sys, DIR, BINDING, SECTION)).toEqual({ kind: 'none' });
  });

  it.each([
    ['C:/state/review-checkpoints', true],
    ['/var/state/review-checkpoints', true],
    ['C:/dev/candidate-other/state', true],
    ['C:/dev/candidate', false],
    ['C:\\dev\\Candidate\\src\\.state', false],
    ['C:/dev/candidate/.state/', false],
    // Worked out as the file system reads them: these two lead outside, the rest lead inside however they are spelled.
    ['C:/dev/candidate/../elsewhere', true],
    ['C:/state/./x', true],
    ['C:/dev//candidate/src/.state', false],
    ['C:\\dev\\\\candidate\\x', false],
    ['C:/DEV/Candidate/x', false],
    ['C:/dev/candidate/src/../.state', false],
    ['C:/dev/elsewhere/../candidate/x', false],
    ['C:/dev/./candidate', false],
    ['relative/state', false],
    ['.state', false],
    ['//server/share/state', false],
    ['', false],
  ] as const)('[K7; critic G-01] the folder %s for kept sections: usable is %s', (dir, usable) => {
    expect(outsideCheckout('C:/dev/candidate', dir)).toBe(usable);
  });

  it.each([
    ['\\\\?\\C:\\dev\\candidate', 'C:/dev//candidate/src/.state'],
    ['\\\\?\\C:\\dev\\candidate', 'C:/dev/candidate/src/.state/review-checkpoints'],
    ['\\\\?\\C:\\dev\\candidate', 'C:/state/x'],
    ['//server/share/candidate', 'C:/state/x'],
  ] as const)('[K7; rule 7 decision] with the checkout named as %s nothing is kept in %s: a namespaced or UNC root is not compared at all', (root, dir) => {
    expect(outsideCheckout(root, dir)).toBe(false);
  });

  it('one pass at a time: the mark is taken once, a second taker is refused, and it can be taken again once released', () => {
    const w = world();
    expect(takePassLock(w.sys, DIR, BINDING.sessionId, 'now')).toBe(true);
    expect(takePassLock(w.sys, DIR, BINDING.sessionId, 'later')).toBe(false);
    expect(Object.keys(w.files)).toEqual([passLockPath(DIR, BINDING.sessionId)]);
    releasePassLock(w.sys, DIR, BINDING.sessionId);
    expect(Object.keys(w.files)).toEqual([]);
    expect(takePassLock(w.sys, DIR, BINDING.sessionId, 'again')).toBe(true);
    expect(takePassLock(w.sys, DIR, '../x', 'now')).toBe(false);
    expect(passLockPath(DIR, '../x')).toBeNull();
  });

  it('names that do not make a safe file name keep and read nothing', () => {
    const w = world();
    const odd = { ...BINDING, sessionId: '../outside' };
    expect(keptSectionPath(DIR, odd)).toBeNull();
    expect(keepSection(w.sys, DIR, odd, KEPT, 'now').kind).toBe('not-kept');
    expect(readKeptSection(w.sys, DIR, odd, SECTION).kind).toBe('none');
    expect(Object.keys(w.files)).toEqual([]);
  });

  it('[K8] the note of refused commands is bounded and is written only under its own folder', () => {
    const w = world();
    const note = { at: 'now', nonce: 'n', denied: ['command_execution: names a path outside the repository'], commands: ['parent-escape: rg "a..b" src'] };
    noteRefusedCommands(w.sys, DIR, BINDING.sessionId, note);
    const path = `${DIR}/${BINDING.sessionId}/refused-commands.jsonl`;
    expect(JSON.parse((w.files[path] as string).trim())).toEqual(note);
    // The line to be added counts towards the bound (critic follow-up C4-F03): one byte of room is not enough.
    w.files[path] = 'x'.repeat(REFUSED_LOG_MAX_BYTES - 1);
    noteRefusedCommands(w.sys, DIR, BINDING.sessionId, note);
    expect((w.files[path] as string).length).toBe(REFUSED_LOG_MAX_BYTES - 1);
    noteRefusedCommands(w.sys, DIR, '../x', note);
    expect(Object.keys(w.files)).toEqual([path]);
  });
});

describe('refused commands, for diagnosis (contract 4)', () => {
  const ROOT = 'C:/dev/candidate';
  const LONG_RUN = 'q7Zk2mX9pLw4Tn8Vb3Rj6Hy1Dc5Fg0Sa7Ue2Io9Pq4Wx';
  it.each([
    ['cat ~/notes.txt', 'home-reference'],
    ['cat auth.json --dir .codex', 'codex-home'],
    ['cat ../secrets.txt', 'parent-escape'],
    ['type \\\\server\\share\\x', 'unc-path'],
    ['cat /home/owner/x', 'posix-home'],
    ['cat D:/other/repo/a.ts', 'absolute-path'],
  ] as const)('%s is found by the rule %s, and the yes-or-no answer is unchanged', (command, rule) => {
    expect(checkoutLeaveRule(command, ROOT)).toBe(rule);
    expect(commandLeavesCheckout(command, ROOT)).toBe(true);
    expect(CHECKOUT_LEAVE_RULES).toContain(rule);
  });

  it('a command inside the checkout is found by no rule', () => {
    expect(checkoutLeaveRule('cat src/a.ts', ROOT)).toBeNull();
    expect(commandLeavesCheckout('cat src/a.ts', ROOT)).toBe(false);
  });

  it('a refused command is withheld whole when it is credential-shaped, and otherwise made inert and cut short', () => {
    expect(refusedCommandDiagnostic('curl -H "Authorization: Bearer abc" https://x')).toBe(REFUSED_COMMAND_WITHHELD);
    expect(refusedCommandDiagnostic('cat ../.env --token=1')).toBe(REFUSED_COMMAND_WITHHELD);
    expect(refusedCommandDiagnostic(7)).toBe('[not reported]');
    // Found by the credential rule alone: no word in it says what it is (critic follow-up F-04).
    expect(refusedCommandDiagnostic(`cat D:/x/${LONG_RUN}`)).toBe(REFUSED_COMMAND_WITHHELD);
    expect(refusedCommandDiagnostic(`powershell -Command "Get-Content D:/x/${LONG_RUN}"`)).toBe(REFUSED_COMMAND_WITHHELD);
    const made = refusedCommandDiagnostic(`rg "a..b" src\u001b[31m\u202e\n${'x'.repeat(400)}`);
    expect(made).toHaveLength(REFUSED_COMMAND_SHOWN);
    // eslint-disable-next-line no-control-regex
    expect(made).not.toMatch(/[\u0000-\u001f\u202e]/);
    expect(made.startsWith('rg "a..b" src')).toBe(true);
  });

  it('the run keeps at most the first few refused commands, each with its rule, and the denial wording is unchanged', () => {
    const line = (o: object) => JSON.stringify(o);
    const cmd = (id: string, command: string) => line({ type: 'item.completed', item: { id, type: 'command_execution', command, status: 'completed', exit_code: 0, aggregated_output: '' } });
    const stream = [line({ type: 'thread.started', thread_id: 't' }), cmd('c1', 'cat ../a'), cmd('c2', 'cat ~/b'), cmd('c3', 'cat D:/c'), cmd('c4', 'cat /home/o/d'), line({ type: 'turn.completed' })].join('\n');
    const run = readCodexEvents(stream, { root: ROOT } as never);
    expect(run.beyondReading).toEqual(Array.from({ length: 4 }, () => 'command_execution: names a path outside the repository'));
    expect(run.refusedCommands).toHaveLength(REFUSED_COMMANDS_KEPT);
    expect(run.refusedCommands?.map((r) => r.rule)).toEqual(['parent-escape', 'home-reference', 'absolute-path']);
    // Not in the text the loop searches for the reviewer's answer (critic finding C4-C03): beside the outcome only.
    const envelope = codexReviewEnvelope(run);
    expect((JSON.parse(envelope) as { permission_denials: unknown[] }).permission_denials).toHaveLength(4);
    expect(envelope).not.toContain('refused');
    expect(envelope).not.toContain('cat ../a');
  });
});
