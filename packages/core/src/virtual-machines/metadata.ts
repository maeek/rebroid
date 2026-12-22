import { z } from "zod";
import { machineIconKeys } from "../machines/icons";
import { machineMetadataLimits } from "./limits";
import { request } from "./schema";

const {
  maxTags,
  maxTagLength,
  maxNoteLength,
  maxUserIdLength,
  maxDisplayNameLength,
} = machineMetadataLimits;

/** An account that owns a machine. */
export const ownerUserIdSchema = z
  .string()
  .min(1)
  .max(maxUserIdLength)
  // No spaces around it.
  .regex(/^\S(?:.*\S)?$/);

export const displayNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(maxDisplayNameLength);

/** The accounts one request may name. */
export const ownerUserIdsSchema = z.array(ownerUserIdSchema).min(1).max(256);

/** The service refuses control characters in a tag and a name. */
export const updateMachineMetadataSchema = request("UpdateMachineMetadataDto", {
  tags: z
    .array(z.string().trim().min(1).max(maxTagLength))
    .max(maxTags)
    .optional()
    .meta({
      description: `Replaces the tags; left out, they stay. At most ${maxTags}, each 1 to ${maxTagLength} characters; surrounding spaces are trimmed and repeats dropped.`,
    }),
  note: z
    .string()
    .trim()
    .max(maxNoteLength)
    .optional()
    .meta({
      description: `Replaces the note; left out, it stays. At most ${maxNoteLength} characters; an empty string clears it.`,
    }),
  displayName: displayNameSchema.nullish().meta({
    description: `Sets the name Rebroid shows for the machine; left out, it stays; null shows the libvirt name again. 1 to ${maxDisplayNameLength} characters after trimming.`,
  }),
  icon: z.enum(machineIconKeys).nullish().meta({
    description:
      "Sets the machine icon; left out, it stays; null shows the generic desktop icon.",
  }),
});
export type UpdateMachineMetadata = z.output<
  typeof updateMachineMetadataSchema
>;

export const assignMachineOwnerSchema = request("AssignMachineOwnerDto", {
  ownerUserId: ownerUserIdSchema.nullable().meta({
    description:
      "The user who owns the machine from now on, or null for no owner.",
  }),
});
export type AssignMachineOwner = z.output<typeof assignMachineOwnerSchema>;

export const clearMachineOwnersSchema = request("ClearMachineOwnersDto", {
  ownerUserIds: ownerUserIdsSchema,
});
export type ClearMachineOwners = z.output<typeof clearMachineOwnersSchema>;
