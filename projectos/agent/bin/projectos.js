#!/usr/bin/env node
/**
 * ProjectOS CLI entrypoint. Thin: composes the real program and prints the result.
 * Run `npm run build` in projectos/agent first (imports ../dist).
 *
 * THIS IS THE COMPOSITION ROOT, and it composes two things the library no longer assumes for itself:
 *
 *   * the governance engines — resolved from beside this package, as they always were, but now
 *     supplied explicitly instead of each consumer reaching for the filesystem on its own;
 *   * the process root — the CLI is cwd-rooted BY DESIGN, so this is the one place where the ambient
 *     working directory is a legitimate input rather than an accident. The library takes it as a
 *     value; it never reads `process.cwd()` itself, because a packaged daemon has no meaningful cwd
 *     and must not derive a governed location from wherever it happened to be started.
 *
 * `ui serve` is the one command that is a SERVER. `cli.run()` stays synchronous and pure, so the server is
 * started here, asynchronously, and this process stays alive until it is stopped (UI-1 amendment 1).
 * `ui enrol-phone` (PK-1) is started here too: it serves the phone key set-up for at most ten minutes, then exits.
 */
import { run, parseArgs } from '../dist/cli.js';
import { nodeSystem, setProcessRoot } from '../dist/system.js';
import { installNodeGovernanceEngines } from '../dist/nodeGovernanceEngines.js';

installNodeGovernanceEngines();
setProcessRoot(process.cwd());

const argv = process.argv.slice(2);
const ctx = { sys: nodeSystem, root: nodeSystem.cwd() };

const parsed = argv[0] === 'ui' ? parseArgs(argv) : null;
if (parsed !== null && parsed.positionals[0] === 'serve') {
  const { serveUi } = await import('../dist/commands/ui.js');
  const served = await serveUi(ctx, parsed.flags, parsed.positionals);
  for (const line of served.lines) {
    console.log(line);
  }
  if (served.handle === undefined) {
    process.exit(served.code);
  }
  const handle = served.handle;
  const stop = () => {
    handle.close().then(() => process.exit(0));
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} else if (parsed !== null && parsed.positionals[0] === 'enrol-phone') {
  // PK-1: sets up a candidate phone key. It serves only the enrol routes, for at most ten minutes, then exits.
  const { enrolPhone, realTerminal } = await import('../dist/phoneKey/enrolCommand.js');
  const enrolled = await enrolPhone(ctx, parsed.flags, parsed.positionals, { terminal: realTerminal() });
  process.exit(enrolled.code);
} else {
  const result = run(ctx, argv);
  for (const line of result.lines) {
    console.log(line);
  }
  process.exit(result.code);
}
