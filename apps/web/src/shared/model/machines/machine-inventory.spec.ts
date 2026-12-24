import { describe, expect, it } from 'vitest'
import { pagePath } from '@/shared/navigation/path'
import {
  isInventoryChoice,
  matchesInventory,
  readFilters,
  sortInventory,
  type InventoryDevice,
  type InventoryModel
} from './machine-inventory'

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

describe('matchesInventory', () => {
  const machines = [
    machine('build', { name: 'Build server', state: 'running', labels: ['ci', 'linux'] }),
    machine('desktop', { host: 'lab-2', ownerUserId: 'other' }),
    machine('scanner', { kind: 'managed' }),
    machine('orphan', { kind: 'external', ownerUserId: null })
  ]
  const find = (search: string, by = model) =>
    ids(machines.filter(device => matchesInventory(device, by, readFilters(new URLSearchParams(search)), 'me')))
  const everything = ids(machines)

  it('keeps every machine without filters', () => {
    expect(find('')).toEqual(everything)
    expect(find('source=all&status=all&owner=all&host=all&tag=all')).toEqual(everything)
  })
  it.each([
    ['source=vm', ['build', 'desktop']],
    ['source=managed', ['scanner']],
    ['source=external', ['orphan']],
    ['owner=mine', ['build', 'scanner']],
    ['owner=others', ['desktop', 'orphan']],
    ['status=running', ['build']],
    ['host=lab-2', ['desktop']],
    ['tag=linux', ['build']],
    ['q=%20BUILD%20', ['build']],
    ['source=vm&owner=mine&status=stopped', []]
  ])('filters by %s', (search, expected) => {
    expect(find(search)).toEqual(expected)
  })
  it('ignores a kind, state or owner it does not know', () => {
    expect(find('source=toaster')).toEqual(everything)
    expect(find('status=melting')).toEqual(everything)
    expect(find('owner=nobody')).toEqual(everything)
  })
  it('hides a kind without hosts or tags from a host or tag filter', () => {
    expect(find('host=local', plainModel)).toEqual([])
    expect(find('tag=ci', plainModel)).toEqual([])
  })
})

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
  it('puts running machines first, then names', () => {
    expect(sorted('running')).toEqual(['d', 'a', 'b', 'c'])
    expect(sorted('smart')).toEqual(['d', 'a', 'b', 'c'])
  })
  it('puts recently opened machines first and those never opened last', () => {
    expect(sorted('recent', { c: 10, b: 20 })).toEqual(['b', 'c', 'a', 'd'])
  })
})

it('knows the choices of each filter', () => {
  expect(isInventoryChoice('sort', 'recent')).toBe(true)
  expect(isInventoryChoice('sort', 'gallery')).toBe(false)
  expect(isInventoryChoice('view', 'gallery')).toBe(true)
})
