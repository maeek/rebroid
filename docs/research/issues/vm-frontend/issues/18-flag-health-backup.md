# Feature flag, health and backup dialog

Status: ready-for-agent
Type: task
Blocked by: 13

Spec: ../spec.md (Scheduled tasks, features, health and backups).

- **Feature flags page.** The `feature.virtual-machines` row shows "No host is configured" with a link to Hosts while the feature is unsupported.
- **System metrics** (System health) renders the VM contribution: one row per host with its state and console line, never changing the overall status.
- **Backup dialog.** The create-backup dialog shows the keyring line while a remote host exists.

Done when: component tests cover each, in English and Polish.
