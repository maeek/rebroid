import { runRouteHandler } from '@/server/http/route-handler'
import { readRemoteDesktopHosts } from '@/server/orchestrator/remote-desktops/reads'

export const GET = () => runRouteHandler(readRemoteDesktopHosts)
