import { webhookMethods } from '@rebroid/core/automation/webhook'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getRequestId } from '@/server/observability/request-id'
import { webhookClient } from '@/server/orchestrator/automations/webhook-client'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { enforceStreamingLimit } from '@/server/upload-proxy/streaming-upload'

const maxBytes = 64 * 1024
async function deliver(request: Request, context: { params: Promise<{ capability: string }> }) {
  const requestId = await getRequestId()
  const headers = { 'cache-control': 'no-store', 'x-request-id': requestId }
  const failure = (status: number, code: string, extra?: Record<string, string>) => {
    const init = { status, headers: { ...headers, ...extra } }
    return request.method === 'HEAD' ? new Response(null, init) : Response.json({ code, requestId }, init)
  }
  const { capability: segment } = await context.params
  const capability = segment === 'deliver' ? request.headers.get('x-rebroid-webhook-capability') : segment
  if (!capability || !/^[a-zA-Z0-9_-]{43}$/.test(capability)) return failure(404, 'webhook_unavailable')
  const key = request.headers.get('idempotency-key') ?? request.headers.get('x-github-delivery') ?? undefined
  if (key !== undefined && !/^[\x21-\x7e]{1,128}$/.test(key)) return failure(400, 'invalid_delivery_key')
  if (Number(request.headers.get('content-length')) > maxBytes) return failure(413, 'body_too_large')
  try {
    const raw = request.body
      ? await new Response(enforceStreamingLimit(request.body, maxBytes, 'Body too large.')).text()
      : ''
    if (
      raw &&
      !/^(?:application\/json|application\/[\w.+-]+\+json)(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')
    )
      return failure(415, 'expected_json')
    const { deliveryId } = await webhookClient.deliver(capability, raw, key, requestId, request.method)
    return Response.json({ deliveryId }, { status: 202, headers })
  } catch (error) {
    if (error instanceof PublicActionError && error.status === 413) return failure(413, 'body_too_large')
    if (error instanceof OrchestratorRequestError) {
      if (error.status === 400) return failure(400, 'invalid_delivery')
      if (error.status === 404 || error.status === 403) return failure(404, 'webhook_unavailable')
      if (error.status === 405 && error.details?.code === 'webhook_method_not_allowed') {
        const allowed = webhookMethods.filter(method => error.details?.allowedMethods?.includes(method))
        return failure(405, 'webhook_method_not_allowed', { Allow: allowed.join(', ') })
      }
      if (error.status === 409) return failure(409, 'delivery_conflict')
      if (error.status === 429) return failure(429, 'delivery_limited')
    }
    return failure(503, 'delivery_unavailable')
  }
}

// Explicit HEAD and OPTIONS handlers let the orchestrator reject probes without dispatching a GET.
export {
  deliver as POST,
  deliver as GET,
  deliver as PUT,
  deliver as PATCH,
  deliver as DELETE,
  deliver as HEAD,
  deliver as OPTIONS
}
