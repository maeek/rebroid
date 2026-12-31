import { Module } from '@nestjs/common';
import { AI_PROVIDER_RESOLVER } from '../ai-provider/contracts/ai-provider-resolver.port';
import { AiProviderHealthService } from './ai-provider-health.service';
import { AiProviderModelDownloadService } from './ai-provider-model-download.service';
import { AiProviderSettingsService } from './ai-provider-settings.service';
import {
  CONTAINER_IMAGE_REGISTRY_SETTINGS,
  DOCKER_CLEAN_UP_SETTINGS_STORAGE,
  DOCKER_OPERATION_LIMIT_SETTINGS,
  EXTERNAL_DEVICE_SETTINGS,
  FEATURE_FLAG_SETTINGS,
  FIREWALL_SERVICE_SETTINGS,
  LOG_LEVEL_SETTINGS,
  METRIC_SETTINGS_STORAGE,
  OCR_SERVICE_SETTINGS,
  REMOTE_DESKTOP_SETTINGS,
  STORAGE_SETTINGS_STORAGE,
} from './contracts/settings-ports';
import { OrchestratorSettingsStore } from './orchestrator-settings-store';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';
import { MetricsModule } from '../metrics/metrics.module';

@Module({
  imports: [MetricsModule],
  controllers: [SettingsController],
  providers: [
    AiProviderHealthService,
    AiProviderModelDownloadService,
    AiProviderSettingsService,
    OrchestratorSettingsStore,
    SettingsService,
    { provide: AI_PROVIDER_RESOLVER, useExisting: AiProviderSettingsService },
    { provide: FEATURE_FLAG_SETTINGS, useExisting: OrchestratorSettingsStore },
    { provide: OCR_SERVICE_SETTINGS, useExisting: OrchestratorSettingsStore },
    { provide: EXTERNAL_DEVICE_SETTINGS, useExisting: SettingsService },
    { provide: DOCKER_OPERATION_LIMIT_SETTINGS, useExisting: SettingsService },
    { provide: LOG_LEVEL_SETTINGS, useExisting: SettingsService },
    { provide: METRIC_SETTINGS_STORAGE, useExisting: SettingsService },
    { provide: REMOTE_DESKTOP_SETTINGS, useExisting: SettingsService },
    { provide: STORAGE_SETTINGS_STORAGE, useExisting: SettingsService },
    {
      provide: DOCKER_CLEAN_UP_SETTINGS_STORAGE,
      useExisting: SettingsService,
    },
    {
      provide: CONTAINER_IMAGE_REGISTRY_SETTINGS,
      useExisting: SettingsService,
    },
    {
      provide: FIREWALL_SERVICE_SETTINGS,
      useExisting: OrchestratorSettingsStore,
    },
  ],
  exports: [
    AI_PROVIDER_RESOLVER,
    CONTAINER_IMAGE_REGISTRY_SETTINGS,
    DOCKER_CLEAN_UP_SETTINGS_STORAGE,
    DOCKER_OPERATION_LIMIT_SETTINGS,
    EXTERNAL_DEVICE_SETTINGS,
    FEATURE_FLAG_SETTINGS,
    FIREWALL_SERVICE_SETTINGS,
    LOG_LEVEL_SETTINGS,
    METRIC_SETTINGS_STORAGE,
    REMOTE_DESKTOP_SETTINGS,
    STORAGE_SETTINGS_STORAGE,
    OCR_SERVICE_SETTINGS,
    SettingsService,
  ],
})
export class SettingsModule {}
