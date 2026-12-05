import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput, readRouteJson } from '@/server/http/route-input'
import { getApplicationStopImpacts } from '@/server/orchestrator/applications/application-stop-impact'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { isApplicationId } from '@/shared/model/application-id'
import { hasPermission } from '@/shared/permissions/permissions'

const targets = z.object({ ids: z.array(z.string().refine(isApplicationId)).min(1) })

export const POST = (request: Request) =>
  runRouteHandler(async () => {
    const user = await getCurrentUserContext('api')
    if (!hasPermission(user.permissions, 'applications:stop')) {
      throw new PublicActionError('You do not have permission to stop apps.', { code: 'forbidden', status: 403 })
    }
    const { ids } = parseRouteInput(targets, await readRouteJson(request))
    return getApplicationStopImpacts(user.ownerUserId, ids)
  })
