import {
  EngineError,
  markEngineUnavailable,
  type EngineErrorKind,
} from '@rebroid/engine-adapter/contracts';
import {
  RequestRejectedError,
  type RequestRejection,
} from '../../common/errors/request-rejected.error';

const rejections: Partial<Record<EngineErrorKind, RequestRejection>> = {
  'not-found': 'not_found',
  conflict: 'conflict',
  refused: 'conflict',
  'too-large': 'too_large',
};

/** What a failure of the engine ports means for a request. */
export const engineRejection = (error: EngineError): RequestRejectedError => {
  const unavailable = error.kind === 'unavailable';
  const rejection = new RequestRejectedError(
    rejections[error.kind] ?? 'unavailable',
    error.message,
    unavailable ? 'container_engine_unavailable' : undefined,
    { cause: error },
  );
  if (unavailable) markEngineUnavailable(rejection);
  return rejection;
};

/**
 * A failure of the ports of Rebroid's own engine. Those they explain become a
 * rejection. Any other stays the engine's own error, which carries the mark of
 * an unavailable engine and is logged and answered like every failed call.
 */
export const localEngineFailure = (error: unknown): unknown => {
  if (!(error instanceof EngineError)) return error;
  if (rejections[error.kind]) return engineRejection(error);
  return error.cause ?? engineRejection(error);
};

/** Waits for an answer of the ports of Rebroid's own engine. */
export const fromLocalEngine = async <T>(answer: Promise<T>): Promise<T> => {
  try {
    return await answer;
  } catch (error) {
    throw localEngineFailure(error);
  }
};
