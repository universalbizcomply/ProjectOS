/**
 * A folder is listed to a bound, never enumerated whole (UI-1 item R4). The directory handle is wrapped so every entry the
 * listing reads is counted: a folder of 3,000 entries must cost at most the bound plus one read, and the page refuses it.
 * The wrapper is confined to this file; the real file system is otherwise unchanged.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { nodeSystem } from '../src/system.js';
import { MAX_LISTING, uiSystem } from '../src/ui/narrow.js';
import { cleanupScratch, scratch } from './support/uiWorld.js';

const counts = vi.hoisted(() => ({ entriesRead: 0 }));

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  return {
    ...real,
    opendirSync: (path: string, options?: Parameters<typeof real.opendirSync>[1]) => {
      const dir = real.opendirSync(path, options);
      const readEntry = dir.readSync.bind(dir);
      dir.readSync = () => {
        counts.entriesRead += 1;
        return readEntry();
      };
      return dir;
    },
  };
});

afterAll(cleanupScratch);

function bigFolder(entries: number): string {
  const dir = scratch('big-folder');
  for (let i = 0; i < entries; i += 1) writeFileSync(join(dir, `entry-${String(i).padStart(5, '0')}.txt`), '');
  return dir;
}

describe('R4: a folder is listed to the bound only', () => {
  it('listDirBounded reads at most the bound plus one entry of a folder of 3,000, and answers over', () => {
    const dir = bigFolder(3000);
    counts.entriesRead = 0;
    const got = nodeSystem.listDirBounded?.(dir, 100);
    expect(got).toEqual({ kind: 'over' });
    expect(counts.entriesRead, 'the folder is not enumerated whole').toBeLessThanOrEqual(102);
  });

  it('a folder within the bound is listed in full, with every name', () => {
    const dir = bigFolder(12);
    const got = nodeSystem.listDirBounded?.(dir, 100);
    expect(got?.kind).toBe('ok');
    if (got?.kind === 'ok') expect(got.names.length).toBe(12);
  });

  it('the page refuses a folder over its bound, and reads no more than the bound plus one entry of it', () => {
    const dir = bigFolder(MAX_LISTING + 500);
    counts.entriesRead = 0;
    const narrowed = uiSystem(nodeSystem, [dirname(dir)]).sys;
    expect(() => narrowed.listDir(dir)).toThrow(/holds more than 2000 entries/);
    expect(counts.entriesRead).toBeLessThanOrEqual(MAX_LISTING + 2);
  });
});
