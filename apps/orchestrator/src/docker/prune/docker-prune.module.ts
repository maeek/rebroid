import { Module } from '@nestjs/common';
import { DockerContainersModule } from '../containers/docker-containers.module';
import { DockerRebroidIdentityService } from '../containers/services/docker-rebroid-identity.service';
import { ManagedRuntimesModule } from '../contracts/managed-runtimes.module';
import { DockerEngineModule } from '../engine/docker-engine.module';
import { DockerPlatformPruneService } from './services/docker-platform-prune.service';
import { DOCKER_PLATFORM_PRUNE } from '../contracts/docker-platform-prune.port';

@Module({
  imports: [DockerEngineModule, DockerContainersModule, ManagedRuntimesModule],
  providers: [
    DockerRebroidIdentityService,
    DockerPlatformPruneService,
    { provide: DOCKER_PLATFORM_PRUNE, useExisting: DockerPlatformPruneService },
  ],
  exports: [DockerPlatformPruneService, DOCKER_PLATFORM_PRUNE],
})
export class DockerPruneModule {}
