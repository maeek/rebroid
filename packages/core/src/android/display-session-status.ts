/** Lifecycle states of a display sidecar viewing session. */
export const displaySessionStatuses = [
  "created",
  "active",
  "released",
  "expired",
] as const;

export type DisplaySessionStatus = (typeof displaySessionStatuses)[number];
