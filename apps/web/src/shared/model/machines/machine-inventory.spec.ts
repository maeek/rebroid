import { describe, expect, it } from 'vitest'
import { pagePath } from '@/shared/navigation/path'
import { sortInventory, type InventoryDevice, type InventoryModel } from './machine-inventory'

type Machine = InventoryDevice & { state: string; host: string; labels: string[] }

const machine = (id: string, overrides: Partial<Machine> = {}): Machine => ({
  kind: 'vm',
  id,
  name: id,
  ownerUserId: 'me',
  state: 'stopped',
  host: 'local',
  labels: [],
  ...overrides
})
const plainModel: InventoryModel<Machine> = {
  href: () => pagePath('/machines'),
  running: ({ state }) => state === 'running',
  matchesStatus: ({ state }, status) => state === status,
  matchesSearch: ({ name }, search) => name.toLocaleLowerCase().includes(search),
  artwork: () => {
    throw new Error('Matching and sorting need no artwork.')
  },
  keywords: () => []
}
const model: InventoryModel<Machine> = {
  ...plainModel,
  hostId: ({ host }) => host,
  tags: ({ labels }) => labels
}
const ids = (machines: readonly Machine[]) => machines.map(({ id }) => id)

describe('sortInventory', () => {
  const machines = [
    machine('c', { name: 'device 10' }),
    machine('d', { name: 'Device 2', state: 'running' }),
    machine('b', { name: 'alpha' }),
    machine('a', { name: 'alpha' })
  ]
  const sorted = (sort: string, openedAt: Record<string, number> = {}) =>
    ids(sortInventory(machines, sort, openedAt, device => model.running(device)))

  it('sorts names by their numbers, and the same name by id', () => {
    expect(sorted('name')).toEqual(['a', 'b', 'd', 'c'])
    expect(sorted('descending')).toEqual(['c', 'd', 'b', 'a'])
  })
  it('puts recently opened machines first and those never opened last', () => {
    expect(sorted('recent', { c: 10, b: 20 })).toEqual(['b', 'c', 'a', 'd'])
  })
})
