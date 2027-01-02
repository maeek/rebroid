# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The primary user is a technical person who runs Rebroid on their own Linux server for themselves: a developer, tester or self-hoster.
They run any mix of virtual Android devices, virtual machines and containers, and reach them and their other computers from any browser.

Android, Docker, containers, virtual machines and remote desktops are separate features, and an installation can turn on any of them.
Never assume that Android, or the container engine, is there.

Team features (users, groups, permissions, MFA, audit log) exist for shared installations but are secondary.
Design for the single operator first, and keep administration correct without letting it dominate everyday screens.

## Product Purpose

Rebroid runs and controls machines on the user's own hosts from a browser, including on a phone: virtual Android devices, connected phones, libvirt virtual machines and apps or desktops in containers, with the Docker resources behind them.
It also opens computers it does not manage over RDP, VNC or SSH, and automates repetitive work on Android devices, virtual machines and Docker containers with workflows.

Success means the user can open a machine and act on it within seconds, and can trust that workflows run, stop and report exactly as configured.

## Positioning

Machines that live on the user's own servers, with no apps or data handed to a cloud service.
It combines virtual Android devices, the user's real phones over USB or Wi-Fi, virtual machines, containers, remote desktops and workflow automation in one self-hosted console.
It is free and open source.

## Operating Context

- The most important scene is the phone: opening a machine or running a workflow quickly, away from the desk.
  Mobile layouts are a first-class path, not a reduced desktop.
- Desktop sessions are longer: lists, editors and settings with a live device viewer or machine console beside the content or above it.
- The live screen supports touch, the user's own keyboard layout, two-way clipboard, sound and a mini-player that keeps the device, or a virtual machine's console, visible while browsing the console.
- Workflows are edited visually or as YAML and run on demand, on a schedule or from a webhook, with a full run timeline.
- The web app installs as a PWA.

## Capabilities and Constraints

- Machines: one list and one **New** chooser for every kind.
  Each kind keeps its own pages and permissions.
- Android devices: create virtual Android devices, install APKs at first boot, persistent profiles, file transfer.
- External devices: real phones over USB or Wi-Fi and Android VMs over the network.
- Virtual machines: create from templates, console, hardware, snapshots and recovery, on the local libvirt host or on other hosts through the Rebroid agent.
  SSH hosts work but are not recommended.
- Containers: apps and Linux desktops that administrators offer as workspaces, streamed to the browser.
  New.
- Remote desktops: computers Rebroid does not manage, over RDP, VNC or SSH.
  New.
- Docker: containers, images, networks and volumes of this host and others, for administrators.
- Workflows, for Android devices, virtual machines and Docker containers: visual and YAML editors, triggers, run timeline, import and export.
- AI (optional): an agent that operates a device from a text prompt, and AI-drafted workflows that the user reviews before saving.
- Security: users, groups and permissions, MFA, audit log, per-device outbound firewall, APK review.
- Backups: administrators back up and restore the whole instance from the console or the command line.
- Updates migrate stored data forward from v0.7.0 or later; downgrades need a backup restore.
- Hosts are Linux x86-64.
  Android and Docker need a rootful Docker or Podman engine; virtual machines need libvirt.
  See [Compatibility](../../docs/compatibility.md).
  Any browser works as a client.

## Brand Commitments

- Name: Rebroid.
  The Dome mark combines Android, Linux, Windows and a cursor.
  Use the transparent `public/rebroid-mark.svg` in the interface and the tiled `public/rebroid-icon.svg` for the favicon and install artwork.
  The sidebar mark and favicon follow the accent colour in use.
  On a machine's page the sidebar mark turns into the tile of that machine's system.
- Users choose their own accent colour (green by default; cyan, blue, purple, pink, red, amber) and a light, dark or OLED theme.
  Six more themes, such as Night Owl and Nord, bring an accent colour of their own.
  Designs must work in every combination.

## Evidence on Hand

- Product screenshots in `docs/images/`.
  Those in the README show the real console with made-up machines and screens.
- No customer testimonials, usage figures or benchmarks exist.
  Do not invent any.

## Product Principles

1. **Machine first.** Reaching and controlling a machine, of any kind, is the core job; every screen should make that path short, especially on a phone.
2. **Operator trust.** State is shown exactly as stored and reconciled; actions say what they will do and report what they did.
3. **Self-hosted, private by default.** Nothing in the interface implies a cloud dependency or sends data elsewhere.
4. **One operator, scaled up when needed.** Solo use stays uncluttered; team controls appear where they matter.

## Accessibility & Inclusion

WCAG 2.2 AA: text and control contrast, full keyboard access, visible focus, and touch targets of at least 44px on touch screens (already enforced by `--touch-target-size`).
