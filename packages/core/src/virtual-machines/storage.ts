import { z } from "zod";
import { named, request } from "../contracts/schema";
import { hostReadStatusSchema, inventoryWarningSchema } from "./common";
import {
  diskJobMaxSpeedMiBs,
  diskTargetPattern,
  diskVolumeMaxGiB,
  diskVolumeNamePattern,
  hostPathMaxLength,
  isHostFilePath,
  isHostPath,
  isHostWritePath,
  libvirtNamePattern,
} from "./limits";
import { diskDevices, diskSourceSchema } from "./machines";

// ---------- pools and volumes ----------

export const setStoragePoolAutostartSchema = request(
  "SetStoragePoolAutostartDto",
  {
    enabled: z.boolean().meta({
      description: "Whether libvirt starts the pool when its host starts.",
    }),
  },
);
export type SetStoragePoolAutostart = z.output<
  typeof setStoragePoolAutostartSchema
>;

export const createStoragePoolSchema = request("CreateStoragePoolDto", {
  name: z.string().regex(libvirtNamePattern).meta({
    description:
      "The pool name: a letter or digit first, then letters, digits, dots, underscores and hyphens, at most 64 characters.",
    example: "images",
  }),
  type: z.literal("dir").meta({ description: "Only directory pools." }),
  path: z.string().max(hostPathMaxLength).refine(isHostPath).meta({
    description: "The absolute target directory on the host.",
    example: "/var/lib/libvirt/images",
  }),
  autostart: z.boolean().meta({
    description: "Whether libvirt starts the pool with its host.",
  }),
  start: z.boolean().meta({
    description: "Whether the pool is started once defined.",
  }),
});
export type CreateStoragePool = z.output<typeof createStoragePoolSchema>;

export const createDiskVolumeSchema = request("CreateDiskVolumeDto", {
  name: z.string().regex(diskVolumeNamePattern).meta({ example: "disk.qcow2" }),
  sizeGiB: z.int().min(1).max(diskVolumeMaxGiB),
});
export type CreateDiskVolume = z.output<typeof createDiskVolumeSchema>;

// ---------- a machine's disks ----------

export const diskTargetSchema = z.string().regex(diskTargetPattern);
export const checkpointNameSchema = z.string().regex(libvirtNamePattern);
const hostWritePath = z.string().max(hostPathMaxLength).refine(isHostWritePath);
const hostFilePath = z.string().max(hostPathMaxLength).refine(isHostFilePath);
const bandwidthMiBs = z.int().min(0).max(diskJobMaxSpeedMiBs);
const imageIndex = z.int().min(0);

export const resizeDiskSchema = request("ResizeDiskDto", {
  bytes: z.int().min(1).meta({
    description:
      "The new size the guest sees, in bytes. Only growing is allowed.",
  }),
});
export type ResizeDisk = z.output<typeof resizeDiskSchema>;

/** The orchestrator refuses a job without what its kind needs. */
export const startBlockJobSchema = request("StartBlockJobDto", {
  kind: z.enum(["pull", "rebase", "commit", "copy"]),
  bandwidthMiBs: bandwidthMiBs.optional().meta({
    description: "Speed limit in MiB/s; 0 or absent runs unthrottled.",
  }),
  base: imageIndex.nullish().meta({
    description:
      "Rebase and commit: the backing image index the job stops at. A commit needs one.",
  }),
  top: imageIndex.optional().meta({
    description:
      "Commit: the backing image index the commit starts from; absent with `active`.",
  }),
  active: z.boolean().optional().meta({
    description:
      "Commit: commit the top image itself; the job then waits for a pivot.",
  }),
  expectedChainRevision: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional()
    .meta({
      description:
        "Rebase and commit: the `chainRevision` of the disk the images were chosen from. A commit needs one.",
    }),
  destination: request("CopyDestinationDto", {
    path: hostFilePath.meta({
      description: "An absolute path on the machine’s host for the new image.",
    }),
    format: z.enum(["qcow2", "raw"]),
  })
    .optional()
    .meta({ description: "Copy: where the new image goes." }),
  shallow: z.boolean().optional().meta({
    description: "Copy: copy only the top image and keep the backing chain.",
  }),
  reuseExternal: z.boolean().optional().meta({
    description: "Copy: write into a file that already exists.",
  }),
});
export type StartBlockJob = z.output<typeof startBlockJobSchema>;

export const blockJobSpeedSchema = request("BlockJobSpeedDto", {
  bandwidthMiBs: bandwidthMiBs.meta({
    description: "Speed limit in MiB/s; 0 removes it.",
  }),
});
export type BlockJobSpeed = z.output<typeof blockJobSpeedSchema>;

const diskChoices = z
  .array(
    request("DiskChoiceDto", {
      target: diskTargetSchema,
      include: z.boolean(),
    }),
  )
  .max(64);

export const createCheckpointSchema = request("CreateCheckpointDto", {
  name: checkpointNameSchema,
  description: z.string().trim().max(1000).optional(),
  disks: diskChoices.optional().meta({
    description: "Absent: every disk that can hold a bitmap.",
  }),
  quiesce: z.boolean().optional().meta({
    description:
      "Freeze the guest’s filesystems through the guest agent while it is taken.",
  }),
});
export type CreateCheckpoint = z.output<typeof createCheckpointSchema>;

export const beginBackupSchema = request("BeginBackupDto", {
  disks: diskChoices.min(1),
  destinationDir: hostWritePath.meta({
    description:
      "An existing directory on the machine’s host; each disk is written as `<target>.qcow2`.",
  }),
  incrementalFrom: checkpointNameSchema.optional().meta({
    description: "Copy only what changed since this checkpoint.",
  }),
  checkpointName: checkpointNameSchema.optional().meta({
    description:
      "Create a checkpoint with the backup, for the next incremental one.",
  }),
});
export type BeginBackup = z.output<typeof beginBackupSchema>;

export const filesystemsSchema = request("FilesystemsDto", {
  mountpoints: z.array(z.string().max(4096)).max(64).optional().meta({
    description: "Mount points in the guest; absent: every filesystem.",
  }),
});
export type Filesystems = z.output<typeof filesystemsSchema>;

// ---------- answers: pools and volumes ----------

export const storagePoolSchema = named("StoragePoolDto", {
  hostId: z.string(),
  uuid: z.string(),
  name: z.string(),
  state: z.enum([
    "inactive",
    "building",
    "running",
    "degraded",
    "inaccessible",
  ]),
  autostart: z.boolean(),
  capacityBytes: z.number(),
  allocationBytes: z.number(),
  availableBytes: z.number(),
  type: z
    .enum([
      "dir",
      "fs",
      "netfs",
      "logical",
      "disk",
      "iscsi",
      "iscsi-direct",
      "scsi",
      "mpath",
      "rbd",
      "gluster",
      "zfs",
      "vstorage",
      "other",
    ])
    .nullable(),
  path: z.string().nullable(),
  warning: inventoryWarningSchema.optional(),
});
export type StoragePool = z.output<typeof storagePoolSchema>;

export const storagePoolListSchema = named("StoragePoolListDto", {
  host: hostReadStatusSchema,
  pools: z.array(storagePoolSchema),
});
export type StoragePoolList = z.output<typeof storagePoolListSchema>;

export const storagePoolActionResponseSchema = named(
  "StoragePoolActionResponseDto",
  {
    host: hostReadStatusSchema,
    pool: storagePoolSchema.meta({
      description: "The pool read again after the action.",
    }),
  },
);
export type StoragePoolActionResponse = z.output<
  typeof storagePoolActionResponseSchema
>;

const nullableNumber = z.number().nullable();
const nullableString = z.string().nullable();

export const volumeSchema = named("VolumeDto", {
  hostId: z.string(),
  poolUuid: z.string(),
  name: z.string(),
  format: nullableString,
  capacityBytes: nullableNumber,
  allocationBytes: nullableNumber,
  warning: inventoryWarningSchema.optional(),
});
export type Volume = z.output<typeof volumeSchema>;

export const volumeListSchema = named("VolumeListDto", {
  host: hostReadStatusSchema,
  poolUuid: z.string(),
  volumes: z.array(volumeSchema),
  guestTools: z.array(z.string()).meta({
    description:
      "The names of the volumes that are approved as guest tools for the machines of the host.",
  }),
  refreshedAt: nullableString.meta({
    format: "date-time",
    description: "When these volumes were read from the host.",
  }),
});
export type VolumeList = z.output<typeof volumeListSchema>;

// ---------- answers: a machine's disks ----------

const blockJobSchema = named("BlockJobDto", {
  kind: z.enum([
    "pull",
    "copy",
    "commit",
    "active-commit",
    "backup",
    "unknown",
  ]),
  current: z.number(),
  end: z.number(),
  bandwidthMiBs: z.number(),
  ready: z.boolean().meta({
    description: "A copy or active commit waits to be ended with a pivot.",
  }),
});

export const blockJobResponseSchema = named("BlockJobResponseDto", {
  job: blockJobSchema.nullable().meta({
    description: "Null when the job already ended.",
  }),
});
export type BlockJobResponse = z.output<typeof blockJobResponseSchema>;

export const machineCheckpointSchema = named("MachineCheckpointDto", {
  name: z.string(),
  description: nullableString,
  createdAtMs: nullableNumber,
  parent: nullableString,
  disks: z.array(
    named("CheckpointDiskDto", { target: z.string(), bitmap: nullableString }),
  ),
});
export type MachineCheckpoint = z.output<typeof machineCheckpointSchema>;

/** A machine's disks with their backing chains and block jobs, its checkpoints and its running job. */
export const machineStorageSchema = named("MachineStorageDto", {
  disks: z.array(
    named("MachineStorageDiskDto", {
      target: z.string(),
      device: z.enum(diskDevices),
      bus: nullableString,
      source: diskSourceSchema.nullable(),
      format: nullableString,
      readonly: z.boolean(),
      capacityBytes: nullableNumber,
      allocationBytes: nullableNumber,
      physicalBytes: nullableNumber,
      backingChain: z.array(
        named("BackingImageDto", {
          index: nullableNumber,
          source: diskSourceSchema,
          format: nullableString,
        }),
      ),
      chainRevision: z.string().meta({
        description:
          "Identifies the disk’s images and their order, for a job that names some of them.",
      }),
      job: blockJobSchema.nullable(),
    }),
  ),
  checkpoints: z.array(machineCheckpointSchema).nullable(),
  job: named("MachineJobStatsDto", {
    type: z.enum([
      "none",
      "bounded",
      "unbounded",
      "completed",
      "failed",
      "cancelled",
    ]),
    operation: z.enum([
      "unknown",
      "start",
      "save",
      "restore",
      "migration-in",
      "migration-out",
      "snapshot",
      "snapshot-revert",
      "dump",
      "backup",
      "snapshot-delete",
    ]),
    timeElapsedMs: nullableNumber,
    timeRemainingMs: nullableNumber,
    dataTotalBytes: nullableNumber,
    dataProcessedBytes: nullableNumber,
    dataRemainingBytes: nullableNumber,
    memoryTotalBytes: nullableNumber,
    memoryProcessedBytes: nullableNumber,
    memoryRemainingBytes: nullableNumber,
    diskTotalBytes: nullableNumber,
    diskProcessedBytes: nullableNumber,
    diskRemainingBytes: nullableNumber,
  }).nullable(),
  backup: named("MachineBackupDto", {
    mode: z.enum(["push", "pull", "unknown"]),
    incremental: nullableString,
    disks: z.array(
      named("BackupDiskDto", {
        target: z.string(),
        included: z.boolean(),
        destination: nullableString,
        format: nullableString,
      }),
    ),
  }).nullable(),
});
export type MachineStorage = z.output<typeof machineStorageSchema>;

export const filesystemCountSchema = named("FilesystemCountDto", {
  count: z.number().meta({
    description: "How many filesystems the guest agent froze or thawed.",
  }),
});
export type FilesystemCount = z.output<typeof filesystemCountSchema>;
