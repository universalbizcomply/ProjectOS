// usage: node refusal-census.mjs <newDist> <out.json> <stream.jsonl> ...
// Every FAILED command in the given Codex event streams whose output matches SANDBOX_REFUSAL (after the
// git-warning strip), split into those that carry a strong denial phrase and those with only weak words,
// and whether this branch's onlyMissingFileReads excuses it. Paths are not recorded, only matched lines.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join, basename } from 'node:path';
const [dist, out, ...streams] = process.argv.slice(2);
const n = await import(pathToFileURL(join(dist, 'loop/adapters/codexCli.js')).href);
const WEAK = /sandbox|blocked by policy|permission denied|access is denied|access to the path .* is denied|\bis denied\b|unauthorizedaccess|operation not permitted|read-only file system|\bEACCES\b|\bEPERM\b|approv/i;
const STRONG = /blocked by policy|permission denied|access is denied|access to the path .* is denied|unauthorizedaccess|operation not permitted|read-only file system|\bEACCES\b|\bEPERM\b/i;
const GIT = /^warning: unable to access '[^'\r\n]*[\\/]\.config[\\/]git[\\/](?:ignore|attributes)': Permission denied\r?$/gm;
const totals = { streams: streams.length, commands: 0, failed: 0, refusalMatches: 0, strong: 0, weakOnly: 0, excused: 0 };
const rows = [];
for (const f of streams) {
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    let ev; try { ev = JSON.parse(line); } catch { continue; }
    const it = ev.item;
    if (ev.type !== 'item.completed' || !it || it.type !== 'command_execution') continue;
    totals.commands++;
    if (it.status !== 'failed') continue;
    totals.failed++;
    const output = (it.aggregated_output ?? '').replace(GIT, '');
    if (!WEAK.test(output)) continue;
    totals.refusalMatches++;
    const strong = STRONG.test(output);
    const excused = n.onlyMissingFileReads(it.command, output);
    if (strong) totals.strong++; else totals.weakOnly++;
    if (excused) totals.excused++;
    const matched = output.split(/\r?\n/).filter((l) => WEAK.test(l)).map((l) => (STRONG.test(l) ? '[strong phrase]' : l.trim().slice(0, 100)));
    rows.push({ stream: basename(f), strong, excused, matchedLines: matched.slice(0, 4) });
  }
}
writeFileSync(out, JSON.stringify({ totals, rows }, null, 2) + '\n');
console.log(JSON.stringify(totals));
