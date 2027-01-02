<div align="center">

<img src="apps/web/public/rebroid-icon.svg" width="88" alt="Rebroid logo">

# Rebroid

**All your machines in one browser tab: Android devices, virtual machines, Linux desktops and remote PCs, on your own servers.**

[![Latest release](https://img.shields.io/github/v/release/maeek/rebroid?sort=semver)](https://github.com/maeek/rebroid/releases)
[![Release images](https://img.shields.io/github/actions/workflow/status/maeek/rebroid/publish-images.yml?label=images)](https://github.com/maeek/rebroid/actions/workflows/publish-images.yml)
[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

[What you can open](#what-you-can-open) · [Features](#features) · [Quick start](#quick-start) · [Add a server](#add-another-server) · [FAQ](#faq) · [Documentation](#documentation)

<img src="docs/images/machines.webp" alt="The Machines page with Android devices, virtual machines and containers, and previews of their screens">

</div>

Rebroid is a self-hosted console for machines of every kind.
Start an Android phone, a Windows VM or a throwaway Firefox on your server, use it from any browser, also on your phone, and automate it with workflows or AI.
It also manages your libvirt and Docker hosts and connects your real phones.
Rebroid is free and open source.

## Why Rebroid?

It began with one annoyance: everything wants its own app on your phone.
Rebroid ran those apps in Android containers on a server and streamed them to the browser, so the phone could stay clean.

Then the same window turned out to be useful for everything else.
If you can tap through an Android app on the go, why not open the console of a VM that won't boot, start a desktop you left at home, or run the workflow you would otherwise need a laptop for?
So Rebroid grew into one door to your own infrastructure that works as well from a phone as from a desk, without a cloud account in between.

## What you can open

| Machine             | What it is                                                                                                                  | How you see it                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **Android device**  | A virtual phone or tablet with Android 13 to 16, in a [ReDroid](https://github.com/remote-android/redroid-doc) container    | WebRTC or WebSocket, with touch and sound                                          |
| **External device** | Your own phone over USB or Wi-Fi, or an Android VM. Samsung DeX and second displays work too                                | WebRTC or WebSocket, with touch and sound                                          |
| **Virtual machine** | Windows, Linux or anything else QEMU/KVM runs, on this server or others, through libvirt                                    | Built-in console (VNC), RDP or SSH                                                 |
| **App or desktop**  | Firefox, LibreOffice, GIMP, VS Code, Ubuntu and [30 more](docs/user-guide.md#workspaces), or your own image, in a container | [Selkies](https://github.com/selkies-project/selkies) stream, with sound and files |
| **Remote desktop**  | A PC or server you already have. Nothing is installed on it                                                                 | RDP, VNC or SSH                                                                    |

Android, virtual machines and Docker are separate: turn on what you need and leave out the rest.

## Features

- **One console for all of it.** Previews of your desktops, a mini-player that follows you between pages, clipboard, sound, files and your own keyboard layout.
  It installs as an app on your phone.
- **Workflows.** Automate Android devices, virtual machines and Docker containers in a visual or YAML editor: tap, type, read text on the screen, take snapshots, run commands.
  Start them by hand, on a schedule, from a webhook or through the API.
- **AI, if you want it.** Describe a task and an agent does it on an Android device, or let it draft a workflow for you to review.
  Works with OpenAI, Ollama and any OpenAI-compatible server.
  Off by default.
- **Virtual machine management.** Templates, hardware, snapshots, disk backups, networks and storage of as many libvirt hosts as you connect.
- **Docker management.** Containers, images, networks and volumes of this server and others.
- **Made to be shared.** Users, groups and permissions, MFA, an audit log, limits per account, and backups of the whole installation.
- **Network control.** An outbound firewall for each device and container, and [VPN gateways](docs/egress-gateways.md) to send its traffic through.

<table>
  <tr>
    <td width="50%"><img src="docs/images/vm-console.webp" alt="The console of a Linux virtual machine in the browser, with its toolbar"></td>
    <td width="50%"><img src="docs/images/workflow-editor.webp" alt="Visual workflow editor with a step sequence and the settings of the selected step"></td>
  </tr>
  <tr>
    <td align="center">The console of a virtual machine</td>
    <td align="center">A workflow, step by step or as YAML</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/android-device.webp" alt="The live screen of an Android device with its controls"></td>
    <td width="50%"><img src="docs/images/new-container.webp" alt="The apps and desktops an account can start in a container"></td>
  </tr>
  <tr>
    <td align="center">An Android device, live</td>
    <td align="center">Apps and desktops, one click away</td>
  </tr>
</table>

## Quick start

You need Linux on x86-64, [Docker Engine](https://docs.docker.com/engine/install/) running as root, and Docker Compose 2.30 or later.
Android also needs binder support in the kernel: [check your host](docs/deployment.md#redroid-host-checks).
Virtual machines need libvirt 8.0 and QEMU 6.2 or later.
Docker Desktop and rootless Docker do not work.

**1.** Save this as `compose.yaml` in a new folder named `rebroid`:

```yaml
services:
  rebroid:
    image: ghcr.io/maeek/rebroid/app:latest
    restart: unless-stopped
    stop_grace_period: 70s
    env_file: [{ path: .env, required: false }]
    sysctls: [net.ipv4.ip_forward=0]
    environment:
      FIREWALL_AGENT_SOCKET: /run/rebroid-firewall/agent.sock
      STREAM_RELAY_SOCKET: /run/rebroid-stream/relay.sock
      # Virtual machines of this server: uncomment this and the two mounts below
      # LIBVIRT_LOCAL_HOST_ENABLED: "true"
    ports:
      - "3443:3443"
    volumes:
      # Docker, Android and containers (remove it to manage only virtual machines)
      - /var/run/docker.sock:/var/run/docker.sock
      # Local libvirt socket, and the consoles of its machines
      # - /var/run/libvirt:/var/run/libvirt
      # - /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro
      # GPUs, to encode the consoles of those machines (without one, the CPU does)
      - /dev/dri:/dev/dri
      # Accounts, machines, workflows and settings
      - orchestrator-data:/app/data
      - orchestrator-keys:/app/workflow-secrets
      - orchestrator-uploads:/app/uploads
      - web-data:/app/web-data
      - shared-secrets:/app/secrets
      - backups:/app/backups
      # Shared with the two services below
      - firewall-agent-secrets:/app/firewall-agent-secrets
      - firewall-agent-run:/run/rebroid-firewall
      - stream-relay-secrets:/app/stream-relay-secrets
      - stream-relay-run:/run/rebroid-stream
    # Access to the GPUs above
    device_cgroup_rules: ["c 226:* rw"]

  # Limits what Android devices and containers can reach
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

  # Screens of containers and remote desktops, and RDP to machines of this server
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

  # Screens of Android devices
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
  firewall-agent-secrets:
  firewall-agent-run:
  stream-relay-secrets:
  stream-relay-run:
```

**2.** Start it, wait until `rebroid` is healthy, and print the password it generated:

```bash
docker compose up -d --wait
docker compose exec rebroid cat /app/web-data/initial-admin-password
```

**3.** Open [https://localhost:3443](https://localhost:3443), accept the self-signed certificate and sign in as `admin`.
To open Rebroid from another computer or your phone, first add the address of the server to a file named `.env` next to `compose.yaml`, run `docker compose up -d` again and open `https://<that address>:3443`:

```bash
REBROID_TLS_HOSTS=192.168.1.10
```

**4.** Choose what you want to use, then add your first machine with **New machine** in the sidebar.
**Containers** and **Remote desktops** are off at first: turn them on under **Administration → System → Features**.
For containers, also [add a workspace](docs/user-guide.md#workspaces) that people can start.

> [!IMPORTANT]
> Rebroid controls Docker and libvirt on this server, so a Rebroid administrator can do anything root can. Change the first password, and read [Reverse proxy](docs/deployment.md#reverse-proxy) before you open it to the internet.

To connect real phones or read text on screens in workflows, add what **Administration → System → Features** shows for them, or use the complete stack, [`deploy/compose.yaml`](deploy/compose.yaml).
It adds two services and keeps your data when you put it in the same folder.
[Components](docs/deployment.md#components) says what each service does and how to leave one out.

## Add another server

Rebroid can manage the virtual machines and Docker of other servers, and run containers with apps and desktops there.
A small agent runs there and connects to Rebroid, so the server opens no port and can be behind NAT.

1. Open **Administration → Agents** and choose **Add agent**.
2. Enter the address where that server reaches Rebroid, and select what Rebroid manages there.
   **Containers** is for apps and desktops, and adds a firewall container.
3. Copy the command or the Compose file that Rebroid shows, and run it on the server within an hour.

The Compose file looks like this.
The token is made for one server and works once:

```yaml
services:
  rebroid-host-agent:
    image: ghcr.io/maeek/rebroid/host-agent:latest
    container_name: rebroid-host-agent
    restart: unless-stopped
    stop_grace_period: 90s
    network_mode: host
    # Few rights, and limits so that a fault cannot take the whole server
    read_only: true
    tmpfs: ["/tmp:size=64m"]
    cap_drop: [ALL]
    cap_add: [DAC_OVERRIDE, FOWNER, SETUID, SETGID, KILL]
    security_opt: ["no-new-privileges:true"]
    mem_limit: 2g
    memswap_limit: 2g
    pids_limit: 4096
    logging:
      driver: json-file
      options: { max-size: 10m, max-file: "3" }
    environment:
      # From "Add agent" in Rebroid
      REBROID_AGENT_TOKEN: <token>
    volumes:
      # The key of this agent
      - rebroid-host-agent:/var/lib/rebroid-agent
      # Local libvirt socket, and the consoles of its machines
      - /var/run/libvirt:/var/run/libvirt
      - /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro
      # GPUs, to encode those consoles (without one, the CPU does)
      - /dev/dri:/dev/dri
      # Docker of this server (optional)
      # - /var/run/docker.sock:/var/run/docker.sock
    # Access to the GPUs above
    device_cgroup_rules: ["c 226:* rw"]

volumes:
  rebroid-host-agent:
```

The server appears in Rebroid when its agent connects.
An agent has root access to its server through libvirt and Docker, so treat its key like a root password.
See [Add a host with an agent](docs/deployment.md#add-a-host-with-an-agent) for SELinux, Podman and servers without internet, and [Operations](docs/operations.md#virtual-machine-hosts) for updating agents.

## Next steps

| I want to…                                | Start here                                                                                     |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Open Rebroid from another computer        | [LAN access](docs/deployment.md#lan-access)                                                    |
| Put it on the internet                    | [Reverse proxy](docs/deployment.md#reverse-proxy)                                              |
| Stay on one release instead of the newest | [Image tags](docs/compatibility.md#image-tags)                                                 |
| Use my own phone                          | [External devices](docs/deployment.md#external-android-devices)                                |
| Install apps from Google Play             | [Google Play images](docs/operations.md#google-play-images)                                    |
| Open Windows over RDP                     | [RDP](docs/deployment.md#rdp)                                                                  |
| Offer apps and desktops to others         | [Workspaces](docs/user-guide.md#workspaces)                                                    |
| Start workflows from CI or other tools    | [Webhooks](docs/user-guide.md#incoming-webhooks) · [API tokens](docs/user-guide.md#api-tokens) |
| Let an AI assistant use my machines       | [AI assistants](docs/user-guide.md#ai-assistants)                                              |
| Back up or update                         | [Backups](docs/operations.md#backups) · [Updates](docs/deployment.md#updates)                  |

## Project status

Android devices and their workflows are the oldest and most used part.
Virtual machines, containers, remote desktops and Docker on other hosts are new, and the guides say where something has had little testing on real machines yet.
Reports about what works for you and what does not are very welcome.

## FAQ

<details>
<summary><b>Can I run it on macOS or Windows?</b></summary>

<br>

No, only on Linux.
You can use Rebroid from any computer or phone with a browser.

</details>

<details>
<summary><b>Android won't start. What should I check?</b></summary>

<br>

Most often the kernel has no binder support: run the [host checks](docs/deployment.md#redroid-host-checks).
Then look at the device's **Diagnostics** tab.
More in [Troubleshooting](docs/operations.md#troubleshooting).

</details>

<details>
<summary><b>Why does it need root and such far-reaching rights?</b></summary>

<br>

Android runs in [ReDroid](https://github.com/remote-android/redroid-doc) containers.
By default they start without `--privileged`, but with far-reaching rights that still include `SYS_ADMIN`.
The [container profile](docs/deployment.md#android-container-profiles) decides which.

</details>

<details>
<summary><b>Which Android versions work, and can I use Google Play?</b></summary>

<br>

Rebroid is tested with ReDroid images of Android 13 to 16.
You can build an image with Google Play from the console.
Google sign-in and Play Integrity are not guaranteed, so banking apps and similar may refuse to run.
See [Google Play images](docs/operations.md#google-play-images).

</details>

<details>
<summary><b>Do I need a GPU?</b></summary>

<br>

No. Android renders in software by default and can [use a GPU](docs/deployment.md#android-gpu-rendering-on-linux) if the server has one.

</details>

<details>
<summary><b>The screen is slow when I'm away from home</b></summary>

<br>

Without a direct connection, video goes through HTTPS.
Opening a UDP port for [WebRTC](docs/deployment.md#webrtc-media) usually makes it smoother.

</details>

<details>
<summary><b>Does AI send my screen to the cloud?</b></summary>

<br>

AI is off by default.
When you turn it on, screenshots and screen text go only to the provider you set up, which can be a local server such as Ollama.
See [AI providers](docs/operations.md#ai-providers).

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

Rebroid is built on [ReDroid](https://github.com/remote-android/redroid-doc), [scrcpy](https://github.com/Genymobile/scrcpy), [libvirt](https://libvirt.org), [Selkies](https://github.com/selkies-project/selkies) and [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR).
See the [third-party notices](THIRD_PARTY_NOTICES.md).

## License

[GNU Affero General Public License v3.0 or later](LICENSE).
If you run a modified version as a service for others, you must offer them its source.
