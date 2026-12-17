import { runRouteHandler } from '@/server/http/route-handler'
import { readHosts } from '@/server/orchestrator/virtual-machines/reads'

export const GET = () => runRouteHandler(readHosts)
