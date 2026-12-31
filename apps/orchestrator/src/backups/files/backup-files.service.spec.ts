import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { BackupArchiveWriter } from '../archive/backup-archive-writer';
import { BackupContentWriter } from '../archive/backup-content-writer';
import { DEFAULT_BACKUP_OPTIONS } from '../archive/backup-options';
import {
  manifestJson,
  releasedManifest,
} from '../archive/testing/released-formats';
import { BackupFilesService } from './backup-files.service';

let directory: string;
let files: BackupFilesService;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'rebroid-backup-files-'));
  files = new BackupFilesService({
    getOrThrow: () => join(directory, 'backups'),
  } as never);
  await files.prepareDirectory();
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

async function writeBackup(path: string) {
  const writer = await BackupArchiveWriter.create(path);
  await writer.addEntry('secrets.sealed', Buffer.from('sealed'), {
    compression: 'store',
  });
  await writer.addEntry('volumes/0.tar.zst', Buffer.from('volume'), {
    compression: 'store',
  });
  const manifest = releasedManifest({
    rebroidVersion: 'v0.8.0',
    createdAt: '2026-12-13T10:00:00.000Z',
    web: { schemaVersion: 7 },
    orchestrator: { migrations: ['InitializeSqliteSchema1800000009000'] },
    options: { ...DEFAULT_BACKUP_OPTIONS, includeDeviceData: true },
    secrets: {
      entry: 'secrets.sealed',
      protection: 'passphrase',
      contents: ['mfaKey'],
      kdf: { name: 'scrypt', N: 1024, r: 8, p: 1, salt: 'c2FsdA==' },
      cipher: 'aes-256-gcm',
    },
    entries: [...writer.entries],
    apks: [],
    volumes: [
      {
        entry: 'volumes/0.tar.zst',
        applicationId: 'app-1',
        applicationName: 'Phone',
        profiles: ['default'],
        sizeBytes: 6,
      },
    ],
    skippedDevices: [
      {
        applicationId: 'app-2',
        name: 'Tablet',
        reason: 'running',
        message: 'The device was running.',
      },
    ],
  });
  await writer.addEntry('manifest.json', manifestJson(manifest), {
    compression: 'deflate',
  });
  await writer.finish();
}

async function writeEncryptedBackup(path: string) {
  const writer = await BackupContentWriter.create(
    path,
    'correct horse battery',
    { N: 1024, r: 8, p: 1 },
  );
  const { sizeBytes } = await writer.addEntry(
    'build-files/a.context',
    Buffer.from('build file'),
    { compression: 'store' },
  );
  await writer.finish({
    rebroidVersion: 'v1.1.0',
    createdAt: '2026-12-30T10:00:00.000Z',
    web: { schemaVersion: 7 },
    orchestrator: { migrations: [] },
    includeUploads: true,
    secretsContents: ['mfaKey'],
    apks: [],
    buildFiles: [
      { name: 'a.context', entry: 'build-files/a.context', sizeBytes },
    ],
    definitions: { files: [], gaps: [{ host: 'Lab', reason: 'away' }] },
  });
}

/** A backup of a later release, of which this one knows only the first fields. */
async function writeNewerBackup(path: string) {
  const writer = await BackupArchiveWriter.create(path);
  await writer.addEntry(
    'manifest.json',
    manifestJson({
      format: 'rebroid-backup',
      formatVersion: 99,
      rebroidVersion: 'v9.0.0',
      createdAt: '2030-01-01T00:00:00.000Z',
      somethingNew: true,
    }),
    { compression: 'deflate' },
  );
  await writer.finish();
}

describe('BackupFilesService', () => {
  it('keeps the backups directory private', async () => {
    expect((await stat(join(directory, 'backups'))).mode & 0o777).toBe(0o700);
  });

  it('lists finished backups with a manifest summary, newest first', async () => {
    await writeBackup(
      join(directory, 'backups', 'rebroid-backup-20261213T100000Z.zip'),
    );
    await writeFile(
      join(directory, 'backups', 'rebroid-backup-20261214T100000Z.zip'),
      'not a zip',
    );
    await writeFile(
      join(directory, 'backups', 'rebroid-backup-20261215T100000Z.zip.partial'),
      'partial',
    );
    await writeFile(join(directory, 'backups', 'notes.txt'), 'other');

    const listed = await files.list();

    expect(listed.map((file) => file.fileName)).toEqual([
      'rebroid-backup-20261214T100000Z.zip',
      'rebroid-backup-20261213T100000Z.zip',
    ]);
    expect(listed[0]?.manifest).toBeNull();
    expect(listed[1]).toMatchObject({
      sizeBytes: expect.any(Number),
      modifiedAt: expect.any(String),
      manifest: {
        rebroidVersion: 'v0.8.0',
        createdAt: '2026-12-13T10:00:00.000Z',
        options: { includeDeviceData: true },
        deviceCount: 1,
        volumeCount: 1,
        apkCount: 0,
        skippedDevices: [
          expect.objectContaining({
            applicationId: 'app-2',
            reason: 'running',
          }),
        ],
      },
    });
  });

  it('deletes a backup by name and refuses names outside the pattern', async () => {
    const name = 'rebroid-backup-20261213T100000Z.zip';
    await writeBackup(join(directory, 'backups', name));
    await expect(files.remove('../outside.zip')).rejects.toThrow('not found');
    await files.remove(name);
    await expect(files.list()).resolves.toEqual([]);
    await expect(files.remove(name)).rejects.toThrow('not found');
  });

  it('stores an upload under its own name when it is a free backup name', async () => {
    const source = join(directory, 'source.zip');
    await writeBackup(source);
    const { createReadStream } = await import('node:fs');

    const stored = await files.receiveUpload(
      createReadStream(source),
      'rebroid-backup-20250101T000000Z.zip',
    );

    expect(stored.fileName).toBe('rebroid-backup-20250101T000000Z.zip');
    expect(stored.manifest?.rebroidVersion).toBe('v0.8.0');
    const again = await files.receiveUpload(
      createReadStream(source),
      'rebroid-backup-20250101T000000Z.zip',
    );
    expect(again.fileName).toMatch(/^rebroid-backup-\d{8}T\d{6}Z(-\d+)?\.zip$/);
    expect(again.fileName).not.toBe(stored.fileName);
    expect(
      (await stat(join(directory, 'backups', again.fileName))).mode & 0o777,
    ).toBe(0o600);
    await expect(
      readdir(join(directory, 'backups', '.uploads')),
    ).resolves.toEqual([]);
  });

  it('says what an encrypted backup holds without its passphrase', async () => {
    await writeEncryptedBackup(
      join(directory, 'backups', 'rebroid-backup-20261230T100000Z.zip'),
    );

    const [file] = await files.list();

    expect(file).toMatchObject({
      newerVersion: null,
      manifest: {
        rebroidVersion: 'v1.1.0',
        encrypted: true,
        passphraseProtected: true,
        apkCount: 0,
        buildFileCount: 1,
        deviceCount: 0,
        volumeCount: 0,
      },
    });
  });

  it('names the release a backup of a newer format needs, and takes it as an upload', async () => {
    const source = join(directory, 'newer.zip');
    await writeNewerBackup(source);
    const { createReadStream } = await import('node:fs');

    const stored = await files.receiveUpload(
      createReadStream(source),
      'rebroid-backup-20300101T000000Z.zip',
    );

    expect(stored).toMatchObject({ manifest: null, newerVersion: 'v9.0.0' });
    await expect(files.list()).resolves.toMatchObject([
      { manifest: null, newerVersion: 'v9.0.0' },
    ]);
  });

  it('refuses an upload that is not a backup and keeps nothing', async () => {
    await expect(
      files.receiveUpload(Readable.from([Buffer.from('nope')]), 'x.zip'),
    ).rejects.toThrow('not a Rebroid backup');
    await expect(files.list()).resolves.toEqual([]);
    await expect(
      readdir(join(directory, 'backups', '.uploads')),
    ).resolves.toEqual([]);
  });

  it('removes partial files and staged uploads left by a restart', async () => {
    const backups = join(directory, 'backups');
    await writeFile(
      join(backups, 'rebroid-backup-20261215T100000Z.zip.partial'),
      'x',
    );
    await writeFile(join(backups, '.uploads', 'leftover.zip'), 'x');
    await files.prepareDirectory();
    expect(await readdir(backups)).toEqual(['.uploads']);
    expect(await readdir(join(backups, '.uploads'))).toEqual([]);
  });

  it('reserves a free name for a new backup', async () => {
    const at = new Date('2026-12-13T10:00:00Z');
    await writeFile(
      join(directory, 'backups', 'rebroid-backup-20261213T100000Z.zip.partial'),
      'x',
    );
    expect(files.freeFileName(at)).toBe(
      'rebroid-backup-20261213T100000Z-2.zip',
    );
  });
});
