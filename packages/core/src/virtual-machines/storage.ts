import { z } from "zod";
import { request } from "../contracts/schema";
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
