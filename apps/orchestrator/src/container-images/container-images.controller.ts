import {
  Body,
  Controller,
  Delete,
  Get,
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
import {
  CreateContainerImageRecipeDto,
  LatestContainerImageBuildDto,
  LatestContainerImageBuildQueryDto,
  StartContainerImageBuildDto,
} from './dto/container-image-build.dto';
import { ContainerImagePullJobDto } from './dto/container-image-pull-job.dto';
import { PullContainerImageDto } from './dto/pull-container-image.dto';
import { UploadContainerImageContextFileDto } from './dto/upload-container-image-context-file.dto';
import { ContainerImageBuildContextFile } from './entities/container-image-build-context-file.entity';
import { ContainerImageBuildJob } from './entities/container-image-build-job.entity';
import { ContainerImageBuildRecipe } from './entities/container-image-build-recipe.entity';
import { ContainerImageBuilderService } from './services/container-image-builder.service';
import { ContainerImageBuildContextService } from './services/container-image-build-context.service';
import { ContainerImageBuildLifecycleService } from './services/container-image-build-lifecycle.service';
import { ContainerImageRecipeService } from './services/container-image-recipe.service';
import {
  GappsBuildPresetsResponseDto,
  StartGappsBuildDto,
} from './dto/gapps-build.dto';
import { supportedGappsAndroidVersions } from '@rebroid/core/android/redroid-runtime';
import { ContainerImageGappsBuilderService } from './services/container-image-gapps-builder.service';
import { ContainerImageGappsPresetService } from './services/container-image-gapps-preset.service';
import { ContainerImagePullService } from './services/container-image-pull.service';
import { RequiresFeature } from '../feature-flags/feature-flags.guard';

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

  @Post('pull')
  @RequiresFeature('feature.docker')
  @ApiOperation({ summary: 'Pull or update an image.' })
  @ApiCreatedResponse({
    schema: {
      example: {
        image: 'redroid/redroid:14.0.0-latest',
        status: 'pulled',
      },
    },
  })
  pull(@Body() dto: PullContainerImageDto) {
    return this.pulls.pull(dto.image);
  }

  @Post('pulls')
  @RequiresFeature('feature.docker')
  @ApiOperation({ summary: 'Start an image pull and return its job.' })
  @ApiCreatedResponse({ type: ContainerImagePullJobDto })
  startPull(@Body() dto: PullContainerImageDto) {
    return this.pulls.start(dto.image);
  }

  @Get('pulls/:id')
  @RequiresFeature('feature.docker')
  @ApiOperation({ summary: 'Read the phase of an image pull.' })
  @ApiOkResponse({ type: ContainerImagePullJobDto })
  getPull(@Param('id', ParseUUIDPipe) id: string) {
    return this.pulls.get(id);
  }

  @Get('build-context')
  @RequiresFeature('feature.image-builder')
  @ApiOperation({ summary: 'List uploaded image build context files.' })
  @ApiOkResponse({ type: ContainerImageBuildContextFile, isArray: true })
  listBuildContextFiles() {
    return this.buildContext.listFiles();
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
  @ApiCreatedResponse({ type: ContainerImageBuildContextFile })
  uploadBuildContextFile(
    @Req() request: FastifyRequest,
    @Query() query: UploadContainerImageContextFileDto,
  ) {
    return this.buildContext.consumeUpload(request.raw, query.contextPath);
  }

  @Delete('build-context/:id')
  @RequiresFeature('feature.image-builder')
  @ApiOperation({ summary: 'Remove one uploaded image build context file.' })
  removeBuildContextFile(@Param('id') id: string) {
    return this.buildContext.removeFile(id);
  }

  @Get('recipes')
  @RequiresFeature('feature.image-builder')
  @ApiOperation({ summary: 'List saved image build recipes.' })
  @ApiOkResponse({ type: ContainerImageBuildRecipe, isArray: true })
  listRecipes() {
    return this.recipes.list();
  }

  @Post('recipes')
  @RequiresFeature('feature.image-builder')
  @ApiOperation({ summary: 'Create an image build recipe.' })
  @ApiCreatedResponse({ type: ContainerImageBuildRecipe })
  createRecipe(@Body() dto: CreateContainerImageRecipeDto) {
    return this.recipes.create(dto);
  }

  @Get('builds')
  @ApiOperation({ summary: 'List recent image build jobs.' })
  @ApiOkResponse({ type: ContainerImageBuildJob, isArray: true })
  listBuilds() {
    return this.builder.listJobs();
  }

  @Get('gapps-presets')
  @RequiresFeature('feature.image-builder')
  @ApiOperation({ summary: 'List managed ReDroid Google Play build presets.' })
  @ApiOkResponse({ type: GappsBuildPresetsResponseDto })
  listGappsPresets() {
    return this.gappsPresets.list();
  }

  @Post('gapps-builds')
  @RequiresFeature('feature.image-builder')
  @ApiOperation({ summary: 'Queue a lightweight ReDroid GApps patch build.' })
  @ApiCreatedResponse({ type: ContainerImageBuildJob })
  startGappsBuild(@Body() dto: StartGappsBuildDto) {
    return this.gappsBuilder.startBuild(dto);
  }

  @Delete('gapps-cache/:androidVersion')
  @RequiresFeature('feature.image-builder')
  @ApiOperation({ summary: 'Clear the managed GApps package cache.' })
  @ApiParam({ name: 'androidVersion', enum: supportedGappsAndroidVersions })
  clearGappsCache(@Param('androidVersion') androidVersion: string) {
    return this.gappsBuilder.clearCache(androidVersion);
  }

  @Post('builds')
  @RequiresFeature('feature.image-builder')
  @ApiOperation({ summary: 'Start an image build job.' })
  @ApiCreatedResponse({ type: ContainerImageBuildJob })
  startBuild(@Body() dto: StartContainerImageBuildDto) {
    return this.builder.startBuild(dto);
  }

  @Get('builds/latest')
  @ApiOperation({ summary: 'Read the latest image build of one kind.' })
  @ApiOkResponse({ type: LatestContainerImageBuildDto })
  async getLatestBuild(
    @Query() query: LatestContainerImageBuildQueryDto,
  ): Promise<LatestContainerImageBuildDto> {
    return { job: await this.builder.findLatestJob(query.buildKind) };
  }

  @Get('builds/:id')
  @ApiOperation({ summary: 'Read an image build job.' })
  @ApiOkResponse({ type: ContainerImageBuildJob })
  getBuild(@Param('id') id: string) {
    return this.builder.getJob(id);
  }

  @Post('builds/:id/cancel')
  @ApiOperation({ summary: 'Cancel an image build job.' })
  @ApiOkResponse({ type: ContainerImageBuildJob })
  cancelBuild(@Param('id') id: string) {
    return this.builds.cancelBuild(id);
  }
}
