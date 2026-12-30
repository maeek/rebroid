# Security policy

Do not report suspected vulnerabilities in a public issue, discussion, log excerpt, or pull request.

Use [GitHub's private vulnerability reporting form](https://github.com/maeek/rebroid/security/advisories/new).
Include the affected version or commit, how Rebroid is deployed, the kind of machine or host it is about, steps to reproduce, the impact and any mitigation you suggest.
Remove passwords, tokens, keys, enrolment commands, private APKs, container data and personal information from the report.

The maintainers acknowledge a complete report, investigate it privately, coordinate a fix and its disclosure, and credit you if you ask for it.
There is no guaranteed response time.

## Supported versions

Security fixes go into the latest release.
Update to it to get them; fixes are not backported to older releases.

| Version         | Supported |
| --------------- | --------- |
| Latest release  | Yes       |
| Older releases  | No        |
| Unreleased code | No        |

The dependencies on `main` and the published images of the latest release are compared with the [OSV database](https://osv.dev) every week.

The images of apps and desktops that [workspaces](docs/user-guide.md#workspaces) start come from others and are not part of this comparison.
Rebroid pins the ones it offers to an exact version, so newer ones arrive only with a Rebroid release.
Images that an administrator enters, or adds with an [image registry](docs/user-guide.md#image-registries), are theirs to check and update.

## What access to Rebroid gives

These follow from how Rebroid works and are not vulnerabilities by themselves.
A way to get further than this is one, so please report it.

| Someone has                                      | They can                                                                                                                                                                                                                      |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An administrator account                         | Act as root on the server, through its container engine, and on every host you add                                                                                                                                            |
| An Android device                                | Be root in Android. Its container has far-reaching rights under every [profile](docs/deployment.md#android-container-profiles), so give devices only to people you trust with the server.                                     |
| A container with an app or desktop               | Be root in that container, which has few rights but shares the server's kernel. By default it reaches the internet, but not the server, your LAN or other containers. Software you do not trust belongs in a virtual machine. |
| The permission **Add remote desktops**           | Reach every computer the server can reach, on any port, and learn whether it answers. The server itself, its containers and cloud metadata addresses are refused, with [one exception](docs/deployment.md#remote-desktops).   |
| Control of a virtual machine or a remote desktop | Do there what the account that is signed in can do                                                                                                                                                                            |

## Other hosts

Control of a host's libvirt or Docker equals root on that host, whether Rebroid reaches it through an agent or, for libvirt, over SSH.
Agents connect to Rebroid with TLS 1.3, and both sides show a certificate.
An agent offers a fixed list of operations and never passes on the Docker or libvirt socket.
This is what someone gains from each part:

| Someone has                                          | They can                                                                                                        | What to do                                                                                         |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| An unused enrolment command                          | Within an hour, connect as that one host. Rebroid shows the name and address of the host that connected.        | Create a new command                                                                               |
| A used or expired command                            | Nothing                                                                                                         |                                                                                                    |
| An agent's key, or root on its host                  | Act as that host and report false data about it. They cannot act as another host or as Rebroid.                 | Create a new command, or remove the host                                                           |
| Rebroid's database, without its keyring              | Read host names and addresses. Private keys are sealed.                                                         |                                                                                                    |
| The database and keyring, and control of the address | Act as Rebroid towards every agent, which is root on those hosts                                                | [Replace the keyring and every agent](docs/operations.md#if-the-keyring-is-lost-or-a-backup-leaks) |
| The database and keyring                             | Sign in to SSH hosts that accept Rebroid's key from any address, and read the [stored secrets](#stored-secrets) | Generate new keys for those hosts, and change the secrets                                          |

## Stored secrets

The [keyring](docs/operations.md#keyring) encrypts the keys for other hosts, secret workflow inputs, webhook URLs, the API keys of AI providers, the environment variables of workspaces and the sign-ins saved for remote desktops.
It is a file of its own, in another volume than the database.

- A backup holds the database and the keyring.
  Without a passphrase, whoever has the file can read all of these.
- A saved sign-in is used only by the account that saved it, and only at the address it was chosen for.
  With VNC and SSH it stays on the server.
  With RDP the browser signs in, so its owner's browser receives it.
- A sign-in that is typed and not saved is not stored.
- VNC to a remote desktop is not encrypted between the server and that computer.

## Verifying release images

Release images from v0.8.0 on are signed with [cosign](https://docs.sigstore.dev/cosign/) by the publish workflow and carry an SBOM and build provenance.
To check an image before running it:

```bash
cosign verify ghcr.io/maeek/rebroid/app:v1.0.0 \
  --certificate-identity-regexp '^https://github\.com/maeek/rebroid/\.github/workflows/publish-images\.yml@refs/tags/v' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

Repeat it for `display-sidecar`, `ocr-sidecar`, `egress-adapter` and, from v1.0.0 on, `host-agent`.
To read the SBOM or provenance:

```bash
docker buildx imagetools inspect ghcr.io/maeek/rebroid/app:v1.0.0 --format '{{ json .SBOM }}'
docker buildx imagetools inspect ghcr.io/maeek/rebroid/app:v1.0.0 --format '{{ json .Provenance }}'
```
