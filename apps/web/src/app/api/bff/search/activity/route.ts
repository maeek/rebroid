import { z } from 'zod'
import { getAuditMessages } from '@/server/audit/audit-messages'
import { auditFiltersFromSearchParams, auditSortFromSearchParams } from '@/server/audit/query'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseBoundedRouteJson, parseRouteInput } from '@/server/http/route-input'
import { listAuditEvents, readAuditEvent } from '@/server/persistence/audit-repository'
import { auditActionLabel, auditActorLabel, auditTargetLabel } from '@/shared/model/audit-event-presentation'
import type { AuditSearchHit } from '@/shared/contracts/audit'

/** The resources an activity tab scopes to; a machine's id carries its host: `<hostId>/<uuid>`. */
const scopedResourceType = z.enum(['device', 'virtual_machine'])
const scopedResourceId = z.string().trim().min(1).max(200)

const querySchema = z.strictObject({
  deviceId: scopedResourceId.optional(),
  resourceType: scopedResourceType.optional(),
  params: z.string().max(8192),
  q: z.string().trim().max(200)
})

export const POST = (request: Request) =>
  runRouteHandler(async (): Promise<AuditSearchHit[]> => {
    await requireAdmin('api')
    const { params, deviceId, resourceType, q } = await parseBoundedRouteJson(request, querySchema, {
      maxBytes: 16 * 1024,
      invalidMessage: 'Invalid activity search.',
      tooLargeMessage: 'Activity search is too large.'
    })
    const committed = new URLSearchParams(params)
    committed.set('search', q)
    const values = Object.fromEntries([...committed.keys()].map(key => [key, committed.get(key) ?? '']))
    const filters = auditFiltersFromSearchParams(values)
    if (deviceId) {
      filters.resourceType = resourceType ?? 'device'
      filters.resourceId = deviceId
    }
    const { events } = listAuditEvents(filters, { page: 1, pageSize: 8, sorting: auditSortFromSearchParams(values) })
    const audit = await getAuditMessages()
    return events.map(event => ({
      id: event.id,
      title: auditActionLabel(event.action, audit),
      detail: [auditActorLabel(event, audit), auditTargetLabel(event, audit), event.createdAt].join(' · ')
    }))
  })

export const GET = (request: Request) =>
  runRouteHandler(async () => {
    await requireAdmin('api')
    const params = new URL(request.url).searchParams
    const id = parseRouteInput(z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER), params.get('id'))
    const deviceId = parseRouteInput(scopedResourceId.optional(), params.get('deviceId') ?? undefined)
    const resourceType = parseRouteInput(scopedResourceType.optional(), params.get('resourceType') ?? undefined)
    const event = readAuditEvent(id, deviceId, resourceType)
    if (!event) throw new PublicActionError('Activity event unavailable.', { code: 'not_found', status: 404 })
    return event
  })
