/**
 * `projectos review attest-earlier` (contract 11, C, Card 99): argument parsing, exit codes, the session and digest checks, and the
 * state folder it writes under. Each test runs in its own temporary checkout and state folder, so nothing outside them is touched.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { review } from '../src/commands/review.js';
import { HELP } from '../src/cli.js';
import type { CommandContext } from '../src/context.js';
import { reviewAnchorKind } from '../src/loop/independentReview.js';
import { osInstallationStateDir } from '../src/loop/platformStop.js';
import { ATTESTATION_STATEMENT, reviewAttestationPath, reviewBaselinePath, reviewStateDirOf, reviewStateUnverifiable, writeReviewAttestation } from '../src/loop/reviewerSeats.js';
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

/** Runs `body` with LOCALAPPDATA set to `local`, and puts it back exactly as it was (unset stays unset). */
function withLocalAppData<T>(local: string, body: () => T): T {
  const prior = process.env['LOCALAPPDATA'];
  process.env['LOCALAPPDATA'] = local;
  try {
    return body();
  } finally {
    if (prior === undefined) delete process.env['LOCALAPPDATA'];
    else process.env['LOCALAPPDATA'] = prior;
  }
}

describe('review attest-earlier: the state folder is cross-checked against the account profile (OS-1a)', () => {
  it('refuses, and writes nothing in either folder, when the LOCALAPPDATA folder disagrees with the profile folder', () => {
    const { root } = setup();
    // The suite points the profile folder at its own directory; a LOCALAPPDATA that does not end in AppData/Local disagrees with it.
    const local = scratch('foreign-local');
    const envFolder = join(local, 'ProjectOS', 'installation-state').replace(/\\/g, '/');
    const osFolder = osInstallationStateDir() as string;
    expect(osFolder).not.toBe(envFolder);
    // No state folder is named, so the command uses the production resolver, with its own stop folder so the stop check passes.
    const ctx = { sys: nodeSystem, root, platformStopStateDir: scratch('stop-ok') } as CommandContext;
    const r = withLocalAppData(local, () => {
      expect(reviewStateDirOf(undefined)).toBeNull();
      return review(ctx, attest());
    });
    expect(r.code).toBe(2);
    expect(r.lines.join('\n')).toContain('cannot be verified');
    expect(r.lines.join('\n')).toContain('Nothing was written.');
    expect(existsSync(join(envFolder, 'review-attestations'))).toBe(false);
    expect(existsSync(reviewAttestationPath(envFolder, SESSION) ?? '')).toBe(false);
    expect(existsSync(reviewAttestationPath(osFolder, SESSION) ?? '')).toBe(false);
  });

  it('still refuses without any stop-folder override, through the platform stop, which is unverifiable on the same mismatch', () => {
    const { root } = setup();
    const local = scratch('foreign-local-stop');
    const ctx = { sys: nodeSystem, root } as CommandContext;
    const r = withLocalAppData(local, () => review(ctx, attest()));
    expect(r.code).toBe(2);
    expect(r.lines.join('\n')).toContain('PLATFORM_STOP_UNVERIFIABLE');
    expect(existsSync(join(local, 'ProjectOS', 'installation-state', 'review-attestations'))).toBe(false);
  });

  it('when the two folders agree, the attestation the command writes is read back as the anchor, with no stop-folder override', () => {
    const { root } = setup();
    // The suite's own rule: a LOCALAPPDATA of the form <base>/AppData/Local puts the simulated profile at <base>, so they agree.
    const base = scratch('agreeing-home');
    const local = join(base, 'AppData', 'Local');
    mkdirSync(local, { recursive: true });
    // No platformStopStateDir here: the stop check is the production one, and it must pass on its own when the folders agree.
    const ctx = { sys: nodeSystem, root } as CommandContext;
    const { code, dir, lines, anchor } = withLocalAppData(local, () => {
      const folder = reviewStateDirOf(undefined);
      expect(folder).not.toBeNull();
      expect(folder).toBe(nodeInstallationStateDir());
      expect(reviewStateUnverifiable(undefined)).toBe(false);
      const result = review(ctx, attest());
      return {
        code: result.code,
        dir: folder as string,
        lines: result.lines,
        anchor: reviewAnchorKind(nodeSystem, root, folder, SESSION, DIGEST),
      };
    });
    expect(code).toBe(0);
    expect(lines.join('\n')).toContain('attested the earlier review');
    expect(existsSync(reviewAttestationPath(dir, SESSION) ?? '')).toBe(true);
    expect(anchor).toBe('attestation');
  });

  it('the help line for attest-earlier says there is no terminal check, and no longer says a person is in a terminal', () => {
    const line = HELP.find((l) => l.includes('review attest-earlier')) ?? '';
    expect(line).toContain('no terminal check');
    expect(line).not.toContain('a person, in a terminal');
  });
});

describe('the loop-side reader under the same mismatch (OS-1a)', () => {
  it('a valid attestation in the LOCALAPPDATA folder anchors nothing when the folders disagree, and the state is reported unverifiable', () => {
    const { root } = setup();
    const local = scratch('loop-local');
    const envFolder = join(local, 'ProjectOS', 'installation-state').replace(/\\/g, '/');
    const written = writeReviewAttestation(nodeSystem, root, envFolder, SESSION, DIGEST, new Date().toISOString());
    expect(written.ok).toBe(true);
    // The helper alone: under the mismatch the folder is null and unverifiable, and nothing anchors. The run itself is refused before it
    // gets this far, which runLoop tests in loopRunner.test.ts (OS-1a, P1 and P3).
    withLocalAppData(local, () => {
      expect(reviewStateDirOf(undefined)).toBeNull();
      expect(reviewStateUnverifiable(undefined)).toBe(true);
      expect(reviewAnchorKind(nodeSystem, root, reviewStateDirOf(undefined), SESSION, DIGEST)).toBeNull();
    });
    // The control: the same attestation anchors the same record when the folder is the one it was given.
    expect(reviewAnchorKind(nodeSystem, root, envFolder, SESSION, DIGEST)).toBe('attestation');
  });
});
