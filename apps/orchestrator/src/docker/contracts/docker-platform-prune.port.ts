import type {
  DockerCleanUpPreview,
  DockerCleanUpRun,
  RunDockerCleanUp,
} from '@rebroid/core/contracts/docker-clean-up';

export const DOCKER_PLATFORM_PRUNE = Symbol('DOCKER_PLATFORM_PRUNE');

export type DockerCleanUpCounts = DockerCleanUpRun['removed'];

/** Removes what the saved settings call unused on Rebroid's own host, and never what is Rebroid's. */
export interface DockerPlatformPrunePort {
  /** What a full clean-up would remove now. */
  preview(): Promise<DockerCleanUpPreview>;
  /**
   * Every kind that the settings include. With a choice only what is in it, as
   * far as it is still unused. `onRemoved` hears of the counts as they grow.
   */
  pruneAll(
    choice?: RunDockerCleanUp,
    onRemoved?: (removed: DockerCleanUpCounts) => void,
  ): Promise<DockerCleanUpCounts>;
  // One kind, whether or not a full clean-up includes it.
  pruneContainers(): Promise<unknown>;
  pruneNetworks(): Promise<unknown>;
  pruneImages(): Promise<unknown>;
  pruneVolumes(): Promise<unknown>;
  pruneBuildCache(): Promise<unknown>;
}
