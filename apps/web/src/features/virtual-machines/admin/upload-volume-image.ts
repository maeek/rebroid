import { volumeUploadUrl } from '@/shared/contracts/virtual-machines'

/** Why an upload failed, as the dialog words it. */
export type VolumeUploadFailure =
  'forbidden' | 'exists' | 'inactive' | 'noSpace' | 'tooLarge' | 'invalid' | 'notFound' | 'unavailable' | 'failed'

export class VolumeUploadError extends Error {
  constructor(readonly reason: VolumeUploadFailure) {
    super(`Volume upload failed: ${reason}`)
  }
}

/** The orchestrator answers transfer routes with `{ code }`, not the BFF envelope. */
const failureOf = (status: number, response: unknown): VolumeUploadFailure => {
  const code = response && typeof response === 'object' ? (response as { code?: unknown }).code : undefined
  if (status === 403) return 'forbidden'
  if (status === 409) return code === 'conflict' ? 'exists' : 'inactive'
  if (status === 507) return 'noSpace'
  if (status === 413) return 'tooLarge'
  if (status === 404) return 'notFound'
  if (status === 400 || status === 411 || status === 415) return 'invalid'
  if (status === 503) return 'unavailable'
  return 'failed'
}

/**
 * Sends an image through the edge straight to the orchestrator, which streams it into a new volume of the pool. The
 * body is the file itself, so large images never pass through web or the browser's memory. Aborting cancels the
 * request, and the orchestrator deletes the partial volume.
 */
export const uploadVolumeImage = (
  file: File,
  target: { hostId: string; poolUuid: string; name: string },
  { onProgress, signal }: { onProgress?: (percent: number) => void; signal?: AbortSignal } = {}
) =>
  new Promise<void>((resolve, reject) => {
    const canceled = () => reject(new DOMException('Upload canceled.', 'AbortError'))
    if (signal?.aborted) {
      canceled()
      return
    }
    const request = new XMLHttpRequest()
    const abort = () => request.abort()
    request.open('POST', volumeUploadUrl(target.hostId, target.poolUuid, target.name))
    request.responseType = 'json'
    request.setRequestHeader('Content-Type', 'application/octet-stream')
    request.setRequestHeader('X-Rebroid-Volume-Upload', '1')
    request.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) onProgress?.(Math.floor((event.loaded / event.total) * 100))
    }
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) resolve()
      else reject(new VolumeUploadError(failureOf(request.status, request.response)))
    }
    request.onerror = () => reject(new VolumeUploadError('failed'))
    request.onabort = canceled
    signal?.addEventListener('abort', abort, { once: true })
    request.onloadend = () => signal?.removeEventListener('abort', abort)
    request.send(file)
  })
