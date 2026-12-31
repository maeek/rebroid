import { RequiresFeature } from '../feature-flags/feature-flags.guard';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  type AiProviderHealthQuery,
  aiProviderHealthQuerySchema,
  checkAiProviderCandidateSchema,
  type CreateAiProvider,
  type CreateAiProviderModel,
  createAiProviderModelSchema,
  createAiProviderSchema,
  type DownloadAiProviderModel,
  downloadAiProviderModelSchema,
  type UpdateAiProvider,
  type UpdateAiProviderModel,
  updateAiProviderModelSchema,
  updateAiProviderSchema,
} from '@rebroid/core/contracts/ai-providers';
import {
  type UpdateOrchestratorSettings,
  updateOrchestratorSettingsSchema,
} from '@rebroid/core/contracts/orchestrator-settings';
import { AiProviderSettingsService } from './ai-provider-settings.service';
import { SettingsService } from './settings.service';

@Controller('settings')
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly aiProviders: AiProviderSettingsService,
  ) {}

  @Get()
  getSettings() {
    return this.settings.getSettings();
  }

  @Patch()
  updateSettings(
    @Body({ schema: updateOrchestratorSettingsSchema })
    dto: UpdateOrchestratorSettings,
  ) {
    return this.settings.updateSettings(dto);
  }

  @Post('reset')
  resetSettings() {
    return this.settings.resetSettings();
  }

  @RequiresFeature('feature.ai')
  @Get('ai-providers')
  listAiProviders() {
    return this.aiProviders.listProviders();
  }

  @RequiresFeature('feature.ai')
  @Post('ai-providers')
  createAiProvider(
    @Body({ schema: createAiProviderSchema }) dto: CreateAiProvider,
  ) {
    return this.aiProviders.createProvider(dto);
  }

  @RequiresFeature('feature.ai')
  @Post('ai-providers/health')
  checkAiProviderCandidateHealth(
    @Body({ schema: checkAiProviderCandidateSchema }) dto: CreateAiProvider,
  ) {
    return this.aiProviders.checkCandidateHealth(dto);
  }

  @RequiresFeature('feature.ai')
  @Get('ai-providers/:providerId/health')
  checkAiProviderHealth(
    @Param('providerId') providerId: string,
    @Query({ schema: aiProviderHealthQuerySchema })
    { modelId, role }: AiProviderHealthQuery,
  ) {
    return this.aiProviders.checkProviderHealth(providerId, modelId, role);
  }

  @RequiresFeature('feature.ai')
  @Get('ai-providers/:providerId/remote-models')
  listAiProviderRemoteModels(@Param('providerId') providerId: string) {
    return this.aiProviders.listRemoteModels(providerId);
  }

  @RequiresFeature('feature.ai')
  @Patch('ai-providers/:providerId')
  updateAiProvider(
    @Param('providerId') providerId: string,
    @Body({ schema: updateAiProviderSchema }) dto: UpdateAiProvider,
  ) {
    return this.aiProviders.updateProvider(providerId, dto);
  }

  @RequiresFeature('feature.ai')
  @Delete('ai-providers/:providerId')
  @HttpCode(204)
  deleteAiProvider(@Param('providerId') providerId: string) {
    return this.aiProviders.deleteProvider(providerId);
  }

  @RequiresFeature('feature.ai')
  @Post('ai-providers/:providerId/models')
  createAiProviderModel(
    @Param('providerId') providerId: string,
    @Body({ schema: createAiProviderModelSchema }) dto: CreateAiProviderModel,
  ) {
    return this.aiProviders.createProviderModel(providerId, dto);
  }

  @RequiresFeature('feature.ai')
  @Post('ai-providers/:providerId/models/download')
  downloadAiProviderModel(
    @Param('providerId') providerId: string,
    @Body({ schema: downloadAiProviderModelSchema })
    dto: DownloadAiProviderModel,
  ) {
    return this.aiProviders.downloadProviderModel(
      providerId,
      dto.modelId,
      dto.label,
    );
  }

  @RequiresFeature('feature.ai')
  @Get('ai-providers/:providerId/models/downloads')
  listActiveAiProviderModelDownloads(@Param('providerId') providerId: string) {
    return this.aiProviders.listActiveProviderModelDownloads(providerId);
  }

  @RequiresFeature('feature.ai')
  @Get('ai-providers/:providerId/models/downloads/:downloadId')
  getAiProviderModelDownload(
    @Param('providerId') providerId: string,
    @Param('downloadId') downloadId: string,
  ) {
    return this.aiProviders.getProviderModelDownload(providerId, downloadId);
  }

  @RequiresFeature('feature.ai')
  @Patch('ai-providers/:providerId/models/:modelId')
  updateAiProviderModel(
    @Param('providerId') providerId: string,
    @Param('modelId') modelId: string,
    @Body({ schema: updateAiProviderModelSchema }) dto: UpdateAiProviderModel,
  ) {
    return this.aiProviders.updateProviderModel(providerId, modelId, dto);
  }

  @RequiresFeature('feature.ai')
  @Delete('ai-providers/:providerId/models/:modelId')
  @HttpCode(204)
  deleteAiProviderModel(
    @Param('providerId') providerId: string,
    @Param('modelId') modelId: string,
  ) {
    return this.aiProviders.deleteProviderModel(providerId, modelId);
  }

  @RequiresFeature('feature.ai')
  @Get('ai-model-catalog')
  listAiModelCatalog() {
    return this.aiProviders.listEnabledModelCatalog();
  }
}
