import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
  type Mock,
} from 'vitest';
import { ConfigService } from '@nestjs/config';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  unlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { MultipartUploadRequest } from '../../common/http-upload';
import type { UploadedApk } from '../entities/uploaded-apk.entity';
import { ApkCatalogService } from './apk-catalog.service';
import { ApkStorageService } from './apk-storage.service';
import {
  diskLowRefusal,
  FakeHostDisk,
} from '../../host-disk/testing/fake-host-disk';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const uploadRequest = () => {
  const request = Readable.from([
    '--boundary\r\nContent-Disposition: form-data; name="apk"; filename="app.apk"\r\nContent-Type: application/octet-stream\r\n\r\napk-content\r\n--boundary--\r\n',
  ]) as MultipartUploadRequest;
  request.headers = {
    'content-type': 'multipart/form-data; boundary=boundary',
  };
  return request;
};

describe('APK catalog shared blob coordination', () => {
  let directory: string;
  let records: UploadedApk[];
  let storage: ApkStorageService;
  let service: ApkCatalogService;
  let analyze: Mock;
  let analyzeDependencies: Mock;
  let maxUploadBytes: number;
  let admission: InstanceAdmissionService;
  let disk: FakeHostDisk;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-apk-catalog-'));
    records = [];
    let nextId = 0;
    const repository = {
      create: (values: Partial<UploadedApk>) => ({
        ...values,
        id: `apk-${++nextId}`,
      }),
      save: async (record: UploadedApk) => {
        records = records.filter((current) => current.id !== record.id);
        records.push(record);
        return record;
      },
      findById: async (id: string) =>
        records.find((record) => record.id === id),
      findBySha256ForOwner: async (sha256: string, ownerUserId: string) =>
        records.find(
          (record) =>
            record.sha256 === sha256 && record.ownerUserId === ownerUserId,
        ) ?? null,
      countBySha256: async (sha256: string) =>
        records.filter((record) => record.sha256 === sha256).length,
      remove: async (record: UploadedApk) => {
        records = records.filter((current) => current.id !== record.id);
      },
      referencedFileNames: async () =>
        new Set(records.map(({ sha256 }) => `${sha256}.apk`)),
    };
    storage = new ApkStorageService(
      repository as never,
      {
        getOrThrow: () => directory,
      } as unknown as ConfigService,
    );
    analyze = vi.fn().mockResolvedValue({ packageName: 'com.example.app' });
    analyzeDependencies = vi.fn().mockResolvedValue({
      verdict: 'not_detected',
      evidence: [],
      analysisVersion: 1,
    });
    maxUploadBytes = 1024;
    admission = new InstanceAdmissionService();
    disk = new FakeHostDisk();
    service = new ApkCatalogService(
      repository as never,
      { countUsingUploadedApk: async () => 0 } as never,
      { getMaxApkUploadBytes: async () => maxUploadBytes } as never,
      storage,
      { extractMetadataFromFile: analyze } as never,
      { analyze: analyzeDependencies } as never,
      {
        assertFileAllowed: async () => undefined,
        assertAllowed: async () => undefined,
      } as never,
      admission,
      disk,
    );
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('limits orphan cleanup to old regular files in APK storage', async () => {
    const apks = join(directory, 'apks');
    await mkdir(apks);
    const target = join(directory, 'retained');
    const orphan = join(apks, 'abandoned.upload');
    await writeFile(target, 'unrelated');
    await writeFile(orphan, 'partial');
    await mkdir(join(apks, 'archive.apk'));
    await symlink(target, join(apks, 'linked.upload'));
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await Promise.all(
      [target, orphan, join(apks, 'archive.apk')].map((path) =>
        utimes(path, old, old),
      ),
    );
    await expect(storage.cleanupOrphanedFiles()).resolves.toBe(1);
    expect((await readdir(apks)).sort()).toEqual([
      'archive.apk',
      'linked.upload',
    ]);
  });

  it('refuses owner and shared uploads with the restore conflict once admission closes', async () => {
    await admission.close();
    const restoreConflict = expect.objectContaining({
      response: expect.objectContaining({ code: 'restore_in_progress' }),
    });

    await expect(service.upload(uploadRequest(), 'owner')).rejects.toEqual(
      restoreConflict,
    );
    await expect(service.uploadShared(uploadRequest())).rejects.toEqual(
      restoreConflict,
    );

    expect(analyze).not.toHaveBeenCalled();
    expect(records).toEqual([]);
  });

  it('refuses owner and shared uploads on a full disk before storing them', async () => {
    disk.full = true;

    await expect(service.upload(uploadRequest(), 'owner')).rejects.toEqual(
      diskLowRefusal,
    );
    await expect(service.uploadShared(uploadRequest())).rejects.toEqual(
      diskLowRefusal,
    );

    expect(await readdir(directory)).toEqual([]);
    expect(records).toEqual([]);
  });

  it('deduplicates concurrent owner uploads after publication and analysis', async () => {
    const entered = deferred();
    const release = deferred();
    analyze.mockImplementationOnce(async () => {
      entered.resolve();
      await release.promise;
      return { packageName: 'com.example.app' };
    });
    const first = service.upload(uploadRequest(), 'owner');
    await entered.promise;
    const queued = deferred();
    const withHash = storage.withHash.bind(storage);
    vi.spyOn(storage, 'withHash').mockImplementationOnce(
      (sha256, operation) => {
        queued.resolve();
        return withHash(sha256, operation);
      },
    );
    const second = service.upload(uploadRequest(), 'owner');
    await queued.promise;
    expect(analyze).toHaveBeenCalledTimes(1);
    release.resolve();
    const results = await Promise.all([first, second]);
    expect(results[0].id).toBe(results[1].id);
    expect(records).toHaveLength(1);
    await expect(readFile(results[0].filePath)).resolves.toEqual(
      Buffer.from('apk-content'),
    );
  });

  it('serializes owner clones without duplicating records', async () => {
    const source = await service.upload(uploadRequest(), 'source-owner');
    const results = await Promise.all([
      service.cloneForOwner(source.id, 'new-owner'),
      service.cloneForOwner(source.id, 'new-owner'),
    ]);
    expect(results[0].id).toBe(results[1].id);
    expect(records).toHaveLength(2);
  });

  it('only finds an exact owner match while the saved APK still exists', async () => {
    const stored = await service.upload(uploadRequest(), 'owner');
    await expect(service.findBySha256(stored.sha256, 'owner')).resolves.toBe(
      stored,
    );
    await expect(
      service.findBySha256(stored.sha256, 'other-owner'),
    ).resolves.toBeNull();

    await unlink(stored.filePath);
    await expect(
      service.findBySha256(stored.sha256, 'owner'),
    ).resolves.toBeNull();
    await expect(service.upload(uploadRequest(), 'owner')).resolves.toBe(
      stored,
    );
    await expect(readFile(stored.filePath)).resolves.toEqual(
      Buffer.from('apk-content'),
    );
  });

  it.each(['partial', 'bad-content'])(
    'restores damaged content when a reuse miss falls back to uploading',
    async (damaged) => {
      const stored = await service.upload(uploadRequest(), 'owner');
      await writeFile(stored.filePath, damaged);

      await expect(
        service.findBySha256(stored.sha256, 'owner'),
      ).resolves.toBeNull();
      await expect(service.upload(uploadRequest(), 'owner')).resolves.toBe(
        stored,
      );
      await expect(readFile(stored.filePath)).resolves.toEqual(
        Buffer.from('apk-content'),
      );
    },
  );

  it('uses the current upload limit for a reuse lookup', async () => {
    const stored = await service.upload(uploadRequest(), 'owner');
    maxUploadBytes = stored.sizeBytes - 1;
    await expect(
      service.findBySha256(stored.sha256, 'owner'),
    ).resolves.toBeNull();
    await expect(service.getForOwner(stored.id, 'owner')).resolves.toBe(stored);
  });

  it('allows another upload to refresh retryable analysis', async () => {
    analyzeDependencies.mockResolvedValueOnce({
      verdict: 'unknown',
      evidence: ['analysis_failed'],
      analysisVersion: 1,
    });
    const stored = await service.upload(uploadRequest(), 'owner');
    await expect(
      service.findBySha256(stored.sha256, 'owner'),
    ).resolves.toBeNull();
    await service.upload(uploadRequest(), 'owner');
    await expect(service.findBySha256(stored.sha256, 'owner')).resolves.toBe(
      stored,
    );
    expect(stored.googlePlayServicesVerdict).toBe('not_detected');
  });

  it('keeps a reused old blob through upload, deletion, and orphan cleanup', async () => {
    const source = await service.upload(uploadRequest(), 'source-owner');
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await utimes(source.filePath, old, old);
    const entered = deferred();
    const release = deferred();
    analyze.mockImplementationOnce(async () => {
      entered.resolve();
      await release.promise;
      return { packageName: 'com.example.app' };
    });
    const uploading = service.upload(uploadRequest(), 'new-owner');
    await entered.promise;
    const deleting = service.remove(source.id);
    const cleaning = storage.cleanupOrphanedFiles();
    release.resolve();
    const [created] = await Promise.all([uploading, deleting, cleaning]);
    expect(records.map((record) => record.id)).toEqual([created.id]);
    await expect(readFile(created.filePath)).resolves.toEqual(
      Buffer.from('apk-content'),
    );
  });

  it('rechecks orphan candidates after an in-flight upload commits', async () => {
    const orphan = await storage.withPersistedApk(
      Readable.from([Buffer.from('apk-content')]),
      1024,
      async (stored) => stored,
    );
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await utimes(orphan.filePath, old, old);
    const entered = deferred();
    const release = deferred();
    analyze.mockImplementationOnce(async () => {
      entered.resolve();
      await release.promise;
      return { packageName: 'com.example.app' };
    });
    const uploading = service.upload(uploadRequest(), 'owner');
    await entered.promise;
    const queued = deferred();
    const withHash = storage.withHash.bind(storage);
    vi.spyOn(storage, 'withHash').mockImplementationOnce(
      (sha256, operation) => {
        queued.resolve();
        return withHash(sha256, operation);
      },
    );
    const cleanup = storage.cleanupOrphanedFiles();
    await queued.promise;
    release.resolve();
    await expect(cleanup).resolves.toBe(0);
    await expect(uploading).resolves.toHaveProperty(
      'filePath',
      orphan.filePath,
    );
    await expect(readFile(orphan.filePath)).resolves.toEqual(
      Buffer.from('apk-content'),
    );
  });

  it('allows the next upload to republish after an analysis failure', async () => {
    const entered = deferred();
    const release = deferred();
    analyze.mockImplementationOnce(async () => {
      entered.resolve();
      await release.promise;
      throw new Error('analysis failed');
    });
    const failed = service.upload(uploadRequest(), 'owner');
    await entered.promise;
    const retried = service.upload(uploadRequest(), 'owner');
    release.resolve();
    const results = await Promise.allSettled([failed, retried]);
    expect(results[0].status).toBe('rejected');
    expect(results[1].status).toBe('fulfilled');
    expect(records).toHaveLength(1);
    await expect(readFile(records[0].filePath)).resolves.toEqual(
      Buffer.from('apk-content'),
    );
  });
});
