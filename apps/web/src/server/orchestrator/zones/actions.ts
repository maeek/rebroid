'use server'

import { accountIdSchema } from '@rebroid/core/contracts/accounts'
import { zoneMemberKinds } from '@rebroid/core/contracts/zone-values'
import { createZoneSchema, placeInZonesSchema, updateZoneSchema, zoneIdSchema } from '@rebroid/core/contracts/zones'
import { z } from 'zod'
import { serverAction } from '@/server/actions/server-action'
import { auditActorLabel, type AuditActor } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { PublicActionError } from '@/server/errors/public-action-error'
import { zonesClient } from './client'
import { authorizeZones, readZone, readZoneHosts, readZoneMembers } from './reads'
import type { Zone } from '@/shared/contracts/zones'

const recordZoneEvent = (
  admin: AuditActor,
  action: 'create' | 'update' | 'delete' | 'assign',
  resource: { id?: string; name?: string },
  details?: Record<string, unknown>
) =>
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'settings',
    action: `zone.${action}`,
    resourceType: 'zone',
    resourceId: resource.id,
    resourceLabel: resource.name,
    details
  })

/** Who can start machines where is what matters about a zone, so the log keeps all of it. */
const members = ({ enabled, hostIds, everyone, userIds, groupIds }: Zone) => ({
  enabled,
  hostIds,
  everyone,
  userIds,
  groupIds
})

type Members = Partial<Pick<Zone, 'hostIds' | 'userIds' | 'groupIds'>>

const memberMissing = () =>
  new PublicActionError('A selected agent, account or group no longer exists. Reload and try again.', {
    code: 'validation',
    status: 422,
    messageKey: 'errors.zones.memberMissing'
  })

/** The orchestrator keeps the ids it is given and knows no accounts, so what it is told is checked here. */
const assertMembersExist = async ({ hostIds = [], userIds = [], groupIds = [] }: Members) => {
  const members = await readZoneMembers()
  if (!userIds.every(id => members.userIds.has(id))) throw memberMissing()
  if (!groupIds.every(id => members.groupIds.has(id))) throw memberMissing()
  if (hostIds.length === 0) return
  const known = new Set((await readZoneHosts()).map(({ id }) => id))
  if (!hostIds.every(id => known.has(id))) throw memberMissing()
}

export const createZoneAction = serverAction({
  access: authorizeZones,
  input: createZoneSchema,
  failure: 'Could not add the zone.',
  run: async (input, admin) => {
    await assertMembersExist(input)
    const zone = await zonesClient.create(input)
    recordZoneEvent(admin, 'create', zone, members(zone))
    return zone
  }
})

/** A list that is given replaces the one the zone has. */
export const updateZoneAction = serverAction({
  access: authorizeZones,
  input: updateZoneSchema.extend({ id: zoneIdSchema }),
  failure: 'Could not save the zone.',
  run: async ({ id, ...changes }, admin) => {
    await assertMembersExist(changes)
    const zone = await zonesClient.update(id, changes)
    recordZoneEvent(admin, 'update', zone, members(zone))
    return zone
  }
})

export const deleteZoneAction = serverAction({
  access: authorizeZones,
  input: zoneIdSchema,
  failure: 'Could not delete the zone.',
  run: async (id, admin) => {
    const zone = await readZone(id)
    await zonesClient.remove(id)
    recordZoneEvent(admin, 'delete', zone)
  }
})

const idsField = { hosts: 'hostIds', users: 'userIds', groups: 'groupIds' } as const

/** Puts an agent, an account or a group into these zones and takes it out of every other. */
export const placeInZonesAction = serverAction({
  access: authorizeZones,
  input: placeInZonesSchema.extend({ kind: z.enum(zoneMemberKinds), memberId: accountIdSchema }),
  failure: 'Could not change the zones.',
  run: async ({ kind, memberId, zoneIds }, admin) => {
    await assertMembersExist({ [idsField[kind]]: [memberId] })
    const zones = await zonesClient.place(kind, memberId, { zoneIds })
    recordZoneEvent(
      admin,
      'assign',
      { id: memberId },
      { kind, zones: zones.filter(({ id }) => zoneIds.includes(id)).map(({ name }) => name) }
    )
  }
})
