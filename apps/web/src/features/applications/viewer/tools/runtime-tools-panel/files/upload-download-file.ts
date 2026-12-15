import { runtimeFileUploadLimit } from '@rebroid/core/android/redroid-runtime'
import { uploadFormDataWithProgress } from '@/lib/http/upload-form-data-with-progress'
import { isActionResult, unwrapActionResult } from '@/shared/actions/action-result'
import type { ApplicationRuntimeFileUpload } from '@/shared/contracts/application'

/** Client-side failure texts; the defaults are English, and the upload queue passes the active language. */
export type UploadDownloadFileMessages = {
  failed: string
  invalidResponse: string
  timedOut: string
  tooLarge: string
}

const defaultMessages: UploadDownloadFileMessages = {
  failed: 'File upload failed.',
  invalidResponse: 'The upload service returned an invalid response.',
  timedOut: 'File upload timed out.',
  tooLarge: runtimeFileUploadLimit.message
}

type UploadDownloadFileOptions = {
  appId: string
  file: File
  path: string
  onProgress?: (progress: number) => void
  overwrite?: boolean
  signal?: AbortSignal
  messages?: UploadDownloadFileMessages
}

export const uploadDownloadFileWithProgress = async ({
  appId,
  file,
  path,
  onProgress,
  overwrite = false,
  signal,
  messages = defaultMessages
}: UploadDownloadFileOptions) => {
  if (file.size > runtimeFileUploadLimit.bytes) {
    throw new Error(messages.tooLarge)
  }
  const body = new FormData()
  body.set('file', file)
  const query = new URLSearchParams({ path, overwrite: String(overwrite) })

  const result = await uploadFormDataWithProgress<unknown>({
    body,
    failureMessage: messages.failed,
    onProgress,
    signal,
    timeoutMessage: messages.timedOut,
    timeoutMs: 5 * 60 * 1000,
    url: `/api/bff/devices/${encodeURIComponent(appId)}/runtime/files/upload?${query.toString()}`
  })
  if (!isActionResult<ApplicationRuntimeFileUpload>(result)) throw new Error(messages.invalidResponse)
  return unwrapActionResult(result)
}
