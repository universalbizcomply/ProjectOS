// Independent review of a real change through the adapter's own functions, the reviewer taken from
// the committed config through resolveReviewer. The change must be uncommitted in <reviewRoot>.
// usage: node review-diff.mjs <agentDistDir> <projectConfigJson> <reviewRoot> <briefPath> <outJsonl> <reviewsCsv>
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [dist, cfgPath, repo, brief, outFile, reviewsCsv] = process.argv.slice(2);
const cx = await import(pathToFileURL(join(dist, 'loop/adapters/codexCli.js')).href);
const rr = await import(pathToFileURL(join(dist, 'loop/reviewRoles.js')).href);
const wk = await import(pathToFileURL(join(dist, 'loop/workers.js')).href);
const ad = await import(pathToFileURL(join(dist, 'loop/adapters/claudeCodeCli.js')).href);
const resolved = wk.resolveReviewer({ config: JSON.parse(readFileSync(cfgPath, 'utf8')) }, ad.BUILT_IN_ADAPTERS);
if (resolved === null) throw new Error('no reviewer resolved');
const worker = resolved.worker;
if (worker.kind !== cx.CODEX_CLI) throw new Error('reviewer is not codex-cli: ' + worker.kind);

const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' }).trim();
const root = git('rev-parse', '--show-toplevel');
const base = git('rev-parse', 'HEAD');
const changed = git('diff', '--name-only').split('\n').filter(Boolean);
const digest = execFileSync('git', ['-C', repo, 'diff'], { encoding: 'buffer' });
const candidateDigest = 'sha256:' + (await import('node:crypto')).createHash('sha256').update(digest).digest('hex');

const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
const subject = { sessionId: 'speed-benchmark-fix', phaseId: 'SPEED-BENCHMARK-20261221', baseHead: base, candidateDigest, implementerWorkerId: 'claude-local' };
const shared = rr.reviewInstruction(brief.replace(/\\/g, '/'), subject, changed, reviewsCsv.split(','), nonce);
const prompt = cx.codexReviewPrompt(root, shared);
const built = cx.codexReviewArgv(worker, root, prompt);
if (!built.ok) throw new Error(built.problem);

const r = spawnSync(worker.command, built.argv, { cwd: root, encoding: 'utf8', input: '', maxBuffer: 64 * 1024 * 1024, timeout: worker.timeoutMs });
writeFileSync(outFile, r.stdout);
const run = cx.readCodexEvents(r.stdout, { root, instruction: prompt });
const verdict = rr.parseReviewerVerdict(run.lastMessage ?? '', nonce);
console.log(JSON.stringify({
  reviewer: `${worker.workerId}:${worker.kind}`, exit: r.status, base, candidateDigest, changed,
  reads: run.reads, beyondReading: run.beyondReading, turnCompleted: run.turnCompleted ?? null, failure: run.failure ?? null,
  verdict,
}, null, 2));
console.log('--- last message ---');
console.log(run.lastMessage ?? '');
