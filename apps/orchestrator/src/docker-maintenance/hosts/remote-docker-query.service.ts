import { Inject, Injectable } from '@nestjs/common';
import type {
  DockerListedContainer,
  DockerContainerDetails,
  DockerContainerLog,
  DockerContainerProcesses,
  DockerContainerStats,
  DockerContainerSummary,
  DockerImageDetails,
  DockerNetwork,
  DockerNetworkDetails,
  DockerVolume,
  DockerVolumeDetails,
} from '@rebroid/core/contracts/docker';
import {
  EngineError,
  type EngineInspect,
} from '@rebroid/engine-adapter/contracts';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import { remoteRead } from './remote-answers';
import {
  remoteContainer,
  remoteListedContainer,
  remoteImage,
  remoteInventoryImage,
  remoteVolume,
  type ListedInventoryImage,
} from './remote-rows';

// The same as for Rebroid's own host.
const defaultLogLines = 500;
const maxLogLines = 1_000;
const maxLogBytes = 2 * 1024 * 1024;
const fallbackLogLines = 20;

/** The networks of a container by name, with their ids where Docker says them. */
const connectedNetworksOf = (inspect: EngineInspect) => {
  const { NetworkSettings: settings } = inspect as {
    NetworkSettings?: {
      Networks?: Record<string, { NetworkID?: string } | null> | null;
    } | null;
  };
  return new Map(Object.entries(settings?.Networks ?? {}));
};

/**
 * Answers for other hosts in the shapes of Rebroid's own. Related rows come
 * from the lists of the same host.
 */
@Injectable()
export class RemoteDockerQueryService {
  constructor(@Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort) {}

  async listContainers(hostId: string): Promise<DockerListedContainer[]> {
    const { inventory } = this.hosts.remote(hostId);
    const containers = await remoteRead(inventory.listContainers());
    return containers.map(remoteListedContainer);
  }

  async getContainer(
    hostId: string,
    id: string,
  ): Promise<Omit<DockerContainerDetails, 'automaticUpdate'>> {
    const { ports, inventory } = this.hosts.remote(hostId);
    const [{ container: live, inspect }, containers, images, networks] =
      await remoteRead(
        Promise.all([
          ports.containers.inspect({ hostId, id }),
          inventory.listContainers(),
          inventory.listImages(),
          inventory.listNetworks(),
        ]),
      );
    const listItem = containers.find((item) => item.id === live.id);
    const image =
      images.find((item) => item.id === live.imageId) ??
      images.find(({ repoTags }) => repoTags.includes(live.image));
    const connectedNetworks = connectedNetworksOf(inspect);
    return {
      container: {
        ...remoteContainer(listItem ?? live),
        state: live.state,
        status: listItem?.state === live.state ? listItem.status : live.status,
        networks: live.networks,
      },
      inspect,
      relatedImage: image ? remoteImage(image) : null,
      relatedNetworks: networks.filter((network) => {
        const connected = connectedNetworks.get(network.name);
        return (
          connected &&
          (!connected.NetworkID || connected.NetworkID === network.id)
        );
      }),
      access: null,
    };
  }

  async getContainerSummary(
    hostId: string,
    id: string,
  ): Promise<DockerContainerSummary> {
    const { ports } = this.hosts.remote(hostId);
    const { container, startedAt } = await remoteRead(
      ports.containers.summary({ hostId, id }),
    );
    const { shortId, names, state, managed, orphaned, applicationId } =
      remoteContainer(container);
    return {
      container: {
        id: container.id,
        shortId,
        names,
        state,
        managed,
        orphaned,
        applicationId,
        component: container.component,
        labels: container.labels,
      },
      startedAt,
    };
  }

  /** Reads the newest log lines, and only a few of them when more would be too large. */
  async getContainerLogs(
    hostId: string,
    id: string,
    tail = defaultLogLines,
    sinceSeconds?: number,
  ): Promise<DockerContainerLog> {
    const read = (lines: number) =>
      this.hosts.readRemoteLogs(
        { hostId, id },
        { tail: lines, sinceSeconds: sinceSeconds ?? null },
        maxLogBytes,
      );
    const lineLimit = Math.min(tail, maxLogLines);
    const entries = await remoteRead(
      read(lineLimit).catch((error: unknown) => {
        const isTooLarge =
          error instanceof EngineError && error.kind === 'too-large';
        if (!isTooLarge || lineLimit <= fallbackLogLines) throw error;
        return read(fallbackLogLines);
      }),
    );
    return {
      source: 'container',
      collectedAt: new Date().toISOString(),
      entries,
    };
  }

  async getContainerStats(
    hostId: string,
    id: string,
  ): Promise<DockerContainerStats> {
    const { ports } = this.hosts.remote(hostId);
    return remoteRead(ports.containers.stats({ hostId, id }));
  }

  async getContainerProcesses(
    hostId: string,
    id: string,
  ): Promise<DockerContainerProcesses> {
    const { ports } = this.hosts.remote(hostId);
    return remoteRead(ports.containers.processes({ hostId, id }));
  }

  async listImages(hostId: string): Promise<ListedInventoryImage[]> {
    const { inventory } = this.hosts.remote(hostId);
    const images = await remoteRead(inventory.listImages());
    return images.map(remoteInventoryImage);
  }

  async getImage(
    hostId: string,
    id: string,
  ): Promise<
    Omit<DockerImageDetails, 'image'> & { image: ListedInventoryImage }
  > {
    const { ports, inventory } = this.hosts.remote(hostId);
    const [{ image: live, inspect }, images, containers] = await remoteRead(
      Promise.all([
        ports.images.inspect({ hostId, id }),
        inventory.listImages(),
        inventory.listContainers(),
      ]),
    );
    const image = images.find((item) => item.id === live.id) ?? live;
    return {
      image: remoteInventoryImage(image),
      inspect,
      relatedContainers: containers
        .filter(
          (container) =>
            container.imageId === image.id ||
            image.repoTags.includes(container.image),
        )
        .map(remoteListedContainer),
    };
  }

  async listNetworks(hostId: string): Promise<DockerNetwork[]> {
    const { inventory } = this.hosts.remote(hostId);
    return remoteRead(inventory.listNetworks());
  }

  async getNetwork(hostId: string, id: string): Promise<DockerNetworkDetails> {
    const { ports, inventory } = this.hosts.remote(hostId);
    const [{ network, inspect }, containers] = await remoteRead(
      Promise.all([
        ports.networks.inspect({ hostId, id }),
        inventory.listContainers(),
      ]),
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
        .map(remoteListedContainer),
    };
  }

  async listVolumes(hostId: string): Promise<DockerVolume[]> {
    const { inventory } = this.hosts.remote(hostId);
    const volumes = await remoteRead(inventory.listVolumes());
    return volumes.map(remoteVolume);
  }

  async getVolume(hostId: string, name: string): Promise<DockerVolumeDetails> {
    const { ports, inventory } = this.hosts.remote(hostId);
    const [{ volume, inspect }, containers] = await remoteRead(
      Promise.all([
        ports.volumes.inspect({ hostId, id: name }),
        inventory.listContainers(),
      ]),
    );
    const mountedBy = new Set(volume.containers.map(({ id }) => id));
    return {
      volume: remoteVolume(volume),
      inspect,
      relatedContainers: containers
        .filter(({ id }) => mountedBy.has(id))
        .map(remoteListedContainer),
    };
  }
}
