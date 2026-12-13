import { formatBytes } from '@/lib/format-bytes'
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

// The rate settles after a few seconds; before that a time left would jump around.
const minimumRateWindowMs = 10_000

const formatTimeLeft = (seconds: number) => {
  if (seconds < 60) return 'less than a minute left'
  if (seconds < 90 * 60) return `about ${Math.ceil(seconds / 60)} min left`
  return `about ${Math.round(seconds / 3600)} h left`
}

const compactBytes = (bytes: number) => formatBytes(bytes, { precision: 'compact' })

/**
 * The running job in one line: phase, bytes written and the time left at the rate so far. The estimate is
 * an upper bound (device data is measured uncompressed), so a backup usually finishes before it.
 */
export const backupJobProgressText = (job: BackupJob, now: number) => {
  const parts = [backupPhaseLabel(job.phase)]
  if (job.bytesWritten <= 0) return parts.join(' · ')
  const estimate = job.estimatedBytes ?? 0
  if (estimate <= job.bytesWritten) {
    parts.push(`${compactBytes(job.bytesWritten)} written`)
    if (estimate > 0) parts.push('finishing')
    return parts.join(' · ')
  }
  parts.push(`${compactBytes(job.bytesWritten)} of up to ${compactBytes(estimate)} written`)
  const elapsedMs = job.startedAt ? now - Date.parse(job.startedAt) : 0
  if (elapsedMs >= minimumRateWindowMs)
    parts.push(formatTimeLeft(((estimate - job.bytesWritten) / job.bytesWritten) * (elapsedMs / 1000)))
  return parts.join(' · ')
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
