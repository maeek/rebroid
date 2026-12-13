import { dismissRestoreResult } from '@/server/backups/restore-service'
import { runRouteHandler } from '@/server/http/route-handler'

export const POST = () =>
  runRouteHandler(dismissRestoreResult, { fallbackMessage: 'Could not dismiss the restore result.' })
