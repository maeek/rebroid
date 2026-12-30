import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PublicActionError } from '@/server/errors/public-action-error'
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

it('returns nothing for an empty term and rejects overly long terms', async () => {
  await expect(search('q=%20')).resolves.toEqual({ items: [], partial: false })
  await expect(search(`q=${'a'.repeat(201)}`)).rejects.toMatchObject({ code: 'validation', status: 400 })
  expect(mocks.devices).not.toHaveBeenCalled()
})

it('searches managed and external devices and workflows the account may manage', async () => {
  const result = await search('q=scan')

  expect(result.partial).toBe(false)
  expect(result.items.map(item => [item.area, item.title])).toEqual(
    expect.arrayContaining([
      ['Devices', 'Scanner'],
      ['Devices', 'Scanner phone'],
      ['Workflows', 'Scan shelves']
    ])
  )
  expect(mocks.apks).not.toHaveBeenCalled()
})

it('skips gated features and treats forbidden sources as empty', async () => {
  mocks.features.mockResolvedValue({ features: [{ key: 'feature.android', effective: true }] })
  mocks.devices.mockRejectedValue(new PublicActionError('Forbidden.', { code: 'forbidden', status: 403 }))

  await expect(search('q=scan')).resolves.toMatchObject({ items: [], partial: false })
  expect(mocks.external).not.toHaveBeenCalled()
  expect(mocks.workflows).not.toHaveBeenCalled()
})

it.each([
  ['lost session', new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })],
  ['lost session at the orchestrator', new OrchestratorRequestError('Unauthenticated.', 401)]
])('fails as a whole when one source reports a %s', async (_name, error) => {
  mocks.workflows.mockRejectedValue(error)

  await expect(search('q=scan')).rejects.toBe(error)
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

it('finds APKs only while Android is on', async () => {
  mocks.user.mockResolvedValue({ ownerUserId: 'operator', permissions: { 'applications:create': true } })
  mocks.apks.mockResolvedValue([{ id: 'apk', originalName: 'scanner.apk', displayName: 'Scanner', sha256: 'abc' }])
  const areas = async () => (await search('q=scan&exclude=Devices')).items.map(item => item.area)

  expect(await areas()).toEqual(['APK library'])
  mocks.apks.mockClear()
  mocks.features.mockResolvedValue({ features: [{ key: 'feature.android', effective: false }] })
  expect(await areas()).toEqual([])
  expect(mocks.apks).not.toHaveBeenCalled()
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

it('marks the result partial when feature flags cannot load and rethrows lost sessions', async () => {
  mocks.features.mockResolvedValue(null)
  await expect(search('q=scan&refine=1')).resolves.toMatchObject({ partial: true })

  mocks.devices.mockRejectedValue(new OrchestratorRequestError('Unauthenticated.', 401))
  await expect(search('q=scan')).rejects.toMatchObject({ status: 401 })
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

  it.each(['scan server', 'ubuntu', 'lab host'])('finds a machine by "%s"', async term => {
    const { items, partial } = await search(`q=${encodeURIComponent(term)}`)
    expect(partial).toBe(false)
    expect(items).toEqual([
      expect.objectContaining({
        area: 'Virtual machines',
        title: 'Scan server',
        href: '/machines/vm/lab/uuid-1',
        detail: expect.stringContaining('Running')
      })
    ])
    expect(mocks.virtualMachines).toHaveBeenCalledWith({ userId: 'operator', scope: 'owner' })
  })

  it('does not read them without the permission or while the feature is off', async () => {
    mocks.features.mockResolvedValue({ features: [{ key: 'feature.android', effective: true }] })
    await expect(search('q=scan')).resolves.toMatchObject({ partial: false, items: [{ title: 'Scanner' }] })

    mocks.user.mockResolvedValue({ ownerUserId: 'operator', isPlatformAdmin: false, permissions: {} })
    await expect(search('q=scan')).resolves.toMatchObject({ partial: false, items: [{ title: 'Scanner' }] })
    expect(mocks.virtualMachines).not.toHaveBeenCalled()
  })

  it('keeps the other results and calls them partial when the machines cannot be read', async () => {
    mocks.virtualMachines.mockRejectedValue(new OrchestratorRequestError('Unavailable.', 503))
    expect(await titles('q=scan')).toEqual(['Scanner'])
    expect((await search('q=scan')).partial).toBe(true)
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
