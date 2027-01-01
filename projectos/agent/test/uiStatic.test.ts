/**
 * Invariant 2, read as a static check over the TypeScript syntax tree (not over text, so a comment or a string that
 * mentions a name cannot hide or fake a call). It checks:
 *   - the UI's own files import no mutating store function, call no System writer, spawn no process, and use no
 *     filesystem write API; only narrow.ts may call `.exec(`, because it is the one place that narrows the real one;
 *   - the module closure reached from the page's entry points contains no unexpected process spawner, and the UI
 *     identity path never reaches the un-narrowed checkout identity;
 *   - the server names no method other than GET, HEAD and POST;
 *   - PK-1: the phone key code (src/phoneKey) names no inbox store function at all, one file in it writes, and `ui serve`
 *     cannot reach that file or the enrol command.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src');
const rel = (f: string): string => f.slice(src.length + 1).split('\\').join('/');

const UI_FILES = [
  ...readdirSync(join(src, 'ui')).filter((f) => f.endsWith('.ts')).map((f) => join(src, 'ui', f)),
  join(src, 'commands', 'ui.ts'),
];

const MUTATING_STORE = ['decideStoredCard', 'submitCard', 'raiseCard', 'expireDueCards', 'voidStoredCard', 'recordStoredExecution'];
const WRITE_API = [
  'writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'mkdir', 'mkdirSync', 'rm', 'rmSync', 'rmdir', 'unlink', 'unlinkSync',
  'rename', 'renameSync', 'copyFile', 'copyFileSync', 'truncate', 'createWriteStream', 'openSync', 'writeSync', 'symlink', 'symlinkSync', 'chmod', 'chmodSync',
  'link', 'linkSync',
];
const SYSTEM_WRITERS = ['writeText', 'createExclusive', 'createExclusiveChecked', 'renameFile', 'removeFile', 'appendText', 'syncFile'];
const SPAWNERS = ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'execSync', 'fork', 'exec'];
const SPAWN_CALLS = ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'execSync', 'fork'];
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'TRACE', 'CONNECT'];

const parsed = new Map<string, ts.SourceFile>();
function parse(file: string): ts.SourceFile {
  let sf = parsed.get(file);
  if (sf === undefined) {
    sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    parsed.set(file, sf);
  }
  return sf;
}

function every(sf: ts.SourceFile, visit: (n: ts.Node) => void): void {
  const go = (n: ts.Node): void => {
    visit(n);
    ts.forEachChild(n, go);
  };
  go(sf);
}

interface Facts {
  readonly imports: readonly { readonly from: string; readonly names: readonly string[] }[];
  /** Every identifier name, including property names: `fs.writeFileSync` contributes `writeFileSync`. */
  readonly identifiers: readonly string[];
  /** Names called as `.name(...)`, and bare `name(...)`. */
  readonly calls: readonly string[];
  readonly strings: readonly string[];
}

function factsOf(file: string): Facts {
  const sf = parse(file);
  const imports: { from: string; names: string[] }[] = [];
  const identifiers: string[] = [];
  const calls: string[] = [];
  const strings: string[] = [];
  every(sf, (n) => {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
      const names: string[] = [];
      const clause = n.importClause;
      if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const el of clause.namedBindings.elements) names.push((el.propertyName ?? el.name).text);
      }
      imports.push({ from: n.moduleSpecifier.text, names });
    }
    if (ts.isIdentifier(n)) identifiers.push(n.text);
    if (ts.isCallExpression(n)) {
      const callee = n.expression;
      if (ts.isPropertyAccessExpression(callee)) calls.push(callee.name.text);
      else if (ts.isIdentifier(callee)) calls.push(callee.text);
    }
    if (ts.isStringLiteralLike(n)) strings.push(n.text);
  });
  return { imports, identifiers, calls, strings };
}

/** The relative import target as a file, or null for a package or built-in. */
function resolveImport(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(from), spec.replace(/\.js$/, ''));
  for (const candidate of [`${base}.ts`, join(base, 'index.ts')]) if (existsSync(candidate)) return candidate;
  return null;
}

/** Every source file the page can reach through relative imports, from its entry points. */
function closureFrom(entries: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...entries];
  while (queue.length > 0) {
    const f = queue.shift() as string;
    if (seen.has(f)) continue;
    seen.add(f);
    for (const imp of factsOf(f).imports) {
      const next = resolveImport(f, imp.from);
      if (next !== null) queue.push(next);
    }
  }
  return seen;
}

describe('invariant 2: the page cannot reach a mutating store function or a write API', () => {
  it('there are UI modules to check', () => {
    expect(UI_FILES.length).toBeGreaterThanOrEqual(5);
  });

  it.each(UI_FILES.map((f) => [rel(f)] as const))('%s imports no mutating store function and calls none', (name) => {
    const f = join(src, name);
    const facts = factsOf(f);
    for (const imp of facts.imports) for (const n of imp.names) expect(MUTATING_STORE, `${name} imports ${n}`).not.toContain(n);
    for (const forbidden of MUTATING_STORE) expect(facts.identifiers, `${name} names ${forbidden}`).not.toContain(forbidden);
  });

  it.each(UI_FILES.map((f) => [rel(f)] as const))('%s uses no filesystem write API, no System writer, and no process spawner', (name) => {
    const facts = factsOf(join(src, name));
    const fsImports = facts.imports.filter((i) => /^(node:)?(fs|fs\/promises|child_process)$/.test(i.from));
    expect(fsImports, `${name} imports fs or child_process`).toEqual([]);
    for (const api of WRITE_API) expect(facts.identifiers, `${name} names ${api}`).not.toContain(api);
    // narrow.ts holds the one note write primitive (UI-2a M1); its writers are checked by their own test below.
    if (name !== 'ui/narrow.ts') for (const w of SYSTEM_WRITERS) expect(facts.calls, `${name} calls .${w}(`).not.toContain(w);
    // narrow.ts is the one place the real exec is narrowed; every other UI file has no spawner of any kind.
    if (name !== 'ui/narrow.ts') for (const s of SPAWNERS) expect(facts.calls, `${name} calls ${s}(`).not.toContain(s);
  });

  it('narrow.ts is the only UI file that calls exec, and it calls it only through the narrowed wrapper', () => {
    const narrow = factsOf(join(src, 'ui', 'narrow.ts'));
    expect(narrow.calls).toContain('exec');
    const others = UI_FILES.filter((f) => !f.endsWith(join('ui', 'narrow.ts'))).filter((f) => factsOf(f).calls.includes('exec'));
    expect(others.map(rel)).toEqual([]);
  });

  it('the module closure the page reaches calls no process spawner outside the system adapter', () => {
    const reach = [...closureFrom(UI_FILES)];
    // Reached through imports, not called by the page: the static closure cannot see which functions run, so the
    // runtime canaries in uiGitSafety.test.ts prove the page starts no process. A NEW spawn caller shows up here.
    const callers = reach.filter((f) => SPAWN_CALLS.some((s) => factsOf(f).calls.includes(s))).map(rel).sort();
    expect(callers).toEqual(['loop/transports/brokeredHttpPort.ts', 'system.ts']);
    // The files that import child_process are pinned, so a new one shows up here rather than passing unnoticed.
    const importers = reach.filter((f) => factsOf(f).imports.some((i) => /^(node:)?child_process$/.test(i.from))).map(rel).sort();
    expect(importers).toEqual(['loop/transports/brokeredHttpPort.ts', 'system.ts']);
  });

  it('the identity path does not import the un-narrowed checkout identity', () => {
    for (const name of ['ui/identity.ts', 'ui/snapshot.ts', 'commands/ui.ts']) {
      const facts = factsOf(join(src, name));
      for (const imp of facts.imports) expect(imp.names, `${name} imports from ${imp.from}`).not.toContain('checkoutIdentityOf');
    }
  });

  it('the server names no method other than GET, HEAD and POST (POST only on the two note paths, UI-2a N3, and the phone key paths, PK-1)', () => {
    const literals = factsOf(join(src, 'ui', 'server.ts')).strings.filter((s) => METHODS.includes(s));
    expect([...new Set(literals)].sort()).toEqual(['GET', 'HEAD', 'POST']);
  });

  it('no UI file but narrow.ts names a System writer; in narrow.ts only the note write primitive calls one (UI-2a M1, M4)', () => {
    const writers = UI_FILES.filter((f) => factsOf(f).calls.some((c) => SYSTEM_WRITERS.includes(c)));
    expect(writers.map(rel)).toEqual(['ui/narrow.ts']);
    const narrow = readFileSync(join(src, 'ui', 'narrow.ts'), 'utf8');
    const start = narrow.indexOf('export function createNoteFileWithin(');
    expect(start).toBeGreaterThan(0);
    const end = narrow.indexOf('\n}\n', start) + 3;
    const outside = narrow.slice(0, start) + narrow.slice(end);
    expect(/\.(writeText|createExclusive|createExclusiveChecked|renameFile|removeFile|appendText|syncFile)\(/.test(outside), 'a writer is called outside the note write primitive').toBe(false);
    const inside = narrow.slice(start, end);
    expect(inside).toContain('sys.createExclusiveChecked(file, content)');
    expect(inside).toContain('sys.removeFile(file)');
  });

  it('only the note store calls the note write primitive, and nothing else in the agent does', () => {
    const all = readdirSync(src, { recursive: true }).map(String).filter((f) => f.endsWith('.ts')).map((f) => join(src, f));
    const callers = all.filter((f) => {
      const text = readFileSync(f, 'utf8');
      return /\bcreateNoteFileWithin\(/.test(text) && !text.includes('export function createNoteFileWithin(');
    });
    expect(callers.map(rel)).toEqual(['notes/noteStore.ts']);
  });

  it('the rest of the agent is unchanged in its mutating seam: only the inbox command and its store use decideStoredCard', () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.ts') ? [join(d, e.name)] : []));
    const users = walk(src)
      .filter((f) => factsOf(f).identifiers.includes('decideStoredCard'))
      .map(rel)
      .sort();
    expect(users).toEqual(['commands/inbox.ts', 'inboxStore.ts']);
  });
});

const PHONE_FILES = readdirSync(join(src, 'phoneKey')).filter((f) => f.endsWith('.ts')).map((f) => join(src, 'phoneKey', f));
/** Every function the inbox store exports that changes or reads the inbox, and the modules that hold them. */
const INBOX_MODULES = ['inboxStore.ts', 'commands/inbox.ts'];

describe('PK-1: the phone key code cannot reach the inbox, and only the enrol command can write the record', () => {
  it('there are phone key modules to check', () => {
    expect(PHONE_FILES.map(rel).sort()).toEqual(['phoneKey/challenges.ts', 'phoneKey/enrolCommand.ts', 'phoneKey/fingerprint.ts', 'phoneKey/pages.ts', 'phoneKey/record.ts', 'phoneKey/recordWrite.ts', 'phoneKey/routes.ts', 'phoneKey/verify.ts']);
  });

  it.each(PHONE_FILES.map((f) => [rel(f)] as const))('%s imports nothing from the inbox store or the inbox command, and names no mutating store function', (name) => {
    const f = join(src, name);
    const facts = factsOf(f);
    for (const imp of facts.imports) {
      const target = resolveImport(f, imp.from);
      if (target !== null) expect(INBOX_MODULES, `${name} imports ${imp.from}`).not.toContain(rel(target));
      expect(imp.from, `${name} imports the core inbox`).not.toMatch(/inbox/i);
    }
    for (const forbidden of MUTATING_STORE) expect(facts.identifiers, `${name} names ${forbidden}`).not.toContain(forbidden);
    for (const word of facts.identifiers) expect(word, `${name} names ${word}`).not.toMatch(/inbox|StoredCard|Card$/i);
    for (const w of SYSTEM_WRITERS) expect(facts.calls, `${name} calls .${w}(`).not.toContain(w);
    for (const s of SPAWNERS) expect(facts.calls, `${name} calls ${s}(`).not.toContain(s);
  });

  it('the pure parts (verifier, challenges, fingerprint, pages, routes) import no file system and no child process', () => {
    for (const name of ['phoneKey/verify.ts', 'phoneKey/challenges.ts', 'phoneKey/fingerprint.ts', 'phoneKey/pages.ts', 'phoneKey/routes.ts']) {
      const facts = factsOf(join(src, name));
      expect(facts.imports.filter((i) => /^(node:)?(fs|fs\/promises|child_process|net|http|https|dgram|tls)$/.test(i.from)), name).toEqual([]);
      for (const api of WRITE_API) expect(facts.identifiers, `${name} names ${api}`).not.toContain(api);
    }
  });

  it('one phone key file names a write API, it names only the create-only publication, and only the enrol command imports it', () => {
    const writers = PHONE_FILES.filter((f) => factsOf(f).identifiers.some((i) => WRITE_API.includes(i))).map(rel);
    expect(writers).toEqual(['phoneKey/recordWrite.ts']);
    const write = factsOf(join(src, 'phoneKey', 'recordWrite.ts'));
    // PR131-04: a create-only temporary file, a second name for it (which never replaces), and the removal of the temporary
    // name. The text is written through the temporary file's own handle (PR131-11: no write by name). No rename, no copy,
    // no truncate, no append.
    expect([...new Set(write.identifiers.filter((i) => WRITE_API.includes(i)))].sort()).toEqual(['linkSync', 'openSync', 'unlinkSync', 'writeFileSync']);
    expect(write.strings).toContain('wx');
    // Every open and every write-by-path in the writer is create-only: no other open flag is named.
    expect(write.strings.filter((s) => /^(w|a|r\+|wx\+|ax|as|rs)\+?$/.test(s) && s !== 'wx')).toEqual([]);
    const all = readdirSync(src, { recursive: true }).map(String).filter((f) => f.endsWith('.ts')).map((f) => join(src, f));
    const importers = all.filter((f) => factsOf(f).imports.some((i) => resolveImport(f, i.from) === join(src, 'phoneKey', 'recordWrite.ts'))).map(rel);
    expect(importers).toEqual(['phoneKey/enrolCommand.ts']);
    const enrolImporters = all.filter((f) => factsOf(f).imports.some((i) => resolveImport(f, i.from) === join(src, 'phoneKey', 'enrolCommand.ts'))).map(rel);
    expect(enrolImporters).toEqual([]);
  });

  it('ui serve cannot reach the record writer or the enrol command, and reaches the enrol routes only as code it never serves', () => {
    const reach = [...closureFrom(UI_FILES)].map(rel);
    expect(reach).not.toContain('phoneKey/recordWrite.ts');
    expect(reach).not.toContain('phoneKey/enrolCommand.ts');
    // What ui serve does reach of the phone key code: the check routes and what they are built from.
    expect(reach.filter((f) => f.startsWith('phoneKey/')).sort()).toEqual(['phoneKey/challenges.ts', 'phoneKey/fingerprint.ts', 'phoneKey/pages.ts', 'phoneKey/record.ts', 'phoneKey/routes.ts', 'phoneKey/verify.ts']);
    // The command names the check routes only: it never names the enrol routes.
    const command = factsOf(join(src, 'commands', 'ui.ts'));
    expect(command.identifiers).toContain('createPhoneCheck');
    expect(command.identifiers).not.toContain('createPhoneEnrol');
    for (const f of UI_FILES) expect(factsOf(f).identifiers, rel(f)).not.toContain('createPhoneEnrol');
  });

  it('the enrol command does not reach the inbox store', () => {
    const reach = [...closureFrom([join(src, 'phoneKey', 'enrolCommand.ts')])].map(rel);
    for (const m of INBOX_MODULES) expect(reach).not.toContain(m);
  });

  it('the scripts are built from fixed text only: pages.ts imports nothing and reads no request, file or environment', () => {
    const pages = factsOf(join(src, 'phoneKey', 'pages.ts'));
    expect(pages.imports).toEqual([]);
    for (const word of ['process', 'req', 'request', 'readFileSync', 'record', 'env']) expect(pages.identifiers, word).not.toContain(word);
  });
});
