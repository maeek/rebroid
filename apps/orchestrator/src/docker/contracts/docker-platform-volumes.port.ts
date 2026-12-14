import type { PlatformVolume, PlatformVolumeDetails } from '../docker.types';

export const DOCKER_PLATFORM_VOLUMES = Symbol('DOCKER_PLATFORM_VOLUMES');

export interface DockerPlatformVolumesPort {
  /** Lists volumes with cached size estimates. Never waits for a measurement. */
  listPlatformVolumes(): Promise<PlatformVolume[]>;
  /** Reads one volume with its Docker inspect output and the containers that mount it. */
  getPlatformVolumeDetails(volumeName: string): Promise<PlatformVolumeDetails>;
  /**
   * Removes a volume no container mounts, with its data, and forgets its size.
   * Refuses while its size is being measured. Callers check ownership first.
   */
  removePlatformVolume(
    volumeName: string,
  ): Promise<{ id: string; removed: true }>;
}
