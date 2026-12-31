import { expect, it, vi } from 'vitest'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { listExternalWorkflowDevices } from '@/server/orchestrator/automations/workflow-device-options'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { readFeatureManifest } from '@/server/orchestrator/settings/feature-manifest-cache'
import { shortcutUser } from './access'
import { readMachineShortcutOptions, shortcutOptionsFor } from './queries'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/external-devices/client', () => ({ externalDeviceClient: { list: vi.fn() } }))
vi.mock('@/server/orchestrator/applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { listApplicationGallery: vi.fn() }
}))
vi.mock('@/server/orchestrator/automations/client', () => ({
  orchestratorAutomationsClient: { listRunnableOptions: vi.fn() }
}))
vi.mock('@/server/orchestrator/automations/action-helpers', () => ({ requireAutomationUser: vi.fn() }))
vi.mock('@/server/orchestrator/automations/workflow-device-options', () => ({ listExternalWorkflowDevices: vi.fn() }))
vi.mock('@/server/orchestrator/settings/feature-manifest-cache', () => ({ readFeatureManifest: vi.fn() }))
vi.mock('@/server/persistence/workflow-shortcuts-repository', () => ({ listShortcuts: vi.fn() }))
vi.mock('@/server/persistence/users-repository', () => ({ readUserDisplayNames: () => new Map() }))

it.each([
  { account: 'workflow operator', use: false, enroll: false, admin: false, enabled: true },
  { account: 'enrollment operator', use: false, enroll: true, admin: false, enabled: true },
  { account: 'administrator', use: false, enroll: false, admin: true, enabled: true },
  { account: 'device operator', use: true, enroll: false, admin: false, enabled: true },
  { account: 'disabled feature', use: true, enroll: true, admin: true, enabled: false }
])('returns permitted run targets for $account', async ({ use, enroll, admin, enabled }) => {
  vi.mocked(requireAutomationUser, { partial: true }).mockResolvedValue({
    ownerUserId: 'owner',
    isPlatformAdmin: admin,
    permissions: { 'devices:enroll-external': enroll, 'devices:use-external': use }
  })
  vi.mocked(readFeatureManifest, { partial: true, deep: true }).mockResolvedValue({
    features: [
      { key: 'feature.workflows', effective: true },
      { key: 'feature.external-devices', effective: enabled }
    ]
  })
  vi.mocked(orchestratorAutomationsClient.listRunnableOptions).mockResolvedValue([])
  vi.mocked(orchestratorAppCatalogClient.listApplicationGallery).mockResolvedValue([])
  vi.mocked(listExternalWorkflowDevices, { partial: true, deep: true }).mockResolvedValue([
    { id: 'phone', name: 'Lab phone', transport: 'tcp', connection: { state: 'disconnected' } }
  ])
  const result = await shortcutOptionsFor(await shortcutUser(), 'all')
  expect(listExternalWorkflowDevices).toHaveBeenCalledTimes(enabled && use ? 1 : 0)
  expect(result.targets).toEqual(
    enabled && use
      ? [
          {
            id: 'phone',
            name: 'Lab phone',
            kind: 'external',
            description: 'TCP · phone',
            connection: { verified: false }
          }
        ]
      : []
  )
})

it('keeps offline owned devices readable independently of enrollment or execution permissions', async () => {
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({ ownerUserId: 'owner', permissions: {} })
  vi.mocked(readFeatureManifest, { partial: true, deep: true }).mockResolvedValue({
    features: [{ key: 'feature.external-devices', effective: true }]
  })
  vi.mocked(externalDeviceClient.list, { partial: true, deep: true }).mockResolvedValue([
    { id: 'mine', name: 'Offline phone', ownerUserId: 'owner', transport: 'tcp', connection: {} },
    { id: 'foreign', name: 'Someone else', ownerUserId: 'other', transport: 'tcp', connection: {} },
    { id: 'usb', name: 'USB candidate', ownerUserId: 'owner', transport: 'usb', connection: {} }
  ])
  const offered = async () => (await readMachineShortcutOptions('external')).machines.map(({ name }) => name)
  expect(await offered()).toEqual(['Offline phone'])
  expect(listExternalWorkflowDevices).not.toHaveBeenCalled()
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({
    ownerUserId: 'owner',
    isPlatformAdmin: true,
    permissions: {}
  })
  expect(await offered()).toEqual(['Offline phone', 'Someone else', 'USB candidate'])
})
