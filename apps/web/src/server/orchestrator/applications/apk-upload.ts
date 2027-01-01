import 'server-only'
import { recordAuditEvent } from '@/server/audit/events'
import { assertPermission } from '@/server/auth/permission-errors'
import { PublicActionError } from '@/server/errors/public-action-error'
import { consumeRateLimit } from '@/server/rate-limit/in-memory'
import { prepareStreamingMultipartUpload } from '@/server/upload-proxy/streaming-upload'
import { orchestratorApkUploadsClient } from './apk-client'
import { apkUploadLimits } from './apk-upload-limits'
import type { PermissionMap } from '@/shared/permissions/permissions'

type Uploader = { ownerUserId: string; permissions: PermissionMap }

export const assertCanUploadApk = ({ permissions }: Uploader) =>
  assertPermission(permissions, 'applications:upload-apk', 'APK upload permission is required.')

/** Streams an APK that an API token sends into the library of its owner. */
export const uploadApkWithToken = async (request: Pick<Request, 'body' | 'headers' | 'signal'>, uploader: Uploader) => {
  assertCanUploadApk(uploader)
  const { ownerUserId } = uploader
  const { maxBytes, personalUploadsPerWindow, rateLimitWindowMs, tooLargeMessage } = apkUploadLimits
  if (!consumeRateLimit('api-apk-upload:' + ownerUserId, personalUploadsPerWindow, rateLimitWindowMs))
    throw new PublicActionError('Too many APK uploads.', { code: 'rate_limited', status: 429 })
  const upload = prepareStreamingMultipartUpload(request, {
    maxBytes,
    missingMessage: 'Send a multipart APK upload.',
    tooLargeMessage
  })
  const uploaded = await orchestratorApkUploadsClient.uploadApk(
    upload.body,
    ownerUserId,
    upload.contentType,
    request.signal
  )
  recordAuditEvent({
    actorUserId: ownerUserId,
    actorLabel: ownerUserId,
    category: 'apk',
    action: 'apk.upload',
    resourceType: 'apk',
    resourceId: uploaded.id,
    resourceLabel: uploaded.originalName,
    details: { originalName: uploaded.originalName }
  })
  return uploaded
}
