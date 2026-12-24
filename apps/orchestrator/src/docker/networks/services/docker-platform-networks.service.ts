import { Inject, Injectable } from '@nestjs/common';
import {
  LOCAL_ENGINE_HOST,
  type EnginePorts,
} from '@rebroid/engine-adapter/contracts';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { PlatformNetwork, PlatformNetworkDetails } from '../../docker.types';
import { fromLocalEngine } from '../../hosts/engine-errors';
import { LOCAL_ENGINE_PORTS, localRef } from '../../hosts/local-engine-ports';
import { relatedContainerFrom } from '../../utils/platform-container.utils';
import type { DockerPlatformNetworksPort } from '../../contracts/docker-platform-networks.port';

@Injectable()
export class DockerPlatformNetworksService implements DockerPlatformNetworksPort {
  constructor(
    private readonly engine: DockerEngineService,
    @Inject(LOCAL_ENGINE_PORTS) private readonly ports: EnginePorts,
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
   * Detaches one container from one network. Rebroid's device and egress
   * networks and its own services are refused: their owners wire them.
   */
  async detachPlatformNetworkContainer(networkId: string, containerId: string) {
    const detached = await fromLocalEngine(
      this.ports.networks.detach(localRef(networkId), containerId),
    );
    return { ...detached, detached: true };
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
