/**
 * System adapter: the ONLY impure edge of the CLI.
 *
 * Every command takes a System so it can be unit-tested with an in-memory fake. The
 * nodeSystem implementation is the real one used by the bin entrypoint. Because all the
 * command logic depends on this interface (never on node builtins directly), the commands
 * stay pure and deterministic.
 */
import { appendFileSync, closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, opendirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, type Dir } from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { freemem, totalmem } from 'node:os';

export interface ExecResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  /**
   * Why there is no real exit status, when there is none.
   *
   * `code` alone cannot say this. A child killed for running past its bound and a child that never
   * existed both report `status: null`, and both were being reported as `code: 1` — the same answer a
   * program that ran and failed gives. So "the worker exited 1" was printed for a worker that was
   * killed, and for a worker whose executable was not there. A run's exit state has to be KNOWN
   * before anything downstream can be trusted to be about that run, so the two are named here rather
   * than inferred later from a number that cannot carry the distinction.
   *
   * `output-overflow` is the case that had to be separated out after review, and it matters: a child
   * that RAN, worked, and printed more than the runtime would hold is killed with `ENOBUFS`, which
   * has a null status like the other two. Folded in with them it was reported as an executable that
   * could not be started — a statement that is not merely vague but false, about the one thing this
   * field exists to make true.
   *
   * Absent means the child ran and `code` is its own exit status.
   */
  readonly failure?: 'timeout' | 'not-started' | 'output-overflow';
}

export interface ExecOptions {
  /**
   * Drop environment variables whose NAME looks like a credential before spawning.
   *
   * `spawnSync` inherits the whole parent environment, so an `ANTHROPIC_API_KEY` a developer set for
   * unrelated tooling would be handed to every worker and every validator the loop runs — including
   * validator scripts that live in the governed checkout. The project forbids `use-anthropic-api`
   * and requires redaction; inheriting a key silently is how that forbidding becomes decorative.
   */
  readonly scrubCredentials?: boolean;
  /**
   * The working directory to spawn in. MUST come from an already-verified governed execution
   * context — never `process.cwd()`, never a worker-writable record.
   *
   * Without it, `spawnSync` inherits ProjectOS's ambient cwd, so the loop would TELL a worker which
   * repository is governed while mechanically placing it wherever ProjectOS happened to be started.
   * The same gap makes a configured check's relative argument (`--prefix projectos/core`) resolve
   * against the ambient directory rather than the governed root.
   */
  readonly cwd?: string;
  /**
   * Give the child a FIXED operating-system `PATH` when it has none.
   *
   * Off by default and set only by the worker adapter. ProjectOS resolves nothing through it: every
   * executable this runtime launches is still absolute. It exists because the governed worker will
   * not start without a `PATH` at all — see `fixedSystemPath`.
   */
  readonly ensureSystemPath?: boolean;
  /**
   * Kill this child if it has not finished within this many milliseconds.
   *
   * OFF BY DEFAULT AND SET ONLY WHERE A BOUND WAS DECIDED. `spawnSync` waits forever by default, so
   * before this existed a single worker attempt could hold a governed run open indefinitely with no
   * way to end it from inside the runtime. It is expressed as an option rather than a global because
   * "how long may this take" is a property of the thing being run, not of the process runner: a
   * governed worker gets one, `git rev-parse` does not need one, and a project's own test suite is a
   * separate decision that belongs to whoever configured it.
   *
   * WHAT IT DOES AND DOES NOT REACH. `spawnSync` terminates the process it started. Any process that
   * child went on to start is that child's, not ours — we never learned its identity, and killing by
   * a pid we did not create is how an unrelated process gets terminated. So the bound is honest
   * about its scope: the spawned process is ended and proven ended; its own descendants are outside
   * what this runtime can claim to own.
   */
  readonly timeoutMs?: number;
  /**
   * How much output this child may produce before it is treated as faulty.
   *
   * OFF BY DEFAULT, so every existing caller keeps Node's own limit and its existing behaviour. Set
   * where a child legitimately produces a long document: the governed worker is asked for structured
   * output, and a long session's result can be large. Without a raised allowance a perfectly good run
   * is killed at Node's default of about a megabyte — and the result is not a slow run or a partial
   * one, it is a completed run reported as a failure.
   *
   * It is still a BOUND, not an absence of one: unbounded accumulation of a faulty child's output is
   * how a runtime runs out of memory.
   */
  readonly maxOutputBytes?: number;
  /**
   * Run THIS `git` call under the fixed isolation the bounded local candidate commit requires.
   *
   * PROJECTOS-HOST-REVIEW-PATH1B, UNIT L. The oracle environment above still reads system, user and
   * repository configuration, so a `core.fsmonitor`, a `gpg.program` or a `filter.*.clean` named in any
   * of them would run as a program inside a ProjectOS WRITE. With this set, system and user
   * configuration are replaced by the null device, system attributes are off, replacement objects,
   * grafts and lazy fetches are disabled, the author and committer are a fixed ProjectOS identity, and
   * `indexFile` - when given - names a scratch index so the governed checkout's own staged work can
   * neither enter a candidate nor be disturbed by building one. Repository-local keys cannot be
   * switched off from the environment; the caller overrides those at command scope.
   *
   * CLOSED: there is no way to name any other variable. Ignored for anything that is not `git`.
   */
  readonly isolatedGit?: { readonly indexFile?: string };
}

/** The null device: a configuration or graft "file" that exists, is readable and is always empty. */
const NULL_DEVICE = process.platform === 'win32' ? 'NUL' : '/dev/null';

/**
 * The fixed identity a bounded local candidate commit is recorded under.
 *
 * Not the owner's and not the implementer's: the commit is ProjectOS recording, before review, exactly
 * the bytes it is about to ask the independent reviewer about. A fixed identity also means no
 * configuration file is consulted to learn one.
 */
export const LOCAL_CANDIDATE_GIT_IDENTITY = Object.freeze({
  name: 'ProjectOS local candidate',
  email: 'local-candidate@projectos.invalid',
});

/**
 * The governed checkout's hook directory, closed for every git call this runtime makes: hooks resolve
 * beneath the null device, where none can exist. Applied at command scope, so no configuration file of
 * the repository, the user or the machine can re-open it.
 */
const HOOKS_OFF_ENV: NodeJS.ProcessEnv = Object.freeze({
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'core.hooksPath',
  GIT_CONFIG_VALUE_0: NULL_DEVICE,
});

/** The whole isolation `ExecOptions.isolatedGit` adds, and nothing else. */
function isolatedGitEnv(isolation: { readonly indexFile?: string }): NodeJS.ProcessEnv {
  return {
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_SYSTEM: NULL_DEVICE,
    GIT_CONFIG_GLOBAL: NULL_DEVICE,
    GIT_ATTR_NOSYSTEM: '1',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_GRAFT_FILE: NULL_DEVICE,
    GIT_NO_LAZY_FETCH: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_EDITOR: 'true',
    GIT_SEQUENCE_EDITOR: 'true',
    GIT_PAGER: 'cat',
    LC_ALL: 'C',
    GIT_AUTHOR_NAME: LOCAL_CANDIDATE_GIT_IDENTITY.name,
    GIT_AUTHOR_EMAIL: LOCAL_CANDIDATE_GIT_IDENTITY.email,
    GIT_COMMITTER_NAME: LOCAL_CANDIDATE_GIT_IDENTITY.name,
    GIT_COMMITTER_EMAIL: LOCAL_CANDIDATE_GIT_IDENTITY.email,
    ...(isolation.indexFile === undefined ? {} : { GIT_INDEX_FILE: isolation.indexFile }),
  };
}

/** What `listDirBounded` found: the names (at most the bound), a folder over the bound, or a folder that could not be listed. */
export type BoundedListing =
  | { readonly kind: 'ok'; readonly names: readonly string[] }
  | { readonly kind: 'over' }
  | { readonly kind: 'failed' };

/** How a checked exclusive create ended (see `System.createExclusiveChecked`). */
export type ExclusiveCreate = 'created' | 'exists' | 'partial' | 'failed';

/** What `statWithin` found at a path. See the member's own note. */
export interface WithinStat {
  readonly kind: 'file' | 'dir' | 'nothing' | 'no';
  /** The file's size in bytes, for `file`; 0 otherwise. */
  readonly size: number;
  /** The entry's link count, for `file` and `dir`; 0 otherwise. A file with more than one name is shared with another path. */
  readonly links: number;
}

export interface System {
  cwd(): string;
  /** Current time as an ISO-8601 string. */
  now(): string;
  /**
   * Physical memory right now, in bytes. Informational only: a check records it just before and just after it runs
   * (verification.ts), and nothing about pass or fail depends on it. Optional: an in-memory test system has none, and
   * the reading is then recorded as unavailable. Never throws on the real system.
   */
  physicalMemory?(): { readonly freeBytes: number; readonly totalBytes: number };
  /** Read a UTF-8 file, or null if it does not exist. */
  readText(path: string): string | null;
  /** Write a UTF-8 file, creating parent directories as needed. */
  writeText(path: string, content: string): void;
  /**
   * Make a written file durable: its bytes and its directory entry flushed to storage, so they survive a power loss (three-seat
   * discussion, gap B). `true` if that was done. Optional: an in-memory test system has nothing to flush. Never throws.
   */
  syncFile?(path: string): boolean;
  /**
   * Is `path` a REGULAR FILE that really lies inside `root`: not a link, not reached through a link or a junction, not a
   * directory or a device? `readText` follows links, so a caller that reads paths named by a candidate asks this first and
   * does not read where the answer is no (Card 69, structured review round 6). Optional: an in-memory test system has no
   * links, and a caller treats its absence as yes. The real system always has it. Never throws; anything unknown is no.
   */
  regularFileWithin?(root: string, path: string): boolean;
  /**
   * Is there NOTHING at `path`: no file, no directory, and no link either, whatever a link would point at? `exists` follows
   * links, so a link whose target is missing looks absent to it; this looks at the entry itself (Card 69, structured review
   * round 8). Optional, as `regularFileWithin` is, and absent means yes. Never throws; anything it cannot tell is no.
   */
  nothingAt?(path: string): boolean;
  /**
   * What is at `path`, reached from `root` ONE FOLDER AT A TIME with no link followed on the way, and the entry's own size
   * and link count (UI-1 page only; additive, and no other caller uses it). `file`: a regular file; `dir`: a real folder;
   * `nothing`: no entry, with every folder above it real; `no`: a link, a junction, a device, a folder on the way that is not
   * a real folder, or anything that could not be told. Optional: absent means the caller refuses.
   */
  statWithin?(root: string, path: string): WithinStat;
  /** The entry names in a real folder, or `null` when it cannot be listed. Unlike `listDir`, never `[]` for a failure. Optional. */
  listDirStrict?(path: string): readonly string[] | null;
  /**
   * Up to `max` entry names of a real folder, reading NO MORE than `max + 1` entries: `over` when the folder holds more
   * than `max`, `failed` when it cannot be listed. Unlike `listDirStrict`, a huge folder is never enumerated whole (UI-1
   * page only; additive, and no other caller uses it). Optional, and absent means the caller refuses.
   */
  listDirBounded?(path: string, max: number): BoundedListing;
  /**
   * May a file be WRITTEN at `path` without the write landing anywhere but there: every folder from `root` down a real
   * folder, and at the path either nothing, or a regular file that has no other name? (Card 69, structured review round 10:
   * a write through a hard link replaces the contents of every name the file has.) Optional, and absent means yes, as for
   * the two above. Never throws; anything it cannot tell is no.
   */
  plainFilePlaceWithin?(root: string, path: string): boolean;
  /**
   * Append UTF-8 text to a file, creating it and its parent directories as needed. `true` if it was written.
   * Optional: a System without it cannot keep usage records, and says so as a warning. Never throws.
   */
  appendText?(path: string, content: string): boolean;
  exists(path: string): boolean;
  /** List entry names in a directory, or [] if it does not exist. */
  listDir(path: string): readonly string[];
  /**
   * Rename a file over another, atomically where the platform allows it. `false` on failure.
   *
   * IT EXISTS SO THE DURABLE WRITES DO NOT NEED A SHELL. The ledger and the degraded-use record are
   * written to a temporary file and moved into place, and that move used to be `cmd /c move` — a bare
   * command name spawned with the GOVERNED CHECKOUT as its working directory, which on Windows is the
   * first place an unqualified name resolves. A `cmd.exe` committed into a governed repository would
   * therefore have been executed by the runtime immediately after the gatekeeper credential was used,
   * and under the packaged daemon — which is launched with no PATH at all — it would have been the
   * ONLY candidate. Never throws; the caller decides what a failed move means.
   */
  renameFile(from: string, to: string): boolean;
  /**
   * Create a file ONLY if it does not exist. `true` if this call created it.
   *
   * This is the whole locking primitive. `exists()` then `writeText()` is not one — two processes both
   * see "absent" and both proceed — whereas create-if-absent is decided by the filesystem in a single
   * operation, so exactly one caller can win. Used to serialise read-modify-write over the installation
   * ledger, where a lost update means a spent grant looks unused. Never throws.
   */
  createExclusive(path: string, content: string): boolean;
  /**
   * The same create, but it SAYS what happened, so a caller can tell "something else already holds this name" from "this call
   * made the file and then failed to write it" (UI-2a M4). `created`: this call made the file and wrote all of it. `exists`:
   * the name was taken before this call, and this call did NOT touch it. `partial`: this call made the file and the write or
   * close failed, so the file is this call's to remove. `failed`: no file was made. Optional: absent means the caller refuses.
   */
  createExclusiveChecked?(path: string, content: string): ExclusiveCreate;
  /** Delete a file. `true` if it is gone afterwards, including when it was never there. Never throws. */
  removeFile(path: string): boolean;
  /** Run a command, capturing output. Never throws; non-zero code is returned. */
  exec(cmd: string, args: readonly string[], options?: ExecOptions): ExecResult;
}

/** Environment variable names that must not be inherited by a spawned worker or check. */
export const CREDENTIAL_ENV_NAME = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)/i;

/**
 * Names that decide what code a shell loads, rather than what it is told.
 *
 * `-NoProfile` suppresses profiles and does NOT suppress module auto-loading: the credential adapter
 * calls `Add-Type` and `New-Object`, which PowerShell resolves through `PSModulePath` in order. A
 * prepended directory exporting those names redirects the credential read inside a correctly bound,
 * correctly signed shell — the executable binding does not help, because the executable is genuine.
 * Removing these makes the child fall back to its own installed module path.
 */
const EXECUTION_CONTROL_ENV_NAME = /^(PSModulePath|POWERSHELL_[A-Z_]*|PATHEXT|COMSPEC)$/i;

/** A copy of `env` with credential-shaped NAMES removed. Values are never inspected or logged. */
export function scrubbedEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) {
    if (CREDENTIAL_ENV_NAME.test(k) || EXECUTION_CONTROL_ENV_NAME.test(k)) continue;
    out[k] = v;
  }
  return out;
}

/**
 * `git`, resolved to ONE ABSOLUTE EXECUTABLE — never spawned by bare name.
 *
 * On Windows an unqualified command name resolves against the spawning process's current directory
 * before PATH. The CLI is cwd-rooted by design, so that directory is the governed checkout: content
 * that is untrusted until the owner reviews it. The closure gate derives head, branch, cleanliness,
 * reconciliation and ancestry by running git, so a `git.exe` planted in a repository could decide
 * whether its own phase may close — without needing to run a single line of malicious code, simply
 * by answering "clean".
 *
 * `PROJECTOS_GIT_EXE` is honoured first: the daemon is launched with no PATH at all and the host
 * binds it there (see control-center/sidecar/gitBoundSystem.mjs). Otherwise the first ABSOLUTE PATH
 * entry holding a git executable wins. There is deliberately no fallback to bare-name resolution —
 * when nothing binds, git calls fail and every fact derived from them fails closed, which refuses.
 *
 * Bound in PROJECTOS-V3-RELIABILITY-HARDENING1A after a security review found the bare-name call.
 */
const GIT_BASENAME = process.platform === 'win32' ? /^git\.exe$/i : /^git$/;
const GIT_FILENAME = process.platform === 'win32' ? 'git.exe' : 'git';

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

export function resolveBoundGit(env: NodeJS.ProcessEnv = process.env): string | null {
  const governedRoot = processRoot;
  const bound = env['PROJECTOS_GIT_EXE'];
  // THE SAME EXCLUSION THE PATH SCAN APPLIES. Naming the binary directly used to skip it, so
  // `PROJECTOS_GIT_EXE=<governed>\tools\git.exe` was accepted — and git answers whether the
  // installation's own records are committed.
  if (
    typeof bound === 'string' &&
    bound.length > 0 &&
    isAbsolute(bound) &&
    !isUnc(bound) &&
    GIT_BASENAME.test(basename(bound)) &&
    isFile(bound) &&
    !(governedRoot !== null && isInside(governedRoot, bound))
  ) {
    return bound;
  }
  // NOT FROM INSIDE THE GOVERNED CHECKOUT. `worker/bound-git.cjs` has always skipped PATH entries
  // under the governed root, for the reason it states: a repository that can add itself to PATH is not
  // a repository that gets to choose the binary deciding whether its own phase may close. That guard
  // never reached here — and every `npm run` puts `<root>\node_modules\.bin` at the front of PATH,
  // which is writable, ignored, and exactly where a planted `git.exe` would sit. Git answers the
  // closure gate AND the credential adapter's integrity check, so forging it forges both.
  const governed = processRoot;
  for (const dir of String(env['PATH'] ?? '').split(delimiter)) {
    if (dir.length === 0 || !isAbsolute(dir) || isUnc(dir)) continue;
    if (governed !== null && isInside(governed, dir)) continue;
    const candidate = join(dir, GIT_FILENAME);
    if (isFile(candidate)) return candidate;
  }
  return null;
}

/** Is `child` the same as, or beneath, `parent`? Compared case-insensitively, as Windows resolves. */
function isInside(parent: string, child: string): boolean {
  const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const a = norm(parent);
  const b = norm(child);
  return b === a || b.startsWith(a + '/');
}

/** A UNC path names a host, and a host is not something this machine's trust extends to. */
function isUnc(p: string): boolean {
  return p.startsWith(String.fromCharCode(92, 92)) || p.startsWith('//');
}

/**
 * PowerShell, resolved to ONE ABSOLUTE EXECUTABLE — never spawned by bare name, and never from PATH.
 *
 * THE SAME DEFECT `resolveBoundGit` EXISTS TO CLOSE, on the one call that handles a secret. The
 * credential adapter was invoked as `powershell` with the governed checkout as the working directory,
 * and on Windows an unqualified name resolves against that directory before PATH — so a
 * `powershell.exe` committed into a governed repository would have become the credential process at
 * the exact moment the owner's gate had just opened, receiving the vault reference as an argument.
 *
 * PATH IS NOT SEARCHED, unlike git. Git is a general tool an operator may reasonably install
 * anywhere; the Windows shell is at a known location under `%SystemRoot%`, and accepting the first
 * PATH hit would leave the shadowing half of the attack open. `PROJECTOS_POWERSHELL_EXE` is honoured
 * first so a packaged host can bind it explicitly, and it must be an absolute path to a real file
 * with the expected name. Nothing else resolves, and an unresolved shell fails closed.
 */
const POWERSHELL_BASENAME = /^powershell\.exe$/i;

export function resolveBoundPowerShell(env: NodeJS.ProcessEnv = process.env): string | null {
  const bound = env['PROJECTOS_POWERSHELL_EXE'];
  if (
    typeof bound === 'string' &&
    bound.length > 0 &&
    isAbsolute(bound) &&
    !isUnc(bound) &&
    POWERSHELL_BASENAME.test(basename(bound)) &&
    isFile(bound) &&
    !(processRoot !== null && isInside(processRoot, bound))
  ) {
    return bound;
  }
  const systemRoot = env['SystemRoot'] ?? env['SYSTEMROOT'];
  if (
    typeof systemRoot !== 'string' ||
    systemRoot.length === 0 ||
    !isAbsolute(systemRoot) ||
    isUnc(systemRoot)
  ) {
    // A UNC `SystemRoot` names another host, and the process that handles the secret is not fetched
    // from one.
    return null;
  }
  const canonical = join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return isFile(canonical) ? canonical : null;
}

/**
 * The process root, supplied by the entrypoint that composes the program.
 *
 * `nodeSystem.cwd()` used to return `process.cwd()` directly. For the CLI that is correct — it is
 * cwd-rooted by design — but the SAME `nodeSystem` is imported by the packaged daemon, which has no
 * meaningful working directory: it is started by the host, and whatever directory it lands in is an
 * accident of the launcher, not a statement about which project is governed. Shipping an ambient
 * `process.cwd()` inside the packaged artefact meant the packaged daemon carried a latent way to
 * derive a governed location from that accident.
 *
 * So the root is now given rather than discovered. The CLI passes its own cwd (legitimate input);
 * the daemon passes nothing and any caller that reaches for `cwd()` there is refused rather than
 * silently answered.
 */
let processRoot: string | null = null;

/** Supply the process root. Called by the entrypoint, once, before anything governed runs. */
export function setProcessRoot(root: string): void {
  processRoot = root;
}

/** TEST-ONLY. Clear the root so a test can prove the refusal path. */
export function resetProcessRootForTest(): void {
  processRoot = null;
}

/** The real Node-backed System used at runtime. */
/**
 * The only environment a `git` child gets.
 *
 * An allowlist, not a denylist: git reads a long and growing list of `GIT_*` variables, and a
 * denylist is a promise to have thought of all of them. What remains is what a local git needs to
 * find Windows itself and a temporary directory — no `PATH` (the executable is absolute), and nothing
 * that names a repository, a config file or an object store.
 */
/**
 * A FIXED operating-system search path, composed from `SystemRoot` — never the ambient `PATH`.
 *
 * WHY IT IS NEEDED. The governed worker is the Claude Code CLI and it does not start without a
 * `PATH`. Measured on the installed application, not assumed: it reported "unable to find
 * CLAUDE_CODE_GIT_BASH_PATH" for a `bash.exe` that demonstrably existed and executed, and the same
 * invocation succeeded the moment `PATH=%SystemRoot%\System32` was present. The message named the
 * wrong cause, so it is recorded here rather than left to be rediscovered.
 *
 * WHY IT IS BUILT HERE AND NOT IN THE HOST. The packaged daemon is launched with an environment
 * that forbids `PATH` in three separate places — the allowlist omits it, `validate()` rejects it by
 * name, and the module says why. That rule is about what PROJECTOS resolves, and it stays intact:
 * the daemon, the pinned Node runtime, `git.exe` and the worker executable are all still passed as
 * absolute paths, and the worker adapter still refuses a bare command name. Granting the search path
 * HERE gives it to one child — the worker the owner configured — instead of to the daemon and
 * everything it will ever spawn.
 *
 * WHY IT IS DERIVED AND NOT INHERITED. Passing the developer's own `PATH` would hand the worker
 * whatever search order the machine happens to have, which is the ambient authority this file
 * already refuses elsewhere. This contains the Windows directories and nothing else, and no caller
 * can contribute to it.
 */
function fixedSystemPath(env: NodeJS.ProcessEnv): string | null {
  const root = env['SystemRoot'] ?? env['windir'];
  if (typeof root !== 'string' || root.trim() === '') return null;
  const base = root.replace(/[\\/]+$/, '');
  return [`${base}\\System32`, base, `${base}\\System32\\Wbem`].join(';');
}

/** The DLL whose absence IS the crash, so a directory is judged by carrying it. */
const MSYS_RUNTIME = 'msys-2.0.dll';

/**
 * The directories the BOUND git needs in order to RUN, not merely to be found.
 *
 * WHY THE BINARY'S OWN DIRECTORY IS NOT ENOUGH. Git for Windows ships `git.exe` in `mingw64\\bin`
 * and its MSYS2 runtime in `usr\\bin` of the same installation. Reachable by itself, `git.exe` starts
 * and answers every ordinary question correctly - rev-parse, status, log - and then dies with an
 * ACCESS_VIOLATION and NO stderr at all the moment it has to spawn one of its own helpers. A push to
 * a local remote always does. The check that ran it sees a non-zero exit and a suite full of
 * failures, so the environment wears the costume of a result about the code: the very failure the
 * bound-git entry below was added to stop, one layer deeper. That fix made git FINDABLE; this makes
 * it RUNNABLE.
 *
 * WHY THIS ADDS NO TRUST. Every directory returned is derived from the executable `resolveBoundGit`
 * already returns - the one this runtime resolves absolutely and executes for every governance fact
 * it establishes, and which that binding has always refused to take from inside the governed
 * checkout. Nothing here is inherited from the ambient environment and no caller can contribute to
 * it.
 *
 * WHY THE CLIMB IS MARKER-CHECKED AND NOT MERELY EXISTENCE-CHECKED. The installation root is one or
 * two levels above the binary depending on which shipped layout is installed, and the second level
 * can be a directory shared with unrelated software (`C:\\Program Files`). A candidate therefore
 * qualifies only by carrying the MSYS runtime itself, so the climb cannot wander into a shared
 * parent and hand a check a search path the owner never installed.
 */
export function gitRuntimeDirs(git: string | null): readonly string[] {
  if (git === null) return [];
  const binDir = dirname(git);
  // FAIL CLOSED ON THE BINARY'S OWN DIRECTORY TOO, NOT ONLY ON THE CLIMB. The one production
  // caller passes `resolveBoundGit`'s answer, which has already refused both of these - but this
  // function is exported, and a contract that holds only because today's single caller is careful
  // is not a contract. An unadmissible binary directory yields NOTHING rather than itself, so a
  // future caller cannot obtain a search path this module would refuse to build.
  if (!admissibleRuntimeDir(binDir)) return [];
  const dirs: string[] = [binDir];
  for (const root of [dirname(binDir), dirname(dirname(binDir))]) {
    for (const candidate of [join(root, 'usr', 'bin'), join(root, 'bin')]) {
      // THE SAME TWO REFUSALS `resolveBoundGit` APPLIES TO THE BINARY, APPLIED TO A DIRECTORY.
      // The UNC property does hold transitively - `dirname` cannot introduce a host - but the
      // in-checkout one does NOT: the climb goes UP and then back DOWN into `usr/bin` or `bin`, so
      // a governed checkout sitting inside the git installation's own subtree would be reachable
      // by descent even though the binary's directory is outside it. This check is load-bearing
      // for that case, not decoration.
      if (!admissibleRuntimeDir(candidate)) continue;
      if (!dirs.includes(candidate) && isFile(join(candidate, MSYS_RUNTIME))) dirs.push(candidate);
    }
  }
  return dirs;
}

/** Neither a host's share nor anything the governed checkout could plant. */
function admissibleRuntimeDir(dir: string): boolean {
  if (isUnc(dir)) return false;
  return !(processRoot !== null && isInside(processRoot, dir));
}

function minimalGitEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const kept: NodeJS.ProcessEnv = {};
  for (const name of ['SystemRoot', 'windir', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH']) {
    const value = env[name];
    if (typeof value === 'string') kept[name] = value;
  }
  return kept;
}

/**
 * What sits at `path`, judged for a caller about to open a path that something else named (Card 69, structured review
 * rounds 6 to 10). `'file'`: a regular file with exactly ONE name, every folder from `root` down to it a real folder.
 * `'nothing'`: the same folders, and no entry at the path. `'no'`: anything else, and anything that could not be told.
 *
 * EVERY STEP FROM THE ROOT DOWN IS THE THING ITSELF. `lstat` looks at the entry, never at what it resolves to, so a link or
 * a junction on the way is not a folder, even one that points elsewhere inside the root (the same file under a second
 * name). With no link below the root, where the file really is IS the root and then its name: it is inside.
 *
 * ONE NAME. A hard link is a regular file to `lstat`; it is the same file as some other path, possibly outside the root.
 * Reading it reads that file and writing it replaces that file, so a file with more than one name is not plain.
 */
function plainEntryWithin(root: string, path: string): 'file' | 'nothing' | 'no' {
  try {
    const named = relative(root, path);
    if (named === '' || named === '..' || named.startsWith(`..${sep}`) || isAbsolute(named)) return 'no';
    const steps = named.split(sep);
    let at = root;
    for (const [i, step] of steps.entries()) {
      at = join(at, step);
      const last = i === steps.length - 1;
      let entry;
      try {
        entry = lstatSync(at);
      } catch (error) {
        // Nothing at the path itself is an answer; a folder missing on the way, or anything else, is not.
        return last && (error as { code?: unknown } | null)?.code === 'ENOENT' ? 'nothing' : 'no';
      }
      if (!last && !entry.isDirectory()) return 'no';
      if (last && !(entry.isFile() && entry.nlink === 1)) return 'no';
    }
    return 'file';
  } catch {
    return 'no';
  }
}

const NO_ENTRY: WithinStat = { kind: 'no', size: 0, links: 0 };

/**
 * `statWithin`: every step from the root down is looked at with `lstat`, so a link or junction on the way is `no` even when
 * it points at a folder inside the root. A folder missing on the way is `nothing` (nothing lies below it, and every folder
 * above it was checked as real). Anything else is `no`.
 */
function statEntryWithin(root: string, path: string): WithinStat {
  try {
    const named = relative(root, path);
    if (named === '' || named === '..' || named.startsWith(`..${sep}`) || isAbsolute(named)) return NO_ENTRY;
    const steps = named.split(sep);
    let at = root;
    for (const [i, step] of steps.entries()) {
      at = join(at, step);
      const last = i === steps.length - 1;
      let entry;
      try {
        entry = lstatSync(at);
      } catch (error) {
        return (error as { code?: unknown } | null)?.code === 'ENOENT' ? { kind: 'nothing', size: 0, links: 0 } : NO_ENTRY;
      }
      if (entry.isSymbolicLink()) return NO_ENTRY;
      if (last) {
        if (entry.isDirectory()) return { kind: 'dir', size: 0, links: entry.nlink };
        if (entry.isFile()) return { kind: 'file', size: entry.size, links: entry.nlink };
        return NO_ENTRY;
      }
      if (!entry.isDirectory()) return NO_ENTRY;
    }
    return NO_ENTRY;
  } catch {
    return NO_ENTRY;
  }
}

export const nodeSystem: System = {
  cwd() {
    if (processRoot === null) {
      throw new Error(
        'PROCESS_ROOT_NOT_SET: the entrypoint must call setProcessRoot(). A governed location is ' +
          'never derived from the ambient working directory.',
      );
    }
    return processRoot;
  },
  now() {
    return new Date().toISOString();
  },
  physicalMemory() {
    return { freeBytes: freemem(), totalBytes: totalmem() };
  },
  readText(path) {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      return null;
    }
  },
  writeText(path, content) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, 'utf8');
  },
  nothingAt(path) {
    try {
      lstatSync(path);
      return false;
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      return code === 'ENOENT' || code === 'ENOTDIR';
    }
  },
  regularFileWithin(root, path) {
    return plainEntryWithin(root, path) === 'file';
  },
  plainFilePlaceWithin(root, path) {
    return plainEntryWithin(root, path) !== 'no';
  },
  syncFile(path) {
    try {
      const fd = openSync(path, 'r+');
      try {
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
    } catch {
      return false;
    }
    // The directory entry too. On Windows a directory cannot be opened for a flush; NTFS journals the entry with the file's
    // metadata, which the flush above covers. Elsewhere a directory that cannot be opened, or a flush that fails for any reason but
    // "not supported by this filesystem", is a failure, not a pass (three-seat confirmation round).
    if (process.platform === 'win32') return true;
    let dir: number;
    try {
      dir = openSync(dirname(path), 'r');
    } catch {
      return false;
    }
    try {
      fsyncSync(dir);
      return true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      return code === 'EINVAL' || code === 'ENOTSUP' || code === 'EOPNOTSUPP';
    } finally {
      closeSync(dir);
    }
  },
  appendText(path, content) {
    try {
      mkdirSync(dirname(path), { recursive: true });
      appendFileSync(path, content, 'utf8');
      return true;
    } catch {
      return false;
    }
  },
  exists(path) {
    return existsSync(path);
  },
  listDir(path) {
    try {
      return readdirSync(path);
    } catch {
      return [];
    }
  },
  statWithin(root, path) {
    return statEntryWithin(root, path);
  },
  listDirStrict(path) {
    try {
      return readdirSync(path);
    } catch {
      return null;
    }
  },
  listDirBounded(path, max) {
    // opendirSync, not readdirSync: a folder is read one entry at a time and reading stops one past the bound, so a huge
    // folder is never enumerated whole (UI-1 page only).
    let dir: Dir;
    try {
      dir = opendirSync(path);
    } catch {
      return { kind: 'failed' };
    }
    try {
      const names: string[] = [];
      for (;;) {
        const entry = dir.readSync();
        if (entry === null) return { kind: 'ok', names };
        if (names.length >= max) return { kind: 'over' };
        names.push(entry.name);
      }
    } catch {
      return { kind: 'failed' };
    } finally {
      try {
        dir.closeSync();
      } catch {
        // already closed
      }
    }
  },
  renameFile(from, to) {
    try {
      renameSync(from, to);
      return true;
    } catch {
      return false;
    }
  },
  createExclusive(path, content) {
    try {
      mkdirSync(dirname(path), { recursive: true });
      // 'wx' — create, and FAIL if it already exists. The exclusivity is the filesystem's, not ours.
      writeFileSync(path, content, { encoding: 'utf8', flag: 'wx' });
      return true;
    } catch {
      return false;
    }
  },
  createExclusiveChecked(path, content) {
    let fd: number;
    try {
      mkdirSync(dirname(path), { recursive: true });
      // 'wx' through openSync: EEXIST means the name was taken BEFORE this call, so this call owns nothing at it.
      fd = openSync(path, 'wx');
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === 'EEXIST' ? 'exists' : 'failed';
    }
    // From here the file is this call's own: any failure after the open is 'partial' and the caller removes it.
    try {
      writeFileSync(fd, content, 'utf8');
      closeSync(fd);
      return 'created';
    } catch {
      try {
        closeSync(fd);
      } catch {
        // already closed, or failed to close: the caller checks what is left on disk
      }
      return 'partial';
    }
  },
  removeFile(path) {
    try {
      rmSync(path, { force: true });
      // CHECKED, NOT ASSUMED. `rmSync` not throwing is not the same as the file being gone — a handle
      // held open elsewhere can leave it behind — and this is how a lock is released.
      return !existsSync(path);
    } catch {
      return false;
    }
  },
  exec(cmd, args, options) {
    // NORMALISED BEFORE MATCHING. The binding used to key on the exact strings 'git' and
    // 'powershell', so `sys.exec('git.exe', …)` — the more natural spelling on Windows, and the one
    // the credential store itself uses — silently skipped it and spawned bare.
    const bare = cmd.toLowerCase().replace(/\.exe$/, '');
    let executable = cmd;
    if (bare === 'git') {
      const bound = resolveBoundGit();
      if (bound === null) {
        return {
          code: 127,
          stdout: '',
          stderr: 'ProjectOS has no bound Git executable, so repository facts cannot be established.',
        };
      }
      executable = bound;
    }
    // Bound here rather than at the call site so no caller can reintroduce the bare name.
    if (bare === 'powershell') {
      const bound = resolveBoundPowerShell();
      if (bound === null) {
        return {
          code: 127,
          stdout: '',
          stderr: 'ProjectOS has no bound PowerShell executable, so the credential adapter cannot be run.',
        };
      }
      executable = bound;
    }
    // GIT IS THE ORACLE, SO ITS ENVIRONMENT IS NOT THE AMBIENT ONE.
    //
    // Every `git` call this runtime makes asks a question about a repository — is this path committed,
    // is it unmodified, what are its bytes, what is its origin — and `GIT_DIR`,
    // `GIT_OBJECT_DIRECTORY`, `GIT_ALTERNATE_OBJECT_DIRECTORIES` and `GIT_CONFIG_*` all redirect which
    // repository answers, with a genuine binary and no race. The trusted broker built a minimal
    // environment for exactly this reason; the agent-side verifier that decides WHICH BYTES BECOME
    // that broker did not, so the whole trusted side could be chosen by an environment variable.
    // Found by the second adversarial review, 2026-08-21.
    // AND NO GIT CALL THIS RUNTIME MAKES EVER RUNS A HOOK OF THE GOVERNED CHECKOUT (PATH1B, criterion
    // 13). Hooks are not committed content: `.git/hooks/*`, a repository `core.hooksPath` or a user-level
    // one are ordinary files and settings. Before this, a plain `git status` here rewrote the index and
    // ran the checkout's `post-index-change`, and the continuation's commit and push ran `pre-commit`,
    // `post-commit` and `pre-push` - proven by `localCandidateCommit.test.ts`. Command-scope
    // configuration (`GIT_CONFIG_COUNT`) outranks every configuration file, so this one setting closes
    // the hook directory for every git call without changing any argument any caller passes.
    let env =
      bare === 'git'
        ? {
            ...(options?.isolatedGit === undefined
              ? minimalGitEnv(process.env)
              : { ...minimalGitEnv(process.env), ...isolatedGitEnv(options.isolatedGit) }),
            ...HOOKS_OFF_ENV,
          }
        : options?.scrubCredentials === true
          ? scrubbedEnv(process.env)
          : undefined;
    // The worker's own search path, derived rather than inherited, and only when asked for. `git`
    // is deliberately excluded: its environment is the oracle's and stays minimal.
    if (options?.ensureSystemPath === true && bare !== 'git') {
      const system = fixedSystemPath(process.env);
      if (system !== null) {
        // THE TOOL'S OWN DIRECTORY, FIRST. The owner's checks are `node.exe` running `npm-cli.js`,
        // and an npm script that re-invokes `npm` needs npm.cmd, which lives beside the node.exe it
        // was given. Derived from the committed absolute command -- the config refuses a bare name --
        // so it is exactly as trusted as the executable itself.
        const own = isAbsolute(executable) ? dirname(executable) : null;
        // AND THE BOUND GIT'S OWN DIRECTORIES. The owner's test suites build fixture repositories with a
        // bare `execFileSync('git', ...)`, so with no git reachable 284 of them died on ENOENT and the
        // check reported FAIL -- a result about the environment wearing the costume of a result about
        // the code. This adds no trust: they are directories of the very installation whose `git.exe` `resolveBoundGit`
        // already returns for every governance fact this runtime establishes, and that binding has
        // always refused a git inside the governed checkout. Production code never relies on it --
        // `sys.exec('git', ...)` still resolves absolutely and still gets the minimal oracle
        // environment, untouched by this branch.
        const git = resolveBoundGit(process.env);
        const path = [own, ...gitRuntimeDirs(git), system].filter((p) => p !== null).join(delimiter);
        // PATHEXT, FIXED. `scrubbedEnv` removes it deliberately (it decides which extensions a shell
        // will load), and without it Windows cannot resolve a bare `npm` to `npm.cmd` at all -- which
        // is what actually failed, not the search path. A constant is restored rather than the
        // ambient value, so nothing the machine happens to carry can widen it.
        env = {
          ...(env ?? scrubbedEnv(process.env)),
          PATH: path,
          PATHEXT: '.COM;.EXE;.BAT;.CMD',
        };
      }
    }
    const r = spawnSync(executable, [...args], {
      encoding: 'utf8',
      shell: false,
      ...(options?.cwd === undefined ? {} : { cwd: options.cwd }),
      ...(env === undefined ? {} : { env }),
      // SIGKILL, not the default SIGTERM. A bound that a child may decline to honour is not a bound,
      // and on Windows the platform terminates the process either way.
      ...(options?.timeoutMs === undefined ? {} : { timeout: options.timeoutMs, killSignal: 'SIGKILL' as const }),
      ...(options?.maxOutputBytes === undefined ? {} : { maxBuffer: options.maxOutputBytes }),
    });
    // MEASURED, NOT ASSUMED. Node reports a timeout as `error.code === 'ETIMEDOUT'` with a null
    // status, and a missing executable as `ENOENT`, also with a null status. Verified against this
    // Node before being relied on, because the whole point of the field is that it is true.
    const err = r.error as NodeJS.ErrnoException | undefined;
    // THREE DIFFERENT EVENTS, AND NODE GIVES ALL THREE A NULL STATUS. Reproduced against this Node
    // before being relied on: a bound reached is `ETIMEDOUT`; output past the limit is `ENOBUFS`
    // (or `ERR_CHILD_PROCESS_STDIO_MAXBUFFER`) on a child that ran and worked; anything else — a
    // missing executable, a permission refusal — never became a process at all.
    const failure =
      err === undefined
        ? undefined
        : err.code === 'ETIMEDOUT'
          ? 'timeout'
          : err.code === 'ENOBUFS' || err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
            ? 'output-overflow'
            : 'not-started';
    return {
      // Unchanged for every existing caller: no real status is still a failure, and a check or a git
      // call reads that exactly as it always did.
      code: r.status ?? 1,
      stdout: r.stdout ?? '',
      stderr: r.stderr ?? '',
      ...(failure === undefined ? {} : { failure }),
    };
  },
};
