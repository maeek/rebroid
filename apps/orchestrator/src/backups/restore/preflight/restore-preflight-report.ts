import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../../android-apps/contracts/android-application-status';
import type { BackupDevice } from '../../../android-apps/contracts/android-apps-backup.port';
import type { BackupManifest } from '../../archive/manifest';
import type { RestoreResult } from '../restore-files';
import type { RestoreStagingResult } from '../restore-stager.port';
import type { ReplacedStateSpace } from './restore-space';

interface RestorePreflightSpace {
  /** Bytes the staged databases and files take in the backups directory. */
  stagingBytes: number;
  backupsFreeBytes: number | null;
  /** Compressed size of the device data in the backup: a lower bound, as restored data takes at least this much. */
  restoredVolumeBytes: number;
  /** Last measured size of the current volumes the restore replaces, or null when unknown. */
  currentDeviceDataBytes: number | null;
  /** Free bytes on the filesystem that holds Docker volumes, or null when unknown. */
  volumesFreeBytes: number | null;
  /** Bytes of the uploaded APKs the restore writes to the uploads directory. */
  apkBytes: number;
  uploadsFreeBytes: number | null;
  /** Bytes of current state copied into the pre-restore folder from other filesystems, or null when unknown. */
  preRestoreCopyBytes: number | null;
  /** Whether the device data, the APKs and the copied current state all fit, with each device data option. */
  fitsKeepingCurrentDeviceData: boolean;
  fitsDiscardingCurrentDeviceData: boolean;
}

export interface RestorePreflightReport {
  backup: {
    fileName: string;
    createdAt: string;
    rebroidVersion: string;
    options: BackupManifest['options'];
    /** Whether the backup's keys are protected by a passphrase. */
    passphraseProtected: boolean;
  };
  /** Managed devices in the backup and whether their data is included. */
  devices: Array<{ id: string; name: string; dataIncluded: boolean }>;
  externalDevices: Array<{ id: string; name: string }>;
  /** Devices on this instance the backup does not contain; their volumes are kept. */
  devicesOnlyHere: Array<{
    id: string;
    name: string;
    kind: 'managed' | 'external';
  }>;
  /** Devices the restore stops first. */
  runningDevices: Array<{
    id: string;
    name: string;
    status: AndroidApplicationStatus;
  }>;
  space: RestorePreflightSpace;
  warnings: Pick<
    RestoreResult['warnings'],
    'skippedDevices' | 'imagesToRebuild' | 'reattachDevices' | 'egressRoutes'
  > & { apiTokens: number };
}

/** The current instance as the preflight saw it. */
export interface RestorePreflightCurrentState {
  devices: readonly BackupDevice[];
  externalDevices: ReadonlyArray<{ id: string; name: string }>;
  /** Current volume names the restore writes into, with their last measured sizes. */
  collidingVolumes: ReadonlyArray<{
    volumeName: string;
    bytes: number | null;
  }> | null;
  backupsFreeBytes: number | null;
  volumesFreeBytes: number | null;
  uploadsFreeBytes: number | null;
  /** Null when the current state could not be measured. */
  replacedState: ReplacedStateSpace | null;
}

const isStopped = (device: BackupDevice) =>
  device.status === AndroidApplicationStatus.Stopped &&
  device.lifecycleStage === AndroidApplicationLifecycleStage.Stopped;

/** The devices a restore must stop before it can replace the current state. */
export const devicesToStop = (devices: readonly BackupDevice[]) =>
  devices.filter((device) => !isStopped(device));

/** Bytes the stager extracts: every entry except volumes and APKs, which stay in the zip. */
export const stagedEntryBytes = (manifest: BackupManifest) =>
  manifest.entries
    .filter(
      ({ name }) => !name.startsWith('volumes/') && !name.startsWith('apks/'),
    )
    .reduce((total, entry) => total + entry.sizeBytes, 0);

/**
 * The volume names, under this host's prefix, that the backup's volume
 * entries are restored into.
 */
export const restoredVolumeNames = (staging: RestoreStagingResult) => {
  const devices = new Map(
    staging.orchestrator.devices.map((device) => [device.id, device]),
  );
  return staging.manifest.volumes.flatMap((entry) =>
    (devices.get(entry.applicationId)?.volumes ?? [])
      .filter((volume) =>
        volume.profiles.some((profile) => entry.profiles.includes(profile)),
      )
      .map((volume) => volume.volumeName),
  );
};

const fits = (needed: number, free: number | null) =>
  free === null || needed <= free;

/** Whether the APKs and the copied current state fit on their filesystems, together when they share one. */
const filesFit = (apkBytes: number, current: RestorePreflightCurrentState) => {
  const copyBytes = current.replacedState?.preRestoreCopyBytes ?? 0;
  return current.replacedState?.uploadsShareBackupsFilesystem
    ? fits(copyBytes + apkBytes, current.backupsFreeBytes)
    : fits(copyBytes, current.backupsFreeBytes) &&
        fits(apkBytes, current.uploadsFreeBytes);
};

export const buildRestorePreflightReport = (
  fileName: string,
  staging: RestoreStagingResult,
  current: RestorePreflightCurrentState,
): RestorePreflightReport => {
  const { manifest, orchestrator } = staging;
  const backedUp = new Set([
    ...orchestrator.devices.map(({ id }) => id),
    ...orchestrator.externalDevices.map(({ id }) => id),
  ]);
  const withData = new Set(
    manifest.volumes.map((entry) => entry.applicationId),
  );
  const restoredVolumeBytes = manifest.volumes.reduce(
    (total, entry) => total + entry.sizeBytes,
    0,
  );
  const apkBytes = manifest.apks.reduce(
    (total, apk) => total + apk.sizeBytes,
    0,
  );
  const otherFilesFit = filesFit(apkBytes, current);
  const currentDeviceDataBytes = current.collidingVolumes?.every(
    (volume) => volume.bytes !== null,
  )
    ? current.collidingVolumes.reduce(
        (total, volume) => total + (volume.bytes ?? 0),
        0,
      )
    : null;
  return {
    backup: {
      fileName,
      createdAt: manifest.createdAt,
      rebroidVersion: manifest.rebroidVersion,
      options: manifest.options,
      passphraseProtected: manifest.secrets.protection === 'passphrase',
    },
    devices: orchestrator.devices.map(({ id, name }) => ({
      id,
      name,
      dataIncluded: withData.has(id),
    })),
    externalDevices: orchestrator.externalDevices.map(({ id, name }) => ({
      id,
      name,
    })),
    devicesOnlyHere: [
      ...current.devices
        .filter(({ id }) => !backedUp.has(id))
        .map(({ id, name }) => ({ id, name, kind: 'managed' as const })),
      ...current.externalDevices
        .filter(({ id }) => !backedUp.has(id))
        .map(({ id, name }) => ({ id, name, kind: 'external' as const })),
    ],
    runningDevices: devicesToStop(current.devices).map(
      ({ id, name, status }) => ({ id, name, status }),
    ),
    space: {
      stagingBytes: stagedEntryBytes(manifest),
      backupsFreeBytes: current.backupsFreeBytes,
      restoredVolumeBytes,
      currentDeviceDataBytes,
      volumesFreeBytes: current.volumesFreeBytes,
      apkBytes,
      uploadsFreeBytes: current.uploadsFreeBytes,
      preRestoreCopyBytes: current.replacedState?.preRestoreCopyBytes ?? null,
      fitsKeepingCurrentDeviceData:
        otherFilesFit &&
        fits(
          restoredVolumeBytes + (currentDeviceDataBytes ?? 0),
          current.volumesFreeBytes,
        ),
      fitsDiscardingCurrentDeviceData:
        otherFilesFit && fits(restoredVolumeBytes, current.volumesFreeBytes),
    },
    warnings: {
      apiTokens: staging.web.apiTokenCount,
      imagesToRebuild: orchestrator.devices
        .filter((device) => device.imageMissing)
        .map(({ id, name, containerImage }) => ({
          deviceId: id,
          name,
          image: containerImage,
        })),
      skippedDevices: manifest.skippedDevices,
      reattachDevices: orchestrator.externalDevices.map(({ id, name }) => ({
        deviceId: id,
        name,
      })),
      egressRoutes: orchestrator.egressRoutes.map(({ id, ...route }) => ({
        deviceId: id,
        ...route,
      })),
    },
  };
};
