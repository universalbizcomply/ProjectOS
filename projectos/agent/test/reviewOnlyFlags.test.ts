/**
 * REVIEW-ONLY-ENTRY (contract 2, phase 2): what `projectos run` requires on the command line before a review-only pass is
 * even prepared. The intent is bound there: the session, the recorded gate request and the candidate digest are all named
 * by the caller, and the pass is never combined with anything that dispatches a worker.
 */
import { describe, it, expect } from 'vitest';
import { run } from '../src/commands/run.js';
import type { System } from '../src/system.js';

/** A system on which nothing may be done: the refusals below must come before anything is read, written or run. */
function inert(): { sys: System; touched: string[] } {
  const touched: string[] = [];
  const sys = new Proxy({} as System, {
    get: (_t, name) => {
      // The platform stop is asked first, of an empty state directory: no stop is engaged.
      if (name === 'readText') return () => null;
      if (name === 'exists') return () => false;
      if (name === 'now') return () => '2026-08-11T19:00:00Z';
      return (...args: unknown[]) => {
        touched.push(`${String(name)} ${JSON.stringify(args).slice(0, 80)}`);
        throw new Error(`the command used ${String(name)} before it refused`);
      };
    },
  });
  return { sys, touched };
}

const GOOD = { execute: true, 'review-only': true, session: 'S-1', request: `GKREQ-${'a'.repeat(24)}`, 'candidate-digest': `sha256:${'b'.repeat(64)}` };

describe('REVIEW-ONLY-ENTRY: the command line', () => {
  it.each<[string, Record<string, unknown>, string]>([
    ['no session named', { ...GOOD, session: undefined }, '`--session <sessionId>` names the session whose candidate is reviewed'],
    ['no request named', { ...GOOD, request: undefined }, '`--request <GKREQ id>` names the recorded gate request'],
    ['no candidate digest named', { ...GOOD, 'candidate-digest': undefined }, '`--candidate-digest <sha256:…>` names the candidate'],
    ['--resume', { ...GOOD, resume: true }, '`--resume` continues the worker, which a review-only pass never does'],
    ['--continue', { ...GOOD, continue: true }, '`--continue` carries on to further phases, which a review-only pass never does'],
    ['--dry-run in place of --execute', { ...GOOD, execute: undefined, 'dry-run': true }, 'it needs `--execute` and is never a dry run'],
  ])('a review-only pass with %s is refused before anything is prepared', (_name, flags, saying) => {
    const { sys, touched } = inert();
    const given = Object.fromEntries(Object.entries(flags).filter(([, v]) => v !== undefined)) as Parameters<typeof run>[1];
    const out = run({ sys, root: '/proj', platformStopStateDir: '/state' } as Parameters<typeof run>[0], given);
    expect(out.code).toBe(2);
    expect(out.lines.join('\n')).toContain('REFUSED (REVIEW_ONLY_USAGE)');
    expect(out.lines.join('\n')).toContain(saying);
    expect(out.lines.join('\n')).toContain('Nothing was prepared and nothing was started.');
    expect(touched).toEqual([]);
  });

  it.each<[string, Record<string, unknown>]>([
    ['--request', { execute: true, request: GOOD.request }],
    ['--candidate-digest', { execute: true, 'candidate-digest': GOOD['candidate-digest'] }],
  ])('%s without --review-only is refused: an ordinary run is never quietly given one', (_name, flags) => {
    const { sys, touched } = inert();
    const out = run({ sys, root: '/proj', platformStopStateDir: '/state' } as Parameters<typeof run>[0], flags as Parameters<typeof run>[1]);
    expect(out.code).toBe(2);
    expect(out.lines.join('\n')).toContain('REFUSED (REVIEW_ONLY_USAGE): `--request` and `--candidate-digest` belong to `--review-only`.');
    expect(touched).toEqual([]);
  });
});
