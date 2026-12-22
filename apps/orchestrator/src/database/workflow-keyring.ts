import { randomBytes, randomUUID } from 'node:crypto';
import { link, mkdir, open, readFile, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { EntityManager } from 'typeorm';
import { hasErrnoCode, isMissingFileError } from '../common/errno';

export class WorkflowKeyringUnavailable extends Error {
  constructor() {
    super('The workflow encryption keyring is unavailable.');
  }
}

const workflowKeyPattern = /^[a-fA-F0-9]{64}$/;

/** Splits a comma-separated keyring, or returns null unless every key is 64 hex characters. */
function parseWorkflowKeyring(value: string) {
  const keys = value.split(',').map((key) => key.trim());
  return keys.every((key) => workflowKeyPattern.test(key)) ? keys : null;
}

/** Keys read from the keyring file by the last successful load. */
let fileKeyring: readonly string[] | null = null;

/**
 * The workflow encryption keys as hex strings, first key sealing new values:
 * `WORKFLOW_INPUT_ENCRYPTION_KEYS` when set, otherwise the loaded keyring file.
 * Returns null when no valid keyring is available.
 */
export function workflowEncryptionKeys(): readonly string[] | null {
  const configured = process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
  return configured ? parseWorkflowKeyring(configured) : fileKeyring;
}

async function provisionFile(file: string, manager: EntityManager) {
  // A replacement key would strand existing encrypted workflow, webhook, SSH host or agent authority data.
  const [stored] = await manager.query<{ encrypted: number }[]>(
    `SELECT EXISTS(SELECT 1 FROM workflow_webhooks WHERE sealedCapability IS NOT NULL)
         OR EXISTS(SELECT 1 FROM automations WHERE inputSecretsJson <> '{}')
         OR EXISTS(SELECT 1 FROM automation_triggers WHERE inputSecretsJson <> '{}')
         OR EXISTS(SELECT 1 FROM workflow_webhook_listeners WHERE inputSecretsJson <> '{}')
         OR EXISTS(SELECT 1 FROM libvirt_hosts WHERE sealedPrivateKey IS NOT NULL)
         OR EXISTS(SELECT 1 FROM agent_authority) AS encrypted`,
  );
  if (stored.encrypted) throw new WorkflowKeyringUnavailable();
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = file + '.' + randomUUID();
  const handle = await open(temporary, 'wx', 0o600);
  try {
    await handle.writeFile(randomBytes(32).toString('hex'));
    await handle.sync();
    // All launchers read the winner. Linking never replaces an existing keyring.
    await link(temporary, file);
  } catch (error) {
    if (!hasErrnoCode(error, 'EEXIST')) throw error;
  } finally {
    await handle.close();
    await unlink(temporary);
  }
}

/**
 * Loads the keyring file once. The environment keyring takes precedence, and a
 * missing file is provisioned only while no encrypted data exists.
 */
export async function loadWorkflowKeyring(manager: EntityManager) {
  if (process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS) return;
  // Keys held since startup stay valid even if the file later becomes unreadable.
  if (fileKeyring) return;
  const file =
    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE ||
    (process.env.NODE_ENV === 'development'
      ? './data/workflow-secrets/input-keys'
      : undefined);
  if (!file) return;
  try {
    let keys: string;
    try {
      keys = await readFile(file, 'utf8');
    } catch (error) {
      if (!isMissingFileError(error)) throw error;
      await provisionFile(file, manager);
      keys = await readFile(file, 'utf8');
    }
    const parsed = parseWorkflowKeyring(keys);
    if (!parsed) throw new WorkflowKeyringUnavailable();
    fileKeyring = parsed;
  } catch {
    throw new WorkflowKeyringUnavailable();
  }
}
