import { z } from "zod";
import { named } from "../contracts/schema";

/** A host in a body. Rebroid makes the ids. */
export const hostIdSchema = z.string().trim().min(1).max(128);

export const hostKinds = ["local", "agent", "ssh"] as const;

export const hostStates = [
  "disabled",
  "not-enrolled",
  "connecting",
  "connected",
  "unreachable",
  "unsupported",
  "host-key-changed",
] as const;

/** What a read says about one host's inventory. */
export const hostReadStatusSchema = named("HostReadStatusDto", {
  hostId: z.string(),
  name: z.string(),
  kind: z.enum(hostKinds),
  state: z.enum(hostStates),
  available: z.boolean().meta({
    description:
      'False until the host has been read once since Rebroid started (and after it is disabled): an empty list then means "not known yet", not "no machines".',
  }),
  stale: z.boolean().meta({
    description:
      "True when the inventory is the last known one, because the host is down or is being read again.",
  }),
  refreshedAt: z.string().nullable().meta({
    format: "date-time",
    description: "When the inventory was last known to be current.",
  }),
});
export type HostReadStatus = z.output<typeof hostReadStatusSchema>;

export const inventoryWarningSchema = named("InventoryWarningDto", {
  code: z.literal("xml-unreadable"),
  message: z.string(),
});
