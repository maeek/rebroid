import { Injectable, Logger } from '@nestjs/common';
import type Dockerode from 'dockerode';
import { connectionNeverMade } from '../../../common/errors/connection-never-made';
import { isEngineUnavailable } from '../../../common/errors/engine-unavailable';
import {
  OperationDeadline,
  OperationDeadlineExceededError,
} from '../../../common/operation-deadline';
import {
  WorkloadContainerError,
  type DockerWorkloadContainersPort,
  type WorkloadContainerAction,
  type WorkloadContainerChangeOptions,
  type WorkloadContainerRef,
} from '../../contracts/docker-workload-containers.port';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import {
  factsOfInspect,
  factsOfListed,
  protectionOf,
  type RebroidIdentity,
} from '../../utils/protected-container';
import {
  answerLimitMs,
  listedWorkloadContainer,
  stateOfInspect,
  workloadContainerOf,
} from '../utils/workload-container';
import { DockerContainerLifecycleService } from './docker-container-lifecycle.service';
import { DockerRebroidIdentityService } from './docker-rebroid-identity.service';

const checkTimeoutMs = 10_000;

/** A proxy in front of the engine says these when it lost the engine's answer. */
const lostAnswerStatuses = new Set([502, 504]);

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
};

const statusOf = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'statusCode' in error &&
  typeof error.statusCode === 'number'
    ? error.statusCode
    : undefined;

@Injectable()
export class DockerWorkloadContainersService implements DockerWorkloadContainersPort {
  private readonly logger = new Logger(DockerWorkloadContainersService.name);

  constructor(
    private readonly engine: DockerEngineService,
    private readonly lifecycle: DockerContainerLifecycleService,
    private readonly rebroid: DockerRebroidIdentityService,
  ) {}

  async list() {
    const rows = await this.checking(undefined, () =>
      this.engine.coalesceRead(
        'workload-containers',
        (signal) =>
          this.engine.docker.listContainers({ all: true, abortSignal: signal }),
        'List containers for workflows',
      ),
    );
    const rebroid = await this.identity();
    const all = rows.map((row) => ({
      facts: factsOfListed(row),
      status: row.State,
    }));
    const lookup = async (reference: string) =>
      all.find(
        ({ facts }) => facts.id === reference || facts.name === reference,
      )?.facts ?? null;
    const free = await Promise.all(
      all.map(
        async ({ facts }) =>
          facts.name !== '' &&
          (await protectionOf(facts, rebroid, lookup)) === null,
      ),
    );
    return all
      .filter((_, index) => free[index])
      .map(({ facts, status }) => listedWorkloadContainer(facts, status));
  }

  async find(name: string, signal?: AbortSignal) {
    const listed = await this.byName(name, signal);
    if (!listed) throw new WorkloadContainerError('not-found');
    return this.read({ id: listed.Id, name }, signal);
  }

  async read(ref: WorkloadContainerRef, signal?: AbortSignal) {
    return workloadContainerOf(await this.checked(ref, signal));
  }

  change(
    ref: WorkloadContainerRef,
    action: WorkloadContainerAction,
    { signal, assertAllowed }: WorkloadContainerChangeOptions,
  ) {
    return this.engine.mutate(
      async () => {
        assertAllowed();
        const inspect = await this.checked(ref, signal);
        const state = stateOfInspect(inspect);
        const starts = action === 'start' || action === 'restart';
        if (state === 'paused' && starts)
          throw new WorkloadContainerError('paused');
        if (action === 'start' && state === 'running')
          return { changed: false };
        if (!starts && state === 'off') return { changed: false };
        return this.send(
          ref.id,
          action,
          answerLimitMs(inspect, action === 'stop' || action === 'restart'),
        );
      },
      `Workflow ${action} of container ${ref.id.slice(0, 12)}`,
      { signal, resources: [dockerResource.container(ref.id)] },
    );
  }

  /** Sends one change. From here on it is waited for, and never sent again. */
  private async send(
    id: string,
    action: WorkloadContainerAction,
    limitMs: number,
  ) {
    const container = this.engine.streamDocker.getContainer(id);
    const abortSignal = AbortSignal.timeout(limitMs);
    try {
      await requests[action](container, abortSignal);
      return { changed: true };
    } catch (error) {
      if (this.engine.isDockerNotModified(error)) return { changed: false };
      if (connectionNeverMade(error))
        throw new WorkloadContainerError('engine-away', { cause: error });
      const status = statusOf(error);
      if (status === undefined || lostAnswerStatuses.has(status))
        throw new WorkloadContainerError('uncertain', { cause: error });
      throw this.refusal(error, status);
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
    if (facts.id !== ref.id || facts.name !== ref.name)
      throw new WorkloadContainerError('replaced');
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
  ) {
    try {
      return await read({
        signal,
        deadline: new OperationDeadline(checkTimeoutMs),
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
      const status = statusOf(error);
      if (status === undefined) throw error;
      throw this.refusal(error, status);
    }
  }

  /** The engine's own words can name paths and secrets, so they stay in the log. */
  private refusal(error: unknown, status: number) {
    this.logger.warn(
      `The container engine refused: ${this.engine.errorMessage(error)}`,
    );
    return new WorkloadContainerError(
      status === 404 ? 'not-found' : 'refused',
      { cause: error },
      status,
    );
  }
}
