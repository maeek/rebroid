import { NextRequest, NextResponse } from 'next/server'
import { recordAuditEvent } from '@/server/audit/events'
import { PublicActionError } from '@/server/errors/public-action-error'
import { rejectCrossOriginRequest } from '@/server/http/csrf'
import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { consumeRateLimit } from '@/server/rate-limit/in-memory'
import { prepareStreamingMultipartUpload } from '@/server/upload-proxy/streaming-upload'
import { getApkRouteUser } from '../apk-route-auth'

export const runtime = 'nodejs'
const maxApkUploadBytes = 512 * 1024 * 1024

export const POST = async (request: NextRequest) => {
  const rejection = rejectCrossOriginRequest(request)
  if (rejection) return rejection
  const { user, response } = await getApkRouteUser()
  if (response) return response

  const shared = request.nextUrl.searchParams.get('destination') === 'library'
  if (shared && !user.isPlatformAdmin) {
    return NextResponse.json({ message: 'Administrator access is required to share APKs.' }, { status: 403 })
  }

  const clientAddress = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  const rateKey = shared ? `apk-library-upload:${user.ownerUserId}` : `apk-upload:${user.ownerUserId}:${clientAddress}`
  if (!consumeRateLimit(rateKey, shared ? 100 : 20, 15 * 60 * 1000)) {
    return NextResponse.json({ message: 'Too many APK uploads. Try again later.' }, { status: 429 })
  }

  const startedAt = performance.now()
  let streamedAt: number | undefined
  const timingHeaders = () => {
    const finishedAt = performance.now()
    const transferMs = ((streamedAt ?? finishedAt) - startedAt).toFixed(1)
    const timings = [`apk_transfer;dur=${transferMs}`]
    if (streamedAt !== undefined) timings.push(`apk_finish;dur=${(finishedAt - streamedAt).toFixed(1)}`)
    return new Headers({ 'server-timing': timings.join(', ') })
  }

  try {
    const upload = prepareStreamingMultipartUpload(request, {
      maxBytes: maxApkUploadBytes,
      missingMessage: 'Multipart APK file is required',
      tooLargeMessage: 'APK upload exceeds the 512 MB limit.',
      onComplete: () => {
        streamedAt = performance.now()
      }
    })

    const uploaded = shared
      ? await orchestratorApkUploadsClient.uploadSharedApk(upload.body, upload.contentType, request.signal)
      : await orchestratorApkUploadsClient.uploadApk(upload.body, user.ownerUserId, upload.contentType, request.signal)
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
    return NextResponse.json(uploaded, { headers: timingHeaders() })
  } catch (error) {
    if (error instanceof PublicActionError)
      return NextResponse.json({ message: error.message }, { status: error.status })
    if (error instanceof OrchestratorRequestError && error.status === 504) {
      const headers = timingHeaders()
      headers.set('x-request-id', error.requestId)
      const phase = streamedAt === undefined ? 'while transferring the file' : 'while waiting for processing to finish'
      return NextResponse.json(
        { message: `APK upload timed out ${phase}. Request ID ${error.requestId}.`, requestId: error.requestId },
        { status: 504, headers }
      )
    }
    const status = error instanceof OrchestratorRequestError ? error.status : 500
    const code = error instanceof OrchestratorRequestError ? error.details?.code : undefined
    const messages: Record<string, string> = {
      apk_blocked: 'This APK was blocked by an administrator.',
      apk_package_unavailable: 'Rebroid could not verify the package name. Choose a different APK.'
    }
    let message = status === 413 ? 'The APK exceeds the upload size limit.' : 'APK upload failed. Try again.'
    if (code && Object.hasOwn(messages, code)) message = messages[code]
    return NextResponse.json({ message, ...(code ? { code } : {}) }, { status })
  }
}
