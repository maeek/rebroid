import { z } from 'zod'
import { emptyRequest, jsonRequest, OrchestratorRequestError, streamRequest } from '../request'
import type {
  ApkChoice,
  ApkLibraryEntry,
  ApkLibraryMutation,
  ApkLibraryMutationResult
} from '@/shared/contracts/apk-library'
import type { UploadedApk } from '@/shared/contracts/application'

const apkUploadTimeoutMs = 5 * 60_000
// Upload routes stream outside Proxy, so they pass their own request ID to correlate logs.
const requestIdHeaders = (requestId?: string) => (requestId ? { 'x-request-id': requestId } : undefined)

export const orchestratorApkUploadsClient = {
  uploadApk(
    input: ReadableStream<Uint8Array>,
    ownerUserId: string,
    contentType: string,
    signal?: AbortSignal,
    requestId?: string
  ) {
    const query = new URLSearchParams({ ownerUserId })
    return streamRequest<UploadedApk>(`/apk-uploads?${query.toString()}`, 'POST', input, contentType, {
      signal,
      timeoutMs: apkUploadTimeoutMs,
      headers: requestIdHeaders(requestId)
    })
  },

  uploadSharedApk(input: ReadableStream<Uint8Array>, contentType: string, signal?: AbortSignal, requestId?: string) {
    return streamRequest<UploadedApk>('/apk-uploads/library/upload', 'POST', input, contentType, {
      signal,
      timeoutMs: apkUploadTimeoutMs,
      headers: requestIdHeaders(requestId)
    })
  },

  listUploadedApks(ownerUserId?: string) {
    const query = ownerUserId ? `?${new URLSearchParams({ ownerUserId }).toString()}` : ''
    return emptyRequest<UploadedApk[]>(`/apk-uploads${query}`)
  },

  listChoices(ownerUserId: string) {
    return emptyRequest<ApkChoice[]>(`/apk-uploads/choices?${new URLSearchParams({ ownerUserId })}`)
  },

  listLibrary() {
    return emptyRequest<ApkLibraryEntry[]>('/apk-uploads/library')
  },

  async findUploadedApk(id: string, ownerUserId: string): Promise<UploadedApk | null> {
    // Older deep links accepted arbitrary strings. Keep those out of the selection URL.
    if (!z.uuid().safeParse(id).success) {
      const uploads = await orchestratorApkUploadsClient.listUploadedApks(ownerUserId)
      return uploads.find(upload => upload.id === id) ?? null
    }
    const query = new URLSearchParams({ ownerUserId })
    try {
      return await emptyRequest<UploadedApk>(`/apk-uploads/selection/${encodeURIComponent(id)}?${query}`)
    } catch (error) {
      if (error instanceof OrchestratorRequestError && error.status === 409) return null
      throw error
    }
  },

  mutateLibrary(input: ApkLibraryMutation) {
    return jsonRequest<ApkLibraryMutationResult>('/apk-uploads/library', 'POST', input)
  },

  lookupUploadedApk(sha256: string, ownerUserId?: string) {
    const query = new URLSearchParams({
      sha256,
      ...(ownerUserId ? { ownerUserId } : {})
    })
    return emptyRequest<UploadedApk | null>(`/apk-uploads/lookup?${query.toString()}`)
  }
}
