# Container workspaces are a third machine domain

Status: proposed. This is the last phase of the virtual machines plan. Nothing is built yet, but work before it must not close it off.

Rebroid will run general-purpose Docker containers that aren't Android, such as a browser or desktop session streamed to the browser in the style of Kasm Workspaces. These are **container workspaces**: a third kind of **Machine** (ADR-0008), with their own domain module beside Android devices and VMs (ADR-0002, ADR-0003). They share the Docker **Backend** with **Managed devices**, but none of the device invariants: no ADB, no ReDroid profiles, no APK installs and no scrcpy viewer.

## Direction

- **Domain.** A `container-workspaces` orchestrator module. It consumes `docker/contracts` and `DockerModule` like device code does, and imports neither device nor VM code. Its open workspaces count in the open-machine ledger through their own counter.
- **Images.** They come from the **Registry**, which gains workspace images next to APKs and VM OS images.
- **Display.** A workspace image exposes a remote desktop: VNC, which the console player already speaks, or later RDP. Rebroid reaches it through the orchestrator the same way it reaches VM consoles, with no published port.
- **Networking.** Workspaces use Docker networks, so the firewall agent and egress gateways can cover them. This is the first step towards networking that serves every kind.
- **Automations.** Workspaces are an automation target kind with screen and input capabilities through the console, like VMs (parent spec, phase 4).

## Things to keep possible meanwhile

- **The web.** Kind registries, the Machines list and the New chooser must not assume a fixed set of kinds.
- **Console player.** It must not depend on libvirt. A session factory is all it needs.
- **Orchestrator.** Docker contracts must not assume that every Rebroid container is a ReDroid device. Labels and cleanup must scope by kind.
- **Platform.** Ledger counters, scheduled-task contributions and health contributions already allow a third domain.

## Considered Options

- **Managed devices with a non-Android image.** This would reuse device code, but every Android invariant (ADB readiness, profiles, scrcpy) would need an "unless not Android" branch. ADR-0002 avoids exactly that.
- **Running Kasm or a similar product next to Rebroid.** That needs no code, but brings a second platform with its own users and permissions.

## Consequences

- It needs its own spec, an amendment to ADR-0003 adding the module to the boundary rules, and a glossary entry for the term once accepted.
