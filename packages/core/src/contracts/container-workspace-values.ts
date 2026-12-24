// Values that browser code checks with, kept apart from the schemas and zod.

/** The smallest and largest size a request may ask for. What an account may use is up to its limits. */
export const workspaceSizeRange = {
  memoryMb: { min: 512, max: 1_048_576 },
  cpus: { min: 0.5, max: 256 },
} as const;

/** Why a stream ended. The last line of its `session` answer is one of these. */
export const workspaceStreamEndReasons = [
  /** The workspace stopped, was deleted or started again. */
  "machine_stopped",
  /** The browser sent nothing for the idle limit. */
  "idle",
  /** The stream was open for as long as one may be, or its ticket was never used. */
  "expired",
  /** The viewer left, or Rebroid is shutting down. */
  "closed",
  /** The account, its session or its rights changed. */
  "revoked",
  /** The stream was refused when it opened. */
  "denied",
  /** Web did not answer whether the account may still watch. */
  "unverified",
  /** The workspace or the stream relay did not answer, or broke off. */
  "upstream_failed",
  /** The browser took nothing of the picture for too long. */
  "slow_client",
  /** Too many streams were open. */
  "limit",
] as const;
export type WorkspaceStreamEndReason =
  (typeof workspaceStreamEndReasons)[number];
