import { isWorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { runRouteHandler } from '@/server/http/route-handler'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { workflowMachineType } from '@/shared/model/workflows/workflow-machine'

/** The workflows one machine can run, by its type: a machine's own pages read this list. */
export const GET = (request: Request) =>
  runRouteHandler(async () => {
    const user = await requireAutomationUser('automations:run', 'api')
    const requested = new URL(request.url).searchParams.get('type')
    const type = isWorkflowMachineType(requested) ? requested : 'android'
    return (await orchestratorAutomationsClient.listRunnableOptions(user.ownerUserId)).filter(
      workflow => workflowMachineType(workflow) === type
    )
  })
