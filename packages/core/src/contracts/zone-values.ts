/** Values of zones that browser code needs. This file has no zod. */

/** The zone that every installation has. New agents go there unless another is chosen, and it cannot be deleted. */
export const defaultZoneId = "default";

export const zoneLimits = {
  name: 60,
  zones: 100,
  /** Agents, accounts or groups of one zone. */
  members: 500,
} as const;

/** What the members of a zone are. */
export const zoneMemberKinds = ["hosts", "users", "groups"] as const;
export type ZoneMemberKind = (typeof zoneMemberKinds)[number];
