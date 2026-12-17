# Backup archive core: manifest, Zip64 writer/reader, secrets bundle, volume exclusion policy

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Archive format, What is included, Volume exclusion policy, Encryption; Testing Decisions: Manifest, Archive writer and reader, Secrets bundle, Volume exclusion policy). Design: ../design.md ("Archive format", "Secrets entry", "Volume exclusion policy", "Backup options").

Pure modules (no Nest, no Docker) in `apps/orchestrator/src/backups/archive/`:

- `backup-options.ts`: `BackupOptions` type, defaults, a validator.
- `manifest.ts`: types, writer helper, `readBackupManifest` with a reader per `formatVersion`, `checkBackupCompatibility`.
- Zip64 streaming writer (entries added from streams, stored or deflated, SHA-256 and size computed while writing, data descriptors, Zip64 extra fields, `.partial` then rename on `finish`, `abort()` removes the partial file) and a reader on `yauzl` (list entries, open an entry stream, verify every entry against the manifest's checksums).
- `backup-secrets.ts`: seal/open (scrypt + AES-256-GCM), `WrongPassphraseError`, contents list derived from the payload.
- `volume-exclusions.ts`: the pure policy.

Tests as listed in the spec, including an entry larger than 4 GiB simulated with a streamed input (keep the test fast: e.g. a generated stream that is not stored in memory, writing to a temp file on disk is fine if it stays well under a minute; otherwise unit-test the Zip64 record encoding against yauzl with sizes forced over the 32-bit limit).

Done when orchestrator tests, lint and typecheck pass.

## Answer

Pure modules in `apps/orchestrator/src/backups/archive/`: options, manifest (reader registry, compatibility), Zip64 writer/reader, sealed secrets (scrypt + AES-256-GCM), volume exclusion policy. Zip64 tested with a streamed entry over 4 GiB.
