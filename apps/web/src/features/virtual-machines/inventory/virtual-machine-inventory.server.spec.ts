import { beforeEach, expect, it, vi } from 'vitest'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { orchestratorVirtualMachinesClient } from '@/server/orchestrator/virtual-machines/client'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { loadVirtualMachineInventory } from './virtual-machine-inventory.server'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/client', () => ({
  orchestratorVirtualMachinesClient: { listMachines: vi.fn() }
}))
vi.mock('@/server/users/owner-display-names', () => ({ getVisibleOwnerDisplayNames: vi.fn() }))

type User = Parameters<typeof loadVirtualMachineInventory>[0]
const account = (isPlatformAdmin: boolean) =>
  ({ ownerUserId: 'anna', isPlatformAdmin, permissions: {} }) as unknown as User
const list = vi.mocked(orchestratorVirtualMachinesClient.listMachines)
const machines = [{ ownerUserId: 'jan' }, { ownerUserId: 'anna' }, { ownerUserId: null }]

beforeEach(() => {
  vi.mocked(loadFeatureFlags).mockResolvedValue({
    features: [{ key: 'feature.virtual-machines', effective: true }]
  } as never)
  vi.mocked(getVisibleOwnerDisplayNames).mockReturnValue(new Map([['jan', 'Jan']]))
  list.mockReset().mockResolvedValue({ machines } as never)
})

it('says when it read the machines, and asks only for the names of other owners', async () => {
  const before = Date.now()
  const inventory = await loadVirtualMachineInventory(account(true))
  expect(inventory).toMatchObject({ status: 'ready', list: { machines }, ownerNames: { jan: 'Jan' } })
  expect(inventory.status === 'ready' && inventory.loadedAt).toBeGreaterThanOrEqual(before)
  expect(getVisibleOwnerDisplayNames).toHaveBeenCalledWith(expect.anything(), ['jan'])
  expect(list).toHaveBeenCalledWith({ userId: 'anna', scope: 'all' })
})

it('says nothing to an account without access', async () => {
  expect(await loadVirtualMachineInventory(account(false))).toEqual({ status: 'hidden' })
  expect(loadFeatureFlags).not.toHaveBeenCalled()
})

it('is unavailable when the machines could not be read', async () => {
  list.mockRejectedValue(new Error('unreachable'))
  const inventory = await loadVirtualMachineInventory(account(true))
  expect(inventory).toEqual({ status: 'unavailable', abilities: expect.objectContaining({ view: true }) })
})
