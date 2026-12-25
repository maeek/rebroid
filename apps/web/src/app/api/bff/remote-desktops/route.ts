import { runRouteHandler } from '@/server/http/route-handler'
import { readRemoteDesktops } from '@/server/orchestrator/remote-desktops/reads'

export const GET = () => runRouteHandler(readRemoteDesktops)
