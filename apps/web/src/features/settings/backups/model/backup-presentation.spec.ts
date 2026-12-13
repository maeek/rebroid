import { describe, expect, it } from 'vitest'
import {
  activeBackupJob,
  backupContentsSummary,
  backupJobProgress,
  backupJobProgressText,
  backupPhaseLabel,
  recentBackupOutcome
} from './backup-presentation'
import type { BackupJob, BackupOptions } from '@/shared/contracts/backups'

const options: BackupOptions = {
  includeDeviceData: false,
  skipUserFiles: true,
  profiles: 'all',
  deviceIds: null,
  runningDevices: 'skip',
  includeApks: true,
  includeExternalAdbKey: false
}

const job = (overrides: Partial<BackupJob>): BackupJob => ({
  id: '00000000-0000-4000-8000-000000000001',
  status: 'running',
  phase: 'volumes',
  bytesWritten: 0,
  estimatedBytes: null,
  fileName: null,
  error: null,
  options,
  skippedDevices: [],
  stoppedDeviceIds: [],
  devicesNotRestarted: [],
  createdAt: '2026-12-13T10:00:00.000Z',
  startedAt: '2026-12-13T10:00:01.000Z',
  completedAt: null,
  ownerLabel: 'Admin',
  ...overrides
})

describe('backupJobProgressText', () => {
  const GiB = 1024 ** 3
  const startedAt = '2026-12-13T10:00:00.000Z'
  const at = (seconds: number) => Date.parse(startedAt) + seconds * 1000

  it('shows the phase, the bytes written of the upper estimate and the time left at the current rate', () => {
    expect(backupJobProgressText(job({ startedAt, bytesWritten: GiB, estimatedBytes: 4 * GiB }), at(100))).toBe(
      'Copying device data · 1 GB of up to 4 GB written · about 5 min left'
    )
  })

  it('waits for a steady rate before showing the time left', () => {
    expect(backupJobProgressText(job({ startedAt, bytesWritten: GiB, estimatedBytes: 4 * GiB }), at(5))).toBe(
      'Copying device data · 1 GB of up to 4 GB written'
    )
  })

  it('shows only the bytes written without an estimate, and only the phase before the first byte', () => {
    expect(backupJobProgressText(job({ startedAt, bytesWritten: GiB }), at(100))).toBe(
      'Copying device data · 1 GB written'
    )
    expect(backupJobProgressText(job({ status: 'queued', phase: 'awaiting_web_snapshot' }), at(1))).toBe(
      'Copying the web database'
    )
  })

  it('says when the estimate was passed instead of a negative time', () => {
    expect(backupJobProgressText(job({ startedAt, bytesWritten: 5 * GiB, estimatedBytes: 4 * GiB }), at(100))).toBe(
      'Copying device data · 5 GB written · finishing'
    )
  })
})

describe('backup presentation', () => {
  it('summarizes what a backup holds', () => {
    expect(backupContentsSummary(options)).toBe('Configuration · APKs')
    expect(backupContentsSummary({ ...options, includeDeviceData: true, profiles: 'active', includeApks: false })).toBe(
      'Device data without user files · active profiles'
    )
    expect(
      backupContentsSummary({ ...options, includeDeviceData: true, skipUserFiles: false, includeExternalAdbKey: true })
    ).toBe('Device data · APKs · external ADB key')
  })

  it('reports progress against the estimate and never claims 100% before the job finishes', () => {
    expect(backupJobProgress(job({ bytesWritten: 250, estimatedBytes: 1000 }))).toBe(25)
    expect(backupJobProgress(job({ bytesWritten: 2000, estimatedBytes: 1000 }))).toBe(99)
    expect(backupJobProgress(job({ bytesWritten: 10, estimatedBytes: null }))).toBeNull()
    expect(backupJobProgress(job({ status: 'queued', phase: 'awaiting_web_snapshot' }))).toBeNull()
  })

  it('names each phase in words', () => {
    expect(backupPhaseLabel('awaiting_web_snapshot')).toBe('Copying the web database')
    expect(backupPhaseLabel('volumes')).toBe('Copying device data')
  })

  it('finds the active job and a recently finished one to report', () => {
    const now = Date.parse('2026-12-13T12:00:00.000Z')
    const finished = job({ status: 'failed', error: 'Disk full', completedAt: '2026-12-13T11:00:00.000Z' })
    const old = job({
      id: '00000000-0000-4000-8000-000000000002',
      status: 'completed',
      createdAt: '2026-12-10T10:00:00.000Z',
      completedAt: '2026-12-10T11:00:00.000Z'
    })
    expect(activeBackupJob([finished, old])).toBeNull()
    expect(activeBackupJob([job({ status: 'queued' }), old])?.status).toBe('queued')
    expect(recentBackupOutcome([old, finished], now)?.error).toBe('Disk full')
    expect(recentBackupOutcome([old], now)).toBeNull()
    // A running job takes the place of the last outcome.
    expect(recentBackupOutcome([job({ createdAt: '2026-12-13T11:30:00.000Z' }), finished], now)).toBeNull()
  })
})
