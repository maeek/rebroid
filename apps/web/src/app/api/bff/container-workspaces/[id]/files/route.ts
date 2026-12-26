import { runRouteHandler } from '@/server/http/route-handler'
import { listContainerWorkspaceFiles } from '@/server/orchestrator/container-workspaces/files'

export const GET = (request: Request, context: { params: Promise<{ id: string }> }) =>
  runRouteHandler(async () => listContainerWorkspaceFiles((await context.params).id, request))
