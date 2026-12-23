import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Dockerode from 'dockerode';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { PlatformNetwork, PlatformNetworkDetails } from '../../docker.types';
import { DockerInventoryService } from '../../inventory/docker-inventory.service';
import { relatedContainerFrom } from '../../utils/platform-container.utils';
import { platformNetworkFromInspect } from '../../utils/platform-network.utils';
import type { DockerPlatformNetworksPort } from '../../contracts/docker-platform-networks.port';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import {
  platformNetworkDetachRefusal,
  type RebroidServiceContainers,
} from '../utils/platform-network-detach-policy';

@Injectable()
export class DockerPlatformNetworksService implements DockerPlatformNetworksPort {
  constructor(
    private readonly engine: DockerEngineService,
    private readonly inventory: DockerInventoryService,
    private readonly config: ConfigService,
  ) {}

  listPlatformNetworks(): Promise<PlatformNetwork[]> {
    return this.engine.readForPage(() => this.inventory.listNetworks());
  }

  async removePlatformNetwork(networkId: string) {
    await this.engine.mutate(
      () => this.engine.docker.getNetwork(networkId).remove(),
      `Remove platform network ${networkId}`,
      { resources: [dockerResource.network(networkId)] },
    );
    return { id: networkId, removed: true };
  }

  /**
   * Detaches one container from one network. Rebroid's device and egress
   * networks and its own services are refused: their owners wire them.
   */
  async detachPlatformNetworkContainer(networkId: string, containerId: string) {
    const network: Dockerode.NetworkInspectInfo = await this.inspectOrReject(
      () => this.engine.docker.getNetwork(networkId).inspect(),
      `Inspect platform network ${networkId}`,
      'This network no longer exists.',
    );
    const container: Dockerode.ContainerInspectInfo =
      await this.inspectOrReject(
        () => this.engine.docker.getContainer(containerId).inspect(),
        `Inspect platform container ${containerId}`,
        'This container no longer exists.',
      );
    const containerName = container.Name?.replace(/^\//, '') || container.Id;
    const endpoints = container.NetworkSettings?.Networks ?? {};
    const attached =
      Object.hasOwn(network.Containers ?? {}, container.Id) ||
      Object.entries(endpoints).some(
        ([name, endpoint]) =>
          endpoint?.NetworkID === network.Id ||
          (!endpoint?.NetworkID && name === network.Name),
      );
    if (!attached) {
      throw new RequestRejectedError(
        'conflict',
        `${containerName} is not attached to ${network.Name}. Refresh to see its current networks.`,
      );
    }
    const refusal = platformNetworkDetachRefusal(
      {
        name: network.Name,
        driver: network.Driver,
        labels: network.Labels ?? {},
      },
      {
        id: container.Id,
        name: containerName,
        hostname: container.Config?.Hostname || null,
        image: container.Config?.Image ?? container.Image,
        labels: container.Config?.Labels ?? {},
      },
      this.serviceContainers(),
    );
    if (refusal) throw new RequestRejectedError('conflict', refusal);

    try {
      await this.engine.mutate(
        () =>
          this.engine.docker
            .getNetwork(network.Id)
            .disconnect({ Container: container.Id, Force: false }),
        `Detach platform container ${container.Id} from network ${network.Name}`,
        {
          resources: [
            dockerResource.network(network.Name),
            dockerResource.network(network.Id),
            dockerResource.container(container.Id),
          ],
        },
      );
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) {
        throw new RequestRejectedError(
          'not_found',
          `${containerName} or ${network.Name} no longer exists.`,
          undefined,
          { cause: error },
        );
      }
      if (this.engine.isContainerAlreadyDisconnectedFromNetwork(error)) {
        throw new RequestRejectedError(
          'conflict',
          `${containerName} is no longer attached to ${network.Name}. Refresh to see its current networks.`,
          undefined,
          { cause: error },
        );
      }
      if (
        this.engine.isDockerForbidden(error) ||
        this.engine.isDockerConflict(error)
      ) {
        throw new RequestRejectedError(
          'conflict',
          `Docker refused to detach ${containerName} from ${network.Name}.`,
          undefined,
          { cause: error },
        );
      }
      throw error;
    }
    return { networkId: network.Id, containerId: container.Id, detached: true };
  }

  async getPlatformNetworkDetails(
    networkId: string,
  ): Promise<PlatformNetworkDetails> {
    const network = this.engine.docker.getNetwork(networkId);
    const inspect = await this.engine.read(
      () => network.inspect(),
      `Inspect platform network ${networkId}`,
    );
    const containers = await this.inventory.listContainers();
    const listItem = platformNetworkFromInspect(inspect);
    const memberIds = inspect.Containers && new Set(listItem.containers);

    return {
      network: listItem,
      inspect,
      relatedContainers: containers
        .filter((container) =>
          memberIds
            ? memberIds.has(container.id)
            : container.networks.includes(listItem.name),
        )
        .map(relatedContainerFrom),
    };
  }

  private serviceContainers(): RebroidServiceContainers {
    return {
      orchestratorHostname: this.engine.orchestratorHostname,
      displaySidecar: {
        id: this.config.get<string>('app.displaySidecar.containerId'),
        name:
          this.config.get<string>('app.displaySidecar.containerName') ??
          `${this.engine.resourcePrefix}-display-sidecar`,
      },
    };
  }

  private async inspectOrReject<T>(
    inspect: () => Promise<T>,
    description: string,
    missing: string,
  ) {
    try {
      return await this.engine.read(inspect, description);
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) {
        throw new RequestRejectedError('not_found', missing, undefined, {
          cause: error,
        });
      }
      throw error;
    }
  }
}
