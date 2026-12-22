# Seal AI provider API keys

Status: ready-for-agent
Type: task
Blocked by: none

Spec: ../spec.md (Implementation Decisions: AI provider keys).

Seal AI provider API keys with the orchestrator keyring, under the context `['ai-provider', <provider id>, 'api-key']`. Existing plaintext keys are migrated on the first start that has a keyring, through a new settings-format step (format 2). AI features are unavailable without a keyring, and the provisioning guard counts sealed AI keys.

Done when: tests cover sealing and opening, the migration, no keyring and the guard; `pnpm check` passes; and the configuration docs are updated.
