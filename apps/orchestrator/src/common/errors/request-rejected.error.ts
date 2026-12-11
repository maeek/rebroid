import type { OrchestratorErrorCode } from './error-codes';

/** Why a request cannot be completed, independent of the transport. */
export type RequestRejection =
  'not_found' | 'conflict' | 'unavailable' | 'upstream_invalid';

/**
 * A domain failure that a controller maps to an HTTP response with
 * `RequestRejectedInterceptor`. The message is written for operators.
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
