import { internalStatus, readInternalJson, runInternalRoute } from '@/server/http/internal-route'
import {
  parseReportedVolumeUpload,
  recordVolumeUpload
} from '@/server/orchestrator/virtual-machines/volume-upload-transfer'

/** The orchestrator reports here how a browser upload it authorized ended. */
export const POST = (request: Request) =>
  runInternalRoute(request, {
    input: async () => parseReportedVolumeUpload(await readInternalJson(request)),
    handle: upload => {
      recordVolumeUpload(upload)
      return internalStatus(204)
    }
  })
