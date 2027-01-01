import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { FakeHostDisk } from '../../host-disk/testing/fake-host-disk';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import { ConfigService } from '@nestjs/config';
import { mkdtemp, readFile, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { DataSource } from 'typeorm';
import { ApkBlockRule } from '../entities/apk-block-rule.entity';
import { UploadedApk } from '../entities/uploaded-apk.entity';
import { ApkBlockRulesRepository } from '../persistence/apk-block-rules.repository';
import { UploadedApksRepository } from '../persistence/uploaded-apks.repository';
import { ApkBlockPolicyService } from './apk-block-policy.service';
import { ApkCatalogService } from './apk-catalog.service';
import { ApkLibraryService } from './apk-library.service';
import { ApkStorageService } from './apk-storage.service';
import { openTestDatabase } from '../../database/testing/open-test-database';

describe('APK library', () => {
  let dataSource: DataSource;
  let directory: string;
  let uploads: UploadedApksRepository;
  let storage: ApkStorageService;
  let policy: ApkBlockPolicyService;
  let library: ApkLibraryService;
  let attachedId: string | undefined;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-apk-library-'));
    dataSource = await openTestDatabase([UploadedApk, ApkBlockRule]);
    uploads = new UploadedApksRepository(dataSource.getRepository(UploadedApk));
    const rules = new ApkBlockRulesRepository(
      dataSource.getRepository(ApkBlockRule),
    );
    storage = new ApkStorageService(
      uploads,
      new ConfigService({ app: { uploadsDir: directory } }),
    );
    policy = new ApkBlockPolicyService(rules);
    attachedId = undefined;
    library = new ApkLibraryService(uploads, rules, storage, {
      countUsingUploadedApk: async (id) => (id === attachedId ? 1 : 0),
      findReferencedUploadedApkIds: async (ids) =>
        new Set(ids.filter((id) => id === attachedId)),
      listUploadedApkReferences: async () =>
        attachedId
          ? [{ id: 'app', name: 'Warehouse QA', uploadedApkId: attachedId }]
          : [],
    });
  });

  afterEach(async () => {
    await dataSource.destroy();
    await rm(directory, { recursive: true, force: true });
  });

  const save = async (
    name: string,
    owner: string,
    packageName = 'com.example.stockroom',
  ) => {
    const content = Buffer.from(name);
    const upload = await storage.withPersistedApk(
      Readable.from([content]),
      content.length,
      (stored) =>
        uploads.save(
          uploads.create({
            originalName: `${name}.apk`,
            ownerUserId: owner,
            packageName,
            ...stored,
          }),
        ),
    );
    return { upload, id: `sha256:${upload.sha256}` };
  };

  it('returns the same ordered public choices as the live policy across rule and legacy manifest changes', async () => {
    const owner = 'owner';
    const foreign = await save('foreign', 'other');
    const exact = await save('exact', owner);
    const named = await save('named', owner, 'com.blocked.app');
    const legacy = await save('legacy', owner, 'invalid');
    const unknown = await save('unknown', owner);
    unknown.upload.packageName = null;
    await uploads.save(unknown.upload);
    await save('retained', owner, 'com.allowed.app');
    const extract = vi.fn(async (path: string): Promise<string | null> =>
      path === legacy.upload.filePath ? 'com.allowed.app' : null,
    );
    const catalog = new ApkCatalogService(
      uploads,
      {} as never,
      {} as never,
      storage,
      { extractPackageNameFromFile: extract } as never,
      {} as never,
      policy,
      new InstanceAdmissionService(),
      new FakeHostDisk(),
    );
    async function compare() {
      const expected = (await catalog.list(owner)).map(
        ({
          id,
          displayName,
          originalName,
          packageName,
          sha256,
          sizeBytes,
          isShared,
          createdAt,
        }) => ({
          id,
          displayName,
          originalName,
          packageName,
          sha256,
          sizeBytes,
          isShared,
          createdAt: createdAt.toISOString(),
        }),
      );
      const choices = await catalog.listChoices(owner);
      expect(choices).toEqual(expected);
      expect(choices.map((choice) => choice.id)).not.toContain(
        foreign.upload.id,
      );
      return choices.map((choice) => choice.id);
    }
    const query = vi.spyOn(dataSource.logger, 'logQuery');
    expect(await catalog.listChoices(owner)).toHaveLength(5);
    expect(query).toHaveBeenCalledTimes(1);
    expect(await compare()).toContain(unknown.upload.id);
    expect(extract).not.toHaveBeenCalled();
    await library.mutate({
      action: 'block',
      scope: 'sha256',
      ids: [exact.id],
      reason: 'Withdrawn build',
    });
    expect(await compare()).not.toContain(exact.upload.id);
    await library.mutate({
      action: 'block',
      scope: 'package',
      ids: [named.id],
      reason: 'Withdrawn package',
    });
    const ids = await compare();
    expect(ids).toContain(legacy.upload.id);
    expect(ids).not.toContain(unknown.upload.id);
    expect(ids).not.toContain(named.upload.id);
    extract.mockResolvedValue('com.blocked.app');
    expect(await compare()).not.toContain(legacy.upload.id);
    extract.mockRejectedValue(new Error('Manifest read failed'));
    await expect(catalog.listChoices(owner)).rejects.toThrow(
      'Manifest read failed',
    );
    await expect(catalog.getForOwner(named.upload.id, owner)).rejects.toThrow(
      'blocked',
    );
    await expect(catalog.listChoices('missing')).resolves.toEqual([]);
  });

  it('finds the newest APK of a package that the account may install', async () => {
    const at = async (name: string, owner: string, day: number) => {
      const saved = await save(name, owner);
      saved.upload.createdAt = new Date(Date.UTC(2026, 0, day));
      await uploads.save(saved.upload);
      return saved;
    };
    const old = await at('old', 'owner', 1);
    const shared = await at('shared', 'other', 2);
    await uploads.save(Object.assign(shared.upload, { isShared: true }));
    const withdrawn = await at('withdrawn', 'owner', 3);
    await at('foreign', 'other', 4);
    await save('another', 'owner', 'com.example.other');
    const catalog = new ApkCatalogService(
      uploads,
      {} as never,
      {} as never,
      storage,
      {} as never,
      {} as never,
      policy,
      new InstanceAdmissionService(),
      new FakeHostDisk(),
    );
    const newest = async (owner: string) =>
      (await catalog.newestOf('com.example.stockroom', owner)).id;

    expect(await newest('owner')).toBe(withdrawn.upload.id);
    await library.mutate({
      action: 'block',
      scope: 'sha256',
      ids: [withdrawn.id],
      reason: 'Withdrawn build',
    });
    expect(await newest('owner')).toBe(shared.upload.id);
    expect(await newest('nobody')).toBe(shared.upload.id);
    await uploads.remove(shared.upload);
    expect(await newest('owner')).toBe(old.upload.id);
    await expect(newest('nobody')).rejects.toThrow(
      'no APK of com.example.stockroom',
    );
  });

  it('keeps private and unowned uploads private while sharing only published APKs', async () => {
    const catalog = new ApkCatalogService(
      uploads,
      {} as never,
      { getMaxApkUploadBytes: async () => 1024 } as never,
      storage,
      {
        extractMetadataFromFile: async () => ({
          packageName: 'com.example.stockroom',
        }),
      } as never,
      {
        analyze: async () => ({
          verdict: 'not_detected',
          evidence: [],
          analysisVersion: 1,
        }),
      } as never,
      policy,
      new InstanceAdmissionService(),
      new FakeHostDisk(),
    );
    const request = () =>
      Object.assign(
        Readable.from([
          '--fixture\r\nContent-Disposition: form-data; name="apk"; filename="stockroom.apk"\r\n\r\nAPK bytes\r\n--fixture--\r\n',
        ]),
        {
          headers: { 'content-type': 'multipart/form-data; boundary=fixture' },
        },
      );
    const owned = await catalog.upload(request(), 'administrator');
    const unowned = await catalog.upload(request());
    const shared = await catalog.uploadShared(request());
    expect(await catalog.uploadShared(request())).toMatchObject({
      id: shared.id,
    });
    expect(new Set([owned.id, unowned.id, shared.id]).size).toBe(3);
    expect(await catalog.listChoices('operator')).toMatchObject([
      { id: shared.id, isShared: true },
    ]);
    expect(await catalog.listChoices('administrator')).toHaveLength(2);
    await expect(
      catalog.getForOwner(shared.id, 'operator'),
    ).resolves.toMatchObject({ isShared: true });
    await expect(catalog.getForOwner(owned.id, 'operator')).rejects.toThrow(
      'unavailable',
    );
    await expect(catalog.getForOwner(unowned.id, 'operator')).rejects.toThrow(
      'unavailable',
    );
    await expect(
      catalog.cloneForOwner(shared.id, 'operator'),
    ).resolves.toMatchObject({ id: shared.id });

    const id = `sha256:${shared.sha256}`;
    attachedId = shared.id;
    expect(await library.list()).toMatchObject([
      { id, isShared: true, uploads: 3 },
    ]);
    expect(await library.mutate({ action: 'delete', ids: [id] })).toMatchObject(
      { changed: [], bytesFreed: 0 },
    );
    await library.mutate({
      action: 'block',
      scope: 'sha256',
      ids: [id],
      reason: 'Withdrawn',
    });
    await expect(catalog.listChoices('operator')).resolves.toEqual([]);
    await expect(catalog.getForOwner(shared.id, 'operator')).rejects.toThrow(
      'blocked',
    );
  });

  it('distinguishes exact and package blocks and retains rules after deleting shared bytes', async () => {
    const first = await save('build-1', 'owner');
    await save('build-1', 'another-owner');
    const second = await save('build-2', 'owner');
    expect(await library.list()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: first.id, uploads: 2 }),
      ]),
    );
    await library.mutate({
      action: 'block',
      scope: 'sha256',
      ids: [first.id],
      reason: 'Withdrawn build',
    });
    await expect(
      policy.assertAllowed(first.upload.sha256, first.upload.packageName),
    ).rejects.toThrow('blocked');
    await expect(
      policy.assertAllowed(second.upload.sha256, second.upload.packageName),
    ).resolves.toBeUndefined();
    await library.mutate({
      action: 'block',
      scope: 'package',
      ids: [first.id, second.id],
      reason: 'Withdrawn package',
    });
    await expect(
      policy.assertAllowed(second.upload.sha256, second.upload.packageName),
    ).rejects.toThrow('blocked');
    await expect(
      policy.assertAllowed(second.upload.sha256, null),
    ).rejects.toThrow('verify');

    attachedId = second.upload.id;
    const deleted = await library.mutate({
      action: 'delete',
      ids: [first.id, second.id],
    });
    expect(deleted).toMatchObject({
      changed: [first.id],
      skipped: [{ id: second.id }],
      bytesFreed: first.upload.sizeBytes,
    });
    await expect(readFile(first.upload.filePath)).rejects.toMatchObject({
      code: 'ENOENT',
    });
    expect(await library.list()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: first.id,
          sizeBytes: null,
          rules: expect.arrayContaining([
            expect.objectContaining({ scope: 'sha256' }),
            expect.objectContaining({ scope: 'package' }),
          ]),
        }),
      ]),
    );
    await library.mutate({
      action: 'unblock',
      scope: 'package',
      ids: [second.id],
    });
    await expect(
      policy.assertAllowed(first.upload.sha256, first.upload.packageName),
    ).rejects.toThrow('blocked');
    await expect(
      policy.assertAllowed(second.upload.sha256, second.upload.packageName),
    ).resolves.toBeUndefined();
    await library.mutate({
      action: 'unblock',
      scope: 'sha256',
      ids: [first.id],
    });
    expect((await library.list()).map((entry) => entry.id)).toEqual([
      second.id,
    ]);
  });

  it('retains the records and shared bytes when the catalog delete fails', async () => {
    const { id, upload } = await save('build-kept', 'owner');
    vi.spyOn(uploads, 'removeBySha256').mockRejectedValueOnce(
      new Error('database offline'),
    );

    await expect(
      library.mutate({ action: 'delete', ids: [id] }),
    ).resolves.toMatchObject({
      changed: [],
      skipped: [{ id }],
      bytesFreed: 0,
    });
    await expect(uploads.findBySha256(upload.sha256)).resolves.toHaveLength(1);
    await expect(readFile(upload.filePath, 'utf8')).resolves.toBe('build-kept');
  });

  it('leaves committed removals eligible for a later orphan cleanup', async () => {
    const { id, upload } = await save('build-orphaned', 'owner');
    vi.spyOn(storage, 'removeSharedFileIfUnreferenced').mockResolvedValueOnce(
      false,
    );

    await expect(
      library.mutate({ action: 'delete', ids: [id] }),
    ).resolves.toMatchObject({
      changed: [id],
      bytesFreed: 0,
    });
    await expect(uploads.findBySha256(upload.sha256)).resolves.toEqual([]);
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await utimes(upload.filePath, old, old);
    await expect(storage.cleanupOrphanedFiles()).resolves.toBe(1);
    await expect(readFile(upload.filePath)).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });
});
