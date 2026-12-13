import type { PlatformVolume, PlatformVolumeDetails } from '../docker.types';

export const DOCKER_PLATFORM_VOLUMES = Symbol('DOCKER_PLATFORM_VOLUMES');

export interface DockerPlatformVolumesPort {
  /** Lists volumes with cached size estimates. Never waits for a measurement. */
  listPlatformVolumes(): Promise<PlatformVolume[]>;
  /** Reads one volume with its Docker inspect output and the containers that mount it. */
  getPlatformVolumeDetails(volumeName: string): Promise<PlatformVolumeDetails>;
}
