import { loadSetupRestoreStatus } from '@/server/backups/restore-service'
import { runRouteHandler } from '@/server/http/route-handler'

export const GET = () => runRouteHandler(loadSetupRestoreStatus)
