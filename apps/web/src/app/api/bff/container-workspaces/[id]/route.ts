import { runRouteHandler } from '@/server/http/route-handler'
import { readContainerWorkspace } from '@/server/orchestrator/container-workspaces/reads'

export const GET = (_request: Request, context: { params: Promise<{ id: string }> }) =>
  runRouteHandler(async () => readContainerWorkspace((await context.params).id))
