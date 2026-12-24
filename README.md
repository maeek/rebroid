<div align="center">

<img src="apps/web/public/rebroid-icon.svg" width="88" alt="Rebroid logo">

# Rebroid

**Run Android apps on your own Linux host and control them from your browser.**

[![Latest release](https://img.shields.io/github/v/release/maeek/rebroid?include_prereleases&sort=semver)](https://github.com/maeek/rebroid/releases)
[![Release images](https://img.shields.io/github/actions/workflow/status/maeek/rebroid/publish-images.yml?label=images)](https://github.com/maeek/rebroid/actions/workflows/publish-images.yml)

[Quick start](#quick-start) · [Tour](#tour) · [Features](#features) · [FAQ](#faq) · [Documentation](#documentation)

<img src="docs/images/overview.webp" alt="Rebroid overview with live thumbnails of five Android devices, recent activity, workflow runs and host capacity">

</div>

## What is Rebroid?

Rebroid gives you Android devices that live on your own server. Create a virtual phone or tablet, install your APK, and use it from any browser, including on your phone. Then automate the repetitive parts with workflows that tap, type and check the screen for you.

It's built for testing apps, reaching Android-only tools remotely, and running device tasks on a schedule, without handing your apps or data to a cloud service.

> [!IMPORTANT]
> Take a [backup](docs/operations.md#backups) before updating. Rebroid updates from v0.7.0 or later and can't go back to an older release without that backup. See [Updates](docs/deployment.md#updates).

## Tour

### 📱 A live Android screen in your browser

Open any device and its screen sits beside its tabs. Tap, type with your own keyboard layout, share the clipboard and hear sound while you browse files, change settings or review workflow runs. Go fullscreen or pop the screen out into its own window.

<img src="docs/images/live-screen.webp" alt="Device page with the internal storage file browser next to the device’s live screen and its control bar">

### 🪟 Mini-player that follows you

Leave the device page and the screen follows you in a mini-player. Move it, resize it or collapse it, keep using the device's buttons, and jump back to the full viewer in one click.

<img src="docs/images/mini-player.webp" alt="Container details page with the device’s live screen floating in a mini-player in the corner">

### ⚙️ Workflows that tap, type and check for you

Build a workflow in the visual editor or as YAML and switch between them at any time. Run it on demand, on a schedule or from a webhook, and follow every step in the run timeline.

<table>
  <tr>
    <td width="50%"><img src="docs/images/workflow-editor.webp" alt="Visual workflow editor with a step sequence and the selected step’s settings"></td>
    <td width="50%"><img src="docs/images/workflow-yaml.webp" alt="YAML view of the same workflow"></td>
  </tr>
  <tr>
    <td align="center"><b>Visual editor</b> · arrange steps and configure each one</td>
    <td align="center"><b>YAML</b> · the same workflow as text, ready to export</td>
  </tr>
</table>

Optional AI can draft a workflow from a description, or operate a device from a text prompt. You review every generated step before saving.

<details>
<summary><b>Draft a workflow with AI</b></summary>
<br>
<p align="center"><img src="docs/images/ai-workflow-draft.webp" alt="Draft workflow with AI dialog showing a prompt and a ready draft" width="420"></p>
</details>

### 🧰 Everything else

<table>
  <tr>
    <td width="50%"><b>Device configuration</b><br>Swap the APK, Android image, screen size and resource limits.</td>
    <td width="50%"><b>Outbound network access</b><br>Allow any destination, the internet without your LAN, or only the ones you approve, per device.</td>
  </tr>
  <tr>
    <td><img src="docs/images/device-configuration.webp" alt="Device configuration tab with APK, Android image, display and resource limit settings"></td>
    <td><img src="docs/images/device-network.webp" alt="Device network tab with firewall enforcement status and the network access choice"></td>
  </tr>
  <tr>
    <td><b>Health</b><br>Host resources, device capacity and the services Rebroid depends on.</td>
    <td><b>Container terminal</b><br>A shell inside a device container, with quick commands.</td>
  </tr>
  <tr>
    <td><img src="docs/images/system-health.webp" alt="Health page with CPU, memory and service status"></td>
    <td><img src="docs/images/container-terminal.webp" alt="Terminal connected to a device container with quick command buttons"></td>
  </tr>
  <tr>
    <td><b>Features</b><br>Turn workflows, AI, streaming, external devices and more on or off.</td>
    <td><b>Maintenance tasks</b><br>Scheduled Docker cleanup, data retention and integrity checks.</td>
  </tr>
  <tr>
    <td><img src="docs/images/feature-management.webp" alt="Features page with switches for platform capabilities"></td>
    <td><img src="docs/images/maintenance-tasks.webp" alt="Maintenance tasks table with schedules and Run now actions"></td>
  </tr>
  <tr>
    <td><b>Audit log</b><br>Every administrative and device action, with filters and CSV export.</td>
    <td><b>Android defaults</b><br>Runtime image, GPU rendering, idle timeout and cleanup for every device.</td>
  </tr>
  <tr>
    <td><img src="docs/images/audit-log.webp" alt="Audit log table of events with actor, target and outcome"></td>
    <td><img src="docs/images/android-defaults.webp" alt="Android defaults settings page with runtime image, rendering and lifecycle options"></td>
  </tr>
</table>

<details>
<summary><b>Container details</b></summary>
<br>
<img src="docs/images/container-overview.webp" alt="Container details page with live CPU, memory and network graphs and runtime information">
</details>

## Features

| Area              | Highlights                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------ |
| **Devices**       | Virtual Android devices in a few clicks, APK install at first boot, persistent profiles, file transfer       |
| **Live screen**   | Touch, your own keyboard layout, two-way clipboard, sound, mini-player while you browse the console          |
| **Your phones**   | Connect real phones over USB or Wi-Fi and Android VMs over the network                                       |
| **Workflows**     | Visual or YAML editor; run on demand, on a schedule or from a webhook; full run timeline                     |
| **AI (optional)** | An agent that operates a device from a text prompt, and AI-drafted workflows                                 |
| **Security**      | Users, groups and permissions, MFA, audit log, per-device outbound firewall, VPN egress gateways, APK review |
| **Operations**    | System health, container logs and terminal, Google Play image builds, scheduled maintenance tasks            |

## Quick start

**Requirements**

- ✅ Linux on x86-64, with Docker Engine running as root and Docker Compose 2.30 or later
- ✅ A kernel with Android binder support and the iptables filter modules ([how to check](docs/deployment.md#redroid-host-checks))
- ❌ macOS, Windows, Docker Desktop and rootless Docker are not supported as hosts (any browser works as a client)

**1. Start Rebroid**

```bash
git clone https://github.com/maeek/rebroid.git
cd rebroid/deploy
docker compose up -d --build
```

The first build takes a while. Passwords and an HTTPS certificate are generated automatically, so there is nothing to configure. Run later `docker compose` commands from the `deploy` directory too. Prefer ready-made images? See [Run a tagged release](docs/deployment.md#run-a-tagged-release).

**2. Get your admin password**

```bash
docker compose exec rebroid cat /app/web-data/initial-admin-password
```

**3. Sign in**

Open [https://localhost:3443](https://localhost:3443) and sign in as `admin`, then set your own password; Rebroid then deletes the generated password file. Your browser will warn about the self-signed certificate; you can [trust it](docs/deployment.md#trust-the-certificate) to make the warning go away.

**4. Create your first device**

Go to **Machines → New machine → Android device**, give it a name and create it. When Android has booted, choose **Open live screen**. 🎉

## What next?

| I want to…                                  | Start here                                                                                     |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 💻 Open Rebroid from another computer       | [LAN access](docs/deployment.md#lan-access)                                                    |
| 🌍 Make it reachable over the internet      | [Reverse proxy](docs/deployment.md#reverse-proxy)                                              |
| 📦 Skip the build and use ready-made images | [Run a release](docs/deployment.md#run-a-tagged-release)                                       |
| 📱 Use my own phone or an Android VM        | [External devices](docs/deployment.md#external-android-devices)                                |
| ▶️ Install apps from Google Play            | [Google Play images](docs/operations.md#google-play-images)                                    |
| 🤖 Run workflows from CI or other tools     | [Webhooks](docs/user-guide.md#incoming-webhooks) · [API tokens](docs/user-guide.md#api-tokens) |
| 💾 Back up or update                        | [Backups](docs/operations.md#backups) · [Updates](docs/deployment.md#updates)                  |
| ⚙️ See every setting                        | [Configuration](docs/configuration.md)                                                         |

## FAQ

<details>
<summary><b>Can I run it on macOS or Windows?</b></summary>

Not as the host. Android containers need a Linux kernel with binder support, so Rebroid runs on native Linux x86-64. Docker Desktop and other VM-based engines aren't supported. You can use Rebroid _from_ any computer or phone with a browser.

</details>

<details>
<summary><b>Why does it need root and privileged containers?</b></summary>

Android runs in [ReDroid](https://github.com/remote-android/redroid-doc) containers, which need privileged access to the host. By default they start with `--privileged`. [Restricted and hardened profiles](docs/deployment.md#android-container-profiles) start them with a reduced set of capabilities instead, which still includes `SYS_ADMIN`. By default Rebroid also manages host firewall rules for each device; that part is [optional](docs/deployment.md#components). Treat a Rebroid administrator account like root on that machine, and only run Rebroid on a host you control.

</details>

<details>
<summary><b>Is it safe to put on the internet?</b></summary>

Yes, behind a reverse proxy with a real certificate. Sign in and change the initial admin password before opening it up, and consider turning on MFA. See [Reverse proxy](docs/deployment.md#reverse-proxy).

</details>

<details>
<summary><b>Which Android versions work?</b></summary>

Rebroid is tested with ReDroid images for Android 13 to 16, and you choose the image per device. Other images may work. Connected phones and VMs can run other versions.

</details>

<details>
<summary><b>Can I use Google Play and apps that need it?</b></summary>

Yes. Build an Android image with Google Play components from the console and use it for new devices. Google sign-in and Play Integrity aren't guaranteed, so apps with strict device checks, such as banking apps, may refuse to run. See [Google Play images](docs/operations.md#google-play-images).

</details>

<details>
<summary><b>Do I need a GPU?</b></summary>

No. Android renders in software by default. If your host has a GPU, you can let Android use it for smoother graphics. See [GPU rendering](docs/deployment.md#android-gpu-rendering-on-linux).

</details>

<details>
<summary><b>The screen is laggy when I'm away from home. What can I do?</b></summary>

Remote viewers fall back to streaming video over HTTPS when they can't use WebRTC. Opening a UDP port for WebRTC usually makes video much smoother. See [WebRTC media](docs/deployment.md#webrtc-media). You can also switch transport and quality in the viewer's **Streaming settings**.

</details>

<details>
<summary><b>Does the AI feature send my screen to the cloud?</b></summary>

AI is off by default. When you enable it, screenshots and screen text go only to the provider you configure. Use a local model server such as Ollama to keep everything on your network. See [AI providers](docs/operations.md#ai-providers).

</details>

<details>
<summary><b>Can I connect my real phone?</b></summary>

Yes: over USB, over Wi-Fi with Android's wireless debugging, or by network address for VMs and older devices. See [External devices](docs/deployment.md#external-android-devices).

</details>

<details>
<summary><b>Android won't start. What should I check?</b></summary>

Most often the host is missing binder support; run the [ReDroid host checks](docs/deployment.md#redroid-host-checks). Then open the device's **Diagnostics** tab for its logs. More in [Troubleshooting](docs/operations.md#troubleshooting).

</details>

<details>
<summary><b>Will my data survive updates?</b></summary>

Yes, from v0.7.0 or later. Rebroid migrates its databases when you update. Take a [backup](docs/operations.md#backups) first, so you can go back if the update causes problems.

</details>

## Documentation

| Guide                                      | Read it when you want to…                                                               |
| ------------------------------------------ | --------------------------------------------------------------------------------------- |
| [Deployment](docs/deployment.md)           | Install, set up HTTPS or a reverse proxy, connect phones, add hosts, turn on containers |
| [Configuration](docs/configuration.md)     | Change ports, hostnames or advanced options through environment variables               |
| [User guide](docs/user-guide.md)           | Learn the console: devices, virtual machines, containers, workflows, webhooks           |
| [Egress gateways](docs/egress-gateways.md) | Send device traffic through a VPN container, or set an HTTP proxy                       |
| [Operations](docs/operations.md)           | Troubleshoot, back up and restore, build Google Play images, set up AI providers        |
| [Compatibility](docs/compatibility.md)     | Check supported hosts, image tags, upgrade paths and what stays stable                  |
| [Changelog](CHANGELOG.md)                  | See what changed in each release and how to upgrade                                     |

## Getting help and contributing

- **Need help?** See [SUPPORT.md](SUPPORT.md).
- **Found a bug or have an idea?** [Open an issue](https://github.com/maeek/rebroid/issues/new/choose).
- **Found a security problem?** Report it privately through the [security policy](SECURITY.md).
- **Want to contribute?** [CONTRIBUTING.md](CONTRIBUTING.md) covers the architecture, local development and checks.

## Built on

[ReDroid](https://github.com/remote-android/redroid-doc) for Android containers, [scrcpy](https://github.com/Genymobile/scrcpy) for screen capture and control, and [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) for reading text on screen. See [Google Play image sources](docs/operations.md#google-play-images) and the [third-party notices](THIRD_PARTY_NOTICES.md).

## License

Rebroid is licensed under the [GNU Affero General Public License v3.0 or later](LICENSE). If you run a modified version as a service for others, you must offer them its source.
