import { Inject, Injectable } from '@nestjs/common';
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
