# Remote hosts over SSH

Status: resolved
Type: task
Blocked by: 05

Spec: ../spec.md (Configuration, feature flag and hosts: Remote hosts; ADR-0005).

Add remote hosts to the registry.

- **Host records.** A migration adds the columns for display name, address, port, user, enabled flag, pinned fingerprint, and the sealed private key.
- **Keys** (ADR-0006).
  - Generate an Ed25519 pair on create. Seal the private key with the orchestrator keyring under the context `['libvirt-host', <hostId>, 'ssh-private-key']`.
  - Decrypt it for each connection attempt. Never return, log or write the plaintext.
- **Public-key response.** Returns the OpenSSH public key and a suggested `authorized_keys` line: `restrict`, an optional `from=` address list taken from the request, and `command="virt-ssh-helper qemu:///system"`.
- **Re-key.** Generates a new pair and returns the new public key. The old key stays in use until a connect with the new one succeeds.
- **Missing keyring.**
  - Add sealed host keys to the keyring provisioning guard, so a missing keyring is never regenerated while they exist.
  - Hosts become `unreachable` with the reason `key_unavailable`.
  - Create and re-key answer 503, and the app stays healthy.
- **Connecting.** Use the package's `ssh2`-based `connectSsh` with the decrypted key in memory and the pinned host key.
  - The first connect pins the fingerprint. A mismatch sets `host-key-changed` until an admin accepts the new one.
  - Map the transport's typed errors:
    - wrong host key → `host-key-changed`;
    - failed authentication → `Denied`;
    - timeout → `Timeout`;
    - remote exit → `ConnectionLost`.
- **Write side of `LibvirtHostsPort`.** Create, update, accept host key, re-key and remove.
- **Routes.** `/virtual-machines/hosts` CRUD, public key, accept host key and re-key, behind the feature guard and in OpenAPI.
- **Removing a host** closes its connections and keeps its VMs' metadata for the grace period (ticket 10's cleanup).

Prior art: the workflow secrets keyring.

Done when: Seam 1 tests cover CRUD, key secrecy, a sealed key failing to open on another host row, the guard refusing to regenerate the keyring while host keys exist, `key_unavailable` with the app staying healthy, re-key, the `authorized_keys` line, and the host-key-changed flow. If a throwaway `sshd` container stays simple, one adapter test connects through it to the containerised daemon. `pnpm check`, `pnpm migrations:check` and `pnpm openapi:check` pass.

## Answer

Remote SSH hosts are in: a new migration adds the remote columns, Ed25519 keys are generated per host and sealed with the orchestrator keyring under `['libvirt-host', <hostId>, 'ssh-private-key']`, opened per connection attempt and passed in memory to `connectSsh`. The first connect pins the host key (trust on first use through a probe with a never-matching fingerprint, or an admin-supplied fingerprint); a mismatch is `host-key-changed` until accepted. Typed transport errors map to `host-key-changed`, `Denied`, `Timeout` and `ConnectionLost`. The write side of `LibvirtHostsPort` (create, update, accept host key, re-key, remove, public key) is served at `/virtual-machines/hosts`, returning the public key and a suggested restricted `authorized_keys` line (`from=` only from the request). Re-keying keeps the old key until the new one connects. A missing or wrong keyring makes hosts `unreachable` with `key_unavailable`, create and re-key answer 503, and the keyring provisioning guard counts sealed host keys. Deviations: host routes are not behind the feature guard (it would block adding the first host); the optional sshd container test was skipped.
