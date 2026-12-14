# Changelog

Changes that matter to people running Rebroid. Each release lists its upgrade notes first. See [Updates](docs/deployment.md#updates) for how to upgrade and [Compatibility](docs/compatibility.md) for what stays stable between versions.

## Unreleased

### Upgrade notes

- Upgrade from v0.7.0 or later. Earlier versions cannot be upgraded: install this release fresh and set up your devices and workflows again.
- Take a backup before upgrading. A newer database cannot be opened by an older version, so going back means restoring that backup.
- `deploy/compose.yaml` now runs `${REBROID_IMAGE_TAG:-latest}`. Set `REBROID_IMAGE_TAG` in `deploy/.env` to stay on a release, such as `v1.0.0`, or a line, such as `1`.
- Only the `rebroid` service reads `deploy/.env` now. The other services receive just the variables [Configuration](docs/configuration.md) lists for them. If you rely on another variable reaching a sidecar, set it in `deploy/compose.override.yaml`.
- The firewall agent now runs with only `NET_ADMIN` and `NET_RAW`, and the OCR service with no capabilities.
- Rebroid logs at `info` by default and no longer logs every request. Change it under **Administration → Server → Logging** or with `REBROID_LOG_LEVEL`.

### Added

- Log level setting for the orchestrator, web console and display services.
- The running version under **System health → This host** and in `/health/live`.
- Release images are signed, with an SBOM and build provenance, and tagged with their minor and major line, such as `1.0` and `1`.
- Backups without a passphrase.
- Egress gateways can be attached, rebuilt and kept attached; Docker volumes and network attachments can be managed from the console.

### Changed

- Virtual display is no longer experimental.
- Rebroid is licensed under AGPL-3.0-or-later.
- The generated initial admin password file is deleted once the admin sets a new password.

## v0.7.0

First release with database migrations that later versions upgrade from.
