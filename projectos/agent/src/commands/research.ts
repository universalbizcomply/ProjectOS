/**
 * `projectos research` — PROJECTOS-ANTIGRAVITY-ADAPTER1A.
 *
 * Routes ONE research job through the committed researcher role and writes its record. It runs a worker, so it
 * spends the owner's subscription quota and is refused while the platform stop is engaged (it is not on that
 * command's allowlist).
 *
 *   projectos research --job <id> --prompt-file <path> --cwd <absolute empty scratch dir> --out <path>
 *
 * WHAT "THE BROKER ROUTES A JOB" MEANS HERE, STATED PLAINLY. `callModel` in core/src/modelBroker is the broker's
 * METERED path: it calls a provider API through an injected transport, prices each call against the committed rate
 * cards, and records a cost. It has no worker dispatch, and a CLI seat cannot be routed through it without
 * inventing a price. Before this phase nothing dispatched a job to a worker by capability: the role registry names
 * who fills a role and selects the entry, and says so ("nothing calls it yet"). So this is the smallest honest
 * route, and it is the only one added:
 *
 *   committed .projectops/provider-roles.json (the researcher role, read from COMMITTED bytes)
 *     -> the researcher's workerId, which must be an authorised worker in the committed execution block
 *     -> that worker's kind, whose adapter must carry a research step
 *     -> one research run, recorded with its tokens and turns.
 *
 * This is the ONE file, outside the broker module, that consults the role registry to choose a worker. It is
 * the research command, run by the owner, never the loop; the loop still never reads the registry. It spends
 * nothing it does not report and calls no API. A research answer is data for the record, and the registry is not
 * an approval of anything.
 *
 * The record contains the job id, the worker, the prompt's SHA-256 and length, and the worker's answer with its
 * token counts and turns. It never contains a conversation id.
 */
import { createHash } from 'node:crypto';
import { selectForRole } from '@projectos/core';
import { ROLE_REGISTRY_REL, committedRead, kindCapabilities, knownSourcesOf, type RoleSources, headCommitOf } from './roles.js';
import type { CommandContext, CommandResult } from '../context.js';
import { fail, ok } from '../context.js';
import type { Flags } from '../flags.js';
import { str } from '../flags.js';
import { committedExecutionProblems, authorisedWorkers, type AdapterRegistry, type AuthorisedWorker, type ResearchJob, type ResearchOutcome } from '../loop/workers.js';
import { loadGovernedContext, refusalLines, type GovernedContextResult } from '../governedContext.js';
import { BUILT_IN_ADAPTERS } from '../loop/adapters/claudeCodeCli.js';
import { researchPromptProblems } from '../loop/adapters/antigravityCli.js';
import { loadCommittedRoleRegistry } from '../modelBroker/committedConfig.js';

const USAGE = 'Use: research --job <id> --prompt-file <path> --cwd <absolute empty scratch directory> --out <path>';
const JOB_ID = /^[A-Za-z0-9._-]{1,64}$/;
export const RESEARCH_ROLE = 'researcher';

/**
 * ONE READ OF WHAT THE PROJECT AUTHORISES (PROJECTOS-ANTIGRAVITY-ADAPTER1A review round 1, F1). The workers the job may
 * run on and the sources the registry is judged against come from the same governed-context read, after the committed
 * execution block has been checked against it. The dispatch uses `workers` from this snapshot and nothing else.
 */
export type Snapshot =
  | { readonly ok: true; readonly workers: readonly AuthorisedWorker[]; readonly sources: RoleSources }
  | { readonly ok: false; readonly lines: readonly string[] };
export type SnapshotPort = (ctx: CommandContext, commit: string) => Snapshot;

export interface ResearchRoutePorts {
  readonly snapshot?: SnapshotPort;
  readonly committed?: ReturnType<typeof committedRead>;
  /** HEAD's commit id; the default reads it from git. Injected by tests. */
  readonly head?: (sys: CommandContext['sys'], root: string) => string | null;
  readonly adapters?: AdapterRegistry;
}

/** One routed job, as recorded. Contains no conversation id. */
export interface ResearchRecord {
  readonly schema: 1;
  readonly jobId: string;
  readonly role: typeof RESEARCH_ROLE;
  readonly workerId: string;
  readonly kind: string;
  readonly promptSha256: string;
  readonly promptChars: number;
  readonly outcome: ResearchOutcome;
}

export type ResearchRouteResult = { readonly ok: true; readonly record: ResearchRecord } | { readonly ok: false; readonly lines: readonly string[] };

/** The snapshot from a governed-context read: the committed execution block must match, then the workers come from this same read. */
export function snapshotOf(ctx: CommandContext, gc: GovernedContextResult, commit: string): Snapshot {
  if (!gc.ok) return { ok: false, lines: refusalLines(gc) };
  const drift = committedExecutionProblems(ctx.sys, ctx.root, gc.context, commit);
  if (drift.length > 0) return { ok: false, lines: ['REFUSED (EXECUTION_NOT_COMMITTED):', ...drift.map((p) => `  - ${inert(p)}`)] };
  const loaded = authorisedWorkers(gc.context);
  if (!loaded.ok) return { ok: false, lines: ['REFUSED (NO_AUTHORISED_WORKERS):', ...loaded.problems.slice(0, 5).map((p) => `  - ${inert(p)}`)] };
  return { ok: true, workers: loaded.workers, sources: knownSourcesOf(ctx, loaded.workers) };
}

const productionSnapshot: SnapshotPort = (ctx, commit) => snapshotOf(ctx, loadGovernedContext(ctx.sys, ctx.root), commit);

/**
 * Why the scratch directory may not hold a job, or null. It must be an absolute path (drive or POSIX form, not UNC, not
 * drive-relative), it must not lie inside the repository, it must not climb with "..", and it must exist and be EMPTY
 * (the worker may write nothing the owner has not put there). Checked before any role is read or any worker spawned.
 */
export function scratchDirProblems(ctx: CommandContext, cwd: string): string | null {
  const windows = /^[A-Za-z]:[\\/]/.test(cwd) && !/^[A-Za-z]:[\\/]{2}/.test(cwd);
  const posix = cwd.startsWith('/') && !cwd.startsWith('//');
  if (!windows && !posix) return '--cwd must be an absolute drive or POSIX path (not UNC, not drive-relative)';
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  if (cwd.split(/[\\/]/).includes('..')) return '--cwd may not contain ".."';
  const dir = norm(cwd);
  const repo = norm(ctx.root);
  if (dir === repo || dir.startsWith(`${repo}/`)) return '--cwd lies inside the governed repository; it must be a scratch directory outside it';
  if (!ctx.sys.exists(cwd)) return '--cwd does not exist; create an empty scratch directory first';
  if (ctx.sys.listDir(cwd).length > 0) return '--cwd is not empty; the research worker runs only in an empty scratch directory';
  // Git resolves links and '..' physically, so this catches a junction or symlink into the repository as well.
  if (ctx.sys.exec('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { isolatedGit: {} }).code === 0) {
    return '--cwd lies inside a git work tree once links and ".." are resolved; it must be a scratch directory outside every repository';
  }
  return null;
}

/** Route one research job through the committed researcher role and run it. Never throws. */
export function routeResearchJob(ctx: CommandContext, job: { readonly jobId: string; readonly prompt: string; readonly cwd: string }, ports: ResearchRoutePorts = {}): ResearchRouteResult {
  const prompt = researchPromptProblems(job.prompt);
  if (prompt.length > 0) return { ok: false, lines: [`REFUSED (RESEARCH_PROMPT): ${prompt[0]}`] };
  const scratch = scratchDirProblems(ctx, job.cwd);
  if (scratch !== null) return { ok: false, lines: [`REFUSED (CWD): ${scratch}`] };
  const commit = (ports.head ?? headCommitOf)(ctx.sys, ctx.root);
  if (commit === null) return { ok: false, lines: ['REFUSED (NO_HEAD): the repository has no HEAD commit to pin the run to'] };
  const snap = (ports.snapshot ?? productionSnapshot)(ctx, commit);
  if (!snap.ok) return { ok: false, lines: snap.lines };
  const loaded = loadCommittedRoleRegistry({ read: ports.committed ?? committedRead(ctx.sys, ctx.root, commit), path: ROLE_REGISTRY_REL, known: snap.sources.ok ? snap.sources.known : emptyKnown() });
  if (!snap.sources.ok) return { ok: false, lines: snap.sources.lines };
  if (!loaded.ok) {
    return { ok: false, lines: ['REFUSED (ROLE_REGISTRY):', ...loaded.refusals.slice(0, 5).map((r) => `  - ${r.code} at ${r.field}: ${r.reason}`)] };
  }
  const picked = selectForRole(loaded.registry, RESEARCH_ROLE);
  if (picked === null || picked.entry.workerId === undefined) {
    return { ok: false, lines: ['REFUSED (NO_RESEARCHER): the committed role registry names no researcher worker'] };
  }
  const worker = snap.workers.find((w) => w.workerId === picked.entry.workerId);
  if (worker === undefined) return { ok: false, lines: [`REFUSED (NOT_AUTHORISED): '${picked.entry.workerId}' is not an authorised worker`] };
  const adapters = ports.adapters ?? BUILT_IN_ADAPTERS;
  const kind = kindCapabilities(worker.kind, adapters);
  const adapter = Object.prototype.hasOwnProperty.call(adapters, worker.kind) ? adapters[worker.kind] : undefined;
  if (!kind.canResearch || adapter?.research === undefined) {
    return { ok: false, lines: [`REFUSED (KIND_CANNOT_RESEARCH): worker '${worker.workerId}' is of kind '${worker.kind}', which has no research step`] };
  }
  const request: ResearchJob = { jobId: job.jobId, prompt: job.prompt, cwd: job.cwd };
  const outcome = adapter.research(ctx.sys, worker, request);
  return {
    ok: true,
    record: {
      schema: 1,
      jobId: job.jobId,
      role: RESEARCH_ROLE,
      workerId: worker.workerId,
      kind: worker.kind,
      promptSha256: createHash('sha256').update(job.prompt, 'utf8').digest('hex'),
      promptChars: job.prompt.length,
      outcome,
    },
  };
}

function emptyKnown() {
  return { workers: [], gatekeeperTransportId: null, rateCards: {} };
}

/** Plain, printable text, so a worker's words cannot shape the terminal. */
function inert(text: string, max = 200): string {
  const plain = text.replace(/[^\x20-\x7e]/g, '?');
  return plain.length > max ? `${plain.slice(0, max)}...` : plain;
}

const isAbsolute = (p: string): boolean => p.startsWith('/') || /^[A-Za-z]:/.test(p);

export function research(ctx: CommandContext, flags: Flags): CommandResult {
  const jobId = str(flags, 'job');
  const promptFile = str(flags, 'prompt-file');
  const cwd = str(flags, 'cwd');
  const out = str(flags, 'out');
  if (jobId === '' || promptFile === '' || cwd === '' || out === '') return fail(2, [USAGE]);
  if (!JOB_ID.test(jobId)) return fail(2, ["REFUSED (JOB_ID): --job must be 1-64 letters, digits, '.', '_' or '-'"]);
  if (!isAbsolute(cwd)) return fail(2, ['REFUSED (CWD): --cwd must be an absolute path to an empty scratch directory outside the repository']);
  const prompt = ctx.sys.readText(isAbsolute(promptFile) ? promptFile : `${ctx.root}/${promptFile}`);
  if (prompt === null) return fail(2, [`REFUSED (PROMPT_FILE): ${inert(promptFile)} could not be read`]);

  const routed = routeResearchJob(ctx, { jobId, prompt, cwd });
  if (!routed.ok) return { code: 1, lines: routed.lines.map((l) => inert(l, 400)) };
  const { record } = routed;
  ctx.sys.writeText(isAbsolute(out) ? out : `${ctx.root}/${out}`, `${JSON.stringify(record, null, 2)}\n`);

  const o = record.outcome;
  const head = `research ${record.jobId}: role researcher, worker ${inert(record.workerId)} (${inert(record.kind)})`;
  if (o.kind === 'completed') {
    const t = o.tokens;
    return ok([
      head,
      `  status ${o.status}; turns ${o.turns}; tokens: input ${t.input}, output ${t.output}, thinking ${t.thinking}, cache read ${t.cacheRead}, total ${t.total}`,
      `  record written to ${inert(out, 300)}`,
    ]);
  }
  const reason = o.kind === 'timedOut' ? `ended after ${o.afterMs} ms` : inert(o.detail);
  return { code: 1, lines: [head, `  ${o.kind}: ${reason}`, `  record written to ${inert(out, 300)}`] };
}
