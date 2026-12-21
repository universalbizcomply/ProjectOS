// Independent review of a real worktree change by the configured reviewer (codex-reviewer), through the adapter's own functions.
// usage: node codex-review-worktree.mjs <agentDistDir> <projectConfigJson> <worktreeRoot> <briefRelPath> <outJsonl> [reviews,comma,separated]
// The reviewer is resolved from the committed config by resolveReviewer; the change is the worktree's uncommitted diff against HEAD.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [dist, cfgPath, rootIn, briefRel, outFile, reviewsArg] = process.argv.slice(2);
const wk = await import(pathToFileURL(join(dist, 'loop/workers.js')).href);
const ad = await import(pathToFileURL(join(dist, 'loop/adapters/claudeCodeCli.js')).href);
const cx = await import(pathToFileURL(join(dist, 'loop/adapters/codexCli.js')).href);
const rr = await import(pathToFileURL(join(dist, 'loop/reviewRoles.js')).href);

const resolved = wk.resolveReviewer({ config: JSON.parse(readFileSync(cfgPath, 'utf8')) }, ad.BUILT_IN_ADAPTERS);
if (resolved === null) throw new Error('no reviewer resolved');
const worker = resolved.worker;
if (worker.kind !== cx.CODEX_CLI) throw new Error('reviewer is not codex-cli: ' + worker.kind);

const git = (...a) => execFileSync('git', ['-C', rootIn, ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
const root = git('rev-parse', '--show-toplevel');
const base = git('rev-parse', 'HEAD');
const changed = [...new Set([...git('diff', '--name-only', 'HEAD').split('\n'), ...git('ls-files', '--others', '--exclude-standard').split('\n')])].filter((p) => p !== '').sort();
const digest = createHash('sha256').update(git('diff', 'HEAD')).update(changed.join('\n')).digest('hex');

const nonce = createHash('sha256').update(digest + Date.now()).digest('hex').slice(0, 32);
const subject = { sessionId: process.env.REVIEW_SESSION ?? 'review', phaseId: process.env.REVIEW_PHASE ?? 'PHASE', baseHead: base, candidateDigest: digest, implementerWorkerId: 'claude-local' };
const reviews = (reviewsArg ?? 'correctness,security,acceptance-criteria').split(',');
const briefPath = /^[A-Za-z]:[\/]/.test(briefRel) ? briefRel.replace(/\\/g, '/') : `${root}/${briefRel}`;
const shared = rr.reviewInstruction(briefPath, subject, changed, reviews, nonce);
const prompt = cx.codexReviewPrompt(root, shared);
const built = cx.codexReviewArgv(worker, root, prompt);
if (!built.ok) throw new Error(built.problem);

const r = spawnSync(worker.command, built.argv, { cwd: root, encoding: 'utf8', input: '', maxBuffer: 64 * 1024 * 1024, timeout: worker.timeoutMs ?? 1200000 });
writeFileSync(outFile, r.stdout);
const run = cx.readCodexEvents(r.stdout, { root, instruction: prompt });
const verdict = rr.parseReviewerVerdict(run.lastMessage ?? '', nonce);
console.log(JSON.stringify({
  reviewer: `${worker.workerId}:${worker.kind}`, exit: r.status, signal: r.signal, base, candidateDigest: digest, changed,
  reads: run.reads, beyondReading: run.beyondReading, turnCompleted: run.turnCompleted ?? null, failure: run.failure ?? null,
  verdict, lastMessage: run.lastMessage ?? null,
}, null, 2));
