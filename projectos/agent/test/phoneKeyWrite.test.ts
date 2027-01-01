/**
 * PK-1 (PR131-04, PR131-11): how the candidate record is published. The whole text goes to a temporary file beside the record first;
 * the record's own name is then made in one step, create-only; the temporary name is removed. Each case below makes one of the
 * file system calls fail and looks at what is left on the real disk. Example names only.
 */
import * as fs from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parsePhoneKeyRecord, phoneKeyRecordText } from '../src/phoneKey/record.js';
import { writeCandidateRecord, type RecordFiles } from '../src/phoneKey/recordWrite.js';
import { SoftPhone } from './support/phoneWorld.js';
import { cleanupScratch, scratch } from './support/uiWorld.js';

afterAll(cleanupScratch);

const real = (): RecordFiles => ({ openSync: fs.openSync, writeFileSync: fs.writeFileSync as RecordFiles['writeFileSync'], fsyncSync: fs.fsyncSync, closeSync: fs.closeSync, linkSync: fs.linkSync, unlinkSync: fs.unlinkSync });
const fail = (code: string): never => {
  throw Object.assign(new Error(code), { code });
};
/** A new empty folder for one case, and the record path in it. */
function place(): { readonly dir: string; readonly file: string; readonly left: () => string[] } {
  const dir = scratch('phone-write');
  fs.mkdirSync(dir, { recursive: true });
  return { dir, file: join(dir, 'phone.json'), left: () => fs.readdirSync(dir).sort() };
}
const phone = new SoftPhone();
const TEXT = phoneKeyRecordText(phone.record());
const NOT_WRITTEN = { ok: false, reason: 'the phone key file could not be written', spareLeft: false };
const EXISTS = { ok: false, reason: 'a phone key file is already there, and it was not changed', spareLeft: false };

describe('the record is published all at once, create-only', () => {
  it('success: the file holds exactly the record text, and nothing else is left in the folder', () => {
    const p = place();
    expect(writeCandidateRecord(p.file, phone.record())).toEqual({ ok: true, spareLeft: false });
    expect(fs.readFileSync(p.file).equals(Buffer.from(TEXT, 'utf8'))).toBe(true);
    expect(p.left()).toEqual(['phone.json']);
    expect(parsePhoneKeyRecord(fs.readFileSync(p.file, 'utf8')).ok).toBe(true);
  });

  it('the text is written to a temporary name beside the record, and the record name is made from it as a second name', () => {
    const p = place();
    const calls: string[] = [];
    const files: RecordFiles = {
      ...real(),
      openSync: (path, flags) => {
        calls.push(`open ${path.replace(p.dir, '').replace(/[0-9a-f]{16}/, 'RANDOM')} ${flags}`);
        // Nothing is at the record's name while the text is being written.
        expect(fs.existsSync(p.file)).toBe(false);
        return fs.openSync(path, flags);
      },
      fsyncSync: (fd) => {
        calls.push('fsync');
        fs.fsyncSync(fd);
      },
      linkSync: (from, to) => {
        calls.push(`link to ${to.replace(p.dir, '')}`);
        // The temporary file is complete before the record's name exists.
        expect(fs.readFileSync(from, 'utf8')).toBe(TEXT);
        fs.linkSync(from, to);
      },
      unlinkSync: (path) => {
        calls.push(`unlink ${path.endsWith('.tmp') ? 'temporary' : 'RECORD'}`);
        fs.unlinkSync(path);
      },
    };
    expect(writeCandidateRecord(p.file, phone.record(), files, () => Buffer.alloc(8, 0xab))).toEqual({ ok: true, spareLeft: false });
    const sep = p.file.includes('\\') ? '\\' : '/';
    expect(calls).toEqual([`open ${sep}phone.json.RANDOM.tmp wx`, 'fsync', `link to ${sep}phone.json`, 'unlink temporary']);
  });

  it('a file already at the path: refused, the file is untouched, and no temporary file is left', () => {
    const p = place();
    fs.writeFileSync(p.file, 'something the owner keeps');
    expect(writeCandidateRecord(p.file, phone.record())).toEqual(EXISTS);
    expect(fs.readFileSync(p.file, 'utf8')).toBe('something the owner keeps');
    expect(p.left()).toEqual(['phone.json']);
  });

  it('a folder already at the path: refused the same way', () => {
    const p = place();
    fs.mkdirSync(p.file);
    expect(writeCandidateRecord(p.file, phone.record())).toEqual(EXISTS);
    expect(fs.statSync(p.file).isDirectory()).toBe(true);
    expect(p.left()).toEqual(['phone.json']);
  });

  it.each([
    ['the write of the text fails part-way', (): Partial<RecordFiles> => ({
      writeFileSync: (fd, text) => {
        fs.writeFileSync(fd, text.slice(0, 20));
        return fail('ENOSPC');
      },
    })],
    ['the flush to disk fails', (): Partial<RecordFiles> => ({ fsyncSync: () => fail('EIO') })],
    ['the close fails', (): Partial<RecordFiles> => ({
      closeSync: (fd) => {
        fs.closeSync(fd);
        return fail('EIO');
      },
    })],
    ['making the record name fails', (): Partial<RecordFiles> => ({ linkSync: () => fail('EIO') })],
    ['making the record name fails with no error code', (): Partial<RecordFiles> => ({
      linkSync: () => {
        throw new Error('no code');
      },
    })],
  ] as const)('%s: nothing is at the record path, and the temporary file is removed', (_name, broken) => {
    const p = place();
    expect(writeCandidateRecord(p.file, phone.record(), { ...real(), ...broken() })).toEqual(NOT_WRITTEN);
    expect(p.left()).toEqual([]);
    // The same folder takes the record once nothing is broken: the failure left nothing in the way.
    expect(writeCandidateRecord(p.file, phone.record())).toEqual({ ok: true, spareLeft: false });
  });

  it('the temporary file cannot be made: nothing is written, and a file that was already at the temporary name is not removed', () => {
    const p = place();
    const spare = `${p.file}.${'ab'.repeat(8)}.tmp`;
    fs.writeFileSync(spare, 'not ours');
    expect(writeCandidateRecord(p.file, phone.record(), real(), () => Buffer.alloc(8, 0xab))).toEqual(NOT_WRITTEN);
    expect(fs.readFileSync(spare, 'utf8')).toBe('not ours');
    expect(fs.existsSync(p.file)).toBe(false);
  });

  it('the temporary file cannot be removed after the record is published: the record is complete, and the result says a copy is left', () => {
    const p = place();
    expect(writeCandidateRecord(p.file, phone.record(), { ...real(), unlinkSync: () => fail('EBUSY') })).toEqual({ ok: true, spareLeft: true });
    expect(fs.readFileSync(p.file, 'utf8')).toBe(TEXT);
    expect(p.left().length).toBe(2);
  });

  it('a record this program could not read back is never written', () => {
    const p = place();
    expect(writeCandidateRecord(p.file, { ...phone.record(), rpId: 'not a network name' })).toMatchObject({ ok: false, spareLeft: false });
    expect(p.left()).toEqual([]);
  });
});

describe('PR131-11: a disk with no second names is refused, and there is no other way of writing', () => {
  const NO_SECOND_NAME = 'this disk cannot save the phone key file safely (it cannot give a file a second name). Use a folder on an ordinary disk of this computer';

  it.each(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'] as const)('%s from the link: refused in words that say why, nothing at the record path, and the temporary file is removed', (code) => {
    const p = place();
    expect(writeCandidateRecord(p.file, phone.record(), { ...real(), linkSync: () => fail(code) })).toEqual({ ok: false, reason: NO_SECOND_NAME, spareLeft: false });
    expect(p.left()).toEqual([]);
  });

  it('the text is only ever written to the temporary file it opened: the record path is never opened or written by name', () => {
    const p = place();
    const targets: unknown[] = [];
    const opened: string[] = [];
    const files: RecordFiles = {
      ...real(),
      openSync: (path, flags) => {
        opened.push(path);
        return fs.openSync(path, flags);
      },
      writeFileSync: (fd, text) => {
        targets.push(fd);
        fs.writeFileSync(fd, text);
      },
      linkSync: () => fail('EPERM'),
    };
    expect(writeCandidateRecord(p.file, phone.record(), files)).toMatchObject({ ok: false });
    expect(targets.every((t) => typeof t === 'number')).toBe(true);
    expect(opened.length).toBe(1);
    expect(opened[0]).not.toBe(p.file);
    expect(opened[0]?.endsWith('.tmp')).toBe(true);
  });

  it('a file that appeared at the path while the link was tried is not replaced', () => {
    const p = place();
    const files: RecordFiles = {
      ...real(),
      linkSync: () => {
        fs.writeFileSync(p.file, 'put there meanwhile');
        return fail('EEXIST');
      },
    };
    expect(writeCandidateRecord(p.file, phone.record(), files)).toEqual(EXISTS);
    expect(fs.readFileSync(p.file, 'utf8')).toBe('put there meanwhile');
    expect(p.left()).toEqual(['phone.json']);
  });
});

describe('PR131-11: every result says whether the temporary file was removed', () => {
  /** Removing the temporary file fails, and it stays on the real disk. */
  const stuck = (): Partial<RecordFiles> => ({ unlinkSync: () => fail('EBUSY') });
  const clear = (p: ReturnType<typeof place>): void => {
    for (const name of p.left()) if (name.endsWith('.tmp')) fs.unlinkSync(join(p.dir, name));
  };

  it.each([
    ['the write of the text fails part-way', (): Partial<RecordFiles> => ({
      writeFileSync: (fd, text) => {
        fs.writeFileSync(fd, text.slice(0, 20));
        return fail('ENOSPC');
      },
    }), 'the phone key file could not be written'],
    ['the flush to disk fails (the second seat\'s reproduction A)', (): Partial<RecordFiles> => ({ fsyncSync: () => fail('EIO') }), 'the phone key file could not be written'],
    ['the close fails', (): Partial<RecordFiles> => ({
      closeSync: (fd) => {
        fs.closeSync(fd);
        return fail('EIO');
      },
    }), 'the phone key file could not be written'],
    ['making the record name fails', (): Partial<RecordFiles> => ({ linkSync: () => fail('EIO') }), 'the phone key file could not be written'],
    ['the disk has no second names (the second seat\'s reproduction B)', (): Partial<RecordFiles> => ({ linkSync: () => fail('EPERM') }), 'this disk cannot save the phone key file safely (it cannot give a file a second name). Use a folder on an ordinary disk of this computer'],
    ['something is already at the record path', (): Partial<RecordFiles> => ({ linkSync: () => fail('EEXIST') }), 'a phone key file is already there, and it was not changed'],
  ] as const)('%s, and the temporary file cannot be removed: the result says it was left, and it is there', (_name, broken, reason) => {
    const p = place();
    expect(writeCandidateRecord(p.file, phone.record(), { ...real(), ...broken(), ...stuck() })).toEqual({ ok: false, reason, spareLeft: true });
    expect(fs.existsSync(p.file)).toBe(false);
    expect(p.left().length).toBe(1);
    expect(p.left()[0]?.endsWith('.tmp')).toBe(true);
    clear(p);
  });

  it('a temporary file that is already gone when it is removed counts as removed', () => {
    const p = place();
    expect(writeCandidateRecord(p.file, phone.record(), { ...real(), fsyncSync: () => fail('EIO'), unlinkSync: (path) => {
      fs.unlinkSync(path);
      return fail('ENOENT');
    } })).toEqual(NOT_WRITTEN);
    expect(p.left()).toEqual([]);
  });

  it('a temporary file that could not be made was never there: nothing is reported left', () => {
    const p = place();
    expect(writeCandidateRecord(p.file, phone.record(), { ...real(), openSync: () => fail('EACCES'), ...stuck() })).toEqual(NOT_WRITTEN);
    expect(p.left()).toEqual([]);
  });
});
