# 07: Admin Machines grid: selection, actions, confirmations

**What to build:** The admin Machines list gets checkboxes with bulk actions, a context menu, a Refresh button, Unowned shown as `--`, and confirmations for destructive actions such as Stop and Force off on rows. The row menu opens even when the libvirt connection has problems, with unavailable actions disabled and a reason.

**Blocked by:** 01

**Status:** resolved

Spec: [spec.md](../spec.md)

- [ ] Bulk Start and Shut down with confirmation for stops
- [ ] Context menu and row actions match the Docker grids
- [ ] Unowned owner renders as `--`
- [ ] Stop from a row asks for confirmation
- [ ] The three-dot menu opens during connection problems and explains disabled actions
- [ ] Refresh button present

## Answer

The admin Machines grid follows the later feedback: no selection, bulk actions or Refresh button, and its row menu is the Docker-style row menu.

- The row menu (three dots and right-click) always opens. When the host is not answering (offline or showing last-known data) or the machine's state is unknown, power actions stay listed but disabled, under a line giving the reason (`menu.hostUnavailable`, `menu.stateUnknown`). The row quick action is disabled too.
- Unowned renders as the shared muted `--`.
- Refresh is left out of the page: `VmInventoryPage` takes `refresh={false}` to omit the button.
- Shut down now asks first, like Force off and Reset (`confirm.shutdown`). `needsVirtualMachineConfirmation` in `shared/ui/virtual-machine-actions/confirm-virtual-machine-action-dialog.tsx` decides which actions ask, and it covers the admin grid and detail page, the machine page power menu, and the user-facing Machines list (row quick action and menu). Pause and Reboot run without asking.
