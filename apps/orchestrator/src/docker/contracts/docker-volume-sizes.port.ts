import type {
  VolumeSizeEstimate,
  VolumeSizeMeasurementCancellation,
  VolumeSizeMeasurementRequest,
} from '../docker.types';

export const DOCKER_VOLUME_SIZES = Symbol('DOCKER_VOLUME_SIZES');

/**
 * Cached Docker volume sizes. Reads never measure: they return the last stored
 * size with its age and state, so callers such as backup estimates stay fast.
 * Sizes are measured only on request, one measurement at a time.
 */
export interface DockerVolumeSizesPort {
  /** One estimate per name, in the order given. */
  getCachedVolumeSizes(
    volumeNames: readonly string[],
  ): Promise<VolumeSizeEstimate[]>;
  /**
   * Queues a measurement of the named volumes, or of every volume, and returns
   * without waiting for it. Volumes that no longer exist are left out. Throws
   * when no helper image is available to measure with.
   */
  requestVolumeSizeMeasurement(
    volumeNames?: readonly string[],
  ): Promise<VolumeSizeMeasurementRequest>;
  /**
   * Stops the running measurement and drops the volumes waiting for it. A
   * volume being measured keeps its last size and is not marked failed.
   */
  cancelVolumeSizeMeasurement(): VolumeSizeMeasurementCancellation;
  /**
   * Measures every volume and resolves when the measurement finishes. Throws
   * when it could not measure some of them, naming them.
   */
  measureAllVolumeSizes(): Promise<{ measured: number }>;
}
