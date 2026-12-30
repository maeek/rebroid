import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { fullPermissions } from '@/shared/permissions/permissions'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { appResourcePreviewFeatures } from '../detail/app-resource-preview-data'
import { CreateAppPage } from './create-app-page'
import type { PlatformImage } from '@/shared/contracts/platform'
import type { PageRead } from '@/shared/model/streamed'
import type { DefaultImagePlayServices } from '@rebroid/core/contracts/android-devices'

vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/machines/new/android',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() })
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(() => new Promise(() => undefined)), sendBff: vi.fn() }))
vi.mock('nextjs-toploader', () => ({ useTopLoader: () => ({ start: vi.fn(), setProgress: vi.fn(), done: vi.fn() }) }))
vi.mock('@/server/orchestrator/applications/actions/configuration/create-update-actions', () => ({
  submitCreateApplicationAction: vi.fn()
}))
vi.mock('@/shared/model/settings/use-orchestrator-ui-settings', () => ({
  useOrchestratorUiSettings: (settings: unknown) => settings
}))
vi.mock('@/shared/model/settings/use-resource-limit-bounds', () => ({ useResourceLimitBounds: () => null }))

const show = () => {
  const images = Promise.withResolvers<PageRead<PlatformImage[]>>()
  const playServices = Promise.withResolvers<DefaultImagePlayServices | null>()
  render(
    <FeatureFlagsProvider manifest={appResourcePreviewFeatures}>
      <CreateAppPage
        images={{ pending: images.promise }}
        defaultImagePlayServices={{ pending: playServices.promise }}
        initialSettings={defaultOrchestratorUiSettings}
        permissions={fullPermissions}
        canBuildImages
      />
    </FeatureFlagsProvider>,
    { wrapper: QueryClientWrapper }
  )
  return { images, playServices }
}
const name = () => screen.getByRole('textbox', { name: /Name/ })
const create = () => screen.getByRole('button', { name: 'Create device' })

it('takes a name while the images are read, and creates only once they are known', async () => {
  const { images, playServices } = show()
  fireEvent.change(name(), { target: { value: 'Tablet' } })
  expect(create()).toBeDisabled()
  expect(screen.getByRole('button', { name: /Import/ })).toBeDisabled()

  await act(async () => {
    images.resolve({ ok: true, data: [] })
    playServices.resolve(null)
  })
  expect(name()).toHaveValue('Tablet')
  expect(create()).toBeEnabled()
})

it('says so when the images cannot be read, and still creates a device from the default one', async () => {
  const { images, playServices } = show()
  await act(async () => {
    images.resolve({ ok: false, failure: { kind: 'unavailable' } })
    playServices.resolve(null)
  })
  expect(screen.getByText('The images could not be read. You can still use the one selected here.')).toBeVisible()
  fireEvent.change(name(), { target: { value: 'Tablet' } })
  expect(create()).toBeEnabled()
})
