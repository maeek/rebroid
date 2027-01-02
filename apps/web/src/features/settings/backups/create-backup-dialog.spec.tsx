import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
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

const create = () => fireEvent.click(screen.getByRole('button', { name: 'Create backup' }))
const encrypt = () => fireEvent.click(screen.getByRole('switch', { name: 'Encrypt with a passphrase' }))

describe('CreateBackupDialog', () => {
  it('says who can read a backup without a passphrase, and that a passphrase cannot be recovered', () => {
    renderDialog()
    expect(screen.getByText(/anyone with the file can read its passwords and keys/)).toBeVisible()
    encrypt()
    expect(screen.getByText(/You need the passphrase to restore/)).toBeVisible()
  })

  it('creates a backup without asking for anything', async () => {
    const { onCreate } = renderDialog()
    create()
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith({ options: { includeUploads: true }, passphrase: '' }))
  })

  it('never creates an open backup while encryption is on', async () => {
    const { onCreate } = renderDialog()
    encrypt()
    create()
    expect(await screen.findByText('Use at least 12 characters.')).toBeVisible()
    expect(onCreate).not.toHaveBeenCalled()
    type('Passphrase', 'correct horse battery')
    type('Confirm passphrase', 'correct horse battery')
    create()
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ passphrase: 'correct horse battery' }))
    )
  })
})
