import { Inject, Injectable } from '@nestjs/common';
import {
  ANDROID_APPS_BACKUP,
  type AndroidAppsBackupPort,
  type BackupDevice,
} from '../../../android-apps/contracts/android-apps-backup.port';
import {
  APK_BACKUP_SOURCE,
  type ApkBackupSourcePort,
} from '../../../apk/contracts/apk-backup-source.port';
import {
  DOCKER_VOLUME_SIZES,
  type DockerVolumeSizesPort,
} from '../../../docker/contracts/docker-volume-sizes.port';
import type { BackupOptions } from '../../archive/backup-options';
import { BackupFilesService } from '../../files/backup-files.service';
import { selectBackupDevices } from './backup-device-selection';
import { BackupSourcesService } from './backup-sources.service';

/** Room for web's database and icons, which web hands over only once the job starts, and the zip records. */
const BACKUP_ESTIMATE_OVERHEAD_BYTES = 64 * 1024 * 1024;

interface BackupEstimateDevice {
  id: string;
  name: string;
  status: BackupDevice['status'];
  /** Whether the backup copies this device's data with these options. */
  included: boolean;
  /** Last measured bytes of the volumes the options include, or null before a measurement. */
  sizeBytes: number | null;
  /** When the oldest of those volumes was measured. */
  measuredAt: string | null;
}

export interface BackupEstimate {
  estimatedBytes: number;
  /** Free bytes in the backups directory, or null when it cannot be measured. */
  freeBytes: number | null;
  fits: boolean;
  devices: BackupEstimateDevice[];
}

/**
 * Estimates a backup's size from cached volume sizes (uncompressed, so an
 * upper bound), the database and settings files, runtime snapshots and APKs.
 * Reads never measure volumes: sizes are as recent as the last measurement an
 * administrator ran or scheduled.
 */
@Injectable()
export class BackupEstimateService {
  constructor(
    @Inject(ANDROID_APPS_BACKUP)
    private readonly devices: AndroidAppsBackupPort,
    @Inject(DOCKER_VOLUME_SIZES)
    private readonly volumeSizes: DockerVolumeSizesPort,
    @Inject(APK_BACKUP_SOURCE) private readonly apks: ApkBackupSourcePort,
    private readonly sources: BackupSourcesService,
    private readonly files: BackupFilesService,
  ) {}

  async estimate(
    options: BackupOptions,
    extraBytes = BACKUP_ESTIMATE_OVERHEAD_BYTES,
  ): Promise<BackupEstimate> {
    const devices = await this.devices.listDevices();
    const selected = new Map(
      selectBackupDevices(devices, {
        ...options,
        includeDeviceData: true,
      }).map((entry) => [entry.device.id, entry]),
    );
    const volumeNames = [...selected.values()].flatMap(({ volumes }) =>
      volumes.map((volume) => volume.volumeName),
    );
    const sizes = new Map(
      (await this.volumeSizes.getCachedVolumeSizes(volumeNames)).map((size) => [
        size.volumeName,
        size,
      ]),
    );

    let volumeBytes = 0;
    const rows = devices.map((device): BackupEstimateDevice => {
      const entry = selected.get(device.id);
      const measured = (entry?.volumes ?? []).map((volume) =>
        sizes.get(volume.volumeName),
      );
      const known = measured.filter((size) => size?.bytes != null);
      const sizeBytes = known.length
        ? known.reduce((total, size) => total + (size?.bytes ?? 0), 0)
        : null;
      const included = Boolean(
        options.includeDeviceData &&
        entry &&
        (entry.stopped || options.runningDevices === 'stop'),
      );
      if (included) volumeBytes += sizeBytes ?? 0;
      const dates = measured
        .map((size) => size?.measuredAt)
        .filter((date): date is string => Boolean(date))
        .sort();
      return {
        id: device.id,
        name: device.name,
        status: device.status,
        included,
        sizeBytes,
        measuredAt:
          dates.length && dates.length === measured.length ? dates[0]! : null,
      };
    });

    const apkBytes = options.includeApks
      ? (await this.apks.listStoredApks()).reduce(
          (total, apk) => total + apk.sizeBytes,
          0,
        )
      : 0;
    const settings = await this.sources.settingsFile();
    const snapshots = await this.sources.runtimeSnapshotFiles();
    const estimatedBytes =
      volumeBytes +
      apkBytes +
      (await this.sources.databaseBytes()) +
      (settings?.sizeBytes ?? 0) +
      snapshots.reduce((total, file) => total + file.sizeBytes, 0) +
      extraBytes;
    const freeBytes = await this.files.freeBytes();
    return {
      estimatedBytes,
      freeBytes,
      fits: freeBytes === null || estimatedBytes <= freeBytes,
      devices: rows,
    };
  }
}
