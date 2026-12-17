import { runRouteHandler } from '@/server/http/route-handler'
import { readMachines } from '@/server/orchestrator/virtual-machines/reads'

export const GET = () => runRouteHandler(readMachines)
