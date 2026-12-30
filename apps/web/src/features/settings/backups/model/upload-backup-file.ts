import { backupFileSchema } from '@rebroid/core/contracts/backup-files'
import { ActionResultError } from '@/shared/actions/action-result'
import { backupUploadUrl, type BackupFile } from '@/shared/contracts/backups'
import { orchestratorErrorMessage, orchestratorErrorMessageKey } from '@/shared/model/failures/orchestrator-error'

/** The upload's own failure, in English with the key the console translates it with. */
const failure = (forbidden = false) =>
  forbidden
    ? new ActionResultError({
        message: 'You cannot upload backups. Sign in again as a platform administrator.',
        messageKey: 'settingsBackups.upload.forbidden',
        code: 'forbidden',
        requestId: 'local'
      })
    : new ActionResultError({
        message: 'Could not upload the backup.',
        messageKey: 'settingsBackups.upload.failed',
        code: 'upstream_error',
        requestId: 'local'
      })

const codeOfStatus = (status: number) => {
  if (status === 409) return 'conflict'
  return status < 500 ? 'validation' : 'upstream_error'
}

/** The orchestrator answers transfer routes with `{ code, message }`, not the BFF envelope. */
const uploadFailure = (status: number, response: unknown) => {
  if (status === 403) return failure(true)
  if (!response || typeof response !== 'object') return failure()
  const { code, message } = response as { code?: unknown; message?: unknown }
  const known = orchestratorErrorMessage(code, typeof message === 'string' ? message : '')
  if (!known) return failure()
  return new ActionResultError({
    message: known,
    messageKey: orchestratorErrorMessageKey(code) ?? undefined,
    code: codeOfStatus(status),
    requestId: 'local'
  })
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
        reject(uploadFailure(request.status, request.response))
        return
      }
      const stored = backupFileSchema.safeParse(request.response)
      if (stored.success) resolve(stored.data)
      else reject(failure())
    }
    request.onerror = () => reject(failure())
    request.onabort = canceled
    signal?.addEventListener('abort', abort, { once: true })
    request.onloadend = () => signal?.removeEventListener('abort', abort)
    request.send(file)
  })
