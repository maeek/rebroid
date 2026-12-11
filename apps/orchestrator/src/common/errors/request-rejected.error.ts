import {
  BadGatewayException,
  ConflictException,
  HttpException,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { OrchestratorErrorCode } from './error-codes';

/** Why a request cannot be completed, independent of the transport. */
export type RequestRejection =
  'not_found' | 'conflict' | 'too_large' | 'unavailable' | 'upstream_invalid';

/**
 * A domain failure below the HTTP layer. The global error filter answers it
 * like the matching HttpException. The message is written for operators.
 */
export class RequestRejectedError extends Error {
  constructor(
    readonly rejection: RequestRejection,
    message: string,
    readonly code?: OrchestratorErrorCode,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'RequestRejectedError';
  }
}

export const isRequestRejection = (
  error: unknown,
  rejection: RequestRejection,
): error is RequestRejectedError =>
  error instanceof RequestRejectedError && error.rejection === rejection;

const exceptions: Record<
  RequestRejection,
  new (body: string | object, options?: { cause?: unknown }) => HttpException
> = {
  not_found: NotFoundException,
  conflict: ConflictException,
  too_large: PayloadTooLargeException,
  unavailable: ServiceUnavailableException,
  upstream_invalid: BadGatewayException,
};

export const requestRejectionToHttpException = (
  error: RequestRejectedError,
) => {
  const Exception = exceptions[error.rejection];
  const options =
    error.cause === undefined ? undefined : { cause: error.cause };
  if (!error.code) return new Exception(error.message, options);
  return new Exception({ code: error.code, message: error.message }, options);
};
