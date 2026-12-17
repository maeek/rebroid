# Raw machines admin and adoption

Status: ready-for-agent
Type: task
Blocked by: 05, 08, 10

Spec: ../spec.md (Machine records: Visibility, Adopt; Administration → Virtual machines: Machines, Raw machine page).

- **Raw list.** `/virtual-machines/machines`, a DataGrid of every libvirt machine (scope `all`) with an Unowned filter, a parse-warning marker and a row menu.
- **Raw machine page.** `/virtual-machines/machines/[hostId]/[uuid]` with Identity, Hardware, Console readiness and XML, and lifecycle actions.
- **Adoption.** Server Actions `adoptMachine` (owner, then metadata, reporting a partial failure), `assignOwner` and `releaseMachine`.
- **Adopt dialog.** An owner picker over users with `virtual-machines:view` plus admins, the display name prefilled from the libvirt name, and an icon picker.

Done when: tests cover adopt, transfer and release, the partial failure message, an unowned VM appearing in its new owner's Machines after adopt (via the BFF), and a parse-warning row.
