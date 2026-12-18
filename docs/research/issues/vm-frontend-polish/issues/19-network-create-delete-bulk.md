# 19: Create, delete and bulk-manage networks

**What to build:** Admins can add a network, delete networks, and run bulk and context-menu actions from the grid (backend write support included).

**Blocked by:** 09

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] Add network flow with validation
- [x] Delete with typed or confirmed protection
- [x] Bulk and context actions in the grid
- [x] Tests against the in-memory libvirt

## Answer

- Add network: header button on the Networks page opens `NetworkAddDialog` (ResponsiveDialog: dialog on desktop, drawer on phones). Fields: host (when several answer), name, NAT or isolated, optional bridge name, IPv4 address and prefix, optional DHCP range, autostart, start now. Rules live in `shared/model/virtual-machines/network-definition.ts` (name pattern, taken name on the host, host address inside the subnet, ordered DHCP range inside the subnet clear of the network's own address); the orchestrator checks the same in `network-definition.rules.ts`. After creating, the page opens the new network; a failed start or autostart step is reported as a warning toast (`incomplete`).
- Delete: stopped networks only. The network page has a Delete network danger section with a typed-name confirmation; the grid has Delete selected in the selection bar (applies to the stopped networks of a selection) and a context-menu entry. Both dialogs name attached machines first (read on demand with `readNetworkAttachedMachinesAction`, or from the page data) and say when that could not be checked.
- Orchestrator: `POST /virtual-machines/hosts/:hostId/networks` and `DELETE .../networks/:uuid` (administrators, feature gated). Taken names are a 409 `conflict`, invalid settings a 400 `validation`, deleting an active network a 409. `LibvirtNetworkLifecyclePort` gained `define` and `remove` (adapter and in-memory fake); `networkDefineXml` and `networkUndefine` were added to the libvirt-rpc allowlist and regenerated. OpenAPI got only the new entries; `schema.ts` was regenerated.
- Web: Server Actions `createVirtualMachineNetworkAction`, `removeVirtualMachineNetworkAction`, `readNetworkAttachedMachinesAction`; `useNetworkActions().remove`; en and pl copy.
- Tests: orchestrator controller tests against the in-memory libvirt, rules and XML specs; web action, model and component specs. Only targeted tests, typecheck and lint were run. No browser check was done (dev servers are off limits).
