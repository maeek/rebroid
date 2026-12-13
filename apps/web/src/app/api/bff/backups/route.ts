import { loadBackupsOverview } from '@/server/backups/backups-service'
import { runRouteHandler } from '@/server/http/route-handler'

export const GET = () => runRouteHandler(loadBackupsOverview)
