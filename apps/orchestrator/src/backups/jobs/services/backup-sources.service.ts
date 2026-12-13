import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { DataSource } from 'typeorm';
import { isMissingFileError } from '../../../common/errno';
import { workflowEncryptionKeys } from '../../../database/workflow-keyring';
import type { BackupSecretsPayload } from '../../archive/backup-secrets';

export interface BackupSourceFile {
  /** Path relative to its source directory, with `/` separators. */
  relativePath: string;
  path: string;
  sizeBytes: number;
}

/**
 * The orchestrator's own state a backup copies: an online snapshot of its
 * database, the settings file, runtime snapshots and the host's keys.
 */
@Injectable()
export class BackupSourcesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly config: ConfigService,
  ) {}

  /**
   * Writes a consistent copy of the live database with `VACUUM INTO`, which
   * reads through the open connection and so includes the WAL, and returns
   * the applied migration names in order.
   */
  async snapshotDatabase(targetPath: string) {
    await this.dataSource.query('VACUUM INTO ?', [targetPath]);
    const rows = await this.dataSource.query<Array<{ name: string }>>(
      'SELECT name FROM migrations ORDER BY id',
    );
    return { migrations: rows.map(({ name }) => name) };
  }

  /** Bytes the database files hold now, for estimates. */
  async databaseBytes() {
    const path = this.config.getOrThrow<string>('app.databasePath');
    let total = 0;
    for (const file of [path, `${path}-wal`])
      total += await lstat(file).then(
        (info) => info.size,
        () => 0,
      );
    return total;
  }

  /** The settings file, or null when the host has none. */
  async settingsFile(): Promise<BackupSourceFile | null> {
    const path = this.config.getOrThrow<string>('app.settingsPath');
    const info = await lstat(path).catch((error: unknown) => {
      if (isMissingFileError(error)) return null;
      throw error;
    });
    return info?.isFile()
      ? {
          relativePath: 'orchestrator-settings.json',
          path,
          sizeBytes: info.size,
        }
      : null;
  }

  runtimeSnapshotFiles() {
    return regularFiles(
      this.config.getOrThrow<string>('app.runtimeSnapshotsDir'),
    );
  }

  /** The workflow keyring in use (environment or keyring file) and the external ADB key files. */
  async secrets(): Promise<Omit<BackupSecretsPayload, 'mfaKey'>> {
    const keys = workflowEncryptionKeys();
    const keysDir = this.config.get<string>('app.backups.externalAdbKeysDir');
    const externalAdbKey = keysDir
      ? await Promise.all(
          (await regularFiles(keysDir, false)).map(async (file) => ({
            name: file.relativePath,
            contentBase64: (await readFile(file.path)).toString('base64'),
            mode: (await lstat(file.path)).mode & 0o7777,
          })),
        )
      : [];
    return {
      ...(keys?.length && { workflowKeyring: keys.join(',') }),
      ...(externalAdbKey.length && { externalAdbKey }),
    };
  }
}

/** Regular files below a directory; links and special files are left out. A missing directory has none. */
async function regularFiles(
  root: string,
  recursive = true,
): Promise<BackupSourceFile[]> {
  const files: BackupSourceFile[] = [];
  const visit = async (directory: string) => {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (isMissingFileError(error) && directory === root) return;
      throw error;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(directory, entry.name);
      if (entry.isDirectory() && recursive) await visit(path);
      else if (entry.isFile())
        files.push({
          relativePath: relative(root, path).split(sep).join('/'),
          path,
          sizeBytes: (await lstat(path)).size,
        });
    }
  };
  await visit(root);
  return files;
}
