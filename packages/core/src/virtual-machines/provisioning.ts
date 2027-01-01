import { z } from "zod";
import { accountIdSchema } from "../contracts/accounts";
import { machineColorField } from "../contracts/fields";
import { named, openEnum, request } from "../contracts/schema";
import { hostIdSchema, hostReadStatusSchema } from "./common";
import {
  libvirtNamePattern,
  machineTemplateLimits,
  machineXmlMaxLength,
} from "./limits";
import {
  diskDevices,
  machineActionResponseSchema,
  networkAttachmentSchema,
} from "./machines";
import { displayNameSchema } from "./metadata";
import { networkSchema } from "./networks";
import { storagePoolSchema, volumeSchema } from "./storage";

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
  color: machineColorField,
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

const importedXml = z.string().min(1).max(machineXmlMaxLength).meta({
  description: "A libvirt domain XML, as it was exported.",
});

export const planMachineImportSchema = request("PlanMachineImportDto", {
  xml: importedXml,
});
export type PlanMachineImport = z.output<typeof planMachineImportSchema>;

export const importMachineSchema = request("ImportMachineDto", {
  xml: importedXml,
  name: z.string().regex(libvirtNamePattern),
  displayName: displayNameSchema.nullish(),
  color: machineColorField,
  ownerUserId: accountIdSchema.nullish(),
  start,
});
export type ImportMachine = z.output<typeof importMachineSchema>;

export const createMachineFromTemplateSchema = request(
  "CreateMachineFromTemplateDto",
  {
    displayName: displayNameSchema.nullish().meta({
      description:
        "What to call the machine; the template’s name when left out.",
    }),
    color: machineColorField,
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
    .union([
      z.literal("own"),
      z
        .array(
          request("VolumeRefInputDto", {
            poolUuid: z.guid(),
            volume: z.string().min(1).max(255),
          }),
        )
        .max(64),
    ])
    .meta({
      description:
        "Volumes to delete once the machine is gone. `own` are its disks that no other machine and no template uses at that time.",
    }),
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

export const importPresences = ["found", "missing", "unchecked"] as const;
export const importReachKinds = [
  "qemu_arguments",
  "host_device",
  "shared_folder",
  "host_file",
  "disk_chain",
  "network_disk",
  "script",
  "host_channel",
  "network_listen",
  "unconfined",
  "other",
] as const;
export const importChangeCodes = [
  "uuid",
  "mac",
  "emulator",
  "machine_type",
  "loader",
  "nvram",
  "video",
  "spice",
  "accelerator",
  "console",
] as const;
export const importWarningCodes = [
  "tpm_state",
  "cpu_mode",
  "cpu_model",
  "vcpus",
  "memory",
  "machine_type",
  "uefi",
  "secure_boot",
  "no_kvm",
] as const;

const presence = z.enum(importPresences).meta({
  description:
    "Whether the host has it. `unchecked`: libvirt cannot say, such as for a file outside its storage pools.",
});

/** What a file becomes on a host. Its findings are codes with values, which the console puts into words. */
export const machineImportPlanSchema = named("MachineImportPlanDto", {
  host: hostReadStatusSchema,
  name: z.string().meta({
    description: "The name in the file, made valid if it has to be.",
  }),
  displayName: z.string().nullable().meta({
    description: "The name in the file, when libvirt cannot use it here.",
  }),
  nameTaken: z.boolean(),
  arch: z.string(),
  machineType: z.string().nullable(),
  osId: z.string().nullable(),
  vcpus: z.number().nullable(),
  memoryBytes: z.number().nullable(),
  firmware: named("ImportFirmwareDto", {
    type: z.enum(["bios", "uefi"]),
    secureBoot: z.boolean(),
  }),
  tpm: z.boolean(),
  disks: z.array(
    named("ImportDiskDto", {
      target: z.string(),
      device: z.enum(diskDevices),
      source: z.string().nullable().meta({
        description: "The path or `pool/volume`; null for an empty drive.",
      }),
      presence,
      usedBy: z.array(z.string()).meta({
        description: "The machines of the host that have the same disk.",
      }),
    }),
  ),
  interfaces: z.array(
    named("ImportInterfaceDto", {
      mac: z.string().nullable(),
      model: z.string().nullable(),
      attachment: networkAttachmentSchema,
      presence,
    }),
  ),
  reach: z
    .array(
      named("ImportReachDto", {
        kind: openEnum(importReachKinds),
        part: z.string().meta({
          description: "Where it is in the file, such as `devices/filesystem`.",
        }),
        value: z.string().nullable(),
        device: named("ImportHostDeviceDto", {
          presence,
          name: z.string().nullable(),
        })
          .nullable()
          .meta({ description: "What this host has there." }),
      }),
    )
    .meta({
      description: "Every part that reaches out of the machine. All are kept.",
    }),
  changes: z.array(
    named("ImportChangeDto", {
      code: openEnum(importChangeCodes),
      from: z.string().nullable(),
      to: z.string().nullable(),
      holder: z.string().nullable().meta({
        description: "The machine that has the UUID or MAC address already.",
      }),
    }),
  ),
  warnings: z
    .array(
      named("ImportWarningDto", {
        code: openEnum(importWarningCodes),
        value: z.string().nullable(),
        limit: z.string().nullable(),
      }),
    )
    .meta({ description: "What is kept but may not work on this host." }),
});
export type MachineImportPlan = z.output<typeof machineImportPlanSchema>;

const volumeRefSchema = named("VolumeRefDto", {
  poolUuid: z.string().meta({ format: "uuid" }),
  volume: z.string(),
});

const recipeDiskKind = z.enum(["new", "clone", "existing"]);

/** What a new machine is made of. A request's recipe has the same shape; the orchestrator reads that one itself. */
const machineRecipeSchema = named("MachineRecipeDto", {
  osPreset: z.enum(osPresetIds),
  vcpus: z.number(),
  memoryMib: z.number(),
  firmware: z.enum(firmwares),
  tpm: z.boolean(),
  cpuMode: z.enum(cpuModes),
  diskBus: z.enum(diskBuses),
  nicModel: z.enum(nicModels),
  video: z.enum(videoModels),
  sound: z.boolean(),
  guestAgent: z.boolean(),
  clock: z.enum(machineClocks),
  hyperv: z.boolean(),
  disk: named("RecipeDiskDto", {
    kind: recipeDiskKind.meta({
      description:
        "`new`: an empty volume; `clone`: from another volume, copied or as a thin overlay (`linked`); `existing`: a volume as it is (not in templates).",
    }),
    poolUuid: z.string().meta({
      format: "uuid",
      description: "The pool the disk lives in.",
    }),
    sizeBytes: z.number().nullish().meta({
      description: "For `new`, and to grow a `clone`.",
    }),
    format: openEnum(diskFormats).optional().meta({
      description: "For `new`.",
    }),
    from: volumeRefSchema.optional().meta({
      description: "For `clone`: the volume to clone.",
    }),
    mode: z.enum(["copy", "linked"]).optional().meta({
      description: "For `clone`.",
    }),
    volume: z.string().optional().meta({
      description: "For `existing`: the volume to use.",
    }),
  }).nullable(),
  cdrom: volumeRefSchema.nullable(),
  network: named("RecipeNetworkDto", {
    kind: z.enum(["network", "bridge"]),
    name: z.string(),
    mac: z.string().nullish().meta({
      description: "The card’s MAC address; libvirt picks one when unset.",
    }),
    fixedIp: z.string().nullish().meta({
      description:
        "An IPv4 address the libvirt network hands to this machine by DHCP. Not in templates.",
    }),
  }).nullable(),
  autostart: z.boolean(),
});
export type MachineRecipe = z.output<typeof machineRecipeSchema>;

export const machineXmlPreviewSchema = named("MachineXmlPreviewDto", {
  xml: z.string(),
});
export type MachineXmlPreview = z.output<typeof machineXmlPreviewSchema>;

const osPresetSchema = named("OsPresetDto", {
  id: z.enum(osPresetIds),
  osId: z.string().nullable(),
  icon: z.string().nullable(),
  family: z.enum(["linux", "windows", "bsd", "other"]),
  defaults: named("OsPresetHardwareDto", {
    vcpus: z.number(),
    memoryMib: z.number(),
    diskGib: z.number(),
    firmware: z.enum(firmwares),
    tpm: z.boolean(),
    diskBus: z.enum(diskBuses),
    nicModel: z.enum(nicModels),
    video: z.enum(videoModels),
    clock: z.enum(machineClocks),
    hyperv: z.boolean(),
    guestAgent: z.boolean(),
    sound: z.boolean(),
  }),
  minimum: named("OsPresetMinimumDto", {
    memoryMib: z.number(),
    diskGib: z.number(),
  }),
});
export type OsPreset = z.output<typeof osPresetSchema>;

export const creationOptionsSchema = named("CreationOptionsDto", {
  host: hostReadStatusSchema,
  capabilities: named("ProvisioningCapabilitiesDto", {
    arch: z.string(),
    machineType: z.string().nullable(),
    virtType: z.enum(["kvm", "qemu"]),
    cpuCount: z.number(),
    memoryMib: z.number(),
    maxVcpus: z.number().nullable(),
    firmware: named("FirmwareSupportDto", {
      uefi: z.boolean(),
      secureBoot: z.boolean(),
    }),
    tpm: z.boolean(),
    diskBuses: z.array(z.enum(diskBuses)),
    videoModels: z.array(z.enum(videoModels)),
    cpuModes: z.array(z.enum(cpuModes)),
    sound: z.boolean(),
  }),
  presets: z.array(osPresetSchema),
  pools: z.array(storagePoolSchema).meta({ description: "The running pools." }),
  volumes: z
    .array(volumeSchema)
    .meta({ description: "The volumes of the running pools." }),
  networks: z.array(networkSchema),
});
export type CreationOptions = z.output<typeof creationOptionsSchema>;

export const machineTemplateSchema = named("MachineTemplateDto", {
  id: z.string(),
  name: z.string(),
  description: z.string(),
  hostId: z.string(),
  enabled: z.boolean(),
  maxPerUser: z.number().nullable(),
  ownedByCaller: z.number().meta({
    description: "How many machines from the template the caller owns.",
  }),
  summary: named("TemplateSummaryDto", {
    osPreset: z.enum(osPresetIds),
    vcpus: z.number(),
    memoryMib: z.number(),
    diskBytes: z.number().nullable(),
    diskSource: recipeDiskKind.nullable(),
    firmware: z.enum(firmwares),
    hasInstallImage: z.boolean(),
  }),
  recipe: machineRecipeSchema.nullable().meta({
    description: "For administrators only.",
  }),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MachineTemplate = z.output<typeof machineTemplateSchema>;

export const machineTemplateListSchema = named("MachineTemplateListDto", {
  templates: z.array(machineTemplateSchema),
});
export type MachineTemplateList = z.output<typeof machineTemplateListSchema>;

export const removalPlanSchema = named("RemovalPlanDto", {
  disks: z.array(
    named("RemovalPlanDiskDto", {
      target: z.string(),
      device: z.enum(diskDevices),
      volume: named("RemovalVolumeDto", {
        poolUuid: z.string().meta({ format: "uuid" }),
        poolName: z.string(),
        name: z.string(),
        capacityBytes: z.number(),
        path: z.string(),
      }).nullable(),
      source: z.string().nullable(),
      sharedWith: z.array(z.string()),
      deletable: z.boolean(),
      suggested: z.boolean(),
    }),
  ),
});
export type RemovalPlan = z.output<typeof removalPlanSchema>;

export const deleteMachineResponseSchema = named("DeleteMachineResponseDto", {
  host: hostReadStatusSchema,
  deleted: z.array(volumeRefSchema),
  failed: z.array(
    named("FailedVolumeDto", {
      ...volumeRefSchema.shape,
      reason: z.string(),
    }),
  ),
});
export type DeleteMachineResponse = z.output<
  typeof deleteMachineResponseSchema
>;
