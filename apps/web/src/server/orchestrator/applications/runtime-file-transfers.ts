import { runtimeFileUploadLimit } from '@rebroid/core/android/redroid-runtime'
import 'server-only'
import { recordApplicationAudit } from '@/server/audit/application-event'
import { PublicActionError } from '@/server/errors/public-action-error'
import { prepareStreamingMultipartUpload } from '@/server/upload-proxy/streaming-upload'
import { OrchestratorRequestError } from '../request'
import { orchestratorAppRuntimeClient } from './runtime-client'
import { assertCanTransferApplicationFiles } from './runtime-file-access'

/** Streams the one file of a multipart request into a folder of a device, for an account that may do so. */
export const uploadRuntimeFile = async (
  { id, path, overwrite }: { id: string; path: string; overwrite: boolean },
  request: Pick<Request, 'body' | 'headers' | 'signal'>
) => {
  const { app, user } = await assertCanTransferApplicationFiles(id)
  const upload = prepareStreamingMultipartUpload(request, {
    maxBytes: runtimeFileUploadLimit.bytes,
    missingMessage: 'File is required.',
    tooLargeMessage: runtimeFileUploadLimit.message
  })
  const uploaded = await orchestratorAppRuntimeClient.uploadDataFileStream(id, upload.body, path, upload.contentType, {
    actor: user,
    overwrite,
    signal: request.signal
  })
  recordApplicationAudit(
    user.ownerUserId,
    'application.file.upload',
    { id, name: app.name },
    { path: uploaded.path, name: uploaded.name, type: uploaded.type, overwrite }
  )
  return uploaded
}

/** What the orchestrator gives out at most, because its answer holds the whole file. */
export const runtimeFileDownloadBytes = 25 * 1024 * 1024

export const downloadRuntimeFile = async (id: string, path: string, signal?: AbortSignal) => {
  const { app, user } = await assertCanTransferApplicationFiles(id)
  const result = await orchestratorAppRuntimeClient.downloadRuntimeFile(id, path, signal).catch((error: unknown) => {
    if (error instanceof OrchestratorRequestError && error.status === 413) {
      throw new PublicActionError('File downloads are limited to 25 MiB.', { code: 'validation', status: 413 })
    }
    throw error
  })
  recordApplicationAudit(
    user.ownerUserId,
    'application.file.download',
    { id, name: app.name },
    { path, name: result.name, type: 'file' }
  )
  return result
}
