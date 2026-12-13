import { backupFileNameInput, deleteBackupFile } from '@/server/backups/backups-service'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'

export const DELETE = (_request: Request, context: { params: Promise<{ fileName: string }> }) =>
  runRouteHandler(async () => deleteBackupFile(parseRouteInput(backupFileNameInput, (await context.params).fileName)), {
    fallbackMessage: 'Could not delete the backup.'
  })
