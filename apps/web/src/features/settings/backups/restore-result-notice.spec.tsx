import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RestoreResultNotice } from './restore-result-notice'
import type { RestoreResult } from '@/shared/contracts/backups'

const result: RestoreResult = {
  id: 'r1',
  status: 'succeeded',
  entryPoint: 'console',
  requestedBy: { userId: 'admin', label: 'Ada' },
  startedAt: '2026-12-13T10:00:00.000Z',
  completedAt: '2026-12-13T10:05:00.000Z',
  backup: {
    fileName: 'rebroid-backup-20261212T100000Z.zip',
    createdAt: '2026-12-12T10:00:00.000Z',
    rebroidVersion: 'v0.8.0'
  },
  preRestoreFolder: 'pre-restore-20261213T100000Z',
  preRestoreVolumes: [],
  deviceDataRollbackAvailable: true,
  warnings: { apiTokens: 0, imagesToRebuild: [], skippedDevices: [], reattachDevices: [], untrackedVolumes: [] }
}

describe('RestoreResultNotice', () => {
  it('reports a clean restore and where the replaced state was kept', () => {
    render(
      <RestoreResultNotice
        result={result}
        onDismiss={vi.fn()}
      />
    )
    expect(screen.getByText('Backup restored')).toBeInTheDocument()
    expect(screen.getByText(/Dec 12, 2026, 10:00:00 AM/)).toBeInTheDocument()
    expect(screen.getByText(/pre-restore-20261213T100000Z/)).toBeInTheDocument()
  })

  it('lists what needs attention after a restore with warnings', () => {
    render(
      <RestoreResultNotice
        result={{ ...result, warnings: { ...result.warnings, reattachDevices: [{ deviceId: 'p', name: 'Phone' }] } }}
        onDismiss={vi.fn()}
      />
    )
    expect(screen.getByText('Backup restored with warnings')).toBeInTheDocument()
    expect(screen.getByText('Phone must be attached again.')).toBeInTheDocument()
  })

  it('explains a rolled back restore and can be dismissed', () => {
    const onDismiss = vi.fn()
    render(
      <RestoreResultNotice
        result={{ ...result, status: 'rolled_back', error: 'Volume rebroid-app-1 could not be extracted.' }}
        onDismiss={onDismiss}
      />
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Restore failed and was rolled back')
    expect(screen.getByText(/Volume rebroid-app-1 could not be extracted\./)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(onDismiss).toHaveBeenCalled()
  })
})
