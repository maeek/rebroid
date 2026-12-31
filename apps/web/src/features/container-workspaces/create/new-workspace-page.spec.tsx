import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff } from '@/lib/http/bff'
import { createContainerWorkspaceAction } from '@/server/orchestrator/container-workspaces/actions'
import { actionOk } from '@/shared/actions/action-result'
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
        templates={{ value: { ok: true, data: { templates } } }}
        workspaces={{
          value: workspaces ? { ok: true, data: { workspaces } } : { ok: false, failure: { kind: 'unavailable' } }
        }}
        relayInstalled={{ value: relayInstalled }}
        userId='anna'
        administrator={administrator}
      />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getBff).mockReturnValue(new Promise(() => {}))
  vi.mocked(createContainerWorkspaceAction).mockResolvedValue(actionOk(previewWorkspace))
})

describe('a container the account already has', () => {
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
})
