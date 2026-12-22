# Compatibility

What Rebroid runs on, and what stays the same between versions.

## Supported hosts

| Component        | Supported                                                                                                                                                  |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Architecture     | `linux/amd64` (x86-64) only. Arm hosts, Docker Desktop, Podman machine and other VM-backed engines do not work.                                            |
| Linux kernel     | 5.15 or later, with binder (binderfs or the binder modules) and the iptables filter modules. See [ReDroid host checks](deployment.md#redroid-host-checks). |
| Container engine | Rootful Docker Engine 26.0 or later, or rootful Podman 5.4 or later with Netavark. Rootless engines do not work.                                           |
| Docker Compose   | 2.30 or later.                                                                                                                                             |
| Host firewall    | For the firewall agent: Docker's `DOCKER-USER` chain (iptables), nftables, or Podman with Netavark.                                                        |
| libvirt hosts    | For virtual machines: `linux/amd64` with libvirt 8.0 or later and QEMU 6.2 or later. Hosts with the Rebroid agent also need Docker.                        |
| Browsers         | Current Chrome, Edge, Firefox and Safari.                                                                                                                  |

Rebroid is tested on Ubuntu 24.04 with Docker Engine. Other distributions that meet these versions are expected to work; report problems with your distribution, kernel and engine versions in the [bug report](https://github.com/maeek/rebroid/issues/new?template=bug-report.yml).

## Versions and upgrades

Rebroid follows [semantic versioning](https://semver.org/). Patch releases (1.0.1) only fix problems, minor releases (1.1.0) add features, and a major release (2.0.0) is the only kind that may break something listed below. [CHANGELOG.md](../CHANGELOG.md) and the GitHub release notes list what each release changes and what to do when upgrading.

- Upgrade from v0.7.0 or later. Earlier versions cannot be upgraded: install fresh and set up your devices and workflows again.
- You can skip releases: v1.0.0 can upgrade straight to any later 1.x release.
- Downgrades are not supported. A newer release migrates the databases, and older releases refuse to start on them. To go back, restore a [backup](operations.md#backups) taken with the older release.
- Update Rebroid before the agents of your [virtual machine hosts](operations.md#update-an-agent). A release works with agents up to two minor versions older. An agent newer than Rebroid is not supported.
- Security fixes go into the latest release only. See the [security policy](../SECURITY.md).

### Image tags

Each release is published as `ghcr.io/maeek/rebroid/<image>:v<version>`. Floating tags follow the newest release of a line, so you can choose how far `docker compose pull` moves:

| `REBROID_IMAGE_TAG` | Follows                                      |
| ------------------- | -------------------------------------------- |
| `v1.2.3`            | Exactly that release. Recommended.           |
| `1.2`               | Patch releases of 1.2.                       |
| `1`                 | Minor and patch releases of 1.x.             |
| `latest` or unset   | Every release, including new major versions. |

Pre-releases such as `v1.3.0-rc.1` only get their own tag. Images are signed; see [Verifying release images](../SECURITY.md#verifying-release-images).

## What stays stable

Within a major version these keep working as documented, so an upgrade needs no changes on your side unless the upgrade notes say otherwise:

- **Environment variables** in [Configuration](configuration.md): names, meanings and accepted values.
- **Compose services and volumes:** the service names in `deploy/compose.yaml` and the named volumes that hold your data. A release may add services, volumes or optional settings.
- **Stored data:** databases, settings, Android profiles and uploaded APKs are migrated forward when a release starts.
- **Workflow definitions:** workflows saved or exported by an earlier release of the same major version load and run unchanged. Exported definitions name their format version, and a release refuses a definition from a newer format instead of guessing. Definitions in format v2 are read as workflows for Android, and the API still accepts them. Rebroid writes and exports v3, which releases up to v0.8.0 refuse.
- **Backups:** a backup from an earlier release of the same major version, or from v0.7.0 or later, restores. A release refuses a backup from a newer release.
- **Webhook and trigger requests:** the URLs, authentication and request bodies documented in the [User guide](user-guide.md).

Not covered: the internal HTTP APIs between Rebroid's services, the browser-facing `/api/bff` routes, container names Rebroid creates for devices, log messages and the layout of files inside volumes.

### Renamed or removed settings

When a release renames an environment variable, the old name keeps working for the rest of that major version. Rebroid logs a warning at startup naming the new variable, and the upgrade notes list the change. The old name is removed only in the next major version. A removed setting follows the same rule: it is ignored with a warning until the next major version.
