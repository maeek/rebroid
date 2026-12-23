import { randomBytes, randomUUID } from 'node:crypto';
import { link, mkdir, open, readFile, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { EntityManager } from 'typeorm';
import { hasErrnoCode, isMissingFileError } from '../common/errno';
import { orchestratorSettingsPath } from '../config/environment-values';
import { hasSealedAiProviderKey } from '../settings/settings-file-format';

export class WorkflowKeyringUnavailable extends Error {
  constructor() {
    super('The workflow encryption keyring is unavailable.');
  }
}

const workflowKeyPattern = /^[a-fA-F0-9]{64}$/;

/** Splits a comma-separated keyring, or returns null unless every key is 64 hex characters. */
export function parseWorkflowKeyring(value: string) {
  const keys = value.split(',').map((key) => key.trim());
  return keys.every((key) => workflowKeyPattern.test(key)) ? keys : null;
}

/** Keys read from the keyring file by the last successful load. */
let keyring: readonly string[] | null = null;

/**
 * The orchestrator's encryption keys as hex strings, first key sealing new
 * values. Returns null while no valid keyring is loaded.
 */
export function workflowEncryptionKeys(): readonly string[] | null {
  return keyring;
}

/** Takes the text of a keyring file into use, or drops the keyring. Returns the keys, null when they are invalid. */
export function setWorkflowKeyring(value: string | null) {
  keyring = value === null ? null : parseWorkflowKeyring(value);
  return keyring;
}

/** An unreadable or damaged settings file throws: it may hold sealed keys. */
async function settingsHoldSealedKeys() {
  try {
    return hasSealedAiProviderKey(
      await readFile(orchestratorSettingsPath(process.env), 'utf8'),
    );
  } catch (error) {
    if (isMissingFileError(error)) return false;
    throw error;
  }
}

const quoteIdentifier = (name: string) => `"${name.replaceAll('"', '""')}"`;

/**
 * Whether any table holds a value sealed with the keyring. A column for such a
 * value is named `sealed*`; `inputSecretsJson`, an object of sealed values, is
 * older than that rule, and `pendingSealedPrivateKey` is only ever set beside
 * a `sealedPrivateKey`.
 */
async function holdsSealedValues(manager: EntityManager) {
  const columns = await manager.query<
    { tableName: string; columnName: string }[]
  >(
    `SELECT m.name AS tableName, p.name AS columnName
     FROM sqlite_master m JOIN pragma_table_info(m.name) p
     WHERE m.type = 'table'
       AND (p.name GLOB 'sealed*' OR p.name = 'inputSecretsJson')`,
  );
  // Not the expected schema, so nothing says that no value is sealed.
  if (!columns.length) throw new WorkflowKeyringUnavailable();
  for (const { tableName, columnName } of columns) {
    const column = quoteIdentifier(columnName);
    const [stored] = await manager.query<{ sealed: number }[]>(
      `SELECT EXISTS(
         SELECT 1 FROM ${quoteIdentifier(tableName)}
         WHERE ${column} IS NOT NULL AND ${column} NOT IN ('', '{}')
       ) AS sealed`,
    );
    if (stored.sealed) return true;
  }
  return false;
}

async function provisionFile(file: string, manager: EntityManager) {
  // A replacement key would strand what is sealed with the missing one.
  if ((await holdsSealedValues(manager)) || (await settingsHoldSealedKeys()))
    throw new WorkflowKeyringUnavailable();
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
 * Loads the keyring file once. A missing file is provisioned only while no
 * encrypted data exists.
 */
export async function loadWorkflowKeyring(manager: EntityManager) {
  // Keys held since startup stay valid even if the file later becomes unreadable.
  if (keyring) return;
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
    if (!setWorkflowKeyring(keys)) throw new WorkflowKeyringUnavailable();
  } catch {
    throw new WorkflowKeyringUnavailable();
  }
}
