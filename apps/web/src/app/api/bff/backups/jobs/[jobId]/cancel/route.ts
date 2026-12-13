import { backupJobIdInput, cancelBackup } from '@/server/backups/backups-service'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'

export const POST = (_request: Request, context: { params: Promise<{ jobId: string }> }) =>
  runRouteHandler(async () => cancelBackup(parseRouteInput(backupJobIdInput, (await context.params).jobId)), {
    fallbackMessage: 'Could not cancel the backup.'
  })
