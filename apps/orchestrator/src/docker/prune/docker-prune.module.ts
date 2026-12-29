import { Module } from '@nestjs/common';
import { DockerContainersModule } from '../containers/docker-containers.module';
import { DockerRebroidIdentityService } from '../containers/services/docker-rebroid-identity.service';
import { SettingsModule } from '../../settings/settings.module';
import { DOCKER_CLEAN_UP_SETTINGS } from '../contracts/docker-clean-up-settings.port';
import { ManagedRuntimesModule } from '../contracts/managed-runtimes.module';
import { DockerEngineModule } from '../engine/docker-engine.module';
import { DockerCleanUpSettingsService } from './services/docker-clean-up-settings.service';
import { DockerPlatformPruneService } from './services/docker-platform-prune.service';
import { DOCKER_PLATFORM_PRUNE } from '../contracts/docker-platform-prune.port';

@Module({
  imports: [
    DockerEngineModule,
    DockerContainersModule,
    ManagedRuntimesModule,
    SettingsModule,
  ],
  providers: [
    DockerRebroidIdentityService,
    DockerPlatformPruneService,
    DockerCleanUpSettingsService,
    {
      provide: DOCKER_CLEAN_UP_SETTINGS,
      useExisting: DockerCleanUpSettingsService,
    },
    { provide: DOCKER_PLATFORM_PRUNE, useExisting: DockerPlatformPruneService },
  ],
  exports: [DOCKER_CLEAN_UP_SETTINGS, DOCKER_PLATFORM_PRUNE],
})
export class DockerPruneModule {}
