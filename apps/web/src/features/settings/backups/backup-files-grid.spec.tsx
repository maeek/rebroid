import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { BackupFilesGrid } from './backup-files-grid'
import type { BackupFile } from '@/shared/contracts/backups'

const file = (fileName: string): BackupFile =>
  ({ fileName, sizeBytes: 1024, modifiedAt: '2026-12-13T10:00:00.000Z', manifest: null }) as unknown as BackupFile

describe('BackupFilesGrid', () => {
  it('deletes the selected backups together after confirmation', async () => {
    const onDeleteMany = vi.fn((files: BackupFile[]) => Promise.resolve(new Set(files.map(item => item.fileName))))
    render(
      <BackupFilesGrid
        files={[file('a.zip'), file('b.zip'), file('c.zip')]}
        onDelete={vi.fn()}
        onDeleteMany={onDeleteMany}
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
