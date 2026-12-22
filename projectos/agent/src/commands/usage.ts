/**
 * `projectos usage summary [--phase <id>] [--since <YYYY-MM-DD>] [--format md|json]`
 *
 * READ-ONLY (smart-harness Phase 2). Reads the usage records under the installation state (`<state>/usage/<project>/*.jsonl`) and prints tokens, turns and cost per phase and
 * role, with the check against the approved targets. It makes no model call, starts no worker, spends nothing and
 * writes nothing. It is NOT on the platform-stop allowlist: under a stop it refuses, like any command not listed there.
 */
import type { CommandContext, CommandResult } from '../context.js';
import { fail, ok } from '../context.js';
import type { Flags } from '../flags.js';
import { str } from '../flags.js';
import { readUsageRecords, renderJson, renderMarkdown, summarise } from '../usage/summary.js';
import { usageRootOf } from '../usage/location.js';

const USAGE = 'Use: usage summary [--phase <id>] [--since <YYYY-MM-DD>] [--format md|json]';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `usageRoot` is the folder of every project's usage records. It defaults to the installation's; a test passes its own. */
export function usage(ctx: CommandContext, flags: Flags, positionals: readonly string[], usageRoot: string | null = usageRootOf()): CommandResult {
  if (positionals.length !== 1 || positionals[0] !== 'summary') return fail(2, [USAGE]);
  const format = str(flags, 'format', 'md');
  if (format !== 'md' && format !== 'json') return fail(2, ['--format must be md or json', USAGE]);
  const since = str(flags, 'since', '');
  if (since !== '' && (!DATE.test(since) || Number.isNaN(Date.parse(since)))) return fail(2, ['--since must be a date, YYYY-MM-DD', USAGE]);
  const phase = str(flags, 'phase', '');
  // A bare `--phase` (no value) is a flag with no phase, not a request for every phase: refuse it rather than guess.
  if (flags['phase'] === true) return fail(2, ['--phase needs a phase id', USAGE]);
  if (usageRoot === null) return fail(2, ['no installation state location is known, so there are no usage records to read']);
  const read = readUsageRecords(ctx.sys, usageRoot);
  const phases = summarise(read.records, { phase: phase === '' ? undefined : phase, since: since === '' ? undefined : since });
  const meta = { files: read.files, records: read.records.length, skipped: read.skipped };
  if (format === 'json') return ok(JSON.stringify(renderJson(phases, meta), null, 2).split('\n'));
  return ok(renderMarkdown(phases, meta));
}
