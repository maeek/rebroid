# 03 Egress adapter image

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Egress network and adapter). Design: ../design-notes.md (Egress adapter).

## What to build

New `apps/egress-adapter/` (Dockerfile on Alpine with iptables + iproute2 + a small fetcher,
`egress-adapter` POSIX shell script with `run` (default) and `exit-ip <url>` subcommands, `HEALTHCHECK`,
README). It is VPN-agnostic. Copy its build context into the app image next to the gapps-patcher context
(`deploy/app/Dockerfile`, `/app/egress-adapter/`) and keep `pnpm test:compose` / package checks passing.
Add a shell test (like `scripts/test-gapps-patcher.sh`) that runs the script's rule generation against a
fake `iptables`/`ip` on PATH and asserts the commands; wire it into `test:backend-services` if cheap.

## Acceptance criteria

- [ ] Script installs and restores the FORWARD and NAT chains exactly as the design notes say, from MACs.
- [ ] Never forwards to a Docker-managed interface (covers tunnel fallback and hairpin).
- [ ] Writes the status file; HEALTHCHECK fails when rules are missing, forwarding is off, or the route
      for forwarded traffic leaves through a Docker interface or is unreachable.
- [ ] `exit-ip` prints `{ ip, country }` JSON.
- [ ] Shell test passes; root `pnpm check:static` unaffected.

## Answer

Built on branch `worktree-agent-aa64e273451af7eb7` (commit 6a2840e3).

- `apps/egress-adapter/egress-adapter` (POSIX sh, busybox-compatible) with `run` (default), `reconcile` (one pass,
  prints status, exit 0 only when healthy), `health` (the image `HEALTHCHECK`) and `exit-ip [url]`.
- Rules exactly as the design notes: `REBROID_EGRESS` at `FORWARD` position 1 (drop `-i <egress> -o <each docker if>`,
  egress included, accept `-i <egress>`, accept `-o <egress>` RELATED,ESTABLISHED) and `REBROID_EGRESS_NAT` at
  `POSTROUTING` position 1 (`-o <each docker if> -j RETURN`, `-s <EGRESS_SUBNET> -j MASQUERADE`). Each table is rebuilt
  in one `iptables-restore -w --noflush` commit (declaring the chain flushes it; stray/duplicate jumps are deleted and
  the jump re-inserted at 1). Verification uses `-S` position/count plus `-C` per rule, so restores only happen on drift.
- `/run/egress-adapter/status.json` = `{"rules","route","forwarding","checkedAt"}`; `health` prints it and fails when it's
  older than `3 * CHECK_INTERVAL_SECONDS + 10` s or anything is not good, so the Docker health log carries the reason.
- `exit-ip` prints `{"ip":"...","country":"..."|null}` (accepts ipinfo-style JSON or a plain-text IP).
- Image: Alpine 3.25 (pinned digest) + iptables, iptables-legacy, iproute2, curl, jq; label
  `com.rebroid.egress-adapter.version="1"`; `ENTRYPOINT ["egress-adapter"]`, `CMD ["run"]`,
  `HEALTHCHECK --interval=5s --timeout=3s --start-period=15s --retries=2`. Runs as root (needs NET_ADMIN/NET_RAW).
- App image copies `Dockerfile` and `egress-adapter` to `/app/egress-adapter/`. `pnpm test:egress-adapter`
  (`scripts/test-egress-adapter.sh`, fake iptables/ip/curl, no engine) is part of `test:backend-services`;
  `test:compose` asserts the COPY and the adapter's HEALTHCHECK/ENTRYPOINT. Dependabot watches the new Dockerfile.

Decisions beyond the design notes:

- iptables backend: the adapter manages every backend (legacy, nft) whose save output already has rules or a DROP/REJECT
  policy (the VPN's firewall), nft when none; an ACCEPT in one backend can't override a DROP policy in the other.
- Egress interface must match exactly one interface; otherwise nothing is installed and `rules` is false.
- Route `none` also covers non-unicast answers (`unreachable`, `blackhole`, `prohibit`, ...) and `dev lo`.
- `exit-ip` refuses (exit 1) while the forwarded route isn't `tunnel`, so it never reports the host's own IP.
- Stopping the adapter leaves its rules in place (fail closed); a restart rebuilds them.
- `EGRESS_SYS_CLASS_NET`, `EGRESS_IP_FORWARD_FILE` and `EGRESS_RUN_DIR` override the host paths for tests only.
- Verified once against real iptables-nft and iproute2 inside an isolated `podman build --network=none` netns with
  dummy interfaces: `-S` formats match, drift is restored, `docker`/`none` routes are reported.
