import { EngineError } from '../contracts/engine-error';
import { isEngineUnavailable } from '../contracts/engine-unavailable';
import { OperationDeadlineExceededError } from '../contracts/operation-deadline';
import { DockerErrorClassifier } from '../engine/docker-error-classifier';

const errors = new DockerErrorClassifier();

const isAbort = (error: unknown): error is Error =>
  typeof error === 'object' &&
  error !== null &&
  'name' in error &&
  error.name === 'AbortError';

const isTimeout = (error: unknown): boolean =>
  error instanceof OperationDeadlineExceededError ||
  (error instanceof DOMException && error.name === 'TimeoutError') ||
  // Node wraps the reason a request was aborted for.
  (isAbort(error) && isTimeout(error.cause));

interface FailedOperation {
  changes: boolean;
  /** What to say when the engine does not know the resource. */
  missing: string;
  /** What to say when the engine refuses the change. */
  refused?: string;
  signal?: AbortSignal;
}

/**
 * What a failure of an operation means, with the original as its cause. When
 * the caller aborted it, that is the reason the caller gave.
 */
export const engineFailure = (
  error: unknown,
  { changes, missing, refused, signal }: FailedOperation,
): unknown => {
  if (error instanceof EngineError) return error;
  if (signal?.aborted && (error === signal.reason || isAbort(error)))
    return signal.reason;
  const because = { cause: error };
  // Marked before the request was sent, or while something was only read.
  if (isEngineUnavailable(error))
    return new EngineError('unavailable', undefined, because);
  if (errors.isDockerNotFound(error))
    return new EngineError('not-found', missing, because);
  if (errors.isDockerConflict(error) || errors.isDockerForbidden(error))
    return new EngineError('conflict', refused, because);
  if (errors.isTransientDockerTransportError(error))
    return new EngineError(
      changes ? 'connection-lost' : 'unavailable',
      undefined,
      because,
    );
  if (isTimeout(error)) return new EngineError('timeout', undefined, because);
  return new EngineError('failed', undefined, because);
};
