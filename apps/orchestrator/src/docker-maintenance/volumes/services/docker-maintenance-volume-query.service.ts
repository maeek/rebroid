import { Inject, Injectable } from '@nestjs/common';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import {
  DOCKER_CONTAINER_ACCESS,
  type DockerContainerAccessPort,
} from '../../../docker/contracts/docker-container-access.port';
import {
  DOCKER_PLATFORM_VOLUMES,
  type DockerPlatformVolumesPort,
} from '../../../docker/contracts/docker-platform-volumes.port';
import {
  MANAGED_RUNTIMES,
  findOrphans,
  type ManagedRuntimeOwner,
} from '../../../docker/contracts/managed-runtimes.port';
import type { ManagedOwner } from '../../../docker/contracts/resource-labels';
import type { PlatformVolume } from '../../../docker/docker.types';

@Injectable()
export class DockerMaintenanceVolumeQueryService {
  constructor(
    @Inject(DOCKER_PLATFORM_VOLUMES)
    private readonly volumes: DockerPlatformVolumesPort,
    @Inject(MANAGED_RUNTIMES)
    private readonly owners: ManagedRuntimeOwner[],
    @Inject(DOCKER_CONTAINER_ACCESS)
    private readonly access: DockerContainerAccessPort,
  ) {}

  async listVolumes() {
    return this.withOrphans(await this.volumes.listPlatformVolumes());
  }

  async getVolume(volumeName: string) {
    const details = await this.readVolume(volumeName);
    return {
      ...details,
      relatedContainers: await this.access.markOwnServices(
        details.relatedContainers,
      ),
    };
  }

  private async readVolume(volumeName: string) {
    const details = await this.volumes.getPlatformVolumeDetails(volumeName);
    const [volume] = await this.withOrphans([details.volume]);
    return { ...details, volume };
  }

  /**
   * Removes a volume and its data. Refuses one another Rebroid installation
   * on the same engine owns, one that holds the data of a machine that exists
   * or whose kind nobody here knows, or one that a container mounts.
   */
  async removeVolume(volumeName: string) {
    const { volume } = await this.readVolume(volumeName);
    if (this.volumes.belongsToOtherInstallation(volume)) {
      throw new RequestRejectedError(
        'conflict',
        'This volume belongs to another Rebroid installation on this Docker engine. Remove it from that installation instead.',
      );
    }
    if (volume.managed && volume.applicationId && !volume.orphaned) {
      throw new RequestRejectedError(
        'conflict',
        'This volume holds data of an existing machine. Remove the machine, or delete this profile from the machine, instead.',
      );
    }
    if (volume.containers.length > 0) {
      const names = volume.containers.map(({ name }) => name).join(', ');
      throw new RequestRejectedError(
        'conflict',
        `Containers still mount this volume: ${names}. Remove them first.`,
      );
    }
    return this.volumes.removePlatformVolume(volume.name);
  }

  /**
   * Marks this installation's volumes whose machine no longer exists. Another
   * installation's machines are not in this database, so its volumes are never
   * orphaned here. The kind stays out of the API.
   */
  private async withOrphans(volumes: PlatformVolume[]) {
    const machineOf = (volume: PlatformVolume): ManagedOwner | null =>
      volume.kind &&
      volume.applicationId &&
      !this.volumes.belongsToOtherInstallation(volume)
        ? { kind: volume.kind, id: volume.applicationId }
        : null;
    const isOrphan = await findOrphans(
      this.owners,
      volumes.flatMap((volume) => machineOf(volume) ?? []),
    );
    return volumes.map((volume) => {
      const machine = machineOf(volume);
      const { kind: _, ...shown } = volume;
      return { ...shown, orphaned: machine !== null && isOrphan(machine) };
    });
  }
}
