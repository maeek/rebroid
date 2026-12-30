import { backupFileSchema } from '@rebroid/core/contracts/backup-files'
import {
  backupEstimateSchema,
  backupJobSchema,
  backupSetupEligibilitySchema,
  restorePreflightSchema,
  restoreRequestedSchema,
  restoreResultSchema,
  restoreStatusSchema,
  type CreateBackupJob,
  type DownloadBackupDefinitions,
  type RequestRestore,
  type StartRestorePreflight
} from '@rebroid/core/contracts/backups'
import { z } from 'zod'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, OrchestratorRequestError, requestVoid, responseRequest } from '../request'
import type { BackupChoices } from '@/shared/contracts/backups'

const jobPath = (id: string) => `/backups/jobs/${encodePathSegment(id)}`

const nullWhenMissing = <T>(read: Promise<T>) =>
  read.catch((error: unknown) => {
    if (error instanceof OrchestratorRequestError && error.status === 404) return null
    throw error
  })

export const orchestratorBackupsClient = {
  estimate(options: BackupChoices) {
    return jsonRequest('/backups/estimate', 'POST', options, backupEstimateSchema)
  },

  createJob(request: CreateBackupJob) {
    return jsonRequest('/backups/jobs', 'POST', request, backupJobSchema)
  },

  listJobs(signal?: AbortSignal) {
    return emptyRequest('/backups/jobs', z.array(backupJobSchema), { signal })
  },

  getJob(id: string) {
    return emptyRequest(jobPath(id), backupJobSchema)
  },

  cancelJob(id: string) {
    return emptyRequest(`${jobPath(id)}/cancel`, backupJobSchema, { method: 'POST' })
  },

  listFiles() {
    return emptyRequest('/backups/files', z.array(backupFileSchema))
  },

  deleteFile(fileName: string) {
    return requestVoid(`/backups/files/${encodePathSegment(fileName)}`, { method: 'DELETE' })
  },

  /** A zip with the definitions of machines that the backup holds. */
  readDefinitions(fileName: string, request: DownloadBackupDefinitions, signal?: AbortSignal) {
    return responseRequest(`/backups/files/${encodePathSegment(fileName)}/definitions`, {
      method: 'POST',
      body: JSON.stringify(request),
      signal
    })
  },

  startRestorePreflight(request: StartRestorePreflight) {
    // Staging starts in the background; the answer only names the check.
    return jsonRequest('/backups/restore/preflights', 'POST', request, restorePreflightSchema)
  },

  getRestorePreflight(id: string) {
    return emptyRequest(`/backups/restore/preflights/${encodePathSegment(id)}`, restorePreflightSchema)
  },

  requestRestore(request: RequestRestore) {
    return jsonRequest('/backups/restore', 'POST', request, restoreRequestedSchema, { timeoutMs: 60_000 })
  },

  restoreStatus(signal?: AbortSignal) {
    return emptyRequest('/backups/restore/status', restoreStatusSchema, { signal })
  },

  /** The last restore result, or null when no restore has run. */
  restoreResult() {
    return nullWhenMissing(emptyRequest('/backups/restore/result', restoreResultSchema))
  },

  dismissRestoreResult() {
    return nullWhenMissing(emptyRequest('/backups/restore/result/dismiss', restoreResultSchema, { method: 'POST' }))
  },

  setupEligibility(init?: { timeoutMs?: number }) {
    return emptyRequest('/backups/restore/setup-eligibility', backupSetupEligibilitySchema, init)
  }
}
