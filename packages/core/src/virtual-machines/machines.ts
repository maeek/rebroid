import { z } from "zod";
import { machineColorField } from "../contracts/fields";
import { named, openEnum, request } from "../contracts/schema";
import { machineIconKeys } from "../machines/icons";
import { hostReadStatusSchema, inventoryWarningSchema } from "./common";
import {
  libvirtNamePattern,
  snapshotDescriptionMaxLength,
  snapshotNameMaxLength,
} from "./limits";

// ---------- requests ----------

export const setMachineAutostartSchema = request("SetMachineAutostartDto", {
  enabled: z.boolean().meta({
    description: "Whether libvirt starts the machine when its host starts.",
  }),
});
export type SetMachineAutostart = z.output<typeof setMachineAutostartSchema>;

export const createMachineSnapshotSchema = request("CreateMachineSnapshotDto", {
  name: z.string().regex(libvirtNamePattern).max(snapshotNameMaxLength),
  description: z.string().trim().max(snapshotDescriptionMaxLength).optional(),
});
export type CreateMachineSnapshot = z.output<
  typeof createMachineSnapshotSchema
>;

// ---------- the machine in lists ----------

const machineStates = [
  "running",
  "blocked",
  "paused",
  "shutting-down",
  "shutoff",
  "crashed",
  "suspended",
  "unknown",
] as const;

const stateReasons = [
  "unknown",
  "booted",
  "migrated",
  "restored",
  "from-snapshot",
  "unpaused",
  "migration-canceled",
  "save-canceled",
  "wakeup",
  "crashed",
  "postcopy",
  "postcopy-failed",
  "user",
  "migration",
  "save",
  "dump",
  "io-error",
  "watchdog",
  "shutting-down",
  "snapshot",
  "starting-up",
  "api-error",
  "shutdown",
  "destroyed",
  "failed",
  "daemon",
  "panicked",
] as const;

export const machineSummarySchema = named("MachineSummaryDto", {
  hostId: z.string(),
  uuid: z.string().meta({
    description:
      "The libvirt UUID. With the host id it identifies the machine.",
  }),
  name: z.string(),
  state: z.enum(machineStates),
  stateReason: openEnum(stateReasons),
  vcpus: z.number().nullable(),
  memoryBytes: z.number().nullable(),
  firmware: named("MachineFirmwareDto", {
    type: z.enum(["bios", "uefi"]),
    secureBoot: z.boolean(),
  }).nullable(),
  autostart: z.boolean(),
  persistent: z
    .boolean()
    .meta({ description: "False for a transient machine." }),
  restartNeeded: z.boolean().meta({
    description:
      "True while the machine runs with other settings than its next start has. False when that is not known.",
  }),
  ownerUserId: z.string().nullable().meta({
    description: "The owning user; null for a machine nobody owns.",
  }),
  tags: z
    .array(z.string())
    .meta({ description: "Tags the owner or an administrator set." }),
  note: z
    .string()
    .meta({ description: "A free text note. Empty when there is none." }),
  displayName: z.string().nullable().meta({
    description:
      "What Rebroid calls the machine; null means it shows the libvirt name.",
  }),
  icon: z.enum(machineIconKeys).nullable().meta({
    description:
      "A key of the machine icon set; null means the generic desktop icon.",
  }),
  color: machineColorField,
  osIcon: z.enum(machineIconKeys).nullable().meta({
    description:
      "The icon for the operating system the XML records; null when it records none Rebroid knows.",
  }),
  warning: inventoryWarningSchema.optional(),
});
export type MachineSummary = z.output<typeof machineSummarySchema>;

export const machineListSchema = named("MachineListDto", {
  hosts: z.array(hostReadStatusSchema),
  machines: z.array(machineSummarySchema).meta({
    description: "The machines the caller may see, on every host.",
  }),
});
export type MachineList = z.output<typeof machineListSchema>;

export const machineActionResponseSchema = named("MachineActionResponseDto", {
  host: hostReadStatusSchema,
  machine: machineSummarySchema.meta({
    description:
      "The machine read again after the action. After a shutdown request it usually still runs: the stop arrives through the inventory.",
  }),
});
export type MachineActionResponse = z.output<
  typeof machineActionResponseSchema
>;

// ---------- the machine's hardware ----------

export const diskDevices = ["disk", "cdrom", "floppy", "lun"] as const;

/** A disk source. Only the fields of its `kind` are set. */
export const diskSourceSchema = named("DiskSourceDto", {
  kind: z.enum(["file", "block", "directory", "volume", "network", "other"]),
  path: z.string().optional(),
  pool: z.string().optional(),
  volume: z.string().optional(),
  protocol: z.string().optional(),
  name: z.string().nullish(),
});
export type DiskSource = z.output<typeof diskSourceSchema>;

const machineDiskSchema = named("MachineDiskDto", {
  target: z.string(),
  bus: z.string().nullable(),
  device: z.enum(diskDevices),
  source: diskSourceSchema.nullable(),
});
export type MachineDisk = z.output<typeof machineDiskSchema>;

/** What a network card connects to. Only the fields of its `kind` are set. */
export const networkAttachmentSchema = named("NetworkAttachmentDto", {
  kind: z.enum(["network", "bridge", "direct", "other"]),
  network: z.string().optional(),
  bridge: z.string().optional(),
  device: z.string().optional(),
  type: z
    .string()
    .optional()
    .meta({ description: "libvirt's interface type for kind other." }),
});

const machineInterfaceSchema = named("MachineInterfaceDto", {
  mac: z.string(),
  model: z.string().nullable(),
  attachment: networkAttachmentSchema,
});
export type MachineInterface = z.output<typeof machineInterfaceSchema>;

const machineGraphicsSchema = named("MachineGraphicsDto", {
  type: z.string().meta({ example: "vnc" }),
  /** How it accepts clients. Only the fields of its `kind` are set. */
  listen: named("GraphicsListenDto", {
    kind: z.enum(["address", "socket", "network", "none"]),
    address: z.string().optional(),
    port: z.number().nullish(),
    path: z.string().nullish(),
    network: z.string().optional(),
  }),
});

const machineDetailSchema = named("MachineDetailDto", {
  ...machineSummarySchema.shape,
  disks: z.array(machineDiskSchema),
  interfaces: z.array(machineInterfaceSchema),
  graphics: z.array(machineGraphicsSchema),
});
export type MachineDetail = z.output<typeof machineDetailSchema>;

export const machineDetailResponseSchema = named("MachineDetailResponseDto", {
  host: hostReadStatusSchema,
  machine: machineDetailSchema,
});
export type MachineDetailResponse = z.output<
  typeof machineDetailResponseSchema
>;

const machineHardwareSchema = named("MachineHardwareDto", {
  uuid: z.string().meta({ format: "uuid" }),
  name: z.string().meta({ example: "build-ubuntu" }),
  disks: z.array(machineDiskSchema),
  interfaces: z.array(machineInterfaceSchema),
});
export type MachineHardware = z.output<typeof machineHardwareSchema>;

export const machineHardwareListSchema = named("MachineHardwareListDto", {
  host: hostReadStatusSchema,
  machines: z.array(machineHardwareSchema).meta({
    description:
      "Every machine on the host with its disks and interfaces, as last read. Empty before the host’s first read.",
  }),
});
export type MachineHardwareList = z.output<typeof machineHardwareListSchema>;

export const machineXmlResponseSchema = named("MachineXmlResponseDto", {
  host: hostReadStatusSchema,
  xml: z.string().meta({
    description: "The domain XML without secrets such as console passwords.",
  }),
});
export type MachineXmlResponse = z.output<typeof machineXmlResponseSchema>;

// ---------- snapshots ----------

const snapshotLocation = z.enum(["internal", "external", "none"]);

export const machineSnapshotSchema = named("MachineSnapshotDto", {
  name: z.string(),
  description: z.string().nullable(),
  createdAtMs: z
    .number()
    .nullable()
    .meta({ description: "Milliseconds since the epoch." }),
  state: z.string().meta({
    description:
      "The machine’s state when the snapshot was taken, such as `running`, `shutoff` or `disk-snapshot`.",
  }),
  parent: z.string().nullable(),
  current: z.boolean(),
  memory: snapshotLocation,
  disks: z.array(
    named("MachineSnapshotDiskDto", {
      target: z.string().meta({
        description: "The disk’s target in the guest, such as `vda`.",
      }),
      location: snapshotLocation,
    }),
  ),
});
export type MachineSnapshot = z.output<typeof machineSnapshotSchema>;

export const machineSnapshotListSchema = z.array(machineSnapshotSchema);
