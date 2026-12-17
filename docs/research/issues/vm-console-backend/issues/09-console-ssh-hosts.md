# Consoles on SSH hosts and the new authorized_keys suggestion

Status: resolved
Type: task
Blocked by: 01, 03, 06; foundation 06

Spec: ../spec.md (Reaching the socket: SSH hosts; Reporting: health).

- **Adapter.**
  - One console SSH session per remote host, opened on demand with `openSshSession`, using the host's key (opened per connect, as `SshHostTransport` does) and its pinned host key.
  - Shared by every console and automation channel on the host, and closed 60 s after its last channel.
  - `openVnc` on an SSH host opens `openStreamLocal(<path from live XML>)`.
  - `SshChannelRefusedError` maps to `Denied` with the safe reason `console_forwarding_refused`, recorded per host with its time.
  - A host-key mismatch follows the host's existing `host-key-changed` handling.
- **Suggested lines.** In `libvirt/hosts/authorized-key.ts`, change the line to `restrict,port-forwarding[,from=…],command="virt-ssh-helper qemu:///system"`. Add `suggestedSshdConfig`, the `Match` block from the spec, to the public-key response DTO, per open decision 4. Update OpenAPI and the foundation tests that assert the old line.
- **Health.** The VM health contribution's host entry gains `console: { lastFailure, sshSession }`. The mint answers 502 `console_forwarding_refused`.
- **Harness.** Ticket 04's harness tests each `authorized_keys` and `sshd_config` variant:
  - `restrict` alone is refused;
  - `restrict,port-forwarding` is allowed;
  - the `Match` block refuses `direct-tcpip` and allows streamlocal.

Done when: Seam 1 covers channel sharing, the idle close, refusal mapping and health. Ticket 04's harness passes the variants and a console over SSH end to end. `pnpm check` and `pnpm openapi:check` pass.

## Answer

Consoles work on SSH hosts. `openVnc` on a remote host opens a `direct-streamlocal` channel to the path in the live XML on one console SSH session per host (`SshConsoleSessions`): opened on demand through the host transport with the host's key and pinned host key, shared by every channel, closed 60 s after the last one. A channel the host's sshd refuses is `Denied` with the safe reason `console_forwarding_refused`, recorded per host with its time; the VM health entry gains `console: { lastFailure, sshSession }`, and the mint answers 502 `console_forwarding_refused` for a minute after a refusal. A changed host key during a session open drops the libvirt connection so the existing `host-key-changed` handling applies. The suggested `authorized_keys` line is now `restrict,port-forwarding[,from=…],command="virt-ssh-helper qemu:///system"` and the public-key response carries `suggestedSshdConfig`. Deviations, both found against OpenSSH 10.0: sshd refuses a forbidden streamlocal channel with reason 2 (the same as an unreachable socket), so the adapter tells them apart by probing a libvirt socket on the session; and the spec's `Match` block (`AllowTcpForwarding no`) refuses console channels itself, so the suggested block uses `AllowTcpForwarding local` and closes reverse forwards, X11 and the tty instead (local TCP cannot be closed while consoles work). The mint's 502 lapses after 60 s so a fixed sshd recovers. ADR-0005, 0006 and 0007 are amended accordingly. Seam 1 covers sharing, the idle close, refusal mapping, the mint and health; the Seam 2 harness covers each `authorized_keys` and `sshd_config` variant and a console over SSH end to end.
