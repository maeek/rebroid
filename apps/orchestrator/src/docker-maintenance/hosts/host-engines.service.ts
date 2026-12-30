import { Inject, Injectable } from '@nestjs/common';
import type { DockerListedContainer } from '@rebroid/core/contracts/docker';
import {
  managedOwnerOf,
  type PlatformContainer,
  type PlatformImage,
} from '@rebroid/engine-adapter/contracts';
import {
  DOCKER_CONTAINER_ACCESS,
  type DockerContainerAccessPort,
} from '../../docker/contracts/docker-container-access.port';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import {
  DOCKER_PLATFORM_CONTAINERS,
  type DockerPlatformContainersPort,
} from '../../docker/contracts/docker-platform-containers.port';
import {
  DOCKER_PLATFORM_IMAGES,
  type DockerPlatformImagesPort,
} from '../../docker/contracts/docker-platform-images.port';
import { isLocalHost } from './docker-host-id';
import { remoteRead } from './remote-answers';

/**
 * What the engine of one host says, without what Rebroid knows about it. For
 * work that looks at every host alike: alerts, measurements and update checks.
 */
export interface HostEngine {
  containers(): Promise<PlatformContainer[]>;
  /** Those that a person may update: no machine's, and none of Rebroid's own services. */
  updatableContainers(): Promise<PlatformContainer[]>;
  images(): Promise<PlatformImage[]>;
  inspectContainer(id: string): Promise<unknown>;
  inspectImage(reference: string): Promise<unknown>;
  /** The digest that the registry has for a name, asked by this engine. */
  registryDigest(reference: string, signal: AbortSignal): Promise<string>;
}

/** Machines and Rebroid's own services are updated in other ways. */
export const canBeUpdated = ({
  labels,
  ownService,
}: Pick<DockerListedContainer, 'labels' | 'ownService'>) =>
  !ownService && managedOwnerOf(labels) === null;

@Injectable()
export class HostEnginesService {
  private readonly own: HostEngine;

  constructor(
    @Inject(DOCKER_PLATFORM_CONTAINERS)
    containers: DockerPlatformContainersPort,
    @Inject(DOCKER_PLATFORM_IMAGES) images: DockerPlatformImagesPort,
    @Inject(DOCKER_CONTAINER_ACCESS) access: DockerContainerAccessPort,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
  ) {
    this.own = {
      containers: () => containers.listPlatformContainers(),
      updatableContainers: async () => {
        const rows = await containers.listPlatformContainers();
        return (await access.markOwnServices(rows)).filter(canBeUpdated);
      },
      images: () => images.listPlatformImages(),
      inspectContainer: async (id) =>
        (await containers.getPlatformContainerDetails(id)).inspect,
      inspectImage: async (reference) =>
        (await images.getPlatformImageDetails(reference)).inspect,
      registryDigest: (reference, signal) =>
        images.readRegistryDigest(reference, signal),
    };
  }

  /** Its reads fail for a host that is unknown or not connected. */
  of(hostId: string): HostEngine {
    return isLocalHost(hostId) ? this.own : this.behindAgent(hostId);
  }

  private behindAgent(hostId: string): HostEngine {
    // Looked up for each read, because an agent comes and goes.
    const remote = () => this.hosts.remote(hostId);
    const containers = async () =>
      remoteRead(remote().inventory.listContainers());
    return {
      containers,
      // The agent knows its own services and refuses to update them.
      updatableContainers: async () =>
        (await containers()).filter(({ kind }) => kind === null),
      images: async () => remoteRead(remote().inventory.listImages()),
      inspectContainer: async (id) =>
        (await remoteRead(remote().ports.containers.inspect({ hostId, id })))
          .inspect,
      inspectImage: async (id) =>
        (await remoteRead(remote().ports.images.inspect({ hostId, id })))
          .inspect,
      registryDigest: async (reference, signal) =>
        remoteRead(
          remote().ports.images.registryDigest(hostId, reference, signal),
        ),
    };
  }
}
