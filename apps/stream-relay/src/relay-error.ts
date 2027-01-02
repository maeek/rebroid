import {
  TargetError,
  type TargetErrorCode,
} from "@rebroid/core/relay/target-error";

/** Why the relay did not reach a target. The orchestrator reads these codes. */
export type RelayErrorCode =
  | TargetErrorCode
  | "busy"
  | "upstream_refused"
  /** The workspace has no such file, folder or screen. */
  | "not_found";

const statusOf: Record<RelayErrorCode, number> = {
  target_refused: 403,
  target_unreachable: 502,
  timeout: 504,
  busy: 503,
  upstream_refused: 502,
  not_found: 404,
};

export class RelayError extends Error {
  constructor(readonly code: RelayErrorCode) {
    super(code);
  }
}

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
