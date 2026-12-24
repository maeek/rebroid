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
import {
  ApiBody,
  ApiCreatedResponse,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { supportedGappsAndroidVersions } from '@rebroid/core/android/redroid-runtime';
import {
  createImageBuildRecipeSchema,
  gappsBuildPresetsSchema,
  gappsCacheClearSchema,
  imageBuildContextFileRemovalSchema,
  imageBuildContextFileSchema,
  imageBuildContextUploadQuerySchema,
  imageBuildJobSchema,
  imageBuildRecipeSchema,
  imagePullSchema,
  latestImageBuildQuerySchema,
  latestImageBuildSchema,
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
import { z } from 'zod';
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

@ApiTags('platform-container-images')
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
  @ApiOperation({ summary: 'Start an image pull and return its job.' })
  @ApiCreatedResponse({ standardSchema: imagePullSchema })
  startPull(
    @Body({ schema: pullImageSchema }) dto: PullImage,
  ): Promise<ImagePull> {
    return this.pulls.start(dto);
  }

  @Get('pulls/:id')
  @RequiresFeature('feature.docker')
  @ApiOperation({ summary: 'Read the phase of an image pull.' })
  @ApiOkResponse({ standardSchema: imagePullSchema })
  getPull(@Param('id', ParseUUIDPipe) id: string): ImagePull {
    return this.pulls.get(id);
  }

  @Get('build-context')
  @RequiresFeature('feature.image-builder')
  @ApiOperation({ summary: 'List uploaded image build context files.' })
  @ApiOkResponse({ standardSchema: z.array(imageBuildContextFileSchema) })
  async listBuildContextFiles(): Promise<ImageBuildContextFile[]> {
    return (await this.buildContext.listFiles()).map(presentBuildContextFile);
  }

  @Post('build-context')
  @RequiresFeature('feature.image-builder')
  @ApiOperation({ summary: 'Upload one image build context file.' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiCreatedResponse({ standardSchema: imageBuildContextFileSchema })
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
  @ApiOperation({ summary: 'Remove one uploaded image build context file.' })
  @ApiOkResponse({ standardSchema: imageBuildContextFileRemovalSchema })
  removeBuildContextFile(
    @Param('id') id: string,
  ): Promise<ImageBuildContextFileRemoval> {
    return this.buildContext.removeFile(id);
  }

  @Get('recipes')
  @RequiresFeature('feature.image-builder')
  @ApiOperation({ summary: 'List saved image build recipes.' })
  @ApiOkResponse({ standardSchema: z.array(imageBuildRecipeSchema) })
  async listRecipes(): Promise<ImageBuildRecipe[]> {
    return (await this.recipes.list()).map(presentBuildRecipe);
  }

  @Post('recipes')
  @RequiresFeature('feature.image-builder')
  @ApiOperation({ summary: 'Create an image build recipe.' })
  @ApiCreatedResponse({ standardSchema: imageBuildRecipeSchema })
  async createRecipe(
    @Body({ schema: createImageBuildRecipeSchema }) dto: CreateImageBuildRecipe,
  ): Promise<ImageBuildRecipe> {
    return presentBuildRecipe(await this.recipes.create(dto));
  }

  @Get('builds')
  @ApiOperation({ summary: 'List recent image build jobs.' })
  @ApiOkResponse({ standardSchema: z.array(imageBuildJobSchema) })
  async listBuilds(): Promise<ImageBuildJob[]> {
    return (await this.builder.listJobs()).map(presentBuildJob);
  }

  @Get('gapps-presets')
  @RequiresFeature('feature.image-builder')
  @ApiOperation({ summary: 'List managed ReDroid Google Play build presets.' })
  @ApiOkResponse({ standardSchema: gappsBuildPresetsSchema })
  listGappsPresets(): Promise<GappsBuildPresets> {
    return this.gappsPresets.list();
  }

  @Post('gapps-builds')
  @RequiresFeature('feature.image-builder')
  @ApiOperation({ summary: 'Queue a lightweight ReDroid GApps patch build.' })
  @ApiCreatedResponse({ standardSchema: imageBuildJobSchema })
  async startGappsBuild(
    @Body({ schema: startGappsBuildSchema }) dto: StartGappsBuild,
  ): Promise<ImageBuildJob> {
    return presentBuildJob(await this.gappsBuilder.startBuild(dto));
  }

  @Delete('gapps-cache/:androidVersion')
  @RequiresFeature('feature.image-builder')
  @ApiOperation({ summary: 'Clear the managed GApps package cache.' })
  @ApiParam({ name: 'androidVersion', enum: supportedGappsAndroidVersions })
  @ApiOkResponse({ standardSchema: gappsCacheClearSchema })
  clearGappsCache(
    @Param('androidVersion') androidVersion: string,
  ): Promise<GappsCacheClear> {
    return this.gappsBuilder.clearCache(androidVersion);
  }

  @Post('builds')
  @RequiresFeature('feature.image-builder')
  @ApiOperation({ summary: 'Start an image build job.' })
  @ApiCreatedResponse({ standardSchema: imageBuildJobSchema })
  async startBuild(
    @Body({ schema: startImageBuildSchema }) dto: StartImageBuild,
  ): Promise<ImageBuildJob> {
    return presentBuildJob(await this.builder.startBuild(dto));
  }

  @Get('builds/latest')
  @ApiOperation({ summary: 'Read the latest image build of one kind.' })
  @ApiOkResponse({ standardSchema: latestImageBuildSchema })
  async getLatestBuild(
    @Query({ schema: latestImageBuildQuerySchema })
    query: LatestImageBuildQuery,
  ): Promise<LatestImageBuild> {
    const job = await this.builder.findLatestJob(query.buildKind);
    return { job: job && presentBuildJob(job) };
  }

  @Get('builds/:id')
  @ApiOperation({ summary: 'Read an image build job.' })
  @ApiOkResponse({ standardSchema: imageBuildJobSchema })
  async getBuild(@Param('id') id: string): Promise<ImageBuildJob> {
    return presentBuildJob(await this.builder.getJob(id));
  }

  @Post('builds/:id/cancel')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel an image build job.' })
  @ApiOkResponse({ standardSchema: imageBuildJobSchema })
  async cancelBuild(@Param('id') id: string): Promise<ImageBuildJob> {
    return presentBuildJob(await this.builds.cancelBuild(id));
  }
}
