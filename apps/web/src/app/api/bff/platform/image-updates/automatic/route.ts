import { runRouteHandler } from '@/server/http/route-handler'
import { readAutomaticUpdateCheck } from '@/server/orchestrator/platform/container-updates'

export const GET = () => runRouteHandler(readAutomaticUpdateCheck, { headers: { 'cache-control': 'no-store' } })
