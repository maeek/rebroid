# Compatibility

What Rebroid runs on, and what stays the same between versions.

## Supported hosts

| Component        | Supported                                                                                                                                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Architecture     | x86-64 (`linux/amd64`) only. Arm hosts, Docker Desktop, Podman machine and other engines in a virtual machine of their own do not work.                                                                     |
| Linux kernel     | 5.15 or later. Android devices also need binder and the iptables filter modules. See [ReDroid host checks](deployment.md#redroid-host-checks).                                                              |
| Container engine | Docker Engine 26.0 or later, or Podman 5.4 or later with Netavark, running as root. Rootless engines do not work.                                                                                           |
| Docker Compose   | 2.30 or later.                                                                                                                                                                                              |
| Host firewall    | For the [firewall agent](deployment.md#components): Docker's `DOCKER-USER` chain (iptables), nftables, or Podman with Netavark. [Egress gateways](egress-gateways.md#host-requirements) need a little more. |
| libvirt hosts    | For virtual machines: `linux/amd64` with libvirt 8.0 or later and QEMU 6.2 or later. Hosts with the Rebroid agent also need Docker.                                                                         |
| Browsers         | Current Chrome, Edge, Firefox and Safari.                                                                                                                                                                   |

Rebroid is tested on Ubuntu 24.04 with Docker Engine.
Other distributions that meet these versions should work.
If yours does not, open a [bug report](https://github.com/maeek/rebroid/issues/new?template=bug-report.yml) with your distribution, kernel and engine versions.

## Versions and upgrades

Rebroid follows [semantic versioning](https://semver.org/).
Patch releases (1.0.1) only fix problems, minor releases (1.1.0) add features, and only a major release (2.0.0) may break something listed under [What stays stable](#what-stays-stable).
[CHANGELOG.md](../CHANGELOG.md) says what each release changes and what to do when you upgrade.

- Upgrades work from v0.7.0 or later, and you can skip releases.
  Going back needs a backup.
  See [Updates](deployment.md#updates).
- Update Rebroid before the agents of your [other hosts](operations.md#update-an-agent).
  Each release says in its [notes](../CHANGELOG.md), under **Agents**, from which agent version it works and what an older agent cannot do.
  Rebroid does not refuse an agent for its version.
  One that is older than that, or newer than Rebroid, is not tested.
- Only the latest release gets security fixes.
  See the [security policy](../SECURITY.md).

### Image tags

Images are published as `ghcr.io/maeek/rebroid/<image>:<tag>`.
The tag decides what `docker compose pull` downloads.
Set it as `REBROID_IMAGE_TAG` in `deploy/.env`, or, with the [quick start](../README.md#quick-start), in place of `latest` in your `compose.yaml`:

| Tag      | Follows                                                           |
| -------- | ----------------------------------------------------------------- |
| `v1.2.3` | Exactly that release. Recommended.                                |
| `1.2`    | Patch releases of 1.2.                                            |
| `1`      | Minor and patch releases of 1.x.                                  |
| `latest` | Every release, including new major versions. This is the default. |

Pre-releases such as `v1.3.0-rc.1` only have their own tag.
Images are signed.
See [Verifying release images](../SECURITY.md#verifying-release-images).

## What stays stable

Within a major version these keep working, unless the upgrade notes say otherwise:

- **Environment variables** in [Configuration](configuration.md): names, meanings and accepted values.
- **Compose services and volumes:** the service names in `deploy/compose.yaml` and the volumes that hold your data.
  A release may add services, volumes or optional settings.
- **Stored data:** a release updates databases, settings, Android profiles and uploaded APKs when it first starts.
- **Workflows:** saved and exported workflows of earlier releases load and run unchanged.
  Rebroid now writes format v3 and still reads v2, also through the API.
  Releases up to v0.8.0 cannot read v3.
  Workflows that use steps, blocks or settings of a newer release need that release.
  Names, fields and outputs of the management steps stay, and so do those of the actions for AI assistants.
- **Backups:** a release restores backups made by earlier releases, from v0.8.0 on, and refuses those of a newer one.
  Releases after v1.0.0 name the version that a newer backup needs.
  It also restores the device data that backups of v1.0.0 and earlier can hold.
- **Requests that start workflows**, through webhooks or the API: the URLs, sign-in and request bodies in the [user guide](user-guide.md).

Not covered: internal APIs between Rebroid's services, the `/api/bff` routes the browser uses, names of containers Rebroid creates, log messages and the files inside volumes.

### Renamed or removed settings

A renamed environment variable keeps working under its old name until the next major version.
Rebroid logs a warning at startup that names the new one, and the upgrade notes list the change.
A removed setting is ignored with a warning until then.
