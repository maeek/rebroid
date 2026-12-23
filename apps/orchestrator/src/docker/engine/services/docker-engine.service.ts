import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Dockerode from 'dockerode';
import { hostname } from 'node:os';
import { DockerEngineConfigService } from '../../../config/docker-engine-config.service';
import { MetricsService } from '../../../metrics/metrics.service';
import {
  DockerConnectionFactory,
  type DockerConnection,
} from './docker-connection.factory';
import { DockerErrorClassifier } from './docker-error-classifier.service';
import { DockerMetricsObserver } from './docker-metrics-observer.service';
import { DockerOperationExecutor } from './docker-operation-executor.service';
import { DockerVolumeHolds } from '../utils/docker-volume-holds';
import { EnginePageReads } from '../utils/engine-page-reads';
import type { DockerEnginePort } from '../docker-engine.port';
import type { DockerOperationLimits } from '../../contracts/docker-operation-limits';
import type { EnginePageReadsPort } from '../../contracts/engine-page-reads.port';
import {
  resourceLabels,
  type ManagedOwner,
} from '../../contracts/resource-labels';
import type {
  DockerMutation,
  DockerMutationOptions,
  DockerOperationOptions,
} from '../../contracts/docker-operation-options';

@Injectable()
export class DockerEngineService
  implements DockerEnginePort, EnginePageReadsPort, OnModuleDestroy
{
  readonly docker: Dockerode;
  readonly streamDocker: Dockerode;
  readonly resourcePrefix: string;
  readonly orchestratorHostname = hostname();
  readonly transport: DockerConnection['transport'];
  /** Volumes mounted by running helpers; volume removals wait for them. */
  readonly volumeHolds = new DockerVolumeHolds();
  private operationLimits: DockerOperationLimits;
  private readonly socketPath: string | null;
  private readonly remoteRequestTimeoutMs: number;
  private inventoryRevision = 0;
  // Dockerode forwards abortSignal but its published ping options omit it.
  private readonly pageReads = new EnginePageReads((abortSignal) =>
    (
      this.docker.ping as (options: {
        abortSignal: AbortSignal;
      }) => Promise<unknown>
    ).call(this.docker, { abortSignal }),
  );

  constructor(
    config: ConfigService,
    metrics: MetricsService = new MetricsService(),
    private readonly engineConfig: DockerEngineConfigService = new DockerEngineConfigService(
      config,
    ),
    private readonly connections: DockerConnectionFactory = new DockerConnectionFactory(
      engineConfig,
    ),
    private readonly errors: DockerErrorClassifier = new DockerErrorClassifier(),
    observer: DockerMetricsObserver = new DockerMetricsObserver(
      metrics,
      errors,
    ),
    private readonly executor: DockerOperationExecutor = new DockerOperationExecutor(
      errors,
      observer,
    ),
  ) {
    const connection = this.connections.create();
    this.docker = connection.docker;
    this.streamDocker = connection.streamDocker;
    this.transport = connection.transport;
    this.socketPath = connection.socketPath;
    this.resourcePrefix = this.engineConfig.resourcePrefix;
    const maxConcurrentReads = this.engineConfig.maxConcurrentReads;
    const maxConcurrentLongOperations =
      this.engineConfig.maxConcurrentLongOperations;
    const slowRequestWarningMs = this.engineConfig.slowRequestWarningMs;
    const longOperationTimeoutMs = this.engineConfig.longOperationTimeoutMs;
    this.remoteRequestTimeoutMs = connection.remoteRequestTimeoutMs;
    this.operationLimits = {
      maxConcurrentReads,
      maxConcurrentLongOperations,
      slowRequestWarningMs,
      longOperationTimeoutMs,
    };
    this.setOperationLimits(this.operationLimits);
  }

  onModuleDestroy() {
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
