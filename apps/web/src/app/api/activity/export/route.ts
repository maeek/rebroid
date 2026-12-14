import { NextRequest } from 'next/server'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { auditEventsToCsv, auditFiltersFromSearchParams, auditSortFromSearchParams } from '@/server/audit/query'
import { requireAdmin } from '@/server/auth/authorization'
import { runResponseRouteHandler } from '@/server/http/route-handler'
import { exportAuditEvents } from '@/server/persistence/audit-repository'

export const dynamic = 'force-dynamic'

export const GET = (request: NextRequest) =>
  runResponseRouteHandler(async () => {
    const user = await requireAdmin('api')
    const searchParams = Object.fromEntries(
      [...new Set(request.nextUrl.searchParams.keys())].map(key => [key, request.nextUrl.searchParams.getAll(key)])
    )
    const filters = auditFiltersFromSearchParams(searchParams)
    const sorting = auditSortFromSearchParams(searchParams)
    const events = exportAuditEvents(filters, { sorting })
    recordAuditEvent({
      actorUserId: user.id,
      actorLabel: auditActorLabel(user),
      category: 'audit',
      action: 'audit.export',
      resourceType: 'audit_log',
      outcome: 'success',
      details: { filters, sorting, exported: events.length }
    })

    const timestamp = new Date().toISOString().replaceAll(':', '-')
    return new Response(auditEventsToCsv(events), {
      headers: {
        'Cache-Control': 'no-store',
        'Content-Disposition': `attachment; filename="rebroid-activity-${timestamp}.csv"`,
        'Content-Type': 'text/csv; charset=utf-8'
      }
    })
  })
