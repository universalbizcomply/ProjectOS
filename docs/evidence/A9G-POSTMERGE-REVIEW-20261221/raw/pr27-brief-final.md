# Brief: PR #27, refresh the 11 Cargo.lock files that lagged their manifests

Approved by the owner (Murad), 21 December 2026, as a governed phase.

Acceptance criteria:
1. Only `Cargo.lock` files change, plus the evidence note and the status file. No `Cargo.toml` and no Rust source.
2. Each lockfile gains exactly the entries its `Cargo.toml` (and its path dependencies' manifests) already require. No existing package version changes: this is a sync, not `cargo update`.
3. Every registry package that is added comes from crates.io with a checksum, at a version already locked elsewhere in the repository (`projectos/control-center/src-tauri/Cargo.lock`).
4. `projectos/control-center/src-tauri/Cargo.lock` and `projectos/host/shared-host-runtime/Cargo.lock` gain no `tauri` package where `validate-shared-runtime-no-tauri.cjs` forbids one. The lockfile of `projectos/host/windows-service-identity-proof` (the crate `val-windows-service-identity-proof-3kideb.cjs` allowlists) is unchanged. The separate `-runner` crate's lockfile may gain only what its manifest's path dependencies require.
5. The evidence note `docs/evidence/CARGO-LOCK-REFRESH-20261221/README.md` matches the diff exactly. No secrets, credentials, e-mail addresses, account identifiers or client data appear anywhere. The owner is named "Murad" throughout this repository's committed protocol, status and evidence documents; that is the project's convention for attributing approvals, not leaked personal data.
