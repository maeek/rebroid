import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { accountContext } from '@/test/orchestrator-fixtures'
import { orchestratorVirtualMachinesClient as client } from './client'
import { loadConnectableMachines, loadConnectionAccess } from './connection-access'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('./client', () => ({ orchestratorVirtualMachinesClient: { listMachines: vi.fn() } }))

const permissions: PermissionMap = {
  'virtual-machines:view': true,
  'virtual-machines:open-console': true,
  'virtual-machines:control-console': true,
  'virtual-machines:sync-console-clipboard': true,
  'virtual-machines:configure-console': true
}
const turnOn = (...keys: FeatureFlagKey[]) =>
  vi
    .mocked(loadFeatureFlags)
    .mockResolvedValue({ features: keys.map(key => ({ key, effective: true })) } as unknown as Awaited<
      ReturnType<typeof loadFeatureFlags>
    >)
const signIn = (granted: PermissionMap, isPlatformAdmin = false) =>
  vi
    .mocked(getCurrentUserContext)
    .mockResolvedValue(
      accountContext({ ownerUserId: 'anna', isPlatformAdmin, permissions: granted }) as Awaited<
        ReturnType<typeof getCurrentUserContext>
      >
    )

beforeEach(() => {
  vi.resetAllMocks()
  turnOn('feature.virtual-machines', 'feature.remote-desktops')
  signIn(permissions)
  vi.mocked(client.listMachines).mockResolvedValue({
    hosts: [{ hostId: 'lab-1', name: 'Lab' }],
    machines: [
      { hostId: 'lab-1', uuid: 'a', name: 'build', displayName: 'Build server', ownerUserId: 'anna' },
      { hostId: 'gone', uuid: 'b', name: 'test', displayName: null, ownerUserId: 'anna' },
      { hostId: 'lab-1', uuid: 'c', name: 'other', displayName: null, ownerUserId: 'grace' }
    ]
  } as never)
})

describe('loadConnectionAccess', () => {
  it('is empty while remote desktops are off or the account may not use connections', async () => {
    const account = { effectivePermissions: permissions, isPlatformAdmin: false }
    expect(await loadConnectionAccess(account)).toEqual({ use: true, manage: true, typeAddress: false })
    expect(await loadConnectionAccess({ ...account, effectivePermissions: {} })).toBeUndefined()
    turnOn('feature.virtual-machines')
    expect(await loadConnectionAccess(account)).toBeUndefined()
  })
})

describe('loadConnectableMachines', () => {
  const own = [
    { hostId: 'lab-1', hostName: 'Lab', uuid: 'a', name: 'Build server' },
    { hostId: 'gone', hostName: 'gone', uuid: 'b', name: 'test' }
  ]

  it('lists the machines of the account itself, also for an administrator', async () => {
    expect(await loadConnectableMachines()).toEqual(own)
    signIn({}, true)
    expect(await loadConnectableMachines()).toEqual(own)
    expect(client.listMachines).toHaveBeenLastCalledWith({ userId: 'anna', scope: 'all' })
  })

  it('lists none, and asks no host, without the permission or while a feature is off', async () => {
    signIn({ ...permissions, 'virtual-machines:configure-console': false })
    expect(await loadConnectableMachines()).toEqual([])
    signIn(permissions)
    turnOn('feature.remote-desktops')
    expect(await loadConnectableMachines()).toEqual([])
    expect(client.listMachines).not.toHaveBeenCalled()
  })

  it('lists none when the machines cannot be read', async () => {
    vi.mocked(client.listMachines).mockRejectedValue(new Error('unreachable'))
    expect(await loadConnectableMachines()).toEqual([])
  })
})
