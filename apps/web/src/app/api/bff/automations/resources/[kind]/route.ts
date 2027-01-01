import { managedKinds } from '@rebroid/core/automation/management/action'
import { z } from 'zod'
import { readWorkflowResources } from '@/server/automations/workflow-resources'
import { runRouteHandler } from '@/server/http/route-handler'
import { requireWorkflowManager } from '@/server/orchestrator/automations/action-helpers'

const querySchema = z.object({
  uses: z.string().max(120).optional(),
  hostId: z.string().min(1).max(128).optional(),
  uuid: z.uuid().optional()
})

/** What a picker of the workflow editor offers. Each account gets what it can see anywhere else. */
export const GET = (request: Request, { params }: { params: Promise<{ kind: string }> }) =>
  runRouteHandler(
    async () => {
      const actor = await requireWorkflowManager('api')
      const kind = z.enum(managedKinds).parse((await params).kind)
      const { uses, hostId, uuid } = querySchema.parse(Object.fromEntries(new URL(request.url).searchParams))
      const machine = hostId && uuid ? { hostId, uuid } : undefined
      return readWorkflowResources({ kind, uses, machine }, { actor, signal: request.signal })
    },
    { headers: { 'Cache-Control': 'no-store' } }
  )
