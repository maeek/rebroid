import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { BackupFilesGrid } from './backup-files-grid'
import type { BackupFile, BackupJob } from '@/shared/contracts/backups'

const file = (fileName: string): BackupFile => ({
  fileName,
  sizeBytes: 1024,
  modifiedAt: '2026-12-13T10:00:00.000Z',
  manifest: null,
  newerVersion: null
})

const job = (overrides: Partial<BackupJob>): BackupJob => ({
  id: '00000000-0000-4000-8000-000000000001',
  status: 'running',
  phase: 'apks',
  bytesWritten: 1024 ** 3,
  estimatedBytes: 2 * 1024 ** 3,
  fileName: null,
  error: null,
  devicesNotRestarted: [],
  createdAt: '2026-12-14T10:00:00.000Z',
  startedAt: '2026-12-14T10:00:00.000Z',
  completedAt: null,
  ownerLabel: 'Admin',
  ...overrides
})

const manifest: NonNullable<BackupFile['manifest']> = {
  rebroidVersion: 'v1.1.0',
  createdAt: '2026-12-13T10:00:00.000Z',
  options: {
    includeDeviceData: false,
    skipUserFiles: false,
    profiles: 'all',
    deviceIds: null,
    runningDevices: 'skip',
    includeApks: true,
    includeExternalAdbKey: false
  },
  deviceCount: 0,
  volumeCount: 0,
  apkCount: 0,
  buildFileCount: 0,
  definitionCount: 0,
  definitionGapCount: 0,
  skippedDevices: [],
  passphraseProtected: false,
  encrypted: false
}

describe('BackupFilesGrid', () => {
  it('shows a running backup as a row with its progress, above the files, and cancels it from the row', () => {
    const onCancelJob = vi.fn()
    render(
      <BackupFilesGrid
        files={[file('a.zip')]}
        jobs={[job({})]}
        jobsReadAt={Date.parse('2026-12-14T10:01:00.000Z')}
        onCancelJob={onCancelJob}
        onDelete={vi.fn()}
        onDeleteMany={vi.fn()}
        onDownloadDefinitions={vi.fn()}
        onRestore={vi.fn()}
      />
    )

    const row = screen.getByRole('row', { name: /Creating backup/ })
    expect(within(row).getByRole('progressbar', { name: 'Backup progress' })).toHaveAttribute('aria-valuenow', '50')
    expect(within(row).getByText('50%')).toBeInTheDocument()
    expect(
      within(row).getByText(/Copying uploaded files · 1 GB of up to 2 GB written · about 1 min left/)
    ).toBeInTheDocument()
    expect(within(row).queryByRole('checkbox')).toBeNull()
    const rows = screen.getAllByRole('row')
    expect(rows.indexOf(row)).toBeLessThan(rows.indexOf(screen.getByRole('row', { name: /a\.zip/ })))

    fireEvent.click(within(row).getByRole('button', { name: 'Cancel backup' }))
    expect(onCancelJob).toHaveBeenCalledWith(expect.objectContaining({ status: 'running' }))
  })

  it('keeps a failed backup as a row until it is dismissed, and marks a new file', () => {
    const onDismissJob = vi.fn()
    render(
      <BackupFilesGrid
        files={[file('new.zip')]}
        newFileNames={new Set(['new.zip'])}
        jobs={[job({ status: 'failed', error: 'The disk is full.', completedAt: '2026-12-14T10:02:00.000Z' })]}
        onDismissJob={onDismissJob}
        onDelete={vi.fn()}
        onDeleteMany={vi.fn()}
        onDownloadDefinitions={vi.fn()}
        onRestore={vi.fn()}
      />
    )

    const row = screen.getByRole('row', { name: /Backup failed/ })
    expect(within(row).getByText('The disk is full. No partial file was kept.')).toBeInTheDocument()
    fireEvent.click(within(row).getByRole('button', { name: 'Dismiss failed backup' }))
    expect(onDismissJob).toHaveBeenCalledTimes(1)
    expect(within(screen.getByRole('row', { name: /new\.zip/ })).getByText('New')).toBeInTheDocument()
  })

  it('says which release a backup of a newer format needs, and offers no restore for it', async () => {
    render(
      <BackupFilesGrid
        files={[
          { ...file('newer.zip'), newerVersion: 'v9.0.0' },
          { ...file('unnamed.zip'), newerVersion: '' },
          file('damaged.zip')
        ]}
        onDelete={vi.fn()}
        onDeleteMany={vi.fn()}
        onDownloadDefinitions={vi.fn()}
        onRestore={vi.fn()}
      />
    )

    const newer = screen.getByRole('row', { name: /newer\.zip/ })
    expect(within(newer).getByText('Needs Rebroid v9.0.0 or later')).toBeInTheDocument()
    expect(
      within(screen.getByRole('row', { name: /unnamed/ })).getByText('Made by a newer Rebroid')
    ).toBeInTheDocument()
    expect(
      within(screen.getByRole('row', { name: /damaged/ })).getByText('Not a readable Rebroid backup')
    ).toBeInTheDocument()

    fireEvent.contextMenu(newer)
    expect(await screen.findByRole('menuitem', { name: 'Download' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Restore' })).toBeNull()
  })

  it('offers the definitions of a backup that has some, and counts the hosts that gave none', async () => {
    const onDownloadDefinitions = vi.fn()
    render(
      <BackupFilesGrid
        files={[
          { ...file('hosts.zip'), manifest: { ...manifest, definitionCount: 3, definitionGapCount: 1 } },
          { ...file('none.zip'), manifest }
        ]}
        onDelete={vi.fn()}
        onDeleteMany={vi.fn()}
        onDownloadDefinitions={onDownloadDefinitions}
        onRestore={vi.fn()}
      />
    )

    fireEvent.contextMenu(screen.getByRole('row', { name: /none\.zip/ }))
    expect(await screen.findByRole('menuitem', { name: 'Restore' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Download definitions' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

    const row = screen.getByRole('row', { name: /hosts\.zip/ })
    expect(within(row).getByText('1 host')).toBeInTheDocument()
    fireEvent.contextMenu(row)
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Download definitions' }))
    expect(onDownloadDefinitions).toHaveBeenCalledWith(expect.objectContaining({ fileName: 'hosts.zip' }))
  })

  it('deletes the selected backups together after confirmation', async () => {
    const onDeleteMany = vi.fn((files: BackupFile[]) => Promise.resolve(new Set(files.map(item => item.fileName))))
    render(
      <BackupFilesGrid
        files={[file('a.zip'), file('b.zip'), file('c.zip')]}
        onDelete={vi.fn()}
        onDeleteMany={onDeleteMany}
        onDownloadDefinitions={vi.fn()}
        onRestore={vi.fn()}
      />
    )

    for (const name of [/a\.zip/, /c\.zip/]) {
      fireEvent.click(within(screen.getByRole('row', { name })).getByRole('checkbox'))
    }
    fireEvent.click(screen.getByRole('button', { name: 'Delete selected' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Delete 2 backups?')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete backups' }))

    await waitFor(() => expect(onDeleteMany).toHaveBeenCalledTimes(1))
    expect(onDeleteMany.mock.calls[0][0].map(item => item.fileName)).toEqual(['a.zip', 'c.zip'])
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete selected' })).not.toBeInTheDocument())
  })
})
