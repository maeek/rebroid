import { lstat, readdir, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { isMissingFileError } from '../../../common/errno';
import type { RestoreLayout } from '../restore-coordinator';

const SQLITE_COMPANIONS = ['', '-wal', '-shm', '-journal'];

/** The current files and directories a restore moves into its pre-restore folder. */
const replacedStatePaths = ({
  web,
  orchestrator,
  workflowKeyringPath,
  externalAdbKeysDir,
}: RestoreLayout) => [
  ...SQLITE_COMPANIONS.map((suffix) => `${web.databasePath}${suffix}`),
  web.deviceIconsDir,
  web.mfaKeyPath,
  ...SQLITE_COMPANIONS.map((suffix) => `${orchestrator.databasePath}${suffix}`),
  orchestrator.settingsPath,
  orchestrator.runtimeSnapshotsDir,
  ...(workflowKeyringPath ? [workflowKeyringPath] : []),
  ...(externalAdbKeysDir ? [externalAdbKeysDir] : []),
];

/** Bytes of a file or directory tree; a missing path has none. */
async function treeBytes(path: string): Promise<number> {
  let info;
  try {
    info = await lstat(path);
  } catch (error) {
    if (isMissingFileError(error)) return 0;
    throw error;
  }
  if (!info.isDirectory()) return info.size;
  let total = 0;
  for (const entry of await readdir(path))
    total += await treeBytes(join(path, entry));
  return total;
}

/** The filesystem a path is on; a missing path counts as its parent directory's. */
async function filesystemOfPath(path: string): Promise<number> {
  try {
    return (await stat(path)).dev;
  } catch (error) {
    if (!isMissingFileError(error)) throw error;
    return filesystemOfPath(join(path, '..'));
  }
}

export interface ReplacedStateSpace {
  /**
   * Bytes of current state on other filesystems than the backups directory.
   * Moving them into the pre-restore folder copies them there; state on the
   * same filesystem is renamed and takes no more room.
   */
  preRestoreCopyBytes: number;
  /** Whether restored APKs take room from the same filesystem as the backups directory. */
  uploadsShareBackupsFilesystem: boolean;
}

/** Free bytes for unprivileged writers on the filesystem of a path, or null when unknown. */
export const filesystemFreeBytes = (path: string) =>
  statfs(path).then(
    (info) => info.bavail * info.bsize,
    () => null,
  );

export async function measureReplacedStateSpace(
  layout: RestoreLayout,
  { filesystemOf = filesystemOfPath } = {},
): Promise<ReplacedStateSpace> {
  const backups = await filesystemOf(layout.backupsDir);
  let preRestoreCopyBytes = 0;
  for (const path of replacedStatePaths(layout))
    if ((await filesystemOf(path)) !== backups)
      preRestoreCopyBytes += await treeBytes(path);
  return {
    preRestoreCopyBytes,
    uploadsShareBackupsFilesystem:
      (await filesystemOf(layout.uploadsDir)) === backups,
  };
}
