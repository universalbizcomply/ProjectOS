# Cross-review round 4: Gemini seat

VERDICT: CONCERNS *(Advisory cross-review round 4 from the Gemini seat; authorises nothing.)*

## Part 1: Round 3 fixes in [seat-gatekeeper-design.md](docs/seat-gatekeeper-design.md) v4

1. **`answered`-with-consumed-file recovery row (§4.9):** **FIXED** — §4.9 now defines recovery when `answered` finds an existing consumed file, matching `decisionId` and `canonicalDecisionSha256` to advance to `consumed` and follow the matching `consumed` row, or relaying to the owner and blocking closure on any mismatch.
2. **`authoriseCorrection` for `AMENDMENT_REQUIRED` only and all checks before consuming (§4.5, §4.9):** **FIXED** — both live dispatch (§4.5) and `answered` recovery (§4.9) run `checkGatekeeperDecision` and (only for `AMENDMENT_REQUIRED`, avoiding the empty-list refusal at [correctionBoundary.ts](projectos/agent/src/loop/correctionBoundary.ts#L309-L320)) `authoriseCorrection` before exclusive consumption.
3. **Public record written only at `applied` or `stopped` (§4.8):** **FIXED** — `.projectops/gatekeeper-decisions/GKDEC-<id>.json` is written only at `applied` or `stopped` after the attempt or stop record exists and never for `relayed` answers, preventing `createExclusive` conflicts with an owner fallback decision ([gatekeeperConfig.ts](projectos/agent/src/loop/gatekeeperConfig.ts#L132-L182), [interactiveGatekeeper.ts](projectos/agent/src/loop/interactiveGatekeeper.ts#L236-L250)).

---

## Part 2: New §4.12 (Muse Code under WSL) and related edits (§4.2, §6, §8, S1, S10)

### 1. Killing `wsl.exe` on timeout does not kill the Linux `muse` process tree
- **Severity:** HIGH
- **Invariant:** S10, §4.4
- **Failure:** *Actor:* slow, hung, or hostile Muse Code seat (or real interruption). *State:* §4.12 runs `wsl.exe` and relies on §4.4's Windows process-tree kill on timeout. *Wrong outcome:* `wsl.exe` is only a Windows client stub; `muse` and any child processes/sub-agents run inside the WSL 2 Linux VM (`vmmemWSL`), outside `wsl.exe`'s Windows process tree and Job Object. Killing `wsl.exe` does not guarantee termination of Linux processes blocked on I/O, spinning on CPU, or ignoring `SIGPIPE`/`SIGHUP`, leaving orphaned processes running inside the distro during fallback or subsequent dispatches.
- **Fix:** For `muse-code-cli`, timeout/abort cleanup must explicitly terminate the Linux side (e.g., `wsl.exe --terminate <distro>`, safe for a dedicated single-purpose distro), and SEATGK3A's A9G proof must test timeout cleanup to verify zero surviving `muse` processes.

### 2. WSL pre-dispatch check and distro hardening omit `[interop]`, non-root user, and shared WSL 2 VM surfaces
- **Severity:** HIGH
- **Invariant:** S10
- **Failure:** *Actor:* hostile Muse Code seat or hostile evidence triggering a tool/command escape. *State:* §4.12's pre-dispatch check refuses only if a Windows drive is mounted; it never requires a non-root/no-`sudo` Linux user or `--exec`, and treats a dedicated WSL distro as isolated despite §4.12 noting Docker Desktop runs in WSL 2 on the A9G. *Wrong outcome:* (a) If `[interop]` stays at its default `true` (or `wsl.conf` was not reloaded with `wsl --terminate`), the mount check passes while `WSLInterop` (`binfmt_misc` + `WSL_INTEROP`) can still launch Windows PE binaries on the host; (b) as `root` or passwordless `sudo`, `[automount] enabled=false` is undone via `mount -t drvfs`; (c) all WSL 2 distros share one Linux VM, `/mnt/wsl` (Docker Desktop shared sockets/mounts), and one network namespace (host gateway / `localhostForwarding` / mirrored loopback), leaving Windows services and loopback reachable.
- **Fix:** Invoke `wsl.exe -d <distro> -u <unprivileged-user> --cd <empty-dir> --exec <abs-muse> ...` (no Linux login shell, `WSLENV` cleared, non-root user with no `sudo`). Expand the pre-dispatch check to refuse if any `drvfs` mount exists, `WSLInterop*` (`binfmt_misc`) or `WSL_INTEROP` is active, target `uid=0` or `sudo` is available, or Docker Desktop sockets/mounts under `/mnt/wsl` are accessible. Prove all of these plus Windows loopback/host-gateway denial in §4.12 condition 3 on the A9G.

### 3. CLI version pinning on `command` checks `wsl.exe` instead of in-distro beta `muse`
- **Severity:** MEDIUM
- **Invariant:** S10, §7
- **Failure:** *Actor:* updated beta `muse` binary inside WSL. *State:* §7 returns a seat to `qualifying` when the seat's CLI version changes, while §4.2/§4.12 set `command` to `wsl.exe`. *Wrong outcome:* Pinning `command`'s version checks `wsl.exe`, allowing an updated beta `muse` CLI with changed flags, tool controls, or JSONL events to stay `enabled` without re-passing the isolation proof.
- **Fix:** Query and pin the in-distro `muse` version (and binary digest) for `muse-code-cli`, reverting the seat to `qualifying` on any change.

### 4. Schema, Linux path hygiene, and cross-run statelessness gaps
- **Severity:** LOW
- **Invariant:** S10, S11
- **Failure:** *Actor:* build/config author or hostile evidence across runs. *State:* §4.12 says seat config names the distro, but §4.2 omits that field; §4.12 does not require `muse` to sit at a system path (not `/home/<user>/...`) or verify ephemeral/no-memory execution. *Wrong outcome:* Config schema mismatch, risk of a user path leaking into committed config, or cross-dispatch memory carryover if `muse` auto-persists state.
- **Fix:** Add validated `wslDistro` to §4.2, mandate a system binary path outside `/home`, and verify stateless per-dispatch execution (and separate `qualifying` vs `enabled` gates) in §4.12.

