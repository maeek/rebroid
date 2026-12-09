import { z } from 'zod'
import { workflowGridQueryFromSearchParams } from '@/features/automations/pages/workflow-grid-query'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { requireFeature } from '@/server/orchestrator/features'

const querySchema = z.record(z.string().max(64), z.string().max(500)).refine(params => Object.keys(params).length <= 20)

/** A page of the workflows grid, for phones that load more as they scroll. */
export const GET = (request: Request) =>
  runRouteHandler(async () => {
    await requireFeature('feature.workflows', 'api')
    const user = await requireAutomationUser('automations:manage', 'api')
    const params = parseRouteInput(querySchema, Object.fromEntries(new URL(request.url).searchParams))
    return orchestratorAutomationsClient.listGrid(user.ownerUserId, workflowGridQueryFromSearchParams(params))
  })
