import type Dockerode from 'dockerode';
import { addAbortSignal } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import type { ContainerCommandOutput } from '../contracts/engine-ports';
import { CommandOutput } from './command-output';

const createTimeoutMs = 10_000;
/** The engine can close the output a moment before it knows the exit code. */
const exitCodeDelaysMs = [0, 100, 300, 600, 1_000];

/**
 * How far a command came. `not-started`: nothing of it ran. `failed`: it was
 * sent, and the cause says what the engine answered. `timeout`: nobody waits
 * any longer, and it may go on. `no-exit-code`: its output ended, and the
 * engine does not say how it went.
 */
export class ContainerCommandError extends Error {
  override name = 'ContainerCommandError';

  constructor(
    readonly reason: 'not-started' | 'failed' | 'timeout' | 'no-exit-code',
    options?: ErrorOptions,
  ) {
    super(`The command ended with "${reason}".`, options);
  }
}

export interface ContainerCommandOptions {
  /** The program and its arguments, passed on as they are. */
  command: readonly string[];
  user?: string;
  workingDirectory?: string;
  timeoutMs: number;
  /** Ends the waiting. An engine cannot stop a command that it started. */
  signal?: AbortSignal;
  /** Called right before the command starts. Throws to refuse it. */
  beforeStart?: () => void | Promise<void>;
}

/** Runs one command and waits for its exit code. Nothing in it is sent twice. */
export const runContainerCommand = async (
  container: Dockerode.Container,
  {
    command,
    user,
    workingDirectory,
    timeoutMs,
    signal,
    beforeStart,
  }: ContainerCommandOptions,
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
      throw new ContainerCommandError('not-started', { cause: error });
    });
  await beforeStart?.();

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
      throw new ContainerCommandError('timeout', { cause: error });
    if (error instanceof ContainerCommandError) throw error;
    throw new ContainerCommandError('failed', { cause: error });
  }
};

const anySignal = (signal: AbortSignal | undefined, other: AbortSignal) =>
  signal ? AbortSignal.any([signal, other]) : other;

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
  throw new ContainerCommandError('no-exit-code');
};
