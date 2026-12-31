import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import {
  editPlatformContainerAction,
  readPlatformContainerSettingsAction
} from '@/server/orchestrator/platform/container-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { endContainerJob } from '../../hooks/container-jobs'
import { ContainerEditPage } from './container-edit-page'
import { settingValues } from './container-settings.fixture'
import type { PlatformContainerUpdate } from '@/shared/contracts/platform'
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

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const review = () => fireEvent.click(screen.getByRole('button', { name: 'Review' }))
const apply = () => fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }))

const answer = (phase: PlatformContainerUpdate['phase'], message: string | null = null) =>
  ({ id: 'job', containerId: 'new-id', name: 'web', image: 'nginx', phase, message }) satisfies PlatformContainerUpdate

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

const applyPort = async () => {
  open()
  type('Port on the host, row 1', '9090')
  review()
  apply()
  await screen.findByText('It goes on when you leave this page.')
}

it('offers nothing to review while nothing has changed', () => {
  open()
  expect(screen.queryByRole('button', { name: 'Review' })).not.toBeInTheDocument()
})

it('lists only what changed, and sends only that', async () => {
  open()
  type('Port on the host, row 1', '9090')
  review()
  expect(screen.getByRole('dialog')).toHaveTextContent('Port 80/tcp')
  expect(screen.getByRole('dialog')).toHaveTextContent('9090')
  expect(screen.getByRole('dialog')).not.toHaveTextContent('/data')
  apply()
  await waitFor(() =>
    expect(edit).toHaveBeenCalledWith({
      ...container,
      changes: { ports: [{ containerPort: 80, protocol: 'tcp', hostIp: null, hostPort: 9090 }] },
      acceptNewImage: false
    })
  )
})

it('covers secrets in the review', () => {
  open()
  fireEvent.change(screen.getByDisplayValue('old-secret'), { target: { value: 'new-secret' } })
  review()
  expect(screen.getByRole('dialog')).toHaveTextContent('DB_PASSWORD')
  expect(screen.getByRole('dialog')).not.toHaveTextContent(/old-secret|new-secret/)
})

it('says what is missing only when somebody wants to go on', () => {
  open()
  fireEvent.click(screen.getByRole('button', { name: 'Add port' }))
  type('Port on the host, row 2', '443')
  expect(screen.getByLabelText('Port in the container, row 2')).not.toBeInvalid()
  review()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Port in the container, row 2')).toBeInvalid()
})

it('says which limits the host allows', () => {
  open()
  fireEvent.click(screen.getByRole('switch', { name: 'Limit CPUs' }))
  type('CPUs', '9')
  expect(screen.getByText('Enter a number from 0.01 to 8.')).toBeInTheDocument()
})

it('asks before the container gets another image', async () => {
  open({ image: { ...settingValues().image, hasMoved: true } })
  type('Port on the host, row 1', '9090')
  review()
  expect(screen.getByRole('button', { name: 'Apply changes' })).toBeDisabled()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Use the other image' }))
  apply()
  await waitFor(() =>
    expect(edit).toHaveBeenCalledWith(expect.objectContaining({ ...container, acceptNewImage: true }))
  )
})

it('asks about the image when it moved while the form was open', async () => {
  edit.mockResolvedValue(actionError({ message: 'The name means another image now.' }))
  vi.mocked(readPlatformContainerSettingsAction).mockResolvedValue(
    actionOk(settingsOf(settingValues({ image: { ...settingValues().image, hasMoved: true } })))
  )
  open()
  type('Port on the host, row 1', '9090')
  review()
  apply()
  expect(await screen.findByRole('checkbox', { name: 'Use the other image' })).not.toBeChecked()
  expect(screen.getByRole('button', { name: 'Apply changes' })).toBeDisabled()
})

it('says that Compose may undo the changes', () => {
  open({ composeProject: 'shop' })
  type('Port on the host, row 1', '9090')
  review()
  expect(screen.getByRole('dialog')).toHaveTextContent('It belongs to the Compose project shop.')
})

it('leads to the new container when it runs', async () => {
  vi.mocked(getBff).mockResolvedValue(answer('updated'))
  await applyPort()
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/docker/containers/local/new-id'), { timeout: 3_000 })
  expect(toast).toHaveBeenCalledTimes(1)
})

it.each([
  ['restored', 'The changes did not work, so the old container is back'],
  ['failed', 'The changes were not applied']
] as const)('keeps the changes when it ends as %s, and says why', async (phase, title) => {
  vi.mocked(getBff).mockResolvedValue(answer(phase, 'It stopped at once.'))
  await applyPort()
  expect(await screen.findByText(title, undefined, { timeout: 3_000 })).toBeInTheDocument()
  expect(screen.getByText('It stopped at once.')).toBeInTheDocument()
  expect(screen.getByLabelText('Port on the host, row 1')).toHaveValue('9090')
  expect(replace).not.toHaveBeenCalled()
  expect(toast).not.toHaveBeenCalled()
})

it('shows the reason instead of a form for a container that cannot be edited', () => {
  open({}, { editRefusal: 'It is part of Rebroid.' })
  expect(screen.getByText('It is part of Rebroid.')).toBeInTheDocument()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
})

it('shows the reason instead of ports that cannot be changed', () => {
  open({ portsRefusal: 'It uses the network of the host.' })
  expect(screen.getByText('It uses the network of the host.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add port' })).not.toBeInTheDocument()
})
