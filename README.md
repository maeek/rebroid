<div align="center">

# Rebroid

**Run Android apps on your own Linux host and control them from your browser.**

[![Latest release](https://img.shields.io/github/v/release/maeek/rebroid?include_prereleases&sort=semver)](https://github.com/maeek/rebroid/releases)
[![Release images](https://img.shields.io/github/actions/workflow/status/maeek/rebroid/publish-images.yml?label=images)](https://github.com/maeek/rebroid/actions/workflows/publish-images.yml)

![Rebroid with a live Android tablet beside a running workflow’s summary](docs/images/viewer.webp)

[Quick start](#quick-start) · [Features](#features) · [Screenshots](#screenshots) · [FAQ](#faq) · [Documentation](#documentation)

</div>

## What is Rebroid?

Rebroid gives you Android devices that live on your own server. Create a virtual phone or tablet, install your APK, and use it from any browser, including on your phone. Then automate the repetitive parts with workflows that tap, type and check the screen for you.

It's built for testing apps, reaching Android-only tools remotely, and running device tasks on a schedule, without handing your apps or data to a cloud service.

> [!WARNING]
> Rebroid is in pre-release. An update can require starting with a clean database, so check [Stored state](docs/operations.md#stored-state) and back up before updating.

## Features

| Area              | Highlights                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------------ |
| **Devices**       | Virtual Android devices in a few clicks, APK install at first boot, persistent profiles, file transfer |
| **Live screen**   | Touch, your own keyboard layout, two-way clipboard, sound, mini-player while you browse the console    |
| **Your phones**   | Connect real phones over USB or Wi-Fi and Android VMs over the network                                 |
| **Workflows**     | Visual or YAML editor; run on demand, on a schedule or from a webhook; full run timeline               |
| **AI (optional)** | An agent that operates a device from a text prompt, and AI-drafted workflows                           |
| **Security**      | Users, groups and permissions, MFA, audit log, per-device outbound firewall, APK review                |

## Screenshots

<table>
  <tr>
    <td width="50%"><b>Visual workflow editor</b><br>Arrange steps and configure each one, with the device beside you.</td>
    <td width="50%"><b>Same workflow as YAML</b><br>Switch views any time, or export and import workflows.</td>
  </tr>
  <tr>
    <td><img src="docs/images/workflow-editor.webp" alt="Visual workflow editor with a step sequence and the selected step’s settings"></td>
    <td><img src="docs/images/workflow-yaml.webp" alt="YAML view of the same workflow next to the live device"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><b>Draft a workflow with AI</b><br>Describe what you want and review the generated steps before saving.<br><br><img src="docs/images/ai-workflow-draft.webp" alt="Draft workflow with AI dialog showing a prompt and a ready draft" width="420"></td>
  </tr>
</table>

## Quick start

**Requirements**

- ✅ Linux on x86-64, with Docker Engine running as root and Docker Compose 2.24.4 or later
- ✅ A kernel with Android binder support ([how to check](docs/deployment.md#redroid-host-checks))
- ❌ macOS, Windows, Docker Desktop and rootless Docker are not supported as hosts (any browser works as a client)

**1. Start Rebroid**

```bash
git clone https://github.com/maeek/rebroid.git
cd rebroid
docker compose -f deploy/compose.yaml up -d --build
```

The first build takes a while. Passwords and an HTTPS certificate are generated automatically. Prefer ready-made images? See [Run a tagged release](docs/deployment.md#run-a-tagged-release).

**2. Get your admin password**

```bash
docker compose -f deploy/compose.yaml exec web cat /app/data/initial-admin-password
```

**3. Sign in**

Open [https://localhost:3443](https://localhost:3443) and sign in as `admin`. Your browser will warn about the self-signed certificate; you can [trust it](docs/deployment.md#trust-the-certificate) to make the warning go away.

**4. Create your first device**

Go to **Devices → Add device → Create virtual device**, give it a name and create it. When Android has booted, choose **Open live screen**. 🎉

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

Android runs in [ReDroid](https://github.com/remote-android/redroid-doc) containers, which need privileged access to the host. Rebroid also manages host firewall rules for each device. Treat a Rebroid administrator account like root on that machine, and only run Rebroid on a host you control.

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

Usually, but not always during pre-release: some updates need a clean database. Back up first and read [Stored state](docs/operations.md#stored-state) before updating.

</details>

## Documentation

| Guide                                  | Read it when you want to…                                                   |
| -------------------------------------- | --------------------------------------------------------------------------- |
| [Deployment](docs/deployment.md)       | Install, set up HTTPS or a reverse proxy, connect phones, enable the GPU    |
| [Configuration](docs/configuration.md) | Change ports, hostnames or advanced options through environment variables   |
| [User guide](docs/user-guide.md)       | Learn the console: devices, viewer, workflows, webhooks, network access     |
| [Operations](docs/operations.md)       | Troubleshoot, back up, reset, build Google Play images, set up AI providers |

## Getting help and contributing

- **Found a bug or have an idea?** [Open an issue](https://github.com/maeek/rebroid/issues).
- **Found a security problem?** Report it privately through the [security policy](SECURITY.md).
- **Want to contribute?** [CONTRIBUTING.md](CONTRIBUTING.md) covers the architecture, local development and checks.

## Built on

[ReDroid](https://github.com/remote-android/redroid-doc) for Android containers, [scrcpy](https://github.com/Genymobile/scrcpy) for screen capture and control, and [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) for reading text on screen. Google Play images use [MindTheGapps](https://github.com/MindTheGapps). See the [third-party notices](THIRD_PARTY_NOTICES.md).
