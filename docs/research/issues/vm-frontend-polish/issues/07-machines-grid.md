# 07: Admin Machines grid: selection, actions, confirmations

**What to build:** The admin Machines list gets checkboxes with bulk actions, a context menu, a Refresh button, Unowned shown as `--`, and confirmations for destructive actions such as Stop and Force off on rows. The row menu opens even when the libvirt connection has problems, with unavailable actions disabled and a reason.

**Blocked by:** 01

**Status:** ready-for-agent

Spec: [spec.md](../spec.md)

- [ ] Bulk Start and Shut down with confirmation for stops
- [ ] Context menu and row actions match the Docker grids
- [ ] Unowned owner renders as `--`
- [ ] Stop from a row asks for confirmation
- [ ] The three-dot menu opens during connection problems and explains disabled actions
- [ ] Refresh button present
