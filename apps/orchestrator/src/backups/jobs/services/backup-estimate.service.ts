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

/** Room for web's database and icons, which web hands over only once the job starts, and the zip records. */
const BACKUP_ESTIMATE_OVERHEAD_BYTES = 64 * 1024 * 1024;

/**
 * Estimates a backup's size from the files it copies: the database and
 * settings files, runtime snapshots and uploaded files. They are measured uncompressed,
 * so it is an upper bound.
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

  /** `webBytes` replaces the room kept for what web hands over, once that is known. */
  async estimate(
    includeUploads: boolean,
    webBytes = BACKUP_ESTIMATE_OVERHEAD_BYTES,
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
      webBytes;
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
