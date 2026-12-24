import { runRouteHandler } from '@/server/http/route-handler'
import { readContainerWorkspaceCatalog } from '@/server/orchestrator/container-workspaces/reads'

export const GET = () => runRouteHandler(readContainerWorkspaceCatalog)
