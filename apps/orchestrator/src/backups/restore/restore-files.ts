import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { isMissingFileError } from '../../common/errno';
import { writePrivateFile } from '../../common/write-private-file';
import type { BackupManifest } from '../archive/manifest';
import type { RestoredMachine } from './empty-machines';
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
    /** Libvirt hosts that came back with the agent they had at the time of the backup. */
    agentHosts: Array<{ id: string; name: string }>;
    /** The GPU that the restored Android settings use and this server lacks. */
    missingRenderDevice?: string;
    /** Machines whose files are neither in the backup nor on this server. Absent when the volumes could not be listed. */
    startsEmpty?: RestoredMachine[];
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

/** The staging result plus the archive it came from, read back by the offline restore. */
export interface RestoreStagingRecord extends RestoreStagingResult {
  archive: {
    fileName: string;
    sizeBytes: number;
    /**
     * Base64 key of an encrypted backup, for the files the offline restore
     * still reads from it. The staging directory holds the backup's decrypted
     * databases and keys too, and is removed with them.
     */
    key?: string;
  };
  stagedAt: string;
}

export const readRestoreStaging = async (stagingDir: string) => {
  const record = await readJson<RestoreStagingRecord>(
    join(stagingDir, RESTORE_STAGING_FILE),
  );
  if (!record) return null;
  return { ...record, stagingDir };
};

export const writeRestoreStaging = (record: RestoreStagingRecord) =>
  writePrivateFile(
    join(record.stagingDir, RESTORE_STAGING_FILE),
    JSON.stringify(record, null, 2),
  );

export const readRestoreResult = (backupsDir: string) =>
  readJson<RestoreResult>(join(backupsDir, RESTORE_RESULT_FILE));

export const writeRestoreResult = (backupsDir: string, result: RestoreResult) =>
  writePrivateFile(
    join(backupsDir, RESTORE_RESULT_FILE),
    JSON.stringify(result, null, 2),
  );
