import { NextRequest } from 'next/server'
import { recordAuditEvent } from '@/server/audit/events'
import { auditEventsToCsv, auditFiltersFromSearchParams, auditSortFromSearchParams } from '@/server/audit/query'
import { getCurrentUser } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { runResponseRouteHandler } from '@/server/http/route-handler'
import { exportAuditEvents } from '@/server/persistence/audit-repository'

export const dynamic = 'force-dynamic'

export const GET = (request: NextRequest) =>
  runResponseRouteHandler(async () => {
    const user = await getCurrentUser('api')
    if (!user.isPlatformAdmin) {
      throw new PublicActionError('Administrator access is required.', { code: 'forbidden', status: 403 })
    }

    const searchParams = Object.fromEntries(
      [...new Set(request.nextUrl.searchParams.keys())].map(key => [key, request.nextUrl.searchParams.getAll(key)])
    )
    const filters = auditFiltersFromSearchParams(searchParams)
    const sorting = auditSortFromSearchParams(searchParams)
    const events = exportAuditEvents(filters, { sorting })
    recordAuditEvent({
      actorUserId: user.id,
      actorLabel: user.name || user.username || user.id,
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
