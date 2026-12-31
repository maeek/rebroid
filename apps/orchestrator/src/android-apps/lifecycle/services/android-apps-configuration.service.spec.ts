import { describe, it, expect, vi } from 'vitest';
import { AndroidAppsConfigurationService } from './android-apps-configuration.service';
import { OwnerAppNamesService } from './owner-app-names.service';

it.each(['removing', 'removed'])(
  'rejects profile commands before touching storage for a %s app',
  async (status) => {
    const service = Object.create(
      AndroidAppsConfigurationService.prototype,
    ) as AndroidAppsConfigurationService;
    const runtimePreparation = {
      deleteSavedPersistentProfile: vi.fn(),
    };
    Object.assign(service, {
      reconciler: {
        reconcileById: async () => ({
          id: 'app',
          status,
          removeDataOnRemoval: false,
        }),
      },
      transitions: { assertNoRecreation: vi.fn() },
      backgroundJobs: { hasWork: () => false },
      runtimePreparation,
      queries: { decorate: vi.fn() },
    });
    await expect(
      service.deleteSavedProfile('app', 'Work'),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      runtimePreparation.deleteSavedPersistentProfile,
    ).not.toHaveBeenCalled();
  },
);

describe('APK owner authorization', () => {
  const service = Object.create(
    AndroidAppsConfigurationService.prototype,
  ) as AndroidAppsConfigurationService;
  it('rejects foreign uploads before modifying an application', async () => {
    const applyUploadedApk = vi.fn();
    Object.assign(service, {
      reconciler: {
        reconcileById: vi
          .fn()
          .mockResolvedValue({ ownerUserId: 'owner', status: 'stopped' }),
      },
      apks: {
        withReference: (
          _id: string,
          use: (apk: { ownerUserId: string }) => unknown,
        ) => use({ ownerUserId: 'other' }),
      },
      applicationFactory: { applyUploadedApk },
    });
    await expect(
      service.updateApk('app', { uploadedApkId: 'upload' }),
    ).rejects.toThrow('owner');
    expect(applyUploadedApk).not.toHaveBeenCalled();
  });

  it('lets an application use an APK published to the shared library', async () => {
    const shared = { id: 'shared', ownerUserId: null, isShared: true };
    const app = { id: 'app', ownerUserId: 'owner', status: 'stopped' };
    const applyUploadedApk = vi.fn();
    Object.assign(service, {
      reconciler: { reconcileById: vi.fn().mockResolvedValue(app) },
      apks: {
        withReference: (_id: string, use: (apk: typeof shared) => unknown) =>
          use(shared),
      },
      applicationFactory: { applyUploadedApk },
      backgroundJobs: { hasWork: () => false },
      transitions: {
        updateConfiguration: (
          _id: string,
          write: (stored: typeof app) => void,
        ) => {
          write(app);
          return app;
        },
      },
      queries: { decorate: (stored: typeof app) => stored },
    });

    await expect(
      service.updateApk('app', { uploadedApkId: shared.id }),
    ).resolves.toBe(app);
    expect(applyUploadedApk).toHaveBeenCalledWith(app, shared);
  });
});

describe('changing the runtime image', () => {
  const stored = {
    id: 'app',
    name: 'Device',
    ownerUserId: 'owner',
    containerImage: 'redroid/redroid:14.0.0-latest',
    runtimeKind: 'redroid',
    containerArgs: 'androidboot.redroid_width=1080',
    containerId: 'container',
    status: 'stopped',
    memoryLimitMb: null,
    cpuLimitCpus: null,
  };
  const setup = () => {
    const service = Object.create(
      AndroidAppsConfigurationService.prototype,
    ) as AndroidAppsConfigurationService;
    const resolveKind = vi.fn().mockResolvedValue('redroid');
    const patches: Array<Record<string, unknown>> = [];
    Object.assign(service, {
      names: new OwnerAppNamesService({} as never),
      settings: {
        getSettings: vi
          .fn()
          .mockResolvedValue({ dockerImageRegistry: 'docker.io' }),
      },
      redroidConfig: { privileged: true },
      runtimeImages: { resolveKind },
      queries: {
        getStored: vi.fn().mockResolvedValue(stored),
        decorate: (app: unknown) => app,
      },
      runtimePreparation: { shouldRecreateContainerOnUpdate: () => false },
      transitions: {
        updateConfiguration: (
          _id: string,
          prepare: (app: typeof stored) => Record<string, unknown>,
        ) => {
          const patch = prepare({ ...stored });
          patches.push(patch);
          return { ...stored, ...patch };
        },
      },
    });
    return { service, resolveKind, patches };
  };

  it('stores the new image and recreates the container on the next start', async () => {
    const { service, resolveKind, patches } = setup();
    await service.update(
      'app',
      { containerImage: 'redroid/redroid:16.0.0-latest' },
      'redroid',
    );
    expect(resolveKind).toHaveBeenCalledWith(
      'docker.io/redroid/redroid:16.0.0-latest',
    );
    expect(patches[0]).toMatchObject({
      containerImage: 'docker.io/redroid/redroid:16.0.0-latest',
      runtimeKind: 'redroid',
      recreateContainerOnNextStart: true,
    });
    expect(patches[0]?.containerArgs).toContain(
      'androidboot.redroid_width=1080',
    );
  });

  it('rejects an image the caller may not use before inspecting it', async () => {
    const { service, resolveKind, patches } = setup();
    await expect(
      service.update(
        'app',
        { containerImage: 'example/custom-android:1' },
        'redroid',
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(resolveKind).not.toHaveBeenCalled();
    expect(patches).toHaveLength(0);
  });

  it('limits non-admins to display settings in container arguments on a privileged device', async () => {
    const { service, patches } = setup();
    await expect(
      service.update(
        'app',
        { containerArgs: 'service.adb.listen_addrs=tcp:6000' },
        'redroid',
      ),
    ).rejects.toMatchObject({
      status: 403,
      response: { code: 'application_container_args_forbidden' },
    });
    expect(patches).toHaveLength(0);

    await service.update(
      'app',
      { containerArgs: 'androidboot.redroid_width=1440' },
      'redroid',
    );
    await service.update(
      'app',
      { containerArgs: 'service.adb.listen_addrs=tcp:6000' },
      'admin',
    );
    expect(patches).toHaveLength(2);
  });

  it('leaves the image and container alone when the image is unchanged', async () => {
    const { service, resolveKind, patches } = setup();
    await service.update(
      'app',
      { containerImage: 'docker.io/redroid/redroid:14.0.0-latest' },
      'none',
    );
    expect(resolveKind).not.toHaveBeenCalled();
    expect(patches[0]).toMatchObject({
      containerImage: undefined,
      recreateContainerOnNextStart: undefined,
    });
  });
});
