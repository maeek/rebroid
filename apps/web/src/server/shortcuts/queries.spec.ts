import { describe, expect, it, vi } from 'vitest'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { listExternalWorkflowDevices } from '@/server/orchestrator/automations/workflow-device-options'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { readFeatureManifest } from '@/server/orchestrator/settings/feature-manifest-cache'
import { listShortcuts } from '@/server/persistence/workflow-shortcuts-repository'
import { shortcutUser } from './access'
import {
  readMachineShortcutOptions,
  readShortcutOptions,
  readShortcuts,
  readWorkflowShortcuts,
  shortcutOptionsFor
} from './queries'
import type { WorkflowShortcut } from '@/shared/contracts/workflow-shortcut'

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

it('offers only workflows for devices to a shortcut of a device page', async () => {
  vi.mocked(requireAutomationUser, { partial: true }).mockResolvedValue({ ownerUserId: 'owner', permissions: {} })
  vi.mocked(readFeatureManifest, { partial: true, deep: true }).mockResolvedValue({
    features: [{ key: 'feature.workflows', effective: true }]
  })
  const workflow = (type: 'android' | 'virtual-machine' | 'docker') => ({
    id: type,
    name: type,
    machineInputs: [{ key: 'machine', type }]
  })
  vi.mocked(orchestratorAutomationsClient.listRunnableOptions).mockResolvedValue([
    workflow('virtual-machine'),
    workflow('android'),
    workflow('docker')
  ])
  expect(await readShortcutOptions('managed')).toEqual({ workflows: [workflow('android')], targets: [], missing: {} })
})

it('reads only the kind of the page and rechecks access and names before applying a preview limit', async () => {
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
  expect(await readMachineShortcutOptions('external')).toEqual({
    machines: [{ target: { kind: 'external', targetDeviceId: 'ext' }, name: 'External', description: 'TCP' }],
    unread: []
  })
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
  expect(await readShortcuts('managed', 1)).toEqual([
    { ...row('kept'), targetName: 'Renamed device', picture: { icon: null } }
  ])
  expect(orchestratorAutomationsClient.listRunnableOptions).not.toHaveBeenCalled()
  vi.mocked(readFeatureManifest).mockRejectedValue(new Error('offline'))
  expect(await readMachineShortcutOptions('external')).toEqual({ machines: [], unread: ['external'] })
  expect(externalDeviceClient.list).toHaveBeenCalledTimes(1)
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

describe('workflow shortcuts by kind of machine', () => {
  const shortcut = (target: WorkflowShortcut['target']): WorkflowShortcut => ({
    id: target.kind,
    revision: 1,
    schemaVersion: 1,
    createdAt: '',
    updatedAt: '',
    name: target.kind,
    targetName: target.kind,
    workflowName: 'Nightly',
    automationId: 'workflow',
    presentation: 'stay-here',
    target
  })
  const stored = [
    shortcut({
      kind: 'managed',
      targetDeviceId: 'app',
      startPolicy: 'require-running',
      profile: { binding: 'current' }
    }),
    shortcut({ kind: 'external', targetDeviceId: 'phone' }),
    shortcut({ kind: 'virtual-machine', hostId: 'lab', uuid: 'a0000000-0000-4000-8000-000000000001' }),
    shortcut({ kind: 'container', name: 'web' })
  ]
  const operator = {
    ownerUserId: 'owner',
    isPlatformAdmin: false,
    permissions: { 'automations:run': true, 'virtual-machines:view': true }
  }
  const administrator = { ...operator, isPlatformAdmin: true }
  const machineFeatures = ['feature.virtual-machines', 'feature.docker'] as const

  const signIn = (account: object, features: readonly string[]) => {
    vi.mocked(getCurrentUserContext).mockResolvedValue(account as never)
    vi.mocked(requireAutomationUser).mockResolvedValue(account as never)
    vi.mocked(readFeatureManifest).mockResolvedValue({
      features: ['feature.workflows', ...features].map(key => ({ key, effective: true }))
    } as never)
    vi.mocked(listShortcuts).mockReturnValue(stored)
  }

  it.each([
    ['a person', operator, machineFeatures, ['managed', 'virtual-machine']],
    ['an administrator', administrator, machineFeatures, ['managed', 'virtual-machine', 'container']],
    ['an administrator without those features', administrator, [], ['managed']],
    [
      'an account that may not see virtual machines',
      { ...operator, permissions: { 'automations:run': true } },
      machineFeatures,
      ['managed']
    ],
    [
      'a token without the scope',
      { ...administrator, tokenId: 'token', scopes: ['workflows:read'] },
      machineFeatures,
      ['managed']
    ],
    [
      'a token with the scope',
      { ...administrator, tokenId: 'token', scopes: ['virtual-machines:use'] },
      machineFeatures,
      ['managed', 'virtual-machine']
    ]
  ])('shows %s what it can use, also while external devices are off', async (_, account, features, kinds) => {
    signIn(account, features)
    expect((await readShortcuts('all')).map(item => item.id)).toEqual(kinds)
    expect((await readWorkflowShortcuts()).map(item => item.id)).toEqual(kinds)
    expect(listShortcuts).toHaveBeenLastCalledWith('owner', 'all')
  })
})
