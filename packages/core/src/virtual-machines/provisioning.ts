import { z } from "zod";
import { accountIdSchema } from "../contracts/accounts";
import { named, request } from "../contracts/schema";
import { hostIdSchema } from "./common";
import {
  libvirtNamePattern,
  machineTemplateLimits,
  machineXmlMaxLength,
} from "./limits";
import { machineActionResponseSchema } from "./machines";
import { displayNameSchema } from "./metadata";

// ---------- what a recipe chooses from ----------

export const osPresetIds = [
  "ubuntu",
  "debian",
  "fedora",
  "rhel",
  "arch",
  "opensuse",
  "linux",
  "windows-11",
  "windows-10",
  "windows-server",
  "freebsd",
  "other",
] as const;
export type OsPresetId = (typeof osPresetIds)[number];

export const firmwares = ["bios", "uefi", "uefi-secure"] as const;
export const diskBuses = ["virtio", "sata", "scsi"] as const;
export const nicModels = ["virtio", "e1000e", "rtl8139"] as const;
export const videoModels = ["virtio", "qxl", "vga", "bochs"] as const;
export const cpuModes = ["host-passthrough", "host-model"] as const;
export const diskFormats = ["qcow2", "raw"] as const;
export const machineClocks = ["utc", "localtime"] as const;

// ---------- requests ----------

/**
 * Only an object here: the orchestrator reads the recipe itself and says in
 * words what is wrong with it. The document names the shape.
 */
const recipe = z
  .unknown()
  .refine(
    (value) =>
      typeof value === "object" && value !== null && !Array.isArray(value),
  )
  .meta({ $ref: "#/components/schemas/MachineRecipeDto" });

const start = z.boolean().meta({
  description: "Whether to start the machine once it is created.",
});

export const previewMachineXmlSchema = request("PreviewMachineXmlDto", {
  name: z.string().regex(libvirtNamePattern).meta({ example: "web-01" }),
  recipe,
});
export type PreviewMachineXml = z.output<typeof previewMachineXmlSchema>;

export const createMachineSchema = request("CreateMachineDto", {
  ...previewMachineXmlSchema.shape,
  displayName: displayNameSchema.nullish().meta({
    description: "What Rebroid calls the machine.",
  }),
  ownerUserId: accountIdSchema.nullish().meta({
    description:
      "The user who owns the machine; none leaves it to administrators.",
  }),
  xml: z.string().min(1).max(machineXmlMaxLength).nullish().meta({
    description:
      "The domain XML to define instead of the recipe’s, as `preview` made it and an administrator edited it. It must keep the name; the UUID is replaced.",
  }),
  start,
});
export type CreateMachine = z.output<typeof createMachineSchema>;

export const createMachineFromTemplateSchema = request(
  "CreateMachineFromTemplateDto",
  {
    displayName: displayNameSchema.nullish().meta({
      description:
        "What to call the machine; the template’s name when left out.",
    }),
    start,
  },
);
export type CreateMachineFromTemplate = z.output<
  typeof createMachineFromTemplateSchema
>;

export const saveMachineTemplateSchema = request("SaveMachineTemplateDto", {
  name: z.string().trim().min(1).max(machineTemplateLimits.maxNameLength),
  description: z
    .string()
    .trim()
    .max(machineTemplateLimits.maxDescriptionLength)
    .optional(),
  hostId: hostIdSchema,
  recipe,
  maxPerUser: z
    .int()
    .min(1)
    .max(machineTemplateLimits.maxMachinesPerUser)
    .nullish(),
  enabled: z.boolean(),
});
export type SaveMachineTemplate = z.output<typeof saveMachineTemplateSchema>;

export const deleteMachineSchema = request("DeleteMachineDto", {
  volumes: z
    .array(
      request("VolumeRefInputDto", {
        poolUuid: z.guid(),
        volume: z.string().min(1).max(255),
      }),
    )
    .max(64)
    .meta({ description: "Volumes to delete once the machine is gone." }),
  forceOff: z.boolean().meta({
    description: "Turn a running machine off first instead of refusing.",
  }),
});
export type DeleteMachine = z.output<typeof deleteMachineSchema>;

// ---------- answers ----------

export const createMachineResponseSchema = named("CreateMachineResponseDto", {
  ...machineActionResponseSchema.shape,
  incomplete: z.array(z.enum(["autostart"])).meta({
    description:
      "The steps after creating the machine that failed. The machine exists either way.",
  }),
});
export type CreateMachineResponse = z.output<
  typeof createMachineResponseSchema
>;
