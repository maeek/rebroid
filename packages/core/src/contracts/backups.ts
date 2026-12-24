import { z } from "zod";
import { deviceStatuses } from "./android-devices";
import {
  backupOptionsSchema,
  backupPassphraseMinLength,
  backupProfileChoices,
  backupRunningDeviceChoices,
  backupSkippedDeviceSchema,
} from "./backup-files";
import { isoDateTimeField } from "./fields";
import { named, openEnum, request } from "./schema";

/** The requests and answers of backup jobs and restores. A web snapshot is a multipart body. */

const deviceStatusField = openEnum(deviceStatuses);

const notRestartedDeviceSchema = named("BackupNotRestartedDeviceDto", {
  deviceId: z.string(),
  name: z.string(),
  message: z
    .string()
    .meta({ description: "Why the device was not started again." }),
});

// Backup jobs

export const backupJobSchema = named("BackupJobDto", {
  id: z.string().meta({ format: "uuid" }),
  status: z.enum(["queued", "running", "completed", "failed", "cancelled"]),
  phase: z.enum([
    "awaiting_web_snapshot",
    "preparing",
    "stopping_devices",
    "databases",
    "apks",
    "volumes",
    "finalizing",
    "starting_devices",
    "done",
  ]),
  bytesWritten: z
    .number()
    .meta({ description: "Bytes written to the archive so far." }),
  estimatedBytes: z.number().nullable(),
  fileName: z.string().nullable().meta({
    description: "A finished backup file only once the job completed.",
  }),
  error: z.string().nullable(),
  options: backupOptionsSchema,
  skippedDevices: z.array(backupSkippedDeviceSchema),
  stoppedDeviceIds: z.array(z.string()),
  devicesNotRestarted: z.array(notRestartedDeviceSchema).meta({
    description:
      "Devices the job stopped but could not start again, for example because their owner is at the open-device limit.",
  }),
  createdAt: isoDateTimeField,
  startedAt: isoDateTimeField.nullable(),
  completedAt: isoDateTimeField.nullable(),
  ownerLabel: z.string(),
});
export type BackupJob = z.output<typeof backupJobSchema>;

export const backupEstimateSchema = named("BackupEstimateDto", {
  estimatedBytes: z.number(),
  freeBytes: z.number().nullable(),
  fits: z.boolean(),
  devices: z.array(
    named("BackupEstimateDeviceDto", {
      id: z.string(),
      name: z.string(),
      status: deviceStatusField,
      included: z.boolean().meta({
        description:
          "Whether the backup copies this device's data with these options.",
      }),
      sizeBytes: z.number().nullable(),
      measuredAt: isoDateTimeField.nullable(),
    }),
  ),
});
export type BackupEstimate = z.output<typeof backupEstimateSchema>;

/** Backup options as requested; options left out take their defaults. */
export const backupOptionsRequestSchema = request("BackupOptionsDto", {
  includeDeviceData: z.boolean().optional().meta({ default: false }),
  skipUserFiles: z.boolean().optional().meta({
    default: true,
    description:
      "Leaves out shared storage apart from Android/data, obb and media. Ignored unless includeDeviceData.",
  }),
  profiles: z.enum(backupProfileChoices).optional().meta({ default: "all" }),
  deviceIds: z
    .array(z.string().min(1).max(200))
    .max(10_000)
    .nullable()
    .optional()
    .meta({
      description:
        "Devices whose data is included; null includes every managed device.",
    }),
  runningDevices: z
    .enum(backupRunningDeviceChoices)
    .optional()
    .meta({ default: "skip" }),
  includeApks: z.boolean().optional().meta({ default: true }),
  includeExternalAdbKey: z.boolean().optional().meta({ default: false }),
});
export type BackupOptionsRequest = z.output<typeof backupOptionsRequestSchema>;

/** Only the longest length: who refuses a short passphrase words the refusal. */
export const backupPassphraseField = z.string().max(1024);

const requesterRequestSchema = request("BackupRequesterInputDto", {
  userId: z.string().min(1).max(200).meta({
    description: "The web account that asked for the backup or the restore.",
  }),
  label: z
    .string()
    .min(1)
    .max(320)
    .meta({ description: "How the account is shown in lists and logs." }),
});

export const createBackupJobSchema = request("CreateBackupJobDto", {
  options: backupOptionsRequestSchema.optional(),
  passphrase: backupPassphraseField.optional().meta({
    description: `Seals the secrets in the backup; at least ${backupPassphraseMinLength} characters. Empty or left out stores the keys without passphrase protection. Never stored.`,
  }),
  requestedBy: requesterRequestSchema,
});
export type CreateBackupJob = z.output<typeof createBackupJobSchema>;

// Restore checks

const namedDeviceFields = { id: z.string(), name: z.string() };
const namedDeviceSchema = named("RestoreNamedDeviceDto", namedDeviceFields);

const restoreWarningFields = {
  apiTokens: z.number().meta({
    description:
      "API tokens in the backup; tokens revoked since are valid again.",
  }),
  imagesToRebuild: z.array(
    named("RestoreImageToRebuildDto", {
      deviceId: z.string(),
      name: z.string(),
      image: z.string(),
    }),
  ),
  skippedDevices: z.array(backupSkippedDeviceSchema),
  reattachDevices: z.array(
    named("RestoreReattachDeviceDto", {
      deviceId: z.string(),
      name: z.string(),
    }),
  ),
  // A result stored by an older version has neither of these two.
  egressRoutes: z
    .array(
      named("RestoreEgressRouteDto", {
        deviceId: z.string(),
        name: z.string(),
        gatewayName: z.string(),
        containerName: z.string().meta({
          description:
            "The VPN container the gateway uses, found by this name.",
        }),
      }),
    )
    .optional()
    .meta({
      description:
        "Devices that keep their egress gateway. They have no internet until the gateway container runs on this host.",
    }),
  agentHosts: z.array(namedDeviceSchema).optional().meta({
    description:
      "Libvirt hosts that return with the agent they had at the time of the backup.",
  }),
};

const restorePreflightReportSchema = named("RestorePreflightReportDto", {
  backup: named("RestorePreflightBackupDto", {
    fileName: z.string(),
    createdAt: isoDateTimeField,
    rebroidVersion: z.string().meta({ example: "v0.8.0" }),
    options: backupOptionsSchema,
    passphraseProtected: z.boolean().meta({
      description:
        "Whether the keys in the backup are protected by a passphrase.",
    }),
  }),
  devices: z.array(
    named("RestorePreflightDeviceDto", {
      ...namedDeviceFields,
      dataIncluded: z
        .boolean()
        .meta({ description: "Whether the backup holds the device data." }),
    }),
  ),
  externalDevices: z.array(namedDeviceSchema),
  devicesOnlyHere: z
    .array(
      named("RestoreLocalDeviceDto", {
        ...namedDeviceFields,
        kind: z.enum(["managed", "external"]),
      }),
    )
    .meta({
      description:
        "Devices on this instance the backup does not contain. They become untracked; their volumes are kept.",
    }),
  runningDevices: z
    .array(
      named("RestoreRunningDeviceDto", {
        ...namedDeviceFields,
        status: deviceStatusField,
      }),
    )
    .meta({ description: "Devices the restore stops first." }),
  space: named("RestorePreflightSpaceDto", {
    stagingBytes: z.number().meta({
      description:
        "Bytes the staged databases and files take in the backups directory.",
    }),
    backupsFreeBytes: z.number().nullable(),
    restoredVolumeBytes: z.number().meta({
      description:
        "Compressed size of the device data in the backup: a lower bound, as restored data takes at least this much.",
    }),
    currentDeviceDataBytes: z.number().nullable().meta({
      description:
        "Last measured size of current device data the restore replaces, which Keep current device data copies first.",
    }),
    volumesFreeBytes: z.number().nullable().meta({
      description: "Free bytes on the filesystem that holds Docker volumes.",
    }),
    apkBytes: z.number().meta({
      description:
        "Bytes of uploaded APKs the restore writes to the uploads directory.",
    }),
    uploadsFreeBytes: z.number().nullable(),
    preRestoreCopyBytes: z.number().nullable().meta({
      description:
        "Bytes of current databases, keys, icons and runtime snapshots copied into the pre-restore folder because they are on another filesystem than the backups directory; null when unknown.",
    }),
    fitsKeepingCurrentDeviceData: z.boolean().meta({
      description:
        "Whether the device data, the APKs and the copied current state fit when current device data is kept.",
    }),
    fitsDiscardingCurrentDeviceData: z.boolean().meta({
      description:
        "Whether the device data, the APKs and the copied current state fit when current device data is discarded.",
    }),
  }),
  warnings: named("RestorePreflightWarningsDto", restoreWarningFields),
});

export const restorePreflightSchema = named("RestorePreflightDto", {
  id: z.string().meta({ format: "uuid" }),
  status: z.enum(["running", "passed", "failed"]),
  fileName: z.string(),
  progress: named("RestorePreflightProgressDto", {
    phase: z.enum([
      "starting",
      "opening_secrets",
      "checking_compatibility",
      "verifying",
      "preparing_web",
      "preparing_orchestrator",
      "recording",
      "reporting",
    ]),
    bytesVerified: z
      .number()
      .meta({ description: "Archive bytes checked so far." }),
    totalBytes: z
      .number()
      .nullable()
      .meta({ description: "Archive bytes to check, once known." }),
  })
    .optional()
    .meta({ description: "Only while the check runs." }),
  error: named("RestorePreflightErrorDto", {
    code: openEnum([
      "archive_invalid",
      "unknown_format",
      "checksum_mismatch",
      "wrong_passphrase",
      "passphrase_required",
      "environment_keys",
      "keyring_mismatch",
      "backup_newer",
      "insufficient_space",
      "preparer_failed",
      "internal",
    ]),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional().meta({
      description: "Such as the Rebroid version a newer backup needs.",
    }),
  }).optional(),
  report: restorePreflightReportSchema.optional(),
  expiresAt: isoDateTimeField.optional().meta({
    description: "When a passed check stops being usable for a restore.",
  }),
});
export type RestorePreflight = z.output<typeof restorePreflightSchema>;

export const startRestorePreflightSchema = request("StartRestorePreflightDto", {
  fileName: z
    .string()
    .min(1)
    .max(200)
    .meta({ example: "rebroid-backup-20261213T100000Z.zip" }),
  passphrase: backupPassphraseField.optional().meta({
    description:
      "Opens the secrets of a passphrase-protected backup. Leave out for a backup without a passphrase. Never stored.",
  }),
  requestedBy: requesterRequestSchema.nullable().optional().meta({
    description:
      "Recorded as the actor of the restore in the restored audit log.",
  }),
});
export type StartRestorePreflight = z.output<
  typeof startRestorePreflightSchema
>;

// Restores

export const requestRestoreSchema = request("RequestRestoreDto", {
  preflightId: z.uuid(),
  keepCurrentDeviceData: z.boolean().meta({
    description:
      "Copy current device data aside before replacing it, so it can be rolled back.",
  }),
  entryPoint: z.enum(["console", "setup"]),
  requestedBy: requesterRequestSchema.nullable().optional(),
});
export type RequestRestore = z.output<typeof requestRestoreSchema>;

export const restoreRequestedSchema = named("RestoreRequestedDto", {
  state: z.literal("quiescing"),
});
export type RestoreRequested = z.output<typeof restoreRequestedSchema>;

export const restoreStatusSchema = named("RestoreStatusDto", {
  state: z.enum(["idle", "preflight", "quiescing", "restarting"]),
  blockedBy: named("RestoreBlockerDto", {
    deviceId: z.string().nullable(),
    name: z.string().nullable(),
    message: z.string(),
    devicesNotRestarted: z.array(notRestartedDeviceSchema).optional().meta({
      description:
        "Devices the restore stopped but could not start again, for example because their owner is at the open-device limit.",
    }),
  })
    .optional()
    .meta({
      description: "What stopped the last restore before Rebroid restarted.",
    }),
});
export type RestoreStatus = z.output<typeof restoreStatusSchema>;

export const restoreResultSchema = named("RestoreResultDto", {
  id: z.string(),
  status: z.enum(["succeeded", "rolled_back", "failed"]),
  entryPoint: z.enum(["console", "setup", "cli"]),
  requestedBy: named("BackupRequesterDto", {
    userId: z.string(),
    label: z.string(),
  }).nullable(),
  startedAt: isoDateTimeField,
  completedAt: isoDateTimeField,
  backup: named("RestoreResultBackupDto", {
    fileName: z.string(),
    createdAt: isoDateTimeField,
    rebroidVersion: z.string(),
  }),
  preRestoreFolder: z.string().nullable(),
  preRestoreVolumes: z.array(z.string()),
  deviceDataRollbackAvailable: z.boolean(),
  warnings: named("RestoreResultWarningsDto", {
    ...restoreWarningFields,
    untrackedVolumes: z.array(z.string()),
  }),
  error: z.string().optional(),
  dismissedAt: isoDateTimeField.optional(),
});
export type RestoreResult = z.output<typeof restoreResultSchema>;

export const backupSetupEligibilitySchema = named("BackupSetupEligibilityDto", {
  empty: z.boolean().meta({
    description:
      "Whether the instance holds no devices, external devices, workflows, remote virtual machine hosts, virtual machine records or templates.",
  }),
  reasons: z.array(z.string()),
});
export type BackupSetupEligibility = z.output<
  typeof backupSetupEligibilitySchema
>;
