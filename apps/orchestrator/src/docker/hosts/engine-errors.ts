import { AgentLinkError } from '@rebroid/agent-protocol';
import {
  EngineError,
  isEngineUnavailable,
  markEngineUnavailable,
  type EngineErrorKind,
} from '@rebroid/engine-adapter/contracts';
import type { OrchestratorErrorCode } from '../../common/errors/error-codes';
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

/** Another reason for the same kind, such as a host without an engine, says so in its message. */
const isMissingInAgent = ({ cause }: RequestRejectedError) =>
  cause instanceof EngineError &&
  cause.kind === 'unsupported' &&
  cause.cause instanceof AgentLinkError;

const changeErrorCode = (
  error: RequestRejectedError,
): OrchestratorErrorCode | undefined => {
  if (error.code) return error.code;
  if (error.rejection === 'not_found') return undefined;
  if (isMissingInAgent(error)) return 'agent_outdated';
  return 'docker_change_failed';
};

/**
 * Waits for a change whose refusals tell the person what to correct. Without a
 * code the console shows a text of its own instead of the message.
 */
export const explainedChange = async <T>(answer: Promise<T>): Promise<T> => {
  try {
    return await answer;
  } catch (error) {
    if (!(error instanceof RequestRejectedError)) throw error;
    const { rejection, message, cause } = error;
    const explained = new RequestRejectedError(
      rejection,
      message,
      changeErrorCode(error),
      { cause },
    );
    if (isEngineUnavailable(error)) markEngineUnavailable(explained);
    throw explained;
  }
};
