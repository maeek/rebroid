# Raw machines admin and adoption

Status: resolved
Type: task
Blocked by: 05, 08, 10

Spec: ../spec.md (Machine records: Visibility, Adopt; Administration → Virtual machines: Machines, Raw machine page).

- **Raw list.** `/virtual-machines/machines`, a DataGrid of every libvirt machine (scope `all`) with an Unowned filter, a parse-warning marker and a row menu.
- **Raw machine page.** `/virtual-machines/machines/[hostId]/[uuid]` with Identity, Hardware, Console readiness and XML, and lifecycle actions.
- **Adoption.** Server Actions `adoptMachine` (owner, then metadata, reporting a partial failure), `assignOwner` and `releaseMachine`.
- **Adopt dialog.** An owner picker over users with `virtual-machines:view` plus admins, the display name prefilled from the libvirt name, and an icon picker.

Done when: tests cover adopt, transfer and release, the partial failure message, an unowned VM appearing in its new owner's Machines after adopt (via the BFF), and a parse-warning row.

## Answer

- **Routes.** `/virtual-machines/machines` (feature-gated) and `/virtual-machines/machines/[hostId]/[uuid]` under a new `virtual-machines/layout.tsx` that only calls `requireAdmin()`, so Hosts (ticket 13) can sit beside them without the feature gate. The nav's `unbuiltPages` set no longer lists Machines.
- **Actions** in `server/orchestrator/virtual-machines/actions/adoption-actions.ts`, named like ticket 10's: `adoptVirtualMachineAction`, `assignVirtualMachineOwnerAction`, `releaseVirtualMachineAction`. All admin-only. The owner must be an enabled account that is an administrator or has `virtual-machines:view` (checked server side, 422 with `errors.accounts.vmOwnerNotEligible`). Adopt returns `{ annotation, details: 'saved' | 'failed', detailsError? }`: the owner is set whenever the action succeeds, and `failed` means the name and icon did not save, shown as a warning toast ("owned under its libvirt name"). The client gained `setOwner`.
- **Display name.** Adopt prefills the libvirt name; leaving it unchanged stores no display name (null), so the machine keeps showing the libvirt name.
- **Shared pieces.** `shared/ui/machine-icon/` (`MachineIconGlyph`, `MachineIconTile`, `MachineIconPicker`) for ticket 11's edit dialog and the VM tiles to reuse; no icon reads as the Desktop glyph, and the picker shows that tile as chosen. openSUSE and FreeBSD have no Tabler brand glyph, so they use a leaf and a flame. `listVirtualMachineAccounts` (server/users) feeds the owner picker and the Owner column.
- **List.** DataGrid `fillPage` with search, filters (host, state, owner incl. Unowned, tag) in the standard filter sheet, a row quick action (Start / Shut down), a row menu (lifecycle, Adopt or Change owner and Release, Open machine page when owned, Open console, Open raw page), a warning icon for a parse warning and a `HostReadStatusNotices` per stale host. Force off and reset ask first. It uses the single live stream through `VirtualMachineEventsProvider`. The grid reuses the `resources` search scope instead of adding one.
- **Raw page.** Header with Start or Shut down, a More menu for the rest and a link to the owned machine page; Identity (with Adopt, Change owner, Release), Hardware, Console readiness (with Open console) and XML. A failed or forbidden XML read shows a Notice and never fails the page. Overlays use `ResponsiveDialog`: dialog on desktop, drawer on phones.
- **Links to later tickets.** Open machine page goes to `/machines/vm/[hostId]/[uuid]` (ticket 11) and Open console to `/viewer/vm/[hostId]/[uuid]` (ticket 12); both 404 until those land.
- **Preview.** The orchestrator's in-memory libvirt backend exists only inside its Jest test worlds, so the browser check used fixtures: `skeleton-contract-test?editor=vm-raw-machines` and `vm-raw-machine` (`features/virtual-machines/admin/raw-machines-preview.tsx`). Checked in light, dark, OLED and phone width. The preview's actions call real Server Actions and so fail without a libvirt host.
- **Tests.** Adopt, transfer, release, the partial failure, the Unowned filter, the parse-warning marker and the owner's Machines after adopt (an in-memory orchestrator behind the real BFF route) are covered in `adoption-actions.spec.ts`, `raw-machines-page.spec.tsx` and `raw-machine-page.spec.tsx`.
- **Merge notes.** Ticket 13 will touch the same lines of `protected-navigation-config.ts` (`unbuiltPages`) and its spec, `feature-gated-routes.spec.ts` and the end of `virtualMachines.json` (I added top-level `icon` and `admin` keys).
