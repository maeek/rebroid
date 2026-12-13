import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ActiveBackupNotice, BackupOutcomeNotice } from './backup-job-notices'
import type { BackupJob } from '@/shared/contracts/backups'

const job = (overrides: Partial<BackupJob>): BackupJob => ({
  id: '00000000-0000-4000-8000-000000000001',
  status: 'completed',
  phase: 'done',
  bytesWritten: 1024,
  estimatedBytes: null,
  fileName: 'rebroid-backup-20261213T100000Z.zip',
  error: null,
  options: {
    includeDeviceData: true,
    skipUserFiles: true,
    profiles: 'all',
    deviceIds: null,
    runningDevices: 'stop',
    includeApks: true,
    includeExternalAdbKey: false
  },
  skippedDevices: [],
  stoppedDeviceIds: ['signal'],
  devicesNotRestarted: [],
  createdAt: '2026-12-13T10:00:00.000Z',
  startedAt: '2026-12-13T10:00:01.000Z',
  completedAt: '2026-12-13T10:05:00.000Z',
  ownerLabel: 'Admin',
  ...overrides
})

describe('BackupOutcomeNotice', () => {
  it('names the stopped devices the backup could not start again', () => {
    render(
      <BackupOutcomeNotice
        job={job({
          devicesNotRestarted: [{ deviceId: 'signal', name: 'Signal', message: 'Open device limit reached (1/1).' }]
        })}
        onDismiss={vi.fn()}
      />
    )

    expect(screen.getByText('Backup created; 1 device was not started again')).toBeInTheDocument()
    expect(screen.getByText('Signal')).toBeInTheDocument()
    expect(screen.getByText(/Open device limit reached \(1\/1\)\./)).toBeInTheDocument()
  })

  it('reports a clean backup as created, says where it is and offers the download', () => {
    render(
      <BackupOutcomeNotice
        job={job({})}
        onDismiss={vi.fn()}
      />
    )

    expect(screen.getByText('Backup created')).toBeInTheDocument()
    expect(screen.getByText(/is saved in the backups directory on the host/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Download' })).toHaveAttribute(
      'href',
      '/backups/transfer/files/rebroid-backup-20261213T100000Z.zip'
    )
  })
})

describe('ActiveBackupNotice', () => {
  it('shows progress with the time left and which devices start again', () => {
    render(
      <ActiveBackupNotice
        job={job({
          status: 'running',
          phase: 'volumes',
          completedAt: null,
          startedAt: '2026-12-13T10:00:00.000Z',
          bytesWritten: 1024 ** 3,
          estimatedBytes: 2 * 1024 ** 3,
          stoppedDeviceIds: ['signal', 'pixel']
        })}
        now={Date.parse('2026-12-13T10:01:00.000Z')}
        cancelling={false}
        onCancel={vi.fn()}
      />
    )

    expect(screen.getByText(/Copying device data · 1 GB of up to 2 GB written · about 1 min left/)).toBeInTheDocument()
    expect(screen.getByText('2 devices were stopped for the backup and start again when it ends.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel backup' })).toBeInTheDocument()
  })
})
