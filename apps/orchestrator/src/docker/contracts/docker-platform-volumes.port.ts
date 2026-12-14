import type { PlatformVolume, PlatformVolumeDetails } from '../docker.types';

export const DOCKER_PLATFORM_VOLUMES = Symbol('DOCKER_PLATFORM_VOLUMES');

export interface DockerPlatformVolumesPort {
  /** Lists volumes with cached size estimates. Never waits for a measurement. */
  listPlatformVolumes(): Promise<PlatformVolume[]>;
  /** Reads one volume with its Docker inspect output and the containers that mount it. */
  getPlatformVolumeDetails(volumeName: string): Promise<PlatformVolumeDetails>;
  /**
   * Whether a Rebroid-managed volume lacks this installation's resource prefix
   * label: another Rebroid stack on the same engine, such as a test stack
   * beside a deployment, owns it. Unmanaged volumes return false.
   */
  belongsToOtherInstallation(
    volume: Pick<PlatformVolume, 'managed' | 'labels'>,
  ): boolean;
  /**
   * Removes a volume no container mounts, with its data, and forgets its size.
   * Refuses while its size is queued for or being measured. Callers check
   * ownership first, for example with `belongsToOtherInstallation`.
   */
  removePlatformVolume(
    volumeName: string,
  ): Promise<{ id: string; removed: true }>;
}
