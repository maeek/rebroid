import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { DownloadDefinitionsDialog } from './download-definitions-dialog'
import type { BackupFile } from '@/shared/contracts/backups'

const file: BackupFile = {
  fileName: 'a.zip',
  sizeBytes: 1024,
  modifiedAt: '2026-12-13T10:00:00.000Z',
  manifest: null,
  newerVersion: null
}

const open = (onDownload: (file: BackupFile, passphrase: string) => Promise<void>) => {
  const onOpenChange = vi.fn()
  render(
    <DownloadDefinitionsDialog
      file={file}
      onOpenChange={onOpenChange}
      onDownload={onDownload}
    />
  )
  fireEvent.change(screen.getByLabelText(/^Passphrase/), { target: { value: 'twelve chars' } })
  fireEvent.click(screen.getByRole('button', { name: 'Download' }))
  return onOpenChange
}

it('downloads with the passphrase and closes', async () => {
  const onDownload = vi.fn().mockResolvedValue(undefined)
  const onOpenChange = open(onDownload)

  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  expect(onDownload).toHaveBeenCalledWith(file, 'twelve chars')
})
