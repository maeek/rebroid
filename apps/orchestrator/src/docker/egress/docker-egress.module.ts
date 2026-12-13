import { Module } from '@nestjs/common';
import { DockerContainersModule } from '../containers/docker-containers.module';
import { DockerEngineModule } from '../engine/docker-engine.module';
import { DockerImageRuntimeModule } from '../images/docker-image-runtime.module';
import { DockerNetworksModule } from '../networks/docker-networks.module';
import { DockerSidecarModule } from '../sidecar/docker-sidecar.module';
import { DOCKER_EGRESS_ADAPTER } from '../contracts/docker-egress-adapter.port';
import { DOCKER_EGRESS_NETWORKS } from '../contracts/docker-egress-networks.port';
import { HOST_BRIDGE_NETWORKING } from '../../device-runtime/contracts/runtime-host-capabilities.port';
import { DockerBridgeNetworkingService } from './services/docker-bridge-networking.service';
import { DockerEgressAdapterService } from './services/docker-egress-adapter.service';
import { DockerEgressNetworksService } from './services/docker-egress-networks.service';

/** Egress networks, the egress adapter and the host's bridge networking capability. */
@Module({
  imports: [
    DockerEngineModule,
    DockerNetworksModule,
    DockerContainersModule,
    DockerImageRuntimeModule,
    // Owns the build context packer the adapter image build shares.
    DockerSidecarModule,
  ],
  providers: [
    DockerEgressNetworksService,
    DockerEgressAdapterService,
    DockerBridgeNetworkingService,
    {
      provide: DOCKER_EGRESS_NETWORKS,
      useExisting: DockerEgressNetworksService,
    },
    { provide: DOCKER_EGRESS_ADAPTER, useExisting: DockerEgressAdapterService },
    {
      provide: HOST_BRIDGE_NETWORKING,
      useExisting: DockerBridgeNetworkingService,
    },
  ],
  exports: [
    DOCKER_EGRESS_NETWORKS,
    DOCKER_EGRESS_ADAPTER,
    HOST_BRIDGE_NETWORKING,
  ],
})
export class DockerEgressModule {}
