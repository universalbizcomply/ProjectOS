# Cargo.lock refresh, 21 December 2026

Approved by Murad on 21 December 2026: "refresh 11 Rust lockfiles … in a governed phase".

## Why

11 of the 40 committed `Cargo.lock` files did not match their `Cargo.toml`. `cargo metadata --locked --offline` refused them, because a manifest had gained a dependency that its lockfile never recorded. The Rust validators run cargo `--offline` without `--locked`, so they passed. But any `--locked` build failed, and the A9G crate prefetch had to run unlocked for these 11 (see `A9G-BOOTSTRAP-20261221/05-validate-184.md`).

## What

For each of the 11 crates, `cargo metadata --offline --format-version 1` was run once. Cargo wrote only the entries the manifests already require; no `cargo update` was run, and no existing version moved. Afterwards `cargo metadata --locked --offline` passes for all 11, and for all 40 lockfiles.

| Crate | Added |
|---|---|
| `control-center/src-tauri` | path crates `projectos-host-gatekeeper-attestation`, `-windows-acl-policy`, `-windows-activation-plan` |
| `host/canonical-installation-identity-writer`, `crypto`, `elevated-installer-composition`, `project-registry`, `shared-host-runtime`, `windows-crypto-adapter`, `windows-host-capability-preflight`, `windows-service-installation-contract` | path crate `projectos-host-authority` |
| `host/windows-service-identity-proof-runner` | path crate `projectos-host-gatekeeper-attestation` |
| `host/windows-master-key-composition` | path crates `projectos-host-authority`, `projectos-windows-runtime-primitives`; registry crates `windows` 0.61.3 and its family (`windows-core` 0.61.2, `-future` 0.2.1, `-collections` 0.2.0, `-result` 0.3.4, `-strings` 0.4.2, `-link` 0.1.3, `-implement`, `-interface`, `-numerics`, `-threading`); one `windows-sys` line dropped from a dependency list |

All 11 registry crates come from `crates.io` with checksums. Every one of them is already locked at the same version in `control-center/src-tauri/Cargo.lock`, so no new crate version enters the repository.

## Proof

- `cargo metadata --locked --offline`: 40 of 40 lockfiles pass (before the refresh: 29 of 40).
- Full `npm run validate` and test counts at the PR head: in the PR body.
