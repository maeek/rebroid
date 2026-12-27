import { z } from "zod";
import { accountIdSchema, accountIdsSchema } from "../contracts/accounts";
import { machineColorField, machineColorInputField } from "../contracts/fields";
import { named, request } from "../contracts/schema";
import { machineIconKeys } from "../machines/icons";
import { machineMetadataLimits } from "./limits";

const { maxTags, maxTagLength, maxNoteLength, maxDisplayNameLength } =
  machineMetadataLimits;

export const displayNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(maxDisplayNameLength);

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
  color: machineColorInputField,
});
export type UpdateMachineMetadata = z.output<
  typeof updateMachineMetadataSchema
>;

export const assignMachineOwnerSchema = request("AssignMachineOwnerDto", {
  ownerUserId: accountIdSchema.nullable().meta({
    description:
      "The user who owns the machine from now on, or null for no owner.",
  }),
});
export type AssignMachineOwner = z.output<typeof assignMachineOwnerSchema>;

export const clearMachineOwnersSchema = request("ClearMachineOwnersDto", {
  ownerUserIds: accountIdsSchema,
});
export type ClearMachineOwners = z.output<typeof clearMachineOwnersSchema>;

export const machineAnnotationSchema = named("MachineAnnotationDto", {
  hostId: z.string(),
  uuid: z.string(),
  ownerUserId: z.string().nullable(),
  tags: z.array(z.string()),
  note: z.string(),
  displayName: z.string().nullable(),
  icon: z.enum(machineIconKeys).nullable(),
  color: machineColorField,
});
export type MachineAnnotation = z.output<typeof machineAnnotationSchema>;

export const clearedMachineOwnersSchema = named("ClearedMachineOwnersDto", {
  cleared: z.number().meta({ description: "Machines that lost their owner." }),
});
export type ClearedMachineOwners = z.output<typeof clearedMachineOwnersSchema>;
