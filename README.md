<div align="center">

<img src="apps/web/public/rebroid-icon.svg" width="88" alt="Rebroid logo">

# Rebroid

**Android devices, virtual machines and Linux desktops on your own server, controlled from your browser.**

[![Latest release](https://img.shields.io/github/v/release/maeek/rebroid?include_prereleases&sort=semver)](https://github.com/maeek/rebroid/releases)
[![Release images](https://img.shields.io/github/actions/workflow/status/maeek/rebroid/publish-images.yml?label=images)](https://github.com/maeek/rebroid/actions/workflows/publish-images.yml)

[Quick start](#quick-start) · [Features](#features) · [Next steps](#next-steps) · [FAQ](#faq) · [Documentation](#documentation)

<img src="docs/images/overview.webp" alt="Rebroid overview with live thumbnails of Android devices, recent activity, workflow runs and host capacity">

</div>

## Quick start

You need Linux on x86-64, [Docker Engine](https://docs.docker.com/engine/install/) running as root, and Docker Compose 2.30 or later. Android devices also need binder support in the kernel: [check your host](docs/deployment.md#redroid-host-checks). Docker Desktop and rootless Docker do not work.

**1.** Save this as `compose.yaml` in a new folder named `rebroid`:

```yaml
services:
  rebroid:
    image: ghcr.io/maeek/rebroid/app:latest
    restart: unless-stopped
    env_file: [{ path: .env, required: false }]
    sysctls: [net.ipv4.ip_forward=0]
    ports:
      - "3443:3443"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - orchestrator-data:/app/data
      - orchestrator-keys:/app/workflow-secrets
      - orchestrator-uploads:/app/uploads
      - web-data:/app/web-data
      - shared-secrets:/app/secrets
      - backups:/app/backups

  # Shows the screens of Android devices.
  display-sidecar:
    image: ghcr.io/maeek/rebroid/display-sidecar:latest
    container_name: rebroid-display-sidecar
    restart: unless-stopped
    init: true
    cap_drop: [ALL]
    sysctls: [net.ipv4.ip_forward=0]
    ports:
      - "40000:40000/udp"
    volumes:
      - shared-secrets:/app/secrets:ro

volumes:
  orchestrator-data:
  orchestrator-keys:
  orchestrator-uploads:
  web-data:
  shared-secrets:
  backups:
```

**2.** Start it, wait until `rebroid` is healthy, and print the password it generated:

```bash
docker compose up -d --wait
docker compose exec rebroid cat /app/web-data/initial-admin-password
```

**3.** Open [https://localhost:3443](https://localhost:3443), accept the self-signed certificate and sign in as `admin`. To open Rebroid from another computer, first add the address of the server to a file named `.env` next to `compose.yaml`, run `docker compose up -d` again and open `https://<that address>:3443`:

```bash
REBROID_TLS_HOSTS=192.168.1.10
```

**4.** Choose what you want to use, then create your first device with **New machine → Android device** in the sidebar.

> [!IMPORTANT]
> Rebroid controls Docker on this machine, so a Rebroid administrator can do anything root can. This small setup has no [firewall service](docs/deployment.md#components): Android devices can reach the internet and your local network.

### Other setups

Each file replaces the one above, in the same folder, and keeps your data. Apply it with `docker compose up -d --remove-orphans`. The first two leave out Android: if you already have Android devices, use **Everything** instead.

<details>
<summary><b>Virtual machines</b>: manage the KVM machines of this server</summary>

<br>

Needs a Rebroid release newer than v0.8.0, and libvirt 8.0 and QEMU 6.2 or later on the server.

```yaml
services:
  rebroid:
    image: ghcr.io/maeek/rebroid/app:latest
    restart: unless-stopped
    env_file: [{ path: .env, required: false }]
    sysctls: [net.ipv4.ip_forward=0]
    environment:
      LIBVIRT_LOCAL_HOST_ENABLED: "true"
    ports:
      - "3443:3443"
    volumes:
      - /var/run/libvirt:/var/run/libvirt
      - /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro
      - orchestrator-data:/app/data
      - orchestrator-keys:/app/workflow-secrets
      - orchestrator-uploads:/app/uploads
      - web-data:/app/web-data
      - shared-secrets:/app/secrets
      - backups:/app/backups

volumes:
  orchestrator-data:
  orchestrator-keys:
  orchestrator-uploads:
  web-data:
  shared-secrets:
  backups:
```

Choose **Virtual machines** when you first sign in, or turn it on later under **Administration → System → Features**.

This file does not give Rebroid the Docker socket, so Docker and Android are unavailable. To use them too, choose **Everything**.

- **Machines on other servers** need no entry here: remove `environment` and the two `libvirt` lines, and [add each server](docs/deployment.md#virtual-machine-hosts) in the console.
- **[RDP](docs/deployment.md#rdp)** to machines on this server and **[remote desktops](docs/deployment.md#remote-desktops)** need one more service. Use **Everything** for it.

</details>

<details>
<summary><b>Containers</b>: a browser or a Linux desktop in a container</summary>

<br>

Needs a Rebroid release newer than v0.8.0.

```yaml
services:
  rebroid:
    image: ghcr.io/maeek/rebroid/app:latest
    restart: unless-stopped
    env_file: [{ path: .env, required: false }]
    sysctls: [net.ipv4.ip_forward=0]
    environment:
      FIREWALL_AGENT_SOCKET: /run/rebroid-firewall/agent.sock
      STREAM_RELAY_SOCKET: /run/rebroid-stream/relay.sock
    ports:
      - "3443:3443"
      - "3444:3444"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - orchestrator-data:/app/data
      - orchestrator-keys:/app/workflow-secrets
      - orchestrator-uploads:/app/uploads
      - web-data:/app/web-data
      - shared-secrets:/app/secrets
      - backups:/app/backups
      - firewall-agent-secrets:/app/firewall-agent-secrets
      - firewall-agent-run:/run/rebroid-firewall
      - stream-relay-secrets:/app/stream-relay-secrets
      - stream-relay-run:/run/rebroid-stream

  # Keeps containers away from this server and your local network.
  firewall-agent:
    image: ghcr.io/maeek/rebroid/app:latest
    command: [firewall-agent]
    restart: unless-stopped
    network_mode: host
    cap_drop: [ALL]
    cap_add: [NET_ADMIN, NET_RAW]
    volumes:
      - firewall-agent-secrets:/app/secrets:ro
      - firewall-agent-run:/run/rebroid-firewall

  # Shows the screens of containers.
  stream-relay:
    image: ghcr.io/maeek/rebroid/app:latest
    command: [stream-relay]
    restart: unless-stopped
    network_mode: host
    user: "10001:10001"
    cap_drop: [ALL]
    volumes:
      - stream-relay-secrets:/app/secrets:ro
      - stream-relay-run:/run/rebroid-stream

volumes:
  orchestrator-data:
  orchestrator-keys:
  orchestrator-uploads:
  web-data:
  shared-secrets:
  backups:
  firewall-agent-secrets:
  firewall-agent-run:
  stream-relay-secrets:
  stream-relay-run:
```

Choose **Docker** when you first sign in, then turn on **Containers** under **Administration → System → Features**. See [Containers](docs/deployment.md#containers).

</details>

<details>
<summary><b>Everything</b>: Android, containers, real phones, firewall and text recognition</summary>

<br>

Needs a Rebroid release newer than v0.8.0. For v0.8.0, [use its own Compose file](docs/deployment.md#run-a-tagged-release). The complete stack is [`deploy/compose.yaml`](deploy/compose.yaml):

```bash
curl -fLo compose.yaml https://raw.githubusercontent.com/maeek/rebroid/main/deploy/compose.yaml
docker compose up -d --no-build --remove-orphans
```

To add the virtual machines of this server, see [Use the libvirt of the Rebroid host](docs/deployment.md#use-the-libvirt-of-the-rebroid-host). To leave a service out, see [Components](docs/deployment.md#components).

</details>

## Features

| Area                 | What you can do                                                                                                |
| -------------------- | -------------------------------------------------------------------------------------------------------------- |
| **Android devices**  | Create virtual phones and tablets, install APKs, keep their data between starts, copy files in and out         |
| **Your own phones**  | Connect real phones over USB or Wi-Fi, and Android VMs over the network                                        |
| **Virtual machines** | Create and control KVM machines on this server and others, with snapshots, templates and RDP                   |
| **Remote desktops**  | Open your PC or a server over RDP, VNC or SSH in the browser                                                   |
| **Containers**       | Open a browser or a Linux desktop that runs on your server                                                     |
| **Live screen**      | Touch, your own keyboard layout, clipboard and sound, in a page, a window or a mini-player                     |
| **Workflows**        | Automate machines in a visual or YAML editor, and run them on demand, on a schedule or from a webhook          |
| **AI (optional)**    | Let an agent operate an Android device from a text prompt, or draft a workflow                                 |
| **Docker**           | Manage containers, images, networks and volumes of this server and others                                      |
| **Administration**   | Users, groups and permissions, MFA, audit log, firewall and VPN gateways for devices, backups, scheduled tasks |

<table>
  <tr>
    <td width="50%"><img src="docs/images/live-screen.webp" alt="Device page with the file browser next to the device’s live screen"></td>
    <td width="50%"><img src="docs/images/workflow-editor.webp" alt="Visual workflow editor with a step sequence and the settings of the selected step"></td>
  </tr>
  <tr>
    <td align="center">Browse a device's files next to its live screen</td>
    <td align="center">Build a workflow step by step, or as YAML</td>
  </tr>
</table>

## Next steps

| I want to…                                | Start here                                                                                     |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Open Rebroid from another computer        | [LAN access](docs/deployment.md#lan-access)                                                    |
| Put it on the internet                    | [Reverse proxy](docs/deployment.md#reverse-proxy)                                              |
| Stay on one release instead of the newest | [Image tags](docs/compatibility.md#image-tags)                                                 |
| Add another server                        | [Virtual machine hosts](docs/deployment.md#virtual-machine-hosts)                              |
| Use my own phone                          | [External devices](docs/deployment.md#external-android-devices)                                |
| Install apps from Google Play             | [Google Play images](docs/operations.md#google-play-images)                                    |
| Start workflows from CI or other tools    | [Webhooks](docs/user-guide.md#incoming-webhooks) · [API tokens](docs/user-guide.md#api-tokens) |
| Back up or update                         | [Backups](docs/operations.md#backups) · [Updates](docs/deployment.md#updates)                  |

## FAQ

<details>
<summary><b>Can I run it on macOS or Windows?</b></summary>

<br>

No, only on Linux. You can use Rebroid from any computer or phone with a browser.

</details>

<details>
<summary><b>Android won't start. What should I check?</b></summary>

<br>

Most often the kernel has no binder support: run the [host checks](docs/deployment.md#redroid-host-checks). Then look at the device's **Diagnostics** tab. More in [Troubleshooting](docs/operations.md#troubleshooting).

</details>

<details>
<summary><b>Why does it need root and privileged containers?</b></summary>

<br>

Android runs in [ReDroid](https://github.com/remote-android/redroid-doc) containers, which start with `--privileged` by default. The [restricted and hardened profiles](docs/deployment.md#android-container-profiles) start them with fewer rights, which still include `SYS_ADMIN`.

</details>

<details>
<summary><b>Which Android versions work, and can I use Google Play?</b></summary>

<br>

Rebroid is tested with ReDroid images of Android 13 to 16. You can build an image with Google Play from the console. Google sign-in and Play Integrity are not guaranteed, so banking apps and similar may refuse to run. See [Google Play images](docs/operations.md#google-play-images).

</details>

<details>
<summary><b>Do I need a GPU?</b></summary>

<br>

No. Android renders in software by default and can [use a GPU](docs/deployment.md#android-gpu-rendering-on-linux) if the server has one.

</details>

<details>
<summary><b>The screen is slow when I'm away from home</b></summary>

<br>

Without a direct connection, video goes through HTTPS. Opening a UDP port for [WebRTC](docs/deployment.md#webrtc-media) usually makes it smoother.

</details>

<details>
<summary><b>Does AI send my screen to the cloud?</b></summary>

<br>

AI is off by default. When you turn it on, screenshots and screen text go only to the provider you set up, which can be a local server such as Ollama. See [AI providers](docs/operations.md#ai-providers).

</details>

## Documentation

| Guide                                      | What is in it                                                              |
| ------------------------------------------ | -------------------------------------------------------------------------- |
| [Deployment](docs/deployment.md)           | Installing, HTTPS and reverse proxies, phones, other servers, updates      |
| [User guide](docs/user-guide.md)           | Using the console: machines, live screens, workflows, webhooks, API tokens |
| [Operations](docs/operations.md)           | Troubleshooting, backups, Google Play images, AI providers, resets         |
| [Configuration](docs/configuration.md)     | Every environment variable                                                 |
| [Egress gateways](docs/egress-gateways.md) | Sending device traffic through a VPN container or an HTTP proxy            |
| [Compatibility](docs/compatibility.md)     | Supported hosts, image tags and what stays stable between versions         |
| [Changelog](CHANGELOG.md)                  | What changed in each release, and what to do when you upgrade              |

## Help and contributing

- **Questions:** [SUPPORT.md](SUPPORT.md)
- **Bugs and ideas:** [open an issue](https://github.com/maeek/rebroid/issues/new/choose)
- **Security problems:** report them privately, see [SECURITY.md](SECURITY.md)
- **Code:** [CONTRIBUTING.md](CONTRIBUTING.md) covers the architecture, local development and checks

Rebroid is built on [ReDroid](https://github.com/remote-android/redroid-doc), [scrcpy](https://github.com/Genymobile/scrcpy), [libvirt](https://libvirt.org), [Selkies](https://github.com/selkies-project/selkies) and [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR). See the [third-party notices](THIRD_PARTY_NOTICES.md).

## License

[GNU Affero General Public License v3.0 or later](LICENSE). If you run a modified version as a service for others, you must offer them its source.
