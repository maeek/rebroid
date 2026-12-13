import { backupFileSchema, backupUploadUrl, type BackupFile } from '@/shared/contracts/backups'
import { orchestratorErrorMessage } from '@/shared/model/failures/orchestrator-error'

const failureMessage = 'Could not upload the backup.'

/** The orchestrator answers transfer routes with `{ code, message }`, not the BFF envelope. */
const uploadFailure = (status: number, response: unknown) => {
  if (status === 403) return 'You cannot upload backups. Sign in again as a platform administrator.'
  if (!response || typeof response !== 'object') return failureMessage
  const { code, message } = response as { code?: unknown; message?: unknown }
  return orchestratorErrorMessage(code, typeof message === 'string' ? message : '') ?? failureMessage
}

/**
 * Sends a backup file through the edge straight to the orchestrator, which stores it in the backups
 * directory. The body is the raw file, so large backups never pass through web.
 */
export const uploadBackupFile = (
  file: File,
  {
    purpose = 'console',
    onProgress,
    signal
  }: { purpose?: 'console' | 'setup'; onProgress?: (percent: number) => void; signal?: AbortSignal } = {}
) =>
  new Promise<BackupFile>((resolve, reject) => {
    const canceled = () => reject(new DOMException('Upload canceled.', 'AbortError'))
    if (signal?.aborted) {
      canceled()
      return
    }
    const request = new XMLHttpRequest()
    const abort = () => request.abort()
    request.open('POST', backupUploadUrl(purpose))
    request.responseType = 'json'
    request.setRequestHeader('Content-Type', 'application/octet-stream')
    request.setRequestHeader('X-Rebroid-Backup-Upload', '1')
    request.setRequestHeader('X-Rebroid-Backup-Name', encodeURIComponent(file.name))
    request.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) onProgress?.(Math.floor((event.loaded / event.total) * 100))
    }
    request.onload = () => {
      if (request.status < 200 || request.status >= 300) {
        reject(new Error(uploadFailure(request.status, request.response)))
        return
      }
      const stored = backupFileSchema.safeParse(request.response)
      if (stored.success) resolve(stored.data)
      else reject(new Error(failureMessage))
    }
    request.onerror = () => reject(new Error(failureMessage))
    request.onabort = canceled
    signal?.addEventListener('abort', abort, { once: true })
    request.onloadend = () => signal?.removeEventListener('abort', abort)
    request.send(file)
  })
