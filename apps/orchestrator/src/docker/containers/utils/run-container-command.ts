import {
  ContainerCommandError,
  runContainerCommand as runCommand,
} from '@rebroid/engine-adapter';
import type Dockerode from 'dockerode';
import {
  WorkloadContainerError,
  type ContainerCommand,
  type ContainerCommandOutput,
  type WorkloadContainerChangeOptions,
} from '../../contracts/docker-workload-containers.port';
import { failureAfterSending } from './workload-container-failure';

/** Runs one command for a workflow and waits for its exit code. */
export const runContainerCommand = async (
  container: Dockerode.Container,
  command: ContainerCommand,
  {
    signal,
    assertAllowed,
    onSent,
    timeoutMs,
  }: WorkloadContainerChangeOptions & { timeoutMs: number },
): Promise<ContainerCommandOutput> => {
  try {
    return await runCommand(container, {
      ...command,
      timeoutMs,
      signal,
      beforeStart: async () => {
        await assertAllowed(signal);
        onSent?.();
      },
    });
  } catch (error) {
    throw error instanceof ContainerCommandError
      ? workloadFailure(error)
      : error;
  }
};

const workloadFailure = ({ reason, cause }: ContainerCommandError) => {
  if (reason === 'timeout')
    return new WorkloadContainerError('timeout', { cause });
  if (reason === 'no-exit-code') return new WorkloadContainerError('uncertain');
  const failure = failureAfterSending(cause);
  // An exec that was only created runs nothing, so a lost answer is no doubt.
  if (reason === 'not-started' && failure.reason === 'uncertain')
    return new WorkloadContainerError('engine-away', { cause });
  // The container stopped or was paused after it was checked.
  return failure.status === 409
    ? new WorkloadContainerError('not-running', { cause }, 409)
    : failure;
};
