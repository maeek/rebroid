import type { RemoteDesktopProblem } from "../contracts/remote-desktop-values";

/** Why there is no connection to an address. */
export const targetErrorCodes = [
  "target_refused",
  "target_unreachable",
  "timeout",
] as const;
export type TargetErrorCode = (typeof targetErrorCodes)[number];

/** A connection that was refused or failed. It names no address. */
export class TargetError extends Error {
  override name = "TargetError";

  constructor(
    readonly code: TargetErrorCode,
    /** What is known beyond the code. */
    readonly problem?: RemoteDesktopProblem,
  ) {
    super(problem ?? code);
  }
}
