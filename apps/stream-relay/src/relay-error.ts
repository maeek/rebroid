import {
  RelayError,
  type RelayErrorCode,
} from "@rebroid/core/relay/relay-error";
import { TargetError } from "@rebroid/core/relay/target-error";

const statusOf: Record<RelayErrorCode, number> = {
  target_refused: 403,
  target_unreachable: 502,
  timeout: 504,
  busy: 503,
  upstream_refused: 502,
  not_found: 404,
};

/** A request the relay does not serve, whatever its target. */
export class InvalidRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface Reply {
  status: number;
  body?: unknown;
}

/** The answer to a failed request, or null when the failure is not an expected one. */
export const failureReply = (error: unknown): Reply | null => {
  if (error instanceof TargetError)
    return {
      status: statusOf[error.code],
      body: { code: error.code, problem: error.problem },
    };
  if (error instanceof RelayError)
    return { status: statusOf[error.code], body: { code: error.code } };
  if (error instanceof InvalidRequestError)
    return { status: error.status, body: { message: error.message } };
  return null;
};
