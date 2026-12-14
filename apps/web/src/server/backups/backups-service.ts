import 'server-only'
import { z } from 'zod'
import { auditActorLabel } from '@/server/audit/actor-label'
import { requireAdmin } from '@/server/auth/authorization'
import { logger } from '@/server/observability/logger'
import { orchestratorBackupsClient } from '@/server/orchestrator/backups/client'
import {
  backupPassphraseMinLength,
  isTooShortBackupPassphrase,
  isBackupFileName,
  type BackupOptions,
  type BackupsOverview,
  type CreateBackupInput
} from '@/shared/contracts/backups'
import { recordBackupAudit } from './backup-audit'
import { sendWebSnapshot } from './web-snapshot'

export const backupOptionsInput = z.strictObject({
  includeDeviceData: z.boolean(),
  skipUserFiles: z.boolean(),
  profiles: z.enum(['all', 'active']),
  deviceIds: z.array(z.string().min(1).max(200)).max(10_000).nullable(),
  runningDevices: z.enum(['stop', 'skip']),
  includeApks: z.boolean(),
  includeExternalAdbKey: z.boolean()
}) satisfies z.ZodType<BackupOptions>

export const createBackupInput = z.strictObject({
  options: backupOptionsInput,
  passphrase: z
    .string()
    .max(1024)
    .refine(passphrase => !isTooShortBackupPassphrase(passphrase), {
      message: `Use at least ${backupPassphraseMinLength} characters, or leave the passphrase empty.`
    })
}) satisfies z.ZodType<CreateBackupInput>

export const backupJobIdInput = z.uuid()
export const backupFileNameInput = z.string().refine(isBackupFileName)

export const loadBackupsOverview = async (): Promise<BackupsOverview> => {
  await requireAdmin('api')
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

export const estimateBackup = async (options: BackupOptions) => {
  await requireAdmin('api')
  return orchestratorBackupsClient.estimate(options)
}

export const getBackupJob = async (id: string) => {
  await requireAdmin('api')
  return orchestratorBackupsClient.getJob(id)
}

/**
 * Creates the job, then hands over web's own snapshot, which starts it. The passphrase goes only to the
 * orchestrator and is never logged or audited.
 */
export const createBackup = async ({ options, passphrase }: CreateBackupInput) => {
  const admin = await requireAdmin('api')
  const job = await orchestratorBackupsClient.createJob({
    options,
    ...(passphrase ? { passphrase } : {}),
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
  recordBackupAudit(admin, 'created', { type: 'backup_job', id: job.id }, { options })
  return orchestratorBackupsClient.getJob(job.id)
}

export const cancelBackup = async (id: string) => {
  const admin = await requireAdmin('api')
  const job = await orchestratorBackupsClient.cancelJob(id)
  recordBackupAudit(admin, 'cancelled', { type: 'backup_job', id: job.id })
  return job
}

export const deleteBackupFile = async (fileName: string) => {
  const admin = await requireAdmin('api')
  await orchestratorBackupsClient.deleteFile(fileName)
  recordBackupAudit(admin, 'deleted', { type: 'backup_file', id: fileName })
  return { fileName }
}
