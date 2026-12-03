import { randomBytes, randomUUID } from 'node:crypto';
import { link, mkdir, open, readFile, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { EntityManager } from 'typeorm';

export class WorkflowKeyringUnavailable extends Error {
  constructor() {
    super('The workflow encryption keyring is unavailable.');
  }
}

function hasFileError(error: unknown, code: string) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === code
  );
}

async function provisionFile(file: string, manager: EntityManager) {
  // A replacement key would strand existing encrypted workflow or webhook data.
  const [stored] = await manager.query<{ encrypted: number }[]>(
    `SELECT EXISTS(SELECT 1 FROM workflow_webhooks WHERE sealedCapability IS NOT NULL)
         OR EXISTS(SELECT 1 FROM automations WHERE inputSecretsJson <> '{}')
         OR EXISTS(SELECT 1 FROM automation_triggers WHERE inputSecretsJson <> '{}')
         OR EXISTS(SELECT 1 FROM workflow_webhook_listeners WHERE inputSecretsJson <> '{}') AS encrypted`,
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
    if (!hasFileError(error, 'EEXIST')) throw error;
  } finally {
    await handle.close();
    await unlink(temporary);
  }
}

const validWorkflowKey = (value: string) => /^[a-fA-F0-9]{64}$/.test(value);

export async function loadWorkflowKeyring(manager: EntityManager) {
  if (process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS) return;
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
      if (!hasFileError(error, 'ENOENT')) throw error;
      await provisionFile(file, manager);
      keys = await readFile(file, 'utf8');
    }
    if (!keys.split(',').every((key) => validWorkflowKey(key.trim())))
      throw new WorkflowKeyringUnavailable();
    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = keys.trim();
  } catch {
    throw new WorkflowKeyringUnavailable();
  }
}
