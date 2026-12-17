# Console setup: graphics XML edit and console info

Status: resolved
Type: task
Blocked by: 03; foundation 11 (keyed queue, `vm_change`) and 12 (activity outbox)

Spec: ../spec.md (Graphics XML that Rebroid ensures; HTTP routes `GET …/console` and `POST …/console/setup`).

**Adapter.** `setUpConsole(ref)`:
1. Read the XML with `INACTIVE | SECURE`.
2. Edit it with `XmlDocument`:
   - **VNC graphics:** replace the listen with `<listen type='socket'/>` and set `force-shared`, keeping `passwd` and every other attribute and child; add the graphics if missing.
   - **Tablet:** add one if missing.
   - **`qemu-vdagent`:** add it only on libvirt 8.4+ and QEMU 6.1+, with no `com.redhat.spice.0` channel and no existing vdagent channel.
3. Define the result, unless nothing changed.
4. Return `appliesAt`.

A transient domain answers `Unsupported`.

**Domain.**
- `GET …/machines/{uuid}/console` returns the info DTO, without the socket path.
- `POST …/machines/{uuid}/console/setup`, for the owner or `all`, runs in the per-machine keyed queue, admitted under `vm_change`.
- Record `vm.console.setup` through the activity outbox.
- Both routes go in OpenAPI, behind the feature guard.

Extend the contract suite with setup idempotence and the resulting info states. Ticket 04's harness runs it on the real daemon: shut off gives `next-start`; running gives `restart-required`, then `ready` after a restart; a `passwd` and unknown elements survive.

Done when: XML edit unit tests on the foundation's fixtures (virt-manager UEFI with SPICE, virsh BIOS with TCP VNC, Windows 11, transient) show only the owned elements changing. Seam 1 covers the routes, scope, the restore guard and activity. The contract suite passes on the fake and, through 04, on the daemon. `pnpm check` and `pnpm openapi:check` pass.

## Answer

The libvirt console port has `setUpConsole`: it refuses a transient machine (`Unsupported`), reads the stored XML with the secure flag, edits it with a pure `editConsoleXml` over `XmlDocument` (the first VNC graphics gets one socket listen and `force-shared`, or is added; a USB tablet and, on libvirt 8.4 / QEMU 6.1 hosts with no agent channel, a `qemu-vdagent` clipboard channel are added) and defines the result with flags 0 only when something changed. It answers `appliesAt` (`next-start`, or `already`) and never restarts a machine. The XML edit leaves `passwd`, other attributes, children, comments and SPICE untouched; its output validates against libvirt 12.10's schema. `GET .../machines/{uuid}/console` returns the info DTO (no socket path, `hasPassword`), and `POST .../console/setup` runs through the lifecycle service's new `runExclusive` (scope: owner or `all`; `vm_change` admission; per-machine queue) and is recorded in the activity log as "Console set up" with `appliesAt`. Both routes are behind the feature guard and in OpenAPI. The fake implements setup and the contract suite covers idempotence, restart-required then ready, transient and password cases. Deviations: `appliesAt` has no `now`; an existing socket listen keeps its path instead of being replaced; the contract suite's transient case needs the optional `undefineWhileRunning` in the world.
