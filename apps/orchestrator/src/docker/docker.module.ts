import { Module } from '@nestjs/common';
import { DockerContainersModule } from './containers/docker-containers.module';
import { DockerEgressModule } from './egress/docker-egress.module';
import { DockerEngineModule } from './engine/docker-engine.module';
import { DockerHealthService } from './health/services/docker-health.service';
import { DockerFeatureSupportService } from './health/services/docker-feature-support.service';
import { DockerHostsModule } from './hosts/docker-hosts.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { DockerImageRuntimeModule } from './images/docker-image-runtime.module';
import { DockerImagesModule } from './images/docker-images.module';
import { DockerInventoryModule } from './inventory/docker-inventory.module';
import { DockerInventoryWatchService } from './inventory/docker-inventory-watch.service';
import { DockerNetworksModule } from './networks/docker-networks.module';
import { DockerOrdinaryResourcesModule } from './ordinary-resources/docker-ordinary-resources.module';
import { DockerPruneModule } from './prune/docker-prune.module';
import { DockerResourcesModule } from './resources/docker-resources.module';
import { DockerStorageModule } from './storage/docker-storage.module';
import { DockerSidecarModule } from './sidecar/docker-sidecar.module';
import { DockerVolumeArchiveModule } from './volumes/docker-volume-archive.module';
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
    DockerEgressModule,
    DockerHostsModule,
    DockerInventoryModule,
    DockerOrdinaryResourcesModule,
    DockerStorageModule,
    FeatureFlagsModule,
  ],
  providers: [
    DockerHealthService,
    DockerFeatureSupportService,
    DockerInventoryWatchService,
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
    DockerEgressModule,
    DockerHostsModule,
    DockerOrdinaryResourcesModule,
    DockerStorageModule,
    DockerHealthService,
    DOCKER_HEALTH,
    RUNTIME_HOST_CAPABILITIES,
  ],
})
export class DockerModule {}

/**
 * The Docker capabilities the offline restore uses, without a database,
 * device runtimes, sidecars or background sweeps.
 */
@Module({
  imports: [DockerVolumeArchiveModule, DockerImageRuntimeModule],
  exports: [DockerVolumeArchiveModule, DockerImageRuntimeModule],
})
export class DockerOfflineRestoreModule {}
