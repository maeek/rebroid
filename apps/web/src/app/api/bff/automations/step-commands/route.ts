import { runRouteHandler } from '@/server/http/route-handler'
import {
  assertAutomationPermission,
  listStepTrialCommands,
  requireAutomationUser
} from '@/server/orchestrator/automations/action-helpers'

export const GET = (request: Request) =>
  runRouteHandler(async () => {
    const user = await requireAutomationUser('automations:run', 'api')
    assertAutomationPermission(user, 'automations:manage')
    const external = new URL(request.url).searchParams.get('external') === '1'
    if (external) assertAutomationPermission(user, 'devices:use-external')
    return { ownerUserId: user.ownerUserId, commands: await listStepTrialCommands(user, external) }
  })
