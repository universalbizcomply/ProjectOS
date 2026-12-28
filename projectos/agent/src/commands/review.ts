/**
 * `projectos review attest-earlier` — the OWNER's one-time attestation of an earlier review (contract 11, C, Card 99).
 *
 * WHY IT EXISTS. A session whose last complete review predates candidate baselines has no baseline for a review-only pass to
 * anchor a delta review on. The owner may vouch for that one record: the command writes an attestation of its SHA-256 into the
 * trusted state folder, and a later review-only pass of the same record may then run as a delta review. It names no changed paths,
 * and the review it allows is held to the completeness rule like any other.
 *
 * WHAT THE OWNER SUPPLIES, AND NOTHING ELSE. The record's digest is supplied on the command line by whoever runs it, as the owner's
 * statement. The command never reads the checkout to decide it, and it refuses a malformed digest, a state folder that is not usable,
 * an existing baseline and an existing attestation. Only this command writes the attestation: the loop and the workers never call it
 * (a test checks that).
 *
 * WHAT IT CHECKS, AND WHAT IT DOES NOT. It records the owner's statement, entered by whoever runs the command. It does NOT check that a
 * person is at a terminal: there is no TTY check here, and the help text says so. The state folder is the one the loop reads, cross-checked
 * against the operating system's profile folder (`reviewStateDirOf`); a disagreement refuses and writes nothing.
 *
 * ARGUMENTS ARE READ AS TYPED. Unknown flags, a flag given twice, a flag with no value and any extra word are usage errors (exit 1),
 * so a repeated `--session` can never silently name the second session.
 */
import type { CommandContext, CommandResult } from '../context.js';
import { ok, fail } from '../context.js';
import { platformStopDirOf, platformStopRefusal } from '../loop/platformStop.js';
import { reviewStateDirOf, reviewStateUnverifiable, writeReviewAttestation } from '../loop/reviewerSeats.js';

const USAGE = 'usage: projectos review attest-earlier --session <id> --record-sha256 <64 lowercase hex>';
const FLAGS: readonly string[] = ['session', 'record-sha256'];

/** The arguments as typed, read strictly: the command word, then exactly the two named flags, each once, with a value. */
export function readAttestArgs(raw: readonly string[]): { readonly ok: true; readonly sessionId: string; readonly digest: string } | { readonly ok: false; readonly problem: string } {
  const named = new Map<string, string>();
  const words: string[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const word = raw[i] as string;
    if (!word.startsWith('--')) {
      words.push(word);
      continue;
    }
    const key = word.slice(2);
    if (!FLAGS.includes(key)) return { ok: false, problem: `the flag --${key} is not one this command takes` };
    if (named.has(key)) return { ok: false, problem: `the flag --${key} is given twice` };
    const value = raw[i + 1];
    if (value === undefined || value.startsWith('--')) return { ok: false, problem: `the flag --${key} needs a value` };
    named.set(key, value);
    i += 1;
  }
  if (words.length !== 1 || words[0] !== 'attest-earlier') return { ok: false, problem: 'the command word is attest-earlier, and no other word is taken' };
  const sessionId = named.get('session');
  const digest = named.get('record-sha256');
  if (sessionId === undefined) return { ok: false, problem: 'the flag --session is required' };
  if (digest === undefined) return { ok: false, problem: 'the flag --record-sha256 is required' };
  return { ok: true, sessionId, digest };
}

/** `raw` is the arguments after the command word `review`. `stateDir` is named only by a test; the owner's run never passes it. */
export function review(ctx: CommandContext, raw: readonly string[], options: { readonly stateDir?: string | null } = {}): CommandResult {
  const halted = platformStopRefusal(ctx.sys, platformStopDirOf(ctx));
  if (halted !== null) return fail(2, halted);
  const args = readAttestArgs(raw);
  if (!args.ok) return fail(1, [`${args.problem}.`, USAGE]);
  const dir = reviewStateDirOf(options.stateDir);
  if (dir === null) {
    const why = reviewStateUnverifiable(options.stateDir)
      ? 'REFUSED: the installation state folder cannot be verified: the account profile folder and the folder the environment names (LOCALAPPDATA on Windows; XDG_STATE_HOME or HOME elsewhere) disagree, or the profile folder is not available.'
      : 'REFUSED: no installation state folder is available on this host.';
    return fail(2, [why, 'Nothing was written.']);
  }
  const written = writeReviewAttestation(ctx.sys, ctx.root, dir, args.sessionId, args.digest, ctx.sys.now());
  if (!written.ok) return fail(2, [`REFUSED: ${written.problem}.`, 'Nothing was written.']);
  return ok([
    `attested the earlier review of session ${args.sessionId}`,
    `  written: ${written.path}`,
    '',
    ...written.text.trimEnd().split('\n').map((line) => `  ${line}`),
    '',
    'A later review-only pass of this record may now run as a delta review. The attestation names no changed paths.',
  ]);
}
