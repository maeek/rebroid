import type { RestoreMachine } from '../../../restore-machines/contracts/restore-machines.port';
import {
  isPassphraseProtected,
  type BackupManifest,
} from '../../archive/manifest';
import { machinesStartingEmpty, type RestoredMachine } from '../empty-machines';
import type { RestoreResult } from '../restore-files';
import type { PreparedOrchestratorSummary } from '../orchestrator-staged-preparer';
import type { RestoreStagingResult } from '../restore-stager.port';
import { stagedEntryBytes, type ReplacedStateSpace } from './restore-space';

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
  /** Bytes of the uploaded files the restore writes to the uploads directory. */
  uploadBytes: number;
  uploadsFreeBytes: number | null;
  /** Bytes of current state copied into the pre-restore folder from other filesystems, or null when unknown. */
  preRestoreCopyBytes: number | null;
  /** Whether the device data, the uploaded files and the copied current state all fit, with each device data option. */
  fitsKeepingCurrentDeviceData: boolean;
  fitsDiscardingCurrentDeviceData: boolean;
}

export interface RestorePreflightReport {
  backup: {
    fileName: string;
    createdAt: string;
    rebroidVersion: string;
    options: BackupManifest['options'];
    /** Whether opening it takes a passphrase. */
    passphraseProtected: boolean;
    /** Whether the passphrase encrypts all of it, and not only the keys. */
    encrypted: boolean;
  };
  /** Managed devices in the backup and whether their data is included. */
  devices: Array<{ id: string; name: string; dataIncluded: boolean }>;
  externalDevices: Array<{ id: string; name: string }>;
  containers: Array<{ id: string; name: string }>;
  counts: { accounts: number } & PreparedOrchestratorSummary['counts'];
  /** Machines on this instance the backup does not contain; their volumes are kept. */
  onlyHere: Array<{
    id: string;
    name: string;
    kind: RestoredMachine['kind'] | 'external';
  }>;
  /** Machines the restore stops first. */
  runningMachines: Array<RestoredMachine & { losesFiles: boolean }>;
  space: RestorePreflightSpace;
  warnings: Pick<
    RestoreResult['warnings'],
    | 'skippedDevices'
    | 'imagesToRebuild'
    | 'reattachDevices'
    | 'egressRoutes'
    | 'agentHosts'
    | 'missingRenderDevice'
    | 'startsEmpty'
  > & { apiTokens: number };
}

/** The current instance as the preflight saw it. */
export interface RestorePreflightCurrentState {
  machines: ReadonlyArray<RestoredMachine & RestoreMachine>;
  externalDevices: ReadonlyArray<{ id: string; name: string }>;
  /** Current volume names the restore writes into, with their last measured sizes. */
  collidingVolumes: ReadonlyArray<{
    volumeName: string;
    bytes: number | null;
  }> | null;
  /** Every volume on this server, or null when Docker cannot list them. */
  volumeNames: ReadonlySet<string> | null;
  backupsFreeBytes: number | null;
  volumesFreeBytes: number | null;
  uploadsFreeBytes: number | null;
  /** Null when the current state could not be measured. */
  replacedState: ReplacedStateSpace | null;
}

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

/** Whether the uploaded files and the copied current state fit on their filesystems, together when they share one. */
const filesFit = (
  uploadBytes: number,
  current: RestorePreflightCurrentState,
) => {
  const copyBytes = current.replacedState?.preRestoreCopyBytes ?? 0;
  return current.replacedState?.uploadsShareBackupsFilesystem
    ? fits(copyBytes + uploadBytes, current.backupsFreeBytes)
    : fits(copyBytes, current.backupsFreeBytes) &&
        fits(uploadBytes, current.uploadsFreeBytes);
};

export const buildRestorePreflightReport = (
  fileName: string,
  staging: RestoreStagingResult,
  current: RestorePreflightCurrentState,
): RestorePreflightReport => {
  const { manifest, orchestrator } = staging;
  const backedUp = new Set([
    ...orchestrator.devices.map(({ id }) => id),
    ...orchestrator.workspaces.map(({ id }) => id),
    ...orchestrator.externalDevices.map(({ id }) => id),
  ]);
  const withData = new Set(
    manifest.volumes.map((entry) => entry.applicationId),
  );
  const restoredVolumeBytes = manifest.volumes.reduce(
    (total, entry) => total + entry.sizeBytes,
    0,
  );
  const uploadBytes = [...manifest.apks, ...manifest.buildFiles].reduce(
    (total, file) => total + file.sizeBytes,
    0,
  );
  const otherFilesFit = filesFit(uploadBytes, current);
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
      passphraseProtected: isPassphraseProtected(manifest),
      encrypted: manifest.encrypted,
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
    containers: orchestrator.workspaces.map(({ id, name }) => ({ id, name })),
    counts: { accounts: staging.web.userCount, ...orchestrator.counts },
    onlyHere: [
      ...current.machines
        .filter(({ id }) => !backedUp.has(id))
        .map(({ id, name, kind }) => ({ id, name, kind })),
      ...current.externalDevices
        .filter(({ id }) => !backedUp.has(id))
        .map(({ id, name }) => ({ id, name, kind: 'external' as const })),
    ],
    runningMachines: current.machines
      .filter(({ running }) => running)
      .map(({ kind, id, name, losesFiles }) => ({
        kind,
        id,
        name,
        losesFiles,
      })),
    space: {
      stagingBytes: stagedEntryBytes(manifest),
      backupsFreeBytes: current.backupsFreeBytes,
      restoredVolumeBytes,
      currentDeviceDataBytes,
      volumesFreeBytes: current.volumesFreeBytes,
      uploadBytes,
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
      agentHosts: orchestrator.agentHosts,
      ...(staging.missingRenderDevice && {
        missingRenderDevice: staging.missingRenderDevice,
      }),
      ...(current.volumeNames && {
        startsEmpty: machinesStartingEmpty(staging, current.volumeNames),
      }),
    },
  };
};
