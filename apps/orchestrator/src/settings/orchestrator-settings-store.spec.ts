import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import {
  featureFlagSettingsCodec,
  type PersistedFeatureFlags,
} from '../feature-flags/feature-flag-settings';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { normalizeAiModel } from './ai-provider-settings';
import { OrchestratorSettingsStore } from './orchestrator-settings-store';
import { SettingsService } from './settings.service';

describe('OrchestratorSettingsStore', () => {
  let directory: string;
  let settingsPath: string;
  let store: OrchestratorSettingsStore;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-settings-'));
    settingsPath = join(directory, 'settings.json');
    store = new OrchestratorSettingsStore(
      new ConfigService({
        app: {
          settingsPath,
          container: { image: 'rebroid:test' },
          redroid: {
            defaultInactivityTimeoutSeconds: 900,
            maxApkUploadSizeMb: 64,
          },
          ocr: { baseUrl: 'http://ocr.test' },
          firewallAgent: { socketPath: '/run/firewall.sock' },
        },
      }),
    );
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('persists an empty external TCP override and rejects concurrent stale edits', async () => {
    const settings = new SettingsService(store);
    const endpoint = '192.168.1.20:5555';
    await expect(settings.readExternalAdbTcpPolicy()).resolves.toBeUndefined();
    await expect(
      settings.updateExternalAdbTcpPolicy(0, [endpoint]),
    ).resolves.toEqual({ revision: 1, endpoints: [endpoint] });
    await expect(
      settings.updateExternalAdbTcpPolicy(0, []),
    ).rejects.toMatchObject({ status: 409 });
    await settings.updateExternalAdbTcpPolicy(1, []);
    await expect(settings.readExternalAdbTcpPolicy()).resolves.toEqual({
      revision: 2,
      endpoints: [],
    });
    expect(await settings.getSettings()).not.toHaveProperty(
      'externalAdbTcpPolicy',
    );
  });

  it("reads a single saved log level as every service's and saves levels per service", async () => {
    await writeFile(settingsPath, JSON.stringify({ logLevel: 'debug' }));
    const settings = new SettingsService(store);
    const seen: unknown[] = [];
    const unsubscribe = await settings.subscribeLogLevels((levels) =>
      seen.push(levels),
    );
    expect(seen.at(-1)).toEqual({
      orchestrator: 'debug',
      web: 'debug',
      'display-sidecar': 'debug',
      'external-adb': 'debug',
    });

    await settings.updateLogLevels({ web: 'warn' });
    expect(seen.at(-1)).toEqual({
      orchestrator: 'debug',
      web: 'warn',
      'display-sidecar': 'debug',
      'external-adb': 'debug',
    });
    const stored = JSON.parse(await readFile(settingsPath, 'utf8'));
    expect(stored).not.toHaveProperty('logLevel');
    expect(stored.logLevels.web).toBe('warn');
    unsubscribe();
  });

  it('refuses SSH to its own server until an administrator names a valid port', async () => {
    const settings = new SettingsService(store);
    const off = { serverSshPort: null };
    await expect(settings.readRemoteDesktopSettings()).resolves.toEqual(off);
    const allowed = { serverSshPort: 2222 };
    await settings.updateRemoteDesktopSettings(allowed);
    await expect(settings.readRemoteDesktopSettings()).resolves.toEqual(
      allowed,
    );
    await store.updateSettings((current) => ({
      ...current,
      remoteDesktops: { serverSshPort: 0 },
    }));
    await expect(settings.readRemoteDesktopSettings()).resolves.toEqual(off);
  });

  it('follows the deployment when it moves or removes a service, and keeps a chosen endpoint', async () => {
    await store.updateSettings((current) => ({
      ...current,
      services: {
        ...current.services,
        firewall: { endpoint: '/run/chosen.sock', timeoutMs: 6000 },
      },
    }));
    const endpoints = async (baseUrl: string) => {
      const { services } = await new OrchestratorSettingsStore(
        new ConfigService({
          app: {
            settingsPath,
            container: { image: 'rebroid:test' },
            redroid: {
              defaultInactivityTimeoutSeconds: 900,
              maxApkUploadSizeMb: 64,
            },
            ocr: { baseUrl },
            firewallAgent: { socketPath: '' },
          },
        }),
      ).getStoredSettings();
      return [services.ocr.endpoint, services.firewall.endpoint];
    };
    await expect(endpoints('')).resolves.toEqual([null, '/run/chosen.sock']);
    await expect(endpoints('http://moved.test')).resolves.toEqual([
      'http://moved.test',
      '/run/chosen.sock',
    ]);
  });

  it('reads the settings file once and serves copies of the cached snapshot', async () => {
    await writeFile(
      settingsPath,
      JSON.stringify({ maxApkUploadSizeMb: 80, services: {} }),
    );
    const first = await store.getStoredSettings();
    first.maxApkUploadSizeMb = 1;
    first.services.ocr.language = 'fr';
    await writeFile(settingsPath, JSON.stringify({ maxApkUploadSizeMb: 96 }));

    const second = await store.getStoredSettings();
    expect(second.maxApkUploadSizeMb).toBe(80);
    expect(second.services.ocr.language).toBe('en');
    await expect(store.readOcrServiceSettings()).resolves.toMatchObject({
      endpoint: 'http://ocr.test',
      language: 'en',
    });
    await expect(store.readFirewallServiceSettings()).resolves.toEqual({
      endpoint: '/run/firewall.sock',
      timeoutMs: 5_000,
    });
  });

  it('retries a failed read instead of caching the failure', async () => {
    await writeFile(settingsPath, '{');
    await expect(store.getStoredSettings()).rejects.toThrow();
    await writeFile(settingsPath, JSON.stringify({ maxApkUploadSizeMb: 90 }));
    expect((await store.getStoredSettings()).maxApkUploadSizeMb).toBe(90);
  });

  it('keeps an unowned feature flag section until its codec is attached', async () => {
    await writeFile(
      settingsPath,
      JSON.stringify({ featureFlags: { revision: 3, values: { x: true } } }),
    );
    expect((await store.getStoredSettings()).featureFlags).toEqual({
      revision: 3,
      values: { x: true },
    });
    const section = store.attachFeatureFlags({
      defaults: () => ({ revision: 0 }),
      normalize: (value) => ({
        revision: (value as { revision: number }).revision,
      }),
    });
    expect((await store.getStoredSettings()).featureFlags).toEqual({
      revision: 3,
    });
    await expect(
      section.update((current) => ({
        ...current,
        flags: { revision: current.flags.revision + 1 },
      })),
    ).resolves.toEqual({
      flags: { revision: 4 },
      setup: { status: 'done', completedAt: null, completedBy: null },
    });
  });

  it('acknowledges a saved revision and updates later listeners when an observer throws', async () => {
    const fail = () => {
      throw new Error('Listener failed');
    };
    store.subscribe(fail);
    const flags = new FeatureFlagsService(store);
    await flags.onModuleInit();
    flags.subscribe(fail);
    const observed = vi.fn(() => flags.isEnabled('feature.workflows'));
    flags.subscribe(observed);
    const changed = await flags.update({
      revision: 0,
      changes: [{ key: 'feature.workflows', enabled: false }],
    });
    expect(changed.revision).toBe(1);
    const persisted = (await store.getStoredSettings())
      .featureFlags as PersistedFeatureFlags;
    expect(persisted.values['feature.workflows']).toBe(false);
    expect(observed).toHaveReturnedWith(false);
    flags.onModuleDestroy();
  });

  it('orders the initial subscription between earlier and later writes', async () => {
    const observed: Array<[number, boolean]> = [];
    const saveLimit = (maxApkUploadSizeMb: number) =>
      store.updateSettings((current) => ({ ...current, maxApkUploadSizeMb }));
    const [, unsubscribe] = await Promise.all([
      saveLimit(80),
      store.subscribeWithCurrent((settings, initial) =>
        observed.push([settings.maxApkUploadSizeMb, initial]),
      ),
      saveLimit(96),
    ]);
    unsubscribe();
    await saveLimit(112);
    expect(observed).toEqual([
      [80, true],
      [96, false],
    ]);
  });

  it('serializes concurrent read-modify-write updates without losing fields', async () => {
    store.attachFeatureFlags(featureFlagSettingsCodec());
    const settings = new SettingsService(store);
    await expect(settings.readAndroidRendering()).resolves.toEqual({
      mode: 'software',
      renderDevice: null,
    });
    await Promise.all([
      settings.updateSettings({
        androidRendering: { mode: 'host', renderDevice: '/dev/dri/renderD128' },
        defaultContainerImage: 'rebroid:first',
      }),
      store.updateSettings((current) => ({
        ...current,
        maxApkUploadSizeMb: 128,
      })),
    ]);

    const stored = JSON.parse(await readFile(settingsPath, 'utf8'));
    expect(stored.defaultContainerImage).toBe('rebroid:first');
    expect(stored.maxApkUploadSizeMb).toBe(128);
    expect(stored.featureFlags.revision).toBe(0);
    await expect(settings.readAndroidRendering()).resolves.toEqual({
      mode: 'host',
      renderDevice: '/dev/dri/renderD128',
    });
    await expect(settings.getSettings()).resolves.toMatchObject({
      androidRendering: { mode: 'host', renderDevice: '/dev/dri/renderD128' },
      defaultContainerImage: 'rebroid:first',
    });
  });

  it('restores runtime defaults and connections while preserving unrelated settings', async () => {
    const settings = new SettingsService(store);
    const defaults = await store.getStoredSettings();
    const configured = await store.updateSettings((current) => ({
      ...current,
      androidRendering: { mode: 'host', renderDevice: '/dev/dri/renderD128' },
      defaultContainerImage: 'rebroid:custom',
      dockerImageRegistry: 'registry.test',
      defaultInactivityTimeoutSeconds: 300,
      removeRuntimeOnStop: true,
      maxApkUploadSizeMb: 256,
      services: {
        ocr: { ...defaults.services.ocr, endpoint: 'http://custom-ocr.test' },
        firewall: { endpoint: '/run/custom-firewall.sock', timeoutMs: 6000 },
      },
      aiProviders: [
        {
          id: 'custom',
          label: 'Custom provider',
          kind: 'openai-compatible',
          protocol: 'openai-chat-completions',
          serverFlavor: 'auto',
          baseUrl: 'https://provider.test/v1',
          apiKey: 'test-credential',
          enabled: true,
          models: [
            normalizeAiModel({
              id: 'controller-v1',
              label: 'Controller',
              enabled: true,
              roles: ['controller'],
              defaultFor: ['controller'],
            }),
          ],
        },
      ],
      featureFlags: { revision: 5, values: { 'feature.ocr': false } },
      dockerOperationLimits: {
        maxConcurrentReads: 4,
        maxConcurrentLongOperations: 2,
        slowRequestWarningMs: 500,
        longOperationTimeoutMs: 5000,
      },
    }));

    await expect(settings.resetSettings()).resolves.toEqual(
      store.toPublicSettings({
        ...defaults,
        androidRendering: configured.androidRendering,
      }),
    );
    await expect(store.getStoredSettings()).resolves.toEqual({
      ...defaults,
      androidRendering: configured.androidRendering,
      aiProviders: configured.aiProviders,
      featureFlags: configured.featureFlags,
      dockerOperationLimits: configured.dockerOperationLimits,
    });
  });
});
