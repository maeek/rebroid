import {
  zoneSchema,
  zonesSchema,
  type CreateZone,
  type PlaceInZones,
  type UpdateZone
} from '@rebroid/core/contracts/zones'
import 'server-only'
import { encodePathSegment } from '../path-segment'
import { jsonRequest, request, requestVoid } from '../request'
import type { ZoneMemberKind } from '@/shared/contracts/zones'

const root = '/zones'
const zonePath = (id: string) => `${root}/${encodePathSegment(id)}`

export const zonesClient = {
  list: () => request(root, undefined, zonesSchema),
  create: (input: CreateZone) => jsonRequest(root, 'POST', input, zoneSchema),
  update: (id: string, input: UpdateZone) => jsonRequest(zonePath(id), 'PATCH', input, zoneSchema),
  remove: (id: string) => requestVoid(zonePath(id), { method: 'DELETE' }),
  /** Takes the member out of every other zone. */
  place: (kind: ZoneMemberKind, memberId: string, input: PlaceInZones) =>
    jsonRequest(`${root}/members/${kind}/${encodePathSegment(memberId)}`, 'PUT', input, zonesSchema)
}
