import { render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { OverviewCreationActions } from '@/features/platform/pages/platform-overview/creation-actions'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readShortcutOptions, readShortcuts } from '@/server/shortcuts/queries'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { PersonalShortcuts } from './workflow-shortcuts'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn() })
}))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => 'request' }))
vi.mock('@/server/shortcuts/queries', () => ({ readShortcutOptions: vi.fn(), readShortcuts: vi.fn() }))
vi.mock('@/server/shortcuts/actions', () => ({ runShortcutAction: vi.fn() }))

const target = { id: 'target', name: 'Lab phone', kind: 'managed' as const }
const workflow = { id: 'workflow', name: 'Check inventory' }

function setAccess(permissions: PermissionMap, workflows = true, externalDevices = true) {
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({ ownerUserId: 'owner', permissions })
  vi.mocked(loadFeatureFlags, { partial: true, deep: true }).mockResolvedValue({
    features: [
      { key: 'feature.workflows', effective: workflows },
      { key: 'feature.external-devices', effective: externalDevices }
    ]
  })
}
beforeEach(() => {
  setAccess({ 'automations:run': true })
  vi.mocked(readShortcuts).mockResolvedValue([])
  vi.mocked(readShortcutOptions).mockResolvedValue({
    canBrowseExternal: false,
    targets: [target],
    workflows: [workflow]
  })
})

it('keeps actionable destinations on Overview when the operator cannot run workflows', async () => {
  setAccess({ 'applications:create': true, 'devices:enroll-external': true })
  render(await PersonalShortcuts({ scope: 'all' }))
  render(await OverviewCreationActions())
  expect(screen.getByRole('link', { name: inventoryLabels.create })).toHaveAttribute('href', '/apps/new')
  expect(screen.getByRole('link', { name: inventoryLabels.enroll })).toHaveAttribute('href', '/devices/new')
  expect(screen.queryByRole('button', { name: 'New shortcut' })).not.toBeInTheDocument()
  expect(readShortcuts).not.toHaveBeenCalled()
})

it.each([
  { permissions: { 'automations:run': true }, external: true },
  { permissions: { 'automations:run': true, 'devices:enroll-external': true }, external: false }
])(
  'limits setup links to permitted, enabled actions when workflows are disabled ($external)',
  async ({ permissions, external }) => {
    setAccess(permissions, false, external)
    render(await PersonalShortcuts({ scope: 'all' }))
    render(await OverviewCreationActions())
    expect(screen.queryByRole('link', { name: inventoryLabels.create })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: inventoryLabels.enroll })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New shortcut' })).not.toBeInTheDocument()
    expect(readShortcuts).not.toHaveBeenCalled()
  }
)

it.each([
  { targets: [], workflows: [workflow] },
  { targets: [target], workflows: [] }
])('hides the first shortcut until both a workflow and a target are available', async options => {
  vi.mocked(readShortcutOptions).mockResolvedValue({ ...options, canBrowseExternal: false })
  render(await PersonalShortcuts({ scope: 'all' }))
  expect(screen.queryByRole('heading', { name: 'My shortcuts' })).not.toBeInTheDocument()
})

it('offers the first shortcut once the operator has a runnable workflow and a target', async () => {
  render(await PersonalShortcuts({ scope: 'all' }))
  expect(screen.getByRole('button', { name: 'New shortcut' })).toBeEnabled()
})

it.each(['managed', 'external'] as const)('hides shortcut setup on the empty %s inventory', async scope => {
  setAccess({ 'automations:run': true, 'devices:use-external': true })
  vi.mocked(readShortcutOptions).mockResolvedValue({ canBrowseExternal: true, workflows: [workflow], targets: [] })
  render(await PersonalShortcuts({ scope }))
  expect(readShortcutOptions).toHaveBeenCalledWith(scope)
  expect(screen.queryByRole('button', { name: 'New shortcut' })).not.toBeInTheDocument()
})

it.each(['managed', 'external'] as const)(
  'offers a permitted workflow setup step when the %s inventory has a target',
  async scope => {
    setAccess({ 'automations:run': true, 'automations:manage': true, 'devices:use-external': true })
    vi.mocked(readShortcutOptions).mockResolvedValue({
      canBrowseExternal: true,
      workflows: [],
      targets: [{ ...target, kind: scope }]
    })
    render(await PersonalShortcuts({ scope }))
    expect(screen.getByRole('link', { name: 'Create workflow' })).toHaveAttribute('href', '/automations/create')
    expect(screen.queryByRole('button', { name: 'New shortcut' })).not.toBeInTheDocument()
  }
)

it('explains who can enable workflow creation for a run-only account', async () => {
  vi.mocked(readShortcutOptions).mockResolvedValue({ canBrowseExternal: false, workflows: [], targets: [target] })
  render(await PersonalShortcuts({ scope: 'managed' }))
  expect(screen.getByText(/Ask an administrator/)).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Create workflow' })).not.toBeInTheDocument()
})

it('shows existing shortcuts even without looking up options for a new one', async () => {
  vi.mocked(readShortcuts).mockResolvedValue([
    {
      id: 'saved',
      name: 'Open inventory',
      automationId: workflow.id,
      workflowName: workflow.name,
      target: {
        kind: 'managed',
        targetDeviceId: target.id,
        profile: { binding: 'current' },
        startPolicy: 'require-running'
      },
      targetName: target.name,
      presentation: 'stay-here',
      revision: 1,
      schemaVersion: 1,
      createdAt: '',
      updatedAt: ''
    }
  ])
  render(await PersonalShortcuts({ scope: 'all' }))
  expect(screen.getByRole('button', { name: /^Run Open inventory/ })).toBeVisible()
  expect(readShortcutOptions).not.toHaveBeenCalled()
})
