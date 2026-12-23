import { ConflictException, Logger } from '@nestjs/common';
import type { StoredOrchestratorSettings } from '../settings/orchestrator-settings-store';
import type {
  FeatureSettingsSection,
  PersistedSettingsSection,
  SettingsSectionCodec,
  UsageSetupSettings,
} from '../settings/contracts/settings-ports';
import type { PersistedFeatureFlags } from './feature-flag-settings';
import type { FeatureShutdownHandler } from './contracts/feature-shutdown-handler';
import type {
  FeatureSupport,
  FeatureSupportProbe,
} from './contracts/feature-support-probe';
import {
  featureFlagDefinitions,
  type FeatureFlagKey,
} from './feature-flag.registry';
import {
  FeatureDisabledException,
  FeatureFlagsService,
  STARTUP_PROBE_DEADLINE_MS,
} from './feature-flags.service';

class SettingsStoreStub {
  private listeners = new Set<(settings: StoredOrchestratorSettings) => void>();

  constructor(private settings: StoredOrchestratorSettings) {}

  getStoredSettings = jest.fn(async () => this.settings);
  attachFeatureFlags = <T>(
    codec: SettingsSectionCodec<T>,
  ): PersistedSettingsSection<FeatureSettingsSection<T>> => {
    const section = (settings: StoredOrchestratorSettings) => ({
      flags: settings.featureFlags as T,
      setup: settings.setup,
    });
    return {
      defaults: () => ({
        flags: codec.defaults(),
        setup: { status: 'pending', completedAt: null, completedBy: null },
      }),
      subscribeWithCurrent: (listener) =>
        this.subscribeWithCurrent((settings, initial) =>
          listener(section(settings), initial),
        ),
      update: async (update) =>
        section(
          await this.updateSettings((current) => {
            const next = update(section(current));
            return { ...current, featureFlags: next.flags, setup: next.setup };
          }),
        ),
    };
  };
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
  get stored() {
    return this.settings;
  }
}

const settings = (
  setup: UsageSetupSettings = {
    status: 'done',
    completedAt: null,
    completedBy: null,
  },
): StoredOrchestratorSettings => ({
  androidRendering: { mode: 'software', renderDevice: null },
  androidContainerSecurity: { profile: 'privileged', cgroupnsMode: 'private' },
  defaultContainerImage: 'rebroid:test',
  externalDeviceTrustPolicy: { enabled: true, days: 30 },
  dockerImageRegistry: null,
  removeRuntimeOnStop: false,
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
  setup,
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

/** Reports the OCR and firewall backends as present, like a deployment that configures both. */
const presentProbe: FeatureSupportProbe = {
  features: ['feature.ocr', 'feature.firewall', 'feature.egress-gateways'],
  probe: () => Promise.resolve({ status: 'available', message: 'Answers.' }),
};

const missingFirewallAndOcr: FeatureSupportProbe = {
  features: ['feature.ocr', 'feature.firewall', 'feature.egress-gateways'],
  probe: () =>
    Promise.resolve({
      status: 'not_configured',
      message: 'Not configured.',
    }),
};

const createService = async (
  store = new SettingsStoreStub(settings()),
  probes: readonly FeatureSupportProbe[] = [presentProbe],
) => {
  const service = new FeatureFlagsService(store as never);
  await service.onModuleInit();
  for (const probe of probes) service.registerSupportProbe(probe);
  await service.refreshSupport();
  return service;
};

const stateOf = (service: FeatureFlagsService, key: FeatureFlagKey) =>
  service.getManifest().features.find((feature) => feature.key === key)!;

describe('FeatureFlagsService', () => {
  it('publishes typed defaults and evaluates hot paths without store I/O', async () => {
    const store = new SettingsStoreStub(settings());
    const service = await createService(store);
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
    service.markSynchronization(['feature.display-webrtc'], 0, 'applied');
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
    const service = await createService(store);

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
    const service = await createService(store);
    const display = () =>
      service
        .getManifest()
        .features.find(({ key }) => key === 'feature.display-webrtc');
    service.markSynchronization(['feature.display-webrtc'], 0, 'applied');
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
    service.markSynchronization(['feature.display-webrtc'], 0, 'applied');
    expect(display()).toMatchObject({
      revision: 1,
      effective: false,
      syncStatus: 'pending',
    });
  });

  it('announces a synchronization once, whether or not the feature works', async () => {
    const service = await createService(new SettingsStoreStub(settings()));
    const heard = jest.fn(() => service.isEnabled('feature.display-webrtc'));
    service.subscribe(heard);
    const report = (status: 'applied' | 'failed') =>
      service.markSynchronization(['feature.display-webrtc'], 0, status);

    report('failed');
    report('failed');
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heard).toHaveLastReturnedWith(false);
    report('applied');
    report('applied');
    expect(heard).toHaveBeenCalledTimes(2);
    expect(heard).toHaveLastReturnedWith(true);
  });

  it('reports no failed display synchronization while there is no engine to retry for', async () => {
    let status: FeatureSupport['status'] = 'missing';
    const service = await createService(undefined, [
      {
        features: ['feature.docker'],
        probe: () => Promise.resolve({ status, message: '' }),
      },
    ]);
    service.markSynchronization(['feature.display-webrtc'], 0, 'failed');
    expect(stateOf(service, 'feature.display-webrtc').syncStatus).toBe(
      'applied',
    );

    const changed = jest.fn();
    service.subscribe(changed);
    status = 'available';
    await service.refreshSupport();
    expect(changed).toHaveBeenCalled();
    expect(stateOf(service, 'feature.display-webrtc').syncStatus).toBe(
      'failed',
    );
    service.markSynchronization(['feature.display-webrtc'], 0, 'applied');
    expect(stateOf(service, 'feature.display-webrtc').syncStatus).toBe(
      'applied',
    );
  });

  it('counts the display features as applied while Android is off, and waits for a report once it is on', async () => {
    const service = await createService(new SettingsStoreStub(settings()));
    const keys = ['feature.display-webrtc', 'feature.display-virtual'] as const;
    const statuses = () => keys.map((key) => stateOf(service, key).syncStatus);
    expect(statuses()).toEqual(['pending', 'pending']);

    await service.update({
      revision: 0,
      changes: [{ key: 'feature.android', enabled: false }],
    });
    expect(statuses()).toEqual(['applied', 'applied']);
    service.markSynchronization(keys, 1, 'failed');
    expect(statuses()).toEqual(['applied', 'applied']);

    await service.update({
      revision: 1,
      changes: [{ key: 'feature.android', enabled: true }],
    });
    expect(statuses()).toEqual(['pending', 'pending']);
    service.markSynchronization(keys, 2, 'applied');
    expect(statuses()).toEqual(['applied', 'applied']);
  });

  it('uses stable errors for disabled, unknown and duplicate features', async () => {
    const store = new SettingsStoreStub(settings());
    const service = await createService(store);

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
    const service = await createService(store);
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
    const service = await createService(store, [missingFirewallAndOcr]);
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
    const service = await createService(store);

    const unchanged = await service.update({
      revision: 0,
      changes: [{ key: 'feature.ocr', enabled: true }],
    });
    expect(unchanged.revision).toBe(0);
  });

  it('registers egress gateways as a network policy feature that needs the firewall', async () => {
    const store = new SettingsStoreStub(settings());
    const service = await createService(store);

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
    const service = await createService(store);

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
    const service = await createService(store, [missingFirewallAndOcr]);

    expect(
      service
        .getManifest()
        .features.find(({ key }) => key === 'feature.egress-gateways'),
    ).toMatchObject({ supported: false, effective: false });
  });

  describe('virtual machines', () => {
    const virtualMachines = async () => {
      return createService(new SettingsStoreStub(settings()), []);
    };
    const state = (service: FeatureFlagsService) =>
      service
        .getManifest()
        .features.find(({ key }) => key === 'feature.virtual-machines');

    it('is a plain runtime flag: supported, off by default and manual', async () => {
      const service = await virtualMachines();
      expect(state(service)).toMatchObject({
        owner: 'virtual-machines',
        control: 'runtime',
        disablePolicy: 'block_new',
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
  });

  describe('disable blockers', () => {
    const inUse = new ConflictException({ code: 'egress_gateways_in_use' });

    it('refuses to turn off a guarded feature while its blocker objects and leaves the settings alone', async () => {
      const store = new SettingsStoreStub(settings());
      const service = await createService(store);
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
      const service = await createService(store);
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
      const service = await createService(store);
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
      const service = await createService(store);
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
      const service = await createService(store);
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

describe('FeatureFlagsService support detection', () => {
  const dockerProbe = (
    support: () => Promise<{
      status: 'available' | 'not_configured' | 'missing' | 'unreachable';
      message: string;
    }>,
  ): FeatureSupportProbe => ({ features: ['feature.docker'], probe: support });

  it('reports each probed feature’s status and message in the manifest', async () => {
    const service = await createService(undefined, [
      missingFirewallAndOcr,
      dockerProbe(() =>
        Promise.resolve({
          status: 'missing',
          message: 'Docker socket not found at /var/run/docker.sock.',
        }),
      ),
    ]);

    expect(stateOf(service, 'feature.ocr')).toMatchObject({
      supported: false,
      effective: false,
      support: { status: 'not_configured', message: 'Not configured.' },
    });
    expect(stateOf(service, 'feature.docker')).toMatchObject({
      enabled: true,
      supported: false,
      effective: false,
      support: {
        status: 'missing',
        message: 'Docker socket not found at /var/run/docker.sock.',
      },
    });
    // Android has no probe of its own: it is unsupported while Docker is, and says why.
    expect(stateOf(service, 'feature.android')).toMatchObject({
      supported: false,
      effective: false,
      support: {
        status: 'missing',
        message:
          'Needs Docker. Docker socket not found at /var/run/docker.sock.',
      },
    });
    expect(stateOf(service, 'feature.image-builder').supported).toBe(false);
    expect(stateOf(service, 'feature.workflows')).toMatchObject({
      supported: true,
      support: { status: 'available', message: '' },
    });
    expect(() => service.assertEnabled('feature.android')).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ code: 'feature_unsupported' }),
      }) as Error,
    );
  });

  it('keeps an unreachable feature supported and effective, so an engine restart changes nothing', async () => {
    const service = await createService(undefined, [
      dockerProbe(() =>
        Promise.resolve({
          status: 'unreachable',
          message: 'Docker engine is not responding.',
        }),
      ),
    ]);
    expect(stateOf(service, 'feature.docker')).toMatchObject({
      supported: true,
      effective: true,
      support: { status: 'unreachable' },
    });
    expect(service.isEnabled('feature.android')).toBe(true);
  });

  it('reports a probe that misses the startup deadline as unreachable and logs every probed feature', async () => {
    jest.useFakeTimers();
    try {
      const store = new SettingsStoreStub(settings());
      const service = new FeatureFlagsService(store as never);
      await service.onModuleInit();
      service.registerSupportProbe(
        dockerProbe(() => new Promise(() => undefined)),
      );
      const log = jest
        .spyOn(Logger.prototype, 'log')
        .mockImplementation(() => undefined);
      const startup = service.onApplicationBootstrap();
      await jest.advanceTimersByTimeAsync(STARTUP_PROBE_DEADLINE_MS);
      await startup;

      expect(stateOf(service, 'feature.docker')).toMatchObject({
        supported: true,
        support: { status: 'unreachable', message: 'Did not answer in time.' },
      });
      expect(log).toHaveBeenCalledWith(
        'feature.docker: unreachable (Did not answer in time.)',
      );
      expect(log).toHaveBeenCalledWith(
        expect.stringMatching(/^feature\.android: unreachable/),
      );
      service.onModuleDestroy();
      log.mockRestore();
    } finally {
      jest.useRealTimers();
    }
  });

  it('picks up a backend that appears later and notifies subscribers without a new revision', async () => {
    let present = false;
    const service = await createService(undefined, [
      dockerProbe(() =>
        Promise.resolve(
          present
            ? { status: 'available', message: 'Docker engine answers.' }
            : { status: 'missing', message: 'Docker socket not found.' },
        ),
      ),
    ]);
    const notified = jest.fn();
    service.subscribe(notified);
    expect(service.isEnabled('feature.docker')).toBe(false);

    present = true;
    const manifest = await service.refreshSupport();

    expect(manifest.revision).toBe(0);
    expect(service.isEnabled('feature.docker')).toBe(true);
    expect(notified).toHaveBeenCalledTimes(1);
    await service.refreshSupport();
    expect(notified).toHaveBeenCalledTimes(1);
  });

  it('refuses to turn on an unsupported feature', async () => {
    const store = new SettingsStoreStub(settings());
    const service = await createService(store, [
      dockerProbe(() =>
        Promise.resolve({ status: 'missing', message: 'Not found.' }),
      ),
    ]);
    await service.update({
      revision: 0,
      changes: [{ key: 'feature.docker', enabled: false }],
    });
    await expect(
      service.update({
        revision: 1,
        changes: [{ key: 'feature.docker', enabled: true }],
      }),
    ).rejects.toMatchObject({
      response: { code: 'feature_unsupported', feature: 'feature.docker' },
    });
  });

  it('makes a feature effective only while every dependency is effective', async () => {
    const service = await createService();
    expect(service.isEnabled('feature.android')).toBe(true);
    await service.update({
      revision: 0,
      changes: [{ key: 'feature.external-devices', enabled: true }],
    });
    expect(service.isEnabled('feature.external-devices')).toBe(true);
    await service.update({
      revision: 1,
      changes: [{ key: 'feature.android', enabled: false }],
    });
    expect(service.isEnabled('feature.external-devices')).toBe(false);
    expect(stateOf(service, 'feature.external-devices').enabled).toBe(false);
  });
});

describe('FeatureFlagsService teardown', () => {
  const controllableHandler = () => {
    const runs: {
      revision: number;
      signal: AbortSignal;
      finish: () => void;
      fail: (error: unknown) => void;
    }[] = [];
    const handler: FeatureShutdownHandler & { runs: typeof runs } = {
      feature: 'feature.android',
      runs,
      impact: jest.fn(() =>
        Promise.resolve([
          { kind: 'managed-device' as const, count: 2 },
          { kind: 'external-device' as const, count: 1 },
        ]),
      ),
      teardown: jest.fn(
        (revision: number, signal: AbortSignal) =>
          new Promise<void>((finish, fail) => {
            runs.push({ revision, signal, finish, fail });
          }),
      ),
    };
    return handler;
  };

  it('turns Docker off with Android, image builds and External devices, and tears Android down', async () => {
    const store = new SettingsStoreStub(settings());
    const service = await createService(store);
    const handler = controllableHandler();
    service.registerShutdownHandler(handler);
    await service.update({
      revision: 0,
      changes: [{ key: 'feature.external-devices', enabled: true }],
    });

    const impact = await service.previewDisableImpact([
      { key: 'feature.docker', enabled: false },
    ]);
    expect(impact).toEqual({
      revision: 1,
      features: expect.arrayContaining([
        'feature.docker',
        'feature.android',
        'feature.image-builder',
        'feature.external-devices',
      ]) as unknown,
      impacts: [
        {
          feature: 'feature.android',
          items: [
            { kind: 'managed-device', count: 2 },
            { kind: 'external-device', count: 1 },
          ],
        },
      ],
    });
    expect(impact.features).toHaveLength(4);

    await service.update({
      revision: 1,
      changes: [{ key: 'feature.docker', enabled: false }],
    });
    for (const key of [
      'feature.docker',
      'feature.android',
      'feature.image-builder',
      'feature.external-devices',
    ] as const)
      expect(stateOf(service, key).enabled).toBe(false);
    expect(handler.teardown).toHaveBeenCalledWith(2, expect.any(AbortSignal));
  });

  it('stops Android work at once and reports pending until teardown applies', async () => {
    const store = new SettingsStoreStub(settings());
    const service = await createService(store);
    const handler = controllableHandler();
    service.registerShutdownHandler(handler);

    await service.update({
      revision: 0,
      changes: [{ key: 'feature.android', enabled: false }],
    });
    expect(service.isEnabled('feature.android')).toBe(false);
    expect(() => service.assertEnabled('feature.android')).toThrow(
      FeatureDisabledException,
    );
    expect(stateOf(service, 'feature.android')).toMatchObject({
      syncStatus: 'pending',
      effective: false,
    });

    handler.runs[0].finish();
    await service.settleTeardowns();
    expect(stateOf(service, 'feature.android').syncStatus).toBe('applied');
    expect(
      (store.stored.featureFlags as PersistedFeatureFlags).shutdowns?.[
        'feature.android'
      ],
    ).toEqual({ revision: 1, status: 'applied' });
  });

  it('reports a failed teardown with its error code and runs it again on retry', async () => {
    const store = new SettingsStoreStub(settings());
    const service = await createService(store);
    const handler = controllableHandler();
    service.registerShutdownHandler(handler);
    await service.update({
      revision: 0,
      changes: [{ key: 'feature.android', enabled: false }],
    });

    handler.runs[0].fail(
      new ConflictException({ code: 'application_busy', message: 'Busy.' }),
    );
    await service.settleTeardowns();
    expect(stateOf(service, 'feature.android')).toMatchObject({
      syncStatus: 'failed',
      syncErrorCode: 'application_busy',
    });

    await service.retrySynchronization('feature.android');
    expect(stateOf(service, 'feature.android').syncStatus).toBe('pending');
    expect(handler.runs).toHaveLength(2);
    expect(handler.runs[1].revision).toBe(1);
    handler.runs[1].finish();
    await service.settleTeardowns();
    expect(stateOf(service, 'feature.android').syncStatus).toBe('applied');
  });

  it('aborts a running teardown when a newer revision turns the feature back on', async () => {
    const store = new SettingsStoreStub(settings());
    const service = await createService(store);
    const handler = controllableHandler();
    service.registerShutdownHandler(handler);
    await service.update({
      revision: 0,
      changes: [{ key: 'feature.android', enabled: false }],
    });

    await service.update({
      revision: 1,
      changes: [{ key: 'feature.android', enabled: true }],
    });
    expect(handler.runs[0].signal.aborted).toBe(true);
    handler.runs[0].fail(new Error('aborted'));
    await service.settleTeardowns();
    expect(stateOf(service, 'feature.android')).toMatchObject({
      enabled: true,
      effective: true,
      syncStatus: 'applied',
    });
    expect(
      (store.stored.featureFlags as PersistedFeatureFlags).shutdowns,
    ).toEqual({});
  });

  it('resumes a teardown that had not applied before a restart', async () => {
    const stored = settings();
    stored.featureFlags = {
      revision: 4,
      values: { 'feature.android': false, 'feature.external-devices': false },
      shutdowns: { 'feature.android': { revision: 4, status: 'pending' } },
    } satisfies PersistedFeatureFlags;
    const store = new SettingsStoreStub(stored);
    const service = new FeatureFlagsService(store as never);
    await service.onModuleInit();
    const handler = controllableHandler();
    service.registerShutdownHandler(handler);
    await service.onApplicationBootstrap();

    expect(handler.teardown).toHaveBeenCalledWith(4, expect.any(AbortSignal));
    handler.runs[0].finish();
    await service.settleTeardowns();
    expect(stateOf(service, 'feature.android').syncStatus).toBe('applied');
    service.onModuleDestroy();
  });
});

describe('FeatureFlagsService usage setup', () => {
  const pending = () =>
    new SettingsStoreStub(
      settings({ status: 'pending', completedAt: null, completedBy: null }),
    );

  it('offers Docker, Android and Virtual machines with their support and the current defaults selected', async () => {
    const service = await createService(pending(), [
      {
        features: ['feature.virtual-machines'],
        probe: () =>
          Promise.resolve({
            status: 'available',
            message: 'No local libvirt host. Add hosts later.',
          }),
      },
    ]);
    expect(service.getUsageSetup()).toEqual({
      status: 'pending',
      revision: 0,
      completedAt: null,
      completedBy: null,
      options: [
        {
          id: 'docker',
          flags: ['feature.docker'],
          support: { status: 'available', message: '' },
          selectable: true,
          selected: true,
          requires: [],
        },
        {
          id: 'android',
          flags: ['feature.android'],
          support: { status: 'available', message: '' },
          selectable: true,
          selected: true,
          requires: ['docker'],
        },
        {
          id: 'virtual-machines',
          flags: ['feature.virtual-machines'],
          support: {
            status: 'available',
            message: 'No local libvirt host. Add hosts later.',
          },
          selectable: true,
          selected: false,
          requires: [],
        },
      ],
    });
  });

  it('sets the three flags, leaves the others alone and marks the setup done once', async () => {
    const store = pending();
    const service = await createService(store);
    const manifest = await service.applyUsageSetup({
      revision: 0,
      selection: ['virtual-machines'],
      completedBy: 'admin',
    });

    expect(manifest.revision).toBe(1);
    expect(stateOf(service, 'feature.android').enabled).toBe(false);
    expect(stateOf(service, 'feature.docker').enabled).toBe(false);
    expect(stateOf(service, 'feature.image-builder').enabled).toBe(false);
    expect(stateOf(service, 'feature.virtual-machines').enabled).toBe(true);
    expect(stateOf(service, 'feature.workflows').enabled).toBe(true);
    expect(service.getUsageSetup()).toMatchObject({
      status: 'done',
      completedBy: 'admin',
      completedAt: expect.any(String) as unknown,
    });
    await expect(
      service.applyUsageSetup({ revision: 1, selection: ['docker'] }),
    ).rejects.toMatchObject({ response: { code: 'usage_setup_completed' } });
  });

  it('marks the setup done when the selection keeps every flag as it is', async () => {
    const store = pending();
    const service = await createService(store);
    const manifest = await service.applyUsageSetup({
      revision: 0,
      selection: ['android', 'docker'],
    });
    expect(manifest.revision).toBe(0);
    expect(service.getUsageSetup().status).toBe('done');
  });

  it.each([
    [[], { statusCode: 400, code: 'usage_selection_empty' }],
    [
      ['android'],
      {
        statusCode: 409,
        code: 'feature_dependency_conflict',
        feature: 'feature.android',
        relatedFeature: 'feature.docker',
      },
    ],
  ] as const)(
    'refuses the selection %j with %j',
    async (selection, response) => {
      const store = pending();
      const service = await createService(store);
      await expect(
        service.applyUsageSetup({ revision: 0, selection: [...selection] }),
      ).rejects.toMatchObject({ response });
      expect(store.updateSettings).not.toHaveBeenCalled();
    },
  );

  it('refuses an option the deployment does not support', async () => {
    const store = pending();
    const service = await createService(store, [
      {
        features: ['feature.docker'],
        probe: () =>
          Promise.resolve({ status: 'missing', message: 'Not found.' }),
      },
    ]);
    expect(
      service.getUsageSetup().options.find(({ id }) => id === 'android'),
    ).toMatchObject({
      id: 'android',
      selectable: false,
      selected: false,
    });
    await expect(
      service.applyUsageSetup({ revision: 0, selection: ['docker'] }),
    ).rejects.toMatchObject({
      response: { code: 'feature_unsupported', feature: 'feature.docker' },
    });
    await expect(
      service.applyUsageSetup({
        revision: 0,
        selection: ['virtual-machines'],
      }),
    ).resolves.toMatchObject({ revision: 1 });
  });

  it('counts a change on the Features page as finishing the setup', async () => {
    const store = pending();
    const service = await createService(store);
    await service.update({
      revision: 0,
      changes: [{ key: 'feature.ai', enabled: true }],
    });
    expect(service.getUsageSetup().status).toBe('done');
  });
});
