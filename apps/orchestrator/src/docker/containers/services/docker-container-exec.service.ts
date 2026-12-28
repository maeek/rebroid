import { Injectable } from '@nestjs/common';
import type Dockerode from 'dockerode';
import { PassThrough, type Duplex } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { OperationDeadline } from '../../../common/operation-deadline';
import { dockerOperationScope } from '@rebroid/engine-adapter';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import {
  ContainerCommandFailedException,
  ContainerCommandResult,
} from '../../docker.types';
import { formatContainerCommandFailureMessage } from '../../utils/docker-engine.utils';
import type {
  DeviceGuestShellOptions,
  DeviceGuestShellPort,
} from '../../../device-runtime/contracts/device-guest-shell.port';

/** Runs commands with `docker exec`, also those of an Android guest. */
@Injectable()
export class DockerContainerExecService implements DeviceGuestShellPort {
  constructor(private readonly engine: DockerEngineService) {}

  async run(
    containerId: string,
    command: string[],
    options: DeviceGuestShellOptions = {},
  ) {
    await this.runWithOutput(containerId, command, options);
  }

  async runWithOutput(
    containerId: string,
    command: string[],
    options: DeviceGuestShellOptions = {},
  ): Promise<ContainerCommandResult> {
    const configuredTimeoutMs = options.timeoutMs ?? options.guestTimeoutMs;
    const budgetMs = Math.min(
      configuredTimeoutMs ?? Infinity,
      options.deadline?.remainingMs() ?? Infinity,
    );
    const scoped =
      options.deadline !== undefined || options.guestTimeoutMs !== undefined;
    const deadline =
      scoped && Number.isFinite(budgetMs)
        ? new OperationDeadline(budgetMs)
        : undefined;
    const output = await this.engine.longOperation(
      'container_exec',
      `Execute command in container ${containerId}`,
      async (docker, signal) => {
        deadline?.throwIfExpired();
        signal.throwIfAborted();
        const guestTimeoutMs = boundedGuestTimeout(
          options.guestTimeoutMs,
          deadline,
        );
        const exec = await docker.getContainer(containerId).exec({
          Cmd: withGuestTimeout(command, guestTimeoutMs),
          AttachStdout: true,
          AttachStderr: true,
          abortSignal: signal,
        });
        deadline?.throwIfExpired();
        signal.throwIfAborted();
        return this.runAttachedExec(docker, exec, signal, guestTimeoutMs);
      },
      configuredTimeoutMs,
      {
        deadline,
        signal: options.signal,
        onDispatched: options.onDispatched,
        waitForCleanup: true,
      },
    );
    return commandResult(command, output);
  }

  /**
   * Starts the exec and collects its output. A bounded guest mutation keeps
   * its stream owned until the guest exits, because a client-side abort does
   * not stop the guest process.
   */
  private async runAttachedExec(
    docker: Dockerode,
    exec: Dockerode.Exec,
    signal: AbortSignal,
    guestTimeoutMs: number | undefined,
  ): Promise<ExecOutput> {
    const guestScope =
      guestTimeoutMs === undefined
        ? undefined
        : dockerOperationScope({
            deadline: new OperationDeadline(guestTimeoutMs + 2_000),
          });
    const executionSignal = guestScope?.signal ?? signal;
    let guestDrainUntil = 0;
    let startRequested = false;
    let guestExited = false;
    try {
      startRequested = true;
      const stream = await exec.start({ abortSignal: executionSignal });
      if (guestTimeoutMs !== undefined)
        guestDrainUntil = performance.now() + guestTimeoutMs + 1_000;
      const output = await collectExecOutput(docker, stream, executionSignal);
      // Stream completion confirms guest exit before the result inspection.
      guestExited = true;
      guestDrainUntil = 0;
      const inspect =
        guestTimeoutMs !== undefined
          ? await exec.inspect({ abortSignal: AbortSignal.timeout(1_000) })
          : await exec.inspect({ abortSignal: signal });
      return { inspect, ...output };
    } catch (error) {
      if (guestTimeoutMs !== undefined && startRequested && !guestExited) {
        // An uncertain start or broken stream can leave the command running.
        // Retain ownership through its bounded guest kill allowance.
        if (guestDrainUntil === 0)
          guestDrainUntil = performance.now() + guestTimeoutMs + 1_000;
        await delay(Math.max(0, guestDrainUntil - performance.now()));
      }
      throw error;
    } finally {
      guestScope?.dispose();
    }
  }
}

interface ExecOutput {
  inspect: Dockerode.ExecInspectInfo;
  stdoutText: string;
  stderrText: string;
}

/** Caps the guest timeout by the remaining deadline. */
function boundedGuestTimeout(
  guestTimeoutMs: number | undefined,
  deadline: OperationDeadline | undefined,
) {
  if (guestTimeoutMs === undefined) return undefined;
  return Math.max(
    1,
    Math.min(guestTimeoutMs, deadline?.remainingMs() ?? guestTimeoutMs),
  );
}

function withGuestTimeout(command: string[], guestTimeoutMs?: number) {
  if (guestTimeoutMs === undefined) return command;
  return [
    'timeout',
    '-k',
    '1s',
    `${Math.max(1, guestTimeoutMs - 1_000) / 1_000}s`,
    ...command,
  ];
}

async function collectExecOutput(
  docker: Dockerode,
  stream: Duplex,
  signal: AbortSignal,
) {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const stdoutChunks: Buffer[] = [];
  const stderrChunks: Buffer[] = [];
  const abort = () => stream.destroy(new Error('Container exec aborted.'));
  signal.addEventListener('abort', abort, { once: true });
  stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
  stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));
  docker.modem.demuxStream(stream, stdout, stderr);
  try {
    await new Promise<void>((resolve, reject) => {
      stream.on('end', resolve);
      stream.on('error', reject);
      if (signal.aborted) abort();
    });
  } finally {
    signal.removeEventListener('abort', abort);
  }
  return {
    stdoutText: Buffer.concat(stdoutChunks).toString('utf-8'),
    stderrText: Buffer.concat(stderrChunks).toString('utf-8'),
  };
}

function commandResult(
  command: string[],
  { inspect, stdoutText, stderrText }: ExecOutput,
): ContainerCommandResult {
  const exitCode = inspect.ExitCode ?? 0;
  if (exitCode !== 0) {
    throw new ContainerCommandFailedException({
      message: formatContainerCommandFailureMessage({
        command,
        exitCode,
        stdout: stdoutText,
        stderr: stderrText,
      }),
      command,
      exitCode,
      stdout: stdoutText,
      stderr: stderrText,
    });
  }
  return { stdout: stdoutText, stderr: stderrText, exitCode };
}
