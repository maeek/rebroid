import { setTimeout as delay } from 'node:timers/promises';
import Dockerode from 'dockerode';
import type { DockerOperationLimits } from '../contracts/docker-operation-limits';
import type {
  DockerMutation,
  DockerMutationOptions,
  DockerOperationOptions,
} from '../contracts/docker-operation-options';
import {
  resourceLabels,
  type ManagedOwner,
} from '../contracts/resource-labels';
import {
  dockerConnectionOptions,
  type DockerConnection,
} from './docker-connection';
import { DockerErrorClassifier } from './docker-error-classifier';
import { DockerOperationExecutor } from './docker-operation-executor';
import { DockerVolumeHolds } from './docker-volume-holds';
import { silentEngineObserver, type EngineObserver } from './engine-observer';
import { EnginePageReads } from './engine-page-reads';

export interface LocalEngineOptions {
  /** As in `DOCKER_HOST`. Without it the engine is reached through `socketPath`. */
  dockerHost?: string;
  socketPath: string;
  /** Bounds every read, and every control request to a remote engine. */
  requestTimeoutMs: number;
  limits: DockerOperationLimits;
  /** Labels what this installation creates. */
  resourcePrefix: string;
  hostname: string;
  observer?: EngineObserver;
}

/** The container engine this process reaches itself, with its queues, locks and limits. */
export class LocalEngine {
  readonly docker: Dockerode;
  /** Without a request timeout, for streams and long operations. */
  readonly streamDocker: Dockerode;
  readonly resourcePrefix: string;
  readonly orchestratorHostname: string;
  readonly transport: DockerConnection['transport'];
  /** Volumes mounted by running helpers; volume removals wait for them. */
  readonly volumeHolds = new DockerVolumeHolds();
  private operationLimits: DockerOperationLimits;
  private readonly socketPath: string | null;
  private readonly remoteRequestTimeoutMs: number;
  private readonly errors = new DockerErrorClassifier();
  private readonly executor: DockerOperationExecutor;
  private inventoryRevision = 0;
  private readonly unfinished = new Set<() => Promise<void>>();
  // Dockerode forwards abortSignal but its published ping options omit it.
  private readonly pageReads = new EnginePageReads((abortSignal) =>
    (
      this.docker.ping as (options: {
        abortSignal: AbortSignal;
      }) => Promise<unknown>
    ).call(this.docker, { abortSignal }),
  );

  constructor({
    dockerHost,
    socketPath,
    requestTimeoutMs,
    limits,
    resourcePrefix,
    hostname,
    observer = silentEngineObserver,
  }: LocalEngineOptions) {
    const connection = dockerConnectionOptions(
      dockerHost,
      socketPath,
      requestTimeoutMs,
    );
    this.docker = new Dockerode(connection.options);
    this.streamDocker = new Dockerode(
      dockerConnectionOptions(dockerHost, socketPath, requestTimeoutMs, true)
        .options,
    );
    this.transport = connection.transport;
    this.socketPath = connection.options.socketPath ?? null;
    this.remoteRequestTimeoutMs = requestTimeoutMs;
    this.resourcePrefix = resourcePrefix;
    this.orchestratorHostname = hostname;
    this.executor = new DockerOperationExecutor(this.errors, observer);
    this.operationLimits = limits;
    this.setOperationLimits(limits);
  }

  /** Names work that must not be left in the middle when the process ends. */
  finishBeforeExit(work: () => Promise<void>) {
    this.unfinished.add(work);
  }

  /** Waits for that work, but no longer than this. */
  async drain(timeoutMs: number) {
    const patience = new AbortController();
    await Promise.race([
      Promise.all([...this.unfinished].map((work) => work())),
      delay(timeoutMs, undefined, { signal: patience.signal }).catch(
        () => undefined,
      ),
    ]);
    patience.abort();
  }

  /** Stops asking a silent engine whether it answers again. */
  stop() {
    this.pageReads.stop();
  }

  readForPage<T>(read: () => Promise<T>) {
    return this.pageReads.read(read);
  }

  /** The local socket the engine is reached through, or null for a remote `DOCKER_HOST`. */
  get localSocketPath() {
    return this.socketPath;
  }

  getOperationLimits(): DockerOperationLimits {
    return { ...this.operationLimits };
  }

  setOperationLimits(limits: DockerOperationLimits) {
    this.operationLimits = { ...limits };
    this.executor.configure({
      ...limits,
      transport: this.transport,
      socketPath: this.socketPath,
      remoteRequestTimeoutMs: this.remoteRequestTimeoutMs,
    });
  }

  // Dockerode's ping and info typings omit abortSignal; the read deadline still releases the caller.
  ping(options?: DockerOperationOptions) {
    return this.read(() => this.docker.ping(), 'Ping Docker API', options);
  }

  info(options?: DockerOperationOptions) {
    return this.read(
      () => this.docker.info(),
      'Inspect Docker runtime info',
      options,
    );
  }

  get hasPendingMutations() {
    return this.executor.hasPendingMutations;
  }

  get hasPendingDockerWork() {
    return this.executor.hasPendingDockerWork;
  }

  get currentInventoryRevision() {
    return this.inventoryRevision;
  }

  read<T>(
    operation: (signal?: AbortSignal) => Promise<T>,
    description = 'Docker read',
    options?: DockerOperationOptions,
  ) {
    return this.executor.read(operation, description, options);
  }

  readStats<T>(operation: (signal: AbortSignal) => Promise<T>) {
    return this.executor.readStats(operation);
  }

  coalesceRead<T>(
    key: string,
    operation: (signal?: AbortSignal) => Promise<T>,
    description = 'Docker read',
    options?: Pick<DockerOperationOptions, 'deadline'>,
  ) {
    return this.executor.coalesceRead(key, operation, description, options);
  }

  mutate<T>(
    operation: DockerMutation<T>,
    description = 'Docker mutation',
    options?: DockerMutationOptions,
  ) {
    return this.executor.mutate(
      (freePlace) => this.trackInventoryMutation(() => operation(freePlace)),
      description,
      options,
    );
  }

  longOperation<T>(
    operationName: string,
    description: string,
    operation: (docker: Dockerode, signal: AbortSignal) => Promise<T>,
    timeoutMs?: number,
    options?: DockerOperationOptions & {
      waitForCleanup?: boolean;
      changesInventory?: boolean;
    },
  ) {
    return this.executor.longOperation(
      operationName,
      description,
      this.streamDocker,
      options?.changesInventory
        ? (docker, signal) =>
            this.trackInventoryMutation(() => operation(docker, signal))
        : operation,
      timeoutMs,
      options,
    );
  }

  private async trackInventoryMutation<T>(operation: () => Promise<T>) {
    this.inventoryRevision += 1;
    try {
      return await operation();
    } finally {
      // A failed or interrupted write may have changed Docker before it failed.
      this.inventoryRevision += 1;
    }
  }

  labels(owner: ManagedOwner, component: string) {
    return {
      [resourceLabels.managed]: 'true',
      [resourceLabels.reference]: owner.id,
      [resourceLabels.kind]: owner.kind,
      [resourceLabels.component]: component,
      [resourceLabels.prefix]: this.resourcePrefix,
    };
  }

  isDockerConflict(error: unknown) {
    return this.errors.isDockerConflict(error);
  }

  isDockerForbidden(error: unknown) {
    return this.errors.isDockerForbidden(error);
  }

  isDockerNotFound(error: unknown) {
    return this.errors.isDockerNotFound(error);
  }

  isDockerNotModified(error: unknown) {
    return this.errors.isDockerNotModified(error);
  }

  isContainerAlreadyConnectedToNetwork(error: unknown) {
    return this.errors.isContainerAlreadyConnectedToNetwork(error);
  }

  isContainerAlreadyDisconnectedFromNetwork(error: unknown) {
    return this.errors.isContainerAlreadyDisconnectedFromNetwork(error);
  }

  isContainerRemovalInProgress(error: unknown) {
    return this.errors.isContainerRemovalInProgress(error);
  }

  isResourceAlreadyExists(error: unknown) {
    return this.errors.isResourceAlreadyExists(error);
  }

  isTransientDockerTransportError(error: unknown) {
    return this.errors.isTransientDockerTransportError(error);
  }

  errorMessage(error: unknown) {
    return this.errors.errorMessage(error);
  }
}
