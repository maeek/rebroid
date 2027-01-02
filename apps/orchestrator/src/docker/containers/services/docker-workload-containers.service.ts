import { Injectable, Logger } from '@nestjs/common';
import type Dockerode from 'dockerode';
import { openEngineLogs, readNewestLogs } from '@rebroid/engine-adapter';
import { connectionNeverMade } from '../../../common/errors/connection-never-made';
import { isEngineUnavailable } from '../../../common/errors/engine-unavailable';
import {
  OperationDeadline,
  OperationDeadlineExceededError,
} from '../../../common/operation-deadline';
import {
  WorkloadContainerError,
  type ContainerCommand,
  type DockerWorkloadContainersPort,
  type WorkloadContainerAction,
  type WorkloadContainerChangeOptions,
  type WorkloadContainerRef,
  type WorkloadContainerState,
} from '../../contracts/docker-workload-containers.port';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import {
  commandRefusalOf,
  factsOfInspect,
  factsOfListed,
  protectionOf,
  type RebroidIdentity,
} from '../../utils/protected-container';
import { withVolumeHostPaths } from '../../utils/volume-host-paths';
import {
  answerLimitMs,
  listedWorkloadContainer,
  stateOfInspect,
  workloadContainerOf,
} from '../utils/workload-container';
import {
  dockerStatusOf,
  engineRefusal,
  failureAfterSending,
} from '../utils/workload-container-failure';
import { runContainerCommand } from '../utils/run-container-command';
import { DockerContainerLifecycleService } from './docker-container-lifecycle.service';
import { DockerRebroidIdentityService } from './docker-rebroid-identity.service';

const checkTimeoutMs = 10_000;
/** Shorter than the 10 s that the web app waits, so that it learns why there is no list. */
const listTimeoutMs = 5_000;

// Without `t` the engine takes the container's own stop time.
const requests: Record<
  WorkloadContainerAction,
  (container: Dockerode.Container, abortSignal: AbortSignal) => Promise<unknown>
> = {
  start: (container, abortSignal) => container.start({ abortSignal }),
  stop: (container, abortSignal) => container.stop({ abortSignal }),
  restart: (container, abortSignal) => container.restart({ abortSignal }),
  kill: (container, abortSignal) =>
    container.kill({ signal: 'SIGKILL', abortSignal }),
  pause: (container, abortSignal) => container.pause({ abortSignal }),
  unpause: (container, abortSignal) => container.unpause({ abortSignal }),
};

const maxCommands = 16;
const maxLogBytes = 64 * 1024;

/** Whether the container is as the action would leave it. Throws when the action does not fit its state. */
const isDone = (
  action: WorkloadContainerAction,
  state: WorkloadContainerState,
) => {
  switch (action) {
    case 'start':
    case 'restart':
      if (state === 'paused') throw new WorkloadContainerError('paused');
      return action === 'start' && state === 'running';
    case 'stop':
    case 'kill':
      return state === 'off';
    case 'pause':
    case 'unpause':
      if (state === 'off') throw new WorkloadContainerError('not-running');
      return state === (action === 'pause' ? 'paused' : 'running');
  }
};

@Injectable()
export class DockerWorkloadContainersService implements DockerWorkloadContainersPort {
  private readonly logger = new Logger(DockerWorkloadContainersService.name);
  /** Commands have places of their own, so a long one cannot hold up a device. */
  private commands = 0;
  /** The containers whose restart was sent and not answered. */
  private readonly restarting = new Set<string>();

  constructor(
    private readonly engine: DockerEngineService,
    private readonly lifecycle: DockerContainerLifecycleService,
    private readonly rebroid: DockerRebroidIdentityService,
  ) {}

  async list() {
    const rows = await this.checking(
      undefined,
      ({ deadline }) =>
        this.engine.readForPage(() =>
          this.engine.coalesceRead(
            'workload-containers',
            (signal) =>
              this.engine.docker.listContainers({
                all: true,
                abortSignal: signal,
              }),
            'List containers for workflows',
            { deadline },
          ),
        ),
      listTimeoutMs,
    );
    const rebroid = await this.identity();
    const all = rows.map(factsOfListed);
    const lookup = async (reference: string) =>
      all.find(({ id, name }) => id === reference || name === reference) ??
      null;
    const free = await Promise.all(
      all.map(
        async (facts) =>
          facts.name !== '' &&
          (await protectionOf(facts, rebroid, lookup)) === null,
      ),
    );
    return all.filter((_, index) => free[index]).map(listedWorkloadContainer);
  }

  async find(name: string, signal?: AbortSignal) {
    const listed = await this.byName(name, signal);
    if (!listed) throw new WorkloadContainerError('not-found');
    return this.read({ id: listed.Id, name }, signal);
  }

  async read(ref: WorkloadContainerRef, signal?: AbortSignal) {
    return workloadContainerOf(await this.checked(ref, signal));
  }

  async change(
    ref: WorkloadContainerRef,
    action: WorkloadContainerAction,
    options: WorkloadContainerChangeOptions,
  ) {
    const { changed, restarting } = await this.turn(ref, action, options);
    if (action !== 'kill' || !restarting) return { changed };
    // The engine starts a container again that is killed while it restarts.
    const again = await this.turn(ref, action, options, true);
    return { changed: changed || again.changed };
  }

  /**
   * Checks and changes a container when it has its turn. A stop or restart can
   * take minutes, so it frees its place once it was sent. Later changes from
   * workflows wait for its answer, except a kill.
   */
  private turn(
    ref: WorkloadContainerRef,
    action: WorkloadContainerAction,
    { signal, assertAllowed, onSent }: WorkloadContainerChangeOptions,
    waitsForAnswers = action !== 'kill',
  ) {
    const stops = action === 'stop' || action === 'restart';
    return this.engine.mutate(
      async (freePlace) => {
        const restarting = this.restarting.has(ref.id);
        await assertAllowed(signal);
        const inspect = await this.checked(ref, signal);
        const state = stateOfInspect(inspect);
        if (isDone(action, state)) return { changed: false, restarting };
        onSent?.();
        if (action === 'restart') this.restarting.add(ref.id);
        try {
          const sent = this.send(ref.id, action, answerLimitMs(inspect, stops));
          if (stops) freePlace();
          return { changed: await sent, restarting };
        } finally {
          if (action === 'restart') this.restarting.delete(ref.id);
        }
      },
      `Workflow ${action} of container ${ref.id.slice(0, 12)}`,
      {
        signal,
        resources: [dockerResource.container(ref.id)],
        ...(waitsForAnswers && {
          lastingResources: [dockerResource.containerSwitch(ref.id)],
        }),
      },
    );
  }

  async readLogs(
    ref: WorkloadContainerRef,
    { tail, signal }: { tail: number; signal?: AbortSignal },
  ) {
    await this.checked(ref, signal);
    return this.checking(signal, async ({ deadline }) => {
      const limit = AbortSignal.timeout(deadline.remainingMs());
      const ends = signal ? AbortSignal.any([signal, limit]) : limit;
      try {
        const stream = await openEngineLogs(
          this.engine,
          ref.id,
          { tail, timestamps: true },
          ends,
        );
        const entries = await readNewestLogs(stream, maxLogBytes);
        return entries.map(({ text }) => text);
      } catch (error) {
        signal?.throwIfAborted();
        if (limit.aborted)
          throw new WorkloadContainerError('engine-away', { cause: error });
        throw error;
      }
    });
  }

  async run(
    ref: WorkloadContainerRef,
    command: ContainerCommand,
    {
      signal,
      assertAllowed,
      onSent,
      timeoutMs,
    }: WorkloadContainerChangeOptions & { timeoutMs: number },
  ) {
    if (this.commands >= maxCommands)
      throw new WorkloadContainerError('too-many');
    this.commands += 1;
    try {
      signal?.throwIfAborted();
      await assertAllowed(signal);
      const inspect = await this.checked(ref, signal);
      const state = stateOfInspect(inspect);
      if (state !== 'running')
        throw new WorkloadContainerError(
          state === 'paused' ? 'paused' : 'not-running',
        );
      const refusal = commandRefusalOf(
        await this.checking(signal, (options) =>
          withVolumeHostPaths(inspect, (name) =>
            this.lifecycle.findVolume(name, options),
          ),
        ),
        await this.identity(signal),
        this.engine.localSocketPath,
      );
      if (refusal) throw new WorkloadContainerError('host-access');
      return await runContainerCommand(
        this.engine.streamDocker.getContainer(ref.id),
        command,
        { signal, assertAllowed, onSent, timeoutMs },
      );
    } catch (error) {
      throw this.logged(error);
    } finally {
      this.commands -= 1;
    }
  }

  /** Sends one change and tells whether it changed something. From here on it is waited for, and never sent again. */
  private async send(
    id: string,
    action: WorkloadContainerAction,
    limitMs: number,
  ) {
    const container = this.engine.streamDocker.getContainer(id);
    const abortSignal = AbortSignal.timeout(limitMs);
    try {
      await requests[action](container, abortSignal);
      return true;
    } catch (error) {
      if (this.engine.isDockerNotModified(error)) return false;
      throw this.logged(failureAfterSending(error));
    }
  }

  /** The container as it is now, once it is known to be the same one and not Rebroid's. */
  private async checked(ref: WorkloadContainerRef, signal?: AbortSignal) {
    const inspect = await this.inspect(ref.id, signal);
    if (!inspect)
      throw new WorkloadContainerError(
        (await this.byName(ref.name, signal)) ? 'replaced' : 'not-found',
      );
    const facts = factsOfInspect(inspect);
    if (facts.id !== ref.id) throw new WorkloadContainerError('replaced');
    if (facts.name !== ref.name) throw new WorkloadContainerError('renamed');
    const rebroid = await this.identity(signal);
    const protection = await protectionOf(facts, rebroid, async (reference) => {
      const joined = await this.inspect(reference, signal);
      return joined && factsOfInspect(joined);
    });
    if (protection) throw new WorkloadContainerError('protected');
    return inspect;
  }

  private async identity(signal?: AbortSignal): Promise<RebroidIdentity> {
    const rebroid = await this.checking(signal, (options) =>
      this.rebroid.read(options),
    );
    if (!rebroid) throw new WorkloadContainerError('unidentified');
    return rebroid;
  }

  private byName(name: string, signal?: AbortSignal) {
    return this.checking(signal, (options) =>
      this.lifecycle.findContainerByName(name, undefined, options),
    );
  }

  private inspect(
    reference: string,
    signal?: AbortSignal,
  ): Promise<Dockerode.ContainerInspectInfo | null> {
    return this.checking(signal, (options) =>
      this.lifecycle
        .inspectContainer(reference, options)
        .catch((error: unknown) => {
          if (this.engine.isDockerNotFound(error)) return null;
          throw error;
        }),
    );
  }

  /** One read with a time limit of its own, whose failures callers can tell apart. */
  private async checking<T>(
    signal: AbortSignal | undefined,
    read: (options: {
      signal?: AbortSignal;
      deadline: OperationDeadline;
    }) => Promise<T>,
    timeoutMs = checkTimeoutMs,
  ) {
    try {
      return await read({
        signal,
        deadline: new OperationDeadline(timeoutMs),
      });
    } catch (error) {
      signal?.throwIfAborted();
      if (
        error instanceof OperationDeadlineExceededError ||
        isEngineUnavailable(error) ||
        connectionNeverMade(error) ||
        this.engine.isTransientDockerTransportError(error)
      )
        throw new WorkloadContainerError('engine-away', { cause: error });
      const status = dockerStatusOf(error);
      if (status === undefined) throw error;
      throw this.logged(engineRefusal(error, status));
    }
  }

  /** The engine's own words can name paths and secrets, so they stay in the log. */
  private logged(error: unknown) {
    if (error instanceof WorkloadContainerError && error.status !== undefined)
      this.logger.warn(
        `The container engine refused: ${this.engine.errorMessage(error.cause)}`,
      );
    return error;
  }
}
