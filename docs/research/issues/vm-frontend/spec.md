# Virtual machines: frontend and the Machines shell

Status: ready-for-agent

Parent: [Virtual machines through libvirt](../virtual-machines/spec.md), the UI of phases 2 and 3. It builds on [orchestrator foundation](../vm-backend-foundation/spec.md) and [console backend](../vm-console-backend/spec.md), both on `dev`.

Decisions:
- [ADR-0002](../../../adr/0002-virtual-machines-beside-devices.md): VMs are a domain beside devices.
- [ADR-0004](../../../adr/0004-vm-inventory-read-live-from-libvirt.md): inventory lives in libvirt; Rebroid stores only its own data about a machine.
- [ADR-0007](../../../adr/0007-vm-remote-desktop-rdp-and-spice-with-vnc-fallback.md): noVNC is the baseline console.
- [ADR-0008](../../../adr/0008-machines-one-user-facing-surface.md) (new): **Machines** is one user-facing surface over separate domains.
- [ADR-0009](../../../adr/0009-container-workspaces.md) (new, proposed): container workspaces as a later domain. This spec only keeps room for it.

Vocabulary: [GLOSSARY.md](../../../../GLOSSARY.md). This spec adds **Machine**, **Machine record** and **Registry**.

## Problem Statement

The VM backend is done, but nobody can use it: the web app has no VM pages, no BFF routes, no browser DTOs and no console viewer. Only the feature flag, three console permission ids and the internal routes the orchestrator calls exist.

The navigation also stops fitting. It is built around Android:
- "Devices" is the main destination;
- "APK library" is the only catalogue;
- Administration mixes Docker runtime pages, Android settings, security and review under a "Server" group.

Adding VMs as another "Devices"-like entry would leave the owner with two lists of things they run, and Administration with Docker and libvirt resources in one group. Generic Docker containers, the planned container workspaces, would make this worse.

## Solution

Two parts, shipped in this order.

1. **The Machines shell** (ADR-0008).
   - "Devices" becomes **Machines**. It is one list of everything a user runs or attaches to: Managed devices, External devices and Virtual machines, and later container workspaces. It has one **New** button that opens a chooser of machine kinds.
   - "APK library" becomes **Registry**, and APK review merges into it. Later it holds VM OS images and templates.
   - Administration is regrouped by backend: Docker, Virtual machines, Android, Networking, System, Integrations and Security.
   - The device pages move under `/machines` with redirects. Their behaviour doesn't change.
2. **The VM frontend.**
   - **Machine page.** VMs that have an owner appear in Machines with a name and icon. Their page reuses the device layout with the console always on top, in a new resizable console player.
   - **Administration → Virtual machines.** Admin pages for hosts, the raw libvirt machine list (where admins adopt unowned VMs), networks and storage pools.
   - **Elsewhere.** VM actions in the scheduler, VM permission ids, BFF routes, the live stream, the console, error texts in English and Polish, and the backup dialog note.

## User Stories

### Everyone: the Machines shell

1. As a user, I want one **Machines** page that lists my Android devices, external devices and virtual machines together, so that I find anything I run in one place.
2. As a user, I want to filter Machines by kind, state, host and tag, so that a long list stays manageable.
3. As a user, I want one **New** button that asks what kind of machine to create, so that I don't hunt for the right page.
4. As a user, I want the kinds I can't create (no permission, feature off or not built yet) left out of the chooser, so that it only offers what works.
5. As a user, I want my recent machines of any kind in the sidebar with a small kind icon, so that I can reopen them in one click.
6. As a user, I want old `/devices` and `/apks` links to keep working, so that bookmarks don't break.
7. As a user, I want a **Registry** page with the APK library, and the APK review actions there when I'm allowed to review, so that there is one place for packages and images.
8. As an admin, I want Administration grouped by backend (Docker, Virtual machines, Android) and by concern (Networking, System, Integrations, Security), so that I can tell Docker pages from libvirt pages.

### Users: virtual machines

9. As a user with VM permissions, I want the VMs I own in Machines with their name, icon, state, host and tags, so that they look like the rest of my machines.
10. As a user, I want VM state changes, including those made in virt-manager, to appear within seconds without a refresh, so that I never act on stale state.
11. As a user, I want a VM tile or row to say when its host is unreachable and how old its state is, so that I don't trust stale data.
12. As a user, I want to start, shut down, force off, reboot, reset, pause and resume my VM from the list and from its page, so that common actions are one click away.
13. As a user, I want force off and reset to ask for confirmation, so that I don't lose guest data by mistake.
14. As a user, I want a start refused over my open-machine limit to say so and count my running devices too, so that I understand why.
15. As a user, I want a shutdown to show "Shutting down" until the guest has stopped, so that I know the request was accepted.
16. As a user, I want my VM's page to show its console on top and the sections below, so that the screen is the first thing I see.
17. As a user, I want to resize the console player by dragging its edge, and have that size remembered, so that I choose how much room the screen gets.
18. As a user, I want to scale the console to fit, show it at 1:1, or resize the guest's display to the player when the guest supports it, so that the screen fits my window.
19. As a user, I want a full-page and a fullscreen console, so that I can work in the guest without distractions.
20. As a user, I want to send Ctrl+Alt+Del and other key combinations my browser would catch, so that I can log in and switch consoles.
21. As a user, I want a clipboard panel that copies text in and out of the guest when that's available, and says why when it isn't, so that I don't retype long strings.
22. As a user, I want the console to say when it is view-only, so that I know why my keys do nothing.
23. As a user, I want the console to say when an automation is using the VM and whether my input is blocked, so that I don't fight it.
24. As a user, I want a closed console to say why (the VM stopped, idle, expired, access revoked, too many consoles) with a Reconnect button where reconnecting can work, so that I know what to do.
25. As a user, I want a VM that needs console setup, or a restart for setup to apply, to show that in place of the screen with the action that fixes it, so that I can get a console without leaving the page.
26. As a user, I want to use the console on my phone with touch as the pointer and a button for the on-screen keyboard, so that I can rescue a VM away from my desk.
27. As a user, I want to rename my VM and choose its icon in Rebroid without touching libvirt, so that it is recognisable in Machines.
28. As a user, I want to edit my VM's tags, note, autostart and keyboard layout, so that I can organise it and type correctly into it.
29. As a user with permission, I want to see my VM's disks, network interfaces, graphics devices and XML, so that I can check its configuration.
30. As a user, I want my VM's console to keep running in the mini-player while I browse other pages, so that I can keep an eye on an install.

### Admins: virtual machines

31. As an admin, I want a **Hosts** page listing each host's state, versions, KVM and machine count, so that I can see which hosts work.
32. As an admin, I want to add a remote host by name, address, port and user, then be shown the public key, the suggested `authorized_keys` line with an optional `from=` address and the suggested `sshd_config` block, each with a copy button, so that I can authorize Rebroid on the host.
33. As an admin, I want a host whose key changed to show the pinned and presented fingerprints with an Accept action, so that I can trust a reinstalled host deliberately.
34. As an admin, I want to edit, disable, re-key and remove a remote host, and to see the local host read-only, so that I can manage hosts over time.
35. As an admin, I want turning the VM feature off to hide every VM page, Hosts included, so that nothing VM-related shows or contradicts itself while the feature is off.
36. As an admin, I want a raw **Machines** list under Administration → Virtual machines with every libvirt machine on every host, including unowned ones, so that nothing on a host is hidden from me.
37. As an admin, I want to **adopt** an unowned VM by choosing its owner, name and icon, so that it appears in that user's Machines.
38. As an admin, I want to transfer or release a VM's owner, so that I can hand machines over or take them back.
39. As an admin, I want a raw machine page with libvirt facts (UUID, libvirt name, persistence, firmware, hardware, XML and console readiness) and lifecycle actions, so that I can inspect any VM.
40. As an admin, I want each host's networks and storage pools, and each pool's volumes, so that I can see the virtual networks and where disks live.
41. As an admin, I want scheduled tasks that start or shut down a VM I pick from a list, so that I don't type host ids and UUIDs.
42. As an admin, I want the backup dialog to say that a backup's keyring also opens remote host keys once a remote host exists, so that I know what a backup carries.
43. As an admin, I want VM activity (users, scheduled tasks and "Outside Rebroid") on the VM's page and in the audit log, so that I can follow its history.
44. As an admin, I want VM permissions in the permission editor, grouped like device permissions, so that I can grant VM access granularly.

### Developer

45. As a Rebroid developer, I want VM browser DTOs in `shared/contracts` as aliases of the generated orchestrator contract, so that drift fails the type check.
46. As a Rebroid developer, I want the console player to be a component of its own with no VM data fetching inside, so that devices can adopt it later (ADR-0002) and it can be tested with a fake RFB server.

## Implementation Decisions

### Information architecture (ADR-0008)

- **The user zone** (main navigation, desktop sidebar and mobile bottom bar):

  | Item | Route | Shown when |
  |---|---|---|
  | Overview | `/` | always |
  | Machines [+] | `/machines` | always (the list may be empty) |
  | ↳ recent machines | their pages | the user has opened some |
  | Registry | `/registry` | `apks:browse`, `apks:review` or admin |
  | Automations: Workflows [+], Triggers, Run history | unchanged | unchanged |
  | Administration | `/admin` | admin, or `apks:review` only → `/registry?view=review` |

- **Administration groups.** Existing URLs stay. Only grouping and labels change:

  | Group | Items (route) |
  |---|---|
  | Docker | Overview (`/runtime/docker`), Containers, Images, Networks, Volumes (`/runtime/*`) |
  | Virtual machines | Hosts (`/virtual-machines/hosts`), Machines (`/virtual-machines/machines`), Networks (`/virtual-machines/networks`), Storage pools (`/virtual-machines/storage-pools`); Templates later (phase 5) |
  | Android | Defaults (`/platform/runtime`), Sessions (`/platform/casting`, today's Display service page), Viewer defaults (`/platform/console`), External devices (`/platform/external-adb`) |
  | Networking | Firewall, Egress gateways (unchanged routes and flags) |
  | System | System info (`/platform`, today's Operations overview), System metrics (`/platform/services`, today's System health), Feature flags, Maintenance tasks, Backups, Logging |
  | Integrations | AI providers, OCR perception |
  | Security | Users, Groups, Account policy, Audit log |

  - The "Review and audit" group goes away: APK review moves into Registry and the audit log into Security.
  - Every item of the Virtual machines group, Hosts included, needs `feature.virtual-machines`; with the flag off the group, its search destinations and VM recents are hidden. The flag is a plain manual toggle with no computed support state.
  - Networking pages say which backends they cover. Firewall and Egress gateways cover Managed devices only until the parent spec's phase 9.
- **Machine routes.**

  | Page | Route | Replaces |
  |---|---|---|
  | Machines list | `/machines` | `/devices` |
  | New chooser | `/machines/new` | — |
  | New Android device | `/machines/new/android` | `/devices/new` |
  | Managed device | `/machines/android/[slug]` | `/devices/[slug]` |
  | External device | `/machines/external/[id]` | `/devices/external/[id]` |
  | Virtual machine | `/machines/vm/[hostId]/[uuid]` | — |
  | Full-page device viewer | `/viewer/devices/[id]` | unchanged |
  | Full-page VM console | `/viewer/vm/[hostId]/[uuid]` | — |
  | Registry | `/registry` (`?view=review` for review) | `/apks`, `/admin/apk-review` |

  The old routes answer with permanent redirects that keep the query string. Internal links, workspace search results, notifications and tests move to the new routes in the same ticket.
- **The New chooser** shows one card per kind: Android device (ReDroid), External device, Virtual machine (phase 5) and Container workspace (ADR-0009). A kind appears only when it is built, its feature is on and the user has the create or enrol permission. Today that means the first two. With one kind available, **New** goes straight to it.
- **The sidebar's recent list** becomes recent machines of every kind, with a 12 px kind glyph on the icon. VM entries use the machine record's icon.

### Machine records for VMs

- A **Machine record** is Rebroid's own data about a VM, keyed by host and UUID. It is the foundation's metadata row (owner, tags, note, keyboard layout) plus two new nullable columns, added in one orchestrator migration:
  - `display_name`: up to 64 characters. Null means the libvirt name.
  - `icon`: a key from a fixed icon set. Null means a generic desktop icon.

  This stays inside ADR-0004: both describe how Rebroid shows the machine, not its libvirt configuration. ADR-0004's list of stored data gains "display name and icon".
- **Icon set.** Glyphs for Linux, Ubuntu, Debian, Fedora, Arch, openSUSE, Windows, FreeBSD, Android, Server, Desktop and Terminal, on an accent-tinted tile. The keys are validated on both sides. Uploaded icons are out of scope.
- **Visibility.** A VM appears in Machines when its record has an owner. A user sees the VMs they own. An admin sees every owned VM, with the owner filter defaulting to "Mine", as the device inventory does today. Unowned VMs appear only in Administration → Virtual machines → Machines.
- **Adopt** (admin) sets the owner, display name and icon in one step from the raw list. **Release** clears the owner; the record's name, icon, tags and note stay. Transfers use the same owner route. The VM create wizard (phase 5) writes the record when it creates the VM.
- **API.** `PUT …/machines/{uuid}/metadata` gains `displayName` and `icon`. Summaries and details return them. Adopt calls the owner route and then the metadata route from one Server Action. The two calls aren't one transaction. If the second fails, the VM is owned under its libvirt name, and the action reports the failure.

### Permissions

The new ids mirror the device permissions: one id per kind of action, all in the `virtual-machines` category, none in `defaultUserPermissions`, all in `fullPermissions`. They are added to `PermissionId` in `@rebroid/core` and to `shared/permissions/permissions.ts`, with English and Polish names and descriptions in `settingsUsers.json`.

| Id | Allows on owned VMs |
|---|---|
| `virtual-machines:view` | See owned VMs in Machines and open their page. Every other VM permission requires it. |
| `virtual-machines:start` | Start and resume. |
| `virtual-machines:stop` | Shut down, force off and pause. |
| `virtual-machines:restart` | Reboot and reset. |
| `virtual-machines:change-autostart` | Turn autostart on or off. |
| `virtual-machines:edit-details` | Change display name, icon, tags and note. |
| `virtual-machines:configure-console` | Console setup and keyboard layout. |
| `virtual-machines:view-backend-details` | Disks, interfaces, graphics and XML. |
| `virtual-machines:open-console` (exists) | Open the console, view only. |
| `virtual-machines:control-console` (exists) | Keyboard, pointer and resize. |
| `virtual-machines:sync-console-clipboard` (exists) | Clipboard in both directions. |

- **Admins** (`isPlatformAdmin`) have every VM permission on every VM, use scope `all`, and alone manage hosts, owners, the raw Machines list, networks, pools and VM scheduled tasks. The console backend's decision stands: admins get full console control on any VM.
- **Phase 5** adds `virtual-machines:create`, `virtual-machines:delete` and `virtual-machines:change-resources`.
- **Helpers.** A `shared/permissions/virtual-machines.ts` module, next to `vm-console.ts`, exports `virtualMachineAbilities(permissions, isPlatformAdmin)`. It returns one boolean per action, and both the BFF and the components use it.
- **`ShellUser`** gains `canViewVirtualMachines` for the Machines filter and the chooser.

### BFF routes, Server Actions and contracts

- **Server client.** `server/orchestrator/virtual-machines/`:
  - `client.ts` with one function per orchestrator route;
  - `schemas.ts` with `contractObject` response schemas;
  - `caller.ts`, which builds `x-rebroid-vm-user` and `x-rebroid-vm-scope` from `getCurrentUserContext('api')`: `all` for admins, else the owner id;
  - `actions/`, with Server Actions whose first directive is `'use server'`.

  Lifecycle starts pass the existing open-machine quota header, as device starts do.
- **Who calls what.** Mutations use Server Actions through `runSafeAction`, as device lifecycle does. Reads that a client component refreshes, and the two token mints, use BFF routes, as automation run events do. Every route and action:
  - calls `getCurrentUser()` (`getCurrentUserContext('api')` in routes);
  - checks the flag;
  - checks the permission or admin status before calling the orchestrator;
  - answers 404 for VMs outside the caller's scope, as the orchestrator does.
- **BFF routes** under `src/app/api/bff/virtual-machines/`:

  | Route | Calls | Check |
  |---|---|---|
  | `GET machines` | `GET /virtual-machines/machines` | `view` |
  | `GET machines/[hostId]/[uuid]` | machine detail + console info | `view`; hardware fields only with `view-backend-details` |
  | `GET machines/[hostId]/[uuid]/xml` | XML | `view-backend-details` |
  | `POST events` | `POST /virtual-machines/events/token` → `{ streamUrl, expiresAt }` | `view` |
  | `POST machines/[hostId]/[uuid]/console/sessions` | console mint → `{ url, expiresAt, capabilities, clipboard, pointer }` | `open-console` |
  | `GET hosts`, `GET hosts/[hostId]`, `GET hosts/[hostId]/public-key?from=` | hosts | admin |
  | `GET hosts/[hostId]/networks`, `…/storage-pools`, `…/storage-pools/[poolUuid]/volumes` | host inventory | admin |

- **Server Actions** in `server/orchestrator/virtual-machines/actions/`:
  - lifecycle: `start`, `shutdown`, `forceOff`, `reboot`, `reset`, `pause`, `resume`, `setAutostart`;
  - `updateMachineDetails`: name, icon, tags and note;
  - `setUpConsole` and `setKeyboardLayout`;
  - admin only: `adoptMachine`, `assignOwner`, `releaseMachine`;
  - admin, hosts: `createHost`, `updateHost`, `acceptHostKey`, `rekeyHost`, `removeHost`.

  Each returns `ActionResult` with the fresh summary or host.
- **The machine list for Machines.** `/machines` loads managed devices, external devices and VMs in parallel on the server. A VM failure, such as the feature off, a host down or the orchestrator unreachable, never fails the page. The VM part then shows a `Notice` in place of its machines, and devices render as today. The merged model is a `MachineListItem` union, `{ kind: 'android' | 'external' | 'vm', … }`, in `shared/model/machines/`. Each kind keeps its own DTO underneath, so no domain type is widened (ADR-0002).
- **Contracts.** `src/shared/contracts/virtual-machines.ts` aliases the generated DTOs:
  - `VirtualMachineSummary`, `VirtualMachineDetail`, `VirtualMachineList`;
  - `VirtualMachineHost`, `VirtualMachineHostPublicKey`, `HostReadStatus`;
  - `VirtualMachineNetwork`, `VirtualMachineStoragePool`, `VirtualMachineVolume`;
  - `VirtualMachineConsoleInfo`, `VirtualMachineConsoleSession`;
  - `VirtualMachineStreamMessage`;
  - the machine record's icon keys and keyboard layout ids.

  The console session the browser gets is the BFF's own type, `{ url, expiresAt, capabilities, clipboard, pointer }`, with an absolute `wss://` URL built from the browser origin. It never includes the session id separately from the URL. `source-boundaries.spec.ts` covers the new file.

### Live stream

- **The hook.** `useVirtualMachineEvents(scope)` lives in `shared/model/virtual-machines/`. It works like `subscribeToRunEvents`:
  1. `POST /api/bff/virtual-machines/events` mints a token.
  2. It opens `wss://<origin>/api/v1/virtual-machines/events/ws?token=…`. The edge route already exists.
  3. The first message is a full snapshot; later events patch machine summaries, host read states and console automation state in a TanStack Query cache keyed by `['virtual-machines', 'machines']`.
- **Reconnects.** The token's lifetime ends the stream. On a normal close, the hook mints again and reconnects at once. On an error, it backs off from 1.5 s to 30 s. After any reconnect it refetches `GET machines`, so nothing missed is lost. It stops on 401, 403 or 404, and when the page is hidden for over 5 minutes; it resumes on visibility.
- **Consumers.** One subscription per tab, in a provider mounted by the Machines page, the VM machine page, the raw admin list and the full-page console. Other pages don't subscribe.
- **Stale hosts.** For each host, `available`, `stale` and `refreshedAt` drive a per-host `Notice` above the list ("Host lab-2 is unreachable. States are from 14:02.") and a stale marker on that host's tiles. Before the first connect, the host's machines say that the host is connecting, rather than showing an empty list.

### Machines list

- It extends today's device inventory (gallery and `?view=list`), not a new grid. Both views take the new kind.
- **VM tile.** A new **Desktop frame** illustration (`shared/ui/desktop-frame`), the monitor counterpart of the Device frame and the second fixed-palette exception in `DESIGN.md`. It shows the machine record's icon on screen while the VM is stopped, and a static "running" glyph while it runs. No live thumbnail in v1. The state chip uses the shared state badge (below). The host name appears as a caption. The quick action is Start when stopped and Shut down when running. The menu has the actions the user's permissions allow.
- **List view.** Rows with icon, name, Kind, State, Host (VMs) or Source (devices), Owner (admins) and tags (`DataGridTags`).
- **Filters** (URL params, as today): kind, state, owner (admins), host (VMs), tag (VMs). Search matches name, libvirt name, tags and note.
- **Shared state badge.** Extracted now, because both domains need it (ADR-0002): a kind-neutral `MachineStateBadge` (`shared/ui/machine-state`) that takes a tone and a label. Device code maps its status through `getAppStatusKey` and `getAppStatusTone` as before, and VMs add a mapper:

  | libvirt state | Label | Tone |
  |---|---|---|
  | running | Running | success |
  | paused | Paused (+ reason) | warning |
  | shutoff | Stopped | neutral |
  | crashed | Crashed | danger |
  | pmsuspended | Suspended | warning |
  | in-flight shutdown | Shutting down | info |
  | host stale | the state + "stale" | muted |

- **Bulk selection.** VMs join the existing selection bar for Start and Shut down. Mixed selections run each kind through its own action. Force off has no bulk action.

### VM machine page

- **Layout.** It reuses the device page layout (`app-device-layout`) with `placement="top"` forced. The placement toggle is hidden for VMs, and the console player sits above the section content at every width. On phones the two-pane switch (Machine / Sections) works as for devices.
- **Header.** Icon, name, state badge, host, and the power button with a menu:
  - **Start**, or **Resume** when paused.
  - **Shut down**.
  - **Reboot**.
  - **Pause**.
  - **Force off** and **Reset**, both behind a `ConfirmMutationDialog` that says unsaved guest data is lost.
  - **Open full page**.

  Buttons follow the abilities.
- **Tabs** (`?view=`):
  - **Overview:** state and reason, vCPUs, memory, firmware, autostart, persistent, host, owner (admins can change it here too), tags and note. An Edit action opens a `ResponsiveDialog` with name, icon, tags and note.
  - **Console:** readiness (ready, setup required with its reason, restart required, unreachable), the clipboard state with its reason, the pointer, the keyboard layout select, and **Set up console** when needed.
  - **Hardware** (`view-backend-details`): disks, interfaces, graphics, and the XML in the read-only code viewer with a copy button.
  - **Activity** (admins): `ActivityEventsTable` filtered to resource `virtual_machine` with id `<hostId>/<uuid>`, like device activity.
  - **Settings:** autostart. Later phases add resources and deletion.
- **Optimistic state.** An action shows progress on its button until the Server Action returns. The returned summary replaces the cached one, and stream events correct it after. A shutdown shows **Shutting down** until the stream reports the VM stopped, or 120 s pass. After 120 s it shows the real state, with **Force off** offered in a `Notice`.

### Console player

- **Component.** `shared/ui/console-player/` takes a ready session factory, `() => Promise<ConsoleSession>`, and props for capabilities and state. It fetches no VM data. A VM-specific wrapper, `features/virtual-machines/console/vm-console.tsx`, supplies the mint, console info and automation state.
- **noVNC.** `@novnc/novnc` is pinned above 1.7.0 in the catalog, or loaded as its own ESM chunk if no fixed release exists yet (1.7.0 has a top-level `await`). It is imported with `next/dynamic` and `ssr: false`, so it never reaches the server bundle.
  - The player opens the `WebSocket` itself and passes it to `RFB` (noVNC accepts a channel object). It can then read the close code and the reason from the closed list, which noVNC's `disconnect` event doesn't expose.
  - `viewOnly` is set from the session's capabilities. The orchestrator enforces them anyway.
- **Resizing.**
  - The player has a drag handle on its bottom edge, a pointer-events splitter that also works with the keyboard (arrows ±24 px, Home/End for minimum and maximum).
  - The height ranges from 240 px to the viewport height minus the header, and is stored per user in `localStorage` (`rebroid.console-player.height`).
  - Double-clicking the handle fits the guest's aspect ratio to the page width.
  - It uses plain pointer events and `ResizeObserver`, with no CSS features newer than Firefox ESR supports.
- **Scaling modes**, a toolbar menu stored with the height:
  - **Fit**, the default: `scaleViewport`.
  - **1:1**: native size with scrollbars.
  - **Resize guest**: `resizeSession`. Offered only with control, and disabled with a tooltip while an automation holds the resolution.
- **Toolbar**, a slim chrome bar like the device viewer's, collapsing into a menu on narrow widths:
  - Send keys: Ctrl+Alt+Del, Ctrl+Alt+F1–F12, Alt+Tab, Super, Print Screen, and a custom chord builder.
  - Clipboard.
  - Scaling.
  - Fullscreen (`requestFullscreen` on the player).
  - Open full page.
  - Keyboard layout readout.
  - Disconnect.

  All of them follow the capabilities. Without control, the bar shows a **View only** badge and hides input actions.
- **Clipboard panel.** A popover on desktop and a drawer on mobile, with a textarea, **Send to guest** and the last text received.
  - It is enabled only with the clipboard capability and `clipboard.state = agent-connected`.
  - Otherwise it says why in behaviour terms, per reason: no agent connected, the VM has no clipboard channel, the VM uses the SPICE agent, or the host's libvirt is older than 8.4.
- **States shown in place of the screen**, each a `StateView` inside the player frame:

  | Condition | Shows | Action |
  |---|---|---|
  | VM stopped | "The virtual machine is stopped." | Start (`start`) |
  | `console_setup_required` | "The console needs setup." + reason | Set up console (`configure-console`) |
  | `console_restart_required` | "Console setup applies at the next start." | Reboot (`restart`) |
  | `console_unreachable` | "The console socket is outside the mounted directories." | none |
  | `console_forwarding_refused` | "The host refused the console channel." | none; admins get a link to the host |
  | `console_session_limit` | "Too many open consoles." | Retry |
  | connecting | spinner | Cancel |
  | closed | reason text | Reconnect, except for `revoked` and `denied` |

  Close reasons map to texts: `machine_stopped`, `idle`, `expired`, `closed`, `revoked`, `denied`, `upstream_failed`, `console_auth_unsupported`, `protocol_error`, `limit`, `slow_client`. The console never reconnects on its own after `idle`, `revoked` or `denied`. After `machine_stopped`, it reconnects when the stream reports the VM running again, with the same run-change rule as a fresh mint.
- **Automation banner.** While the stream reports `console.automation = active`, a `Notice` (info) above the screen says an automation is using this VM. With `viewerInput = block`, it says that keyboard and pointer input are paused, and the player drops local input.
- **Mobile.**
  - Touch drives the pointer through noVNC's touch handling.
  - A keyboard button focuses a hidden input to raise the on-screen keyboard.
  - The send-keys menu is a drawer.
  - The full-page route hides the shell chrome, as the device full-screen viewer does.
- **Mini-player.** A VM console can be pinned to the existing `PinnedViewerProvider`. The provider gains a VM entry kind that renders the console player at mini size, view-scaled and with input passed through. One pinned viewer at a time, of either kind. It gets its own ticket after the player.
- **The mint flow.** The BFF console route:
  1. checks `getCurrentUserContext`, the feature, `open-console` and `hasPendingViewerRevocation(user, 'vm-console')`;
  2. computes capabilities with `vmConsoleCapabilitiesFor`;
  3. calls the orchestrator mint;
  4. repeats the account, capability-loss and pending-revocation checks after the mint, as `mintViewerGrant` does, and answers 403 without the URL if any fails;
  5. returns the absolute `wss://<origin>/console/vm/sessions/<id>`.

  Each mint is single-use and admits within 60 s, so the player mints again on every connect and reconnect.

### Administration → Virtual machines

All of these are admin-only (`requireAdmin()` in a `virtual-machines` admin layout) and use the settings layout: one full-width column with headings above panels, and `DataGrid` with `fillPage` for lists.

- **Hosts** (`/virtual-machines/hosts`).
  - **Grid:** name, kind (Local / SSH), State (badge with `since`), libvirt and QEMU versions, KVM, machines, and console (`open` / `idle` / last failure). A quick action opens the host.
  - **Add host** opens a `ResponsiveDialog` with name, address, port (22), user, call pool size (3, at most 4, under Advanced) and an optional expected host-key fingerprint. On success, the dialog's second step shows:
    - the public key;
    - the `authorized_keys` line, with a `from=` field that refetches the line;
    - the `sshd_config` Match block;

    each with a copy button, and a "Waiting for the first connection" state fed by the stream.
  - **When the feature is off,** the page does not exist (404, like the other VM pages). With the feature on and no host, the page shows the empty state "No hosts" with the Add host action.
- **Host page** (`/virtual-machines/hosts/[hostId]`).
  - **Sections:**
    - **Status:** state, since, reason. `host-key-changed` shows a danger `Notice` with the pinned and presented fingerprints and **Accept new key**, behind a confirm. `key_unavailable` shows a `Notice` with **Generate new key**.
    - **Connection:** an edit form for name, address, port, user, enabled and pool size.
    - **Access key:** the public key and the two suggestions, and **Re-key**. Re-keying says that the old key stays in use until a connection with the new key succeeds.
    - **Console:** SSH session state and the last failure.
    - **Networks** and **Storage pools:** links to the filtered admin lists.
    - **Remove host:** a `ConfirmMutationDialog`. It says that machine records stay for the grace period.
  - **The local host** shows Status, Console, Networks and Storage pools only, with a caption saying that deployment configuration defines it.
- **Machines** (`/virtual-machines/machines`).
  - **Grid:** libvirt name, display name, host, State, owner (or "Unowned"), vCPUs, memory, autostart, persistent, and a warning icon for a parse warning.
  - **Filters:** host, state, owner (incl. unowned), tag.
  - **Row menu:** lifecycle, Adopt, Change owner, Release, Open machine page (when owned), Open console.
  - **Adopt** opens a `ResponsiveDialog` with an owner picker (users with `virtual-machines:view`, plus admins), the display name prefilled from the libvirt name, and an icon picker.
- **Raw machine page** (`/virtual-machines/machines/[hostId]/[uuid]`):
  - a header with lifecycle;
  - sections for Identity (UUID, libvirt name, host, persistent, owner with Adopt, Change or Release), Hardware, Console readiness and XML.

  It has no console player: the **Open console** button goes to the full-page console. Phase 5's XML editor lands here.
- **Networks** (`/virtual-machines/networks`): a grid of host, name, forward mode, bridge, IP ranges, DHCP range, State and autostart. Read-only until phase 6.
- **Storage pools** (`/virtual-machines/storage-pools`): a grid of host, name, type, path, State, autostart, and capacity with allocation and free space as a resource bar. A row opens `/virtual-machines/storage-pools/[hostId]/[poolUuid]` with its volumes (name, format, capacity, allocation). Read-only until phase 6.

### Scheduled tasks, features, health and backups

- **Scheduler form.**
  - The action list already comes from the orchestrator. The form gains a payload field for the two VM actions: a **machine picker**, a searchable select over `GET machines` with scope `all` that shows display name, libvirt name, host and state. It stores `{ hostId, uuid }`.
  - The strict zod payload in `server/orchestrator/scheduled-tasks/actions.ts` gains that shape for those two types.
  - The task table shows the picked machine's name. A missing machine shows "Machine not found" in the danger tone.
- **Feature flags page.** The `feature.virtual-machines` row is a normal manual toggle. Its description says it adds the Virtual machines pages to Administration and Machines and where hosts are added.
- **System metrics** (System health) shows the VM contribution: one row per host with its state and console line. It never changes the overall status.
- **Backup dialog.** While at least one remote host exists, the create-backup dialog shows one info line: the keyring in a backup also opens remote host keys. The passphrase stays optional.

### Errors and i18n

- **Namespaces.** Two new ones:
  - `machines`: the list, the chooser, kinds, filters and the shared state labels;
  - `virtualMachines`: the machine page, console, admin pages, host states and reasons, icons and keyboard layout names.

  Existing namespaces change too:
  - `shell`: new group and page labels;
  - `settingsUsers`: permission names;
  - `errors`: the codes below;
  - `scheduledTasks`: the picker;
  - `backups`: the keyring line;
  - `platformFeatures`: the unsupported reason;
  - `applications`: renamed routes and texts that say "device list".

  English and Polish together in every ticket. `pnpm i18n:check` must pass.
- **Error codes** added to `errors.json` (en, pl):
  - `open_machine_quota_exceeded`;
  - `console_unavailable_state`, `console_setup_required`, `console_restart_required`, `console_unreachable`, `console_session_limit`, `console_forwarding_refused`;
  - `vm_host_unavailable`, for 503 on a host;
  - `vm_unsupported`, for 422.

  Console close reasons and host state reasons live in `virtualMachines`.
- **Copy rule.** Texts state behaviour only, never advice ("Console setup applies at the next start", not "You should restart").

### Documentation

- **`docs/configuration.md`:** the local host's two mounts and the console settings.
- **`docs/operations.md`:**
  - adding a remote host, with the `authorized_keys` line and `sshd_config` block;
  - accepting a changed host key;
  - re-keying;
  - adopting VMs;
  - renaming "Workflow secret keys" to the orchestrator keyring: it also seals remote host keys, backups carry it, and losing it means re-keying each remote host.
- **`README.md`:** describes Machines and Registry rather than devices and the APK library.
- **`apps/web/DESIGN.md`:** the Desktop frame and the console player.
- **`GLOSSARY.md`:** the three new terms.

## Testing Decisions

- **A good test** checks what the user or caller sees: rendered text and controls, Server Action results, BFF responses and the orchestrator calls they make. Tests don't check component internals or query-cache shapes.
- **BFF routes and Server Actions** (Vitest, server project), with the orchestrator client and `getCurrentUserContext` mocked as in `devices/[id]/definition/route.spec.ts`. For each route and action, they cover:
  - unauthenticated, missing permission, feature off and out-of-scope answers (404);
  - the caller headers: owner id for users, `all` for admins;
  - the quota header on start;
  - the console mint repeating its checks after minting: a revocation that appears between the two checks returns 403 and no URL;
  - error mapping to the error codes.
- **Permissions.** Unit tests for `virtualMachineAbilities` covering every id, the `view` prerequisite and admins.
- **Components** (Vitest, client project, with `*-preview.tsx` and preview data as the pages use today):
  - the Machines list with all three kinds, the filters, a stale host `Notice`, and a VM failure that leaves devices visible;
  - the VM page tabs and the actions shown per ability;
  - the adopt dialog;
  - the add-host steps;
  - the host-key-changed `Notice`;
  - the scheduler machine picker.
- **Console player** against a fake RFB server: `@rebroid/rfb/testing` is served over a WebSocket in the test. It covers:
  - view-only;
  - the scaling modes;
  - send keys;
  - clipboard enabled and disabled per reason;
  - every in-place state and close reason, and which of them offer Reconnect;
  - the automation banner;
  - the splitter's keyboard control;
  - the height persisting.
- **Stream hook:** snapshot then patch, re-mint on a normal close, backoff on an error, refetch after a reconnect, and stop on 403.
- **Shell:** the navigation config for each role and flag combination, the redirects from every old route, and the chooser showing only the allowed kinds.
- **Playwright e2e:**
  - Machines with a mixed inventory;
  - the VM page with the player at desktop and mobile sizes;
  - the Hosts add flow, against the orchestrator's in-memory libvirt fake in the test stack;
  - navigation regrouping.

  Firefox is in the Playwright project list for the player and the splitter.
- **Existing guards:** `page-layout-contract.spec.ts`, `source-boundaries.spec.ts`, `feature-gated-routes.spec.ts` (VM routes are feature-gated except Hosts) and `page-outage-matrix.spec.tsx` (a VM outage must not fail Machines).
- **Checks:** `pnpm check` from the root, plus `pnpm openapi:check` after the machine record change.

## Out of Scope

- Creating, editing and deleting VMs, templates, the ISO and image library in Registry (phase 5), networks and storage writes, snapshots (phase 6), Windows specifics (phase 7) and the ReDroid appliance (phase 8).
- Automations on VMs and target-typed workflows (phase 4). The Machines shell only reserves the kind names they will use.
- SPICE and RDP consoles. The player's session factory and state table leave room for them.
- Container workspaces (ADR-0009): the chooser lists the kind once that domain exists.
- Live VM thumbnails on tiles, console recording, audio and uploaded icons.
- Moving the device viewer onto the console player (ADR-0002: only when it pays off for devices).
- Scheduled tasks for non-admins.

## Further Notes

- **Order.** The shell (tickets 01–03) lands before any VM page, so VM pages are built at their final routes. Tickets 04–06 can start alongside it.
- **ADR-0004 amendment:** the list of stored data becomes "its owner, tags, notes, display name, icon and console settings such as the guest's keyboard layout."
- **ADR-0002** stays: Machines is a combined presentation over two domains, with no shared model (ADR-0008).
- **Parent spec.** Its "Shared UI changes" section is superseded by this spec's information architecture, and its phases gain a last phase, container workspaces (ADR-0009).

## Open decisions for the user

**Decided (2026-12-17):** all three as the default: Hosts, activity for admins only, and the mini-player in v1 (ticket 15).

1. **"Hosts" or "Connections"** for the VM admin item. The default is **Hosts**: the glossary, health and the API all say host, and every row is a machine you SSH into. "Connections" is virt-manager's word.
2. **VM activity tab for owners.** The default mirrors devices, with activity for admins only. The alternative shows owners their VM's activity, including "Outside Rebroid" changes.
3. **Mini-player in v1.** The default ships it as its own ticket (15) after the player. The alternative drops it until devices and VMs share the player.

## Tickets

Graph:
- 01, 04, 05 and 06 can start now.
- 02 needs 01. 03 and 19 need 02.
- 07 needs 04.
- 08, 10 and 17 need 07.
- 09 needs 02, 05, 06, 08 and 10.
- 12 needs 08 and 10.
- 11 needs 09 and 12.
- 13 needs 08.
- 14 needs 05, 08 and 10.
- 15 needs 11.
- 16 and 18 need 13.
- 20 needs everything else.

- [01 Navigation regrouping](issues/01-navigation-regrouping.md)
- [02 Machines routes, redirects and recent machines](issues/02-machines-routes-and-redirects.md)
- [03 Registry: APK library and review in one page](issues/03-registry.md)
- [04 VM permission ids and abilities](issues/04-vm-permissions.md)
- [05 Machine records: display name and icon](issues/05-machine-records.md)
- [06 Shared machine state badge](issues/06-machine-state-badge.md)
- [07 VM server client, contracts, BFF reads and errors](issues/07-vm-client-contracts-and-reads.md)
- [08 Live VM event stream hook](issues/08-vm-event-stream.md)
- [09 VMs in the Machines list](issues/09-vms-in-machines-list.md)
- [10 VM lifecycle Server Actions](issues/10-vm-lifecycle-actions.md)
- [11 VM machine page](issues/11-vm-machine-page.md)
- [12 Console player and VM console](issues/12-console-player.md)
- [13 Hosts admin](issues/13-hosts-admin.md)
- [14 Raw machines admin and adoption](issues/14-raw-machines-and-adoption.md)
- [15 VM console in the mini-player](issues/15-console-mini-player.md)
- [16 Networks and storage pools admin](issues/16-networks-and-storage-admin.md)
- [17 VM actions in the scheduler](issues/17-scheduler-machine-picker.md)
- [18 Feature flag, health and backup dialog](issues/18-flag-health-backup.md)
- [19 New machine chooser](issues/19-new-machine-chooser.md)
- [20 Operator docs, design docs and end-to-end tests](issues/20-docs-and-e2e.md)
