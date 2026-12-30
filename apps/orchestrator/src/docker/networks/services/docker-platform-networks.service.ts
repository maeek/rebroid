import { Inject, Injectable } from '@nestjs/common';
import {
  LOCAL_ENGINE_HOST,
  type EnginePorts,
  type NetworkConnection,
} from '@rebroid/engine-adapter/contracts';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { PlatformNetwork, PlatformNetworkDetails } from '../../docker.types';
import { fromLocalEngine } from '../../hosts/engine-errors';
import { LOCAL_ENGINE_PORTS, localRef } from '../../hosts/local-engine-ports';
import { relatedContainerFrom } from '../../utils/platform-container.utils';
import {
  DOCKER_PLATFORM_CONTAINERS,
  type DockerPlatformContainersPort,
} from '../../contracts/docker-platform-containers.port';
import type { DockerPlatformNetworksPort } from '../../contracts/docker-platform-networks.port';

@Injectable()
export class DockerPlatformNetworksService implements DockerPlatformNetworksPort {
  constructor(
    private readonly engine: DockerEngineService,
    @Inject(LOCAL_ENGINE_PORTS) private readonly ports: EnginePorts,
    @Inject(DOCKER_PLATFORM_CONTAINERS)
    private readonly containers: Pick<
      DockerPlatformContainersPort,
      'ordinaryContainer' | 'detachableContainer'
    >,
  ) {}

  listPlatformNetworks(): Promise<PlatformNetwork[]> {
    return this.engine.readForPage(() =>
      fromLocalEngine(this.ports.networks.list(LOCAL_ENGINE_HOST)),
    );
  }

  async removePlatformNetwork(networkId: string) {
    await fromLocalEngine(this.ports.networks.remove(localRef(networkId)));
    return { id: networkId, removed: true };
  }

  /**
   * Detaches one container from one network. The policy of containers refuses
   * Rebroid's own services, and the ports refuse its device and egress networks.
   */
  async detachPlatformNetworkContainer(networkId: string, containerId: string) {
    const id = await this.containers.detachableContainer(containerId);
    const detached = await fromLocalEngine(
      this.ports.networks.detach(localRef(networkId), id),
    );
    return { ...detached, detached: true };
  }

  /** Attaches one ordinary container. The ports refuse every managed network. */
  async connectPlatformNetworkContainer(
    networkId: string,
    containerId: string,
    connection: NetworkConnection,
  ) {
    const id = await this.containers.ordinaryContainer(containerId);
    const joined = await fromLocalEngine(
      this.ports.networks.connect(localRef(networkId), id, connection),
    );
    return { ...joined, connected: true };
  }

  async getPlatformNetworkDetails(
    networkId: string,
  ): Promise<PlatformNetworkDetails> {
    const { network, inspect } = await fromLocalEngine(
      this.ports.networks.inspect(localRef(networkId)),
    );
    const containers = await fromLocalEngine(
      this.ports.containers.list(LOCAL_ENGINE_HOST),
    );
    const memberIds = inspect.Containers ? new Set(network.containers) : null;

    return {
      network,
      inspect,
      relatedContainers: containers
        .filter((container) =>
          memberIds
            ? memberIds.has(container.id)
            : container.networks.includes(network.name),
        )
        .map(relatedContainerFrom),
    };
  }
}
