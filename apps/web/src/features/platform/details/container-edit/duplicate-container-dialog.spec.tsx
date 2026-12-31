import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import {
  copyPlatformContainerAction,
  readPlatformContainerSettingsAction
} from '@/server/orchestrator/platform/container-actions'
import { actionOk } from '@/shared/actions/action-result'
import { settingValues } from './container-settings.fixture'
import { DuplicateContainerDialog } from './duplicate-container-dialog'
import type { ContainerSettings, ContainerSettingValues } from '@rebroid/core/contracts/docker'

vi.mock('@/server/orchestrator/platform/container-actions', () => ({
  copyPlatformContainerAction: vi.fn(),
  readPlatformContainerSettingsAction: vi.fn()
}))

const container = { hostId: 'local', id: 'web-id' }
const onCreated = vi.fn()

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(copyPlatformContainerAction).mockResolvedValue(actionOk({ id: 'copy-id', leftOut: [] }))
})

const open = (own: Partial<ContainerSettingValues> = {}, settings: Partial<ContainerSettings> = {}) => {
  vi.mocked(readPlatformContainerSettingsAction).mockResolvedValue(
    actionOk({ editRefusal: null, copyRefusal: null, values: settingValues(own), ...settings })
  )
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DuplicateContainerDialog
        target={{ ...container, name: 'web' }}
        onClose={vi.fn()}
        onCreated={onCreated}
      />
    </QueryClientProvider>
  )
}

const submit = async () => {
  const button = screen.getByRole('button', { name: 'Duplicate' })
  await waitFor(() => expect(button).toBeEnabled())
  fireEvent.click(button)
}

it('makes a copy on free ports, and leads to it', async () => {
  open()
  await submit()
  await waitFor(() =>
    expect(copyPlatformContainerAction).toHaveBeenCalledWith({
      ...container,
      name: 'web-copy',
      start: true,
      changes: { ports: [{ containerPort: 80, protocol: 'tcp', hostIp: null, hostPort: null }] },
      acceptNewImage: false
    })
  )
  expect(await screen.findByRole('link', { name: 'Open the copy' })).toHaveAttribute(
    'href',
    '/admin/docker/containers/local/copy-id'
  )
  expect(onCreated).toHaveBeenCalledTimes(1)
})

it('sends the chosen name, port and that it stays stopped', async () => {
  open()
  fireEvent.change(await screen.findByPlaceholderText('A free one'), { target: { value: '9090' } })
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'web-two' } })
  fireEvent.click(screen.getByRole('switch', { name: 'Start it now' }))
  await submit()
  await waitFor(() =>
    expect(copyPlatformContainerAction).toHaveBeenCalledWith({
      ...container,
      name: 'web-two',
      start: false,
      changes: { ports: [{ containerPort: 80, protocol: 'tcp', hostIp: null, hostPort: 9090 }] },
      acceptNewImage: false
    })
  )
})

it('names the volumes and folders that both would write to', async () => {
  open()
  expect(await screen.findByText('Both containers use the same data')).toBeInTheDocument()
  expect(screen.getByText('web-data')).toBeInTheDocument()
  expect(screen.queryByText('/srv/site')).not.toBeInTheDocument()
})

it('warns of nothing when the two share no data', async () => {
  open({ mounts: [] })
  await screen.findByPlaceholderText('A free one')
  expect(screen.queryByText('Both containers use the same data')).not.toBeInTheDocument()
})

it('says what the copy did not get', async () => {
  vi.mocked(copyPlatformContainerAction).mockResolvedValue(
    actionOk({
      id: 'copy-id',
      leftOut: [
        { kind: 'compose-project', value: 'shop', network: null },
        { kind: 'address', value: '172.20.0.9', network: 'front' }
      ]
    })
  )
  open()
  await submit()
  expect(await screen.findByText('Compose project shop')).toBeInTheDocument()
  expect(screen.getByText('Fixed address 172.20.0.9 in front')).toBeInTheDocument()
})

it('asks before the copy gets another image', async () => {
  open({ image: { ...settingValues().image, hasMoved: true } })
  const accept = await screen.findByRole('checkbox', { name: 'Use the other image' })
  expect(screen.getByRole('button', { name: 'Duplicate' })).toBeDisabled()
  fireEvent.click(accept)
  await submit()
  await waitFor(() =>
    expect(copyPlatformContainerAction).toHaveBeenCalledWith(
      expect.objectContaining({ ...container, acceptNewImage: true })
    )
  )
})

it('shows the reason instead of a form for a container that cannot be copied', async () => {
  open({}, { copyRefusal: 'It is part of Rebroid.' })
  expect(await screen.findByText('It is part of Rebroid.')).toBeInTheDocument()
  expect(screen.queryByLabelText('Name')).not.toBeInTheDocument()
})
