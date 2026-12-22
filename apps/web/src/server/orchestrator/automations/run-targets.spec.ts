import { beforeEach, expect, it, vi } from 'vitest'
import { shortcutUser } from '@/server/shortcuts/access'
import { shortcutOptionsFor } from '@/server/shortcuts/queries'
import { orchestratorVirtualMachinesClient } from '../virtual-machines/client'
import { readWorkflowRunTargets } from './run-targets'

vi.mock('@/server/shortcuts/access', () => ({ shortcutUser: vi.fn() }))
vi.mock('@/server/shortcuts/queries', () => ({ shortcutOptionsFor: vi.fn() }))
vi.mock('../virtual-machines/client', () => ({ orchestratorVirtualMachinesClient: { listMachines: vi.fn() } }))
vi.mock('../features', () => ({
  readWhileOn: (key: string, read: () => unknown, off: unknown) => (offFeatures.has(key) ? off : read())
}))

const offFeatures = new Set<string>()
const device = { kind: 'managed' as const, id: 'phone', name: 'Shop phone' }

const signIn = (isPlatformAdmin: boolean) =>
  vi.mocked(shortcutUser, { partial: true }).mockResolvedValue({
    ownerUserId: 'owner',
    isPlatformAdmin,
    permissions: { 'virtual-machines:view': true }
  })

const names = async () => (await readWorkflowRunTargets()).targets.map(({ name, unowned }) => [name, unowned ?? false])

beforeEach(() => {
  vi.clearAllMocks()
  offFeatures.clear()
  vi.mocked(shortcutOptionsFor).mockResolvedValue({ canBrowseExternal: false, workflows: [], targets: [device] })
  const machine = { hostId: 'lab', displayName: null, icon: null, osIcon: null }
  vi.mocked(orchestratorVirtualMachinesClient.listMachines, { partial: true, deep: true }).mockResolvedValue({
    hosts: [{ hostId: 'lab', name: 'Lab host' }],
    machines: [
      { ...machine, uuid: 'free', name: 'nobody', ownerUserId: null },
      { ...machine, uuid: 'mine', name: 'mine', ownerUserId: 'owner' },
      { ...machine, uuid: 'theirs', name: 'theirs', ownerUserId: 'other' }
    ]
  })
})

it("offers the account's own virtual machines after its devices", async () => {
  signIn(false)
  expect(await names()).toEqual([
    ['Shop phone', false],
    ['mine', false]
  ])
  expect(orchestratorVirtualMachinesClient.listMachines).toHaveBeenCalledWith({ userId: 'owner', scope: 'owner' })
  expect((await readWorkflowRunTargets()).targets[1]).toMatchObject({
    hostId: 'lab',
    id: 'mine',
    description: 'Lab host'
  })
})

it('adds machines without an owner for administrators, never those of somebody else', async () => {
  signIn(true)
  expect(await names()).toEqual([
    ['Shop phone', false],
    ['mine', false],
    ['nobody', true]
  ])
})

it('offers devices alone while virtual machines are off', async () => {
  signIn(true)
  offFeatures.add('feature.virtual-machines')
  expect(await names()).toEqual([['Shop phone', false]])
})

it('offers devices and says so when the virtual machines cannot be read', async () => {
  signIn(true)
  vi.mocked(orchestratorVirtualMachinesClient.listMachines).mockRejectedValue(new Error('vm read failed'))
  expect(await readWorkflowRunTargets()).toEqual({ workflows: [], targets: [device], virtualMachinesUnavailable: true })
})
