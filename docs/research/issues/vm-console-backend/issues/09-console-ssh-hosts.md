# Consoles on SSH hosts and the new authorized_keys suggestion

Status: ready-for-agent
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
