import { z } from 'zod'
import { backupFileSchema, type BackupOptions, type RestoreEntryPoint } from '@/shared/contracts/backups'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, OrchestratorRequestError, requestVoid } from '../request'
import {
  backupEstimateSchema,
  backupJobSchema,
  backupSetupEligibilitySchema,
  restorePreflightSchema,
  restoreRequestedSchema,
  restoreResultSchema,
  restoreStatusSchema
} from './schemas'

export interface CreateBackupJobRequest {
  options: BackupOptions
  /** Absent stores the keys without passphrase protection. */
  passphrase?: string
  requestedBy: { userId: string; label: string }
}

export interface RequestRestoreRequest {
  preflightId: string
  keepCurrentDeviceData: boolean
  entryPoint: RestoreEntryPoint
  requestedBy: { userId: string; label: string }
}

const jobPath = (id: string) => `/backups/jobs/${encodePathSegment(id)}`

const nullWhenMissing = <T>(read: Promise<T>) =>
  read.catch((error: unknown) => {
    if (error instanceof OrchestratorRequestError && error.status === 404) return null
    throw error
  })

export const orchestratorBackupsClient = {
  estimate(options: BackupOptions) {
    return jsonRequest('/backups/estimate', 'POST', options, backupEstimateSchema)
  },

  createJob(request: CreateBackupJobRequest) {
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

  startRestorePreflight(request: {
    fileName: string
    /** Absent for a backup without a passphrase. */
    passphrase?: string
    requestedBy: { userId: string; label: string }
  }) {
    // Staging starts in the background; the answer only names the check.
    return jsonRequest('/backups/restore/preflights', 'POST', request, restorePreflightSchema)
  },

  getRestorePreflight(id: string) {
    return emptyRequest(`/backups/restore/preflights/${encodePathSegment(id)}`, restorePreflightSchema)
  },

  requestRestore(request: RequestRestoreRequest) {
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
