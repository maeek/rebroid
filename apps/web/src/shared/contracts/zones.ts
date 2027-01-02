import type { UserGroupOption } from './auth-user'
import type { Zone } from '@rebroid/core/contracts/zones'

export type { CreateZoneInput, UpdateZone, Zone } from '@rebroid/core/contracts/zones'
export type { ZoneMemberKind } from '@rebroid/core/contracts/zone-values'

/** An account as zones see it. Administrators may use every agent, whatever their zones. */
export type ZonePerson = {
  id: string
  name: string
  username: string
  groupIds: readonly string[]
  administrator: boolean
  disabled: boolean
}

/** Every zone with the names of what can be in one, for administrators. */
export type ZoneDirectory = {
  zones: Zone[]
  hosts: { id: string; name: string }[]
  people: ZonePerson[]
  groups: UserGroupOption[]
}
