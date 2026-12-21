// Live proof of issue #14 item 4 through the adapter's OWN functions (branch build), not a hand-built prompt.
// usage: node live-codex-review-config.mjs <agentDistDir> <projectConfigJson> <scratchRepo> <outJsonl>
// The reviewer worker is taken from the committed config through resolveReviewer, not built by hand.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [dist, cfgPath, repo, outFile] = process.argv.slice(2);
const wk = await import(pathToFileURL(join(dist, 'loop/workers.js')).href);
const ad = await import(pathToFileURL(join(dist, 'loop/adapters/claudeCodeCli.js')).href);
const { readFileSync } = await import('node:fs');
const resolved = wk.resolveReviewer({ config: JSON.parse(readFileSync(cfgPath, 'utf8')) }, ad.BUILT_IN_ADAPTERS);
if (resolved === null) throw new Error('no reviewer resolved');
const codex = resolved.worker.command;
const cx = await import(pathToFileURL(join(dist, 'loop/adapters/codexCli.js')).href);
const rr = await import(pathToFileURL(join(dist, 'loop/reviewRoles.js')).href);

// A scratch repository with one committed file and one uncommitted change to review.
rmSync(repo, { recursive: true, force: true });
mkdirSync(join(repo, 'src'), { recursive: true });
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' }).trim();
git('init', '-q');
writeFileSync(join(repo, 'src', 'add.js'), 'export function add(a, b) {\n  return a + b;\n}\n');
writeFileSync(join(repo, 'brief.md'), '# Brief\nAcceptance: add(a, b) returns the sum of two numbers; subtract(a, b) returns a - b.\n');
git('add', '.');
execFileSync('git', ['-C', repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'base']);
writeFileSync(join(repo, 'src', 'add.js'), 'export function add(a, b) {\n  return a + b;\n}\n\nexport function subtract(a, b) {\n  return a - b;\n}\n');
const base = git('rev-parse', 'HEAD');
const root = git('rev-parse', '--show-toplevel'); // what a brief carries: forward slashes

const nonce = 'ab'.repeat(16);
const subject = { sessionId: 's', phaseId: 'p', baseHead: base, candidateDigest: 'c'.repeat(64), implementerWorkerId: 'claude-local' };
const shared = rr.reviewInstruction(`${root}/brief.md`, subject, ['src/add.js'], ['correctness'], nonce);
const prompt = cx.codexReviewPrompt(root, shared);
const worker = resolved.worker;
if (worker.kind !== cx.CODEX_CLI) throw new Error('reviewer is not codex-cli: ' + worker.kind);
const built = cx.codexReviewArgv(worker, root, prompt);
if (!built.ok) throw new Error(built.problem);

const r = spawnSync(codex, built.argv, { cwd: root, encoding: 'utf8', input: '', maxBuffer: 16 * 1024 * 1024, timeout: 600000 });
writeFileSync(outFile, r.stdout);
const run = cx.readCodexEvents(r.stdout, { root, instruction: prompt });
const verdict = rr.parseReviewerVerdict(run.lastMessage ?? '', nonce);
console.log(JSON.stringify({
  exit: r.status, root, promptStartsWith: prompt.slice(0, 90),
  reads: run.reads, beyondReading: run.beyondReading, turnCompleted: run.turnCompleted ?? null, failure: run.failure ?? null,
  verdict,
}, null, 2));
