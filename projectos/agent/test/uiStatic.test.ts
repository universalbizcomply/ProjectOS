/**
 * Invariant 2, read as a static check: the page's modules import none of the mutating store functions, use no
 * filesystem write API and no process spawner of their own (every read goes through the narrowed System), and
 * register no handler for any method but GET and HEAD.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src');

const UI_FILES = [
  ...readdirSync(join(src, 'ui')).filter((f) => f.endsWith('.ts')).map((f) => join(src, 'ui', f)),
  join(src, 'commands', 'ui.ts'),
];

const MUTATING_STORE = ['decideStoredCard', 'submitCard', 'raiseCard', 'expireDueCards', 'voidStoredCard', 'executionCheck', 'recordStoredExecution'];
const WRITE_API = [
  'writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'mkdir', 'mkdirSync', 'rm', 'rmSync', 'rmdir', 'unlink', 'unlinkSync',
  'rename', 'renameSync', 'copyFile', 'copyFileSync', 'truncate', 'createWriteStream', 'openSync', 'writeSync', 'symlink', 'symlinkSync', 'chmod', 'chmodSync',
];
const SYSTEM_WRITERS = ['writeText', 'createExclusive', 'renameFile', 'removeFile', 'appendText', 'syncFile'];
const SPAWNERS = ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'execSync', 'fork('];
const BARE_EXEC = /(^|[^.\w])exec\(/;

const text = (f: string): string => readFileSync(f, 'utf8');
const code = (f: string): string => text(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

describe('invariant 2: the page cannot reach a mutating store function or a write API', () => {
  it('there are UI modules to check', () => {
    expect(UI_FILES.length).toBeGreaterThanOrEqual(5);
  });

  it.each(UI_FILES.map((f) => [f.slice(src.length + 1)] as const))('%s imports no mutating store function', (name) => {
    const f = join(src, name);
    const imports = [...code(f).matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'([^']+)'/g)];
    const names = imports.flatMap((m) => (m[1] ?? '').split(',').map((s) => s.trim().split(/\s+as\s+/)[0] ?? ''));
    for (const forbidden of MUTATING_STORE) expect(names, `${name} imports ${forbidden}`).not.toContain(forbidden);
    expect(code(f)).not.toMatch(new RegExp(`\\b(${MUTATING_STORE.join('|')})\\b`));
  });

  it.each(UI_FILES.map((f) => [f.slice(src.length + 1)] as const))('%s uses no filesystem write API, no System writer and no process spawner', (name) => {
    const body = code(join(src, name));
    expect(body).not.toMatch(/from\s+'(node:)?fs(\/promises)?'/);
    expect(body).not.toMatch(/from\s+'(node:)?child_process'/);
    for (const api of WRITE_API) expect(body, `${name} uses ${api}`).not.toMatch(new RegExp(`\\b${api}\\b`));
    for (const w of SYSTEM_WRITERS) expect(body, `${name} calls sys.${w}`).not.toMatch(new RegExp(`\\.${w}\\(`));
    for (const s of SPAWNERS) expect(body, `${name} spawns with ${s}`).not.toContain(s);
    expect(body, `${name} spawns with a bare exec(`).not.toMatch(BARE_EXEC);
  });

  it('the server registers no handler for a method other than GET or HEAD', () => {
    const body = code(join(src, 'ui', 'server.ts'));
    expect(body).not.toMatch(/['"](POST|PUT|PATCH|DELETE)['"]\s*[:=]/);
    expect(body).toMatch(/!== 'GET' && .*!== 'HEAD'/);
  });

  it('the rest of the agent is unchanged in its mutating seam: only the inbox command imports decideStoredCard', () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.ts') ? [join(d, e.name)] : []));
    const users = walk(src)
      .filter((f) => /\bdecideStoredCard\b/.test(readFileSync(f, 'utf8')))
      .map((f) => f.slice(src.length + 1).split(/[\\/]/).join('/'))
      .sort();
    expect(users).toEqual(['commands/inbox.ts', 'inboxStore.ts']);
  });
});
