import { vi } from 'vitest';
import type { AndroidAppsFacadeService } from '../../../android-apps/services/android-apps-facade.service';
import type { DockerContainerAccessPort } from '../../../docker/contracts/docker-container-access.port';
import type { DockerPlatformContainersPort } from '../../../docker/contracts/docker-platform-containers.port';
import type { DockerPlatformImagesPort } from '../../../docker/contracts/docker-platform-images.port';
import type { DockerPlatformNetworksPort } from '../../../docker/contracts/docker-platform-networks.port';
import type { HostDiskPort } from '../../../host-disk/contracts/host-disk.port';
import type { InstanceAdmissionPort } from '../../../instance-admission/contracts/instance-admission.port';
import type { DockerMaintenanceContainerQueryService } from '../../containers/services/docker-maintenance-container-query.service';
import type { DockerMaintenanceImageQueryService } from '../../images/services/docker-maintenance-image-query.service';
import type { DockerMaintenanceVolumeQueryService } from '../../volumes/services/docker-maintenance-volume-query.service';
import { OwnDockerHostService } from '../own-docker-host.service';

/** Rebroid's own host for changes of containers, with an admission and a disk that allow everything. */
export const openOwnHost = (containers: object) => {
  const admission = {
    admit: vi.fn((_work: string, operation: () => Promise<unknown>) =>
      operation(),
    ),
    track: vi.fn(),
  };
  const disk = { assertRoom: vi.fn(async () => {}) };
  const host = new OwnDockerHostService(
    containers as DockerPlatformContainersPort,
    {} as DockerPlatformImagesPort,
    {} as DockerPlatformNetworksPort,
    {} as DockerContainerAccessPort,
    {} as DockerMaintenanceContainerQueryService,
    {} as DockerMaintenanceImageQueryService,
    {} as DockerMaintenanceVolumeQueryService,
    {} as AndroidAppsFacadeService,
    admission as unknown as InstanceAdmissionPort,
    disk as unknown as HostDiskPort,
  );
  return { host, admission, disk };
};
