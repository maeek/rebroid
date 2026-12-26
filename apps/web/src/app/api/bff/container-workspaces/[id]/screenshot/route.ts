import { runRouteHandler } from '@/server/http/route-handler'
import { readContainerWorkspaceScreenshot } from '@/server/orchestrator/container-workspaces/reads'

export const GET = (request: Request, context: { params: Promise<{ id: string }> }) =>
  runRouteHandler(async () => readContainerWorkspaceScreenshot((await context.params).id, request.signal))
