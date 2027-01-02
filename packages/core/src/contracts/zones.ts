import { z } from "zod";
import { accountIdSchema } from "./accounts";
import { named, request } from "./schema";
import { defaultZoneId, zoneLimits } from "./zone-values";

/** Zones: which accounts may run machines on which agents. */

export const zoneIdSchema = z.union([z.literal(defaultZoneId), z.uuid()]);
const hostIdField = z.union([z.literal("local"), z.uuid()]);

const notes = {
  hostIds: {
    description:
      "The ids of its agents. `local` is the server Rebroid runs on.",
  },
  everyone: { description: "Whether every account is in the zone." },
  userIds: {
    description: "Accounts that are in the zone by themselves.",
  },
  groupIds: {
    description: "Groups whose accounts are in the zone.",
  },
};

export const zoneSchema = named("ZoneDto", {
  id: z.string(),
  name: z.string(),
  enabled: z.boolean().meta({
    description: "A disabled zone lets nobody use its agents.",
  }),
  hostIds: z.array(z.string()).meta(notes.hostIds),
  everyone: z.boolean().meta(notes.everyone),
  userIds: z.array(z.string()).meta(notes.userIds),
  groupIds: z.array(z.string()).meta(notes.groupIds),
});
export type Zone = z.output<typeof zoneSchema>;

export const zonesSchema = z.array(zoneSchema);

const fields = {
  name: z.string().trim().min(1).max(zoneLimits.name),
  enabled: z.boolean(),
  hostIds: z.array(hostIdField).max(zoneLimits.members).meta(notes.hostIds),
  everyone: z.boolean().meta(notes.everyone),
  userIds: z.array(accountIdSchema).max(zoneLimits.members).meta(notes.userIds),
  groupIds: z
    .array(accountIdSchema)
    .max(zoneLimits.members)
    .meta(notes.groupIds),
};

export const createZoneSchema = request("CreateZoneDto", {
  name: fields.name,
  enabled: fields.enabled.default(true),
  hostIds: fields.hostIds.default([]),
  everyone: fields.everyone.default(false),
  userIds: fields.userIds.default([]),
  groupIds: fields.groupIds.default([]),
});
export type CreateZone = z.output<typeof createZoneSchema>;
export type CreateZoneInput = z.input<typeof createZoneSchema>;

export const updateZoneSchema = request("UpdateZoneDto", {
  name: fields.name.optional(),
  enabled: fields.enabled.optional(),
  hostIds: fields.hostIds.optional(),
  everyone: fields.everyone.optional(),
  userIds: fields.userIds.optional(),
  groupIds: fields.groupIds.optional(),
});
export type UpdateZone = z.output<typeof updateZoneSchema>;

/** The zones that one agent, account or group is in. It leaves every other. */
export const placeInZonesSchema = request("PlaceInZonesDto", {
  zoneIds: z.array(zoneIdSchema).max(zoneLimits.zones),
});
export type PlaceInZones = z.output<typeof placeInZonesSchema>;
