import type { TargetErrorCode } from "./target-error";

/** Why a target was not reached, or did not do what it was asked. The orchestrator reads these codes. */
export type RelayErrorCode =
  | TargetErrorCode
  | "busy"
  | "upstream_refused"
  /** The workspace has no such file, folder or screen. */
  | "not_found";

export class RelayError extends Error {
  constructor(readonly code: RelayErrorCode) {
    super(code);
  }
}
