import { z } from 'zod'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export type BackupOptions = OrchestratorApiSchemas['BackupOptionsResponseDto']
export type BackupSkippedDevice = OrchestratorApiSchemas['BackupSkippedDeviceDto']
export type BackupJob = OrchestratorApiSchemas['BackupJobDto']
export type BackupJobPhase = BackupJob['phase']
export type BackupFile = OrchestratorApiSchemas['BackupFileDto']
type BackupManifestSummary = OrchestratorApiSchemas['BackupManifestSummaryDto']
export type BackupEstimate = OrchestratorApiSchemas['BackupEstimateDto']
export type BackupEstimateDevice = OrchestratorApiSchemas['BackupEstimateDeviceDto']
export type RestorePreflight = OrchestratorApiSchemas['RestorePreflightDto']
export type RestorePreflightProgress = OrchestratorApiSchemas['RestorePreflightProgressDto']
export type RestorePreflightError = OrchestratorApiSchemas['RestorePreflightErrorDto']
export type RestorePreflightReport = OrchestratorApiSchemas['RestorePreflightReportDto']
export type RestoreStatus = OrchestratorApiSchemas['RestoreStatusDto']
export type RestoreBlocker = OrchestratorApiSchemas['RestoreBlockerDto']
export type RestoreResult = OrchestratorApiSchemas['RestoreResultDto']
export type BackupSetupEligibility = OrchestratorApiSchemas['BackupSetupEligibilityDto']

/** Where a console restore starts: the Backups page, or the setup screen of a fresh install. */
export type RestoreEntryPoint = 'console' | 'setup'

/** The word an administrator types to confirm a restore. */
export const restoreConfirmationText = 'RESTORE'

export interface StartRestorePreflightInput {
  fileName: string
  /** Empty for a backup without a passphrase. */
  passphrase: string
}

/** What the browser sends to restore. Web re-verifies the password and adds the requester. */
export interface RequestRestoreInput {
  preflightId: string
  keepCurrentDeviceData: boolean
  password: string
  confirmation: string
}

/** The restore state every signed-in console polls. `blockedBy` is shown to administrators only. */
export interface ConsoleRestoreStatus {
  state: RestoreStatus['state']
  blockedBy?: RestoreBlocker
}

/** The orchestrator refuses shorter passphrases; the form checks the same length. An empty one is allowed. */
export const backupPassphraseMinLength = 12

/** True for a passphrase that is set but shorter than the minimum; empty means no passphrase. */
export const isTooShortBackupPassphrase = (passphrase: string) =>
  passphrase !== '' && [...passphrase].length < backupPassphraseMinLength

/** What the browser sends to create a backup. Web adds the requester. */
export interface CreateBackupInput {
  options: BackupOptions
  /** Empty stores the keys in the backup without passphrase protection. */
  passphrase: string
}

export interface BackupsOverview {
  files: BackupFile[]
  jobs: BackupJob[]
  /** The last restore, or null when none has run. Shown until an administrator dismisses it. */
  restoreResult: RestoreResult | null
}

/** Matches the orchestrator's backup file names; anything else never names a backup. */
const backupFileNamePattern = /^rebroid-backup-\d{8}T\d{6}Z(-\d+)?\.zip$/

export const isBackupFileName = (value: string) => backupFileNamePattern.test(value)

export const backupOptionsSchema = z.looseObject({
  includeDeviceData: z.boolean(),
  skipUserFiles: z.boolean(),
  profiles: z.enum(['all', 'active']),
  deviceIds: z.array(z.string()).nullable(),
  runningDevices: z.enum(['stop', 'skip']),
  includeApks: z.boolean(),
  includeExternalAdbKey: z.boolean()
}) satisfies z.ZodType<BackupOptions>

export const backupSkippedDeviceSchema = z.looseObject({
  applicationId: z.string(),
  name: z.string(),
  reason: z.enum(['running', 'busy', 'stop_failed', 'volume_missing']),
  message: z.string()
}) satisfies z.ZodType<BackupSkippedDevice>

const backupManifestSummarySchema = z.looseObject({
  rebroidVersion: z.string(),
  createdAt: z.string(),
  options: backupOptionsSchema,
  deviceCount: z.number(),
  volumeCount: z.number(),
  apkCount: z.number(),
  skippedDevices: z.array(backupSkippedDeviceSchema),
  passphraseProtected: z.boolean()
}) satisfies z.ZodType<BackupManifestSummary>

/** A backup file the orchestrator lists or just stored from an upload. */
export const backupFileSchema = z.looseObject({
  fileName: z.string().refine(isBackupFileName),
  sizeBytes: z.number(),
  modifiedAt: z.string(),
  manifest: backupManifestSummarySchema.nullable()
}) satisfies z.ZodType<BackupFile>

/** Browser transfers go through the edge straight to the orchestrator. */
export const backupDownloadHref = (fileName: string) => `/backups/transfer/files/${encodeURIComponent(fileName)}`

export const backupUploadUrl = (purpose: 'console' | 'setup') =>
  `/backups/transfer/upload?${new URLSearchParams({ purpose }).toString()}`
