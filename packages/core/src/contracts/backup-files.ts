import { z } from "zod";
import { isoDateTimeField } from "./fields";
import { named } from "./schema";

/**
 * Backup files: their names, their passphrase and what a stored one answers.
 * Browser code may import this file.
 */

/** Every part starts with a letter, so that the number which tells two files of one second apart is never read as one. */
const labelSource = "[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*";

/** `rebroid-backup-<YYYYMMDDTHHMMSSZ>[-label][-N].zip` */
export const backupFileNamePattern = new RegExp(
  `^rebroid-backup-\\d{8}T\\d{6}Z(?:-(${labelSource}))?(?:-\\d+)?\\.zip$`,
);

/** Whether the name is one of a finished backup. Every name from outside is checked against it. */
export const isBackupFileName = (name: string) =>
  backupFileNamePattern.test(name);

/** A word that tells the backups of one job from others, as part of the file name. It is not in the backup itself. */
export const backupLabelField = z
  .string()
  .max(32)
  .regex(new RegExp(`^${labelSource}$`));

/** The label in the name of a backup file, or null when it has none. */
export const backupLabelOf = (fileName: string) =>
  backupFileNamePattern.exec(fileName)?.[1] ?? null;

export const backupPassphraseMinLength = 12;

/** True for a passphrase that is set but shorter than the minimum; empty means no passphrase. */
export const isTooShortBackupPassphrase = (passphrase: string) =>
  passphrase !== "" && [...passphrase].length < backupPassphraseMinLength;

/**
 * What a backup was made with, defaults filled in. Only backups of older
 * releases may hold device data, so the fields about it describe those.
 */
export const backupOptionsSchema = named("BackupOptionsResponseDto", {
  includeDeviceData: z.boolean(),
  skipUserFiles: z.boolean(),
  profiles: z.enum(["all", "active"]),
  deviceIds: z.array(z.string()).nullable(),
  runningDevices: z.enum(["stop", "skip"]),
  includeApks: z.boolean(),
  includeExternalAdbKey: z.boolean(),
});
export type BackupOptions = z.output<typeof backupOptionsSchema>;

/** A device whose data a backup of an older release left out. */
export const backupSkippedDeviceSchema = named("BackupSkippedDeviceDto", {
  applicationId: z.string(),
  name: z.string(),
  reason: z.enum(["running", "busy", "stop_failed", "volume_missing"]),
  message: z.string(),
});
export type BackupSkippedDevice = z.output<typeof backupSkippedDeviceSchema>;

export const backupManifestSummarySchema = named("BackupManifestSummaryDto", {
  rebroidVersion: z.string().meta({ example: "v0.8.0" }),
  createdAt: isoDateTimeField,
  options: backupOptionsSchema,
  deviceCount: z.number().meta({
    description:
      "Devices whose data the backup holds. Only one of an older release has any.",
  }),
  volumeCount: z.number(),
  apkCount: z.number(),
  buildFileCount: z
    .number()
    .meta({ description: "Files uploaded for image builds." }),
  definitionCount: z.number().meta({
    description:
      "Definitions of virtual machines, networks and storage, to download. A restore never applies them.",
  }),
  definitionGapCount: z.number().meta({
    description:
      "Hosts that did not give all their definitions when the backup was made.",
  }),
  skippedDevices: z.array(backupSkippedDeviceSchema),
  passphraseProtected: z.boolean().meta({
    description:
      "Whether restoring the backup takes a passphrase, for all of it or, in one of an older release, for its keys.",
  }),
  encrypted: z.boolean().meta({
    description:
      "Whether the passphrase encrypts all of the backup, and not only its keys.",
  }),
});

/** A backup file the orchestrator lists or just stored from an upload. */
export const backupFileSchema = named("BackupFileDto", {
  fileName: z
    .string()
    .regex(backupFileNamePattern)
    .meta({ example: "rebroid-backup-20261213T100000Z.zip" }),
  sizeBytes: z.number(),
  modifiedAt: isoDateTimeField,
  manifest: backupManifestSummarySchema.nullable().meta({
    description: "Null when the file cannot be read as a backup.",
  }),
  newerVersion: z.string().nullable().meta({
    description:
      "The Rebroid that made a backup in a format only newer releases read. Restoring it takes that version or a later one.",
    example: null,
  }),
});
export type BackupFile = z.output<typeof backupFileSchema>;
