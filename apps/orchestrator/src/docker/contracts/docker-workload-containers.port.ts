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

export type WorkloadContainerListing = Omit<
  WorkloadContainer,
  'health' | 'removedWhenOff'
>;

export type WorkloadContainerFailure =
  | 'not-found'
  /** Another container has the name by now, or the container has another name. */
  | 'replaced'
  /** The container belongs to Rebroid. */
  | 'protected'
  /** Rebroid cannot tell which containers are its own. */
  | 'unidentified'
  | 'paused'
  /** The engine answered that it will not. */
  | 'refused'
  | 'engine-away'
  /** The request was sent and its answer was lost, so it may have been carried out. */
  | 'uncertain';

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

export type WorkloadContainerAction = 'start' | 'stop' | 'kill' | 'restart';

export interface WorkloadContainerChangeOptions {
  /** Withdraws a change that was not sent. One that was sent is waited for. */
  signal?: AbortSignal;
  /** Asked when the change has its turn, before the container is checked again. */
  assertAllowed: () => void;
}

/**
 * The containers workflows may use. Every method refuses a container that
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
  /** `changed` is false when the container was in that state already. Nothing is sent twice. */
  change(
    ref: WorkloadContainerRef,
    action: WorkloadContainerAction,
    options: WorkloadContainerChangeOptions,
  ): Promise<{ changed: boolean }>;
}
