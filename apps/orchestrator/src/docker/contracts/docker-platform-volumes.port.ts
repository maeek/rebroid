import type { PlatformVolume } from '../docker.types';

export const DOCKER_PLATFORM_VOLUMES = Symbol('DOCKER_PLATFORM_VOLUMES');

export interface DockerPlatformVolumesPort {
  /** Lists volumes with cached size estimates. Never waits for a measurement. */
  listPlatformVolumes(): Promise<PlatformVolume[]>;
}
