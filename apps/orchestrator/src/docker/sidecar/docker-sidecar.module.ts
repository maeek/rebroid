import { Module } from '@nestjs/common';
import { DockerContainersModule } from '../containers/docker-containers.module';
import { DockerEngineModule } from '../engine/docker-engine.module';
import { DockerImagesModule } from '../images/docker-images.module';
import { DockerNetworksModule } from '../networks/docker-networks.module';
import { DockerSidecarController } from './controllers/docker-sidecar.controller';
import { DockerSidecarApiService } from './services/docker-sidecar-api.service';
import { DockerSidecarBuildContextService } from './services/docker-sidecar-build-context.service';
import { DockerSidecarImageService } from './services/docker-sidecar-image.service';
import { DockerSidecarNetworkService } from './services/docker-sidecar-network.service';
import { DockerSidecarService } from './services/docker-sidecar.service';
import { DOCKER_SIDECAR_NETWORK } from '../contracts/docker-sidecar-network.port';
import { DOCKER_SIDECAR_SHELL } from '../contracts/docker-sidecar-shell.port';
import { SIDECAR_FEATURE_SYNC } from '../contracts/sidecar-feature-sync.port';
import { FeatureFlagsModule } from '../../feature-flags/feature-flags.module';
import { LoggingModule } from '../../logging/logging.module';

@Module({
  imports: [
    DockerEngineModule,
    DockerContainersModule,
    DockerImagesModule,
    DockerNetworksModule,
    FeatureFlagsModule,
    LoggingModule,
  ],
  controllers: [DockerSidecarController],
  providers: [
    DockerSidecarApiService,
    DockerSidecarBuildContextService,
    DockerSidecarImageService,
    DockerSidecarNetworkService,
    DockerSidecarService,
    { provide: DOCKER_SIDECAR_NETWORK, useExisting: DockerSidecarService },
    { provide: DOCKER_SIDECAR_SHELL, useExisting: DockerSidecarService },
    { provide: SIDECAR_FEATURE_SYNC, useExisting: DockerSidecarApiService },
  ],
  exports: [
    DockerSidecarService,
    DockerSidecarBuildContextService,
    DOCKER_SIDECAR_NETWORK,
    DOCKER_SIDECAR_SHELL,
    SIDECAR_FEATURE_SYNC,
  ],
})
export class DockerSidecarModule {}
