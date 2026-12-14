import { getCurrentUser } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'
import { requireFeature } from '@/server/orchestrator/features'
import { orchestratorScheduledTasksClient } from '@/server/orchestrator/scheduled-tasks/client'
import { trimmedCronExpressionSchema } from '@/shared/contracts/input-schemas'
import { hasPermission } from '@/shared/permissions/permissions'

const expression = trimmedCronExpressionSchema

export const GET = (request: Request) =>
  runRouteHandler(async () => {
    const user = await getCurrentUser('api')
    if (!user.isPlatformAdmin) {
      if (!hasPermission(user.effectivePermissions, 'automations:manage')) {
        throw new PublicActionError('Schedule access is required.', { code: 'forbidden', status: 403 })
      }
      await requireFeature('feature.workflows', 'api')
    }
    const cron = parseRouteInput(expression, new URL(request.url).searchParams.get('cronExpression'))
    return orchestratorScheduledTasksClient.preview(cron, request.signal)
  })
