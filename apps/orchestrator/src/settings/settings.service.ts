import { ConflictException, Injectable } from '@nestjs/common';
import type { ExternalDeviceTrustPolicy } from '@rebroid/core/android/android-device';
import type { DockerOperationLimits } from '../docker/contracts/docker-operation-limits';
import type { SavedLogLevels } from './contracts/settings-ports';
import { asRecord } from '../common/object-record';
import type { AutomationAiProviderModelRole } from '../ai-provider/contracts/ai-provider';
import { AiProviderSettingsService } from './ai-provider-settings.service';
import { OrchestratorSettingsDto } from './dto/orchestrator-settings.dto';
import { OrchestratorSettingsStore } from './orchestrator-settings-store';
import { UpdateOrchestratorSettingsDto } from './dto/update-orchestrator-settings.dto';
import type { AndroidRenderingSettingsDto } from './dto/android-rendering-settings.dto';
import type {
  CreateAutomationAiProviderDto,
  CreateAutomationAiProviderModelDto,
  UpdateAutomationAiProviderDto,
  UpdateAutomationAiProviderModelDto,
} from './dto/automation-ai-provider.dto';

@Injectable()
export class SettingsService {
  constructor(
    private readonly store: OrchestratorSettingsStore,
    private readonly aiProviders: AiProviderSettingsService,
  ) {}

  async getSettings(): Promise<OrchestratorSettingsDto> {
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

  async updateAndroidRendering(androidRendering: AndroidRenderingSettingsDto) {
    const updated = await this.store.updateSettings((current) => ({
      ...current,
      androidRendering,
    }));
    return updated.androidRendering;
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

  async updateSettings(dto: UpdateOrchestratorSettingsDto) {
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

  listAiProviders() {
    return this.aiProviders.listProviders();
  }

  listEnabledAiModelCatalog() {
    return this.aiProviders.listEnabledModelCatalog();
  }

  checkAiProviderHealth(
    providerId: string,
    modelId?: string,
    role?: AutomationAiProviderModelRole,
  ) {
    return this.aiProviders.checkProviderHealth(providerId, modelId, role);
  }

  checkAiProviderCandidateHealth(dto: CreateAutomationAiProviderDto) {
    return this.aiProviders.checkCandidateHealth(dto);
  }

  listAiProviderRemoteModels(providerId: string) {
    return this.aiProviders.listRemoteModels(providerId);
  }

  createAiProvider(dto: CreateAutomationAiProviderDto) {
    return this.aiProviders.createProvider(dto);
  }

  updateAiProvider(providerId: string, dto: UpdateAutomationAiProviderDto) {
    return this.aiProviders.updateProvider(providerId, dto);
  }

  deleteAiProvider(providerId: string) {
    return this.aiProviders.deleteProvider(providerId);
  }

  createAiProviderModel(
    providerId: string,
    dto: CreateAutomationAiProviderModelDto,
  ) {
    return this.aiProviders.createProviderModel(providerId, dto);
  }

  updateAiProviderModel(
    providerId: string,
    modelId: string,
    dto: UpdateAutomationAiProviderModelDto,
  ) {
    return this.aiProviders.updateProviderModel(providerId, modelId, dto);
  }

  deleteAiProviderModel(providerId: string, modelId: string) {
    return this.aiProviders.deleteProviderModel(providerId, modelId);
  }

  downloadAiProviderModel(providerId: string, modelId: string, label?: string) {
    return this.aiProviders.downloadProviderModel(providerId, modelId, label);
  }

  listActiveAiProviderModelDownloads(providerId: string) {
    return this.aiProviders.listActiveProviderModelDownloads(providerId);
  }

  getAiProviderModelDownload(providerId: string, downloadId: string) {
    return this.aiProviders.getProviderModelDownload(providerId, downloadId);
  }
}
