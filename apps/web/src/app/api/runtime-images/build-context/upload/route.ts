import { NextRequest } from 'next/server'
import { z } from 'zod'
import { recordAuditEvent } from '@/server/audit/events'
import { PublicActionError } from '@/server/errors/public-action-error'
import { clientAddressFromHeaders } from '@/server/http/client-address'
import { rejectCrossOriginRequest } from '@/server/http/csrf'
import { runResponseRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { orchestratorPlatformClient } from '@/server/orchestrator/platform/client'
import { prepareStreamingMultipartUpload } from '@/server/upload-proxy/streaming-upload'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'

export const runtime = 'nodejs'

const maxUploadBytes = 65 * 1024 * 1024 // 65 MB
const contextPathSchema = z.string().trim().min(1)

export const POST = async (request: NextRequest) => {
  const rejection = rejectCrossOriginRequest(request)
  if (rejection) return rejection

  return runResponseRouteHandler(
    async requestId => {
      const user = await getCurrentUserContext('api')
      if (!user.isPlatformAdmin) {
        throw new PublicActionError('Administrator access is required.', { code: 'forbidden', status: 403 })
      }

      const features = await loadFeatureFlags()
      const imageBuilderEnabled = isFeatureEffective(features, 'feature.image-builder')
      if (!imageBuilderEnabled) {
        throw new PublicActionError('Image building is disabled.', { code: 'not_found', status: 404 })
      }

      const contextPath = parseRouteInput(
        contextPathSchema,
        request.nextUrl.searchParams.get('contextPath') ?? '',
        'Build context path is required.'
      )
      const upload = prepareStreamingMultipartUpload(request, {
        maxBytes: maxUploadBytes,
        missingMessage: 'Multipart build context file is required.',
        tooLargeMessage: 'Build context upload exceeds the 65 MB limit.'
      })

      const uploaded = await orchestratorPlatformClient.uploadImageBuildContextFile(
        upload.body,
        contextPath,
        upload.contentType,
        request.signal,
        requestId
      )
      recordAuditEvent({
        actorUserId: user.ownerUserId,
        actorLabel: user.ownerUserId,
        category: 'docker',
        action: 'docker.image_build.context_file.upload',
        resourceType: 'docker_image_build_context_file',
        resourceId: uploaded.id,
        resourceLabel: uploaded.contextPath,
        details: { originalName: uploaded.originalName, contextPath: uploaded.contextPath },
        sourceIp: clientAddressFromHeaders(request.headers),
        userAgent: request.headers.get('user-agent')
      })
      return Response.json(uploaded)
    },
    { fallbackMessage: 'Build context upload failed.' }
  )
}
