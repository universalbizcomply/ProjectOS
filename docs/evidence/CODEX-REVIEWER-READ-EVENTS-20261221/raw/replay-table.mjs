// usage: node replay-table.mjs <oldDist> <newDist> <out.json> <root>=<jsonl>[,<jsonl>...] ...
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join, basename } from 'node:path';
const [oldDist, newDist, out, ...groups] = process.argv.slice(2);
const load = async (d) => import(pathToFileURL(join(d, 'loop/adapters/codexCli.js')).href);
const [o, n] = [await load(oldDist), await load(newDist)];
const rows = [];
for (const g of groups) {
  const [root, list] = g.split('=');
  for (const f of list.split(',')) {
    const text = readFileSync(f, 'utf8');
    const a = o.readCodexEvents(text, { root, instruction: '' });
    const b = n.readCodexEvents(text, { root, instruction: '' });
    rows.push({ stream: basename(f), readsBefore: a.reads, readsAfter: b.reads, before: a.beyondReading, after: b.beyondReading });
  }
}
writeFileSync(out, JSON.stringify(rows, null, 2) + '\n');
for (const r of rows) console.log(r.stream.padEnd(24), 'reads', r.readsBefore, '->', r.readsAfter, ' beyond', String(r.before.length).padStart(2), '->', r.after.length, JSON.stringify(r.after));
