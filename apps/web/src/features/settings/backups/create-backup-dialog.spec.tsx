import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { CreateBackupDialog, type LoadBackupEstimate } from './create-backup-dialog'
import type { BackupEstimate } from '@/shared/contracts/backups'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const estimate: BackupEstimate = {
  estimatedBytes: 2 * 1024 * 1024,
  freeBytes: 10 * 1024 * 1024 * 1024,
  fits: true,
  devices: [
    { id: 'pixel', name: 'Pixel', status: 'stopped', included: false, sizeBytes: 1024, measuredAt: null },
    { id: 'tablet', name: 'Tablet', status: 'running', included: false, sizeBytes: null, measuredAt: null }
  ]
}

const renderDialog = (
  load: LoadBackupEstimate = vi.fn().mockResolvedValue(estimate),
  hostKinds: VirtualMachineHost['kind'][] = []
) => {
  const onCreate = vi.fn().mockResolvedValue(undefined)
  const onOpenChange = vi.fn()
  render(
    <CreateBackupDialog
      open
      onOpenChange={onOpenChange}
      loadEstimate={load}
      onCreate={onCreate}
      hostKinds={hostKinds}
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
    expect(screen.getByLabelText('Passphrase', { selector: 'input' })).toHaveAccessibleDescription(
      /other backup data is unencrypted/
    )
  })

  it('creates a backup without a passphrase and warns that the keys are unprotected', async () => {
    const { onCreate } = renderDialog()
    await screen.findByText(/Estimated size/)
    expect(screen.getByText(/anyone who has the backup can access its keys and all included data/)).toBeInTheDocument()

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

  const sshLine = 'The keyring in a backup also opens the SSH keys of virtual machine hosts.'

  it('says what the backup holds for agents only while a host has one', () => {
    const line =
      'The backup includes the host agent certificate authority and the keyring needed to decrypt it. Agents enrolled before the backup can reconnect if their configured address points to the restored instance.'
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

    renderDialog(undefined, ['local', 'agent'])
    expect(screen.getByText(line)).toBeInTheDocument()
    expect(screen.queryByText(sshLine)).toBeNull()
    // The passphrase stays optional.
    expect(screen.getByText('No passphrase: keep the backup file private')).toBeInTheDocument()
  })

  it('says the keyring also opens SSH keys only while an SSH host exists', () => {
    renderDialog(undefined, ['local', 'ssh'])
    expect(screen.getByText(sshLine)).toBeInTheDocument()
    expect(screen.queryByText(/host agent certificate authority/)).toBeNull()
  })

  it('says it in Polish', () => {
    renderWithLocale(
      <CreateBackupDialog
        open
        onOpenChange={vi.fn()}
        loadEstimate={vi.fn().mockResolvedValue(estimate)}
        onCreate={vi.fn()}
        hostKinds={['agent', 'ssh']}
      />,
      'pl'
    )
    expect(
      screen.getByText(
        'Kopia zawiera urząd certyfikacji agentów hostów i pęk kluczy potrzebny do jego odszyfrowania. Agenci zarejestrowani przed utworzeniem kopii mogą połączyć się ponownie, jeśli ich skonfigurowany adres wskazuje na przywróconą instancję.'
      )
    ).toBeInTheDocument()
    expect(
      screen.getByText('Pęk kluczy w kopii zapasowej otwiera także klucze SSH hostów maszyn wirtualnych.')
    ).toBeInTheDocument()
  })
})
