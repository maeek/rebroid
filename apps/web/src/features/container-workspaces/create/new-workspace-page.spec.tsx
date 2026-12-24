import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createContainerWorkspaceAction } from '@/server/orchestrator/container-workspaces/actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { previewCatalog, previewWorkspace } from '../preview-data'
import { NewWorkspacePage } from './new-workspace-page'

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/machines/new/container',
  useRouter: () => router
}))
vi.mock('@/server/orchestrator/container-workspaces/actions', () => ({ createContainerWorkspaceAction: vi.fn() }))

const show = (catalog: Partial<typeof previewCatalog> = {}) =>
  render(
    <TooltipProvider>
      <NewWorkspacePage catalog={{ ...previewCatalog, ...catalog }} />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )
const nameField = () => screen.getByRole('textbox', { name: /^Name/ })
const createButton = () => screen.getByRole('button', { name: /Create container$/ })

beforeEach(() => vi.clearAllMocks())

it('creates and starts the first image in its own size with only a name', async () => {
  vi.mocked(createContainerWorkspaceAction).mockResolvedValue(actionOk(previewWorkspace))
  show()
  expect(createButton()).toBeDisabled()

  fireEvent.change(nameField(), { target: { value: '  Research browser ' } })
  fireEvent.click(createButton())

  await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/machines/containers/${previewWorkspace.id}`))
  expect(createContainerWorkspaceAction).toHaveBeenCalledWith({
    name: 'Research browser',
    imageId: 'browser',
    memoryMb: 2048,
    cpus: 1,
    start: true
  })
})

it('takes the size of another image, and the size that was typed', async () => {
  vi.mocked(createContainerWorkspaceAction).mockResolvedValue(actionOk(previewWorkspace))
  show()
  fireEvent.change(nameField(), { target: { value: 'Office' } })
  fireEvent.click(screen.getByRole('radio', { name: 'Desktop' }))
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Memory' }), { target: { value: '1.5' } })
  fireEvent.click(screen.getAllByRole('switch', { name: 'Start after creating' })[0])
  fireEvent.click(createButton())

  await waitFor(() =>
    expect(createContainerWorkspaceAction).toHaveBeenCalledWith({
      name: 'Office',
      imageId: 'desktop',
      memoryMb: 1536,
      cpus: 2,
      start: false
    })
  )
})

it('refuses a size outside what the account may use', () => {
  show()
  fireEvent.change(nameField(), { target: { value: 'Office' } })
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Memory' }), { target: { value: '64' } })
  expect(screen.getByText('Enter a number from 0.5 to 8.')).toBeInTheDocument()
  expect(createButton()).toBeDisabled()
})

it('says why nothing was created and stays on the form', async () => {
  vi.mocked(createContainerWorkspaceAction).mockResolvedValue(
    actionError({
      code: 'conflict',
      message: 'Refused.',
      messageKey: 'errors.orchestrator.workspace_count_reached'
    })
  )
  show()
  fireEvent.change(nameField(), { target: { value: 'Office' } })
  fireEvent.click(createButton())
  expect(await screen.findByText(/You have reached the limit of containers for your account\./)).toBeInTheDocument()
  expect(router.push).not.toHaveBeenCalled()
  expect(nameField()).toHaveValue('Office')
})

it('creates without starting while the firewall is missing', async () => {
  vi.mocked(createContainerWorkspaceAction).mockResolvedValue(actionOk(previewWorkspace))
  show({ firewallMissing: true })
  fireEvent.change(nameField(), { target: { value: 'Office' } })
  expect(screen.getAllByRole('switch', { name: 'Start after creating' })[0]).not.toBeChecked()
  fireEvent.click(createButton())
  await waitFor(() =>
    expect(createContainerWorkspaceAction).toHaveBeenCalledWith(expect.objectContaining({ start: false }))
  )
})

it('names what the deployment lacks', () => {
  show({ firewallMissing: true, relayInstalled: false })
  expect(screen.getByText('Containers cannot start now')).toBeInTheDocument()
  expect(screen.getByText('Container screens cannot be shown')).toBeInTheDocument()
})

it('has no form without images', () => {
  show({ images: [] })
  expect(screen.getByText('No images are offered.')).toBeInTheDocument()
  expect(screen.queryByRole('textbox')).toBeNull()
})
