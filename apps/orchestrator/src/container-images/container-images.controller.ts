import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import {
  createImageBuildRecipeSchema,
  imageBuildContextUploadQuerySchema,
  latestImageBuildQuerySchema,
  pullImageSchema,
  startGappsBuildSchema,
  startImageBuildSchema,
  type CreateImageBuildRecipe,
  type GappsBuildPresets,
  type GappsCacheClear,
  type ImageBuildContextFile,
  type ImageBuildContextFileRemoval,
  type ImageBuildContextUploadQuery,
  type ImageBuildJob,
  type ImageBuildRecipe,
  type ImagePull,
  type LatestImageBuild,
  type LatestImageBuildQuery,
  type PullImage,
  type StartGappsBuild,
  type StartImageBuild,
} from '@rebroid/core/contracts/container-images';
import { ByApiToken } from '../common/by-api-token.decorator';
import { JobStarter } from '../job-log/job-starter.decorator';
import { RequiresFeature } from '../feature-flags/feature-flags.guard';
import {
  presentBuildContextFile,
  presentBuildJob,
  presentBuildRecipe,
} from './presentation/container-image-presenter';
import { ContainerImageBuildContextService } from './services/container-image-build-context.service';
import { ContainerImageBuildLifecycleService } from './services/container-image-build-lifecycle.service';
import { ContainerImageBuilderService } from './services/container-image-builder.service';
import { ContainerImageGappsBuilderService } from './services/container-image-gapps-builder.service';
import { ContainerImageGappsPresetService } from './services/container-image-gapps-preset.service';
import { ContainerImagePullService } from './services/container-image-pull.service';
import { ContainerImageRecipeService } from './services/container-image-recipe.service';

@Controller('platform/container-images')
export class ContainerImagesController {
  constructor(
    private readonly pulls: ContainerImagePullService,
    private readonly recipes: ContainerImageRecipeService,
    private readonly buildContext: ContainerImageBuildContextService,
    private readonly builder: ContainerImageBuilderService,
    private readonly gappsBuilder: ContainerImageGappsBuilderService,
    private readonly gappsPresets: ContainerImageGappsPresetService,
    private readonly builds: ContainerImageBuildLifecycleService,
  ) {}

  @Post('pulls')
  @RequiresFeature('feature.docker')
  startPull(
    @Body({ schema: pullImageSchema }) dto: PullImage,
    @ByApiToken() byApiToken: boolean,
    @JobStarter() startedByUserId?: string,
  ): Promise<ImagePull> {
    return this.pulls.start(dto, { startedByUserId, byApiToken });
  }

  @Get('pulls/:id')
  @RequiresFeature('feature.docker')
  getPull(@Param('id', ParseUUIDPipe) id: string): ImagePull {
    return this.pulls.get(id);
  }

  @Get('build-context')
  @RequiresFeature('feature.image-builder')
  async listBuildContextFiles(): Promise<ImageBuildContextFile[]> {
    return (await this.buildContext.listFiles()).map(presentBuildContextFile);
  }

  @Post('build-context')
  @RequiresFeature('feature.image-builder')
  async uploadBuildContextFile(
    @Req() request: FastifyRequest,
    @Query({ schema: imageBuildContextUploadQuerySchema })
    query: ImageBuildContextUploadQuery,
  ): Promise<ImageBuildContextFile> {
    return presentBuildContextFile(
      await this.buildContext.consumeUpload(request.raw, query.contextPath),
    );
  }

  @Delete('build-context/:id')
  @RequiresFeature('feature.image-builder')
  removeBuildContextFile(
    @Param('id') id: string,
  ): Promise<ImageBuildContextFileRemoval> {
    return this.buildContext.removeFile(id);
  }

  @Get('recipes')
  @RequiresFeature('feature.image-builder')
  async listRecipes(): Promise<ImageBuildRecipe[]> {
    return (await this.recipes.list()).map(presentBuildRecipe);
  }

  @Post('recipes')
  @RequiresFeature('feature.image-builder')
  async createRecipe(
    @Body({ schema: createImageBuildRecipeSchema }) dto: CreateImageBuildRecipe,
  ): Promise<ImageBuildRecipe> {
    return presentBuildRecipe(await this.recipes.create(dto));
  }

  @Get('gapps-presets')
  @RequiresFeature('feature.image-builder')
  listGappsPresets(): Promise<GappsBuildPresets> {
    return this.gappsPresets.list();
  }

  @Post('gapps-builds')
  @RequiresFeature('feature.image-builder')
  async startGappsBuild(
    @Body({ schema: startGappsBuildSchema }) dto: StartGappsBuild,
    @ByApiToken() byApiToken: boolean,
  ): Promise<ImageBuildJob> {
    return presentBuildJob(
      await this.gappsBuilder.startBuild(dto, { byApiToken }),
    );
  }

  @Delete('gapps-cache/:androidVersion')
  @RequiresFeature('feature.image-builder')
  clearGappsCache(
    @Param('androidVersion') androidVersion: string,
  ): Promise<GappsCacheClear> {
    return this.gappsBuilder.clearCache(androidVersion);
  }

  @Post('builds')
  @RequiresFeature('feature.image-builder')
  async startBuild(
    @Body({ schema: startImageBuildSchema }) dto: StartImageBuild,
  ): Promise<ImageBuildJob> {
    return presentBuildJob(await this.builder.startBuild(dto));
  }

  @Get('builds/latest')
  async getLatestBuild(
    @Query({ schema: latestImageBuildQuerySchema })
    query: LatestImageBuildQuery,
  ): Promise<LatestImageBuild> {
    const job = await this.builder.findLatestJob(query.buildKind);
    return { job: job && presentBuildJob(job) };
  }

  @Get('builds/:id')
  async getBuild(@Param('id') id: string): Promise<ImageBuildJob> {
    return presentBuildJob(await this.builder.getJob(id));
  }

  @Post('builds/:id/cancel')
  @HttpCode(200)
  async cancelBuild(@Param('id') id: string): Promise<ImageBuildJob> {
    return presentBuildJob(await this.builds.cancelBuild(id));
  }
}
