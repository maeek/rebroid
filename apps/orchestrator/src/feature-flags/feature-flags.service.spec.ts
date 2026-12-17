import { ConflictException } from '@nestjs/common';
import type { StoredOrchestratorSettings } from '../settings/orchestrator-settings-store';
import type {
  PersistedSettingsSection,
  SettingsSectionCodec,
} from '../settings/contracts/settings-ports';
import type { PersistedFeatureFlags } from './feature-flag-settings';
import { featureFlagDefinitions } from './feature-flag.registry';
import {
  FeatureDisabledException,
  FeatureFlagsService,
} from './feature-flags.service';

class SettingsStoreStub {
  private listeners = new Set<(settings: StoredOrchestratorSettings) => void>();

  constructor(private settings: StoredOrchestratorSettings) {}

  getStoredSettings = jest.fn(async () => this.settings);
  attachFeatureFlags = <T>(
    codec: SettingsSectionCodec<T>,
  ): PersistedSettingsSection<T> => ({
    defaults: () => codec.defaults(),
    subscribeWithCurrent: (listener) =>
      this.subscribeWithCurrent((settings, initial) =>
        listener(settings.featureFlags as T, initial),
      ),
    update: async (update) =>
      (
        await this.updateSettings((current) => ({
          ...current,
          featureFlags: update(current.featureFlags as T),
        }))
      ).featureFlags as T,
  });
  subscribeWithCurrent = jest.fn(
    async (
      listener: (
        settings: StoredOrchestratorSettings,
        initial: boolean,
      ) => void,
    ) => {
      listener(this.settings, true);
      const onChange = (settings: StoredOrchestratorSettings) =>
        listener(settings, false);
      this.listeners.add(onChange);
      return () => this.listeners.delete(onChange);
    },
  );
  updateSettings = jest.fn(
    async (
      update: (
        settings: StoredOrchestratorSettings,
      ) => StoredOrchestratorSettings,
    ) => {
      this.settings = update(this.settings);
      for (const listener of this.listeners) listener(this.settings);
      return this.settings;
    },
  );
}

const settings = (): StoredOrchestratorSettings => ({
  androidRendering: { mode: 'software', renderDevice: null },
  androidContainerSecurity: { profile: 'privileged', cgroupnsMode: 'private' },
  defaultContainerImage: 'rebroid:test',
  externalDeviceTrustPolicy: { enabled: true, days: 30 },
  dockerImageRegistry: null,
  removeRuntimeOnStop: false,
  defaultScrcpyTransport: 'webrtc',
  defaultInactivityTimeoutSeconds: 900,
  maxApkUploadSizeMb: 64,
  services: {
    ocr: {
      endpoint: 'http://ocr.test',
      timeoutMs: 1_000,
      maxImageDimension: 1_600,
      minConfidence: 0.4,
      language: 'en',
    },
    firewall: { endpoint: '/run/firewall.sock', timeoutMs: 1_000 },
  },
  aiProviders: [],
  featureFlags: {
    revision: 0,
    values: Object.fromEntries(
      featureFlagDefinitions.map((definition) => [
        definition.key,
        definition.defaultEnabled,
      ]),
    ) as PersistedFeatureFlags['values'],
  },
});

const config = {
  get: jest.fn((key: string) => {
    if (key === 'app.ocr.baseUrl') return 'http://ocr.test';
    if (key === 'app.firewallAgent.socketPath') return '/run/firewall.sock';
    return undefined;
  }),
};

describe('FeatureFlagsService', () => {
  it('publishes typed defaults and evaluates hot paths without store I/O', async () => {
    const store = new SettingsStoreStub(settings());
    const service = new FeatureFlagsService(store as never, config as never);
    await service.onModuleInit();
    jest.clearAllMocks();

    expect(service.isEnabled('feature.ocr')).toBe(true);
    expect(service.isEnabled('feature.ai')).toBe(false);
    expect(service.isEnabled('feature.workflows')).toBe(true);
    expect(service.isEnabled('feature.resource-quota')).toBe(true);
    expect(
      service
        .getManifest()
        .features.find(({ key }) => key === 'feature.display-webrtc'),
    ).toMatchObject({
      enabled: true,
      effective: false,
      syncStatus: 'pending',
    });
    service.markSynchronization('feature.display-webrtc', 0, 'applied');
    expect(service.isEnabled('feature.display-webrtc')).toBe(true);
    for (const state of service.getManifest().features) {
      expect(Object.isFrozen(state)).toBe(true);
      expect(Object.isFrozen(state.dependencies)).toBe(true);
      expect(Object.isFrozen(state.conflicts)).toBe(true);
    }
    expect(
      service
        .getManifest()
        .features.find(({ key }) => key === 'feature.display-virtual'),
    ).toMatchObject({
      enabled: false,
      disablePolicy: 'drain_active',
      lifecycle: 'permanent',
    });
    expect(store.getStoredSettings).not.toHaveBeenCalled();
    expect(store.updateSettings).not.toHaveBeenCalled();
  });

  it('updates multiple flags atomically and rejects stale revisions', async () => {
    const store = new SettingsStoreStub(settings());
    const service = new FeatureFlagsService(store as never, config as never);
    await service.onModuleInit();

    const updated = await service.update({
      revision: 0,
      changes: [
        { key: 'feature.ocr', enabled: false },
        { key: 'feature.image-builder', enabled: false },
      ],
    });
    expect(updated.revision).toBe(1);
    expect(service.isEnabled('feature.ocr')).toBe(false);
    await expect(
      service.update({
        revision: 0,
        changes: [{ key: 'feature.ocr', enabled: true }],
      }),
    ).rejects.toMatchObject({
      response: { code: 'feature_revision_conflict' },
    });
  });

  it('retains the synchronized display state across unrelated writes and invalidates it on a revision change', async () => {
    const store = new SettingsStoreStub(settings());
    const service = new FeatureFlagsService(store as never, config as never);
    await service.onModuleInit();
    const display = () =>
      service
        .getManifest()
        .features.find(({ key }) => key === 'feature.display-webrtc');
    service.markSynchronization('feature.display-webrtc', 0, 'applied');
    const applied = display();
    await store.updateSettings((current) => ({
      ...current,
      maxApkUploadSizeMb: 80,
    }));
    expect(display()).toBe(applied);
    await service.update({
      revision: 0,
      changes: [{ key: 'feature.ocr', enabled: false }],
    });
    service.markSynchronization('feature.display-webrtc', 0, 'applied');
    expect(display()).toMatchObject({
      revision: 1,
      effective: false,
      syncStatus: 'pending',
    });
  });

  it('uses stable errors for disabled, unknown and duplicate features', async () => {
    const store = new SettingsStoreStub(settings());
    const service = new FeatureFlagsService(store as never, config as never);
    await service.onModuleInit();

    expect(() => service.assertEnabled('feature.display-virtual')).toThrow(
      FeatureDisabledException,
    );
    await expect(
      service.update({
        revision: 0,
        changes: [{ key: 'constructor', enabled: true }],
      } as never),
    ).rejects.toMatchObject({ response: { code: 'unknown_feature' } });
    await expect(
      service.update({
        revision: 0,
        changes: [
          { key: 'feature.ocr', enabled: false },
          { key: 'feature.ocr', enabled: true },
        ],
      }),
    ).rejects.toMatchObject({
      response: { code: 'feature_dependency_conflict' },
    });
    expect(store.updateSettings).not.toHaveBeenCalled();
  });

  it('restores runtime defaults with a new revision', async () => {
    const store = new SettingsStoreStub(settings());
    const service = new FeatureFlagsService(store as never, config as never);
    await service.onModuleInit();
    await service.update({
      revision: 0,
      changes: [{ key: 'feature.ocr', enabled: false }],
    });

    const reset = await service.reset(1);
    expect(reset.revision).toBe(2);
    expect(service.isEnabled('feature.ocr')).toBe(true);
  });

  it('resets unsupported runtime features to disabled and retains revision guards', async () => {
    const store = new SettingsStoreStub(settings());
    const unsupportedConfig = { get: () => undefined };
    const service = new FeatureFlagsService(
      store as never,
      unsupportedConfig as never,
    );
    await service.onModuleInit();
    const reset = await service.reset(0);
    expect(reset.revision).toBe(1);
    for (const key of ['feature.ocr', 'feature.firewall'] as const) {
      expect(
        service.getManifest().features.find((flag) => flag.key === key),
      ).toMatchObject({
        enabled: false,
        supported: false,
        effective: false,
      });
    }
    expect((await service.reset(1)).revision).toBe(1);
    await expect(service.reset(0)).rejects.toMatchObject({
      response: { code: 'feature_revision_conflict' },
    });
  });

  it('does not advance the revision for a no-op update', async () => {
    const store = new SettingsStoreStub(settings());
    const service = new FeatureFlagsService(store as never, config as never);
    await service.onModuleInit();

    const unchanged = await service.update({
      revision: 0,
      changes: [{ key: 'feature.ocr', enabled: true }],
    });
    expect(unchanged.revision).toBe(0);
  });

  it('registers egress gateways as a network policy feature that needs the firewall', async () => {
    const store = new SettingsStoreStub(settings());
    const service = new FeatureFlagsService(store as never, config as never);
    await service.onModuleInit();

    expect(
      service
        .getManifest()
        .features.find(({ key }) => key === 'feature.egress-gateways'),
    ).toMatchObject({
      owner: 'network-policy',
      enabled: true,
      supported: true,
      effective: true,
      disablePolicy: 'block_new',
      dependencies: ['feature.firewall'],
    });
    // Keeping a dependent on while turning off what it needs is a conflict.
    await expect(
      service.update({
        revision: 0,
        changes: [
          { key: 'feature.firewall', enabled: false },
          { key: 'feature.egress-gateways', enabled: true },
        ],
      }),
    ).rejects.toMatchObject({
      response: {
        code: 'feature_dependency_conflict',
        feature: 'feature.egress-gateways',
        relatedFeature: 'feature.firewall',
      },
    });
    await expect(
      service.update({
        revision: 0,
        changes: [{ key: 'feature.egress-gateways', enabled: false }],
      }),
    ).resolves.toMatchObject({ revision: 1 });
    await expect(
      service.update({
        revision: 1,
        changes: [{ key: 'feature.firewall', enabled: false }],
      }),
    ).resolves.toMatchObject({ revision: 2 });
    await expect(
      service.update({
        revision: 2,
        changes: [{ key: 'feature.egress-gateways', enabled: true }],
      }),
    ).rejects.toMatchObject({
      response: { code: 'feature_dependency_conflict' },
    });
  });

  it('turns off the features that need a feature when it is turned off alone', async () => {
    const store = new SettingsStoreStub(settings());
    const service = new FeatureFlagsService(store as never, config as never);
    await service.onModuleInit();

    const updated = await service.update({
      revision: 0,
      changes: [{ key: 'feature.firewall', enabled: false }],
    });

    expect(updated.revision).toBe(1);
    expect(service.isEnabled('feature.firewall')).toBe(false);
    expect(service.isEnabled('feature.egress-gateways')).toBe(false);
    // Turning it back on leaves the dependents off.
    await service.update({
      revision: 1,
      changes: [{ key: 'feature.firewall', enabled: true }],
    });
    expect(service.isEnabled('feature.firewall')).toBe(true);
    expect(service.isEnabled('feature.egress-gateways')).toBe(false);
  });

  it('is unsupported without the firewall agent, like the firewall', async () => {
    const store = new SettingsStoreStub(settings());
    const service = new FeatureFlagsService(
      store as never,
      {
        get: () => undefined,
      } as never,
    );
    await service.onModuleInit();

    expect(
      service
        .getManifest()
        .features.find(({ key }) => key === 'feature.egress-gateways'),
    ).toMatchObject({ supported: false, effective: false });
  });

  describe('virtual machines', () => {
    const virtualMachines = async (localHostEnabled: boolean) => {
      const service = new FeatureFlagsService(
        new SettingsStoreStub(settings()) as never,
        {
          get: (key: string) =>
            key === 'app.libvirt.localHostEnabled'
              ? localHostEnabled
              : undefined,
        } as never,
      );
      await service.onModuleInit();
      return service;
    };
    const state = (service: FeatureFlagsService) =>
      service
        .getManifest()
        .features.find(({ key }) => key === 'feature.virtual-machines');

    it('is unsupported while the local host is disabled', async () => {
      const service = await virtualMachines(false);
      expect(state(service)).toMatchObject({
        owner: 'virtual-machines',
        control: 'runtime',
        disablePolicy: 'block_new',
        enabled: false,
        supported: false,
        effective: false,
      });
      await expect(
        service.update({
          revision: 0,
          changes: [{ key: 'feature.virtual-machines', enabled: true }],
        }),
      ).rejects.toMatchObject({ response: { code: 'feature_unsupported' } });
    });

    it('is supported but off by default once the local host is enabled', async () => {
      const service = await virtualMachines(true);
      expect(state(service)).toMatchObject({
        enabled: false,
        supported: true,
        effective: false,
      });
      expect(() => service.assertEnabled('feature.virtual-machines')).toThrow(
        FeatureDisabledException,
      );
      await service.update({
        revision: 0,
        changes: [{ key: 'feature.virtual-machines', enabled: true }],
      });
      expect(state(service)).toMatchObject({ enabled: true, effective: true });
    });

    it('counts a registered support source, such as a remote host, once it is refreshed', async () => {
      const service = await virtualMachines(false);
      let remoteHost = false;
      const remove = service.registerSupportSource(
        'feature.virtual-machines',
        () => remoteHost,
      );
      const listener = jest.fn();
      service.subscribe(listener);
      expect(state(service)).toMatchObject({ supported: false });

      remoteHost = true;
      service.refreshSupport();
      expect(state(service)).toMatchObject({ supported: true });
      expect(listener).toHaveBeenCalledTimes(1);
      await service.update({
        revision: 0,
        changes: [{ key: 'feature.virtual-machines', enabled: true }],
      });
      expect(state(service)).toMatchObject({ enabled: true, effective: true });

      remoteHost = false;
      service.refreshSupport();
      expect(state(service)).toMatchObject({
        enabled: true,
        supported: false,
        effective: false,
      });
      service.refreshSupport();
      expect(listener).toHaveBeenCalledTimes(3);

      remove();
      remoteHost = true;
      service.refreshSupport();
      expect(state(service)).toMatchObject({ supported: false });
    });
  });

  describe('disable blockers', () => {
    const inUse = new ConflictException({ code: 'egress_gateways_in_use' });

    it('refuses to turn off a guarded feature while its blocker objects and leaves the settings alone', async () => {
      const store = new SettingsStoreStub(settings());
      const service = new FeatureFlagsService(store as never, config as never);
      await service.onModuleInit();
      service.registerDisableBlocker({
        features: ['feature.egress-gateways', 'feature.firewall'],
        assertCanDisable: () => Promise.reject(inUse),
      });

      await expect(
        service.update({
          revision: 0,
          changes: [{ key: 'feature.egress-gateways', enabled: false }],
        }),
      ).rejects.toBe(inUse);
      await expect(
        service.update({
          revision: 0,
          changes: [
            { key: 'feature.firewall', enabled: false },
            { key: 'feature.egress-gateways', enabled: false },
          ],
        }),
      ).rejects.toBe(inUse);
      expect(store.updateSettings).not.toHaveBeenCalled();
      expect(service.isEnabled('feature.egress-gateways')).toBe(true);
      expect(service.isEnabled('feature.firewall')).toBe(true);
    });

    it('asks the blockers of the features a disable turns off along with it', async () => {
      const store = new SettingsStoreStub(settings());
      const service = new FeatureFlagsService(store as never, config as never);
      await service.onModuleInit();
      service.registerDisableBlocker({
        features: ['feature.egress-gateways'],
        assertCanDisable: () => Promise.reject(inUse),
      });

      await expect(
        service.update({
          revision: 0,
          changes: [{ key: 'feature.firewall', enabled: false }],
        }),
      ).rejects.toBe(inUse);
      expect(store.updateSettings).not.toHaveBeenCalled();
      expect(service.isEnabled('feature.firewall')).toBe(true);
    });

    it('asks blockers only when one of their features is turned off', async () => {
      const store = new SettingsStoreStub(settings());
      const service = new FeatureFlagsService(store as never, config as never);
      await service.onModuleInit();
      const assertCanDisable = jest.fn(() => Promise.resolve());
      service.registerDisableBlocker({
        features: ['feature.egress-gateways', 'feature.firewall'],
        assertCanDisable,
      });

      await service.update({
        revision: 0,
        changes: [
          { key: 'feature.ocr', enabled: false },
          { key: 'feature.firewall', enabled: true },
        ],
      });
      expect(assertCanDisable).not.toHaveBeenCalled();

      const updated = await service.update({
        revision: 1,
        changes: [
          { key: 'feature.firewall', enabled: false },
          { key: 'feature.egress-gateways', enabled: false },
        ],
      });
      expect(updated.revision).toBe(2);
      expect(assertCanDisable).toHaveBeenCalledTimes(1);
    });

    it('holds stable flags across a blocker check and the write, so a guarded change cannot slip between them', async () => {
      const store = new SettingsStoreStub(settings());
      const service = new FeatureFlagsService(store as never, config as never);
      await service.onModuleInit();
      const routed: string[] = [];
      let releaseBlocker!: () => void;
      const blockerStarted = new Promise<void>((started) => {
        service.registerDisableBlocker({
          features: ['feature.egress-gateways'],
          assertCanDisable: () =>
            new Promise<void>((resolve) => {
              releaseBlocker = resolve;
              started();
            }),
        });
      });

      const disabling = service.update({
        revision: 0,
        changes: [{ key: 'feature.egress-gateways', enabled: false }],
      });
      await blockerStarted;
      // A route assignment that saw the feature on waits for the flag write.
      const assigning = service.runWithStableFlags(async () => {
        service.assertEnabled('feature.egress-gateways');
        routed.push('device');
      });
      releaseBlocker();

      await expect(disabling).resolves.toMatchObject({ revision: 1 });
      await expect(assigning).rejects.toBeInstanceOf(FeatureDisabledException);
      expect(routed).toEqual([]);
    });

    it('stops asking a blocker once it is unregistered', async () => {
      const store = new SettingsStoreStub(settings());
      const service = new FeatureFlagsService(store as never, config as never);
      await service.onModuleInit();
      const unregister = service.registerDisableBlocker({
        features: ['feature.egress-gateways'],
        assertCanDisable: () => Promise.reject(inUse),
      });
      unregister();

      await expect(
        service.update({
          revision: 0,
          changes: [{ key: 'feature.egress-gateways', enabled: false }],
        }),
      ).resolves.toMatchObject({ revision: 1 });
    });
  });
});
