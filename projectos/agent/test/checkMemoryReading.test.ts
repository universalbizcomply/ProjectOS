/**
 * Free and total physical memory are recorded with each check, and recording them changes nothing about pass or fail
 * (PROJECTOS-CHECK-CAPACITY1A). Diagnosis of a memory-starved machine had no record of what was free when a check ran.
 *
 * The reading goes through the System seam, so every case here is deterministic.
 */
import { describe, it, expect } from 'vitest';
import { nodeSystem, type ExecResult, type System } from '../src/system.js';
import { readMemory, runCheck, type CheckSpec } from '../src/loop/verification.js';

const MB = 1024 * 1024;
const ROOT = '/';

const SPEC: CheckSpec = { id: 'core-tests', kind: 'test', command: '/usr/bin/fake', args: ['test'], unrunnable: null };

type Reading = { readonly freeBytes: number; readonly totalBytes: number };

/**
 * A system whose exec returns `result`, and whose memory seam returns `readings` in turn (or throws, or is absent).
 * `events` records the order in which the seam and the exec were called.
 */
function fakeSys(result: ExecResult, memory: 'absent' | 'throws' | readonly Reading[], events: string[]): System {
  let next = 0;
  const physicalMemory = (): Reading => {
    events.push('memory');
    if (typeof memory === 'string') throw new Error('no memory counter here');
    const r = memory[next];
    next += 1;
    if (r === undefined) throw new Error('no reading scripted');
    return r;
  };
  return {
    ...nodeSystem,
    now: () => '2026-12-31T00:00:00.000Z',
    exec: () => {
      events.push('exec');
      return result;
    },
    // Absent is the seam not existing at all, as in an older in-memory system. Cast: the optional member is not
    // assignable to `undefined` under exactOptionalPropertyTypes, and that is the point of this case.
    physicalMemory: memory === 'absent' ? undefined : physicalMemory,
  } as unknown as System;
}

const OK: ExecResult = { code: 0, stdout: 'ok', stderr: '' };
const GIB16 = 16 * 1024 * MB;

describe('a check records free and total memory before and after it runs', () => {
  it('takes the reading just before the check starts and just after it ends, in whole megabytes', () => {
    const events: string[] = [];
    const sys = fakeSys(OK, [{ freeBytes: 5000 * MB + 700_000, totalBytes: GIB16 + 1 }, { freeBytes: 4000 * MB, totalBytes: GIB16 }], events);
    const r = runCheck(sys, ROOT, SPEC);
    expect(events).toEqual(['memory', 'exec', 'memory']);
    expect(r.memoryBefore).toEqual({ freeMB: 5000, totalMB: 16384 });
    expect(r.memoryAfter).toEqual({ freeMB: 4000, totalMB: 16384 });
  });

  it('records the reading as unavailable, not as a failure, when the seam is absent or throws', () => {
    const absent = runCheck(fakeSys(OK, 'absent', []), ROOT, SPEC);
    expect(absent.memoryBefore).toBeNull();
    expect(absent.memoryAfter).toBeNull();
    expect(absent.passed).toBe(true);

    const throwing = runCheck(fakeSys(OK, 'throws', []), ROOT, SPEC);
    expect(throwing.memoryBefore).toBeNull();
    expect(throwing.memoryAfter).toBeNull();
    expect(throwing.passed).toBe(true);
  });

  it('keeps the before reading when only the after reading cannot be taken', () => {
    const sys = fakeSys(OK, [{ freeBytes: 2048 * MB, totalBytes: GIB16 }], []);
    const r = runCheck(sys, ROOT, SPEC);
    expect(r.memoryBefore).toEqual({ freeMB: 2048, totalMB: 16384 });
    expect(r.memoryAfter).toBeNull();
    expect(r.passed).toBe(true);
  });

  it('leaves no reading on a check that never ran, because it could not run', () => {
    const r = runCheck(fakeSys(OK, [{ freeBytes: MB, totalBytes: GIB16 }], []), ROOT, { ...SPEC, unrunnable: 'missing' });
    expect(r.memoryBefore).toBeUndefined();
    expect(r.memoryAfter).toBeUndefined();
  });
});

describe('the reading never changes whether a check passes', () => {
  const reading: readonly Reading[] = [{ freeBytes: 100 * MB, totalBytes: GIB16 }, { freeBytes: 90 * MB, totalBytes: GIB16 }];

  it('a passing check still passes, with a reading or without one', () => {
    expect(runCheck(fakeSys(OK, reading, []), ROOT, SPEC).passed).toBe(true);
    expect(runCheck(fakeSys(OK, 'throws', []), ROOT, SPEC).passed).toBe(true);
    expect(runCheck(fakeSys(OK, 'absent', []), ROOT, SPEC).passed).toBe(true);
  });

  it('a failing check still fails, with its exit code, whatever the reading says', () => {
    const r = runCheck(fakeSys({ code: 3, stdout: '', stderr: 'boom' }, reading, []), ROOT, SPEC);
    expect(r.passed).toBe(false);
    expect(r.exitCode).toBe(3);
  });

  it('a check stopped at its bound still fails, with a reading recorded', () => {
    const r = runCheck(fakeSys({ code: 1, stdout: '', stderr: '', failure: 'timeout' }, reading, []), ROOT, { ...SPEC, timeoutMs: 1000 });
    expect(r.passed).toBe(false);
    expect(r.timedOut).toBe(true);
    expect(r.memoryBefore).toEqual({ freeMB: 100, totalMB: 16384 });
  });
});

describe('readMemory', () => {
  it('floors bytes to whole megabytes', () => {
    expect(readMemory(fakeSys(OK, [{ freeBytes: 3 * MB + MB - 1, totalBytes: GIB16 }], []))).toEqual({ freeMB: 3, totalMB: 16384 });
  });

  it('refuses a reading that is not a number, or whose total is zero, rather than recording nonsense', () => {
    expect(readMemory(fakeSys(OK, [{ freeBytes: Number.NaN, totalBytes: GIB16 }], []))).toBeNull();
    expect(readMemory(fakeSys(OK, [{ freeBytes: MB, totalBytes: 0 }], []))).toBeNull();
  });
});
