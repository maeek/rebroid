import { uploadFormDataWithProgress } from '@/lib/http/upload-form-data-with-progress'
import type { UploadTransfer } from '@/lib/http/upload-transfer'
import type { UploadedApk } from '@/shared/contracts/application'

// Web Crypto takes an in-memory copy, so larger files go straight to streaming.
const maxLookupFileBytes = 128 * 1024 * 1024
const apkLookupTimeoutMs = 500

type UploadApkOptions = {
  file: File
  onProgress?: (progress: number) => void
  onTransfer?: (transfer: UploadTransfer) => void
  signal?: AbortSignal
  destination?: 'library' | 'account'
  /** Shown when the upload fails without a server message. */
  failureMessage?: string
}

const requestSavedApk = async (file: File, signal: AbortSignal): Promise<UploadedApk | null> => {
  const contents = await file.arrayBuffer()
  signal.throwIfAborted()
  const digest = await crypto.subtle.digest('SHA-256', contents)
  signal.throwIfAborted()
  const sha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  const response = await fetch(`/api/apks/lookup?sha256=${sha256}`, { cache: 'no-store', signal })
  if (!response.ok) return null

  const saved = (await response.json()) as UploadedApk | null
  if (!saved?.id || saved.sha256 !== sha256 || saved.sizeBytes !== file.size) return null
  return saved
}

const findSavedApk = async (file: File): Promise<UploadedApk | null> => {
  if (file.size > maxLookupFileBytes || !globalThis.crypto?.subtle) return null
  try {
    const signal = AbortSignal.timeout(apkLookupTimeoutMs)
    const expired = new Promise<null>(resolve => {
      signal.addEventListener('abort', () => resolve(null), { once: true })
    })
    return Promise.race([requestSavedApk(file, signal).catch(() => null), expired])
  } catch {
    return null
  }
}

export const uploadApkWithProgress = async ({
  file,
  onProgress,
  onTransfer,
  signal,
  destination,
  failureMessage = 'APK upload failed.'
}: UploadApkOptions) => {
  if (!destination) {
    const saved = await findSavedApk(file)
    if (saved) {
      onProgress?.(100)
      return saved
    }
  }

  const body = new FormData()
  body.set('apk', file)

  return uploadFormDataWithProgress<UploadedApk>({
    body,
    failureMessage,
    onProgress,
    onTransfer,
    signal,
    url: destination === 'library' ? '/api/apks/upload?destination=library' : '/api/apks/upload'
  })
}
