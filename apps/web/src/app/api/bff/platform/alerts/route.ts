import { runRouteHandler } from '@/server/http/route-handler'
import { loadOverviewAlertInputs } from '@/server/platform/overview-alerts'

export const GET = () => runRouteHandler(loadOverviewAlertInputs, { headers: { 'cache-control': 'no-store' } })
