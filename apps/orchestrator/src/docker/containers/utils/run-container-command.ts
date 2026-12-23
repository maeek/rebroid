import type Dockerode from 'dockerode';
import { addAbortSignal } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import {
  WorkloadContainerError,
  type ContainerCommand,
  type ContainerCommandOutput,
  type WorkloadContainerChangeOptions,
} from '../../contracts/docker-workload-containers.port';
import { CommandOutput } from './command-output';
import { failureAfterSending } from './workload-container-failure';

const createTimeoutMs = 10_000;
/** The engine can close the output a moment before it knows the exit code. */
const exitCodeDelaysMs = [0, 100, 300, 600, 1_000];

/** Runs one command and waits for its exit code. Nothing in it is sent twice. */
export const runContainerCommand = async (
  container: Dockerode.Container,
  { command, user, workingDirectory }: ContainerCommand,
  {
    signal,
    assertAllowed,
    onSent,
    timeoutMs,
  }: WorkloadContainerChangeOptions & { timeoutMs: number },
): Promise<ContainerCommandOutput> => {
  const exec = await container
    .exec({
      Cmd: [...command],
      AttachStdin: false,
      AttachStdout: true,
      AttachStderr: true,
      Tty: false,
      Privileged: false,
      ...(user && { User: user }),
      ...(workingDirectory && { WorkingDir: workingDirectory }),
      abortSignal: anySignal(signal, AbortSignal.timeout(createTimeoutMs)),
    })
    .catch((error: unknown) => {
      signal?.throwIfAborted();
      // An exec that was only created runs nothing, so a lost answer is no doubt.
      const failure = failureAfterSending(error);
      throw failure.reason === 'uncertain'
        ? new WorkloadContainerError('engine-away', { cause: error })
        : commandFailure(failure);
    });
  await assertAllowed(signal);
  onSent?.();

  const limit = AbortSignal.timeout(timeoutMs);
  const waiting = anySignal(signal, limit);
  const output = new CommandOutput();
  try {
    const stream = await exec.start({
      Detach: false,
      Tty: false,
      abortSignal: waiting,
    });
    stream.on('error', () => undefined);
    addAbortSignal(waiting, stream);
    for await (const chunk of stream) output.push(chunk as Buffer);
    return { exitCode: await exitCodeOf(exec, waiting), ...output.result() };
  } catch (error) {
    signal?.throwIfAborted();
    if (limit.aborted)
      throw new WorkloadContainerError('timeout', { cause: error });
    if (error instanceof WorkloadContainerError) throw error;
    throw commandFailure(failureAfterSending(error));
  }
};

const anySignal = (signal: AbortSignal | undefined, other: AbortSignal) =>
  signal ? AbortSignal.any([signal, other]) : other;

/** The container stopped or was paused after it was checked. */
const commandFailure = (failure: WorkloadContainerError) =>
  failure.status === 409
    ? new WorkloadContainerError('not-running', { cause: failure.cause }, 409)
    : failure;

/** A missing exit code is never taken for success. */
const exitCodeOf = async (exec: Dockerode.Exec, signal: AbortSignal) => {
  for (const wait of exitCodeDelaysMs) {
    await delay(wait, undefined, { signal });
    try {
      const { Running, ExitCode } = await exec.inspect({ abortSignal: signal });
      if (!Running && typeof ExitCode === 'number') return ExitCode;
    } catch {
      signal.throwIfAborted();
    }
  }
  throw new WorkloadContainerError('uncertain');
};
