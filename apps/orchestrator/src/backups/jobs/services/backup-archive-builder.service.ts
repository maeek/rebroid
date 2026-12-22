import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream } from 'node:fs';
import { access, constants, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ANDROID_APPS_BACKUP,
  type AndroidAppsBackupPort,
} from '../../../android-apps/contracts/android-apps-backup.port';
import {
  APK_BACKUP_SOURCE,
  type ApkBackupSourcePort,
} from '../../../apk/contracts/apk-backup-source.port';
import { getErrorMessage } from '../../../common/error-message';
import { hasErrnoCode } from '../../../common/errno';
import {
  DOCKER_VOLUME_ARCHIVE,
  type DockerVolumeArchivePort,
} from '../../../docker/contracts/docker-volume-archive.port';
import { BackupArchiveWriter } from '../../archive/backup-archive-writer';
import type { BackupOptions } from '../../archive/backup-options';
import {
  BACKUP_SECRETS_ENTRY,
  backupSecretsPayload,
  sealBackupSecrets,
} from '../../archive/backup-secrets';
import {
  createBackupManifest,
  isSafeBackupEntryName,
  serializeBackupManifest,
  type BackupManifest,
} from '../../archive/manifest';
import { STATE_ITEMS } from '../../archive/state-items';
import { volumeExclusions } from '../../archive/volume-exclusions';
import { BackupFilesService } from '../../files/backup-files.service';
import type { BackupJobPhase } from '../entities/backup-job.entity';
import { BackupJobError } from './backup-job-error';
import {
  selectBackupDevices,
  type SelectedBackupDevice,
} from './backup-device-selection';
import { BackupSourcesService } from './backup-sources.service';
import type { WebSnapshot } from './web-snapshot-receiver';

export type BackupSkippedDevice = BackupManifest['skippedDevices'][number];

/** Optional scrypt cost for sealing; tests use a cheaper one. */
const BACKUP_SECRETS_COST = Symbol('BACKUP_SECRETS_COST');

export interface BackupBuildRequest {
  options: BackupOptions;
  /** Empty or absent stores the keys without passphrase protection. */
  passphrase: string | undefined;
  createdAt: Date;
  fileName: string;
  webSnapshot: WebSnapshot;
  /** Scratch directory the caller removes afterwards. */
  stagingDir: string;
  signal: AbortSignal;
  onPhase: (phase: BackupJobPhase) => Promise<void>;
  onProgress: (bytesWritten: number) => void;
  /** Called with every device the build stopped so far, before it is copied. */
  onDevicesStopped: (deviceIds: string[]) => Promise<void>;
}

export interface BackupBuildResult {
  fileName: string;
  sizeBytes: number;
  skippedDevices: BackupSkippedDevice[];
}

/**
 * Writes one backup archive: stops or skips running devices, then adds the
 * databases, settings, runtime snapshots, sealed secrets, APKs and each
 * device's profile volumes (under a backup reservation), and the manifest
 * last. A failed or cancelled build removes its partial file. Starting the
 * devices it stopped again is the caller's job.
 */
@Injectable()
export class BackupArchiveBuilder {
  private readonly logger = new Logger(BackupArchiveBuilder.name);

  constructor(
    @Inject(ANDROID_APPS_BACKUP)
    private readonly devices: AndroidAppsBackupPort,
    @Inject(DOCKER_VOLUME_ARCHIVE)
    private readonly volumes: DockerVolumeArchivePort,
    @Inject(APK_BACKUP_SOURCE) private readonly apks: ApkBackupSourcePort,
    private readonly sources: BackupSourcesService,
    private readonly files: BackupFilesService,
    private readonly config: ConfigService,
    @Optional()
    @Inject(BACKUP_SECRETS_COST)
    private readonly secretsCost?: { N: number; r: number; p: number },
  ) {}

  async build(request: BackupBuildRequest): Promise<BackupBuildResult> {
    const { options } = request;
    await request.onPhase('preparing');
    const selected = selectBackupDevices(
      await this.devices.listDevices(),
      options,
    );
    if (selected.length && !(await this.volumes.helperAvailable()))
      throw new BackupJobError(
        'Device data cannot be backed up because no volume helper image is available.',
      );
    await this.files.ensureDirectory();
    const writer = await BackupArchiveWriter.create(
      join(this.files.directory, request.fileName),
    );
    try {
      return await this.write(writer, request, selected);
    } catch (error) {
      await writer.abort();
      if (hasErrnoCode(error, 'ENOSPC'))
        throw new BackupJobError(
          'The backups directory ran out of space.',
          'insufficient_space',
        );
      throw error;
    }
  }

  private async write(
    writer: BackupArchiveWriter,
    request: BackupBuildRequest,
    selected: SelectedBackupDevice[],
  ): Promise<BackupBuildResult> {
    const { options, signal, webSnapshot } = request;
    const entryOptions = (compression: 'deflate' | 'store') => ({
      compression,
      signal,
      onProgress: request.onProgress,
    });
    const skipped: BackupSkippedDevice[] = [];
    const skip = (
      device: { id: string; name: string },
      reason: BackupSkippedDevice['reason'],
      message: string,
    ) =>
      skipped.push({
        applicationId: device.id,
        name: device.name,
        reason,
        message,
      });

    const copied: SelectedBackupDevice[] = [];
    if (selected.length) {
      await request.onPhase('stopping_devices');
      const stopped: string[] = [];
      for (const entry of selected) {
        signal.throwIfAborted();
        if (entry.stopped) {
          copied.push(entry);
          continue;
        }
        if (options.runningDevices === 'skip') {
          skip(entry.device, 'running', 'The device was running.');
          continue;
        }
        try {
          await this.devices.stopAndWait(entry.device.id, signal);
          stopped.push(entry.device.id);
          copied.push(entry);
        } catch (error) {
          signal.throwIfAborted();
          // A failed stop may still have stopped it; starting it again is harmless.
          stopped.push(entry.device.id);
          skip(
            entry.device,
            'stop_failed',
            `The device could not be stopped: ${getErrorMessage(error)}`,
          );
        }
        await request.onDevicesStopped([...stopped]);
      }
    }

    await request.onPhase('databases');
    await writer.addEntry(
      STATE_ITEMS.webDatabase.name,
      createReadStream(webSnapshot.databasePath),
      entryOptions('deflate'),
    );
    for (const icon of webSnapshot.icons)
      await writer.addEntry(
        `${STATE_ITEMS.webDeviceIcons.name}/${icon.name}`,
        createReadStream(icon.path),
        entryOptions('deflate'),
      );
    const databaseSnapshot = join(request.stagingDir, 'orchestrator.sqlite');
    const { migrations } =
      await this.sources.snapshotDatabase(databaseSnapshot);
    await writer.addEntry(
      STATE_ITEMS.orchestratorDatabase.name,
      createReadStream(databaseSnapshot),
      entryOptions('deflate'),
    );
    await rm(databaseSnapshot, { force: true });
    const settings = await this.sources.settingsFile();
    if (settings)
      await writer.addEntry(
        STATE_ITEMS.orchestratorSettings.name,
        createReadStream(settings.path),
        entryOptions('deflate'),
      );
    for (const file of await this.sources.runtimeSnapshotFiles()) {
      const name = `${STATE_ITEMS.runtimeSnapshots.name}/${file.relativePath}`;
      if (!isSafeBackupEntryName(name)) continue;
      await writer.addEntry(
        name,
        createReadStream(file.path),
        entryOptions('deflate'),
      );
    }
    const sealed = await sealBackupSecrets(
      backupSecretsPayload(
        {
          ...(await this.sources.secrets()),
          mfaKey: webSnapshot.mfaKey ?? undefined,
        },
        options,
      ),
      request.passphrase,
      this.secretsCost,
    );
    await writer.addEntry(
      BACKUP_SECRETS_ENTRY,
      sealed.sealed,
      entryOptions('store'),
    );

    const apks: BackupManifest['apks'] = [];
    if (options.includeApks) {
      await request.onPhase('apks');
      for (const apk of await this.apks.listStoredApks()) {
        signal.throwIfAborted();
        const name = `apks/${apk.sha256}.apk`;
        if (!(await isReadableFile(apk.filePath))) {
          this.logger.warn(
            `Uploaded APK ${apk.sha256} is missing; the backup leaves it out.`,
          );
          continue;
        }
        const entry = await writer.addEntry(
          name,
          createReadStream(apk.filePath),
          entryOptions('store'),
        );
        if (entry.sha256 !== apk.sha256)
          throw new BackupJobError(
            `The uploaded APK ${apk.sha256} is damaged; its content no longer matches its checksum.`,
          );
        apks.push({
          sha256: apk.sha256,
          entry: name,
          sizeBytes: entry.sizeBytes,
        });
      }
    }

    const volumes: BackupManifest['volumes'] = [];
    if (copied.length) {
      await request.onPhase('volumes');
      const excludes = volumeExclusions({
        skipUserFiles: options.skipUserFiles,
      });
      for (const { device, volumes: deviceVolumes } of copied) {
        signal.throwIfAborted();
        if (!deviceVolumes.length) continue;
        let copying = false;
        try {
          await this.devices.withBackupReservation(device.id, async () => {
            copying = true;
            for (const volume of deviceVolumes) {
              signal.throwIfAborted();
              if (!(await this.volumes.volumeExists(volume.volumeName))) {
                skip(
                  device,
                  'volume_missing',
                  `The data volume of profile ${volume.profiles.join(', ')} does not exist.`,
                );
                continue;
              }
              const name = `volumes/${volumes.length}.tar.zst`;
              await this.volumes.exportVolume({
                volumeName: volume.volumeName,
                excludes,
                signal,
                consume: async (archive, helperSignal) => {
                  const entry = await writer.addEntry(name, archive, {
                    ...entryOptions('store'),
                    signal: helperSignal,
                  });
                  volumes.push({
                    entry: name,
                    applicationId: device.id,
                    applicationName: device.name,
                    profiles: [...volume.profiles],
                    sizeBytes: entry.sizeBytes,
                  });
                },
              });
            }
          });
        } catch (error) {
          // The reservation refused the device before anything was copied.
          if (copying || signal.aborted) throw error;
          this.logger.warn(
            `Skipped the data of ${device.id} in a backup: ${getErrorMessage(error)}`,
          );
          skip(
            device,
            'busy',
            'The device was busy and could not be reserved for the backup.',
          );
        }
      }
    }

    await request.onPhase('finalizing');
    signal.throwIfAborted();
    const manifest = createBackupManifest({
      rebroidVersion: this.config.get<string>('app.rebroidVersion') || 'dev',
      createdAt: request.createdAt.toISOString(),
      web: { schemaVersion: webSnapshot.schemaVersion },
      orchestrator: { migrations },
      options,
      secrets: {
        entry: BACKUP_SECRETS_ENTRY,
        contents: sealed.contents,
        ...sealed.sealing,
      },
      entries: [...writer.entries],
      apks,
      volumes,
      skippedDevices: skipped,
    });
    await writer.addEntry(
      'manifest.json',
      serializeBackupManifest(manifest),
      entryOptions('deflate'),
    );
    const { sizeBytes } = await writer.finish();
    return { fileName: request.fileName, sizeBytes, skippedDevices: skipped };
  }
}

const isReadableFile = (path: string) =>
  access(path, constants.R_OK).then(
    () => true,
    () => false,
  );
