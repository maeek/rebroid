import { runRouteHandler } from '@/server/http/route-handler'
import { readAlerts } from '@/server/orchestrator/alerts/reads'

export const GET = () => runRouteHandler(readAlerts, { headers: { 'cache-control': 'no-store' } })
