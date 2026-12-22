# Security policy

Do not report suspected vulnerabilities in a public issue, discussion, log excerpt, or pull request.

Use [GitHub's private vulnerability reporting form](https://github.com/maeek/rebroid/security/advisories/new) and
include the affected version or commit, deployment assumptions, reproduction steps, impact, and any suggested
mitigation. Remove credentials, tokens, private APKs, container data, and unrelated personal information from the
report.

The maintainers will acknowledge a complete report, investigate it privately, coordinate a fix and disclosure when
appropriate, and credit reporters who request attribution. There is currently no guaranteed response-time SLA.

Security-sensitive areas include authentication and permissions, secrets, uploads and archive extraction, Docker and
host operations, host agents and their enrolment, ADB/scrcpy control, firewall policy, filesystem paths, provider requests, and generated API contracts.

## Supported versions

Security fixes go into the latest release. Update to it to get them; fixes are not backported to older releases.

| Version                   | Supported |
| ------------------------- | --------- |
| Latest release            | Yes       |
| Older releases            | No        |
| Unreleased `main`/`dev`   | No        |

## Virtual machine hosts

Control of a host's libvirt equals root on that host, whether Rebroid reaches it through an agent or over SSH. Agents connect to Rebroid with TLS 1.3, and both sides show a certificate. This is what someone gains from each part:

| Someone has                                            | They can                                                                                                  | What to do                                                                               |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| An unused enrolment command                            | Within an hour, connect as that one host. Rebroid shows the name and address of the host that connected.  | Create a new command                                                                     |
| A used or expired command                              | Nothing                                                                                                   |                                                                                          |
| An agent's key, or root on its host                    | Act as that host and report false data about it. They cannot act as another host or as Rebroid.           | Create a new command, or remove the host                                                 |
| Rebroid's database, without its keyring                | Read host names and addresses. Private keys are sealed.                                                   |                                                                                          |
| The database and keyring, and control of the address   | Act as Rebroid towards every agent, which is root on those hosts                                          | [Replace the keyring and every agent](docs/operations.md#if-the-keyring-is-lost-or-a-backup-leaks) |
| The database and keyring                               | Sign in to SSH hosts that accept Rebroid's key from any address                                           | Generate new keys for those hosts                                                        |

A backup without a passphrase holds the database and the keyring.

## Verifying release images

Release images from v1.0.0 on are signed with [cosign](https://docs.sigstore.dev/cosign/) by the publish workflow and carry an SBOM and build provenance. To check an image before running it:

```bash
cosign verify ghcr.io/maeek/rebroid/app:v1.0.0 \
  --certificate-identity-regexp '^https://github\.com/maeek/rebroid/\.github/workflows/publish-images\.yml@refs/tags/v' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

Repeat it for `display-sidecar`, `ocr-sidecar`, `egress-adapter` and `host-agent`. To read the SBOM or provenance:

```bash
docker buildx imagetools inspect ghcr.io/maeek/rebroid/app:v1.0.0 --format '{{ json .SBOM }}'
docker buildx imagetools inspect ghcr.io/maeek/rebroid/app:v1.0.0 --format '{{ json .Provenance }}'
```
