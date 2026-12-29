import { z } from 'zod'
import { runRouteHandler } from '@/server/http/route-handler'
import {
  assertAutomationPermission,
  assertMayViewTarget,
  listCommandsFor,
  requireAutomationUser
} from '@/server/orchestrator/automations/action-helpers'

export const GET = (request: Request) =>
  runRouteHandler(async () => {
    const user = await requireAutomationUser('automations:run', 'api')
    assertAutomationPermission(user, 'automations:manage')
    const on = z
      .enum(['device', 'external-device', 'virtual-machine', 'container-workspace'])
      .parse(new URL(request.url).searchParams.get('on'))
    if (on === 'external-device') assertAutomationPermission(user, 'devices:use-external')
    if (on === 'virtual-machine' || on === 'container-workspace') assertMayViewTarget(user, on)
    return { ownerUserId: user.ownerUserId, commands: await listCommandsFor(user, on) }
  })
