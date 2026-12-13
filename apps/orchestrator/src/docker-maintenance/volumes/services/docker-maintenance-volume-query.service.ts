import { Inject, Injectable } from '@nestjs/common';
import {
  ANDROID_APPS_RUNTIME_INVENTORY,
  type AndroidAppsRuntimeInventoryPort,
} from '../../../android-apps/contracts/android-apps-runtime-inventory.port';
import {
  DOCKER_PLATFORM_VOLUMES,
  type DockerPlatformVolumesPort,
} from '../../../docker/contracts/docker-platform-volumes.port';

@Injectable()
export class DockerMaintenanceVolumeQueryService {
  constructor(
    @Inject(DOCKER_PLATFORM_VOLUMES)
    private readonly volumes: DockerPlatformVolumesPort,
    @Inject(ANDROID_APPS_RUNTIME_INVENTORY)
    private readonly applications: AndroidAppsRuntimeInventoryPort,
  ) {}

  async listVolumes() {
    const volumes = await this.volumes.listPlatformVolumes();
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
