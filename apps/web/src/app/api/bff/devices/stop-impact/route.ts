import { z } from 'zod'
import { assertPermission } from '@/server/auth/permission-errors'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput, readRouteJson } from '@/server/http/route-input'
import { getApplicationStopImpacts } from '@/server/orchestrator/applications/application-stop-impact'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { isApplicationId } from '@/shared/model/application-id'

const targets = z.object({ ids: z.array(z.string().refine(isApplicationId)).min(1) })

export const POST = (request: Request) =>
  runRouteHandler(async () => {
    const user = await getCurrentUserContext('api')
    assertPermission(user.permissions, 'applications:stop', 'You do not have permission to stop apps.')
    const { ids } = parseRouteInput(targets, await readRouteJson(request))
    return getApplicationStopImpacts(user.ownerUserId, ids)
  })
