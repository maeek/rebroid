import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { editPlatformContainerAction } from '@/server/orchestrator/platform/container-actions'
import { actionOk } from '@/shared/actions/action-result'
import { endContainerJob } from '../../hooks/container-jobs'
import { ContainerEditPage } from './container-edit-page'
import { settingValues } from './container-settings.fixture'
import type { ContainerSettings, ContainerSettingValues } from '@rebroid/core/contracts/docker'

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }))
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: vi.fn(), replace, push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/docker/containers/local/web-id/edit'
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn(), toastFailure: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/platform/container-actions', () => ({
  editPlatformContainerAction: vi.fn(),
  readPlatformContainerSettingsAction: vi.fn(),
  startPlatformContainerUpdatesAction: vi.fn()
}))

const container = { hostId: 'local', id: 'web-id' }
const edit = vi.mocked(editPlatformContainerAction)

const settingsOf = (values: ContainerSettingValues, own: Partial<ContainerSettings> = {}): ContainerSettings => ({
  editRefusal: null,
  copyRefusal: null,
  values,
  ...own
})

const open = (own: Partial<ContainerSettingValues> = {}, settings: Partial<ContainerSettings> = {}) =>
  render(
    <ContainerEditPage
      container={container}
      name='web'
      settings={settingsOf(settingValues(own), settings)}
    />
  )

const review = () => fireEvent.click(screen.getByRole('button', { name: 'Review' }))

beforeEach(() => {
  vi.resetAllMocks()
  Element.prototype.scrollIntoView = vi.fn()
  edit.mockResolvedValue(actionOk({ id: 'job' }))
  // The jobs outlive a page, so they also outlive a spec.
  return () =>
    act(() => {
      endContainerJob(
        { jobId: 'job', kind: 'edit', target: { ...container, name: 'web' }, phase: 'queued', startedAt: 0 },
        null
      )
    })
})

it('covers secrets in the review', () => {
  open()
  fireEvent.change(screen.getByDisplayValue('old-secret'), { target: { value: 'new-secret' } })
  review()
  expect(screen.getByRole('dialog')).toHaveTextContent('DB_PASSWORD')
  expect(screen.getByRole('dialog')).not.toHaveTextContent(/old-secret|new-secret/)
})
