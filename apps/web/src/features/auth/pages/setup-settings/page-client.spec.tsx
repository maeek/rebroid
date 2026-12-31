import { useEffect, type ReactNode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toaster'
import { SetupDraftProvider, useSetupDraft } from '@/features/auth/first-setup/setup-draft'
import { finishSetupAction } from '@/server/setup/finish-setup-action'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { SetupSettingsPageClient } from './page-client'
import type { UsageSetupOptionId } from '@/shared/contracts/feature-flags'
import type { SetupSettingsFacts } from '@/shared/contracts/first-setup'

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('next-auth/react', () => ({ signOut: vi.fn() }))
vi.mock('@/server/setup/finish-setup-action', () => ({ finishSetupAction: vi.fn() }))

const facts: SetupSettingsFacts = {
  setup: { status: 'pending', revision: 3, completedAt: null, completedBy: null, options: [] },
  android: {
    graphics: [
      { path: '/dev/dri/renderD128', vendor: 'intel', usable: true },
      { path: '/dev/dri/renderD129', vendor: 'nvidia', usable: false }
    ],
    renderDevice: null,
    inactivityTimeoutSeconds: 900,
    image: 'redroid/redroid:16.0.0-latest',
    phonesSupported: true
  },
  checks: { releases: true, images: true },
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
}

const Chosen = ({ selected, children }: { selected: UsageSetupOptionId[]; children: ReactNode }) => {
  const { draft, update } = useSetupDraft()
  useEffect(() => {
    if (!draft.selection) update({ selection: { selected, clearedBy: {} } })
  })
  return draft.selection ? children : null
}

const open = (...selected: UsageSetupOptionId[]) =>
  render(
    <SetupDraftProvider>
      <Chosen selected={selected}>
        <SetupSettingsPageClient facts={facts} />
      </Chosen>
      <Toaster />
    </SetupDraftProvider>
  )

const finish = () => fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }))

beforeEach(() => vi.clearAllMocks())

it('saves the choice and its settings together', async () => {
  vi.mocked(finishSetupAction).mockResolvedValue(actionOk({ failed: [] }))
  open('android', 'docker', 'container-workspaces')

  expect(screen.getByRole('radio', { name: 'NVIDIA GPU' })).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(screen.getByRole('radio', { name: 'Intel GPU' }))
  fireEvent.click(screen.getByRole('switch', { name: 'Download Android 16 now' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Chromium' }))
  fireEvent.click(screen.getByRole('switch', { name: 'Newer container images' }))
  finish()

  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/machines'))
  expect(finishSetupAction).toHaveBeenCalledExactlyOnceWith({
    revision: 3,
    selection: ['android', 'docker', 'container-workspaces'],
    android: {
      renderDevice: '/dev/dri/renderD128',
      inactivityTimeoutSeconds: 900,
      downloadImage: false,
      connectPhones: false
    },
    containers: { images: ['firefox', 'desktop', 'browser'] },
    checks: { releases: true, images: false }
  })
})

it('asks only about what was chosen', () => {
  open('virtual-machines')
  expect(screen.queryByRole('region', { name: 'Android' })).toBeNull()
  expect(screen.queryByRole('region', { name: 'Containers' })).toBeNull()
  expect(screen.getByRole('switch', { name: 'New Rebroid releases' })).toBeChecked()
  expect(screen.queryByRole('switch', { name: 'Newer container images' })).toBeNull()
})

it('goes back to the features when the choice is gone', () => {
  render(
    <SetupDraftProvider>
      <SetupSettingsPageClient facts={facts} />
    </SetupDraftProvider>
  )
  expect(router.replace).toHaveBeenCalledWith('/setup/usage')
  expect(screen.getByRole('button', { name: 'Finish setup' })).toBeDisabled()
})

it('stays with what was chosen when saving fails', async () => {
  vi.mocked(finishSetupAction).mockResolvedValue(actionError({ code: 'internal', message: 'down' }))
  open('android', 'docker')
  finish()
  expect(await screen.findByTestId('toast-danger')).toHaveTextContent('Could not finish the setup')
  expect(router.replace).not.toHaveBeenCalled()
})

it('opens the console and says what did not start', async () => {
  vi.mocked(finishSetupAction).mockResolvedValue(actionOk({ failed: ['download'] }))
  open('android', 'docker')
  finish()
  expect(await screen.findByText(/The Android image could not be downloaded/)).toBeVisible()
  expect(router.replace).toHaveBeenCalledWith('/machines')
})
