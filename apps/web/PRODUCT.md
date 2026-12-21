# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The primary user is a technical person who runs Rebroid on their own Linux server for themselves: a developer, tester or self-hoster. They create virtual Android devices, install their own APKs and reach those devices from any browser.

Team features (users, groups, permissions, MFA, audit log) exist for shared installations but are secondary. Design for the single operator first, and keep administration correct without letting it dominate everyday screens.

## Product Purpose

Rebroid runs Android apps on the user's own host and lets them control the devices from a browser, including on a phone. It also automates repetitive device work with workflows that tap, type and check the screen.

Success means the user can open a device and act on it within seconds, and can trust that workflows run, stop and report exactly as configured.

## Positioning

Android devices that live on the user's own server, with no apps or data handed to a cloud service. It combines virtual devices, the user's real phones over USB or Wi-Fi, and workflow automation in one self-hosted console.

## Operating Context

- The most important scene is the phone: opening a device or running a workflow quickly, away from the desk. Mobile layouts are a first-class path, not a reduced desktop.
- Desktop sessions are longer: lists, editors and settings with a live device viewer docked beside the content or above it.
- The live screen supports touch, the user's own keyboard layout, two-way clipboard, sound and a mini-player that keeps the device, or a virtual machine's console, visible while browsing the console.
- Workflows are edited visually or as YAML and run on demand, on a schedule or from a webhook, with a full run timeline.
- The web app installs as a PWA.

## Capabilities and Constraints

- Devices: create virtual Android devices, install APKs at first boot, persistent profiles, file transfer.
- External devices: real phones over USB or Wi-Fi and Android VMs over the network.
- Workflows: visual and YAML editors, triggers, run timeline, import and export.
- AI (optional): an agent that operates a device from a text prompt, and AI-drafted workflows that the user reviews before saving.
- Security: users, groups and permissions, MFA, audit log, per-device outbound firewall, APK review.
- Backups: administrators back up and restore the whole instance from the console or the command line.
- Updates migrate stored data forward from v0.7.0 or later; downgrades need a backup restore.
- Hosts are Linux x86-64 with root Docker. Any browser works as a client.

## Brand Commitments

- Name: Rebroid. The Dome mark combines Android, Linux, Windows and a cursor. Use the transparent `public/rebroid-mark.svg` in the interface and the tiled `public/rebroid-icon.svg` for the favicon and install artwork. The sidebar mark and favicon follow the user's accent colour.
- Users choose their own accent colour (green by default; cyan, blue, purple, pink, red, amber) and a light, dark or OLED theme. Designs must work in every combination.

## Evidence on Hand

- Product screenshots in `docs/images/` (viewer, workflow editor, YAML view, AI workflow draft).
- No customer testimonials, usage figures or benchmarks exist. Do not invent any.

## Product Principles

1. **Device first.** Reaching and controlling a device is the core job; every screen should make that path short, especially on a phone.
2. **Operator trust.** State is shown exactly as stored and reconciled; actions say what they will do and report what they did.
3. **Self-hosted, private by default.** Nothing in the interface implies a cloud dependency or sends data elsewhere.
4. **One operator, scaled up when needed.** Solo use stays uncluttered; team controls appear where they matter.

## Accessibility & Inclusion

WCAG 2.2 AA: text and control contrast, full keyboard access, visible focus, and touch targets of at least 44px on coarse pointers (already enforced by `--touch-target-size`).
