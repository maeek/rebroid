import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import {
  chmod,
  link,
  mkdir,
  readdir,
  rm,
  stat,
  statfs,
  unlink,
} from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { hasErrnoCode, isMissingFileError } from '../../common/errno';
import { errorBody } from '../../common/errors/error-body';
import { BackupArchiveError } from '../archive/backup-archive-error';
import { BackupArchiveReader } from '../archive/backup-archive-reader';
import {
  needsPassphrase,
  type BackupDescription,
  type BackupManifest,
} from '../archive/manifest';
import {
  freeBackupFileName,
  isBackupFileName,
  uploadedBackupFileName,
} from './backup-file-names';

interface BackupManifestSummary {
  rebroidVersion: string;
  createdAt: string;
  options: BackupManifest['options'];
  deviceCount: number;
  volumeCount: number;
  apkCount: number;
  buildFileCount: number;
  /** Files in the download of definitions. */
  definitionCount: number;
  /** Hosts whose definitions are missing, or not all there. */
  definitionGapCount: number;
  skippedDevices: BackupManifest['skippedDevices'];
  /** Whether opening it takes a passphrase. */
  passphraseProtected: boolean;
  /** Whether the passphrase encrypts all of it, and not only the keys. */
  encrypted: boolean;
}

export interface BackupFileSummary {
  fileName: string;
  sizeBytes: number;
  modifiedAt: string;
  /** Null when the file cannot be read as a backup. */
  manifest: BackupManifestSummary | null;
  /** The release that made a backup in a format only newer releases read. */
  newerVersion: string | null;
}

type ReadableSummary = Pick<BackupFileSummary, 'manifest' | 'newerVersion'>;

const UPLOADS_DIRECTORY = '.uploads';
const PARTIAL_SUFFIX = '.partial';

const contentsOf = (description: BackupDescription) => {
  if (description.encrypted) {
    const { header } = description;
    // Only older formats, which are never encrypted, hold device data.
    return { ...header, deviceCount: 0, volumeCount: 0, skippedDevices: [] };
  }
  const { manifest } = description;
  return {
    ...manifest,
    deviceCount: new Set(manifest.volumes.map((volume) => volume.applicationId))
      .size,
    volumeCount: manifest.volumes.length,
    apkCount: manifest.apks.length,
    buildFileCount: manifest.buildFiles.length,
    definitionCount: manifest.definitions.files.length,
    definitionGapCount: manifest.definitions.gaps.length,
  };
};

const summarize = (description: BackupDescription): BackupManifestSummary => {
  const contents = contentsOf(description);
  return {
    rebroidVersion: contents.rebroidVersion,
    createdAt: contents.createdAt,
    options: contents.options,
    deviceCount: contents.deviceCount,
    volumeCount: contents.volumeCount,
    apkCount: contents.apkCount,
    buildFileCount: contents.buildFileCount,
    definitionCount: contents.definitionCount,
    definitionGapCount: contents.definitionGapCount,
    skippedDevices: contents.skippedDevices,
    passphraseProtected: needsPassphrase(description),
    encrypted: description.encrypted,
  };
};

const isNewerFormat = (error: unknown): error is BackupArchiveError =>
  error instanceof BackupArchiveError && error.code === 'format_newer';

/** What can be said about a file whose manifest cannot be read. */
const summarizeFailure = (error: unknown): ReadableSummary => ({
  manifest: null,
  newerVersion: isNewerFormat(error)
    ? String(error.details?.requiredVersion ?? '')
    : null,
});

const notFound = () =>
  new NotFoundException(errorBody('not_found', 'Backup file not found.'));

/**
 * Finished backups in the backups directory: listing, deletion, downloads and
 * uploads. Names from outside are checked against the backup name pattern, so
 * no request reaches another file.
 */
@Injectable()
export class BackupFilesService {
  private readonly summaries = new Map<
    string,
    {
      sizeBytes: number;
      modifiedMs: number;
      summary: ReadableSummary;
    }
  >();

  constructor(private readonly config: ConfigService) {}

  get directory() {
    return this.config.getOrThrow<string>('app.backups.dir');
  }

  /**
   * Creates the root-only directory and removes what a restart left behind:
   * partial backups and staged uploads. Nothing writes there at startup.
   */
  async prepareDirectory() {
    await this.ensureDirectory();
    for (const name of await readdir(this.directory))
      if (
        name.endsWith(PARTIAL_SUFFIX) &&
        isBackupFileName(name.slice(0, -PARTIAL_SUFFIX.length))
      )
        await rm(join(this.directory, name), { force: true });
    const uploads = join(this.directory, UPLOADS_DIRECTORY);
    await rm(uploads, { recursive: true, force: true });
    await mkdir(uploads, { mode: 0o700 });
  }

  async ensureDirectory() {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    await chmod(this.directory, 0o700);
  }

  async list(): Promise<BackupFileSummary[]> {
    await this.ensureDirectory();
    const names = (await readdir(this.directory)).filter(isBackupFileName);
    const files: BackupFileSummary[] = [];
    for (const name of names) {
      const file = await this.summary(name).catch((error: unknown) => {
        if (isMissingFileError(error)) return null;
        throw error;
      });
      if (file) files.push(file);
    }
    for (const name of this.summaries.keys())
      if (!names.includes(name)) this.summaries.delete(name);
    return files.sort((left, right) =>
      right.fileName.localeCompare(left.fileName),
    );
  }

  /** The path of an existing finished backup; 404 for any other name. */
  async resolve(fileName: string) {
    if (!isBackupFileName(fileName)) throw notFound();
    const path = join(this.directory, fileName);
    try {
      const info = await stat(path);
      if (!info.isFile()) throw notFound();
      return { path, sizeBytes: info.size, modifiedAt: info.mtime };
    } catch (error) {
      if (isMissingFileError(error)) throw notFound();
      throw error;
    }
  }

  async remove(fileName: string) {
    const { path } = await this.resolve(fileName);
    try {
      await unlink(path);
    } catch (error) {
      if (isMissingFileError(error)) throw notFound();
      throw error;
    }
    this.summaries.delete(fileName);
  }

  /** A name no finished or partial backup uses yet, for a backup made at `at`. */
  freeFileName(at: Date, label?: string) {
    return freeBackupFileName(at, (name) => this.taken(name), label);
  }

  /** Free bytes for unprivileged writers on the backups filesystem, or null when unknown. */
  async freeBytes(): Promise<number | null> {
    try {
      await this.ensureDirectory();
      const info = await statfs(this.directory);
      return info.bavail * info.bsize;
    } catch {
      return null;
    }
  }

  /**
   * Stores an uploaded backup. It is written to a staging file, checked to be
   * a Rebroid backup with a readable manifest, or one of a newer format that
   * an updated Rebroid will read, then linked under a backup name: the
   * upload's own when it matches and is free, otherwise the upload time.
   * A refused upload leaves nothing behind.
   */
  async receiveUpload(
    source: Readable,
    originalName: string | undefined,
    signal?: AbortSignal,
  ): Promise<BackupFileSummary> {
    await this.ensureDirectory();
    const uploads = join(this.directory, UPLOADS_DIRECTORY);
    await mkdir(uploads, { recursive: true, mode: 0o700 });
    const staged = join(uploads, `${randomUUID()}.zip`);
    try {
      await pipeline(
        source,
        createWriteStream(staged, { flags: 'wx', mode: 0o600 }),
        { signal },
      );
      await this.describe(staged).catch((error: unknown) => {
        if (isNewerFormat(error)) return;
        if (error instanceof BackupArchiveError)
          throw new UnprocessableEntityException(
            errorBody(
              'backup_file_invalid',
              'The file is not a Rebroid backup or is damaged.',
            ),
          );
        throw error;
      });
      const at = new Date();
      for (;;) {
        const fileName = uploadedBackupFileName(originalName, at, (name) =>
          this.taken(name),
        );
        try {
          // Linking never replaces a backup that appeared meanwhile.
          await link(staged, join(this.directory, fileName));
        } catch (error) {
          if (hasErrnoCode(error, 'EEXIST')) continue;
          throw error;
        }
        return await this.summary(fileName);
      }
    } finally {
      await rm(staged, { force: true });
    }
  }

  private taken(name: string) {
    return (
      existsSync(join(this.directory, name)) ||
      existsSync(join(this.directory, `${name}${PARTIAL_SUFFIX}`))
    );
  }

  private async summary(fileName: string): Promise<BackupFileSummary> {
    const path = join(this.directory, fileName);
    const info = await stat(path);
    const cached = this.summaries.get(fileName);
    let summary: ReadableSummary;
    if (
      cached &&
      cached.sizeBytes === info.size &&
      cached.modifiedMs === info.mtimeMs
    ) {
      summary = cached.summary;
    } else {
      summary = await this.describe(path).then(
        (description) => ({
          manifest: summarize(description),
          newerVersion: null,
        }),
        summarizeFailure,
      );
      this.summaries.set(fileName, {
        sizeBytes: info.size,
        modifiedMs: info.mtimeMs,
        summary,
      });
    }
    return {
      fileName,
      sizeBytes: info.size,
      modifiedAt: info.mtime.toISOString(),
      ...summary,
    };
  }

  private async describe(path: string) {
    const reader = await BackupArchiveReader.open(path);
    try {
      return await reader.describe();
    } finally {
      reader.close();
    }
  }
}
