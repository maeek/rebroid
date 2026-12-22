import { posix } from 'node:path';
import type { RestoreLayout } from '../restore/restore-layout';

/** One file or directory of Rebroid's own state that a backup holds and a restore replaces. */
interface BackupStateItem {
  /**
   * The item's archive entry, its path in the staging directory below
   * `staged/` and its name in a pre-restore folder. Released archives use
   * these names, so they must not change.
   */
  name: string;
  /**
   * How the archive holds the item: as one entry, as an entry per file of the
   * directory, or inside the sealed secrets.
   */
  archivedAs: 'entry' | 'entries' | 'secret';
  /** Where this host keeps the item, or null when it has none. */
  live: (layout: RestoreLayout) => string | null;
  /** SQLite side files that are moved aside with the file but never swapped in. */
  companions: readonly string[];
  /** Web runs as its own user and must own the restored files. */
  webOwned: boolean;
  /**
   * The directory is a mount point, so its files move one by one. A backup
   * without the item leaves this host's files in place.
   */
  fileByFile: boolean;
}

const SQLITE_COMPANIONS = ['-wal', '-shm', '-journal'];

const item = (
  name: string,
  archivedAs: BackupStateItem['archivedAs'],
  live: BackupStateItem['live'],
  options: Partial<
    Pick<BackupStateItem, 'companions' | 'webOwned' | 'fileByFile'>
  > = {},
): BackupStateItem => ({
  name,
  archivedAs,
  live,
  companions: [],
  webOwned: false,
  fileByFile: false,
  ...options,
});

/** Everything a restore moves aside and swaps in, in that order. */
export const STATE_ITEMS = {
  webDatabase: item('web/web.sqlite', 'entry', ({ web }) => web.databasePath, {
    companions: SQLITE_COMPANIONS,
    webOwned: true,
  }),
  webDeviceIcons: item(
    'web/device-icons',
    'entries',
    ({ web }) => web.deviceIconsDir,
    { webOwned: true },
  ),
  webMfaKey: item(
    'web/mfa-encryption-key',
    'secret',
    ({ web }) => web.mfaKeyPath,
    { webOwned: true },
  ),
  orchestratorDatabase: item(
    'orchestrator/orchestrator.sqlite',
    'entry',
    ({ orchestrator }) => orchestrator.databasePath,
    { companions: SQLITE_COMPANIONS },
  ),
  orchestratorSettings: item(
    'orchestrator/orchestrator-settings.json',
    'entry',
    ({ orchestrator }) => orchestrator.settingsPath,
  ),
  runtimeSnapshots: item(
    'orchestrator/runtime-snapshots',
    'entries',
    ({ orchestrator }) => orchestrator.runtimeSnapshotsDir,
  ),
  workflowKeyring: item(
    'secrets/workflow-input-keys',
    'secret',
    (layout) => layout.workflowKeyringPath,
  ),
  externalAdbKeys: item(
    'secrets/external-adb-keys',
    'secret',
    (layout) => layout.externalAdbKeysDir,
    { fileByFile: true },
  ),
};

export const stateItems: readonly BackupStateItem[] =
  Object.values(STATE_ITEMS);

/** Holds every staged item, relative to the staging directory. */
export const STAGED_ROOT = 'staged';

/** Where the stager puts an item, or a file in it, relative to the staging directory. */
export const stagedPath = ({ name }: BackupStateItem, file = '') =>
  posix.join(STAGED_ROOT, name, file);

/** Where the stager extracts an archive entry to, or null for an entry that stays in the archive. */
export const stagedEntryPath = (entry: string) => {
  const extracted = stateItems.some(
    ({ name, archivedAs }) =>
      (archivedAs === 'entry' && entry === name) ||
      (archivedAs === 'entries' && entry.startsWith(`${name}/`)),
  );
  return extracted ? posix.join(STAGED_ROOT, entry) : null;
};
