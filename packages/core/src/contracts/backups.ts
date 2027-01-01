import { z } from "zod";
import {
  backupLabelField,
  backupOptionsSchema,
  backupPassphraseMinLength,
  backupSkippedDeviceSchema,
} from "./backup-files";
import { isoDateTimeField } from "./fields";
import { named, openEnum, request } from "./schema";

/** The requests and answers of backup jobs and restores. A web snapshot is a multipart body. */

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
  devicesNotRestarted: z.array(notRestartedDeviceSchema).meta({
    description:
      "Devices that a backup of an older release stopped and that could not be started again, for example because their owner is at the open-device limit.",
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
  configurationBytes: z.number().meta({
    description:
      "The part of everything that every backup holds: databases, settings, icons and keys.",
  }),
  uploads: named("BackupEstimateUploadsDto", {
    count: z.number(),
    sizeBytes: z.number(),
  }).meta({
    description:
      "The uploaded APKs and files for image builds, whether or not they go in.",
  }),
});
export type BackupEstimate = z.output<typeof backupEstimateSchema>;

/** Backup options as requested; an option left out takes its default. */
export const backupOptionsRequestSchema = request("BackupOptionsDto", {
  includeUploads: z.boolean().optional().meta({
    default: true,
    description: "Whether uploaded APKs and files for image builds go in.",
  }),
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
    description: `Encrypts the backup; at least ${backupPassphraseMinLength} characters. Empty or left out leaves it readable. Never stored.`,
  }),
  label: backupLabelField.optional().meta({
    description: "Becomes part of the file name, after the time.",
    example: "nightly",
  }),
  requestedBy: requesterRequestSchema,
});
export type CreateBackupJob = z.output<typeof createBackupJobSchema>;

export const downloadBackupDefinitionsSchema = request(
  "DownloadBackupDefinitionsDto",
  {
    passphrase: backupPassphraseField.optional().meta({
      description: "Opens an encrypted backup. Never stored.",
    }),
  },
);
export type DownloadBackupDefinitions = z.output<
  typeof downloadBackupDefinitionsSchema
>;

// Restore checks

const namedDeviceFields = { id: z.string(), name: z.string() };
const namedDeviceSchema = named("RestoreNamedDeviceDto", namedDeviceFields);

/** A machine that runs from Rebroid's own state. */
const restoreMachineFields = {
  ...namedDeviceFields,
  kind: z.enum(["android", "container-workspace"]),
};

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
  // A result stored by an older version has none of these three.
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
  missingRenderDevice: z.string().optional().meta({
    description:
      "The graphics card that the backup's Android settings use and this server does not have. Devices do not start until that setting is changed. Left out when nothing is missing.",
    example: "/dev/dri/renderD128",
  }),
  startsEmpty: z
    .array(named("RestoreEmptyMachineDto", restoreMachineFields))
    .optional()
    .meta({
      description:
        "Machines that keep files, but whose files are neither in the backup nor on this server. Left out when the volumes could not be listed.",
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
        "Whether restoring the backup takes a passphrase, for all of it or, in one of an older release, for its keys.",
    }),
    encrypted: z.boolean().meta({
      description:
        "Whether the passphrase encrypts all of the backup, and not only its keys.",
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
  containers: z.array(namedDeviceSchema),
  counts: named("RestorePreflightCountsDto", {
    accounts: z.number(),
    workflows: z.number(),
    virtualMachineHosts: z.number(),
    containerTemplates: z.number(),
    remoteDesktops: z.number(),
  }).meta({ description: "How much else the backup brings back." }),
  onlyHere: z
    .array(
      named("RestoreLocalMachineDto", {
        ...namedDeviceFields,
        kind: z.enum(["android", "container-workspace", "external"]),
      }),
    )
    .meta({
      description:
        "Machines on this instance the backup does not contain. They become untracked; their volumes are kept.",
    }),
  runningMachines: z
    .array(
      named("RestoreRunningMachineDto", {
        ...restoreMachineFields,
        losesFiles: z.boolean().meta({
          description: "Whether stopping it deletes the files it has now.",
        }),
      }),
    )
    .meta({ description: "Machines the restore stops first." }),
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
    uploadBytes: z.number().meta({
      description:
        "Bytes of uploaded files the restore writes to the uploads directory.",
    }),
    uploadsFreeBytes: z.number().nullable(),
    preRestoreCopyBytes: z.number().nullable().meta({
      description:
        "Bytes of current databases, keys, icons and runtime snapshots copied into the pre-restore folder because they are on another filesystem than the backups directory; null when unknown.",
    }),
    fitsKeepingCurrentDeviceData: z.boolean().meta({
      description:
        "Whether the device data, the uploaded files and the copied current state fit when current device data is kept.",
    }),
    fitsDiscardingCurrentDeviceData: z.boolean().meta({
      description:
        "Whether the device data, the uploaded files and the copied current state fit when current device data is discarded.",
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
      "Opens a passphrase-protected backup. Leave out for a backup without a passphrase. Never stored.",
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
    machine: named("RestoreBlockingMachineDto", restoreMachineFields)
      .nullable()
      .meta({ description: "The machine that did not stop, if it was one." }),
    message: z.string(),
    notRestarted: z
      .array(
        named("RestoreNotRestartedMachineDto", {
          ...restoreMachineFields,
          message: z
            .string()
            .meta({ description: "Why the machine was not started again." }),
        }),
      )
      .meta({
        description:
          "Machines the restore stopped but could not start again, for example because their owner is at the open-machine limit.",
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
