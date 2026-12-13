import { createBackup, createBackupInput } from '@/server/backups/backups-service'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput, readRouteJson } from '@/server/http/route-input'

export const POST = (request: Request) =>
  runRouteHandler(
    async () =>
      createBackup(
        parseRouteInput(
          createBackupInput,
          await readRouteJson(request),
          'Choose valid backup options, and a passphrase of at least 12 characters or none.'
        )
      ),
    { fallbackMessage: 'Could not start the backup.' }
  )
