import { expect, it, vi } from 'vitest'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { listExternalWorkflowDevices } from '@/server/orchestrator/automations/workflow-device-options'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { readFeatureManifest } from '@/server/orchestrator/settings/feature-manifest-cache'
import { listShortcuts } from '@/server/persistence/workflow-shortcuts-repository'
import { personalShortcutUser } from './access'
import { readDeviceShortcutOptions, readShortcutOptions, readShortcuts } from './queries'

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
    const result = await readShortcutOptions('all')
    expect(result.canBrowseExternal).toBe(browse)
    expect(listExternalWorkflowDevices).toHaveBeenCalledTimes(enabled && use ? 1 : 0)
    expect(result.targets).toEqual(
      enabled && use
        ? [
            {
              id: 'phone',
              name: 'Lab phone',
              kind: 'external',
              description: 'TCP · phone · Reconnect and verify before running'
            }
          ]
        : []
    )
  }
)

it('returns slim device destinations for navigation and rechecks access and names before applying a preview limit', async () => {
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({
    ownerUserId: 'owner',
    permissions: { 'devices:enroll-external': true }
  })
  vi.mocked(readFeatureManifest, { partial: true, deep: true }).mockResolvedValue({
    features: [
      { key: 'feature.android', effective: true },
      { key: 'feature.external-devices', effective: true }
    ]
  })
  vi.mocked(orchestratorAppCatalogClient.listApplicationGallery, { partial: true, deep: true }).mockResolvedValue([
    { id: 'kept', ownerUserId: 'owner', name: 'Renamed device', status: 'stopped' },
    { id: 'gone', ownerUserId: 'owner', name: 'Removing device', status: 'removing' },
    { id: 'other', ownerUserId: 'another', name: 'Other account', status: 'running' }
  ])
  vi.mocked(externalDeviceClient.list, { partial: true, deep: true }).mockResolvedValue([
    { id: 'ext', name: 'External', ownerUserId: 'owner', transport: 'tcp', connection: { state: 'disconnected' } }
  ])
  expect(await readDeviceShortcutOptions('external')).toEqual([
    { id: 'ext', name: 'External', kind: 'external', description: 'TCP · ext' }
  ])
  expect(orchestratorAppCatalogClient.listApplicationGallery).not.toHaveBeenCalled()
  const row = (id: string) => ({
    id,
    revision: 1,
    schemaVersion: 1 as const,
    createdAt: '',
    updatedAt: '',
    kind: 'device' as const,
    name: id,
    targetName: 'Old name',
    target: { kind: 'managed' as const, targetDeviceId: id }
  })
  vi.mocked(listShortcuts).mockReturnValue([row('gone'), row('other'), row('kept')])
  expect(await readShortcuts('managed', 1)).toEqual([{ ...row('kept'), targetName: 'Renamed device' }])
  expect(orchestratorAutomationsClient.listRunnableOptions).not.toHaveBeenCalled()
  vi.mocked(readFeatureManifest).mockRejectedValue(new Error('offline'))
  expect(await readDeviceShortcutOptions('external')).toEqual([])
  expect(externalDeviceClient.list).toHaveBeenCalledTimes(1)
})

it('keeps offline owned devices readable independently of enrollment or execution permissions', async () => {
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({ ownerUserId: 'owner', permissions: {} })
  vi.mocked(readFeatureManifest, { partial: true, deep: true }).mockResolvedValue({
    features: [{ key: 'feature.external-devices', effective: true }]
  })
  vi.mocked(externalDeviceClient.list, { partial: true, deep: true }).mockResolvedValue([
    { id: 'mine', name: 'Offline phone', ownerUserId: 'owner', transport: 'tcp' },
    { id: 'foreign', name: 'Someone else', ownerUserId: 'other', transport: 'tcp' },
    { id: 'usb', name: 'USB candidate', ownerUserId: 'owner', transport: 'usb' }
  ])
  expect((await readDeviceShortcutOptions('external')).map(item => item.id)).toEqual(['mine'])
  expect(listExternalWorkflowDevices).not.toHaveBeenCalled()
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({
    ownerUserId: 'owner',
    isPlatformAdmin: true,
    permissions: {}
  })
  expect((await readDeviceShortcutOptions('external')).map(item => item.id)).toEqual(['mine', 'foreign', 'usb'])
})

it('requires a current owned external registration for read-only accounts before showing external browsing', async () => {
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({ ownerUserId: 'owner', permissions: {} })
  vi.mocked(readFeatureManifest, { partial: true, deep: true }).mockResolvedValue({
    features: [{ key: 'feature.external-devices', effective: true }]
  })
  vi.mocked(externalDeviceClient.list, { partial: true, deep: true }).mockResolvedValue([
    { id: 'not-mine', ownerUserId: 'other', transport: 'tcp' }
  ])
  expect((await personalShortcutUser()).canBrowseExternal).toBe(false)
  vi.mocked(externalDeviceClient.list).mockRejectedValue(new Error('inventory offline'))
  expect((await personalShortcutUser()).canBrowseExternal).toBe(false)
})
