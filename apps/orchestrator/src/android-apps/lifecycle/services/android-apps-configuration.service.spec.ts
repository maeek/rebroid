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
    engine: { readForPage: (read: () => Promise<unknown>) => read() },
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

  it('rejects extra container arguments from non-admins on a privileged device', async () => {
    await expect(
      service.create(
        {
          name: 'Test app',
          containerImage: 'docker.io/redroid/redroid:latest',
          containerArgs: 'persist.adb.tcp.port=6000',
        },
        undefined,
        'redroid',
      ),
    ).rejects.toMatchObject({
      status: 403,
      response: { code: 'application_container_args_forbidden' },
    });
    expect(resolveKind).not.toHaveBeenCalled();
  });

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
    const resolveKind = jest.fn().mockResolvedValue('redroid');
    const patches: Array<Record<string, unknown>> = [];
    Object.assign(service, {
      ownerConfiguration: new KeyedSerialQueue<string | null>(),
      settings: {
        getSettings: jest
          .fn()
          .mockResolvedValue({ dockerImageRegistry: 'docker.io' }),
      },
      redroidConfig: { privileged: true },
      runtimeImages: { resolveKind },
      queries: {
        getStored: jest.fn().mockResolvedValue(stored),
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

describe('creating a device with an internet route', () => {
  const setup = (enabled = ['feature.firewall', 'feature.egress-gateways']) => {
    const service = Object.create(
      AndroidAppsConfigurationService.prototype,
    ) as AndroidAppsConfigurationService;
    const provision = jest.fn(async (input: object) => input);
    Object.assign(service, {
      ownerConfiguration: new KeyedSerialQueue<string | null>(),
      applications: { findOwnerAppNames: async () => [] },
      settings: {
        getSettings: async () => ({
          defaultContainerImage: 'redroid/redroid:latest',
        }),
      },
      redroidConfig: { privileged: true },
      features: {
        assertEnabled: (key: string) => {
          if (!enabled.includes(key)) throw new Error(`${key} is disabled`);
        },
      },
      gateways: {
        describeGateways: async (ids: string[]) =>
          new Map(
            ids
              .filter((id) => id === 'gateway-nl')
              .map((id) => [id, { id, name: 'Netherlands' }]),
          ),
      },
      provision,
    });
    return { service, provision };
  };

  it('creates the device routed through the chosen gateway', async () => {
    const { service, provision } = setup();

    await service.create({
      name: 'Routed',
      networkPolicyEnabled: false,
      egressGatewayId: 'gateway-nl',
    });

    expect(provision).toHaveBeenCalledWith(
      expect.objectContaining({ egressGatewayId: 'gateway-nl' }),
      expect.anything(),
      expect.anything(),
      null,
      undefined,
    );
  });

  it('refuses an unknown gateway before provisioning', async () => {
    const { service, provision } = setup();

    await expect(
      service.create({ name: 'Routed', egressGatewayId: 'gateway-missing' }),
    ).rejects.toMatchObject({ status: 400 });
    expect(provision).not.toHaveBeenCalled();
  });

  it.each(['feature.firewall', 'feature.egress-gateways'])(
    'refuses a gateway while %s is off',
    async (feature) => {
      const { service, provision } = setup(
        ['feature.firewall', 'feature.egress-gateways'].filter(
          (key) => key !== feature,
        ),
      );

      await expect(
        service.create({
          name: 'Routed',
          networkPolicyEnabled: false,
          egressGatewayId: 'gateway-nl',
        }),
      ).rejects.toThrow(`${feature} is disabled`);
      expect(provision).not.toHaveBeenCalled();
    },
  );

  describe('while the features are being turned off', () => {
    const setupProvision = () => {
      const { service } = setup();
      const enabled = new Set(['feature.firewall', 'feature.egress-gateways']);
      const events: string[] = [];
      const createProvisionJob = jest.fn(async () => {
        events.push('saved');
        return null;
      });
      // Remove the stub of setup(), so the real provisioning path runs.
      delete (service as unknown as { provision?: unknown }).provision;
      Object.assign(service, {
        features: {
          assertEnabled: (key: string) => {
            if (!enabled.has(key)) throw new Error(`${key} is disabled`);
          },
          runWithStableFlags: async (operation: () => Promise<unknown>) => {
            events.push('flags held');
            try {
              return await operation();
            } finally {
              events.push('flags released');
            }
          },
        },
        applications: {
          findOwnerAppNames: async () => [],
          create: (fields: object) => ({ ...fields }),
        },
        runtimeImages: {
          resolveKind: jest.fn(async () => 'redroid'),
        },
        applicationFactory: {
          initialFields: (dto: { egressGatewayId?: string }) => ({
            egressGatewayId: dto.egressGatewayId ?? null,
          }),
          assignGeneratedNames: jest.fn(),
        },
        transitions: { createProvisionJob },
        backgroundJobs: {
          submit: (reservation: Promise<unknown>) => reservation,
        },
        logs: { append: jest.fn() },
        queries: { decorate: (app: unknown) => app },
      });
      return { service, enabled, events, createProvisionJob };
    };

    it('saves a device with a gateway while no flag write is in progress', async () => {
      const { service, events } = setupProvision();

      await service.create({ name: 'Routed', egressGatewayId: 'gateway-nl' });

      expect(events).toEqual(['flags held', 'saved', 'flags released']);
    });

    it('saves nothing when a feature was turned off after the first check', async () => {
      const { service, enabled, createProvisionJob } = setupProvision();
      Object.assign(service, {
        runtimeImages: {
          resolveKind: async () => {
            enabled.delete('feature.egress-gateways');
            return 'redroid';
          },
        },
      });

      await expect(
        service.create({ name: 'Routed', egressGatewayId: 'gateway-nl' }),
      ).rejects.toThrow('feature.egress-gateways is disabled');
      expect(createProvisionJob).not.toHaveBeenCalled();
    });

    it('does not hold the flags for a device with a direct route', async () => {
      const { service, events } = setupProvision();

      await service.create({ name: 'Direct' });

      expect(events).toEqual(['saved']);
    });
  });
});
