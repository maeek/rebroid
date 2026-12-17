# Egress gateways

Status: resolved

## Problem Statement

People who run Android devices in Rebroid want some devices to reach the internet through a VPN instead of the server's own connection. They might want to appear in another country, keep the server's public IP out of an app's view, or reach a private network. Today the only built-in option is ReDroid's HTTP proxy boot argument. Apps can ignore it, and UDP and DNS go around it.

The usual Docker approach, putting the device container in the VPN container's network namespace, doesn't fit Rebroid. It allows one device per VPN container. It takes away the device's own IP, which ADB, the display service and the firewall all depend on. It lets Android's network daemon rewrite the VPN's own routing and firewall rules. And it means restarting the device whenever the VPN container restarts.

Admins also need a guarantee: if the VPN breaks, a device set to use it must not quietly fall back to the server's connection.

## Solution

Admins register an **egress gateway** under a new **Networking** section of Administration, next to Firewall. In this version a gateway points at a VPN container the admin already runs. Rebroid doesn't need to know which VPN it is.

On a device's Network tab, people with permission choose an **Internet route**: **Direct** (the server's connection) or **Through an egress gateway**. The choice applies immediately, with no restart. Any number of devices can share one gateway, and they share its exit IP.

ADB, the display service, Rebroid services and local addresses always connect directly. If the gateway, its tunnel or the host rules are missing, the device simply has no internet. The existing network access modes (Approved destinations, Internet only, Unrestricted) keep working for devices that use a gateway.

Automations can switch a device's gateway for the length of a run. Rebroid puts the previous route back when the run ends, is cancelled, or the orchestrator restarts.

Plain HTTP proxies need no new feature. ReDroid's proxy boot arguments already work through a device's container arguments.

## User Stories

### Gateway administration

1. As a platform admin, I want a Networking section in Administration holding Firewall and Egress gateways, so that network policy settings are in one place.
2. As a platform admin, I want the Docker Networks page to stay under Server, so that runtime inventory stays apart from policy.
3. As a platform admin, I want to see every egress gateway in a grid with its name, container, state, last exit IP and how many devices use it, so that I can tell at a glance what each one is doing.
4. As a platform admin, I want to add an egress gateway by naming it and picking one of my running containers, so that I can reuse a VPN container I already run.
5. As a platform admin, I want the container picker to hide Rebroid's own containers, so that I can't point a gateway at the orchestrator or a device.
6. As a platform admin, I want the form to tell me Rebroid attaches the container to an egress network and adds a small router to it, so that I know my container will be changed.
7. As a platform admin, I want to test a gateway and see its exit IP and country, so that I can check the tunnel works before devices use it.
8. As a platform admin, I want the exit-IP check to run only when I ask, so that Rebroid doesn't call an outside service in the background.
9. As a platform admin, I want each gateway to show Connected, Reconnecting, Container stopped or Tunnel down, so that I know why devices might have no internet.
10. As a platform admin, I want to rename a gateway, so that the name people see stays meaningful.
11. As a platform admin, I want deleting a gateway that devices use to be refused, with those devices listed, so that devices don't quietly lose their VPN.
12. As a platform admin, I want to delete a gateway no device uses, so that the list stays tidy, and I want Rebroid to remove its egress network and router when I do.
13. As a platform admin, I want Rebroid to keep a gateway working after my VPN container is recreated or restarted, so that I can update it with compose without reconfiguring Rebroid.
14. As a platform admin, I want an audit-log entry when a gateway's container ID changes, so that I can tell when the container behind a name was replaced.
15. As a platform admin, I want creating, editing, deleting and testing gateways to be audit-logged, so that changes to device routing are traceable.
16. As a platform admin, I want the Egress gateways page to say the feature is unavailable, and why, when the host can't support it, so that I don't set up something that can't work.
17. As a platform admin, I want the Egress gateways feature to need the Firewall feature, so that routing is always backed by the host firewall.
18. As a platform admin, I want turning off the Firewall or Egress gateways feature to be refused while any device uses a gateway, with those devices listed, so that turning a feature off never sends their traffic out directly.

### Choosing a gateway for a device

19. As a device owner with permission, I want an Internet route section on the device's Network tab with Direct and Through an egress gateway, so that I can choose how the device reaches the internet.
20. As a device owner, I want the gateway picker to show each gateway's state, so that I don't pick one that's down without knowing.
21. As a device owner, I want a route change to apply immediately without restarting the device, so that I can switch while it's running.
22. As a device owner, I want to be told that open connections drop when I switch, so that I'm not surprised by apps reconnecting.
23. As a device owner, I want the section to say that Rebroid services and local addresses always connect directly, so that I understand what the gateway covers.
24. As a device owner, I want a notice on the Network tab when my device's gateway is unreachable, so that I know why the device has no internet.
25. As a device owner, I want a hint when my access mode is Approved destinations with only local addresses, so that I know the gateway won't do anything.
26. As a device owner, I want to choose the internet route when I create a device, set to Direct by default, so that the device is routed correctly from its first boot.
27. As a device owner, I want a device whose gateway is down to still start, with a warning, so that work that doesn't need the internet isn't blocked.
28. As a device owner, I want my device's gateway to stay set after Recreate and profile changes, so that rebuilding a device doesn't change its route.
29. As a device owner, I want the Internet route section hidden for external ADB devices, so that I'm not offered something that can't apply to them.
30. As a user without the egress gateway permission, I want the section to say I need permission instead of showing controls, so that I know why I can't change it.

### Seeing that a gateway is used

31. As a device owner, I want a small key icon next to a device in the devices grid when it uses a gateway, so that I can spot routed devices without the grid repeating gateway names.
32. As a device owner, I want the key icon's tooltip to name the gateway and its state, so that I can get details without leaving the grid.
33. As a device owner, I want the key icon to turn to a warning colour when the gateway is down, so that broken routing stands out.
34. As a device owner, I want one line on the device Overview with the gateway's name and state, linking to the Network tab, so that I always see how the device reaches the internet.

### Leak protection and ADB

35. As an admin, I want a device's routing rules installed before the device container starts, so that Android's first network traffic already goes through the gateway.
36. As an admin, I want a device using a gateway to have no internet whenever the gateway can't be reached, so that it never falls back to the server's connection.
37. As an admin, I want traffic dropped when the VPN's tunnel goes down and the VPN container falls back to its Docker network, so that a broken tunnel doesn't leak.
38. As an admin, I want a separate firewall rule that blocks a routed device's internet traffic unless it's going to its gateway, so that losing the routing rules still fails closed.
39. As an admin, I want the router to put its rules back if the VPN container rewrites its firewall, so that a VPN reconnect doesn't leave forwarding broken or open.
40. As an admin, I want the router to never pass traffic from one device to another, so that sharing a gateway doesn't break device isolation.
41. As an admin, I want ADB, scrcpy and the display service to stay on each device's own network, so that viewing and controlling a device never depends on the VPN.
42. As an admin, I want routed devices' DNS to go through the gateway and not to local resolvers, so that lookups don't reveal what the device is doing.
43. As an admin, I want IPv6 turned off on device and egress networks, so that IPv6 traffic can't get around IPv4-only rules.
44. As an admin, I want a reused device IP or subnet to never pick up an old device's rules, so that one device's route can't affect another.
45. As an admin, I want routing rules restored with the firewall rules after a host reboot or a firewall agent restart, so that protection comes back before devices do.
46. As an admin, I want routing changes rolled back together with firewall changes when a commit fails, so that the host never ends up half-configured.

### Automations

47. As an automation author, I want a step that sets a device's egress gateway or Direct, so that a workflow can change the device's exit country or network.
48. As an automation author, I want that switch to last only for the run, so that a workflow doesn't permanently change a device's routing.
49. As an automation author, I want the previous route restored when the run finishes, is cancelled, or the orchestrator restarts mid-run, so that devices always end up as they were.
50. As an automation author, I want the step to finish only once the new route is installed and the gateway is healthy, so that the next step runs on the new network.
51. As an automation author, I want an option to wait until the exit IP changes, so that country-switching workflows can confirm the switch.
52. As an admin, I want a run's permission to use the gateway checked again during preparation, so that a revoked permission or deleted gateway stops the run.
53. As an admin, I want AI-driven gateway switches to be based on fresh gateway state, so that the AI doesn't act on stale information.
54. As an admin, I want two runs switching the same device to be serialized, so that the device's final route is predictable.

### Permissions, portability and operations

55. As a platform admin, I want a separate permission to use egress gateways, so that I decide who can route devices through a VPN.
56. As a platform admin, I want only platform admins to manage gateways, because the router gets network-admin rights inside another container.
57. As a device owner, I want an imported device that refers to an unknown gateway to fall back to Direct with a warning, so that imports work across servers.
58. As an operator, I want a guide explaining egress gateways, their host requirements and how to point one at a VPN container, so that I can set it up without reading code.
59. As an operator, I want to keep using ReDroid's proxy boot arguments for plain HTTP proxies, so that simple cases need no gateway.

## Implementation Decisions

### Routing model

- A device keeps its own network namespace, IP and per-app network. The **host** sends the device's internet-bound traffic to the gateway using policy routing. The device never joins the gateway's network namespace.
- For each routed device the host has two rules, both matching the device's IP **and** its per-app bridge:
  1. Look up the main table, ignoring its default route. Every specific route (Docker bridges, LAN, Rebroid services) resolves normally, which keeps ADB and the display service local.
  2. Look up a per-gateway table holding a default route via the gateway's IP and a higher-metric unreachable default.
- The firewall agent owns a fixed range of rule priorities and table IDs. When it reconciles, it removes anything in that range it didn't install.
- Each device gets a fixed IP on its per-app network, so its rules can be installed before the container starts. This is the same window the firewall already uses for restricted startup.
- Because the host still sees real destinations as it forwards packets, the existing access modes keep applying to routed devices.

### Egress network and adapter

- Each gateway gets its own **egress network**. Rebroid attaches the user's VPN container to it with a fixed IP. Device networks are never attached to an egress network.
- Rebroid runs a small **egress adapter** container in the VPN container's network namespace, with network-admin rights and nothing else: no Docker socket and no secrets. It:
  - turns on IPv4 forwarding and NATs traffic arriving from the egress network;
  - never forwards out of a Docker-managed interface. The orchestrator gets that list of interfaces by inspecting the VPN container and passes it in. This covers both tunnel fallback and traffic between devices;
  - checks its rules every few seconds and puts them back;
  - reports health locally: its rules are present, and there's a default route out of a non-Docker interface.
- The adapter is a new image in the repo. It doesn't know which VPN is running or what its tunnel interface is called.

### Fail-closed layers

1. The unreachable default route in each gateway table.
2. A firewall rule that drops a routed device's traffic unless it's going to its egress bridge or to an allowed local address.
3. The adapter's rule against forwarding out of Docker interfaces.
4. Rules installed before the device container starts.

Changes are ordered so every partial state fails closed: the drop rule goes in before the routes, and removal goes in reverse. Rolling back after a failed commit restores routes and firewall rules together from the last committed state.

### Host requirements, checked by the firewall agent

- Reverse-path filtering needs no change: the device's own `from <ip> iif <bridge>` gateway rule makes the reverse-path check pass even in strict mode, and `/proc/sys` is read-only for the firewall agent. (Changed after the namespace lab; see Comments.)
- An accept rule from a routed device's per-app bridge to its gateway's egress bridge, ahead of Docker's isolation between networks, in the same anchor chain the firewall agent uses today (`DOCKER-USER`, or `FORWARD` on Podman).
- Device and egress networks are created with IPv6 explicitly off. IPv6 forwarding is dropped for routed devices.
- DNS from routed devices to the Docker and host resolvers is blocked. Devices use a public resolver, which they reach through the gateway.
- Hosts without bridge networking (for example rootless Podman) report the feature as unavailable through the existing runtime host-capabilities contract.

### Module changes

- **Shared firewall policy (core):** the per-app firewall policy gets an optional egress section: gateway IP, egress bridge and table. Validation rejects an egress section that's malformed or conflicts with another policy.
- **Firewall agent:** installs, reconciles and rolls back policy routing, the drop rule, reverse-path filtering and the bridge accept rule together with the existing chains. Its HTTP contract is unchanged apart from the policy shape.
- **New orchestrator egress gateway module** (a deep module with a small public API):
  - Commands: create, rename, delete, test connection, assign a device's route, release a device's route.
  - Queries: list gateways with state and device counts, get a device's route and gateway state.
  - It owns gateway records, the egress network, attaching the VPN container, the adapter's lifecycle, watching Docker events for the source container by name, recording container ID changes, and health.
  - It goes through Docker contracts and the Docker module, and asks the network policy module to apply the egress section through the per-app policy gate.
  - Other modules use only its exported contract.
- **Network policy module:** builds the egress section of a device's policy from the device's assigned gateway, and keeps the startup guard covering routed devices.
- **Docker module:** new contract methods to create an egress network, attach and detach a container with a fixed IP, run and remove the adapter, inspect a container's Docker-managed interfaces, and watch events for a container name. Device container creation sets a fixed IP and turns IPv6 off.
- **Android apps module:** the device stores an optional egress gateway id. It survives Recreate and profile changes. Device detail and list responses include the route and gateway state.
- **Feature flags:** a new egress gateways feature that needs the firewall feature. Turning off either one is refused while any device has a gateway.
- **Permissions:** a new permission to use egress gateways. Assigning a gateway needs it and the existing configure-egress permission. Managing gateways is for platform admins.
- **Automations:** a new step to set a device's egress gateway, scoped to the run. Before switching, it writes a durable restore record (device, previous gateway or Direct). The record is applied on finish, on cancel, and when an interrupted run is recovered after a restart. Preparation checks the account's permission and that the gateway exists. AI-driven switches need fresh gateway state. Switches are serialized through the per-app policy gate.
- **Web:** the Networking navigation section, the egress gateway list and form, the Internet route section on the device Network tab and in the create-device form, the grid key icon with a tooltip, and the Overview line. Browser and server DTOs follow the existing shared contracts, and requests go through the BFF.
- **Docs:** an operator guide for egress gateways and their host requirements. The architecture belongs in the contributing docs.

### Schema (initial SQLite schemas, edited directly during prerelease)

- **Egress gateway:** id, name, source type (only an existing container for now), container name, last seen container ID, egress network name, the gateway's IP on that network, created and updated times.
- **Device:** a nullable egress gateway id, and a fixed IP on its per-app network.
- **Automation run restore record:** run id, device id, previous gateway id or Direct, and whether it's been applied.

### Gateway states

`connected`, `reconnecting`, `container-stopped` and `tunnel-down`. A device's route shows Direct, or the gateway with its state.

### Behaviour

- Deleting a gateway that devices use is refused, and the refusal lists those devices.
- A device whose gateway is down still starts, with a warning.
- Import maps unknown gateway ids to Direct, with a warning.
- All devices on one gateway share its exit IP.

## Testing Decisions

A good test exercises a module through its public interface and asserts on behaviour other code or the host would see: the commands sent to the host, the HTTP results, the state that's stored, the UI that's rendered. It doesn't assert on private helpers or the order of internal calls, except where ordering is the behaviour (fail-closed commit order).

Four seams, all following existing patterns:

1. **Firewall agent**, through its HTTP server and policy commands, with a fake command runner, like the existing server and firewall tests. Covers:
   - an egress policy installs both rules, the gateway table with its unreachable default, the drop rule, reverse-path filtering and the bridge accept rule;
   - the drop rule goes in before the routes, and removal runs in reverse;
   - a failed commit leaves the previously committed routes and rules alone;
   - rules match both IP and bridge;
   - stale rules in Rebroid's range are removed, and rules outside it are left alone;
   - startup recovery reinstalls routes with the saved policies.
2. **Orchestrator egress gateway module**, through its public API, with fake Docker ports and a fake firewall agent client, like the network policy service spec and the automation step executor spec. Covers:
   - creating a gateway attaches the container and starts the adapter, and deleting it cleans up;
   - deleting a gateway that's in use is refused;
   - turning off either feature while gateways are in use is refused;
   - assigning and releasing a device's route sends the right policy through the gate;
   - a route assigned before start is installed before the container starts;
   - Docker events for a recreated container re-attach it, re-create the adapter and record the ID change;
   - state transitions;
   - the run-scoped automation step: restore on finish, cancel and recovery, permission checked again at preparation, serialized switches.
3. **Web**, with Playwright end-to-end tests against a mocked backend, like the existing operator journey and app configuration layout specs. Covers:
   - the Networking navigation;
   - the gateway list, form, test connection and blocked delete;
   - the Internet route section, including the permission, unreachable, hidden-for-external-devices and Approved-destinations-hint cases;
   - the create-device field;
   - the grid key icon and tooltip, and the Overview line.
4. **Real routing and the adapter**, with a manual checklist in the test stack (never on a host with a real deployment), in the style of the display sidecar's manual scrcpy verification. It runs first, as a spike, before the design is built:
   - two devices on separate per-app networks share one gluetun gateway and exit through it;
   - ADB and the display service keep working;
   - stopping the tunnel, stopping the container and flushing the host rules each leave nothing on the uplink (packet capture);
   - a gluetun reconnect is followed by the adapter restoring its rules;
   - the ReDroid default DNS doesn't leak;
   - replies pass reverse-path filtering on default Ubuntu and Debian, and with strict mode;
   - live switching works, and how long it takes is measured.

   If the spike contradicts a decision here, update this spec before implementation continues.

## Out of Scope

- Rebroid starting VPN containers from templates, and a separate exit IP per device.
- An "existing router" source: a network plus a router IP.
- Proxy gateways that apps can't bypass (for example tun2socks).
- Restricting a gateway to particular groups.
- IPv6 routing.
- Rootless Podman and hosts without bridge networking.
- Sending traffic Rebroid itself makes (APK pushes, image pulls) through a gateway.
- A UI for ReDroid's HTTP proxy boot arguments.

## Further Notes

- **Why not share the VPN's network namespace:** that design was considered and rejected. It allows one device per gateway, takes away the device's own IP (which device lookups, ADB, the display service and the firewall rely on), lets Android's network daemon interfere with the VPN's kill switch, and couples device restarts to gateway restarts.
- **VPN containers change their own firewall:** they (gluetun, for example) block forwarding by default and may rewrite their firewall when the tunnel reconnects, which is why the adapter keeps checking its rules. Their default inbound blocking doesn't matter, because devices are never inside the gateway's network namespace.
- **Docker's address rewriting:** Docker's masquerade rule rewrites routed device traffic to the egress bridge's address before it reaches the gateway. That's harmless, but the gateway can't tell devices apart.
- **Gateway assignment is a firewall policy change:** it falls under the repository's firewall invariants. That means the shared per-app policy gate, staging before applying host rules, atomic commit, and recovery from the last committed rules.
- **Earlier design history:** the conversation behind this spec considered sharing the network namespace, using an existing container versus a managed one, and the UI layout. The decisions above supersede the earlier draft.

## Comments

### 2026-12-13: namespace lab (ticket 01) and design changes

The real-routing spike could not run on the implementation machine (macOS with a Podman machine that
hosts the user's own work). A partial lab ran instead: Linux network namespaces inside one throwaway
privileged container, emulating Docker bridges, Docker isolation and masquerade, a gluetun-style VPN
namespace and an uplink. 52 checks passed (shared exit, local traffic direct, DNS blocked, device
isolation, adapter hairpin and fallback drops, fail closed in every case except removing both the ip
rules and the iptables rules, which is the expected layer-4 case; live switch applied in ~0.3 s, open
masqueraded flows lose about one packet). Details: `issues/01-real-routing-spike.md`.

Design changes from the lab, applied before the remaining tickets:

1. No reverse-path filtering change (see Host requirements). The agent never writes `rp_filter`.
2. The firewall agent image needs `iproute2` (busybox `ip` lacks `-batch` and tables above 255).
3. A missing egress bridge installs only the gateway table's unreachable default for that gateway (fails
   closed) instead of failing the whole commit; the egress module re-applies its devices' policies after it
   re-creates an egress network.
4. The adapter keeps an `ip rule` sending replies to the egress subnet through the main table, so a VPN
   that sends all unmarked traffic into its tunnel table still delivers replies; its health check also
   verifies the reply route.
5. The adapter accepts related ICMP leaving the egress interface and clamps TCP MSS to the path MTU, so
   uploads larger than the tunnel MTU don't stall.
6. The nftables adapter can't route through an engine that isolates networks (Docker's nftables backend);
   the agent reports egress routing as unsupported there and the Egress gateways page shows it unavailable.
7. Story 23's "local addresses always connect directly" holds for destinations with a specific route in
   the host's main table; a private address the host reaches only through its default route goes through
   the gateway. Not a leak; the UI and guide word it that way.
8. The agent re-checks its ip rules periodically and restores them from committed state, since tools such
   as systemd-networkd remove foreign rules.

**The real spike is still owed**: run the manual checklist in `apps/egress-adapter/README.md#manual-verification`
on a native Linux host (Ubuntu LTS and Debian stable, rootful Docker with iptables and with its nftables
backend, and rootful Podman with netavark) using the test stack, a real gluetun container and two ReDroid
devices, never on a host with a Rebroid deployment.


### 2026-12-13: implementation notes and known limits

Implemented across tickets 01-14 (see each ticket's `## Answer`). Decisions and limits worth knowing:

- **Restore keeps the gateway.** Restored devices keep their gateway (fail closed); gateways are re-discovered
  by container name, and a missing container shows **Container stopped**. The restore preview and result warn
  about each routed device. Unapplied automation restore records are applied in the staged database.
- **Device definition YAML** refers to gateways by name (`spec.network.egressGateway`), since ids are random per
  server. Unknown or unavailable names import as Direct and appear in the not-applied notice.
- **One gateway per container.** Two adapters in one network namespace would fight over the same chains, so a
  container backs at most one gateway and the picker hides used containers.
- **Turning off Firewall in the console also turns off Egress gateways** in the same request (still refused while
  any device is routed or an automation restore points at a gateway).
- **Unresolvable gateway or bridge** (transient: gateway being created, or an engine whose bridge can't be
  resolved): the device gets a policy allowing only Rebroid's own destinations, so it has no internet, but the
  host-resolver DNS drop needs the device's bridge and isn't installed in that window.
- **IPv6** is turned off inside a container only when it's created with a gateway; a device switched to a
  gateway later relies on the network's IPv6 being off and the agent's IPv6 forward drop.
- **Device create race:** creating a device with a gateway isn't serialized with a feature turn-off (the record
  is saved later by the provisioning job); route changes on existing devices are.
- **Cloned devices start Direct.**
- The MSS clamp needs the host's `xt_TCPMSS` module (documented in the guide); unconfirmed on real hosts.
