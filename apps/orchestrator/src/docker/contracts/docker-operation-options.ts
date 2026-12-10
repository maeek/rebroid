import type { OperationDeadline } from '../../common/operation-deadline';

export interface DockerOperationOptions {
  deadline?: OperationDeadline;
  signal?: AbortSignal;
  /** Observes admission after queue residence; must not affect operation behavior. */
  onDispatched?: () => void;
}

export interface DockerMutationOptions extends DockerOperationOptions {
  /**
   * Lock keys for every Docker object the mutation changes (see
   * `dockerResource`). Omit them only for host-wide mutations such as prune,
   * which then run alone.
   */
  resources?: readonly string[];
}
