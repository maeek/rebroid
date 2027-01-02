# Container workspaces are a third machine domain

Status: accepted.
Built for the host Rebroid runs on, and tried on a Linux host with Firefox.
(Amended 2026-12-22: it was a proposal and showed workspaces over VNC.
Amended 2026-12-24: built without the prototype that was planned first, and with a stream process that joins no workspace network.
Amended 2026-12-25: administrators configure what users start.
Amended 2026-12-26: screens come from the console's address in a sandboxed page, and no longer from a second port or host name.
Amended 2027-01-02: workspaces also run on the hosts of agents.)

Rebroid runs Docker containers with a desktop or a single app, such as a browser, and streams them to the user's browser.
These are **Container workspaces**: another kind of **Machine** (ADR-0008) with its own domain module beside Android devices and VMs (ADR-0002, ADR-0003).
They share the Docker **Backend** with **Managed devices**, but none of the device rules: no ADB, no ReDroid profile, no APK installs and no scrcpy.

## Decision

- **Domain.** A `container-workspaces` module in the orchestrator, which stays one service.
  It uses the contracts of `docker`, and imports neither device nor VM code.
  Running workspaces count towards the owner's open-machine limit through a counter of their own, and have limits for number, CPU and memory for each user.
  The feature has its own switch, needs Docker and is off by default.
- **Templates.** An administrator makes a **Workspace template**: the image, size, network, home folder, start-up and who may use it.
  A user picks one of those offered and it starts, with nothing to configure beyond leaving out saved files.
  The orchestrator checks the offer at every start, so access that was taken away also stops the next start of a container that exists.
  Its settings are copied to the workspace when a start is admitted.
  An edit therefore never changes a container that runs, and the firewall never reads a rule that changed under it.
  Environment variables and commands are shown to administrators only, and the variables are stored sealed (ADR-0006).
  (Added 2026-12-25.
  Before, users chose an image and a size.)
- **Images.** A catalogue of apps and desktops that Rebroid offers, from linuxserver.io and pinned by digest.
  They already contain Selkies, the server that streams the desktop, and Rebroid adds nothing to them.
  An image is listed only when it has the Selkies version of Rebroid's client, exists for amd64 and arm64, and needs no more rights than every other one gets, except the right to lock memory (`IPC_LOCK`), which the keyring of three code tools needs.
  (Amended 2026-12-24: it was a browser and a desktop.)
  An administrator can enter an image of their own instead.
  Rebroid refuses one whose Selkies version it can read and that is not its client's, and grants it no extra right.
- **Registries.** An administrator can add links to catalogues of their own: a JSON file behind HTTPS.
  Its images stand beside those of the release and are treated like an own image.
  Rebroid stores the file and reads it again only when an administrator updates it, because whoever controls it decides what runs on the server.
  (Added 2026-12-27.)
- **Display.** Selkies sends picture, sound and clipboard over a WebSocket.
  Rebroid serves its own pinned copy of the Selkies client below `/w/` on the console's address, in a page that the browser sandboxes.
  There are a small page of Rebroid's, the client's files and three routes of the stream, and nothing a container serves.
  (Amended 2026-12-26: it was a second origin, on a port or host name of its own.)
- **Tickets, not cookies.** The console asks for a ticket for one stream.
  It is good for one connection, for one workspace in its current run, and only from a sandboxed page.
  The orchestrator keeps only its digest, and nothing below `/w/` reads a cookie.
  While the stream is open, the orchestrator asks the web app again whether the account may still have it.
  The workspace never sees the ticket: it gets another random token for each stream, which is withdrawn when the stream ends.
- **Stream relay.** A small unprivileged process in the host's network namespace opens the streams.
  It has no engine socket, no database and no stored secrets besides the one it shares with the orchestrator, and listens only on a Unix socket.
  The orchestrator authorizes the stream and copies it without reading it.
- **Files.** They go through web and the relay, not over the stream, so they need no open screen.
  A container serves its home folder, and the console opens Downloads in it.
  Only the owner may leave Downloads, because the home folder holds the settings and browser sign-ins of the apps, and an administrator who controls the screen must not get a copy of them by it.
  On a desktop that the image or the template locks down, nobody leaves Downloads: there, control of the screen doesn't open the home folder either.
  (Added 2026-12-27.
  Before, files were sent over the stream, and only Downloads was shared.)
- **Networking.** Containers publish no port.
  Each workspace has a `/28` network of its own from `CONTAINER_WORKSPACE_SUBNETS` (`10.213.0.0/16` by default), because Docker's own pools would run out.
  The firewall agent covers it: internet yes, and no connections to other workspaces, the local network or the host.
  A template can turn the internet off, send it through an egress gateway or open single addresses of the local network.
  All of these need the firewall.
  An operator can open the local network for all workspaces with direct internet access.
  Only those may then also start without the firewall.
- **Other hosts.** An agent can run workspaces too, in the same way.
  A template says which hosts its containers may use, or all of them, and zones (ADR-0018) narrow that for each account.
  Rebroid takes the one with the most free memory at each start, and a person never chooses.
  A workspace with saved files starts where they are: files don't move between hosts by themselves.
  A firewall of its own runs beside the agent, in a container that alone has the right to change rules.
  On an agent's host it is always needed, whatever the operator opened on Rebroid's own.
  The agent checks each container against what a workspace may be before it creates one, because the orchestrator is not the only thing that could call it.
  (Added 2027-01-02.)
- **Life.** Every start makes a new container from the pinned image, so updates and a clean system come with it.
  Only the home volume stays, and a template can make its containers ephemeral, which deletes that at every stop too.
  A user can ask for an ephemeral container where the template keeps files, start a stopped one once without its files, or delete them.
  A workspace nobody watches stops after a while, unless somebody with the permission for it lets it run on.
- **Containment.** All capabilities are dropped except `CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `FSETID`, `SETUID`, `SETGID` and `KILL`, which the image's start-up needs, and `no-new-privileges` is set.
  Memory, CPU and processes are limited.

## Why

- **Selkies, not a VNC server made for the web.** The one that was considered left the RFB standard, so the VNC console can't show it, and it has no sound of its own.
- **A sandboxed page, not a second address.** A user or a bad image can be root in the container.
  If what it sends takes over the client, that script must not call Rebroid's API as the viewer.
  The edge sends everything below `/w/` with the policy `sandbox allow-scripts allow-pointer-lock`, and the console's frame has the same `sandbox`.
  Without `allow-same-origin`, the browser gives the page an origin that no other page shares: it reads no cookie, storage or answer of Rebroid and cannot reach the console around it or navigate it.
  It connects only below `/w/`.
  The header also holds when someone opens the page outside the frame.
  - The first version used a second port or host name, because the client was expected to fail in a sandbox.
    That made every operator open a port or set up a name and a certificate for it.
    The client does work, with two things that `deploy/stream-client/shell.js` puts in place: storage that lasts as long as the page, and messages to itself that name the origin it expects.
    Tried on 2026-12-26 with Selkies 2.3.1 in Firefox 162 and Chromium, through the edge, with JPEG pictures from a stand-in for the workspace.
  - **The price:** the separation is a header and an attribute instead of an address, so `allow-same-origin` must never be added to either.
    A new version of the client can need more of what a sandbox lacks.
    All screens still come from one address, so the browser may keep them in one process with the console.
- **A separate stream process.** What a container sends is untrusted.
  The process that opens the connection must not hold the engine socket, which is root on the host.
  (Amended 2027-01-02: on the host of an agent, the agent opens it, and the agent holds that socket.
  It copies the bytes of a screen without reading them.
  It does read the short answers of the files and the pictures, whose size and shape it checks.
  A process of its own there would cost every host a third container; it can come later behind the same operations.)
- **The relay joins no workspace network.** The first plan put it on every one of them.
  A container on several networks can become a way from one to the next, and it needs the engine to attach it at each start.
  From the host's network it reaches every workspace over the bridge that is there anyway.
  **The price:** it runs where the host's own services listen, so what it may connect to is checked in its code instead of by its network.
  It accepts only container addresses inside the workspace ranges and only the port of Selkies, for virtual machines addresses that are not the host's, and for **Remote desktops** what ADR-0012 allows.
  (Amended 2026-12-25: it was only port 3389 of virtual machines.)
- **Forwarding rules were not enough.** The firewall filtered what the host forwards.
  A container's connection to the host itself, such as the bridge's own address, is never forwarded: it arrives in the host's INPUT chain.
  Devices were allowed there, because Rebroid's own tools depend on it.
  So a policy can now say `blockHost`, which refuses connections from the container to any address of the host.
  Replies to the relay still pass, matched by the direction of the connection and not only by its state: otherwise a connection the container opened before the rules were there would live on.
  Lookups on port 53 pass too, because the engine's resolver may ask the host.
- **It stops when the firewall is turned off, and not when its agent is silent.** Turning it off is a person's decision that would remove the protection.
  A silent agent leaves its rules in the host.
  A start without a working firewall is refused.
  Both differ only where an operator opened the local network.
- **The console does not hand the frame the clipboard.** The frame may not read or write this device's clipboard.
  The console passes text between the two when a person asks for it.

## Not built, on purpose

- **`sudo`, and another entrypoint.** An own image starts like one of the catalogue.
  Another entrypoint would skip the start of Selkies, so a template can only add a command beside it.
- **Registry credentials.** An own image is public or already on the engine.
- **Images built on that VNC server.** A second engine with a client of its own, for images whose licence terms are unclear.
  Rebroid doesn't bundle them.
- **Workflows.** A workspace is a **Workflow target** (ADR-0011).
  A run uses its screen, mouse and keyboard through the image's own Computer Use interface, with a token that never leaves Rebroid.
  While it holds the screen, people see it and cannot use it or change its size.
- **Backups of home folders.** They are not part of a backup of Rebroid.

## Considered Options

- **Managed devices with a non-Android image.** It would reuse device code, but every Android rule (ADB readiness, profiles, scrcpy) would need an exception.
  ADR-0002 avoids exactly that.
- **Running a finished product for container desktops beside Rebroid.** It needs little code, but brings a second platform with its own users and permissions.
- **A second port or host name.** Built first.
  See above.
- **One host name for each workspace.** It needs wildcard DNS and a wildcard certificate.
  A sandboxed page already has an origin of its own.
- **The firewall agent or the display sidecar as the stream process.** The first holds `NET_ADMIN`, and the second is on the networks of devices.

## Consequences

- An operator opens no port and sets no name for screens.
  A reverse proxy that asks for a sign-in of its own must exempt `/w/`, because the page sends no cookies.
- A container shares the host's kernel.
  Untrusted software belongs in a VM.
- Restarting the orchestrator ends the streams, and the page connects again.
- What only the container enforces is a setting and not a protection: whether a viewer may control the screen, which features Selkies offers, and whether a template turned the clipboard off.
  Uploads are also refused outside the container.
  That holds against the viewer, not against someone who is root in the workspace.
- Someone has to keep the pinned images and the client up to date, and their Selkies versions must match.
  A pinned image gets no fixes by itself.
- Two installations on one engine draw from the same ranges by default.
  A start moves on to another subnet when the host already uses one, but only a few times, so give them different ranges.
