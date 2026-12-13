import { backupOptionsInput, estimateBackup } from '@/server/backups/backups-service'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput, readRouteJson } from '@/server/http/route-input'

export const POST = (request: Request) =>
  runRouteHandler(
    async () =>
      estimateBackup(parseRouteInput(backupOptionsInput, await readRouteJson(request), 'Choose valid backup options.')),
    { fallbackMessage: 'Rebroid could not measure the data to back up. Check the server logs.' }
  )
