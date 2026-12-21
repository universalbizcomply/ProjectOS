# Cargo.lock refresh, 21 December 2026

Approved by Murad on 21 December 2026: "refresh 11 Rust lockfiles … in a governed phase".

## Why

11 of the 40 committed `Cargo.lock` files did not match their `Cargo.toml`. `cargo metadata --locked --offline` refused them, because a manifest had gained a dependency that its lockfile never recorded. The Rust validators run cargo `--offline` without `--locked`, so they passed. But any `--locked` build failed, and the A9G crate prefetch had to run unlocked for these 11 (see `A9G-BOOTSTRAP-20261221/05-validate-184.md`).

## What

For each of the 11 crates, `cargo metadata --offline --format-version 1` was run once. Cargo wrote only the entries the manifests already require; no `cargo update` was run, and no existing version moved. Afterwards `cargo metadata --locked --offline` passes for all 11, and for all 40 lockfiles.

Each new `[[package]]` entry brings its own dependency list. Existing entries gain the dependency references their manifests
now declare. Counts are from `git diff` of each lockfile (the merge of PR #27 is `ea105cf8`; its parent on main is `2052d024`):

| Crate | New `[[package]]` entries | Dependency-reference lines added / removed |
|---|---|---|
| `control-center/src-tauri` | path crates `projectos-host-gatekeeper-attestation`, `-windows-acl-policy`, `-windows-activation-plan` | 14 / 0 (includes `projectos-host-identity` on `-windows-service-identity-proof`, and the three new crates on the entries that use them) |
| `host/crypto`, `windows-crypto-adapter`, `windows-host-capability-preflight`, `windows-service-installation-contract` | path crate `projectos-host-authority` | 1 / 0 each (`projectos-host-authority` on `projectos-host-core`) |
| `host/canonical-installation-identity-writer`, `elevated-installer-composition`, `project-registry`, `shared-host-runtime` | path crate `projectos-packaged-runtime-contract` | 1 / 0 each |
| `host/windows-service-identity-proof-runner` | path crate `projectos-host-gatekeeper-attestation` (reached through `windows-local-ipc`) | 8 / 0 (includes `projectos-host-windows-acl-policy`, `-windows-activation-plan` and `-gatekeeper-attestation` on existing entries) |
| `host/windows-master-key-composition` | path crates `projectos-host-authority`, `projectos-windows-runtime-primitives`; registry crates `windows` 0.61.3 and its family (`windows-core` 0.61.2, `-future` 0.2.1, `-collections` 0.2.0, `-result` 0.3.4, `-strings` 0.4.2, `-link` 0.1.3, `-implement`, `-interface`, `-numerics`, `-threading`) | 28 / 1 (the one removed line is `windows-sys` from `projectos-host-windows-master-key-source`, which now names `projectos-windows-runtime-primitives` in its place; `windows` is a dependency of the new `projectos-windows-runtime-primitives` entry) |

The complete list for any crate: `git diff 2052d024 ea105cf8 -- projectos/<crate>/Cargo.lock`.

All 11 registry crates come from `crates.io` with checksums. Every one of them is already locked at the same version in `control-center/src-tauri/Cargo.lock`, so no new crate version enters the repository.

## Proof

- `cargo metadata --locked --offline`: 40 of 40 lockfiles pass (before the refresh: 29 of 40).
- Full `npm run validate` and test counts at the PR head: in the PR body.
