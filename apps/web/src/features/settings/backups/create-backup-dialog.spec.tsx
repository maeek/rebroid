import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { CreateBackupDialog, type LoadBackupEstimate } from './create-backup-dialog'
import type { BackupEstimate } from '@/shared/contracts/backups'

const estimate: BackupEstimate = {
  estimatedBytes: 2 * 1024 * 1024,
  freeBytes: 10 * 1024 * 1024 * 1024,
  fits: true,
  devices: [
    { id: 'pixel', name: 'Pixel', status: 'stopped', included: false, sizeBytes: 1024, measuredAt: null },
    { id: 'tablet', name: 'Tablet', status: 'running', included: false, sizeBytes: null, measuredAt: null }
  ]
}

const renderDialog = (load: LoadBackupEstimate = vi.fn().mockResolvedValue(estimate), remoteHostExists = false) => {
  const onCreate = vi.fn().mockResolvedValue(undefined)
  const onOpenChange = vi.fn()
  render(
    <CreateBackupDialog
      open
      onOpenChange={onOpenChange}
      loadEstimate={load}
      onCreate={onCreate}
      remoteHostExists={remoteHostExists}
    />
  )
  return { onCreate, onOpenChange, load }
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(new RegExp(`^${label}`), { selector: 'input' }), { target: { value } })

describe('CreateBackupDialog', () => {
  it('keeps the backup from starting until the passphrase is long enough and confirmed', async () => {
    const { onCreate } = renderDialog()
    await screen.findByText(/Estimated size 2\.00 MB · 10\.00 GB free/)

    type('Passphrase', 'too short')
    fireEvent.click(screen.getByRole('button', { name: 'Create backup' }))
    expect(await screen.findByText('Use at least 12 characters.')).toBeInTheDocument()

    type('Passphrase', 'correct horse battery')
    type('Confirm passphrase', 'correct horse')
    fireEvent.click(screen.getByRole('button', { name: 'Create backup' }))
    expect(await screen.findByText('The passphrases do not match.')).toBeInTheDocument()
    expect(onCreate).not.toHaveBeenCalled()

    type('Confirm passphrase', 'correct horse battery')
    fireEvent.click(screen.getByRole('button', { name: 'Create backup' }))
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith({
        passphrase: 'correct horse battery',
        options: {
          includeDeviceData: false,
          skipUserFiles: true,
          profiles: 'all',
          deviceIds: null,
          runningDevices: 'skip',
          includeApks: true,
          includeExternalAdbKey: false
        }
      })
    )
  })

  it('always warns that the file holds sensitive data', () => {
    renderDialog()
    expect(screen.getByText('No passphrase: keep the backup file private')).toBeInTheDocument()
    type('Passphrase', 'correct horse battery')
    expect(screen.getByText('Keep the backup file private')).toBeInTheDocument()
  })

  it('creates a backup without a passphrase and warns that the keys are unprotected', async () => {
    const { onCreate } = renderDialog()
    await screen.findByText(/Estimated size/)
    expect(screen.getByText(/Anyone with the file gets the keys too/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Create backup' }))

    await waitFor(() => expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ passphrase: '' })))
  })

  it('refuses a backup that will not fit in the backups directory', async () => {
    renderDialog(vi.fn().mockResolvedValue({ ...estimate, fits: false }))
    expect(await screen.findByText('Not enough space')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create backup' })).toBeDisabled()
  })

  it('sends only the chosen devices and re-estimates for them', async () => {
    const { onCreate, load } = renderDialog()
    fireEvent.click(screen.getByRole('switch', { name: /^Device data/ }))
    fireEvent.click(screen.getByRole('radio', { name: 'Chosen devices' }))
    type('Passphrase', 'correct horse battery')
    type('Confirm passphrase', 'correct horse battery')

    fireEvent.click(screen.getByRole('button', { name: 'Create backup' }))
    expect(await screen.findByText('Choose at least one device.')).toBeInTheDocument()

    const list = await screen.findByRole('list', { name: 'Devices to include' })
    fireEvent.click(await within(list).findByRole('checkbox', { name: 'Pixel' }))
    await waitFor(() =>
      expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ deviceIds: ['pixel'] }), expect.anything())
    )
    fireEvent.click(screen.getByRole('button', { name: 'Create backup' }))

    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          options: expect.objectContaining({ includeDeviceData: true, deviceIds: ['pixel'] })
        })
      )
    )
  })

  it('keeps the dialog open and shows why the backup did not start', async () => {
    const { onCreate, onOpenChange } = renderDialog()
    onCreate.mockRejectedValue(new Error('Another backup or restore is running.'))
    type('Passphrase', 'correct horse battery')
    type('Confirm passphrase', 'correct horse battery')
    fireEvent.click(screen.getByRole('button', { name: 'Create backup' }))
    expect(await screen.findByText('Another backup or restore is running.')).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  it('says the keyring also opens remote host keys only while a remote host exists', () => {
    const line = 'The keyring in a backup also opens the keys of remote virtual machine hosts.'
    const { unmount } = render(
      <CreateBackupDialog
        open
        onOpenChange={vi.fn()}
        loadEstimate={vi.fn().mockResolvedValue(estimate)}
        onCreate={vi.fn()}
      />
    )
    expect(screen.queryByText(line)).toBeNull()
    unmount()

    renderDialog(undefined, true)
    expect(screen.getByText(line)).toBeInTheDocument()
    // The passphrase stays optional.
    expect(screen.getByText('No passphrase: keep the backup file private')).toBeInTheDocument()
  })

  it('says it in Polish', () => {
    renderWithLocale(
      <CreateBackupDialog
        open
        onOpenChange={vi.fn()}
        loadEstimate={vi.fn().mockResolvedValue(estimate)}
        onCreate={vi.fn()}
        remoteHostExists
      />,
      'pl'
    )
    expect(
      screen.getByText('Pęk kluczy w kopii zapasowej otwiera także klucze zdalnych hostów maszyn wirtualnych.')
    ).toBeInTheDocument()
  })
})
