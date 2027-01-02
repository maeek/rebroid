import { expect, it } from 'vitest'
import { placedInZones, zoneIdsOf, zoneLosses } from './zone-access'
import type { Zone, ZonePerson } from '@/shared/contracts/zones'

const zone = (id: string, members: Partial<Zone>): Zone => ({
  id,
  name: id,
  enabled: true,
  hostIds: [],
  everyone: false,
  userIds: [],
  groupIds: [],
  ...members
})
const person = (id: string, overrides: Partial<ZonePerson> = {}): ZonePerson => ({
  id,
  name: id,
  username: id,
  groupIds: [],
  administrator: false,
  disabled: false,
  ...overrides
})
const named = (losses: ReturnType<typeof zoneLosses>) =>
  losses.map(({ hostId, people }) => [hostId, people.map(({ id }) => id)])

const zones = [
  zone('default', { everyone: true, hostIds: ['local'] }),
  zone('lab', { hostIds: ['lab-1', 'shared'], groupIds: ['testers'], userIds: ['ben'] }),
  zone('office', { hostIds: ['shared'], userIds: ['anna'] })
]
const people = [
  person('anna', { groupIds: ['testers'] }),
  person('ben'),
  person('root', { groupIds: ['testers'], administrator: true }),
  person('gone', { groupIds: ['testers'], disabled: true })
]

it('names only who has no other zone with the agent', () => {
  const after = zones.map(each => (each.id === 'lab' ? { ...each, enabled: false } : each))
  expect(named(zoneLosses(zones, after, people))).toEqual([
    ['lab-1', ['anna', 'ben']],
    ['shared', ['ben']]
  ])
})

it('counts a zone that was off already as no loss', () => {
  const off = zones.map(each => (each.id === 'lab' ? { ...each, enabled: false } : each))
  expect(zoneLosses(off, off.slice(0, 1), [person('ben')])).toEqual([])
})

it('puts a member into the chosen zones and takes it out of the others', () => {
  const after = placedInZones(zones, 'hosts', 'shared', ['default'])
  expect(zoneIdsOf(after, 'hosts', 'shared')).toEqual(['default'])
  expect(zoneIdsOf(after, 'hosts', 'lab-1')).toEqual(['lab'])
  expect(zoneLosses(zones, after, people)).toEqual([])
})
