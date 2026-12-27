import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getStoredAppIcon } from '@/server/app-icons/store'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { orchestratorVirtualMachinesClient } from '@/server/orchestrator/virtual-machines/client'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { getWebSettings } from '@/server/web-settings/store'
import { listRecentlyOpenedApps, listVisibleRecentApps } from './service'
import { listDismissedRecentAppIds, listStoredRecentApps } from './store'
import type { AndroidApplicationSummary } from '@/shared/contracts/application'

vi.mock('@/server/app-icons/store', () => ({ getStoredAppIcon: vi.fn() }))
vi.mock('@/server/orchestrator/applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { listApplicationNavigation: vi.fn() }
}))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/external-devices/client', () => ({ externalDeviceClient: { list: vi.fn() } }))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('@/server/orchestrator/remote-desktops/client', () => ({ remoteDesktopsClient: { list: vi.fn() } }))
vi.mock('@/server/orchestrator/virtual-machines/client', () => ({
  orchestratorVirtualMachinesClient: { listMachines: vi.fn() }
}))
vi.mock('@/server/users/owner-display-names', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/users/owner-display-names')>()),
  getVisibleOwnerDisplayNames: vi.fn()
}))
vi.mock('@/server/web-settings/store', () => ({ getWebSettings: vi.fn() }))
vi.mock('./store', () => ({ listStoredRecentApps: vi.fn(), listDismissedRecentAppIds: vi.fn() }))

const summary = (id: string, currentStatus: AndroidApplicationSummary['currentStatus'] = 'stopped') =>
  ({ id, name: `App ${id}`, currentStatus, detail: null, displaySize: null }) as AndroidApplicationSummary & {
    displaySize: null
  }

beforeEach(() => {
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'signed-in-user',
    isPlatformAdmin: false,
    permissions: {},
    quotas: {}
  } as Awaited<ReturnType<typeof getCurrentUserContext>>)
  vi.mocked(getStoredAppIcon).mockResolvedValue(null)
  vi.mocked(listDismissedRecentAppIds).mockReturnValue(new Set())
  vi.mocked(getVisibleOwnerDisplayNames).mockReturnValue(new Map())
  vi.mocked(listStoredRecentApps).mockReturnValue([
    { id: 'older', openedAt: 100 },
    { id: 'inaccessible', openedAt: 400 },
    { id: 'newest', openedAt: 300 }
  ])
  vi.mocked(orchestratorAppCatalogClient.listApplicationNavigation).mockResolvedValue([
    summary('older'),
    summary('newest'),
    summary('unvisited', 'running')
  ])
})

const androidOnly = {
  revision: 1,
  features: [{ key: 'feature.android', effective: true }]
} as unknown as Awaited<ReturnType<typeof loadFeatureFlags>>

describe('authorized recent application reads', () => {
  it('leaves the device catalog alone while Android is off', async () => {
    vi.mocked(loadFeatureFlags).mockResolvedValue({ revision: 1, features: [] })
    expect(await listRecentlyOpenedApps()).toEqual([])
    expect(orchestratorAppCatalogClient.listApplicationNavigation).not.toHaveBeenCalled()
  })

  it('skips external recent inventory while the feature is disabled', async () => {
    vi.stubEnv('EXTERNAL_ADB_BROKER_SECRET', 'test-broker-secret')
    try {
      const user = await getCurrentUserContext()
      vi.mocked(getCurrentUserContext).mockResolvedValue({ ...user, permissions: { 'devices:use-external': true } })
      vi.mocked(loadFeatureFlags).mockResolvedValue(androidOnly)

      expect((await listRecentlyOpenedApps()).map(app => app.id)).toEqual(['newest', 'older'])
      expect(externalDeviceClient.list).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('authenticates before reading history, application metadata, or icons', async () => {
    vi.mocked(getCurrentUserContext).mockRejectedValue(new Error('Unauthorized'))

    await expect(listRecentlyOpenedApps()).rejects.toThrow('Unauthorized')

    expect(listStoredRecentApps).not.toHaveBeenCalled()
    expect(orchestratorAppCatalogClient.listApplicationNavigation).not.toHaveBeenCalled()
    expect(getStoredAppIcon).not.toHaveBeenCalled()
  })

  it('uses the signed-in owner scope and only enriches visible visited applications', async () => {
    const apps = await listRecentlyOpenedApps()

    expect(listStoredRecentApps).toHaveBeenCalledWith('signed-in-user')
    expect(orchestratorAppCatalogClient.listApplicationNavigation).toHaveBeenCalledExactlyOnceWith({
      ownerUserId: 'signed-in-user',
      applicationIds: ['older', 'inaccessible', 'newest'],
      includeRunning: false
    })
    expect(apps.map(app => app.id)).toEqual(['newest', 'older'])
    expect(vi.mocked(getStoredAppIcon).mock.calls.map(([id]) => id)).toEqual(['newest', 'older'])
  })

  it('skips the upstream inventory when there are no recent visits', async () => {
    vi.mocked(listStoredRecentApps).mockReturnValue([])

    await expect(listRecentlyOpenedApps()).resolves.toEqual([])

    expect(orchestratorAppCatalogClient.listApplicationNavigation).not.toHaveBeenCalled()
    expect(getVisibleOwnerDisplayNames).not.toHaveBeenCalled()
  })

  it('provides gallery ownership and clone access for other owners in personal visit order', async () => {
    const user = await getCurrentUserContext()
    vi.mocked(getCurrentUserContext).mockResolvedValue({
      ...user,
      isPlatformAdmin: true,
      permissions: { 'applications:create': true }
    })
    vi.mocked(getVisibleOwnerDisplayNames).mockReturnValue(new Map([['another-user', 'Operations']]))
    vi.mocked(orchestratorAppCatalogClient.listApplicationNavigation).mockResolvedValue([
      { ...summary('older'), ownerUserId: 'signed-in-user' },
      { ...summary('newest', 'error'), ownerUserId: 'another-user' },
      summary('unvisited', 'running')
    ])

    expect(await listRecentlyOpenedApps()).toMatchObject([
      { id: 'newest', ownerDisplayName: 'Operations', canClone: true, canStart: false, statusLabel: 'Error' },
      { id: 'older', ownerDisplayName: null, canClone: false }
    ])
    expect(orchestratorAppCatalogClient.listApplicationNavigation).toHaveBeenCalledWith({
      applicationIds: ['older', 'inaccessible', 'newest'],
      includeRunning: false
    })
    expect(getVisibleOwnerDisplayNames).toHaveBeenCalledWith(expect.objectContaining({ isPlatformAdmin: true }), [
      'another-user'
    ])
    expect(listStoredRecentApps).toHaveBeenCalledWith('signed-in-user')
  })

  it('keeps the sidebar running-first selection distinct from overview visit order', async () => {
    expect((await listVisibleRecentApps()).map(app => app.id)).toEqual(['unvisited', 'newest', 'older'])
    expect(orchestratorAppCatalogClient.listApplicationNavigation).toHaveBeenLastCalledWith({
      ownerUserId: 'signed-in-user',
      applicationIds: ['older', 'inaccessible', 'newest'],
      includeRunning: true,
      excludeIds: [],
      runningLimit: 5,
      locale: Intl.Collator().resolvedOptions().locale
    })
    expect((await listRecentlyOpenedApps()).map(app => app.id)).toEqual(['newest', 'older'])
  })

  it('grants snapshot access only to the owner with screenshot permission', async () => {
    const user = await getCurrentUserContext()
    vi.mocked(getCurrentUserContext).mockResolvedValue({
      ...user,
      isPlatformAdmin: true,
      permissions: { 'applications:capture-screenshot': true }
    })
    vi.mocked(orchestratorAppCatalogClient.listApplicationNavigation).mockResolvedValue([
      { ...summary('older', 'running'), ownerUserId: user.ownerUserId },
      { ...summary('newest', 'running'), ownerUserId: 'another-user' }
    ])
    expect(await listRecentlyOpenedApps()).toMatchObject([
      { id: 'newest', canViewSnapshot: false },
      { id: 'older', canViewSnapshot: true }
    ])

    vi.mocked(getCurrentUserContext).mockResolvedValue(user)
    expect(await listVisibleRecentApps()).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'older', canViewSnapshot: false })])
    )
  })

  it('says who may delete a device, and whether its saved data goes with it', async () => {
    const user = await getCurrentUserContext()
    expect(await listRecentlyOpenedApps()).toMatchObject([
      { id: 'newest', canDelete: false, deleteRemovesData: false },
      { id: 'older', canDelete: false }
    ])
    expect(getWebSettings).not.toHaveBeenCalled()

    vi.mocked(getWebSettings).mockResolvedValue({ removeDataOnDelete: true } as never)
    vi.mocked(getCurrentUserContext).mockResolvedValue({ ...user, permissions: { 'applications:delete': true } })
    expect((await listRecentlyOpenedApps())[0]).toMatchObject({ canDelete: true, deleteRemovesData: true })
  })

  it('omits dismissed running apps and restricts power actions to owned apps', async () => {
    const user = await getCurrentUserContext()
    vi.mocked(getCurrentUserContext).mockResolvedValue({
      ...user,
      isPlatformAdmin: true,
      permissions: { 'applications:start': true, 'applications:stop': true, 'applications:create': true }
    })
    vi.mocked(listDismissedRecentAppIds).mockReturnValue(new Set(['unvisited']))
    vi.mocked(getVisibleOwnerDisplayNames).mockReturnValue(new Map([['another-user', 'Operations']]))
    vi.mocked(orchestratorAppCatalogClient.listApplicationNavigation).mockResolvedValue([
      { ...summary('older'), ownerUserId: 'signed-in-user' },
      { ...summary('newest'), ownerUserId: 'another-user' },
      summary('unvisited', 'running')
    ])
    expect(await listVisibleRecentApps()).toMatchObject([
      { id: 'newest', ownerDisplayName: 'Operations', canStart: false, canStop: false, canClone: true },
      { id: 'older', ownerDisplayName: null, canStart: true, canStop: true, canClone: false }
    ])
  })
})

describe('recent virtual machines', () => {
  const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
  const machine = {
    hostId: 'lab-2',
    uuid,
    name: 'ci-runner',
    state: 'running',
    stateReason: 'booted',
    ownerUserId: 'signed-in-user',
    displayName: 'Build server',
    icon: 'ubuntu',
    tags: [],
    note: ''
  } as unknown as Awaited<ReturnType<typeof orchestratorVirtualMachinesClient.listMachines>>['machines'][number]
  const host = { hostId: 'lab-2', name: 'Lab 2', kind: 'agent', state: 'connected', available: true, stale: false }

  beforeEach(async () => {
    const user = await getCurrentUserContext()
    vi.mocked(getCurrentUserContext).mockResolvedValue({
      ...user,
      permissions: { 'virtual-machines:view': true, 'virtual-machines:open-console': true }
    })
    vi.mocked(loadFeatureFlags).mockResolvedValue({
      revision: 1,
      features: [
        { key: 'feature.android', effective: true },
        { key: 'feature.virtual-machines', effective: true }
      ]
    } as unknown as Awaited<ReturnType<typeof loadFeatureFlags>>)
    vi.mocked(listStoredRecentApps).mockReturnValue([
      { id: 'older', openedAt: 100 },
      { id: `vm:lab-2:${uuid}`, openedAt: 200 },
      { id: 'vm:lab-2:6f2c5d1a-3b8e-4c47-9a10-000000000000', openedAt: 150 }
    ])
    vi.mocked(orchestratorVirtualMachinesClient.listMachines).mockResolvedValue({
      hosts: [host],
      machines: [machine]
    } as unknown as Awaited<ReturnType<typeof orchestratorVirtualMachinesClient.listMachines>>)
  })

  it('lists machines the user can still see among the recent ones, in visit order, with their record', async () => {
    const apps = await listRecentlyOpenedApps()
    expect(apps.map(app => app.id)).toEqual([`vm:lab-2:${uuid}`, 'older'])
    expect(apps[0]).toMatchObject({
      name: 'Build server',
      href: `/machines/vm/lab-2/${uuid}`,
      status: 'running',
      vm: { hostId: 'lab-2', hostName: 'Lab 2', icon: 'ubuntu', state: 'running', stale: false, canViewScreen: true },
      machine: { kind: 'vm', target: { host }, abilities: { view: true, openConsole: true, delete: false } }
    })
    expect(orchestratorVirtualMachinesClient.listMachines).toHaveBeenCalledWith({
      userId: 'signed-in-user',
      scope: 'owner'
    })
  })

  it('keeps machine ids away from the device catalog', async () => {
    vi.mocked(listStoredRecentApps).mockReturnValue([
      { id: 'older', openedAt: 100 },
      { id: `vm:lab-2:${uuid}`, openedAt: 200 },
      { id: 'remote:desktop-1', openedAt: 300 },
      { id: 'container:workspace-1', openedAt: 400 }
    ])
    await listRecentlyOpenedApps()
    expect(orchestratorAppCatalogClient.listApplicationNavigation).toHaveBeenCalledExactlyOnceWith({
      ownerUserId: 'signed-in-user',
      applicationIds: ['older'],
      includeRunning: false
    })
  })

  it('shows a machine without asking the device catalog when it is the only visit', async () => {
    vi.mocked(listStoredRecentApps).mockReturnValue([{ id: `vm:lab-2:${uuid}`, openedAt: 200 }])
    expect((await listRecentlyOpenedApps()).map(app => app.id)).toEqual([`vm:lab-2:${uuid}`])
    expect(orchestratorAppCatalogClient.listApplicationNavigation).not.toHaveBeenCalled()
  })

  it('leaves machines out without the permission, with the feature off, and when the read fails', async () => {
    const user = await getCurrentUserContext()
    vi.mocked(getCurrentUserContext).mockResolvedValueOnce({ ...user, permissions: {} })
    expect((await listRecentlyOpenedApps()).map(app => app.id)).toEqual(['older'])
    vi.mocked(loadFeatureFlags).mockResolvedValue(androidOnly)
    expect((await listRecentlyOpenedApps()).map(app => app.id)).toEqual(['older'])
    vi.mocked(orchestratorVirtualMachinesClient.listMachines).mockRejectedValueOnce(new Error('down'))
    expect((await listRecentlyOpenedApps()).map(app => app.id)).toEqual(['older'])
  })

  it('marks machines of a stale host and leaves out unowned ones', async () => {
    vi.mocked(orchestratorVirtualMachinesClient.listMachines).mockResolvedValue({
      hosts: [{ ...host, stale: true }],
      machines: [machine]
    } as unknown as Awaited<ReturnType<typeof orchestratorVirtualMachinesClient.listMachines>>)
    expect((await listRecentlyOpenedApps())[0].vm?.stale).toBe(true)
    vi.mocked(orchestratorVirtualMachinesClient.listMachines).mockResolvedValue({
      hosts: [host],
      machines: [{ ...machine, ownerUserId: null }]
    } as unknown as Awaited<ReturnType<typeof orchestratorVirtualMachinesClient.listMachines>>)
    expect((await listRecentlyOpenedApps()).map(app => app.id)).toEqual(['older'])
  })
})
