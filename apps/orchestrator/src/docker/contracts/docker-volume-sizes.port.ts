import type { VolumeSizeEstimate } from '../docker.types';

export const DOCKER_VOLUME_SIZES = Symbol('DOCKER_VOLUME_SIZES');

/**
 * Cached Docker volume sizes. Reads never measure: they return the last stored
 * size with its age and queue a background measurement for stale or missing
 * entries, so callers such as backup estimates stay fast.
 */
export interface DockerVolumeSizesPort {
  /** One estimate per name, in the order given. */
  getCachedVolumeSizes(
    volumeNames: readonly string[],
  ): Promise<VolumeSizeEstimate[]>;
  /**
   * Queues a measurement of every volume and returns without waiting for it.
   * Measurements run one at a time and at most once a minute.
   */
  requestVolumeSizeRefresh(): { queued: true };
}
