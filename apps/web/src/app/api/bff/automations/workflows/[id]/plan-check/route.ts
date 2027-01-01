import { z } from 'zod'
import { runRouteHandler } from '@/server/http/route-handler'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { checkPlannedWorkflow } from '@/server/orchestrator/automations/definition-permissions'

/** Says before somebody saves a schedule or a webhook listener what that would be refused for. */
export const GET = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  runRouteHandler(
    async () => {
      const user = await requireAutomationUser('automations:manage', 'api')
      const id = z
        .string()
        .min(1)
        .max(128)
        .parse((await params).id)
      const trigger = z.enum(['schedule', 'webhook']).parse(new URL(request.url).searchParams.get('trigger'))
      return checkPlannedWorkflow(user, await orchestratorAutomationsClient.get(user.ownerUserId, id), trigger)
    },
    { headers: { 'Cache-Control': 'no-store' } }
  )
