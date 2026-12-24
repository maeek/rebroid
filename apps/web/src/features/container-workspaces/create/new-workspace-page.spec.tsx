import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
const choose = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const nameField = () => screen.getByRole('textbox', { name: 'Name' })
const startButton = () => screen.getByRole('button', { name: /^Start$/ })

beforeEach(() => vi.clearAllMocks())

it('groups the apps and says what each is for', () => {
  show()
  const browsers = within(screen.getByRole('region', { name: 'Browsers' }))
  expect(browsers.getByRole('button', { name: 'Chromium' })).toHaveAccessibleDescription(
    'The open-source browser behind Chrome'
  )
  expect(within(screen.getByRole('region', { name: 'Desktops' })).getByText('Debian Xfce')).toBeInTheDocument()
})

it('finds an app by its purpose, and says when there is none', () => {
  show()
  const search = screen.getByRole('searchbox')
  fireEvent.change(search, { target: { value: 'linux DEBIAN' } })
  expect(screen.getByText('Debian Xfce')).toBeInTheDocument()
  expect(screen.queryByText('Chromium')).toBeNull()
  fireEvent.change(search, { target: { value: 'spreadsheet' } })
  expect(screen.getByRole('status')).toHaveTextContent('No app or desktop matches “spreadsheet”.')
})

it('starts an app in its own size and name without anything typed', async () => {
  vi.mocked(createContainerWorkspaceAction).mockResolvedValue(actionOk(previewWorkspace))
  show()
  choose(/^Chromium/)
  expect(screen.getByText('The first start downloads about 725 MB.')).toBeInTheDocument()
  fireEvent.click(startButton())

  await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/machines/containers/${previewWorkspace.id}`))
  expect(createContainerWorkspaceAction).toHaveBeenCalledWith({
    name: 'Chromium',
    imageId: 'browser',
    memoryMb: 2048,
    cpus: 1,
    start: true
  })
  // The page of the container has not replaced this one yet.
  expect(screen.getByRole('button', { name: /^Starting/ })).toBeDisabled()
})

it('takes the name, size and start that were chosen', async () => {
  vi.mocked(createContainerWorkspaceAction).mockResolvedValue(actionOk(previewWorkspace))
  show()
  choose(/^Debian Xfce/)
  fireEvent.change(nameField(), { target: { value: '  Office ' } })
  fireEvent.click(screen.getByText('Options'))
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Memory' }), { target: { value: '1.5' } })
  fireEvent.click(screen.getByRole('switch', { name: 'Start after creating' }))
  fireEvent.click(screen.getByRole('button', { name: 'Create container' }))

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
  choose(/^Chromium/)
  fireEvent.click(screen.getByText('Options'))
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Memory' }), { target: { value: '64' } })
  expect(screen.getByText('Enter a number from 0.5 to 8.')).toBeInTheDocument()
  expect(startButton()).toBeDisabled()
})

it('says why nothing was created and keeps what was typed', async () => {
  vi.mocked(createContainerWorkspaceAction).mockResolvedValue(
    actionError({
      code: 'conflict',
      message: 'Refused.',
      messageKey: 'errors.orchestrator.workspace_count_reached'
    })
  )
  show()
  choose(/^Chromium/)
  fireEvent.change(nameField(), { target: { value: 'Office' } })
  fireEvent.click(startButton())
  expect(await screen.findByText(/You have reached the limit of containers for your account\./)).toBeInTheDocument()
  expect(router.push).not.toHaveBeenCalled()
  expect(nameField()).toHaveValue('Office')
})

it('creates without starting while the firewall is missing', async () => {
  vi.mocked(createContainerWorkspaceAction).mockResolvedValue(actionOk(previewWorkspace))
  show({ firewallMissing: true })
  choose(/^Chromium/)
  fireEvent.click(screen.getByRole('button', { name: 'Create container' }))
  await waitFor(() =>
    expect(createContainerWorkspaceAction).toHaveBeenCalledWith(expect.objectContaining({ start: false }))
  )
})

it('names what the deployment lacks', () => {
  show({ firewallMissing: true, relayInstalled: false })
  expect(screen.getByText('Containers cannot start now')).toBeInTheDocument()
  expect(screen.getByText('Container screens cannot be shown')).toBeInTheDocument()
})

it('has nothing to choose without images', () => {
  show({ images: [] })
  expect(screen.getByText('No apps are offered.')).toBeInTheDocument()
  expect(screen.queryByRole('searchbox')).toBeNull()
})

it('still offers an image and a group that a newer orchestrator added', () => {
  show({ images: [{ ...previewCatalog.images[0], id: 'later', name: 'Later', category: 'new-group' as never }] })
  expect(within(screen.getByRole('region', { name: 'Other' })).getByRole('button', { name: 'Later' })).toBeEnabled()
})
