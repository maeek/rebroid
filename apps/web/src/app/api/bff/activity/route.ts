import { auditFiltersFromSearchParams, auditSortFromSearchParams } from '@/server/audit/query'
import { requireAdmin } from '@/server/auth/authorization'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteQuery, routeGridQuery } from '@/server/http/route-input'
import { listAuditEvents } from '@/server/persistence/audit-repository'
import { paginationFromSearchParams } from '@/shared/model/search-params'
import type { AuditEventPage } from '@/shared/contracts/audit'

/** A page of the activity log, for phones that load more as they scroll. */
export const GET = (request: Request) =>
  runRouteHandler(async (): Promise<AuditEventPage> => {
    await requireAdmin('api')
    const params = parseRouteQuery(request, routeGridQuery)
    return listAuditEvents(auditFiltersFromSearchParams(params), {
      ...paginationFromSearchParams(params),
      sorting: auditSortFromSearchParams(params)
    })
  })
