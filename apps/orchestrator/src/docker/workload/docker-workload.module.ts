import { Module } from '@nestjs/common';
import { DockerContainersModule } from '../containers/docker-containers.module';
import { DOCKER_WORKLOAD_CONTAINERS } from '../contracts/docker-workload-containers.port';
import { DockerEngineModule } from '../engine/docker-engine.module';
import { DockerHostsModule } from '../hosts/docker-hosts.module';
import { WorkloadContainerHostsService } from './workload-container-hosts.service';

@Module({
  imports: [DockerContainersModule, DockerEngineModule, DockerHostsModule],
  providers: [
    WorkloadContainerHostsService,
    {
      provide: DOCKER_WORKLOAD_CONTAINERS,
      useExisting: WorkloadContainerHostsService,
    },
  ],
  exports: [DOCKER_WORKLOAD_CONTAINERS],
})
export class DockerWorkloadModule {}
