import type { BackupJob, BackupJobPhase, BackupOptions } from '@/shared/contracts/backups'

const phaseLabels: Record<BackupJobPhase, string> = {
  awaiting_web_snapshot: 'Copying the web database',
  preparing: 'Preparing',
  stopping_devices: 'Stopping devices',
  databases: 'Copying databases',
  apks: 'Copying APKs',
  volumes: 'Copying device data',
  finalizing: 'Finishing the file',
  starting_devices: 'Starting devices again',
  done: 'Done'
}

export const backupPhaseLabel = (phase: BackupJobPhase) => phaseLabels[phase]

export const isActiveBackupJob = (job: BackupJob) => job.status === 'queued' || job.status === 'running'

export const backupContentsSummary = (options: BackupOptions) => {
  const parts: string[] = []
  if (options.includeDeviceData) {
    parts.push(options.skipUserFiles ? 'Device data without user files' : 'Device data')
    if (options.profiles === 'active') parts.push('active profiles')
  } else {
    parts.push('Configuration')
  }
  if (options.includeApks) parts.push('APKs')
  if (options.includeExternalAdbKey) parts.push('external ADB key')
  return parts.join(' · ')
}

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
