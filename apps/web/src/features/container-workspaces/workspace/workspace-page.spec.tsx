import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff } from '@/lib/http/bff'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { stubScrolling, stubViewport } from '@/shared/testing/viewport'
import { previewCatalog, previewTemplate, previewWorkspace } from '../preview-data'
import { WorkspacePage } from './workspace-page'
import type {
  ContainerWorkspace,
  ContainerWorkspaceCatalog,
  WorkspaceTemplate
} from '@/shared/contracts/container-workspaces'
import type { WorkspaceScreenProps } from '@/shared/ui/stream-frame/workspace-screen'

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }))
const address = vi.hoisted(() => ({ path: '/machines/containers/workspace' }))
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => address.path,
  useRouter: () => router
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/hooks/use-toast', async original => ({
  ...(await original<typeof import('@/hooks/use-toast')>()),
  toastFailure: vi.fn(),
  toast: vi.fn()
}))
vi.mock('@/server/orchestrator/container-workspaces/actions', () => ({
  startContainerWorkspaceAction: vi.fn(),
  stopContainerWorkspaceAction: vi.fn(),
  resetContainerWorkspaceHomeAction: vi.fn(),
  setContainerWorkspaceIdleLimitAction: vi.fn(),
  setContainerWorkspaceColorAction: vi.fn(),
  deleteContainerWorkspaceAction: vi.fn()
}))
vi.mock('@/shared/ui/stream-frame/workspace-screen', () => ({
  WorkspaceScreen: ({ name, canControl, onEnded }: WorkspaceScreenProps) => (
    <button
      type='button'
      onClick={() => onEnded?.('machine_stopped')}
    >
      {`screen of ${name}, ${canControl ? 'controlled' : 'watched'}`}
    </button>
  )
}))

const administrator = containerWorkspaceAbilities({}, true)
type Shown = {
  abilities?: typeof administrator
  catalog?: ContainerWorkspaceCatalog | null
  templates?: WorkspaceTemplate[] | null
  owner?: { name: string | null }
}
const page = (
  changes: Partial<ContainerWorkspace>,
  { abilities = administrator, catalog = previewCatalog, templates = [previewTemplate], owner }: Shown = {}
) => (
  <TooltipProvider>
    <WorkspacePage
      initial={{ ...previewWorkspace, ...changes }}
      catalog={catalog}
      templates={templates}
      abilities={abilities}
      owner={owner}
    />
  </TooltipProvider>
)
const show = (changes: Partial<ContainerWorkspace> = {}, options?: Shown) =>
  render(page(changes, options), { wrapper: QueryClientWrapper })
const problem = (code: string, message = 'Said by the orchestrator.') => ({ code, message })

beforeEach(() => {
  vi.clearAllMocks()
  stubViewport('desktop')
  stubScrolling()
  vi.mocked(getBff).mockReturnValue(new Promise(() => {}))
})

describe('news about it', () => {
  it('keeps the screen and names a change that failed while it runs', () => {
    show({ problem: problem('not_a_known_code', 'The container did not stop.') })
    expect(screen.getByText(/^screen of/)).toBeInTheDocument()
    expect(screen.getByText('The last action did not finish')).toBeInTheDocument()
    expect(screen.getByText('The container did not stop.')).toBeInTheDocument()
  })
})

describe('its details', () => {
  it('leaves out the digest of an image that has none', () => {
    show({ image: { ...previewWorkspace.image, id: '', name: 'ghcr.io/example/desktop:1', digest: '' } })
    // Under the name and in the details, without a digest beside it.
    expect(screen.getAllByText('ghcr.io/example/desktop:1')).toHaveLength(2)
    expect(screen.queryByText('Image digest')).toBeNull()
    expect(screen.queryByText('Image date')).toBeNull()
  })
})
