import type { VolumeSizeEstimate } from '../docker.types';

export const DOCKER_VOLUME_SIZES = Symbol('DOCKER_VOLUME_SIZES');

/**
 * Cached Docker volume sizes. Reads never measure: they return the last stored
 * size with its age and state, and queue a background measurement for volumes
 * that need one, so callers such as backup estimates stay fast. A size in the
 * `unavailable` state cannot be measured until a helper image is available.
 */
export interface DockerVolumeSizesPort {
  /** One estimate per name, in the order given. */
  getCachedVolumeSizes(
    volumeNames: readonly string[],
  ): Promise<VolumeSizeEstimate[]>;
  /**
   * Queues a measurement of every volume and returns without waiting for it.
   * A measurement job measures every volume that needs it, one bounded batch
   * after another, and jobs start at most once a minute.
   */
  requestVolumeSizeRefresh(): { queued: true };
}
