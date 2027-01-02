import type { ContainerCommandOutput } from '@rebroid/engine-adapter/contracts';

export type { ContainerCommandOutput };

export const DOCKER_WORKLOAD_CONTAINERS = Symbol('DOCKER_WORKLOAD_CONTAINERS');

/** A container as a workflow is bound to it: the id decides, and the name must still be the same. */
export interface WorkloadContainerRef {
  id: string;
  name: string;
}

export type WorkloadContainerState =
  'running' | 'off' | 'paused' | 'restarting' | 'other';

/** A Docker container that does not belong to Rebroid. */
export interface WorkloadContainer extends WorkloadContainerRef {
  image: string;
  composeProject: string | null;
  state: WorkloadContainerState;
  /** Null when the container has no health check. */
  health: 'healthy' | 'unhealthy' | 'starting' | null;
  /** The engine removes the container as soon as it is off. */
  removedWhenOff: boolean;
}

export type WorkloadContainerListing = Pick<
  WorkloadContainer,
  'id' | 'name' | 'image' | 'composeProject'
>;

export type WorkloadContainerFailure =
  | 'not-found'
  /** The container is gone and another one has its name. */
  | 'replaced'
  /** The container is still there, under another name. */
  | 'renamed'
  /** The container belongs to Rebroid. */
  | 'protected'
  /** Rebroid cannot tell which containers are its own. */
  | 'unidentified'
  /** Commands would reach the host or Rebroid's data from this container. */
  | 'host-access'
  | 'paused'
  | 'not-running'
  /** As many commands as Rebroid allows are running. */
  | 'too-many'
  /** The engine answered that it will not. */
  | 'refused'
  | 'engine-away'
  /** The request was sent and its answer was lost, so it may have been carried out. */
  | 'uncertain'
  /** The time limit of a command ended. The command itself may go on. */
  | 'timeout'
  /** The agent of the host said why. The message of the cause is safe to show. */
  | 'explained';

/** Why the engine or Rebroid did not do it. It holds no text for people. */
export class WorkloadContainerError extends Error {
  constructor(
    readonly reason: WorkloadContainerFailure,
    options?: ErrorOptions,
    /** The engine's HTTP status, when it answered. */
    readonly status?: number,
  ) {
    super(`Container operation ended with "${reason}".`, options);
  }
}

export type WorkloadContainerAction =
  'start' | 'stop' | 'kill' | 'restart' | 'pause' | 'unpause';

export interface WorkloadContainerChangeOptions {
  /** Withdraws a change that was not sent. One that was sent is waited for. */
  signal?: AbortSignal;
  /** Asked when the change has its turn, before the container is checked again. Throws to refuse it. */
  assertAllowed: (signal?: AbortSignal) => void | Promise<void>;
  /** Called right before a request that changes the container or starts the command. */
  onSent?: () => void;
}

export interface ContainerCommand {
  /** The program and its arguments, passed on as they are. */
  command: readonly string[];
  user?: string;
  workingDirectory?: string;
}

/** A container with its host. */
export interface HostWorkloadContainer extends WorkloadContainerListing {
  hostId: string;
  /** Null on Rebroid's own host. */
  hostName: string | null;
}

/** The containers workflows may use, by the host that they run on. */
export interface WorkloadContainerHostsPort {
  /** Of a host that is unknown or away as well: every method then fails as `engine-away`. */
  on(hostId: string): DockerWorkloadContainersPort;
  /**
   * The containers of every host that answers. `failure` says why those of
   * Rebroid's own host are missing, and is null when they are not.
   */
  list(): Promise<{ containers: HostWorkloadContainer[]; failure: unknown }>;
}

/**
 * The containers of one host that workflows may use. Every method refuses a container that
 * belongs to Rebroid, and checks it itself, so a caller cannot leave it out.
 */
export interface DockerWorkloadContainersPort {
  list(): Promise<WorkloadContainerListing[]>;
  /** Looks a container up by its whole name, never by a part of its id. */
  find(name: string, signal?: AbortSignal): Promise<WorkloadContainer>;
  read(
    ref: WorkloadContainerRef,
    signal?: AbortSignal,
  ): Promise<WorkloadContainer>;
  /**
   * `changed` is false when the container was in that state already. Nothing is
   * sent twice, except a kill that found a restart under way: it is sent again
   * to what the restart started. A kill does not wait for an earlier stop.
   */
  change(
    ref: WorkloadContainerRef,
    action: WorkloadContainerAction,
    options: WorkloadContainerChangeOptions,
  ): Promise<{ changed: boolean }>;
  /**
   * The newest lines of the log, also of a container that is off: at most
   * `tail`, and fewer when they are longer than 64 KiB together. Fails as
   * `refused` when the engine does not keep the log.
   */
  readLogs(
    ref: WorkloadContainerRef,
    options: { tail: number; signal?: AbortSignal },
  ): Promise<string[]>;
  /**
   * Runs a command to its end, whatever its exit code. The signal and the time
   * limit only end the waiting: an engine cannot stop a command it started.
   */
  run(
    ref: WorkloadContainerRef,
    command: ContainerCommand,
    options: WorkloadContainerChangeOptions & { timeoutMs: number },
  ): Promise<ContainerCommandOutput>;
}
