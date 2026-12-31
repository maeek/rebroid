import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AndroidAppsConfigurationService } from './android-apps-configuration.service';
import { AndroidAppsCreationService } from './android-apps-creation.service';
import { AndroidAppsRegistrationService } from './android-apps-registration.service';
import { OwnerAppNamesService } from './owner-app-names.service';

describe('resolved application image authorization', () => {
  const service = Object.create(
    AndroidAppsCreationService.prototype,
  ) as AndroidAppsCreationService;
  const resolveKind = vi.fn();
  const cloneForOwner = vi.fn();
  const registration = Object.assign(
    Object.create(
      AndroidAppsRegistrationService.prototype,
    ) as AndroidAppsRegistrationService,
    { runtimeImages: { resolveKind } },
  );

  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(service, {
      features: { assertEnabled: vi.fn() },
      names: new OwnerAppNamesService({
        findOwnerAppNames: vi.fn().mockResolvedValue([]),
      } as never),
      settings: {
        getSettings: vi.fn().mockResolvedValue({
          defaultContainerImage: 'redroid/redroid:latest',
          dockerImageRegistry: 'registry.example.com',
        }),
      },
      redroidConfig: { privileged: true },
      reconciler: {
        reconcileById: vi.fn().mockResolvedValue({
          containerImage: 'redroid/redroid:latest',
          uploadedApkId: 'source-apk',
        }),
      },
      apks: { cloneForOwner },
      registration,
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
    const apps: Array<{ id: string; name: string; ownerUserId: string }> = [
      { id: 'original', name: 'Other app', ownerUserId: 'owner' },
    ];
    const reconcileOne = vi.fn();
    const names = new OwnerAppNamesService({
      findOwnerAppNames: async (owner: string) =>
        apps.filter((app) => app.ownerUserId === owner),
    } as never);
    const creation = Object.create(
      AndroidAppsCreationService.prototype,
    ) as AndroidAppsCreationService;
    Object.assign(creation, {
      names,
      settings: {
        getSettings: async () => ({
          defaultContainerImage: 'redroid/redroid:latest',
        }),
      },
      redroidConfig: { privileged: true },
      registration: {
        register: async (input: { name: string; ownerUserId: string }) => {
          const app = { ...input, id: String(apps.length) };
          apps.push(app);
          return app;
        },
      },
    });
    const configuration = Object.create(
      AndroidAppsConfigurationService.prototype,
    ) as AndroidAppsConfigurationService;
    Object.assign(configuration, {
      names,
      queries: {
        getStored: async (id: string) => apps.find((app) => app.id === id),
      },
      reconciler: { reconcileOne },
    });

    const result = await Promise.allSettled([
      creation.create({
        name: ' Test app ',
        ownerUserId: 'owner',
        networkPolicyEnabled: false,
      }),
      creation.create({
        name: 'TEST APP',
        ownerUserId: 'owner',
        networkPolicyEnabled: false,
      }),
      creation.create({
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
      configuration.update('original', { name: ' test app ' }),
    ).rejects.toMatchObject({
      response: { code: 'application_name_taken', fields: ['name'] },
    });
    expect(reconcileOne).not.toHaveBeenCalled();
  });
});

describe('creating a device with an internet route', () => {
  const setup = (enabled = ['feature.firewall', 'feature.egress-gateways']) => {
    const service = Object.create(
      AndroidAppsCreationService.prototype,
    ) as AndroidAppsCreationService;
    const register = vi.fn(async (input: object) => input);
    Object.assign(service, {
      names: new OwnerAppNamesService({
        findOwnerAppNames: async () => [],
      } as never),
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
      registration: { register },
    });
    return { service, register };
  };

  it('creates the device routed through the chosen gateway', async () => {
    const { service, register } = setup();

    await service.create({
      name: 'Routed',
      networkPolicyEnabled: false,
      egressGatewayId: 'gateway-nl',
    });

    expect(register).toHaveBeenCalledWith(
      expect.objectContaining({ egressGatewayId: 'gateway-nl' }),
      expect.anything(),
      expect.anything(),
      null,
      undefined,
    );
  });

  it('refuses an unknown gateway before provisioning', async () => {
    const { service, register } = setup();

    await expect(
      service.create({ name: 'Routed', egressGatewayId: 'gateway-missing' }),
    ).rejects.toMatchObject({ status: 400 });
    expect(register).not.toHaveBeenCalled();
  });

  it.each(['feature.firewall', 'feature.egress-gateways'])(
    'refuses a gateway while %s is off',
    async (feature) => {
      const { service, register } = setup(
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
      expect(register).not.toHaveBeenCalled();
    },
  );

  describe('while the features are being turned off', () => {
    const setupProvision = () => {
      const { service } = setup();
      const enabled = new Set(['feature.firewall', 'feature.egress-gateways']);
      const events: string[] = [];
      const createProvisionJob = vi.fn(async () => {
        events.push('saved');
        return null;
      });
      const registration = Object.create(
        AndroidAppsRegistrationService.prototype,
      ) as AndroidAppsRegistrationService;
      const shared = {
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
      };
      Object.assign(service, shared, { registration });
      Object.assign(registration, shared, {
        applications: { create: (fields: object) => ({ ...fields }) },
        runtimeImages: {
          resolveKind: vi.fn(async () => 'redroid'),
        },
        applicationFactory: {
          initialFields: (dto: { egressGatewayId?: string }) => ({
            egressGatewayId: dto.egressGatewayId ?? null,
          }),
          assignGeneratedNames: vi.fn(),
        },
        transitions: { createProvisionJob },
        backgroundJobs: {
          submit: (reservation: Promise<unknown>) => reservation,
        },
        logs: { append: vi.fn() },
        queries: { decorate: (app: unknown) => app },
      });
      return { service, registration, enabled, events, createProvisionJob };
    };

    it('saves a device with a gateway while no flag write is in progress', async () => {
      const { service, events } = setupProvision();

      await service.create({ name: 'Routed', egressGatewayId: 'gateway-nl' });

      expect(events).toEqual(['flags held', 'saved', 'flags released']);
    });

    it('saves nothing when a feature was turned off after the first check', async () => {
      const { service, registration, enabled, createProvisionJob } =
        setupProvision();
      Object.assign(registration, {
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
