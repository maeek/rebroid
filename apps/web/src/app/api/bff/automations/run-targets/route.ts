import { isWorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { runRouteHandler } from '@/server/http/route-handler'
import { readWorkflowRunTargets } from '@/server/orchestrator/automations/run-targets'

export const GET = (request: Request) =>
  runRouteHandler(() => {
    const query = new URL(request.url).searchParams
    const type = query.get('type')
    return readWorkflowRunTargets({
      type: isWorkflowMachineType(type) ? type : undefined,
      workflowId: query.get('workflow') ?? undefined
    })
  })
