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

describe('CreateBackupDialog', () => {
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
})
