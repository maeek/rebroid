# Orchestrator secrets at rest

Status: ready-for-agent

Decision: [ADR-0006](../../../adr/0006-stored-credentials-sealed-with-orchestrator-keyring.md).

## Problem Statement

ADR-0006 makes the orchestrator keyring the one mechanism for credentials the orchestrator stores. Two existing gaps don't follow it:

- **AI provider API keys** are stored in plaintext in the orchestrator settings file, which backups include.
- **Values in `deploy/.env`** reach the web process, because `env_file`, the supervisor and `su-exec` all pass the environment through. That includes a keyring in `WORKFLOW_INPUT_ENCRYPTION_KEYS`. The web process must never hold the orchestrator keyring.

Part of this is built: the keyring is read from the file in `WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE`, by default on its own volume, and a restore refuses to run while `WORKFLOW_INPUT_ENCRYPTION_KEYS` is set. The variable still works, and wins over the file.

## Solution

- AI provider API keys are sealed with the orchestrator keyring. Existing plaintext keys are migrated on start.
- Orchestrator-only variables are removed from the environment before the web process starts.
- A keyring is accepted only from a file, never from an environment variable, and an operator's own file has a documented restore rule.

## Implementation Decisions

- **AI provider keys.**
  - Seal each key under the context `['ai-provider', <provider id>, 'api-key']`.
  - The settings file keeps only the sealed value.
  - Migrating existing plaintext keys is a one-time settings-format step: format 2 in `settings/settings-file-format.ts`, which is at 1. A plaintext key is sealed and rewritten on the first start that has a keyring.
  - With no keyring, AI features answer as unavailable, and the rest of the app stays healthy.
  - The keyring provisioning guard (`provisionFile` in `database/workflow-keyring.ts`) also counts sealed AI keys. It reads the database today, and these keys are in the settings file.
- **Environment for the web process.** The supervisor drops a fixed list of orchestrator-only variables before starting web. The list includes `WORKFLOW_INPUT_ENCRYPTION_KEYS`, its `_FILE` variant and `FIREWALL_AGENT_SHARED_SECRET`. Web itself needs `ORCHESTRATOR_SHARED_SECRET` and `EXTERNAL_ADB_BROKER_SECRET`, so they stay. A test asserts that web's environment contains none of the listed ones.
- **Operator-supplied keyring.**
  - `WORKFLOW_INPUT_ENCRYPTION_KEYS` is refused at startup with a message that names `WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE`.
  - Today a restore replaces the file at that path with the backup's keyring. It should do so only for the default file. When the operator configured another one, the restore checks that the two match and refuses on a mismatch. The entrypoint always sets the variable, so it must also say whether the path is the default.
- **Operator docs** for both changes go in the configuration and operations guides.

## Testing Decisions

- Orchestrator: sealing and opening, the plaintext migration, behaviour with no keyring, the guard counting AI keys, and the refused variable.
- Supervisor: web's environment is stripped.
- Restore: the keyring is applied with no operator file, and refused on a mismatch.

Prior art: the workflow secret tests and the app-module test with a missing keyring.

## Out of Scope

- Rotating the keyring.
- Merging web's MFA key into the orchestrator keyring (ADR-0006 keeps them separate).

## Tickets

- [01 Seal AI provider API keys](issues/01-seal-ai-provider-keys.md)
- [02 Keep orchestrator secrets out of the web process](issues/02-orchestrator-env-isolation.md)
