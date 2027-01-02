import type {
  DockerCleanUpPreview,
  DockerCleanUpRun,
  RunDockerCleanUp,
} from '@rebroid/core/contracts/docker-clean-up';

export const DOCKER_CLEAN_UP_HOSTS = Symbol('DOCKER_CLEAN_UP_HOSTS');

export type DockerCleanUpCounts = DockerCleanUpRun['removed'];

/** One thing that a clean-up came to. */
export interface DockerCleanUpItemResult {
  kind: 'container' | 'network' | 'image' | 'volume';
  id: string;
  name: string | null;
  /** Why it stayed, in Rebroid's words, or null when it is gone. */
  keptBecause: string | null;
}

export interface DockerCleanUpWatcher {
  /** Hears of the counts of a full clean-up as they grow. */
  removed?(counts: DockerCleanUpCounts): void;
  item?(result: DockerCleanUpItemResult): void;
  /** Hears of what the host could not do, in Rebroid's words. */
  warning?(text: string): void;
}

/** Removes what the saved settings call unused on one host, and never what is Rebroid's. */
export interface DockerPlatformPrunePort {
  /** What a full clean-up would remove now. */
  preview(): Promise<DockerCleanUpPreview>;
  /**
   * Every kind that the settings include. With a choice only what is in it, as
   * far as it is still unused.
   */
  pruneAll(
    choice?: RunDockerCleanUp,
    watcher?: DockerCleanUpWatcher,
  ): Promise<DockerCleanUpCounts>;
  // One kind, whether or not a full clean-up includes it.
  pruneContainers(watcher?: DockerCleanUpWatcher): Promise<unknown>;
  pruneNetworks(watcher?: DockerCleanUpWatcher): Promise<unknown>;
  pruneImages(watcher?: DockerCleanUpWatcher): Promise<unknown>;
  pruneVolumes(watcher?: DockerCleanUpWatcher): Promise<unknown>;
  /** The bytes that became free, or null for an engine without a cache of builds. */
  pruneBuildCache(watcher?: DockerCleanUpWatcher): Promise<number | null>;
}

export interface DockerCleanUpHostsPort {
  /** Its calls fail for a host that is unknown or not connected. */
  of(hostId: string): DockerPlatformPrunePort;
}
