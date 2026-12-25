import { runRouteHandler } from '@/server/http/route-handler'
import { readWorkspaceTemplates } from '@/server/orchestrator/container-workspaces/reads'

export const GET = () => runRouteHandler(readWorkspaceTemplates)
