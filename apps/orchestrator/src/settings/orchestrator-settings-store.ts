import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  androidCgroupnsModes,
  androidContainerProfiles,
  isDrmRenderDevice,
  type AndroidContainerSecuritySettings,
} from '@rebroid/core/android/redroid-runtime';
import {
  defaultExternalDeviceTrustPolicy,
  isExternalAdbTcpAllowlistEntry,
  isExternalDeviceTrustPolicy,
  maxExternalAdbTcpEndpoints,
  type ExternalAdbTcpPolicy,
  type ExternalDeviceTrustPolicy,
} from '@rebroid/core/android/android-device';
import {
  updateDockerCleanUpSettingsSchema,
  type DockerCleanUpSettings,
} from '@rebroid/core/contracts/docker-clean-up';
import {
  updateMetricSettingsSchema,
  type MetricSettings,
} from '@rebroid/core/contracts/metrics';
import {
  updateRemoteDesktopSettingsSchema,
  type RemoteDesktopSettings,
} from '@rebroid/core/contracts/remote-desktops';
import {
  updateStorageSettingsSchema,
  type StorageSettings,
} from '@rebroid/core/contracts/storage';
import type { OrchestratorSettings } from '@rebroid/core/contracts/orchestrator-settings';
import { isMissingFileError } from '../common/errno';
import { writePrivateFile } from '../common/write-private-file';
import { SerialQueue } from '../common/serial-queue';
import { SettingsSubscribers } from './settings-subscribers';
import {
  currentSettingsFileFormat,
  readSettingsFile,
} from './settings-file-format';
import { numberInRange } from './number-range';
import type { DockerOperationLimits } from '../docker/contracts/docker-operation-limits';
import { normalizeDockerOperationLimits } from './docker-operation-limits-settings';
import {
  adjustableLogServices,
  isLogLevel,
  type AdjustableLogService,
  type LogLevel,
} from '@rebroid/core/logging/log-level';
import {
  defaultAiProviders,
  normalizeAiProviders,
} from './ai-provider-settings';
import type { StoredAiProvider } from './ai-provider-keys';
import type {
  FeatureFlagSettingsStorage,
  FeatureSettingsSection,
  FirewallServiceSettingsReader,
  OcrServiceSettings,
  OcrServiceSettingsReader,
  PersistedSettingsSection,
  SettingsSectionCodec,
  UsageSetupSettings,
} from './contracts/settings-ports';
import { isRecord } from '../common/object-record';

type ServicesSettings = OrchestratorSettings['services'];
type OptionalServiceSettings = ServicesSettings['firewall'];

export type StoredOrchestratorSettings = OrchestratorSettings & {
  aiProviders: StoredAiProvider[];
  /** Owned and normalised by the feature flags module through its codec. */
  featureFlags?: unknown;
  dockerOperationLimits?: DockerOperationLimits;
  /** Until an administrator saves it, each host measures as it was started. */
  metrics?: MetricSettings;
  /** Until an administrator saves it, the deployment decides. */
  storage?: StorageSettings;
  remoteDesktops: RemoteDesktopSettings;
  /** Until an administrator saves it, a clean-up removes what it always did. */
  dockerCleanUp?: DockerCleanUpSettings;
  /** Each service's saved level; a service without one runs at its startup level. */
  logLevels?: Partial<Record<AdjustableLogService, LogLevel>>;
  externalAdbTcpPolicy?: ExternalAdbTcpPolicy;
  externalDeviceTrustPolicy: ExternalDeviceTrustPolicy;
  setup: UsageSetupSettings;
};

/** A fresh install asks the initial administrator what it is for. */
const freshUsageSetup = (): UsageSetupSettings => ({
  status: 'pending',
  completedAt: null,
  completedBy: null,
});

/** A document stored without the section is from an upgrade or an older backup: it skips the usage setup. */
const normalizeUsageSetup = (value: unknown): UsageSetupSettings => {
  if (!isRecord(value) || value.status !== 'pending')
    return {
      status: 'done',
      completedAt:
        isRecord(value) && typeof value.completedAt === 'string'
          ? value.completedAt
          : null,
      completedBy:
        isRecord(value) && typeof value.completedBy === 'string'
          ? value.completedBy
          : null,
    };
  return freshUsageSetup();
};

/**
 * Keeps each valid saved level. A file from before per-service levels has one `logLevel` for every
 * service, and the next save replaces it.
 */
const normalizeLogLevels = (
  value: Partial<StoredOrchestratorSettings> & { logLevel?: unknown },
): Partial<Record<AdjustableLogService, LogLevel>> => {
  const saved: unknown = value.logLevels;
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    const levels = saved as Record<string, unknown>;
    return Object.fromEntries(
      adjustableLogServices.flatMap((service) => {
        const level = levels[service];
        return isLogLevel(level) ? [[service, level]] : [];
      }),
    );
  }
  const legacy = value.logLevel;
  if (!isLogLevel(legacy)) return {};
  return Object.fromEntries(
    adjustableLogServices.map((service) => [service, legacy]),
  );
};

const isOneOf = <T extends string>(
  values: readonly T[],
  value: unknown,
): value is T => (values as readonly unknown[]).includes(value);

/**
 * Owns the settings file. The normalised document is read once and then kept
 * in memory; every write through this store replaces the cached snapshot after
 * the file is saved. Readers receive copies so the snapshot cannot be mutated.
 */
@Injectable()
export class OrchestratorSettingsStore
  implements
    FeatureFlagSettingsStorage,
    FirewallServiceSettingsReader,
    OcrServiceSettingsReader
{
  private readonly writes = new SerialQueue();
  private readonly subscribers =
    new SettingsSubscribers<StoredOrchestratorSettings>(
      OrchestratorSettingsStore.name,
    );
  private snapshot?: StoredOrchestratorSettings;
  private loading?: Promise<StoredOrchestratorSettings>;
  private generation = 0;
  private featureFlagsCodec?: SettingsSectionCodec<unknown>;

  constructor(private readonly config: ConfigService) {}

  async getStoredSettings() {
    return structuredClone(await this.current());
  }

  async readOcrServiceSettings() {
    return structuredClone((await this.current()).services.ocr);
  }

  async readFirewallServiceSettings() {
    return structuredClone((await this.current()).services.firewall);
  }

  attachFeatureFlags<T>(
    codec: SettingsSectionCodec<T>,
  ): PersistedSettingsSection<FeatureSettingsSection<T>> {
    this.featureFlagsCodec = codec as SettingsSectionCodec<unknown>;
    this.invalidate();
    const section = (
      settings: StoredOrchestratorSettings,
    ): FeatureSettingsSection<T> => ({
      flags: settings.featureFlags as T,
      setup: settings.setup,
    });
    return {
      defaults: () => ({ flags: codec.defaults(), setup: freshUsageSetup() }),
      subscribeWithCurrent: (listener) =>
        this.subscribeWithCurrent((settings, initial) =>
          listener(section(settings), initial),
        ),
      update: async (update) => {
        const updated = await this.updateSettings((current) => {
          const next = update(section(current));
          return { ...current, featureFlags: next.flags, setup: next.setup };
        });
        return section(updated);
      },
    };
  }

  updateSettings(
    update: (
      current: StoredOrchestratorSettings,
    ) => StoredOrchestratorSettings | Promise<StoredOrchestratorSettings>,
  ) {
    return this.writes.run(async () => {
      const current = await this.getStoredSettings();
      const updated = this.normalizeSettings(await update(current));
      await this.persistSettings(updated);
      return updated;
    });
  }

  private current() {
    if (this.snapshot) return Promise.resolve(this.snapshot);
    if (!this.loading) {
      const generation = this.generation;
      const loading = this.load()
        .then((settings) => {
          if (generation === this.generation) this.snapshot = settings;
          return settings;
        })
        .finally(() => {
          if (this.loading === loading) this.loading = undefined;
        });
      this.loading = loading;
    }
    return this.loading;
  }

  private async load() {
    // Without a settings file the install is fresh, and its usage setup is still pending.
    let stored: Partial<StoredOrchestratorSettings> = {
      setup: freshUsageSetup(),
    };
    try {
      const content = await readFile(this.settingsPath(), 'utf-8');
      stored = readSettingsFile(content) as Partial<StoredOrchestratorSettings>;
    } catch (error) {
      if (!isMissingFileError(error)) throw error;
    }
    return this.normalizeSettings(stored);
  }

  private invalidate() {
    this.generation += 1;
    this.snapshot = undefined;
    this.loading = undefined;
  }

  subscribe(listener: (settings: StoredOrchestratorSettings) => void) {
    return this.subscribers.subscribe(listener);
  }

  subscribeWithCurrent(
    listener: (settings: StoredOrchestratorSettings, initial: boolean) => void,
  ) {
    return this.writes.run(async () => {
      listener(await this.getStoredSettings(), true);
      return this.subscribe((settings) => listener(settings, false));
    });
  }

  private async persistSettings(settings: StoredOrchestratorSettings) {
    const path = this.settingsPath();
    await mkdir(dirname(path), { recursive: true });
    const file = {
      formatVersion: currentSettingsFileFormat,
      ...settings,
      services: this.chosenServices(settings.services),
    };
    await writePrivateFile(path, `${JSON.stringify(file, null, 2)}\n`);
    this.generation += 1;
    this.snapshot = structuredClone(settings);
    this.loading = undefined;
    this.subscribers.notify(settings);
  }

  /** The deployment's `REDROID_CONTAINER_PROFILE` and `REDROID_CGROUPNS_MODE`, until an administrator saves a choice. */
  private defaultContainerSecurity(): AndroidContainerSecuritySettings {
    const profile = this.config.get<string>('app.redroid.containerProfile');
    const cgroupnsMode = this.config
      .get<string>('app.redroid.cgroupnsMode')
      ?.trim()
      .toLowerCase();
    return {
      profile: isOneOf(androidContainerProfiles, profile)
        ? profile
        : 'restricted',
      cgroupnsMode: isOneOf(androidCgroupnsModes, cgroupnsMode)
        ? cgroupnsMode
        : 'private',
    };
  }

  defaults(): StoredOrchestratorSettings {
    return {
      androidRendering: { mode: 'software', renderDevice: null },
      androidContainerSecurity: this.defaultContainerSecurity(),
      defaultContainerImage: this.config.getOrThrow<string>(
        'app.container.image',
      ),
      dockerImageRegistry: null,
      defaultInactivityTimeoutSeconds: this.config.getOrThrow<number>(
        'app.redroid.defaultInactivityTimeoutSeconds',
      ),
      removeRuntimeOnStop: false,
      maxApkUploadSizeMb: this.config.getOrThrow<number>(
        'app.redroid.maxApkUploadSizeMb',
      ),
      services: this.defaultServices(),
      aiProviders: defaultAiProviders(),
      ...(this.featureFlagsCodec && {
        featureFlags: this.featureFlagsCodec.defaults(),
      }),
      remoteDesktops: { serverSshPort: null },
      externalDeviceTrustPolicy: { ...defaultExternalDeviceTrustPolicy },
      setup: freshUsageSetup(),
    };
  }

  private normalizeSettings(
    value: Partial<StoredOrchestratorSettings>,
  ): StoredOrchestratorSettings {
    const defaults = this.defaults();
    const renderDevice = isDrmRenderDevice(value.androidRendering?.renderDevice)
      ? value.androidRendering.renderDevice
      : null;
    return {
      androidRendering: {
        mode:
          value.androidRendering?.mode === 'host' && renderDevice
            ? 'host'
            : 'software',
        renderDevice,
      },
      androidContainerSecurity: {
        profile: isOneOf(
          androidContainerProfiles,
          value.androidContainerSecurity?.profile,
        )
          ? value.androidContainerSecurity.profile
          : defaults.androidContainerSecurity.profile,
        cgroupnsMode: isOneOf(
          androidCgroupnsModes,
          value.androidContainerSecurity?.cgroupnsMode,
        )
          ? value.androidContainerSecurity.cgroupnsMode
          : defaults.androidContainerSecurity.cgroupnsMode,
      },
      defaultContainerImage:
        value.defaultContainerImage?.trim() || defaults.defaultContainerImage,
      dockerImageRegistry: this.normalizeRegistry(
        value.dockerImageRegistry ?? defaults.dockerImageRegistry,
      ),
      defaultInactivityTimeoutSeconds: numberInRange(
        value.defaultInactivityTimeoutSeconds,
        defaults.defaultInactivityTimeoutSeconds,
        -1,
        86400,
      ),
      removeRuntimeOnStop: value.removeRuntimeOnStop === true,
      maxApkUploadSizeMb: numberInRange(
        value.maxApkUploadSizeMb,
        defaults.maxApkUploadSizeMb,
        1,
        512,
      ),
      services: this.normalizeServices(value.services, defaults.services),
      dockerOperationLimits: normalizeDockerOperationLimits(
        value.dockerOperationLimits,
      ),
      metrics: updateMetricSettingsSchema.strip().safeParse(value.metrics).data,
      storage: updateStorageSettingsSchema.strip().safeParse(value.storage)
        .data,
      remoteDesktops:
        updateRemoteDesktopSettingsSchema
          .strip()
          .safeParse(value.remoteDesktops).data ?? defaults.remoteDesktops,
      dockerCleanUp: updateDockerCleanUpSettingsSchema
        .strip()
        .safeParse(value.dockerCleanUp).data,
      logLevels: normalizeLogLevels(value),
      aiProviders: normalizeAiProviders(value.aiProviders),
      externalAdbTcpPolicy: this.normalizeExternalAdbTcpPolicy(
        value.externalAdbTcpPolicy,
      ),
      externalDeviceTrustPolicy: this.normalizeExternalDeviceTrustPolicy(
        value.externalDeviceTrustPolicy,
        defaults.externalDeviceTrustPolicy,
      ),
      featureFlags: this.featureFlagsCodec
        ? this.featureFlagsCodec.normalize(
            value.featureFlags,
            defaults.featureFlags,
          )
        : value.featureFlags,
      setup: normalizeUsageSetup(value.setup),
    };
  }

  private normalizeExternalDeviceTrustPolicy(
    policy: unknown,
    defaults: ExternalDeviceTrustPolicy,
  ): ExternalDeviceTrustPolicy {
    if (policy === undefined) return defaults;
    if (isExternalDeviceTrustPolicy(policy)) return { ...policy };
    // A malformed saved policy turns remembered devices off rather than on.
    return { ...defaults, enabled: false };
  }

  private normalizeExternalAdbTcpPolicy(policy?: ExternalAdbTcpPolicy) {
    if (policy === undefined) return undefined;
    // A malformed saved override must not restore deployment approvals.
    if (
      !policy ||
      !Number.isSafeInteger(policy.revision) ||
      policy.revision < 1 ||
      !Array.isArray(policy.endpoints)
    ) {
      throw new Error('Invalid stored external ADB TCP policy.');
    }
    if (
      policy.endpoints.length > maxExternalAdbTcpEndpoints ||
      !policy.endpoints.every(
        (endpoint) =>
          typeof endpoint === 'string' &&
          isExternalAdbTcpAllowlistEntry(endpoint),
      )
    ) {
      throw new Error('Invalid stored external ADB TCP endpoints.');
    }
    return {
      revision: policy.revision,
      endpoints: [...new Set(policy.endpoints)],
    };
  }

  toPublicSettings(settings: StoredOrchestratorSettings): OrchestratorSettings {
    return {
      androidRendering: settings.androidRendering,
      androidContainerSecurity: settings.androidContainerSecurity,
      defaultContainerImage: settings.defaultContainerImage,
      dockerImageRegistry: settings.dockerImageRegistry,
      defaultInactivityTimeoutSeconds: settings.defaultInactivityTimeoutSeconds,
      removeRuntimeOnStop: settings.removeRuntimeOnStop,
      maxApkUploadSizeMb: settings.maxApkUploadSizeMb,
      services: settings.services,
    };
  }

  private settingsPath() {
    return this.config.getOrThrow<string>('app.settingsPath');
  }

  private normalizeRegistry(value?: string | null) {
    const normalized = value?.trim().replace(/\/+$/, '') ?? '';
    return normalized.length > 0 ? normalized : null;
  }

  private defaultServices(): ServicesSettings {
    const ocrEndpoint = this.normalizeHttpEndpoint(
      this.config.get<string>('app.ocr.baseUrl') ?? null,
    );
    return {
      ocr: {
        endpoint: ocrEndpoint,
        timeoutMs: this.config.get<number>('app.ocr.timeoutMs') ?? 15_000,
        maxImageDimension:
          this.config.get<number>('app.ocr.maxImageDimension') ?? 1600,
        minConfidence: this.config.get<number>('app.ocr.minConfidence') ?? 0.4,
        language: this.config.get<string>('app.ocr.language')?.trim() || 'en',
      },
      firewall: {
        endpoint: this.normalizePlainEndpoint(
          this.config.get<string>('app.firewallAgent.socketPath') ?? null,
        ),
        timeoutMs: 5_000,
      },
    };
  }

  /** The services without the endpoints of the deployment, which are read from it on every start. */
  private chosenServices(services: ServicesSettings) {
    const defaults = this.defaultServices();
    const chosen = <T extends OptionalServiceSettings>(
      { endpoint, ...service }: T,
      { endpoint: deployed }: OptionalServiceSettings,
    ) =>
      endpoint === null || endpoint === deployed
        ? service
        : { endpoint, ...service };
    return {
      ocr: chosen(services.ocr, defaults.ocr),
      firewall: chosen(services.firewall, defaults.firewall),
    };
  }

  private normalizeServices(
    value: Partial<ServicesSettings> | undefined,
    defaults: ServicesSettings,
  ): ServicesSettings {
    return {
      ocr: this.normalizeOcrService(value?.ocr, defaults.ocr),
      firewall: this.normalizeOptionalService(
        value?.firewall,
        defaults.firewall,
        'plain',
      ),
    };
  }

  private normalizeOcrService(
    value: Partial<OcrServiceSettings> | undefined,
    defaults: OcrServiceSettings,
  ): OcrServiceSettings {
    const base = this.normalizeOptionalService(value, defaults, 'http');
    const minConfidence = Number(
      value?.minConfidence ?? defaults.minConfidence,
    );
    return {
      ...base,
      maxImageDimension: numberInRange(
        value?.maxImageDimension,
        defaults.maxImageDimension,
        320,
        4096,
      ),
      minConfidence: Number.isFinite(minConfidence)
        ? Math.min(1, Math.max(0, minConfidence))
        : defaults.minConfidence,
      language: value?.language?.trim() || defaults.language,
    };
  }

  private normalizeOptionalService(
    value: Partial<OptionalServiceSettings> | undefined,
    defaults: OptionalServiceSettings,
    endpointKind: 'http' | 'plain',
  ): OptionalServiceSettings {
    const endpoint =
      endpointKind === 'http'
        ? this.normalizeHttpEndpoint(value?.endpoint ?? defaults.endpoint)
        : this.normalizePlainEndpoint(value?.endpoint ?? defaults.endpoint);
    return {
      endpoint,
      timeoutMs: numberInRange(
        value?.timeoutMs,
        defaults.timeoutMs,
        100,
        120000,
      ),
    };
  }

  private normalizeHttpEndpoint(value?: string | null) {
    const normalized = value?.trim().replace(/\/+$/, '') ?? '';
    if (!normalized) return null;
    try {
      const url = new URL(normalized);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return null;
      }
      return url.toString().replace(/\/+$/, '');
    } catch {
      return null;
    }
  }

  private normalizePlainEndpoint(value?: string | null) {
    const normalized = value?.trim() ?? '';
    return normalized.length > 0 ? normalized : null;
  }
}
