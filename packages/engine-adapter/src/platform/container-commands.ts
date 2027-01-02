import type Dockerode from 'dockerode';
import { EngineError } from '../contracts/engine-error';
import {
  commandReachesHost,
  type CommandRequest,
  type ContainerCommandOutput,
  type EngineRef,
} from '../contracts/engine-ports';
import type { LocalEngine } from '../engine/local-engine';
import {
  ContainerCommandError,
  runContainerCommand,
} from './container-command';
import {
  commandRefusalOf,
  ownMountsOf,
  withVolumeHostPaths,
} from './container-host-access';
import { engineFailure } from './engine-failure';
import type { EngineGuard } from './engine-guard';

/** As many as Rebroid runs on its own host. */
const maxCommands = 16;

const missing = 'This container no longer exists.';
const notRunning = 'This container is not running.';
const paused = 'This container is paused. Resume it first.';

/** The commands that somebody runs through the ports, in containers that lead neither to the host nor to the agent's data. */
export class ContainerCommands {
  private running = 0;

  constructor(
    private readonly engine: LocalEngine,
    private readonly guard: EngineGuard,
    private readonly ownContainerId: string | null,
  ) {}

  async run(
    { id }: EngineRef,
    { command, user, workingDirectory, timeoutMs }: CommandRequest,
    signal: AbortSignal | undefined,
  ): Promise<ContainerCommandOutput> {
    if (this.running >= maxCommands)
      throw new EngineError(
        'refused',
        'Too many container commands are running on this host.',
      );
    this.running += 1;
    try {
      signal?.throwIfAborted();
      const inspect = await this.inspect(id, signal);
      await this.assertAllowed(inspect, signal);
      if (inspect.State.Paused) throw new EngineError('conflict', paused);
      if (!inspect.State.Running || inspect.State.Restarting)
        throw new EngineError('conflict', notRunning);
      return await runContainerCommand(
        this.engine.streamDocker.getContainer(inspect.Id),
        {
          command,
          user: user ?? undefined,
          workingDirectory: workingDirectory ?? undefined,
          timeoutMs,
          signal,
        },
      );
    } catch (error) {
      throw failureOf(error, signal);
    } finally {
      this.running -= 1;
    }
  }

  private async assertAllowed(
    inspect: Dockerode.ContainerInspectInfo,
    signal: AbortSignal | undefined,
  ) {
    const refusal =
      this.guard.container(inspect) ??
      this.guard.labelled(inspect.Config?.Labels ?? {});
    if (refusal !== null) throw new EngineError('refused', refusal);
    const own = this.ownContainerId
      ? await this.inspect(this.ownContainerId, signal)
      : null;
    const mounted = await withVolumeHostPaths(inspect, (name) =>
      this.volume(name, signal),
    );
    if (
      commandRefusalOf(
        mounted,
        own && ownMountsOf(own),
        this.engine.localSocketPath,
      )
    )
      throw new EngineError('refused', commandReachesHost);
  }

  private inspect(id: string, signal: AbortSignal | undefined) {
    return this.engine.read(
      (abortSignal) =>
        this.engine.docker.getContainer(id).inspect({ abortSignal }),
      `Inspect container ${id}`,
      { signal },
    );
  }

  private volume(name: string, signal: AbortSignal | undefined) {
    return this.engine
      .read(
        (abortSignal) =>
          this.engine.docker.getVolume(name).inspect({ abortSignal }),
        `Inspect volume ${name}`,
        { signal },
      )
      .catch((error: unknown) => {
        if (this.engine.isDockerNotFound(error)) return null;
        throw error;
      });
  }
}

const failureOf = (error: unknown, signal: AbortSignal | undefined) => {
  if (!(error instanceof ContainerCommandError))
    return engineFailure(error, { changes: false, missing, signal });
  const { reason, cause } = error;
  if (reason === 'timeout')
    return new EngineError('timeout', 'The command did not end in time.', {
      cause,
    });
  if (reason === 'no-exit-code')
    return new EngineError('connection-lost', undefined, { cause: error });
  const failure = engineFailure(cause, {
    changes: reason === 'failed',
    missing,
    refused: notRunning,
    signal,
  });
  // Nothing of it ran, so nobody has to wonder whether it goes on.
  return reason === 'not-started' &&
    failure instanceof EngineError &&
    failure.kind === 'timeout'
    ? new EngineError('unavailable', undefined, { cause })
    : failure;
};
