import { expect, it, vi } from 'vitest'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { listExternalWorkflowDevices } from '@/server/orchestrator/automations/workflow-device-options'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readShortcutOptions } from './queries'

vi.mock('@/server/orchestrator/applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { listApplicationGallery: vi.fn() }
}))
vi.mock('@/server/orchestrator/automations/client', () => ({
  orchestratorAutomationsClient: { listRunnableOptions: vi.fn() }
}))
vi.mock('@/server/orchestrator/automations/action-helpers', () => ({ requireAutomationUser: vi.fn() }))
vi.mock('@/server/orchestrator/automations/workflow-device-options', () => ({ listExternalWorkflowDevices: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('@/server/persistence/workflow-shortcuts-repository', () => ({ listShortcuts: vi.fn() }))

it.each([
  { account: 'workflow operator', use: false, enroll: false, admin: false, enabled: true, browse: false },
  { account: 'enrollment operator', use: false, enroll: true, admin: false, enabled: true, browse: true },
  { account: 'administrator', use: false, enroll: false, admin: true, enabled: true, browse: true },
  { account: 'device operator', use: true, enroll: false, admin: false, enabled: true, browse: true },
  { account: 'disabled feature', use: true, enroll: true, admin: true, enabled: false, browse: false }
])(
  'returns permitted inventory navigation and run targets for $account',
  async ({ use, enroll, admin, enabled, browse }) => {
    vi.mocked(requireAutomationUser, { partial: true }).mockResolvedValue({
      ownerUserId: 'owner',
      isPlatformAdmin: admin,
      permissions: { 'devices:enroll-external': enroll, 'devices:use-external': use }
    })
    vi.mocked(loadFeatureFlags, { partial: true, deep: true }).mockResolvedValue({
      features: [
        { key: 'feature.workflows', effective: true },
        { key: 'feature.external-devices', effective: enabled }
      ]
    })
    vi.mocked(orchestratorAutomationsClient.listRunnableOptions).mockResolvedValue([])
    vi.mocked(orchestratorAppCatalogClient.listApplicationGallery).mockResolvedValue([])
    vi.mocked(listExternalWorkflowDevices, { partial: true, deep: true }).mockResolvedValue([
      { id: 'phone', name: 'Lab phone', transport: 'tcp' }
    ])
    const result = await readShortcutOptions('all')
    expect(result.canBrowseExternal).toBe(browse)
    expect(listExternalWorkflowDevices).toHaveBeenCalledTimes(enabled && use ? 1 : 0)
    expect(result.targets).toEqual(enabled && use ? [{ id: 'phone', name: 'Lab phone', kind: 'external' }] : [])
  }
)
