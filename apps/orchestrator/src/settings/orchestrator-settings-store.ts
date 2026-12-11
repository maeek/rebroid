import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isDrmRenderDevice } from '@rebroid/android-application-core/redroid-runtime';
import { viewerTransport } from '@rebroid/android-application-core/viewer-control';
import {
  defaultExternalDeviceTrustPolicy,
  isExternalAdbTcpAllowlistEntry,
  isExternalDeviceTrustPolicy,
  maxExternalAdbTcpEndpoints,
  type ExternalAdbTcpPolicy,
  type ExternalDeviceTrustPolicy,
} from '@rebroid/android-application-core/android-device';
import { isMissingFileError } from '../common/errno';
import { writePrivateFile } from '../common/write-private-file';
import { SerialQueue } from '../common/serial-queue';
import { SettingsSubscribers } from './settings-subscribers';
import { numberInRange } from '../common/number-range';
import type { DockerOperationLimits } from '../docker/contracts/docker-operation-limits';
import { normalizeDockerOperationLimits } from './docker-operation-limits-settings';
import {
  defaultAiProviders,
  normalizeAiProviders,
} from './ai-provider-settings';
import {
  OcrServiceSettingsDto,
  OptionalServiceSettingsDto,
  OptionalServicesSettingsDto,
  OrchestratorSettingsDto,
} from './dto/orchestrator-settings.dto';
import type { AutomationAiProvider } from './contracts/ai-provider';
import {
  defaultRuntimeFeatureFlagValues,
  featureFlagDefinitions,
  type FeatureFlagKey,
} from '../feature-flags/feature-flag.registry';

export interface PersistedFeatureFlags {
  revision: number;
  values: Partial<Record<FeatureFlagKey, boolean>>;
}

export type StoredOrchestratorSettings = OrchestratorSettingsDto & {
  aiProviders: AutomationAiProvider[];
  featureFlags: PersistedFeatureFlags;
  dockerOperationLimits?: DockerOperationLimits;
  externalAdbTcpPolicy?: ExternalAdbTcpPolicy;
  externalDeviceTrustPolicy: ExternalDeviceTrustPolicy;
};

@Injectable()
export class OrchestratorSettingsStore {
  private readonly writes = new SerialQueue();
  private readonly subscribers =
    new SettingsSubscribers<StoredOrchestratorSettings>(
      OrchestratorSettingsStore.name,
    );

  constructor(private readonly config: ConfigService) {}

  async getStoredSettings() {
    let stored: Partial<StoredOrchestratorSettings> = {};
    try {
      const content = await readFile(this.settingsPath(), 'utf-8');
      stored = JSON.parse(content) as Partial<StoredOrchestratorSettings>;
    } catch (error) {
      if (!isMissingFileError(error)) throw error;
    }
    return this.normalizeSettings(stored);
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
    await writePrivateFile(path, `${JSON.stringify(settings, null, 2)}\n`);
    this.subscribers.notify(settings);
  }

  defaults(): StoredOrchestratorSettings {
    return {
      androidRendering: { mode: 'software', renderDevice: null },
      defaultContainerImage: this.config.getOrThrow<string>(
        'app.container.image',
      ),
      dockerImageRegistry: null,
      defaultScrcpyTransport: viewerTransport.WebRTC,
      defaultInactivityTimeoutSeconds: this.config.getOrThrow<number>(
        'app.redroid.defaultInactivityTimeoutSeconds',
      ),
      removeRuntimeOnStop: false,
      maxApkUploadSizeMb: this.config.getOrThrow<number>(
        'app.redroid.maxApkUploadSizeMb',
      ),
      services: this.defaultServices(),
      aiProviders: defaultAiProviders(),
      featureFlags: this.defaultFeatureFlags(),
      externalDeviceTrustPolicy: { ...defaultExternalDeviceTrustPolicy },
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
      defaultContainerImage:
        value.defaultContainerImage?.trim() || defaults.defaultContainerImage,
      dockerImageRegistry: this.normalizeRegistry(
        value.dockerImageRegistry ?? defaults.dockerImageRegistry,
      ),
      defaultScrcpyTransport: viewerTransport.WebRTC,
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
      aiProviders: normalizeAiProviders(value.aiProviders),
      externalAdbTcpPolicy: this.normalizeExternalAdbTcpPolicy(
        value.externalAdbTcpPolicy,
      ),
      externalDeviceTrustPolicy: this.normalizeExternalDeviceTrustPolicy(
        value.externalDeviceTrustPolicy,
        defaults.externalDeviceTrustPolicy,
      ),
      featureFlags: this.normalizeFeatureFlags(
        value.featureFlags,
        defaults.featureFlags,
      ),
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

  toPublicSettings(
    settings: StoredOrchestratorSettings,
  ): OrchestratorSettingsDto {
    return {
      androidRendering: settings.androidRendering,
      defaultContainerImage: settings.defaultContainerImage,
      dockerImageRegistry: settings.dockerImageRegistry,
      defaultScrcpyTransport: settings.defaultScrcpyTransport,
      defaultInactivityTimeoutSeconds: settings.defaultInactivityTimeoutSeconds,
      removeRuntimeOnStop: settings.removeRuntimeOnStop,
      maxApkUploadSizeMb: settings.maxApkUploadSizeMb,
      services: settings.services,
    };
  }

  private defaultFeatureFlags(): PersistedFeatureFlags {
    const values = defaultRuntimeFeatureFlagValues((key) =>
      this.config.get(key),
    );
    return { revision: 0, values };
  }

  private normalizeFeatureFlags(
    value: Partial<PersistedFeatureFlags> | undefined,
    defaults: PersistedFeatureFlags,
  ): PersistedFeatureFlags {
    const values = { ...defaults.values };
    for (const definition of featureFlagDefinitions) {
      if (definition.control !== 'runtime') continue;
      const stored = value?.values?.[definition.key];
      if (typeof stored === 'boolean') values[definition.key] = stored;
    }
    const revision = Number.isSafeInteger(value?.revision)
      ? Math.max(0, Number(value?.revision))
      : defaults.revision;
    return { revision, values };
  }

  private settingsPath() {
    return this.config.getOrThrow<string>('app.settingsPath');
  }

  private normalizeRegistry(value?: string | null) {
    const normalized = value?.trim().replace(/\/+$/, '') ?? '';
    return normalized.length > 0 ? normalized : null;
  }

  private defaultServices(): OptionalServicesSettingsDto {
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

  private normalizeServices(
    value: Partial<OptionalServicesSettingsDto> | undefined,
    defaults: OptionalServicesSettingsDto,
  ): OptionalServicesSettingsDto {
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
    value: Partial<OcrServiceSettingsDto> | undefined,
    defaults: OcrServiceSettingsDto,
  ): OcrServiceSettingsDto {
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
    value: Partial<OptionalServiceSettingsDto> | undefined,
    defaults: OptionalServiceSettingsDto,
    endpointKind: 'http' | 'plain',
  ): OptionalServiceSettingsDto {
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
