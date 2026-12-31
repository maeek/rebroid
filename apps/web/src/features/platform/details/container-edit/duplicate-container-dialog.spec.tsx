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
