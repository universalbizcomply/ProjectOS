/**
 * PK-1 (PR131-04): how the candidate record is published. The whole text goes to a temporary file beside the record first;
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

const real = (): RecordFiles => ({ openSync: fs.openSync, writeFileSync: fs.writeFileSync as RecordFiles['writeFileSync'], fsyncSync: fs.fsyncSync, closeSync: fs.closeSync, linkSync: fs.linkSync, unlinkSync: fs.unlinkSync, lstatSync: fs.lstatSync });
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
const NOT_WRITTEN = { ok: false, reason: 'the phone key file could not be written', left: 'nothing' };
const EXISTS = { ok: false, reason: 'a phone key file is already there, and it was not changed', left: 'nothing' };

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
      writeFileSync: (target, text) => {
        fs.writeFileSync(target, text.slice(0, 20));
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
    ['making the record name fails for a reason that is not "no hard links"', (): Partial<RecordFiles> => ({ linkSync: () => fail('EIO') })],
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
    expect(writeCandidateRecord(p.file, { ...phone.record(), rpId: 'not a network name' })).toMatchObject({ ok: false, left: 'nothing' });
    expect(p.left()).toEqual([]);
  });
});

describe('where the file system has no hard links, the record is written directly, create-only', () => {
  it.each(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'] as const)('%s from the link: the record is written directly, exact bytes, and the temporary file is removed', (code) => {
    const p = place();
    expect(writeCandidateRecord(p.file, phone.record(), { ...real(), linkSync: () => fail(code) })).toEqual({ ok: true, spareLeft: false });
    expect(fs.readFileSync(p.file).equals(Buffer.from(TEXT, 'utf8'))).toBe(true);
    expect(p.left()).toEqual(['phone.json']);
  });

  it('the direct write is create-only: a file that appeared at the path is not replaced', () => {
    const p = place();
    const files: RecordFiles = {
      ...real(),
      linkSync: () => {
        fs.writeFileSync(p.file, 'put there meanwhile');
        return fail('EPERM');
      },
    };
    expect(writeCandidateRecord(p.file, phone.record(), files)).toEqual(EXISTS);
    expect(fs.readFileSync(p.file, 'utf8')).toBe('put there meanwhile');
    expect(p.left()).toEqual(['phone.json']);
  });

  it('the direct write fails part-way: the result says the file may be incomplete, and never that nothing was saved', () => {
    const p = place();
    const files: RecordFiles = {
      ...real(),
      linkSync: () => fail('EPERM'),
      writeFileSync: (target, text, options) => {
        if (typeof target === 'number') return fs.writeFileSync(target, text);
        fs.writeFileSync(target, text.slice(0, 20), options);
        return fail('ENOSPC');
      },
    };
    expect(writeCandidateRecord(p.file, phone.record(), files)).toEqual({ ok: false, reason: 'the phone key file may be incomplete: delete it and start again', left: 'may-be-incomplete' });
    expect(fs.readFileSync(p.file, 'utf8')).toBe(TEXT.slice(0, 20));
    expect(p.left()).toEqual(['phone.json']);
  });

  it('the direct write fails and nothing is at the path: nothing was saved', () => {
    const p = place();
    const files: RecordFiles = {
      ...real(),
      linkSync: () => fail('EPERM'),
      writeFileSync: (target, text) => (typeof target === 'number' ? fs.writeFileSync(target, text) : fail('EACCES')),
    };
    expect(writeCandidateRecord(p.file, phone.record(), files)).toEqual(NOT_WRITTEN);
    expect(p.left()).toEqual([]);
  });

  it('the direct write fails and the path cannot be looked at: that is not taken to mean nothing is there', () => {
    const p = place();
    const files: RecordFiles = {
      ...real(),
      linkSync: () => fail('EPERM'),
      writeFileSync: (target, text) => (typeof target === 'number' ? fs.writeFileSync(target, text) : fail('EIO')),
      lstatSync: () => fail('EACCES'),
    };
    expect(writeCandidateRecord(p.file, phone.record(), files)).toMatchObject({ ok: false, left: 'may-be-incomplete' });
  });
});
