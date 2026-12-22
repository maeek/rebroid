import { runRouteHandler } from '@/server/http/route-handler'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { isAndroidWorkflow } from '@/shared/model/workflows/workflow-machine'

export const GET = () =>
  runRouteHandler(async () => {
    const user = await requireAutomationUser('automations:run', 'api')
    // The device viewer reads this list.
    return (await orchestratorAutomationsClient.listRunnableOptions(user.ownerUserId)).filter(isAndroidWorkflow)
  })
