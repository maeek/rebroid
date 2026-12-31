import { ConflictException, Injectable } from '@nestjs/common';
import type { ExternalDeviceTrustPolicy } from '@rebroid/core/android/android-device';
import type { DockerCleanUpSettings } from '@rebroid/core/contracts/docker-clean-up';
import type { MetricSettings } from '@rebroid/core/contracts/metrics';
import type { RemoteDesktopSettings } from '@rebroid/core/contracts/remote-desktops';
import type { StorageSettings } from '@rebroid/core/contracts/storage';
import type {
  OrchestratorSettings,
  UpdateOrchestratorSettings,
} from '@rebroid/core/contracts/orchestrator-settings';
import type { DockerOperationLimits } from '../docker/contracts/docker-operation-limits';
import type { SavedLogLevels } from './contracts/settings-ports';
import { asRecord } from '../common/object-record';
import { OrchestratorSettingsStore } from './orchestrator-settings-store';

@Injectable()
export class SettingsService {
  constructor(private readonly store: OrchestratorSettingsStore) {}

  async getSettings(): Promise<OrchestratorSettings> {
    return this.store.toPublicSettings(await this.store.getStoredSettings());
  }

  async readExternalAdbTcpPolicy() {
    return (await this.store.getStoredSettings()).externalAdbTcpPolicy;
  }

  async updateExternalAdbTcpPolicy(revision: number, endpoints: string[]) {
    const updated = await this.store.updateSettings((current) => {
      if ((current.externalAdbTcpPolicy?.revision ?? 0) !== revision)
        throw new ConflictException(
          'The allowed endpoints changed. Reload before saving.',
        );
      return {
        ...current,
        externalAdbTcpPolicy: {
          revision: revision + 1,
          endpoints: [...new Set(endpoints)],
        },
      };
    });
    return updated.externalAdbTcpPolicy!;
  }

  async readExternalDeviceTrustPolicy() {
    return (await this.store.getStoredSettings()).externalDeviceTrustPolicy;
  }

  async updateExternalDeviceTrustPolicy(policy: ExternalDeviceTrustPolicy) {
    const updated = await this.store.updateSettings((current) => ({
      ...current,
      externalDeviceTrustPolicy: { ...policy },
    }));
    return updated.externalDeviceTrustPolicy;
  }

  async readAndroidContainerSecurity() {
    return (await this.store.getStoredSettings()).androidContainerSecurity;
  }

  async readAndroidRendering() {
    return (await this.store.getStoredSettings()).androidRendering;
  }

  async updateDockerOperationLimits(limits: DockerOperationLimits) {
    await this.store.updateSettings((current) => ({
      ...current,
      dockerOperationLimits: { ...limits },
    }));
  }

  subscribeDockerOperationLimits(
    listener: (limits: DockerOperationLimits | undefined) => void,
  ) {
    return this.store.subscribeWithCurrent((settings) =>
      listener(settings.dockerOperationLimits),
    );
  }

  async updateMetricSettings(metrics: MetricSettings) {
    await this.store.updateSettings((current) => ({
      ...current,
      metrics: { ...metrics },
    }));
  }

  subscribeMetricSettings(
    listener: (settings: MetricSettings | undefined) => void,
  ) {
    return this.store.subscribeWithCurrent((settings) =>
      listener(settings.metrics),
    );
  }

  async updateDockerCleanUpSettings(dockerCleanUp: DockerCleanUpSettings) {
    await this.store.updateSettings((current) => ({
      ...current,
      dockerCleanUp,
    }));
  }

  subscribeDockerCleanUpSettings(
    listener: (settings: DockerCleanUpSettings | undefined) => void,
  ) {
    return this.store.subscribeWithCurrent((settings) =>
      listener(settings.dockerCleanUp),
    );
  }

  async readRemoteDesktopSettings() {
    return (await this.store.getStoredSettings()).remoteDesktops;
  }

  async updateRemoteDesktopSettings(remoteDesktops: RemoteDesktopSettings) {
    const updated = await this.store.updateSettings((current) => ({
      ...current,
      remoteDesktops,
    }));
    return updated.remoteDesktops;
  }

  async updateStorageSettings(storage: StorageSettings) {
    await this.store.updateSettings((current) => ({
      ...current,
      storage: { ...storage },
    }));
  }

  subscribeStorageSettings(
    listener: (settings: StorageSettings | undefined) => void,
  ) {
    return this.store.subscribeWithCurrent((settings) =>
      listener(settings.storage),
    );
  }

  async updateLogLevels(levels: SavedLogLevels) {
    await this.store.updateSettings((current) => ({
      ...current,
      logLevels: { ...current.logLevels, ...levels },
    }));
  }

  subscribeLogLevels(listener: (levels: SavedLogLevels) => void) {
    return this.store.subscribeWithCurrent((settings) =>
      listener(settings.logLevels ?? {}),
    );
  }

  subscribeDiagnosticInputs(listener: () => void) {
    let previous: string | undefined;
    return this.store.subscribe(({ services, featureFlags }) => {
      const flags = asRecord(asRecord(featureFlags)?.values);
      const current = JSON.stringify([
        services.firewall,
        services.ocr,
        flags?.['feature.firewall'],
        flags?.['feature.ocr'],
      ]);
      if (current === previous) return;
      previous = current;
      listener();
    });
  }

  async updateSettings(dto: UpdateOrchestratorSettings) {
    const updated = await this.store.updateSettings((current) => ({
      ...current,
      ...dto,
      androidRendering: dto.androidRendering ?? current.androidRendering,
      removeRuntimeOnStop:
        dto.removeRuntimeOnStop ?? current.removeRuntimeOnStop,
      services: {
        ocr: dto.services?.ocr ?? current.services.ocr,
        firewall: dto.services?.firewall ?? current.services.firewall,
      },
    }));
    return this.store.toPublicSettings(updated);
  }

  async resetSettings() {
    const defaults = this.store.defaults();
    const updated = await this.store.updateSettings((current) => ({
      ...current,
      defaultContainerImage: defaults.defaultContainerImage,
      dockerImageRegistry: defaults.dockerImageRegistry,
      defaultInactivityTimeoutSeconds: defaults.defaultInactivityTimeoutSeconds,
      maxApkUploadSizeMb: defaults.maxApkUploadSizeMb,
      services: defaults.services,
      removeRuntimeOnStop: defaults.removeRuntimeOnStop,
    }));
    return this.store.toPublicSettings(updated);
  }

  async getMaxApkUploadBytes() {
    const settings = await this.getSettings();
    return settings.maxApkUploadSizeMb * 1024 * 1024;
  }
}
