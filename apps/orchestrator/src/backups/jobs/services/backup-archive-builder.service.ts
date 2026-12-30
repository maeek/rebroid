import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream } from 'node:fs';
import { access, constants, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  APK_BACKUP_SOURCE,
  type ApkBackupSourcePort,
} from '../../../apk/contracts/apk-backup-source.port';
import { hasErrnoCode } from '../../../common/errno';
import { BackupArchiveWriter } from '../../archive/backup-archive-writer';
import { newBackupOptions } from '../../archive/backup-options';
import {
  BACKUP_SECRETS_ENTRY,
  sealBackupSecrets,
} from '../../archive/backup-secrets';
import {
  createBackupManifest,
  isSafeBackupEntryName,
  serializeBackupManifest,
  type BackupManifest,
} from '../../archive/manifest';
import { STATE_ITEMS } from '../../archive/state-items';
import { BackupFilesService } from '../../files/backup-files.service';
import type { BackupJobPhase } from '../entities/backup-job.entity';
import { BackupJobError } from './backup-job-error';
import { BackupSourcesService } from './backup-sources.service';
import type { WebSnapshot } from './web-snapshot-receiver';

/** Optional scrypt cost for sealing; tests use a cheaper one. */
const BACKUP_SECRETS_COST = Symbol('BACKUP_SECRETS_COST');

export interface BackupBuildRequest {
  /** Whether uploaded APKs go in. */
  includeUploads: boolean;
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
}

export interface BackupBuildResult {
  fileName: string;
  sizeBytes: number;
}

/**
 * Writes one backup archive: the databases, settings, runtime snapshots, keys
 * and uploaded APKs, and the manifest last. It stops no machine and copies
 * none of their data. A failed or cancelled build removes its partial file.
 */
@Injectable()
export class BackupArchiveBuilder {
  private readonly logger = new Logger(BackupArchiveBuilder.name);

  constructor(
    @Inject(APK_BACKUP_SOURCE) private readonly apks: ApkBackupSourcePort,
    private readonly sources: BackupSourcesService,
    private readonly files: BackupFilesService,
    private readonly config: ConfigService,
    @Optional()
    @Inject(BACKUP_SECRETS_COST)
    private readonly secretsCost?: { N: number; r: number; p: number },
  ) {}

  async build(request: BackupBuildRequest): Promise<BackupBuildResult> {
    await request.onPhase('preparing');
    await this.files.ensureDirectory();
    const writer = await BackupArchiveWriter.create(
      join(this.files.directory, request.fileName),
    );
    try {
      return await this.write(writer, request);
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
  ): Promise<BackupBuildResult> {
    const { includeUploads, signal, webSnapshot } = request;
    const entryOptions = (compression: 'deflate' | 'store') => ({
      compression,
      signal,
      onProgress: request.onProgress,
    });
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
      {
        ...(await this.sources.secrets()),
        ...(webSnapshot.mfaKey && { mfaKey: webSnapshot.mfaKey }),
      },
      request.passphrase,
      this.secretsCost,
    );
    await writer.addEntry(
      BACKUP_SECRETS_ENTRY,
      sealed.sealed,
      entryOptions('store'),
    );

    const apks: BackupManifest['apks'] = [];
    if (includeUploads) {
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

    await request.onPhase('finalizing');
    signal.throwIfAborted();
    const manifest = createBackupManifest({
      rebroidVersion: this.config.get<string>('app.rebroidVersion') || 'dev',
      createdAt: request.createdAt.toISOString(),
      web: { schemaVersion: webSnapshot.schemaVersion },
      orchestrator: { migrations },
      options: newBackupOptions({
        includeUploads,
        includeExternalAdbKey: sealed.contents.includes('externalAdbKey'),
      }),
      secrets: {
        entry: BACKUP_SECRETS_ENTRY,
        contents: sealed.contents,
        ...sealed.sealing,
      },
      entries: [...writer.entries],
      apks,
      volumes: [],
      skippedDevices: [],
    });
    await writer.addEntry(
      'manifest.json',
      serializeBackupManifest(manifest),
      entryOptions('deflate'),
    );
    const { sizeBytes } = await writer.finish();
    return { fileName: request.fileName, sizeBytes };
  }
}

const isReadableFile = (path: string) =>
  access(path, constants.R_OK).then(
    () => true,
    () => false,
  );
