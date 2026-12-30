import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import type { ContainerUpdate } from '@rebroid/core/contracts/docker';
import { setTimeout as delay } from 'node:timers/promises';
import { AndroidAppsFacadeService } from '../../android-apps/services/android-apps-facade.service';
import {
  DOCKER_CONTAINER_ACCESS,
  type DockerContainerAccessPort,
} from '../../docker/contracts/docker-container-access.port';
import {
  DOCKER_PLATFORM_CONTAINERS,
  type AdmitPlatformContainerChange,
  type DockerPlatformContainersPort,
} from '../../docker/contracts/docker-platform-containers.port';
import {
  DOCKER_PLATFORM_IMAGES,
  type DockerPlatformImagesPort,
} from '../../docker/contracts/docker-platform-images.port';
import {
  DOCKER_PLATFORM_NETWORKS,
  type DockerPlatformNetworksPort,
} from '../../docker/contracts/docker-platform-networks.port';
import {
  HOST_DISK,
  type HostDiskPort,
} from '../../host-disk/contracts/host-disk.port';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';
import { DockerMaintenanceContainerQueryService } from '../containers/services/docker-maintenance-container-query.service';
import { DockerMaintenanceImageQueryService } from '../images/services/docker-maintenance-image-query.service';
import { DockerMaintenanceVolumeQueryService } from '../volumes/services/docker-maintenance-volume-query.service';
import type { DockerHostResources } from './docker-host-resources';

const pollMs = 1_000;

export const hasEnded = ({ phase }: Pick<ContainerUpdate, 'phase'>) =>
  ['updated', 'unchanged', 'restored', 'failed'].includes(phase);

/**
 * The Docker resources of the host Rebroid runs on. It names the machines
 * behind them, takes a change of a device through the device, and makes a
 * restore wait for what must not stop halfway.
 */
@Injectable()
export class OwnDockerHostService
  implements DockerHostResources, OnModuleDestroy
{
  private readonly stopping = new AbortController();

  constructor(
    @Inject(DOCKER_PLATFORM_CONTAINERS)
    private readonly containerPort: DockerPlatformContainersPort,
    @Inject(DOCKER_PLATFORM_IMAGES)
    private readonly imagePort: DockerPlatformImagesPort,
    @Inject(DOCKER_PLATFORM_NETWORKS)
    private readonly networkPort: DockerPlatformNetworksPort,
    @Inject(DOCKER_CONTAINER_ACCESS)
    private readonly access: DockerContainerAccessPort,
    private readonly containerQueries: DockerMaintenanceContainerQueryService,
    private readonly imageQueries: DockerMaintenanceImageQueryService,
    private readonly volumeQueries: DockerMaintenanceVolumeQueryService,
    private readonly devices: AndroidAppsFacadeService,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
    @Inject(HOST_DISK) private readonly disk: HostDiskPort,
  ) {}

  readonly containers: DockerHostResources['containers'] = {
    list: () => this.containerQueries.listContainers(),
    get: (id) => this.containerQueries.getContainer(id),
    summary: (id) => this.containerQueries.getContainerSummary(id),
    logs: (id, tail, sinceSeconds) =>
      this.containerPort.getPlatformContainerLogs(id, tail, sinceSeconds),
    stats: (id) => this.containerPort.getPlatformContainerStats(id),
    processes: (id) => this.containerPort.getPlatformContainerProcesses(id),
    start: (id) => this.containerPort.startPlatformContainer(id),
    stop: (id) =>
      this.containerPort.stopPlatformContainer(id, this.throughDevice),
    change: (id, action) =>
      this.containerPort.changePlatformContainer(id, action),
    rename: (id, name) => this.containerPort.renamePlatformContainer(id, name),
    remove: (id, force) =>
      this.containerPort.removePlatformContainer(id, force, this.throughDevice),
    settings: (id) => this.containerPort.getPlatformContainerSettings(id),
    copy: (id, copy) =>
      this.admission.admit('upload', () =>
        this.containerPort.copyPlatformContainer(id, copy),
      ),
    startEdit: (id, edit) =>
      this.startTracked(() =>
        this.containerPort.startPlatformContainerEdit(id, edit),
      ),
    startUpdate: (id) =>
      this.startTracked(async () => {
        await this.disk.assertRoom();
        return this.containerPort.startPlatformContainerUpdate(id);
      }),
    updateProgress: (id) => this.containerPort.getPlatformContainerUpdate(id),
  };

  readonly images: DockerHostResources['images'] = {
    list: () => this.imageQueries.listImages(),
    get: (reference) => this.imageQueries.getImage(reference),
    remove: (reference, force) =>
      this.imagePort.removePlatformImage(reference, force),
  };

  readonly networks: DockerHostResources['networks'] = {
    list: () => this.networkPort.listPlatformNetworks(),
    get: async (id) => {
      const details = await this.networkPort.getPlatformNetworkDetails(id);
      return {
        ...details,
        relatedContainers: await this.access.markOwnServices(
          details.relatedContainers,
        ),
      };
    },
    connect: (id, containerId, connection) =>
      this.networkPort.connectPlatformNetworkContainer(
        id,
        containerId,
        connection,
      ),
    detach: (id, containerId) =>
      this.networkPort.detachPlatformNetworkContainer(id, containerId),
    remove: (id) => this.networkPort.removePlatformNetwork(id),
  };

  readonly volumes: DockerHostResources['volumes'] = {
    list: () => this.volumeQueries.listVolumes(),
    get: (name) => this.volumeQueries.getVolume(name),
    remove: (name) => this.volumeQueries.removeVolume(name),
  };

  onModuleDestroy() {
    this.stopping.abort();
  }

  private readonly throughDevice: AdmitPlatformContainerChange = (
    { id, applicationId },
    operation,
  ) =>
    applicationId
      ? this.devices.applyPlatformContainerChange(applicationId, id, operation)
      : operation();

  /** Starts an update or an edit that a restore waits for, so that it does not stop it halfway. */
  private startTracked(start: () => Promise<{ id: string }>) {
    return this.admission.admit('upload', async () => {
      const started = await start();
      const { id } = started;
      this.admission.track(
        'upload',
        `container update ${id}`,
        this.untilEnded(id),
      );
      return started;
    });
  }

  private async untilEnded(id: string) {
    const { signal } = this.stopping;
    try {
      while (!hasEnded(await this.containerPort.getPlatformContainerUpdate(id)))
        await delay(pollMs, undefined, { signal });
    } catch {
      // Rebroid stops, or the update is long over.
    }
  }
}
