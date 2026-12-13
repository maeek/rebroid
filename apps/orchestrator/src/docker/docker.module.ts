import { Module } from '@nestjs/common';
import { DockerContainersModule } from './containers/docker-containers.module';
import { DockerEngineModule } from './engine/docker-engine.module';
import { DockerHealthService } from './health/services/docker-health.service';
import { DockerImagesModule } from './images/docker-images.module';
import { DockerNetworksModule } from './networks/docker-networks.module';
import { DockerPruneModule } from './prune/docker-prune.module';
import { DockerResourcesModule } from './resources/docker-resources.module';
import { DockerSidecarModule } from './sidecar/docker-sidecar.module';
import { DockerVolumesModule } from './volumes/docker-volumes.module';
import { DOCKER_HEALTH } from './contracts/docker-health.port';
import { RUNTIME_HOST_CAPABILITIES } from '../device-runtime/contracts/runtime-host-capabilities.port';

@Module({
  imports: [
    DockerEngineModule,
    DockerContainersModule,
    DockerImagesModule,
    DockerNetworksModule,
    DockerVolumesModule,
    DockerResourcesModule,
    DockerPruneModule,
    DockerSidecarModule,
  ],
  providers: [
    DockerHealthService,
    { provide: DOCKER_HEALTH, useExisting: DockerHealthService },
    { provide: RUNTIME_HOST_CAPABILITIES, useExisting: DockerHealthService },
  ],
  exports: [
    DockerEngineModule,
    DockerContainersModule,
    DockerImagesModule,
    DockerNetworksModule,
    DockerVolumesModule,
    DockerResourcesModule,
    DockerPruneModule,
    DockerSidecarModule,
    DockerHealthService,
    DOCKER_HEALTH,
    RUNTIME_HOST_CAPABILITIES,
  ],
})
export class DockerModule {}
