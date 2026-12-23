import type { DockerOperationLimits } from '../contracts/docker-operation-limits';
import type { DockerConnection } from './docker-connection';

export type EngineOperationClass = 'read' | 'mutation' | 'long';

/** Follows what is asked of the engine, for metrics. */
export interface EngineObserver {
  configure(
    connection: {
      transport: DockerConnection['transport'];
      socketPath: string | null;
    },
    limits: DockerOperationLimits & { remoteRequestTimeoutMs: number },
  ): void;
  queueDockerOperation(className: EngineOperationClass, delta: number): void;
  recordDockerRetry(operationName: string, errorCode: string): void;
  /** Runs the operation and passes on its result or its error. */
  observe<T>(
    className: EngineOperationClass,
    operationName: string,
    description: string,
    transport: DockerConnection['transport'],
    slowRequestWarningMs: number,
    isTimeout: (error: unknown) => boolean,
    operation: () => Promise<T>,
  ): Promise<T>;
}

export const silentEngineObserver: EngineObserver = {
  configure: () => undefined,
  queueDockerOperation: () => undefined,
  recordDockerRetry: () => undefined,
  observe: (
    _className,
    _operationName,
    _description,
    _transport,
    _slowRequestWarningMs,
    _isTimeout,
    operation,
  ) => operation(),
};
