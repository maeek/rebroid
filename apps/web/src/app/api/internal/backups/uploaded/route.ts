import { parseStoredBackupUpload, recordStoredBackupUpload } from '@/server/backups/transfer-authorization'
import { internalStatus, readInternalJson, runInternalRoute } from '@/server/http/internal-route'

/** The orchestrator reports here a browser upload it stored after this app authorized it. */
export const POST = (request: Request) =>
  runInternalRoute(request, {
    input: async () => parseStoredBackupUpload(await readInternalJson(request)),
    handle: upload => {
      recordStoredBackupUpload(upload)
      return internalStatus(204)
    }
  })
