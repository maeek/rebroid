import { defaultZoneId } from '@rebroid/core/contracts/zone-values'
import type { Zone, ZoneMemberKind, ZonePerson } from '@/shared/contracts/zones'

/** While everybody and every agent are in the one zone there is, zones say nothing and no other page names them. */
export const hasOwnZones = (zones: readonly Zone[]) => zones.some(({ id }) => id !== defaultZoneId)

const listOf = { hosts: 'hostIds', users: 'userIds', groups: 'groupIds' } as const satisfies Record<
  ZoneMemberKind,
  keyof Zone
>

/** The zones that hold this agent, account or group by itself. */
export const zoneIdsOf = (zones: readonly Zone[], kind: ZoneMemberKind, memberId: string) =>
  zones.filter(zone => zone[listOf[kind]].includes(memberId)).map(({ id }) => id)

/** The zones after this member was put into these alone, as the orchestrator does it. */
export const placedInZones = (
  zones: readonly Zone[],
  kind: ZoneMemberKind,
  memberId: string,
  zoneIds: readonly string[]
): Zone[] =>
  zones.map(zone => {
    const others = zone[listOf[kind]].filter(id => id !== memberId)
    return { ...zone, [listOf[kind]]: zoneIds.includes(zone.id) ? [...others, memberId] : others }
  })

const isIn = (zone: Zone, { id, groupIds }: ZonePerson) =>
  zone.everyone || zone.userIds.includes(id) || zone.groupIds.some(groupId => groupIds.includes(groupId))

/** The agents on which the zones let this account start machines. */
const startsOn = (zones: readonly Zone[], person: ZonePerson) =>
  new Set(zones.filter(zone => zone.enabled && isIn(zone, person)).flatMap(({ hostIds }) => hostIds))

/** The accounts that can no longer start machines on an agent. */
export type ZoneLoss = { hostId: string; people: ZonePerson[] }

/**
 * What a change of the zones takes away. Administrators and disabled accounts are left out: the first lose nothing and
 * the second could start nothing before.
 */
export const zoneLosses = (
  before: readonly Zone[],
  after: readonly Zone[],
  people: readonly ZonePerson[]
): ZoneLoss[] => {
  const losses = new Map<string, ZonePerson[]>()
  for (const person of people) {
    if (person.administrator || person.disabled) continue
    const kept = startsOn(after, person)
    for (const hostId of startsOn(before, person))
      if (!kept.has(hostId)) losses.set(hostId, [...(losses.get(hostId) ?? []), person])
  }
  return [...losses].map(([hostId, lost]) => ({ hostId, people: lost }))
}
