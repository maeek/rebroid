import { KeyedSerialQueue } from '../../../common/keyed-serial-queue';
import { AndroidAppsConfigurationService } from './android-apps-configuration.service';

it.each(['removing', 'removed'])(
  'rejects profile commands before touching storage for a %s app',
  async (status) => {
    const service = Object.create(
      AndroidAppsConfigurationService.prototype,
    ) as AndroidAppsConfigurationService;
    const runtimePreparation = {
      switchProfile: jest.fn(),
      deleteSavedPersistentProfile: jest.fn(),
    };
    Object.assign(service, {
      reconciler: {
        reconcileById: async () => ({
          id: 'app',
          status,
          removeDataOnRemoval: false,
        }),
      },
      transitions: { assertNoRecreation: jest.fn() },
      backgroundJobs: { hasWork: () => false },
      runtimePreparation,
      writer: { saveRuntimeReplacement: jest.fn() },
      queries: { decorate: jest.fn() },
    });
    await expect(
      service.deleteSavedProfile('app', 'Work'),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.switchProfile('app', { profileName: 'Work' }),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      runtimePreparation.deleteSavedPersistentProfile,
    ).not.toHaveBeenCalled();
    expect(runtimePreparation.switchProfile).not.toHaveBeenCalled();
  },
);

it('checks Play support for the same registry-qualified image used during creation', async () => {
  const service = Object.create(
    AndroidAppsConfigurationService.prototype,
  ) as AndroidAppsConfigurationService;
  const includesGooglePlay = jest.fn().mockResolvedValue(true);
  Object.assign(service, {
    settings: {
      getSettings: async () => ({
        defaultContainerImage: 'redroid/android:14',
        dockerImageRegistry: 'registry.example.com',
      }),
    },
    runtimeImages: { includesGooglePlay },
  });
  await expect(service.defaultImagePlayServices()).resolves.toEqual({
    image: 'redroid/android:14',
    includesGooglePlay: true,
  });
  expect(includesGooglePlay).toHaveBeenCalledWith(
    'registry.example.com/redroid/android:14',
  );
});

describe('APK owner authorization', () => {
  const service = Object.create(
    AndroidAppsConfigurationService.prototype,
  ) as AndroidAppsConfigurationService;
  it('rejects foreign uploads before modifying an application', async () => {
    const applyUploadedApk = jest.fn();
    Object.assign(service, {
      reconciler: {
        reconcileById: jest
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
    const applyUploadedApk = jest.fn();
    Object.assign(service, {
      reconciler: { reconcileById: jest.fn().mockResolvedValue(app) },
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

describe('resolved application image authorization', () => {
  const service = Object.create(
    AndroidAppsConfigurationService.prototype,
  ) as AndroidAppsConfigurationService;
  const resolveKind = jest.fn();
  const cloneForOwner = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(service, {
      features: { assertEnabled: jest.fn() },
      ownerConfiguration: new KeyedSerialQueue<string | null>(),
      applications: { findOwnerAppNames: jest.fn().mockResolvedValue([]) },
      settings: {
        getSettings: jest.fn().mockResolvedValue({
          defaultContainerImage: 'redroid/redroid:latest',
          dockerImageRegistry: 'registry.example.com',
        }),
      },
      redroidConfig: { privileged: true },
      reconciler: {
        reconcileById: jest.fn().mockResolvedValue({
          containerImage: 'redroid/redroid:latest',
          uploadedApkId: 'source-apk',
        }),
      },
      apks: { cloneForOwner },
      runtimeImages: { resolveKind },
    });
  });

  it.each([
    [undefined, 'redroid'],
    ['redroid/redroid:latest', 'redroid'],
    ['docker.io/redroid/redroid:latest', 'none'],
    ['registry.example.com/redroid/redroid:latest', 'all'],
    ['redroid/redroid-payload:latest', 'redroid'],
  ] as const)(
    'rejects create image %s for %s access',
    async (containerImage, access) => {
      await expect(
        service.create({ name: 'Test app', containerImage }, undefined, access),
      ).rejects.toMatchObject({ status: 403 });
      expect(resolveKind).not.toHaveBeenCalled();
    },
  );

  it('allows a registry-qualified official Redroid image', async () => {
    resolveKind.mockRejectedValueOnce(new Error('Inspection reached'));
    await expect(
      service.create(
        {
          name: 'Test app',
          containerImage: 'docker.io/redroid/redroid:latest',
        },
        undefined,
        'redroid',
      ),
    ).rejects.toThrow('Inspection reached');
    expect(resolveKind).toHaveBeenCalledWith(
      'docker.io/redroid/redroid:latest',
    );
  });

  it('rejects a clone before copying the source APK', async () => {
    await expect(
      service.clone('source', {}, undefined, 'redroid'),
    ).rejects.toMatchObject({ status: 403 });
    expect(cloneForOwner).not.toHaveBeenCalled();
    expect(resolveKind).not.toHaveBeenCalled();
  });
});

describe('owner-scoped application names', () => {
  it('serializes same-owner creates and rejects a conflicting rename before runtime preparation', async () => {
    const service = Object.create(
      AndroidAppsConfigurationService.prototype,
    ) as AndroidAppsConfigurationService;
    const apps: Array<{ id: string; name: string; ownerUserId: string }> = [
      { id: 'original', name: 'Other app', ownerUserId: 'owner' },
    ];
    const reconcileOne = jest.fn();
    Object.assign(service, {
      ownerConfiguration: new KeyedSerialQueue<string | null>(),
      applications: {
        findOwnerAppNames: async (owner: string) =>
          apps.filter((app) => app.ownerUserId === owner),
      },
      settings: {
        getSettings: async () => ({
          defaultContainerImage: 'redroid/redroid:latest',
        }),
      },
      redroidConfig: { privileged: true },
      queries: {
        getStored: async (id: string) => apps.find((app) => app.id === id),
      },
      reconciler: { reconcileOne },
      provision: async (input: { name: string; ownerUserId: string }) => {
        const app = { ...input, id: String(apps.length) };
        apps.push(app);
        return app;
      },
    });

    const result = await Promise.allSettled([
      service.create({
        name: ' Test app ',
        ownerUserId: 'owner',
        networkPolicyEnabled: false,
      }),
      service.create({
        name: 'TEST APP',
        ownerUserId: 'owner',
        networkPolicyEnabled: false,
      }),
      service.create({
        name: 'Test app',
        ownerUserId: 'another-owner',
        networkPolicyEnabled: false,
      }),
    ]);
    expect(result).toMatchObject([
      { status: 'fulfilled', value: { name: 'Test app' } },
      {
        status: 'rejected',
        reason: { response: { code: 'application_name_taken' } },
      },
      { status: 'fulfilled', value: { name: 'Test app' } },
    ]);
    await expect(
      service.update('original', { name: ' test app ' }),
    ).rejects.toMatchObject({
      response: { code: 'application_name_taken', fields: ['name'] },
    });
    expect(reconcileOne).not.toHaveBeenCalled();
  });
});
