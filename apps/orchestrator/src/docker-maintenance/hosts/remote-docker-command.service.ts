import { Inject, Injectable } from '@nestjs/common';
import type {
  DockerContainerChange,
  DockerContainerStart,
  DockerContainerStop,
  DockerNetworkConnect,
  DockerNetworkDetach,
  DockerRemoval,
} from '@rebroid/core/contracts/docker';
import type { NetworkConnection } from '@rebroid/engine-adapter/contracts';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import type { PlatformContainerAction } from '../../docker/contracts/docker-platform-containers.port';
import { remoteChange } from './remote-answers';

/**
 * Changes the Docker resources of other hosts. The machines behind them are
 * not this installation's, so nothing here asks for one: the host's agent
 * refuses what a Rebroid manages.
 */
@Injectable()
export class RemoteDockerCommandService {
  constructor(@Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort) {}

  async startContainer(
    hostId: string,
    id: string,
  ): Promise<DockerContainerStart> {
    const { ports } = this.hosts.remote(hostId);
    await remoteChange(ports.containers.start({ hostId, id }));
    return { id, started: true };
  }

  async stopContainer(
    hostId: string,
    id: string,
  ): Promise<DockerContainerStop> {
    const { ports } = this.hosts.remote(hostId);
    await remoteChange(ports.containers.stop({ hostId, id }));
    return { id, stopped: true };
  }

  async changeContainer(
    hostId: string,
    id: string,
    action: PlatformContainerAction,
  ): Promise<DockerContainerChange> {
    const { ports } = this.hosts.remote(hostId);
    await remoteChange(ports.containers[action]({ hostId, id }));
    return { id, changed: true };
  }

  async renameContainer(
    hostId: string,
    id: string,
    name: string,
  ): Promise<DockerContainerChange> {
    const { ports } = this.hosts.remote(hostId);
    await remoteChange(ports.containers.rename({ hostId, id }, name));
    return { id, changed: true };
  }

  async removeContainer(
    hostId: string,
    id: string,
    force: boolean,
  ): Promise<DockerRemoval> {
    const { ports } = this.hosts.remote(hostId);
    await remoteChange(ports.containers.remove({ hostId, id }, { force }));
    return { id, removed: true };
  }

  async removeImage(
    hostId: string,
    id: string,
    force: boolean,
  ): Promise<DockerRemoval> {
    const { ports } = this.hosts.remote(hostId);
    await remoteChange(ports.images.remove({ hostId, id }, { force }));
    return { id, removed: true };
  }

  async detachContainer(
    hostId: string,
    networkId: string,
    containerId: string,
  ): Promise<DockerNetworkDetach> {
    const { ports } = this.hosts.remote(hostId);
    const detached = await remoteChange(
      ports.networks.detach({ hostId, id: networkId }, containerId),
    );
    return { ...detached, detached: true };
  }

  async connectContainer(
    hostId: string,
    networkId: string,
    containerId: string,
    connection: NetworkConnection,
  ): Promise<DockerNetworkConnect> {
    const { ports } = this.hosts.remote(hostId);
    const joined = await remoteChange(
      ports.networks.connect(
        { hostId, id: networkId },
        containerId,
        connection,
      ),
    );
    return { ...joined, connected: true };
  }

  async removeNetwork(hostId: string, id: string): Promise<DockerRemoval> {
    const { ports } = this.hosts.remote(hostId);
    await remoteChange(ports.networks.remove({ hostId, id }));
    return { id, removed: true };
  }

  async removeVolume(hostId: string, name: string): Promise<DockerRemoval> {
    const { ports } = this.hosts.remote(hostId);
    await remoteChange(ports.volumes.remove({ hostId, id: name }));
    return { id: name, removed: true };
  }
}
