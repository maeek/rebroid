import type { StorageVolumeGroup } from '@rebroid/core/contracts/storage';

export const DOCKER_STORAGE = Symbol('DOCKER_STORAGE');

/** A volume or folder of the host inside Rebroid's own container. */
export interface OwnMount {
  /** Where the container sees it. */
  path: string;
  hostPath: string;
  /** Null for a folder of the host. */
  volume: string | null;
}

export interface DockerStorage {
  /** The folder of the host where the engine keeps everything. */
  dataRoot: string | null;
  storageDriver: string | null;
  /** Null when Rebroid runs in a container that the engine does not know. Empty outside a container. */
  ownMounts: OwnMount[] | null;
  /** By the kind of machine, without the volumes of `ownMounts`. */
  volumes: StorageVolumeGroup[];
}

/** Where the engine of Rebroid's own host keeps data, and how much. It measures nothing. */
export interface DockerStoragePort {
  /** Whether Rebroid runs in a container. This asks no engine. */
  readonly inContainer: boolean;
  read(): Promise<DockerStorage>;
}
