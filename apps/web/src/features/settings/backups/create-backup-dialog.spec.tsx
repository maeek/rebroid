import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { renderWithLocale } from '@/test/i18n'
import { CreateBackupDialog, type LoadBackupEstimate } from './create-backup-dialog'
import type { BackupEstimate } from '@/shared/contracts/backups'
import type { FeatureFlagKey, FeatureFlagManifest } from '@/shared/contracts/feature-flags'

const estimate: BackupEstimate = {
  estimatedBytes: 2 * 1024 * 1024,
  freeBytes: 10 * 1024 * 1024 * 1024,
  fits: true,
  configurationBytes: 512 * 1024,
  uploads: { count: 3, sizeBytes: 1536 * 1024 }
}

const featuresOn = (keys: readonly FeatureFlagKey[]) =>
  ({ revision: 1, features: keys.map(key => ({ key, effective: true })) }) as FeatureFlagManifest

const dialog = (
  load: LoadBackupEstimate = vi.fn().mockResolvedValue(estimate),
  features: readonly FeatureFlagKey[] = ['feature.android'],
  handlers = { onCreate: vi.fn().mockResolvedValue(undefined), onOpenChange: vi.fn() }
) => (
  <FeatureFlagsProvider manifest={featuresOn(features)}>
    <CreateBackupDialog
      open
      loadEstimate={load}
      {...handlers}
    />
  </FeatureFlagsProvider>
)

const renderDialog = (
  load: LoadBackupEstimate = vi.fn().mockResolvedValue(estimate),
  features?: readonly FeatureFlagKey[]
) => {
  const handlers = { onCreate: vi.fn().mockResolvedValue(undefined), onOpenChange: vi.fn() }
  render(dialog(load, features, handlers))
  return { ...handlers, load }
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
      expect(onCreate).toHaveBeenCalledWith({ passphrase: 'correct horse battery', options: { includeUploads: true } })
    )
  })

  it('warns that the file is readable until a passphrase encrypts it', () => {
    renderDialog()
    expect(screen.getByText('No passphrase: keep the backup file private')).toBeInTheDocument()
    type('Passphrase', 'correct horse battery')
    expect(screen.queryByText('No passphrase: keep the backup file private')).toBeNull()
  })

  it('creates a backup without a passphrase and warns that anyone can read it', async () => {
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

  it('says how much the uploaded files take, and leaves them out and re-estimates when asked', async () => {
    const { onCreate, load } = renderDialog()
    expect(await screen.findByText(/^3 APKs and files for image builds, 1\.50 MB\./)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('switch', { name: /^Uploaded files/ }))
    await waitFor(() => expect(load).toHaveBeenLastCalledWith({ includeUploads: false }, expect.anything()))
    fireEvent.click(screen.getByRole('button', { name: 'Create backup' }))

    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ options: { includeUploads: false } }))
    )
  })

  it('offers uploaded files only on a server that takes some or still has some', async () => {
    const without = { ...estimate, uploads: { count: 0, sizeBytes: 0 } }
    const { rerender } = render(dialog(vi.fn().mockResolvedValue(without), ['feature.docker']))
    await screen.findByText(/Estimated size/)
    expect(screen.queryByRole('switch')).toBeNull()

    rerender(dialog(vi.fn().mockResolvedValue(estimate), ['feature.docker']))
    expect(await screen.findByRole('switch', { name: /^Uploaded files/ })).toBeInTheDocument()
  })

  it('says what is in the backup, what is not and what its keys open, for the features that are on', () => {
    renderDialog(undefined, ['feature.virtual-machines', 'feature.container-workspaces'])
    expect(
      screen.getByText(
        /^Holds accounts, groups, API tokens, settings, virtual machine hosts, virtual machine templates, tags and notes of virtual machines, definitions of virtual machines, container templates, and containers\./
      )
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        /^Leaves out the disks and snapshots of virtual machines and the saved files of containers\. They take much more space/
      )
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'How to copy them' })).toHaveAttribute(
      'href',
      expect.stringContaining('/docs/operations.md#files-and-disks-of-machines')
    )
    expect(
      screen.getByText(/The backup holds the keys for .*virtual machine hosts over SSH, host agents/)
    ).toBeInTheDocument()
    expect(screen.queryByText(/Android/)).toBeNull()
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

  it('says it in Polish', () => {
    renderWithLocale(dialog(undefined, ['feature.android', 'feature.virtual-machines']), 'pl')
    expect(
      screen.getByText(/^Kopia nie zawiera danych urządzeń Android i dysków i migawek maszyn wirtualnych\./)
    ).toBeInTheDocument()
  })
})
