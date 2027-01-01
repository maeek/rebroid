import { Module } from '@nestjs/common';
import { DockerContainersModule } from '../containers/docker-containers.module';
import { DockerRebroidIdentityService } from '../containers/services/docker-rebroid-identity.service';
import { DOCKER_ORDINARY_RESOURCES } from '../contracts/docker-ordinary-resources.port';
import { ManagedRuntimesModule } from '../contracts/managed-runtimes.module';
import { DockerEngineModule } from '../engine/docker-engine.module';
import { DockerHostsModule } from '../hosts/docker-hosts.module';
import { LocalEnginePortsModule } from '../hosts/local-engine-ports';
import { DockerOrdinaryResourcesService } from './docker-ordinary-resources.service';

@Module({
  imports: [
    DockerContainersModule,
    DockerEngineModule,
    DockerHostsModule,
    LocalEnginePortsModule,
    ManagedRuntimesModule,
  ],
  providers: [
    DockerRebroidIdentityService,
    DockerOrdinaryResourcesService,
    {
      provide: DOCKER_ORDINARY_RESOURCES,
      useExisting: DockerOrdinaryResourcesService,
    },
  ],
  exports: [DOCKER_ORDINARY_RESOURCES],
})
export class DockerOrdinaryResourcesModule {}
