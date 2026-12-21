# ProjectOS — A9G bootstrap (21 December 2026)

Murad is starting ProjectOS fresh on his A9G computer (it previously ran from a laptop) and will use Claude Code in VS Code to follow the plan. The system evolves from there.

Updated 21 December 2026 with the steps the first A9G session found missing (issue #14, item 5). Evidence: `docs/evidence/A9G-BOOTSTRAP-20261221/`.

## On the A9G, in order

### 1. Prerequisites
- Git, Node 24 (`>=24.14.1 <25`; the A9G has 24.21.0), VS Code.
- Visual Studio Build Tools with the C++ tools and a Windows SDK (the A9G has Build Tools 2026 18.10.3, SDK 10.0.26100). The Rust toolchain is `x86_64-pc-windows-msvc` and links with them.

### 2. Clone fresh, with line endings left alone
```
git clone https://github.com/universalbizcomply/ProjectOS.git E:\ProjectOS
cd E:\ProjectOS
git config --local core.autocrlf false
git rm -rq --cached . && git reset -q --hard
```
**Why:** the A9G's git has a system-wide `core.autocrlf=true`, which rewrites every LF file to CRLF on checkout. Validators that hash committed bytes or match source with `\n` then fail, for example `validate-v3.2-ai-provider-independence` (master plan not byte-unchanged) and `val-projectos-packaged-runtime-contract1a` (checksum file digest). This fix, with step 3, took the first run from 144/184 to 154/184. The two commands after the config line re-check out the tree with its committed bytes. Only do this on a clean tree.

Do not copy the laptop folder: git is the source of truth. Uncommitted laptop work, if any matters, gets committed/pushed from the laptop first or deliberately abandoned.

### 3. Dependencies, in this order
Each package has its own lockfile; `npm ci` in each. npm 11 skips dependency install scripts by default (esbuild's postinstall). That is fine: esbuild runs from its platform package.
```
cd projectos/core           && npm ci && npm run build
cd ../agent                 && npm ci && npm run build
cd ../bridge/daemon         && npm ci && npm run build
cd ../../control-center     && npm ci && npm run build
```
- **core before agent:** agent links `@projectos/core` (`file:../core`) and needs its build output.
- **bridge/daemon before Control Center:** Control Center links `@projectos/bridge-daemon` (`file:../bridge/daemon`); without its `dist`, the Control Center build fails with `TS2307: Cannot find module '@projectos/bridge-daemon'`.
- The Control Center build produces `projectos/control-center/dist/assets`, which `validate-desktop-e2e` needs.

### 4. Rust 1.96.1 (pinned by `rust-toolchain.toml`)
- Download `https://static.rust-lang.org/rustup/dist/x86_64-pc-windows-msvc/rustup-init.exe` and check it against the `.sha256` published beside it (rustup's Windows installer is not Authenticode-signed; the checksum is the check).
- `rustup-init.exe -y --default-toolchain 1.96.1 --profile minimal -c rustfmt -c clippy --default-host x86_64-pc-windows-msvc`
- Check: `rustup show active-toolchain` in the repo → `1.96.1-x86_64-pc-windows-msvc (overridden by '…\rust-toolchain.toml')`.
- **Prefetch crates.** The Rust validators run cargo with `--offline`. A fresh machine has an empty crate cache, so they fail with `no matching package named 'sha2' found`. For every committed `Cargo.lock` (40 workspaces), run `cargo fetch` in its folder: `--locked` works for 29. The other 11 have lockfiles that lag their manifests (missing local path crates and some `windows-sys` entries), so run plain `cargo fetch` there and then `git checkout -- <that Cargo.lock>` to restore the committed bytes. The cache stays filled either way (about 736 MB).

### 5. Health check
`npm run validate` from root. Green = governance core healthy on this machine. A full run takes about 17 minutes, and longer on the first Rust build. The suite exits 1 on any failure.

### 6. Standalone seat CLIs (fixed paths, never VS Code extension folders)
Extension folders (`…\.vscode\extensions\<publisher>.<name>-<version>-win32-x64\…`) change path on every update, so seats must not point there.
- **Claude Code:** read `https://claude.ai/install.ps1` first, then run it with the `stable` channel. It verifies the binary's SHA-256 against the release manifest and installs `C:\Users\Murad\.local\bin\claude.exe`. That folder is not on PATH; the worker config uses the absolute path.
- **Codex:** from the GitHub release (`openai/codex`, latest stable), download `codex-package-x86_64-pc-windows-msvc.tar.gz`, check its SHA-256 against the release digest, and extract it whole to `C:\Users\Murad\.local\share\codex\`. The command is `C:\Users\Murad\.local\share\codex\bin\codex.exe`. Keep the package layout: `codex-resources\codex-command-runner.exe` and `codex-windows-sandbox-setup.exe` are needed by the elevated sandbox. Not `npm install -g @openai/codex`: that is a `.cmd` shim, which the adapters cannot spawn directly.
- **Gemini seat: Antigravity CLI, not Gemini CLI.** Since 18 June 2026 Gemini CLI refuses personal Google accounts, including Google AI Pro ("This client is no longer supported for Gemini Code Assist for individuals"). Its remaining routes are a Cloud project, an Enterprise licence or an API key, which are all outside the subscription rule. Install Antigravity CLI instead. Read `https://antigravity.google/cli/install.ps1` first. It reads a manifest from Google's updater, downloads `agy.exe` and checks its SHA-512 against the manifest. Do those steps by hand, check `Get-AuthenticodeSignature` reports `Valid` with signer Google LLC, and place the binary at `C:\Users\Murad\AppData\Local\agy\bin\agy.exe`. Sign in with `agy login`, which opens the browser. `winget install Google.AntigravityCLI` is the same Google-published package. The binary updates itself in the background, so record `agy --version` after each run that matters.
- Sign-in stays on subscriptions: `claude auth status` → `authMethod: claude.ai`; `codex login status` → `Logged in using ChatGPT`. No `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` in the environment. Antigravity: `agy login` reports the Google plan (Google AI Pro), and `agy usage` shows the weekly and five-hour quotas. No `GEMINI_API_KEY` / `GOOGLE_API_KEY` in the environment.

### 7. Verify seats headless
Claude Code and Codex answer from the command line on subscription sign-in, using the adapters' exact argv (`projectos/agent/src/loop/adapters/`):
- Do not use `claude --bare`: it reads only `ANTHROPIC_API_KEY` / `apiKeyHelper`, never the OAuth login. Use `--setting-sources project` + `--strict-mcp-config`.
- Ignore `total_cost_usd`: it is a list-price estimate even on a subscription. Count tokens and turns.
- The Codex reviewer's shell starts in `C:\` under the elevated Windows sandbox, so the adapter's prompt asks for full paths.
- Antigravity answers headless with `agy -p "<prompt>" --output-format json --print-timeout 300s`. It returns `status`, `response`, `num_turns` and `usage` tokens. There is no ProjectOS adapter for it yet, so it is a seat but not a worker.

### 8. GitHub CLI
`gh auth login -h github.com -p https --git-protocol https -w`: Murad approves the one-time code at `https://github.com/login/device`. Needed for PRs, merges and issue #14.

### 9. Coordination
Read issue #14 (Ronnie ↔ Claude Code, Murad approves only) at the start of every session; protocol in `docs/coordination-protocol.md`, state in `.projectops/coordination-status.md`.

### 10. Backup proof
Fresh-clone OPSoft, restore data from Drive, run it once.

## First prompt to give Claude Code in VS Code
"Read docs/execution-plan.md and docs/architecture-blueprint.md in full. You are the implementer seat in ProjectOS: I (Murad) hold protected actions — phase closure, secrets, payments, production deploys, real client messages. Work in governed phases: prompt → implement → local validate → evidence pack → gatekeeper review → my approval. Subscription seats only, no metered API, no local models yet. Decision inbox is plain English: Approve / Not approve / Feedback. RBT Systems is the test project; JD Testing runs on its built-in AI for now and joins later as a client on its S23+. Read issue #14 and `.projectops/coordination-status.md` for the current state and pending instructions. Start by confirming the repo validates on this machine and reporting anything that differs from the plan."
