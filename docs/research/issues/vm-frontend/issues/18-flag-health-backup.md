# Feature flag, health and backup dialog

Status: resolved
Type: task
Blocked by: 13

Spec: ../spec.md (Scheduled tasks, features, health and backups).

- **Feature flags page.** The `feature.virtual-machines` row shows "No host is configured" with a link to Hosts while the feature is unsupported.
- **System metrics** (System health) renders the VM contribution: one row per host with its state and console line, never changing the overall status.
- **Backup dialog.** The create-backup dialog shows the keyring line while a remote host exists.

Done when: component tests cover each, in English and Polish.

## Answer

- **Feature flag.** An unsupported `feature.virtual-machines` shows "No host is configured." (own reason, not the generic "Not supported") and an "Open hosts" link to `/virtual-machines/hosts`. Once supported, the row is the normal switch.
- **System metrics.** The orchestrator already reports `services.libvirt` as one entry per host (state as health badge, console transport in `details.console`). The Services grid on `/platform/services` renders one row per host: name, health badge with the host's own message, console line (SSH session open or idle, local socket, last channel refused) and Local or Remote host. A row opens the host page. When the contribution failed, the orchestrator sends one entry for the backend, shown as one "Virtual machine hosts" row. Rows come only from the contribution, so nothing changes the page's overall status. Parsing is in `vm-host-health.ts`.
- **Backup dialog.** `CreateBackupDialog` takes `remoteHostExists` and shows one info Notice. The Backups page entry reads the hosts list on the server (`kind === 'ssh'`); an unreadable list counts as no remote host so the page still loads. The line is not live: it reflects the host list at page load.
- **Preview.** Fixtures: `skeleton-contract-test?editor=services-vm`, `features-vm`, `backups-remote` (needs `ENABLE_SKELETON_CONTRACT_ROUTE=1`). Checked in light, dark, OLED and phone width; shots `t18-*` in the shared notes folder.

## Revision

The flag no longer has a computed support state: the orchestrator reports it as always supported, and the "No host is configured" reason and the "Open hosts" link are removed. The row is a normal switch whose description names where hosts are added.
