import { runRouteHandler } from '@/server/http/route-handler'
import { readMachineAccounts } from '@/server/orchestrator/virtual-machines/reads'

export const GET = () => runRouteHandler(readMachineAccounts)
