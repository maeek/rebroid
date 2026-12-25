import { beforeEach, expect, it, vi } from 'vitest'
import {
  readContainerWorkspace,
  readContainerWorkspaceCatalog,
  readWorkspaceTemplates
} from '@/server/orchestrator/container-workspaces/reads'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { previewCatalog, previewTemplate, previewWorkspace } from '../preview-data'
import { WorkspacePage, WorkspacePageFailure } from './workspace-page'
import { WorkspacePageEntry } from './workspace-page-entry'

vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  notFound: () => {
    throw new Error('not found')
  }
}))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({
  getRequestId: () => Promise.resolve('request-id'),
  normalizeRequestId: (id: string) => id
}))
vi.mock('@/server/orchestrator/diagnostics/client', () => ({ orchestratorDiagnosticsClient: {} }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/orchestrator/container-workspaces/reads', () => ({
  readContainerWorkspace: vi.fn(),
  readContainerWorkspaceCatalog: vi.fn(),
  readWorkspaceTemplates: vi.fn()
}))
vi.mock('@/server/users/owner-display-names', () => ({
  getVisibleOwnerDisplayNames: vi.fn(),
  getOwnerDisplayName: (names: Map<string, string>, id: string) => names.get(id)
}))
vi.mock('./workspace-page', () => ({ WorkspacePage: () => null, WorkspacePageFailure: () => null }))

const account = (isPlatformAdmin: boolean, view = true) =>
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'anna',
    isPlatformAdmin,
    permissions: { 'container-workspaces:view': view }
  } as never)
const open = () => WorkspacePageEntry({ params: Promise.resolve({ id: previewWorkspace.id }) })

beforeEach(() => {
  account(true)
  vi.mocked(requireFeature).mockResolvedValue(undefined as never)
  vi.mocked(readContainerWorkspace).mockResolvedValue({ ...previewWorkspace, ownerUserId: 'jan' })
  vi.mocked(readContainerWorkspaceCatalog).mockResolvedValue(previewCatalog)
  vi.mocked(readWorkspaceTemplates).mockResolvedValue({ templates: [previewTemplate] })
  vi.mocked(getVisibleOwnerDisplayNames).mockReturnValue(new Map([['jan', 'Jan']]))
})

it('names the owner to administrators only', async () => {
  expect(await open()).toMatchObject({
    type: WorkspacePage,
    props: { owner: { name: 'Jan' }, catalog: previewCatalog, templates: [previewTemplate] }
  })
  account(false)
  expect((await open()).props).toMatchObject({ owner: undefined, abilities: { view: true, open: false } })
})

it('does not exist while the feature is off, without access or without the container', async () => {
  vi.mocked(requireFeature).mockRejectedValueOnce(new Error('not found'))
  await expect(open()).rejects.toThrow('not found')
  account(false, false)
  await expect(open()).rejects.toThrow('not found')
  expect(readContainerWorkspace).not.toHaveBeenCalled()

  account(true)
  vi.mocked(readContainerWorkspace).mockRejectedValue(new OrchestratorRequestError('Missing.', 404, 'request'))
  await expect(open()).rejects.toThrow('not found')
})

it('shows the page without the images and templates, and a failure without the container', async () => {
  vi.mocked(readContainerWorkspaceCatalog).mockRejectedValue(
    new OrchestratorRequestError('Unavailable.', 503, 'request')
  )
  vi.mocked(readWorkspaceTemplates).mockRejectedValue(new OrchestratorRequestError('Unavailable.', 503, 'request'))
  expect(await open()).toMatchObject({ type: WorkspacePage, props: { catalog: null, templates: null } })
  vi.mocked(readContainerWorkspace).mockRejectedValue(new OrchestratorRequestError('Unavailable.', 503, 'request'))
  expect(await open()).toMatchObject({ type: WorkspacePageFailure })
})
