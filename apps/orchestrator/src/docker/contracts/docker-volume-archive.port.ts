import type { Readable } from 'node:stream';

export const DOCKER_VOLUME_ARCHIVE = Symbol('DOCKER_VOLUME_ARCHIVE');

/**
 * Moves Docker volume contents through a short-lived helper container that
 * runs the app image without secrets, network or the Docker socket. Each
 * transfer holds the volume's mutation lock and a long-operation slot until
 * the helper is removed, even after cancellation.
 */
export interface DockerVolumeArchivePort {
  /** False when no helper image can be resolved (not in a container and BACKUP_HELPER_IMAGE unset). */
  helperAvailable(): Promise<boolean>;
  /**
   * Streams `tar | zstd` of the volume (read-only mount, CAP_DAC_READ_SEARCH
   * only). `excludes` are GNU tar patterns relative to the volume root, each
   * starting with `./`. The helper is removed after consume settles.
   * Backups no longer call it: the helper test makes archives like those of older releases with it.
   */
  exportVolume(request: {
    volumeName: string;
    excludes: readonly string[];
    signal: AbortSignal;
    consume: (archive: Readable, signal: AbortSignal) => Promise<void>;
  }): Promise<void>;
  /** Extracts a tar.zst stream into an existing volume (read-write mount; CHOWN FOWNER DAC_OVERRIDE MKNOD SETFCAP). */
  importVolume(request: {
    volumeName: string;
    source: Readable;
    signal: AbortSignal;
  }): Promise<void>;
  /** Copies one volume into another, keeping numeric ownership, modes, xattrs and ACLs. */
  copyVolume(request: {
    sourceVolume: string;
    targetVolume: string;
    signal: AbortSignal;
  }): Promise<void>;
  /** Deletes every file in the volume and keeps the volume. */
  emptyVolume(request: {
    volumeName: string;
    signal: AbortSignal;
  }): Promise<void>;
  /** Free bytes on the filesystem that holds Docker volumes, or null when it cannot be measured. */
  volumeFilesystemFreeBytes(signal?: AbortSignal): Promise<number | null>;
  listVolumes(): Promise<
    Array<{ name: string; labels: Record<string, string> }>
  >;
  volumeExists(name: string): Promise<boolean>;
  /** Names of running device runtime containers under this resource prefix; they hold their volumes in use. */
  runningDeviceRuntimes(): Promise<string[]>;
  /**
   * Names of the other running containers that mount what Rebroid's own has at
   * this path. Empty where Rebroid runs in no container.
   */
  runningContainersSharing(path: string): Promise<string[]>;
  /** Creates a device volume with the same labels device starts use. */
  createDeviceVolume(request: {
    applicationId: string;
    volumeName: string;
    profileName: string | null;
  }): Promise<void>;
  /**
   * Creates a non-device volume (pre-restore copies) labelled
   * com.rebroid.managed=true, com.rebroid.component=<component>, the resource
   * prefix and the given labels. Refuses a name that already exists.
   */
  createVolume(request: {
    name: string;
    component: string;
    labels?: Record<string, string>;
  }): Promise<void>;
  /** Removes the volume; a missing volume is not an error. */
  removeVolume(name: string): Promise<void>;
}

/** Thrown by transfers when no helper image can be resolved. */
export class VolumeArchiveHelperUnavailableError extends Error {
  constructor() {
    super(
      'No volume archive helper image is available. Run the orchestrator in its container or set BACKUP_HELPER_IMAGE.',
    );
    this.name = 'VolumeArchiveHelperUnavailableError';
  }
}
