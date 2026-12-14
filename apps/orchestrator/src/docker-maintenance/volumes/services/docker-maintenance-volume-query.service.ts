import { Inject, Injectable } from '@nestjs/common';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import {
  ANDROID_APPS_RUNTIME_INVENTORY,
  type AndroidAppsRuntimeInventoryPort,
} from '../../../android-apps/contracts/android-apps-runtime-inventory.port';
import {
  DOCKER_PLATFORM_VOLUMES,
  type DockerPlatformVolumesPort,
} from '../../../docker/contracts/docker-platform-volumes.port';
import type { PlatformVolume } from '../../../docker/docker.types';

@Injectable()
export class DockerMaintenanceVolumeQueryService {
  constructor(
    @Inject(DOCKER_PLATFORM_VOLUMES)
    private readonly volumes: DockerPlatformVolumesPort,
    @Inject(ANDROID_APPS_RUNTIME_INVENTORY)
    private readonly applications: AndroidAppsRuntimeInventoryPort,
  ) {}

  async listVolumes() {
    return this.withOrphans(await this.volumes.listPlatformVolumes());
  }

  async getVolume(volumeName: string) {
    const details = await this.volumes.getPlatformVolumeDetails(volumeName);
    const [volume] = await this.withOrphans([details.volume]);
    return { ...details, volume };
  }

  /**
   * Removes a volume and its data. Refuses one that still holds an existing
   * device's data, or that a container mounts.
   */
  async removeVolume(volumeName: string) {
    const { volume } = await this.getVolume(volumeName);
    if (volume.managed && volume.applicationId && !volume.orphaned) {
      throw new RequestRejectedError(
        'conflict',
        'This volume holds data of an existing device. Remove the device, or delete this profile from the device, instead.',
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

  /** Marks Rebroid volumes whose device no longer exists. */
  private async withOrphans(volumes: PlatformVolume[]) {
    const applicationIds = [
      ...new Set(
        volumes.flatMap((volume) =>
          volume.managed && volume.applicationId ? [volume.applicationId] : [],
        ),
      ),
    ];
    if (applicationIds.length === 0) return volumes;

    const existing = await this.applications.findExistingIds(applicationIds);
    return volumes.map((volume) => ({
      ...volume,
      orphaned:
        volume.managed &&
        volume.applicationId !== null &&
        !existing.has(volume.applicationId),
    }));
  }
}
