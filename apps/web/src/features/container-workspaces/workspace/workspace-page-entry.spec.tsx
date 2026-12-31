import { beforeEach, expect, it, vi } from 'vitest'
import { mayRunWorkflows } from '@/server/automations/may-run-workflows'
import {
  readContainerWorkspace,
  readContainerWorkspaceCatalog,
  readWorkspaceTemplates
} from '@/server/orchestrator/container-workspaces/reads'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { PageTop } from '@/shared/ui/page/page-top'
import { previewCatalog, previewTemplate, previewWorkspace } from '../preview-data'
import { WorkspaceFrame } from './workspace-frame'
import { WorkspaceFrameContent, workspaceSectionPage } from './workspace-page-entry'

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
vi.mock('@/server/automations/may-run-workflows', () => ({ mayRunWorkflows: vi.fn() }))
vi.mock('./workspace-frame', () => ({ WorkspaceFrame: () => null }))
vi.mock('./workspace-loading', () => ({ WorkspaceLoading: () => null }))
vi.mock('./workspace-page', () => ({ WorkspacePageFailure: () => null }))
vi.mock('./workspace-section', () => ({ WorkspaceRouteSection: () => null }))

const account = (isPlatformAdmin: boolean, view = true, control = false) =>
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'anna',
    isPlatformAdmin,
    permissions: {
      'container-workspaces:view': view,
      'container-workspaces:open': control,
      'container-workspaces:control': control
    }
  } as never)
const open = () => WorkspaceFrameContent({ params: Promise.resolve({ id: previewWorkspace.id }), children: null })

beforeEach(() => {
  account(true)
  vi.mocked(mayRunWorkflows).mockResolvedValue(true)
  vi.mocked(requireFeature).mockResolvedValue(undefined as never)
  vi.mocked(readContainerWorkspace).mockResolvedValue({ ...previewWorkspace, ownerUserId: 'jan' })
  vi.mocked(readContainerWorkspaceCatalog).mockResolvedValue(previewCatalog)
  vi.mocked(readWorkspaceTemplates).mockResolvedValue({ templates: [previewTemplate] })
  vi.mocked(getVisibleOwnerDisplayNames).mockReturnValue(new Map([['jan', 'Jan']]))
})

it('names the owner to administrators only', async () => {
  expect(await open()).toMatchObject({
    type: WorkspaceFrame,
    props: { owner: { name: 'Jan' }, catalog: { value: previewCatalog }, templates: { value: [previewTemplate] } }
  })
  account(false)
  expect((await open()).props).toMatchObject({ owner: undefined, abilities: { view: true, open: false } })
})

it('has workflows only for an account that may run them, and says whose container it is', async () => {
  expect((await open()).props).toMatchObject({ workflows: { mine: false, canViewFullTrace: false } })
  vi.mocked(readContainerWorkspace).mockResolvedValue({ ...previewWorkspace, ownerUserId: 'anna' })
  expect((await open()).props).toMatchObject({ workflows: { mine: true, canTrySteps: false } })
  expect(await workspaceSectionPage('workflows')()).toEqual(<PageTop />)
  vi.mocked(mayRunWorkflows).mockResolvedValue(false)
  expect((await open()).props).toMatchObject({ workflows: null })
  await expect(workspaceSectionPage('workflows')()).rejects.toThrow('not found')
})
