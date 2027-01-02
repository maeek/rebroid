import type {
  VolumeSizeEstimate,
  VolumeSizeMeasurementCancellation,
  VolumeSizeMeasurementRequest,
} from '../docker.types';

/** Why a volume cannot be removed right now. */
export const volumeBeingMeasured =
  'This volume is being measured. Stop the measurement on the Volumes page or wait for it, then remove the volume.';

export const DOCKER_VOLUME_SIZES = Symbol('DOCKER_VOLUME_SIZES');

/**
 * Cached Docker volume sizes of one host. Reads never measure: they return the
 * last stored size with its age and state, so callers stay fast.
 * Sizes are measured only on request, one measurement at a time.
 */
export interface HostVolumeSizesPort {
  /** One estimate per name, in the order given. */
  getCachedVolumeSizes(
    volumeNames: readonly string[],
  ): Promise<VolumeSizeEstimate[]>;
  /**
   * Queues a measurement of the named volumes, or of every volume, and returns
   * without waiting for it. Volumes that no longer exist are left out. Throws
   * when the host has nothing to measure with.
   */
  requestVolumeSizeMeasurement(
    volumeNames?: readonly string[],
  ): Promise<VolumeSizeMeasurementRequest>;
  /**
   * Stops the running measurement and drops the volumes waiting for it. A
   * volume being measured keeps its last size and is not marked failed.
   */
  cancelVolumeSizeMeasurement(): VolumeSizeMeasurementCancellation;
  /** Whether the volume is being measured or waits for it, so that it must stay. */
  isMeasuring(volumeName: string): boolean;
  /** Drops what is known of a volume that was removed. */
  forgetVolume(volumeName: string): Promise<void>;
  /**
   * Measures every volume and resolves when the measurement finishes. Throws
   * when it could not measure some of them, naming them.
   */
  measureAllVolumeSizes(): Promise<{ measured: number }>;
}

export interface DockerVolumeSizesPort {
  /** Also for a host that is away: what was measured stays, and a request fails. */
  of(hostId: string): HostVolumeSizesPort;
}
