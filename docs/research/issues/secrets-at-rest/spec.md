# Orchestrator secrets at rest

Status: ready-for-agent

Decision: [ADR-0006](../../../adr/0006-stored-credentials-sealed-with-orchestrator-keyring.md). Research: [credential-encryption.md](../../credential-encryption.md), "Follow-ups found".

## Problem Statement

ADR-0006 makes the orchestrator keyring the one mechanism for credentials the orchestrator stores. Two existing gaps don't follow it:

- **AI provider API keys** are stored in plaintext in the orchestrator settings file, which backups include.
- **Values in `deploy/.env`** reach the web process, because `env_file`, the supervisor and `su-exec` all pass the environment through. That includes an operator-supplied keyring in `WORKFLOW_INPUT_ENCRYPTION_KEYS`. The web process must never hold the orchestrator keyring.

## Solution

- AI provider API keys are sealed with the orchestrator keyring. Existing plaintext keys are migrated on start.
- Orchestrator-only variables are removed from the environment before the web process starts.
- An operator-supplied keyring is accepted only from a file, never from an environment variable, and has a documented restore rule.

## Implementation Decisions

- **AI provider keys.**
  - Seal each key under the context `['ai-provider', <provider id>, 'api-key']`.
  - The settings file keeps only the sealed value.
  - Migrating existing plaintext keys is a one-time settings-format step. A plaintext key is sealed and rewritten on the first start that has a keyring.
  - With no keyring, AI features answer as unavailable, and the rest of the app stays healthy.
  - The keyring provisioning guard also counts sealed AI keys.
- **Environment for the web process.** The supervisor drops a fixed list of orchestrator-only variables before starting web. The list includes the keyring and shared-secret variables. A test asserts that web's environment contains none of them.
- **Operator-supplied keyring.**
  - `WORKFLOW_INPUT_ENCRYPTION_KEYS` is replaced by a `_FILE` variant that points to a mounted file. The old variable is refused at startup with a clear message.
  - On restore, a backup's keyring is applied only when no operator-supplied file is configured. Otherwise the restore checks that the two match and refuses on a mismatch.
- **Operator docs** for both changes go in the configuration and operations guides.

## Testing Decisions

- Orchestrator: sealing and opening, the plaintext migration, behaviour with no keyring, and the guard counting AI keys.
- Supervisor: web's environment is stripped.
- Restore: the keyring is applied with no operator file, and refused on a mismatch.

Prior art: the workflow secret tests and the app-module test with a missing keyring.

## Out of Scope

- Rotating the keyring.
- Merging web's MFA key into the orchestrator keyring (ADR-0006 keeps them separate).

## Tickets

- [01 Seal AI provider API keys](issues/01-seal-ai-provider-keys.md)
- [02 Keep orchestrator secrets out of the web process](issues/02-orchestrator-env-isolation.md)
