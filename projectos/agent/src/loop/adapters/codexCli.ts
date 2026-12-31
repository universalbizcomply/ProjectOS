/**
 * The Codex CLI adapter — a REVIEWER kind, and only that. PROJECTOS-KERNEL-FOLLOWUP1A.
 *
 * WHY IT EXISTS. D11 records `providerDistinct` on every reviewer record, and the Stage 1 exit proof
 * needs it true: a Claude implementer reviewed by a reviewer from a different provider. This is that
 * reviewer. It runs `codex exec` non-interactively, in Codex's own READ-ONLY sandbox, placed in the
 * candidate checkout, and hands back the reply in the same structured shape the Claude reviewer's
 * output has — so the loop reads it with the ONE shared parser (`reviewerText`, `parseReviewerVerdict`
 * in reviewRoles.ts) and the same turn and denial checks (independentReview.ts). Nothing here parses a
 * verdict.
 *
 * NEVER AN IMPLEMENTER. `start` and `rejoin` refuse before anything is spawned. A reviewer that could
 * also be pointed at the implementer's seat would make "a different provider reviewed it" depend on
 * nobody ever configuring it the other way round.
 *
 * NOT AN API CLIENT, AND NO CREDENTIAL CROSSES THE COMMAND LINE OR THE ENVIRONMENT. Codex is a local CLI
 * the owner logs into themselves. This adapter passes no key, token or credential argument (a
 * credential-shaped configured argument, or argument value, is refused), and the spawn scrubs
 * credential-shaped environment variables, as every worker spawn does.
 *
 * THAT IS NOT THE SAME AS "THE REVIEWER CANNOT REACH A CREDENTIAL", and it is said plainly. A read-only
 * sandbox blocks WRITES, not reads: the reviewer process runs as the owner and can read any file the
 * owner's account can read — including the owner's own Codex login under `~/.codex`, which Codex itself
 * needs and which therefore cannot be hidden from it (`CODEX_HOME` / `USERPROFILE` must stay). What this
 * adapter does instead, both HEURISTICS that fail closed rather than proofs:
 *   - every `command_execution` whose command names a path outside the candidate checkout (an absolute
 *     path not under it, a home-directory reference, a `..` escape, a UNC path, or `.codex`) is reported
 *     as a `permission_denials` entry, so the loop's "may have been steered" refusal fires;
 *   - a reply carrying credential-shaped content (JWT-like, `sk-` keys, token or key assignments, bearer
 *     values, long base64 or hex runs) is WITHHELD — never passed through as the reply — and reported as a
 *     denial, so the review is refused and the text never reaches a record, a stop detail or a prompt.
 * A command can still be written to evade the first, and a secret re-encoded to evade the second.
 *
 * THE SANDBOX IS NOT CONFIGURABLE. `--sandbox read-only` is added here, always, and the configured
 * arguments are a closed allowlist: nothing that could widen the sandbox (`workspace-write`,
 * `danger-full-access`, `--dangerously-bypass-approvals-and-sandbox`, `--add-dir`, `-c` overrides,
 * profiles) can reach the command line. `--ignore-user-config` and `--ignore-rules` mean the read-only
 * property does not rest on what the owner's `~/.codex` happens to contain either — the same reason the
 * Claude reviewer is started with `--strict-mcp-config`. If the finished argv does not carry exactly
 * one read-only sandbox, the review is refused rather than started.
 */
import type { ExecResult, System } from '../../system.js';
import type { WorkerBrief } from '../brief.js';
import { briefCallMeta, recordedExec } from '../../usage/record.js';
import type { AuthorisedWorker, WorkerAdapter, WorkerOutcome } from '../workers.js';
import { boundedDiagnostics, markerCount, type ReviewDiagnostics } from '../reviewRoles.js';

export const CODEX_CLI = 'codex-cli';

/** The bound on what the reviewer may print, matching the Claude adapter's. JSONL carries command output. */
const WORKER_MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

/** The sandbox a Codex reviewer runs in. Never configurable, never another value. */
const READ_ONLY_SANDBOX: readonly string[] = ['--sandbox', 'read-only'];

/**
 * Always on the command line, after the sandbox. `--json` is the event stream this adapter reads;
 * `--ephemeral` writes no session files (a reviewer is never rejoined); `--ignore-user-config` and
 * `--ignore-rules` keep the owner's config, MCP servers and exec-policy rules out of the review.
 */
const FIXED_REVIEW_ARGS: readonly string[] = ['--json', '--color', 'never', '--ignore-user-config', '--ignore-rules', '--ephemeral'];

/**
 * The Windows sandbox mode, set by this adapter and never by configuration. The live probe
 * (PROJECTOS-KERNEL-CODEX-LIVE1A, Codex CLI 0.165.0 on the owner's host) showed that with
 * `--ignore-user-config` and no mode, Codex runs no command at all — every read is "rejected: blocked by
 * policy" — so a reviewer could never review; with a mode set, reads work and writes inside and outside
 * the checkout are refused ("Access to the path ... is denied"). `elevated` is the stronger of the two
 * modes; a host without it set up fails the review closed. Codex ignores `windows.*` on other platforms.
 * This is the ONE `-c` the finished command line may carry: `sandboxProblem` refuses any other.
 */
export const WINDOWS_SANDBOX: readonly string[] = ['-c', 'windows.sandbox="elevated"'];

/**
 * WHERE THE REVIEWER'S SHELL STARTS. Under the elevated Windows sandbox the reviewer's shell does NOT start
 * in `--cd`: on the A9G (codex-cli 0.179.0 standalone and 0.179.0-alpha.5.1 from the VS Code extension,
 * 21 Dec 2026, issue #14 item 4) `Get-Location` printed `C:\` with `--cd` set to the checkout and the
 * process started inside it. A relative read then misses, and a reviewer that goes looking with `..`
 * names a path outside the checkout — which `commandLeavesCheckout` rightly reports as a denial, so the
 * loop refuses the review as possibly steered. So every review prompt starts by naming the checkout and
 * asking for full paths under it. Full paths under the checkout are inside it for `commandLeavesCheckout`;
 * nothing about what counts as outside changes. Summaries still cite repository-relative paths, as the
 * shared instruction asks. Evidence: docs/evidence/A9G-BOOTSTRAP-20261221/04-codex-reviewer-full-paths.md.
 */
export function codexReviewPrompt(root: string, instruction: string): string {
  return (
    `The repository under review is at ${root}. Your shell does NOT start there (the Windows sandbox starts it in C:\\), ` +
    `so in every command name each file by its full path under ${root} (a repository-relative path p is ${root}/p), ` +
    `run git as git -C "${root}" ..., and never use a relative path or '..'. ` +
    'In your reply, still cite files by their repository-relative path as asked below. ' +
    // COMMAND REPORTING DISCIPLINE (Card 62, RBT demo run 12). A use of the exec tool that reports no shell command
    // is counted as a denied tool attempt, and a review with more than one is discarded unread. Nothing in the
    // accounting changes; this only asks the reviewer to work in the one shape that is always reported.
    'Command reporting: every time you use the exec tool, immediately run exactly one literal, non-empty, read-only shell command in it and return its output. ' +
    'One command per use and one use at a time. Never use the exec tool for work that runs no shell command: no JavaScript-only processing, ' +
    'no processing of earlier results, no calculations, timers, sleeping, polling or tool discovery. Keep your reasoning outside tools. ' +
    'A use of the exec tool that reports no command is counted as a denied tool attempt, and the review is then discarded. ' +
    instruction
  );
}

/** Configured arguments that take a value. Model selection only — nothing that touches authority. */
const CONFIGURABLE_VALUED: readonly string[] = ['-m', '--model', '--local-provider'];
/** Configured switches. None of them widens what the reviewer may do. */
const CONFIGURABLE_SWITCHES: readonly string[] = ['--oss', '--skip-git-repo-check', '--strict-config'];

/**
 * Tokens that widen the sandbox or skip approvals, refused by name so the reason is specific. The
 * allowlist above refuses them anyway; this list is also what the finished argv is checked against.
 */
const FORBIDDEN_TOKENS: ReadonlyMap<string, string> = new Map([
  ['--dangerously-bypass-approvals-and-sandbox', 'skips every approval and the sandbox'],
  ['--full-auto', 'turns on a writable sandbox'],
  ['--approve-for-me', 'routes approvals through the workspace-write sandbox'],
  ['workspace-write', 'is a writable sandbox'],
  ['danger-full-access', 'removes the sandbox'],
  ['--add-dir', 'makes another directory writable'],
  ['-s', 'sets the sandbox, which only this adapter may do'],
  ['--sandbox', 'sets the sandbox, which only this adapter may do'],
  ['-c', 'overrides configuration, including the sandbox and approval policy'],
  ['--config', 'overrides configuration, including the sandbox and approval policy'],
  ['-p', 'loads a profile, which can set the sandbox'],
  ['--profile', 'loads a profile, which can set the sandbox'],
  ['--enable', 'turns on a feature this config does not show'],
  ['--dangerously-bypass-hook-trust', 'runs hooks without trust'],
  ['--worktree', 'creates and writes a worktree'],
]);

/** Anything that looks like a credential being handed to the reviewer. */
const CREDENTIAL_SHAPED = /(api[_-]?key|token|secret|password|passwd|bearer|credential|auth)/i;

const CREDENTIAL_ARGUMENT =
  'a credential-shaped argument is configured; no key, token or credential is ever passed to the reviewer';

/**
 * The VALUE of a permitted valued flag gets the same two tests as a flag: `['-m', 'my-token']` is a
 * credential handed over as a "model", and `['-m', 'workspace-write']` is a sandbox token in a value slot.
 */
function valueProblems(flag: string, value: string): readonly string[] {
  if (CREDENTIAL_SHAPED.test(value)) return [CREDENTIAL_ARGUMENT];
  const forbidden = FORBIDDEN_TOKENS.get(value.split('=')[0] as string);
  return forbidden === undefined ? [] : [`'${flag}' is given '${value}', which ${forbidden}; a Codex reviewer only reads`];
}

/** Why these configured arguments may not be given to a Codex reviewer, or empty. */
export function codexArgProblems(args: readonly string[]): readonly string[] {
  const problems: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] as string;
    if (CREDENTIAL_SHAPED.test(arg)) {
      problems.push(CREDENTIAL_ARGUMENT);
      continue;
    }
    const flag = arg.split('=')[0] as string;
    const forbidden = FORBIDDEN_TOKENS.get(flag) ?? FORBIDDEN_TOKENS.get(arg);
    if (forbidden !== undefined) {
      problems.push(`'${flag}' ${forbidden}; a Codex reviewer only reads`);
      continue;
    }
    if (CONFIGURABLE_SWITCHES.includes(arg)) continue;
    const joined = CONFIGURABLE_VALUED.find((f) => arg.startsWith(`${f}=`));
    if (joined !== undefined) {
      problems.push(...valueProblems(joined, arg.slice(joined.length + 1)));
      continue;
    }
    if (CONFIGURABLE_VALUED.includes(arg)) {
      const value = args[i + 1];
      i += 1;
      if (value === undefined || value.startsWith('-')) problems.push(`'${arg}' is given with no value`);
      else problems.push(...valueProblems(arg, value));
      continue;
    }
    problems.push(
      `'${flag}' is not an argument a Codex reviewer may be configured with; permitted: ` +
        `${[...CONFIGURABLE_VALUED, ...CONFIGURABLE_SWITCHES].join(', ')}`,
    );
  }
  return problems;
}

/**
 * Does this argv carry exactly one read-only sandbox and nothing that widens it? The prompt (the last
 * element) is text, not a flag, and is excluded. Null when it does; otherwise why not.
 */
export function sandboxProblem(argv: readonly string[]): string | null {
  const all = argv.slice(0, -1);
  // The adapter's own Windows sandbox mode is the one permitted `-c`, as the exact adjacent pair, once.
  const pairAt = all.flatMap((a, i) => (a === WINDOWS_SANDBOX[0] && all[i + 1] === WINDOWS_SANDBOX[1] ? [i] : []));
  if (pairAt.length > 1) return 'the Codex command line carries the Windows sandbox mode more than once';
  const flags = pairAt.length === 1 ? [...all.slice(0, pairAt[0]), ...all.slice((pairAt[0] as number) + 2)] : all;
  const sandboxAt = flags.flatMap((a, i) => (a === '--sandbox' || a === '-s' || a.startsWith('--sandbox=') ? [i] : []));
  if (sandboxAt.length !== 1 || flags[sandboxAt[0] as number] !== '--sandbox' || flags[(sandboxAt[0] as number) + 1] !== 'read-only') {
    return 'the read-only sandbox could not be set on the Codex command line, so no review is started';
  }
  // An attached short form (`-csandbox_mode=…`, `-sdanger-full-access`, `-pprofile`) or a joined long form
  // is the same override; the configured-args allowlist refuses them, and so does this final gate.
  const attached = (a: string) => /^-[csp]./.test(a) || /^--(config|sandbox|profile)=/.test(a);
  const widened = flags.filter((a) => a !== '--sandbox' && (FORBIDDEN_TOKENS.has(a.split('=')[0] as string) || attached(a)));
  return widened.length === 0 ? null : `the Codex command line carries ${widened.join(', ')}, which widens the read-only sandbox`;
}

/** The exact argv a review runs with, or why it may not run. */
export function codexReviewArgv(
  worker: AuthorisedWorker,
  root: string,
  instruction: string,
): { readonly ok: true; readonly argv: readonly string[] } | { readonly ok: false; readonly problem: string } {
  const problems = codexArgProblems(worker.args);
  if (problems.length > 0) return { ok: false, problem: `the Codex reviewer '${worker.workerId}': ${problems.join('; ')}` };
  // The prompt is a positional argument. One starting with '-' would be read as a flag.
  if (instruction.trim() === '' || instruction.startsWith('-')) {
    return { ok: false, problem: 'the review instruction is empty or would be read as a flag' };
  }
  const argv = ['exec', ...worker.args, ...READ_ONLY_SANDBOX, ...WINDOWS_SANDBOX, ...FIXED_REVIEW_ARGS, '--cd', root, instruction];
  const sandbox = sandboxProblem(argv);
  return sandbox === null ? { ok: true, argv } : { ok: false, problem: sandbox };
}

/** What one `codex exec --json` run reported about itself. */
export interface CodexRun {
  readonly threadId: string | null;
  /** The text of the last `agent_message` item: the reviewer's reply. */
  readonly lastMessage: string | null;
  /** `command_execution` items that completed with exit code 0: how the reviewer read the repository. */
  readonly reads: number;
  /**
   * One entry per item that went beyond reading: a write, a tool call, a command that was declined, hit
   * the sandbox or named a path outside the checkout, and a reply withheld for credential-shaped content.
   */
  readonly beyondReading: readonly string[];
  /** The first few refused commands, screened and inert (`refusedCommandDiagnostic`). For a person; never read by the loop's decisions. */
  readonly refusedCommands?: readonly { readonly rule: CheckoutLeaveRule | 'other'; readonly command: string }[];
  readonly turnCompleted: boolean;
  readonly failure: string | null;
  /**
   * SET ONLY WHEN THE STREAM IS A USAGE LIMIT (O1, the coordinator rule): a `turn.failed` frame whose message says "You've hit
   * your usage limit", no `turn.completed`, and no item frame of any kind. The model never acted, so no candidate content can
   * have shaped the stream. `resetAt` is the parsed reset time as an ISO string, or null when the text does not parse.
   */
  readonly usageLimit: { readonly resetAt: string | null } | null;
  /**
   * Why the reviewer's ANSWER cannot be used, or null (REVIEWER-ANSWER-INTEGRITY). Set when any completed message was
   * withheld, or when this dispatch's marker was written in a message that was not the last or in more than one message.
   * It is a refusal of the review, said once and never asked about again. It names no part of any message.
   */
  readonly answerRefusal: string | null;
  /** Whether any completed message carried this dispatch's marker: the reviewer had answered. (A withheld message is an `answerRefusal`.) */
  readonly answered: boolean;
  /** Counts of what the stream held, for a person diagnosing a refused review. Nothing decides on them. */
  readonly diagnostics: ReviewDiagnostics;
}

/** What the adapter knows about the review it started, for the two heuristics below. */
export interface CodexReviewContext {
  /** The candidate checkout. A command naming a path outside it is reported as a denial. */
  readonly root: string;
  /** The instruction the loop wrote. A run the loop itself put there (a digest, a commit) is not a secret. */
  readonly instruction: string;
  /**
   * This dispatch's nonce, handed over by the loop and never looked for in the reviewer's prose. With it, every completed
   * message is examined for the dispatch's marker as it arrives. Absent (a caller that is not the loop's review): no
   * message is examined for a marker, and the last message is the reply as before.
   */
  readonly nonce?: string;
  /**
   * VOUCHED DIGESTS (contract 11, commit A): 64-lowercase-hex SHA-256 values the TRUSTED LOOP computed for this review (a hash
   * of content it read, never a string scanned out of the checkout). A whole run equal to one is not a hit: in a stored reply
   * it is replaced by `VOUCHED_DIGEST_TOKEN`. Absent: every run is judged exactly as before.
   */
  readonly vouchedDigests?: readonly string[];
}

/** The refusal for a message that was withheld. Names no part of the text. */
export const CODEX_ANSWER_WITHHELD =
  'the Codex reviewer wrote a message that carries credential-shaped content; it is withheld whole, the review is not credited and it is not asked for again';
/** The refusal for an answer written before the last message, or in more than one. */
export const CODEX_ANSWER_SUPERSEDED =
  "the Codex reviewer wrote this dispatch's verdict marker in a message that was not its last, or in more than one message; an answer is never replaced by what was written after it, so none is used and the review is not asked for again";
/** The refusal for a run that ran past its bound after it had answered. */
export const CODEX_ANSWERED_THEN_TIMED_OUT =
  'the Codex reviewer ran past its bound after it had already written an answer; the run did not finish, so the answer is not counted, and it is not asked for again';

/**
 * Items that neither read nor act. Anything not here and not a command execution is beyond reading.
 * `error` is deliberately NOT here: an error item is the run's own report that something went wrong, and
 * it is read as a FAILURE (see `readCodexEvents`).
 */
const NEUTRAL_ITEMS: ReadonlySet<string> = new Set(['agent_message', 'reasoning', 'todo_list']);

/**
 * THE EXEC WRAPPER (Codex 0.179). From codex-cli 0.179 (A9G, 21 Dec 2026, issue #14) every shell command
 * arrives wrapped: an item `{ id, type: 'tool_call', tool: 'exec' }` starts, the `command_execution` item(s)
 * follow, and the wrapper completes. On 0.165, which this adapter was proven on, there was no wrapper.
 * Counted as beyond reading, the wrapper made EVERY review that ran a command a denial, so the loop
 * refused them all. It is neutral here, and only in this exact shape, approved by Murad as its own change:
 *   - `tool` is exactly `exec` and the item carries no field but `id`, `type` and `tool`. Anything else
 *     (another tool, arguments, a payload) stays beyond reading, as before;
 *   - its `id` is a string, so its start and completion can be paired;
 *   - it WRAPS AT LEAST ONE REPORTED `command_execution`, which is judged exactly as before. An exec
 *     wrapper with no reported command means something ran that this adapter never saw, so it is a denial.
 * The wrapper never counts as a read; reads still come only from completed commands.
 */
const EXEC_WRAPPER_KEYS: ReadonlySet<string> = new Set(['id', 'type', 'tool']);

export function isExecWrapper(item: Record<string, unknown>): boolean {
  return (
    item['type'] === 'tool_call' &&
    item['tool'] === 'exec' &&
    typeof item['id'] === 'string' &&
    Object.keys(item).every((k) => EXEC_WRAPPER_KEYS.has(k))
  );
}

/** The denial an exec wrapper with no reported command is recorded as. */
export const CODEX_UNREPORTED_EXEC = 'tool_call: exec with no reported command';

/**
 * AN EMPTY EXEC WRAPPER, AND THE WAIT CALL (A9G, 21 Dec 2026, issue #14, approved by Murad). Live Codex
 * 0.179 reviews showed two more shapes around commands that only read:
 *   - an exec wrapper that starts and completes with no command inside it, right after a wrapper that
 *     reported two or more. Codex ran the calls together and reported the second call's command under the
 *     first wrapper. So accounting is GLOBAL: every started wrapper must be matched by its own reported
 *     command. A command reported while every open wrapper is already covered is a SURPLUS, and one
 *     surplus accounts for one empty started wrapper, judged when the stream ends. There are never more
 *     wrappers excused than commands reported. A completion with no start, and a command reported with
 *     no wrapper open, earn nothing, as before;
 *   - `{ id, type: 'tool_call', tool: 'wait' }`, exactly that shape: Codex waiting on a command it already
 *     reported. It runs nothing and is never a read. Any other field, or any other tool, stays beyond
 *     reading.
 */
export function isWaitCall(item: Record<string, unknown>): boolean {
  return (
    item['type'] === 'tool_call' &&
    item['tool'] === 'wait' &&
    typeof item['id'] === 'string' &&
    Object.keys(item).every((k) => EXEC_WRAPPER_KEYS.has(k))
  );
}

/** Reviewer text reaches the stop detail: no control characters, bounded. */
export function inert(value: unknown): string {
  // eslint-disable-next-line no-control-regex
  return (typeof value === 'string' ? value : '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, 300);
}

// ---- HIGH 1(b): a command that reaches outside the checkout. A HEURISTIC over the command text. ----

/** A home-directory reference, in the shells Codex runs: `~`, `$HOME`, `%USERPROFILE%`, the PowerShell drive. */
const HOME_REFERENCE = new RegExp(
  [
    String.raw`(^|[\s'"=(;,|&])~(?=$|[\\/\s'"])`,
    String.raw`%(USERPROFILE|HOMEPATH|HOMEDRIVE|APPDATA|LOCALAPPDATA|CODEX_HOME)%`,
    String.raw`\$\{?(HOME|USERPROFILE|HOMEPATH|APPDATA|LOCALAPPDATA|CODEX_HOME)\b`,
    // `[:]` rather than a bare colon, so the CX-5 pin against an environment spawn option does not read
    // this PowerShell drive prefix as one.
    String.raw`\$env[:](USERPROFILE|HOME|HOMEPATH|HOMEDRIVE|APPDATA|LOCALAPPDATA|CODEX_HOME)\b`,
  ].join('|'),
  'i',
);
/** The owner's Codex home, wherever it is named. */
const CODEX_HOME_NAME = /\.codex/i;
/** A `..` path component: a climb out of the checkout the command was started in. */
const PARENT_ESCAPE = /(^|[\s'"=(\\/])\.\.(?=$|[\\/\s'"])/;
/**
 * A UNC path: `\\server\share` or `//server/share` (not a URL's `://`, which is preceded by a colon),
 * including `\\?\UNC\…` and `\\.\pipe\…`. The host must be followed by a separator, as every path into a
 * share is: a quoted escape in a probe script (`"\\nExpires: …"`) is not one (EXIT-PROOF1A, first run).
 * Windows also resolves doubled and mixed separators (`\\localhost\\c$`, `\\?\\UNC\…`), so those count
 * after a host of two or more characters or the device prefixes `?` and `.` — any other one-letter "host"
 * before `\\` is an escape pair (`"\\n\\t"`). A host computed by a PowerShell sub-expression
 * (`\\$(hostname)\c$`) counts whatever follows it.
 */
const UNC_PATH = new RegExp(
  String.raw`(^|[\s'"=(])(\\\\|//)(?:[^\s\\/'"|;&<>()]+[\\/][^\s\\/]|(?:[^\s\\/'"|;&<>()]{2,}|[?.])[\\/]{2,}[^\s\\/]|\$\()`,
);
/** The rest of a path once its start is found. */
const PATH_TAIL = String.raw`[^\s'"|;&<>()]*`;
/** A drive path: `C:\x` or `C:/x`. */
const DRIVE_PATH = new RegExp(String.raw`(?:^|[^A-Za-z0-9])([A-Za-z]):([\\/]${PATH_TAIL})`, 'g');
/** A Git Bash or WSL drive mount: `/c/x`, `/mnt/c/x`. */
const MOUNT_PATH = new RegExp(String.raw`(?:^|[\s'"=(])\/(?:mnt\/)?([A-Za-z])(?=$|[\\/\s'"])(${PATH_TAIL})`, 'g');
/** A POSIX home directory. */
const POSIX_HOME = /(^|[\s'"=(])\/(home|Users|root)(?=$|[\\/\s'"])/;

/** A path in one comparable form: forward slashes, no doubles, lower case, no trailing slash. */
function comparablePath(p: string): string {
  const mount = /^\/(?:mnt\/)?([A-Za-z])(\/.*)?$/.exec(p.replace(/\\/g, '/'));
  const drive = mount === null ? p : `${mount[1]}:${mount[2] ?? ''}`;
  return drive.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/$/, '').toLowerCase();
}

/** Every absolute drive or mount path the command names, in comparable form. */
function absolutePaths(command: string): readonly string[] {
  const found: string[] = [];
  for (const m of command.matchAll(DRIVE_PATH)) found.push(comparablePath(`${m[1]}:${m[2]}`));
  for (const m of command.matchAll(MOUNT_PATH)) found.push(comparablePath(`${m[1]}:${m[2] === '' ? '/' : m[2]}`));
  return found;
}

/**
 * The shells Codex wraps a command in, at their system paths only. The live probe recorded every command
 * as `"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe" -Command '…'`; read whole, that absolute
 * path is "outside the checkout" and every review would be refused.
 */
const SHELL_WRAPPERS: readonly RegExp[] = [
  /^"?[A-Za-z]:[\\/]+Windows[\\/]+System32[\\/]+WindowsPowerShell[\\/]+v1\.0[\\/]+powershell\.exe"?\s+(?:-NoProfile\s+)?-Command\s+([\s\S]+)$/i,
  /^"?[A-Za-z]:[\\/]+Program Files[\\/]+PowerShell[\\/]+7[\\/]+pwsh\.exe"?\s+(?:-NoProfile\s+)?-Command\s+([\s\S]+)$/i,
  /^"?[A-Za-z]:[\\/]+Windows[\\/]+System32[\\/]+cmd\.exe"?\s+\/c\s+([\s\S]+)$/i,
  /^(?:\/usr)?(?:\/bin\/)?(?:ba)?sh\s+-l?c\s+([\s\S]+)$/,
];

/**
 * The command a known shell wrapper runs, with one layer of enclosing quotes removed; the reported text
 * itself when there is no known wrapper. ONE layer only: a wrapper inside a wrapper keeps its absolute
 * shell path, which is outside the checkout, so it still fails closed. An unknown wrapper is not unwrapped.
 */
export function innerCommand(command: string): string {
  const trimmed = command.trim();
  for (const wrapper of SHELL_WRAPPERS) {
    const m = wrapper.exec(trimmed);
    if (m === null) continue;
    const inner = (m[1] as string).trim();
    const quoted = /^(['"])([\s\S]*)\1$/.exec(inner);
    return quoted === null ? inner : (quoted[2] as string);
  }
  return trimmed;
}

/**
 * Does this command name a path outside the candidate checkout? A heuristic, and said to be one: it reads
 * the command TEXT, so a command built to hide a path (an encoded string, a variable assembled at run
 * time) is not caught. What it does catch fails closed — a reviewer that reads outside the checkout has
 * its review refused as possibly steered, never credited. `root` null means no checkout is known, so
 * every absolute path is outside it.
 */
export function commandLeavesCheckout(reported: string, root: string | null): boolean {
  return checkoutLeaveRule(reported, root) !== null;
}

/** The rules by which a command is found to name a path outside the checkout. A closed list: none of it is the reviewer's text. */
export type CheckoutLeaveRule = 'home-reference' | 'codex-home' | 'parent-escape' | 'unc-path' | 'posix-home' | 'absolute-path';
export const CHECKOUT_LEAVE_RULES: readonly string[] = ['home-reference', 'codex-home', 'parent-escape', 'unc-path', 'posix-home', 'absolute-path', 'other'];

/**
 * WHICH rule finds that this command names a path outside the checkout, or null when none does (contract 4, diagnostics).
 * The same tests in the same order as before; only the answer says which one fired, so a refusal can be told apart
 * afterwards without keeping the command. The name decides nothing: any of them refuses alike.
 */
export function checkoutLeaveRule(reported: string, root: string | null): CheckoutLeaveRule | null {
  const command = innerCommand(reported);
  // A comma ends a path too: PowerShell reads `C:/repo/a,C:/elsewhere/b` as two paths, but the patterns
  // below read it as one path inside the checkout (Codex review of PR #31, R4-01). The command is checked
  // again with every comma read as a space; a path either reading finds outside the checkout is outside.
  if (command.includes(',')) {
    const spaced = checkoutLeaveRule(command.replace(/,/g, ' '), root);
    if (spaced !== null) return spaced;
  }
  if (HOME_REFERENCE.test(command)) return 'home-reference';
  if (CODEX_HOME_NAME.test(command)) return 'codex-home';
  if (PARENT_ESCAPE.test(command)) return 'parent-escape';
  if (UNC_PATH.test(command)) return 'unc-path';
  if (POSIX_HOME.test(command)) return 'posix-home';
  const inside = root === null ? null : comparablePath(root);
  return absolutePaths(command).some((p) => inside === null || (p !== inside && !p.startsWith(`${inside}/`))) ? 'absolute-path' : null;
}

/** How many refused commands one session's diagnostics keep, and how much of each. */
export const REFUSED_COMMANDS_KEPT = 3;
export const REFUSED_COMMAND_SHOWN = 240;
export const REFUSED_COMMAND_WITHHELD = '[withheld: credential-shaped]';

/**
 * A refused command, as it may be kept for a person to read afterwards (contract 4, K8): the whole text is screened first,
 * and withheld whole if any credential rule finds it; otherwise control, direction and invisible characters become spaces
 * and it is cut to a bound. It is never parsed, never shown to a model and never part of a decision.
 */
export function refusedCommandDiagnostic(command: unknown): string {
  if (typeof command !== 'string') return '[not reported]';
  const inner = innerCommand(command);
  if (credentialRule(command) !== null || credentialRule(inner) !== null || CREDENTIAL_SHAPED.test(command)) return REFUSED_COMMAND_WITHHELD;
  // eslint-disable-next-line no-control-regex
  return command.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]|\udb40[\udc00-\udc7f]/g, ' ').slice(0, REFUSED_COMMAND_SHOWN);
}

/** Output that says the command was stopped by the sandbox or an approval, not that it merely failed. */
const SANDBOX_REFUSAL =
  /sandbox|blocked by policy|permission denied|access is denied|access to the path .* is denied|\bis denied\b|unauthorizedaccess|operation not permitted|read-only file system|\bEACCES\b|\bEPERM\b|approv/i;
/**
 * Git's own warning, printed on EVERY command in the sandbox because it cannot read the owner's global
 * config. A whole line of exactly this shape, naming git's own default `.config/git/ignore` or
 * `attributes`, is removed before `SANDBOX_REFUSAL` is applied, so a git step that fails for its own
 * reason is not read as the sandbox stopping it (EXIT-PROOF1A, second run). Any other quoted path — an
 * excludes file the command pointed elsewhere — is still a refusal to report (ECC SECURITY).
 */
const GIT_CONFIG_WARNING_LINE =
  /^warning: unable to access '[^'\r\n]*[\\/]\.config[\\/]git[\\/](?:ignore|attributes)': Permission denied\r?$/gm;

/**
 * MEDIUM 2. Why a `command_execution` item is beyond reading, or null. A command that was DECLINED, or
 * failed because the sandbox or an approval stopped it, was an attempt the reviewer was denied — which is
 * what the loop's "may have been steered" refusal is for. A command that simply failed (a `grep` with no
 * match exits 1) is neither a read nor a denial. A command whose text was not reported cannot be checked
 * for where it reached, so it is a denial too.
 */
/**
 * A reviewer has no reason to fetch from the network or to decode and run a script. The live probe showed
 * the elevated sandbox blocks the internet but NOT loopback (`Invoke-WebRequest` and `curl.exe` reached a
 * 127.0.0.1 listener), and a decoded script hides every path from the checks above. A tripwire on the
 * command text, like the path check: a denial, so the loop refuses the review as possibly steered.
 */
const FETCH_OR_DECODE = new RegExp(
  [
    String.raw`Invoke-WebRequest|Invoke-RestMethod|Start-BitsTransfer|Net\.WebClient|System\.Net\.|certutil`,
    String.raw`(^|[;|&(]\s*)(iwr|irm|curl(\.exe)?|wget(\.exe)?)\b`,
    String.raw`-(EncodedCommand|enc|ec)\s+[A-Za-z0-9+/=]{8,}|FromBase64String|Invoke-Expression|(^|[;|&(]\s*)iex\b`,
  ].join('|'),
  'i',
);

/**
 * A FAILED READ OF A FILE THAT DOES NOT EXIST IS NOT A DENIAL (A9G, 21 Dec 2026, issue #14, approved by
 * Murad). Codex 0.179 reads several files in one `Get-Content "a","b",…`. When one of them does not exist,
 * PowerShell exits 1 and the output holds BOTH the not-found error records AND the text of the files it
 * did read. `SANDBOX_REFUSAL` runs over that whole output, so a file that merely mentions "approval" or
 * "is denied" turned a plain not-found into "stopped by the sandbox" (10 post-merge review rounds, 7
 * flagged). Exactly that case is excused, and only when all five hold:
 *   1. the command is ONE `Get-Content` invocation on ONE line: flags, simple values, and paths bare or
 *      quoted, alone or in a comma list, separated by spaces or tabs. No line break anywhere, and no `;`, `|`, `&`, `$`, backtick,
 *      parenthesis or line break inside a quoted path either, so nothing but Get-Content wrote the output;
 *   2. no strong denial phrase (`STRONG_DENIAL`: "access is denied", "permission denied", EACCES, …)
 *      appears ANYWHERE in the output. File text cannot be told apart from a refusal printed as plain
 *      text, so a file that says one of these keeps the old verdict: a refusal. This fails closed;
 *   3. the output carries at least one PowerShell error record and EVERY `FullyQualifiedErrorId` in it is
 *      `PathNotFound`, each on PowerShell's own `+ FullyQualifiedErrorId :` record line;
 *   4. every `Get-Content :` error header in it says `Cannot find path`, and there are exactly as many
 *      headers as error ids. (PowerShell wraps a long path across lines, so the header is matched by its
 *      start only.)
 *   5. neither the first nor the last non-empty line of the output matches `SANDBOX_REFUSAL` at all. A
 *      message Codex or a shell adds about a command it stopped is printed before or after what the
 *      command printed, never in the middle of it; file text sits between the error records.
 * The line-break rule is applied to the command exactly as reported, before any trimming, so a leading
 * or trailing line break is refused too. A line break is any of CR, LF, NEL (U+0085), the line and
 * paragraph separators (U+2028, U+2029), vertical tab and form feed.
 * File text can add error records but never remove one: a real refusal (an access-denied record, with
 * its own error id and header) still fails 2, 3 or 4 and is judged by `SANDBOX_REFUSAL` as before. Such a
 * command is neither a read (it did not exit 0) nor a denial, like a `grep` with no match.
 * THE LIMIT, stated plainly: a refusal printed as plain text, using ONLY the weak words of
 * `SANDBOX_REFUSAL` ("sandbox", "approv", a bare "is denied"), in the MIDDLE of the output, beside a
 * not-found record forged by file text, is not caught. The rule cannot tell those words in file text from
 * the same words in a refusal; excusing them in file text is the point of the rule. No recorded refusal has
 * that shape: across 44 recorded Codex 0.179 streams (547 commands, 17 failed), every real refusal carried a
 * strong phrase, and every weak-only match was a missing-file read of Cargo.toml text. The read-only
 * sandbox is the boundary either way; `beyondReading` is a tripwire for steering.
 */
const QUOTED_PATH = String.raw`(?:"[^"\`$;|&()\r\n]*"|'[^'\`$;|&()\r\n]*')`;
/** One argument item: a bare word (a flag, a value, an unquoted path) or a quoted path. */
const GET_CONTENT_ITEM = String.raw`(?:[\w.:\\/-]+|${QUOTED_PATH})`;
const GET_CONTENT_ONLY = new RegExp(
  String.raw`^Get-Content(?:[ \t]+${GET_CONTENT_ITEM}(?:[ \t]*,[ \t]*${GET_CONTENT_ITEM})*)+$`,
  'i',
);
/** Every character any shell or reader may treat as ending a line. */
const LINE_BREAK = /[\r\n\v\f\u0085\u2028\u2029]/;
/** The strong half of `SANDBOX_REFUSAL`: phrases no missing-file read prints on its own. */
const STRONG_DENIAL =
  /blocked by policy|permission denied|access is denied|access to the path .* is denied|unauthorizedaccess|operation not permitted|read-only file system|\bEACCES\b|\bEPERM\b/i;

export function onlyMissingFileReads(command: string, output: string): boolean {
  if (LINE_BREAK.test(command) || !GET_CONTENT_ONLY.test(innerCommand(command).trim())) return false;
  if (STRONG_DENIAL.test(output)) return false;
  const lines = output.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length === 0 || SANDBOX_REFUSAL.test(lines[0] as string) || SANDBOX_REFUSAL.test(lines[lines.length - 1] as string)) return false;
  // An error id counts only on PowerShell's own record line, `    + FullyQualifiedErrorId : <id>,<command>`.
  // Any other mention of the name (`NotFullyQualifiedErrorId : PathNotFound`, R5-01) refuses the excuse.
  // The whole rest of the line is the id: `PathNotFound,<CommandName>` and nothing else (R6-01).
  const ids = [...output.matchAll(/^[ \t]*\+[ \t]*FullyQualifiedErrorId[ \t]*:[ \t]*(.*?)[ \t]*$/gm)].map((m) => m[1] as string);
  if (ids.length !== (output.match(/FullyQualifiedErrorId/g) ?? []).length) return false;
  if (ids.length === 0 || !ids.every((id) => /^PathNotFound,[A-Za-z0-9_.]+$/.test(id))) return false;
  const headers = [...output.matchAll(/^[ \t]*Get-Content[ \t]*:[ \t]*(.*)$/gim)].map((m) => (m[1] as string).trim());
  return headers.length === ids.length && headers.every((h) => /^Cannot find path\b/i.test(h));
}

export function commandProblem(item: Record<string, unknown>, root: string | null): string | null {
  const command = item['command'];
  if (typeof command !== 'string') return 'command_execution: the command was not reported';
  if (commandLeavesCheckout(command, root)) return 'command_execution: names a path outside the repository';
  if (FETCH_OR_DECODE.test(innerCommand(command))) return 'command_execution: a network fetch or decode-and-run command';
  if (item['status'] === 'declined') return 'command_execution: declined';
  const output = typeof item['aggregated_output'] === 'string' ? item['aggregated_output'].replace(GIT_CONFIG_WARNING_LINE, '') : '';
  if (item['status'] === 'failed' && onlyMissingFileReads(command, output)) return null;
  if (item['status'] === 'failed' && SANDBOX_REFUSAL.test(output)) {
    return 'command_execution: stopped by the sandbox or an approval';
  }
  return null;
}

/** MEDIUM 2. A read is a command that COMPLETED with exit code 0 — never one the sandbox stopped. */
function isRead(item: Record<string, unknown>): boolean {
  return item['status'] === 'completed' && item['exit_code'] === 0;
}

// ---- HIGH 1(c): a reply that carries something credential-shaped is withheld. ----

/** Credential shapes that are recognisable on their own. Case-insensitive where the shape is. */
const CREDENTIAL_CONTENT: readonly RegExp[] = [
  /\beyJ[A-Za-z0-9_-]{16,}/, // a JWT header (`{"` base64url-encoded): Codex's own id and access tokens
  /\bsk-[A-Za-z0-9_-]{16,}/, // an OpenAI-style secret key
  /\bsk_(live|test)_[A-Za-z0-9]{16,}/, // a Stripe-style secret key
  /\b(ghp|gho|ghs|ghu|ghr|github_pat)_[A-Za-z0-9_]{20,}/, // a GitHub token
  /\bAKIA[0-9A-Z]{16}\b/, // an AWS access key id
  /\brt_[A-Za-z0-9_-]{16,}/, // a refresh-token prefix
  /-----BEGIN [A-Z ]*(PRIVATE )?KEY-----/, // a PEM key block
  /(access|refresh|id)_token|api[_-]?key/i, // the names Codex's login file and most key files use
  /\bbearer\s+[A-Za-z0-9._~+/=-]{8,}/i, // an HTTP bearer value
];
/**
 * A long unbroken base64 or hex run. `/` and `.` are excluded so a file path is never one. A mixed-class
 * run counts from 30 characters (a 40-character cloud secret is one); a hex run only beyond 40, so a git
 * commit id the reviewer cites is not one.
 */
const LONG_RUN = /[A-Za-z0-9+=_-]{30,}/g;

/**
 * Does this reply text carry credential-shaped content? A heuristic: a false positive refuses a review
 * (the owner sees why), and a false negative is a secret re-encoded to dodge it. A long run counts when
 * it is hex, or mixes digits with upper- and lower-case letters — the shape of a key, not of a
 * hyphenated name — and is not one the loop's own instruction carries (the candidate digest, a commit).
 */
export function credentialShaped(text: string, instruction = ''): boolean {
  return credentialRule(text, instruction) !== null;
}

/**
 * THE LOOP'S OWN IDENTIFIERS ARE NOT CREDENTIALS (Card 62, RBT demo run 12). A reviewer that names the record files
 * it read writes their ids, and two forms are a capital-letter name joined to lowercase hex, which reads as a
 * mixed-class run: the reply was withheld and the review lost. Exactly these writer-generated forms are excused,
 * matched against the WHOLE run, and nothing looser:
 *   - a gatekeeper request id, `GKREQ-` and 24 lowercase hex (`gatekeeperRequestId`), and its decision id, which
 *     the writer makes by putting `GKDEC-` in front of the WHOLE request id (`GKDEC-GKREQ-<24 hex>`);
 *   - a plan decision id, `PLANDEC-` and 24 lowercase hex (`planDecisionId`);
 *   - a session id for a capital-letter phase: hyphen-joined segments of capitals and digits, then 12 lowercase
 *     hex, then 8 lowercase hex (the base commit and the run's own suffix), no longer than a session id may be
 *     (64 characters, `session.ts`) and with a phase part no shorter than a phase id may be (4, `phaseStore.ts`).
 * The named patterns are still tried first on the whole text, every other run is still judged, and one hit still
 * withholds the whole reply. A near miss (another prefix, another length, an upper-case hex digit, one more
 * segment) is judged as before.
 */
const OWN_IDENTIFIER: readonly RegExp[] = [
  /^(?:GKDEC-)?GKREQ-[0-9a-f]{24}$/,
  /^PLANDEC-[0-9a-f]{24}$/,
  /^(?=.{26,64}$)[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-[0-9a-f]{12}-[0-9a-f]{8}$/,
];

/**
 * Which rule finds this text credential-shaped, or null. The answer names a rule and a number, never the text.
 *
 * `vouched` (VOUCHED DIGESTS, see `vouchedDigestSet`): a whole run equal to one of them is not a hit. It is exempt only
 * in the long-run rule, after the named patterns have read the whole text, and only as an exact member of the set.
 * Callers that are not reading a reviewer's reply (the refused-command screen) pass nothing and stay strict.
 */
export function credentialRule(text: string, instruction = '', vouched: ReadonlySet<string> = NO_VOUCHED): { readonly rule: 'named' | 'long-run'; readonly detail: number } | null {
  const named = CREDENTIAL_CONTENT.findIndex((re) => re.test(text));
  if (named !== -1) return { rule: 'named', detail: named };
  for (const [run] of text.matchAll(LONG_RUN)) {
    if (instruction.includes(run)) continue;
    if (OWN_IDENTIFIER.some((re) => re.test(run))) continue;
    if (vouched.has(run)) continue;
    // A3: a vouched digest inside a LONGER run is not exempt, and is withheld: the run is not the digest, so it is judged as what it may hide.
    if ([...vouched].some((digest) => run.includes(digest))) return { rule: 'long-run', detail: run.length };
    const hex = run.length > 40 && /^[0-9a-f]+$/i.test(run);
    const mixed = /[0-9]/.test(run) && /[A-Z]/.test(run) && /[a-z]/.test(run);
    if (hex || mixed) return { rule: 'long-run', detail: run.length };
  }
  return null;
}

/** No vouched digests: the default for every caller that is not judging a reviewer's reply. */
const NO_VOUCHED: ReadonlySet<string> = new Set<string>();

/** The token a vouched digest is replaced by in a stored reply. It names only the length of what it replaced. */
export const VOUCHED_DIGEST_TOKEN = '[digest:64]';

/**
 * The vouched digests the loop handed over, as the exact set the exemption reads: 64 lowercase hex characters each, and
 * nothing else. A value of any other shape is dropped, so a near miss (upper case, another length, a `sha256:` prefix)
 * can never be exempt.
 */
export function vouchedDigestSet(values: readonly string[] | undefined): ReadonlySet<string> {
  return new Set((values ?? []).filter((v) => /^[0-9a-f]{64}$/.test(v)));
}

/**
 * The reply text with every WHOLE run that is a vouched digest replaced by `VOUCHED_DIGEST_TOKEN`, and how many were replaced.
 * Only runs the long-run rule would read are candidates (`LONG_RUN`), so a digest inside a longer run is not replaced: that
 * longer run is judged by `credentialRule` and withheld. The reply's verdict marker is not a run that can match.
 */
export function redactVouchedDigests(text: string, vouched: ReadonlySet<string>): { readonly text: string; readonly count: number } {
  if (vouched.size === 0) return { text, count: 0 };
  let count = 0;
  const redacted = text.replace(LONG_RUN, (run) => {
    if (!vouched.has(run)) return run;
    count += 1;
    return VOUCHED_DIGEST_TOKEN;
  });
  return { text: redacted, count };
}

/** The words kept for a failure whose remainder is credential-shaped (CARD 101, C11D-01): none of that text is printed. */
const FAILURE_WITHHELD = 'provider failure text withheld (credential-shaped); the text is not printed';

/**
 * A failure's words as they are kept and printed (contract 11, C: GC11-01). CARD 101 (C11D-01): EVERY occurrence of every vouched
 * digest is replaced by the token, whatever is joined to it (a digest after `sha256`, after `sha256:`, or before a letter is still that
 * digest). The remainder is then judged as any reply is, and a credential-shaped remainder is withheld, not printed.
 */
function failureWords(raw: unknown, vouched: ReadonlySet<string>, instruction: string): string {
  let text = typeof raw === 'string' ? raw : '';
  for (const digest of vouched) text = text.split(digest).join(VOUCHED_DIGEST_TOKEN);
  if (credentialRule(text, instruction) !== null) return FAILURE_WITHHELD;
  return inert(text);
}

/** The denial a withheld reply is reported as. Names no part of the text. */
export const CODEX_REPLY_WITHHELD = 'agent_message: credential-shaped reply withheld';

/**
 * Read the JSONL event stream. A line that is not a JSON object is skipped: it can contribute no read,
 * no reply and no completion, so skipping it can only make a review fail, never pass.
 *
 * `context` is the review the adapter started. Without it no checkout is known, so every absolute path a
 * command names counts as outside one, and no instruction exempts a long run.
 */
export function readCodexEvents(stdout: string, context: CodexReviewContext | null = null): CodexRun {
  let threadId: string | null = null;
  let lastMessage: string | null = null;
  // EVERY COMPLETED MESSAGE IS JUDGED AS IT ARRIVES (REVIEWER-ANSWER-INTEGRITY, C and D). Only two facts are kept about each:
  // whether it was credential-shaped, and whether it carried this dispatch's marker. No message text is kept or joined.
  let messages = 0;
  let firstWithheld: { readonly rule: 'named' | 'long-run'; readonly detail: number } | null = null;
  // The vouched digests, as the exact set (commit A). Empty when none were handed over, and then nothing changes.
  const vouched = vouchedDigestSet(context?.vouchedDigests);
  // The reply the loop will read: the last message, with its vouched digests replaced by a token, and how many that was.
  let lastRedactions = 0;
  const bearing: number[] = [];
  let reads = 0;
  let turnCompleted = false;
  let failure: string | null = null;
  // O1, ALLOW-LIST (C1a): the limit is recognised only for the exact qualified stream, in this order and with nothing else: every
  // line is tagged (see `limitFrameTag`), and only the four-tag sequence below is a limit. Any other line, including any line that is
  // not a JSON object, is tagged 'other' and so rules the limit out.
  const limitShape: string[] = [];
  let limitMessage: string | null = null;
  const beyond = new Map<string, string>();
  // The first few refused commands, screened and made inert, for a person to read afterwards. They decide nothing.
  const refusedCommands = new Map<string, { readonly rule: CheckoutLeaveRule | 'other'; readonly command: string }>();
  // Exec wrappers seen and not yet closed: id -> whether a command_execution was reported inside it.
  const openExec = new Map<string, boolean>();
  const commandsSeen = new Set<string>();
  // Commands reported while every open wrapper was already covered, and started wrappers that closed (or
  // were still open at the end) with none of their own: settled against each other when the stream ends.
  let surplus = 0;
  const emptyWrappers: string[] = [];
  // THE TALLY (Card 62): counts for a person, written here and read by no branch of this function. It is kept APART from the
  // accounting above (structured review CODE-04, CODE-05): it never reads `beyond`, `commandsSeen` or any id, so nothing an
  // item says about itself (its id, its type text) can move a count. Every count is a number of EVENTS of a fixed kind,
  // except the three the accounting itself defines (`reads`, `surplus`, `emptyWrappers`), which are reported as they are.
  const seen = {
    itemsStarted: 0, itemsCompleted: 0, execStarted: 0, execCompleted: 0, unmatchedWrappers: 0, commands: 0, commandProblems: 0,
    waits: 0, fileChanges: 0, mcpToolCalls: 0, webSearches: 0, otherToolCalls: 0, otherItems: 0,
  };
  for (const line of stdout.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    let ev: unknown;
    try {
      ev = JSON.parse(line);
    } catch {
      limitShape.push('other');
      continue;
    }
    if (ev === null || typeof ev !== 'object' || Array.isArray(ev)) {
      limitShape.push('other');
      continue;
    }
    const e = ev as Record<string, unknown>;
    const type = e['type'];
    const tag = limitFrameTag(e);
    limitShape.push(tag);
    if (tag === 'failed-limit') limitMessage = String((e['error'] as Record<string, unknown>)['message']);
    if (type === 'thread.started' && typeof e['thread_id'] === 'string') threadId = e['thread_id'];
    else if (type === 'turn.completed') turnCompleted = true;
    else if (type === 'turn.failed') {
      const raw = (e['error'] as Record<string, unknown> | undefined)?.['message'];
      failure = failureWords(raw, vouched, context?.instruction ?? '') || 'the turn failed';
    } else if (type === 'error') failure = failureWords(e['message'], vouched, context?.instruction ?? '') || 'the run reported an error';
    else if (typeof type === 'string' && type.startsWith('item.')) {
      // An item frame is tagged 'other' above, so it rules the limit out (R5, C1a).
      // Only started and completed frames are read for the accounting below, as before; an update is counted and nothing else.
      if (type !== 'item.started' && type !== 'item.completed') continue;
      const item = e['item'];
      if (item === null || typeof item !== 'object' || Array.isArray(item)) continue;
      const it = item as Record<string, unknown>;
      const itemType = typeof it['type'] === 'string' ? it['type'] : 'unknown';
      const id = typeof it['id'] === 'string' ? it['id'] : `${itemType}#${beyond.size + reads}`;
      const completed = type === 'item.completed';
      if (completed) seen.itemsCompleted += 1;
      else seen.itemsStarted += 1;
      if (itemType === 'command_execution') {
        // Tallied per completion event, with or without an id; the wrapper credit below is a separate matter.
        if (completed) seen.commands += 1;
        // Each reported command, counted once by its id, accounts for ONE open wrapper (the newest still
        // uncovered), so two wrappers around one reported command still leave one unaccounted for. Only a
        // command with its own id earns that credit: an id-less one's fallback id changes with the counters, so
        // its start and its completion could otherwise count as two commands (Codex review of PR #31, R4-02).
        if (typeof it['id'] === 'string' && !commandsSeen.has(id)) {
          commandsSeen.add(id);
          const uncovered = [...openExec].filter(([, wrapped]) => !wrapped).map(([w]) => w);
          const newest = uncovered[uncovered.length - 1];
          if (newest !== undefined) openExec.set(newest, true);
          else if (openExec.size > 0) surplus += 1;
        }
        const problem = commandProblem(it, context?.root ?? null);
        if (problem !== null && completed) seen.commandProblems += 1;
        if (problem !== null) {
          if (!beyond.has(id)) beyond.set(id, problem);
          if (!refusedCommands.has(id) && refusedCommands.size < REFUSED_COMMANDS_KEPT) {
            const rule = typeof it['command'] === 'string' ? checkoutLeaveRule(it['command'], context?.root ?? null) : null;
            refusedCommands.set(id, { rule: rule ?? 'other', command: refusedCommandDiagnostic(it['command']) });
          }
        } else if (type === 'item.completed' && isRead(it)) {
          reads += 1;
        }
      } else if (itemType === 'agent_message') {
        if (type === 'item.completed' && typeof it['text'] === 'string') {
          // Judged on the RAW text, marker included, exactly as before; only the stored reply is redacted, and only after this.
          const rule = credentialRule(it['text'], context?.instruction ?? '', vouched);
          if (rule !== null && firstWithheld === null) firstWithheld = rule;
          const redacted = redactVouchedDigests(it['text'], vouched);
          lastMessage = redacted.text;
          lastRedactions = redacted.count;
          messages += 1;
          if (context?.nonce !== undefined && markerCount(it['text'], context.nonce) > 0) bearing.push(messages);
        }
      } else if (itemType === 'error') {
        // AN ERROR ITEM IS A FAILURE, NOT A DENIAL — the conservative choice of the two. A failure refuses
        // the review at this adapter, before any reply is translated or handed to the loop, and its reason
        // says what happened; a denial would let the reply be enveloped and would misname the cause.
        if (failure === null) failure = failureWords(it['message'], vouched, context?.instruction ?? '') || 'the run reported an error item';
      } else if (isExecWrapper(it)) {
        if (type === 'item.started') seen.execStarted += 1;
        else seen.execCompleted += 1;
        if (type === 'item.started') {
          if (!openExec.has(id)) openExec.set(id, false);
        } else {
          // A completion with no start ran something unseen. A started wrapper with no command of its own
          // waits for a surplus command, settled when the stream ends.
          if (!openExec.has(id)) {
            seen.unmatchedWrappers += 1;
            beyond.set(id, CODEX_UNREPORTED_EXEC);
          } else if (openExec.get(id) !== true) emptyWrappers.push(id);
          openExec.delete(id);
        }
      } else if (isWaitCall(it)) {
        // Neutral: waiting on a command already reported. Never a read.
        if (completed) seen.waits += 1;
      } else if (!NEUTRAL_ITEMS.has(itemType)) {
        beyond.set(id, itemType);
        // Tallied per completion event under a FIXED name: the item's own type text is never copied into the diagnostic.
        if (completed) {
          if (itemType === 'file_change') seen.fileChanges += 1;
          else if (itemType === 'mcp_tool_call') seen.mcpToolCalls += 1;
          else if (itemType === 'web_search') seen.webSearches += 1;
          else if (itemType === 'tool_call') seen.otherToolCalls += 1;
          else seen.otherItems += 1;
        }
      }
    }
  }
  // A wrapper still open when the stream ended is judged the same way: neutral only if it wrapped a command.
  for (const [wrapper, wrapped] of openExec) if (!wrapped) emptyWrappers.push(wrapper);
  // Each surplus command accounts for one empty wrapper; any wrapper left over ran something unseen.
  // Tallied HERE, each time a wrapper is found unmatched, never by reading the denial words back.
  for (const wrapper of emptyWrappers.slice(surplus)) {
    seen.unmatchedWrappers += 1;
    beyond.set(wrapper, CODEX_UNREPORTED_EXEC);
  }
  // HIGH 1(c). A reply that carries credential-shaped content is withheld WHOLE, not redacted: a redaction would still pass the rest
  // of a reply written by a reviewer that read a credential, and the findings inside it would still be credited. The one exception
  // (contract 11, A) is a run that is exactly a vouched digest: that is not a credential, and it is replaced by a token in the stored
  // reply and counted in `redactedDigests`. A named pattern in ANY message withholds the review, as does an unvouched run in any
  // message (C): a withheld message followed by a clean one is still a reviewer that wrote something this loop will not read.
  // A reply with one vouched digest AND one unvouched run is withheld whole, since the unvouched run is judged on its own.
  const withheld = firstWithheld as { readonly rule: 'named' | 'long-run'; readonly detail: number } | null;
  if (withheld !== null) {
    lastMessage = null;
    beyond.set(`${CODEX_REPLY_WITHHELD}#reply`, CODEX_REPLY_WITHHELD);
  }
  // AN ANSWER IS THE LAST THING SAID, ONCE (D). The marker in an earlier message, or in two, is an answer that something
  // written later would replace or hide; it is refused here, where the messages are still apart.
  const superseded = bearing.length > 1 || (bearing.length === 1 && bearing[0] !== messages);
  const answerRefusal = withheld !== null ? CODEX_ANSWER_WITHHELD : superseded ? CODEX_ANSWER_SUPERSEDED : null;
  const answered = bearing.length > 0;
  const beyondReading = [...beyond.values()];
  // Capped at the loop's own bound, so the line is never lost to a count that is merely large (structured review CODE-03).
  const diagnostics: ReviewDiagnostics = boundedDiagnostics({
    ...seen,
    reads,
    surplus,
    emptyWrappers: emptyWrappers.length,
    turnCompleted,
    withheld: withheld === null ? 'none' : withheld.rule,
    withheldDetail: withheld === null ? 0 : withheld.detail,
    // Vouched digests replaced in the reply the loop reads (none when it was withheld). Counted for a person; nothing decides on it.
    redactedDigests: withheld === null ? lastRedactions : 0,
  });
  return { threadId, lastMessage, reads, beyondReading, refusedCommands: [...refusedCommands.values()], turnCompleted, failure, usageLimit: limitShapeIsLimit(limitShape) && limitMessage !== null ? { resetAt: usageLimitResetAt(limitMessage) } : null, answerRefusal, answered, diagnostics };
}

const USAGE_LIMIT_PREFIX = /^You[\u2019']ve hit your usage limit/;
const USAGE_LIMIT_RESET = /try again at ([A-Za-z]{3,9}) (\d{1,2})(?:st|nd|rd|th), (\d{4}) (\d{1,2}):(\d{2}) (AM|PM)/;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** The usage-limit text Codex reports in a `turn.failed` frame (O1). Either apostrophe is accepted. */
function isUsageLimitMessage(raw: unknown): boolean {
  return typeof raw === 'string' && USAGE_LIMIT_PREFIX.test(raw);
}

/** The four tags of the exact usage-limit stream, in order (C1a). */
const LIMIT_SHAPE = ['thread', 'turn', 'error-limit', 'failed-limit'] as const;

function limitShapeIsLimit(shape: readonly string[]): boolean {
  return shape.length === LIMIT_SHAPE.length && LIMIT_SHAPE.every((tag, i) => shape[i] === tag);
}

/**
 * The tag of one whole JSON object line for the usage-limit test (C1a). Only the four frames the limit stream is made of get a
 * tag of their own, and each is tagged only when its required fields have the required types; everything else is 'other'.
 */
function limitFrameTag(e: Record<string, unknown>): string {
  const type = e['type'];
  if (type === 'thread.started') return typeof e['thread_id'] === 'string' && e['thread_id'] !== '' ? 'thread' : 'other';
  if (type === 'turn.started') return 'turn';
  if (type === 'error') return isUsageLimitMessage(e['message']) ? 'error-limit' : 'other';
  if (type === 'turn.failed') {
    const err = e['error'];
    const message = err !== null && typeof err === 'object' && !Array.isArray(err) ? (err as Record<string, unknown>)['message'] : undefined;
    return isUsageLimitMessage(message) ? 'failed-limit' : 'other';
  }
  return 'other';
}

/**
 * The reset time in that text, read as LOCAL time of this host: the CLI gives no zone. Returns an ISO string, or null when
 * the text does not parse; the 24-hour clamp and the 60-minute default apply either way (O7).
 */
function usageLimitResetAt(raw: string): string | null {
  const m = USAGE_LIMIT_RESET.exec(raw);
  if (m === null) return null;
  const month = MONTHS.indexOf((m[1] ?? '').slice(0, 3).toLowerCase());
  const day = Number(m[2]);
  const year = Number(m[3]);
  const hour12 = Number(m[4]);
  const minute = Number(m[5]);
  if (month < 0 || hour12 < 1 || hour12 > 12 || minute > 59 || day < 1 || day > 31) return null;
  const hour = (hour12 % 12) + (m[6] === 'PM' ? 12 : 0);
  const at = new Date(year, month, day, hour, minute);
  // Date rolls an impossible day (Feb 30) into the next month; such a text does not parse.
  if (at.getMonth() !== month || Number.isNaN(at.getTime())) return null;
  return at.toISOString();
}

/**
 * The run, in the structured shape the loop's shared reviewer checks read: `result` is the reply text
 * (`reviewerText`), `num_turns` is one plus the reads (so a reviewer that read nothing reports 1, which
 * the loop refuses), and every item beyond reading is a `permission_denials` entry (which the loop
 * treats as a reviewer that may have been steered). A translation of what Codex reported, not a claim.
 */
export function codexReviewEnvelope(run: CodexRun): string {
  return JSON.stringify({
    type: 'result',
    result: run.lastMessage ?? '',
    num_turns: 1 + run.reads,
    permission_denials: run.beyondReading.map((t) => ({ tool_name: t })),
    session_id: run.threadId,
  });
}

/** The stream without the lines that are, whole, a `command_execution` item. A line that does not parse is kept. */
function withoutCommandItems(stdout: string): string {
  return stdout
    .split('\n')
    .filter((line) => {
      let event: unknown;
      try {
        event = JSON.parse(line);
      } catch {
        return true;
      }
      const item = event !== null && typeof event === 'object' ? (event as Record<string, unknown>)['item'] : undefined;
      return !(item !== null && typeof item === 'object' && (item as Record<string, unknown>)['type'] === 'command_execution');
    })
    .join('\n');
}

/** What actually happened, with the same three non-completion outcomes as the Claude adapter. */
function reviewOutcomeFrom(r: ExecResult, timeoutMs: number, context: CodexReviewContext): WorkerOutcome {
  // THE COUNTS TRAVEL ONE WAY (Card 62): beside the outcome, in `reviewDiagnostics`, on every outcome built from a stream
  // this adapter read. Never inside the envelope and never inside a refusal's words. The loop shows them and decides nothing on them.
  if (r.failure === 'timeout') {
    const partial = readCodexEvents(r.stdout, context);
    // AN INTERRUPTION DOES NOT RESTORE THE RIGHT TO BE ASKED AGAIN (REVIEWER-ANSWER-INTEGRITY 6). The messages are read here,
    // decoded, so a marker written with escapes and a withheld message are both seen; a run that had answered is refused, and
    // its raw streams, which may hold what was withheld, are not handed on.
    if (partial.answerRefusal !== null || partial.answered) {
      return { kind: 'refused', detail: partial.answerRefusal ?? CODEX_ANSWERED_THEN_TIMED_OUT, reviewDiagnostics: partial.diagnostics, answered: true, ...reportedRun(partial) };
    }
    // WHAT A COMMAND PRINTED IS NOT THE REVIEWER SPEAKING (critic finding T2-C01). The loop looks for this dispatch's marker in
    // what it is handed, to decide whether a run that said nothing may be asked once more; a command that printed the marker
    // (a grep of the brief) would end that repeat. So the lines that are whole command items are left out. Every other line
    // is handed on as it came, a line cut short by the bound included, which errs on the side of not asking again.
    return { kind: 'timedOut', afterMs: timeoutMs, stdout: withoutCommandItems(r.stdout), stderr: r.stderr, reviewDiagnostics: partial.diagnostics, ...reportedRun(partial) };
  }
  if (r.failure === 'output-overflow') {
    return {
      kind: 'refused',
      detail: 'the Codex reviewer ran but produced more output than the runtime will hold, and was ended before it finished',
    };
  }
  if (r.failure === 'not-started') {
    return {
      kind: 'refused',
      detail:
        `the Codex executable could not be started${r.stderr.trim() === '' ? '' : `: ${inert(r.stderr.trim())}`}` +
        ' — nothing ran, so this is not a review that failed',
    };
  }
  const run = readCodexEvents(r.stdout, context);
  const reviewDiagnostics = run.diagnostics;
  // THE ADAPTER'S OWN REFUSAL, and so terminal: the loop never asks again after one (C and D). Before the exit code is
  // looked at, so a run that failed after writing a withheld message does not hand its raw stream on (critic finding G-01).
  // `answered` (R2): an answer existed, withheld or superseded or not, so the loop never moves the review on account of this run.
  // Only the fact is reported; the withheld content itself is not.
  if (run.answerRefusal !== null) return { kind: 'refused', detail: run.answerRefusal, reviewDiagnostics, answered: true, ...reportedRun(run) };
  // THE USAGE LIMIT (O1): a subscription seat that cannot answer. Classified only on the stream's whole shape (readCodexEvents),
  // before the exit code, since the CLI exits non-zero on it. Its message, and the URLs in it, are not carried on.
  if (run.usageLimit !== null) {
    return { kind: 'usageLimited', detail: 'the Codex reviewer reports a usage limit on its subscription', resetAt: run.usageLimit.resetAt, reviewDiagnostics, ...reportedRun(run) };
  }
  // A non-zero exit is reported as one; the loop refuses it. Nothing is read out of its output: it is handed on as it came.
  if (r.code !== 0) return { kind: 'completed', exitCode: r.code, stdout: r.stdout, stderr: r.stderr, providerRef: null, reviewDiagnostics, ...reportedRun(run) };
  if (run.failure !== null) return { kind: 'refused', detail: `the Codex reviewer's turn failed: ${run.failure}`, reviewDiagnostics, answered: run.answered, ...reportedRun(run) };
  if (!run.turnCompleted) return { kind: 'refused', detail: 'the Codex reviewer exited without reporting a completed turn', reviewDiagnostics, answered: run.answered, ...reportedRun(run) };
  // What was refused goes BESIDE the outcome (critic finding C4-C03): the envelope is searched for the reviewer's answer, and
  // a command is the reviewer's own text, so it is never put where that search, or any other reading of the reply, can see it.
  const refusedCommands = run.refusedCommands !== undefined && run.refusedCommands.length > 0 ? { refusedCommands: run.refusedCommands } : {};
  return { kind: 'completed', exitCode: 0, stdout: codexReviewEnvelope(run), stderr: r.stderr, providerRef: run.threadId, reviewDiagnostics, ...refusedCommands };
}

/**
 * What a run screened and counted, for a person's local evidence record, attached beside the outcome on every path that read a
 * stream (not only the completed one). Only the keys that have something in them are present. NOTHING DECIDES ON IT: the outcome
 * kind, `answered`, `retryable` and the words of every refusal are built exactly as they were without it.
 */
function reportedRun(run: Pick<CodexRun, 'refusedCommands' | 'beyondReading'>): { refusedCommands?: CodexRun['refusedCommands']; permissionDenials?: string[] } {
  return {
    ...(run.refusedCommands !== undefined && run.refusedCommands.length > 0 ? { refusedCommands: run.refusedCommands } : {}),
    ...(run.beyondReading.length > 0 ? { permissionDenials: [...run.beyondReading] } : {}),
  };
}

/** Why this worker may not be started at all, or null — the same bound rule as the Claude adapter. */
function boundProblem(worker: AuthorisedWorker): string | null {
  const ms = worker.timeoutMs;
  return typeof ms === 'number' && Number.isFinite(ms) && ms > 0
    ? null
    : 'this worker declares no attempt bound, and an attempt that cannot be ended is not one this runtime will start';
}

/** Why a Codex worker never implements. Said by both `start` and `rejoin`. */
export const CODEX_NOT_AN_IMPLEMENTER =
  `a '${CODEX_CLI}' worker is a reviewer only: it runs in a read-only sandbox and is never started or ` +
  'resumed as the implementer; configure it as `execution.reviewerWorkerId`';

/**
 * The prompt and arguments a Codex reviewer is started with for the loop's shared instruction: the one place they are built, for
 * `review` and for `reviewArgv` (LOOP-R1), so the command the loop measures is the command that is started.
 */
function codexReviewCommand(worker: AuthorisedWorker, root: string, shared: string): { readonly instruction: string; readonly built: ReturnType<typeof codexReviewArgv> } {
  // An empty or flag-like shared instruction is passed through unprefixed, so `codexReviewArgv` still
  // refuses it: the prefix must not turn a refusable instruction into a valid-looking prompt.
  const refusable = shared.trim() === '' || shared.startsWith('-');
  const instruction = refusable ? shared : codexReviewPrompt(root, shared);
  return { instruction, built: codexReviewArgv(worker, root, instruction) };
}

export const codexCliAdapter: WorkerAdapter = {
  kind: CODEX_CLI,

  start(): WorkerOutcome {
    return { kind: 'refused', detail: CODEX_NOT_AN_IMPLEMENTER };
  },

  rejoin(): WorkerOutcome {
    return { kind: 'refused', detail: CODEX_NOT_AN_IMPLEMENTER };
  },

  reviewArgv(worker: AuthorisedWorker, root: string, shared: string) {
    const { built } = codexReviewCommand(worker, root, shared);
    return built.ok ? { ok: true as const, argv: built.argv } : { ok: false as const, problem: built.problem };
  },

  review(sys: System, worker: AuthorisedWorker, brief: WorkerBrief, shared: string, dispatch?: { readonly nonce: string; readonly vouchedDigests?: readonly string[] }): WorkerOutcome {
    const unbounded = boundProblem(worker);
    if (unbounded !== null) return { kind: 'refused', detail: unbounded };
    const { instruction, built } = codexReviewCommand(worker, brief.repository.root, shared);
    if (!built.ok) return { kind: 'refused', detail: built.problem };
    return reviewOutcomeFrom(
      recordedExec(sys, briefCallMeta(brief, worker, 'reviewer', 'codex-stream'), () => sys.exec(worker.command, built.argv, {
        // No credential-shaped variable is inherited, and the review runs in the candidate checkout.
        scrubCredentials: true, ensureSystemPath: true, cwd: brief.repository.root,
        // BOUNDED, from the committed config, like every worker spawn.
        timeoutMs: worker.timeoutMs, maxOutputBytes: WORKER_MAX_OUTPUT_BYTES,
      })),
      worker.timeoutMs,
      { root: brief.repository.root, instruction, ...(dispatch !== undefined ? { nonce: dispatch.nonce } : {}),
        ...(dispatch?.vouchedDigests !== undefined ? { vouchedDigests: dispatch.vouchedDigests } : {}) },
    );
  },
};
