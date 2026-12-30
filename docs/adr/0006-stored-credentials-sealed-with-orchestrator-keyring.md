# Stored credentials are sealed with the orchestrator keyring

Rebroid seals the credentials it stores with the orchestrator's existing keyring, starting with the private keys of libvirt **Hosts** reached over SSH and, since ADR-0010, the private key of the authority that agents trust.
The API keys of AI providers, which are in the settings file, are sealed the same way (added 2026-12-23), and so are the environment variables of workspace templates, which may hold passwords (added 2026-12-25), and the sign-ins that accounts save for remote desktops (added 2026-12-26, ADR-0012).
Each value is encrypted with AES-256-GCM using its own random nonce, with additional authenticated data that names the record it belongs to.
The keyring is a file on its own volume, created on first start, or a file the operator names.
It is never taken from an environment variable, and the web process gets neither the keys nor the path.
Backups carry it, and a passphrase encrypts the whole backup (since 2026-12-30; before, only the entry with the keys).

This protects a copy of the orchestrator database and a backup made with a passphrase.
It doesn't protect against a compromised orchestrator or host root, because the orchestrator is already root-equivalent through the engine socket.
To cover that for SSH hosts, Rebroid also suggests a restricted `authorized_keys` line: `restrict,port-forwarding` (consoles use Unix-socket channels), an optional `from=` address and a forced `virt-ssh-helper`, plus an `sshd_config` `Match` block as optional hardening that closes reverse forwards, X11 and the tty but leaves local TCP forwarding open (ADR-0007).
A leaked key is then useless from anywhere but the Rebroid host.

A missing keyring disables only what needs it; the rest keeps running.
The keyring is never regenerated while sealed values exist.
Losing it loses sealed workflow inputs and means entering the keys of AI providers and the settings of workspace templates with environment variables again, saving the sign-ins of remote desktops again, generating new keys for SSH hosts and enrolling every agent again.

## Considered Options

- **Plaintext with file permissions.** Gives the same protection against a compromised host, but any database copy or backup leaks root access to every remote host.
- **A master key supplied by the operator, kept outside volumes and backups.** Covers backups without a passphrase and copies of the volumes, but every restore or move needs the operator's key, and an environment variable would reach the web process.
- **systemd-creds or TPM sealing.** Also covers a stolen disk, but depends on how the host runs the stack, can't move between hosts, and Rebroid can't set it up.
- **A passphrase entered on every start.** The strongest option at rest, but nothing that needs a credential works after a restart until an admin unlocks it.
- **ssh-agent, or keys the operator mounts.** Keeps keys out of Rebroid's storage, but Rebroid can't generate the keys, and the agent has to be loaded again after every reboot.

## Consequences

- Backups without a passphrase carry the keyring in the clear, so sealed values are only as safe as the backup file.
  With the authority's key and control of the address agents use, whoever has such a file can act as Rebroid on every agent host.
  A passphrase isn't required: the backup dialog says what the keyring opens.
- A backup with a passphrase can be read only with it, and nobody can recover it.
  Its version, date and the number of uploaded files stay readable, so that the list can show them and an older release can name the version it needs.
- Rotating an SSH key means generating a new one for that host.
  An agent makes its own key and Rebroid stores only its hash, so replacing it means a new enrolment command.
  Rotating the keyring stays manual.
- A restore replaces only the keyring file Rebroid created.
  It leaves a file the operator named alone, and refuses to run when that file lacks a key of the backup's keyring.
- The web console's MFA key stays separate, because the web process must never hold the orchestrator keyring.
- A saved sign-in for RDP leaves the orchestrator, because the browser signs in.
  It goes only to the account it belongs to.
