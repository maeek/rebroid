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
  /** Lock keys that the mutation keeps until it ends, also after it freed its place. */
  lastingResources?: readonly string[];
}

/**
 * A mutation, which may free its place once its request was sent and only the
 * answer is missing. Other mutations then go on, except host-wide ones and
 * those that share one of its lasting resources.
 */
export type DockerMutation<T> = (freePlace: () => void) => Promise<T>;
