import type { BackupJob } from '@/shared/contracts/backups'

export const isActiveBackupJob = (job: BackupJob) => job.status === 'queued' || job.status === 'running'

/** Percent of the estimate written so far, held below 100 until the job completes. */
export const backupJobProgress = (job: BackupJob) => {
  if (!job.estimatedBytes || job.estimatedBytes <= 0 || job.status !== 'running') return null
  return Math.min(99, Math.floor((job.bytesWritten / job.estimatedBytes) * 100))
}

const newestFirst = (jobs: readonly BackupJob[]) =>
  [...jobs].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))

export const activeBackupJob = (jobs: readonly BackupJob[]) => newestFirst(jobs).find(isActiveBackupJob) ?? null

// A finished job is reported for a day; older outcomes are history.
const outcomeWindowMs = 24 * 60 * 60_000

/** The newest job when it finished recently, so its result or failure stays visible after a reload. */
export const recentBackupOutcome = (jobs: readonly BackupJob[], now: number) => {
  const [latest] = newestFirst(jobs)
  if (!latest || isActiveBackupJob(latest) || !latest.completedAt) return null
  return now - Date.parse(latest.completedAt) <= outcomeWindowMs ? latest : null
}
