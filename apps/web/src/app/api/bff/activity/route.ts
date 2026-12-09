import { z } from 'zod'
import { auditFiltersFromSearchParams, auditSortFromSearchParams } from '@/server/audit/query'
import { requireAdmin } from '@/server/auth/authorization'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'
import { listAuditEvents } from '@/server/persistence/audit-repository'
import { paginationFromSearchParams } from '@/shared/model/search-params'
import type { AuditEventPage } from '@/shared/contracts/audit'

// The same parameters as the activity pages' URLs; the audit parsers ignore anything else.
const querySchema = z.record(z.string().max(64), z.string().max(500)).refine(params => Object.keys(params).length <= 20)

/** A page of the activity log, for phones that load more as they scroll. */
export const GET = (request: Request) =>
  runRouteHandler(async (): Promise<AuditEventPage> => {
    await requireAdmin('api')
    const params = parseRouteInput(querySchema, Object.fromEntries(new URL(request.url).searchParams))
    return listAuditEvents(auditFiltersFromSearchParams(params), {
      ...paginationFromSearchParams(params),
      sorting: auditSortFromSearchParams(params)
    })
  })
