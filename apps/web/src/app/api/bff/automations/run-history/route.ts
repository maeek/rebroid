import { z } from 'zod'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteQuery, routeResourceId } from '@/server/http/route-input'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { searchWorkflowRunHistory } from '@/server/orchestrator/automations/run-history-search'
import { requireFeature } from '@/server/orchestrator/features'
import { maxTargetIdLength } from '@/shared/model/workflow-grid-query'

const querySchema = z.object({
  workflowId: routeResourceId.optional(),
  cursor: z
    .string()
    .max(128)
    .regex(/^[A-Za-z0-9_-]+$/),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  q: z.string().trim().max(200).optional(),
  sort: z.string().max(200).optional(),
  targetDeviceId: z.string().max(maxTargetIdLength).optional(),
  targetHostId: z.string().max(128).optional(),
  status: z.enum(['queued', 'running', 'success', 'failed', 'canceled']).optional(),
  trigger: z.enum(['manual', 'schedule', 'webhook', 'api']).optional()
})

/** The next page of run history after the server-rendered first page, by the cursor that page returned. */
export const GET = (request: Request) =>
  runRouteHandler(async () => {
    const { workflowId, ...query } = parseRouteQuery(request, querySchema)
    if (workflowId === undefined) await requireFeature('feature.workflows', 'api')
    const user = await requireAutomationUser('automations:manage', 'api')
    return searchWorkflowRunHistory(user, workflowId, { ...query, q: query.q || undefined })
  })
