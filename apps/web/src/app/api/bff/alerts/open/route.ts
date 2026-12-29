import { runRouteHandler } from '@/server/http/route-handler'
import { readOpenAlerts } from '@/server/orchestrator/alerts/reads'

export const GET = () => runRouteHandler(readOpenAlerts, { headers: { 'cache-control': 'no-store' } })
