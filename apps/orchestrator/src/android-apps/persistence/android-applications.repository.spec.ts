import { DataSource, type Repository } from 'typeorm';
import { InitializeSqliteSchema1800000009000 } from '../../database/migrations/1800000009000-initialize-sqlite-schema';
import { AndroidApplication } from '../android-application.entity';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../contracts/android-application-status';
import { AndroidAppsQueryService } from '../common/services/android-apps-query.service';
import { AndroidAppsStateWriter } from '../common/services/android-apps-state-writer.service';
import { viewerActivityRuntimeKey } from './android-runtime-identity';
import { AndroidAppsStatusService } from '../common/services/android-apps-status.service';
import { AndroidApplicationsRepository } from './android-applications.repository';

const createRepository = (overrides: Partial<Repository<AndroidApplication>>) =>
  new AndroidApplicationsRepository(
    overrides as Repository<AndroidApplication>,
  );

describe('AndroidApplicationsRepository capability ports', () => {
  it('returns only existing application ids', async () => {
    const find = jest.fn().mockResolvedValue([{ id: 'app-2' }]);
    const repository = createRepository({ find });

    await expect(
      repository.findExistingIds(['app-1', 'app-2']),
    ).resolves.toEqual(new Set(['app-2']));
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ select: { id: true } }),
    );
  });

  it('maps restricted runtime rows to the minimal network-policy target', async () => {
    const find = jest.fn().mockResolvedValue([
      {
        id: 'app-1',
        containerId: 'container-1',
        networkName: 'network-1',
        networkPolicyEnabled: true,
        networkPolicyAllowCidrs: '["10.0.0.0/8"]',
        networkPolicyRevision: 2,
        name: 'must not leak',
      },
    ]);
    const repository = createRepository({ find });

    await expect(
      repository.findRestrictedRuntimePolicyTargets(),
    ).resolves.toEqual([
      {
        id: 'app-1',
        containerId: 'container-1',
        networkName: 'network-1',
        networkPolicyEnabled: true,
        networkPolicyAllowCidrs: '["10.0.0.0/8"]',
        networkPolicyRevision: 2,
      },
    ]);
  });

  it('exposes APK reference counts and ids without leaking entities', async () => {
    const countBy = jest.fn().mockResolvedValue(2);
    const find = jest
      .fn()
      .mockResolvedValue([{ uploadedApkId: 'apk-1' }, { uploadedApkId: null }]);
    const repository = createRepository({ countBy, find });

    await expect(repository.countUsingUploadedApk('apk-1')).resolves.toBe(2);
    await expect(
      repository.findReferencedUploadedApkIds(['apk-1', 'apk-2']),
    ).resolves.toEqual(new Set(['apk-1']));
  });
});

describe('Android application runtime observations', () => {
  let database: DataSource;
  let apps: Repository<AndroidApplication>;
  let repository: AndroidApplicationsRepository;

  beforeEach(async () => {
    database = await new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [AndroidApplication],
      migrations: [InitializeSqliteSchema1800000009000],
      migrationsRun: true,
    }).initialize();
    apps = database.getRepository(AndroidApplication);
    repository = new AndroidApplicationsRepository(apps);
  });

  afterEach(async () => {
    if (database?.isInitialized) await database.destroy();
  });

  const makeApp = () =>
    apps.save(
      apps.create({
        name: 'Fixture',
        containerImage: 'fixture',
        containerName: 'runtime-fixture',
        containerId: 'container-1',
        networkName: 'runtime-fixture',
        volumeName: 'runtime-fixture',
        networkPolicyAllowCidrs: '[]',
        status: AndroidApplicationStatus.Running,
        lastStartedAt: new Date('2026-01-01T00:00:00Z'),
      }),
    );

  it('projects gallery rows and ranks running navigation after ownership and dismissal filters', async () => {
    const rows = await apps.save(
      ['App 10', 'App 2', 'App 1', 'App 0', 'Recent only', 'app 02'].map(
        (name, index) =>
          apps.create({
            name,
            ownerUserId: index === 3 ? 'another-owner' : 'owner',
            status:
              index === 4
                ? AndroidApplicationStatus.Stopped
                : AndroidApplicationStatus.Running,
            containerName: `private-runtime-${index}`,
            containerImage: 'fixture',
            networkName: `private-network-${index}`,
            volumeName: `private-volume-${index}`,
            uploadedApkId:
              index === 0
                ? 'owned-upload'
                : index === 3
                  ? 'other-upload'
                  : null,
            apkOriginalName: 'scanner.apk',
            apkFilePath: '/private/test.apk',
            networkPolicyAllowCidrs: '[]',
            savedProfilesJson: '[]',
          }),
      ),
    );
    const status = new AndroidAppsStatusService();
    const displayLabels = jest.fn(
      async (ids: string[]) =>
        new Map(
          ids
            .filter((id) => id === 'owned-upload')
            .map((id) => [id, 'Warehouse scanner'] as const),
        ),
    );
    const queries = new AndroidAppsQueryService(repository, status, {
      displayLabels,
    });
    const gallery = await queries.listGallery({ ownerUserId: 'owner' });
    expect(gallery).toHaveLength(5);
    expect(displayLabels).toHaveBeenCalledWith(['owned-upload']);
    expect(gallery.find((row) => row.id === rows[0].id)?.apkLabel).toBe(
      'Warehouse scanner',
    );
    expect(gallery.find((row) => row.id === rows[1].id)?.apkLabel).toBe(
      'scanner.apk',
    );
    expect(gallery.map(({ name }) => name)).not.toContain('App 0');
    for (const galleryRow of gallery) {
      expect(galleryRow.updatedAt).toBeInstanceOf(Date);
      expect(galleryRow.containerName).toBeUndefined();
      expect(galleryRow.apkFilePath).toBeUndefined();
      expect(galleryRow.networkName).toBeUndefined();
    }
    const navigation = await queries.listNavigation({
      ownerUserId: 'owner',
      applicationIds: [rows[4].id, rows[2].id],
      excludeIds: [rows[2].id],
      includeRunning: true,
      runningLimit: 1,
      locale: 'en',
    });
    // Numeric, case-insensitive ties are resolved by ID, as in the web sidebar.
    const firstRunning = [rows[1].id, rows[5].id].sort((left, right) =>
      left.localeCompare(right),
    )[0];
    expect(navigation.map(({ id }) => id)).toEqual([firstRunning, rows[4].id]);
    expect(navigation[0].containerImage).toBeUndefined();
    expect(navigation[0].statusMessage).toBeUndefined();
  });

  it('records viewer activity only for the owner and the current runtime version', async () => {
    const app = await makeApp();
    await apps.update(app.id, { ownerUserId: 'owner' });
    const expected = { ...app, ownerUserId: 'owner' };
    const writer = new AndroidAppsStateWriter(
      repository,
      new AndroidAppsStatusService(),
      {} as never,
    );
    const key = viewerActivityRuntimeKey(expected);
    await expect(
      writer.recordOwnedViewerActivity(app.id, 'another-owner', key),
    ).rejects.toMatchObject({ status: 403 });
    await expect(apps.findOneByOrFail({ id: app.id })).resolves.toMatchObject({
      lastScrcpyActivityAt: null,
    });
    const first = await writer.recordOwnedViewerActivity(app.id, 'owner', key);
    await expect(apps.findOneByOrFail({ id: app.id })).resolves.toMatchObject({
      lastScrcpyActivityAt: first,
    });

    const next = {
      lastStartedAt: new Date(first.getTime() + 1),
      lastScrcpyActivityAt: null,
    };
    await apps.update(app.id, next);
    await expect(
      writer.recordOwnedViewerActivity(app.id, 'owner', key),
    ).rejects.toMatchObject({ status: 409 });
    await expect(apps.findOneByOrFail({ id: app.id })).resolves.toMatchObject(
      next,
    );
  });

  it('leaves a replacement runtime untouched when the viewer read races with the write', async () => {
    const app = await makeApp();
    const expected = { ...app, ownerUserId: 'owner' };
    await apps.update(app.id, { ownerUserId: 'owner' });
    const updateViewerActivity =
      repository.updateViewerActivity.bind(repository);
    jest
      .spyOn(repository, 'updateViewerActivity')
      .mockImplementationOnce(async (...args) => {
        await apps.update(app.id, { containerId: 'new-runtime' });
        return updateViewerActivity(...args);
      });
    const writer = new AndroidAppsStateWriter(
      repository,
      new AndroidAppsStatusService(),
      {} as never,
    );
    await expect(
      writer.recordOwnedViewerActivity(
        app.id,
        'owner',
        viewerActivityRuntimeKey(expected),
      ),
    ).rejects.toMatchObject({ status: 409 });
    await expect(apps.findOneByOrFail({ id: app.id })).resolves.toMatchObject({
      containerId: 'new-runtime',
      lastScrcpyActivityAt: null,
    });
  });

  it('hydrates only the owner’s running and recent candidates with summary fields', async () => {
    const [running, recent, otherOwner, stopped] = await apps.save(
      Array.from({ length: 100 }, (_, index) =>
        apps.create({
          name: `Fixture ${index}`,
          containerImage: 'fixture',
          containerName: `runtime-fixture-${index}`,
          networkName: `network-fixture-${index}`,
          volumeName: `volume-fixture-${index}`,
          ownerUserId: index === 2 ? 'other-owner' : 'owner',
          savedProfilesJson: '[{"name":"example"}]',
          status:
            index === 0 || index === 2
              ? AndroidApplicationStatus.Running
              : AndroidApplicationStatus.Stopped,
          lifecycleStage:
            index === 0 || index === 2
              ? AndroidApplicationLifecycleStage.Ready
              : AndroidApplicationLifecycleStage.Stopped,
        }),
      ),
    );
    const query = new AndroidAppsQueryService(
      repository,
      new AndroidAppsStatusService(),
      { displayLabels: async () => new Map<string, string>() },
    );
    const result = await query.listSummaries({
      ownerUserId: 'owner',
      applicationIds: [recent.id, otherOwner.id],
      includeRunning: 'true',
    });

    expect(result).toHaveLength(2);
    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: running.id,
          statusDetail: expect.objectContaining({ title: 'Ready' }),
        }),
        expect.objectContaining({
          id: recent.id,
          statusDetail: expect.objectContaining({ title: 'Stopped' }),
        }),
      ]),
    );
    expect(result.every((app) => app.savedProfilesJson === undefined)).toBe(
      true,
    );
    expect(
      (await query.listSummaries({ applicationIds: [stopped.id] })).map(
        (app) => app.id,
      ),
    ).toEqual([stopped.id]);
    expect(await query.listSummaries({})).toHaveLength(100);
  });

  it('includes restricted containers even when the app is marked Error', async () => {
    const app = await makeApp();
    await apps.update(app.id, { networkPolicyEnabled: false });
    expect(await repository.findRestrictedRuntimePolicyTargets()).toEqual([]);

    await apps.update(app.id, {
      status: AndroidApplicationStatus.Error,
      networkPolicyEnabled: true,
    });
    expect(await repository.findRestrictedRuntimePolicyTargets()).toEqual([
      {
        id: app.id,
        containerId: 'container-1',
        networkName: app.networkName,
        networkPolicyEnabled: true,
        networkPolicyAllowCidrs: '[]',
        networkPolicyAllowInternet: false,
        networkPolicyRevision: 0,
      },
    ]);

    await apps.update(app.id, { containerId: null });
    expect(await repository.findRestrictedRuntimePolicyTargets()).toEqual([]);
  });

  it('increments the revision with policy settings and preserves it on unrelated saves', async () => {
    const stale = await makeApp();
    await repository.updateNetworkPolicyState(stale.id, {
      networkPolicyStatus: 'applied',
      networkPolicyMessage: 'Rules applied',
      networkPolicyAppliedAt: new Date('2026-01-01T00:00:03Z'),
    });
    await repository.updateNetworkPolicyConfiguration(stale.id, {
      networkPolicyEnabled: false,
      networkPolicyAllowCidrs: '["192.0.2.0/24"]',
    });
    await repository.updateRuntimePreparation(stale.id, {
      savedProfilesJson: '[]',
    });
    await expect(apps.findOneByOrFail({ id: stale.id })).resolves.toMatchObject(
      {
        name: stale.name,
        networkPolicyEnabled: false,
        networkPolicyAllowCidrs: '["192.0.2.0/24"]',
        networkPolicyRevision: 1,
        networkPolicyStatus: null,
        networkPolicyMessage: null,
        networkPolicyAppliedAt: null,
      },
    );
  });

  it('updates activity without overwriting newer fields or reversing the timestamp', async () => {
    const app = await makeApp();
    const observedAt = new Date('2026-01-01T00:00:03Z');
    await apps.update(app.id, { networkPolicyEnabled: true });

    await expect(
      repository.updateViewerActivity(app, observedAt),
    ).resolves.toMatchObject({ affected: 1 });
    await expect(
      repository.updateViewerActivity(app, new Date(observedAt.getTime() - 1)),
    ).resolves.toMatchObject({ affected: 0 });
    await expect(apps.findOneByOrFail({ id: app.id })).resolves.toMatchObject({
      networkPolicyEnabled: true,
      lastScrcpyActivityAt: observedAt,
    });

    await apps.update(app.id, { status: AndroidApplicationStatus.Stopped });
    await expect(
      repository.updateViewerActivity(app, new Date(observedAt.getTime() + 1)),
    ).resolves.toMatchObject({ affected: 0 });
  });

  it('rejects a stale stop observation after the same container starts again', async () => {
    const app = await makeApp();
    const lastStartedAt = new Date('2026-01-01T00:01:00Z');
    await apps.update(app.id, { lastStartedAt });

    await expect(
      repository.updateReconciledRuntime(app, {
        ...app,
        status: AndroidApplicationStatus.Stopped,
        lifecycleStage: AndroidApplicationLifecycleStage.Stopped,
      }),
    ).resolves.toMatchObject({ affected: 0 });
    await expect(apps.findOneByOrFail({ id: app.id })).resolves.toMatchObject({
      status: AndroidApplicationStatus.Running,
      lastStartedAt,
    });
  });

  it('discards a viewer policy result for replaced policy settings or runtime', async () => {
    const app = await makeApp();
    const patch = {
      networkPolicyStatus: 'applied' as const,
      networkPolicyMessage: 'Applied',
      networkPolicyAppliedAt: new Date('2026-01-01T00:00:03Z'),
    };
    await expect(
      repository.updateViewerNetworkPolicyState(app, patch),
    ).resolves.toMatchObject({ affected: 1 });
    await apps.update(app.id, { networkPolicyAllowCidrs: '["192.0.2.0/24"]' });
    await expect(
      repository.updateViewerNetworkPolicyState(app, patch),
    ).resolves.toMatchObject({ affected: 0 });

    await apps.update(app.id, {
      networkPolicyAllowCidrs: '[]',
      containerId: 'container-2',
    });
    await expect(
      repository.updateViewerNetworkPolicyState(app, patch),
    ).resolves.toMatchObject({ affected: 0 });
    await expect(apps.findOneByOrFail({ id: app.id })).resolves.toMatchObject({
      containerId: 'container-2',
    });
  });
});
