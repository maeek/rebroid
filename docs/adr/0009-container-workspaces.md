# Container workspaces are a third machine domain

Status: accepted as a direction. Nothing is built. (Amended 2026-12-22: it was a proposal and showed workspaces over VNC. The [streaming plan](../research/streaming-and-capabilities.md) has the steps.)

Rebroid will run Docker containers with a desktop or a single app, such as a browser, and stream them to the user's browser. These are **Container workspaces**: another kind of **Machine** (ADR-0008) with its own domain module beside Android devices and VMs (ADR-0002, ADR-0003). They share the Docker **Backend** with **Managed devices**, but none of the device rules: no ADB, no ReDroid profile, no APK installs and no scrcpy.

## Direction

- **Domain.** A `container-workspaces` module in the orchestrator, which stays one service. It uses `docker/contracts` and `DockerModule` as device code does, and imports neither device nor VM code. Open workspaces count towards the owner's open-machine limit through a counter of their own. The feature has its own switch and needs Docker.
- **Images.** Images from linuxserver.io, pinned by digest. They already contain Selkies, the server that streams the desktop, and Rebroid adds nothing to them. Administrators may also enter `kasmweb/*` images. Rebroid doesn't bundle those, because their licence terms are unclear.
- **Display.** Selkies sends picture, sound and clipboard over a WebSocket. Rebroid serves its own pinned copy of the Selkies client from a second origin: a second port by default, a second host name as an option. That origin serves the client's files and the streams, nothing else.
- **Stream process.** A small unprivileged process beside the containers joins their networks and opens the streams. It has no engine socket, no database and no stored secrets, forwards no traffic between networks, and reaches only a fixed list of endpoints. The orchestrator authorizes and relays the stream without reading it. On another host, the host agent does the same in its unprivileged process (ADR-0010).
- **Networking.** Containers publish no port. They use Docker networks, so the firewall agent and egress gateways can cover them.
- **Automations.** A workspace offers the same kind of lease as a VM (ADR-0007): screenshot, keys, text and pointer. It works through the stream process, not over VNC.

## Why

- **Selkies, not KasmVNC.** KasmVNC left the RFB standard, so the VNC console can't show it, and it has no sound of its own. It stays the second engine, only for the `kasmweb` images an administrator enters.
- **A second origin.** A user or a bad image can be root in the container. A page the container serves must never run on Rebroid's origin, where its script could call Rebroid's API as the viewer. A sandboxed frame doesn't help: with Rebroid's origin it isolates nothing, and without an origin the Selkies client is expected to fail.
- **A separate stream process.** What a container sends is untrusted. The process that touches it must not hold the engine socket, which is root on the host.

A prototype has to prove the second origin and the stream process before the domain is built.

## Things to keep possible meanwhile

- **Web.** Kind registries, the Machines list and the New chooser must not assume a fixed set of kinds.
- **Player.** The frame around a stream must not depend on libvirt or on VNC.
- **Docker.** Contracts, labels and cleanup must not assume that every Rebroid container is an Android device.

## Considered Options

- **Managed devices with a non-Android image.** It would reuse device code, but every Android rule (ADB readiness, profiles, scrcpy) would need an exception. ADR-0002 avoids exactly that.
- **Running Kasm Workspaces or a similar product beside Rebroid.** It needs little code, but brings a second platform with its own users and permissions.
- **One origin for each workspace.** It also separates workspaces from each other, but needs wildcard DNS and a wildcard certificate. It is the fallback if one second origin fails.

## Consequences

- An operator opens one more port or sets one more host name.
- A container shares the host's kernel. Untrusted software belongs in a VM.
- The module needs its own spec, and ADR-0003 and the boundary rules must name it.
- Someone has to keep the pinned images and the client up to date, and their Selkies versions must match.
