import type { BackupFile } from '@rebroid/core/contracts/backup-files'
import type {
  BackupJob,
  BackupOptionsRequest,
  RequestRestore,
  RestorePreflight,
  RestoreResult,
  RestoreStatus
} from '@rebroid/core/contracts/backups'

export {
  backupPassphraseMinLength,
  isBackupFileName,
  isTooShortBackupPassphrase
} from '@rebroid/core/contracts/backup-files'

export type { BackupFile, BackupOptions } from '@rebroid/core/contracts/backup-files'
export type { BackupEstimate, BackupJob, RestorePreflight, RestoreResult } from '@rebroid/core/contracts/backups'
export type BackupJobPhase = BackupJob['phase']
export type RestorePreflightProgress = NonNullable<RestorePreflight['progress']>
export type RestorePreflightError = NonNullable<RestorePreflight['error']>
export type RestorePreflightReport = NonNullable<RestorePreflight['report']>
export type RestoreBlocker = NonNullable<RestoreStatus['blockedBy']>

/** Where a console restore starts: the Backups page, or the setup screen of a fresh install. */
export type RestoreEntryPoint = RequestRestore['entryPoint']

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

/** What an administrator chooses about a new backup. `BackupOptions` is what a backup in the list was made with. */
export type BackupChoices = Required<BackupOptionsRequest>

/** What the browser sends to create a backup. Web adds the requester. */
export interface CreateBackupInput {
  options: BackupChoices
  /** Empty stores the keys in the backup without passphrase protection. */
  passphrase: string
  /** Goes into the file name, so that a workflow finds its own backups again. */
  label?: string
}

export interface BackupsOverview {
  files: BackupFile[]
  jobs: BackupJob[]
  /** The last restore, or null when none has run. Shown until an administrator dismisses it. */
  restoreResult: RestoreResult | null
}

/** Browser transfers go through the edge straight to the orchestrator. */
export const backupDownloadHref = (fileName: string) => `/backups/transfer/files/${encodeURIComponent(fileName)}`

export const backupDefinitionsHref = (fileName: string) =>
  `/api/bff/backups/files/${encodeURIComponent(fileName)}/definitions`

export const backupDefinitionsFileName = (fileName: string) => fileName.replace(/\.zip$/, '-definitions.zip')

export const backupUploadUrl = (purpose: 'console' | 'setup') =>
  `/backups/transfer/upload?${new URLSearchParams({ purpose }).toString()}`
