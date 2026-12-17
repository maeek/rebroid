# Shared SSH sessions with Unix-socket channels in libvirt-rpc

Status: resolved
Type: task
Blocked by: none (the package is on `dev`)

Spec: ../spec.md (Reaching the socket: SSH hosts).

In `packages/libvirt-rpc`, export `openSshSession(target, options): Promise<SshSession>`:
- It shares `connectSsh`'s host-key pinning (fingerprint or public key, the retry across key types), algorithm selection, keepalive, typed errors (`SshHostKeyMismatchError`, `SshAuthenticationError`, `ConnectionClosedError`), timeout and abort handling.
- It runs no command.
- **`openStreamLocal(socketPath, signal?)`** uses ssh2 `openssh_forwardOutStreamLocal` and resolves to a `Duplex`.
  - The `Duplex` queues writes made before the channel opens and flushes them in order.
  - A refused channel rejects with a new `SshChannelRefusedError`, which carries the SSH reason code but not the server's text.
  - Abort closes the channel.
- **`closed`** settles when the SSH connection ends. **`close()`** closes it and every channel.

Refactor `connectSsh` onto the same internal connect step. Its behaviour and tests stay unchanged. Document the API in the package README, including the OpenSSH requirements: `port-forwarding` in `authorized_keys`, and `AllowStreamLocalForwarding` and `DisableForwarding` in `sshd_config`.

Done when: unit tests with the package's ssh2 test server cover open, queued writes before open, refusal, abort, connection loss settling `closed`, and pin mismatch. The existing `connectSsh` tests pass unchanged. The package's check passes.

## Answer

Added `openSshSession(target, options)` to `packages/libvirt-rpc`, returning `SshSession { openStreamLocal, closed, close }`. `connectSsh` and the session share one connect step (pinning, algorithm retry, keepalive, typed errors, timeout, abort); `connectSsh` behaviour and tests are unchanged. `openStreamLocal` uses ssh2 `openssh_forwardOutStreamLocal` and resolves to a Duplex once the server confirms; a refusal rejects with the new `SshChannelRefusedError` (SSH reason code, server text dropped); abort closes the channel; `closed` settles on any connection end; `close()` closes every channel. Deviation: no write queue is needed or possible, because the promise resolves only after the channel is open (a refusal has to reject it); the proxy must buffer viewer bytes until then. Decision: `strictVendor` is off so non-OpenSSH servers give a typed refusal. README documents the API and the OpenSSH requirements (`port-forwarding`, `AllowStreamLocalForwarding`, `DisableForwarding`). 18 unit tests on the in-process ssh2 server.
