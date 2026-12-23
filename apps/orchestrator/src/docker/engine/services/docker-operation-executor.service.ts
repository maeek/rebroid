import { Injectable, Logger } from '@nestjs/common';
import Dockerode from 'dockerode';
import { setTimeout as delay } from 'node:timers/promises';
import { connectionNeverMade } from '../../../common/errors/connection-never-made';
import { markEngineUnavailable } from '../../../common/errors/engine-unavailable';
import { DockerMutationQueue } from '../utils/docker-mutation-queue';
import { DockerOperationQueue } from '../utils/docker-operation-queue';
import { dockerOperationScope } from '../utils/docker-operation-scope';
import {
  OperationDeadline,
  OperationDeadlineExceededError,
} from '../../../common/operation-deadline';
import type { DockerOperationLimits } from '../../contracts/docker-operation-limits';
import type {
  DockerMutation,
  DockerMutationOptions,
  DockerOperationOptions,
} from '../../contracts/docker-operation-options';
import { DockerConnection } from './docker-connection.factory';
import { DockerErrorClassifier } from './docker-error-classifier.service';
import { DockerMetricsObserver } from './docker-metrics-observer.service';

class DockerLongOperationTimeoutError extends Error {
  constructor(operation: string, timeoutMs: number) {
    super(`${operation} timed out after ${timeoutMs}ms.`);
    this.name = 'DockerLongOperationTimeoutError';
  }
}

@Injectable()
export class DockerOperationExecutor {
  private readonly logger = new Logger(DockerOperationExecutor.name);
  private readonly limitRead = new DockerOperationQueue();
  private readonly limitLongOperation = new DockerOperationQueue();
  private readonly mutationQueue = new DockerMutationQueue();
  private pendingMutations = 0;
  private pendingLongOperations = 0;
  private slowRequestWarningMs = 60_000;
  private longOperationTimeoutMs = 600_000;
  /** Bounds each dispatched read so a stalled daemon cannot hold a read slot forever. */
  private readTimeoutMs = 60_000;
  private transport: DockerConnection['transport'] = 'local-socket';
  private readonly pendingCoalescedReads = new Map<string, Promise<unknown>>();

  constructor(
    private readonly errors: DockerErrorClassifier,
    private readonly metrics: DockerMetricsObserver,
  ) {}

  configure(
    options: DockerOperationLimits & {
      transport: DockerConnection['transport'];
      socketPath: string | null;
      remoteRequestTimeoutMs: number;
    },
  ) {
    const { transport, socketPath, ...limits } = options;
    this.transport = transport;
    this.readTimeoutMs = limits.remoteRequestTimeoutMs;
    this.slowRequestWarningMs = limits.slowRequestWarningMs;
    this.longOperationTimeoutMs = limits.longOperationTimeoutMs;
    this.limitRead.setConcurrency(limits.maxConcurrentReads);
    this.limitLongOperation.setConcurrency(limits.maxConcurrentLongOperations);
    this.metrics.configure({ transport, socketPath }, limits);
  }

  get hasPendingMutations() {
    return this.pendingMutations > 0;
  }

  get hasPendingDockerWork() {
    return this.pendingMutations > 0 || this.pendingLongOperations > 0;
  }

  async read<T>(
    operation: (signal?: AbortSignal) => Promise<T>,
    description = 'Docker read',
    options?: DockerOperationOptions,
  ) {
    const operationName = this.stableOperation(description);
    const scope = dockerOperationScope(options);
    let execution: ReturnType<typeof dockerOperationScope> | undefined;
    let queued = true;
    this.metrics.queueDockerOperation('read', 1);
    try {
      return await this.limitRead.run(async () => {
        queued = false;
        this.metrics.queueDockerOperation('read', -1);
        this.notifyDispatched(options);
        // The timeout starts at dispatch so queue residence is bounded only by the caller.
        const timeout = new OperationDeadline(this.readTimeoutMs);
        execution = dockerOperationScope({
          signal: scope.signal,
          deadline: timeout,
        });
        const signal = execution.signal;
        try {
          return await this.observe('read', operationName, description, () =>
            settleOnAbort(
              this.retryTransient(
                () => operation(signal),
                description,
                operationName,
                signal,
              ),
              signal,
            ),
          );
        } catch (error) {
          // A caller that gave up says nothing about the engine.
          const timedOut = error === signal.reason && !scope.signal.aborted;
          if (timedOut || this.errors.isTransientDockerTransportError(error))
            markEngineUnavailable(error);
          throw error;
        }
      }, options);
    } finally {
      execution?.dispose();
      scope.dispose();
      if (queued) this.metrics.queueDockerOperation('read', -1);
    }
  }

  async readStats<T>(operation: (signal: AbortSignal) => Promise<T>) {
    const signal = AbortSignal.timeout(4_000);
    let queued = true;
    this.metrics.queueDockerOperation('read', 1);
    try {
      return await this.limitRead.runBackground(async () => {
        queued = false;
        this.metrics.queueDockerOperation('read', -1);
        return this.observe(
          'read',
          'container_stats',
          'Collect Docker container resource usage',
          () => {
            signal.throwIfAborted();
            return operation(signal);
          },
          () => signal.aborted,
        );
      }, signal);
    } finally {
      if (queued) this.metrics.queueDockerOperation('read', -1);
    }
  }

  coalesceRead<T>(
    key: string,
    operation: (signal?: AbortSignal) => Promise<T>,
    description = 'Docker read',
    options?: Pick<DockerOperationOptions, 'deadline'>,
  ) {
    const existing = this.pendingCoalescedReads.get(key);
    if (existing) return existing as Promise<T>;
    const pending = this.read(operation, description, options).finally(() => {
      if (this.pendingCoalescedReads.get(key) === pending) {
        this.pendingCoalescedReads.delete(key);
      }
    });
    this.pendingCoalescedReads.set(key, pending);
    return pending;
  }

  /**
   * Mutations that name the Docker objects they change run alongside
   * mutations on other objects. Without resources a mutation is host-wide
   * and runs alone.
   */
  async mutate<T>(
    operation: DockerMutation<T>,
    description = 'Docker mutation',
    options?: DockerMutationOptions,
  ) {
    const operationName = this.stableOperation(description);
    let queued = true;
    this.pendingMutations += 1;
    this.metrics.queueDockerOperation('mutation', 1);
    try {
      return await this.mutationQueue.run(
        options?.resources,
        (freePlace) => {
          queued = false;
          this.metrics.queueDockerOperation('mutation', -1);
          this.notifyDispatched(options);
          // Once dispatched, mutation ownership lasts until Docker settles.
          return this.observe('mutation', operationName, description, () =>
            operation(freePlace),
          );
        },
        options,
      );
    } catch (error) {
      this.logger.warn(
        `${description} failed: ${this.errors.errorMessage(error)}`,
      );
      throw error;
    } finally {
      if (queued) this.metrics.queueDockerOperation('mutation', -1);
      this.pendingMutations -= 1;
    }
  }

  async longOperation<T>(
    operationName: string,
    description: string,
    docker: Dockerode,
    operation: (docker: Dockerode, signal: AbortSignal) => Promise<T>,
    timeoutMs = this.longOperationTimeoutMs,
    options?: DockerOperationOptions & { waitForCleanup?: boolean },
  ) {
    const deadline = options?.deadline
      ? new OperationDeadline(
          Math.min(timeoutMs, options.deadline.remainingMs()),
        )
      : undefined;
    const admission = { deadline, signal: options?.signal };
    let executionTimedOut = false;
    let queued = true;
    this.pendingLongOperations += 1;
    this.metrics.queueDockerOperation('long', 1);
    try {
      return await this.limitLongOperation.run(async () => {
        queued = false;
        this.metrics.queueDockerOperation('long', -1);
        this.notifyDispatched(options);
        return this.observe('long', operationName, description, async () => {
          // An explicit deadline includes queue time. Otherwise the timeout starts at dispatch.
          const executionDeadline =
            deadline ?? new OperationDeadline(timeoutMs);
          const scope = dockerOperationScope({
            ...admission,
            deadline: executionDeadline,
          });
          let onAbort: (() => void) | undefined;
          const pending = Promise.resolve().then(() => {
            scope.signal.throwIfAborted();
            return operation(docker, scope.signal);
          });
          try {
            return await Promise.race([
              pending,
              new Promise<never>((_, reject) => {
                onAbort = () => {
                  executionTimedOut =
                    scope.signal.reason instanceof
                      OperationDeadlineExceededError &&
                    !options?.signal?.aborted;
                  reject(scope.signal.reason);
                };
                scope.signal.addEventListener('abort', onAbort, { once: true });
                if (scope.signal.aborted) onAbort();
              }),
            ]);
          } finally {
            if (onAbort) scope.signal.removeEventListener('abort', onAbort);
            scope.dispose();
            if (
              options?.waitForCleanup ||
              options?.deadline ||
              options?.signal
            ) {
              await pending.catch(() => undefined);
            }
          }
        });
      }, admission);
    } catch (error) {
      // Classify the abort that actually fired; timer delivery and the monotonic
      // clock can differ slightly, so a second deadline read is not authoritative.
      if (!options?.deadline && executionTimedOut) {
        throw new DockerLongOperationTimeoutError(description, timeoutMs);
      }
      throw error;
    } finally {
      if (queued) this.metrics.queueDockerOperation('long', -1);
      this.pendingLongOperations -= 1;
    }
  }

  private notifyDispatched(options?: DockerOperationOptions) {
    try {
      options?.onDispatched?.();
    } catch {
      // Diagnostics must not fail or repeat admitted Docker work.
    }
  }

  private async observe<T>(
    className: 'read' | 'mutation' | 'long',
    operationName: string,
    description: string,
    operation: () => Promise<T>,
    isTimeout: (error: unknown) => boolean = (error) =>
      error instanceof DockerLongOperationTimeoutError ||
      error instanceof OperationDeadlineExceededError,
  ) {
    try {
      return await this.metrics.observe(
        className,
        operationName,
        description,
        this.transport,
        this.slowRequestWarningMs,
        isTimeout,
        operation,
      );
    } catch (error) {
      if (connectionNeverMade(error)) markEngineUnavailable(error);
      throw error;
    }
  }

  private async retryTransient<T>(
    operation: () => Promise<T>,
    description: string,
    operationName: string,
    signal?: AbortSignal,
  ) {
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      signal?.throwIfAborted();
      try {
        const result = await operation();
        signal?.throwIfAborted();
        return result;
      } catch (error) {
        signal?.throwIfAborted();
        if (
          attempt === maxAttempts ||
          !this.errors.isTransientDockerTransportError(error)
        ) {
          throw error;
        }

        const errorCode = this.errors.errorCode(error) || 'transport';
        this.metrics.recordDockerRetry(operationName, errorCode);
        this.logger.warn(
          `${description} failed with a transient Docker transport error. Retrying ${attempt}/${maxAttempts - 1}: ${this.errors.errorMessage(error)}`,
        );
        try {
          await delay(
            250 * attempt + Math.floor(Math.random() * 100),
            undefined,
            { signal },
          );
        } catch (error) {
          signal?.throwIfAborted();
          throw error;
        }
      }
    }

    throw new Error(`${description} failed.`);
  }

  private stableOperation(description: string) {
    const normalized = description.toLowerCase();
    const mappings: [string, string][] = [
      ['ping ', 'ping'],
      ['inspect docker runtime', 'info'],
      ['connect container', 'network_connect'],
      ['disconnect container', 'network_disconnect'],
      ['create network', 'network_create'],
      ['remove network', 'network_remove'],
      ['inspect network', 'network_inspect'],
      ['start container', 'container_start'],
      ['stop container', 'container_stop'],
      ['remove container', 'container_remove'],
      ['create container', 'container_create'],
      ['inspect container', 'container_inspect'],
      ['list containers', 'container_list'],
      ['read logs', 'container_logs'],
      ['list images', 'image_list'],
      ['inspect image', 'image_inspect'],
      ['remove image', 'image_remove'],
      ['prune ', 'prune'],
    ];
    const mapped = mappings.find(([prefix]) => normalized.startsWith(prefix));
    if (mapped) return mapped[1];
    const verb = normalized.split(/[^a-z]+/).find(Boolean);
    return verb ? `${verb}_other` : 'docker_operation';
  }
}

/**
 * Rejects when the signal aborts even if the operation ignores it, so a read
 * that never reaches Docker's response cannot pin a queue slot. Operations that
 * forward the signal to dockerode also close the underlying request.
 */
function settleOnAbort<T>(pending: Promise<T>, signal: AbortSignal) {
  if (signal.aborted) {
    pending.catch(() => undefined);
    return Promise.reject(signal.reason as Error);
  }
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      pending.catch(() => undefined);
      reject(signal.reason as Error);
    };
    signal.addEventListener('abort', abort, { once: true });
    pending.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', abort);
        reject(error as Error);
      },
    );
  });
}
