import {
  backupLabelField,
  backupPassphraseMinLength,
  isBackupFileName,
  isTooShortBackupPassphrase
} from '@rebroid/core/contracts/backup-files'
import { backupOptionsRequestSchema, backupPassphraseField } from '@rebroid/core/contracts/backups'
import 'server-only'
import { z } from 'zod'
import { auditActorLabel } from '@/server/audit/actor-label'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { logger } from '@/server/observability/logger'
import { orchestratorBackupsClient } from '@/server/orchestrator/backups/client'
import { recordBackupAudit } from './backup-audit'
import { sendWebSnapshot } from './web-snapshot'
import type { BackupChoices, BackupsOverview, CreateBackupInput } from '@/shared/contracts/backups'

/** The console sends every choice, so that a default never decides for the administrator. */
export const backupOptionsInput = backupOptionsRequestSchema.required() satisfies z.ZodType<BackupChoices>

export const createBackupInput = z.strictObject({
  options: backupOptionsInput,
  passphrase: backupPassphraseField.refine(passphrase => !isTooShortBackupPassphrase(passphrase), {
    message: `Use at least ${backupPassphraseMinLength} characters, or leave the passphrase empty.`
  }),
  label: backupLabelField.optional()
}) satisfies z.ZodType<CreateBackupInput>

export const backupJobIdInput = z.uuid()
export const backupFileNameInput = z.string().refine(isBackupFileName)

export const loadBackupsOverview = async (): Promise<BackupsOverview> => {
  await requireActingAdmin('api')
  const [files, jobs, restoreResult] = await Promise.all([
    orchestratorBackupsClient.listFiles(),
    orchestratorBackupsClient.listJobs(),
    // The result is a notice above the list; an unreadable one must not hide the backups.
    orchestratorBackupsClient.restoreResult().catch(() => {
      logger.warn('backup.restore_result_unavailable')
      return null
    })
  ])
  return { files, jobs, restoreResult }
}

export const estimateBackup = async (options: BackupChoices) => {
  await requireActingAdmin('api')
  return orchestratorBackupsClient.estimate(options)
}

export const getBackupJob = async (id: string) => {
  await requireActingAdmin('api')
  return orchestratorBackupsClient.getJob(id)
}

/**
 * Creates the job, then hands over web's own snapshot, which starts it. The passphrase goes only to the
 * orchestrator and is never logged or audited.
 */
export const createBackup = async ({ options, passphrase, label }: CreateBackupInput) => {
  const admin = await requireActingAdmin('api')
  const job = await orchestratorBackupsClient.createJob({
    options,
    ...(passphrase ? { passphrase } : {}),
    ...(label ? { label } : {}),
    requestedBy: { userId: admin.id, label: auditActorLabel(admin) }
  })
  try {
    await sendWebSnapshot(job.id)
  } catch (error) {
    // The orchestrator would fail the job after its snapshot deadline; cancel it now so another can start.
    await orchestratorBackupsClient.cancelJob(job.id).catch(() => {
      logger.warn('backup.snapshot_cancel_failed', { jobId: job.id })
    })
    throw error
  }
  recordBackupAudit(admin, 'created', { type: 'backup_job', id: job.id }, { options, ...(label ? { label } : {}) })
  return orchestratorBackupsClient.getJob(job.id)
}

export const cancelBackup = async (id: string) => {
  const admin = await requireActingAdmin('api')
  const job = await orchestratorBackupsClient.cancelJob(id)
  recordBackupAudit(admin, 'cancelled', { type: 'backup_job', id: job.id })
  return job
}

/** The passphrase goes only to the orchestrator and is never logged or audited. */
export const readBackupDefinitions = async (fileName: string, passphrase?: string, signal?: AbortSignal) => {
  const admin = await requireActingAdmin('api')
  const definitions = await orchestratorBackupsClient.readDefinitions(
    fileName,
    passphrase ? { passphrase } : {},
    signal
  )
  recordBackupAudit(admin, 'definitions_downloaded', { type: 'backup_file', id: fileName })
  return definitions
}

export const deleteBackupFile = async (fileName: string) => {
  const admin = await requireActingAdmin('api')
  await orchestratorBackupsClient.deleteFile(fileName)
  recordBackupAudit(admin, 'deleted', { type: 'backup_file', id: fileName })
  return { fileName }
}
