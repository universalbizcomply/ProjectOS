# 08: Gemini seat, now Antigravity CLI

Murad's approvals on 21 December 2026, in order:
1. "complete separate Gemini CLI"
2. after the refusal below: "approve installing Antigravity CLI as the Gemini seat"

## Gemini CLI: installed, refused by Google

- `@google/gemini-cli` **0.74.1** (latest stable on npm) was installed to a fixed prefix,
  `C:\Users\Murad\.local\share\gemini-cli\`. `npm audit signatures`: 5 packages with verified registry signatures and 1 verified attestation.
  npm 11 blocked the install script of `@github/keytar` (OS keychain helper), and it was not approved.
- Sign-in used "Sign in with Google" (`security.auth.selectedType: oauth-personal`). No `GEMINI_*` / `GOOGLE_*` key is in the environment.
  The browser sign-in completed.
- The first headless call was refused by Google's service ([`raw/gemini-cli-0.74.1-individual-refused.txt`](raw/gemini-cli-0.74.1-individual-refused.txt)):
  "This client is no longer supported for Gemini Code Assist for individuals. To continue using Gemini, please migrate to
  the Antigravity suite of products". Since 18 June 2026 Gemini CLI serves only Cloud projects, Enterprise licences and API keys,
  so it cannot be a subscription seat. Escalated to Murad, who approved Antigravity CLI instead.

The Gemini CLI install is left in place, unused. Its cached Google token stays on the A9G (`%USERPROFILE%\.gemini\`) and is never
committed; Murad may delete it.

## Antigravity CLI: the Gemini seat

| | |
|---|---|
| Version | **1.6.1** (`agy --version`) |
| Path | `C:\Users\Murad\AppData\Local\agy\bin\agy.exe` (the installer's own default; not on PATH) |
| Source | Google's updater manifest `…/manifests/windows_amd64.json` → `storage.googleapis.com/antigravity-public/antigravity-cli/1.6.1-…/windows-x64/cli_windows_x64.exe` |
| Integrity | SHA-512 equals the manifest's; Authenticode **Valid**, signer **Google LLC** |
| Sign-in | `agy login` → Google account on **Google AI Pro** (subscription). No API key |
| Quota (`agy usage`) | Gemini models and Claude/GPT models: weekly and five-hour limits, all 100% remaining after the test |

The official `install.ps1` was read before use. It does the same download and SHA-512 check, then runs `agy install` to edit PATH.
These steps were done by hand, with an Authenticode check added. The PATH step was skipped, as for the other seat CLIs.

Headless proof ([`raw/antigravity-seat-plain.json`](raw/antigravity-seat-plain.json), conversation id removed):
`agy -p "Reply with exactly: AGY SEAT OK" --output-format json --print-timeout 300s` → exit 0, `status: SUCCESS`, response
`AGY SEAT OK`, 1 turn, 12,584 tokens.

## Not yet

- **No ProjectOS adapter or worker for Antigravity.** The loop knows `claude-code-cli`, `codex-cli` and `codex-implementer` only. Adding
  an `antigravity-cli` kind is code and a role decision, so it waits for an instruction.
- **The binary updates itself in the background.** A worker would need to pin or record the version on each run.
