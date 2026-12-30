import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ActionResultError } from '@/shared/actions/action-result'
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

it('stays open and says at the field that the passphrase is wrong', async () => {
  const onOpenChange = open(
    vi.fn().mockRejectedValue(
      new ActionResultError({
        code: 'conflict',
        message: 'Wrong passphrase.',
        messageKey: 'errors.orchestrator.backup_passphrase_wrong',
        requestId: 'local'
      })
    )
  )

  expect(await screen.findByText('The passphrase does not open this backup.')).toBeInTheDocument()
  expect(screen.getByLabelText(/^Passphrase/)).toBeInvalid()
  expect(onOpenChange).not.toHaveBeenCalled()
})

it('shows another failure above the buttons', async () => {
  open(vi.fn().mockRejectedValue(new Error('The backup is gone.')))

  expect(await screen.findByText(/The backup is gone\./)).toBeInTheDocument()
  expect(screen.getByLabelText(/^Passphrase/)).not.toBeInvalid()
})
