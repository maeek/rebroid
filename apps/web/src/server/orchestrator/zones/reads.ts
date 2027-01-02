import 'server-only'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { toPublicUser } from '@/server/auth/user-model'
import { readUsersFile } from '@/server/auth/user-store'
import { PublicActionError } from '@/server/errors/public-action-error'
import { defaultLocalHostName, localDockerHostId } from '@/shared/model/platform/docker-host'
import { requireFeature } from '../features'
import { readHosts } from '../virtual-machines/reads'
import { zonesClient } from './client'
import type { Zone, ZoneDirectory } from '@/shared/contracts/zones'

/** Zones are about agents, so they are there with them, and only administrators see them. */
export const authorizeZones = async () => {
  const admin = await requireActingAdmin('api')
  await requireFeature('feature.agents', 'api')
  return admin
}

/**
 * The accounts and groups that can be in a zone. The orchestrator keeps the ids of deleted ones, which do no harm
 * because no id is used twice, so every answer leaves them out here.
 */
export const readZoneMembers = async () => {
  const file = await readUsersFile()
  const userIds = new Set(file.users.map(({ id }) => id))
  const groupIds = new Set(file.groups.map(({ id }) => id))
  return {
    file,
    userIds,
    groupIds,
    withoutGone: (zone: Zone): Zone => ({
      ...zone,
      userIds: zone.userIds.filter(id => userIds.has(id)),
      groupIds: zone.groupIds.filter(id => groupIds.has(id))
    })
  }
}

export const readZones = async (): Promise<Zone[]> => {
  await authorizeZones()
  const [zones, { withoutGone }] = await Promise.all([zonesClient.list(), readZoneMembers()])
  return zones.map(withoutGone)
}

export const readZone = async (id: string): Promise<Zone> => {
  const zone = (await readZones()).find(candidate => candidate.id === id)
  if (!zone)
    throw new PublicActionError('Zone not found.', {
      code: 'not_found',
      status: 404,
      messageKey: 'errors.orchestrator.zone_not_found'
    })
  return zone
}

/** The server Rebroid runs on is an agent like any other, also while it has no libvirt and is on no list of hosts. */
export const readZoneHosts = async () => {
  const hosts = (await readHosts()).map(({ id, name }) => ({ id, name }))
  return hosts.some(({ id }) => id === localDockerHostId)
    ? hosts
    : [{ id: localDockerHostId, name: defaultLocalHostName }, ...hosts]
}

/** The zones with the names of everything that can be in one. */
export const readZoneDirectory = async (): Promise<ZoneDirectory> => {
  await authorizeZones()
  const [zones, { file, withoutGone }, hosts] = await Promise.all([
    zonesClient.list(),
    readZoneMembers(),
    readZoneHosts()
  ])
  return {
    zones: zones.map(withoutGone),
    hosts,
    people: file.users
      .map(user => toPublicUser(file, user))
      .map(({ id, name, username, groupIds, isPlatformAdmin, disabled }) => ({
        id,
        name: name || username,
        username,
        groupIds,
        administrator: isPlatformAdmin,
        disabled
      })),
    groups: file.groups.map(({ id, name, description }) => ({ id, name, description }))
  }
}
