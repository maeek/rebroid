import type { DockerEngine, DockerHost } from '@rebroid/core/contracts/docker';
import type { EngineInventory } from '@rebroid/engine-adapter';
import type {
  ContainerLogEntry,
  ContainerLogRequest,
  EnginePorts,
  EngineRef,
} from '@rebroid/engine-adapter/contracts';

/** What a failure of a remote host's ports means for a request. */
export { engineRejection, explainedChange } from '../hosts/engine-errors';

export const DOCKER_HOSTS = Symbol('DOCKER_HOSTS');

export type DockerHostSummary = DockerHost;

/** The engine of a host other than Rebroid's own. Its calls fail with an `EngineError`. */
export interface RemoteDockerHost {
  ports: EnginePorts;
  /** The lists of the host, from memory. */
  inventory: EngineInventory;
}

export interface DockerHostsPort {
  /** Rebroid's own host first, then by name the hosts whose agent serves an engine, also while they are away. */
  list(): Promise<DockerHostSummary[]>;
  /** What the engine of a host says about itself now. Refuses a host that is unknown or not connected. */
  engine(hostId: string): Promise<DockerEngine>;
  /** Whether there is such a host, also while it is off or away. */
  isKnown(hostId: string): boolean;
  /** Refuses a host that is unknown or not connected. */
  remote(hostId: string): RemoteDockerHost;
  /** Reads a whole log of a remote host. Fails as `too-large` past `maxBytes`. */
  readRemoteLogs(
    ref: EngineRef,
    request: ContainerLogRequest,
    maxBytes: number,
  ): Promise<ContainerLogEntry[]>;
}
