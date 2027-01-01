import { runRouteHandler } from '@/server/http/route-handler'
import { readRuntimeFilePath } from '@/server/orchestrator/applications/runtime-file-path'
import { downloadRuntimeFile } from '@/server/orchestrator/applications/runtime-file-transfers'

export const GET = (request: Request, context: { params: Promise<{ id: string }> }) =>
  runRouteHandler(async () => {
    const { id } = await context.params
    return downloadRuntimeFile(id, readRuntimeFilePath(request, 'file'), request.signal)
  })
