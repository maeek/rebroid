import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { searchWorkspace } from './workspace-search'

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  features: vi.fn(),
  devices: vi.fn(),
  external: vi.fn(),
  virtualMachines: vi.fn(),
  apks: vi.fn(),
  workflows: vi.fn()
}))
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { loadMessages } = await import('@/i18n/load-messages')
  return {
    getTranslations: (namespace?: string) =>
      Promise.resolve(createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: namespace as never }))
  }
})
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: mocks.user }))
vi.mock('@/server/orchestrator/settings/feature-manifest-cache', () => ({ readFeatureManifest: mocks.features }))
vi.mock('@/server/orchestrator/applications/application-gallery-query', () => ({
  listApplicationGallery: mocks.devices
}))
vi.mock('@/server/orchestrator/external-devices/operations', () => ({ loadExternalDeviceInventory: mocks.external }))
vi.mock('@/server/orchestrator/virtual-machines/client', () => ({
  orchestratorVirtualMachinesClient: { listMachines: mocks.virtualMachines }
}))
vi.mock('@/server/orchestrator/applications/apk-client', () => ({
  orchestratorApkUploadsClient: { listChoices: mocks.apks }
}))
vi.mock('@/server/orchestrator/automations/client', () => ({
  orchestratorAutomationsClient: { listOptions: mocks.workflows }
}))

const search = (query: string) => searchWorkspace(new URLSearchParams(query))

beforeEach(() => {
  mocks.user.mockResolvedValue({ ownerUserId: 'operator', permissions: { 'automations:manage': true } })
  mocks.features.mockResolvedValue({
    features: [
      { key: 'feature.android', effective: true },
      { key: 'feature.workflows', effective: true },
      { key: 'feature.external-devices', effective: true }
    ]
  })
  mocks.devices.mockResolvedValue([
    {
      id: 'scanner',
      name: 'Scanner',
      status: 'running',
      lifecycleStage: null,
      apkLabel: 'Scanner app',
      apkPackageName: 'app.scanner',
      ownerDisplayName: 'Operator'
    }
  ])
  mocks.external.mockResolvedValue({
    devices: [{ id: 'phone', name: 'Scanner phone', connection: { state: 'connected' } }]
  })
  mocks.workflows.mockResolvedValue([
    { id: 'scan', name: 'Scan shelves', description: '', tags: [{ name: 'scanner' }] }
  ])
})

it.each([403, 404])('leaves out a source that answers %i without calling the result partial', async status => {
  mocks.external.mockRejectedValue(new OrchestratorRequestError('Refused.', status))

  const result = await search('q=scan')
  expect(result.partial).toBe(false)
  expect(result.items.map(item => item.title).toSorted()).toEqual(['Scan shelves', 'Scanner'])
})

it.each([
  ['unavailable', new OrchestratorRequestError('Unavailable.', 503)],
  ['broken', new Error('Broken.')]
])('keeps the other results and calls them partial when one source is %s', async (_name, error) => {
  mocks.external.mockRejectedValue(error)

  const result = await search('q=scan&refine=1')
  expect(result.partial).toBe(true)
  expect(result.refinement).toBeUndefined()
  expect(result.items.map(item => item.title).toSorted()).toEqual(['Scan shelves', 'Scanner'])
})

it('does not read an excluded area or one the account may not use', async () => {
  await expect(search('q=scan&exclude=Workflows')).resolves.toMatchObject({ partial: false })
  expect(mocks.workflows).not.toHaveBeenCalled()

  mocks.user.mockResolvedValue({ ownerUserId: 'viewer', permissions: {} })
  mocks.devices.mockClear()
  mocks.external.mockClear()
  mocks.features.mockResolvedValue(null)
  await expect(search('q=scan&exclude=Devices')).resolves.toEqual({ items: [], partial: false })
  for (const read of [mocks.devices, mocks.external, mocks.apks, mocks.workflows]) expect(read).not.toHaveBeenCalled()
})

it.each([
  [false, '/registry/apks/upload'],
  [true, '/registry/apks/sha256%3Aabc']
])('links an APK to the row of the list that the account sees (reviewer %s)', async (reviews, href) => {
  mocks.user.mockResolvedValue({
    ownerUserId: 'operator',
    permissions: { 'applications:create': true, 'apks:review': reviews }
  })
  mocks.apks.mockResolvedValue([{ id: 'upload', originalName: 'scanner.apk', displayName: 'Scanner', sha256: 'abc' }])
  expect((await search('q=scan&exclude=Devices')).items.map(item => item.href)).toEqual([href])
})

describe('virtual machines', () => {
  const host = { hostId: 'lab', name: 'Lab host', state: 'connected', available: true, stale: false }
  const machine = {
    hostId: 'lab',
    uuid: 'uuid-1',
    name: 'vm-1',
    displayName: 'Scan server',
    state: 'running',
    stateReason: 'booted',
    icon: null,
    osIcon: 'ubuntu',
    ownerUserId: 'operator',
    tags: [],
    note: ''
  }
  const titles = async (query: string) => (await search(query)).items.map(item => item.title).toSorted()

  beforeEach(() => {
    mocks.user.mockResolvedValue({
      ownerUserId: 'operator',
      isPlatformAdmin: false,
      permissions: { 'virtual-machines:view': true }
    })
    mocks.features.mockResolvedValue({
      features: [
        { key: 'feature.android', effective: true },
        { key: 'feature.virtual-machines', effective: true }
      ]
    })
    mocks.virtualMachines.mockResolvedValue({ hosts: [host], machines: [machine] })
  })

  it('does not read them without the permission or while the feature is off', async () => {
    mocks.features.mockResolvedValue({ features: [{ key: 'feature.android', effective: true }] })
    await expect(search('q=scan')).resolves.toMatchObject({ partial: false, items: [{ title: 'Scanner' }] })

    mocks.user.mockResolvedValue({ ownerUserId: 'operator', isPlatformAdmin: false, permissions: {} })
    await expect(search('q=scan')).resolves.toMatchObject({ partial: false, items: [{ title: 'Scanner' }] })
    expect(mocks.virtualMachines).not.toHaveBeenCalled()
  })

  it('keeps the last known machines of an unreachable host in a partial result', async () => {
    mocks.virtualMachines.mockResolvedValue({
      hosts: [{ ...host, state: 'unreachable', stale: true }],
      machines: [machine]
    })
    expect(await titles('q=scan')).toEqual(['Scan server', 'Scanner'])
    const result = await search('q=scan&refine=1')
    expect(result.partial).toBe(true)
    expect(result.refinement).toBeUndefined()
  })
})
