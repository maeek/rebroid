import { Module } from '@nestjs/common';
import { DockerContainersModule } from '../containers/docker-containers.module';
import { DockerRebroidIdentityService } from '../containers/services/docker-rebroid-identity.service';
import { SettingsModule } from '../../settings/settings.module';
import { DOCKER_CLEAN_UP_SETTINGS } from '../contracts/docker-clean-up-settings.port';
import { ManagedRuntimesModule } from '../contracts/managed-runtimes.module';
import { DockerEngineModule } from '../engine/docker-engine.module';
import { DockerCleanUpSettingsService } from './services/docker-clean-up-settings.service';
import { DockerCleanUpHostsService } from './services/docker-clean-up-hosts.service';
import { DockerPlatformPruneService } from './services/docker-platform-prune.service';
import { DOCKER_CLEAN_UP_HOSTS } from '../contracts/docker-platform-prune.port';
import { DockerHostsModule } from '../hosts/docker-hosts.module';

@Module({
  imports: [
    DockerEngineModule,
    DockerContainersModule,
    DockerHostsModule,
    ManagedRuntimesModule,
    SettingsModule,
  ],
  providers: [
    DockerRebroidIdentityService,
    DockerPlatformPruneService,
    DockerCleanUpHostsService,
    DockerCleanUpSettingsService,
    {
      provide: DOCKER_CLEAN_UP_SETTINGS,
      useExisting: DockerCleanUpSettingsService,
    },
    { provide: DOCKER_CLEAN_UP_HOSTS, useExisting: DockerCleanUpHostsService },
  ],
  exports: [DOCKER_CLEAN_UP_SETTINGS, DOCKER_CLEAN_UP_HOSTS],
})
export class DockerPruneModule {}
