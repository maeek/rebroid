import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, readdir, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { isMissingFileError } from '../../common/errno';
import { writeHashedUpload } from '../../common/write-hashed-upload';
import { KeyedSerialQueue } from '../../common/keyed-serial-queue';
import { UploadedApksRepository } from '../persistence/uploaded-apks.repository';
import type {
  ApkBackupSourcePort,
  StoredApkFile,
} from '../contracts/apk-backup-source.port';

@Injectable()
export class ApkStorageService implements ApkBackupSourcePort {
  private readonly logger = new Logger(ApkStorageService.name);
  private readonly hashOperations = new KeyedSerialQueue<string>();
  private readonly activeUploads = new Set<string>();

  withHash<T>(sha256: string, operation: () => Promise<T>): Promise<T> {
    return this.hashOperations.run(sha256, operation);
  }

  constructor(
    private readonly uploadedApks: UploadedApksRepository,
    private readonly config: ConfigService,
  ) {}

  async withPersistedApk<T>(
    stream: Readable,
    maxBytes: number,
    operation: (stored: {
      filePath: string;
      sha256: string;
      sizeBytes: number;
    }) => Promise<T>,
  ): Promise<T> {
    const apkDir = await this.apkDirectory();
    const temporaryPath = join(apkDir, `.${randomUUID()}.upload`);
    this.activeUploads.add(temporaryPath);
    try {
      const { sha256, sizeBytes } = await writeHashedUpload(
        stream,
        temporaryPath,
        maxBytes,
        () => new Error('APK upload exceeds the configured size limit.'),
      );
      const filePath = join(apkDir, `${sha256}.apk`);
      return await this.withHash(sha256, async () => {
        // The freshly hashed file also repairs an existing damaged blob.
        await rename(temporaryPath, filePath);
        return operation({ filePath, sha256, sizeBytes });
      });
    } finally {
      this.activeUploads.delete(temporaryPath);
      await unlink(temporaryPath).catch(() => undefined);
    }
  }

  /** The content-addressed APK files the catalog references, once per hash. */
  async listStoredApks(): Promise<StoredApkFile[]> {
    const apkDir = join(
      this.config.getOrThrow<string>('app.uploadsDir'),
      'apks',
    );
    const blobs = new Map<string, StoredApkFile>();
    for (const {
      sha256,
      sizeBytes,
    } of await this.uploadedApks.listStoredBlobs())
      if (!blobs.has(sha256))
        blobs.set(sha256, {
          sha256,
          sizeBytes,
          filePath: join(apkDir, `${sha256}.apk`),
        });
    return [...blobs.values()];
  }

  /** Called with the hash lock held during reuse lookup. */
  async hasVerifiedApk(upload: {
    filePath: string;
    sizeBytes: number;
    sha256: string;
  }) {
    const metadata = await lstat(upload.filePath).catch((error: unknown) => {
      if (!isMissingFileError(error)) throw error;
      return null;
    });
    if (!metadata?.isFile() || metadata.size !== upload.sizeBytes) {
      return false;
    }

    const hash = createHash('sha256');
    for await (const chunk of createReadStream(upload.filePath)) {
      hash.update(chunk as Buffer);
    }
    return hash.digest('hex') === upload.sha256;
  }

  /** Called with the hash lock held while catalog references are changed. */
  async removeSharedFileIfUnreferenced(upload: {
    sha256: string;
    filePath: string;
  }) {
    const references = await this.uploadedApks.countBySha256(upload.sha256);
    if (references > 0) {
      return false;
    }

    return this.removeFile(upload.filePath);
  }

  /** Called under the hash lock. Orphan cleanup can retry after catalog commit. */
  async removeCatalogRecords(
    upload: { sha256: string; filePath?: string },
    removeRecords: () => Promise<unknown>,
  ) {
    await removeRecords();
    try {
      const { sha256 } = upload;
      const filePath =
        upload.filePath ?? join(await this.apkDirectory(), `${sha256}.apk`);
      return await this.removeSharedFileIfUnreferenced({ sha256, filePath });
    } catch (error) {
      this.logger.warn(
        `Could not check an APK for orphan cleanup: ${String(error)}`,
      );
      return false;
    }
  }

  async cleanupOrphanedFiles() {
    const apkDir = await this.apkDirectory();
    const referenced = await this.uploadedApks.referencedFileNames();
    const cutoff = Date.now() - 60 * 60 * 1000;
    let removed = 0;
    for (const name of await readdir(apkDir)) {
      const sha256 = name.endsWith('.apk') ? name.slice(0, -4) : null;
      if (
        referenced.has(name) ||
        (sha256 === null && !name.endsWith('.upload'))
      )
        continue;
      const path = join(apkDir, name);
      const deleteIfOrphaned = async () => {
        if (this.activeUploads.has(path)) return false;
        const metadata = await lstat(path).catch((error: unknown) => {
          if (!isMissingFileError(error)) throw error;
          return null;
        });
        if (!metadata?.isFile() || metadata.mtimeMs > cutoff) return false;
        if (sha256 !== null && (await this.uploadedApks.countBySha256(sha256)))
          return false;
        return this.removeFile(path);
      };
      const deleted =
        sha256 === null
          ? await deleteIfOrphaned()
          : await this.withHash(sha256, deleteIfOrphaned);
      if (deleted) removed += 1;
    }
    return removed;
  }

  private async removeFile(path: string) {
    try {
      await unlink(path);
      return true;
    } catch (error) {
      if (!isMissingFileError(error)) {
        this.logger.warn(
          `Could not remove an unreferenced APK file: ${String(error)}`,
        );
      }
      return false;
    }
  }

  private async apkDirectory() {
    const uploadsDir = this.config.getOrThrow<string>('app.uploadsDir');
    const apkDir = join(uploadsDir, 'apks');
    await mkdir(apkDir, { recursive: true });
    return apkDir;
  }
}
