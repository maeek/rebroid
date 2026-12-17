# Keep orchestrator secrets out of the web process

Status: ready-for-agent
Type: task
Blocked by: none

Spec: ../spec.md (Implementation Decisions: Environment for the web process; Operator-supplied keyring).

- **Strip the web environment.** The supervisor drops orchestrator-only variables, including the keyring and shared-secret ones, before starting web.
- **File-only keyring.** Replace `WORKFLOW_INPUT_ENCRYPTION_KEYS` with a `_FILE` variant, and refuse the old variable at startup with a clear message.
- **Restore rule.** A restore applies the backup's keyring only when no operator file is configured. When a file is configured, the restore checks that the two match and refuses on a mismatch.
- **Docs.** Update the configuration and operations guides.

Done when: tests show web's environment is stripped, the old variable is refused, and the restore rule holds; and `pnpm check` passes.
