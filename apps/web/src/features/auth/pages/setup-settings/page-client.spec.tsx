import { useEffect, type ReactNode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toaster'
import { SetupDraftProvider, useSetupDraft } from '@/features/auth/first-setup/setup-draft'
import { finishSetupAction } from '@/server/setup/finish-setup-action'
import { actionOk } from '@/shared/actions/action-result'
import { SetupSettingsPageClient } from './page-client'
import type { UsageSetupOptionId } from '@/shared/contracts/feature-flags'
import type { SetupSettingsFacts } from '@/shared/contracts/first-setup'

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('@/lib/http/account-session', () => ({ signOut: vi.fn() }))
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
