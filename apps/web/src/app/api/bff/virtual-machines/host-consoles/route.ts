import { runRouteHandler } from '@/server/http/route-handler'
import { readHostConsoleStates } from '@/server/orchestrator/virtual-machines/reads'

export const GET = () => runRouteHandler(readHostConsoleStates)
