# Keep orchestrator secrets out of the web process

Status: ready-for-agent
Type: task
Blocked by: none

Spec: ../spec.md (Implementation Decisions: Environment for the web process; Operator-supplied keyring).

Built already: `WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE`, and a restore that refuses to run while `WORKFLOW_INPUT_ENCRYPTION_KEYS` is set.

- **Strip the web environment.** The supervisor drops orchestrator-only variables before starting web: `WORKFLOW_INPUT_ENCRYPTION_KEYS`, its `_FILE` variant and `FIREWALL_AGENT_SHARED_SECRET`. Web needs `ORCHESTRATOR_SHARED_SECRET` and `EXTERNAL_ADB_BROKER_SECRET`.
- **File-only keyring.** Refuse `WORKFLOW_INPUT_ENCRYPTION_KEYS` at startup, with a message that names the `_FILE` variant.
- **Restore rule.** A restore replaces only the default keyring file. When the operator configured another file, the restore checks that it matches the backup's keyring and refuses on a mismatch.
- **Docs.** Update the configuration and operations guides.

Done when: tests show web's environment is stripped, the old variable is refused, and the restore rule holds; and `pnpm check` passes.
