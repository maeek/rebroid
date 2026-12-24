import { runRouteHandler } from '@/server/http/route-handler'
import { readContainerWorkspaces } from '@/server/orchestrator/container-workspaces/reads'

export const GET = () => runRouteHandler(readContainerWorkspaces)
