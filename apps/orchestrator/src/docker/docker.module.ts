import { Module } from '@nestjs/common';
import { DockerContainersModule } from './containers/docker-containers.module';
import { DockerEngineModule } from './engine/docker-engine.module';
import { DockerHealthService } from './health/services/docker-health.service';
import { DockerImagesModule } from './images/docker-images.module';
import { DockerNetworksModule } from './networks/docker-networks.module';
import { DockerPruneModule } from './prune/docker-prune.module';
import { DockerResourcesModule } from './resources/docker-resources.module';
import { DockerSidecarModule } from './sidecar/docker-sidecar.module';
import { DOCKER_HEALTH } from './contracts/docker-health.port';
import { DOCKER_RUNTIME_CAPABILITIES } from './contracts/docker-runtime-capabilities.port';

@Module({
  imports: [
    DockerEngineModule,
    DockerContainersModule,
    DockerImagesModule,
    DockerNetworksModule,
    DockerResourcesModule,
    DockerPruneModule,
    DockerSidecarModule,
  ],
  providers: [
    DockerHealthService,
    { provide: DOCKER_HEALTH, useExisting: DockerHealthService },
    { provide: DOCKER_RUNTIME_CAPABILITIES, useExisting: DockerHealthService },
  ],
  exports: [
    DockerEngineModule,
    DockerContainersModule,
    DockerImagesModule,
    DockerNetworksModule,
    DockerResourcesModule,
    DockerPruneModule,
    DockerSidecarModule,
    DockerHealthService,
    DOCKER_HEALTH,
    DOCKER_RUNTIME_CAPABILITIES,
  ],
})
export class DockerModule {}
