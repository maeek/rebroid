import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { BackupOutcomeNotice } from './backup-job-notices'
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

  it('shows nothing for a clean backup, whose new row is the result', () => {
    const { container } = render(
      <BackupOutcomeNotice
        job={job({})}
        onDismiss={vi.fn()}
      />
    )

    expect(container).toBeEmptyDOMElement()
  })

  it('says that the backup failed too, above the devices it left stopped', () => {
    const onDismiss = vi.fn()
    const failed = { status: 'failed', fileName: null, error: 'The disk is full.' } as const
    const { container, rerender } = render(
      <BackupOutcomeNotice
        job={job(failed)}
        onDismiss={onDismiss}
      />
    )
    // Its row and a toast say it.
    expect(container).toBeEmptyDOMElement()

    rerender(
      <BackupOutcomeNotice
        job={job({ ...failed, devicesNotRestarted: [{ deviceId: 'a', name: 'Signal', message: 'Limit.' }] })}
        onDismiss={onDismiss}
      />
    )
    expect(screen.getByText('Backup failed; 1 device was not started again')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('counts devices left stopped with Polish plural forms', () => {
    const stopped = ['a', 'b', 'c'].map(id => ({ deviceId: id, name: `Device ${id}`, message: 'Limit.' }))
    renderWithLocale(
      <BackupOutcomeNotice
        job={job({ devicesNotRestarted: stopped })}
        onDismiss={vi.fn()}
      />,
      'pl'
    )
    expect(
      screen.getByText('Utworzono kopię zapasową; 3 urządzenia nie zostały ponownie uruchomione')
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ukryj' })).toBeInTheDocument()
  })
})
