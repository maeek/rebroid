import { runResponseRouteHandler } from '@/server/http/route-handler'
import { downloadContainerWorkspaceFile } from '@/server/orchestrator/container-workspaces/files'

export const GET = (request: Request, context: { params: Promise<{ id: string }> }) =>
  runResponseRouteHandler(async () => downloadContainerWorkspaceFile((await context.params).id, request))
