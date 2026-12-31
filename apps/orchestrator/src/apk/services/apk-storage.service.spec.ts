import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { ApkStorageService } from './apk-storage.service';

describe('ApkStorageService', () => {
  let directory: string;
  let storage: ApkStorageService;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-apk-storage-'));
    storage = new ApkStorageService(
      {
        countBy: vi.fn().mockResolvedValue(0),
        find: vi.fn().mockResolvedValue([]),
      } as never,
      {
        getOrThrow: () => directory,
      } as unknown as ConfigService,
    );
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('streams an APK into content-addressed storage', async () => {
    const content = Buffer.from('apk-content');
    const persisted = await storage.withPersistedApk(
      Readable.from([content.subarray(0, 3), content.subarray(3)]),
      1024,
      async (stored) => stored,
    );

    expect(persisted.sha256).toBe(
      createHash('sha256').update(content).digest('hex'),
    );
    await expect(readFile(persisted.filePath)).resolves.toEqual(content);
  });

  it('removes temporary files when a stream exceeds its limit', async () => {
    const publish = vi
      .fn<(...args: []) => Promise<void>>()
      .mockResolvedValue(undefined);
    await expect(
      storage.withPersistedApk(Readable.from([Buffer.alloc(16)]), 8, publish),
    ).rejects.toThrow('configured size limit');

    expect(publish).not.toHaveBeenCalled();
    await expect(readdir(join(directory, 'apks'))).resolves.toEqual([]);
  });

  it('lists each stored APK blob once for backups', async () => {
    const listStoredBlobs = vi.fn().mockResolvedValue([
      { sha256: 'a'.repeat(64), sizeBytes: 10 },
      { sha256: 'a'.repeat(64), sizeBytes: 10 },
      { sha256: 'b'.repeat(64), sizeBytes: 20 },
    ]);
    storage = new ApkStorageService(
      { listStoredBlobs } as never,
      { getOrThrow: () => directory } as unknown as ConfigService,
    );

    await expect(storage.listStoredApks()).resolves.toEqual([
      {
        sha256: 'a'.repeat(64),
        sizeBytes: 10,
        filePath: join(directory, 'apks', `${'a'.repeat(64)}.apk`),
      },
      {
        sha256: 'b'.repeat(64),
        sizeBytes: 20,
        filePath: join(directory, 'apks', `${'b'.repeat(64)}.apk`),
      },
    ]);
  });
});
