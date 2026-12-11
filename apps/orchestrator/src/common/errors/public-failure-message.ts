import { HttpException } from '@nestjs/common';
import {
  ProviderRequestAbort,
  ProviderResponseLimitError,
} from '../../ai-provider/ai-provider-http';
import { ResponseBodyLimitError } from '../bounded-response-body';
import { OperationDeadlineExceededError } from '../operation-deadline';
import { isOrchestratorErrorCode } from './error-codes';
import {
  RequestRejectedError,
  requestRejectionToHttpException,
} from './request-rejected.error';

/** An Error subclass whose messages are written by orchestrator code. */
export type PublicErrorClass = abstract new (...args: never[]) => Error;

/** Shown in place of a failure whose text may come from an upstream service. */
export const genericFailureMessage =
  'The operation failed unexpectedly. See the orchestrator logs for details.';
const genericRequestMessage = 'The request could not be completed.';
const genericInternalMessage =
  'The orchestrator could not complete the request.';

const commonPublicErrors: readonly PublicErrorClass[] = [
  OperationDeadlineExceededError,
  ProviderRequestAbort,
  ProviderResponseLimitError,
  ResponseBodyLimitError,
];

export type PublicFailure = {
  /** Text that is safe to store and show to the user. */
  message: string;
  /** True when the original text was replaced; log the detail server-side. */
  redacted: boolean;
};

/** Properties a plain `new Error(message, { cause })` carries. */
const plainErrorKeys = new Set(['stack', 'message', 'cause']);

const nonEmpty = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

/** Reads the message of an HttpException the way the HTTP error envelope does. */
const httpExceptionFailure = (error: HttpException): PublicFailure => {
  const fallback =
    error.getStatus() >= 500 ? genericInternalMessage : genericRequestMessage;
  const response = error.getResponse();
  let message: string | undefined;
  if (typeof response === 'string') {
    message = nonEmpty(response);
  } else {
    const body = response as Record<string, unknown>;
    // A code outside the registry means the body was not built by errorBody().
    if (body.code !== undefined && !isOrchestratorErrorCode(body.code))
      return { message: fallback, redacted: true };
    message = Array.isArray(body.message)
      ? body.message
          .map(nonEmpty)
          .filter((part) => part !== undefined)
          .join('; ')
      : nonEmpty(body.message);
  }
  return { message: message || fallback, redacted: false };
};

/**
 * True for `new Error(message)` thrown by orchestrator code. Library and
 * system errors either use a subclass or attach fields such as `code`,
 * `statusCode`, `json` or `body`, which can hold upstream text.
 */
const isPlainError = (error: Error) =>
  Object.getPrototypeOf(error) === Error.prototype &&
  Object.getOwnPropertyNames(error).every((key) => plainErrorKeys.has(key));

const abortMessage = (error: unknown) => {
  if (!(error instanceof DOMException)) return undefined;
  if (error.name === 'AbortError') return 'The operation was canceled.';
  if (error.name === 'TimeoutError') return 'The operation timed out.';
  return undefined;
};

/**
 * Classifies a failure for user-visible storage such as a run error. Only
 * errors the orchestrator raises itself keep their message: HttpExceptions
 * (with a registered code, or none), the given domain error classes and plain
 * `new Error(message)` values. Everything else, including upstream response
 * objects and library errors, becomes a generic message.
 */
export const publicFailure = (
  error: unknown,
  publicErrors: readonly PublicErrorClass[] = [],
): PublicFailure => {
  if (error instanceof HttpException) {
    return httpExceptionFailure(error);
  }
  if (error instanceof RequestRejectedError) {
    return httpExceptionFailure(requestRejectionToHttpException(error));
  }
  const aborted = abortMessage(error);
  if (aborted) return { message: aborted, redacted: false };
  if (error instanceof Error) {
    const trusted =
      isPlainError(error) ||
      [...commonPublicErrors, ...publicErrors].some(
        (type) => error instanceof type,
      );
    const message = nonEmpty(error.message);
    if (trusted && message) return { message, redacted: false };
  }
  return { message: genericFailureMessage, redacted: true };
};

export const publicFailureMessage = (
  error: unknown,
  publicErrors: readonly PublicErrorClass[] = [],
) => publicFailure(error, publicErrors).message;
