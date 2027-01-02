import { Inject, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  LOCAL_ENGINE,
  type LocalEnginePort,
} from '../docker/contracts/local-engine.port';
import { DockerModule } from '../docker/docker.module';
import { ImageRegistryModule } from '../docker-maintenance/registry/image-registry.module';
import { ApkModule } from '../apk/apk.module';
import { ScheduledTaskActionsModule } from '../scheduled-tasks/scheduled-task-actions.module';
import { SettingsModule } from '../settings/settings.module';
import { ContainerImagesController } from './container-images.controller';
import { BUILD_FILE_BACKUP_SOURCE } from './contracts/build-file-backup-source.port';
import { CONTAINER_IMAGE_BUILD_MAINTENANCE } from './contracts/container-image-build-maintenance.port';
import { ContainerImageBuildContextFile } from './entities/container-image-build-context-file.entity';
import { ContainerImageBuildJob } from './entities/container-image-build-job.entity';
import { ContainerImageBuildRecipe } from './entities/container-image-build-recipe.entity';
import { ContainerImageBuilderService } from './services/container-image-builder.service';
import { ContainerImageBuildArchiveService } from './services/container-image-build-archive.service';
import { ContainerImageBuildContextService } from './services/container-image-build-context.service';
import { ContainerImageBuildJobService } from './services/container-image-build-job.service';
import { ContainerImageBuildLifecycleService } from './services/container-image-build-lifecycle.service';
import { ContainerImageBuildMaintenanceService } from './services/container-image-build-maintenance.service';
import { ContainerImagePullService } from './services/container-image-pull.service';
import { ContainerImagesScheduledTaskActions } from './services/container-images-scheduled-task-actions';
import { ContainerImageRecipeService } from './services/container-image-recipe.service';
import { ContainerImageGappsBuilderService } from './services/container-image-gapps-builder.service';
import { ContainerImageGappsCacheService } from './services/container-image-gapps-cache.service';
import { ContainerImageGappsPackageService } from './services/container-image-gapps-package.service';
import { ContainerImageGappsPresetService } from './services/container-image-gapps-preset.service';
import { ContainerImageGappsSourceService } from './services/container-image-gapps-source.service';
import { ContainerImageGappsWorkerService } from './services/container-image-gapps-worker.service';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { JobLogModule } from '../job-log/job-log.module';

@Module({
  imports: [
    JobLogModule,
    DockerModule,
    ImageRegistryModule,
    ApkModule,
    SettingsModule,
    FeatureFlagsModule,
    ScheduledTaskActionsModule,
    TypeOrmModule.forFeature([
      ContainerImageBuildContextFile,
      ContainerImageBuildJob,
      ContainerImageBuildRecipe,
    ]),
  ],
  controllers: [ContainerImagesController],
  providers: [
    ContainerImagesScheduledTaskActions,
    ContainerImageBuilderService,
    ContainerImageBuildArchiveService,
    ContainerImageBuildContextService,
    ContainerImageBuildJobService,
    ContainerImageBuildLifecycleService,
    ContainerImageBuildMaintenanceService,
    {
      provide: CONTAINER_IMAGE_BUILD_MAINTENANCE,
      useExisting: ContainerImageBuildMaintenanceService,
    },
    {
      provide: BUILD_FILE_BACKUP_SOURCE,
      useExisting: ContainerImageBuildContextService,
    },
    ContainerImageRecipeService,
    ContainerImagePullService,
    ContainerImageGappsBuilderService,
    ContainerImageGappsCacheService,
    ContainerImageGappsPackageService,
    ContainerImageGappsPresetService,
    ContainerImageGappsSourceService,
    ContainerImageGappsWorkerService,
  ],
  exports: [CONTAINER_IMAGE_BUILD_MAINTENANCE, BUILD_FILE_BACKUP_SOURCE],
})
export class ContainerImagesModule {
  constructor(
    features: FeatureFlagsService,
    @Inject(LOCAL_ENGINE) localEngine: LocalEnginePort,
  ) {
    // Builds run on the engine of this server, so Docker through an agent is not enough.
    features.registerSupportProbe({
      features: ['feature.image-builder'],
      probe: () => localEngine.requirement(),
    });
  }
}
