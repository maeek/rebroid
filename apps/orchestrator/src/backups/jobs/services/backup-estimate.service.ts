import { Inject, Injectable } from '@nestjs/common';
import type { BackupEstimate } from '@rebroid/core/contracts/backups';
import {
  APK_BACKUP_SOURCE,
  type ApkBackupSourcePort,
} from '../../../apk/contracts/apk-backup-source.port';
import {
  BUILD_FILE_BACKUP_SOURCE,
  type BuildFileBackupSourcePort,
} from '../../../container-images/contracts/build-file-backup-source.port';
import { BackupFilesService } from '../../files/backup-files.service';
import { BackupSourcesService } from './backup-sources.service';

/**
 * Estimates a backup's size from what it copies: the databases, settings,
 * icons, runtime snapshots and uploaded files. They are measured uncompressed,
 * so a backup usually gets smaller.
 */
@Injectable()
export class BackupEstimateService {
  constructor(
    @Inject(APK_BACKUP_SOURCE) private readonly apks: ApkBackupSourcePort,
    @Inject(BUILD_FILE_BACKUP_SOURCE)
    private readonly buildFiles: BuildFileBackupSourcePort,
    private readonly sources: BackupSourcesService,
    private readonly files: BackupFilesService,
  ) {}

  /** `webBytes` is what web handed over, once it did. */
  async estimate(
    includeUploads: boolean,
    webBytes?: number,
  ): Promise<BackupEstimate> {
    const files = [
      ...(await this.apks.listStoredApks()),
      ...(await this.buildFiles.listStoredBuildFiles()),
    ];
    const uploads = { count: files.length, sizeBytes: total(files) };
    const settings = await this.sources.settingsFile();
    const configurationBytes =
      (await this.sources.databaseBytes()) +
      (settings?.sizeBytes ?? 0) +
      total(await this.sources.runtimeSnapshotFiles()) +
      (webBytes ?? (await this.sources.webBytes()));
    const estimatedBytes =
      configurationBytes + (includeUploads ? uploads.sizeBytes : 0);
    const freeBytes = await this.files.freeBytes();
    return {
      estimatedBytes,
      freeBytes,
      fits: freeBytes === null || estimatedBytes <= freeBytes,
      configurationBytes,
      uploads,
    };
  }
}

const total = (files: ReadonlyArray<{ sizeBytes: number }>) =>
  files.reduce((sum, { sizeBytes }) => sum + sizeBytes, 0);
