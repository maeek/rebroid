# Host registry, connection pool and the local host

Status: resolved
Type: task
Blocked by: 01, 03, and `feat/libvirt-rpc` merged into `dev`

Spec: ../spec.md (libvirt adapter: Connections per host, Host states, contracts `LibvirtHostsPort`; ADR-0005).

In `libvirt/`, build the host registry and per-host connection management on `@rebroid/libvirt-rpc`. This ticket covers the local host only; ticket 06 adds remote ones.

- **Host records.** A hosts table with its own migration. It holds the local host record, kept in step with deployment config. Remote columns are added in 06.
- **Connections per host.**
  - One event connection.
  - A call pool, 3 connections by default and at most 4, with calls going to the least busy one.
  - At most 4 calls in flight per connection, with a queue. The deadline counts queue time.
  - A factory for dedicated connections.
- **Host states.** `disabled`, `connecting`, `connected`, `unreachable`, `unsupported`, `host-key-changed`, each with `since` and a safe reason.
- **Reconnects.** Exponential backoff for each host, from 1 s to 30 s with jitter, with a 10 s connect deadline.
- **On connect.** Read the hostname, libvirt and QEMU versions and whether KVM is available. Hosts below libvirt 8.0 or QEMU 6.2 go to `unsupported`.
- **Call wrapper.**
  - Deadlines: 10 s for reads, 30 s for lifecycle calls.
  - Abort signals.
  - Error mapping to `NotFound`, `InvalidState`, `Unsupported`, `ConnectionLost`, `Timeout`, `Denied`, `HostUnavailable` and `Failed`.
  - Raw libvirt and SSH detail is logged only.
- **Health and metrics.**
  - A `virtual-machines` health contribution that reports each host.
  - Metrics for state per host, pool in-flight and queue depth, and call latency and errors by procedure and error kind.
- **Contract.** Expose the read side of `LibvirtHostsPort` in contracts.
- **Packaging.**
  - Add the package to `deploy/app/Dockerfile`.
  - Change its boundary-check exemption to exactly one consumer, the orchestrator.
- **Test-stack wiring.** An override that bind-mounts a Linux host's libvirt run directory and enables the local host. Add a CONTRIBUTING note for running against libvirt on a Linux machine.

Done when: Unit tests drive connections through the package's injected-duplex seam or a fake client: connect, version gate, drop, backoff, pool saturation, disable mid-connect, and error mapping. The adapter integration script connects to the containerised daemon as a host. Health shows hosts only when the feature is enabled. `pnpm check` passes.

## Answer

Host registry, per-host event connection plus call pool (3 default, max 4, 4 in flight per connection, FIFO queue, deadline includes queue time), reconnect backoff 1-30 s with 10 s connect deadline, version gate (libvirt 8.0 / QEMU 6.2 to `unsupported`), the call wrapper with the closed error kinds, health contribution (domain-registered) and metrics are in. The local host is a `libvirt_hosts` record kept in step with config. Seams: `HostTransport` + `LIBVIRT_HOST_TRANSPORTS` (06), `LibvirtHostRegistry.call/connection/openDedicated` (07), `HostConnectionHooks` (08), `registerSupportSource` for the flag. Verified by unit tests, the containerised-libvirtd integration suite (7 tests) and `pnpm check`.
