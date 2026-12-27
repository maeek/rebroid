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
  Put,
  Query,
} from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AndroidRenderingSettings } from '@rebroid/core/android/redroid-runtime';
import {
  aiModelCatalogProviderSchema,
  type AiProviderHealthQuery,
  aiProviderHealthQuerySchema,
  aiProviderHealthSchema,
  aiProviderModelDownloadSchema,
  aiProviderModelSchema,
  aiProviderRemoteModelSchema,
  aiProviderSchema,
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
  orchestratorSettingsSchema,
  type UpdateOrchestratorSettings,
  updateOrchestratorSettingsSchema,
} from '@rebroid/core/contracts/orchestrator-settings';
import { androidRenderingSettingsSchema } from '@rebroid/core/contracts/settings-forms';
import { z } from 'zod';
import { AiProviderSettingsService } from './ai-provider-settings.service';
import { SettingsService } from './settings.service';

@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly aiProviders: AiProviderSettingsService,
  ) {}

  @Get()
  @ApiOkResponse({ standardSchema: orchestratorSettingsSchema })
  getSettings() {
    return this.settings.getSettings();
  }

  @Patch()
  @ApiOkResponse({ standardSchema: orchestratorSettingsSchema })
  updateSettings(
    @Body({ schema: updateOrchestratorSettingsSchema })
    dto: UpdateOrchestratorSettings,
  ) {
    return this.settings.updateSettings(dto);
  }

  @Post('reset')
  @ApiOkResponse({ standardSchema: orchestratorSettingsSchema })
  resetSettings() {
    return this.settings.resetSettings();
  }

  @RequiresFeature('feature.android')
  @Get('android-rendering')
  @ApiOkResponse({ standardSchema: androidRenderingSettingsSchema })
  readAndroidRendering() {
    return this.settings.readAndroidRendering();
  }

  @RequiresFeature('feature.android')
  @Put('android-rendering')
  @ApiOkResponse({ standardSchema: androidRenderingSettingsSchema })
  updateAndroidRendering(
    @Body({ schema: androidRenderingSettingsSchema })
    dto: AndroidRenderingSettings,
  ) {
    return this.settings.updateAndroidRendering(dto);
  }

  @RequiresFeature('feature.ai')
  @Get('ai-providers')
  @ApiOkResponse({ standardSchema: z.array(aiProviderSchema) })
  listAiProviders() {
    return this.aiProviders.listProviders();
  }

  @RequiresFeature('feature.ai')
  @Post('ai-providers')
  @ApiOkResponse({ standardSchema: aiProviderSchema })
  createAiProvider(
    @Body({ schema: createAiProviderSchema }) dto: CreateAiProvider,
  ) {
    return this.aiProviders.createProvider(dto);
  }

  @RequiresFeature('feature.ai')
  @Post('ai-providers/health')
  @ApiOkResponse({ standardSchema: aiProviderHealthSchema })
  checkAiProviderCandidateHealth(
    @Body({ schema: checkAiProviderCandidateSchema }) dto: CreateAiProvider,
  ) {
    return this.aiProviders.checkCandidateHealth(dto);
  }

  @RequiresFeature('feature.ai')
  @Get('ai-providers/:providerId/health')
  @ApiOkResponse({ standardSchema: aiProviderHealthSchema })
  checkAiProviderHealth(
    @Param('providerId') providerId: string,
    @Query({ schema: aiProviderHealthQuerySchema })
    { modelId, role }: AiProviderHealthQuery,
  ) {
    return this.aiProviders.checkProviderHealth(providerId, modelId, role);
  }

  @RequiresFeature('feature.ai')
  @Get('ai-providers/:providerId/remote-models')
  @ApiOkResponse({ standardSchema: z.array(aiProviderRemoteModelSchema) })
  listAiProviderRemoteModels(@Param('providerId') providerId: string) {
    return this.aiProviders.listRemoteModels(providerId);
  }

  @RequiresFeature('feature.ai')
  @Patch('ai-providers/:providerId')
  @ApiOkResponse({ standardSchema: aiProviderSchema })
  updateAiProvider(
    @Param('providerId') providerId: string,
    @Body({ schema: updateAiProviderSchema }) dto: UpdateAiProvider,
  ) {
    return this.aiProviders.updateProvider(providerId, dto);
  }

  @RequiresFeature('feature.ai')
  @Delete('ai-providers/:providerId')
  @HttpCode(204)
  @ApiNoContentResponse()
  deleteAiProvider(@Param('providerId') providerId: string) {
    return this.aiProviders.deleteProvider(providerId);
  }

  @RequiresFeature('feature.ai')
  @Post('ai-providers/:providerId/models')
  @ApiOkResponse({ standardSchema: aiProviderModelSchema })
  createAiProviderModel(
    @Param('providerId') providerId: string,
    @Body({ schema: createAiProviderModelSchema }) dto: CreateAiProviderModel,
  ) {
    return this.aiProviders.createProviderModel(providerId, dto);
  }

  @RequiresFeature('feature.ai')
  @Post('ai-providers/:providerId/models/download')
  @ApiOkResponse({ standardSchema: aiProviderModelDownloadSchema })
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
  @ApiOkResponse({ standardSchema: z.array(aiProviderModelDownloadSchema) })
  listActiveAiProviderModelDownloads(@Param('providerId') providerId: string) {
    return this.aiProviders.listActiveProviderModelDownloads(providerId);
  }

  @RequiresFeature('feature.ai')
  @Get('ai-providers/:providerId/models/downloads/:downloadId')
  @ApiOkResponse({ standardSchema: aiProviderModelDownloadSchema })
  getAiProviderModelDownload(
    @Param('providerId') providerId: string,
    @Param('downloadId') downloadId: string,
  ) {
    return this.aiProviders.getProviderModelDownload(providerId, downloadId);
  }

  @RequiresFeature('feature.ai')
  @Patch('ai-providers/:providerId/models/:modelId')
  @ApiOkResponse({ standardSchema: aiProviderModelSchema })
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
  @ApiNoContentResponse()
  deleteAiProviderModel(
    @Param('providerId') providerId: string,
    @Param('modelId') modelId: string,
  ) {
    return this.aiProviders.deleteProviderModel(providerId, modelId);
  }

  @RequiresFeature('feature.ai')
  @Get('ai-model-catalog')
  @ApiOkResponse({ standardSchema: z.array(aiModelCatalogProviderSchema) })
  listAiModelCatalog() {
    return this.aiProviders.listEnabledModelCatalog();
  }
}
