/**
 * `projectos review attest-earlier` (contract 11, C, Card 99): argument parsing, exit codes, the session and digest checks, and the
 * state folder it writes under. Each test runs in its own temporary checkout and state folder, so nothing outside them is touched.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { review } from '../src/commands/review.js';
import type { CommandContext } from '../src/context.js';
import { ATTESTATION_STATEMENT, reviewAttestationPath, reviewBaselinePath, reviewStateDirOf } from '../src/loop/reviewerSeats.js';
import { nodeInstallationStateDir } from '../src/nodeRuntimeRoot.js';
import { nodeSystem } from '../src/system.js';

const SESSION = 'PROJECTOS-DEMO-PHASE1A-3e057cd17b03-ae26b4a8';
const DIGEST = 'e'.repeat(64);
const made: string[] = [];
const scratch = (name: string): string => {
  const dir = mkdtempSync(join(tmpdir(), `c11-${name}-`)).replace(/\\/g, '/');
  made.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A context over the real file system, with its own checkout and platform-stop folder, so no real state is read or written. */
function setup() {
  const root = scratch('root');
  const state = scratch('state');
  const ctx = { sys: nodeSystem, root, platformStopStateDir: scratch('stop') } as CommandContext;
  const run = (raw: readonly string[]) => review(ctx, raw, { stateDir: state });
  return { root, state, ctx, run };
}

const attest = (...extra: string[]): string[] => ['attest-earlier', '--session', SESSION, '--record-sha256', DIGEST, ...extra];

describe('review attest-earlier: arguments and exit codes', () => {
  it('writes the attestation and prints what it wrote, with exit code 0', () => {
    const { state, run } = setup();
    const r = run(attest());
    expect(r.code).toBe(0);
    const path = reviewAttestationPath(state, SESSION) ?? '';
    expect(existsSync(path)).toBe(true);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ schemaVersion: '1', sessionId: SESSION, recordSha256: DIGEST, statement: ATTESTATION_STATEMENT });
    expect(r.lines.join('\n')).toContain(path);
    expect(r.lines.join('\n')).toContain(ATTESTATION_STATEMENT);
  });

  it.each([
    ['no command word', ['--session', SESSION, '--record-sha256', DIGEST]],
    ['another command word', ['attest-later', '--session', SESSION, '--record-sha256', DIGEST]],
    ['an unknown flag', attest('--force')],
    ['an unknown flag with a value', attest('--force', 'yes')],
    ['an extra positional', attest('extra')],
    ['a repeated --session', ['attest-earlier', '--session', SESSION, '--session', 'PROJECTOS-OTHER-PHASE1A-3e057cd17b03-ae26b4a8', '--record-sha256', DIGEST]],
    ['a repeated --record-sha256', attest('--record-sha256', 'f'.repeat(64))],
    ['a flag with no value', ['attest-earlier', '--session', '--record-sha256', DIGEST]],
    ['no --session', ['attest-earlier', '--record-sha256', DIGEST]],
  ])('a usage error (%s) exits 1 and writes nothing', (_name, raw) => {
    const { state, run } = setup();
    expect(run(raw).code).toBe(1);
    expect(existsSync(reviewAttestationPath(state, SESSION) ?? '')).toBe(false);
  });

  it('a refusal exits 2 and writes nothing', () => {
    const { state, run } = setup();
    expect(run(['attest-earlier', '--session', SESSION, '--record-sha256', 'E'.repeat(64)]).code).toBe(2);
    expect(run(['attest-earlier', '--session', SESSION, '--record-sha256', 'e'.repeat(63)]).code).toBe(2);
    expect(existsSync(reviewAttestationPath(state, SESSION) ?? '')).toBe(false);
  });

  it('a session id that would leave the attestation folder is refused, and nothing is written beside it', () => {
    const { state, run } = setup();
    const parent = join(state, '..');
    for (const session of ['../escape', '..\\escape', 'a/b', '.hidden']) {
      expect(run(['attest-earlier', '--session', session, '--record-sha256', DIGEST]).code, session).toBe(2);
    }
    expect(existsSync(join(parent, 'escape.json'))).toBe(false);
    expect(existsSync(join(state, 'review-attestations'))).toBe(false);
  });

  it('a second attestation of the same session is refused and the first is kept', () => {
    const { state, run } = setup();
    expect(run(attest()).code).toBe(0);
    expect(run(['attest-earlier', '--session', SESSION, '--record-sha256', 'f'.repeat(64)]).code).toBe(2);
    expect(JSON.parse(readFileSync(reviewAttestationPath(state, SESSION) ?? '', 'utf8'))).toMatchObject({ recordSha256: DIGEST });
  });
});

describe('review attest-earlier: the state folder is the one the loop reads', () => {
  it('the command and the loop resolve the same folder: the installation folder unless one is named', () => {
    expect(reviewStateDirOf(undefined)).toBe(nodeInstallationStateDir());
    expect(reviewStateDirOf('C:/state/named')).toBe('C:/state/named');
    expect(reviewStateDirOf(null)).toBeNull();
  });
});

describe('review attest-earlier: a baseline that is there and cannot be read (Card 101, C11D-02)', () => {
  it('refuses, says nothing was written, and writes no attestation, when the baseline path is there and cannot be read', () => {
    const { state, run } = setup();
    // A directory at the baseline's own path: it exists, and reading it as a file fails. That is not the same as no baseline.
    const baseline = reviewBaselinePath(state, SESSION) ?? '';
    mkdirSync(baseline, { recursive: true });
    const r = run(attest());
    expect(r.code).toBe(2);
    expect(r.lines.join('\n')).toContain('Nothing was written.');
    expect(existsSync(reviewAttestationPath(state, SESSION) ?? '')).toBe(false);
  });
});
