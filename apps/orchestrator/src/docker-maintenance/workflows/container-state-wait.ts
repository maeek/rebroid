import { setTimeout as delay } from 'node:timers/promises';
import type { awaitedStates } from '@rebroid/core/automation/target-capabilities';
import {
  WorkloadContainerError,
  type DockerWorkloadContainersPort,
  type WorkloadContainer,
  type WorkloadContainerRef,
} from '../../docker/contracts/docker-workload-containers.port';
import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';
import { containerOperationFailure } from './container-failure';

export const lookIntervalMs = 2_000;

type AwaitedState = (typeof awaitedStates)['container'][number];

const labels: Record<AwaitedState, string> = {
  running: 'the container to run',
  'shut-off': 'the container to be off',
  healthy: 'the health check of the container to pass',
};

const isReached = (
  { state: current, health }: WorkloadContainer,
  state: AwaitedState,
) => {
  if (state === 'shut-off') return current === 'off';
  if (current !== 'running') return false;
  if (state === 'running') return true;
  if (health === null)
    throw new TargetOperationError(
      'The container has no health check.',
      'unsupported',
    );
  return health === 'healthy';
};

interface ContainerStateWait {
  containers: Pick<DockerWorkloadContainersPort, 'read'>;
  ref: WorkloadContainerRef;
  /** The engine removes the container as soon as it is off. */
  removedWhenOff: boolean;
  state: AwaitedState;
  timeoutMs: number;
  signal?: AbortSignal;
  /** Throws when the run may no longer look at the container. */
  assertAllowed: () => void;
}

/** Looks at a container until it is in a state. An engine that restarts does not end the wait. */
export const waitForContainerState = async ({
  containers,
  ref,
  removedWhenOff,
  state,
  timeoutMs,
  signal,
  assertAllowed,
}: ContainerStateWait): Promise<void> => {
  const expiry = AbortSignal.timeout(timeoutMs);
  const ends = signal ? AbortSignal.any([signal, expiry]) : expiry;
  const look = async () => {
    try {
      return isReached(await containers.read(ref, ends), state);
    } catch (error) {
      ends.throwIfAborted();
      if (!(error instanceof WorkloadContainerError)) throw error;
      if (error.reason === 'engine-away') return false;
      const isGone = ['not-found', 'replaced'].includes(error.reason);
      if (isGone && removedWhenOff && state === 'shut-off') return true;
      throw containerOperationFailure('Waiting', error);
    }
  };
  try {
    for (;;) {
      ends.throwIfAborted();
      assertAllowed();
      if (await look()) return;
      await delay(lookIntervalMs, undefined, { signal: ends });
    }
  } catch (error) {
    signal?.throwIfAborted();
    if (!expiry.aborted) throw error;
    throw new TargetOperationError(
      `Timed out waiting for ${labels[state]}.`,
      'failed',
      { timedOut: true },
    );
  }
};
