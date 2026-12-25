import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { toastFailure } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { createContainerWorkspaceAction } from '@/server/orchestrator/container-workspaces/actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { previewTemplate, previewWorkspace } from '../preview-data'
import { NewWorkspacePage } from './new-workspace-page'
import type { ContainerWorkspace, WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/machines/new/container',
  useRouter: () => router
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/hooks/use-toast', async original => ({
  ...(await original<typeof import('@/hooks/use-toast')>()),
  toastFailure: vi.fn()
}))
vi.mock('@/server/orchestrator/container-workspaces/actions', () => ({ createContainerWorkspaceAction: vi.fn() }))

const office: WorkspaceTemplate = {
  ...previewTemplate,
  id: '3d5e1b7a-2c4f-4a6b-8d9e-0f1a2b3c4d02',
  name: 'Accounting',
  description: 'The books of the shop',
  image: { ...previewTemplate.image, id: 'desktop', name: 'Debian Xfce', category: 'desktops' },
  home: 'temporary'
}
const mine: ContainerWorkspace = { ...previewWorkspace, ownerUserId: 'anna' }

type Shown = {
  templates?: WorkspaceTemplate[]
  workspaces?: ContainerWorkspace[] | null
  relayInstalled?: boolean | null
  administrator?: boolean
}
const show = ({
  templates = [previewTemplate, office],
  workspaces = [],
  relayInstalled = true,
  administrator = false
}: Shown = {}) =>
  render(
    <TooltipProvider>
      <NewWorkspacePage
        templates={{ templates }}
        workspaces={workspaces && { workspaces }}
        relayInstalled={relayInstalled}
        userId='anna'
        administrator={administrator}
      />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )
const startOf = (name: string) => screen.getByRole('button', { name: `Start ${name}` })
const refusal = actionError({
  code: 'conflict',
  message: 'Refused.',
  messageKey: 'errors.orchestrator.workspace_count_reached'
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getBff).mockReturnValue(new Promise(() => {}))
  vi.mocked(createContainerWorkspaceAction).mockResolvedValue(actionOk(previewWorkspace))
})

describe('what is offered', () => {
  it('says what each is for and what happens to the files', () => {
    show()
    // Without words of its own, a template has those of its image.
    expect(screen.getByText('The open-source browser behind Chrome')).toBeInTheDocument()
    expect(screen.getByText('The books of the shop')).toBeInTheDocument()
    expect(startOf('Chromium')).toHaveAccessibleDescription('Files are kept when it stops')
    expect(startOf('Accounting')).toHaveAccessibleDescription('Files are deleted when it stops')
    expect(screen.queryByText('Debian Xfce')).toBeNull()
  })

  it('is found by its name, its purpose and its app', () => {
    show()
    const search = screen.getByRole('searchbox')
    for (const text of ['accounting', 'BOOKS shop', 'debian', 'desktops']) {
      fireEvent.change(search, { target: { value: text } })
      expect(screen.getAllByRole('button', { name: /^Start / })).toEqual([startOf('Accounting')])
    }
    fireEvent.change(search, { target: { value: 'spreadsheet' } })
    expect(screen.getByRole('status')).toHaveTextContent('No app or desktop matches “spreadsheet”.')
  })

  it('is nothing until an administrator adds something', () => {
    const user = show({ templates: [] })
    expect(screen.getByText('No apps or desktops are offered to you')).toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Add workspace' })).toBeNull()
    user.unmount()
    show({ templates: [], administrator: true })
    expect(screen.getByRole('link', { name: 'Add workspace' })).toHaveAttribute('href', '/admin/workspaces/new')
  })

  it('marks what only administrators see', () => {
    show({ templates: [previewTemplate, { ...office, enabled: false }], administrator: true })
    expect(screen.getAllByText('Not offered')).toHaveLength(1)
    expect(startOf('Accounting')).toBeEnabled()
  })
})

describe('a start', () => {
  it('takes one click and opens the container', async () => {
    show()
    fireEvent.click(startOf('Accounting'))
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/machines/containers/${previewWorkspace.id}`))
    expect(createContainerWorkspaceAction).toHaveBeenCalledExactlyOnceWith({ templateId: office.id })
  })

  it('happens once, and holds every card until the page of the container opens', async () => {
    show()
    fireEvent.click(startOf('Accounting'))
    fireEvent.click(startOf('Accounting'))
    fireEvent.click(startOf('Chromium'))
    await waitFor(() => expect(router.push).toHaveBeenCalledOnce())
    expect(createContainerWorkspaceAction).toHaveBeenCalledOnce()
    // The page of the container has not replaced this one yet.
    expect(startOf('Accounting')).toHaveAttribute('aria-busy', 'true')
    expect(startOf('Accounting')).toBeDisabled()
    expect(startOf('Chromium')).toBeDisabled()
  })

  it('that is refused says why and can be tried again', async () => {
    vi.mocked(createContainerWorkspaceAction).mockResolvedValue(refusal)
    show()
    fireEvent.click(startOf('Accounting'))
    await waitFor(() => expect(toastFailure).toHaveBeenCalledOnce())
    expect(vi.mocked(toastFailure).mock.calls[0][1]).toBe('Could not start Accounting')
    expect(startOf('Accounting')).toBeEnabled()
    expect(router.push).not.toHaveBeenCalled()
  })

  it('needs the firewall only where the template does', () => {
    show({ templates: [{ ...previewTemplate, needsFirewall: true }, office] })
    expect(screen.getByText('Some containers cannot start now')).toBeInTheDocument()
    expect(startOf('Chromium')).toBeDisabled()
    expect(startOf('Chromium')).toHaveAccessibleDescription('The firewall service it needs is not available')
    expect(startOf('Accounting')).toBeEnabled()
  })

  it('names what the deployment lacks', () => {
    show({ templates: [{ ...previewTemplate, needsFirewall: true }], relayInstalled: false })
    expect(screen.getByText('Containers cannot start now')).toBeInTheDocument()
    expect(screen.getByText('Container screens cannot be shown')).toBeInTheDocument()
  })

  it('waits for settings that this release can read', () => {
    const management = {
      audience: 'everyone',
      groupIds: [],
      imageReference: null,
      settings: null,
      containers: 0
    } as const
    show({ templates: [{ ...previewTemplate, management: { ...management, groupIds: [] } }], administrator: true })
    expect(startOf('Chromium')).toBeDisabled()
    expect(screen.getByText(/^Its settings could not be read\./)).toBeInTheDocument()
  })
})

describe('the question about the files', () => {
  const asking = { ...office, home: 'user-choice' } as const
  const ask = async () => {
    show({ templates: [asking] })
    fireEvent.click(startOf('Accounting'))
    return screen.findByRole('dialog', { name: 'Keep the files of Accounting?' })
  }

  it('keeps them unless told otherwise', async () => {
    const dialog = await ask()
    expect(createContainerWorkspaceAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(router.push).toHaveBeenCalledOnce())
    expect(createContainerWorkspaceAction).toHaveBeenCalledWith({ templateId: office.id, keepHome: true })
  })

  it('deletes them on request, and stays open with the reason when it is refused', async () => {
    vi.mocked(createContainerWorkspaceAction).mockResolvedValue(refusal)
    const dialog = await ask()
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Delete them' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start' }))
    expect(
      await within(dialog).findByText(/You have reached the limit of containers for your account\./)
    ).toBeInTheDocument()
    expect(createContainerWorkspaceAction).toHaveBeenCalledWith({ templateId: office.id, keepHome: false })
    expect(toastFailure).not.toHaveBeenCalled()
    expect(within(dialog).getByRole('radio', { name: 'Delete them' })).toBeChecked()
  })
})

describe('a container the account already has', () => {
  it('opens from the card, which starts no other one', () => {
    show({ workspaces: [mine] })
    const open = screen.getByRole('link', { name: 'Open Chromium' })
    expect(open).toHaveAttribute('href', `/machines/containers/${mine.id}`)
    expect(open).toHaveAccessibleDescription(/^You have one: Running/)
    expect(screen.queryByRole('button', { name: /Chromium/ })).toBeNull()
  })

  it('leaves room for another where the template allows more', async () => {
    const stopped = { ...mine, id: 'stopped', state: 'stopped', updatedAt: '2026-12-25T09:30:00.000Z' } as const
    show({ templates: [{ ...previewTemplate, containersPerUser: 3 }], workspaces: [stopped, mine] })
    expect(screen.getByText('You have 2 containers')).toBeInTheDocument()
    // The running one, though the other changed later.
    expect(screen.getByRole('link', { name: 'Open Chromium' })).toHaveAttribute(
      'href',
      `/machines/containers/${mine.id}`
    )
    fireEvent.click(screen.getByRole('button', { name: 'Start another Chromium' }))
    await waitFor(() => expect(createContainerWorkspaceAction).toHaveBeenCalledWith({ templateId: previewTemplate.id }))
  })

  it('is not one of somebody else', () => {
    show({ workspaces: [{ ...mine, ownerUserId: 'jan' }], administrator: true })
    expect(startOf('Chromium')).toBeEnabled()
    expect(screen.queryByRole('link', { name: 'Open Chromium' })).toBeNull()
  })

  it('does not hold up a start while the containers could not be read', () => {
    show({ workspaces: null })
    expect(startOf('Chromium')).toBeEnabled()
  })
})
