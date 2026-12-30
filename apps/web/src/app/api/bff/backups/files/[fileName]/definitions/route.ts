import { downloadBackupDefinitionsSchema } from '@rebroid/core/contracts/backups'
import { backupFileNameInput, readBackupDefinitions } from '@/server/backups/backups-service'
import { fileDownload } from '@/server/http/file-download'
import { runResponseRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput, readRouteJson } from '@/server/http/route-input'
import { backupDefinitionsFileName } from '@/shared/contracts/backups'

/** A POST, so that the passphrase of an encrypted backup is never part of an address. */
export const POST = (request: Request, context: { params: Promise<{ fileName: string }> }) =>
  runResponseRouteHandler(
    async () => {
      const fileName = parseRouteInput(backupFileNameInput, (await context.params).fileName)
      const { passphrase } = parseRouteInput(downloadBackupDefinitionsSchema, await readRouteJson(request))
      return fileDownload(
        await readBackupDefinitions(fileName, passphrase, request.signal),
        backupDefinitionsFileName(fileName)
      )
    },
    { fallbackMessage: 'Could not read the definitions in the backup.' }
  )
