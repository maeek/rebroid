import { NextRequest } from 'next/server'
import { recordAuditEvent } from '@/server/audit/events'
import { PublicActionError } from '@/server/errors/public-action-error'
import { clientAddressFromHeaders } from '@/server/http/client-address'
import { rejectCrossOriginRequest } from '@/server/http/csrf'
import { runResponseRouteHandler } from '@/server/http/route-handler'
import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { apkUploadLimits } from '@/server/orchestrator/applications/apk-upload-limits'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { consumeRateLimit } from '@/server/rate-limit/in-memory'
import { prepareStreamingMultipartUpload } from '@/server/upload-proxy/streaming-upload'
import { requireApkUploader } from '../apk-route-auth'

export const runtime = 'nodejs'

const createUploadTimer = () => {
  const startedAt = performance.now()
  let streamedAt: number | undefined
  return {
    get streamed() {
      return streamedAt !== undefined
    },
    markStreamed() {
      streamedAt = performance.now()
    },
    headers() {
      const finishedAt = performance.now()
      const transferMs = ((streamedAt ?? finishedAt) - startedAt).toFixed(1)
      const timings = [`apk_transfer;dur=${transferMs}`]
      if (streamedAt !== undefined) timings.push(`apk_finish;dur=${(finishedAt - streamedAt).toFixed(1)}`)
      return new Headers({ 'server-timing': timings.join(', ') })
    }
  }
}

const publicUploadError = (error: unknown, streamed: boolean) => {
  if (!(error instanceof OrchestratorRequestError)) return error
  if (error.status === 504) {
    const phase = streamed ? 'while waiting for processing to finish' : 'while transferring the file'
    return new PublicActionError(`APK upload timed out ${phase}. Request ID ${error.requestId}.`, {
      code: 'upstream_unavailable',
      status: 504
    })
  }
  if (error.status === 413) {
    return new PublicActionError('The APK exceeds the upload size limit.', { code: 'validation', status: 413 })
  }
  return error
}

export const POST = async (request: NextRequest) => {
  const rejection = rejectCrossOriginRequest(request)
  if (rejection) return rejection
  const timer = createUploadTimer()

  return runResponseRouteHandler(
    async requestId => {
      const user = await requireApkUploader()
      const shared = request.nextUrl.searchParams.get('destination') === 'library'
      if (shared && !user.isPlatformAdmin) {
        throw new PublicActionError('Administrator access is required to share APKs.', {
          code: 'forbidden',
          status: 403
        })
      }

      const clientAddress = clientAddressFromHeaders(request.headers)
      const rateKey = shared
        ? `apk-library-upload:${user.ownerUserId}`
        : `apk-upload:${user.ownerUserId}:${clientAddress}`
      const uploadsPerWindow = shared ? 100 : apkUploadLimits.personalUploadsPerWindow
      if (!consumeRateLimit(rateKey, uploadsPerWindow, apkUploadLimits.rateLimitWindowMs)) {
        throw new PublicActionError('Too many APK uploads. Try again later.', { code: 'rate_limited', status: 429 })
      }

      const upload = prepareStreamingMultipartUpload(request, {
        maxBytes: apkUploadLimits.maxBytes,
        missingMessage: 'Multipart APK file is required',
        tooLargeMessage: apkUploadLimits.tooLargeMessage,
        onComplete: () => timer.markStreamed()
      })

      const uploaded = await (
        shared
          ? orchestratorApkUploadsClient.uploadSharedApk(upload.body, upload.contentType, request.signal, requestId)
          : orchestratorApkUploadsClient.uploadApk(
              upload.body,
              user.ownerUserId,
              upload.contentType,
              request.signal,
              requestId
            )
      ).catch((error: unknown) => {
        throw publicUploadError(error, timer.streamed)
      })
      recordAuditEvent({
        actorUserId: user.ownerUserId,
        actorLabel: user.ownerUserId,
        category: 'apk',
        action: shared ? 'apk.publish' : 'apk.upload',
        resourceType: 'apk',
        resourceId: uploaded.id,
        resourceLabel: uploaded.originalName,
        details: { originalName: uploaded.originalName },
        sourceIp: clientAddress,
        userAgent: request.headers.get('user-agent')
      })
      return Response.json(uploaded, { headers: timer.headers() })
    },
    { fallbackMessage: 'APK upload failed. Try again.', failureHeaders: () => timer.headers() }
  )
}
