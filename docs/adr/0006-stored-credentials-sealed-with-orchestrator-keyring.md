# Stored credentials are sealed with the orchestrator keyring

Rebroid seals the credentials it stores with the orchestrator's existing keyring, starting with the private keys of libvirt **Hosts** reached over SSH and, since ADR-0010, the private key of the authority that agents trust. Each value is encrypted with AES-256-GCM using its own random nonce, with additional authenticated data that names the record it belongs to. The keyring is a file on its own volume, created on first start. Backups carry it inside their passphrase-sealed secrets entry.

This protects a copy of the orchestrator database and a backup made with a passphrase. It doesn't protect against a compromised orchestrator or host root, because the orchestrator is already root-equivalent through the engine socket. To cover that for SSH hosts, Rebroid also suggests a restricted `authorized_keys` line: `restrict,port-forwarding` (consoles use Unix-socket channels), an optional `from=` address and a forced `virt-ssh-helper`, plus an `sshd_config` `Match` block as optional hardening that closes reverse forwards, X11 and the tty but leaves local TCP forwarding open (ADR-0007). A leaked key is then useless from anywhere but the Rebroid host.

A missing keyring disables only what needs it; the rest keeps running. The keyring is never regenerated while sealed values exist. Losing it loses sealed workflow inputs and means generating new keys for SSH hosts and enrolling every agent again.

## Considered Options

- **Plaintext with file permissions.** Gives the same protection against a compromised host, but any database copy or backup leaks root access to every remote host.
- **A master key supplied by the operator, kept outside volumes and backups.** Covers backups without a passphrase and copies of the volumes, but every restore or move needs the operator's key, and an environment variable would reach the web process.
- **systemd-creds or TPM sealing.** Also covers a stolen disk, but depends on how the host runs the stack, can't move between hosts, and Rebroid can't set it up.
- **A passphrase entered on every start.** The strongest option at rest, but nothing that needs a credential works after a restart until an admin unlocks it.
- **ssh-agent, or keys the operator mounts.** Keeps keys out of Rebroid's storage, but Rebroid can't generate the keys, and the agent has to be loaded again after every reboot.

## Consequences

- Backups without a passphrase carry the keyring in the clear, so sealed values are only as safe as the backup file. With the authority's key and control of the address agents use, whoever has such a file can act as Rebroid on every agent host. A passphrase isn't required: the backup dialog says what the keyring opens once SSH or agent hosts exist.
- Rotating an SSH key means generating a new one for that host. An agent makes its own key and Rebroid stores only its hash, so replacing it means a new enrolment command. Rotating the keyring stays manual.
- The web console's MFA key stays separate, because the web process must never hold the orchestrator keyring.
- Planned: the password of the guest account Rebroid creates for RDP is sealed the same way (ADR-0007).

## Still open

Both are planned in [secrets at rest](../research/issues/secrets-at-rest/spec.md). (Added 2026-12-22.)

- **AI provider API keys** are not sealed yet. They are plain text in the orchestrator's settings file, and so in backups.
- **A keyring set in the environment** reaches the web process. When an operator sets `WORKFLOW_INPUT_ENCRYPTION_KEYS`, every process in the container gets it. The keyring file that Rebroid creates itself is not affected.
