import { z } from 'zod'
import { runRouteHandler } from '@/server/http/route-handler'
import {
  assertAutomationPermission,
  listCommandsFor,
  requireAutomationUser
} from '@/server/orchestrator/automations/action-helpers'

export const GET = (request: Request) =>
  runRouteHandler(async () => {
    const user = await requireAutomationUser('automations:run', 'api')
    assertAutomationPermission(user, 'automations:manage')
    const on = z
      .enum(['device', 'external-device', 'virtual-machine'])
      .parse(new URL(request.url).searchParams.get('on'))
    if (on === 'external-device') assertAutomationPermission(user, 'devices:use-external')
    if (on === 'virtual-machine') assertAutomationPermission(user, 'virtual-machines:view')
    return { ownerUserId: user.ownerUserId, commands: await listCommandsFor(user, on) }
  })
