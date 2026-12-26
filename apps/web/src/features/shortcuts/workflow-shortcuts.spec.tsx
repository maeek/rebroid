import type { ReactElement } from 'react'
import { render as renderTree, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { loadOverviewAddDevice } from '@/features/platform/pages/platform-overview/creation-actions'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readDeviceShortcutOptions, readShortcuts } from '@/server/shortcuts/queries'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { PersonalShortcuts } from './workflow-shortcuts'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { PermissionMap } from '@/shared/permissions/permissions'

const render = (ui: ReactElement | null) => renderTree(ui, { wrapper: QueryClientWrapper })

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { loadMessages } = await import('@/i18n/load-messages')
  return {
    getTranslations: (namespace?: string) =>
      Promise.resolve(createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: namespace as never }))
  }
})
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn() })
}))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => 'request' }))
vi.mock('@/server/shortcuts/queries', () => ({ readDeviceShortcutOptions: vi.fn(), readShortcuts: vi.fn() }))
vi.mock('@/server/shortcuts/actions', () => ({ runShortcutAction: vi.fn() }))

const target = { id: 'target', name: 'Lab phone', kind: 'managed' as const }
const workflow = { id: 'workflow', name: 'Check inventory' }

function setAccess(
  permissions: PermissionMap,
  workflows = true,
  externalDevices = true,
  otherFeatures: readonly FeatureFlagKey[] = []
) {
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({ ownerUserId: 'owner', permissions })
  vi.mocked(loadFeatureFlags, { partial: true, deep: true }).mockResolvedValue({
    features: [
      { key: 'feature.android', effective: true },
      { key: 'feature.workflows', effective: workflows },
      { key: 'feature.external-devices', effective: externalDevices },
      ...otherFeatures.map(key => ({ key, effective: true }))
    ]
  })
}
beforeEach(() => {
  setAccess({ 'automations:run': true })
  vi.mocked(readShortcuts).mockResolvedValue([])
  vi.mocked(readDeviceShortcutOptions).mockResolvedValue([target])
})

it('keeps actionable destinations on Overview when the operator cannot run workflows', async () => {
  setAccess({ 'applications:create': true, 'devices:enroll-external': true })
  render(await PersonalShortcuts())
  expect(await loadOverviewAddDevice()).toEqual({ href: '/machines/new', label: 'New machine' })
  expect(screen.getByRole('button', { name: 'New shortcut' })).toBeEnabled()
  expect(readShortcuts).toHaveBeenCalled()
})

it.each([
  { permissions: { 'automations:run': true }, external: true },
  { permissions: { 'automations:run': true, 'devices:enroll-external': true }, external: false }
])(
  'limits setup links to permitted, enabled actions when workflows are disabled ($external)',
  async ({ permissions, external }) => {
    setAccess(permissions, false, external)
    render(await PersonalShortcuts())
    expect(await loadOverviewAddDevice()).toBeNull()
    expect(screen.queryByRole('link', { name: /device/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New shortcut' })).toBeEnabled()
    expect(readShortcuts).toHaveBeenCalled()
  }
)

it('shows shortcut setup only when the inventory has a target', async () => {
  setAccess({ 'devices:use-external': true }, false)
  vi.mocked(readDeviceShortcutOptions).mockResolvedValueOnce([])
  render(await PersonalShortcuts())
  expect(screen.queryByRole('button', { name: 'New shortcut' })).not.toBeInTheDocument()
  render(await PersonalShortcuts())
  expect(screen.getByRole('button', { name: 'New shortcut' })).toBeEnabled()
  expect(screen.getByText('Pin an app or device for quick access.')).toBeVisible()
})

it.each([
  {
    reaches: 'a virtual machine',
    permissions: { 'automations:run': true, 'virtual-machines:view': true },
    shown: true
  },
  { reaches: 'no machine', permissions: { 'automations:run': true }, shown: false },
  { reaches: 'no workflow', permissions: { 'virtual-machines:view': true }, shown: false }
])('lets an account without devices that reaches $reaches add a first shortcut: $shown', async account => {
  setAccess(account.permissions, true, false, ['feature.virtual-machines'])
  vi.mocked(readDeviceShortcutOptions).mockResolvedValue([])
  render(await PersonalShortcuts())
  expect(screen.queryAllByRole('button', { name: 'New shortcut' })).toHaveLength(account.shown ? 1 : 0)
  expect(screen.queryAllByText('Pin a workflow run for quick access.')).toHaveLength(account.shown ? 1 : 0)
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
  render(await PersonalShortcuts())
  expect(screen.getByRole('button', { name: /^Run Open inventory/ })).toBeVisible()
  expect(readDeviceShortcutOptions).not.toHaveBeenCalled()
})
