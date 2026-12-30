import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream } from 'node:fs';
import { access, constants, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  APK_BACKUP_SOURCE,
  type ApkBackupSourcePort,
} from '../../../apk/contracts/apk-backup-source.port';
import { hasErrnoCode } from '../../../common/errno';
import {
  BUILD_FILE_BACKUP_SOURCE,
  type BuildFileBackupSourcePort,
} from '../../../container-images/contracts/build-file-backup-source.port';
import {
  MACHINE_DEFINITIONS,
  type MachineDefinitions,
} from '../../../machine-definitions/contracts/machine-definitions.port';
import type { BackupArchiveEntryOptions } from '../../archive/backup-archive-writer';
import { BackupContentWriter } from '../../archive/backup-content-writer';
import {
  BACKUP_SECRETS_ENTRY,
  serializeBackupSecrets,
} from '../../archive/backup-secrets';
import {
  DEFINITIONS_FOLDER,
  isSafeBackupEntryName,
  type BackupManifest,
} from '../../archive/manifest';
import type { PassphraseKeyCost } from '../../archive/passphrase-key';
import { STATE_ITEMS } from '../../archive/state-items';
import { BackupFilesService } from '../../files/backup-files.service';
import type { BackupJobPhase } from '../entities/backup-job.entity';
import { BackupJobError } from './backup-job-error';
import { BackupSourcesService } from './backup-sources.service';
import type { WebSnapshot } from './web-snapshot-receiver';

/** Optional scrypt cost of the passphrase; tests use a cheaper one. */
const BACKUP_KEY_COST = Symbol('BACKUP_KEY_COST');

export interface BackupBuildRequest {
  /** Whether uploaded APKs and files for image builds go in. */
  includeUploads: boolean;
  /** Encrypts the backup. Empty or absent leaves it readable. */
  passphrase: string | undefined;
  createdAt: Date;
  fileName: string;
  webSnapshot: WebSnapshot;
  /** Scratch directory the caller removes afterwards. */
  stagingDir: string;
  signal: AbortSignal;
  onPhase: (phase: BackupJobPhase) => Promise<void>;
  onProgress: (bytesWritten: number) => void;
  /** Tells people about something that the backup does not hold. */
  onWarning: (message: string) => void;
}

export interface BackupBuildResult {
  fileName: string;
  sizeBytes: number;
}

/**
 * Writes one backup archive: the databases, settings, runtime snapshots, keys
 * and uploaded files, and the manifest last. It stops no machine and copies
 * none of their data. A failed or cancelled build removes its partial file.
 */
@Injectable()
export class BackupArchiveBuilder {
  private readonly logger = new Logger(BackupArchiveBuilder.name);

  constructor(
    @Inject(APK_BACKUP_SOURCE) private readonly apks: ApkBackupSourcePort,
    @Inject(BUILD_FILE_BACKUP_SOURCE)
    private readonly buildFiles: BuildFileBackupSourcePort,
    @Inject(MACHINE_DEFINITIONS)
    private readonly definitions: readonly MachineDefinitions[],
    private readonly sources: BackupSourcesService,
    private readonly files: BackupFilesService,
    private readonly config: ConfigService,
    @Optional()
    @Inject(BACKUP_KEY_COST)
    private readonly keyCost?: PassphraseKeyCost,
  ) {}

  async build(request: BackupBuildRequest): Promise<BackupBuildResult> {
    await request.onPhase('preparing');
    await this.files.ensureDirectory();
    const writer = await BackupContentWriter.create(
      join(this.files.directory, request.fileName),
      request.passphrase,
      this.keyCost,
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
    writer: BackupContentWriter,
    request: BackupBuildRequest,
  ): Promise<BackupBuildResult> {
    const { includeUploads, signal, webSnapshot } = request;
    const entryOptions = (compression: 'deflate' | 'store') => ({
      compression,
      signal,
      onProgress: request.onProgress,
    });
    const definitions = await this.addDefinitions(
      writer,
      request,
      entryOptions('deflate'),
    );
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
    const secrets = serializeBackupSecrets({
      ...(await this.sources.secrets()),
      ...(webSnapshot.mfaKey && { mfaKey: webSnapshot.mfaKey }),
    });
    await writer.addEntry(
      BACKUP_SECRETS_ENTRY,
      secrets.content,
      entryOptions('store'),
    );

    const uploads = includeUploads
      ? await this.addUploads(writer, request, entryOptions('store'))
      : { apks: [], buildFiles: [] };

    await request.onPhase('finalizing');
    signal.throwIfAborted();
    const { sizeBytes } = await writer.finish(
      {
        rebroidVersion: this.config.get<string>('app.rebroidVersion') || 'dev',
        createdAt: request.createdAt.toISOString(),
        web: { schemaVersion: webSnapshot.schemaVersion },
        orchestrator: { migrations },
        includeUploads,
        secretsContents: secrets.contents,
        ...uploads,
        definitions,
      },
      { signal, onProgress: request.onProgress },
    );
    return { fileName: request.fileName, sizeBytes };
  }

  private async addDefinitions(
    writer: BackupContentWriter,
    { signal, onWarning }: BackupBuildRequest,
    options: BackupArchiveEntryOptions,
  ): Promise<BackupManifest['definitions']> {
    const read = await Promise.all(
      this.definitions.map((definitions) => definitions.read(signal)),
    );
    const files: BackupManifest['definitions']['files'] = [];
    for (const { path, content } of read.flatMap((kind) => kind.files)) {
      const { name: entry, sizeBytes } = await writer.addEntry(
        `${DEFINITIONS_FOLDER}${path}`,
        Buffer.from(content),
        options,
      );
      files.push({ entry, sizeBytes });
    }
    const gaps = read.flatMap((kind) => kind.gaps);
    for (const { host, reason } of gaps) onWarning(gapLines[reason](host));
    return { files, gaps };
  }

  private async addUploads(
    writer: BackupContentWriter,
    { signal, onPhase }: BackupBuildRequest,
    options: BackupArchiveEntryOptions,
  ) {
    await onPhase('apks');
    /** Null for a file that is gone from the uploads directory. */
    const add = async (
      name: string,
      what: string,
      file: { filePath: string; sha256: string },
    ) => {
      signal.throwIfAborted();
      if (!(await isReadableFile(file.filePath))) {
        this.logger.warn(`${what} is missing; the backup leaves it out.`);
        return null;
      }
      const entry = await writer.addEntry(
        name,
        createReadStream(file.filePath),
        options,
      );
      if (entry.sha256 !== file.sha256)
        throw new BackupJobError(
          `${what} is damaged; its content no longer matches its checksum.`,
        );
      return { entry: name, sizeBytes: entry.sizeBytes };
    };
    const apks: BackupManifest['apks'] = [];
    for (const apk of await this.apks.listStoredApks()) {
      const { sha256 } = apk;
      const added = await add(
        `apks/${sha256}.apk`,
        `The uploaded APK ${sha256}`,
        apk,
      );
      if (added) apks.push({ sha256, ...added });
    }
    const buildFiles: BackupManifest['buildFiles'] = [];
    for (const file of await this.buildFiles.listStoredBuildFiles()) {
      const name = basename(file.filePath);
      const added = await add(
        `build-files/${name}`,
        `The image build file ${name}`,
        file,
      );
      if (added) buildFiles.push({ name, ...added });
    }
    return { apks, buildFiles };
  }
}

const gapLines: Record<
  BackupManifest['definitions']['gaps'][number]['reason'],
  (host: string) => string
> = {
  away: (host) =>
    `Host ${host} did not answer, so the definitions of its machines are not in the backup.`,
  incomplete: (host) =>
    `Not every definition of host ${host} is in the backup. If it has an agent, check that it is up to date.`,
};

const isReadableFile = (path: string) =>
  access(path, constants.R_OK).then(
    () => true,
    () => false,
  );
