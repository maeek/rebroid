# KVM host verification for consoles

Status: ready-for-human
Type: task
Blocked by: 04, 05, 09, 13, and a Linux machine with KVM

Spec: ../spec.md (Testing Decisions: KVM host checklist; Further Notes: ADR corrections).

No Linux KVM machine is available yet. When one is, run the test stack with the libvirt override, never on a host with an active deployment. Check on Ubuntu 22.04 or 24.04 (AppArmor) and on Fedora or Debian with SELinux where available:

- **Socket path.** A VM after console setup gets `/var/lib/libvirt/qemu/domain-<id>-<name>/vnc.sock` (or wherever libvirt generates it), and the live XML reports it.
- **Local access.** The orchestrator, as root in its container, connects through the read-only `/var/lib/libvirt/qemu` mount, with AppArmor and with SELinux. Record any mount label (`:z`) or `security_opt` that SELinux needs.
- **SSH user.** A non-root SSH user in the QEMU user's group (`kvm` or `qemu`) can connect to the socket through `direct-streamlocal`; root can.
- **OpenSSH.** The suggested `authorized_keys` line and the `Match` block behave as in the harness, on the distro's own OpenSSH.
- **Clipboard.** End to end with `qemu-vdagent` (libvirt 8.4+) and `spice-vdagent` on a GNOME guest, and on Windows with virtio-win's agent if possible. The live XML's channel `state` follows the agent connecting and disconnecting. On a libvirt 8.0 host, the clipboard reports `host-too-old`.
- **Resize.** `SetDesktopSize` with virtio-gpu on Linux and with the virtio-win display driver on Windows; what happens with BIOS VGA and QXL.
- **virt-manager.** It still opens the console of a VM after Rebroid's setup, locally and over `qemu+ssh`.
- **Real numbers.** Bandwidth and orchestrator CPU for one and for four viewers on a desktop guest, on a LAN.
- **Automation lease.** On a real Linux desktop guest: a screenshot, typed text with `de` and `fr` layouts including dead keys, and a clipboard paste.
- **Anything ticket 04 moved here** because libvirtd couldn't run under podman.

Record the results, distros and versions under `## Answer`, and say which ADR amendments in the spec's Further Notes they confirm.

Done when: the Answer records every item, including failures.

## Answer

First pass, 2026-12-17, on one host. It covers the local-host items; the SSH, Windows, SELinux, libvirt 8.0, virt-manager and bandwidth items are still open.

**Host.** Ubuntu 26.04.1 LTS (AppArmor on), itself a KVM guest, so KVM ran nested. libvirt 12.0.0, QEMU 10.2.1, OpenSSH 10.2p1, virt-manager 5.1.0. Test stack from `dev` at 99830bd9 with `compose.test-libvirt.yaml`, Docker. Nothing was tested on Ubuntu 22.04 or 24.04 hosts, on SELinux, or on libvirt 8.0.

**Guest.** Ubuntu 24.04.5 cloud image with `ubuntu-desktop-minimal` and `spice-vdagent` (GNOME on Xorg, auto-login), virtio-gpu, a `qemu-vdagent` channel, defined with `virt-install`. The automation checks ran through the orchestrator's compiled `RfbClient` and `AutomationConnection` inside the `rebroid` container, against the live socket. They didn't go through `ConsoleAutomationService`, since it has no HTTP route. The browser viewer wasn't tested: the browser pane refused the test stack's self-signed certificate.

- **Socket path. Pass.** After `POST …/console/setup` (`appliesAt: next-start`), the inactive XML has `<listen type='socket'/>` and `sharePolicy='force-shared'`. After a start through Rebroid, the live XML reports `/var/lib/libvirt/qemu/domain-2-rebroid-gnome/vnc.sock`, and console info goes from `setup-required` (`tcp-listen`) to `ready`.
- **Local access. Pass on AppArmor**, with no extra `security_opt`. As root (uid 0) in the container, the orchestrator reads both mounts and gets `RFB 003.008` from the socket through the read-only mount. The local host reports `kvm: true`. SELinux not tested.
- **SSH user. Not tested.** There's no sshd on this host, and installing one needs sudo.
- **OpenSSH. Not tested** on a host sshd. OpenSSH 10.2 is installed (client only).
- **Clipboard. Pass with copypaste on; one gap.**
  - The live XML's channel `state` goes from `disconnected` to `connected` when the agent starts, and console info follows (`agent-disconnected` → `agent-connected`).
  - With `<clipboard copypaste='yes'/>`, a host write, a guest paste and a read of the guest's selection all work in GNOME Text Editor, including non-ASCII text.
  - **Gap:** `virt-install --channel qemu-vdagent` creates the channel without `<source><clipboard copypaste='yes'/>`. Setup keeps an existing agent channel as it is, and console info still reports `agent-connected`, but QEMU shares no clipboard: writes fail with `clipboard_failed` and reads return `""`. Setup should add `copypaste='yes'` to an existing `qemu-vdagent` channel, or console info should report this case.
  - Windows and libvirt 8.0 (`host-too-old`) not tested.
- **Resize. Pass on virtio-gpu; one bug.**
  - `SetDesktopSize` 1024×768 answers status 4, and the GNOME guest switches. The previous size was restored the same way.
  - **Bug:** `RfbClient.connect` returns after the first framebuffer update, and QEMU sends that update right away to answer the QEMU Extended Key Event pseudo-encoding. ExtendedDesktopSize comes in the next update, about 30 ms later, on every one of 5 connects. `extendedDesktopSize` is still `false` when `ConsoleAutomationService.fixResolution` checks it, so an automation that asks for another resolution never sends `SetDesktopSize` and always ends up `scaled`. The harness test misses this because it doesn't request QEMU Extended Key Events.
  - BIOS VGA, QXL and Windows not tested.
- **virt-manager. Not tested** (needs someone at the screen). `virsh domdisplay` reports `vnc+unix:///var/lib/libvirt/qemu/domain-3-rebroid-gnome/vnc.sock` after setup.
- **Real numbers. Not measured.** This needs the browser viewer and a LAN client.
- **Automation lease.**
  - Screenshot: pass (1280×800 PNG, `native`).
  - Typing passes on `us`, `de` and `fr`, byte for byte as checked with `od -c`, with one exception:
    - `de`: umlauts, `ß`, AltGr (`€@{}[]\|~µ²³`) and the dead keys `^â ´é `è`.
    - `fr`: `éèàùç`, the dead keys `^`/`¨` (`âêîôû ëïü`), AltGr and the shifted AZERTY digits.
  - **Bug, every layout:** capital A–Z come out lowercase ("Hello, World!" → "hello, world!", "AZ" → "az"). `RfbClient.keyEvent` sends the unshifted US keysym (`KeyH` → `h`) with Shift held. QEMU's lock-key sync reads a lowercase keysym with Shift down as Caps Lock on and toggles Caps Lock in the guest. Umlaut capitals and shifted symbols aren't affected. Fix: send the keysym the stroke produces, or the uppercase keysym while Shift is held.
  - **Bug:** a paste fallback can land after keys typed later. Typing `→ 日本語 ✓ fin` produced `→ 日本語  fi✓n`. GTK pastes asynchronously, and `pasteSettleMs` (100 ms) doesn't wait for the paste to land. The nested guest is slow, which makes it more likely.
- **Ticket 04 leftovers.** Real KVM with `host-passthrough`, a real desktop guest and real `spice-vdagent` ran here (above).

**ADR amendments confirmed.** Correction 1 and the ADR-0005 note: the socket is under `/var/lib/libvirt/qemu/domain-…/`, and the read-only second mount is needed and works on AppArmor. Correction 3: on libvirt 12, `qemu-vdagent` works, provided the channel has `copypaste='yes'`. Correction 2 and the ADR-0006 line need the SSH items, still open.

**Fixes, verified on the same guest.**
- `RfbClient.connect` now waits past QEMU's Extended Key Event acknowledgement. `extendedDesktopSize` is true at connect, and a lease at 1024×768 gets status 4 and goes `native`.
- While Shift is held, a letter key carries the uppercase keysym. "Hello, World! AZERTY Qwerty" types exactly on `fr`.
- After the paste chord, typing waits for the guest to draw the paste (`pasteLandMs`, default 2 s) and for the screen to settle. `→ 日本語 ✓ fin` lands in order.
- Setup turns on `copypaste` in an existing `qemu-vdagent` channel. Until it does, console info reports the clipboard `unavailable` with reason `copypaste-off`.
