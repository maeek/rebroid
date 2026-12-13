import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { isMissingFileError } from '../../common/errno';
import { writePrivateFile } from '../../common/write-private-file';
import type { BackupManifest } from '../archive/manifest';
import type { RestoreStagingResult } from './restore-stager.port';

const RESTORE_PENDING_MARKER = 'restore-pending.json';
const RESTORE_RESULT_FILE = 'restore-result.json';
export const RESTORE_PREFLIGHTS_DIR = join('.restore', 'preflights');

export type RestoreEntryPoint = 'console' | 'setup' | 'cli';

export interface RestoreRequester {
  userId: string;
  label: string;
}

/** Written by the orchestrator, applied by `rebroid-app restore --pending` on the next start. */
export interface RestorePendingMarker {
  preflightId: string;
  fileName: string;
  keepCurrentDeviceData: boolean;
  entryPoint: Exclude<RestoreEntryPoint, 'cli'>;
  requestedBy: RestoreRequester | null;
  requestedAt: string;
}

export interface RestoreResult {
  id: string;
  status: 'succeeded' | 'rolled_back' | 'failed';
  entryPoint: RestoreEntryPoint;
  requestedBy: RestoreRequester | null;
  startedAt: string;
  completedAt: string;
  backup: { fileName: string; createdAt: string; rebroidVersion: string };
  preRestoreFolder: string | null;
  preRestoreVolumes: string[];
  deviceDataRollbackAvailable: boolean;
  warnings: {
    apiTokens: number;
    skippedDevices: BackupManifest['skippedDevices'];
    imagesToRebuild: Array<{ deviceId: string; name: string; image: string }>;
    reattachDevices: Array<{ deviceId: string; name: string }>;
    /** Routed devices, with the gateway container they need on this host. */
    egressRoutes: Array<{
      deviceId: string;
      name: string;
      gatewayName: string;
      containerName: string;
    }>;
    untrackedVolumes: string[];
  };
  error?: string;
  dismissedAt?: string;
}

const readJson = async <T>(path: string): Promise<T | null> => {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch (error) {
    if (isMissingFileError(error)) return null;
    throw error;
  }
};

export const preflightStagingDir = (backupsDir: string, preflightId: string) =>
  join(backupsDir, RESTORE_PREFLIGHTS_DIR, preflightId);

export const readRestoreMarker = (backupsDir: string) =>
  readJson<RestorePendingMarker>(join(backupsDir, RESTORE_PENDING_MARKER));

export const writeRestoreMarker = (
  backupsDir: string,
  marker: RestorePendingMarker,
) =>
  writePrivateFile(
    join(backupsDir, RESTORE_PENDING_MARKER),
    JSON.stringify(marker, null, 2),
  );

export const removeRestoreMarker = (backupsDir: string) =>
  rm(join(backupsDir, RESTORE_PENDING_MARKER), { force: true });

/** `<stagingDir>/staging.json`, written last by the stager. */
const RESTORE_STAGING_FILE = 'staging.json';

/** Where the stager puts each file, relative to the staging directory. */
export const STAGED_PATHS = {
  root: 'staged',
  webDatabase: 'staged/web/web.sqlite',
  webDeviceIcons: 'staged/web/device-icons',
  webMfaKey: 'staged/web/mfa-encryption-key',
  orchestratorDatabase: 'staged/orchestrator/orchestrator.sqlite',
  orchestratorSettings: 'staged/orchestrator/orchestrator-settings.json',
  runtimeSnapshots: 'staged/orchestrator/runtime-snapshots',
  workflowKeyring: 'staged/secrets/workflow-input-keys',
  externalAdbKeys: 'staged/secrets/external-adb-keys',
} as const;

/** The staging result plus the archive it came from, read back by the offline restore. */
export interface RestoreStagingRecord extends RestoreStagingResult {
  archive: { fileName: string; sizeBytes: number };
  stagedAt: string;
}

export const readRestoreStaging = async (stagingDir: string) => {
  const record = await readJson<RestoreStagingRecord>(
    join(stagingDir, RESTORE_STAGING_FILE),
  );
  if (!record) return null;
  // Staged before an upgrade that added egress routes: an older release had none.
  const orchestrator = {
    ...record.orchestrator,
    egressRoutes: record.orchestrator.egressRoutes ?? [],
  };
  return { ...record, orchestrator, stagingDir };
};

export const writeRestoreStaging = (record: RestoreStagingRecord) =>
  writePrivateFile(
    join(record.stagingDir, RESTORE_STAGING_FILE),
    JSON.stringify(record, null, 2),
  );

export const readRestoreResult = async (backupsDir: string) => {
  const result = await readJson<RestoreResult>(
    join(backupsDir, RESTORE_RESULT_FILE),
  );
  if (!result) return null;
  // Written by a release that did not report egress routes.
  const warnings = {
    ...result.warnings,
    egressRoutes: result.warnings.egressRoutes ?? [],
  };
  return { ...result, warnings };
};

export const writeRestoreResult = (backupsDir: string, result: RestoreResult) =>
  writePrivateFile(
    join(backupsDir, RESTORE_RESULT_FILE),
    JSON.stringify(result, null, 2),
  );
