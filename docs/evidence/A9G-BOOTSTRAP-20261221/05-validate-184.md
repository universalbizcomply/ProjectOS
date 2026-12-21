# Evidence: Rust 1.96.1 and `npm run validate` 184/184 (issue #14, item 2)

Date: 21 December 2026. Machine: A9G. Approval: Murad, issue #14 Instruction 1, item 2.

## Toolchain

- rustup-init (x86_64-pc-windows-msvc) from `static.rust-lang.org`, SHA-256 matched the published
  `.sha256` (`0dc87b51…303876b`). Rustup's Windows installer carries no Authenticode signature (`NotSigned`), so the checksum is the check.
- `rustup-init.exe -y --default-toolchain 1.96.1 --profile minimal -c rustfmt -c clippy --default-host x86_64-pc-windows-msvc`
- In the repo: `rustup show active-toolchain` → `1.96.1-x86_64-pc-windows-msvc (overridden by 'E:\ProjectOS\rust-toolchain.toml')`;
  `cargo 1.96.1`, `rustc 1.96.1`, `clippy 0.1.96`, `rustfmt 1.9.0-stable`. A scratch `cargo new` + `cargo run`
  linked with the installed VS Build Tools 2026 and printed `Hello, world!`.

## The crate cache (why run 3 still failed)

The Rust validators run cargo with `--offline` (37 call sites in `projectos/validators`). On a fresh machine
the cache is empty, so run 3 failed with `error: no matching package named 'sha2' found`.

`cargo fetch` was run in every folder with a committed `Cargo.lock` (40):
- 29 fetched with `--locked`.
- 11 refused with `--locked` because their lockfiles lag their manifests: `control-center/src-tauri` and
  `host/{canonical-installation-identity-writer, crypto, elevated-installer-composition, project-registry,
  shared-host-runtime, windows-crypto-adapter, windows-host-capability-preflight, windows-master-key-composition,
  windows-service-identity-proof-runner, windows-service-installation-contract}`. The lag is missing local path
  crates (`projectos-host-authority`, `projectos-packaged-runtime-contract`, `projectos-host-gatekeeper-attestation`)
  plus some unpinned registry entries (several `windows-sys` versions). They were fetched without `--locked`, and
  then **every lockfile was restored to its committed bytes** (`git checkout --`). The tree was clean afterwards.
  Refreshing those lockfiles is a separate change, not made here.
- Cache size after: ~736 MB under `%USERPROFILE%\.cargo\registry`.

## Result

Run 4, main at `18399cf3`:

```
validate-all: 184 registered module(s), 184 PASS, 0 FAIL, 2 retired
validate-all: ALL PASS
```

All 35 `val-cd-b4-*` validators pass, as do the other Windows host and runtime validators. **No code was changed
to make any validator pass.** The tree was clean after the run. Log:
[`raw/validate-run4-rust-crate-cache.log`](raw/validate-run4-rust-crate-cache.log).
